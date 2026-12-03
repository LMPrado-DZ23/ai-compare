import test from 'node:test';
import assert from 'node:assert/strict';
import { runDebate } from '../src/plus/core/orchestrator.js';
import { DEBATE_STATUS } from '../src/plus/core/debate.js';

const TEAM = [
  { id: 'a', role: 'Tech Lead' },
  { id: 'b', role: 'Security Engineer' },
  { id: 'c', role: 'QA Engineer' },
];

/** Transporte roteirizado: devolve a resposta certa por etapa/agente. */
function scripted(overrides = {}) {
  return async ({ agentId, stage, debate }) => {
    const key = `${stage}:${agentId}`;
    if (overrides[key]) return overrides[key]({ agentId, stage, debate });
    if (stage === 'proposal') return `proposta de ${agentId} com premissas e riscos`;
    if (stage === 'critique') {
      const others = Object.values(debate.labels).filter((label) => label !== debate.labels[agentId]);
      return JSON.stringify({
        scores: Object.fromEntries(others.map((label) => [label, { precisao: 80, completude: 70, viabilidade: 75, coerencia: 80, seguranca: 75, originalidade: 60, clareza: 85 }])),
        objections: [],
      });
    }
    if (stage === 'rebuttal') return JSON.stringify({ responses: [] });
    if (stage === 'synthesis') return 'síntese consolidada com origem e lacunas';
    if (stage === 'vote') return JSON.stringify({ approve: true, blocking: [], reason: 'sem objeção bloqueante' });
    throw new Error(`etapa inesperada: ${stage}`);
  };
}

test('orquestrador conduz até CONSENSUS e emite eventos', async () => {
  const events = [];
  const debate = await runDebate({
    goal: 'Objetivo',
    team: TEAM,
    transport: scripted(),
    onEvent: (event) => events.push(event.type),
  });
  assert.equal(debate.status, DEBATE_STATUS.CONSENSUS);
  assert.equal(debate.agreement, 100);
  assert.equal(debate.scores.P1.criteria.precisao, 80);
  assert.ok(events.includes('start'));
  assert.ok(events.includes('recorded'));
  assert.ok(events.includes('stage'));
  assert.equal(events.at(-1), 'done');
});

test('JSON inválido recebe uma correção e segue', async () => {
  let invalidOnce = false;
  const transport = async (request) => {
    if (request.stage === 'critique' && request.agentId === 'a' && !request.correction && !invalidOnce) {
      invalidOnce = true;
      return 'isso não é json';
    }
    return scripted()(request);
  };
  const debate = await runDebate({ goal: 'Objetivo', team: TEAM, transport });
  assert.equal(debate.status, DEBATE_STATUS.CONSENSUS);
  assert.equal(invalidOnce, true);
});

test('JSON inválido persistente falha explícito', async () => {
  const transport = async (request) => {
    if (request.stage === 'critique' && request.agentId === 'a') return 'ainda inválido';
    return scripted()(request);
  };
  await assert.rejects(() => runDebate({ goal: 'Objetivo', team: TEAM, transport }), /resposta inválida em critique/);
});

test('transporte que falha aborta o debate', async () => {
  const events = [];
  const transport = async (request) => {
    if (request.stage === 'proposal' && request.agentId === 'b') throw new Error('aba fechada');
    return scripted()(request);
  };
  const debate = await runDebate({ goal: 'Objetivo', team: TEAM, transport, onEvent: (event) => events.push(event.type) });
  assert.equal(debate.status, DEBATE_STATUS.ABORTED);
  assert.ok(events.includes('transport-error'));
});

test('retoma de um estado existente sem reenviar passos já respondidos', async () => {
  const { createDebate, record } = await import('../src/plus/core/debate.js');
  const { createCheckpoint } = await import('../src/plus/core/checkpoint.js');
  let debate = createDebate('Objetivo', TEAM, { idFactory: () => 'm-resume', now: 1 });
  debate = record(debate, 'a', 'proposta a já registrada', { now: 1 });
  const checkpoint = createCheckpoint(debate, { now: 1 });
  const sent = [];
  const transport = async (request) => {
    sent.push(request.agentId);
    return scripted()(request);
  };
  const resumed = await runDebate({
    goal: 'Objetivo',
    team: TEAM,
    transport,
    debate,
    checkpoint,
    onEvent: () => undefined,
  });
  assert.equal(resumed.status, DEBATE_STATUS.CONSENSUS);
  assert.equal(sent[0], 'b', 'deve começar pelos pendentes');
  assert.equal(sent[1], 'c');
  // Regra v5: sem objeções ninguém replica, e quem sintetiza não vota. a volta só em crítica e síntese.
  assert.equal(sent.filter((id) => id === 'a').length, 2, 'a só volta nas etapas seguintes');
  assert.ok(!sent.some((id, i) => id === 'a' && i < 2), 'a não reenvia a proposta já registrada');
});

test('retomada recusa avançar com passo enviado sem resposta', async () => {
  const { createDebate } = await import('../src/plus/core/debate.js');
  const { createCheckpoint, markStep, STEP_STATE } = await import('../src/plus/core/checkpoint.js');
  let debate = createDebate('Objetivo', TEAM, { idFactory: () => 'm-conflict', now: 1 });
  debate = { ...debate, records: [] };
  let checkpoint = createCheckpoint(debate, { now: 1 });
  checkpoint = markStep(checkpoint, 'b', STEP_STATE.SENT);
  await assert.rejects(
    () => runDebate({ goal: 'Objetivo', team: TEAM, transport: scripted(), debate, checkpoint }),
    /sem resposta/,
  );
});

test('registra latência de cada resposta com relógio injetado', async () => {
  let clock = 1_000;
  const debate = await runDebate({
    goal: 'Objetivo',
    team: TEAM,
    transport: scripted(),
    now: () => {
      clock += 25;
      return clock;
    },
  });
  assert.equal(debate.status, DEBATE_STATUS.CONSENSUS);
  const withLatency = debate.records.filter((record) => Number.isFinite(record.elapsedMs));
  assert.ok(withLatency.length >= 3);
  for (const record of withLatency) assert.equal(record.elapsedMs, 25);
});

test('abortar antes da segunda resposta encerra como ABORTED', async () => {
  const controller = { aborted: false };
  const transport = async (request) => {
    if (request.agentId === 'a') {
      controller.aborted = true;
      return scripted()(request);
    }
    return scripted()(request);
  };
  const debate = await runDebate({ goal: 'Objetivo', team: TEAM, transport, signal: controller });
  assert.equal(debate.status, DEBATE_STATUS.ABORTED);
});
