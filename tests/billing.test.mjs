import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createApp } from '../server/app.js';
import { createStore } from '../server/store.js';
import { createCheckoutSession, planFromEvent, verifyStripeSignature } from '../server/billing.js';

const SECRET = 'whsec_test';

function sign(payload, secret = SECRET, timestamp = Math.floor(Date.now() / 1000)) {
  const signature = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
  return `t=${timestamp},v1=${signature}`;
}

async function startServer(options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'arena-billing-'));
  const store = await createStore(join(dir, 'data.json'));
  const app = createApp({ store, fetchImpl: options.fetchImpl, version: 'test' });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  async function call(path, { method = 'GET', token, body, headers = {} } = {}) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  return { store, call, close: () => new Promise((resolve) => server.close(() => rm(dir, { recursive: true, force: true }).then(resolve))) };
}

test('assinatura do Stripe: valida, invalida e expirada', () => {
  const payload = JSON.stringify({ type: 'ping' });
  const now = 1_760_000_000;
  const header = sign(payload, SECRET, now);

  assert.deepEqual(verifyStripeSignature({ payload, header, secret: SECRET, now }), { ok: true });
  assert.equal(verifyStripeSignature({ payload, header, secret: 'outro', now }).ok, false);
  assert.equal(verifyStripeSignature({ payload, header, secret: SECRET, now: now + 4000 }).reason, 'outside_tolerance');
  assert.equal(verifyStripeSignature({ payload, header: '', secret: SECRET, now }).reason, 'no_signature');
  assert.equal(verifyStripeSignature({ payload, header, secret: '', now }).reason, 'no_secret');
});

test('planFromEvent traduz upgrade e downgrade', () => {
  const upgrade = planFromEvent({
    type: 'checkout.session.completed',
    data: { object: { client_reference_id: 'u_1', customer: 'cus_1', subscription: 'sub_1' } }
  });
  assert.equal(upgrade.action, 'upgrade');
  assert.equal(upgrade.plan, 'pro');
  assert.equal(upgrade.userId, 'u_1');

  const downgrade = planFromEvent({ type: 'customer.subscription.deleted', data: { object: { customer: 'cus_1' } } });
  assert.equal(downgrade.action, 'downgrade');
  assert.equal(downgrade.plan, 'free');

  assert.equal(planFromEvent({ type: 'outra.coisa' }).action, 'ignore');
});

test('createCheckoutSession monta a chamada do Stripe', async () => {
  let seen = null;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ id: 'cs_1', url: 'https://checkout.stripe.test/1' }), { status: 200 });
  };
  const session = await createCheckoutSession({
    secretKey: 'sk_test',
    priceId: 'price_1',
    successUrl: 'https://arena.test/ok',
    cancelUrl: 'https://arena.test/cancel',
    clientReferenceId: 'u_1',
    fetchImpl
  });
  assert.equal(session.url, 'https://checkout.stripe.test/1');
  assert.equal(seen.url, 'https://api.stripe.com/v1/checkout/sessions');
  assert.equal(seen.init.headers.Authorization, 'Bearer sk_test');
  assert.match(seen.init.body, /mode=subscription/);
  assert.match(seen.init.body, /line_items%5B0%5D%5Bprice%5D=price_1/);
  assert.match(seen.init.body, /client_reference_id=u_1/);
});

test('webhook sem segredo devolve 503', async () => {
  delete process.env.ARENA_STRIPE_WEBHOOK_SECRET;
  const srv = await startServer();
  try {
    const res = await srv.call('/v1/billing/webhook', { method: 'POST', body: '{}' });
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, 'billing_not_configured');
  } finally {
    await srv.close();
  }
});

test('webhook com assinatura invalida devolve 400', async () => {
  process.env.ARENA_STRIPE_WEBHOOK_SECRET = SECRET;
  const srv = await startServer();
  try {
    const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: {} } });
    const res = await srv.call('/v1/billing/webhook', {
      method: 'POST',
      body: payload,
      headers: { 'stripe-signature': 't=1,v1=deadbeef' }
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'invalid_signature');
  } finally {
    delete process.env.ARENA_STRIPE_WEBHOOK_SECRET;
    await srv.close();
  }
});

test('webhook valido eleva o plano e depois derruba', async () => {
  process.env.ARENA_STRIPE_WEBHOOK_SECRET = SECRET;
  const srv = await startServer();
  try {
    const reg = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'bill@test.com', password: 'segredo123' } });
    const userId = reg.body.user.id;
    const token = reg.body.token;

    const upgradePayload = JSON.stringify({
      type: 'checkout.session.completed',
      data: { object: { client_reference_id: userId, customer: 'cus_9', subscription: 'sub_9' } }
    });
    const upgrade = await srv.call('/v1/billing/webhook', {
      method: 'POST',
      body: upgradePayload,
      headers: { 'stripe-signature': sign(upgradePayload) }
    });
    assert.equal(upgrade.status, 200);

    const me = await srv.call('/v1/me', { token });
    assert.equal(me.body.plan, 'pro');
    assert.equal(me.body.usage.limit, 1000);

    const downgradePayload = JSON.stringify({
      type: 'customer.subscription.deleted',
      data: { object: { customer: 'cus_9' } }
    });
    await srv.call('/v1/billing/webhook', {
      method: 'POST',
      body: downgradePayload,
      headers: { 'stripe-signature': sign(downgradePayload) }
    });

    const after = await srv.call('/v1/me', { token });
    assert.equal(after.body.plan, 'free');
  } finally {
    delete process.env.ARENA_STRIPE_WEBHOOK_SECRET;
    await srv.close();
  }
});

test('checkout e portal sem configuracao devolvem 503', async () => {
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.ARENA_STRIPE_PRICE_PRO;
  const srv = await startServer();
  try {
    const reg = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'buy@test.com', password: 'segredo123' } });
    const checkout = await srv.call('/v1/billing/checkout', { method: 'POST', token: reg.body.token, body: { plan: 'pro' } });
    assert.equal(checkout.status, 503);

    const portal = await srv.call('/v1/billing/portal', { method: 'POST', token: reg.body.token });
    assert.equal(portal.status, 503);
  } finally {
    await srv.close();
  }
});

test('checkout com Stripe configurado devolve url', async () => {
  process.env.STRIPE_SECRET_KEY = 'sk_test';
  process.env.ARENA_STRIPE_PRICE_PRO = 'price_test';
  const srv = await startServer({
    fetchImpl: async () => new Response(JSON.stringify({ id: 'cs_2', url: 'https://checkout.stripe.test/2' }), { status: 200 })
  });
  try {
    const reg = await srv.call('/v1/auth/register', { method: 'POST', body: { email: 'buy2@test.com', password: 'segredo123' } });
    const res = await srv.call('/v1/billing/checkout', { method: 'POST', token: reg.body.token, body: { plan: 'pro' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.url, 'https://checkout.stripe.test/2');
  } finally {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.ARENA_STRIPE_PRICE_PRO;
    await srv.close();
  }
});
