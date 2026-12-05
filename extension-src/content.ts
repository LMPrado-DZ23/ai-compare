/**
 * Content script: roda dentro do iframe do provedor.
 *
 * Só age quando:
 * - está em um iframe (`window.top !== window.self`), e
 * - a mensagem vem da página da extensão (origem exata e `event.source` pai).
 *
 * Protocolo: DZ23_ASK → DZ23_STATUS (typed/sent/failed) → DZ23_ANSWER.
 */
import {
  adapterFor,
  adapterForHost,
  dismissConsent,
  dismissOverlays,
  findElement,
  hitLimit,
  needsLogin,
  responseSnapshot,
  setFieldText,
  type Adapter,
} from './adapters';
import { answerMessage, parseAsk, readyMessage, statusMessage } from './protocol';
const PARENT_ORIGIN = `chrome-extension://${chrome.runtime.id}`;
const INPUT_TIMEOUT_MS = 8000;
const ANSWER_TIMEOUT_MS = 120000;
const POLL_MS = 700;

function post(message: unknown): void {
  window.parent.postMessage(message, PARENT_ORIGIN);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitForInput(adapter: Adapter): Promise<HTMLElement | null> {
  const deadline = Date.now() + INPUT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const input = findElement(document, adapter.input);
    if (input) return input;
    await sleep(400);
  }
  return null;
}

async function waitForAnswer(adapter: Adapter): Promise<string | null> {
  const deadline = Date.now() + ANSWER_TIMEOUT_MS;
  let previous: string | null = null;
  let stableTicks = 0;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    const current = responseSnapshot(document, adapter).text;
    if (current && current === previous) {
      stableTicks += 1;
      if (stableTicks >= 2) return current;
    } else {
      stableTicks = 0;
      previous = current;
    }
  }
  return previous;
}

type TabAsk = {
  source: 'dz23-app';
  type: 'DZ23_TAB_ASK';
  id: string;
  provider: string;
  text: string;
  submit: boolean;
};

type TabResult = {
  id: string;
  ok: boolean;
  state: 'typed' | 'sent' | 'answered' | 'failed' | 'incomplete';
  text?: string;
  reason?: string;
};

function parseTabAsk(value: unknown): TabAsk | null {
  if (typeof value !== 'object' || value === null) return null;
  const message = value as Record<string, unknown>;
  if (message.source !== 'dz23-app' || message.type !== 'DZ23_TAB_ASK') return null;
  if (typeof message.id !== 'string' || message.id.length < 8 || message.id.length > 100) return null;
  if (typeof message.provider !== 'string' || message.provider.length < 1 || message.provider.length > 64) return null;
  if (typeof message.text !== 'string' || !message.text.trim() || message.text.length > 20000) return null;
  return {
    source: 'dz23-app',
    type: 'DZ23_TAB_ASK',
    id: message.id,
    provider: message.provider,
    text: message.text,
    submit: message.submit !== false,
  };
}

async function waitForNewTabAnswer(adapter: Adapter, baseline: { count: number; text: string | null }): Promise<string | null> {
  const deadline = Date.now() + ANSWER_TIMEOUT_MS;
  let previous: string | null = null;
  let stableTicks = 0;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    const current = responseSnapshot(document, adapter);
    const isNew = current.count > baseline.count || (current.text !== null && current.text !== baseline.text);
    if (!isNew || !current.text) {
      stableTicks = 0;
      continue;
    }
    if (current.text === previous) {
      stableTicks += 1;
      if (stableTicks >= 2) return current.text;
    } else {
      stableTicks = 0;
      previous = current.text;
    }
  }
  return null;
}

async function handleTabAsk(ask: TabAsk): Promise<TabResult> {
  const adapter = adapterForHost(location.host) ?? adapterFor(ask.provider);
  dismissOverlays(adapter);
  dismissConsent();
  if (needsLogin(adapter)) return { id: ask.id, ok: false, state: 'failed', reason: 'precisa de login nesta IA' };
  if (hitLimit(adapter)) return { id: ask.id, ok: false, state: 'failed', reason: 'limite de uso ou captcha' };
  const input = await waitForInput(adapter);
  if (!input) return { id: ask.id, ok: false, state: 'failed', reason: 'campo de mensagem não encontrado' };
  const baseline = responseSnapshot(document, adapter);
  if (!setFieldText(input, ask.text)) return { id: ask.id, ok: false, state: 'failed', reason: 'campo não aceitou o texto' };
  if (!ask.submit) return { id: ask.id, ok: true, state: 'typed' };
  const send = findElement(document, adapter.send);
  if (!send) return { id: ask.id, ok: false, state: 'failed', reason: 'botão de enviar não encontrado' };
  if (send.hasAttribute('disabled') || send.getAttribute('aria-disabled') === 'true') {
    return { id: ask.id, ok: false, state: 'failed', reason: 'botão de envio indisponível' };
  }
  send.click();
  const answer = await waitForNewTabAnswer(adapter, baseline);
  if (!answer) return { id: ask.id, ok: false, state: 'incomplete', reason: 'resposta nova completa não confirmada dentro do tempo' };
  return { id: ask.id, ok: true, state: 'answered', text: answer.slice(0, 30000) };
}

async function handleAsk(id: string, provider: string, text: string, submit: boolean, selectors?: Adapter): Promise<void> {
  const base = adapterForHost(location.host) ?? adapterFor(provider);
  const adapter: Adapter = selectors ? { ...base, input: selectors.input, send: selectors.send, response: selectors.response } : base;

  dismissOverlays(adapter);
  dismissConsent();
  if (needsLogin(adapter)) {
    post(statusMessage(id, 'failed', 'precisa de login nesta IA'));
    return;
  }
  if (hitLimit(adapter)) {
    post(statusMessage(id, 'failed', 'limite de uso ou captcha; use o envio manual'));
    return;
  }

  const input = await waitForInput(adapter);
  if (!input) {
    post(statusMessage(id, 'failed', 'campo de mensagem não encontrado'));
    return;
  }
  if (!setFieldText(input, text)) {
    post(statusMessage(id, 'failed', 'campo não aceitou o texto'));
    return;
  }
  post(statusMessage(id, 'typed'));

  if (!submit) return;
  const send = findElement(document, adapter.send);
  if (!send) {
    post(statusMessage(id, 'failed', 'botão de enviar não encontrado'));
    return;
  }
  if (send.hasAttribute('disabled') || send.getAttribute('aria-disabled') === 'true') {
    post(statusMessage(id, 'failed', 'botão de envio indisponível; verifique o chat'));
    return;
  }
  send.click();
  post(statusMessage(id, 'sent'));

  const answer = await waitForAnswer(adapter);
  if (answer) {
    post(answerMessage(id, answer));
  } else {
    post(statusMessage(id, 'failed', 'resposta não apareceu dentro do tempo'));
  }
}

function installFrameBridge(): void {
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.origin !== PARENT_ORIGIN) return;
    if (event.source !== window.parent) return;
    const ask = parseAsk(event.data);
    if (!ask) return;
    const selectors: Adapter | undefined = ask.selectors
      ? {
          ...(adapterForHost(location.host) ?? adapterFor(ask.provider)),
          input: ask.selectors.input,
          send: ask.selectors.send,
          response: ask.selectors.answer,
        }
      : undefined;
    void handleAsk(ask.id, ask.provider, ask.text, ask.submit, selectors);
  });

  post(readyMessage(location.host));

  // Fecha banners de consentimento cedo, para não cobrirem o chat na captura.
  setTimeout(() => {
    dismissConsent();
  }, 1800);
}

function installTabBridge(): void {
  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (typeof message === 'object' && message !== null && (message as Record<string, unknown>).type === 'DZ23_TAB_PING') {
      sendResponse({ ok: true, host: location.host });
      return false;
    }
    if (typeof message === 'object' && message !== null && (message as Record<string, unknown>).type === 'DZ23_TAB_STATUS') {
      const adapter = adapterForHost(location.host) ?? adapterFor('generic');
      dismissOverlays(adapter);
      dismissConsent();
      if (needsLogin(adapter)) {
        sendResponse({ ready: false, reason: 'login necessário' });
        return false;
      }
      if (hitLimit(adapter)) {
        sendResponse({ ready: false, reason: 'limite de uso ou captcha' });
        return false;
      }
      if (!findElement(document, adapter.input)) {
        sendResponse({ ready: false, reason: 'campo de mensagem ainda não carregou' });
        return false;
      }
      sendResponse({ ready: true });
      return false;
    }
    const ask = parseTabAsk(message);
    if (!ask) return false;
    void handleTabAsk(ask)
      .then((result) => {
        sendResponse(result);
      })
      .catch((error: unknown) => sendResponse({ id: ask.id, ok: false, state: 'failed', reason: String(error) } satisfies TabResult));
    return true;
  });
}

if (window.top === window.self) installTabBridge();
else installFrameBridge();
