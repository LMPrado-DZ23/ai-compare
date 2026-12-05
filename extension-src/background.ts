/**
 * Service worker: abre o app, guarda respostas capturadas e libera domínios
 * personalizados em tempo de execução (permissão + regra dinâmica).
 *
 * A regra dinâmica tem o mesmo escopo da estática: apenas `sub_frame` do
 * domínio autorizado. Nada de `<all_urls>` e nada de `main_frame`.
 */
import config from '../extension/config/providers.json' with { type: 'json' };

const ANSWERS_KEY = 'dz23Answers';
const MAX_ANSWERS = 50;
const TAB_BINDINGS_KEY = 'dz23TabBindings';
const MAX_BINDINGS = 64;
const FRAME_DOMAINS = [
  ...new Set(config.providers.map((provider) => new URL(provider.url).hostname.replace(/^www\./, ''))),
];

/**
 * Libera iframes SÓ na aba da extensão.
 *
 * `initiatorDomains` não casa com origens chrome-extension no Chrome atual;
 * regras de sessão aceitam `tabIds`, então a remoção de XFO/CSP vale apenas para
 * a aba registrada. Outra aba/página mantém as proteções. A regra morre quando
 * a aba fecha.
 */
async function enableFrames(tabId: number): Promise<boolean> {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [tabId],
    addRules: [
      {
        id: tabId,
        priority: 1,
        action: {
          type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
          responseHeaders: [
            { header: 'x-frame-options', operation: chrome.declarativeNetRequest.HeaderOperation.REMOVE },
            { header: 'content-security-policy', operation: chrome.declarativeNetRequest.HeaderOperation.REMOVE },
            { header: 'content-security-policy-report-only', operation: chrome.declarativeNetRequest.HeaderOperation.REMOVE },
          ],
        },
        condition: {
          resourceTypes: [chrome.declarativeNetRequest.ResourceType.SUB_FRAME],
          requestDomains: FRAME_DOMAINS,
          tabIds: [tabId],
        },
      },
    ],
  });
  return true;
}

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

interface BindTabMessage {
  type: 'DZ23_BIND_TAB';
  missionId: string;
  providerId: string;
  tabId: number;
  origin: string;
}

interface AskBoundTabMessage {
  type: 'DZ23_ASK_BOUND_TAB';
  missionId: string;
  providerId: string;
  id: string;
  text: string;
  submit: boolean;
}

interface UnbindMissionMessage {
  type: 'DZ23_UNBIND_MISSION';
  missionId: string;
}

interface DiscoverTabsMessage {
  type: 'DZ23_DISCOVER_TABS';
}

interface DiscoveredTab {
  tabId: number;
  providerId: string;
  origin: string;
  active: boolean;
  ready: boolean;
  reason?: string;
}

interface TabBinding {
  missionId: string;
  providerId: string;
  tabId: number;
  origin: string;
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

function validId(value: unknown, max = 120): value is string {
  return typeof value === 'string' && value.length >= 8 && value.length <= max;
}

function isBindTab(value: unknown): value is BindTabMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as Record<string, unknown>;
  return (
    message.type === 'DZ23_BIND_TAB' &&
    validId(message.missionId) &&
    typeof message.providerId === 'string' &&
    message.providerId.length <= 64 &&
    Number.isInteger(message.tabId) &&
    typeof message.origin === 'string'
  );
}

function isAskBoundTab(value: unknown): value is AskBoundTabMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as Record<string, unknown>;
  return (
    message.type === 'DZ23_ASK_BOUND_TAB' &&
    validId(message.missionId) &&
    typeof message.providerId === 'string' &&
    message.providerId.length <= 64 &&
    validId(message.id, 200) &&
    typeof message.text === 'string' &&
    Boolean(message.text.trim()) &&
    message.text.length <= 20000 &&
    typeof message.submit === 'boolean'
  );
}

function isUnbindMission(value: unknown): value is UnbindMissionMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as Record<string, unknown>;
  return message.type === 'DZ23_UNBIND_MISSION' && validId(message.missionId);
}

function isDiscoverTabs(value: unknown): value is DiscoverTabsMessage {
  return typeof value === 'object' && value !== null && (value as Record<string, unknown>).type === 'DZ23_DISCOVER_TABS';
}

function providerOrigin(providerId: string): string | null {
  const provider = config.providers.find((item) => item.id === providerId);
  if (!provider) return null;
  try {
    return new URL(provider.url).origin;
  } catch {
    return null;
  }
}

function isExtensionSender(sender: chrome.runtime.MessageSender): boolean {
  return typeof sender.url === 'string' && sender.url.startsWith(chrome.runtime.getURL(''));
}

async function readBindings(): Promise<TabBinding[]> {
  const stored = await chrome.storage.local.get([TAB_BINDINGS_KEY]);
  return Array.isArray(stored[TAB_BINDINGS_KEY]) ? (stored[TAB_BINDINGS_KEY] as TabBinding[]) : [];
}

async function writeBindings(bindings: TabBinding[]): Promise<void> {
  await chrome.storage.local.set({ [TAB_BINDINGS_KEY]: bindings.slice(-MAX_BINDINGS) });
}

async function waitForTabOrigin(tabId: number, expectedOrigin: string): Promise<chrome.tabs.Tab> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const tab = await chrome.tabs.get(tabId);
    try {
      if (new URL(tab.url ?? '').origin === expectedOrigin) return tab;
    } catch {
      /* a aba ainda está navegando ou não expôs URL */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('a aba não chegou ao domínio oficial dentro do prazo');
}

async function waitForTabReady(tabId: number): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      const response = await sendTabMessage(tabId, { source: 'dz23-app', type: 'DZ23_TAB_PING' });
      if (response && typeof response === 'object' && (response as { ok?: unknown }).ok === true) return;
    } catch {
      /* content script ainda não foi instalado ou a página está navegando */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('content script da aba não ficou pronto dentro do prazo');
}

async function readTabStatus(tabId: number): Promise<{ ready: boolean; reason?: string }> {
  try {
    const response = await sendTabMessage(tabId, { source: 'dz23-app', type: 'DZ23_TAB_STATUS' });
    if (response && typeof response === 'object') {
      const status = response as { ready?: unknown; reason?: unknown };
      return {
        ready: status.ready === true,
        ...(typeof status.reason === 'string' && status.reason ? { reason: status.reason } : {}),
      };
    }
  } catch {
    return { ready: false, reason: 'ponte da extensão ainda não está pronta' };
  }
  return { ready: false, reason: 'não foi possível verificar a sessão' };
}

async function bindTab(message: BindTabMessage): Promise<{ ok: boolean; reason?: string }> {
  const expectedOrigin = providerOrigin(message.providerId);
  if (!expectedOrigin || message.origin !== expectedOrigin) return { ok: false, reason: 'provedor ou origem inválida' };
  try {
    await waitForTabOrigin(message.tabId, expectedOrigin);
    await waitForTabReady(message.tabId);
    const status = await readTabStatus(message.tabId);
    if (!status.ready) return { ok: false, reason: status.reason ?? 'aba sem sessão pronta para uso' };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
  const bindings = await readBindings();
  const next = bindings.filter((item) => !(item.missionId === message.missionId && item.providerId === message.providerId));
  next.push({ ...message, at: Date.now() });
  await writeBindings(next);
  return { ok: true };
}

function sendTabMessage(tabId: number, message: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, { frameId: 0 }, (response) => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(response);
    });
  });
}

async function askBoundTab(message: AskBoundTabMessage): Promise<unknown> {
  const expectedOrigin = providerOrigin(message.providerId);
  const binding = (await readBindings()).find(
    (item) => item.missionId === message.missionId && item.providerId === message.providerId,
  );
  if (!expectedOrigin || !binding || binding.origin !== expectedOrigin) throw new Error('aba não vinculada à missão');
  const tab = await chrome.tabs.get(binding.tabId);
  let actualOrigin = '';
  try {
    actualOrigin = new URL(tab.url ?? '').origin;
  } catch {
    throw new Error('aba vinculada sem URL válida');
  }
  if (actualOrigin !== expectedOrigin) throw new Error('a aba vinculada mudou de origem');
  return sendTabMessage(binding.tabId, {
    source: 'dz23-app',
    type: 'DZ23_TAB_ASK',
    id: message.id,
    provider: message.providerId,
    text: message.text,
    submit: message.submit,
  });
}

async function unbindMission(missionId: string): Promise<void> {
  await writeBindings((await readBindings()).filter((item) => item.missionId !== missionId));
}

async function discoverTabs(): Promise<DiscoveredTab[]> {
  const tabs = await chrome.tabs.query({});
  const discovered = tabs.flatMap((tab) => {
    if (typeof tab.id !== 'number' || typeof tab.url !== 'string') return [];
    let origin = '';
    try {
      origin = new URL(tab.url).origin;
    } catch {
      return [];
    }
    const provider = config.providers.find((item) => {
      try {
        return new URL(item.url).origin === origin;
      } catch {
        return false;
      }
    });
    if (!provider) return [];
    return [{ tabId: tab.id, providerId: provider.id, origin, active: Boolean(tab.active) }];
  });
  return Promise.all(discovered.map(async (tab) => ({ ...tab, ...(await readTabStatus(tab.tabId)) })));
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
  try {
    const url = new URL(origin);
    if (url.protocol !== 'https:') return false;
  } catch {
    return false;
  }
  const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
  if (!granted) return false;
  // Não removemos XFO/CSP de forma global: a regra dinâmica valeria para
  // qualquer aba que embutisse o host. Provedores personalizados usam aba.
  return true;
}

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
});

interface EnableFramesMessage {
  type: 'DZ23_ENABLE_FRAMES';
}

function isEnableFrames(value: unknown): value is EnableFramesMessage {
  return typeof value === 'object' && value !== null && (value as Record<string, unknown>).type === 'DZ23_ENABLE_FRAMES';
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (isDiscoverTabs(message)) {
    if (!isExtensionSender(sender)) {
      sendResponse({ ok: false, reason: 'origem da extensão exigida' });
      return false;
    }
    void discoverTabs()
      .then((tabs) => sendResponse({ ok: true, tabs }))
      .catch((error: unknown) => sendResponse({ ok: false, reason: String(error) }));
    return true;
  }
  if (isEnableFrames(message)) {
    const tabId = sender.tab?.id;
    if (typeof tabId !== 'number') {
      sendResponse({ ok: false, reason: 'sem aba' });
      return false;
    }
    void enableFrames(tabId)
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => sendResponse({ ok: false, reason: String(error) }));
    return true;
  }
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
  if (isBindTab(message)) {
    if (!isExtensionSender(sender)) {
      sendResponse({ ok: false, reason: 'origem da extensão exigida' });
      return false;
    }
    void bindTab(message)
      .then((result) => sendResponse(result))
      .catch((error: unknown) => sendResponse({ ok: false, reason: String(error) }));
    return true;
  }
  if (isAskBoundTab(message)) {
    if (!isExtensionSender(sender)) {
      sendResponse({ ok: false, reason: 'origem da extensão exigida' });
      return false;
    }
    void askBoundTab(message)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error: unknown) => sendResponse({ ok: false, reason: error instanceof Error ? error.message : String(error) }));
    return true;
  }
  if (isUnbindMission(message)) {
    if (!isExtensionSender(sender)) {
      sendResponse({ ok: false, reason: 'origem da extensão exigida' });
      return false;
    }
    void unbindMission(message.missionId)
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => sendResponse({ ok: false, reason: String(error) }));
    return true;
  }
  return false;
});
