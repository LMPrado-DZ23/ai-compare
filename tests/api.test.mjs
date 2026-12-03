import test from 'node:test';
import assert from 'node:assert/strict';

import { API_PATHS, apiUrl, buildHeaders, normalizeUsage } from '../src/core/api.js';

test('apiUrl monta no dominio do produto', () => {
  assert.equal(apiUrl('/v1/sync'), 'https://arena.dz23.com.br/v1/sync');
  assert.equal(apiUrl(API_PATHS.health), 'https://arena.dz23.com.br/healthz');
  assert.equal(apiUrl('/v1/sync', { baseUrl: 'https://exemplo.com/' }), 'https://exemplo.com/v1/sync');
});

test('apiUrl recusa rota relativa e base insegura', () => {
  assert.throws(() => apiUrl('v1/sync'), /comecar com \//);
  assert.throws(() => apiUrl('/x', { baseUrl: 'http://evil.example' }), /https/);
  assert.equal(apiUrl('/x', { baseUrl: 'http://localhost:8787' }), 'http://localhost:8787/x');
});

test('buildHeaders nao inventa token', () => {
  const headers = buildHeaders({ locale: 'pt-BR', clientId: 'c1' });
  assert.equal(headers['X-Arena-Locale'], 'pt-BR');
  assert.equal(headers['X-Arena-Client'], 'c1');
  assert.ok(!('Authorization' in headers));
  assert.equal(buildHeaders({ token: 't' }).Authorization, 'Bearer t');
});

test('normalizeUsage trata lixo e negativos', () => {
  assert.deepEqual(normalizeUsage(null), { plan: 'free', limit: 0, used: 0, remaining: 0 });
  assert.deepEqual(normalizeUsage({ plan: 'pro', limit: 100, used: 40 }), { plan: 'pro', limit: 100, used: 40, remaining: 60 });
  assert.deepEqual(normalizeUsage({ limit: -5, used: -1 }), { plan: 'free', limit: 0, used: 0, remaining: 0 });
});
