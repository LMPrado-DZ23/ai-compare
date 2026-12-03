/**
 * Backend da Arena — API HTTP sem dependências.
 *
 * Contrato (o mesmo que a extensão usa em `src/core/api.js`):
 *   GET  /healthz
 *   POST /v1/auth/register | /v1/auth/login | /v1/auth/logout
 *   GET  /v1/me
 *   GET|PUT /v1/sync
 *   GET  /v1/plans
 *   GET  /v1/usage
 *   POST /v1/analysis      (streaming quando o cliente pede)
 *
 * Decisões:
 *  - JSON no disco (store.js), sem banco nesta fase.
 *  - Sessão por bearer token; nada de cookie (extensão não precisa de CSRF de cookie).
 *  - CORS restrito a extensão e a origens explicitamente permitidas.
 *  - Erro sempre no mesmo envelope, sem stack trace.
 */

import { buildRequest } from '../src/core/analyze.js';
import { sendEmail } from './mailer.js';
import { verifyGoogleIdToken } from './google.js';
import { createCheckoutSession, createPortalSession, planFromEvent, verifyStripeSignature } from './billing.js';
import {
  createToken,
  hashPassword,
  isValidEmail,
  isValidPassword,
  sessionExpiry,
  tokenHash,
  verifyPassword
} from './auth.js';

export const PLANS = {
  free: { id: 'free', name: 'Free', analysesPerMonth: 20, priceCents: 0 },
  pro: { id: 'pro', name: 'Pro', analysesPerMonth: 1000, priceCents: 2900 }
};

const MAX_BODY_BYTES = 256 * 1024;
const MAX_SYNC_BYTES = 512 * 1024;

const PROVIDERS = {
  openai: { baseUrl: process.env.ARENA_OPENAI_BASE || 'https://api.openai.com/v1', keyEnv: 'ARENA_OPENAI_KEY' },
  anthropic: { baseUrl: process.env.ARENA_ANTHROPIC_BASE || 'https://api.anthropic.com', keyEnv: 'ARENA_ANTHROPIC_KEY' },
  gemini: {
    baseUrl: process.env.ARENA_GEMINI_BASE || 'https://generativelanguage.googleapis.com',
    keyEnv: 'ARENA_GEMINI_KEY'
  }
};

/** @param {number} status @param {string} code @param {string} message */
function fail(status, code, message) {
  return { status, body: { error: { code, message } } };
}

function json(status, body) {
  return { status, body };
}

function corsHeaders(origin) {
  const allowed =
    !origin ||
    origin.startsWith('chrome-extension://') ||
    origin === process.env.ARENA_ALLOWED_ORIGIN ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return allowed
    ? {
        'Access-Control-Allow-Origin': origin || '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Arena-Locale, X-Arena-Client',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin'
      }
    : {};
}

/**
 * @param {{store: any, fetchImpl?: typeof fetch, now?: () => number, version?: string}} deps
 */
export function createApp(deps) {
  const store = deps.store;
  const fetchImpl = deps.fetchImpl || fetch;
  const version = deps.version || '0.1.0';

  /** rate limit simples por IP para rotas de auth */
  const attempts = new Map();
  function rateLimited(ip) {
    const now = Date.now();
    const windowStart = now - 60_000;
    const list = (attempts.get(ip) || []).filter((time) => time > windowStart);
    list.push(now);
    attempts.set(ip, list);
    return list.length > 10;
  }

  /** limite por usuário para envio de e-mail: 10 por hora */
  const mailAttempts = new Map();
  function mailLimited(userId) {
    const now = Date.now();
    const windowStart = now - 3_600_000;
    const list = (mailAttempts.get(userId) || []).filter((time) => time > windowStart);
    if (list.length >= 10) return true;
    list.push(now);
    mailAttempts.set(userId, list);
    return false;
  }

  async function readBody(req, limit = MAX_BODY_BYTES) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) return { tooLarge: true };
      chunks.push(chunk);
    }
    if (!chunks.length) return { value: null };
    try {
      return { value: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
    } catch {
      return { invalid: true };
    }
  }

  /** Corpo cru, obrigatório para conferir a assinatura do Stripe. */
  async function readRawBody(req, limit = MAX_BODY_BYTES) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) return { tooLarge: true };
      chunks.push(chunk);
    }
    return { raw: Buffer.concat(chunks).toString('utf8') };
  }

  function bearer(req) {
    const header = String(req.headers.authorization || '');
    const match = /^Bearer\s+(.+)$/i.exec(header);
    return match ? match[1].trim() : '';
  }

  function currentUser(req) {
    const token = bearer(req);
    if (!token) return null;
    const session = store.getSession(tokenHash(token));
    if (!session) return null;
    return store.getUser(session.userId);
  }

  function planOf(user) {
    return PLANS[user?.plan] || PLANS.free;
  }

  async function handleAuth(req, route) {
    if (rateLimited(req.socket.remoteAddress || 'unknown')) {
      return fail(429, 'rate_limited', 'tente de novo em um minuto');
    }
    const { value, invalid, tooLarge } = await readBody(req);
    if (tooLarge) return fail(413, 'too_large', 'corpo grande demais');
    if (invalid || !value) return fail(400, 'invalid_json', 'corpo inválido');

    const email = String(value.email || '').trim().toLowerCase();
    const password = String(value.password || '');
    if (!isValidEmail(email)) return fail(400, 'invalid_email', 'e-mail inválido');
    if (!isValidPassword(password)) return fail(400, 'weak_password', 'senha precisa de 8 a 200 caracteres');

    if (route === 'register') {
      if (store.findUserByEmail(email)) return fail(409, 'email_taken', 'e-mail já cadastrado');
      const user = await store.createUser({ email, passwordHash: hashPassword(password) });
      const token = createToken();
      await store.createSession(user.id, { tokenHash: tokenHash(token), expiresAt: sessionExpiry() });
      return json(201, { token, user: store.publicUser(user) });
    }

    if (route === 'login') {
      const user = store.findUserByEmail(email);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        return fail(401, 'invalid_credentials', 'e-mail ou senha incorretos');
      }
      const token = createToken();
      await store.createSession(user.id, { tokenHash: tokenHash(token), expiresAt: sessionExpiry() });
      return json(200, { token, user: store.publicUser(user) });
    }

    // logout
    const token = bearer(req);
    if (token) await store.deleteSession(tokenHash(token));
    return json(200, { ok: true });
  }

  async function handleSync(req, user) {
    if (req.method === 'GET') {
      const record = store.getSync(user.id);
      return json(200, record ? { data: record.data, updatedAt: record.updatedAt } : { data: null, updatedAt: null });
    }
    const { value, invalid, tooLarge } = await readBody(req, MAX_SYNC_BYTES);
    if (tooLarge) return fail(413, 'too_large', 'sync grande demais');
    if (invalid || !value) return fail(400, 'invalid_json', 'corpo inválido');
    const record = await store.setSync(user.id, value.data ?? null);
    return json(200, { ok: true, updatedAt: record.updatedAt });
  }

  async function handleAnalysis(req, user) {
    const { value, invalid, tooLarge } = await readBody(req);
    if (tooLarge) return fail(413, 'too_large', 'corpo grande demais');
    if (invalid || !value) return fail(400, 'invalid_json', 'corpo inválido');

    const protocol = String(value.protocol || 'openai');
    const provider = PROVIDERS[protocol];
    if (!provider) return fail(400, 'unknown_provider', 'protocolo desconhecido');

    const baseEnv = `ARENA_${protocol.toUpperCase()}_BASE`;
    const baseUrl = process.env[baseEnv] || provider.baseUrl;
    const apiKey = process.env[provider.keyEnv];
    if (!apiKey) {
      return fail(503, 'provider_not_configured', `chave do provedor ausente (${provider.keyEnv})`);
    }

    const plan = planOf(user);
    const usage = store.usage(user.id);
    if (usage.used >= plan.analysesPerMonth) {
      return fail(429, 'quota_exceeded', 'cota do plano esgotada');
    }

    let built;
    try {
      built = buildRequest({
        protocol,
        baseUrl,
        model: String(value.model || 'gpt-4o-mini'),
        apiKey,
        system: value.system,
        messages: Array.isArray(value.messages) ? value.messages : [],
        stream: value.stream !== false
      });
    } catch (error) {
      return fail(400, 'invalid_request', String(error.message || error));
    }

    let upstream;
    try {
      upstream = await fetchImpl(built.url, built.init);
    } catch {
      return fail(502, 'upstream_unreachable', 'provedor inacessível');
    }

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      return fail(upstream.status, 'upstream_error', detail.slice(0, 300) || 'erro do provedor');
    }

    await store.consumeQuota(user.id, plan.analysesPerMonth);
    return {
      status: 200,
      stream: upstream.body,
      contentType: upstream.headers.get('content-type') || 'text/event-stream'
    };
  }

  return async function handle(req, res) {
    const origin = req.headers.origin || '';
    const headers = corsHeaders(origin);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, headers);
      res.end();
      return;
    }

    const send = (result) => {
      res.writeHead(result.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...headers
      });
      res.end(JSON.stringify(result.body));
    };

    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      send(fail(400, 'bad_url', 'URL inválida'));
      return;
    }
    const path = url.pathname.replace(/\/+$/, '') || '/';

    try {
      if (path === '/healthz' && req.method === 'GET') {
        send(json(200, { ok: true, service: 'arena', version, time: new Date().toISOString() }));
        return;
      }

      if (path === '/v1/auth/google' && req.method === 'POST') {
        if (rateLimited(req.socket.remoteAddress || 'unknown')) {
          send(fail(429, 'rate_limited', 'tente de novo em um minuto'));
          return;
        }
        const { value, invalid, tooLarge } = await readBody(req);
        if (tooLarge) {
          send(fail(413, 'too_large', 'corpo grande demais'));
          return;
        }
        if (invalid || !value) {
          send(fail(400, 'invalid_json', 'corpo inválido'));
          return;
        }
        try {
          const profile = await verifyGoogleIdToken(value.idToken, { fetchImpl });
          let user = store.findUserByEmail(profile.email);
          if (!user) {
            user = await store.createUser({
              email: profile.email,
              passwordHash: `google:${profile.subject || profile.email}`
            });
          }
          const token = createToken();
          await store.createSession(user.id, { tokenHash: tokenHash(token), expiresAt: sessionExpiry() });
          send(json(200, { token, user: store.publicUser(user) }));
        } catch (error) {
          send(fail(error.status || 401, error.code || 'invalid_token', String(error.message || error)));
        }
        return;
      }

      if (path.startsWith('/v1/auth/')) {
        const route = path.split('/').pop();
        if (!['register', 'login', 'logout'].includes(route)) {
          send(fail(404, 'not_found', 'rota inexistente'));
          return;
        }
        if (route !== 'logout' && req.method !== 'POST') {
          send(fail(405, 'method_not_allowed', 'use POST'));
          return;
        }
        send(await handleAuth(req, route));
        return;
      }

      if (path === '/v1/billing/webhook' && req.method === 'POST') {
        const secret = process.env.ARENA_STRIPE_WEBHOOK_SECRET;
        if (!secret) {
          send(fail(503, 'billing_not_configured', 'webhook sem ARENA_STRIPE_WEBHOOK_SECRET'));
          return;
        }
        const { raw, tooLarge } = await readRawBody(req);
        if (tooLarge) {
          send(fail(413, 'too_large', 'corpo grande demais'));
          return;
        }
        const check = verifyStripeSignature({
          payload: raw,
          header: req.headers['stripe-signature'],
          secret
        });
        if (!check.ok) {
          send(fail(400, 'invalid_signature', `assinatura inválida (${check.reason})`));
          return;
        }
        let event;
        try {
          event = JSON.parse(raw);
        } catch {
          send(fail(400, 'invalid_json', 'evento inválido'));
          return;
        }
        const action = planFromEvent(event);
        if (action.action === 'upgrade' && action.userId) {
          await store.setPlan(action.userId, action.plan, {
            stripeCustomerId: action.customerId,
            stripeSubscriptionId: action.subscriptionId
          });
        } else if (action.action === 'downgrade') {
          const owner = store.findUserByCustomer(action.customerId);
          if (owner) await store.setPlan(owner.id, action.plan);
        }
        send(json(200, { received: true }));
        return;
      }

      if (path === '/v1/plans' && req.method === 'GET') {
        send(json(200, { plans: Object.values(PLANS) }));
        return;
      }

      const user = currentUser(req);
      if (!user) {
        send(fail(401, 'unauthorized', 'token ausente ou expirado'));
        return;
      }

      if (path === '/v1/billing/checkout' && req.method === 'POST') {
        const secretKey = process.env.STRIPE_SECRET_KEY;
        const priceId = process.env.ARENA_STRIPE_PRICE_PRO;
        if (!secretKey || !priceId) {
          send(fail(503, 'billing_not_configured', 'Stripe sem chave ou sem Price ID'));
          return;
        }
        const appUrl = String(process.env.ARENA_APP_URL || 'https://arena.dz23.com.br').replace(/\/+$/, '');
        try {
          const session = await createCheckoutSession({
            secretKey,
            priceId,
            successUrl: `${appUrl}/?billing=ok`,
            cancelUrl: `${appUrl}/?billing=cancel`,
            clientReferenceId: user.id,
            customerEmail: user.email,
            fetchImpl
          });
          send(json(200, { url: session.url, id: session.id }));
        } catch (error) {
          send(fail(502, 'stripe_error', String(error.message || error)));
        }
        return;
      }

      if (path === '/v1/billing/portal' && req.method === 'POST') {
        const secretKey = process.env.STRIPE_SECRET_KEY;
        if (!secretKey) {
          send(fail(503, 'billing_not_configured', 'Stripe sem chave'));
          return;
        }
        if (!user.stripeCustomerId) {
          send(fail(400, 'no_customer', 'usuário sem assinatura para gerenciar'));
          return;
        }
        const appUrl = String(process.env.ARENA_APP_URL || 'https://arena.dz23.com.br').replace(/\/+$/, '');
        try {
          const portal = await createPortalSession({
            secretKey,
            customerId: user.stripeCustomerId,
            returnUrl: `${appUrl}/`,
            fetchImpl
          });
          send(json(200, { url: portal.url }));
        } catch (error) {
          send(fail(502, 'stripe_error', String(error.message || error)));
        }
        return;
      }

      if (path === '/v1/notify' && req.method === 'POST') {
        const { value, invalid, tooLarge } = await readBody(req);
        if (tooLarge) {
          send(fail(413, 'too_large', 'corpo grande demais'));
          return;
        }
        if (invalid || !value) {
          send(fail(400, 'invalid_json', 'corpo inválido'));
          return;
        }
        const to = String(value.to || '').trim();
        const subject = String(value.subject || '').trim();
        const text = String(value.text || '');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) {
          send(fail(400, 'invalid_email', 'e-mail de destino inválido'));
          return;
        }
        if (!subject || text.length < 10) {
          send(fail(400, 'invalid_message', 'assunto e texto são obrigatórios'));
          return;
        }
        if (text.length > 50_000) {
          send(fail(413, 'too_large', 'texto grande demais'));
          return;
        }
        if (mailLimited(user.id)) {
          send(fail(429, 'mail_rate_limited', 'limite de 10 e-mails por hora'));
          return;
        }
        try {
          const sent = await sendEmail({ to, subject, text, fetchImpl });
          send(json(200, { ok: true, id: sent.id }));
        } catch (error) {
          send(fail(error.status || 502, error.code || 'mail_failed', String(error.message || error)));
        }
        return;
      }

      if (path === '/v1/me' && req.method === 'GET') {
        const plan = planOf(user);
        const usage = store.usage(user.id);
        send(
          json(200, {
            user: store.publicUser(user),
            plan: plan.id,
            usage: { limit: plan.analysesPerMonth, used: usage.used, period: usage.period }
          })
        );
        return;
      }

      if (path === '/v1/sync' && (req.method === 'GET' || req.method === 'PUT')) {
        send(await handleSync(req, user));
        return;
      }

      if (path === '/v1/usage' && req.method === 'GET') {
        const plan = planOf(user);
        const usage = store.usage(user.id);
        send(
          json(200, {
            plan: plan.id,
            limit: plan.analysesPerMonth,
            used: usage.used,
            remaining: Math.max(0, plan.analysesPerMonth - usage.used),
            period: usage.period
          })
        );
        return;
      }

      if (path === '/v1/analysis' && req.method === 'POST') {
        const result = await handleAnalysis(req, user);
        if (result.stream) {
          res.writeHead(200, { 'Content-Type': result.contentType, 'Cache-Control': 'no-store', ...headers });
          const reader = result.stream.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(Buffer.from(value));
          }
          res.end();
          return;
        }
        send(result);
        return;
      }

      send(fail(404, 'not_found', 'rota inexistente'));
    } catch (error) {
      console.error('arena server error:', error?.message || error);
      send(fail(500, 'internal_error', 'erro interno'));
    }
  };
}
