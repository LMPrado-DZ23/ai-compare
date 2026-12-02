/**
 * Normalização, validação e migração de dados.
 *
 * Todo dado vindo do localStorage ou de um arquivo importado passa por aqui
 * antes de entrar no estado. A função é pura e determinística (ids novos podem
 * ser gerados, mas nada depende de relógio global fora dos valores padrão).
 */

export const SCHEMA_VERSION = 2;
export const STORAGE_KEY = 'dz23.ai-compare.v2';
export const LEGACY_STORAGE_KEYS = ['dz23-ai-hub-v1'];

export const LIMITS = Object.freeze({
  workspaces: 50,
  // Limite de participantes por workspace (motor/UI). O recorte de 9 é visual.
  panels: 24,
  sessionsPerWorkspace: 500,
  responsesPerSession: 24,
  // Guarda de armazenamento, não limite de produto: o catálogo não tem teto fixo.
  customProviders: 5000,
  library: 200,
  prompt: 20000,
  response: 30000,
  draft: 20000,
  name: 75,
  description: 180,
  title: 80,
  group: 40,
  url: 2048,
});

export const THEMES = ['dark', 'light', 'system'];
export const LOCALES = ['pt-BR', 'en', 'es'];
export const VIEWS = ['workspace', 'compare', 'consensus', 'history', 'directory', 'library', 'settings'];

const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,63}$/;

export function newId(prefix = 'id') {
  const random =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 20)
      : Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  return `${prefix}-${random}`;
}

export function text(value, max = LIMITS.prompt) {
  if (typeof value !== 'string') return '';
  const clean = value.replace(/\u0000/g, '').replace(/\r\n?/g, '\n');
  return clean.length > max ? clean.slice(0, max) : clean;
}

export function oneLine(value, max = LIMITS.name) {
  return text(value, max).replace(/\s+/g, ' ').trim();
}

export function timestamp(value, fallback = 0) {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 && n < 4_102_444_800_000 ? Math.floor(n) : fallback;
}

export function boolean(value, fallback = false) {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Aceita apenas HTTPS público, sem credenciais na URL e sem host local.
 * Usado em links de provedores personalizados.
 */
export function safeHttpsUrl(value) {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw || raw.length > LIMITS.url) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== '443') return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes('.')) return null;
  if (host === 'localhost' || host.endsWith('.localhost')) return null;
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.test')) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  if (host.startsWith('[')) return null;
  return url;
}

export function defaultWorkspace(overrides = {}) {
  return {
    id: overrides.id ?? 'ws-default',
    name: overrides.name ?? 'Meu workspace',
    description: overrides.description ?? 'Seu espaço principal de comparação',
    createdAt: overrides.createdAt ?? 0,
    updatedAt: overrides.updatedAt ?? 0,
    providerIds: overrides.providerIds ?? ['chatgpt', 'claude', 'gemini', 'deepseek'],
    sessions: overrides.sessions ?? [],
    draft: overrides.draft ?? '',
  };
}

export function defaultSettings(overrides = {}) {
  return {
    theme: THEMES.includes(overrides.theme) ? overrides.theme : 'dark',
    locale: LOCALES.includes(overrides.locale) ? overrides.locale : 'pt-BR',
    reduceMotion: boolean(overrides.reduceMotion, false),
    compact: boolean(overrides.compact, false),
    useProxy: boolean(overrides.useProxy, false),
    rememberKeys: false,
  };
}

export function initialState(overrides = {}) {
  const ws = defaultWorkspace(overrides.workspace);
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: defaultSettings(overrides.settings),
    workspaces: [ws],
    customProviders: [],
    library: [],
    activeId: ws.id,
    activeView: 'workspace',
    recent: [],
    updatedAt: 0,
  };
}

/* ------------------------------------------------------------------ *
 * Normalização
 * ------------------------------------------------------------------ */

function normalizeCustomProvider(raw, usedIds) {
  if (!raw || typeof raw !== 'object') return null;
  const url = safeHttpsUrl(raw.url);
  const name = oneLine(raw.name, 65);
  if (!url || !name) return null;
  let id = typeof raw.id === 'string' && ID_RE.test(raw.id) ? raw.id : newId('custom');
  if (usedIds.has(id)) id = newId('custom');
  usedIds.add(id);
  return {
    id,
    name,
    company: 'Personalizado',
    url: url.toString(),
    color: '#5e7469',
    initial: (name[0] || '?').toUpperCase(),
    category: 'custom',
  };
}

function normalizeResponses(raw, allowedIds) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (count >= LIMITS.responsesPerSession) break;
    if (!allowedIds.has(key)) continue;
    const body = text(value, LIMITS.response).trim();
    if (!body) continue;
    out[key] = body;
    count += 1;
  }
  return out;
}

function normalizeSession(raw, allowedIds) {
  if (!raw || typeof raw !== 'object') return null;
  const prompt = text(raw.prompt, LIMITS.prompt);
  const responses = normalizeResponses(raw.responses, allowedIds);
  const hasContent = prompt.trim() || Object.keys(responses).length;
  if (!hasContent) return null;
  return {
    id: typeof raw.id === 'string' && ID_RE.test(raw.id) ? raw.id : newId('session'),
    createdAt: timestamp(raw.createdAt, Date.now()),
    prompt,
    responses,
  };
}

function normalizeWorkspace(raw, allowedIds, usedIds) {
  if (!raw || typeof raw !== 'object') return null;
  let id = typeof raw.id === 'string' && ID_RE.test(raw.id) ? raw.id : newId('ws');
  if (usedIds.has(id)) id = newId('ws');
  usedIds.add(id);

  const providerIds = Array.isArray(raw.providerIds)
    ? [...new Set(raw.providerIds.filter((x) => typeof x === 'string' && allowedIds.has(x)))].slice(0, LIMITS.panels)
    : [];

  const sessions = Array.isArray(raw.sessions)
    ? raw.sessions
        .map((s) => normalizeSession(s, allowedIds))
        .filter(Boolean)
        .slice(-LIMITS.sessionsPerWorkspace)
    : [];

  const name = oneLine(raw.name, LIMITS.name) || 'Workspace';
  return {
    id,
    name,
    description: oneLine(raw.description, LIMITS.description),
    createdAt: timestamp(raw.createdAt, Date.now()),
    updatedAt: timestamp(raw.updatedAt, timestamp(raw.createdAt, Date.now())),
    providerIds: providerIds.length ? providerIds : [],
    sessions,
    draft: text(raw.draft, LIMITS.draft),
  };
}

function normalizeLibraryEntry(raw, usedIds) {
  if (!raw || typeof raw !== 'object') return null;
  const title = oneLine(raw.title, LIMITS.title);
  const prompt = text(raw.prompt, LIMITS.prompt);
  if (!title || !prompt.trim()) return null;
  let id = typeof raw.id === 'string' && ID_RE.test(raw.id) ? raw.id : newId('tpl');
  if (usedIds.has(id)) id = newId('tpl');
  usedIds.add(id);
  return { id, title, group: oneLine(raw.group, LIMITS.group) || 'Pessoal', prompt };
}

/**
 * Converte um estado bruto (localStorage ou arquivo) em estado válido.
 * Nunca lança para dados parcialmente inválidos: descarta o que não dá para usar.
 *
 * @param {unknown} raw
 * @param {{knownProviderIds?: Set<string>, regenerateWorkspaceIds?: boolean, now?: number}} options
 */
export function normalizeState(raw, options = {}) {
  const known = options.knownProviderIds ?? new Set();
  const now = options.now ?? Date.now();
  const warnings = [];
  const base = initialState({ settings: raw?.settings ?? {} });

  if (!raw || typeof raw !== 'object') {
    if (!raw) {
      const ws = { ...base.workspaces[0], createdAt: now, updatedAt: now };
      return { state: { ...base, workspaces: [ws] }, warnings };
    }
    warnings.push('Estado inválido; iniciando do zero.');
    return { state: { ...base, workspaces: [{ ...base.workspaces[0], createdAt: now, updatedAt: now }] }, warnings };
  }

  const customUsed = new Set();
  const customProviders = Array.isArray(raw.customProviders)
    ? raw.customProviders
        .slice(0, LIMITS.customProviders)
        .map((p) => normalizeCustomProvider(p, customUsed))
        .filter(Boolean)
    : [];
  if (Array.isArray(raw.customProviders) && raw.customProviders.length > customProviders.length) {
    warnings.push('Alguns provedores personalizados eram inválidos (URL não HTTPS pública) e foram descartados.');
  }

  const allowedIds = new Set([...known, ...customProviders.map((p) => p.id)]);
  const usedWs = new Set();
  let workspaces = Array.isArray(raw.workspaces)
    ? raw.workspaces
        .slice(0, LIMITS.workspaces)
        .map((w) => normalizeWorkspace(w, allowedIds, usedWs))
        .filter(Boolean)
    : [];

  if (!workspaces.length) {
    workspaces = [
      {
        ...defaultWorkspace(),
        id: 'ws-default',
        createdAt: now,
        updatedAt: now,
      },
    ];
    if (Array.isArray(raw.workspaces) && raw.workspaces.length > 0) {
      warnings.push('Nenhum workspace válido encontrado; um workspace padrão foi criado.');
    }
  }

  const libraryUsed = new Set();
  const library = Array.isArray(raw.library)
    ? raw.library
        .slice(0, LIMITS.library)
        .map((t) => normalizeLibraryEntry(t, libraryUsed))
        .filter(Boolean)
    : [];

  const activeId = workspaces.some((w) => w.id === raw.activeId) ? raw.activeId : workspaces[0].id;
  const activeView = VIEWS.includes(raw.activeView) ? raw.activeView : 'workspace';
  const recent = Array.isArray(raw.recent)
    ? [...new Set(raw.recent.filter((id) => typeof id === 'string' && allowedIds.has(id)))].slice(0, 20)
    : [];

  const state = {
    schemaVersion: SCHEMA_VERSION,
    settings: defaultSettings(raw.settings ?? {}),
    workspaces,
    customProviders,
    library,
    activeId,
    activeView,
    recent,
    updatedAt: timestamp(raw.updatedAt, now),
  };
  return { state, warnings };
}

/* ------------------------------------------------------------------ *
 * Migração do formato legado (dz23-ai-hub-v1)
 * ------------------------------------------------------------------ */

export function migrateLegacy(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const workspaces = Array.isArray(raw.workspaces) ? raw.workspaces : [];
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: { theme: raw.theme === 'light' ? 'light' : 'dark' },
    workspaces: workspaces.map((w) => ({
      id: w?.id,
      name: w?.name,
      description: w?.description,
      createdAt: w?.createdAt,
      providerIds: w?.providerIds,
      draft: w?.draft,
      sessions: Array.isArray(w?.sessions)
        ? w.sessions.map((s) => ({
            id: s?.id,
            createdAt: s?.createdAt,
            prompt: s?.prompt,
            responses: s?.responses,
          }))
        : [],
    })),
    customProviders: raw.customProviders,
    library: raw.library,
    activeId: raw.activeId,
    activeView: raw.activeView,
    recent: raw.recent,
  };
}

/* ------------------------------------------------------------------ *
 * Exportação e importação
 * ------------------------------------------------------------------ */

export function buildExport(state, { now = Date.now(), includeLibrary = true } = {}) {
  return {
    app: 'dz23-ai-compare',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date(now).toISOString(),
    workspaces: state.workspaces,
    customProviders: state.customProviders,
    library: includeLibrary ? state.library : [],
    settings: { theme: state.settings.theme, locale: state.settings.locale },
  };
}

/**
 * Importa um arquivo JSON. Lança `Error` com mensagem em português quando o
 * formato é irreconhecível; devolve avisos para dados parcialmente descartados.
 */
export function parseImport(text, options = {}) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Arquivo não é um JSON válido.');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('Arquivo vazio ou em formato desconhecido.');

  const isLegacy = parsed.version === 1 && Array.isArray(parsed.workspaces);
  const isCurrent = parsed.schemaVersion === SCHEMA_VERSION && Array.isArray(parsed.workspaces);
  if (!isLegacy && !isCurrent) {
    throw new Error('Backup incompatível: esperado schemaVersion 2 (ou backup v1 do DZ23 AI Hub).');
  }
  const source = isLegacy ? migrateLegacy(parsed) : parsed;
  const { state, warnings } = normalizeState(source, {
    ...options,
    regenerateWorkspaceIds: true,
  });
  if (isLegacy) warnings.unshift('Backup v1 convertido para o formato atual.');
  return { state, warnings };
}

/** Mantém compatibilidade com o nome usado na v1. */
export const sanitizeImport = parseImport;
