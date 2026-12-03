/**
 * Catalogo de plataformas (formato v2).
 *
 * Dado, nao codigo: cada plataforma descreve os passos para receber a pergunta,
 * os seletores de captura e, quando existe, como obter o link publico da
 * resposta. Nada aqui e baixado da rede em runtime: o catalogo entra no bundle.
 *
 * Seletores de UI de terceiro apodrecem. Por isso `verified` existe, por isso ha
 * fallback em cada etapa, e por isso o passo `submit` tenta botao, Enter e
 * formulario nessa ordem.
 */

import { validateProvider } from './handlers.js';

/** @typedef {'information'|'agents'|'assistant'} ProviderType */

import { PLATFORM_META } from './platform-meta.js';

const EXCLUDE = ['nav', 'footer', 'button', 'svg', 'script', 'style'];

const CAP_GENERIC = {
  container: ['[data-message-author-role="assistant"]', '[class*="assistant"]', '[class*="message"]'],
  content: ['[class*="markdown"]', '[class*="prose"]', '[class*="markdown-body"]', '.whitespace-pre-wrap'],
  exclude: EXCLUDE
};

/** @param {string[]} container @param {string[]} content @param {string[]} [exclude] */
function capture(container, content, exclude = EXCLUDE) {
  return { container, content, exclude };
}

/**
 * Passos padrao de uma plataforma de chat.
 * @param {string[]} input
 * @param {string[]} submit
 * @param {{successSelector?: string[], extra?: any[], timeoutMs?: number}} [options]
 */
function chatSteps(input, submit, options = {}) {
  const steps = [
    { action: 'waitFor', selectors: input, timeoutMs: 30000 },
    { action: 'focus', selectors: input },
    { action: 'setValue', selectors: input, value: 'prompt' },
    { action: 'triggerEvents', selectors: input, events: ['input', 'change'] },
    {
      action: 'submit',
      submitSelectors: submit,
      strategies: ['button', 'enter', 'form'],
      timeoutMs: options.timeoutMs || 25000,
      success: {
        selector: options.successSelector || [],
        whenEditorEmpty: true,
        waitMs: 4000
      }
    }
  ];
  return steps.concat(options.extra || []);
}

/**
 * Plataformas cujo composer foi encontrado na página pública pela verificação
 * automatizada (`e2e/verify-sites.mjs` → `docs/evidence/site-verification.json`).
 *
 * Atualizar este conjunto SÓ com evidência nova: rode a verificação e copie os
 * ids com status `composer-ok`. As demais continuam `verified: false` porque
 * exigem login, captcha ou estão fora do ar — não porque o seletor esteja errado.
 */
const VERIFIED_IDS = new Set([
  'chatgpt',
  'gemini',
  'grok',
  'metaso',
  'yiyan',
  'yuanbao',
  'arena',
  'kimi',
  'qianwen',
  'qwen',
  'xiaohongshu',
  'perplexity',
  'zai',
  'mistral',
  'minimax'
]);

/**
 * Plataformas que NÃO carregam dentro de iframe, mesmo com XFO/CSP removidos
 * (`e2e/diagnose-embed.mjs` → `docs/evidence/embed-matrix.json`, 2026-12-02).
 * Para elas o comparador abre uma aba e roda a automação lá.
 */
const NO_EMBED_IDS = new Set(['nanoai']);

/** @param {any} definition */
function site(definition) {
  const meta = PLATFORM_META[definition.id] || {};
  return {
    supportUrlQuery: false,
    verified: VERIFIED_IDS.has(definition.id),
    embed: !NO_EMBED_IDS.has(definition.id),
    vendor: meta.vendor || 'desconhecido',
    category: meta.category || 'chat',
    modalities: meta.modalities || ['texto'],
    models: meta.models || [],
    api: meta.api || 'não pública',
    docs: meta.docs || '',
    adapter: 'declarativo',
    sendMethod: 'botão de enviar, com Enter como reserva',
    captureMethod: 'seletores do site + comparação com o texto anterior',
    fallbacks: ['aba', 'Enter'],
    ...definition
  };
}

/**
 * @type {Array<any>}
 */
export const PROVIDERS = [
  site({
    id: 'chatgpt',
    name: 'ChatGPT',
    url: 'https://chatgpt.com/',
    origin: 'https://chatgpt.com',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['#prompt-textarea', 'div.ProseMirror[contenteditable="true"]', 'textarea[name="prompt"]', 'div[contenteditable="true"]'],
      ['button[data-testid="composer-send-button"]', 'button[data-testid="send-button"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]'],
      { successSelector: ['[data-message-author-role="user"]'] }
    ),
    capture: capture(
      ['[data-message-author-role="assistant"]', 'article', 'main'],
      ['[class*="MarkdownRoot"]', '.markdown.prose', '.markdown', 'div.whitespace-pre-wrap', 'p']
    ),
    share: {
      trigger: ['button[aria-label="Share"]', 'button[aria-label*="share" i]'],
      linkSelector: ['button[aria-label="Copy link"]', 'button[aria-label*="copy link" i]'],
      urlPattern: '^https://chatgpt\\.com/(share|s)/'
    }
  }),
  site({
    id: 'gemini',
    name: 'Gemini',
    url: 'https://gemini.google.com/app',
    origin: 'https://gemini.google.com',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['rich-textarea div[contenteditable="true"]', 'div.ql-editor', 'div[contenteditable="true"]'],
      ['button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]', 'button.send-button'],
      { successSelector: ['user-query', '[class*="user-query"]'] }
    ),
    capture: capture(
      ['model-response', 'structured-content-container.model-response-text', 'message-content'],
      ['.markdown', '[class*="markdown"]', 'message-content', 'p']
    )
  }),
  site({
    id: 'grok',
    name: 'Grok',
    url: 'https://grok.com/',
    origin: 'https://grok.com',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Submit" i]']
    ),
    capture: capture(['[class*="message-bubble"]', '[class*="response"]'], ['.prose', '[class*="markdown"]', '.whitespace-pre-wrap']),
    share: {
      trigger: ['button[aria-label*="Share" i]', 'button[text*="Share"]'],
      linkSelector: ['button[aria-label*="Copy" i]'],
      urlPattern: '^https://grok\\.com/(share|s)/'
    }
  }),
  site({
    id: 'claude',
    name: 'Claude',
    spoofNavigation: true,
    url: 'https://claude.ai/new',
    origin: 'https://claude.ai',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['div[contenteditable="true"].ProseMirror', 'div[contenteditable="true"]'],
      ['button[aria-label="Send Message"]', 'button[type="submit"]']
    ),
    capture: capture(['[data-testid="conversation-turn"]', '.font-claude-message'], ['.prose', '[class*="markdown"]']),
    share: {
      trigger: ['button[aria-label*="Share" i]'],
      linkSelector: ['button[aria-label*="Copy link" i]'],
      urlPattern: '^https://claude\\.ai/share/'
    }
  }),
  site({
    id: 'deepseek',
    name: 'DeepSeek',
    spoofNavigation: true,
    url: 'https://chat.deepseek.com/',
    origin: 'https://chat.deepseek.com',
    region: 'CN',
    type: 'assistant',
    steps: chatSteps(
      ['textarea#chat-input', 'textarea'],
      ['div[role="button"][aria-label*="send" i]', 'button[type="submit"]']
    ),
    capture: capture(
      ['div.ds-markdown.ds-assistant-message-main-content', 'div.ds-markdown', '[class*="ds-message"]'],
      ['div.ds-markdown-paragraph', '.ds-markdown', 'p']
    ),
    share: {
      trigger: ['button[aria-label*="share" i]', '[class*="share"]'],
      linkSelector: ['button[aria-label*="copy" i]'],
      urlPattern: '^https://chat\\.deepseek\\.com/(share|s)/'
    }
  }),
  site({
    id: 'dots',
    name: 'Dots',
    url: 'https://dots.ai/',
    origin: 'https://dots.ai',
    region: 'CN',
    type: 'assistant',
    steps: chatSteps(['div[contenteditable="true"]', 'textarea'], ['button[type="submit"]', 'button[aria-label*="send" i]']),
    capture: CAP_GENERIC
  }),
  site({
    id: 'doubao',
    name: 'Doubao',
    url: 'https://doubao.com/chat',
    origin: 'https://doubao.com',
    region: 'CN',
    type: 'assistant',
    steps: chatSteps(['textarea', 'div[contenteditable="true"]'], ['button[aria-label*="发送"]', 'button[type="submit"]']),
    capture: capture(['[class*="message-content"]', '[class*="bubble"]'], ['[class*="markdown"]', '.flow-markdown-body'])
  }),
  site({
    id: 'metaso',
    name: 'Metaso',
    url: 'https://metaso.cn/',
    origin: 'https://metaso.cn',
    region: 'CN',
    type: 'information',
    steps: chatSteps(['textarea', 'div[contenteditable="true"]'], ['button[type="submit"]']),
    capture: CAP_GENERIC
  }),
  site({
    id: 'yiyan',
    name: 'Yiyan',
    url: 'https://yiyan.baidu.com/chat',
    origin: 'https://yiyan.baidu.com',
    region: 'CN',
    type: 'assistant',
    steps: chatSteps(['textarea', 'div[contenteditable="true"]'], ['button[type="submit"]']),
    capture: capture(['[class*="answer"]', '[class*="message"]'], ['[class*="markdown"]', '.answer-content'])
  }),
  site({
    id: 'yuanbao',
    name: 'Yuanbao',
    url: 'https://yuanbao.tencent.com/chat/',
    origin: 'https://yuanbao.tencent.com',
    region: 'CN',
    type: 'assistant',
    steps: chatSteps(['div[contenteditable="true"]', 'textarea'], ['button[type="submit"]']),
    capture: capture(['[class*="agent-chat__bubble__content"]', '[class*="message"]'], ['[class*="markdown"]', '[class*="hyc-content"]'])
  }),
  site({
    id: 'arena',
    name: 'Arena',
    url: 'https://arena.ai/text/side-by-side',
    origin: 'https://arena.ai',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(['textarea', 'div[contenteditable="true"]'], ['button[type="submit"]']),
    capture: capture(['[class*="prose"]'], ['.prose', '[class*="markdown"]'])
  }),
  site({
    id: 'nanoai',
    name: 'NanoAI',
    url: 'https://nanoai.live/',
    origin: 'https://nanoai.live',
    region: 'CN',
    type: 'assistant',
    steps: chatSteps(['div[contenteditable="true"]', 'textarea'], ['button[type="submit"]']),
    capture: CAP_GENERIC
  }),
  site({
    id: 'chatglm',
    name: 'ChatGLM',
    url: 'https://chatglm.cn/main/alltoolsdetail',
    origin: 'https://chatglm.cn',
    region: 'CN',
    type: 'assistant',
    steps: chatSteps(['textarea', 'div[contenteditable="true"]'], ['button[type="submit"]']),
    capture: capture(['[class*="message"]'], ['[class*="markdown"]', '.markdown']),
    share: {
      trigger: ['[class*="share"]'],
      linkSelector: ['[class*="copy"]'],
      urlPattern: '^https://chatglm\\.cn/share/'
    }
  }),
  site({
    id: 'kimi',
    name: 'Kimi',
    url: 'https://kimi.com/',
    origin: 'https://kimi.com',
    region: 'CN',
    type: 'assistant',
    steps: chatSteps(['div[contenteditable="true"]', 'textarea'], ['button[type="submit"]']),
    capture: capture(['[class*="segment-content"]', '[class*="message"]'], ['[class*="markdown"]', '.markdown']),
    share: {
      trigger: ['[class*="share"]', 'button[aria-label*="分享"]'],
      linkSelector: ['[class*="copy"]'],
      urlPattern: '^https://(www\\.)?kimi\\.com/share/'
    }
  }),
  site({
    id: 'qianwen',
    name: 'Qianwen',
    url: 'https://www.qianwen.com/',
    origin: 'https://www.qianwen.com',
    region: 'CN',
    type: 'assistant',
    steps: chatSteps(['div[contenteditable="true"]', 'textarea'], ['button[type="submit"]']),
    capture: CAP_GENERIC,
    share: {
      trigger: ['[class*="share"]'],
      linkSelector: ['[class*="copy"]'],
      urlPattern: '^https://www\\.qianwen\\.com/share/'
    }
  }),
  site({
    id: 'qwen',
    name: 'Qwen',
    url: 'https://chat.qwen.ai/',
    origin: 'https://chat.qwen.ai',
    region: 'CN',
    type: 'assistant',
    steps: chatSteps(['textarea', 'div[contenteditable="true"]'], ['button[type="submit"]']),
    capture: capture(['[class*="message"]'], ['[class*="markdown"]'])
  }),
  site({
    id: 'zhida',
    name: 'Zhida',
    url: 'https://zhida.zhihu.com/',
    origin: 'https://zhida.zhihu.com',
    region: 'CN',
    type: 'information',
    steps: chatSteps(['div[contenteditable="true"]', 'textarea'], ['button[type="submit"]']),
    capture: CAP_GENERIC
  }),
  site({
    id: 'xiaohongshu',
    name: 'Xiaohongshu',
    url: 'https://www.xiaohongshu.com/search_result',
    origin: 'https://www.xiaohongshu.com',
    region: 'CN',
    type: 'information',
    supportUrlQuery: true,
    steps: [
      { action: 'waitFor', selectors: ['section', '[class*="note-item"]'], timeoutMs: 30000 },
      { action: 'focus', selectors: ['input[type="search"]', '#search-input'] },
      { action: 'setValue', selectors: ['input[type="search"]', '#search-input'], value: 'prompt' },
      { action: 'triggerEvents', selectors: ['input[type="search"]', '#search-input'], events: ['input', 'change'] },
      { action: 'submit', submitSelectors: ['button[type="submit"]'], strategies: ['button', 'enter'], success: { waitMs: 5000 } }
    ],
    capture: capture(['[class*="note-item"]', 'section'], ['[class*="title"]', '[class*="desc"]'])
  }),
  site({
    id: 'copilot',
    name: 'Copilot',
    url: 'https://copilot.com/',
    origin: 'https://copilot.com',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(['textarea', 'div[contenteditable="true"]'], ['button[type="submit"]']),
    capture: CAP_GENERIC,
    share: {
      trigger: ['[class*="share"]'],
      linkSelector: ['[class*="copy"]'],
      urlPattern: '^https://copilot\\.com/share/'
    }
  }),
  site({
    id: 'perplexity',
    name: 'Perplexity',
    url: 'https://www.perplexity.ai/',
    origin: 'https://www.perplexity.ai',
    region: 'US',
    type: 'information',
    supportUrlQuery: true,
    steps: chatSteps(['textarea', 'div[contenteditable="true"]'], ['button[type="submit"]', 'button[aria-label*="Submit" i]']),
    capture: capture(['[class*="prose"]', '[class*="answer"]'], ['.prose', '[class*="markdown"]'])
  }),
  site({
    id: 'poe',
    name: 'Poe',
    url: 'https://poe.com/',
    origin: 'https://poe.com',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(['textarea', 'div[contenteditable="true"]'], ['button[type="submit"]']),
    capture: capture(['[class*="Message"]'], ['[class*="Markdown"]', '[class*="markdown"]']),
    share: {
      trigger: ['[class*="Share"]'],
      linkSelector: ['[class*="Copy"]'],
      urlPattern: '^https://poe\\.com/'
    }
  }),
  site({
    id: 'zai',
    name: 'Z.ai',
    url: 'https://chat.z.ai/',
    origin: 'https://chat.z.ai',
    region: 'CN',
    type: 'assistant',
    steps: chatSteps(['textarea', 'div[contenteditable="true"]'], ['button[type="submit"]']),
    capture: CAP_GENERIC
  }),
  site({
    id: 'mistral',
    name: 'Mistral',
    url: 'https://chat.mistral.ai/chat',
    origin: 'https://chat.mistral.ai',
    region: 'EU',
    type: 'assistant',
    steps: chatSteps(['textarea', 'div[contenteditable="true"]'], ['button[type="submit"]']),
    capture: capture(['[class*="message"]'], ['[class*="prose"]', '[class*="markdown"]'])
  }),
  site({
    id: 'minimax',
    name: 'MiniMax',
    url: 'https://agent.minimax.io/chat',
    origin: 'https://agent.minimax.io',
    region: 'CN',
    type: 'agents',
    steps: chatSteps(['div[contenteditable="true"]', 'textarea'], ['button[type="submit"]']),
    capture: CAP_GENERIC
  }),
  site({
    id: 'huggingchat',
    name: 'HuggingChat',
    url: 'https://huggingface.co/chat/',
    origin: 'https://huggingface.co',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'notebooklm',
    name: 'NotebookLM',
    url: 'https://notebooklm.google.com/',
    origin: 'https://notebooklm.google.com',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'lmarena',
    name: 'LMArena',
    url: 'https://lmarena.ai/',
    origin: 'https://lmarena.ai',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'consensus',
    name: 'Consensus',
    url: 'https://consensus.app/',
    origin: 'https://consensus.app',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'elicit',
    name: 'Elicit',
    url: 'https://elicit.com/',
    origin: 'https://elicit.com',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'genspark',
    name: 'Genspark',
    url: 'https://www.genspark.ai/',
    origin: 'https://www.genspark.ai',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'aistudio',
    name: 'Google AI Studio',
    url: 'https://aistudio.google.com/',
    origin: 'https://aistudio.google.com',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'openrouter',
    name: 'OpenRouter',
    url: 'https://openrouter.ai/chat',
    origin: 'https://openrouter.ai',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'groq',
    name: 'Groq',
    url: 'https://console.groq.com/playground',
    origin: 'https://console.groq.com',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'cerebras',
    name: 'Cerebras',
    url: 'https://chat.cerebras.ai/',
    origin: 'https://chat.cerebras.ai',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'manus',
    name: 'Manus',
    url: 'https://manus.im/',
    origin: 'https://manus.im',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'v0',
    name: 'v0',
    url: 'https://v0.dev/',
    origin: 'https://v0.dev',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'lovable',
    name: 'Lovable',
    url: 'https://lovable.dev/',
    origin: 'https://lovable.dev',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'bolt',
    name: 'Bolt',
    url: 'https://bolt.new/',
    origin: 'https://bolt.new',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'replit',
    name: 'Replit',
    url: 'https://replit.com/',
    origin: 'https://replit.com',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  }),
  site({
    id: 'cursor',
    name: 'Cursor',
    url: 'https://cursor.com/',
    origin: 'https://cursor.com',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  })
];

/** @type {Map<string, any>} */
const BY_ID = new Map(PROVIDERS.map((provider) => [provider.id, provider]));

/** @param {string} id */
export function getProvider(id) {
  return BY_ID.get(String(id || '')) || null;
}

/**
 * Encontra o provedor cujo origin casa com a URL recebida.
 * @param {string} rawUrl
 */
export function matchProviderByUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || ''));
  } catch {
    return null;
  }
  const needle = `${parsed.protocol}//${parsed.hostname}`;
  return PROVIDERS.find((provider) => provider.origin === needle) || null;
}

/**
 * Valida o catalogo inteiro. Lista vazia = ok.
 * @param {any[]} [list]
 */
export function validateCatalog(list = PROVIDERS) {
  const issues = [];
  const seen = new Set();

  if (list.length < 24) issues.push(`esperado ao menos 24 provedores, encontrado ${list.length}`);

  for (const provider of list) {
    if (!provider || typeof provider !== 'object') {
      issues.push('provedor invalido');
      continue;
    }
    const where = provider.id || '(sem id)';
    if (!/^[a-z0-9-]{2,32}$/.test(String(provider.id))) issues.push(`${where}: id invalido`);
    if (seen.has(provider.id)) issues.push(`${where}: id duplicado`);
    seen.add(provider.id);

    if (!provider.name || provider.name.length > 40) issues.push(`${where}: name ausente ou longo`);

    let url;
    try {
      url = new URL(provider.url);
    } catch {
      issues.push(`${where}: url invalida`);
      continue;
    }
    if (url.protocol !== 'https:') issues.push(`${where}: url precisa ser https`);
    if (`${url.protocol}//${url.hostname}` !== provider.origin) issues.push(`${where}: origin nao corresponde a url`);
    if (!['information', 'agents', 'assistant'].includes(provider.type)) issues.push(`${where}: type invalido`);
    if (typeof provider.supportUrlQuery !== 'boolean') issues.push(`${where}: supportUrlQuery precisa ser boolean`);
    if (typeof provider.verified !== 'boolean') issues.push(`${where}: verified precisa ser boolean`);

    issues.push(...validateProvider(provider));
  }

  return issues;
}

/** Origens unicas (para DNR). */
export function uniqueOrigins(list = PROVIDERS) {
  return [...new Set(list.map((provider) => provider.origin))];
}

/**
 * Nomes exibidos. A regra é: interface em português, nome da plataforma em
 * alfabeto latino. Só fica aqui o que difere do `name` do catálogo.
 *
 * (Os seletores com caracteres chineses que aparecem nos passos são strings da
 * própria interface dos sites — `发送`/`分享` são os rótulos do site, não texto
 * nosso; sem eles a automação não encontra o botão.)
 */
export const DISPLAY_NAMES = Object.freeze({
  arena: 'Arena.ai'
});

/** @param {any} provider */
export function displayName(provider) {
  return DISPLAY_NAMES[provider?.id] || provider?.name || '';
}

/** Ordem da home: os mais usados primeiro, como na tela de referencia. */
export const HOME_ORDER = [
  'chatgpt',
  'claude',
  'gemini',
  'copilot',
  'deepseek',
  'grok',
  'kimi',
  'mistral',
  'perplexity',
  'poe',
  'qwen',
  'zai',
  'yuanbao',
  'qianwen',
  'chatglm',
  'metaso',
  'doubao',
  'dots',
  'yiyan',
  'arena',
  'nanoai',
  'zhida',
  'xiaohongshu',
  'minimax',
  'huggingchat',
  'notebooklm',
  'lmarena',
  'consensus',
  'elicit',
  'genspark',
  'aistudio',
  'openrouter',
  'groq',
  'cerebras',
  'manus',
  'v0',
  'lovable',
  'bolt',
  'replit',
  'cursor'
];

/** Provedores na ordem da home (desconhecidos vao para o fim). */
export function providersInHomeOrder(list = PROVIDERS) {
  const rank = new Map(HOME_ORDER.map((id, index) => [id, index]));
  return [...list].sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99));
}
