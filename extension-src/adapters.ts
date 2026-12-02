/**
 * Adaptadores por provedor: seletores do campo, do botão de enviar e da
 * resposta. Tudo é DADO; nenhum seletor é avaliado como código.
 *
 * Se um provedor mudar o layout, o adaptador falha de forma controlada e o
 * painel orienta o envio manual.
 */

export interface Adapter {
  readonly input: readonly string[];
  readonly send: readonly string[];
  readonly answer: readonly string[];
}

export const GENERIC_ADAPTER: Adapter = {
  input: ['textarea', 'div[contenteditable="true"]', '[role="textbox"]'],
  send: ['button[type="submit"]', 'button[aria-label*="Send"]', 'button[aria-label*="Enviar"]'],
  answer: ['article', '[class*="markdown"]', '[class*="message"]'],
};

export const ADAPTERS: Readonly<Record<string, Adapter>> = {
  chatgpt: {
    input: ['#prompt-textarea', 'div.ProseMirror[contenteditable="true"]', 'textarea[data-id="root"]'],
    send: ['[data-testid="send-button"]', 'button[aria-label*="Send"]', 'button[aria-label*="Enviar"]'],
    answer: ['[data-message-author-role="assistant"]'],
  },
  claude: {
    input: ['div[contenteditable="true"].ProseMirror', 'div[contenteditable="true"]'],
    send: ['button[aria-label*="Send"]', 'button[aria-label*="Enviar"]'],
    answer: ['div.font-claude-message', '[data-testid="chat-message-text"]'],
  },
  deepseek: {
    input: ['textarea#chat-input', 'textarea', 'div[contenteditable="true"]'],
    send: ['div[role="button"][aria-disabled="false"]', 'button[type="submit"]'],
    answer: ['.ds-markdown', '[class*="markdown"]'],
  },
  gemini: {
    input: ['div.ql-editor[contenteditable="true"]', 'rich-textarea div[contenteditable="true"]'],
    send: ['button[aria-label*="Send"]', 'button[aria-label*="Enviar"]'],
    answer: ['model-response message-content', '.model-response-text'],
  },
};

export function adapterFor(providerId: string): Adapter {
  return ADAPTERS[providerId] ?? GENERIC_ADAPTER;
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
  const elements = adapter.answer
    .flatMap((selector) => [...root.querySelectorAll(selector)])
    .filter((element): element is HTMLElement => element instanceof HTMLElement);
  const last = elements.at(-1);
  const text = last?.innerText?.trim() ?? '';
  return text.length > 0 ? text : null;
}
