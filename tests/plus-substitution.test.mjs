import test from 'node:test';
import assert from 'node:assert/strict';
import { createDebate, record, substituteAgent, DEBATE_STATUS } from '../src/plus/core/debate.js';

const TEAM = [
  { id: 'a', role: 'Tech Lead' },
  { id: 'b', role: 'Security Engineer' },
  { id: 'c', role: 'QA Engineer' },
];
const NOW = 1_800_000_000_000;

test('substitui participante preservando registros, rotulo e sintetizador', () => {
  let debate = createDebate('Objetivo', TEAM, { idFactory: () => 'm1', now: NOW });
  debate = record(debate, 'a', 'proposta de a', { now: NOW });
  debate = { ...debate, synthesizerId: 'b' };
  const next = substituteAgent(debate, 'b', { id: 'x', role: 'QA Engineer' }, { now: NOW + 1 });
  assert.equal(next.team.length, 3);
  assert.equal(next.team.find((member) => member.id === 'x').role, 'QA Engineer');
  assert.equal(next.labels.b, debate.labels.b, 'rotulo historico do substituido permanece anonimo');
  assert.notEqual(next.labels.x, next.labels.b, 'substituto nao colide com o rotulo historico');
  assert.match(next.labels.x, /^P\d+$/);
  assert.deepEqual(next.records, debate.records, 'registros não podem ser apagados');
  assert.equal(next.synthesizerId, 'x', 'sintetizador substituído');
  assert.equal(next.substitutions[0].from, 'b');
  assert.equal(next.substitutions[0].to, 'x');
  assert.equal(next.substitutions[0].historyLabel, debate.labels.b);
});

test('rejeita substituicao invalida e apos a sintese', () => {
  const debate = createDebate('Objetivo', TEAM, { idFactory: () => 'm1', now: NOW });
  assert.throws(() => substituteAgent(debate, 'a', { id: 'a' }), /já participa/);
  assert.throws(() => substituteAgent(debate, 'z', { id: 'x' }), /não encontrado/);
  assert.throws(() => substituteAgent(debate, 'a', { id: 'x', role: 'Xyz' }), /Papel inválido/);
  const voting = { ...debate, stage: 'vote' };
  assert.throws(() => substituteAgent(voting, 'a', { id: 'x' }), /após a síntese/);
  const ended = { ...debate, status: DEBATE_STATUS.CONSENSUS };
  assert.throws(() => substituteAgent(ended, 'a', { id: 'x' }), /em andamento/);
});
