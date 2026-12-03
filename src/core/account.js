/**
 * Conta na Arena (backend em arena.dz23.com.br).
 *
 * O token de sessão fica em chrome.storage.local numa chave própria e nunca
 * entra no export nem no sync de dados. As funções aceitam `fetchImpl` e
 * `baseUrl` injetáveis para teste.
 */

import { apiUrl, buildHeaders } from './api.js';

const SESSION_KEY = 'arenaSession';

/** @param {unknown} email @param {unknown} password */
export function validateCredentials(email, password) {
  const issues = [];
  const mail = String(email || '').trim();
  const pass = String(password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) issues.push('e-mail inválido');
  if (pass.length < 8) issues.push('senha precisa de pelo menos 8 caracteres');
  return issues;
}

/**
 * @param {string} path
 * @param {{method?: string, body?: any, token?: string, fetchImpl?: typeof fetch, baseUrl?: string}} [options]
 */
export async function requestJson(path, options = {}) {
  const doFetch = options.fetchImpl || fetch;
  const response = await doFetch(apiUrl(path, { baseUrl: options.baseUrl }), {
    method: options.method || 'GET',
    headers: buildHeaders({ token: options.token }),
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message = data?.error?.message || `falha HTTP ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.code = data?.error?.code || 'http_error';
    throw error;
  }
  return data;
}

/** @param {string} email @param {string} password @param {any} [options] */
export function register(email, password, options = {}) {
  return requestJson('/v1/auth/register', { ...options, method: 'POST', body: { email, password } });
}

/** @param {string} email @param {string} password @param {any} [options] */
export function login(email, password, options = {}) {
  return requestJson('/v1/auth/login', { ...options, method: 'POST', body: { email, password } });
}

/** @param {string} token @param {any} [options] */
export function logout(token, options = {}) {
  return requestJson('/v1/auth/logout', { ...options, method: 'POST', token });
}

/** @param {string} token @param {any} [options] */
export function me(token, options = {}) {
  return requestJson('/v1/me', { ...options, token });
}

/** @param {string} token @param {any} [options] */
export function usage(token, options = {}) {
  return requestJson('/v1/usage', { ...options, token });
}

/** @param {any} payload */
export function normalizeSession(payload) {
  if (!payload?.token || !payload?.user?.id) throw new Error('resposta de sessão inválida');
  return {
    token: String(payload.token),
    user: {
      id: String(payload.user.id),
      email: String(payload.user.email || ''),
      plan: String(payload.user.plan || 'free')
    },
    savedAt: Date.now()
  };
}

function hasStorage() {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

export async function getSession() {
  if (!hasStorage()) return null;
  const stored = await chrome.storage.local.get(SESSION_KEY);
  const session = stored?.[SESSION_KEY];
  return session?.token ? session : null;
}

/** @param {any} session */
export async function saveSession(session) {
  if (!hasStorage()) return false;
  await chrome.storage.local.set({ [SESSION_KEY]: session });
  return true;
}

export async function clearSession() {
  if (!hasStorage()) return false;
  await chrome.storage.local.remove(SESSION_KEY);
  return true;
}
