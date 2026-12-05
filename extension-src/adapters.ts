/**
 * Adaptadores por provedor: DADOS em extension/adapters.json, validados no
 * build. Nenhum seletor é avaliado como código.
 *
 * Host é normalizado uma única vez (minúsculo, sem `www.`), com casamento por
 * sufixo para subdomínios — resolve o F4 (chave `www.` vs host sem `www.`).
 */
import data from '../extension/adapters.json' with { type: 'json' };

export type Strategy = 'textarea' | 'contenteditable' | 'prosemirror';

export interface Adapter {
  readonly input: readonly string[];
  readonly send: readonly string[];
  readonly stop: readonly string[];
  readonly response: readonly string[];
  readonly userMessage: readonly string[];
  readonly streamingDone: readonly string[];
  readonly dismiss: readonly string[];
  readonly loginMarker: readonly string[];
  readonly limitMarker: readonly string[];
  readonly strategy: Strategy;
}

interface RawAdapter {
  strategy?: string;
  input?: string[];
  send?: string[];
  stop?: string[];
  response?: string[];
  userMessage?: string[];
  streamingDone?: string[];
  dismiss?: string[];
  loginMarker?: string[];
  limitMarker?: string[];
}

const RAW_HOSTS = (data as { hosts?: Record<string, RawAdapter> }).hosts ?? {};

function toStrategy(value: string | undefined): Strategy {
  return value === 'contenteditable' || value === 'prosemirror' ? value : 'textarea';
}

function normalizeAdapter(raw: RawAdapter): Adapter {
  return {
    strategy: toStrategy(raw.strategy),
    input: raw.input ?? [],
    send: raw.send ?? [],
    stop: raw.stop ?? [],
    response: raw.response ?? [],
    userMessage: raw.userMessage ?? [],
    streamingDone: raw.streamingDone ?? [],
    dismiss: raw.dismiss ?? [],
    loginMarker: raw.loginMarker ?? [],
    limitMarker: raw.limitMarker ?? [],
  };
}

/** Host canônico: minúsculo e sem prefixo `www.`. */
export function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/^www\./, '');
}

export const ADAPTERS: Readonly<Record<string, Adapter>> = Object.fromEntries(
  Object.entries(RAW_HOSTS)
    .filter(([host]) => host !== 'generic')
    .map(([host, raw]) => [normalizeHost(host), normalizeAdapter(raw)]),
);

export const GENERIC_ADAPTER: Adapter = normalizeAdapter(RAW_HOSTS.generic ?? {});

/** Adaptador pelo host da página, com casamento exato e por sufixo. */
export function adapterForHost(host: string): Adapter | null {
  const normalized = normalizeHost(host);
  const exact = ADAPTERS[normalized];
  if (exact) return exact;
  for (const [key, adapter] of Object.entries(ADAPTERS)) {
    if (normalized.endsWith(`.${key}`)) return adapter;
  }
  return null;
}

/** Compatibilidade: adaptador por id de provedor (usado nos testes). */
export function adapterFor(providerId: string): Adapter {
  return ADAPTERS[normalizeHost(providerId)] ?? GENERIC_ADAPTER;
}

export function hosts(): string[] {
  return Object.keys(ADAPTERS);
}

/** Primeiro elemento visível que casa com a lista de seletores. */
export function findElement(root: ParentNode, selectors: readonly string[]): HTMLElement | null {
  for (const selector of selectors) {
    const element = root.querySelector(selector);
    if (element instanceof HTMLElement && element.offsetParent !== null) return element;
  }
  return null;
}

/** Preenche textarea/input ou contenteditable disparando eventos reais. */
export function setFieldText(element: HTMLElement, text: string): boolean {
  element.focus();
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
    descriptor?.set?.call(element, text);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    return element.value === text;
  }
  if (element.isContentEditable) {
    const selection = window.getSelection();
    if (!selection) return false;
    const range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand('insertText', false, text);
    element.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
    return element.textContent?.includes(text.slice(0, Math.min(24, text.length))) ?? false;
  }
  return false;
}

/** Texto da última resposta do provedor (ou null se ainda não houver). */
export function lastAnswer(root: ParentNode, adapter: Adapter): string | null {
  return responseSnapshot(root, adapter).text;
}

/** Snapshot mínimo para distinguir uma resposta nova de uma resposta antiga. */
export function responseSnapshot(root: ParentNode, adapter: Adapter): { count: number; text: string | null } {
  const elements = adapter.response
    .flatMap((selector) => [...root.querySelectorAll(selector)])
    .filter((element): element is HTMLElement => element instanceof HTMLElement);
  const last = elements.at(-1);
  const text = last?.innerText?.trim() ?? '';
  return { count: elements.length, text: text.length > 0 ? text : null };
}

/** Fecha banners/modais conhecidos antes de procurar o campo. */
export function dismissOverlays(adapter: Adapter): void {
  for (const selector of adapter.dismiss) {
    for (const node of document.querySelectorAll(selector)) {
      if (node instanceof HTMLElement && node.offsetParent !== null) node.click();
    }
  }
}

const REJECT_TEXT = /^(rejeitar|recusar|reject|decline|recusar todos|rejeitar todos|decline all)$/i;
const ACCEPT_TEXT = /^(aceitar|aceito|accept|concordar|concordo|got it|entendi|ok)$/i;

/** Seletores de CMPs conhecidos: sempre a opção de recusar/decidir, nunca "aceitar tudo". */
const CMP_REJECT = [
  '#onetrust-reject-all-handler',
  '#CybotCookiebotDialogBodyButtonDecline',
  '#CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll',
  'button[data-testid="cookie-policy-banner-decline"]',
  'button[aria-label*="Reject"]',
  'button[aria-label*="Recusar"]',
];

/**
 * Fecha banners de consentimento por texto (Claude/ChatGPT variam o DOM).
 * Prefere recusar não essenciais; nunca toca em login.
 */
export function dismissConsent(): number {
  let closed = 0;
  for (const selector of CMP_REJECT) {
    const button = document.querySelector(selector);
    if (button instanceof HTMLElement && button.offsetParent !== null) {
      button.click();
      closed += 1;
    }
  }
  const cookieDialog = [...document.querySelectorAll('div[role="dialog"], section, aside')].find((node) =>
    /cookie|consentimento|privacidade/i.test(node.textContent ?? ''),
  );
  if (cookieDialog) {
    const close = cookieDialog.querySelector('button[aria-label*="Close"], button[aria-label*="Fechar"], button[aria-label*="close"]');
    if (close instanceof HTMLElement && close.offsetParent !== null) {
      close.click();
      closed += 1;
    }
  }
  const buttons = [...document.querySelectorAll('button, [role="button"]')].filter(
    (node): node is HTMLElement => node instanceof HTMLElement && node.offsetParent !== null,
  );
  for (const button of buttons) {
    const label = (button.innerText || button.getAttribute('aria-label') || '').trim();
    if (!label || label.length > 40) continue;
    if (REJECT_TEXT.test(label) || ACCEPT_TEXT.test(label)) {
      button.click();
      closed += 1;
      if (closed >= 5) break;
    }
  }
  return closed;
}

/** Sinal de que a página pede login (não tentamos autenticar). */
export function needsLogin(adapter: Adapter): boolean {
  if (adapter.loginMarker.some((selector) => document.querySelector(selector) !== null)) return true;
  return [...document.querySelectorAll('button, a, [role="button"]')].some((node) => {
    if (!(node instanceof HTMLElement) || node.offsetParent === null) return false;
    const label = (node.innerText || node.getAttribute('aria-label') || '').trim().toLowerCase();
    return /^(entrar|login|log in|sign in|fazer login|iniciar sess[aã]o|cadastre-se)$/.test(label);
  });
}

/** Sinal de limite de uso/captcha. */
export function hitLimit(adapter: Adapter): boolean {
  if (adapter.limitMarker.some((selector) => document.querySelector(selector) !== null)) return true;
  return /(limite (?:de uso|atingido)|limit reached|usage limit|captcha|try again later)/i.test(document.body?.innerText ?? '');
}
