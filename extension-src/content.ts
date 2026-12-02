/**
 * Content script: roda na aba do provedor (modo abas) ou no iframe (modo painéis).
 *
 * Regras de segurança:
 * - no iframe, só aceita `postMessage` da origem exata da extensão e do `window.parent`;
 * - na aba, só aceita mensagem de runtime com `sender.id === chrome.runtime.id`,
 *   enviada pelo service worker para uma aba que ELE registrou na missão;
 * - sem missão, o script não faz nada (nenhum observador global, nenhum clique).
 *
 * Protocolo: DZ23_ASK → DZ23_STATUS (typed/sent/failed) → DZ23_ANSWER (iframe) e,
 * no modo abas, a resposta volta pelo retorno de `sendMessage`.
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
const ANSWER_TIMEOUT_MS = 150000;
const POLL_MS = 500;
/** Piso de tempo de geração: evita capturar a resposta antes do primeiro token. */
const ANSWER_MIN_MS = 3000;
/** Silêncio exigido (rodadas de 500 ms) só conta se o botão de parar sumiu. */
const STABLE_ROUNDS = 4;

type Result = { ok: true; text: string } | { ok: false; reason: string };
type StatusSink = (state: 'typed' | 'sent', reason?: string) => void;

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
  const startedAt = Date.now();
  let previous: string | null = null;
  let stableRounds = 0;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    const current = lastAnswer(document, adapter);
    // Botão de parar visível = ainda gerando, mesmo com o texto parado.
    const streaming = findElement(document, adapter.stop) !== null;
    if (current && current === previous && !streaming && Date.now() - startedAt >= ANSWER_MIN_MS) {
      stableRounds += 1;
      if (stableRounds >= STABLE_ROUNDS) return current;
    } else {
      stableRounds = 0;
      previous = current;
    }
  }
  return previous;
}

/**
 * Ciclo comum: fecha overlays, checa login/limite, digita, envia e lê.
 * Retorna o texto ou o motivo da falha — quem chama decide como reportar.
 */
async function runAsk(adapter: Adapter, text: string, submit: boolean, onStatus: StatusSink): Promise<Result> {
  dismissOverlays(adapter);
  dismissConsent();
  if (needsLogin(adapter)) return { ok: false, reason: 'precisa de login nesta IA' };
  if (hitLimit(adapter)) return { ok: false, reason: 'limite de uso ou captcha; use o envio manual' };

  const input = await waitForInput(adapter);
  if (!input) return { ok: false, reason: 'campo de mensagem não encontrado' };
  if (!setFieldText(input, text)) return { ok: false, reason: 'campo não aceitou o texto' };
  onStatus('typed');

  if (!submit) return { ok: false, reason: 'texto digitado sem envio' };
  const send = findElement(document, adapter.send);
  if (!send) return { ok: false, reason: 'botão de enviar não encontrado' };
  if (send.hasAttribute('disabled') || send.getAttribute('aria-disabled') === 'true') {
    return { ok: false, reason: 'botão de envio indisponível; verifique o chat' };
  }
  send.click();
  onStatus('sent');

  const answer = await waitForAnswer(adapter);
  if (!answer || !answer.trim()) return { ok: false, reason: 'resposta não apareceu dentro do tempo' };
  return { ok: true, text: answer.trim() };
}

/** Caminho do iframe: reporta por postMessage para a página da extensão. */
async function handleFrameAsk(id: string, provider: string, text: string, submit: boolean, selectors?: Adapter): Promise<void> {
  const base = adapterForHost(location.host) ?? adapterFor(provider);
  const adapter: Adapter = selectors ? { ...base, input: selectors.input, send: selectors.send, response: selectors.response } : base;
  const result = await runAsk(adapter, text, submit, (state) => post(statusMessage(id, state)));
  if (result.ok) post(answerMessage(id, result.text));
  else post(statusMessage(id, 'failed', result.reason));
}

function main(): void {
  const isTop = window.top === window.self;

  if (!isTop) {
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
      void handleFrameAsk(ask.id, ask.provider, ask.text, ask.submit, selectors);
    });
    post(readyMessage(location.host));
    setTimeout(() => dismissConsent(), 1800);
    return;
  }

  // Aba orquestrada: só o service worker da própria extensão fala aqui.
  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return false;
    if (typeof message !== 'object' || message === null) return false;
    const data = message as Record<string, unknown>;
    if (typeof data.missionId !== 'string' || typeof data.providerId !== 'string') return false;
    const adapter = adapterForHost(location.host) ?? adapterFor(data.providerId);
    if (data.type === 'DZ23_TAB_PROBE') {
      sendResponse({
        ok: true,
        hasInput: findElement(document, adapter.input) !== null,
        needsLogin: needsLogin(adapter),
        limit: hitLimit(adapter),
        host: location.host,
      });
      return false;
    }
    if (data.type !== 'DZ23_TAB_ASK') return false;
    if (typeof data.text !== 'string' || data.text.length > 20000) return false;
    void runAsk(adapter, data.text, data.submit !== false, () => undefined).then(sendResponse, (error: unknown) =>
      sendResponse({ ok: false, reason: String(error) }),
    );
    return true;
  });
}

main();
