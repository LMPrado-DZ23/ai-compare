/**
 * Catálogo personalizado (Fase 3): serialização, validação e mesclagem.
 *
 * O arquivo exportado é DADO: só nome/URL/metadados visuais. Nada de código,
 * cookies ou seletores executáveis. URL precisa ser HTTPS; duplicata é ignorada.
 */
export const CATALOG_VERSION = 1;
export const CATALOG_LIMIT = 5000;

function fail(message) {
  throw new Error(message);
}

/** URL canônica para comparar duplicatas (https, sem query/hash, sem barra final). */
export function normalizeCatalogUrl(raw) {
  if (typeof raw !== 'string') return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' || !url.hostname) return null;
    const path = url.pathname.replace(/\/+$/, '');
    return `${url.origin.toLowerCase()}${path}`;
  } catch {
    return null;
  }
}

function pickProvider(raw) {
  if (!raw || typeof raw !== 'object') fail('Provedor inválido.');
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || name.length > 65) fail('Provedor sem nome válido.');
  const url = normalizeCatalogUrl(raw.url);
  if (!url) fail(`URL inválida em "${name}" (use HTTPS).`);
  return {
    name,
    url,
    company: typeof raw.company === 'string' && raw.company.trim() ? raw.company.trim().slice(0, 80) : 'Personalizado',
    color: /^#[0-9a-f]{6}$/i.test(raw.color ?? '') ? raw.color : '#5e7469',
    initial: (typeof raw.initial === 'string' && raw.initial.trim() ? raw.initial.trim()[0] : name[0]).toUpperCase(),
    category: 'custom',
  };
}

/** Gera o JSON exportável do catálogo personalizado. */
export function serializeCustomProviders(providers, { now = Date.now() } = {}) {
  const list = providers.map((provider) => pickProvider(provider));
  return {
    version: CATALOG_VERSION,
    exportedAt: new Date(now).toISOString(),
    count: list.length,
    providers: list,
  };
}

/** Valida um catálogo importado (string JSON ou objeto) e remove duplicatas. */
export function parseCatalog(raw) {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      fail('JSON inválido.');
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Catálogo inválido.');
  if (value.version !== CATALOG_VERSION) fail('Versão de catálogo não suportada.');
  if (!Array.isArray(value.providers)) fail('Lista de provedores ausente.');
  if (value.providers.length > CATALOG_LIMIT) fail('Catálogo acima do limite de armazenamento.');
  const seen = new Set();
  const providers = [];
  for (const entry of value.providers) {
    const provider = pickProvider(entry);
    const key = normalizeCatalogUrl(provider.url);
    if (seen.has(key)) continue;
    seen.add(key);
    providers.push(provider);
  }
  return { version: CATALOG_VERSION, providers };
}

/** Mescla sem duplicar por URL; devolve contagem de adicionados e ignorados. */
export function mergeCatalog(current, incoming, { now = Date.now() } = {}) {
  const existing = new Set(current.map((provider) => normalizeCatalogUrl(provider.url)).filter(Boolean));
  const providers = [...current];
  let added = 0;
  let skipped = 0;
  for (const provider of incoming) {
    const key = normalizeCatalogUrl(provider.url);
    if (!key || existing.has(key)) {
      skipped += 1;
      continue;
    }
    existing.add(key);
    providers.push({
      ...provider,
      id: `custom-${now.toString(36)}-${added}`.slice(0, 40),
      url: key,
    });
    added += 1;
  }
  return { providers, added, skipped };
}
