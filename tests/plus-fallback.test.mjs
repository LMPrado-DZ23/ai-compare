import test from 'node:test';
import assert from 'node:assert/strict';
import { runDebate } from '../src/plus/core/orchestrator.js';
import { DEBATE_STATUS } from '../src/plus/core/debate.js';

const TEAM = [
  { id: 'a', role: 'Tech Lead' },
  { id: 'b', role: 'QA Engineer' },
];

function scripted({ agentId, stage, debate }) {
  if (stage === 'proposal') return `proposta de ${agentId}`;
  if (stage === 'critique') {
    const others = Object.keys(debate.labels).filter((id) => id !== agentId);
    const criteria = { precisao: 80, completude: 75, viabilidade: 75, coerencia: 80, seguranca: 80, originalidade: 60, clareza: 85 };
    return JSON.stringify({ scores: Object.fromEntries(others.map((id) => [debate.labels[id], criteria])), objections: [] });
  }
  if (stage === 'rebuttal') return JSON.stringify({ responses: [] });
  if (stage === 'synthesis') return 'síntese';
  if (stage === 'vote') return JSON.stringify({ approve: true, blocking: [], reason: 'ok' });
  throw new Error(`etapa inesperada: ${stage}`);
}

test('falha do transporte aciona substituto e grava resposta sob o novo participante', async () => {
  const substitutions = [];
  let recovered = false;
  const transport = async (request) => {
    if (request.agentId === 'a' && request.stage === 'proposal' && !recovered) throw new Error('painel caiu');
    return scripted(request);
  };
  const debate = await runDebate({
    goal: 'Objetivo',
    team: TEAM,
    transport,
    onEvent: (event) => {
      if (event.type === 'substituted') substitutions.push(event);
    },
    onAgentFailure: ({ agentId, error }) => {
      if (agentId !== 'a' || recovered) return null;
      recovered = true;
      return { replacement: { id: 'x', role: 'Tech Lead' }, text: 'proposta substituta', error };
    },
  });
  assert.equal(debate.status, DEBATE_STATUS.CONSENSUS);
  assert.ok(debate.team.some((member) => member.id === 'x'));
  assert.ok(!debate.team.some((member) => member.id === 'a'));
  assert.ok(debate.records.some((record) => record.agent === 'x' && record.stage === 'proposal'));
  assert.ok(!debate.records.some((record) => record.agent === 'a' && record.stage === 'proposal'));
  assert.equal(debate.substitutions.length, 1);
  assert.equal(debate.substitutions[0].from, 'a');
  assert.equal(debate.substitutions[0].to, 'x');
  assert.equal(substitutions.length, 1);
});

test('se o proprio onAgentFailure falhar, a missao aborta', async () => {
  const transport = async (request) => {
    if (request.agentId === 'a' && request.stage === 'proposal') throw new Error('caiu');
    return scripted(request);
  };
  const events = [];
  const debate = await runDebate({
    goal: 'Objetivo',
    team: TEAM,
    transport,
    onEvent: (event) => events.push(event.type),
    onAgentFailure: () => {
      throw new Error('handler quebrou');
    },
  });
  assert.equal(debate.status, DEBATE_STATUS.ABORTED);
  assert.ok(events.includes('aborted'));
});

test('sem onAgentFailure o erro continua abortando a missao', async () => {
  const transport = async (request) => {
    if (request.agentId === 'a' && request.stage === 'proposal') throw new Error('caiu');
    return scripted(request);
  };
  const debate = await runDebate({ goal: 'Objetivo', team: TEAM, transport });
  assert.equal(debate.status, DEBATE_STATUS.ABORTED);
});
