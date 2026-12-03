import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_TEMPLATE_ID, TEMPLATES, buildAnalysisPrompt, getTemplate, renderPrompt, validateTemplates } from '../src/core/prompts.js';

test('existem quatro modelos com id unico e {input}', () => {
  assert.equal(TEMPLATES.length, 4);
  assert.deepEqual(validateTemplates(TEMPLATES), []);
  for (const template of TEMPLATES) assert.ok(template.prompt.includes('{input}'));
  assert.ok(TEMPLATES.some((template) => template.id === DEFAULT_TEMPLATE_ID));
});

test('renderPrompt troca {input} sem mexer no resto', () => {
  assert.equal(renderPrompt('antes {input} depois', 'X'), 'antes X depois');
  assert.equal(renderPrompt('{input}{input}', 'a'), 'aa');
  assert.equal(renderPrompt('sem placeholder', 'a'), 'sem placeholder');
});

test('buildAnalysisPrompt usa o template pedido', () => {
  const built = buildAnalysisPrompt('geo', 'CONTEUDO');
  assert.equal(built.templateId, 'geo');
  assert.ok(built.text.includes('CONTEUDO'));
  assert.ok(!built.text.includes('{input}'));
});

test('id desconhecido cai no default', () => {
  assert.equal(getTemplate('nao-existe').id, DEFAULT_TEMPLATE_ID);
  assert.equal(buildAnalysisPrompt('nao-existe', 'x').templateId, DEFAULT_TEMPLATE_ID);
});

test('validateTemplates aponta defeitos', () => {
  const issues = validateTemplates([
    { id: 'A', name: '', prompt: 'sem marcador' },
    { id: 'A', name: 'dup', prompt: '{input}' }
  ]);
  assert.ok(issues.some((issue) => issue.includes('id invalido')));
  assert.ok(issues.some((issue) => issue.includes('nome vazio')));
  assert.ok(issues.some((issue) => issue.includes('{input}')));
  assert.ok(issues.some((issue) => issue.includes('duplicado')));
  assert.deepEqual(validateTemplates([]), ['nenhum template']);
});
