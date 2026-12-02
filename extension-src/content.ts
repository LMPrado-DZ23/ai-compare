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
  lastAnswer,
  needsLogin,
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
    const current = lastAnswer(document, adapter);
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

function main(): void {
  if (window.top === window.self) return; // nunca na aba principal do site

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

main();
