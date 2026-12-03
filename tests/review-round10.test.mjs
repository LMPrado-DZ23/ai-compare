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
  const ids = Array.from({ length: DEBATE_LIMITS.teamMax }, (_, i) => `m${i}`);
  const team = defaultRoles(ids);
  const { debate } = prepareDebate({ goal: 'X', team, mode: 'consensus', maxRounds: 2 });
  const swapped = substituteAgent(debate, 'm1', { id: 'novo' });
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
