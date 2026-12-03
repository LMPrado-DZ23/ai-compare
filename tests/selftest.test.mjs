import test from 'node:test';
import assert from 'node:assert/strict';

import { verdictFor, summarize, chunk, VERDICTS } from '../src/core/selftest.js';

const ready = { hasComposer: true };

test('aprova só com iframe carregado, envio e resposta "ok" capturada', () => {
  assert.equal(verdictFor({ frameLoaded: true, ready, status: 'done', text: 'ok' }), VERDICTS.APPROVED);
  assert.equal(verdictFor({ frameLoaded: true, ready, status: 'done', text: 'OK!' }), VERDICTS.APPROVED);
});

test('iframe que não carregou nunca é aprovado, mesmo com texto', () => {
  assert.equal(verdictFor({ frameLoaded: false, ready, status: 'done', text: 'ok' }), VERDICTS.NOT_EMBEDDED);
  assert.equal(verdictFor({ frameLoaded: true, ready: null, status: 'done', text: 'ok' }), VERDICTS.NOT_EMBEDDED);
});

test('capturar a página inteira não conta como resposta', () => {
  const page = `Bem-vindo! ${'menu '.repeat(200)} ok`;
  assert.equal(verdictFor({ frameLoaded: true, ready, status: 'done', text: page }), VERDICTS.WRONG_ANSWER);
  assert.equal(verdictFor({ frameLoaded: true, ready, status: 'done', text: 'Olá, como posso ajudar?' }), VERDICTS.WRONG_ANSWER);
});

test('sem campo de texto e sem resposta são casos distintos', () => {
  assert.equal(verdictFor({ frameLoaded: true, ready: { hasComposer: false }, status: 'pending', text: '' }), VERDICTS.NO_COMPOSER);
  assert.equal(verdictFor({ frameLoaded: true, ready, status: 'error', error: 'campo de texto não encontrado' }), VERDICTS.NO_COMPOSER);
  assert.equal(verdictFor({ frameLoaded: true, ready, status: 'capturing', text: '' }), VERDICTS.NO_ANSWER);
  assert.equal(verdictFor({ frameLoaded: true, ready, status: 'error', error: 'timeout' }), VERDICTS.ERROR);
});

test('resumo conta aprovadas e lotes respeitam o tamanho', () => {
  const sum = summarize([{ verdict: VERDICTS.APPROVED }, { verdict: VERDICTS.NOT_EMBEDDED }, { verdict: VERDICTS.APPROVED }]);
  assert.equal(sum.approved, 2);
  assert.equal(sum.counts[VERDICTS.NOT_EMBEDDED], 1);
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});
