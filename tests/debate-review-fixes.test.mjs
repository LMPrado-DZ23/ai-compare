/**
 * Regressões dos achados da revisão independente (DeepSeek, 2026-12-03):
 * caminhos em que o debate podia declarar consenso falso ou travar.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createDebate,
  record,
  advance,
  requiredAgents,
  voterIds,
  normalizeSeverity,
  parseCritique,
  DEBATE_STATUS
} from '../src/plus/core/debate.js';

const TEAM3 = [
  { id: 'a', role: 'Orquestrador' },
  { id: 'b', role: 'Code Reviewer' },
  { id: 'c', role: 'QA Engineer' }
];

function toVote(debate, options = {}) {
  let state = debate;
  for (const member of state.team) state = record(state, member.id, `Proposta ${member.id} detalhada.`);
  state = advance(state);
  for (const member of state.team) {
    const other = Object.values(state.labels).find((label) => label !== state.labels[member.id]);
    state = record(state, member.id, JSON.stringify({ scores: { [other]: { precisao: 80 } }, objections: options.objections?.[member.id] ?? [] }));
  }
  state = advance(state);
  for (const id of requiredAgents(state)) state = record(state, id, JSON.stringify({ responses: [] }));
  state = advance(state);
  state = record(state, state.synthesizerId, 'Síntese consolidada.');
  return advance(state);
}

test('severidade em português ou caixa alta não vira "minor" em silêncio', () => {
  assert.equal(normalizeSeverity('bloqueante'), 'blocking');
  assert.equal(normalizeSeverity('BLOCKING'), 'blocking');
  assert.equal(normalizeSeverity('Grave'), 'major');
  assert.equal(normalizeSeverity('leve'), 'minor');
  assert.equal(normalizeSeverity(undefined), 'major');
  assert.equal(normalizeSeverity('catastrófica'), 'blocking', 'desconhecida vira bloqueante (falha segura)');
  const parsed = parseCritique(JSON.stringify({ objections: [{ id: 'x', target: 'P2', claim: 'Quebra produção.', severity: 'Bloqueante' }] }));
  assert.equal(parsed.objections[0].severity, 'blocking');
});

test('voto com bloqueio veta o consenso mesmo com maioria', () => {
  const team = [...TEAM3, { id: 'd', role: 'Tech Lead' }];
  let state = toVote(createDebate('X', team, { maxRounds: 1, target: 60, idFactory: () => 'v1' }));
  assert.equal(state.stage, 'vote');
  assert.deepEqual(requiredAgents(state).sort(), ['b', 'c', 'd']);
  state = record(state, 'b', JSON.stringify({ approve: true, blocking: [], reason: 'ok' }));
  state = record(state, 'c', JSON.stringify({ approve: true, blocking: [], reason: 'ok' }));
  state = record(state, 'd', JSON.stringify({ approve: false, blocking: ['perde dados'], reason: 'risco de perda' }));
  state = advance(state);
  assert.notEqual(state.status, DEBATE_STATUS.CONSENSUS, '2 de 3 com meta 60 não pode atropelar um veto');
  assert.deepEqual(state.vetoes, ['d']);
});

test('quem escreveu a síntese não é chamado a votar', () => {
  const state = toVote(createDebate('X', TEAM3, { maxRounds: 1, idFactory: () => 'v2' }));
  assert.deepEqual(voterIds(state).sort(), ['b', 'c']);
  assert.throws(() => record(state, 'a', JSON.stringify({ approve: true, blocking: [], reason: 'meu' })), /não pertence/);
});

test('Super Consensus com 2 participantes não aprova a própria síntese', () => {
  let state = toVote(createDebate('X', TEAM3.slice(0, 2), { mode: 'super', maxRounds: 1, idFactory: () => 'v3' }));
  for (const id of requiredAgents(state)) state = record(state, id, JSON.stringify({ approve: true, blocking: [], reason: 'ok' }));
  state = advance(state);
  assert.notEqual(state.status, DEBATE_STATUS.CONSENSUS);
  assert.equal(state.superWithoutReviewers, true);
});

test('modo sem votação termina COMPLETED e informa bloqueante aberta', () => {
  const state = toVote(
    createDebate('X', TEAM3, { mode: 'best', maxRounds: 1, idFactory: () => 'v4' }),
    { objections: { a: [{ id: 'o1', target: 'P2', claim: 'Inseguro.', severity: 'blocking' }] } }
  );
  assert.equal(state.status, DEBATE_STATUS.COMPLETED);
  assert.equal(state.agreement, null);
  assert.equal(state.openBlocking, 1);
});

test('objeção para participante inexistente é descartada, não trava o debate', () => {
  let state = createDebate('X', TEAM3, { maxRounds: 1, idFactory: () => 'v5' });
  for (const member of state.team) state = record(state, member.id, `Proposta ${member.id}.`);
  state = advance(state);
  state = record(state, 'a', JSON.stringify({ objections: [{ id: 'o1', target: 'P9', claim: 'Fantasma.', severity: 'blocking' }], scores: { P2: { precisao: 70 } } }));
  state = record(state, 'b', JSON.stringify({ scores: { P1: { precisao: 70 } } }));
  state = record(state, 'c', JSON.stringify({ scores: { P1: { precisao: 70 } } }));
  state = advance(state);
  assert.equal(state.objections.length, 0);
  assert.equal(state.selfReviewDiscarded, 1);
});

test('competição renumera rótulos sem trocar o dono das objeções', () => {
  const team = [...TEAM3, { id: 'd', role: 'Tech Lead' }];
  let state = createDebate('X', team, { mode: 'competition', maxRounds: 3, idFactory: () => 'v6' });
  for (const member of state.team) state = record(state, member.id, `Proposta ${member.id}.`);
  state = advance(state);
  // b (P2) recebe a pior nota e sai; a objeção aberta contra d (P4) precisa continuar sendo de d.
  const critique = (scores, objections = []) => JSON.stringify({ scores, objections });
  state = record(state, 'a', critique({ P2: { precisao: 10 }, P3: { precisao: 90 }, P4: { precisao: 80 } }, [{ id: 'o1', target: 'P4', claim: 'Falta prova.', severity: 'blocking' }]));
  state = record(state, 'b', critique({ P1: { precisao: 90 }, P3: { precisao: 90 }, P4: { precisao: 80 } }));
  state = record(state, 'c', critique({ P1: { precisao: 90 }, P2: { precisao: 10 }, P4: { precisao: 80 } }));
  state = record(state, 'd', critique({ P1: { precisao: 90 }, P2: { precisao: 10 }, P3: { precisao: 90 } }));
  state = advance(state);
  state = record(state, 'd', JSON.stringify({ responses: [{ objection: 'o1', verdict: 'defend', argument: 'tenho prova' }] }));
  state = advance(state);
  state = record(state, state.synthesizerId, 'Síntese.');
  state = advance(state);
  for (const id of requiredAgents(state)) state = record(state, id, JSON.stringify({ approve: true, blocking: [], reason: 'ok' }));
  state = advance(state);

  assert.equal(state.round, 2);
  assert.ok(!state.team.some((member) => member.id === 'b'), 'pior colocado sai');
  const objection = state.objections.find((item) => item.id.endsWith('-o1'));
  assert.equal(objection.target, state.labels.d, 'a objeção segue apontando para d com o rótulo novo');
});

test('com 2 participantes só o outro vota; o autor da síntese nunca aprova o próprio texto', () => {
  let state = toVote(createDebate('X', TEAM3.slice(0, 2), { maxRounds: 1, idFactory: () => 'v7' }));
  assert.deepEqual(requiredAgents(state), ['b']);
  assert.throws(() => record(state, 'a', JSON.stringify({ approve: true, blocking: [], reason: 'meu' })), /não pertence/);
  state = record(state, 'b', JSON.stringify({ approve: true, blocking: [], reason: 'revisei' }));
  state = advance(state);
  assert.equal(state.status, DEBATE_STATUS.CONSENSUS);
  assert.deepEqual(state.votes.map((vote) => vote.agent), ['b']);
});
