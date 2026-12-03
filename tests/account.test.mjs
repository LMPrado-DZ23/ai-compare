import test from 'node:test';
import assert from 'node:assert/strict';

import {
  login,
  me,
  normalizeSession,
  register,
  requestJson,
  usage,
  validateCredentials
} from '../src/core/account.js';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('validateCredentials aponta problemas', () => {
  assert.deepEqual(validateCredentials('a@b.com', 'segredo123'), []);
  assert.ok(validateCredentials('nao-e-email', 'segredo123')[0].includes('e-mail'));
  assert.ok(validateCredentials('a@b.com', 'curta').some((issue) => issue.includes('8')));
});

test('register envia POST e devolve sessao', async () => {
  let seen = null;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return jsonResponse({ token: 't1', user: { id: 'u1', email: 'a@b.com', plan: 'free' } }, 201);
  };
  const payload = await register('a@b.com', 'segredo123', { fetchImpl, baseUrl: 'https://x.test' });
  assert.equal(seen.url, 'https://x.test/v1/auth/register');
  assert.equal(seen.init.method, 'POST');
  assert.equal(JSON.parse(seen.init.body).email, 'a@b.com');
  assert.equal(normalizeSession(payload).token, 't1');
});

test('erro do servidor vira Error com codigo e status', async () => {
  const fetchImpl = async () => jsonResponse({ error: { code: 'email_taken', message: 'e-mail já cadastrado' } }, 409);
  await assert.rejects(() => register('a@b.com', 'segredo123', { fetchImpl }), (error) => {
    assert.equal(error.status, 409);
    assert.equal(error.code, 'email_taken');
    assert.match(error.message, /cadastrado/);
    return true;
  });
});

test('me e usage mandam bearer', async () => {
  const headers = [];
  const fetchImpl = async (url, init) => {
    headers.push(init.headers.Authorization);
    return jsonResponse(url.endsWith('/v1/me') ? { user: { id: 'u1', email: 'a@b.com' } } : { used: 3, limit: 20 });
  };
  const meResult = await me('token-1', { fetchImpl, baseUrl: 'https://x.test' });
  const usageResult = await usage('token-1', { fetchImpl, baseUrl: 'https://x.test' });
  assert.equal(meResult.user.id, 'u1');
  assert.equal(usageResult.used, 3);
  assert.deepEqual(headers, ['Bearer token-1', 'Bearer token-1']);
});

test('normalizeSession recusa payload incompleto', () => {
  assert.throws(() => normalizeSession({}), /inválida/);
  assert.throws(() => normalizeSession({ token: 't' }), /inválida/);
  const session = normalizeSession({ token: 't', user: { id: 'u', email: 'a@b.com' } });
  assert.equal(session.user.plan, 'free');
  assert.ok(session.savedAt > 0);
});

test('requestJson sem corpo le resposta vazia', async () => {
  const fetchImpl = async () => new Response('', { status: 200 });
  const result = await requestJson('/v1/auth/logout', { method: 'POST', fetchImpl, baseUrl: 'https://x.test' });
  assert.equal(result, null);
});
