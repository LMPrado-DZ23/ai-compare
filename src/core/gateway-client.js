/**
 * Cliente do gateway privado (`/api/gateway`).
 *
 * O token é do operador (não é chave de IA) e nunca é persistido: fica apenas
 * na memória da aba. O gateway resolve CORS e mantém as chaves dos provedores
 * no servidor.
 */

export class GatewayError extends Error {
  /** @param {string} code @param {string} message @param {{status?: number}} meta */
  constructor(code, message, meta = {}) {
    super(message);
    this.name = 'GatewayError';
    this.code = code;
    this.status = meta.status ?? 0;
  }
}

const BASE = '/api/gateway';

function timeoutSignal(ms, external) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Tempo esgotado', 'TimeoutError')), ms);
  const onAbort = () => controller.abort(external?.reason);
  if (external) {
    if (external.aborted) controller.abort(external.reason);
    else external.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    dispose() {
      clearTimeout(timer);
      external?.removeEventListener('abort', onAbort);
    },
  };
}

async function readJson(response) {
  const raw = await response.text();
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return { error: raw.slice(0, 200) || 'Resposta não JSON do gateway' };
  }
}

function mapStatus(status, payload) {
  const message = typeof payload?.error === 'string' ? payload.error : '';
  if (status === 401) return new GatewayError('auth', message || 'Token de acesso inválido.', { status });
  if (status === 403) return new GatewayError('forbidden', message || 'Provedor não habilitado ou custo não autorizado.', { status });
  if (status === 404) return new GatewayError('not_found', message || 'Gateway inexistente.', { status });
  if (status === 413) return new GatewayError('too_large', message || 'Conteúdo grande demais.', { status });
  if (status === 429) return new GatewayError('rate_limited', message || 'Limite de uso atingido. Tente em instantes.', { status });
  if (status === 504) return new GatewayError('timeout', message || 'O provedor não respondeu a tempo.', { status });
  if (status >= 500) return new GatewayError('upstream', message || 'Falha no provedor de IA.', { status });
  return new GatewayError('request', message || `Falha na requisição (HTTP ${status}).`, { status });
}

/**
 * @param {string} token
 * @param {{signal?: AbortSignal, fetchImpl?: typeof fetch, base?: string, timeoutMs?: number}} [options]
 * @returns {Promise<{providers: {id: string, model: string}[]}>}
 */
export async function listModels(token, options = {}) {
  if (!token || token.length < 16) {
    throw new GatewayError('missing_token', 'Informe o token de acesso do operador.');
  }
  const { signal, dispose } = timeoutSignal(options.timeoutMs ?? 15000, options.signal);
  try {
    const response = await (options.fetchImpl ?? fetch)(options.base ?? BASE, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal,
    });
    const payload = await readJson(response);
    if (!response.ok) throw mapStatus(response.status, payload);
    if (!Array.isArray(payload.providers)) {
      throw new GatewayError(
        'bad_response',
        payload.error ? `Gateway: ${payload.error}` : 'O gateway não retornou a lista de modelos.',
      );
    }
    return {
      providers: payload.providers
        .filter((p) => p && typeof p.id === 'string' && typeof p.model === 'string')
        .map((p) => ({ id: p.id, model: p.model })),
    };
  } catch (error) {
    throw normalizeError(error);
  } finally {
    dispose();
  }
}

/**
 * @param {string} token
 * @param {{provider: string, prompt: string}} request
 * @param {{signal?: AbortSignal, fetchImpl?: typeof fetch, base?: string, timeoutMs?: number}} [options]
 * @returns {Promise<{text: string, provider: string, model: string, usage: object|null, latencyMs: number}>}
 */
export async function generate(token, request, options = {}) {
  if (!token || token.length < 16) {
    throw new GatewayError('missing_token', 'Informe o token de acesso do operador.');
  }
  if (!request || typeof request.prompt !== 'string' || !request.prompt.trim()) {
    throw new GatewayError('empty_prompt', 'Prompt vazio.');
  }
  const { signal, dispose } = timeoutSignal(options.timeoutMs ?? 75000, options.signal);
  try {
    const response = await (options.fetchImpl ?? fetch)(options.base ?? BASE, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ provider: request.provider, prompt: request.prompt }),
      signal,
    });
    const payload = await readJson(response);
    if (!response.ok) throw mapStatus(response.status, payload);
    if (typeof payload.text !== 'string' || !payload.text.trim()) {
      throw new GatewayError('empty_answer', 'O provedor devolveu resposta vazia.');
    }
    return {
      text: payload.text,
      provider: typeof payload.provider === 'string' ? payload.provider : request.provider,
      model: typeof payload.model === 'string' ? payload.model : '',
      usage: payload.usage && typeof payload.usage === 'object' ? payload.usage : null,
      latencyMs: Number.isFinite(payload.latencyMs) ? payload.latencyMs : 0,
    };
  } catch (error) {
    throw normalizeError(error);
  } finally {
    dispose();
  }
}

function normalizeError(error) {
  if (error instanceof GatewayError) return error;
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return new GatewayError('timeout', 'Tempo esgotado ao falar com o provedor.');
  }
  if (error instanceof TypeError) {
    return new GatewayError('network', 'Rede indisponível ou gateway inacessível.');
  }
  return new GatewayError('unknown', error?.message || 'Erro inesperado no gateway.');
}

/** Executa uma lista de tarefas com limite de concorrência, preservando a ordem. */
export async function mapLimit(items, limit, task) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await task(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}
