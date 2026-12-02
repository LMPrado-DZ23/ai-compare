/**
 * Service worker: abre o app, guarda respostas capturadas e libera domínios
 * personalizados em tempo de execução (permissão + regra dinâmica).
 *
 * A regra dinâmica tem o mesmo escopo da estática: apenas `sub_frame` do
 * domínio autorizado. Nada de `<all_urls>` e nada de `main_frame`.
 */
const APP_PAGE = 'app.html';
const ANSWERS_KEY = 'dz23Answers';
const MAX_ANSWERS = 50;

interface StoreAnswerMessage {
  type: 'DZ23_STORE_ANSWER';
  providerId: string;
  text: string;
  prompt: string;
}

interface AllowOriginMessage {
  type: 'DZ23_ALLOW_ORIGIN';
  origin: string;
}

interface StoredAnswer {
  providerId: string;
  text: string;
  prompt: string;
  at: number;
}

function isStoreAnswer(value: unknown): value is StoreAnswerMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as Record<string, unknown>;
  return (
    message.type === 'DZ23_STORE_ANSWER' &&
    typeof message.providerId === 'string' &&
    typeof message.text === 'string' &&
    typeof message.prompt === 'string'
  );
}

function isAllowOrigin(value: unknown): value is AllowOriginMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as Record<string, unknown>;
  return message.type === 'DZ23_ALLOW_ORIGIN' && typeof message.origin === 'string';
}

async function storeAnswer(message: StoreAnswerMessage): Promise<void> {
  const stored = await chrome.storage.local.get([ANSWERS_KEY]);
  const current = Array.isArray(stored[ANSWERS_KEY]) ? (stored[ANSWERS_KEY] as StoredAnswer[]) : [];
  const next: StoredAnswer[] = [
    ...current.slice(-(MAX_ANSWERS - 1)),
    { providerId: message.providerId, text: message.text.slice(0, 30000), prompt: message.prompt.slice(0, 20000), at: Date.now() },
  ];
  await chrome.storage.local.set({ [ANSWERS_KEY]: next });
}

async function allowOrigin(origin: string): Promise<boolean> {
  let host: string;
  try {
    const url = new URL(origin);
    if (url.protocol !== 'https:') return false;
    host = url.hostname;
  } catch {
    return false;
  }
  const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
  if (!granted) return false;
  const ruleId = 1000 + (Date.now() % 100000);
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [ruleId],
    addRules: [
      {
        id: ruleId,
        priority: 2,
        action: {
          type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
          requestHeaders: [
            { header: 'Sec-Fetch-Dest', operation: chrome.declarativeNetRequest.HeaderOperation.SET, value: 'document' },
            { header: 'Sec-Fetch-Site', operation: chrome.declarativeNetRequest.HeaderOperation.SET, value: 'same-origin' },
            { header: 'Sec-Fetch-Mode', operation: chrome.declarativeNetRequest.HeaderOperation.SET, value: 'navigate' },
          ],
          responseHeaders: [
            { header: 'x-frame-options', operation: chrome.declarativeNetRequest.HeaderOperation.REMOVE },
            { header: 'content-security-policy', operation: chrome.declarativeNetRequest.HeaderOperation.REMOVE },
          ],
        },
        condition: {
          resourceTypes: [chrome.declarativeNetRequest.ResourceType.SUB_FRAME],
          requestDomains: [host],
        },
      },
    ],
  });
  return true;
}

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
});

chrome.action.onClicked.addListener(() => {
  void chrome.tabs.create({ url: chrome.runtime.getURL(APP_PAGE) });
});

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (isStoreAnswer(message)) {
    void storeAnswer(message).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (isAllowOrigin(message)) {
    void allowOrigin(message.origin)
      .then((ok) => sendResponse({ ok }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  return false;
});
