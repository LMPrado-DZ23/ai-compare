/**
 * Gateway server-side.
 *
 * Existe por dois motivos:
 * 1. CORS — chamar APIs de IA direto do navegador falha em vários provedores.
 * 2. Segredo — as chaves dos provedores ficam no ambiente do host, nunca no
 *    cliente.
 *
 * Modelo de ameaça:
 * - O acesso é protegido por `DZ23_ACCESS_TOKEN` (token do operador, >= 32 chars),
 *   comparado em tempo constante. Sem token válido, nada é executado.
 * - Os endpoints são fixos (allowlist), então não há SSRF por URL arbitrária.
 * - O corpo aceita apenas `provider` e `prompt`; nenhum campo extra é repassado.
 * - Provedor pago só roda com `<PROVEDOR>_ALLOW_COST=true` explícito.
 *
 * Portabilidade: este arquivo usa apenas APIs globais (fetch, crypto,
 * TextEncoder, AbortController), então roda em Node, Netlify Functions e
 * Cloudflare Workers sem adaptação.
 */

const encoder = new TextEncoder();

/** @typedef {'openai'|'gemini'|'anthropic'|'ollama'} Wire */

export const PROVIDERS = {
  openrouter: {
    wire: 'openai',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    keyEnv: 'OPENROUTER_API_KEY',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    freeSuffix: ':free',
    docs: 'https://openrouter.ai/docs',
  },
  gemini: {
    wire: 'gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/models/',
    keyEnv: 'GEMINI_API_KEY',
    defaultModel: 'gemini-2.5-flash',
    docs: 'https://ai.google.dev/gemini-api/docs',
  },
  groq: {
    wire: 'openai',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    keyEnv: 'GROQ_API_KEY',
    defaultModel: 'llama-3.3-70b-versatile',
    docs: 'https://console.groq.com/docs',
  },
  mistral: {
    wire: 'openai',
    url: 'https://api.mistral.ai/v1/chat/completions',
    keyEnv: 'MISTRAL_API_KEY',
    defaultModel: 'mistral-small-latest',
    docs: 'https://docs.mistral.ai/',
  },
  cerebras: {
    wire: 'openai',
    url: 'https://api.cerebras.ai/v1/chat/completions',
    keyEnv: 'CEREBRAS_API_KEY',
    defaultModel: '',
    docs: 'https://inference-docs.cerebras.ai/',
  },
  deepseek: {
    wire: 'openai',
    url: 'https://api.deepseek.com/chat/completions',
    keyEnv: 'DEEPSEEK_API_KEY',
    defaultModel: 'deepseek-chat',
    docs: 'https://api-docs.deepseek.com/',
  },
  openai: {
    wire: 'openai',
    url: 'https://api.openai.com/v1/chat/completions',
    keyEnv: 'OPENAI_API_KEY',
    defaultModel: 'gpt-4o-mini',
    docs: 'https://platform.openai.com/docs',
  },
  anthropic: {
    wire: 'anthropic',
    url: 'https://api.anthropic.com/v1/messages',
    keyEnv: 'ANTHROPIC_API_KEY',
    defaultModel: 'claude-3-5-haiku-latest',
    docs: 'https://docs.anthropic.com/',
  },
  ollama: {
    wire: 'ollama',
    url: 'https://ollama.com/api/chat',
    keyEnv: 'OLLAMA_API_KEY',
    defaultModel: '',
    docs: 'https://docs.ollama.com/',
  },
  huggingface: {
    wire: 'openai',
    url: 'https://router.huggingface.co/v1/chat/completions',
    keyEnv: 'HF_TOKEN',
    defaultModel: '',
    docs: 'https://huggingface.co/docs/inference-providers',
  },
};

export const LIMITS = Object.freeze({
  prompt: 120_000,
  response: 30_000,
  bodyBytes: 500_000,
  timeoutMs: 25_000,
  rateWindowMs: 60_000,
  rateMax: 20,
});

const MODEL_RE = /^[\w.:@-]{1,120}(\/[\w.:@-]{1,80}){0,3}$/;
const ALLOWED_BODY_KEYS = new Set(['provider', 'prompt']);

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

function envValue(env, key) {
  const value = env?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

/** Comparação em tempo constante sem depender de `node:crypto`. */
export function authorized(header, env) {
  const secret = envValue(env, 'DZ23_ACCESS_TOKEN');
  if (secret.length < 32) return false;
  if (typeof header !== 'string') return false;
  const provided = encoder.encode(header.trim());
  const expected = encoder.encode(`Bearer ${secret}`);
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let index = 0; index < provided.length; index += 1) {
    diff |= provided[index] ^ expected[index];
  }
  return diff === 0;
}

/**
 * Resolve o modelo efetivo de um provedor e se o custo foi liberado.
 * Regras:
 * - openrouter com modelo terminando em `:free` não exige liberação;
 * - qualquer outro modelo exige `<ID>_ALLOW_COST=true`.
 */
export function resolveProvider(id, env) {
  const provider = PROVIDERS[id];
  if (!provider) return null;
  const key = envValue(env, provider.keyEnv);
  if (!key) return null;
  const model = envValue(env, `${id.toUpperCase()}_MODEL`) || provider.defaultModel;
  if (!model || !MODEL_RE.test(model) || model.includes('..') || model.startsWith('/')) return null;
  const isFree = Boolean(provider.freeSuffix && model.endsWith(provider.freeSuffix));
  const costApproved = envValue(env, `${id.toUpperCase()}_ALLOW_COST`) === 'true';
  if (!isFree && !costApproved) return null;
  return { id, model, key, wire: provider.wire, url: provider.url, free: isFree };
}

/** Lista pública (para o operador autenticado) dos provedores habilitados. */
export function catalog(env) {
  return Object.keys(PROVIDERS)
    .map((id) => resolveProvider(id, env))
    .filter(Boolean)
    .map(({ id, model, wire, free }) => ({ id, model, wire, free }));
}

function buildRequest(selected, prompt) {
  const { wire, url, model, key } = selected;
  if (wire === 'gemini') {
    return {
      url: `${url}${encodeURIComponent(model)}:generateContent`,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 4096, temperature: 0.4 },
      },
    };
  }
  if (wire === 'anthropic') {
    return {
      url,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: {
        model,
        max_tokens: 4096,
        messages: [{ role: 'user', content: prompt }],
      },
    };
  }
  if (wire === 'ollama') {
    return {
      url,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: { model, messages: [{ role: 'user', content: prompt }], stream: false },
    };
  }
  return {
    url,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: {
      model,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 4096,
      temperature: 0.4,
    },
  };
}

function extractText(wire, payload) {
  if (wire === 'gemini') {
    const blocked = payload?.promptFeedback?.blockReason;
    if (blocked) throw new HttpError(422, `Conteúdo bloqueado pelo provedor (${blocked}).`);
    return payload?.candidates?.[0]?.content?.parts?.map((part) => part?.text ?? '').join('') ?? '';
  }
  if (wire === 'anthropic') {
    if (payload?.stop_reason === 'refusal') throw new HttpError(422, 'Provedor recusou a solicitação.');
    return payload?.content?.map((part) => part?.text ?? '').join('') ?? '';
  }
  if (wire === 'ollama') return payload?.message?.content ?? '';
  return payload?.choices?.[0]?.message?.content ?? '';
}

export function validateBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Solicitação inválida: corpo deve ser um objeto JSON.');
  }
  for (const key of Object.keys(body)) {
    if (!ALLOWED_BODY_KEYS.has(key)) {
      throw new HttpError(400, `Campo não permitido: ${key}`);
    }
  }
  if (typeof body.provider !== 'string' || !Object.hasOwn(PROVIDERS, body.provider)) {
    throw new HttpError(400, 'Provedor desconhecido.');
  }
  if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
    throw new HttpError(400, 'Prompt obrigatório.');
  }
  if (body.prompt.length > LIMITS.prompt) {
    throw new HttpError(413, `Prompt acima do limite de ${LIMITS.prompt} caracteres.`);
  }
  return { provider: body.provider, prompt: body.prompt };
}

/* ------------------------------------------------------------------ *
 * Rate limit por instância (best-effort em serverless)
 * ------------------------------------------------------------------ */

const hits = new Map();

export function checkRateLimit(bucket, { now = Date.now(), max = LIMITS.rateMax, windowMs = LIMITS.rateWindowMs } = {}) {
  const windowStart = now - windowMs;
  const recent = (hits.get(bucket) ?? []).filter((t) => t > windowStart);
  if (recent.length >= max) {
    hits.set(bucket, recent);
    return false;
  }
  recent.push(now);
  hits.set(bucket, recent);
  if (hits.size > 500) {
    for (const [key, list] of hits) {
      if (!list.some((t) => t > windowStart)) hits.delete(key);
    }
  }
  return true;
}

export function resetRateLimit() {
  hits.clear();
}

/* ------------------------------------------------------------------ *
 * Execução
 * ------------------------------------------------------------------ */

/**
 * @param {unknown} rawBody
 * @param {Record<string, string|undefined>} env
 * @param {{fetcher?: typeof fetch, now?: () => number}} [deps]
 */
export async function generate(rawBody, env, deps = {}) {
  const fetcher = deps.fetcher ?? fetch;
  const now = deps.now ?? Date.now;
  const { provider, prompt } = validateBody(rawBody);

  const selected = resolveProvider(provider, env);
  if (!selected) {
    throw new HttpError(403, 'Provedor não habilitado: falta chave, modelo válido ou custo autorizado.');
  }

  const request = buildRequest(selected, prompt);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), LIMITS.timeoutMs);
  const started = now();
  let response;
  try {
    response = await fetcher(request.url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(request.body),
      redirect: 'error',
      signal: controller.signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError' || controller.signal.aborted) {
      throw new HttpError(504, 'O provedor não respondeu dentro de 25 segundos.');
    }
    throw new HttpError(502, 'Falha de rede ao contatar o provedor.');
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 429) {
    throw new HttpError(429, 'Limite do provedor atingido. Tente novamente em instantes.');
  }
  if (!response.ok) {
    throw new HttpError(502, `Provedor respondeu HTTP ${response.status}.`);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new HttpError(502, 'Provedor devolveu resposta ilegível.');
  }

  const raw = extractText(selected.wire, payload);
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new HttpError(502, 'Provedor devolveu resposta vazia.');
  }
  const truncated = raw.length > LIMITS.response;
  const text = truncated ? `${raw.slice(0, LIMITS.response)}\n\n[…resposta truncada em ${LIMITS.response} caracteres]` : raw;

  return {
    requestId: globalThis.crypto.randomUUID(),
    text,
    truncated,
    provider: selected.id,
    model: payload?.model ?? selected.model,
    usage: payload?.usage ?? payload?.usageMetadata ?? null,
    latencyMs: now() - started,
  };
}
