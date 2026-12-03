import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createApp } from '../server/app.js';
import { createStore } from '../server/store.js';
import { sendEmail } from '../server/mailer.js';

async function startServer(options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'arena-mail-'));
  const store = await createStore(join(dir, 'data.json'));
  const app = createApp({ store, fetchImpl: options.fetchImpl, version: 'test' });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  async function call(path, { method = 'GET', token, body } = {}) {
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

const MESSAGE = { to: 'dono@exemplo.com', subject: 'Arena: relatório', text: 'Resumo da execução agendada com detalhes.' };

test('sendEmail sem chave lança mail_not_configured', async () => {
  delete process.env.RESEND_API_KEY;
  await assert.rejects(() => sendEmail(MESSAGE), (error) => {
    assert.equal(error.code, 'mail_not_configured');
    assert.equal(error.status, 503);
    return true;
  });
});

test('sendEmail monta a chamada da Resend', async () => {
  let seen = null;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ id: 'mail_1' }), { status: 200 });
  };
  const result = await sendEmail({ ...MESSAGE, apiKey: 're_test', from: 'Arena <no-reply@arena.test>', fetchImpl });
  assert.equal(result.id, 'mail_1');
  assert.equal(seen.url, 'https://api.resend.com/emails');
  assert.equal(seen.init.headers.Authorization, 'Bearer re_test');
  const body = JSON.parse(seen.init.body);
  assert.deepEqual(body.to, ['dono@exemplo.com']);
  assert.equal(body.from, 'Arena <no-reply@arena.test>');
});

test('sendEmail traduz erro do provedor', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ message: 'domain not verified' }), { status: 422 });
  await assert.rejects(() => sendEmail({ ...MESSAGE, apiKey: 're_test', fetchImpl }), (error) => {
    assert.equal(error.code, 'mail_failed');
    assert.equal(error.status, 502);
    assert.match(error.message, /not verified/);
    return true;
  });
});

test('/v1/notify exige login e valida destino', async () => {
  const srv = await startServer();
  try {
    const anon = await srv.call('/v1/notify', { method: 'POST', body: MESSAGE });
    assert.equal(anon.status, 401);

    const reg = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'm1@test.com', password: 'segredo123' } });
    const bad = await srv.call('/v1/notify', { method: 'POST', token: reg.body.token, body: { ...MESSAGE, to: 'nao-e-email' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.code, 'invalid_email');
  } finally {
    await srv.close();
  }
});

test('/v1/notify sem RESEND responde 503', async () => {
  delete process.env.RESEND_API_KEY;
  const srv = await startServer();
  try {
    const reg = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'm2@test.com', password: 'segredo123' } });
    const res = await srv.call('/v1/notify', { method: 'POST', token: reg.body.token, body: MESSAGE });
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, 'mail_not_configured');
  } finally {
    await srv.close();
  }
});

test('/v1/notify envia e respeita o limite por hora', async () => {
  process.env.RESEND_API_KEY = 're_test';
  const srv = await startServer({
    fetchImpl: async () => new Response(JSON.stringify({ id: 'mail_ok' }), { status: 200 })
  });
  try {
    const reg = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'm3@test.com', password: 'segredo123' } });
    for (let i = 0; i < 10; i += 1) {
      const res = await srv.call('/v1/notify', { method: 'POST', token: reg.body.token, body: MESSAGE });
      assert.equal(res.status, 200, `envio ${i + 1} falhou`);
      assert.equal(res.body.ok, true);
    }
    const blocked = await srv.call('/v1/notify', { method: 'POST', token: reg.body.token, body: MESSAGE });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.error.code, 'mail_rate_limited');
  } finally {
    delete process.env.RESEND_API_KEY;
    await srv.close();
  }
});
