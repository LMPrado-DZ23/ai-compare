import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createApp } from '../server/app.js';
import { createStore } from '../server/store.js';
import { verifyGoogleIdToken } from '../server/google.js';

const CLIENT_ID = 'client-teste.apps.googleusercontent.com';

function tokenInfo(overrides = {}) {
  return {
    aud: CLIENT_ID,
    email: 'pessoa@exemplo.com',
    email_verified: 'true',
    exp: String(Math.floor(Date.now() / 1000) + 3600),
    sub: 'google-sub-1',
    name: 'Pessoa',
    ...overrides
  };
}

function fetchReturning(payload, status = 200) {
  return async () => new Response(JSON.stringify(payload), { status });
}

async function startServer(options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'arena-google-'));
  const store = await createStore(join(dir, 'data.json'));
  const app = createApp({ store, fetchImpl: options.fetchImpl, version: 'test' });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  async function call(path, { method = 'GET', body, token } = {}) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  return { call, close: () => new Promise((resolve) => server.close(() => rm(dir, { recursive: true, force: true }).then(resolve))) };
}

test('verifyGoogleIdToken valida audiencia, email e expiracao', async () => {
  const ok = await verifyGoogleIdToken('abc', { clientId: CLIENT_ID, fetchImpl: fetchReturning(tokenInfo()) });
  assert.equal(ok.email, 'pessoa@exemplo.com');

  await assert.rejects(
    () => verifyGoogleIdToken('abc', { clientId: 'outro', fetchImpl: fetchReturning(tokenInfo()) }),
    (error) => error.code === 'wrong_audience'
  );
  await assert.rejects(
    () => verifyGoogleIdToken('abc', { clientId: CLIENT_ID, fetchImpl: fetchReturning(tokenInfo({ email_verified: 'false' })) }),
    (error) => error.code === 'email_unverified'
  );
  await assert.rejects(
    () =>
      verifyGoogleIdToken('abc', {
        clientId: CLIENT_ID,
        fetchImpl: fetchReturning(tokenInfo({ exp: String(Math.floor(Date.now() / 1000) - 60) }))
      }),
    (error) => error.code === 'expired_token'
  );
  await assert.rejects(() => verifyGoogleIdToken('', { clientId: CLIENT_ID }), (error) => error.code === 'missing_token');
  await assert.rejects(
    () => verifyGoogleIdToken('abc', { clientId: CLIENT_ID, fetchImpl: fetchReturning({}, 400) }),
    (error) => error.code === 'invalid_token'
  );
});

test('/v1/auth/google cria conta no primeiro login e reusa depois', async () => {
  const srv = await startServer({ fetchImpl: fetchReturning(tokenInfo()) });
  try {
    const first = await srv.call('/v1/auth/google', { method: 'POST', body: { idToken: 'abc' } });
    assert.equal(first.status, 200);
    assert.ok(first.body.token.length > 20);
    assert.equal(first.body.user.email, 'pessoa@exemplo.com');
    assert.equal(first.body.user.plan, 'free');

    const second = await srv.call('/v1/auth/google', { method: 'POST', body: { idToken: 'abc' } });
    assert.equal(second.status, 200);
    assert.equal(second.body.user.id, first.body.user.id);

    const me = await srv.call('/v1/me', { token: first.body.token });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, 'pessoa@exemplo.com');
  } finally {
    await srv.close();
  }
});

test('/v1/auth/google recusa token invalido', async () => {
  const srv = await startServer({ fetchImpl: fetchReturning({}, 401) });
  try {
    const res = await srv.call('/v1/auth/google', { method: 'POST', body: { idToken: 'ruim' } });
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'invalid_token');
  } finally {
    await srv.close();
  }
});
