/**
 * Protocolo de mensagens entre a página da extensão (pai) e o content script
 * (filho, dentro do iframe do provedor).
 *
 * Regras:
 * - toda mensagem carrega `source` e `type` explícitos;
 * - a origem é validada dos dois lados; `targetOrigin` nunca é '*';
 * - nenhuma mensagem executa código ou avalia string.
 */

export const APP_SOURCE = 'dz23-app' as const;
export const CONTENT_SOURCE = 'dz23-content' as const;

export type AskMessage = {
  source: typeof APP_SOURCE;
  type: 'DZ23_ASK';
  id: string;
  provider: string;
  text: string;
  submit: boolean;
  selectors?: {
    input: readonly string[];
    send: readonly string[];
    answer: readonly string[];
  };
};

export type StatusState = 'typed' | 'sent' | 'failed';

export type StatusMessage = {
  source: typeof CONTENT_SOURCE;
  type: 'DZ23_STATUS';
  id: string;
  state: StatusState;
  reason?: string;
};

export type AnswerMessage = {
  source: typeof CONTENT_SOURCE;
  type: 'DZ23_ANSWER';
  id: string;
  text: string;
};

export type ReadyMessage = {
  source: typeof CONTENT_SOURCE;
  type: 'DZ23_READY';
  host: string;
};

export type ContentMessage = StatusMessage | AnswerMessage | ReadyMessage;

export interface MessageEventLike {
  origin: string;
  source: unknown;
  data: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Comparação exata de origem (sem prefixo, sem curinga). */
export function isAllowedOrigin(origin: string, allowed: readonly string[]): boolean {
  return allowed.includes(origin);
}

/** Valida uma mensagem DZ23_ASK vinda do pai. */
export function parseAsk(data: unknown): AskMessage | null {
  if (!isRecord(data)) return null;
  if (data.source !== APP_SOURCE || data.type !== 'DZ23_ASK') return null;
  if (typeof data.id !== 'string' || data.id.length < 8 || data.id.length > 80) return null;
  if (typeof data.provider !== 'string' || data.provider.length > 64) return null;
  if (typeof data.text !== 'string' || !data.text.trim() || data.text.length > 20000) return null;
  const message: AskMessage = {
    source: APP_SOURCE,
    type: 'DZ23_ASK',
    id: data.id,
    provider: data.provider,
    text: data.text,
    submit: data.submit !== false,
  };
  const selectors = data.selectors;
  if (isRecord(selectors)) {
    const lists = ['input', 'send', 'answer'] as const;
    const parsed: { input: string[]; send: string[]; answer: string[] } = { input: [], send: [], answer: [] };
    for (const key of lists) {
      const value = selectors[key];
      if (Array.isArray(value)) {
        parsed[key] = value.filter((item): item is string => typeof item === 'string' && item.length > 0).slice(0, 10);
      }
    }
    if (parsed.input.length && parsed.send.length && parsed.answer.length) message.selectors = parsed;
  }
  return message;
}

/** Valida uma mensagem vinda do content script. */
export function parseContent(data: unknown): ContentMessage | null {
  if (!isRecord(data) || data.source !== CONTENT_SOURCE) return null;
  if (data.type === 'DZ23_READY') {
    return { source: CONTENT_SOURCE, type: 'DZ23_READY', host: typeof data.host === 'string' ? data.host : '' };
  }
  if (typeof data.id !== 'string') return null;
  if (data.type === 'DZ23_STATUS') {
    const state = data.state;
    if (state !== 'typed' && state !== 'sent' && state !== 'failed') return null;
    const message: StatusMessage = { source: CONTENT_SOURCE, type: 'DZ23_STATUS', id: data.id, state };
    if (typeof data.reason === 'string') message.reason = data.reason.slice(0, 200);
    return message;
  }
  if (data.type === 'DZ23_ANSWER' && typeof data.text === 'string' && data.text.trim()) {
    return { source: CONTENT_SOURCE, type: 'DZ23_ANSWER', id: data.id, text: data.text.slice(0, 30000) };
  }
  return null;
}

export function statusMessage(id: string, state: StatusState, reason?: string): StatusMessage {
  const message: StatusMessage = { source: CONTENT_SOURCE, type: 'DZ23_STATUS', id, state };
  if (reason) message.reason = reason;
  return message;
}

export function answerMessage(id: string, text: string): AnswerMessage {
  return { source: CONTENT_SOURCE, type: 'DZ23_ANSWER', id, text: text.slice(0, 30000) };
}

export function readyMessage(host: string): ReadyMessage {
  return { source: CONTENT_SOURCE, type: 'DZ23_READY', host };
}
