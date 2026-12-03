/**
 * Persistencia.
 *
 * - Configuracao e chave de API: chrome.storage.local (a chave em chave separada,
 *   nunca junto do resto para nao vazar em export/backup).
 * - Historico: IndexedDB (aguenta texto grande; storage.local nao).
 *
 * As funcoes puras (mergeRuns, sanitizeSettings) rodam em Node para teste.
 */

import { PROVIDERS } from './catalog.js';

const DB_NAME = 'ai-compare-replica';
const DB_VERSION = 1;
const STORE = 'runs';

const SETTINGS_KEY = 'settings';
const API_KEY_KEY = 'apiSecret';

export const SETTINGS_DEFAULTS = Object.freeze({
  // Padrão do original: ChatGPT, Claude e Gemini, uma linha de três painéis.
  enabledProviders: ['chatgpt', 'claude', 'gemini'].filter((id) => PROVIDERS.some((provider) => provider.id === id)),
  maxPanels: 6,
  templateId: 'resumo',
  recordHistory: true,
  maxHistory: 150,
  iframeMode: true,
  layoutCols: 3,
  backendBase: 'https://arena.dz23.com.br',
  relayBase: 'http://localhost:8788',
  api: Object.freeze({ baseUrl: '', model: '', protocol: 'openai', system: '' })
});

function hasChromeStorage() {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

/**
 * Aceita https ou localhost com porta. Qualquer outra coisa cai no default.
 * @param {unknown} value
 */
function sanitizeBackendBase(value, fallback = SETTINGS_DEFAULTS.backendBase) {
  const raw = String(value || '').trim().replace(/\/+$/, '');
  if (!raw) return fallback;
  if (/^https:\/\/[^\s]+$/i.test(raw)) return raw;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(raw)) return raw;
  return fallback;
}

/**
 * Aplica defaults e descarta lixo. Puro.
 * @param {any} raw
 */
export function sanitizeSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const validIds = new Set(PROVIDERS.map((provider) => provider.id));
  const enabled = Array.isArray(source.enabledProviders)
    ? source.enabledProviders.filter((id) => validIds.has(id))
    : [...SETTINGS_DEFAULTS.enabledProviders];
  const panels = Number(source.maxPanels);
  const history = Number(source.maxHistory);
  return {
    enabledProviders: enabled.length ? [...new Set(enabled)] : [...SETTINGS_DEFAULTS.enabledProviders],
    maxPanels: Number.isFinite(panels) ? Math.min(9, Math.max(1, Math.round(panels))) : SETTINGS_DEFAULTS.maxPanels,
    templateId: typeof source.templateId === 'string' && source.templateId ? source.templateId : SETTINGS_DEFAULTS.templateId,
    recordHistory: source.recordHistory !== false,
    maxHistory: Number.isFinite(history) ? Math.min(1000, Math.max(10, Math.round(history))) : SETTINGS_DEFAULTS.maxHistory,
    iframeMode: source.iframeMode !== false,
    layoutCols: Number.isFinite(Number(source.layoutCols)) ? Math.min(4, Math.max(1, Math.round(Number(source.layoutCols)))) : 3,
    backendBase: sanitizeBackendBase(source.backendBase),
    relayBase: sanitizeBackendBase(source.relayBase, SETTINGS_DEFAULTS.relayBase),
    api: {
      baseUrl: String(source.api?.baseUrl || ''),
      model: String(source.api?.model || ''),
      protocol: ['openai', 'anthropic', 'gemini'].includes(source.api?.protocol) ? source.api.protocol : 'openai',
      system: String(source.api?.system || '')
    }
  };
}

export async function getSettings() {
  if (!hasChromeStorage()) return sanitizeSettings(null);
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return sanitizeSettings(stored?.[SETTINGS_KEY]);
}

/** @param {any} patch */
export async function saveSettings(patch) {
  const current = await getSettings();
  const next = sanitizeSettings({ ...current, ...patch, api: { ...current.api, ...(patch?.api || {}) } });
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function getApiKey() {
  if (!hasChromeStorage()) return '';
  const stored = await chrome.storage.local.get(API_KEY_KEY);
  return String(stored?.[API_KEY_KEY] || '');
}

/** @param {string} key */
export async function saveApiKey(key) {
  if (!hasChromeStorage()) return false;
  await chrome.storage.local.set({ [API_KEY_KEY]: String(key || '') });
  return true;
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponivel'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('falha ao abrir IndexedDB'));
  });
}

function tx(db, mode) {
  return db.transaction(STORE, mode).objectStore(STORE);
}

/**
 * @param {{id: string, createdAt: number, prompt: string, panels: any[]}} run
 */
export async function saveRun(run) {
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const request = tx(db, 'readwrite').put(run);
      request.onsuccess = () => resolve(undefined);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
  return run;
}

/** @returns {Promise<any[]>} */
export async function listRuns() {
  const db = await openDb();
  try {
    const rows = await new Promise((resolve, reject) => {
      const request = tx(db, 'readonly').getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
    return rows.sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
  } finally {
    db.close();
  }
}

/** @param {string} id */
export async function deleteRun(id) {
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const request = tx(db, 'readwrite').delete(id);
      request.onsuccess = () => resolve(undefined);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export async function clearRuns() {
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const request = tx(db, 'readwrite').clear();
      request.onsuccess = () => resolve(undefined);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Mescla dois conjuntos de execucoes por id, mantendo o mais recente.
 * Puro (usado no import e no teste).
 * @param {any[]} local
 * @param {any[]} incoming
 */
export function mergeRuns(local, incoming) {
  const byId = new Map();
  for (const run of Array.isArray(local) ? local : []) {
    if (run?.id) byId.set(run.id, run);
  }
  for (const run of Array.isArray(incoming) ? incoming : []) {
    if (!run?.id) continue;
    const current = byId.get(run.id);
    if (!current || Number(run.createdAt) >= Number(current.createdAt)) byId.set(run.id, run);
  }
  return [...byId.values()].sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
}

/**
 * Exporta o que o usuario pode levar para outra maquina. A chave de API nunca
 * entra no arquivo.
 * @param {{settings: any, runs: any[]}} data
 */
export function toExportPayload(data) {
  return {
    format: 'ai-compare-replica/v1',
    exportedAt: new Date().toISOString(),
    settings: sanitizeSettings(data?.settings),
    runs: Array.isArray(data?.runs) ? data.runs : []
  };
}

/**
 * @param {unknown} payload
 */
export function parseImportPayload(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('arquivo invalido');
  if (payload.format !== 'ai-compare-replica/v1') throw new Error('formato nao reconhecido');
  return { settings: sanitizeSettings(payload.settings), runs: Array.isArray(payload.runs) ? payload.runs : [] };
}

/* ------------------------------------------------------------- favoritos */

const FAVORITES_KEY = 'favoriteRuns';
export const MAX_FAVORITES = 20;

/**
 * Alterna uma execucao nos favoritos. Puro: devolve a lista nova.
 * @param {any[]} list
 * @param {any} run
 */
export function toggleFavorite(list, run) {
  const current = (Array.isArray(list) ? list : []).filter((item) => item && item.id);
  if (!run?.id) return current;
  if (current.some((item) => item.id === run.id)) {
    return current.filter((item) => item.id !== run.id);
  }
  return [{ ...run, favoritedAt: Date.now() }, ...current].slice(0, MAX_FAVORITES);
}

/** @param {any[]} list @param {string} id */
export function isFavorite(list, id) {
  return (Array.isArray(list) ? list : []).some((item) => item?.id === id);
}

/**
 * Mescla favoritos locais e remotos por id, mantendo o mais recente.
 * Puro (usado no sync e no teste).
 * @param {any[]} local
 * @param {any[]} incoming
 */
export function mergeFavorites(local, incoming) {
  const map = new Map();
  const stamp = (item) => Number(item?.favoritedAt || item?.createdAt || 0);
  for (const item of [...(Array.isArray(local) ? local : []), ...(Array.isArray(incoming) ? incoming : [])]) {
    if (!item?.id) continue;
    const previous = map.get(item.id);
    if (!previous || stamp(item) >= stamp(previous)) map.set(item.id, item);
  }
  return [...map.values()]
    .sort((a, b) => stamp(b) - stamp(a))
    .slice(0, MAX_FAVORITES);
}

export async function getFavorites() {
  if (!hasChromeStorage()) return [];
  const stored = await chrome.storage.local.get(FAVORITES_KEY);
  return Array.isArray(stored?.[FAVORITES_KEY]) ? stored[FAVORITES_KEY] : [];
}

/** @param {any[]} list */
export async function setFavorites(list) {
  if (!hasChromeStorage()) return false;
  await chrome.storage.local.set({ [FAVORITES_KEY]: (Array.isArray(list) ? list : []).slice(0, MAX_FAVORITES) });
  return true;
}

/**
 * @param {any} run
 * @returns {Promise<{active: boolean, list: any[]}>}
 */
export async function toggleFavoriteRun(run) {
  const current = await getFavorites();
  const next = toggleFavorite(current, run);
  await setFavorites(next);
  return { active: isFavorite(next, run?.id), list: next };
}

/* --------------------------------------------------- perfis de API */

export async function getApiProfiles() {
  if (!hasChromeStorage()) return [];
  const { sanitizeApiProfiles, API_PROFILES_KEY } = await import('./api-profiles.js');
  const stored = await chrome.storage.local.get(API_PROFILES_KEY);
  return sanitizeApiProfiles(stored?.[API_PROFILES_KEY]);
}

export async function saveApiProfiles(list) {
  const { sanitizeApiProfiles, API_PROFILES_KEY, API_PROFILE_SECRETS_KEY } = await import('./api-profiles.js');
  const clean = sanitizeApiProfiles(list);
  const stored = await chrome.storage.local.get(API_PROFILE_SECRETS_KEY);
  const secrets = { ...(stored?.[API_PROFILE_SECRETS_KEY] || {}) };
  // Chave de perfil removido não fica órfã no storage.
  for (const id of Object.keys(secrets)) if (!clean.some((item) => item.id === id)) delete secrets[id];
  await chrome.storage.local.set({ [API_PROFILES_KEY]: clean, [API_PROFILE_SECRETS_KEY]: secrets });
  return clean;
}

/** Só diz SE existe chave por perfil; o valor nunca sai daqui para a tela. */
export async function profileKeyStatus() {
  const { API_PROFILE_SECRETS_KEY } = await import('./api-profiles.js');
  const stored = await chrome.storage.local.get(API_PROFILE_SECRETS_KEY);
  return Object.fromEntries(Object.entries(stored?.[API_PROFILE_SECRETS_KEY] || {}).map(([id, key]) => [id, Boolean(key)]));
}

export async function getProfileSecret(id) {
  const { API_PROFILE_SECRETS_KEY } = await import('./api-profiles.js');
  const stored = await chrome.storage.local.get(API_PROFILE_SECRETS_KEY);
  return String(stored?.[API_PROFILE_SECRETS_KEY]?.[id] || '');
}

export async function setProfileSecret(id, key) {
  const { API_PROFILE_SECRETS_KEY } = await import('./api-profiles.js');
  const stored = await chrome.storage.local.get(API_PROFILE_SECRETS_KEY);
  const secrets = { ...(stored?.[API_PROFILE_SECRETS_KEY] || {}) };
  if (key) secrets[id] = String(key);
  else delete secrets[id];
  await chrome.storage.local.set({ [API_PROFILE_SECRETS_KEY]: secrets });
}
