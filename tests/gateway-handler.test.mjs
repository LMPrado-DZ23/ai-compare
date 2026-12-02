import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/gateway.js';
import { resetRateLimit } from '../server/gateway.mjs';

const TOKEN = 't'.repeat(40);

function mockRes() {
  const headers = {};
  return {
    statusCode: 0,
    body: null,
    headers,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
    end() {
      this.body = null;
      return this;
    },
  };
}

function call(method, { headers = {}, body = null } = {}) {
  const res = mockRes();
  const req = { method, headers, body };
  return handler(req, res).then(() => res);
}

test('OPTIONS responde 204 com CORS apenas para origem permitida', async () => {
  const ok = await call('OPTIONS', { headers: { origin: 'chrome-extension://kklbfhnjnamfbmogigpdeglnodagnabn' } });
  assert.equal(ok.statusCode, 204);
  assert.equal(ok.headers['access-control-allow-origin'], 'chrome-extension://kklbfhnjnamfbmogigpdeglnodagnabn');
  assert.match(ok.headers['access-control-allow-headers'], /Authorization/);
  const bad = await call('OPTIONS', { headers: { origin: 'https://evil.example' } });
  assert.equal(bad.statusCode, 204);
  assert.equal(bad.headers['access-control-allow-origin'], undefined);
});

test('sem token retorna 401 e nao executa provedor', async () => {
  process.env.DZ23_ACCESS_TOKEN = TOKEN;
  const res = await call('POST', { body: {} });
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error.includes('Token'), true);
});

test('com token, metodo invalido retorna 405; corpo grande 413', async () => {
  process.env.DZ23_ACCESS_TOKEN = TOKEN;
  resetRateLimit();
  const put = await call('PUT', { headers: { authorization: `Bearer ${TOKEN}` } });
  assert.equal(put.statusCode, 405);
  const big = await call('POST', { headers: { authorization: `Bearer ${TOKEN}`, 'content-length': '999999' }, body: {} });
  assert.equal(big.statusCode, 413);
});

test('rate limit corta apos 20 chamadas autenticadas', async () => {
  process.env.DZ23_ACCESS_TOKEN = TOKEN;
  resetRateLimit();
  let last;
  for (let index = 0; index < 21; index += 1) {
    last = await call('POST', {
      headers: { authorization: `Bearer ${TOKEN}`, 'x-forwarded-for': '203.0.113.9', 'content-type': 'application/json' },
      body: {},
    });
  }
  assert.equal(last.statusCode, 429);
  assert.equal(last.headers['retry-after'], '30');
});

test('GET autenticado lista provedores sem vazar chaves', async () => {
  process.env.DZ23_ACCESS_TOKEN = TOKEN;
  resetRateLimit();
  const res = await call('GET', { headers: { authorization: `Bearer ${TOKEN}` } });
  assert.equal(res.statusCode, 200);
  assert.ok(Array.isArray(res.body.providers));
  assert.ok(!JSON.stringify(res.body).match(/sk-|API_KEY|Bearer /));
});
