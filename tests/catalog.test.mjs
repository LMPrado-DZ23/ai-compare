import test from 'node:test';
import assert from 'node:assert/strict';

import { PROVIDERS, getProvider, matchProviderByUrl, uniqueOrigins, validateCatalog } from '../src/core/catalog.js';
import { describePlan, validateProvider } from '../src/core/handlers.js';

test('catalogo tem 24 plataformas e passa na validacao', () => {
  assert.ok(PROVIDERS.length >= 24, `esperado ao menos 24, veio ${PROVIDERS.length}`);
  assert.deepEqual(validateCatalog(), []);
});

test('ids e origens sao unicos', () => {
  const ids = new Set(PROVIDERS.map((provider) => provider.id));
  assert.equal(ids.size, PROVIDERS.length);
  assert.equal(uniqueOrigins().length, PROVIDERS.length);
});

test('getProvider devolve o registro e null para desconhecido', () => {
  assert.equal(getProvider('chatgpt').name, 'ChatGPT');
  assert.equal(getProvider('nao-existe'), null);
  assert.equal(getProvider(''), null);
});

test('matchProviderByUrl casa por origem exata', () => {
  assert.equal(matchProviderByUrl('https://chatgpt.com/c/abc')?.id, 'chatgpt');
  assert.equal(matchProviderByUrl('https://gemini.google.com/app/123')?.id, 'gemini');
  assert.equal(matchProviderByUrl('https://chatgpt.com.evil.example/'), null);
  assert.equal(matchProviderByUrl('about:blank'), null);
  assert.equal(matchProviderByUrl(''), null);
});

test('toda plataforma tem plano executavel: setValue, submit e captura', () => {
  for (const provider of PROVIDERS) {
    const actions = provider.steps.map((step) => step.action);
    assert.ok(actions.includes('setValue'), `${provider.id}: sem setValue`);
    assert.ok(actions.includes('submit'), `${provider.id}: sem submit`);
    assert.ok(provider.capture.container.length > 0, `${provider.id}: sem container`);
    assert.ok(provider.capture.content.length > 0, `${provider.id}: sem content`);
    assert.ok(describePlan(provider).length === provider.steps.length);
  }
});

test('plataformas com share declaram urlPattern e trigger', () => {
  const withShare = PROVIDERS.filter((provider) => provider.share);
  assert.ok(withShare.length >= 5, `esperava varias plataformas com share, veio ${withShare.length}`);
  for (const provider of withShare) {
    assert.ok(provider.share.trigger.length > 0, `${provider.id}: share sem trigger`);
    assert.doesNotThrow(() => new RegExp(provider.share.urlPattern), `${provider.id}: urlPattern invalido`);
  }
});

test('validateCatalog detecta problemas injetados', () => {
  const broken = [
    {
      id: 'x',
      name: 'X',
      url: 'http://inseguro.example/',
      origin: 'http://inseguro.example',
      type: 'assistant',
      supportUrlQuery: false,
      steps: [],
      capture: { container: [], content: [] },
      verified: false
    }
  ];
  const issues = validateCatalog(broken);
  assert.ok(issues.some((issue) => issue.includes('24 provedores')));
  assert.ok(issues.some((issue) => issue.includes('https')));
  assert.ok(issues.some((issue) => issue.includes('id invalido')));
  assert.ok(issues.some((issue) => issue.includes('passos')));
  assert.ok(issues.some((issue) => issue.includes('capture.container')));
});

test('validateProvider exige submit e captura', () => {
  const issues = validateProvider({ id: 'y', steps: [{ action: 'focus', selectors: ['a'] }], capture: { container: [], content: [] } });
  assert.ok(issues.some((issue) => issue.includes('setValue')));
  assert.ok(issues.some((issue) => issue.includes('submit')));
  assert.ok(issues.some((issue) => issue.includes('capture.content')));
});
