import test from 'node:test';
import assert from 'node:assert/strict';

import { ACTIONS, describePlan, normalizeSteps, resolveValue, submitPlan, validateProvider } from '../src/core/handlers.js';

test('normalizeSteps aceita o plano padrao de chat', () => {
  const { steps, issues } = normalizeSteps([
    { action: 'waitFor', selectors: ['#input'], timeoutMs: 5000 },
    { action: 'focus', selectors: ['#input'] },
    { action: 'setValue', selectors: ['#input'], value: 'prompt' },
    { action: 'triggerEvents', selectors: ['#input'], events: ['input', 'change'] },
    { action: 'submit', submitSelectors: ['#send'], strategies: ['button', 'enter'], success: { whenEditorEmpty: true, waitMs: 3000 } }
  ]);
  assert.deepEqual(issues, []);
  assert.equal(steps.length, 5);
  assert.equal(steps[0].timeoutMs, 5000);
  assert.equal(steps[3].events[1], 'change');
  assert.equal(steps[4].success.waitMs, 3000);
  assert.equal(steps[4].timeoutMs, 25000);
});

test('normalizeSteps rejeita acao desconhecida e wait invalido', () => {
  assert.deepEqual(normalizeSteps([]).issues, ['lista de passos vazia']);
  assert.ok(normalizeSteps([{ action: 'teleport' }]).issues[0].includes('desconhecida'));
  assert.ok(normalizeSteps([{ action: 'wait', durationMs: 999999 }]).issues[0].includes('durationMs'));
  assert.ok(normalizeSteps([{ action: 'focus' }]).issues[0].includes('sem selectors'));
});

test('normalizeSteps descarta estrategia de submit invalida e avisa', () => {
  const { steps, issues } = normalizeSteps([
    { action: 'submit', submitSelectors: ['#s'], strategies: ['button', 'magic'] }
  ]);
  assert.ok(issues.some((issue) => issue.includes('magic')));
  assert.deepEqual(steps[0].strategies, ['button']);
});

test('resolveValue troca {prompt} e respeita valor literal', () => {
  assert.equal(resolveValue('prompt', { prompt: 'oi' }), 'oi');
  assert.equal(resolveValue('{prompt}!', { prompt: 'oi' }), 'oi!');
  assert.equal(resolveValue('texto fixo', { prompt: 'oi' }), 'texto fixo');
  assert.equal(resolveValue('', { prompt: 'oi' }), '');
});

test('submitPlan filtra pelo que existe na pagina', () => {
  assert.deepEqual(submitPlan(['button', 'enter', 'form'], { button: true, form: true }), ['button', 'enter', 'form']);
  assert.deepEqual(submitPlan(['button', 'enter', 'form'], { button: false, form: false }), ['enter']);
  assert.deepEqual(submitPlan([], {}), ['button', 'enter']);
});

test('describePlan e legivel', () => {
  const plan = describePlan({
    steps: [
      { action: 'waitFor', selectors: ['#i'] },
      { action: 'setValue', selectors: ['#i'], value: 'prompt' },
      { action: 'submit', submitSelectors: ['#s'], strategies: ['button', 'enter'] }
    ]
  });
  assert.equal(plan.length, 3);
  assert.match(plan[2], /submit \(button → enter\)/);
});

test('ACTIONS cobre o que o content script executa', () => {
  for (const action of ['waitFor', 'focus', 'setValue', 'triggerEvents', 'submit', 'paste', 'wait']) {
    assert.ok(ACTIONS.includes(action), `falta ${action}`);
  }
});
