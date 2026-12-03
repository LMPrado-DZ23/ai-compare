/**
 * Perfis de API: cada um vira um participante do debate (OpenAI-compat,
 * Anthropic ou Gemini, inclusive Ollama pelo endpoint /v1).
 *
 * O perfil (nome, URL, modelo) é configuração; a chave fica em outra área do
 * storage, nunca volta para a tela e nunca entra no export.
 */
import { detectProtocol, isHttpUrl } from './analyze.js';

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

/** Mesmo backend + mesmo modelo = mesmo votante, mesmo que tenha outro nome. */
export function backendFingerprint({ protocol, baseUrl, model }) {
  let origin = '';
  try {
    const url = new URL(String(baseUrl || '').trim());
    const host = url.hostname === '127.0.0.1' || url.hostname === '[::1]' ? 'localhost' : url.hostname;
    origin = `${url.protocol}//${host}${url.port ? `:${url.port}` : ''}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    origin = String(baseUrl || '');
  }
  return `${protocol || ''}|${origin.toLowerCase()}|${String(model || '').trim().toLowerCase()}`;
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
    if (!id || seen.has(id) || !isSafeBaseUrl(baseUrl) || !model) continue;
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
