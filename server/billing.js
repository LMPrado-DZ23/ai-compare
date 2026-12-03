/**
 * Cobrança (Stripe) sem SDK: REST + assinatura de webhook.
 *
 * Nada aqui inventa preço: o Price ID vem de env (`ARENA_STRIPE_PRICE_PRO`).
 * Sem `STRIPE_SECRET_KEY`, as rotas respondem 503 e o produto segue no plano free.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

const STRIPE_API = 'https://api.stripe.com/v1';

/** @param {Record<string,string>} params */
function formEncode(params) {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    out.append(key, String(value));
  }
  return out.toString();
}

/**
 * Verifica `Stripe-Signature: t=...,v1=...`.
 * Rejeita assinatura ausente, inválida e fora da tolerância (replay).
 * @param {{payload: string, header: string, secret: string, toleranceSeconds?: number, now?: number}} input
 * @returns {{ok: boolean, reason?: string}}
 */
export function verifyStripeSignature(input) {
  const secret = String(input.secret || '');
  const header = String(input.header || '');
  if (!secret) return { ok: false, reason: 'no_secret' };
  if (!header) return { ok: false, reason: 'no_signature' };

  const parts = header.split(',').reduce((acc, part) => {
    const [key, value] = part.split('=');
    if (key === 't') acc.timestamp = value;
    if (key === 'v1') acc.signatures.push(value);
    return acc;
  }, { timestamp: '', signatures: [] });

  if (!parts.timestamp || !parts.signatures.length) return { ok: false, reason: 'malformed' };

  const tolerance = Number(input.toleranceSeconds) || 300;
  const now = Number(input.now) || Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(parts.timestamp)) > tolerance) return { ok: false, reason: 'outside_tolerance' };

  const expected = createHmac('sha256', secret).update(`${parts.timestamp}.${input.payload}`).digest('hex');
  const expectedBuffer = Buffer.from(expected, 'hex');

  for (const signature of parts.signatures) {
    let candidate;
    try {
      candidate = Buffer.from(signature, 'hex');
    } catch {
      continue;
    }
    if (candidate.length === expectedBuffer.length && timingSafeEqual(candidate, expectedBuffer)) {
      return { ok: true };
    }
  }
  return { ok: false, reason: 'invalid_signature' };
}

/**
 * Cria uma Checkout Session de assinatura.
 * @param {{secretKey: string, priceId: string, successUrl: string, cancelUrl: string, clientReferenceId?: string, fetchImpl?: typeof fetch, customerEmail?: string}} input
 */
export async function createCheckoutSession(input) {
  const fetchImpl = input.fetchImpl || fetch;
  const body = formEncode({
    mode: 'subscription',
    'line_items[0][price]': input.priceId,
    'line_items[0][quantity]': 1,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    client_reference_id: input.clientReferenceId,
    customer_email: input.customerEmail,
    allow_promotion_codes: 'true'
  });

  const response = await fetchImpl(`${STRIPE_API}/checkout/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error?.message || `Stripe HTTP ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.code = 'stripe_error';
    throw error;
  }
  return { id: payload?.id || '', url: payload?.url || '' };
}

/**
 * Cria sessão do portal de cobrança (gerenciar/cancelar assinatura).
 * @param {{secretKey: string, customerId: string, returnUrl: string, fetchImpl?: typeof fetch}} input
 */
export async function createPortalSession(input) {
  const fetchImpl = input.fetchImpl || fetch;
  const response = await fetchImpl(`${STRIPE_API}/billing_portal/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: formEncode({ customer: input.customerId, return_url: input.returnUrl })
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.error?.message || `Stripe HTTP ${response.status}`);
    error.status = response.status;
    error.code = 'stripe_error';
    throw error;
  }
  return { url: payload?.url || '' };
}

/**
 * Traduz um evento do Stripe em ação de domínio. Puro: quem aplica é o app.
 * @param {any} event
 */
export function planFromEvent(event) {
  const type = String(event?.type || '');
  const object = event?.data?.object || {};

  if (type === 'checkout.session.completed') {
    return {
      action: 'upgrade',
      userId: String(object.client_reference_id || ''),
      customerId: String(object.customer || ''),
      subscriptionId: String(object.subscription || ''),
      plan: 'pro'
    };
  }

  if (type === 'customer.subscription.deleted' || type === 'invoice.payment_failed') {
    return {
      action: 'downgrade',
      customerId: String(object.customer || ''),
      plan: 'free'
    };
  }

  return { action: 'ignore' };
}
