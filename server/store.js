/**
 * Persistência do backend: um JSON no disco, escrita atômica.
 *
 * Sem banco por decisão de fase: o volume é pequeno (usuários de uma extensão),
 * e um arquivo versionado é fácil de auditar e de migrar para Postgres depois.
 * Toda mutação passa por `save()` (write temp + rename).
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

const EMPTY = { version: 1, users: {}, sessions: {}, syncs: {} };

/**
 * @param {string} file
 */
export async function createStore(file) {
  await mkdir(dirname(file), { recursive: true });

  let state = structuredClone(EMPTY);
  try {
    const raw = await readFile(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      state = { ...EMPTY, ...parsed };
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  async function save() {
    const temp = `${file}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(state), 'utf8');
    await rename(temp, file);
  }

  function publicUser(user) {
    if (!user) return null;
    return { id: user.id, email: user.email, plan: user.plan, createdAt: user.createdAt };
  }

  return {
    state,
    save,
    publicUser,

    /** @param {string} email */
    findUserByEmail(email) {
      const needle = String(email || '').toLowerCase().trim();
      return Object.values(state.users).find((user) => user.email === needle) || null;
    },

    /** @param {string} customerId */
    findUserByCustomer(customerId) {
      const needle = String(customerId || '');
      if (!needle) return null;
      return Object.values(state.users).find((user) => user.stripeCustomerId === needle) || null;
    },

    /** @param {string} id */
    getUser(id) {
      return state.users[id] || null;
    },

    /** @param {{email: string, passwordHash: string, plan?: string}} input */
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
      await save();
      return user;
    },

    /** @param {string} userId @param {{tokenHash: string, expiresAt: number}} session */
    async createSession(userId, session) {
      state.sessions[session.tokenHash] = {
        userId,
        createdAt: Date.now(),
        expiresAt: session.expiresAt
      };
      await save();
    },

    /** @param {string} tokenHash */
    getSession(tokenHash) {
      const session = state.sessions[tokenHash];
      if (!session) return null;
      if (Number(session.expiresAt) <= Date.now()) return null;
      return session;
    },

    /** @param {string} tokenHash */
    async deleteSession(tokenHash) {
      if (!state.sessions[tokenHash]) return;
      delete state.sessions[tokenHash];
      await save();
    },

    /** @param {string} userId */
    getSync(userId) {
      return state.syncs[userId] || null;
    },

    /** @param {string} userId @param {any} data */
    async setSync(userId, data) {
      state.syncs[userId] = { data, updatedAt: new Date().toISOString() };
      await save();
      return state.syncs[userId];
    },

    /**
     * Consome uma unidade de cota do período corrente.
     * @param {string} userId
     * @param {number} limit
     * @returns {Promise<{ok: boolean, used: number, limit: number}>}
     */
    async consumeQuota(userId, limit) {
      const user = state.users[userId];
      if (!user) return { ok: false, used: 0, limit };
      const period = periodKey();
      if (user.usage.period !== period) user.usage = { period, count: 0 };
      if (user.usage.count >= limit) {
        return { ok: false, used: user.usage.count, limit };
      }
      user.usage.count += 1;
      await save();
      return { ok: true, used: user.usage.count, limit };
    },

    /**
     * Muda o plano e, opcionalmente, guarda ids do Stripe.
     * @param {string} userId
     * @param {string} plan
     * @param {{stripeCustomerId?: string, stripeSubscriptionId?: string}} [patch]
     */
    async setPlan(userId, plan, patch = {}) {
      const user = state.users[userId];
      if (!user) return null;
      user.plan = plan;
      if (patch.stripeCustomerId) user.stripeCustomerId = patch.stripeCustomerId;
      if (patch.stripeSubscriptionId) user.stripeSubscriptionId = patch.stripeSubscriptionId;
      await save();
      return user;
    },

    /** @param {string} userId */
    usage(userId) {
      const user = state.users[userId];
      if (!user) return null;
      const period = periodKey();
      if (user.usage.period !== period) user.usage = { period, count: 0 };
      return { period: user.usage.period, used: user.usage.count };
    }
  };
}

export function periodKey(date = new Date()) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}
