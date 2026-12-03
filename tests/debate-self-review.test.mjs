import test from 'node:test';
import assert from 'node:assert/strict';

import { createDebate, record, advance } from '../src/plus/core/debate.js';

/**
 * Regressão achada com modelos reais (Ollama qwen2.5vl:3b): o participante
 * apontou objeção para a própria proposta e o motor abortava o debate inteiro.
 */
test('crítica sobre a própria proposta é descartada sem derrubar o debate', () => {
  let debate = createDebate('Qual banco usar?', [
    { id: 'a', role: 'Orquestrador' },
    { id: 'b', role: 'Code Reviewer' }
  ], { maxRounds: 1, idFactory: () => 'd1' });
  debate = record(debate, 'a', 'Proposta A: PostgreSQL.');
  debate = record(debate, 'b', 'Proposta B: SQLite.');
  debate = advance(debate);
  assert.equal(debate.stage, 'critique');

  // P1 = a. "a" nota e objeta a si mesmo e também a P2.
  debate = record(
    debate,
    'a',
    JSON.stringify({
      scores: { P1: { precisao: 100 }, P2: { precisao: 60 } },
      objections: [
        { id: 'x', target: 'P1', claim: 'Minha proposta é ótima.', severity: 'blocking' },
        { id: 'y', target: 'P2', claim: 'SQLite não escala para escrita concorrente.', severity: 'major' }
      ]
    })
  );
  debate = record(debate, 'b', JSON.stringify({ scores: { P1: { precisao: 80 } }, objections: [] }));
  debate = advance(debate);

  assert.equal(debate.stage, 'rebuttal');
  assert.equal(debate.selfReviewDiscarded, 2, 'nota e objeção sobre si mesmo descartadas');
  assert.deepEqual(debate.objections.map((item) => item.target), ['P2']);
  assert.equal(debate.scores.P1.criteria.precisao, 80, 'a autoavaliação de 100 não entra na média');
  assert.equal(debate.scores.P2.criteria.precisao, 60);
});

test('réplica com id curto casa com a objeção; id desconhecido é ignorado sem conceder', () => {
  let debate = createDebate('Qual banco usar?', [
    { id: 'a', role: 'Orquestrador' },
    { id: 'b', role: 'Code Reviewer' }
  ], { maxRounds: 1, idFactory: () => 'd2' });
  debate = record(debate, 'a', 'Proposta A: PostgreSQL.');
  debate = record(debate, 'b', 'Proposta B: SQLite.');
  debate = advance(debate);
  debate = record(debate, 'a', JSON.stringify({ objections: [{ id: 'o1', target: 'P2', claim: 'SQLite trava em escrita concorrente.', severity: 'blocking' }] }));
  debate = record(debate, 'b', JSON.stringify({ objections: [{ id: 'o1', target: 'P1', claim: 'Postgres pesa para 1 dev.', severity: 'minor' }] }));
  debate = advance(debate);
  assert.equal(debate.stage, 'rebuttal');
  assert.deepEqual(debate.objections.map((item) => item.id).sort(), ['1-a-o1', '1-b-o1']);

  // "b" concede usando o id curto; "a" responde a uma objeção que não existe.
  debate = record(debate, 'b', JSON.stringify({ responses: [{ objection: 'o1', verdict: 'concede', argument: 'Procede.' }] }));
  debate = record(debate, 'a', JSON.stringify({ responses: [{ objection: 'o9', verdict: 'concede', argument: '?' }] }));
  debate = advance(debate);

  assert.equal(debate.stage, 'synthesis');
  const byId = Object.fromEntries(debate.objections.map((item) => [item.id, item.status]));
  assert.equal(byId['1-a-o1'], 'conceded', 'b concedeu a objeção contra P2 com id curto');
  assert.equal(byId['1-b-o1'], 'open', 'resposta a id inexistente não fecha nada');
  assert.equal(debate.rebuttalIgnored, 1);
  assert.equal(debate.openBlocking, 0);
});

test('o prompt de réplica não ensina um id que não existe', async () => {
  const { promptFor } = await import('../src/plus/core/debate.js');
  let debate = createDebate('X', [{ id: 'a', role: 'Orquestrador' }, { id: 'b', role: 'Code Reviewer' }], { maxRounds: 1, idFactory: () => 'd3' });
  debate = advance(record(record(debate, 'a', 'Proposta A longa.'), 'b', 'Proposta B longa.'));
  debate = record(debate, 'a', JSON.stringify({ objections: [{ id: 'o1', target: 'P2', claim: 'Falha.', severity: 'minor' }] }));
  debate = advance(record(debate, 'b', JSON.stringify({ scores: { P1: { precisao: 70 } } })));
  const prompt = promptFor(debate, 'b');
  assert.match(prompt, /1-a-o1 \[minor/);
  assert.doesNotMatch(prompt, /"objection":"o1"/);
});

test('veredito da réplica aceita pt-BR, mas não palavra solta', async () => {
  const { parseRebuttal } = await import('../src/plus/core/debate.js');
  const parsed = parseRebuttal(JSON.stringify({ responses: [
    { objection: 'o1', verdict: 'Concedo' },
    { objection: 'o2', verdict: 'parcial' },
    { objection: 'o3', verdict: 'DEFENDO' }
  ] }));
  assert.deepEqual(parsed.map((item) => item.verdict), ['concede', 'partial', 'defend']);
  assert.throws(() => parseRebuttal(JSON.stringify({ responses: [{ objection: 'o1', verdict: 'talvez' }] })), /veredito/);
});

test('só replica quem tem objeção aberta contra si', async () => {
  const { requiredAgents } = await import('../src/plus/core/debate.js');
  let debate = createDebate('X', [
    { id: 'a', role: 'Orquestrador' },
    { id: 'b', role: 'Code Reviewer' },
    { id: 'c', role: 'QA Engineer' }
  ], { maxRounds: 1, idFactory: () => 'd4' });
  for (const id of ['a', 'b', 'c']) debate = record(debate, id, `Proposta ${id} completa.`);
  debate = advance(debate);
  debate = record(debate, 'a', JSON.stringify({ objections: [{ id: 'o1', target: 'P2', claim: 'Falta teste.', severity: 'major' }] }));
  debate = record(debate, 'b', JSON.stringify({ scores: { P1: { precisao: 70 } } }));
  debate = record(debate, 'c', JSON.stringify({ scores: { P1: { precisao: 75 } } }));
  debate = advance(debate);
  assert.equal(debate.stage, 'rebuttal');
  assert.deepEqual(requiredAgents(debate), ['b']);
  assert.throws(() => record(debate, 'a', '{"responses":[]}'), /não pertence à etapa/);
});
