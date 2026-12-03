import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDebate,
  record,
  advance,
  promptFor,
  parseCritique,
  parseRebuttal,
  missing,
  requiredAgents,
  DEBATE_MODES,
  DEBATE_STATUS,
  DEBATE_LIMITS,
} from '../src/plus/core/debate.js';
import {
  createBudget,
  registerModel,
  reserve,
  commit,
  release,
  canRun,
  snapshot,
  COST_CLASS,
} from '../src/plus/core/budget.js';

const TEAM = [
  { id: 'a', role: 'Tech Lead' },
  { id: 'b', role: 'Security Engineer' },
  { id: 'c', role: 'QA Engineer' },
];
const NOW = 1_800_000_000_000;

function critique(own, others) {
  return JSON.stringify({
    scores: Object.fromEntries(
      others.map((label) => [label, { precisao: 80, completude: 70, viabilidade: 75, coerencia: 80, seguranca: 70, originalidade: 60, clareza: 85 }]),
    ),
    objections: [],
  });
}

/** Réplica vazia só de quem a etapa exige (quem tem objeção aberta contra si). */
function rebutIfNeeded(state, id) {
  return requiredAgents(state).includes(id) ? record(state, id, JSON.stringify({ responses: [] }), { now: NOW }) : state;
}

function fill(debate) {
  let state = debate;
  if (state.stage === 'proposal') {
    for (const member of state.team) state = record(state, member.id, `proposta de ${member.id}`, { now: NOW });
  } else if (state.stage === 'critique') {
    for (const member of state.team) {
      const others = Object.values(state.labels).filter((label) => label !== state.labels[member.id]);
      state = record(state, member.id, critique(state.labels[member.id], others), { now: NOW });
    }
  } else if (state.stage === 'rebuttal') {
    for (const id of requiredAgents(state)) state = record(state, id, JSON.stringify({ responses: [] }), { now: NOW });
  } else if (state.stage === 'synthesis') {
    state = record(state, state.synthesizerId, 'síntese consolidada', { now: NOW });
  }
  return state;
}

/** Voto só de quem a etapa exige: o autor da síntese não vota (regra v5). */
function vote(state, map) {
  let next = state;
  const voters = requiredAgents(state);
  for (const [agent, value] of Object.entries(map)) {
    if (!voters.includes(agent)) {
      assert.throws(() => record(next, agent, JSON.stringify(value), { now: NOW }), /não pertence à etapa/);
      continue;
    }
    next = record(next, agent, JSON.stringify(value), { now: NOW });
  }
  return next;
}

test('parseCritique valida notas e objeções', () => {
  const ok = parseCritique(
    JSON.stringify({ scores: { P2: { precisao: 90 } }, objections: [{ id: 'o1', target: 'P2', claim: 'x', severity: 'blocking', type: 'fato' }] }),
  );
  assert.equal(ok.scores.P2.precisao, 90);
  assert.equal(ok.objections[0].severity, 'blocking');
  assert.throws(() => parseCritique('não é json'), /JSON/);
  assert.throws(() => parseCritique('{}'), /sem notas/);
});

test('parseRebuttal valida veredito e argumento', () => {
  const responses = parseRebuttal(JSON.stringify({ responses: [{ objection: 'o1', verdict: 'concede', argument: 'aceito' }] }));
  assert.equal(responses[0].verdict, 'concede');
  assert.throws(() => parseRebuttal(JSON.stringify({ responses: [{ objection: 'o1', verdict: 'talvez' }] })), /Réplica/);
});

test('cada um dos 10 modos gera prompt diferente', () => {
  const prompts = new Set();
  for (const mode of DEBATE_MODES) {
    const debate = createDebate('Objetivo', TEAM, { mode, idFactory: () => `m-${mode}`, now: NOW });
    const prompt = promptFor(debate, 'a');
    assert.ok(prompt.includes(`Modo: ${mode}`), mode);
    prompts.add(prompt);
  }
  assert.equal(prompts.size, DEBATE_MODES.length);
  assert.equal(DEBATE_MODES.length, 10);
});

test('fluxo completo chega a CONSENSUS sem auto-voto', () => {
  let state = createDebate('Objetivo', TEAM, { idFactory: () => 'm1', now: NOW });
  state = fill(state);
  state = advance(state, { now: NOW });
  state = fill(state);
  state = advance(state, { now: NOW });
  state = fill(state);
  state = advance(state, { now: NOW });
  assert.equal(state.stage, 'synthesis');
  state = fill(state);
  state = advance(state, { now: NOW });
  assert.equal(state.stage, 'vote');
  state = vote(state, {
    a: { approve: false, blocking: ['autor'], reason: 'não deveria contar' },
    b: { approve: true, blocking: [], reason: 'ok' },
    c: { approve: true, blocking: [], reason: 'ok' },
  });
  state = advance(state, { now: NOW });
  assert.equal(state.status, DEBATE_STATUS.CONSENSUS);
  assert.equal(state.agreement, 100);
  assert.equal(state.selfVote, false);
  assert.equal(state.scores.P1.criteria.precisao, 80);
});

test('objeção bloqueante defendida impede consenso e leva a DEADLOCK', () => {
  let state = createDebate('Objetivo', TEAM, { idFactory: () => 'm2', now: NOW, maxRounds: 3 });
  // rodada 1
  state = fill(state);
  state = advance(state, { now: NOW });
  state = record(state, 'a', JSON.stringify({ scores: { P2: { precisao: 70 } }, objections: [{ id: 'x', target: 'P2', claim: 'falta prova', severity: 'blocking', type: 'fato' }] }), { now: NOW });
  state = record(state, 'b', critique('P2', ['P1', 'P3']), { now: NOW });
  state = record(state, 'c', critique('P3', ['P1', 'P2']), { now: NOW });
  state = advance(state, { now: NOW });
  assert.equal(state.stage, 'rebuttal');
  state = rebutIfNeeded(state, 'a');
  state = record(state, 'b', JSON.stringify({ responses: [{ objection: state.objections[0].id, verdict: 'defend', argument: 'tenho prova' }] }), { now: NOW });
  state = rebutIfNeeded(state, 'c');
  state = advance(state, { now: NOW });
  state = fill(state);
  state = advance(state, { now: NOW });
  state = vote(state, {
    a: { approve: false, blocking: ['falta prova'], reason: 'autor' },
    b: { approve: false, blocking: ['falta prova'], reason: 'mantenho' },
    c: { approve: true, blocking: [], reason: 'ok' },
  });
  state = advance(state, { now: NOW });
  assert.equal(state.status, DEBATE_STATUS.RUNNING);
  assert.equal(state.round, 2);

  // rodada 2 replica a mesma objeção aberta
  state = fill(state);
  state = advance(state, { now: NOW });
  state = record(state, 'a', JSON.stringify({ scores: { P2: { precisao: 70 } }, objections: [{ id: 'x', target: 'P2', claim: 'falta prova', severity: 'blocking', type: 'fato' }] }), { now: NOW });
  state = record(state, 'b', critique('P2', ['P1', 'P3']), { now: NOW });
  state = record(state, 'c', critique('P3', ['P1', 'P2']), { now: NOW });
  state = advance(state, { now: NOW });
  state = rebutIfNeeded(state, 'a');
  state = record(state, 'b', JSON.stringify({ responses: [{ objection: state.objections.at(-1).id, verdict: 'defend', argument: 'de novo' }] }), { now: NOW });
  state = rebutIfNeeded(state, 'c');
  state = advance(state, { now: NOW });
  state = fill(state);
  state = advance(state, { now: NOW });
  state = vote(state, {
    a: { approve: false, blocking: [], reason: 'autor' },
    b: { approve: false, blocking: ['falta prova'], reason: 'mantenho' },
    c: { approve: true, blocking: [], reason: 'ok' },
  });
  state = advance(state, { now: NOW });
  assert.equal(state.status, DEBATE_STATUS.DEADLOCK);
});

test('prompt de crítica cabe no teto com propostas grandes', () => {
  let state = createDebate('Objetivo', TEAM, { idFactory: () => 'm3', now: NOW });
  for (const member of state.team) state = record(state, member.id, 'x'.repeat(8000), { now: NOW });
  state = advance(state, { now: NOW });
  const prompt = promptFor(state, 'a');
  assert.ok(prompt.length < DEBATE_LIMITS.promptChars + 2500, `prompt ${prompt.length}`);
  assert.ok(prompt.includes('[truncado]'));
});

test('brainstorm encerra na síntese com ranking, sem votação', () => {
  let state = createDebate('Objetivo', TEAM, { mode: 'brainstorm', idFactory: () => 'm4', now: NOW });
  for (const stage of ['proposal', 'critique', 'rebuttal']) {
    state = fill(state);
    state = advance(state, { now: NOW });
  }
  state = fill(state);
  state = advance(state, { now: NOW });
  // Sem votação não há consenso a declarar: o motor encerra como COMPLETED.
  assert.equal(state.status, DEBATE_STATUS.COMPLETED);
  assert.equal(state.agreement, null);
  assert.ok(Array.isArray(state.ranking));
});

test('missing lista pendências da etapa', () => {
  const state = createDebate('Objetivo', TEAM, { idFactory: () => 'm5', now: NOW });
  assert.deepEqual(missing(state).sort(), ['a', 'b', 'c']);
});

/* ------------------------------------------------------------------ *
 * Zero Cost Lock
 * ------------------------------------------------------------------ */

test('modelo UNKNOWN é bloqueado', () => {
  let budget = createBudget({ limitUsd: 10, now: NOW });
  budget = registerModel(budget, { id: 'x', class: COST_CLASS.UNKNOWN }, NOW);
  assert.equal(canRun(budget, 'x').allowed, false);
  assert.throws(() => reserve(budget, { modelId: 'x', usd: 1, now: NOW }), /UNKNOWN/);
});

test('classificação vencida é bloqueada', () => {
  let budget = createBudget({ limitUsd: 10, now: NOW });
  budget = registerModel(budget, { id: 'f', class: COST_CLASS.FREE, source: 'docs', verifiedAt: NOW - 40 * 86400000 }, NOW);
  assert.equal(canRun(budget, 'f').reason, 'classificação vencida');
  assert.throws(() => reserve(budget, { modelId: 'f', usd: 1, now: NOW }), /vencida/);
});

test('pago exige autorização e respeita teto', () => {
  let budget = createBudget({ limitUsd: 10, now: NOW });
  budget = registerModel(budget, { id: 'p', class: COST_CLASS.PAID }, NOW);
  assert.throws(() => reserve(budget, { modelId: 'p', usd: 1, now: NOW }), /pago/);
  budget = { ...budget, allowPaid: true, maxPaidUsd: 5 };
  const { budget: reserved } = reserve(budget, { modelId: 'p', usd: 2, now: NOW });
  assert.throws(() => reserve(reserved, { modelId: 'p', usd: 4, now: NOW }), /Teto pago/);
});

test('reservas concorrentes não estouram o orçamento', () => {
  let budget = createBudget({ limitUsd: 10, now: NOW });
  budget = registerModel(budget, { id: 'f', class: COST_CLASS.FREE, source: 'docs', verifiedAt: NOW }, NOW);
  const first = reserve(budget, { modelId: 'f', usd: 4, now: NOW });
  const second = reserve(first.budget, { modelId: 'f', usd: 4, now: NOW });
  assert.throws(() => reserve(second.budget, { modelId: 'f', usd: 4, now: NOW }), /insuficiente/);
  assert.equal(second.budget.reservations.length, 2);
  const released = release(second.budget, second.reservation.id, NOW);
  assert.equal(snapshot(released).availableUsd, 6);
});

test('commit conta o consumo real e libera o restante', () => {
  let budget = createBudget({ limitUsd: 10, now: NOW });
  budget = registerModel(budget, { id: 'f', class: COST_CLASS.FREE, source: 'docs', verifiedAt: NOW }, NOW);
  const { budget: reserved, reservation } = reserve(budget, { modelId: 'f', usd: 5, now: NOW });
  const closed = commit(reserved, reservation.id, 1.25, NOW);
  assert.equal(snapshot(closed).spentUsd, 1.25);
  assert.equal(snapshot(closed).reservedUsd, 0);
  assert.equal(snapshot(closed).availableUsd, 8.75);
});
