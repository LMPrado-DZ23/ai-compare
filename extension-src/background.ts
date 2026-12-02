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
/** Abas orquestradas por missão: missionId → providerId → tabId. */
const MISSION_TABS = new Map<string, Map<string, number>>();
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

interface OpenTabMessage {
  type: 'DZ23_OPEN_TAB';
  missionId: string;
  providerId: string;
  url: string;
  focus?: boolean;
}

interface FocusTabMessage {
  type: 'DZ23_FOCUS_TAB';
  missionId: string;
  providerId: string;
}

interface TabAskMessage {
  type: 'DZ23_TAB_ASK';
  missionId: string;
  providerId: string;
  text: string;
}

interface CloseTabsMessage {
  type: 'DZ23_CLOSE_TABS';
  missionId: string;
}

function isOpenTab(value: unknown): value is OpenTabMessage {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return m.type === 'DZ23_OPEN_TAB' && typeof m.missionId === 'string' && typeof m.providerId === 'string' && typeof m.url === 'string';
}

function isFocusTab(value: unknown): value is FocusTabMessage {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return m.type === 'DZ23_FOCUS_TAB' && typeof m.missionId === 'string' && typeof m.providerId === 'string';
}

function isTabAsk(value: unknown): value is TabAskMessage {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return m.type === 'DZ23_TAB_ASK' && typeof m.missionId === 'string' && typeof m.providerId === 'string' && typeof m.text === 'string';
}

function isCloseTabs(value: unknown): value is CloseTabsMessage {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return m.type === 'DZ23_CLOSE_TABS' && typeof m.missionId === 'string';
}

function registerTab(missionId: string, providerId: string, tabId: number): void {
  const map = MISSION_TABS.get(missionId) ?? new Map<string, number>();
  map.set(providerId, tabId);
  MISSION_TABS.set(missionId, map);
}

/** Abre (ou reaproveita) a aba do provedor, sem descartá-la durante a missão. */
async function openProviderTab(message: OpenTabMessage): Promise<{ ok: boolean; tabId?: number; reason?: string }> {
  let url: URL;
  try {
    url = new URL(message.url);
  } catch {
    return { ok: false, reason: 'url inválida' };
  }
  if (url.protocol !== 'https:') return { ok: false, reason: 'só https' };
  const known = MISSION_TABS.get(message.missionId)?.get(message.providerId);
  if (known !== undefined) {
    try {
      await chrome.tabs.update(known, { autoDiscardable: false, ...(message.focus ? { active: true } : {}) });
      if (message.focus) await chrome.windows.update((await chrome.tabs.get(known)).windowId, { focused: true });
      return { ok: true, tabId: known };
    } catch {
      /* aba sumiu: abre de novo */
    }
  }
  const tab = await chrome.tabs.create({ url: url.href, active: Boolean(message.focus) });
  if (typeof tab.id !== 'number') return { ok: false, reason: 'aba sem id' };
  try {
    await chrome.tabs.update(tab.id, { autoDiscardable: false });
  } catch {
    /* recurso indisponível em alguns builds */
  }
  registerTab(message.missionId, message.providerId, tab.id);
  return { ok: true, tabId: tab.id };
}

async function focusProviderTab(message: FocusTabMessage): Promise<boolean> {
  const tabId = MISSION_TABS.get(message.missionId)?.get(message.providerId);
  if (tabId === undefined) return false;
  try {
    const tab = await chrome.tabs.update(tabId, { active: true });
    if (typeof tab?.windowId === 'number') await chrome.windows.update(tab.windowId, { focused: true });
    return true;
  } catch {
    return false;
  }
}

interface GridMessage {
  type: 'DZ23_OPEN_GRID';
  missionId: string;
  bounds: { width: number; height: number };
  providers: Array<{ id: string; url: string }>;
}

function isOpenGrid(value: unknown): value is GridMessage {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    m.type === 'DZ23_OPEN_GRID' &&
    typeof m.missionId === 'string' &&
    typeof m.bounds === 'object' &&
    Array.isArray(m.providers) &&
    m.providers.length > 0 &&
    m.providers.length <= 4 &&
    m.providers.every((p) => typeof p === 'object' && p !== null && typeof (p as Record<string, unknown>).url === 'string')
  );
}

/**
 * Grade de janelas reais: cada IA numa janela própria, lado a lado.
 * É o caminho compatível para provedores que recusam iframe — sem alterar
 * cabeçalhos de segurança do navegador nem falsificar contexto de requisição.
 */
async function openGrid(message: GridMessage): Promise<{ ok: boolean; tabs: string[]; reason?: string }> {
  const total = message.providers.length;
  const cols = total <= 1 ? 1 : 2;
  const rows = Math.ceil(total / cols);
  const width = Math.max(480, Math.floor(message.bounds.width / cols));
  const height = Math.max(420, Math.floor(message.bounds.height / rows));
  const tabs: string[] = [];
  for (let index = 0; index < total; index += 1) {
    const provider = message.providers[index]!;
    let url: URL;
    try {
      url = new URL(provider.url);
    } catch {
      continue;
    }
    if (url.protocol !== 'https:') continue;
    const column = index % cols;
    const row = Math.floor(index / cols);
    try {
      const win = await chrome.windows.create({
        url: url.href,
        focused: index === 0,
        type: 'normal',
        left: column * width,
        top: row * height,
        width,
        height,
      });
      const tabId = win?.tabs?.[0]?.id;
      if (typeof tabId === 'number') {
        registerTab(message.missionId, provider.id, tabId);
        try {
          await chrome.tabs.update(tabId, { autoDiscardable: false });
        } catch {
          /* recurso opcional */
        }
        tabs.push(provider.id);
      }
    } catch (error) {
      return { ok: false, tabs, reason: String(error) };
    }
  }
  return { ok: tabs.length > 0, tabs };
}

interface TabProbeMessage {
  type: 'DZ23_TAB_PROBE';
  missionId: string;
  providerId: string;
}

function isTabProbe(value: unknown): value is TabProbeMessage {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return m.type === 'DZ23_TAB_PROBE' && typeof m.missionId === 'string' && typeof m.providerId === 'string';
}

/** Pré-checagem: a aba tem campo de mensagem, pede login ou mostra limite? */
async function probeTab(message: TabProbeMessage): Promise<{ ok: boolean; hasInput?: boolean; needsLogin?: boolean; limit?: boolean; reason?: string }> {
  const tabId = MISSION_TABS.get(message.missionId)?.get(message.providerId);
  if (tabId === undefined) return { ok: false, reason: 'aba não registrada para esta missão' };
  try {
    const reply = (await chrome.tabs.sendMessage(tabId, {
      type: 'DZ23_TAB_PROBE',
      missionId: message.missionId,
      providerId: message.providerId,
    })) as { ok?: boolean; hasInput?: boolean; needsLogin?: boolean; limit?: boolean; reason?: string } | undefined;
    return reply
      ? {
          ok: reply.ok === true,
          hasInput: reply.hasInput === true,
          needsLogin: reply.needsLogin === true,
          limit: reply.limit === true,
          reason: reply.reason,
        }
      : { ok: false, reason: 'aba não respondeu' };
  } catch (error) {
    return { ok: false, reason: String(error) };
  }
}

/** Envia o pedido para a aba registrada e devolve o texto capturado. */async function askTab(message: TabAskMessage): Promise<{ ok: boolean; text?: string; reason?: string }> {
  const tabId = MISSION_TABS.get(message.missionId)?.get(message.providerId);
  if (tabId === undefined) return { ok: false, reason: 'aba não registrada para esta missão' };
  let lastError = 'sem resposta da aba';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const reply = (await chrome.tabs.sendMessage(tabId, {
        type: 'DZ23_TAB_ASK',
        missionId: message.missionId,
        providerId: message.providerId,
        text: message.text.slice(0, 20000),
        submit: true,
      })) as { ok?: boolean; text?: string; reason?: string } | undefined;
      if (!reply) return { ok: false, reason: 'aba não respondeu' };
      if (reply.ok && typeof reply.text === 'string') return { ok: true, text: reply.text };
      return { ok: false, reason: reply.reason ?? 'falha na aba' };
    } catch (error) {
      lastError = String(error);
      await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)));
    }
  }
  return { ok: false, reason: lastError };
}

async function closeMissionTabs(message: CloseTabsMessage): Promise<void> {
  const map = MISSION_TABS.get(message.missionId);
  MISSION_TABS.delete(message.missionId);
  if (!map) return;
  for (const tabId of map.values()) {
    try {
      await chrome.tabs.remove(tabId);
    } catch {
      /* aba já fechada */
    }
  }
}


function isEnableFrames(value: unknown): value is EnableFramesMessage {
  return typeof value === 'object' && value !== null && (value as Record<string, unknown>).type === 'DZ23_ENABLE_FRAMES';
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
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
  if (isOpenTab(message)) {
    void openProviderTab(message)
      .then((result) => sendResponse(result))
      .catch((error: unknown) => sendResponse({ ok: false, reason: String(error) }));
    return true;
  }
  if (isFocusTab(message)) {
    void focusProviderTab(message)
      .then((ok) => sendResponse({ ok }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (isTabAsk(message)) {
    void askTab(message)
      .then((result) => sendResponse(result))
      .catch((error: unknown) => sendResponse({ ok: false, reason: String(error) }));
    return true;
  }
  if (isOpenGrid(message)) {
    void openGrid(message)
      .then((result) => sendResponse(result))
      .catch((error: unknown) => sendResponse({ ok: false, tabs: [], reason: String(error) }));
    return true;
  }
  if (isTabProbe(message)) {
    void probeTab(message)
      .then((result) => sendResponse(result))
      .catch((error: unknown) => sendResponse({ ok: false, reason: String(error) }));
    return true;
  }
  if (isCloseTabs(message)) {
    void closeMissionTabs(message).then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});
