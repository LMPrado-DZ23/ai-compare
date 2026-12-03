import test from 'node:test';
import assert from 'node:assert/strict';
import { createMission } from '../src/plus/core/consensus.js';
import { runDebate } from '../src/plus/core/orchestrator.js';
import { DEBATE_STATUS } from '../src/plus/core/debate.js';

function teamOf(size) {
  return Array.from({ length: size }, (_, index) => ({ id: `ia${index + 1}`, role: 'Tech Lead' }));
}

function scripted({ stage, debate, agentId }) {
  if (stage === 'proposal') return 'proposta objetiva';
  if (stage === 'critique') {
    const other = Object.keys(debate.labels).find((id) => id !== agentId);
    const criteria = { precisao: 80, completude: 75, viabilidade: 75, coerencia: 80, seguranca: 80, originalidade: 60, clareza: 85 };
    return JSON.stringify({ scores: { [debate.labels[other]]: criteria }, objections: [] });
  }
  if (stage === 'rebuttal') return JSON.stringify({ responses: [] });
  if (stage === 'synthesis') return 'síntese';
  if (stage === 'vote') return JSON.stringify({ approve: true, blocking: [], reason: 'ok' });
  throw new Error(`etapa inesperada: ${stage} ${debate?.stage}`);
}

test('missao aceita 32 participantes e recusa acima de 64', () => {
  const mission = createMission('Objetivo', teamOf(32));
  assert.equal(mission.team.length, 32);
  assert.equal(createMission('Objetivo', teamOf(64)).team.length, 64);
  assert.throws(() => createMission('Objetivo', teamOf(65)), /entre 2 e 64/);
});

test('debate com 16 participantes conclui sem teto de 8', async () => {
  const debate = await runDebate({ goal: 'Objetivo', team: teamOf(16), transport: scripted });
  assert.equal(debate.status, DEBATE_STATUS.CONSENSUS);
  assert.equal(debate.records.filter((record) => record.stage === 'proposal').length, 16);
});

test('debate com 32 participantes conclui e registra 32 propostas', async () => {
  const debate = await runDebate({ goal: 'Objetivo', team: teamOf(32), transport: scripted });
  assert.equal(debate.status, DEBATE_STATUS.CONSENSUS);
  assert.equal(debate.records.filter((record) => record.stage === 'proposal').length, 32);
  assert.ok(debate.agreement >= 90);
});
