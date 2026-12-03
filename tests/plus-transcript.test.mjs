import test from 'node:test';
import assert from 'node:assert/strict';
import { chatEntry, finalEntry, findRecord } from '../src/plus/core/transcript.js';

test('proposta vira mensagem com autor e rotulo', () => {
  const entry = chatEntry({ stage: 'proposal', agentId: 'a', round: 1, text: 'minha proposta' }, 'ChatGPT');
  assert.equal(entry.who, 'ChatGPT');
  assert.equal(entry.label, 'Proposta');
  assert.equal(entry.body, 'minha proposta');
});

test('critica lista objecoes com severidade e nao executa HTML', () => {
  const raw = JSON.stringify({
    scores: {},
    objections: [{ id: 'o1', target: 'P1', claim: '<img src=x onerror=alert(1)>', severity: 'blocking', type: 'segurança' }],
  });
  const entry = chatEntry({ stage: 'critique', agentId: 'b', round: 2, text: raw }, 'Claude');
  assert.match(entry.body, /blocking/);
  assert.match(entry.body, /<img src=x/);
  assert.equal(entry.key, '2:critique:b');
});

test('replica e voto sao resumidos', () => {
  const rebut = chatEntry({
    stage: 'rebuttal',
    agentId: 'a',
    round: 2,
    text: JSON.stringify({ responses: [{ objection: 'o1', verdict: 'concede', argument: 'aceito' }] }),
  }, 'A');
  assert.match(rebut.body, /concede/);
  const vote = chatEntry({ stage: 'vote', agentId: 'c', round: 2, text: JSON.stringify({ approve: true, reason: 'ok', blocking: [] }) }, 'C');
  assert.match(vote.body, /Aprova/);
});

test('encontra registro pelo campo agent (nao agentId) — regressao', () => {
  const records = [
    { agent: 'a', stage: 'proposal', round: 1, text: 'um' },
    { agent: 'b', stage: 'critique', round: 1, text: 'dois' },
    { agent: 'a', stage: 'proposal', round: 2, text: 'tres' },
  ];
  assert.equal(findRecord(records, { agentId: 'a', stage: 'proposal', round: 2 })?.text, 'tres');
  assert.equal(findRecord(records, { agentId: 'c', stage: 'proposal', round: 1 }), null);
  assert.equal(findRecord(records, { agentId: 'b', stage: 'proposal', round: 1 }), null);
});

test('JSON invalido e mantido como texto e final resume status', () => {
  const entry = chatEntry({ stage: 'critique', agentId: 'x', round: 1, text: 'sem json' }, 'X');
  assert.equal(entry.body, 'sem json');
  const final = finalEntry({ status: 'CONSENSUS', agreement: 100, synthesis: 'resposta final' });
  assert.match(final.body, /CONSENSUS/);
  assert.match(final.body, /100%/);
  assert.match(final.body, /resposta final/);
});
