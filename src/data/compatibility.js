/**
 * Classificação individual de compatibilidade por plataforma.
 *
 * Regra: nada é declarado funcional sem teste. `verified` só existe para o que
 * foi exercitado nesta máquina (iframe real ou adapter validado por E2E).
 * Todo o resto é `not-tested`, com o motivo quando há bloqueio conhecido.
 */
import { PROVIDERS } from './providers.js';

export const MODALITY = Object.freeze({
  WEB: 'web',
  WEB_ASSISTED: 'web-assisted',
  API_FREE: 'api-free',
  API_PAID: 'api-paid',
  LOCAL: 'local',
  MANUAL: 'manual',
});

export const STATUS = Object.freeze({
  VERIFIED: 'verified',
  NOT_TESTED: 'not-tested',
  UNAVAILABLE: 'unavailable',
});

/** Iframe verificado por E2E com Chromium real. */
const IFRAME_VERIFIED = new Set(['chatgpt', 'claude', 'deepseek']);

/** Iframe impossível/recusado, com motivo. */
const IFRAME_BLOCKED = new Set(['gemini', 'notebooklm', 'consensus', 'elicit', 'ollama', 'cursor']);

/** Provedores com endpoint de API conhecido; nunca declarados gratuitos sem fonte. */
const API_CAPABLE = new Set([
  'chatgpt',
  'claude',
  'gemini',
  'deepseek',
  'grok',
  'qwen',
  'mistral',
  'openrouter',
  'groq',
  'cerebras',
  'huggingchat',
  'aistudio',
  'minimax',
]);

/** Provedores locais (rodam na máquina do usuário). */
const LOCAL = new Set(['ollama']);

/** Ferramentas especializadas: atalho, não participante de debate. */
const TOOL_ONLY = new Set(['v0', 'lovable', 'bolt', 'cursor', 'elicit', 'consensus', 'replit', 'manus']);

export function compatibilityFor(providerId) {
  const provider = PROVIDERS.find((item) => item.id === providerId);
  if (!provider) return null;

  const iframe = IFRAME_VERIFIED.has(providerId)
    ? STATUS.VERIFIED
    : IFRAME_BLOCKED.has(providerId) || !provider.supportIframe
      ? STATUS.UNAVAILABLE
      : STATUS.NOT_TESTED;

  const modality = LOCAL.has(providerId)
    ? MODALITY.LOCAL
    : TOOL_ONLY.has(providerId)
      ? MODALITY.MANUAL
      : MODALITY.WEB;

  return {
    id: providerId,
    name: provider.name,
    modality,
    iframe,
    iframeReason: provider.blockedReason ?? null,
    adapter: iframe === STATUS.VERIFIED ? STATUS.VERIFIED : STATUS.NOT_TESTED,
    api: API_CAPABLE.has(providerId) ? 'endpoint-conhecido' : 'nenhum',
    apiVerified: false, // nenhuma chamada de API foi exercitada com chave real
    local: LOCAL.has(providerId) ? STATUS.NOT_TESTED : STATUS.UNAVAILABLE,
    toolOnly: TOOL_ONLY.has(providerId),
    verifiedAt: iframe === STATUS.VERIFIED ? '2026-12-02' : null,
    note: IFRAME_VERIFIED.has(providerId)
      ? 'iframe e adapter exercitados em E2E'
      : provider.blockedReason ?? 'sem teste real; não trate como funcional',
  };
}

/** Classificação de todas as plataformas do catálogo. */
export const COMPATIBILITY = Object.fromEntries(PROVIDERS.map((provider) => [provider.id, compatibilityFor(provider.id)]));

/** Resumo para a UI: quantos verificados, quantos pendentes, quantos bloqueados. */
export function completeness() {
  const entries = Object.values(COMPATIBILITY);
  return {
    total: entries.length,
    verified: entries.filter((entry) => entry.iframe === STATUS.VERIFIED).length,
    notTested: entries.filter((entry) => entry.iframe === STATUS.NOT_TESTED).length,
    unavailable: entries.filter((entry) => entry.iframe === STATUS.UNAVAILABLE).length,
  };
}

/** Compatibilidade de provedor personalizado: sempre não testado. */
export function customCompatibility(url) {
  return {
    id: 'custom',
    name: 'Personalizado',
    modality: MODALITY.MANUAL,
    iframe: STATUS.NOT_TESTED,
    iframeReason: null,
    adapter: STATUS.NOT_TESTED,
    api: 'nenhum',
    apiVerified: false,
    local: STATUS.UNAVAILABLE,
    toolOnly: false,
    verifiedAt: null,
    note: `adicionado em ${new URL(url).host}; sem teste real`,
  };
}
