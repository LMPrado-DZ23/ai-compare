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
import { avatar, closeModal, confirmDialog, isModalOpen, showModal, showPalette, toast } from './ui/components.js';
import { providerById, providersOf } from './ui/context.js';
import { renderWorkspace } from './ui/views/workspace.js';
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
  /** @type {Array<{name: string, text: string, chars: number}>} */
  attachments: [],
  /** @type {ReturnType<typeof createKeyStore> | null} */
  keyStore: null,
  debate: null,
  debateError: '',
  debateRunning: false,
  tabMissionId: null,
  tabBindings: new Map(),
  discoveredTabs: [],
  discoveredTabsConfirmed: false,
  checkpointSteps: {},
  gateway: { status: 'unknown', providers: 0 },
  rememberToken: false,
  resultTab: 'final',
  resultAccepted: false,
  storage: { mode: storageMode(), estimate: null },
  booted: false,
};

/* ------------------------------------------------------------------ *
 * Boot
 * ------------------------------------------------------------------ */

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
  mountShell();
  routeFromLocation({ replace: true });
  bindEvents();
  if (IS_EXTENSION) setupExtensionBridge();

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
  ['workspace', 'plus', 'Novo Chat'],
  ['compare', 'message', 'Chats'],
  ['consensus', 'layers', 'Projetos'],
  ['history', 'clock', 'Histórico'],
  ['directory', 'book', 'Catálogo'],
  ['settings', 'settings', 'Configurações'],
];
const RAIL_COLLAPSED_KEY = 'ai-compare.rail-collapsed';

function mountShell() {
  setHtml(
    document.getElementById('app'),
    html`<div class="ic-shell" id="ic-shell">
      <aside class="ic-sidebar" id="rail" aria-label="Navegação principal">
        <a class="brand" href="${navHref('workspace')}" data-nav="workspace" aria-label="AI Compare — início">
        <img class="brand-logo" src="assets/ai-compare-logo.png" alt="" width="40" height="40" />
          <span class="brand-text"><em>AI COMPARE</em></span>
        </a>
        <nav class="ic-nav">
          ${NAV.map(
            ([view, iconName, label]) => html`<a class="ic-nav-link" href="${navHref(view)}" data-nav="${view}" data-route="${view}" title="${label}">
              ${icon(iconName, 20)}<span>${label}</span>
            </a>`,
          )}
        </nav>
        <div class="rail-workspaces" id="rail-workspaces" hidden></div>
        <div class="ic-sidebar-foot">
          <div class="ic-sidebar-status"><span class="ic-sidebar-status-dot"></span><span><b>AI COMPARE</b><small>Intelligence Center</small></span></div>
          <button type="button" class="ic-nav-link" data-action="open-palette" title="Comandos (Ctrl K)">
            ${icon('terminal', 20)}<span>Comandos</span>
          </button>
        </div>
      </aside>

      <div class="ic-frame">
        <header class="ic-header">
          <div class="ic-header-identity">
            <img class="ic-header-logo" src="assets/ai-compare-logo.png" alt="" width="62" height="62" />
            <div class="ic-header-copy">
              <div class="ic-header-title">AI COMPARE <span>— INTELLIGENCE CENTER</span></div>
              <div class="ic-header-subtitle">Orquestrador de Inteligência Coletiva · Uma única conversa · Resultado superior e consolidado</div>
              <div class="ic-header-workspace">Meu workspace</div>
              <span class="sr-only" id="crumb">AI COMPARE · INTELLIGENCE CENTER</span>
              <strong class="sr-only" id="topbar-workspace">Orquestrador de Inteligência Coletiva</strong>
              <span class="sr-only" id="workspace-context">Meu workspace</span>
            </div>
          </div>
        </header>
        <main id="main" class="ic-main" tabindex="-1"></main>
      </div>
    </div>`,
  );
  if (localStorage.getItem(RAIL_COLLAPSED_KEY) === '1') {
    document.querySelector('.ic-shell')?.classList.add('is-rail-collapsed');
    document.querySelector('[data-action="toggle-rail"]')?.setAttribute('aria-expanded', 'false');
  }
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

function utilityViewContext() {
  const state = store.getState();
  const workspace = currentWorkspace(state);
  return {
    state,
    workspace,
    settings: state.settings,
    runtime,
    storage: runtime.storage,
    allProviders: providersOf(state),
    lastSession: workspace?.sessions.at(-1) ?? null,
    mission: runtime.mission,
  };
}

function openUtilityView(view) {
  const renderers = { consensus: renderConsensus, history: renderHistory, library: renderLibrary, settings: renderSettings };
  const renderer = renderers[view];
  if (!renderer) return navigate('workspace');
  const titles = {
    consensus: 'Projetos',
    history: 'Histórico',
    library: 'Biblioteca de modelos',
    settings: 'Configurações',
  };
  showModal({ title: titles[view], body: renderer(utilityViewContext()), size: 'lg' });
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

  const view = ROUTES.includes(state.activeView) ? state.activeView : 'workspace';
  // Todas as rotas antigas desembocam no Intelligence Center. Os dados e
  // funções legadas continuam preservados para a migração, mas não existe
  // uma segunda experiência visual concorrente.
  setHtml(document.getElementById('main'), renderWorkspace(ctx));
  document.querySelector('.ic-shell')?.classList.add('is-intelligence-center');
  if (view === 'consensus') void hydrateMemory();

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
  if (crumb) crumb.textContent = 'AI COMPARE · INTELLIGENCE CENTER';
  const workspaceLabel = document.getElementById('topbar-workspace');
  if (workspaceLabel) workspaceLabel.textContent = 'Orquestrador de Inteligência Coletiva';
  const workspaceContext = document.getElementById('workspace-context');
  if (workspaceContext) workspaceContext.textContent = workspace.name;
  document.title = 'AI COMPARE — Intelligence Center';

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
    <section class="pix-support" aria-label="Apoie o projeto">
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
    // Checkboxes are handled by the change listener below. Intercepting their
    // click before the browser flips `checked` makes the setting immediately
    // render back to its previous value.
    if (action === 'toggle-compact' || action === 'toggle-motion') return;
    event.preventDefault();
    void handleAction(action, element, event);
  });

  delegate(document.body, 'click', '[data-nav]', (event, element) => {
    const view = element.dataset.nav;
    if (!view) return;
    event.preventDefault();
    if (view === 'workspace') {
      navigate('workspace');
      if (element.dataset.route === 'workspace') {
        const workspace = currentWorkspace(store.getState());
        if (workspace?.draft) {
          updateWorkspace(workspace.id, { draft: '' });
          runtime.debate = null;
          runtime.resultAccepted = false;
          renderView();
        }
      }
      setTimeout(() => document.getElementById('prompt-main')?.focus(), 60);
      return;
    }
    if (view === 'compare') {
      navigate('workspace');
      setTimeout(() => document.getElementById('prompt-main')?.focus(), 60);
      toast('Chats: escreva o objetivo no campo do Orquestrador.', 'info');
      return;
    }
    if (view === 'directory') {
      openProviderModal();
      return;
    }
    openUtilityView(view);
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
    if (event.key === 'Enter' && !event.shiftKey && event.target?.id === 'prompt-main') {
      event.preventDefault();
      void startDebate();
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
  } catch {
    runtime.frameRules = false;
  }
  if (!runtime.frameRules) toast('Não foi possível liberar os iframes nesta aba; use Abrir original.', 'error');
}

function setupExtensionBridge() {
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

async function bindMissionTab(missionId, provider, tabId) {
  const result = await chrome.runtime.sendMessage({
    type: 'DZ23_BIND_TAB',
    missionId,
    providerId: provider.id,
    tabId,
    origin: providerOrigin(provider),
  });
  if (!result?.ok) throw new Error(result?.reason ?? `não foi possível vincular ${provider.name}`);
  runtime.tabBindings.set(provider.id, tabId);
}

async function discoverOpenTabs() {
  if (!IS_EXTENSION) {
    toast('A descoberta de abas funciona na extensão instalada.', 'info');
    return;
  }
  try {
    const result = await chrome.runtime.sendMessage({ type: 'DZ23_DISCOVER_TABS' });
    if (!result?.ok || !Array.isArray(result.tabs)) throw new Error(result?.reason ?? 'não foi possível consultar as abas');
    runtime.discoveredTabs = result.tabs;
    runtime.discoveredTabsConfirmed = false;
    renderView();
    toast(`${result.tabs.length} aba(s) de IA encontrada(s).`, 'info');
  } catch (error) {
    toast(`Não foi possível descobrir as abas: ${error instanceof Error ? error.message : String(error)}`, 'error');
  }
}

function confirmDiscoveredTabs() {
  if (!runtime.discoveredTabs.length) {
    toast('Nenhuma aba compatível foi encontrada.', 'info');
    return;
  }
  runtime.discoveredTabsConfirmed = true;
  renderView();
  toast('Abas encontradas confirmadas para o próximo debate.', 'ok');
}

async function openMissionTabs(missionId, team) {
  if (!IS_EXTENSION || !chrome.tabs?.create) return;
  // Reaproveita automaticamente as abas oficiais que o usuário já mantém
  // abertas e logadas. O service worker retorna apenas tabId/origem/provedor;
  // nenhum cookie, senha ou conteúdo da aba é lido.
  if (!runtime.discoveredTabs.length) {
    try {
      const found = await chrome.runtime.sendMessage({ type: 'DZ23_DISCOVER_TABS' });
      if (found?.ok && Array.isArray(found.tabs)) {
        runtime.discoveredTabs = found.tabs;
        runtime.discoveredTabsConfirmed = true;
      }
    } catch {
      // Se a descoberta falhar, o fluxo segue abrindo as URLs oficiais.
    }
  }
  const usedDiscoveredTabIds = new Set();
  for (const member of team) {
    const provider = providerById(store.getState(), member.id);
    if (!provider) throw new Error(`provedor ${member.id} não encontrado`);
    const discovered = runtime.discoveredTabsConfirmed
      ? runtime.discoveredTabs.find((tab) => tab.providerId === member.id && !usedDiscoveredTabIds.has(tab.tabId))
      : null;
    if (discovered) {
      if (!discovered.ready) {
        throw new Error(`${provider.name}: ${discovered.reason ?? 'a sessão não está pronta; faça login e tente novamente'}`);
      }
      try {
        await bindMissionTab(missionId, provider, discovered.tabId);
        usedDiscoveredTabIds.add(discovered.tabId);
        continue;
      } catch {
        toast(`A aba existente de ${provider.name} não está pronta; abrindo uma aba oficial.`, 'info');
      }
    }
    const tab = await chrome.tabs.create({ url: provider.url, active: false });
    if (typeof tab.id !== 'number') throw new Error(`a aba de ${provider.name} não foi criada`);
    await bindMissionTab(missionId, provider, tab.id);
  }
}

async function releaseMissionTabs(missionId) {
  if (!IS_EXTENSION || !missionId) return;
  await chrome.runtime.sendMessage({ type: 'DZ23_UNBIND_MISSION', missionId }).catch(() => undefined);
  runtime.tabBindings.clear();
}

/* ------------------------------------------------------------------ *
 * Debate orquestrado usando os painéis reais
 * ------------------------------------------------------------------ */

/** Envia um prompt a um painel e espera a resposta capturada. */
function askPanel(providerId, text) {
  const provider = providerById(store.getState(), providerId);
  const missionId = runtime.tabMissionId;
  if (IS_EXTENSION && missionId && runtime.tabBindings.has(providerId)) {
    const id = `debate-${globalThis.crypto.randomUUID()}`;
    return chrome.runtime
      .sendMessage({ type: 'DZ23_ASK_BOUND_TAB', missionId, providerId, id, text, submit: true })
      .then((result) => {
        if (!result?.ok) throw new Error(result?.reason ?? `falha na aba de ${provider?.name ?? providerId}`);
        if (!result.result?.ok || typeof result.result.text !== 'string') {
          throw new Error(result.result?.reason ?? `resposta incompleta em ${provider?.name ?? providerId}`);
        }
        return result.result.text;
      });
  }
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

async function startDebate(goalOverride) {
  if (runtime.debateRunning) {
    toast('Já existe um debate em andamento.', 'info');
    return;
  }
  const workspace = currentWorkspace(store.getState());
  const baseGoal = (typeof goalOverride === 'string' && goalOverride.trim() ? goalOverride : workspace.draft).trim();
  const prepared = preparePrompt(baseGoal, runtime.attachments);
  const memory = await getItem(memoryKey(workspace.id)).catch(() => []);
  const goal = composeWithMemory(prepared.goal, memory);
  if (!goal) {
    toast('Escreva o objetivo do debate no prompt.', 'error');
    return;
  }
  const session = ensureSessionForPrompt(goal);
  runtime.attachments = [];
  document.getElementById('orchestrator-attachments')?.replaceChildren();
  const frames = [...document.querySelectorAll('iframe[data-frame]')];
  const providerIds = workspace.providerIds.filter((id) => providerById(store.getState(), id));
  if (providerIds.length < 2) {
    toast('O debate precisa de ao menos 2 IAs no workspace.', 'error');
    return;
  }
  if (!IS_EXTENSION && !frames.length) {
    toast('Para debater com chats web logados, abra o AI Compare pela extensão instalada.', 'error');
    return;
  }
  const mode = document.getElementById('debate-mode')?.value || 'consensus';
  const team = providerIds.map((id, index) => ({
    id,
    role: ROLES[Math.min(index + 1, ROLES.length - 1)],
    modality: 'web',
  }));
  runtime.debateRunning = true;
  runtime.debate = null;
  runtime.debateError = '';
  runtime.abort = new AbortController();
  runtime.tabMissionId = IS_EXTENSION ? `mission-${globalThis.crypto.randomUUID()}` : null;
  runtime.tabBindings.clear();
  const persist = (debate, stepStates = runtime.checkpointSteps) => {
    if (!IS_EXTENSION) return;
    runtime.checkpointSteps = { ...stepStates };
    const next = createCheckpoint(debate, { workspaceId: workspace.id, stepStates: runtime.checkpointSteps });
    runtime.checkpoint = next;
    void setItem('debate-checkpoint', next).catch(() => undefined);
  };
  updateDebateUI({ type: 'start', debate: { status: 'RUNNING', stage: 'proposal', round: 1, mode, team } });
  try {
    if (IS_EXTENSION) await openMissionTabs(runtime.tabMissionId, team);
    const result = await runDebate({
      goal,
      team,
      mode,
      transport: ({ agentId, prompt }) => askPanel(agentId, prompt),
      signal: runtime.abort.signal,
      onEvent: (event) => {
        updateDebateUI(event);
        if (event.debate && event.debate.status === 'RUNNING') {
          if (event.type === 'step-sent') runtime.checkpointSteps[event.agentId] = 'sent';
          if (event.type === 'step-answered') delete runtime.checkpointSteps[event.agentId];
          persist(event.debate);
        }
      },
    });
    runtime.debate = result;
    for (const member of team) {
      const latest = [...(result.records ?? [])].reverse().find((record) => record.agent === member.id);
      if (latest?.text) setResponseSilent(workspace.id, session.id, member.id, latest.text);
    }
    updateDebateUI({ type: 'done', debate: result });
    if (result.status !== 'RUNNING') {
      runtime.checkpoint = null;
      void removeItem('debate-checkpoint').catch(() => undefined);
      await releaseMissionTabs(runtime.tabMissionId);
      runtime.tabMissionId = null;
    }
    toast(`Debate ${result.status}${result.agreement != null ? ` (${result.agreement}% de aprovação)` : ''}.`);
  } catch (error) {
    runtime.debateError = error instanceof Error ? error.message : String(error);
    if (!runtime.checkpoint && runtime.debate) {
      runtime.checkpoint = createCheckpoint(runtime.debate, { workspaceId: workspace.id, stepStates: runtime.checkpointSteps });
    }
    toast(`Debate interrompido: ${error.message}`, 'error');
  } finally {
    runtime.abort = null;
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
  if (event?.type === 'transport-error') {
    runtime.debateError = `${event.agentId ?? 'IA'}: ${event.message ?? 'falha no transporte'}`;
  }
  // O Intelligence Center atual não usa o painel legado `#debate-panel`.
  // Re-renderizamos a única interface para que progresso, prévia e resultado
  // apareçam durante o debate real, em vez de executar silenciosamente.
  if (document.querySelector('.ic-shell.is-intelligence-center')) {
    renderView();
    return;
  }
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
    const history = (debate.history ?? []).map((entry) => `r${entry.round}/${entry.stage}`).join(' → ');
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
    if (event?.type === 'done') appendChatEntry(finalEntry(debate));
  }
}

/** Continua a missão a partir do checkpoint, pulando passos já respondidos. */
async function continueDebate(checkpoint) {
  if (runtime.debateRunning) return;
  runtime.debateRunning = true;
  runtime.debate = checkpoint.debate;
  runtime.checkpointSteps = Object.fromEntries(
    checkpoint.steps.filter((step) => step.state === 'sent').map((step) => [step.agent, step.state]),
  );
  runtime.tabMissionId = IS_EXTENSION ? `mission-${globalThis.crypto.randomUUID()}` : null;
  runtime.tabBindings.clear();
  document.querySelector('.resume-banner')?.remove();
  updateDebateUI({ type: 'resume', debate: checkpoint.debate });
  try {
    if (IS_EXTENSION) await openMissionTabs(runtime.tabMissionId, checkpoint.debate.team);
    const result = await runDebate({
      goal: checkpoint.debate.goal,
      team: checkpoint.debate.team,
      mode: checkpoint.debate.mode,
      maxRounds: checkpoint.debate.maxRounds,
      target: checkpoint.debate.target,
      synthesizerId: checkpoint.debate.synthesizerId,
      debate: checkpoint.debate,
      checkpoint,
      transport: ({ agentId, prompt }) => askPanel(agentId, prompt),
      onEvent: (event) => {
        updateDebateUI(event);
        if (event.debate && event.debate.status === 'RUNNING' && IS_EXTENSION) {
          if (event.type === 'step-sent') runtime.checkpointSteps[event.agentId] = 'sent';
          if (event.type === 'step-answered') delete runtime.checkpointSteps[event.agentId];
          const next = createCheckpoint(event.debate, {
            workspaceId: checkpoint.workspaceId || undefined,
            stepStates: runtime.checkpointSteps,
          });
          runtime.checkpoint = next;
          void setItem('debate-checkpoint', next).catch(() => undefined);
        }
      },
    });
    runtime.debate = result;
    updateDebateUI({ type: 'done', debate: result });
    runtime.checkpoint = null;
    void removeItem('debate-checkpoint').catch(() => undefined);
    await releaseMissionTabs(runtime.tabMissionId);
    runtime.tabMissionId = null;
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
  const shell = document.querySelector('.ic-shell');
  if (window.matchMedia('(min-width: 861px)').matches) {
    const collapsed = shell?.classList.toggle('is-rail-collapsed');
    button?.setAttribute('aria-expanded', String(!collapsed));
    try {
      localStorage.setItem(RAIL_COLLAPSED_KEY, collapsed ? '1' : '0');
    } catch {
      /* preferir a sessão atual se o armazenamento local estiver indisponível */
    }
    return;
  }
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

      case 'pick-attachment':
        document.getElementById('orchestrator-files')?.click();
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

      case 'discover-tabs':
        void discoverOpenTabs();
        return;

      case 'confirm-discovered-tabs':
        confirmDiscoveredTabs();
        return;

      case 'toggle-provider':
        toggleProvider(id);
        return;

      case 'team-filter': {
        const filter = element.dataset.teamFilter ?? 'all';
        document.querySelectorAll('.ic-team-tabs button').forEach((button) => button.classList.toggle('is-active', button === element));
        document.querySelectorAll('.ic-agent-row').forEach((row) => {
          row.hidden = filter === 'selected' ? !row.classList.contains('is-selected') : filter === 'active';
        });
        return;
      }

      case 'remove-provider':
        updateWorkspace(workspace.id, (current) => ({
          providerIds: current.providerIds.filter((providerId) => providerId !== id),
        }));
        renderView();
        return;

      case 'open-library':
        openUtilityView('library');
        return;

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

      case 'result-tab':
        runtime.resultTab = ['final', 'plan', 'prompt', 'details'].includes(element.dataset.tab) ? element.dataset.tab : 'final';
        renderView();
        return;

      case 'review-result':
        document.getElementById('prompt-main')?.focus();
        toast('Revise o objetivo no campo central antes de repetir.', 'info');
        return;

      case 'accept-result':
        runtime.resultAccepted = true;
        renderView();
        toast('Resultado marcado como aceito nesta sessão.');
        return;

      case 'repeat-debate': {
        const previous = workspace.sessions.at(-1);
        if (!workspace.draft.trim() && previous?.prompt) updateWorkspace(workspace.id, { draft: previous.prompt });
        renderView();
        void startDebate(previous?.prompt);
        return;
      }

      case 'copy-result': {
        const value = resultText(workspace, runtime.resultTab);
        await copyText(value);
        toast(value ? 'Resultado copiado.' : 'Ainda não há resultado para copiar.', value ? 'ok' : 'info');
        return;
      }

      case 'export-result':
        exportResult(workspace);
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
  if (isModalOpen()) {
    closeModal();
    openUtilityView('settings');
  }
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
    title: `Excluir “${workspace.name}”?`,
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
    title: 'Catálogo de IAs',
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

function resultText(workspace, tab = 'final') {
  const debate = runtime.debate;
  const session = workspace.sessions.at(-1);
  if (tab === 'prompt') return workspace.draft || session?.prompt || '';
  if (tab === 'details') {
    return `Status: ${debate?.status ?? 'IDLE'}\nEtapa: ${debate?.stage ?? 'aguardando'}\nRodada: ${debate?.round ?? '—'}\nContribuições: ${debate?.records?.length ?? 0}\nParticipantes: ${workspace.providerIds.length}`;
  }
  return debate?.synthesis || (session ? `Última rodada registrada com ${Object.keys(session.responses ?? {}).length} resposta(s).` : '');
}

function exportResult(workspace) {
  const content = resultText(workspace, runtime.resultTab);
  if (!content) {
    toast('Ainda não há resultado para exportar.', 'info');
    return;
  }
  const stamp = new Date().toISOString().slice(0, 10);
  downloadFile(`ai-compare-resultado-${stamp}.md`, `# Resultado Consolidado\n\n${content}\n`, 'text/markdown;charset=utf-8');
  toast('Resultado exportado.');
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
            o token de acesso e a chave de pelo menos um provedor nas variáveis de ambiente da Vercel e faz um novo deploy.</span></div>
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
              placeholder="cole o token de acesso" value="${runtime.token}" />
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
        : 'Token recusado ou servidor sem provedores. Confira o token de acesso e as chaves.';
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
      }))
    : mode === 'all'
      ? data.getAll('all-team').map((id) => ({ id: String(id), role: ROLES[0] }))
      : (() => {
          const ids = data.getAll('auto-team').map(String);
          const roles = data.getAll('auto-role').map(String);
          return ids.map((id, index) => ({ id, role: roles[index] || ROLES[0] }));
        })();
  const seen = new Set();
  const members = entries.filter((entry) => entry.id && !seen.has(entry.id) && seen.add(entry.id));
  if (members.length < 2) {
    toast('Selecione ao menos duas IAs.', 'error');
    return;
  }
  if (members.length > 64) {
    toast('Máximo de 64 participantes.', 'error');
    return;
  }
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
      title: 'Descobrir abas abertas',
      hint: IS_EXTENSION ? 'extensão instalada' : 'disponível na extensão',
      icon: 'search',
      run: () => void discoverOpenTabs(),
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
