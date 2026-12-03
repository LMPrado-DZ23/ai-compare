import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createApp } from '../server/app.js';
import { createStore } from '../server/store.js';

/** Sobe o app numa porta efêmera e devolve um cliente. */
async function startServer(options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'arena-test-'));
  const store = await createStore(join(dir, 'data.json'));
  const app = createApp({ store, fetchImpl: options.fetchImpl, version: 'test' });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  async function call(path, { method = 'GET', token, body, origin, auth } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    if (auth !== undefined) headers.Authorization = auth;
    if (origin) headers.Origin = origin;
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const type = response.headers.get('content-type') || '';
    const payload = type.includes('application/json') ? await response.json() : await response.text();
    return { status: response.status, headers: response.headers, body: payload };
  }

  return {
    store,
    call,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await rm(dir, { recursive: true, force: true });
    }
  };
}

function sseStream(chunks) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  });
}

test('health responde sem autenticacao', async () => {
  const srv = await startServer();
  try {
    const res = await srv.call('/healthz');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.service, 'arena');
  } finally {
    await srv.close();
  }
});

test('registro, duplicidade e validacao', async () => {
  const srv = await startServer();
  try {
    const ok = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'a@b.com', password: 'segredo123' } });
    assert.equal(ok.status, 201);
    assert.ok(ok.body.token.length > 20);
    assert.equal(ok.body.user.email, 'a@b.com');
    assert.equal(ok.body.user.plan, 'free');
    assert.ok(!('passwordHash' in ok.body.user));

    const dup = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'A@B.com', password: 'segredo123' } });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'email_taken');

    const weak = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'x@y.com', password: 'curta' } });
    assert.equal(weak.status, 400);
    assert.equal(weak.body.error.code, 'weak_password');

    const badEmail = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'nao-e-email', password: 'segredo123' } });
    assert.equal(badEmail.status, 400);
  } finally {
    await srv.close();
  }
});

test('login aceita senha certa e recusa errada', async () => {
  const srv = await startServer();
  try {
    await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'c@d.com', password: 'segredo123' } });
    const wrong = await srv.call('/v1/auth/login', { method: 'POST', body: { email: 'c@d.com', password: 'errada123' } });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error.code, 'invalid_credentials');

    const right = await srv.call('/v1/auth/login', { method: 'POST', body: { email: 'c@d.com', password: 'segredo123' } });
    assert.equal(right.status, 200);
    assert.ok(right.body.token);
  } finally {
    await srv.close();
  }
});

test('/v1/me exige token e devolve plano e cota', async () => {
  const srv = await startServer();
  try {
    const anon = await srv.call('/v1/me');
    assert.equal(anon.status, 401);

    const reg = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'e@f.com', password: 'segredo123' } });
    const me = await srv.call('/v1/me', { token: reg.body.token });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, 'e@f.com');
    assert.equal(me.body.plan, 'free');
    assert.equal(me.body.usage.limit, 20);
    assert.equal(me.body.usage.used, 0);
  } finally {
    await srv.close();
  }
});

test('sync grava, le e isola usuarios', async () => {
  const srv = await startServer();
  try {
    const a = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'g@h.com', password: 'segredo123' } });
    const b = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'i@j.com', password: 'segredo123' } });

    const empty = await srv.call('/v1/sync', { token: a.body.token });
    assert.equal(empty.status, 200);
    assert.equal(empty.body.data, null);

    const put = await srv.call('/v1/sync', {
      method: 'PUT',
      token: a.body.token,
      body: { data: { favoriteRuns: [{ id: 'r1' }] } }
    });
    assert.equal(put.status, 200);

    const read = await srv.call('/v1/sync', { token: a.body.token });
    assert.deepEqual(read.body.data.favoriteRuns, [{ id: 'r1' }]);

    const other = await srv.call('/v1/sync', { token: b.body.token });
    assert.equal(other.body.data, null);
  } finally {
    await srv.close();
  }
});

test('plans e usage tem o formato do cliente', async () => {
  const srv = await startServer();
  try {
    const plans = await srv.call('/v1/plans');
    assert.equal(plans.status, 200);
    assert.ok(plans.body.plans.some((plan) => plan.id === 'free'));
    assert.ok(plans.body.plans.some((plan) => plan.id === 'pro'));

    const reg = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'k@l.com', password: 'segredo123' } });
    const usage = await srv.call('/v1/usage', { token: reg.body.token });
    assert.equal(usage.body.plan, 'free');
    assert.equal(usage.body.limit, 20);
    assert.equal(usage.body.used, 0);
    assert.equal(usage.body.remaining, 20);
  } finally {
    await srv.close();
  }
});

test('analysis sem chave do provedor devolve 503 claro', async () => {
  const srv = await startServer();
  try {
    const reg = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'm@n.com', password: 'segredo123' } });
    const res = await srv.call('/v1/analysis', {
      method: 'POST',
      token: reg.body.token,
      body: { protocol: 'openai', model: 'x', messages: [{ role: 'user', content: 'oi' }] }
    });
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, 'provider_not_configured');
  } finally {
    delete process.env.ARENA_OPENAI_KEY;
    await srv.close();
  }
});

test('analysis faz proxy do stream e consome cota', async () => {
  process.env.ARENA_OPENAI_KEY = 'test-key';
  process.env.ARENA_OPENAI_BASE = 'https://upstream.test/v1';

  let seenUrl = '';
  let seenAuth = '';
  const srv = await startServer({
    fetchImpl: async (url, init) => {
      seenUrl = String(url);
      seenAuth = init.headers.Authorization;
      return new Response(sseStream(['data: {"choices":[{"delta":{"content":"oi"}}]}\n\n', 'data: [DONE]\n\n']), {
        status: 200,
        headers: { 'content-type': 'text/event-stream' }
      });
    }
  });
  try {
    const reg = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'o@p.com', password: 'segredo123' } });
    const res = await srv.call('/v1/analysis', {
      method: 'POST',
      token: reg.body.token,
      body: { protocol: 'openai', model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'oi' }] }
    });
    assert.equal(res.status, 200);
    assert.match(String(res.body), /"content":"oi"/);
    assert.equal(seenUrl, 'https://upstream.test/v1/chat/completions');
    assert.equal(seenAuth, 'Bearer test-key');

    const usage = await srv.call('/v1/usage', { token: reg.body.token });
    assert.equal(usage.body.used, 1);
  } finally {
    delete process.env.ARENA_OPENAI_KEY;
    delete process.env.ARENA_OPENAI_BASE;
    await srv.close();
  }
});

test('quota esgotada devolve 429 antes de chamar o provedor', async () => {
  process.env.ARENA_OPENAI_KEY = 'test-key';
  let calls = 0;
  const srv = await startServer({
    fetchImpl: async () => {
      calls += 1;
      return new Response(sseStream(['data: [DONE]\n\n']), { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
  });
  try {
    const reg = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'q@r.com', password: 'segredo123' } });
    const userId = reg.body.user.id;
    for (let i = 0; i < 20; i += 1) await srv.store.consumeQuota(userId, 20);

    const res = await srv.call('/v1/analysis', {
      method: 'POST',
      token: reg.body.token,
      body: { protocol: 'openai', model: 'x', messages: [{ role: 'user', content: 'oi' }] }
    });
    assert.equal(res.status, 429);
    assert.equal(res.body.error.code, 'quota_exceeded');
    assert.equal(calls, 0);
  } finally {
    delete process.env.ARENA_OPENAI_KEY;
    await srv.close();
  }
});

test('CORS libera extensao e recusa origem estranha', async () => {
  const srv = await startServer();
  try {
    const preflight = await srv.call('/v1/me', { method: 'OPTIONS', origin: 'chrome-extension://abcdef' });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'chrome-extension://abcdef');

    const evil = await srv.call('/healthz', { origin: 'https://evil.example' });
    assert.equal(evil.headers.get('access-control-allow-origin'), null);
  } finally {
    await srv.close();
  }
});
