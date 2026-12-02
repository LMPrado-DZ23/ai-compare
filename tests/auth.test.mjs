import test from 'node:test';
import assert from 'node:assert/strict';
import { AUTH_MODES, authFor, authLabel, isNoLogin, filterProviders } from '../src/data/auth.js';
import { PROVIDERS } from '../src/data/providers.js';

test('classificacao de autenticacao e conservadora', () => {
  assert.equal(authFor('duckai'), AUTH_MODES.GUEST_MODE_LIMITED);
  assert.equal(authFor('ollama'), AUTH_MODES.LOCAL_NO_LOGIN);
  assert.equal(authFor('chatgpt'), AUTH_MODES.UNKNOWN, 'sem teste limpo nao pode inferir');
  assert.equal(authLabel('chatgpt'), 'Não testado');
  assert.equal(isNoLogin('duckai'), true);
  assert.equal(isNoLogin('chatgpt'), false);
});

test('filtros do diretorio nao inventam provedores', () => {
  const all = filterProviders(PROVIDERS, 'all');
  assert.equal(all.length, PROVIDERS.length);
  const noLogin = filterProviders(PROVIDERS, 'no-login');
  assert.ok(noLogin.length >= 2);
  assert.ok(noLogin.every((p) => isNoLogin(p.id)));
  const free = filterProviders(PROVIDERS, 'free');
  assert.ok(free.some((p) => p.id === 'lumo'));
  assert.ok(free.some((p) => p.id === 'ecogpt'));
  const api = filterProviders(PROVIDERS, 'api');
  assert.ok(api.some((p) => p.id === 'chatgpt'), 'chatgpt tem API');
  assert.ok(api.every((p) => Boolean(p.api)), 'filtro API usa o campo api');
  const local = filterProviders(PROVIDERS, 'local');
  assert.deepEqual(local.map((p) => p.id), ['ollama']);
  const connected = filterProviders(PROVIDERS, 'connected', { connected: ['chatgpt', 'claude'] });
  assert.deepEqual(connected.map((p) => p.id), ['chatgpt', 'claude']);
});

test('catalogo tem ao menos 37 plataformas com os novos provedores', () => {
  assert.ok(PROVIDERS.length >= 37, `tem ${PROVIDERS.length}`);
  for (const id of ['lumo', 'braveleo', 'ecogpt']) {
    assert.ok(PROVIDERS.some((p) => p.id === id), `falta ${id}`);
  }
});
