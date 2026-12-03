import test from 'node:test';
import assert from 'node:assert/strict';

import { buildTimelineMarkdown, summarizeRun, timelineEntries } from '../src/core/timeline.js';

const run = {
  prompt: 'Qual o melhor banco digital?',
  createdAt: Date.UTC(2026, 11, 2, 12, 0, 0),
  panels: [
    { name: 'ChatGPT', status: 'done', text: 'Resposta A', shareUrl: 'https://chatgpt.com/share/x' },
    { name: 'Gemini', status: 'error', text: '', error: 'login exigido' }
  ],
  analysis: 'Resumo final'
};

test('timelineEntries normaliza paineis', () => {
  const entries = timelineEntries(run);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0], {
    index: 1,
    name: 'ChatGPT',
    status: 'done',
    text: 'Resposta A',
    shareUrl: 'https://chatgpt.com/share/x',
    error: '',
    chars: 10
  });
  assert.equal(entries[1].status, 'error');
  assert.deepEqual(timelineEntries(null), []);
});

test('buildTimelineMarkdown inclui link, falha e analise', () => {
  const md = buildTimelineMarkdown(run);
  assert.match(md, /^# Qual o melhor banco digital\?/);
  assert.match(md, /## ChatGPT\nLink: https:\/\/chatgpt\.com\/share\/x\n\nResposta A/);
  assert.match(md, /## Gemini/);
  assert.match(md, /sem resposta: login exigido/);
  assert.match(md, /## Análise/);
  assert.match(md, /Resumo final/);
  assert.ok(md.endsWith('\n'));
});

test('buildTimelineMarkdown tolera execucao vazia', () => {
  const md = buildTimelineMarkdown(null);
  assert.match(md, /# \(sem pergunta\)/);
});

test('summarizeRun conta respostas, links e tamanho', () => {
  const summary = summarizeRun(run);
  assert.equal(summary.total, 2);
  assert.equal(summary.done, 1);
  assert.equal(summary.withShareLink, 1);
  assert.equal(summary.chars, 10);
  assert.equal(summary.hasAnalysis, true);
});
