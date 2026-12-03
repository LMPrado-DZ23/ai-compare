/**
 * Regressões da 10ª rodada (ressalvas do DeepSeek em 3ad673c).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { streamSafeText, redactSecrets, STREAM_HOLD } from '../src/core/analyze.js';
import { debateCheckpoint, readDebateCheckpoint, prepareDebate, defaultRoles } from '../src/core/debate-web.js';
import { substituteAgent, DEBATE_LIMITS } from '../src/plus/core/debate.js';

/** Simula o callback de runAnalysis: um caractere por pedaço SSE. */
function streamDeltas(full, secrets) {
  const deltas = [];
  let shown = '';
  for (let i = 1; i <= full.length; i += 1) {
    const safe = streamSafeText(full.slice(0, i), secrets);
    if (safe !== shown) deltas.push((shown = safe));
  }
  return deltas;
}

test('streaming sem espaço (chinês, minificado) continua aparecendo antes do fim', () => {
  const cjk = '这是一个没有空格的很长的中文回答'.repeat(20);
  const deltas = streamDeltas(cjk, ['sk-chave-qualquer-123456']);
  assert.ok(deltas.length > 10, `deltas: ${deltas.length}`);
  const minified = 'function(a){return a+1};'.repeat(40).replace(/ /g, '');
  assert.ok(streamDeltas(minified, []).length > 10);
});

test('chave com espaço literal não vaza nem o começo durante o streaming', () => {
  const key = 'ab cd/ef+gh=ij&kl!mn';
  const full = `x ${key} fim ` + 'y'.repeat(STREAM_HOLD + 10);
  for (const delta of streamDeltas(full, [key])) {
    for (let n = 2; n <= key.length; n += 1) assert.ok(!delta.includes(key.slice(0, n)) || n < 3, `vazou "${key.slice(0, n)}"`);
  }
  assert.match(redactSecrets(full, [key]), /^x \[oculto\] fim/);
});

test('chave longa (> retenção padrão) também fica retida até completar', () => {
  const key = 'K'.repeat(150) + 'FIM';
  const full = `eco ${key} depois ` + 'z'.repeat(200);
  for (const delta of streamDeltas(full, [key])) assert.doesNotMatch(delta, /KKKK/);
});

test('retomada: roster cresce com substituições além do tamanho máximo do time', () => {
  const ids = Array.from({ length: DEBATE_LIMITS.teamMax }, (_, i) => `api:p-m${i}`);
  const team = defaultRoles(ids);
  const { debate } = prepareDebate({ goal: 'X', team, mode: 'consensus', maxRounds: 2 });
  const swapped = substituteAgent(debate, 'api:p-m1', { id: 'api:p-novo' });
  assert.equal(swapped.roster.length, DEBATE_LIMITS.teamMax + 1);
  assert.ok(readDebateCheckpoint(debateCheckpoint(swapped)), '64 + 1 substituição retoma');
  assert.equal(readDebateCheckpoint(debateCheckpoint({ ...swapped, roster: [...swapped.roster, 'extra'] })), null, 'roster além das substituições não');
});

test('retomada: substituído que já respondeu na rodada atual não invalida o ponto salvo', () => {
  for (const mode of ['consensus', 'competition']) {
    const team = defaultRoles(['chatgpt', 'gemini', 'claude']);
    const { debate } = prepareDebate({ goal: 'X', team, mode, maxRounds: 2 });
    const answered = { ...debate, records: [{ agent: 'gemini', stage: 'proposal', round: 1, text: 'proposta' }] };
    const swapped = substituteAgent(answered, 'gemini', { id: 'grok' });
    assert.ok(readDebateCheckpoint(debateCheckpoint(swapped)), mode);
    // quem não foi substituído nem está no time continua recusado
    const forged = { ...swapped, records: [...swapped.records, { agent: 'intruso', stage: 'proposal', round: 1, text: 'x' }] };
    assert.equal(readDebateCheckpoint(debateCheckpoint(forged)), null, `${mode} intruso`);
    const fakeSub = { ...swapped, substitutions: [...swapped.substitutions, { from: 'intruso' }] };
    assert.equal(readDebateCheckpoint(debateCheckpoint(fakeSub)), null, `${mode} substituição de quem não está no roster`);
  }
});

test('streaming: forma codificada em URL de chave longa também fica retida', () => {
  const key = '/+/+/+/+/+'.repeat(7); // 70 caracteres, codificada vira 210
  const enc = encodeURIComponent(key);
  const full = `eco ${enc} depois ` + 'z'.repeat(300);
  for (const delta of streamDeltas(full, [key])) {
    for (let n = 6; n <= enc.length; n += 1) assert.ok(!delta.includes(enc.slice(0, n)), `vazou ${n} caracteres codificados`);
  }
});

test('retomada: substituição forjada ou incoerente é recusada; A→B→A real é aceita', () => {
  const team = defaultRoles(['chatgpt', 'gemini', 'claude']);
  const { debate } = prepareDebate({ goal: 'X', team, mode: 'competition', maxRounds: 3 });
  const one = substituteAgent(debate, 'gemini', { id: 'grok' });
  const back = substituteAgent(one, 'grok', { id: 'gemini' });
  assert.ok(readDebateCheckpoint(debateCheckpoint(back)), 'A→B→A');
  const reject = (state, why) => assert.equal(readDebateCheckpoint(debateCheckpoint(state)), null, why);
  reject({ ...one, substitutions: [...one.substitutions, { from: 'chatgpt', to: 'grok', round: 1 }] }, 'from ainda no time');
  reject({ ...one, substitutions: [{ ...one.substitutions[0], to: 'fantasma' }] }, 'to fora do roster');
  reject({ ...one, mode: 'consensus', roster: [...one.roster, 'extra'] }, 'roster com id sem origem');
  reject(
    { ...one, roster: [...one.roster, 'intruso'], substitutions: [...one.substitutions, { from: 'intruso' }], records: [{ agent: 'intruso', stage: 'proposal', round: 1, text: 'forjada' }] },
    'forja do Codex: substituição sem destino'
  );
  reject(
    { ...one, records: [{ agent: 'gemini', stage: 'proposal', round: 2, text: 'futuro' }] },
    'registro do substituído depois da rodada em que saiu'
  );
});

test('retomada: participante sintético via substituição é recusado (forjas do Codex em b3dbd84)', () => {
  for (const mode of ['consensus', 'competition']) {
    const team = defaultRoles(['chatgpt', 'gemini', 'claude']);
    const { debate } = prepareDebate({ goal: 'X', team, mode, maxRounds: 3 });
    const reject = (state, why) => assert.equal(readDebateCheckpoint(debateCheckpoint(state)), null, `${mode}: ${why}`);
    reject(
      { ...debate, roster: [...debate.roster, 'intruso'], substitutions: [{ from: 'intruso', to: 'gemini', round: 1 }], records: [{ agent: 'intruso', stage: 'proposal', round: 1, text: 'x' }] },
      'intruso → membro real'
    );
    reject(
      { ...debate, roster: [...debate.roster, 'intruso', 'fantasma'], substitutions: [{ from: 'intruso', to: 'fantasma', round: 1 }, { from: 'fantasma', to: 'intruso', round: 1 }] },
      'ciclo sintético intruso → fantasma → intruso'
    );
    reject({ ...debate, initialTeam: undefined }, 'sem time de partida');
    const real = substituteAgent(substituteAgent(debate, 'gemini', { id: 'grok' }), 'grok', { id: 'gemini' });
    assert.ok(readDebateCheckpoint(debateCheckpoint(real)), `${mode}: A→B→A real`);
  }
});

test('retomada: participante que a extensão não sabe acionar é recusado', () => {
  const team = defaultRoles(['chatgpt', 'gemini', 'claude']);
  const { debate } = prepareDebate({ goal: 'X', team, mode: 'competition', maxRounds: 2 });
  const reject = (state, why) => assert.equal(readDebateCheckpoint(debateCheckpoint(state)), null, why);
  reject({ ...debate, initialTeam: [...debate.initialTeam, 'intruso'], roster: [...debate.roster, 'intruso'] }, 'id desconhecido no time de partida');
  reject(substituteAgent(debate, 'gemini', { id: 'javascript:alert(1)' }), 'substituto desconhecido');
  assert.ok(readDebateCheckpoint(debateCheckpoint(substituteAgent(debate, 'gemini', { id: 'api:p-abc123' }))), 'perfil de API');
  assert.ok(readDebateCheckpoint(debateCheckpoint(substituteAgent(debate, 'gemini', { id: 'local:ollama' }), { ollamaModel: 'qwen3:8b' })), 'Ollama');
});

test('retomada: rótulos repetidos ou de quem não participou são recusados (ressalva do Codex em 2968842)', () => {
  for (const mode of ['consensus', 'competition']) {
    const team = defaultRoles(['chatgpt', 'gemini', 'claude']);
    const { debate } = prepareDebate({ goal: 'X', team, mode, maxRounds: 2 });
    const reject = (state, why) => assert.equal(readDebateCheckpoint(debateCheckpoint(state)), null, `${mode}: ${why}`);
    reject({ ...debate, labels: { ...debate.labels, gemini: debate.labels.chatgpt } }, 'rótulo repetido');
    reject({ ...debate, labels: { ...debate.labels, mistral: 'P9' } }, 'rótulo de quem não está no roster');
    assert.ok(readDebateCheckpoint(debateCheckpoint(substituteAgent(debate, 'gemini', { id: 'grok' }))), `${mode}: substituição mantém rótulos válidos`);
  }
});

import { participantId, newProfileId } from '../src/core/api-profiles.js';

test('retomada: debate com perfil de API real (id gerado pela extensão) continua retomável', () => {
  for (const mode of ['consensus', 'competition']) {
    const profile = participantId(newProfileId([]));
    const team = defaultRoles(['chatgpt', profile]);
    const { debate } = prepareDebate({ goal: 'X', team, mode: 'consensus', maxRounds: 2 });
    assert.ok(readDebateCheckpoint(debateCheckpoint(debate)), `${mode}: ${profile}`);
    const three = prepareDebate({ goal: 'X', team: defaultRoles(['chatgpt', 'gemini', profile]), mode, maxRounds: 2 }).debate;
    assert.ok(readDebateCheckpoint(debateCheckpoint(substituteAgent(three, 'gemini', { id: participantId(newProfileId([])) }))), `${mode}: substituto perfil`);
  }
  const team = defaultRoles(['chatgpt', 'gemini']);
  const { debate } = prepareDebate({ goal: 'X', team, mode: 'consensus', maxRounds: 2 });
  assert.equal(readDebateCheckpoint(debateCheckpoint({ ...debate, labels: { chatgpt: 'P01', gemini: 'P2' } })), null, 'rótulo com zero à esquerda');
});
