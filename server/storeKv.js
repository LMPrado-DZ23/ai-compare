/**
 * Store para deploy serverless (Vercel), sobre um KV REST (Upstash/Vercel KV).
 *
 * Estratégia: o documento inteiro da Arena vive em UMA chave do KV. Na primeira
 * leitura o processo carrega o documento para memória; toda mutação atualiza a
 * memória e reescreve a chave. Isso mantém o mesmo contrato síncrono que o app
 * (server/app.js) espera, ao custo de read-modify-write em cada escrita.
 *
 * Limitação declarada: sem transação entre instâncias simultâneas. Para volume
 * alto, trocar por Postgres com linha por usuário. Para o tamanho atual
 * (uma extensão, punhado de usuários), é adequado — e é testável.
 */

import { randomUUID } from 'node:crypto';
import { periodKey } from './store.js';

const EMPTY = () => ({ version: 1, users: {}, sessions: {}, syncs: {} });
const KV_KEY = process.env.ARENA_KV_KEY || 'arena:db';

/**
 * @param {{url?: string, token?: string, fetchImpl?: typeof fetch, key?: string}} [options]
 */
export function createKvStore(options = {}) {
  const url = String(options.url || process.env.ARENA_KV_URL || process.env.KV_REST_API_URL || '').replace(/\/+$/, '');
  const token = String(options.token || process.env.ARENA_KV_TOKEN || process.env.KV_REST_API_TOKEN || '');
  const fetchImpl = options.fetchImpl || fetch;
  const key = options.key || KV_KEY;
  const persistent = Boolean(url && token);

  let state = EMPTY();
  let readyPromise = null;

  function authHeaders(extra = {}) {
    return { Authorization: `Bearer ${token}`, ...extra };
  }

  async function load() {
    if (!persistent) return state;
    const response = await fetchImpl(`${url}/get/${encodeURIComponent(key)}`, { headers: authHeaders() });
    if (!response.ok) throw new Error(`KV get falhou: HTTP ${response.status}`);
    const payload = await response.json().catch(() => ({}));
    if (payload?.result) {
      try {
        state = { ...EMPTY(), ...JSON.parse(payload.result) };
      } catch {
        state = EMPTY();
      }
    }
    return state;
  }

  async function persist() {
    if (!persistent) return;
    const response = await fetchImpl(`${url}/set/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(state)
    });
    if (!response.ok) throw new Error(`KV set falhou: HTTP ${response.status}`);
  }

  const store = {
    ready() {
      if (!readyPromise) readyPromise = load();
      return readyPromise;
    },

    get persistent() {
      return persistent;
    },

    publicUser(user) {
      if (!user) return null;
      return { id: user.id, email: user.email, plan: user.plan, createdAt: user.createdAt };
    },

    findUserByEmail(email) {
      const needle = String(email || '').toLowerCase().trim();
      return Object.values(state.users).find((user) => user.email === needle) || null;
    },

    getUser(id) {
      return state.users[id] || null;
    },

    findUserByCustomer(customerId) {
      const needle = String(customerId || '');
      if (!needle) return null;
      return Object.values(state.users).find((user) => user.stripeCustomerId === needle) || null;
    },

    async setPlan(userId, plan, patch = {}) {
      const user = state.users[userId];
      if (!user) return null;
      user.plan = plan;
      if (patch.stripeCustomerId) user.stripeCustomerId = patch.stripeCustomerId;
      if (patch.stripeSubscriptionId) user.stripeSubscriptionId = patch.stripeSubscriptionId;
      await persist();
      return user;
    },

    async createUser(input) {
      const user = {
        id: `u_${randomUUID()}`,
        email: String(input.email).toLowerCase().trim(),
        passwordHash: input.passwordHash,
        plan: input.plan || 'free',
        createdAt: new Date().toISOString(),
        usage: { period: periodKey(), count: 0 }
      };
      state.users[user.id] = user;
      await persist();
      return user;
    },

    async createSession(userId, session) {
      state.sessions[session.tokenHash] = { userId, createdAt: Date.now(), expiresAt: session.expiresAt };
      await persist();
    },

    getSession(tokenHash) {
      const session = state.sessions[tokenHash];
      if (!session) return null;
      if (Number(session.expiresAt) <= Date.now()) return null;
      return session;
    },

    async deleteSession(tokenHash) {
      if (!state.sessions[tokenHash]) return;
      delete state.sessions[tokenHash];
      await persist();
    },

    getSync(userId) {
      return state.syncs[userId] || null;
    },

    async setSync(userId, data) {
      state.syncs[userId] = { data, updatedAt: new Date().toISOString() };
      await persist();
      return state.syncs[userId];
    },

    async consumeQuota(userId, limit) {
      const user = state.users[userId];
      if (!user) return { ok: false, used: 0, limit };
      const period = periodKey();
      if (user.usage.period !== period) user.usage = { period, count: 0 };
      if (user.usage.count >= limit) return { ok: false, used: user.usage.count, limit };
      user.usage.count += 1;
      await persist();
      return { ok: true, used: user.usage.count, limit };
    },

    usage(userId) {
      const user = state.users[userId];
      if (!user) return null;
      const period = periodKey();
      if (user.usage.period !== period) user.usage = { period, count: 0 };
      return { period: user.usage.period, used: user.usage.count };
    }
  };

  return store;
}
