/**
 * Content script injetado nos sites oficiais (somente nos domínios do catálogo).
 *
 * Recebe do painel da extensão um pedido para preencher o campo de mensagem e,
 * opcionalmente, enviar. Nunca lê cookies, nunca envia dados para servidor
 * externo: só manipula o campo visível da própria página.
 *
 * Limitação honesta: os seletores mudam quando o site muda. Quando o campo não
 * é encontrado, o painel avisa e o usuário cola manualmente.
 */
(() => {
  const HOST = location.host.replace(/^www\./, '');

  const SELECTORS = {
    'chatgpt.com': { input: ['#prompt-textarea', 'textarea[data-id="root"]', 'div.ProseMirror'], send: ['[data-testid="send-button"]', 'button[aria-label*="Send"]'] },
    'claude.ai': { input: ['div[contenteditable="true"].ProseMirror', 'div[contenteditable="true"]'], send: ['button[aria-label*="Send"]', 'button[aria-label*="Enviar"]'] },
    'gemini.google.com': { input: ['div.ql-editor[contenteditable="true"]', 'rich-textarea div[contenteditable="true"]'], send: ['button[aria-label*="Send"]', 'button[aria-label*="Enviar"]'] },
    'grok.com': { input: ['textarea', 'div[contenteditable="true"]'], send: ['button[type="submit"]', 'button[aria-label*="Send"]'] },
    'chat.deepseek.com': { input: ['textarea', 'div[contenteditable="true"]'], send: ['button[aria-label*="Send"]', 'div[role="button"][aria-disabled="false"]'] },
    'chat.qwen.ai': { input: ['textarea', 'div[contenteditable="true"]'], send: ['button[type="submit"]'] },
    'www.kimi.com': { input: ['div[contenteditable="true"]', 'textarea'], send: ['button[type="submit"]', 'button[aria-label*="Send"]'] },
    'chat.mistral.ai': { input: ['textarea', 'div[contenteditable="true"]'], send: ['button[type="submit"]'] },
    'copilot.com': { input: ['textarea', 'div[contenteditable="true"]'], send: ['button[aria-label*="Send"]', 'button[type="submit"]'] },
    'poe.com': { input: ['textarea', 'div[contenteditable="true"]'], send: ['button[aria-label*="Send"]', 'button[type="submit"]'] },
    'chat.z.ai': { input: ['textarea', 'div[contenteditable="true"]'], send: ['button[type="submit"]'] },
    'www.minimax.io': { input: ['textarea', 'div[contenteditable="true"]'], send: ['button[type="submit"]'] },
    'www.perplexity.ai': { input: ['textarea', 'div[contenteditable="true"]'], send: ['button[aria-label*="Submit"]', 'button[type="submit"]'] },
    'openrouter.ai': { input: ['textarea'], send: ['button[type="submit"]'] },
  };

  const generic = { input: ['textarea', 'div[contenteditable="true"]', '[role="textbox"]'], send: ['button[type="submit"]', 'button[aria-label*="Send"]'] };
  const config = SELECTORS[HOST] ?? generic;

  function findFirst(selectors) {
    for (const selector of selectors) {
      const element = document.querySelector(selector);
      if (element) return element;
    }
    return null;
  }

  function setText(element, text) {
    element.focus();
    if (element.tagName === 'TEXTAREA' || element.tagName === 'INPUT') {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(element, text);
      element.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    if (element.isContentEditable) {
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      document.execCommand('insertText', false, text);
      element.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
      return true;
    }
    return false;
  }

  function reply(type, detail) {
    window.parent.postMessage({ source: 'dz23-inject', type, detail, host: HOST }, '*');
  }

  /** O campo pode demorar a montar (SPA). Tenta por até 8 segundos. */
  function waitForInput(attempt = 0) {
    const input = findFirst(config.input);
    if (input) return Promise.resolve(input);
    if (attempt >= 16) return Promise.resolve(null);
    return new Promise((resolve) => {
      setTimeout(() => resolve(waitForInput(attempt + 1)), 500);
    });
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window.parent || event.origin !== chrome.runtime.getURL('').replace(/\/$/, '')) return;
    const data = event.data;
    if (!data || data.source !== 'dz23-panel' || data.type !== 'fill') return;
    const input = await waitForInput();
    if (!input) {
      reply('status', { ok: false, reason: 'campo não encontrado' });
      return;
    }
    const ok = setText(input, String(data.text ?? ''));
    if (!ok) {
      reply('status', { ok: false, reason: 'campo não editável' });
      return;
    }
    if (!data.submit) {
      reply('status', { ok: true, submitted: false, reason: 'prompt preenchido' });
      return;
    }
    setTimeout(() => {
      const send = findFirst(config.send);
      if (!send || send.disabled || send.getAttribute('aria-disabled') === 'true') {
        reply('status', { ok: false, reason: 'botão de envio indisponível; verifique o chat' });
        return;
      }
      send.click();
      reply('status', { ok: true, submitted: true, reason: 'clique de envio acionado; entrega não confirmada' });
    }, 350);
  });

  reply('ready', { ok: true });
})();
