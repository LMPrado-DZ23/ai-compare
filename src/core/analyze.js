/**
 * Cliente BYOK: a chave e do usuario, guardada so neste navegador.
 *
 * Tres protocolos cobrem praticamente tudo:
 *  - openai    : OpenAI, DeepSeek, Moonshot, GLM, Qwen, OpenRouter, Ollama...
 *  - anthropic : Claude
 *  - gemini    : Google Generative Language
 *
 * O protocolo e inferido da URL colada; o usuario nao precisa escolher.
 */

export const PROTOCOLS = Object.freeze({ OPENAI: 'openai', ANTHROPIC: 'anthropic', GEMINI: 'gemini' });

export const PRESETS = [
  { id: 'openai', name: 'OpenAI', protocol: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { id: 'anthropic', name: 'Claude', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-5' },
  { id: 'gemini', name: 'Gemini', protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash' },
  { id: 'deepseek', name: 'DeepSeek', protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { id: 'moonshot', name: 'Kimi', protocol: 'openai', baseUrl: 'https://api.moonshot.cn/v1', model: 'kimi-k2-0905-preview' },
  { id: 'openrouter', name: 'OpenRouter', protocol: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  { id: 'ollama', name: 'Ollama local', protocol: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'llama3.2' }
];

const ANTHROPIC_VERSION = '2023-06-01';

/** @param {string} value */
export function detectProtocol(value) {
  const url = String(value || '').toLowerCase();
  if (/anthropic\.com|\/v1\/messages\/?(\?|$)/.test(url)) return PROTOCOLS.ANTHROPIC;
  if (/generativelanguage\.googleapis\.com|:generatecontent|:streamgeneratecontent/.test(url)) return PROTOCOLS.GEMINI;
  return PROTOCOLS.OPENAI;
}

/** @param {string} value */
export function isHttpUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Aceita host puro, ".../v1" ou endpoint completo e devolve uma base.
 * @param {string} protocol
 * @param {string} rawUrl
 */
export function normalizeBaseUrl(protocol, rawUrl) {
  let value = String(rawUrl || '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
  if (!value) return '';
  if (protocol === PROTOCOLS.OPENAI) {
    value = value.replace(/\/chat\/completions$/i, '').replace(/\/models$/i, '');
    try {
      if (new URL(value).pathname === '/') value = `${value}/v1`;
    } catch {
      /* URL invalida e recusada antes por isHttpUrl */
    }
  } else if (protocol === PROTOCOLS.ANTHROPIC) {
    value = value.replace(/\/v1\/messages$/i, '').replace(/\/messages$/i, '').replace(/\/v1$/i, '');
  } else {
    value = value.replace(/\/models\/[^/]*$/i, '').replace(/\/v1(beta)?$/i, '');
  }
  return value.replace(/\/+$/, '');
}

/**
 * @param {{
 *   protocol: string, baseUrl: string, model: string, apiKey?: string,
 *   system?: string, messages: Array<{role: string, content: string}>,
 *   stream?: boolean, maxTokens?: number, temperature?: number
 * }} config
 */
export function buildRequest(config) {
  const protocol = config.protocol || detectProtocol(config.baseUrl);
  const base = normalizeBaseUrl(protocol, config.baseUrl);
  const messages = (config.messages || [])
    .map((message) => ({
      role: message?.role === 'assistant' ? 'assistant' : 'user',
      content: String(message?.content ?? '')
    }))
    .filter((message) => message.content);
  const stream = config.stream !== false;
  const maxTokens = Number.isFinite(config.maxTokens) ? config.maxTokens : undefined;

  if (!base) throw new Error('baseUrl vazia');
  if (!config.model) throw new Error('model vazio');

  if (protocol === PROTOCOLS.ANTHROPIC) {
    const suffix = /\/v1$/i.test(base) ? '' : '/v1';
    const body = { model: config.model, max_tokens: maxTokens || 4096, stream, messages };
    if (config.system) body.system = config.system;
    if (Number.isFinite(config.temperature)) body.temperature = Math.min(1, config.temperature);
    return {
      url: `${base}${suffix}/messages`,
      init: {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': config.apiKey || '',
          'anthropic-version': ANTHROPIC_VERSION,
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify(body)
      }
    };
  }

  if (protocol === PROTOCOLS.GEMINI) {
    const version = /\/v1(beta)?$/i.test(base) ? '' : '/v1beta';
    const model = encodeURIComponent(String(config.model).replace(/^models\//, ''));
    const method = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    const body = {
      contents: messages.map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }]
      }))
    };
    if (config.system) body.systemInstruction = { parts: [{ text: config.system }] };
    return {
      url: `${base}${version}/models/${model}:${method}`,
      init: {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.apiKey || '' },
        body: JSON.stringify(body)
      }
    };
  }

  const body = {
    model: config.model,
    stream,
    messages: config.system ? [{ role: 'system', content: config.system }, ...messages] : messages
  };
  if (maxTokens) body.max_tokens = maxTokens;
  if (Number.isFinite(config.temperature)) body.temperature = config.temperature;
  const headers = { 'Content-Type': 'application/json' };
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
  return { url: `${base}/chat/completions`, init: { method: 'POST', redirect: 'error', headers, body: JSON.stringify(body) } };
}

/**
 * Delta de um evento SSE.
 * @param {string} protocol
 * @param {unknown} parsed
 * @returns {{text: string, reasoning: string}}
 */
export function extractDelta(protocol, parsed) {
  if (!parsed || typeof parsed !== 'object') return { text: '', reasoning: '' };

  if (protocol === PROTOCOLS.ANTHROPIC) {
    if (parsed.type === 'content_block_delta') {
      if (parsed.delta?.type === 'thinking_delta') return { text: '', reasoning: String(parsed.delta.thinking || '') };
      return { text: String(parsed.delta?.text || ''), reasoning: '' };
    }
    return { text: '', reasoning: '' };
  }

  if (protocol === PROTOCOLS.GEMINI) {
    const parts = parsed.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return { text: '', reasoning: '' };
    let text = '';
    let reasoning = '';
    for (const part of parts) {
      if (typeof part?.text !== 'string') continue;
      if (part.thought === true) reasoning += part.text;
      else text += part.text;
    }
    return { text, reasoning };
  }

  const delta = parsed.choices?.[0]?.delta || {};
  return { text: String(delta.content || ''), reasoning: String(delta.reasoning_content || delta.reasoning || '') };
}

/**
 * Corpo completo (nao-stream) para texto final.
 * @param {string} protocol
 * @param {any} data
 */
export function extractFullText(protocol, data) {
  if (!data || typeof data !== 'object') return '';
  if (protocol === PROTOCOLS.ANTHROPIC) {
    return (Array.isArray(data.content) ? data.content : [])
      .filter((block) => block?.type === 'text')
      .map((block) => block.text || '')
      .join('');
  }
  if (protocol === PROTOCOLS.GEMINI) {
    return (data.candidates?.[0]?.content?.parts || [])
      .filter((part) => part?.thought !== true)
      .map((part) => part?.text || '')
      .join('');
  }
  return String(data.choices?.[0]?.message?.content || data.choices?.[0]?.text || '');
}

/**
 * Consome corpo SSE e devolve o texto completo, chamando onDelta a cada pedaco.
 * @param {ReadableStream<Uint8Array>} body
 * @param {string} protocol
 * @param {(text: string, full: string) => void} [onDelta]
 */
export async function readSse(body, protocol, onDelta) {
  const reader = body?.getReader?.();
  if (!reader) return '';
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let full = '';
  let reasoning = '';

  const handle = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    let parsed;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return;
    }
    if (parsed?.error) throw new Error(String(parsed.error.message || parsed.error.type || 'stream error'));
    const delta = extractDelta(protocol, parsed);
    reasoning += delta.reasoning;
    if (delta.text) {
      full += delta.text;
      if (onDelta) onDelta(delta.text, full);
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) handle(line);
  }
  if (buffer) handle(buffer);

  if (!full && reasoning) {
    if (onDelta) onDelta(reasoning, reasoning);
    return reasoning;
  }
  return full;
}

/**
 * Normaliza o status HTTP de erro em mensagem acionavel.
 * @param {number} status
 * @param {string} [detail]
 */
/** Provedor às vezes ecoa a chave no corpo do erro: nunca deixa ela chegar a log ou histórico. */
export function redactSecrets(text, knownSecrets = []) {
  let out = String(text || '');
  // 1) A chave exata usada na chamada (e a forma codificada em URL), qualquer que seja o formato.
  for (const secret of knownSecrets) {
    const value = String(secret || '');
    if (value.length < 4) continue;
    for (const form of new Set([value, encodeURIComponent(value)])) {
      if (form.length >= 12) {
        out = out.split(form).join('[oculto]');
      } else {
        // Curta: só como token isolado ("test" não pode apagar "contest").
        const escaped = form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        out = out.replace(new RegExp(`(?<![A-Za-z0-9_-])${escaped}(?![A-Za-z0-9_-])`, 'g'), '[oculto]');
      }
    }
  }
  // 2) Padrões conhecidos de chave (OpenAI/Anthropic sk-, Groq gsk_, xAI xai-, Hugging Face hf_, Google AIza).
  return out
    .replace(/(?<![A-Za-z0-9])(sk|rk)-[A-Za-z0-9_-]{16,}/g, '$1-[oculto]')
    .replace(/(?<![A-Za-z0-9])(gsk|hf)_[A-Za-z0-9]{16,}/g, '$1_[oculto]')
    .replace(/(?<![A-Za-z0-9])xai-[A-Za-z0-9]{16,}/g, 'xai-[oculto]')
    .replace(/(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{20,}/g, 'AIza[oculto]')
    .replace(/(x-api-key\s*[:=]\s*["']?)[^\s"'<>,]{8,}/gi, '$1[oculto]')
    .replace(/(bearer\s+["']?)[^\s"'<>]{16,}/gi, '$1[oculto]');
}

/**
 * Texto seguro para mostrar DURANTE o streaming. Os últimos caracteres ficam retidos
 * até chegar mais texto (ou o fim): eles podem ser o começo de uma chave ainda
 * incompleta. A retenção cobre a maior chave conhecida e os padrões genéricos, e
 * não depende de espaço (chinês, japonês e código minificado continuam aparecendo).
 * O texto mostrado é sempre o acumulado já ocultado por inteiro.
 */
export const STREAM_HOLD = 64;

export function streamSafeText(full, knownSecrets = []) {
  const redacted = redactSecrets(full, knownSecrets);
  // A forma codificada em URL também é procurada por redactSecrets e pode ser mais longa.
  const longest = Math.max(
    0,
    ...knownSecrets.flatMap((item) => (typeof item === 'string' ? [item.length, encodeURIComponent(item).length] : []))
  );
  const hold = Math.max(STREAM_HOLD, longest);
  return redacted.length > hold ? redacted.slice(0, redacted.length - hold) : '';
}

export function describeError(status, detail = '', knownSecrets = []) {
  const suffix = detail ? ` (${redactSecrets(detail, knownSecrets).slice(0, 200)})` : '';
  if (status === 401 || status === 403) return `Chave recusada pelo provedor${suffix}`;
  if (status === 404) return `Endpoint ou modelo nao existe${suffix}`;
  if (status === 429) return `Limite de uso do provedor atingido${suffix}`;
  if (status >= 500) return `Provedor fora do ar${suffix}`;
  return `Falha HTTP ${status}${suffix}`;
}
