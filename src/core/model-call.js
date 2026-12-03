/**
 * Chamada única, sem streaming, a um modelo por API (OpenAI-compat, Anthropic,
 * Gemini) ou ao Ollama local.
 *
 * Roda na PÁGINA da extensão, não no service worker: o Chrome encerra o service
 * worker quando uma resposta de fetch() demora mais de 30 s, e um modelo local
 * de 8B sem streaming passa disso com folga. A página da extensão não tem esse
 * limite e, com a permissão de host, não esbarra em CORS.
 */
import { buildRequest, extractFullText, describeError, redactSecrets } from './analyze.js';

/** Com chave: https em qualquer host, http só local. */
export function isKeySafeUrl(baseUrl) {
  try {
    const url = new URL(String(baseUrl || '').trim());
    return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  } catch {
    return false;
  }
}

export const MODEL_CALL_LIMITS = Object.freeze({ minMs: 5_000, maxMs: 600_000 });

/**
 * @param {{protocol: string, baseUrl: string, model: string, apiKey?: string, prompt: string,
 *   timeoutMs?: number, signal?: AbortSignal, fetchImpl?: typeof fetch}} options
 * @returns {Promise<string>}
 */
export async function callModel(options) {
  const { protocol, baseUrl, model, apiKey = '', prompt, signal, fetchImpl = globalThis.fetch } = options ?? {};
  const timeoutMs = Math.min(Math.max(Number(options?.timeoutMs) || 120_000, MODEL_CALL_LIMITS.minMs), MODEL_CALL_LIMITS.maxMs);
  if (!String(prompt || '').trim()) throw new Error('prompt vazio');
  if (apiKey && !isKeySafeUrl(baseUrl)) throw new Error('URL sem https: a chave não é enviada em texto puro para host remoto');

  const built = buildRequest({ protocol, baseUrl, model, apiKey, messages: [{ role: 'user', content: prompt }], stream: false });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
  const onAbort = () => controller.abort(new Error('stopped'));
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const response = await fetchImpl(built.url, { ...built.init, signal: controller.signal });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(describeError(response.status, detail, [apiKey]));
    }
    const text = extractFullText(protocol, await response.json());
    if (!String(text || '').trim()) throw new Error(`resposta vazia de ${model}`);
    return redactSecrets(text, [apiKey]);
  } catch (error) {
    if (controller.signal.aborted) {
      if (signal?.aborted) throw new Error('interrompido por você');
      throw new Error(`sem resposta de ${model} em ${Math.round(timeoutMs / 1000)} s`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', onAbort);
  }
}
