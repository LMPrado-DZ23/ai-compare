import test from 'node:test';
import assert from 'node:assert/strict';

import {
  debateCheckpoint,
  readDebateCheckpoint,
  checkpointSummary,
  prepareDebate,
  defaultRoles,
  EXTRA_PARTICIPANTS
} from '../src/core/debate-web.js';
import { runDebate } from '../src/plus/core/orchestrator.js';

const panel = async ({ agentId, stage, prompt }) => {
  if (stage === 'proposal') return `Proposta de ${agentId} com detalhes.`;
  if (stage === 'critique') {
    const other = prompt.match(/\n(P\d+): /)[1];
    return JSON.stringify({ scores: { [other]: { precisao: 80 } }, objections: [] });
  }
  if (stage === 'rebuttal') return JSON.stringify({ responses: [] });
  if (stage === 'synthesis') return 'Síntese consolidada.';
  return JSON.stringify({ approve: true, blocking: [], reason: 'revisei e aprovo' });
};

test('retomar um debate interrompido continua de onde parou, sem reenviar o que foi respondido', async () => {
  const team = defaultRoles(['chatgpt', 'gemini', 'claude']);
  const { debate: start } = prepareDebate({ goal: 'Qual banco?', team, mode: 'consensus', maxRounds: 1 });

  // 1ª sessão: cai depois de 2 propostas (aba fechada).
  let latest = start;
  let calls = 0;
  await runDebate({
    goal: 'Qual banco?',
    team,
    debate: start,
    transport: async (request) => {
      calls += 1;
      if (calls === 3) throw new Error('aba fechada');
      return panel(request);
    },
    onEvent: (event) => {
      if (event.debate) latest = event.debate;
    }
  });
  const saved = JSON.parse(JSON.stringify(debateCheckpoint({ ...latest, status: 'RUNNING' }, { names: { chatgpt: 'ChatGPT' } })));
  const checkpoint = readDebateCheckpoint(saved);
  assert.ok(checkpoint, 'checkpoint válido');
  assert.equal(checkpoint.debate.records.length, 2);
  assert.match(checkpointSummary(checkpoint), /2 resposta\(s\) já registrada\(s\)/);

  // 2ª sessão: retoma.
  const asked = [];
  const result = await runDebate({
    goal: checkpoint.debate.goal,
    team: checkpoint.debate.team,
    debate: checkpoint.debate,
    transport: async (request) => {
      asked.push(`${request.stage}:${request.agentId}`);
      return panel(request);
    }
  });
  assert.equal(result.status, 'CONSENSUS');
  assert.equal(asked.filter((item) => item.startsWith('proposal:')).length, 1, 'só a proposta que faltava é pedida');
  assert.equal(asked[0], 'proposal:claude');
});

test('checkpoint inválido, concluído ou de outra versão não é oferecido', () => {
  const team = defaultRoles(['chatgpt', 'gemini']);
  const { debate } = prepareDebate({ goal: 'X', team, mode: 'consensus', maxRounds: 1 });
  assert.equal(readDebateCheckpoint(null), null);
  assert.equal(readDebateCheckpoint({ ...debateCheckpoint(debate), version: 99 }), null);
  assert.equal(readDebateCheckpoint(debateCheckpoint({ ...debate, status: 'CONSENSUS' })), null);
  assert.equal(readDebateCheckpoint(debateCheckpoint({ ...debate, team: [debate.team[0]] })), null);
  const withOllama = {
    ...debate,
    team: [...debate.team, { id: EXTRA_PARTICIPANTS.OLLAMA, role: 'QA Engineer' }],
    labels: { ...debate.labels, [EXTRA_PARTICIPANTS.OLLAMA]: 'P3' },
    roster: [...debate.roster, EXTRA_PARTICIPANTS.OLLAMA],
    initialTeam: [...debate.initialTeam, EXTRA_PARTICIPANTS.OLLAMA]
  };
  assert.equal(readDebateCheckpoint(debateCheckpoint(withOllama)), null, 'Ollama sem modelo salvo não retoma');
  assert.ok(readDebateCheckpoint(debateCheckpoint(withOllama, { ollamaModel: 'qwen3:8b' })));
});

test('checkpoint nunca carrega chave de API', () => {
  const team = defaultRoles(['chatgpt', 'gemini']);
  const { debate } = prepareDebate({ goal: 'X', team, mode: 'consensus', maxRounds: 1 });
  const text = JSON.stringify(debateCheckpoint(debate, { names: { chatgpt: 'ChatGPT' }, ollamaModel: 'm' }));
  assert.doesNotMatch(text, /apiKey|sk-|Bearer/i);
});
