/**
 * Perfis de API: cada um vira um participante do debate (OpenAI-compat,
 * Anthropic ou Gemini, inclusive Ollama pelo endpoint /v1).
 *
 * O perfil (nome, URL, modelo) é configuração; a chave fica em outra área do
 * storage, nunca volta para a tela e nunca entra no export.
 */
import { detectProtocol, isHttpUrl, normalizeBaseUrl } from './analyze.js';

export const API_PROFILES_KEY = 'apiProfiles';
export const API_PROFILE_SECRETS_KEY = 'apiProfileSecrets';
export const MAX_API_PROFILES = 8;
export const PROFILE_PREFIX = 'api:p-';

/** Id do participante no debate a partir do id do perfil. */
export function participantId(profileId) {
  return `${PROFILE_PREFIX}${profileId}`;
}

export function profileIdFromParticipant(agentId) {
  return String(agentId || '').startsWith(PROFILE_PREFIX) ? String(agentId).slice(PROFILE_PREFIX.length) : '';
}

/** https em qualquer host; http só local (chave não trafega em texto puro pela rede). */
export function isSafeBaseUrl(value) {
  if (!isHttpUrl(value)) return false;
  const url = new URL(String(value).trim());
  // Credencial embutida (user:senha@, ?key=, #token) apareceria na tela: recusada.
  if (url.username || url.password || url.search || url.hash) return false;
  return url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

/** URL sem credencial embutida (user:senha@, ?key=, #). Vale com ou sem chave. */
export function hasUrlCredential(value) {
  try {
    const url = new URL(String(value || '').trim());
    return Boolean(url.username || url.password || url.search || url.hash);
  } catch {
    return false;
  }
}

/** Mesmo backend + mesmo modelo = mesmo votante, mesmo que tenha outro nome ou URL equivalente. */
export function backendFingerprint({ protocol, baseUrl, model }) {
  const proto = protocol || detectProtocol(baseUrl);
  const normalized = normalizeBaseUrl(proto, baseUrl) || String(baseUrl || '');
  let origin = normalized;
  try {
    const url = new URL(normalized);
    const lower = url.hostname.toLowerCase();
    const host = lower === '127.0.0.1' || lower === '[::1]' ? 'localhost' : lower;
    // Só o host é case-insensitive; o caminho é preservado (há gateways sensíveis a maiúsculas).
    origin = `${url.protocol}//${host}${url.port ? `:${url.port}` : ''}${url.pathname}`.replace(/\/+$/, '');
  } catch {
    /* mantém o texto normalizado */
  }
  return `${proto}|${origin}|${String(model || '').trim().toLowerCase()}`;
}

/** Devolve a primeira duplicata [a, b] entre participantes de API, ou null. */
export function findDuplicateBackend(participants) {
  const seen = new Map();
  for (const item of participants) {
    const key = backendFingerprint(item);
    if (seen.has(key)) return [seen.get(key), item];
    seen.set(key, item);
  }
  return null;
}

function cleanText(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Valida e normaliza a lista; entradas inválidas são descartadas, nunca "consertadas" por palpite. */
export function sanitizeApiProfiles(list) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    if (!item || typeof item !== 'object') continue;
    const id = cleanText(item.id, 40).replace(/[^a-z0-9-]/gi, '');
    const baseUrl = cleanText(item.baseUrl, 300);
    const model = cleanText(item.model, 120);
    const name = cleanText(item.name, 60) || model;
    // Formato: http(s) sem credencial embutida. A regra "chave só por https/localhost"
    // é aplicada no cadastro (com chave) e em toda chamada (callModel recusa).
    if (!id || seen.has(id) || !isHttpUrl(baseUrl) || hasUrlCredential(baseUrl) || !model) continue;
    seen.add(id);
    out.push({ id, name, baseUrl, model, protocol: detectProtocol(baseUrl) });
    if (out.length >= MAX_API_PROFILES) break;
  }
  return out;
}

/**
 * Id que nunca se repete: reaproveitar "p1" depois de apagar um perfil faria um
 * debate retomado trocar de modelo sob o nome antigo.
 */
export function newProfileId(existing = [], random = () => globalThis.crypto.randomUUID()) {
  const ids = new Set(existing.map((item) => item.id));
  for (let i = 0; i < 10; i += 1) {
    const id = `p-${String(random()).replace(/[^a-z0-9]/gi, '').slice(0, 20).toLowerCase()}`;
    if (id.length > 4 && !ids.has(id)) return id;
  }
  throw new Error('não consegui gerar id de perfil');
}

/** Rótulo para a tela: nunca inclui a chave. */
export function profileLabel(profile, hasKey) {
  return `${profile.name} · ${profile.model}${hasKey ? '' : ' (sem chave)'}`;
}
