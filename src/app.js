import { createStore, currentWorkspace, viewSession, withWorkspace } from './state/store.js';
import {
  LIMITS,
  buildExport,
  initialState,
  newId,
  normalizeState,
  oneLine,
  parseImport,
  safeHttpsUrl,
  text,
} from './core/schema.js';
import { findLegacyState, getItem, initStorage, removeItem, setItem, storageEstimate, storageMode } from './core/storage.js';
import { generate, listModels, mapLimit } from './core/gateway-client.js';
import { averageLatency } from './core/latency.js';
import { chatEntry, finalEntry, findRecord } from './core/transcript.js';
import { substituteAgent } from './core/debate.js';
import { addRequirement, applyRequirements } from './core/requirements.js';
import { buildMasterPrompt } from './core/handoff.js';
import { normalizeConfig, createTemplate, upsertTemplate, duplicateTemplate } from './core/team.js';
import { compatibilityFor } from './data/compatibility.js';
import { authFor, isNoLogin } from './data/auth.js';
import { composeWithMemory, createMemoryEntry, upsertMemory } from './core/memory.js';
import { createAttachment, preparePrompt, ATTACHMENT_LIMITS } from './core/attachments.js';
import { createKeyStore, chromeAdapter, memoryAdapter } from './core/keys-store.js';
import {
  ROLES,
  advance as advanceMission,
  createMission,
  isValidMission,
  participants,
  progress as missionProgress,
  promptFor,
  record as recordAnswer,
} from './core/consensus.js';
import { PROVIDERS } from './data/providers.js';
import { PROMPT_PACKS, TEMPLATES, debatePrompt } from './data/templates.js';
import { QUALITY_PROTOCOL } from './data/policy.js';
import { debounce, delegate, html, scrollTop, setHtml } from './lib/dom.js';
import { icon } from './lib/icons.js';
import { formatDateTime } from './lib/format.js';
import { copyText, downloadFile, pickFile, readFile } from './lib/download.js';
import { PIX } from './data/pix.js';
import { BASE, navHref } from './lib/paths.js';
import { IS_EXTENSION, comparePageUrl, providerOrigin } from './lib/platform.js';
import { runDebate } from './core/orchestrator.js';
import { createCheckpoint, parseCheckpoint, conflicts, resolveConflict } from './core/checkpoint.js';
import { serializeCustomProviders, parseCatalog, mergeCatalog } from './core/catalog.js';
import { CONNECTION_STATES, classifyProbe, connectionLabel, connectionRecord, connectionsSummary, operationalIds } from './core/connections.js';
import { avatar, confirmDialog, isModalOpen, showModal, showPalette, toast } from './ui/components.js';
import { providerById, providersOf } from './ui/context.js';
import { renderWorkspace } from './ui/views/workspace.js';
import { renderCompare } from './ui/views/compare.js';
import { renderConsensus } from './ui/views/consensus.js';
import { renderDirectory, renderHistory, renderLibrary, renderSettings } from './ui/views/meta.js';

const VERSION = '3.0.0';
const TOKEN_KEY = 'dz23.gateway.token';
const ROUTES = ['workspace', 'compare', 'consensus', 'history', 'directory', 'library', 'settings'];
const ROUTE_TITLES = {
  workspace: 'Workspace',
  compare: 'Comparador',
  consensus: 'Consensus Engine',
  history: 'Histórico',
  directory: 'Diretório',
  library: 'Biblioteca',
  settings: 'Configurações',
};

const store = createStore(initialState());
const runtime = {
  version: VERSION,
  search: '',
  providerFilter: 'all',
  historyWorkspace: '',
  sessionId: null,
  mission: null,
  team: null,
  token: '',
  providers: [],
  assignments: {},
  consent: false,
  busy: false,
  abort: null,
  runs: {},
  frameStatus: {},
  pendingAsks: new Map(),
  /** 'tabs' = abas orquestradas (sessão real, padrão na extensão) | 'embeds' = painéis embutidos. */
  executionMode: 'embeds',
  missionId: '',
  /** @type {Map<string, number>} providerId para tabId devolvido pelo service worker */
  missionTabs: new Map(),
  /** @type {Set<string>} provedores que recusaram iframe e passam a usar aba automaticamente */
  tabProviders: new Set(),
  /** @type {Record<string, {state: string, detail: string, checkedAt: number, source: string}>} */
  connections: {},
  /** @type {string[]} */
  extraRequirements: [],
  /** @type {Array<{name: string, text: string, chars: number}>} */
  attachments: [],
  /** @type {ReturnType<typeof createKeyStore> | null} */
  keyStore: null,
  debate: null,
  debateRunning: false,
  gateway: { status: 'unknown', providers: 0 },
  rememberToken: false,
  storage: { mode: storageMode(), estimate: null },
  booted: false,
};

/* ------------------------------------------------------------------ *
 * Boot
 * ------------------------------------------------------------------ */

export /** Baixa um JSON local (sem rede, sem chaves) para diagnóstico. */
function downloadJson(name, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Autodiagnóstico acionado por URL (`?selftest=1` ou `?selftest=send`): mede o
 * estado real das abas e, opcionalmente, envia um prompt curto para até 3 IAs.
 * Nunca inclui chave, cookie ou token.
 */
async function runSelfTest(mode) {
  const workspace = currentWorkspace(store.getState());
  const ids = workspace?.providerIds ?? [];
  const report = {
    at: new Date().toISOString(),
    mode,
    version: runtime.version,
    providers: [],
    sends: [],
    frames: runtime.frameStatus,
  };
  const results = await checkConnections(ids, { silent: true });
  report.providers = Object.entries(results).map(([id, entry]) => ({ id, state: entry.state, detail: entry.detail }));
  if (mode === 'send') {
    const ready = ids
      .map((id) => providerById(store.getState(), id))
      .filter((provider) => provider && CONNECTION_STATES[runtime.connections[provider.id]?.state]?.operational)
      .slice(0, 3);
    for (const provider of ready) {
      try {
        const text = await askTab(provider.id, 'Responda apenas com a palavra: ok');
        report.sends.push({ id: provider.id, ok: true, chars: text.length, preview: text.slice(0, 240) });
      } catch (error) {
        report.sends.push({ id: provider.id, ok: false, reason: String(error?.message ?? error).slice(0, 200) });
      }
    }
  }
  downloadJson('dz23-selftest.json', report);
  toast(`Autodiagnóstico (${mode}) concluído: relatório baixado.`);
  return report;
}

export async function boot() {
  const mode = await initStorage();
  runtime.storage.mode = mode;

  const knownProviderIds = new Set(PROVIDERS.map((provider) => provider.id));
  let stored = await getItem('state');
  let migratedFrom = '';

  if (!stored) {
    const legacy = await findLegacyState();
    if (legacy) {
      stored = legacy.value;
      migratedFrom = legacy.origin;
    }
  }

  const { state, warnings } = normalizeState(stored, { knownProviderIds });
  store.setState({ ...state, updatedAt: state.updatedAt || Date.now() }, 'boot');
  runtime.storage.estimate = await storageEstimate();
  runtime.booted = true;
  if (IS_EXTENSION) {
    try {
      runtime.checkpoint = parseCheckpoint(await getItem('debate-checkpoint'));
    } catch {
      runtime.checkpoint = null;
    }
    try {
      const storedDraft = await chrome.storage.local.get(['dz23Draft']);
      const draft = storedDraft.dz23Draft;
      const workspace = currentWorkspace(store.getState());
      if (typeof draft === 'string' && draft.trim() && workspace && !workspace.draft.trim()) {
        store.update((state) => withWorkspace(state, workspace.id, { draft: draft.slice(0, LIMITS.draft) }), 'draft');
      }
      if (typeof draft === 'string') await chrome.storage.local.remove('dz23Draft');
    } catch {
      /* popup indisponível */
    }
  }

  if (IS_EXTENSION) await enableFrameRules();
  try {
    const storedMode = localStorage.getItem(EXECUTION_KEY);
    runtime.executionMode = storedMode === 'tabs' ? 'tabs' : 'embeds';
  } catch {
    runtime.executionMode = 'embeds';
  }
  mountShell();
  routeFromLocation({ replace: true });
  bindEvents();
  if (IS_EXTENSION) setupExtensionBridge();
  try {
    const savedConnections = await getItem(CONNECTIONS_KEY);
    if (savedConnections && typeof savedConnections === 'object') runtime.connections = savedConnections;
  } catch {
    /* segue sem histórico de conexões */
  }
  // Não abrimos abas no boot: verificar conexões é ação do usuário e só abre
  // abas quando ele pede (ou quando a missão começa, restrita aos participantes).

  store.subscribe((next, reason) => {
    const workspace = currentWorkspace(next);
    runtime.mission = workspace ? runtime.mission : null;
    if (reason !== 'draft' && reason !== 'silent') renderView();
    schedulePersist();
  });

  schedulePersist(0);

  if (migratedFrom) {
    toast('Dados antigos importados para o novo armazenamento.', 'info');
  }
  for (const warning of warnings.slice(0, 2)) toast(warning, 'info');
  if (mode === 'local') toast('IndexedDB indisponível: usando armazenamento de compatibilidade.', 'info');
  if (mode === 'memory') toast('Armazenamento indisponível: os dados somem ao fechar a aba.', 'error');

  await loadMissionForActiveWorkspace();
  renderView();
  const selftest = new URLSearchParams(location.search).get('selftest');
  if (IS_EXTENSION && selftest && !runtime.selfTested) {
    runtime.selfTested = true;
    setTimeout(() => {
      void runSelfTest(selftest === 'send' ? 'send' : 'probe').catch((error) => toast(`Autodiagnóstico falhou: ${String(error).slice(0, 120)}`, 'error'));
    }, 1500);
  }
  if (IS_EXTENSION) {
    runtime.gateway = { status: 'unavailable', providers: 0 };
    void loadExtensionConfig();
    void drainStoredAnswers();
  } else {
    void detectGateway();
  }
}

/** Aplica a configuração remota (flags/URLs) sobre o catálogo embutido. */
async function loadExtensionConfig() {
  try {
    const { loadAppConfig } = await import('../config-loader.js');
    const { config, source } = await loadAppConfig();
    const byId = new Map(config.providers.map((provider) => [provider.id, provider]));
    for (const provider of PROVIDERS) {
      const remote = byId.get(provider.id);
      if (!remote) continue;
      provider.supportIframe = remote.supportIframe;
      provider.supportUrlQuery = remote.supportUrlQuery;
      provider.urlTemplate = remote.urlTemplate;
      provider.blockedReason = remote.blockedReason;
    }
    runtime.configSource = source;
    renderView();
    toast(`Configuração ${source === 'remote' ? 'remota' : source === 'cache' ? 'em cache' : 'embutida'} aplicada.`, 'info');
  } catch {
    /* segue com a configuração embutida */
  }
}

/** Importa respostas capturadas pela página compare.html/serviço. */
async function drainStoredAnswers() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  try {
    const stored = await chrome.storage.local.get(['dz23Answers']);
    const answers = Array.isArray(stored.dz23Answers) ? stored.dz23Answers : [];
    if (!answers.length) return;
    let imported = 0;
    for (const entry of answers) {
      if (!entry || typeof entry.text !== 'string' || typeof entry.providerId !== 'string') continue;
      const workspace = currentWorkspace(store.getState());
      const session = ensureSessionForPrompt(entry.prompt || workspace.draft || 'Perguntas comparadas');
      setResponseSilent(workspace.id, session.id, entry.providerId, entry.text);
      imported += 1;
    }
    await chrome.storage.local.set({ dz23Answers: [] });
    if (imported) {
      renderView();
      toast(`${imported} resposta(s) importada(s) dos painéis.`);
    }
  } catch {
    /* storage indisponível: ignora */
  }
}

/**
 * Descobre se este deploy tem gateway configurado.
 * Sem gateway, a interface esconde o painel de token e fica no modo assistido.
 */
async function detectGateway() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const response = await fetch('/api/health', { cache: 'no-store', signal: controller.signal });
    clearTimeout(timer);
    const data = await response.json();
    runtime.gateway = {
      status: data?.gateway === 'configured' ? 'configured' : 'unconfigured',
      providers: Number(data?.providers) || 0,
    };
  } catch {
    runtime.gateway = { status: 'unavailable', providers: 0 };
  }

  const saved = readSavedToken();
  if (saved) {
    runtime.token = saved;
    runtime.rememberToken = true;
    if (runtime.gateway.status === 'configured') await connectWithToken(saved, { silent: true });
  }
  renderView();
}

function readSavedToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveToken(token, remember) {
  try {
    if (remember) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* armazenamento indisponível: segue só em memória */
  }
  runtime.rememberToken = remember;
}

async function connectWithToken(token, { silent = false } = {}) {
  try {
    const { providers } = await listModels(token);
    runtime.token = token;
    runtime.providers = providers;
    for (const provider of providers) {
      if (!runtime.assignments[provider.id]) runtime.assignments[provider.id] = provider.id;
    }
    runtime.gateway = { status: 'configured', providers: providers.length };
    if (!silent) renderView();
    return true;
  } catch (error) {
    runtime.providers = [];
    if (!silent) toast(error?.message ?? 'Falha ao conectar o gateway.', 'error');
    return false;
  }
}

const persist = debounce(async () => {
  try {
    const state = store.getState();
    await setItem('state', { ...state, updatedAt: Date.now() });
  } catch (error) {
    toast(error?.message ?? 'Falha ao salvar. Exporte seus dados antes de sair.', 'error');
  }
}, 450);

function schedulePersist(delay = 450) {
  if (delay === 0) {
    persist.cancel();
    void setItem('state', { ...store.getState(), updatedAt: Date.now() }).catch(() => {});
    return;
  }
  persist();
}

/* ------------------------------------------------------------------ *
 * Shell e rotas
 * ------------------------------------------------------------------ */

const NAV = [
  ['workspace', 'grid', 'Workspace'],
  ['compare', 'columns', 'Comparador'],
  ['consensus', 'sparkle', 'Consensus'],
  ['history', 'clock', 'Histórico'],
  ['directory', 'layers', 'Diretório'],
  ['library', 'book', 'Biblioteca'],
  ['settings', 'settings', 'Ajustes'],
];

function mountShell() {
  setHtml(
    document.getElementById('app'),
    html`<div class="shell">
      <aside class="rail" id="rail" aria-label="Navegação principal">
        <a class="brand" href="${navHref('workspace')}" data-nav="workspace">
          <span class="brand-mark" aria-hidden="true">D<span class="brand-dot"></span></span>
          <span class="brand-text">DZ23<em>AI COMPARE</em></span>
          <span class="sr-only">— página inicial</span>
        </a>
        <nav class="rail-nav">
          ${NAV.map(
            ([view, iconName, label]) => html`<a class="rail-link" href="${navHref(view)}" data-nav="${view}" data-route="${view}" title="${label}">
              ${icon(iconName, 20)}<span>${label}</span>
            </a>`,
          )}
        </nav>
        <div class="rail-workspaces" id="rail-workspaces"></div>
        <div class="rail-foot">
          <button type="button" class="rail-link" data-action="open-palette" title="Comandos (Ctrl K)">
            ${icon('terminal', 20)}<span>Comandos</span>
          </button>
        </div>
      </aside>

      <div class="frame">
        <header class="topbar">
          <button type="button" class="icon-btn rail-toggle" data-action="toggle-rail" aria-label="Abrir menu" aria-expanded="false">${icon('menu', 20)}</button>
          <div class="topbar-title">
            <span class="topbar-crumb" id="crumb">Workspace</span>
            <strong id="topbar-workspace"></strong>
          </div>
          <div class="topbar-actions">
            <button type="button" class="icon-btn" data-action="open-palette" aria-label="Buscar comandos" title="Ctrl K">
              ${icon('search', 18)}
            </button>
            <button type="button" class="btn btn-primary btn-sm" data-action="new-session-from-topbar">${icon('plus', 15)} Nova rodada</button>
          </div>
        </header>
        <main id="main" class="main" tabindex="-1"></main>
      </div>
    </div>`,
  );
}

function routeFromLocation({ replace = false } = {}) {
  let path;
  if (IS_EXTENSION) {
    path = window.location.hash.replace(/^#\/?/, '');
    path = `/${path}`;
  } else {
    path = window.location.pathname;
    if (BASE && path.startsWith(BASE)) path = path.slice(BASE.length);
  }
  path = path.replace(/\/+$/, '') || '/';
  const view = path === '/' ? 'workspace' : path.slice(1);
  const target = ROUTES.includes(view) ? view : 'workspace';
  if (!ROUTES.includes(view) && !replace) {
    if (IS_EXTENSION) window.location.hash = `#/${target}`;
    else window.history.replaceState({}, '', navHref(target));
  }
  store.update((state) => ({ ...state, activeView: target }), 'route');
}

function navigate(view, { push = true } = {}) {
  if (!ROUTES.includes(view)) return;
  if (IS_EXTENSION) {
    if (push) window.location.hash = `#/${view}`;
  } else {
    const target = navHref(view);
    if (push && window.location.pathname !== target) {
      window.history.pushState({}, '', target);
    }
  }
  runtime.search = '';
  closeRail();
  store.update((state) => ({ ...state, activeView: view }), 'navigate');
  renderView();
  scrollTop();
}

function renderView() {
  const state = store.getState();
  const workspace = currentWorkspace(state);
  if (!workspace) return;

  const ctx = {
    state,
    workspace,
    settings: state.settings,
    runtime,
    storage: runtime.storage,
    allProviders: providersOf(state),
    lastSession: workspace.sessions.at(-1) ?? null,
    mission: runtime.mission,
  };

  const roots = {
    workspace: renderWorkspace,
    compare: renderCompare,
    consensus: renderConsensus,
    history: renderHistory,
    directory: renderDirectory,
    library: renderLibrary,
    settings: renderSettings,
  };

  const view = ROUTES.includes(state.activeView) ? state.activeView : 'workspace';
  setHtml(document.getElementById('main'), roots[view](ctx));
  if (view === 'consensus') {
    void hydrateMemory();
    void hydrateTeamConfig();
    void refreshTeamTemplates();
  }

  if (IS_EXTENSION) {
    if (runtime.layoutWorkspace !== workspace.id) {
      runtime.layoutWorkspace = workspace.id;
      const saved = Number(localStorage.getItem(`dz23.layout.${workspace.id}`));
      runtime.layout = [1, 2, 3, 4, 6, 9].includes(saved) ? saved : null;
    }
    armFrameTimeouts();
  }

  document.querySelectorAll('[data-route]').forEach((link) => {
    const active = link.dataset.route === view;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  const crumb = document.getElementById('crumb');
  if (crumb) crumb.textContent = ROUTE_TITLES[view];
  const workspaceLabel = document.getElementById('topbar-workspace');
  if (workspaceLabel) workspaceLabel.textContent = view === 'workspace' ? workspace.name : '';
  document.title = `${ROUTE_TITLES[view]} — DZ23 AI Compare`;

  renderRail(state);
  applyDensity();
  mountDraftCounter();
}

function renderRail(state) {
  const container = document.getElementById('rail-workspaces');
  if (!container) return;
  setHtml(
    container,
    html`<div class="rail-section">
      <span class="rail-section-label">Workspaces</span>
      <button type="button" class="icon-btn rail-add" data-action="new-workspace" aria-label="Novo workspace" title="Novo workspace">${icon('plus', 15)}</button>
    </div>
    <div class="spaces">
      ${state.workspaces.map(
        (workspace) => html`<button type="button" class="space-btn ${workspace.id === state.activeId ? 'is-active' : ''}"
          data-action="select-workspace" data-space="${workspace.id}" title="${workspace.name}">
          <span class="space-dot" aria-hidden="true"></span>
          <span class="space-name">${workspace.name}</span>
          <span class="space-count">${workspace.providerIds.length}</span>
        </button>`,
      )}
    </div>
    <section class="pix-support" aria-label="Apoie o DZ23">
      <div class="pix-support-head">
        <strong>${PIX.title}</strong>
        <span>${PIX.description}</span>
      </div>
      <button type="button" class="pix-qr-btn" data-action="open-pix" aria-label="Ampliar QR Code do Pix">
        <img class="pix-qr" src="${PIX.qr}" alt="QR Code Pix para ${PIX.beneficiary}" width="132" height="132" loading="lazy" />
      </button>
      <div class="pix-actions">
        <button type="button" class="btn btn-primary btn-sm" data-action="copy-pix">Copiar Pix</button>
        <a class="btn btn-quiet btn-sm" href="${PIX.qr}" download="dz23-pix.jpg">Salvar QR</a>
      </div>
      <p class="pix-note">${PIX.notice}</p>
      <dl class="pix-meta"><dt>Beneficiário</dt><dd>${PIX.beneficiary}</dd></dl>
    </section>
    <dialog id="pix-dialog" class="pix-dialog" aria-label="QR Code Pix ampliado">
      <div class="pix-dialog-body">
        <h2>${PIX.title}</h2>
        <img src="${PIX.qr}" alt="QR Code Pix ampliado para ${PIX.beneficiary}" width="320" height="320" />
        <p>${PIX.description}</p>
        <p class="pix-note">${PIX.notice}</p>
        <div class="pix-actions">
          <button type="button" class="btn btn-primary" data-action="copy-pix">Copiar Pix</button>
          <a class="btn btn-ghost" href="${PIX.qr}" download="dz23-pix.jpg">Salvar QR</a>
          <button type="button" class="btn btn-quiet" data-action="close-pix">Fechar</button>
        </div>
      </div>
    </dialog>`,
  );
}

function applyDensity() {
  const settings = store.getState().settings;
  document.documentElement.dataset.density = settings.compact ? 'compact' : 'cozy';
  document.documentElement.dataset.motion = settings.reduceMotion ? 'reduced' : 'full';
  document.documentElement.dataset.theme = resolveTheme(settings.theme);
}

function resolveTheme(theme) {
  if (theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return theme === 'light' ? 'light' : 'dark';
}

/* ------------------------------------------------------------------ *
 * Eventos
 * ------------------------------------------------------------------ */

function bindEvents() {
  delegate(document.body, 'click', '[data-action]', (event, element) => {
    const action = element.dataset.action;
    if (action === 'open-provider') return; // deixa o link seguir
    event.preventDefault();
    void handleAction(action, element, event);
  });

  delegate(document.body, 'click', '[data-nav]', (event, element) => {
    const view = element.dataset.nav;
    if (!view) return;
    event.preventDefault();
    navigate(view);
  });

  delegate(document.body, 'change', '[data-action="select-session"]', (event, element) => {
    runtime.sessionId = element.value;
    renderView();
  });

  delegate(document.body, 'change', '[data-action="filter-history-workspace"]', (event, element) => {
    runtime.historyWorkspace = element.value;
    renderView();
  });

  delegate(document.body, 'change', '[name="team-mode"]', (event, element) => {
    const mode = element.value;
    for (const panel of document.querySelectorAll('[data-team-panel]')) {
      panel.hidden = panel.dataset.teamPanel !== mode;
    }
    persistTeamFromForm();
  });

  delegate(document.body, 'change', '#team-rows select, #team-rows input', (event, element) => {
    updateTeamStatus(element.closest('[data-team-row]'));
    persistTeamFromForm();
  });

  delegate(document.body, 'input', '#team-rows input', (event, element) => {
    updateTeamStatus(element.closest('[data-team-row]'));
    persistTeamFromForm();
  });

  delegate(document.body, 'change', '#team-templates', async (event, element) => {
    const form = document.getElementById('mission-form');
    const templates = await loadTemplates();
    const found = templates.find((template) => template.id === element.value);
    if (!form || !found) return;
    applyTeamConfig(form, found);
    persistTeamFromForm();
    toast(`Equipe "${found.name}" carregada.`);
  });

  delegate(document.body, 'input', '#team-rows input', () => {
    persistTeamFromForm();
  });

  delegate(document.body, 'click', '[data-action="team-add"]', () => {
    const rows = document.querySelectorAll('[data-team-row]');
    const last = rows[rows.length - 1];
    if (!last || rows.length >= 64) return;
    const clone = last.cloneNode(true);
    const input = clone.querySelector('[name="member"]');
    if (input) input.value = '';
    last.parentElement.append(clone);
  });

  delegate(document.body, 'click', '[data-action="team-remove"]', (event, element) => {
    const rows = document.querySelectorAll('[data-team-row]');
    if (rows.length <= 2) {
      toast('A equipe precisa de ao menos 2 participantes.', 'error');
      return;
    }
    element.closest('[data-team-row]')?.remove();
  });

  delegate(document.body, 'click', '[data-directory-filter]', (event, element) => {
    const filter = element.dataset.directoryFilter;
    for (const button of document.querySelectorAll('[data-directory-filter]')) {
      const on = button === element;
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-pressed', String(on));
    }
    for (const card of document.querySelectorAll('.directory-card')) {
      const auth = card.dataset.auth;
      let visible = true;
      if (filter === 'no-login') visible = ['no-login', 'guest', 'local'].includes(auth ?? '');
      else if (filter === 'free') visible = card.dataset.free === '1';
      else if (filter === 'connected') visible = card.dataset.connected === '1';
      else if (filter === 'api') visible = card.dataset.api === '1';
      else if (filter === 'local') visible = auth === 'local';
      card.hidden = !visible;
    }
  });

  delegate(document.body, 'change', '#orchestrator-files', async (event, element) => {
    const files = [...(element.files ?? [])].slice(0, ATTACHMENT_LIMITS.files);
    const accepted = [];
    for (const file of files) {
      if (!/\.(txt|md|csv|json|log|ya?ml|js|ts|html|css)$/i.test(file.name)) {
        toast(`${file.name}: formato não suportado para anexo de texto.`, 'error');
        continue;
      }
      try {
        accepted.push(createAttachment(file.name, await readFile(file)));
      } catch {
        toast(`${file.name}: falha ao ler o arquivo.`, 'error');
      }
    }
    runtime.attachments = accepted;
    const list = document.getElementById('orchestrator-attachments');
    if (list) {
      list.replaceChildren(
        ...accepted.map((item) => {
          const li = document.createElement('li');
          li.textContent = `${item.name} (${item.chars} caracteres)`;
          return li;
        }),
      );
    }
    if (accepted.length) toast(`${accepted.length} anexo(s) pronto(s).`);
  });

  delegate(document.body, 'change', '[data-action="toggle-compact"]', (event, element) => {
    updateSettings({ compact: element.checked });
  });

  delegate(document.body, 'change', '[data-action="toggle-motion"]', (event, element) => {
    updateSettings({ reduceMotion: element.checked });
  });

  document.body.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    if (target.id === 'prompt-main') {
      const workspace = currentWorkspace(store.getState());
      store.update(
        (state) => withWorkspace(state, workspace.id, { draft: target.value.slice(0, LIMITS.draft) }),
        'draft',
      );
      const counter = document.getElementById('draft-count');
      if (counter) counter.textContent = `${target.value.length} / ${LIMITS.draft.toLocaleString('pt-BR')}`;
      return;
    }

    if (target.matches('[data-filter-target]')) {
      filterList(target.dataset.filterTarget, target.value);
    }
  });

  document.body.addEventListener('keydown', (event) => {
    const meta = event.metaKey || event.ctrlKey;    if (meta && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openPalette();
      return;
    }
    if (meta && /^[1-7]$/.test(event.key)) {
      event.preventDefault();
      navigate(ROUTES[Number(event.key) - 1]);
      return;
    }
    if (event.key === 'Enter' && meta && event.target?.id === 'prompt-main') {
      event.preventDefault();
      if (IS_EXTENSION) askPanels();
      else void createSession();
    }
    if (event.key === 'Escape' && document.body.classList.contains('has-expanded')) {
      event.preventDefault();
      closeExpandedPanel();
      return;
    }
    if (event.key === '/' && !isTypingTarget(event.target) && !isModalOpen()) {
      event.preventDefault();
      openPalette();
    }
  });

  window.addEventListener('popstate', () => routeFromLocation({ replace: true }));
  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
    if (store.getState().settings.theme === 'system') applyDensity();
  });

  document.body.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.id === 'mission-form') {
      event.preventDefault();
      void createMissionFromForm(form);
    }
  });

  // Se uma logomarca falhar (offline/cache), volta para a inicial da marca.
  document.addEventListener(
    'error',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement) || !target.classList.contains('avatar-img')) return;
      const host = target.closest('.avatar');
      target.remove();
      if (host) host.dataset.logo = 'none';
    },
    true,
  );

  setupPanelDrag();
}

/* ------------------------------------------------------------------ *
 * Ponte com os painéis embutidos (somente extensão)
 * ------------------------------------------------------------------ */

/** Registra a regra de sessão que libera iframes só nesta aba. */
async function enableFrameRules() {
  try {
    const result = await chrome.runtime.sendMessage({ type: 'DZ23_ENABLE_FRAMES' });
    runtime.frameRules = Boolean(result?.ok);
    runtime.frameRulesReason = result?.ok ? '' : String(result?.reason ?? 'permissão ausente');
  } catch (error) {
    runtime.frameRules = false;
    runtime.frameRulesReason = String(error?.message ?? error);
  }
  if (!runtime.frameRules) toast('Painéis embutidos precisam da permissão de rede. Clique em "Ativar painéis embutidos".', 'error');
}

function setupExtensionBridge() {
  document.addEventListener('change', (event) => {
    const target = event.target;
    if (target instanceof HTMLSelectElement && target.id === 'execution-mode') setExecutionMode(target.value);
  });
  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data.type !== 'string' || !data.type.startsWith('DZ23_')) return;
    const frames = [...document.querySelectorAll('iframe[data-frame]')];
    const frame = frames.find((node) => node.contentWindow === event.source);
    if (!frame) return;
    const providerId = frame.dataset.frame;
    const provider = providerById(store.getState(), providerId);
    if (!provider || event.origin !== providerOrigin(provider)) return;
    handleFrameMessage(providerId, data);
  });
}

function handleFrameMessage(providerId, data) {
  if (data.type === 'DZ23_ANSWER' && typeof data.id === 'string') {
    const pending = runtime.pendingAsks.get(data.id);
    if (pending) {
      runtime.pendingAsks.delete(data.id);
      pending.resolve(String(data.text ?? ''));
    }
  }
  if (data.type === 'DZ23_STATUS' && data.state === 'failed' && typeof data.id === 'string') {
    const pending = runtime.pendingAsks.get(data.id);
    if (pending) {
      runtime.pendingAsks.delete(data.id);
      pending.reject(new Error(data.reason ?? 'falha no provedor'));
    }
  }
  if (data.type === 'DZ23_READY') {
    const frame = document.querySelector(`iframe[data-frame="${providerId}"]`);
    if (frame) clearTimeout(frame._dzTimeout);
    frame?.closest('article')?.classList.remove('is-refused');
    setFrameStatus(providerId, 'pronto', 'ok');
    return;
  }
  if (data.type === 'DZ23_STATUS') {
    const state = data.state;
    if (state === 'typed') setFrameStatus(providerId, 'prompt digitado', 'info');
    else if (state === 'sent') setFrameStatus(providerId, 'aguardando resposta…', 'info');
    else if (state === 'failed') {
      setFrameStatus(providerId, 'manual: envie no painel', 'error');
      toast(`${providerById(store.getState(), providerId)?.name ?? providerId}: envie manualmente (campo não encontrado).`, 'info');
    }
    return;
  }
  if (data.type === 'DZ23_ANSWER' && typeof data.text === 'string' && data.text.trim()) {
    const workspace = currentWorkspace(store.getState());
    const session = ensureSessionForPrompt(workspace.draft.trim() || 'Pergunta enviada aos painéis');
    setResponseSilent(workspace.id, session.id, providerId, data.text.trim());
    setFrameStatus(providerId, 'resposta capturada', 'ok');
    markPanelAnswered(providerId);
    toast(`Resposta de ${providerById(store.getState(), providerId)?.name ?? providerId} capturada.`);
  }
}

function setFrameStatus(providerId, label, tone = '') {
  runtime.frameStatus[providerId] = { label, tone };
  const node = document.querySelector(`[data-frame-status="${providerId}"]`);
  if (!node) return;
  node.textContent = label;
  node.className = `frame-status ${tone}`;
}

/** Se o content script não der handshake em 10s, o painel declara recusa. */
function armFrameTimeout(providerId) {
  const frame = document.querySelector(`iframe[data-frame="${providerId}"]`);
  if (!frame) return;
  clearTimeout(frame._dzTimeout);
  frame._dzTimeout = setTimeout(() => {
    const status = runtime.frameStatus[providerId];
    if (status && /pronto|carregado|resposta capturada/.test(status.label)) return;
    if (!runtime.tabProviders.has(providerId)) {
      runtime.tabProviders.add(providerId);
      toast(`${providerById(store.getState(), providerId)?.name ?? providerId} recusou o painel; passa a usar aba orquestrada.`, 'info');
      renderView();
      return;
    }
    setFrameStatus(providerId, 'recusou iframe — use Abrir original', 'error');
    frame.closest('article')?.classList.add('is-refused');
  }, 10000);
}

function armFrameTimeouts() {
  document.querySelectorAll('iframe[data-frame]').forEach((frame) => armFrameTimeout(frame.dataset.frame));
}

function closeExpandedPanel() {
  document.querySelectorAll('article.panel-frame.is-expanded').forEach((panel) => {
    panel.classList.remove('is-expanded');
    panel.setAttribute('aria-expanded', 'false');
  });
  document.body.classList.remove('has-expanded');
}

function setupPanelDrag() {
  const cleanup = () => {
    runtime.dragProvider = null;
    document.querySelectorAll('.is-dragging, .drop-target').forEach((node) => node.classList.remove('is-dragging', 'drop-target'));
  };
  document.addEventListener('dragstart', (event) => {
    const panel = event.target.closest?.('article.panel-frame');
    if (!panel || !event.target.closest('[data-drag-handle]')) return;
    runtime.dragProvider = panel.dataset.provider;
    panel.classList.add('is-dragging');
    event.dataTransfer.effectAllowed = 'move';
    try {
      event.dataTransfer.setData('text/plain', panel.dataset.provider);
    } catch {
      /* alguns navegadores bloqueiam; o estado interno basta */
    }
  });
  document.addEventListener('dragover', (event) => {
    if (!runtime.dragProvider) return;
    const panel = event.target.closest?.('article.panel-frame');
    if (!panel || panel.dataset.provider === runtime.dragProvider) return;
    event.preventDefault();
    panel.classList.add('drop-target');
  });
  document.addEventListener('dragleave', (event) => {
    event.target.closest?.('article.panel-frame')?.classList.remove('drop-target');
  });
  document.addEventListener('drop', (event) => {
    const target = event.target.closest?.('article.panel-frame');
    const sourceId = runtime.dragProvider;
    if (!target || !sourceId) return;
    event.preventDefault();
    const grid = document.querySelector('.panel-grid');
    const source = grid?.querySelector(`article.panel-frame[data-provider="${sourceId}"]`);
    if (!grid || !source || target === source) {
      cleanup();
      return;
    }
    grid.insertBefore(source, target.nextSibling);
    const frames = [...grid.querySelectorAll('article.panel-frame')].map((panel) => panel.dataset.provider);
    const workspace = currentWorkspace(store.getState());
    const rest = workspace.providerIds.filter((id) => !frames.includes(id));
    store.update((state) => withWorkspace(state, workspace.id, { providerIds: [...frames, ...rest] }), 'silent');
    cleanup();
  });
  document.addEventListener('dragend', cleanup);
}

function markPanelAnswered(providerId) {
  const panel = document.querySelector(`.panel-frame[data-provider="${providerId}"]`);
  if (!panel) return;
  panel.classList.add('has-answer');
}

function ensureSessionForPrompt(text) {
  const workspace = currentWorkspace(store.getState());
  const last = workspace.sessions.at(-1);
  if (last && last.prompt === text) return last;
  const session = { id: newId('round'), createdAt: Date.now(), prompt: text.slice(0, LIMITS.prompt), responses: {} };
  store.update(
    (state) => withWorkspace(state, workspace.id, {
      sessions: [...(currentWorkspace(state)?.sessions ?? []), session].slice(-LIMITS.sessionsPerWorkspace),
    }),
    'silent',
  );
  runtime.sessionId = session.id;
  return session;
}

function setResponseSilent(workspaceId, sessionId, providerId, value) {
  store.update(
    (state) => ({
      ...state,
      workspaces: state.workspaces.map((workspace) =>
        workspace.id !== workspaceId
          ? workspace
          : {
              ...workspace,
              updatedAt: Date.now(),
              sessions: workspace.sessions.map((session) =>
                session.id !== sessionId
                  ? session
                  : { ...session, responses: { ...session.responses, [providerId]: value.slice(0, LIMITS.response) } },
              ),
            },
      ),
    }),
    'silent',
  );
}

function askPanels() {
  const workspace = currentWorkspace(store.getState());
  const text = workspace.draft.trim();
  if (!text) {
    toast('Escreva o prompt antes de enviar.', 'error');
    document.getElementById('prompt-main')?.focus();
    return;
  }
  const frames = [...document.querySelectorAll('iframe[data-frame]')];
  if (IS_EXTENSION) {
    const providers = currentWorkspace(store.getState()).providerIds.map((id) => providerById(store.getState(), id)).filter(Boolean);
    if (!providers.length) {
      toast('Nenhuma IA no workspace.', 'info');
      return;
    }
    ensureSessionForPrompt(text);
    void openMissionTabs(providers).then(async () => {
      for (const provider of providers) {
        setFrameStatus(provider.id, 'enviando na aba.', 'info');
        try {
          const answer = await askProvider(provider.id, text);
          const workspaceNow = currentWorkspace(store.getState());
          const session = ensureSessionForPrompt(text);
          setResponseSilent(workspaceNow.id, session.id, provider.id, answer);
          setFrameStatus(provider.id, 'resposta capturada', 'ok');
          markPanelAnswered(provider.id);
        } catch (error) {
          setFrameStatus(provider.id, `falhou: ${String(error?.message ?? error).slice(0, 60)}`, 'error');
        }
      }
      toast('Prompt enviado para as abas orquestradas.');
    });
    return;
  }
  if (!frames.length) {
    toast('Nenhum painel embutido neste workspace.', 'info');
    return;
  }
  ensureSessionForPrompt(text);
  const id = globalThis.crypto.randomUUID();
  let sent = 0;
  for (const frame of frames) {
    const providerId = frame.dataset.frame;
    const provider = providerById(store.getState(), providerId);
    if (!provider) continue;
    frame.contentWindow?.postMessage(
      { source: 'dz23-app', type: 'DZ23_ASK', id, provider: providerId, text, submit: true },
      providerOrigin(provider),
    );
    setFrameStatus(providerId, 'enviando…', 'info');
    sent += 1;
  }
  toast(`Prompt enviado para ${sent} painel(is). Aguardando respostas.`);
}

function openComparePage(providerId = '') {
  const workspace = currentWorkspace(store.getState());
  const sites = providerId ? [providerId] : workspace.providerIds;
  const url = comparePageUrl({ query: workspace.draft, sites, columns: Math.min(4, Math.max(1, sites.length)) });
  const inExtension = typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
  const target = inExtension ? chrome.runtime.getURL(url) : url;
  if (inExtension && chrome.tabs?.create) chrome.tabs.create({ url: target });
  else window.open(target, '_blank', 'noopener');
}

/* ------------------------------------------------------------------ *
 * Debate orquestrado usando os painéis reais
 * ------------------------------------------------------------------ */

/** Envia um prompt a um painel e espera a resposta capturada. */
function askPanel(providerId, text) {
  const provider = providerById(store.getState(), providerId);
  const frame = document.querySelector(`iframe[data-frame="${providerId}"]`);
  if (!provider || !frame?.contentWindow) return Promise.reject(new Error(`painel ${providerId} indisponível`));
  const id = `debate-${globalThis.crypto.randomUUID()}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      runtime.pendingAsks.delete(id);
      reject(new Error(`tempo esgotado em ${provider.name}`));
    }, 180000);
    runtime.pendingAsks.set(id, {
      resolve: (answer) => {
        clearTimeout(timer);
        resolve(answer);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    });
    frame.contentWindow.postMessage(
      { source: 'dz23-app', type: 'DZ23_ASK', id, provider: providerId, text, submit: true },
      providerOrigin(provider),
    );
  });
}

const EXECUTION_KEY = 'dz23-execution-mode';

/** Abas orquestradas (padrão na extensão) ou painéis embutidos (opcional). */
export function currentExecutionMode() {
  return runtime.executionMode;
}

function setExecutionMode(mode) {
  runtime.executionMode = mode === 'tabs' ? 'tabs' : 'embeds';
  try {
    localStorage.setItem(EXECUTION_KEY, runtime.executionMode);
  } catch {
    /* sem storage persistente: vale só nesta sessão */
  }
  renderView();
}

function ensureMissionId() {
  if (!runtime.missionId) runtime.missionId = `m-${globalThis.crypto.randomUUID()}`;
  return runtime.missionId;
}

/** Abre uma aba real por participante (sessão normal do navegador) e registra no service worker. */
async function openMissionTabs(providers, { focus = false } = {}) {
  if (!IS_EXTENSION || !providers.length) return runtime.missionTabs;
  const missionId = ensureMissionId();
  for (const provider of providers) {
    try {
      const reply = await chrome.runtime.sendMessage({
        type: 'DZ23_OPEN_TAB',
        missionId,
        providerId: provider.id,
        url: provider.url,
        focus: focus && !runtime.missionTabs.has(provider.id),
      });
      if (reply?.ok && typeof reply.tabId === 'number') runtime.missionTabs.set(provider.id, reply.tabId);
    } catch {
      /* provedor sem permissão de host: a falha aparece no painel */
    }
  }
  return runtime.missionTabs;
}

async function focusMissionTab(providerId) {
  const provider = providerById(store.getState(), providerId);
  if (!provider || !IS_EXTENSION) return;
  if (!runtime.missionTabs.has(providerId)) await openMissionTabs([provider], { focus: true });
  const missionId = ensureMissionId();
  await chrome.runtime.sendMessage({ type: 'DZ23_FOCUS_TAB', missionId, providerId }).catch(() => undefined);
}

/** Envia o prompt para a aba registrada e espera o texto final. */
async function askTab(providerId, text) {
  const provider = providerById(store.getState(), providerId);
  if (!provider) throw new Error(`provedor ${providerId} desconhecido`);
  const missionId = ensureMissionId();
  if (!runtime.missionTabs.has(providerId)) await openMissionTabs([provider]);
  const reply = await chrome.runtime.sendMessage({ type: 'DZ23_TAB_ASK', missionId, providerId, text });
  if (!reply?.ok) throw new Error(reply?.reason ?? `falha em ${provider.name}`);
  return String(reply.text ?? '');
}

/** Transporte único: aba quando o provedor recusou o painel ou o modo é abas. */
function askProvider(providerId, text) {
  const provider = providerById(store.getState(), providerId);
  const needsTab =
    runtime.executionMode === 'tabs' || runtime.tabProviders.has(providerId) || provider?.supportIframe === false;
  if (needsTab && IS_EXTENSION) return askTab(providerId, text);
  return askPanel(providerId, text);
}

/** Pré-checagem por aba: campo presente, login pendente ou limite. */
const CONNECTIONS_KEY = 'connections';

async function persistConnections() {
  if (!IS_EXTENSION) return;
  await setItem(CONNECTIONS_KEY, runtime.connections).catch(() => undefined);
}

async function probeProvider(providerId) {
  const missionId = ensureMissionId();
  const call = chrome.runtime.sendMessage({ type: 'DZ23_TAB_PROBE', missionId, providerId }).catch(() => null);
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 15000));
  return Promise.race([call, timeout]);
}

/**
 * Verifica sessões reais nas abas: abre (ou reaproveita) uma aba por provedor,
 * pergunta ao content script e classifica. Nunca trata iframe como sessao.
 */
async function checkConnections(providerIds, { focus = false, silent = false } = {}) {
  if (!IS_EXTENSION) return {};
  // Uma verificação por vez: o boot e o botão "Verificar todas" não podem
  // disputar o mesmo provedor e deixar o estado preso em "checking".
  const previousRun = runtime.connectionsQueue ?? Promise.resolve();
  const run = previousRun.then(() => doCheckConnections(providerIds, { focus, silent }));
  runtime.connectionsQueue = run.catch(() => undefined);
  return run;
}

async function doCheckConnections(providerIds, { focus = false, silent = false } = {}) {
  if (!IS_EXTENSION) return {};
  const providers = providerIds.map((providerId) => providerById(store.getState(), providerId)).filter(Boolean);
  if (!providers.length) return {};
  await openMissionTabs(providers, { focus });
  const results = {};
  for (const provider of providers) {
    runtime.connections[provider.id] = {
      state: 'checking',
      detail: 'verificando a aba',
      checkedAt: runtime.connections[provider.id]?.checkedAt ?? 0,
      source: 'probe',
    };
  }
  if (!silent) renderView();
  const probes = await Promise.all(
    providers.map(async (provider) => ({
      provider,
      previous: runtime.connections[provider.id]?.state,
      probe: await probeProvider(provider.id),
    })),
  );
  for (const { provider, previous, probe } of probes) {
    const classified = classifyProbe(probe, provider, previous === 'checking' ? undefined : previous);
    runtime.connections[provider.id] = connectionRecord(classified, Date.now());
    results[provider.id] = runtime.connections[provider.id];
    if (runtime.executionMode === 'tabs') {
      setFrameStatus(provider.id, connectionLabel(runtime.connections[provider.id]), CONNECTION_STATES[classified.state]?.tone ?? '');
    }
  }
  await persistConnections();
  renderView();
  if (!silent) {
    const operational = providers.filter((provider) => CONNECTION_STATES[runtime.connections[provider.id]?.state]?.operational).length;
    toast(`Conexões verificadas: ${operational} de ${providers.length} operacionais.`);
  }
  return results;
}

/** Conectar = abrir a aba oficial focada e verificar de novo ate autenticar. */
async function connectProvider(providerId) {
  const provider = providerById(store.getState(), providerId);
  if (!provider || !IS_EXTENSION) return;
  await openMissionTabs([provider], { focus: true });
  toast(`Conclua o login de ${provider.name} na aba aberta. A verificação é automática.`);
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const results = await checkConnections([providerId], { silent: true });
    if (CONNECTION_STATES[results?.[providerId]?.state]?.operational) {
      toast(`${provider.name} conectado.`);
      const frame = document.querySelector(`iframe[data-frame="${providerId}"]`);
      if (frame) {
        frame.src = provider.url;
        setFrameStatus(providerId, 'recarregando com a sessão…', 'info');
        armFrameTimeout(providerId);
      }
      return;
    }
  }
  toast(`${provider.name}: login não concluído a tempo.`, 'error');
}

async function preflightTabs(participants) {
  const probes = await Promise.all(
    participants.map(async (provider) => ({
      provider,
      probe: await probeProvider(provider.id),
    })),
  );
  const ready = [];
  const problems = [];
  for (const { provider, probe } of probes) {
    const previous = runtime.connections[provider.id]?.state;
    const classified = classifyProbe(probe, provider, previous);
    runtime.connections[provider.id] = connectionRecord(classified, Date.now());
    setFrameStatus(
      provider.id,
      connectionLabel(runtime.connections[provider.id]),
      CONNECTION_STATES[classified.state]?.tone ?? '',
    );
    if (CONNECTION_STATES[classified.state]?.operational) ready.push(provider);
    else problems.push(`${provider.name}: ${CONNECTION_STATES[classified.state]?.label ?? classified.state}`);
  }
  await persistConnections();
  if (problems.length && ready.length >= 2) toast(`Fora desta missão: ${problems.join(' / ')}`, 'info');
  if (ready.length < 2) toast(`Conecte as IAs em Minhas conexões: ${problems.join(' / ')}`, 'error');
  return ready;
}

/** Missão rápida: 3 provedores operacionais (não dispara em 13 contas de uma vez). */
/** Grade de janelas reais, lado a lado, para provedores que recusam iframe. */
async function openWindowGrid() {
  if (!IS_EXTENSION) return;
  const providers = currentWorkspace(store.getState()).providerIds
    .map((id) => providerById(store.getState(), id))
    .filter(Boolean)
    .slice(0, 4);
  if (!providers.length) {
    toast('Nenhuma IA no workspace.', 'info');
    return;
  }
  const reply = await chrome.runtime
    .sendMessage({
      type: 'DZ23_OPEN_GRID',
      missionId: ensureMissionId(),
      bounds: { width: window.screen.availWidth, height: window.screen.availHeight },
      providers: providers.map((provider) => ({ id: provider.id, url: provider.url })),
    })
    .catch((error) => ({ ok: false, reason: String(error) }));
  if (reply?.ok) toast(`Grade aberta com ${reply.tabs.length} janela(s) reais.`);
  else toast(`Grade não abriu: ${reply?.reason ?? 'motivo desconhecido'}`, 'error');
}

async function startQuickDebate() {
  const workspace = currentWorkspace(store.getState());
  const all = workspace.providerIds.map((id) => providerById(store.getState(), id)).filter(Boolean);
  if (all.length < 2) {
    toast('Adicione ao menos 2 IAs ao workspace.', 'error');
    return;
  }
  const known = all.filter((provider) => CONNECTION_STATES[runtime.connections[provider.id]?.state]?.operational);
  const picks = (known.length >= 2 ? known : all).slice(0, 3);
  await startDebate(undefined, picks.map((provider) => provider.id));
}

/** Teste real de um provedor: envia um prompt curto pela aba e mostra o que voltou. */
async function testConnection(providerId) {
  const provider = providerById(store.getState(), providerId);
  if (!provider || !IS_EXTENSION) return;
  toast(`Testando ${provider.name} na aba real…`);
  setFrameStatus(providerId, 'testando envio…', 'info');
  try {
    const answer = await askTab(providerId, 'Responda apenas com a palavra: ok');
    runtime.connections[providerId] = connectionRecord({ state: 'connected', detail: `teste ok: ${answer.slice(0, 60)}` }, Date.now(), 'live');
    setFrameStatus(providerId, 'teste ok', 'ok');
    toast(`${provider.name}: respondeu "${answer.slice(0, 80)}"`);
  } catch (error) {
    const classified = classifyProbe({ ok: false, reason: String(error?.message ?? error) }, provider, runtime.connections[providerId]?.state);
    runtime.connections[providerId] = connectionRecord(classified, Date.now(), 'live');
    setFrameStatus(providerId, connectionLabel(runtime.connections[providerId]), CONNECTION_STATES[classified.state]?.tone ?? '');
    toast(`${provider.name}: ${classified.detail}`, 'error');
  }
  await persistConnections();
  renderView();
}

async function startDebate(goalOverride, participantIds) {  if (runtime.debateRunning) {
    toast('Já existe um debate em andamento.', 'info');
    return;
  }
  const workspace = currentWorkspace(store.getState());
  const baseGoal = (typeof goalOverride === 'string' && goalOverride.trim() ? goalOverride : workspace.draft).trim();
  const memory = await getItem(memoryKey(workspace.id)).catch(() => []);
  const goal = composeWithMemory(baseGoal, memory);
  if (!goal) {
    toast('Escreva o objetivo do debate no prompt.', 'error');
    return;
  }
  const mode = document.getElementById('debate-mode')?.value || 'consensus';
  const useTabs = IS_EXTENSION;
  const requested = Array.isArray(participantIds) && participantIds.length
    ? participantIds.map((id) => providerById(store.getState(), id)).filter(Boolean)
    : null;
  const participants = requested ?? (useTabs
    ? workspace.providerIds.map((id) => providerById(store.getState(), id)).filter(Boolean)
    : [...document.querySelectorAll('iframe[data-frame]')].map((frame) => providerById(store.getState(), frame.dataset.frame)).filter(Boolean));
  if (participants.length < 2) {
    toast(useTabs ? 'O debate precisa de ao menos 2 IAs no workspace.' : 'O debate precisa de ao menos 2 painéis embutidos.', 'error');
    return;
  }
  if (useTabs) await openMissionTabs(participants);
  const active = useTabs ? await preflightTabs(participants) : participants;
  if (active.length < 2) return;
  const team = active.map((provider, index) => ({
    id: provider.id,
    role: ROLES[Math.min(index + 1, ROLES.length - 1)],
    modality: 'web',
  }));
  runtime.debateRunning = true;
  runtime.debate = null;
  runtime.extraRequirements = [];
  const savedTeam = await getItem(teamConfigKey(workspace.id)).catch(() => null);
  const fallbackOf = new Map(
    (Array.isArray(savedTeam?.members) ? savedTeam.members : [])
      .filter((member) => member && member.id && member.fallback)
      .map((member) => [member.id, member.fallback]),
  );
  const persist = (debate) => {
    if (!IS_EXTENSION) return;
    void setItem('debate-checkpoint', createCheckpoint(debate, { workspaceId: workspace.id, requirements: runtime.extraRequirements })).catch(() => undefined);
  };
  updateDebateUI({ type: 'start', debate: { status: 'RUNNING', stage: 'proposal', round: 1, mode, team } });
  try {
    const result = await runDebate({
      goal,
      team,
      mode,
      transport: ({ agentId, prompt }) => askProvider(agentId, applyRequirements(prompt, runtime.extraRequirements)),
      onAgentFailure: makeFallbackHandler(team, fallbackOf),
      onEvent: (event) => {
        updateDebateUI(event);
        if (event.debate && event.debate.status === 'RUNNING') persist(event.debate);
      },
    });
    runtime.debate = result;
    updateDebateUI({ type: 'done', debate: result });
    if (result.status !== 'RUNNING') {
      runtime.checkpoint = null;
      void removeItem('debate-checkpoint').catch(() => undefined);
    }
    toast(`Debate ${result.status}${result.agreement != null ? ` (${result.agreement}% de aprovação)` : ''}.`);
  } catch (error) {
    runtime.checkpoint = runtime.debate ? createCheckpoint(runtime.debate, { workspaceId: workspace.id, requirements: runtime.extraRequirements }) : null;
    toast(`Debate interrompido: ${error.message}`, 'error');
  } finally {
    runtime.debateRunning = false;
  }
}

async function hydrateMemory() {
  const list = document.getElementById('memory-list');
  if (!list) return;
  const workspace = currentWorkspace(store.getState());
  const entries = await getItem(memoryKey(workspace.id)).catch(() => []);
  renderMemory(entries);
}

const TEAM_TEMPLATES_KEY = 'team-templates';

async function loadTemplates() {
  const list = await getItem(TEAM_TEMPLATES_KEY).catch(() => []);
  return Array.isArray(list) ? list : [];
}

async function saveTemplates(list) {
  await setItem(TEAM_TEMPLATES_KEY, list.slice(-20));
}

async function refreshTeamTemplates(selectedId) {
  const select = document.getElementById('team-templates');
  if (!select) return;
  const list = await loadTemplates();
  select.replaceChildren(new Option('—', ''));
  for (const template of list) select.append(new Option(template.name, template.id));
  if (selectedId) select.value = selectedId;
}

function updateTeamStatus(row) {
  const id = row?.querySelector('[name="member"]')?.value.trim();
  const badgeEl = row?.querySelector('.team-status');
  if (!id || !badgeEl) return;
  const iframe = compatibilityFor(id)?.iframe;
  const auth = authFor(id);
  badgeEl.textContent = auth === 'local'
    ? 'local'
    : isNoLogin(id)
      ? 'sem login (não testado)'
      : iframe === 'verified'
        ? 'iframe testado'
        : iframe === 'unavailable'
          ? 'somente aba'
          : 'não testado';
  badgeEl.dataset.tone = auth === 'local' || iframe === 'verified' ? 'ok' : iframe === 'unavailable' ? 'neutral' : 'info';
}

function teamConfigKey(workspaceId) {
  return `team-config-${workspaceId}`;
}

function readTeamConfigFromForm(form) {
  const mode = String(form.querySelector('[name="team-mode"]:checked')?.value ?? 'auto');
  if (mode !== 'manual') return normalizeConfig({ mode, members: [] });
  const members = [...form.querySelectorAll('[data-team-row]')]
    .map((row) => ({
      id: String(row.querySelector('[name="member"]')?.value ?? '').trim(),
      role: String(row.querySelector('[name="member-role"]')?.value ?? 'Tech Lead'),
      department: String(row.querySelector('[name="member-dept"]')?.value ?? ''),
      modality: String(row.querySelector('[name="member-modality"]')?.value ?? ''),
      priority: String(row.querySelector('[name="member-priority"]')?.value ?? ''),
      model: String(row.querySelector('[name="member-model"]')?.value ?? ''),
      fallback: String(row.querySelector('[name="member-fallback"]')?.value ?? ''),
    }))
    .filter((member) => member.id);
  return normalizeConfig({ mode: 'manual', members });
}

function persistTeamFromForm() {
  const form = document.getElementById('mission-form');
  if (!form) return;
  const workspace = currentWorkspace(store.getState());
  void setItem(teamConfigKey(workspace.id), readTeamConfigFromForm(form)).catch(() => undefined);
}

function applyTeamField(row, name, value) {
  const field = row.querySelector(`[name="${name}"]`);
  if (!field || value == null) return;
  if (field.tagName === 'SELECT' && ![...field.options].some((option) => option.value === value)) return;
  field.value = value;
}

function applyTeamConfig(form, config) {
  const radio = form.querySelector(`[name="team-mode"][value="${config.mode}"]`);
  if (radio) radio.checked = true;
  for (const panel of form.querySelectorAll('[data-team-panel]')) panel.hidden = panel.dataset.teamPanel !== config.mode;
  if (!Array.isArray(config.members) || !config.members.length) return;
  const rows = [...form.querySelectorAll('[data-team-row]')];
  while (rows.length < config.members.length && rows.length < 64 && rows.length) {
    const clone = rows[rows.length - 1].cloneNode(true);
    const input = clone.querySelector('[name="member"]');
    if (input) input.value = '';
    rows[rows.length - 1].parentElement.append(clone);
    rows.push(clone);
  }
  config.members.forEach((member, index) => {
    const row = rows[index];
    if (!row) return;
    applyTeamField(row, 'member', member.id);
    applyTeamField(row, 'member-role', member.role);
    applyTeamField(row, 'member-dept', member.department);
    applyTeamField(row, 'member-modality', member.modality);
    applyTeamField(row, 'member-priority', member.priority);
    applyTeamField(row, 'member-model', member.model);
    applyTeamField(row, 'member-fallback', member.fallback);
  });
}

async function hydrateTeamConfig() {
  const form = document.getElementById('mission-form');
  if (!form) return;
  const workspace = currentWorkspace(store.getState());
  const config = await getItem(teamConfigKey(workspace.id)).catch(() => null);
  if (!config) return;
  applyTeamConfig(form, config);
}

function memoryKey(workspaceId) {
  return `project-memory-${workspaceId}`;
}

function renderMemory(entries) {
  const list = document.getElementById('memory-list');
  if (!list) return;
  list.replaceChildren(
    ...(Array.isArray(entries) ? entries : []).map((entry) => {
      const item = document.createElement('li');
      item.textContent = `${entry.kind}: ${entry.text}`;
      return item;
    }),
  );
}

function populateSubstitute(debate) {
  const select = document.getElementById('substitute-agent');
  if (!select) return;
  const allowed = debate?.status === 'RUNNING' && !['synthesis', 'vote'].includes(debate.stage);
  select.replaceChildren(...(debate?.team ?? []).map((member) => new Option(`${member.id} · ${member.role}`, member.id)));
  select.disabled = !allowed;
  const input = document.getElementById('substitute-with');
  if (input) input.disabled = !allowed;
  const button = document.querySelector('[data-action="substitute-agent"]');
  if (button) button.disabled = !allowed;
  const askAgent = document.getElementById('ask-agent');
  if (askAgent) {
    askAgent.replaceChildren(...(debate?.status === 'RUNNING' ? (debate.team ?? []).map((member) => new Option(`${member.id} · ${member.role}`, member.id)) : []));
    askAgent.disabled = debate?.status !== 'RUNNING';
  }
  const askText = document.getElementById('ask-text');
  const askButton = document.querySelector('[data-action="ask-agent"]');
  const askAllowed = debate?.status === 'RUNNING';
  if (askText) askText.disabled = !askAllowed;
  if (askButton) askButton.disabled = !askAllowed;
}

/** Anexa uma mensagem ao chat do debate, sem duplicar chave repetida. */function appendChatEntry(entry) {
  const chat = document.getElementById('debate-chat');
  if (!chat) return;
  const key = String(entry.key ?? '').replace(/"/g, '');
  if (key && chat.querySelector(`[data-key="${key}"]`)) return;
  const item = document.createElement('li');
  item.className = 'debate-msg';
  item.dataset.key = key;
  const head = document.createElement('div');
  head.className = 'debate-msg-head';
  head.textContent = `${entry.who} · ${entry.label}`;
  const body = document.createElement('p');
  body.className = 'debate-msg-body';
  body.textContent = entry.body;
  item.append(head, body);
  chat.append(item);
  chat.scrollTop = chat.scrollHeight;
}

/** Atualiza só o painel de debate, sem re-renderizar o workspace (iframes). */
function updateDebateUI(event) {
  const debate = event?.debate ?? runtime.debate;
  if (debate) runtime.debate = debate;
  const panel = document.getElementById('debate-panel');
  if (!panel || !debate) return;
  panel.hidden = false;
  const summary = document.getElementById('debate-summary');
  const state = document.getElementById('debate-state');
  const list = document.getElementById('debate-objections');
  const trail = document.getElementById('debate-synthesis');
  const status = event?.status ?? debate.status ?? 'RUNNING';
  if (summary) {
    const average = averageLatency(debate.records);
    summary.textContent = `Modo ${debate.mode ?? 'consensus'} · rodada ${debate.round ?? 1} · etapa ${debate.stage ?? 'proposal'}${
      debate.agreement != null ? ` · aprovação ${debate.agreement}%` : ''
    }${average != null ? ` · ${average} ms/resposta` : ''}`;
  }
  if (state) {
    state.textContent = status;
    state.className = `frame-status ${status === 'CONSENSUS' ? 'ok' : status === 'RUNNING' ? 'info' : 'error'}`;
  }
  if (list) {
    list.replaceChildren();
    for (const objection of (debate.objections ?? []).filter((item) => item.status === 'open').slice(0, 8)) {
      const item = document.createElement('li');
      item.textContent = `${objection.severity} · ${objection.target}: ${objection.claim}`;
      list.append(item);
    }
  }
  if (trail) {
    const history = (debate.history ?? []).map((entry) => `r${entry.round}/${entry.stage}`).join(' · ');
    trail.textContent = `${debate.synthesis ?? ''}${history ? `\n\nEtapas: ${history}` : ''}`;
  }
  const chat = document.getElementById('debate-chat');
  if (chat) {
    if (event?.type === 'start' || event?.type === 'resume') chat.replaceChildren();
    if (event?.type === 'recorded') {
      const record = findRecord(debate.records, { agentId: event.agentId, stage: event.stage, round: event.round ?? debate.round });
      if (record) {
        const id = record.agent ?? record.agentId;
        const name = (debate.team ?? []).find((agent) => agent.id === id)?.name ?? id;
        appendChatEntry(chatEntry(record, name));
      }
    }
    if (event?.type === 'substituted') {
      appendChatEntry({ key: `fallback-${event.to}-${Date.now()}`, who: 'Orquestrador', label: 'Fallback', body: `${event.from} falhou; ${event.to} assumiu o passo.` });
    }
    if (event?.type === 'done') appendChatEntry(finalEntry(debate));
    populateSubstitute(debate);
  }
}

/** Continua a missão a partir do checkpoint, pulando passos já respondidos. */
function makeFallbackHandler(team, fallbackOf) {
  return async ({ agentId, prompt }) => {
    const fallbackId = fallbackOf.get(agentId);
    if (!fallbackId || fallbackId === agentId) return null;
    const member = team.find((item) => item.id === agentId);
    try {
      const text = await askPanel(fallbackId, applyRequirements(prompt, runtime.extraRequirements));
      if (typeof text !== 'string' || !text.trim()) return null;
      return { replacement: { id: fallbackId, role: member?.role ?? 'Tech Lead' }, text };
    } catch {
      return null;
    }
  };
}

async function continueDebate(checkpoint) {
  if (runtime.debateRunning) return;
  runtime.debateRunning = true;
  runtime.debate = checkpoint.debate;
  runtime.extraRequirements = Array.isArray(checkpoint.requirements) ? checkpoint.requirements : [];
  const activeWorkspace = currentWorkspace(store.getState());
  const resumeWorkspaceId = typeof checkpoint.workspaceId === 'string' ? checkpoint.workspaceId : activeWorkspace.id;
  const resumeTeam = await getItem(teamConfigKey(resumeWorkspaceId)).catch(() => null);
  const resumeFallback = new Map(
    (Array.isArray(resumeTeam?.members) ? resumeTeam.members : [])
      .filter((member) => member && member.id && member.fallback)
      .map((member) => [member.id, member.fallback]),
  );
  document.querySelector('.resume-banner')?.remove();
  updateDebateUI({ type: 'resume', debate: checkpoint.debate });
  try {
    const result = await runDebate({
      goal: checkpoint.debate.goal,
      team: checkpoint.debate.team,
      mode: checkpoint.debate.mode,
      maxRounds: checkpoint.debate.maxRounds,
      target: checkpoint.debate.target,
      synthesizerId: checkpoint.debate.synthesizerId,
      debate: checkpoint.debate,
      checkpoint,
      transport: ({ agentId, prompt }) => askProvider(agentId, applyRequirements(prompt, runtime.extraRequirements)),
      onAgentFailure: makeFallbackHandler(checkpoint.debate.team, resumeFallback),
      onEvent: (event) => {
        updateDebateUI(event);
        if (event.debate && event.debate.status === 'RUNNING' && IS_EXTENSION) {
          const next = createCheckpoint(event.debate, { workspaceId: checkpoint.workspaceId || undefined, requirements: runtime.extraRequirements });
          runtime.checkpoint = next;
          void setItem('debate-checkpoint', next).catch(() => undefined);
        }
      },
    });
    runtime.debate = result;
    updateDebateUI({ type: 'done', debate: result });
    runtime.checkpoint = null;
    void removeItem('debate-checkpoint').catch(() => undefined);
    toast(`Debate ${result.status}${result.agreement != null ? ` (${result.agreement}% de aprovação)` : ''}.`);
  } catch (error) {
    toast(`Retomada: ${error.message}`, 'error');
  } finally {
    runtime.debateRunning = false;
  }
}

/** Diálogo de conflito: capturar o que existe, reenviar ou pular. */
function openConflictDialog(checkpoint) {
  const items = conflicts(checkpoint);
  if (!items.length) {
    void continueDebate(checkpoint);
    return;
  }
  const dialog = document.createElement('dialog');
  dialog.className = 'conflict-dialog';
  const title = document.createElement('h2');
  title.textContent = 'Passos enviados sem resposta';
  const intro = document.createElement('p');
  intro.textContent = 'Escolha o que fazer em cada conflito. Nada é reenviado sem a sua decisão.';
  const list = document.createElement('div');
  list.className = 'conflict-list';
  const names = new Map(providersOf(store.getState()).map((provider) => [provider.id, provider.name]));
  for (const item of items) {
    const row = document.createElement('section');
    row.className = 'conflict-row';
    const label = document.createElement('strong');
    label.textContent = names.get(item.agent) ?? item.agent;
    const area = document.createElement('textarea');
    area.rows = 3;
    area.placeholder = 'Cole a resposta que já existe (usada em Capturar)';
    const actions = document.createElement('div');
    actions.className = 'conflict-actions';
    const decide = (decision) => {
      try {
        runtime.checkpoint = resolveConflict(runtime.checkpoint, item.agent, decision, area.value);
        row.remove();
        if (!conflicts(runtime.checkpoint).length) {
          dialog.close();
          dialog.remove();
          void continueDebate(runtime.checkpoint);
        }
      } catch (error) {
        toast(error.message, 'error');
      }
    };
    for (const [decision, text] of [
      ['capture', 'Capturar'],
      ['resend', 'Reenviar'],
      ['skip', 'Pular'],
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-quiet btn-sm';
      button.textContent = text;
      button.addEventListener('click', () => decide(decision));
      actions.append(button);
    }
    row.append(label, area, actions);
    list.append(row);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn btn-ghost';
  close.textContent = 'Fechar';
  close.addEventListener('click', () => {
    dialog.close();
    dialog.remove();
  });
  dialog.append(title, intro, list, close);
  document.body.append(dialog);
  dialog.showModal();
}

function isTypingTarget(target) {
  return target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

function filterList(targetId, query) {
  const term = query.trim().toLowerCase();
  const container = document.getElementById(targetId);
  if (!container) return;
  for (const node of container.children) {
    const haystack = node.dataset.search ?? '';
    node.hidden = Boolean(term) && !haystack.includes(term);
  }
}

function toggleRail() {
  const rail = document.getElementById('rail');
  const button = document.querySelector('[data-action="toggle-rail"]');
  const open = rail?.classList.toggle('is-open');
  button?.setAttribute('aria-expanded', String(Boolean(open)));
  document.body.classList.toggle('has-rail-open', Boolean(open));
}

function closeRail() {
  document.getElementById('rail')?.classList.remove('is-open');
  document.querySelector('[data-action="toggle-rail"]')?.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('has-rail-open');
}

/* ------------------------------------------------------------------ *
 * Ações
 * ------------------------------------------------------------------ */

function makeKeyStore(password) {
  /** @type {any} */
  const scope = globalThis;
  const chromeApi = scope.chrome;
  const adapter = chromeApi?.storage?.local ? chromeAdapter(chromeApi) : memoryAdapter();
  return createKeyStore({ adapter, password });
}

async function handleAction(action, element, event) {
  const state = store.getState();
  const workspace = currentWorkspace(state);
  const id = element.dataset.id;
  const sessionId = element.dataset.session;

  try {
    switch (action) {
      case 'open-palette':
        openPalette();
        return;

      case 'toggle-rail':
        toggleRail();
        return;

      case 'new-session-from-topbar':
        navigate('workspace');
        setTimeout(() => document.getElementById('prompt-main')?.focus(), 60);
        return;

      case 'keys-unlock': {
        const password = document.getElementById('key-password')?.value ?? '';
        if (password.length < 8) {
          toast('Senha local muito curta (mínimo 8).', 'error');
          return;
        }
        try {
          const store = makeKeyStore(password);
          const list = await store.unlock();
          runtime.keyStore = store;
          toast(`Cofre aberto — ${list.length} chave(s).`);
          renderView();
        } catch {
          toast('Não foi possível abrir o cofre (senha errada ou vazio).', 'error');
        }
        return;
      }

      case 'keys-save': {
        const password = document.getElementById('key-password')?.value ?? '';
        const provider = document.getElementById('key-provider')?.value ?? '';
        const secret = document.getElementById('key-secret')?.value ?? '';
        if (!password || !provider || !secret.trim()) {
          toast('Informe senha, provedor e chave.', 'error');
          return;
        }
        try {
          const store = runtime.keyStore ?? makeKeyStore(password);
          await store.add(provider, secret);
          runtime.keyStore = store;
          toast(`Chave de ${provider} salva (cifrada).`);
          renderView();
        } catch (error) {
          const trancado = /trancado/i.test(String(error?.message ?? ''));
          toast(trancado ? 'Cofre trancado: desbloqueie antes de salvar.' : 'Falha ao salvar a chave.', 'error');
        }
        return;
      }

      case 'keys-wipe': {
        const password = document.getElementById('key-password')?.value ?? '';
        if (!password) {
          toast('Informe a senha para apagar o cofre.', 'error');
          return;
        }
        if (!window.confirm('Apagar todas as chaves deste navegador? Não há como recuperar.')) return;
        try {
          const store = makeKeyStore(password);
          if (await store.hasVault()) {
            try {
              await store.unlock();
            } catch {
              toast('Senha incorreta; nada foi apagado.', 'error');
              return;
            }
          }
          await store.wipe();
          runtime.keyStore = null;
          toast('Todas as chaves foram apagadas.', 'info');
          renderView();
        } catch {
          toast('Falha ao apagar o cofre.', 'error');
        }
        return;
      }

      case 'keys-lock':
        runtime.keyStore?.lock();
        runtime.keyStore = null;
        toast('Cofre bloqueado.', 'info');
        renderView();
        return;

      case 'set-theme':
        updateSettings({ theme: element.dataset.theme });
        return;

      case 'open-add-provider':
        openProviderModal();
        return;

      case 'toggle-provider':
        toggleProvider(id);
        return;

      case 'remove-provider':
        updateWorkspace(workspace.id, (current) => ({
          providerIds: current.providerIds.filter((providerId) => providerId !== id),
        }));
        renderView();
        return;

      case 'open-library':
        navigate('library');
        return;

      case 'save-team': {
        const form = document.getElementById('mission-form');
        const name = document.getElementById('team-name')?.value.trim() ?? '';
        if (!form) return;
        try {
          const config = readTeamConfigFromForm(form);
          const template = createTemplate({ name, mode: config.mode, members: config.members });
          const next = upsertTemplate(await loadTemplates(), template);
          await saveTemplates(next);
          await refreshTeamTemplates(template.id);
          document.getElementById('team-name').value = '';
          toast(`Equipe "${template.name}" salva.`);
        } catch (error) {
          toast(error.message, 'error');
        }
        return;
      }

      case 'duplicate-team': {
        const id = document.getElementById('team-templates')?.value;
        const templates = await loadTemplates();
        const found = templates.find((template) => template.id === id);
        if (!found) {
          toast('Selecione uma equipe salva para duplicar.', 'error');
          return;
        }
        const copy = duplicateTemplate(found);
        await saveTemplates(upsertTemplate(templates, copy));
        await refreshTeamTemplates(copy.id);
        toast(`Equipe "${copy.name}" criada.`);
        return;
      }

      case 'delete-team': {
        const id = document.getElementById('team-templates')?.value;
        if (!id) {
          toast('Selecione uma equipe salva para excluir.', 'error');
          return;
        }
        await saveTemplates((await loadTemplates()).filter((template) => template.id !== id));
        await refreshTeamTemplates();
        toast('Equipe excluída.');
        return;
      }

      case 'add-memory': {
        const text = document.getElementById('memory-text')?.value.trim() ?? '';
        const kind = document.getElementById('memory-kind')?.value ?? 'requisito';
        if (!text) {
          toast('Escreva o item da memória.', 'error');
          return;
        }
        const workspace = currentWorkspace(store.getState());
        const existing = await getItem(memoryKey(workspace.id)).catch(() => []);
        const next = upsertMemory(existing, createMemoryEntry({ kind, text }));
        await setItem(memoryKey(workspace.id), next);
        renderMemory(next);
        document.getElementById('memory-text').value = '';
        toast('Memória do projeto atualizada.');
        return;
      }

      case 'ask-orchestrator': {
        const text = document.getElementById('orchestrator-input')?.value.trim() ?? '';
        if (!text) {
          toast('Escreva o que você quer do orquestrador.', 'error');
          return;
        }
        // O compositor só é renderizado com 2+ IAs; aqui só resta validar e
        // iniciar o debate dos painéis (o formulário de missão segue disponível
        // abaixo para quem quiser configurar manualmente).
        const workspace = currentWorkspace(store.getState());
        if (workspace.providerIds.length < 2) {
          toast('Adicione pelo menos duas IAs no workspace primeiro.', 'error');
          return;
        }
        const prepared = preparePrompt(text, runtime.attachments);
        updateWorkspace(workspace.id, () => ({ draft: prepared.draft }));
        runtime.attachments = [];
        document.getElementById('orchestrator-input').value = '';
        const list = document.getElementById('orchestrator-attachments');
        if (list) list.replaceChildren();
        navigate('workspace');
        await new Promise((resolve) => setTimeout(resolve, 500));
        await startDebate(prepared.goal);
        return;
      }

      case 'copy-pix':
        await copyText(PIX.code);
        toast('Pix copiado. A contribuição é voluntária.');
        return;

      case 'open-pix': {
        const dialog = document.getElementById('pix-dialog');
        if (dialog instanceof HTMLDialogElement) dialog.showModal();
        else toast('QR Code indisponível neste navegador.', 'error');
        return;
      }

      case 'close-pix': {
        const dialog = document.getElementById('pix-dialog');
        if (dialog instanceof HTMLDialogElement) dialog.close();
        return;
      }

      case 'start-debate':
        void startDebate();
        return;

      case 'resume-checkpoint': {
        const checkpoint = runtime.checkpoint;
        if (!checkpoint || runtime.debateRunning) return;
        if (conflicts(checkpoint).length) {
          openConflictDialog(checkpoint);
          return;
        }
        await continueDebate(checkpoint);
        return;
      }

      case 'discard-checkpoint':
        runtime.checkpoint = null;
        runtime.debate = null;
        void removeItem('debate-checkpoint').catch(() => undefined);
        renderView();
        return;

      case 'ask-panels':
        askPanels();
        return;

      case 'open-compare-page':
        openComparePage();
        return;

      case 'set-layout': {
        const layout = Number(element.dataset.layout);
        if (![1, 2, 3, 4, 6, 9].includes(layout)) return;
        runtime.layout = layout;
        const workspace = currentWorkspace(store.getState());
        localStorage.setItem(`dz23.layout.${workspace.id}`, String(layout));
        const grid = document.querySelector('.panel-grid[data-layout]');
        if (grid) {
          grid.dataset.layout = String(layout);
          grid.className = grid.className.replace(/layout-\d+/g, `layout-${layout}`);
        }
        document.querySelectorAll('[data-action="set-layout"]').forEach((button) => {
          const active = Number(button.dataset.layout) === layout;
          button.classList.toggle('is-active', active);
          button.setAttribute('aria-pressed', String(active));
        });
        return;
      }

      case 'grant-frames': {
        if (!IS_EXTENSION) return;
        const granted = await chrome.permissions
          .request({ permissions: ['declarativeNetRequestWithHostAccess'] })
          .catch(() => false);
        await enableFrameRules();
        if (granted && runtime.frameRules) {
          for (const frame of document.querySelectorAll('iframe[data-frame]')) {
            const provider = providerById(store.getState(), frame.dataset.frame);
            if (provider) {
              frame.src = provider.url;
              armFrameTimeout(frame.dataset.frame);
            }
          }
          toast('Painéis embutidos liberados nesta aba.');
        } else if (!granted) {
          toast('Permissão não concedida; use Abrir chat em aba.', 'error');
        }
        renderView();
        return;
      }

      case 'open-grid':
        void openWindowGrid();
        return;

      case 'start-quick-debate':
        void startQuickDebate();
        return;

      case 'test-connection':
        void testConnection(id);
        return;

      case 'check-connections': {
        if (!IS_EXTENSION) {
          toast('A verificação de sessões só roda na extensão.', 'info');
          return;
        }
        await checkConnections(currentWorkspace(store.getState()).providerIds);
        return;
      }

      case 'check-connection': {
        if (!IS_EXTENSION) return;
        await checkConnections([id]);
        return;
      }

      case 'connect-provider': {
        if (!IS_EXTENSION) return;
        void connectProvider(id);
        return;
      }

      case 'open-provider-tabs': {
        if (!IS_EXTENSION) return;
        const providers = currentWorkspace(store.getState()).providerIds.map((providerId) => providerById(store.getState(), providerId)).filter(Boolean);
        if (!providers.length) {
          toast('Nenhuma IA no workspace.', 'info');
          return;
        }
        await openMissionTabs(providers, { focus: true });
        toast(`Abas abertas: ${providers.map((provider) => provider.name).join(', ')}. Entre na conta de cada uma e inicie o debate.`);
        return;
      }

      case 'focus-tab':
        await focusMissionTab(id);
        return;

      case 'new-chat': {
        const frame = document.querySelector(`iframe[data-frame="${id}"]`);
        const provider = providerById(store.getState(), id);
        if (frame && provider) {
          frame.src = provider.url;
          frame.closest('article')?.classList.remove('is-expanded');
          setFrameStatus(id, 'nova conversa…', '');
          armFrameTimeout(id);
        }
        return;
      }

      case 'reload-frame': {
        const frame = document.querySelector(`iframe[data-frame="${id}"]`);
        const provider = providerById(store.getState(), id);
        if (frame && provider) {
          frame.src = provider.url;
          setFrameStatus(id, 'recarregando…', '');
          armFrameTimeout(id);
        }
        return;
      }

      case 'expand-frame': {
        const panel = document.querySelector(`article.panel-frame[data-provider="${id}"]`);
        if (!panel) return;
        const open = !panel.classList.contains('is-expanded');
        closeExpandedPanel();
        panel.classList.toggle('is-expanded', open);
        document.body.classList.toggle('has-expanded', open);
        panel.setAttribute('aria-expanded', String(open));
        return;
      }

      case 'capture':
        openCaptureModal(id, sessionId ?? runtime.sessionId);
        return;

      case 'create-session':
        await createSession();
        return;

      case 'clear-draft':
        updateWorkspace(workspace.id, () => ({ draft: '' }));
        renderView();
        toast('Prompt limpo.');
        return;

      case 'copy-prompt':
        await copyText(workspace.draft);
        toast(workspace.draft ? 'Prompt copiado.' : 'O prompt está vazio.');
        return;

      case 'copy-session-prompt': {
        const target = findSession(state, sessionId, element.dataset.ws);
        await copyText(target?.session?.prompt ?? workspace.draft);
        toast('Prompt copiado.');
        return;
      }

      case 'copy-response': {
        const session = viewSession(workspace, runtime.sessionId);
        await copyText(session?.responses?.[id] ?? '');
        toast('Resposta copiada.');
        return;
      }

      case 'edit-workspace':
        openWorkspaceModal(workspace);
        return;

      case 'new-workspace':
        openWorkspaceModal(null);
        return;

      case 'select-workspace':
        selectWorkspace(element.dataset.space);
        return;

      case 'delete-workspace':
        await deleteWorkspace(workspace);
        return;

      case 'debate-prompt': {
        const session = viewSession(workspace, runtime.sessionId);
        if (!session) return;
        const answers = Object.entries(session.responses ?? {})
          .filter(([, value]) => value.trim())
          .map(([providerId, value]) => ({ name: providerById(state, providerId)?.name ?? providerId, text: value }));
        if (answers.length < 2) {
          toast('Registre ao menos duas respostas.', 'error');
          return;
        }
        await copyText(debatePrompt({ prompt: session.prompt, answers }));
        toast('Prompt de debate copiado. Cole em uma IA supervisora.');
        return;
      }

      case 'export-compare-md':
      case 'export-compare-csv':
      case 'export-compare-json':
        exportCompare(workspace, action.replace('export-compare-', ''));
        return;

      case 'delete-session':
        await deleteSession(state, sessionId, element.dataset.ws);
        return;

      case 'open-session': {
        const workspaceId = element.dataset.ws;
        store.update((current) => ({ ...current, activeId: workspaceId ?? current.activeId }), 'select-workspace');
        runtime.sessionId = sessionId;
        await loadMissionForActiveWorkspace();
        navigate('compare');
        return;
      }

      case 'export-data':
        exportData();
        return;

      case 'import-data':
        await importData();
        return;

      case 'reset-data':
        await resetData();
        return;

      case 'open-gateway':
        openGatewayModal();
        return;

      case 'forget-gateway':
        forgetGateway();
        return;

      case 'filter-providers':
        runtime.providerFilter = element.dataset.filter;
        renderView();
        return;

      case 'new-custom-provider':
        openCustomProviderModal();
        return;

      case 'export-catalog': {
        const payload = serializeCustomProviders(store.getState().customProviders);
        downloadFile('dz23-catalogo.json', JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
        toast(`${payload.providers.length} provedor(es) personalizado(s) exportado(s).`);
        return;
      }

      case 'import-catalog': {
        const file = await pickFile();
        if (!file) return;
        let parsed;
        try {
          parsed = parseCatalog(await readFile(file));
        } catch (error) {
          toast(`Catálogo inválido: ${error.message}`, 'error');
          return;
        }
        const merged = mergeCatalog(store.getState().customProviders, parsed.providers);
        store.update((state) => ({ ...state, customProviders: merged.providers }), 'custom-provider');
        renderView();
        toast(`Catálogo: ${merged.added} adicionado(s), ${merged.skipped} já existia(m).`);
        return;
      }

      case 'remove-custom-provider':
        store.update(
          (state) => ({
            ...state,
            customProviders: state.customProviders.filter((provider) => provider.id !== id),
            workspaces: state.workspaces.map((workspace) => ({
              ...workspace,
              providerIds: workspace.providerIds.filter((providerId) => providerId !== id),
            })),
          }),
          'custom-provider',
        );
        renderView();
        toast('Provedor removido do catálogo.');
        return;

      case 'apply-pack': {
        const pack = PROMPT_PACKS.find((item) => item.id === id);
        if (pack) applyToComposer(pack.prompt);
        return;
      }

      case 'copy-pack': {
        const pack = PROMPT_PACKS.find((item) => item.id === id);
        if (pack) {
          await copyText(pack.prompt);
          toast('Prompt copiado.');
        }
        return;
      }

      case 'apply-template': {
        const template = [...TEMPLATES, ...store.getState().library].find((item) => item.id === id);
        if (template) applyToComposer(template.prompt);
        return;
      }

      case 'copy-template': {
        const template = [...TEMPLATES, ...store.getState().library].find((item) => item.id === id);
        if (template) {
          await copyText(template.prompt);
          toast('Modelo copiado.');
        }
        return;
      }

      case 'new-template':
        openTemplateModal();
        return;

      case 'delete-template':
        await deleteTemplate(id);
        return;

      case 'advance-stage':
        advanceStage();
        return;

      case 'save-answer':
        saveAnswer(id);
        return;

      case 'copy-agent-prompt':
        await copyText(promptFor(runtime.mission, id));
        toast('Prompt do participante copiado.');
        return;

      case 'run-agent':
        await runAgents([id]);
        return;

      case 'run-stage':
        await runAgents(participants(runtime.mission).map((agent) => agent.id));
        return;

      case 'run-mission':
        await runMission();
        return;

      case 'run-gateway-compare':
        await runGatewayCompare();
        return;

      case 'ask-agent': {
        if (!runtime.debate || runtime.debate.status !== 'RUNNING') {
          toast('Nenhuma missão em andamento.', 'error');
          return;
        }
        const agentId = document.getElementById('ask-agent')?.value;
        const question = document.getElementById('ask-text')?.value.trim();
        if (!agentId || !question) {
          toast('Escolha a IA e escreva a pergunta.', 'error');
          return;
        }
        try {
          const answer = await askProvider(agentId, applyRequirements(question, runtime.extraRequirements));
          appendChatEntry({ key: `ask-q-${Date.now()}`, who: 'Você', label: agentId, body: question });
          appendChatEntry({ key: `ask-a-${Date.now()}`, who: agentId, label: 'Resposta avulsa', body: String(answer) });
          document.getElementById('ask-text').value = '';
        } catch (error) {
          toast(`Pergunta direcionada: ${error.message}`, 'error');
        }
        return;
      }

      case 'copy-master': {
        if (!runtime.debate?.synthesis) {
          toast('Conclua a missão para gerar o Prompt Master.', 'error');
          return;
        }
        const open = (runtime.debate.objections ?? []).filter((item) => item.status === 'open').map((item) => `${item.severity}: ${item.claim}`);
        try {
          const text = buildMasterPrompt({
            goal: runtime.debate.goal,
            synthesis: runtime.debate.synthesis,
            status: runtime.debate.status,
            agreement: runtime.debate.agreement,
            openObjections: open,
            decisions: runtime.extraRequirements,
          });
          await copyText(text);
          toast('Prompt Master copiado.');
        } catch (error) {
          toast(error.message, 'error');
        }
        return;
      }

      case 'substitute-agent': {
        if (!runtime.debate || runtime.debate.status !== 'RUNNING') {
          toast('Nenhuma missão em andamento.', 'error');
          return;
        }
        const agentId = document.getElementById('substitute-agent')?.value;
        const replacement = document.getElementById('substitute-with')?.value.trim();
        const member = runtime.debate.team.find((item) => item.id === agentId);
        if (!member || !replacement) {
          toast('Selecione o participante e informe a IA substituta.', 'error');
          return;
        }
        try {
          const next = substituteAgent(runtime.debate, agentId, { id: replacement, role: member.role }, { now: Date.now() });
          runtime.debate = next;
          updateDebateUI({ type: 'stage', debate: next });
          const workspace = currentWorkspace(store.getState());
          void setItem('debate-checkpoint', createCheckpoint(next, { workspaceId: workspace.id, requirements: runtime.extraRequirements })).catch(() => undefined);
          const last = next.substitutions.at(-1);
          appendChatEntry({ key: `sub-${last.at}`, who: 'Orquestrador', label: 'Substituição', body: `${agentId} → ${replacement} (rótulo ${last.historyLabel} → ${last.label})` });
          document.getElementById('substitute-with').value = '';
          toast('Participante substituído; histórico preservado.');
        } catch (error) {
          toast(error.message, 'error');
        }
        return;
      }

      case 'add-requirement': {
        const field = document.getElementById('debate-requirement');
        try {
          runtime.extraRequirements = addRequirement(runtime.extraRequirements, field?.value ?? '');
        } catch (error) {
          toast(error.message, 'error');
          return;
        }
        if (field) field.value = '';
        appendChatEntry({ key: `req-${Date.now()}`, who: 'Você', label: 'Requisito', body: runtime.extraRequirements.at(-1) });
        toast('Requisito acrescentado aos próximos prompts.');
        return;
      }

      case 'cancel-run':
        runtime.abort?.abort();
        return;

      case 'export-mission':
        exportMission();
        return;

      case 'new-mission':
        await newMission();
        return;

      default:
        console.warn('[app] ação não tratada:', action);
    }
  } catch (error) {
    console.error('[app]', action, error);
    toast(error?.message ?? 'Algo deu errado nessa ação.', 'error');
  }
}

/* ------------------------------------------------------------------ *
 * Estado: helpers
 * ------------------------------------------------------------------ */

function updateWorkspace(workspaceId, patch) {
  store.update((state) => withWorkspace(state, workspaceId, typeof patch === 'function' ? patch(currentWorkspace(state)) : patch), 'workspace');
}

function updateSettings(patch) {
  store.update((state) => ({ ...state, settings: { ...state.settings, ...patch } }), 'settings');
  applyDensity();
  renderView();
  // Preferência não pode se perder se a aba fechar logo após a troca.
  schedulePersist(0);
}

function selectWorkspace(workspaceId) {
  if (!workspaceId) return;
  store.update((state) => ({ ...state, activeId: workspaceId, activeView: 'workspace' }), 'select-workspace');
  runtime.sessionId = null;
  runtime.mission = null;
  void loadMissionForActiveWorkspace();
  closeRail();
  navigate('workspace');
}

function toggleProvider(providerId) {
  const workspace = currentWorkspace(store.getState());
  if (!workspace) return;
  const exists = workspace.providerIds.includes(providerId);
  if (!exists && workspace.providerIds.length >= LIMITS.panels) {
    toast(`Limite de ${LIMITS.panels} painéis por workspace.`, 'error');
    return;
  }
  updateWorkspace(workspace.id, (current) => ({
    providerIds: exists
      ? current.providerIds.filter((item) => item !== providerId)
      : [...current.providerIds, providerId],
  }));
  renderView();
  if (isModalOpen()) openProviderModal();
}

function findSession(state, sessionId, workspaceId) {
  const workspaces = workspaceId ? state.workspaces.filter((workspace) => workspace.id === workspaceId) : state.workspaces;
  for (const workspace of workspaces) {
    const session = workspace.sessions.find((item) => item.id === sessionId);
    if (session) return { workspace, session };
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * Workspaces
 * ------------------------------------------------------------------ */

function openWorkspaceModal(workspace) {
  const editing = Boolean(workspace);
  const dialog = showModal({
    title: editing ? 'Editar workspace' : 'Novo workspace',
    body: html`<form id="workspace-form" class="form">
      <div class="field">
        <label for="ws-name">Nome</label>
        <input id="ws-name" name="name" class="input" maxlength="75" required value="${editing ? workspace.name : ''}" />
      </div>
      <div class="field">
        <label for="ws-description">Descrição</label>
        <textarea id="ws-description" name="description" class="input" rows="3" maxlength="180">${editing ? workspace.description : ''}</textarea>
      </div>
      <div class="modal-actions">
        ${editing && store.getState().workspaces.length > 1 ? html`<button type="button" class="btn btn-danger-ghost" data-delete>${icon('trash', 15)} Excluir workspace</button>` : ''}
        <button type="button" class="btn btn-ghost" data-modal-close>Cancelar</button>
        <button type="submit" class="btn btn-primary">${icon('check', 15)} Salvar</button>
      </div>
    </form>`,
  });

  const form = dialog.element.querySelector('#workspace-form');
  dialog.element.querySelector('[data-delete]')?.addEventListener('click', async () => {
    const confirmed = await confirmDialog({
      title: 'Excluir workspace',
      body: 'Todas as rodadas e respostas deste workspace serão apagadas. Essa ação não pode ser desfeita.',
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!confirmed) return;
    store.update((state) => {
      const remaining = state.workspaces.filter((item) => item.id !== workspace.id);
      return { ...state, workspaces: remaining, activeId: remaining[0].id };
    }, 'delete-workspace');
    dialog.close();
    runtime.mission = null;
    await loadMissionForActiveWorkspace();
    navigate('workspace');
    toast('Workspace excluído.');
  });

  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const name = oneLine(data.get('name'), LIMITS.name);
    if (!name) {
      toast('Informe um nome.', 'error');
      return;
    }
    const description = oneLine(data.get('description'), LIMITS.description);
    if (editing) {
      updateWorkspace(workspace.id, { name, description });
    } else {
      const created = {
        id: newId('ws'),
        name,
        description,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        providerIds: [],
        sessions: [],
        draft: '',
      };
      store.update((state) => ({ ...state, workspaces: [...state.workspaces, created], activeId: created.id }), 'new-workspace');
    }
    dialog.close();
    renderView();
    toast(editing ? 'Workspace atualizado.' : 'Workspace criado.');
  });
}

async function deleteWorkspace(workspace) {
  const confirmed = await confirmDialog({
    title: `Excluir “${workspace.name}”`,
    body: 'As rodadas e respostas deste workspace serão removidas deste navegador.',
    confirmLabel: 'Excluir workspace',
    danger: true,
  });
  if (!confirmed) return;
  store.update((state) => {
    const remaining = state.workspaces.filter((item) => item.id !== workspace.id);
    return { ...state, workspaces: remaining, activeId: remaining[0]?.id ?? state.activeId };
  }, 'delete-workspace');
  await removeItem(`mission:${workspace.id}`);
  runtime.mission = null;
  navigate('workspace');
}

function openProviderModal() {
  const state = store.getState();
  const workspace = currentWorkspace(state);
  const all = providersOf(state);
  const dialog = showModal({
    title: 'Painéis do workspace',
    size: 'lg',
    body: html`<p class="modal-text">Escolha até ${LIMITS.panels} IAs. Cada painel abre o site oficial em outra aba.</p>
      <div class="provider-picker">
        ${all.map(
          (provider) => html`<button type="button" class="provider-option ${workspace.providerIds.includes(provider.id) ? 'is-on' : ''}"
            data-action="toggle-provider" data-id="${provider.id}">
            ${avatar(provider, 'sm')}
            <span class="provider-option-text"><strong>${provider.name}</strong><small>${provider.company}</small></span>
            <span class="provider-option-mark">${icon(workspace.providerIds.includes(provider.id) ? 'check' : 'plus', 16)}</span>
          </button>`,
        )}
      </div>`,
    footer: html`<span class="muted">${workspace.providerIds.length} de ${LIMITS.panels} selecionados</span>
      <button type="button" class="btn btn-primary" data-modal-close>Concluir</button>`,
  });
  return dialog;
}

/* ------------------------------------------------------------------ *
 * Rodadas e respostas
 * ------------------------------------------------------------------ */

async function createSession() {
  const state = store.getState();
  const workspace = currentWorkspace(state);
  const prompt = workspace.draft.trim();
  if (!prompt) {
    toast('Escreva o prompt antes de criar a rodada.', 'error');
    document.getElementById('prompt-main')?.focus();
    return;
  }
  if (!workspace.providerIds.length) {
    toast('Adicione ao menos uma IA ao workspace.', 'error');
    openProviderModal();
    return;
  }
  const session = { id: newId('round'), createdAt: Date.now(), prompt, responses: {} };
  updateWorkspace(workspace.id, (current) => ({ sessions: [...current.sessions, session].slice(-LIMITS.sessionsPerWorkspace) }));
  runtime.sessionId = session.id;
  navigate('compare');
  toast('Rodada criada. Registre as respostas.');
}

function openCaptureModal(providerId, sessionId) {
  const state = store.getState();
  const workspace = currentWorkspace(state);
  const provider = providerById(state, providerId);
  const session = viewSession(workspace, sessionId ?? runtime.sessionId);
  if (!session) {
    toast('Crie uma rodada primeiro.', 'error');
    navigate('workspace');
    return;
  }
  const dialog = showModal({
    title: `Resposta de ${provider?.name ?? 'IA'}`,
    size: 'lg',
    body: html`<p class="modal-text">Cole a resposta real recebida no site oficial. Ela fica salva só neste navegador.</p>
      <form id="capture-form" class="form">
        <div class="field">
          <label for="capture-text" class="sr-only">Resposta</label>
          <textarea id="capture-text" class="input" rows="12" maxlength="${LIMITS.response}"
            placeholder="Cole aqui a resposta…">${session.responses?.[providerId] ?? ''}</textarea>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-modal-close>Cancelar</button>
          <button type="submit" class="btn btn-primary">${icon('check', 15)} Salvar resposta</button>
        </div>
      </form>`,
  });
  const form = dialog.element.querySelector('#capture-form');
  dialog.element.querySelector('#capture-text')?.focus();
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = text(dialog.element.querySelector('#capture-text')?.value ?? '', LIMITS.response).trim();
    if (!value) {
      toast('A resposta está vazia.', 'error');
      return;
    }
    setResponse(workspace.id, session.id, providerId, value);
    dialog.close();
    renderView();
    toast('Resposta salva.');
  });
}

function setResponse(workspaceId, sessionId, providerId, value) {
  store.update(
    (state) => ({
      ...state,
      workspaces: state.workspaces.map((workspace) =>
        workspace.id !== workspaceId
          ? workspace
          : {
              ...workspace,
              updatedAt: Date.now(),
              sessions: workspace.sessions.map((session) =>
                session.id !== sessionId
                  ? session
                  : { ...session, responses: { ...session.responses, [providerId]: value.slice(0, LIMITS.response) } },
              ),
            },
      ),
    }),
    'response',
  );
}

async function deleteSession(state, sessionId, workspaceId) {
  const found = findSession(state, sessionId, workspaceId) ?? findSession(state, sessionId, runtime.sessionId);
  if (!found) return;
  const confirmed = await confirmDialog({
    title: 'Excluir rodada',
    body: 'O prompt e as respostas registradas nesta rodada serão apagados.',
    confirmLabel: 'Excluir',
    danger: true,
  });
  if (!confirmed) return;
  store.update(
    (current) => ({
      ...current,
      workspaces: current.workspaces.map((workspace) =>
        workspace.id !== found.workspace.id
          ? workspace
          : { ...workspace, sessions: workspace.sessions.filter((session) => session.id !== found.session.id) },
      ),
    }),
    'delete-session',
  );
  toast('Rodada excluída.');
}

/* ------------------------------------------------------------------ *
 * Exportação
 * ------------------------------------------------------------------ */

function exportData() {
  const state = store.getState();
  downloadFile(
    `dz23-ai-compare-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify(buildExport(state), null, 2),
    'application/json',
  );
  toast('Backup exportado.');
}

async function importData() {
  const file = await pickFile();
  if (!file) return;
  let parsed;
  try {
    const content = await readFile(file);
    parsed = parseImport(content, { knownProviderIds: new Set(PROVIDERS.map((provider) => provider.id)) });
  } catch (error) {
    toast(error?.message ?? 'Backup inválido.', 'error');
    return;
  }
  const confirmed = await confirmDialog({
    title: 'Substituir seus dados?',
    body: `O backup traz ${parsed.state.workspaces.length} workspace(s). Os dados atuais serão substituídos.`,
    confirmLabel: 'Importar e substituir',
  });
  if (!confirmed) return;
  store.setState({ ...parsed.state, updatedAt: Date.now() }, 'import');
  await loadMissionForActiveWorkspace();
  navigate('workspace');
  toast(`Backup importado. ${parsed.warnings[0] ?? ''}`.trim(), parsed.warnings.length ? 'info' : 'ok');
}

async function resetData() {
  const confirmed = await confirmDialog({
    title: 'Apagar todos os dados',
    body: 'Workspaces, respostas e modelos serão removidos deste navegador. Exporte um backup antes.',
    confirmLabel: 'Apagar tudo',
    danger: true,
  });
  if (!confirmed) return;
  await removeItem('state');
  const fresh = normalizeState(null, { knownProviderIds: new Set(PROVIDERS.map((provider) => provider.id)) }).state;
  store.setState({ ...fresh, updatedAt: Date.now() }, 'reset');
  runtime.mission = null;
  await removeItem(`mission:${currentWorkspace(store.getState()).id}`);
  navigate('workspace');
  toast('Dados apagados.');
}

function exportCompare(workspace, format) {
  const session = viewSession(workspace, runtime.sessionId);
  if (!session) return;
  const state = store.getState();
  const rows = workspace.providerIds
    .map((providerId) => ({ provider: providerById(state, providerId), answer: session.responses?.[providerId] ?? '' }))
    .filter((row) => row.provider);

  if (format === 'json') {
    downloadFile(
      `dz23-compare-${session.id}.json`,
      JSON.stringify({ workspace: workspace.name, session }, null, 2),
      'application/json',
    );
  } else if (format === 'csv') {
    const escape = (value) => `"${String(value).replace(/"/g, '""')}"`;
    const csv = [
      ['provedor', 'empresa', 'resposta'].map(escape).join(','),
      ...rows.map((row) => [row.provider.name, row.provider.company, row.answer].map(escape).join(',')),
    ].join('\n');
    downloadFile(`dz23-compare-${session.id}.csv`, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
  } else {
    const markdown = [
      `# Comparação — ${workspace.name}`,
      '',
      `Data: ${formatDateTime(session.createdAt)}`,
      '',
      '## Prompt',
      '',
      session.prompt,
      '',
      ...rows.map((row) => `## ${row.provider.name} (${row.provider.company})\n\n${row.answer || '_sem resposta_'}\n`),
    ].join('\n');
    downloadFile(`dz23-compare-${session.id}.md`, markdown, 'text/markdown;charset=utf-8');
  }
  toast('Comparação exportada.');
}

/* ------------------------------------------------------------------ *
 * Compositor / biblioteca
 * ------------------------------------------------------------------ */

function applyToComposer(promptText) {
  const workspace = currentWorkspace(store.getState());
  const draft = workspace.draft.trim();
  const next = draft ? `${draft}\n\n${promptText}` : promptText;
  updateWorkspace(workspace.id, { draft: next.slice(0, LIMITS.draft) });
  navigate('workspace');
  setTimeout(() => {
    const field = document.getElementById('prompt-main');
    if (field) {
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    }
  }, 60);
  toast('Prompt aplicado.');
}

function openTemplateModal() {
  const dialog = showModal({
    title: 'Novo modelo de prompt',
    body: html`<form id="template-form" class="form">
      <div class="field"><label for="tpl-title">Título</label><input id="tpl-title" class="input" maxlength="80" required /></div>
      <div class="field"><label for="tpl-group">Grupo</label><input id="tpl-group" class="input" maxlength="40" placeholder="Pessoal" /></div>
      <div class="field"><label for="tpl-prompt">Prompt</label><textarea id="tpl-prompt" class="input" rows="8" maxlength="20000" required></textarea></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-modal-close>Cancelar</button>
        <button type="submit" class="btn btn-primary">${icon('check', 15)} Salvar modelo</button>
      </div>
    </form>`,
  });
  dialog.element.querySelector('#template-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const title = oneLine(dialog.element.querySelector('#tpl-title')?.value, LIMITS.title);
    const promptValue = text(dialog.element.querySelector('#tpl-prompt')?.value, LIMITS.prompt).trim();
    if (!title || !promptValue) {
      toast('Título e prompt são obrigatórios.', 'error');
      return;
    }
    const entry = {
      id: newId('tpl'),
      title,
      group: oneLine(dialog.element.querySelector('#tpl-group')?.value, LIMITS.group) || 'Pessoal',
      prompt: promptValue,
    };
    store.update((state) => ({ ...state, library: [...state.library, entry].slice(-LIMITS.library) }), 'library');
    dialog.close();
    renderView();
    toast('Modelo salvo.');
  });
}

async function deleteTemplate(id) {
  const confirmed = await confirmDialog({ title: 'Excluir modelo', body: 'O modelo será removido da biblioteca.', confirmLabel: 'Excluir', danger: true });
  if (!confirmed) return;
  store.update((state) => ({ ...state, library: state.library.filter((item) => item.id !== id) }), 'library');
  renderView();
  toast('Modelo excluído.');
}

function openCustomProviderModal() {
  const dialog = showModal({
    title: 'Provedor personalizado',
    body: html`<p class="modal-text">Apenas endereços HTTPS públicos. O link abre em outra aba.</p>
      <form id="custom-form" class="form">
        <div class="field"><label for="cp-name">Nome</label><input id="cp-name" class="input" maxlength="65" required placeholder="Minha IA" /></div>
        <div class="field"><label for="cp-url">Endereço</label><input id="cp-url" class="input" type="url" required placeholder="https://exemplo.com" /></div>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-modal-close>Cancelar</button>
          <button type="submit" class="btn btn-primary">${icon('plus', 15)} Adicionar</button>
        </div>
      </form>`,
  });
  dialog.element.querySelector('#custom-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = oneLine(dialog.element.querySelector('#cp-name')?.value, 65);
    const url = safeHttpsUrl(dialog.element.querySelector('#cp-url')?.value);
    if (!name || !url) {
      toast('Informe nome e um endereço HTTPS válido.', 'error');
      return;
    }
    const entry = {
      id: newId('custom'),
      name,
      company: 'Personalizado',
      url: url.toString(),
      color: '#5e7469',
      initial: name[0].toUpperCase(),
      category: 'custom',
    };
    store.update((state) => ({ ...state, customProviders: [...state.customProviders, entry] }), 'custom-provider');
    dialog.close();
    renderView();
    toast('Provedor adicionado ao diretório como não testado.');
    if (IS_EXTENSION && typeof chrome !== 'undefined' && chrome.runtime?.id) {
      chrome.runtime
        .sendMessage({ type: 'DZ23_ALLOW_ORIGIN', origin: url.origin })
        .then((result) => {
          if (result?.ok) toast('Permissão de host concedida para o novo provedor.');
          else toast('Sem permissão de host: o provedor fica disponível para abrir em aba.', 'info');
        })
        .catch(() => undefined);
    }
  });
}

/* ------------------------------------------------------------------ *
 * Gateway
 * ------------------------------------------------------------------ */

function openGatewayModal() {
  let status = runtime.token ? (runtime.providers.length ? '' : 'Conecte para listar os modelos.') : '';
  const dialog = showModal({
    title: 'Gateway de IA',
    size: 'lg',
    body: html`<div id="gateway-body"></div>`,
    footer: html`<span class="muted">O token fica apenas nesta aba.</span>
      <button type="button" class="btn btn-ghost" data-modal-close>Fechar</button>`,
  });
  const body = dialog.element.querySelector('#gateway-body');

  function renderBody() {
    const workspace = currentWorkspace(store.getState());
    const missing = workspace.providerIds.filter((providerId) => !runtime.assignments[providerId]);
    const notConfigured = runtime.gateway.status !== 'configured';

    if (notConfigured) {
      setHtml(
        body,
        html`<p class="modal-text">
            Este deploy ainda não tem gateway ativo. O modo assistido continua funcionando: você escreve o prompt, copia para
            cada IA e registra as respostas manualmente.
          </p>
          <div class="notice notice-warn">${icon('info', 16)}<span>Para ligar a execução automática, o operador define
            <code>DZ23_ACCESS_TOKEN</code> e a chave de pelo menos um provedor nas variáveis de ambiente da Vercel e faz um novo deploy.</span></div>
          <div class="modal-actions">
            <button type="button" class="btn btn-ghost" data-recheck>${icon('refresh', 15)} Verificar novamente</button>
          </div>`,
      );
      body.querySelector('[data-recheck]')?.addEventListener('click', async () => {
        status = 'Verificando…';
        renderBody();
        await detectGateway();
        status = runtime.gateway.status === 'configured' ? '' : 'Ainda não configurado.';
        renderBody();
      });
      return;
    }

    setHtml(
      body,
      html`<p class="modal-text">
          O gateway executa o mesmo prompt em várias IAs ao mesmo tempo. As chaves ficam no servidor; aqui você informa o
          <strong>token do operador</strong> — não é uma chave de IA.
        </p>
        <div class="field">
          <label for="gateway-token">Token de acesso</label>
          <div class="input-row">
            <input id="gateway-token" class="input" type="password" autocomplete="off" spellcheck="false"
              placeholder="cole o DZ23_ACCESS_TOKEN" value="${runtime.token}" />
            <button type="button" class="btn btn-ghost" data-connect>${icon('link', 15)} Conectar</button>
            ${runtime.providers.length ? html`<button type="button" class="btn btn-quiet" data-forget>Esquecer</button>` : ''}
          </div>
          <span class="field-hint">${status || (runtime.providers.length ? 'Conectado.' : 'O token é do operador, não do provedor.')}</span>
        </div>
        <label class="checkbox-line">
          <input type="checkbox" data-remember ${runtime.rememberToken ? 'checked' : ''} />
          Lembrar neste navegador (fica no localStorage deste dispositivo)
        </label>
        ${
          runtime.providers.length
            ? html`<div class="gateway-models">
                <h3>Modelos por participante</h3>
                <p class="muted small">${missing.length ? `${missing.length} sem modelo` : 'Todos configurados'}.</p>
                <div class="assign-list">
                  ${workspace.providerIds.map((providerId) => {
                    const provider = providerById(store.getState(), providerId);
                    if (!provider) return '';
                    return html`<div class="assign-row">
                      ${avatar(provider, 'sm')}
                      <span class="assign-name">${provider.name}</span>
                      <select class="select select-sm" data-assign="${providerId}">
                        <option value="">— executar manualmente —</option>
                        ${runtime.providers.map(
                          (model) => html`<option value="${model.id}" ${runtime.assignments[providerId] === model.id ? 'selected' : ''}>
                            ${model.id} · ${model.model}
                          </option>`,
                        )}
                      </select>
                    </div>`;
                  })}
                </div>
                <label class="checkbox-line">
                  <input type="checkbox" data-consent ${runtime.consent ? 'checked' : ''} />
                  Autorizo enviar o conteúdo do prompt aos modelos selecionados.
                </label>
              </div>`
            : ''
        }`,
    );

    body.querySelector('[data-connect]')?.addEventListener('click', async () => {
      const input = body.querySelector('#gateway-token');
      const token = input?.value.trim() ?? '';
      if (!token) {
        status = 'Informe o token.';
        renderBody();
        return;
      }
      const remember = Boolean(body.querySelector('[data-remember]')?.checked);
      status = 'Conectando…';
      renderBody();
      const connected = await connectWithToken(token, { silent: true });
      if (connected) saveToken(token, remember);
      status = connected
        ? 'Conectado.'
        : 'Token recusado ou servidor sem provedores. Confira DZ23_ACCESS_TOKEN e as chaves.';
      renderBody();
      renderView();
    });

    body.querySelector('[data-forget]')?.addEventListener('click', () => {
      forgetGateway();
      status = 'Token esquecido.';
      renderBody();
    });

    body.querySelector('[data-remember]')?.addEventListener('change', (event) => {
      if (!event.target.checked) {
        saveToken('', false);
      }
    });

    body.querySelectorAll('[data-assign]').forEach((select) => {
      select.addEventListener('change', () => {
        if (select.value) runtime.assignments[select.dataset.assign] = select.value;
        else delete runtime.assignments[select.dataset.assign];
        renderView();
      });
    });

    body.querySelector('[data-consent]')?.addEventListener('change', (event) => {
      runtime.consent = event.target.checked;
    });
  }

  renderBody();
  return dialog;
}

function forgetGateway() {
  runtime.token = '';
  runtime.providers = [];
  runtime.assignments = {};
  runtime.consent = false;
  saveToken('', false);
  toast('Token esquecido.');
  renderView();
}

function ensureGatewayReady(targetIds) {
  if (!runtime.token || !runtime.providers.length) {
    toast('Conecte o gateway para executar automaticamente.', 'info');
    openGatewayModal();
    return false;
  }
  if (!runtime.consent) {
    toast('Autorize o envio do conteúdo aos modelos.', 'info');
    openGatewayModal();
    return false;
  }
  const unmatched = targetIds.filter((id) => !runtime.assignments[id]);
  if (unmatched.length) {
    toast(`${unmatched.length} participante(s) sem modelo atribuído.`, 'error');
    openGatewayModal();
    return false;
  }
  return true;
}

async function runGatewayCompare() {
  const state = store.getState();
  const workspace = currentWorkspace(state);
  const session = viewSession(workspace, runtime.sessionId);
  if (!session) return;
  const pending = workspace.providerIds.filter((id) => !session.responses?.[id]?.trim());
  if (!pending.length) {
    toast('Todas as respostas já estão registradas.');
    return;
  }
  const targets = pending.filter((id) => runtime.assignments[id]);
  const withoutModel = pending.length - targets.length;
  if (!targets.length) {
    toast(withoutModel ? 'Nenhum participante pendente tem modelo atribuído.' : 'Conecte o gateway para executar.', 'info');
    openGatewayModal();
    return;
  }
  if (withoutModel) toast(`${withoutModel} IA(s) sem modelo ficaram de fora.`, 'info');
  if (!ensureGatewayReady(targets)) return;

  runtime.busy = true;
  runtime.abort = new AbortController();
  runtime.runs = Object.fromEntries(targets.map((id) => [id, { status: 'running', model: runtime.assignments[id] }]));
  renderView();

  let ok = 0;
  let failed = 0;
  await mapLimit(targets, 3, async (providerId) => {
    try {
      const result = await generate(
        runtime.token,
        { provider: runtime.assignments[providerId], prompt: session.prompt },
        { signal: runtime.abort.signal },
      );
      setResponse(workspace.id, session.id, providerId, result.text);
      runtime.runs[providerId] = { status: 'done', model: result.model, usage: result.usage };
      ok += 1;
    } catch (error) {
      failed += 1;
      runtime.runs[providerId] = { status: 'error', error: error?.message ?? 'Falha' };
    }
    renderView();
  });

  runtime.busy = false;
  runtime.abort = null;
  renderView();
  toast(
    failed ? `${ok} resposta(s) registrada(s), ${failed} falha(s).` : `${ok} resposta(s) registrada(s).`,
    failed ? 'error' : 'ok',
  );
}

/* ------------------------------------------------------------------ *
 * Consensus Engine
 * ------------------------------------------------------------------ */

async function loadMissionForActiveWorkspace() {
  const workspace = currentWorkspace(store.getState());
  if (!workspace) return;
  try {
    const stored = await getItem(`mission:${workspace.id}`);
    runtime.mission = isValidMission(stored) ? stored : null;
  } catch {
    runtime.mission = null;
  }
}

async function saveMission() {
  const workspace = currentWorkspace(store.getState());
  if (!workspace) return;
  if (!runtime.mission) {
    await removeItem(`mission:${workspace.id}`);
    return;
  }
  try {
    await setItem(`mission:${workspace.id}`, runtime.mission);
  } catch (error) {
    toast(error?.message ?? 'Falha ao salvar a missão. Exporte antes de sair.', 'error');
  }
}

async function createMissionFromForm(form) {
  const data = new FormData(form);
  const mode = String(data.get('team-mode') ?? 'auto');
  const entries = mode === 'manual'
    ? [...form.querySelectorAll('[data-team-row]')].map((row) => ({
        id: String(row.querySelector('[name="member"]')?.value ?? '').trim(),
        role: String(row.querySelector('[name="member-role"]')?.value ?? ROLES[0]),
        department: String(row.querySelector('[name="member-dept"]')?.value ?? ''),
        modality: String(row.querySelector('[name="member-modality"]')?.value ?? ''),
        priority: String(row.querySelector('[name="member-priority"]')?.value ?? ''),
        model: String(row.querySelector('[name="member-model"]')?.value ?? ''),
        fallback: String(row.querySelector('[name="member-fallback"]')?.value ?? ''),
      }))
    : mode === 'all'
      ? data.getAll('all-team').map((id) => ({ id: String(id), role: ROLES[0] }))
      : (() => {
          const ids = data.getAll('auto-team').map(String);
          const roles = data.getAll('auto-role').map(String);
          return ids.map((id, index) => ({ id, role: roles[index] || ROLES[0] }));
        })();
  const seen = new Set();
  let members = entries.filter((entry) => entry.id && !seen.has(entry.id) && seen.add(entry.id));
  if (members.length < 2) {
    toast('Selecione ao menos duas IAs.', 'error');
    return;
  }
  if (members.length > 64) {
    toast('Máximo de 64 participantes.', 'error');
    return;
  }
  const config = normalizeConfig({ mode, members });
  members = config.members;
  void setItem(teamConfigKey(currentWorkspace(store.getState()).id), config).catch(() => undefined);
  try {
    const team = members.map((entry) => ({ id: entry.id, role: entry.role }));
    runtime.mission = createMission(data.get('goal'), team, {
      maxRounds: Number(data.get('rounds')),
      target: Number(data.get('target')),
      mode: data.get('mode'),
    });
    runtime.team = members.map((entry) => entry.id);
    await saveMission();
    renderView();
  } catch (error) {
    toast(error?.message ?? 'Não foi possível criar a missão.', 'error');
  }
}

function saveAnswer(agentId) {
  const mission = runtime.mission;
  const field = document.querySelector(`[data-answer="${agentId}"]`);
  if (!mission || !field) return;
  try {
    runtime.mission = recordAnswer(mission, agentId, field.value, { source: 'Web assistido' });
    void saveMission();
    renderView();
  } catch (error) {
    toast(error?.message ?? 'Resposta inválida.', 'error');
  }
}

function advanceStage() {
  try {
    runtime.mission = advanceMission(runtime.mission);
    void saveMission();
    renderView();
    const { status } = runtime.mission;
    if (status === 'CONSENSUS') toast('Consenso atingido.');
    else if (status === 'PARTIAL') toast('Limite de rodadas: resultado parcial.', 'info');
  } catch (error) {
    toast(error?.message ?? 'Não foi possível avançar.', 'error');
  }
}

async function runAgents(agentIds) {
  const mission = runtime.mission;
  if (!mission || mission.status !== 'RUNNING') return;
  const targets = agentIds.filter(
    (agentId) =>
      !mission.records.some((item) => item.agent === agentId && item.round === mission.round && item.stage === mission.stage),
  );
  if (!targets.length) {
    toast('Todos os participantes desta etapa já responderam.');
    return;
  }
  if (!ensureGatewayReady(targets)) return;

  runtime.busy = true;
  runtime.abort = new AbortController();
  runtime.runs = Object.fromEntries(targets.map((id) => [id, { status: 'running', model: runtime.assignments[id] }]));
  renderView();

  let failed = 0;
  await mapLimit(targets, 3, async (agentId) => {
    try {
      const result = await generate(
        runtime.token,
        { provider: runtime.assignments[agentId], prompt: promptFor(runtime.mission, agentId) },
        { signal: runtime.abort.signal },
      );
      runtime.mission = recordAnswer(runtime.mission, agentId, result.text, {
        source: `${result.provider} / ${result.model}`,
      });
      const last = runtime.mission.records.at(-1);
      if (last) {
        last.usage = result.usage;
        last.latencyMs = result.latencyMs;
      }
      runtime.runs[agentId] = { status: 'done', model: result.model };
      await saveMission();
    } catch (error) {
      failed += 1;
      runtime.runs[agentId] = { status: 'error', error: error?.message ?? 'Falha' };
    }
    renderView();
  });

  runtime.busy = false;
  runtime.abort = null;
  renderView();
  toast(failed ? `Execução concluída com ${failed} falha(s).` : 'Etapa executada.', failed ? 'error' : 'ok');
}

async function runMission() {
  if (!runtime.mission) return;
  if (!ensureGatewayReady(runtime.mission.team.map((agent) => agent.id))) return;
  let guard = 0;
  while (runtime.mission?.status === 'RUNNING' && guard < 60) {
    guard += 1;
    await runAgents(participants(runtime.mission).map((agent) => agent.id));
    if (runtime.mission.status !== 'RUNNING') break;
    const pending = missionProgress(runtime.mission);
    if (pending.done < pending.total) break;
    try {
      runtime.mission = advanceMission(runtime.mission);
      await saveMission();
      renderView();
    } catch (error) {
      toast(error?.message ?? 'Falha ao avançar.', 'error');
      break;
    }
  }
  toast(runtime.mission?.status === 'CONSENSUS' ? 'Missão concluída com consenso.' : 'Missão finalizada.');
}

async function newMission() {
  const confirmed = await confirmDialog({
    title: 'Começar nova missão',
    body: 'A missão atual será substituída neste workspace. Exporte antes se quiser guardar o histórico.',
    confirmLabel: 'Nova missão',
  });
  if (!confirmed) return;
  runtime.mission = null;
  runtime.runs = {};
  await saveMission();
  renderView();
}

function exportMission() {
  if (!runtime.mission) return;
  downloadFile(
    `dz23-mission-${runtime.mission.id}.json`,
    JSON.stringify({ mission: runtime.mission, protocol: QUALITY_PROTOCOL }, null, 2),
    'application/json',
  );
  toast('Missão exportada.');
}

/* ------------------------------------------------------------------ *
 * Paleta de comandos
 * ------------------------------------------------------------------ */

function openPalette() {
  const state = store.getState();
  const workspace = currentWorkspace(state);
  showPalette([
    ...NAV.map(([view, iconName, label]) => ({
      title: `Ir para ${label}`,
      hint: 'navegação',
      icon: iconName,
      run: () => navigate(view),
    })),
    {
      title: 'Criar rodada',
      hint: 'prompt atual',
      icon: 'plus',
      run: () => void createSession(),
    },
    {
      title: 'Adicionar ou remover IAs',
      hint: workspace.name,
      icon: 'grid',
      run: () => openProviderModal(),
    },
    {
      title: 'Exportar backup',
      hint: 'JSON',
      icon: 'download',
      run: () => exportData(),
    },
    {
      title: 'Importar backup',
      hint: 'JSON',
      icon: 'upload',
      run: () => void importData(),
    },
    {
      title: 'Conectar gateway de IA',
      hint: 'execução paralela',
      icon: 'cpu',
      run: () => openGatewayModal(),
    },
    {
      title: 'Alternar tema',
      hint: state.settings.theme,
      icon: state.settings.theme === 'dark' ? 'sun' : 'moon',
      run: () => updateSettings({ theme: state.settings.theme === 'dark' ? 'light' : 'dark' }),
    },
    {
      title: 'Abrir biblioteca de prompts',
      hint: 'modelos e modos',
      icon: 'book',
      run: () => navigate('library'),
    },
  ]);
}

function mountDraftCounter() {
  const field = document.getElementById('prompt-main');
  const counter = document.getElementById('draft-count');
  if (field && counter) counter.textContent = `${field.value.length} / ${LIMITS.draft.toLocaleString('pt-BR')}`;
}

/* Exposto para os testes de integração em navegador. */
export const __app = { store, runtime, navigate, openPalette, handleAction };
