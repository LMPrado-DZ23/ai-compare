import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import { createKvStore } from '../server/storeKv.js';
import handler, { originalUrl } from '../api/gateway.js';

/** KV falso: guarda strings por chave, como o Upstash REST. */
function fakeKv() {
  const data = new Map();
  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(url);
    const key = decodeURIComponent(parsed.pathname.split('/').slice(2).join('/'));
    if (parsed.pathname.startsWith('/get/')) {
      return new Response(JSON.stringify({ result: data.get(key) ?? null }), { status: 200 });
    }
    if (parsed.pathname.startsWith('/set/')) {
      data.set(key, init.body);
      return new Response(JSON.stringify({ result: 'OK' }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };
  return { data, fetchImpl };
}

function mockRes() {
  const chunks = [];
  const state = { status: 0, headers: {} };
  return {
    writeHead(status, headers) {
      state.status = status;
      state.headers = headers || {};
    },
    write(chunk) {
      chunks.push(Buffer.from(chunk));
    },
    end(chunk) {
      if (chunk) chunks.push(Buffer.from(chunk));
    },
    get status() {
      return state.status;
    },
    get headers() {
      return state.headers;
    },
    get body() {
      return Buffer.concat(chunks).toString('utf8');
    }
  };
}

function mockReq(url, method = 'GET') {
  return Object.assign(Readable.from([]), {
    method,
    url,
    headers: {},
    socket: { remoteAddress: '127.0.0.1' }
  });
}

test('kv store persiste e sobrevive a cold start', async () => {
  const kv = fakeKv();
  const first = createKvStore({ url: 'https://kv.test', token: 't', fetchImpl: kv.fetchImpl });
  await first.ready();
  const user = await first.createUser({ email: 'kv@test.com', passwordHash: 'scrypt:x:y' });
  await first.createSession(user.id, { tokenHash: 'hash1', expiresAt: Date.now() + 10000 });
  await first.setSync(user.id, { favoriteRuns: [{ id: 'r1' }] });
  assert.equal(kv.data.size, 1);

  const second = createKvStore({ url: 'https://kv.test', token: 't', fetchImpl: kv.fetchImpl });
  await second.ready();
  assert.equal(second.findUserByEmail('kv@test.com')?.id, user.id);
  assert.equal(second.getSession('hash1')?.userId, user.id);
  assert.deepEqual(second.getSync(user.id).data.favoriteRuns, [{ id: 'r1' }]);
});

test('kv store aplica cota uma vez por chamada', async () => {
  const kv = fakeKv();
  const store = createKvStore({ url: 'https://kv.test', token: 't', fetchImpl: kv.fetchImpl });
  await store.ready();
  const user = await store.createUser({ email: 'quota@test.com', passwordHash: 'h' });
  const first = await store.consumeQuota(user.id, 2);
  const second = await store.consumeQuota(user.id, 2);
  const third = await store.consumeQuota(user.id, 2);
  assert.deepEqual([first.ok, second.ok, third.ok], [true, true, false]);
  assert.equal(store.usage(user.id).used, 2);
});

test('gateway responde health e plans sem KV configurado', async () => {
  delete process.env.ARENA_KV_URL;
  delete process.env.ARENA_KV_TOKEN;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;

  const healthRes = mockRes();
  await handler(mockReq('/healthz'), healthRes);
  assert.equal(healthRes.status, 200);
  assert.equal(JSON.parse(healthRes.body).ok, true);
  assert.equal(JSON.parse(healthRes.body).service, 'arena');

  const plansRes = mockRes();
  await handler(mockReq('/v1/plans'), plansRes);
  assert.equal(plansRes.status, 200);
  assert.ok(JSON.parse(plansRes.body).plans.length >= 2);
});

test('gateway protege rota autenticada', async () => {
  const res = mockRes();
  await handler(mockReq('/v1/me'), res);
  assert.equal(res.status, 401);
  assert.equal(JSON.parse(res.body).error.code, 'unauthorized');
});

test('originalUrl desfaz o rewrite da Vercel', () => {
  assert.equal(originalUrl({ url: '/v1/plans' }), '/v1/plans');
  assert.equal(originalUrl({ url: '/api/gateway?__p=/v1/plans' }), '/v1/plans');
  assert.equal(originalUrl({ url: '/api/gateway?__p=/v1/tasks/abc&x=1' }), '/v1/tasks/abc?x=1');
  assert.equal(originalUrl({ url: '/api/gateway' }), '/');
});

test('gateway atende a URL reescrita da Vercel', async () => {
  const res = mockRes();
  await handler(mockReq('/api/gateway?__p=/v1/plans'), res);
  assert.equal(res.status, 200);
  assert.ok(JSON.parse(res.body).plans.length >= 2);
});
