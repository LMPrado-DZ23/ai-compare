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

test('Super Consensus com 2 participantes é recusado na criação (não teria revisores independentes)', () => {
  assert.throws(() => createDebate('X', TEAM3.slice(0, 2), { mode: 'super', maxRounds: 1, idFactory: () => 'v3' }), /ao menos 3 participantes/);
  let state = toVote(createDebate('X', TEAM3, { mode: 'super', maxRounds: 1, idFactory: () => 'v3b' }));
  assert.deepEqual(requiredAgents(state).sort(), ['b', 'c']);
  for (const id of requiredAgents(state)) state = record(state, id, JSON.stringify({ approve: true, blocking: [], reason: 'ok' }));
  state = advance(state);
  assert.equal(state.status, DEBATE_STATUS.CONSENSUS, 'com 2 revisores independentes o Super pode concluir');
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
  assert.equal(state.invalidTargetDiscarded, 1);
  assert.equal(state.selfReviewDiscarded, 0, 'alvo inexistente não é autoavaliação');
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

test('estado corrompido sem votantes nunca vira consenso', () => {
  let state = toVote(createDebate('X', TEAM3.slice(0, 2), { maxRounds: 1, idFactory: () => 'v8' }));
  state = record(state, 'b', JSON.stringify({ approve: true, blocking: [], reason: 'ok' }));
  // Corrompe: o único votante some do time antes da apuração.
  const corrupted = { ...state, team: state.team.filter((member) => member.id === state.synthesizerId) };
  const result = advance(corrupted);
  assert.notEqual(result.status, DEBATE_STATUS.CONSENSUS);
  assert.equal(result.agreement, 0);
});

test('objeção contra quem foi eliminado não passa a apontar para outro participante', () => {
  const team = [...TEAM3, { id: 'd', role: 'Tech Lead' }];
  let state = createDebate('X', team, { mode: 'competition', maxRounds: 3, idFactory: () => 'v9' });
  for (const member of state.team) state = record(state, member.id, 'Proposta ' + member.id + '.');
  state = advance(state);
  const critique = (scores, objections = []) => JSON.stringify({ scores, objections });
  // b (P2) sai com a pior nota; existe objeção aberta CONTRA b.
  state = record(state, 'a', critique({ P2: { precisao: 10 }, P3: { precisao: 90 }, P4: { precisao: 80 } }, [{ id: 'x', target: 'P2', claim: 'Errado.', severity: 'major' }]));
  state = record(state, 'b', critique({ P1: { precisao: 90 }, P3: { precisao: 90 }, P4: { precisao: 80 } }));
  state = record(state, 'c', critique({ P1: { precisao: 90 }, P2: { precisao: 10 }, P4: { precisao: 80 } }));
  state = record(state, 'd', critique({ P1: { precisao: 90 }, P2: { precisao: 10 }, P3: { precisao: 90 } }));
  state = advance(state);
  state = record(state, 'b', JSON.stringify({ responses: [{ objection: 'x', verdict: 'defend', argument: 'mantenho' }] }));
  state = advance(state);
  state = record(state, state.synthesizerId, 'Síntese.');
  state = advance(state);
  // Um veto força a rodada 2, onde a competição elimina o pior (b).
  const [first, ...rest] = requiredAgents(state);
  state = record(state, first, JSON.stringify({ approve: false, blocking: ['falta prova'], reason: 'veto' }));
  for (const id of rest) state = record(state, id, JSON.stringify({ approve: true, blocking: [], reason: 'ok' }));
  state = advance(state);

  assert.equal(state.round, 2);
  assert.ok(!state.team.some((member) => member.id === 'b'));
  const against = state.objections.find((item) => item.id.endsWith('-x'));
  assert.equal(against.target, 'eliminado:P2');
  assert.equal(against.status, 'withdrawn');
  assert.ok(!Object.values(state.labels).includes(against.target));
  assert.ok(state.openObjections.every((item) => Object.values(state.labels).includes(item.target)));
});

test('segunda eliminação não acumula prefixo e o impasse usa os rótulos novos', () => {
  const team = [...TEAM3, { id: 'd', role: 'Tech Lead' }, { id: 'e', role: 'QA Engineer' }];
  let state = createDebate('X', team, { mode: 'competition', maxRounds: 4, idFactory: () => 'v10' });
  const playRound = (worstLabel) => {
    for (const member of state.team) state = record(state, member.id, 'Proposta ' + member.id + '.');
    state = advance(state);
    const labels = Object.values(state.labels);
    for (const member of state.team) {
      const own = state.labels[member.id];
      const scores = Object.fromEntries(labels.filter((l) => l !== own).map((l) => [l, { precisao: l === worstLabel ? 5 : 90 }]));
      const objections = own === labels[0] && worstLabel !== labels[0] ? [{ id: 'k', target: worstLabel, claim: 'Fraca.', severity: 'major' }] : [];
      state = record(state, member.id, JSON.stringify({ scores, objections }));
    }
    state = advance(state);
    for (const id of requiredAgents(state)) state = record(state, id, JSON.stringify({ responses: [] }));
    state = advance(state);
    state = record(state, state.synthesizerId, 'Síntese.');
    state = advance(state);
    const [first, ...rest] = requiredAgents(state);
    state = record(state, first, JSON.stringify({ approve: false, blocking: ['ainda não'], reason: 'veto' }));
    for (const id of rest) state = record(state, id, JSON.stringify({ approve: true, blocking: [], reason: 'ok' }));
    state = advance(state);
  };
  playRound('P5');
  playRound('P4');
  assert.equal(state.round, 3);
  assert.ok(state.objections.every((item) => !String(item.target).startsWith('eliminado:eliminado:')));
});
