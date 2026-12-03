/**
 * Chamadas HTTP da modalidade API Local (Fase 5.1/5.2), sem servidor DZ23.
 *
 * `fetch` é injetável (teste) e a chave nunca aparece em URL/log. Timeout com
 * AbortController, erros tipados e extração por provedor. O orçamento é
 * reservado ANTES da chamada e liberado se ela falhar.
 */
import { reserve, commit, release } from './budget.js';
import { withRetry, isTransient } from './resilience.js';

export const API_PROVIDERS = Object.freeze({
  ollama: { kind: 'ollama', baseUrl: 'http://localhost:11434', path: '/api/chat', auth: null, defaultModel: 'llama3.2' },
  openrouter: {
    kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    path: '/chat/completions',
    auth: 'bearer',
    defaultModel: 'openrouter/auto',
  },
  groq: { kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', path: '/chat/completions', auth: 'bearer' },
  cerebras: { kind: 'openai', baseUrl: 'https://api.cerebras.ai/v1', path: '/chat/completions', auth: 'bearer' },
  mistral: { kind: 'openai', baseUrl: 'https://api.mistral.ai/v1', path: '/chat/completions', auth: 'bearer' },
  deepseek: { kind: 'openai', baseUrl: 'https://api.deepseek.com', path: '/chat/completions', auth: 'bearer' },
  openai: { kind: 'openai', baseUrl: 'https://api.openai.com/v1', path: '/chat/completions', auth: 'bearer' },
  anthropic: {
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    path: '/messages',
    auth: 'x-api-key',
    defaultModel: 'claude-3-5-sonnet-latest',
  },
  gemini: {
    kind: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    path: '',
    auth: 'x-goog-api-key',
    defaultModel: 'gemini-2.0-flash',
  },
});

function fail(message, code, cause) {
  const error = new Error(message);
  error.code = code;
  if (cause) error.cause = cause;
  return error;
}

function extractText(kind, json) {
  if (kind === 'ollama') return json?.message?.content;
  if (kind === 'anthropic') return Array.isArray(json?.content) ? json.content.map((part) => part?.text ?? '').join('') : undefined;
  if (kind === 'gemini') {
    const parts = json?.candidates?.[0]?.content?.parts;
    return Array.isArray(parts) ? parts.map((part) => part?.text ?? '').join('') : undefined;
  }
  return json?.choices?.[0]?.message?.content;
}

/** Chamada única a um provedor com chave do usuário e timeout. */
export async function callProvider(options) {
  const { providerId, prompt, key, model, fetchImpl = fetch, timeoutMs = 60000, maxChars = 30000 } = options ?? {};
  const spec = API_PROVIDERS[providerId];
  if (!spec) throw fail(`Provedor de API desconhecido: ${providerId}`, 'provider');
  if (typeof prompt !== 'string' || !prompt.trim()) throw fail('Prompt vazio.', 'prompt');
  if (spec.auth && (typeof key !== 'string' || !key.trim())) throw fail('Chave ausente para este provedor.', 'key');
  if (typeof fetchImpl !== 'function') throw fail('fetch indisponível.', 'fetch');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = { 'content-type': 'application/json' };
  let body;
  let url = `${spec.baseUrl}${spec.path}`;
  if (spec.kind === 'ollama') {
    body = { model: model ?? spec.defaultModel, stream: false, messages: [{ role: 'user', content: prompt }] };
  } else if (spec.kind === 'gemini') {
    headers['x-goog-api-key'] = key;
    url = `${spec.baseUrl}/models/${encodeURIComponent(model ?? spec.defaultModel)}:generateContent`;
    body = { contents: [{ parts: [{ text: prompt }] }] };
  } else if (spec.kind === 'anthropic') {
    headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';
    body = { model: model ?? spec.defaultModel, max_tokens: 4096, messages: [{ role: 'user', content: prompt }] };
  } else {
    headers.authorization = `Bearer ${key}`;
    body = { model: model ?? spec.defaultModel, messages: [{ role: 'user', content: prompt }] };
  }

  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw fail(`HTTP ${response.status} de ${providerId}${detail ? `: ${detail.slice(0, 160)}` : ''}`, 'http');
    }
    let json;
    try {
      json = await response.json();
    } catch (error) {
      throw fail(`Resposta inválida de ${providerId}.`, 'parse', error);
    }
    const text = extractText(spec.kind, json);
    if (typeof text !== 'string' || !text.trim()) throw fail(`Resposta vazia de ${providerId}.`, 'empty');
    return { text: text.trim().slice(0, maxChars), model: model ?? spec.defaultModel, providerId };
  } catch (error) {
    if (error?.name === 'AbortError') throw fail(`Tempo esgotado em ${providerId}.`, 'timeout', error);
    if (error?.code) throw error;
    throw fail(`Falha de rede em ${providerId}: ${error?.message ?? error}`, 'network', error);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Chamada com Zero Cost Lock: reserva antes, commit do custo real depois e
 * release em caso de falha. O caller mantém o orçamento atualizado.
 */
export function createBudgetedCaller({ providerId, modelId, budget, key, fetchImpl, timeoutMs, estimateUsd = 0, retry, breaker }) {
  let current = budget;
  return {
    get budget() {
      return current;
    },
    async call(prompt) {
      const attempt = async () => {
        if (breaker && !breaker.allow()) {
          const error = new Error('Circuito aberto: provedor em cooldown.');
          error.code = 'circuit-open';
          throw error;
        }
        const reserved = reserve(current, { modelId, usd: estimateUsd });
        current = reserved.budget;
        try {
          const result = await callProvider({ providerId, prompt, key, fetchImpl, timeoutMs });
          current = commit(current, reserved.reservation.id, 0);
          breaker?.success();
          return result;
        } catch (error) {
          current = release(current, reserved.reservation.id);
          breaker?.failure();
          throw error;
        }
      };
      return withRetry(attempt, {
        ...retry,
        isRetryable: (error) => error?.code !== 'circuit-open' && (retry?.isRetryable ?? isTransient)(error),
      });
    },
  };
}
