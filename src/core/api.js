/**
 * Contrato do backend da Arena (arena.dz23.com.br).
 *
 * Ainda não há servidor: este módulo fixa o contrato que a fase P4 vai
 * implementar e que qualquer chamada futura deve usar, para não espalhar URL
 * base pelo código.
 */

import { BRAND } from './brand.js';

/** Rotas versionadas do backend. */
export const API_PATHS = Object.freeze({
  health: '/healthz',
  plans: '/v1/plans',
  sync: '/v1/sync',
  analysis: '/v1/analysis',
  usage: '/v1/usage'
});

/**
 * Monta a URL absoluta de uma rota. Recusa caminho relativo sem barra inicial
 * e recusa base que não seja https (fora de localhost).
 * @param {string} path
 * @param {{baseUrl?: string}} [options]
 */
export function apiUrl(path, options = {}) {
  const base = String(options.baseUrl || BRAND.baseUrl).replace(/\/+$/, '');
  const route = String(path || '');
  if (!route.startsWith('/')) throw new Error('rota precisa comecar com /');
  if (!/^https:\/\//.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) {
    throw new Error('base precisa ser https (localhost permitido)');
  }
  return `${base}${route}`;
}

/**
 * Cabeçalhos padrão. O token nunca é logado nem incluído em URL.
 * @param {{token?: string, locale?: string, clientId?: string}} [options]
 */
export function buildHeaders(options = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.locale) headers['X-Arena-Locale'] = String(options.locale);
  if (options.clientId) headers['X-Arena-Client'] = String(options.clientId);
  return headers;
}

/**
 * Normaliza a resposta de quota do backend. Puro e tolerante: o contrato pode
 * evoluir sem quebrar a UI.
 * @param {any} payload
 */
export function normalizeUsage(payload) {
  const source = payload && typeof payload === 'object' ? payload : {};
  const limit = Number(source.limit);
  const used = Number(source.used);
  return {
    plan: typeof source.plan === 'string' ? source.plan : 'free',
    limit: Number.isFinite(limit) ? Math.max(0, limit) : 0,
    used: Number.isFinite(used) ? Math.max(0, used) : 0,
    remaining: Number.isFinite(limit) && Number.isFinite(used) ? Math.max(0, limit - used) : 0
  };
}
