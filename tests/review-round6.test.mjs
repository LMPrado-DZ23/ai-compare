/**
 * Regressões da 6ª rodada (DeepSeek REPROVOU 0ea4777).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { backendFingerprint, findDuplicateBackend, hasUrlCredential, isSafeBaseUrl } from '../src/core/api-profiles.js';
import { debateCheckpoint, readDebateCheckpoint, prepareDebate, defaultRoles, DEBATE_CHECKPOINT_VERSION } from '../src/core/debate-web.js';
import { runDebate } from '../src/plus/core/orchestrator.js';
import { DEBATE_MODES } from '../src/plus/core/debate.js';

test('URLs equivalentes do mesmo endpoint são o mesmo votante', () => {
  const variants = ['https://api.deepseek.com', 'https://api.deepseek.com/v1', 'https://API.DeepSeek.com/v1/chat/completions/'];
  const prints = new Set(variants.map((baseUrl) => backendFingerprint({ protocol: 'openai', baseUrl, model: 'deepseek-chat' })));
  assert.equal(prints.size, 1);
  assert.ok(findDuplicateBackend([
    { id: 'a', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude' },
    { id: 'b', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com/v1/messages', model: 'claude' }
  ]));
  // caminho preserva caixa (gateways sensíveis a maiúsculas)
  assert.notEqual(
    backendFingerprint({ protocol: 'openai', baseUrl: 'https://gw.x.com/Team/v1', model: 'm' }),
    backendFingerprint({ protocol: 'openai', baseUrl: 'https://gw.x.com/team/v1', model: 'm' })
  );
});

/** Transporte que vota com veto na 1ª rodada para forçar eliminação na competição. */
function scripted({ vetoRound = 1 } = {}) {
  return async ({ stage, prompt, round, agentId, debate }) => {
    if (stage === 'proposal') return `Proposta de ${agentId} na rodada ${round}.`;
    if (stage === 'critique') {
      const labels = [...prompt.matchAll(/\n(P\d+): /g)].map((m) => m[1]);
      return JSON.stringify({ scores: Object.fromEntries(labels.map((l, i) => [l, { precisao: 40 + i * 20 }])), objections: [] });
    }
    if (stage === 'rebuttal') return JSON.stringify({ responses: [] });
    if (stage === 'synthesis') return 'Síntese.';
    const first = debate.team.find((member) => member.id !== debate.synthesizerId).id;
    if (round === vetoRound && agentId === first) return JSON.stringify({ approve: false, blocking: ['ainda não'], reason: 'veto' });
    return JSON.stringify({ approve: true, blocking: [], reason: 'ok' });
  };
}

test('competição com eliminação: todo estado em andamento do motor real é retomável', async () => {
  const team = defaultRoles(['chatgpt', 'gemini', 'claude', 'grok']);
  const { debate } = prepareDebate({ goal: 'X', team, mode: 'competition', maxRounds: 3 });
  const states = [];
  const result = await runDebate({ goal: 'X', team, debate, transport: scripted(), onEvent: (event) => event.debate?.status === 'RUNNING' && states.push(event.debate) });
  assert.ok(result.round >= 2, 'houve rodada com eliminação');
  assert.ok(states.some((state) => state.team.length < 4), 'algum estado já tem eliminado');
  const rejected = states.filter((state) => !readDebateCheckpoint(debateCheckpoint(state)));
  assert.equal(rejected.length, 0, `estados recusados: ${rejected.length} de ${states.length}`);
});

test('os 10 modos: estados em andamento do motor real são aceitos', async () => {
  for (const mode of DEBATE_MODES) {
    const team = defaultRoles(['chatgpt', 'gemini', 'claude']);
    const { debate } = prepareDebate({ goal: 'X', team, mode, maxRounds: 2 });
    const states = [];
    await runDebate({ goal: 'X', team, debate, transport: scripted(), onEvent: (event) => event.debate?.status === 'RUNNING' && states.push(event.debate) });
    for (const state of states) assert.ok(readDebateCheckpoint(debateCheckpoint(state)), `${mode} rodada ${state.round} etapa ${state.stage}`);
  }
});

test('registro de quem não está no time só vale em rodada anterior (sem injeção na rodada atual)', () => {
  const team = defaultRoles(['chatgpt', 'gemini']);
  const { debate } = prepareDebate({ goal: 'X', team, mode: 'consensus', maxRounds: 2 });
  const injected = { ...debate, records: [{ agent: 'intruso', stage: 'proposal', round: 1, text: 'x' }] };
  assert.equal(readDebateCheckpoint(debateCheckpoint(injected)), null);
  // Fora da competição ninguém sai do time: registro alheio é recusado mesmo em rodada antiga.
  const pastConsensus = { ...debate, round: 2, records: [{ agent: 'eliminado', stage: 'proposal', round: 1, text: 'x' }] };
  assert.equal(readDebateCheckpoint(debateCheckpoint(pastConsensus)), null);
  // Na competição, quem saiu precisa estar no time de partida e no roster mantidos pelo motor.
  const pastCompetition = { ...pastConsensus, mode: 'competition', roster: [...debate.roster, 'eliminado'], initialTeam: [...debate.initialTeam, 'eliminado'] };
  assert.equal(readDebateCheckpoint(debateCheckpoint({ ...pastCompetition, initialTeam: debate.initialTeam })), null, 'eliminado fora do time de partida');
  assert.ok(readDebateCheckpoint(debateCheckpoint(pastCompetition)));
});

test('ponto salvo de versão anterior é descartado', () => {
  const team = defaultRoles(['chatgpt', 'gemini']);
  const { debate } = prepareDebate({ goal: 'X', team, mode: 'consensus', maxRounds: 1 });
  assert.equal(readDebateCheckpoint({ ...debateCheckpoint(debate), version: DEBATE_CHECKPOINT_VERSION - 1 }), null);
});

test('http em rede local sem chave: permitido no formato; credencial na URL nunca', () => {
  assert.equal(hasUrlCredential('http://192.168.0.5:11434/v1'), false);
  assert.equal(isSafeBaseUrl('http://192.168.0.5:11434/v1'), false, 'com chave continua bloqueado');
  assert.equal(hasUrlCredential('http://u:p@192.168.0.5/v1'), true);
  assert.equal(hasUrlCredential('https://x.com/v1?key=1'), true);
});
