import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRITERIA,
  ROLES,
  STAGES,
  abort,
  advance,
  createMission,
  isValidMission,
  missing,
  participants,
  parseVote,
  progress,
  promptFor,
  record,
} from '../src/plus/core/consensus.js';

let counter = 0;
const idFactory = () => `mission-${++counter}`;
const TEAM = [
  { id: 'chatgpt', role: 'Tech Lead' },
  { id: 'claude', role: 'Security Engineer' },
  { id: 'gemini', role: 'QA Engineer' },
];

function mission(overrides = {}) {
  return createMission('Definir a arquitetura do checkout', TEAM, {
    maxRounds: 2,
    target: 90,
    mode: 'consensus',
    idFactory,
    now: 1_700_000_000_000,
    ...overrides,
  });
}

function fill(missionState, text = 'resposta') {
  let next = missionState;
  for (const agent of participants(missionState)) {
    next = record(next, agent.id, `${text} de ${agent.id}`);
  }
  return next;
}

const VOTE_YES = JSON.stringify({ approve: true, blocking: [], reason: 'ok' });
const VOTE_NO = JSON.stringify({ approve: false, blocking: ['falta de teste'], reason: 'incompleto' });

test('createMission valida objetivo, equipe, rodadas, meta e modo', () => {
  assert.equal(mission().status, 'RUNNING');
  assert.equal(mission().round, 1);
  assert.equal(mission().stage, 'proposal');

  const invalid = [
    () => createMission('', TEAM, { idFactory }),
    () => createMission('   ', TEAM, { idFactory }),
    () => createMission('x'.repeat(12001), TEAM, { idFactory }),
    () => createMission('ok', [TEAM[0]], { idFactory }),
    () => createMission('ok', [...TEAM, ...TEAM, ...TEAM], { idFactory }),
    () => createMission('ok', [TEAM[0], TEAM[0]], { idFactory }),
    () => createMission('ok', [{ id: 'x', role: 'Papel inexistente' }, TEAM[0]], { idFactory }),
    () => createMission('ok', TEAM, { idFactory, maxRounds: 0 }),
    () => createMission('ok', TEAM, { idFactory, maxRounds: 11 }),
    () => createMission('ok', TEAM, { idFactory, target: 50 }),
    () => createMission('ok', TEAM, { idFactory, target: 101 }),
    () => createMission('ok', TEAM, { idFactory, mode: 'caos' }),
  ];
  for (const attempt of invalid) assert.throws(attempt);
});

test('participantes da fusão são apenas o orquestrador', () => {
  let state = mission();
  assert.deepEqual(participants(state).map((agent) => agent.id), ['chatgpt', 'claude', 'gemini']);
  state = fill(state);
  state = advance(state);
  assert.equal(state.stage, 'review');
  state = fill(state);
  state = advance(state);
  assert.equal(state.stage, 'fusion');
  assert.deepEqual(participants(state).map((agent) => agent.id), ['chatgpt']);
});

test('prompt inclui protocolo, papel, critérios e dados da etapa', () => {
  let state = mission();
  const first = promptFor(state, 'claude');
  assert.match(first, /Protocolo DZ23/);
  assert.match(first, /Papel: Security Engineer/);
  assert.match(first, new RegExp(String(CRITERIA.precisao)));
  assert.match(first, /checkout/);
  assert.match(first, /Dados a analisar/);

  state = fill(state, 'proposta privada');
  state = advance(state);
  const review = promptFor(state, 'gemini');
  assert.match(review, /propostas anônimas/i);
  assert.ok(!review.includes('proposta privada de chatgpt'));
  assert.match(review, /P1/);
});

test('promptFor rejeita participante fora da etapa', () => {
  let state = mission();
  for (const agent of participants(state)) state = record(state, agent.id, 'ok');
  state = advance(state);
  state = fill(state);
  state = advance(state);
  assert.throws(() => promptFor(state, 'claude'), /não pertence/);
});

test('record é idempotente por participante, etapa e rodada', () => {
  let state = mission();
  state = record(state, 'chatgpt', 'primeira');
  state = record(state, 'chatgpt', 'segunda');
  assert.equal(state.records.length, 1);
  assert.equal(state.records[0].text, 'segunda');
  assert.throws(() => record(state, 'chatgpt', '   '), /vazia/);
  assert.throws(() => record(state, 'chatgpt', 'x'.repeat(30001)), /acima/);
  assert.throws(() => record(state, 'desconhecido', 'ok'), /inválido/);
});

test('record em etapa de voto exige JSON válido', () => {
  let state = mission();
  state = fill(state);
  state = advance(state);
  state = fill(state);
  state = advance(state);
  state = record(state, 'chatgpt', 'síntese');
  state = advance(state);
  assert.equal(state.stage, 'vote');
  assert.throws(() => record(state, 'claude', 'achei bom'), /Voto inválido/);
  state = record(state, 'claude', VOTE_YES);
  assert.equal(state.records.at(-1).stage, 'vote');
});

test('parseVote aceita JSON puro e com cerca markdown', () => {
  assert.deepEqual(parseVote(VOTE_YES), { approve: true, blocking: [], reason: 'ok' });
  assert.deepEqual(parseVote('```json\n' + VOTE_YES + '\n```'), { approve: true, blocking: [], reason: 'ok' });
  assert.throws(() => parseVote('não é json'), /Voto inválido/);
  assert.throws(() => parseVote(JSON.stringify({ approve: 'sim', blocking: [], reason: 'x' })), /approve/);
  assert.throws(() => parseVote(JSON.stringify({ approve: true, blocking: 'x', reason: 'x' })), /blocking/);
  assert.throws(() => parseVote(JSON.stringify({ approve: true, blocking: [], reason: ' ' })), /reason/);
});

test('advance exige todas as respostas da etapa', () => {
  let state = mission();
  assert.throws(() => advance(state), /Faltam respostas/);
  state = record(state, 'chatgpt', 'ok');
  assert.deepEqual(missing(state).map((agent) => agent.id), ['claude', 'gemini']);
  assert.throws(() => advance(state), /Faltam respostas/);
  state = fill(state);
  assert.equal(missing(state).length, 0);
  assert.equal(advance(state).stage, 'review');
});

test('votação unânime atinge consenso', () => {
  let state = mission();
  state = fill(state);
  state = advance(state);
  state = fill(state);
  state = advance(state);
  state = record(state, 'chatgpt', 'síntese final');
  state = advance(state);
  for (const agent of participants(state)) state = record(state, agent.id, VOTE_YES);
  state = advance(state);
  assert.equal(state.status, 'CONSENSUS');
  assert.equal(state.agreement, 100);
});

test('objeção bloqueante impede consenso mesmo com maioria', () => {
  let state = mission();
  state = fill(state);
  state = advance(state);
  state = fill(state);
  state = advance(state);
  state = record(state, 'chatgpt', 'síntese final');
  state = advance(state);
  state = record(state, 'chatgpt', VOTE_YES);
  state = record(state, 'claude', VOTE_NO);
  state = record(state, 'gemini', VOTE_YES);
  state = advance(state);
  assert.equal(state.status, 'RUNNING');
  assert.equal(state.round, 2);
  assert.equal(state.stage, 'proposal');
  assert.equal(state.agreement, 50);
  assert.equal(state.selfVote, false);
  assert.equal(state.blocked, undefined);
});

test('meta não atingida inicia nova rodada e limite encerra em PARTIAL', () => {
  let state = mission();
  state = fill(state);
  state = advance(state);
  state = fill(state);
  state = advance(state);
  state = record(state, 'chatgpt', 'síntese');
  state = advance(state);
  for (const agent of participants(state)) state = record(state, agent.id, VOTE_NO);
  state = advance(state);
  assert.equal(state.status, 'RUNNING');
  assert.equal(state.round, 2);

  state = fill(state, 'rodada 2');
  state = advance(state);
  state = fill(state, 'revisão 2');
  state = advance(state);
  state = record(state, 'chatgpt', 'síntese 2');
  state = advance(state);
  for (const agent of participants(state)) state = record(state, agent.id, VOTE_NO);
  state = advance(state);
  assert.equal(state.status, 'PARTIAL');
  assert.equal(state.blocked, true);
  assert.equal(state.round, 2);
});

test('progress e abort funcionam', () => {
  let state = mission();
  assert.deepEqual(progress(state), { total: 3, done: 0, percent: 0 });
  state = record(state, 'chatgpt', 'ok');
  assert.deepEqual(progress(state), { total: 3, done: 1, percent: 33 });
  const stopped = abort(state);
  assert.equal(stopped.status, 'ABORTED');
  assert.throws(() => record(stopped, 'claude', 'ok'), /não está ativa/);
  assert.throws(() => advance(stopped), /não está ativa/);
  assert.equal(abort(stopped), stopped);
});

test('isValidMission aceita missão real e rejeita lixo', () => {
  const state = mission();
  assert.equal(isValidMission(state), true);
  assert.equal(isValidMission(null), false);
  assert.equal(isValidMission({}), false);
  assert.equal(isValidMission({ ...state, stage: 'inventado' }), false);
  assert.equal(isValidMission({ ...state, status: 'ZUMBI' }), false);
  assert.equal(isValidMission({ ...state, team: [] }), false);
  assert.equal(isValidMission({ ...state, round: 0 }), false);
  assert.equal(isValidMission({ ...state, records: 'x' }), false);
});

test('slug de papéis e estágios permanece estável para a interface', () => {
  assert.deepEqual(STAGES, ['proposal', 'review', 'fusion', 'vote']);
  assert.equal(ROLES.length, 25);
  assert.ok(ROLES.includes('Orquestrador'));
});
