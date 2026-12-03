import test from 'node:test';
import assert from 'node:assert/strict';

import {
  aggregateMentionRate,
  analyzeBrand,
  analyzeRun,
  classifySentiment,
  extractCitations,
  findMentions,
  normalizeDomain,
  summarizeCitationDomains,
  wilsonInterval
} from '../src/core/geo.js';

test('findMentions respeita limite de palavra', () => {
  assert.deepEqual(findMentions('A Acme e boa', 'Acme'), [2]);
  assert.deepEqual(findMentions('unreliable nao conta', 'reliable'), []);
  assert.deepEqual(findMentions('Acme, Acme e Acme', 'Acme'), [0, 6, 13]);
  assert.deepEqual(findMentions('', 'Acme'), []);
});

test('sentimento classifica com negacao', () => {
  assert.equal(classifySentiment('nao recomendo este produto'), 'negative');
  assert.equal(classifySentiment('recomendo, excelente e confiavel'), 'positive');
  assert.equal(classifySentiment('depende do caso, se voce precisa'), 'conditional');
  assert.equal(classifySentiment('texto sem juizo de valor'), 'neutral');
});

test('analyzeBrand devolve posicao e contexto', () => {
  const result = analyzeBrand('Antes de tudo, a Acme lidera o mercado.', { name: 'Acme' });
  assert.equal(result.mentioned, true);
  assert.equal(result.mentionCount, 1);
  assert.ok(result.position > 0);
  assert.ok(result.context.includes('Acme'));
});

test('analyzeBrand marca ausencia', () => {
  const result = analyzeBrand('Fala de outras marcas.', { name: 'Acme' });
  assert.equal(result.mentioned, false);
  assert.equal(result.position, null);
  assert.equal(result.context, '');
});

test('Wilson devolve faixa valida', () => {
  assert.deepEqual(wilsonInterval(0, 0), [0, 0]);
  const [low, high] = wilsonInterval(10, 10);
  assert.ok(low > 0.6 && low < 1);
  assert.equal(high, 1);
  const [a, b] = wilsonInterval(1, 3);
  assert.ok(a < 1 / 3 && b > 1 / 3);
});

test('aggregateMentionRate conta e calcula IC', () => {
  const analyses = [
    { brandMentions: [{ brand: 'Acme', mentioned: true, sentiment: 'positive' }] },
    { brandMentions: [{ brand: 'Acme', mentioned: false, sentiment: 'neutral' }] }
  ];
  const result = aggregateMentionRate(analyses, 'Acme');
  assert.equal(result.total, 2);
  assert.equal(result.mentioned, 1);
  assert.equal(result.rate, 0.5);
  assert.equal(result.bySentiment.positive, 1);
  assert.ok(result.ci[0] < 0.5 && result.ci[1] > 0.5);
});

test('citacoes normalizam dominio e deduplicam', () => {
  assert.equal(normalizeDomain('https://www.exemplo.com/a'), 'exemplo.com');
  assert.equal(normalizeDomain('exemplo.com'), 'exemplo.com');
  assert.equal(normalizeDomain('nao-e-url'), '');
  const citations = extractCitations([
    { url: 'https://www.exemplo.com/a' },
    { url: 'https://exemplo.com/b' },
    { url: '' }
  ]);
  assert.equal(citations.length, 1);
  const summary = summarizeCitationDomains([{ url: 'https://a.com' }, { url: 'https://a.com/x' }, { url: 'https://b.com' }]);
  assert.deepEqual(summary, [{ domain: 'a.com', count: 2 }, { domain: 'b.com', count: 1 }]);
});

test('analyzeRun integra marca, concorrente e plataformas', () => {
  const run = {
    panels: [
      { name: 'ChatGPT', status: 'done', text: 'A Acme e lider. A Beta vem depois.' },
      { name: 'Gemini', status: 'done', text: 'Nao conheco essa marca.' },
      { name: 'Grok', status: 'error', text: '' }
    ]
  };
  const result = analyzeRun(run, { brand: 'Acme', competitors: ['Beta'] });
  assert.equal(result.aggregate.total, 2);
  assert.equal(result.aggregate.mentioned, 1);
  assert.equal(result.aggregate.rate, 0.5);
  assert.equal(result.competitors[0].name, 'Beta');
  assert.equal(result.competitors[0].mentioned, 1);
  assert.equal(result.panels.length, 2);
});
