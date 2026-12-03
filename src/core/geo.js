/**
 * GEO analytics: como as IAs falam de uma marca.
 *
 * Funcoes puras, sem chrome API e sem DOM: da para rodar em Node, testar e
 * recalcular sobre historico salvo.
 *
 * Metricas:
 *  - mencao (com limite de palavra para evitar "reliable" dentro de "unreliable")
 *  - posicao (offset do primeiro mencionamento)
 *  - sentimento heuristico no entorno da mencao
 *  - citacoes por dominio
 *  - taxa de mencao com intervalo de Wilson (faixa, nunca ponto solto)
 */

const NEGATIVE = [
  'nao recomendo', 'não recomendo', 'nao recomendado', 'evite', 'ruim', 'pessimo', 'péssimo',
  'terrivel', 'terrível', 'golpe', 'fraqueza', 'not recommended', 'avoid', 'poor', 'terrible',
  'worst', 'scam', 'unreliable'
];
const POSITIVE = [
  'recomendo', 'recomendado', 'excelente', 'lider', 'líder', 'melhor', 'confiavel', 'confiável',
  'solido', 'sólido', 'popular', 'robusto', 'recommended', 'excellent', 'best', 'leading',
  'reliable', 'powerful'
];
const CONDITIONAL = [
  'depende', 'se voce', 'se você', 'caso voce', 'caso você', 'para quem', 'ideal para',
  'if you', 'depending on', 'better for', 'only if'
];

/** @param {unknown} value */
export function normalizeText(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').trim();
}

const NEGATION = /(?:^|[^a-z0-9])(nao|não|nunca|jamais|not|never|no|sem)\s+[\wà-ú]*\s*$/i;

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isAscii(value) {
  return /^[\x20-\x7e]+$/.test(String(value));
}

/**
 * Acha uma frase com limite de palavra. Para termos positivos, ignora
 * ocorrencias negadas ("nao recomendo" nao e elogio).
 * @param {string} textLower
 * @param {string} phrase
 * @param {boolean} skipNegated
 */
function findPhrase(textLower, phrase, skipNegated) {
  const needle = String(phrase || '').trim().toLowerCase();
  if (!needle) return null;
  if (!isAscii(needle)) {
    if (!textLower.includes(needle)) return null;
    return { index: textLower.indexOf(needle) };
  }
  const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(needle)}(?=$|[^a-z0-9])`, 'gi');
  let match = pattern.exec(textLower);
  while (match) {
    const index = match.index + String(match[1] || '').length;
    if (!skipNegated || !NEGATION.test(textLower.slice(Math.max(0, index - 18), index))) {
      return { index };
    }
    if (pattern.lastIndex === match.index) pattern.lastIndex += 1;
    match = pattern.exec(textLower);
  }
  return null;
}

/**
 * Todas as ocorrencias de `term` como palavra (ASCII) ou substring (CJK).
 * @param {string} answer
 * @param {string} term
 */
export function findMentions(answer, term) {
  const text = normalizeText(answer);
  const needle = String(term || '').trim();
  if (!text || !needle) return [];

  const pattern = isAscii(needle)
    ? new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(needle)}(?=$|[^A-Za-z0-9])`, 'gi')
    : new RegExp(escapeRegExp(needle), 'g');

  const found = [];
  let match = pattern.exec(text);
  while (match) {
    const offset = isAscii(needle) ? String(match[1] || '').length : 0;
    found.push(match.index + offset);
    if (pattern.lastIndex === match.index) pattern.lastIndex += 1;
    match = pattern.exec(text);
  }
  return found;
}

/**
 * @param {Array<{name: string, aliases?: string[]}>} brands
 */
export function buildBrandCatalog(brands = []) {
  return (Array.isArray(brands) ? brands : [])
    .filter((brand) => brand && String(brand.name || '').trim())
    .map((brand) => ({
      name: String(brand.name).trim(),
      aliases: (Array.isArray(brand.aliases) ? brand.aliases : []).map((a) => String(a).trim()).filter(Boolean)
    }));
}

function windowAround(text, index, radius = 240) {
  return text.slice(Math.max(0, index - radius), Math.min(text.length, index + radius));
}

/**
 * @param {string} context
 */
export function classifySentiment(context) {
  const text = normalizeText(context).toLowerCase();
  const hitNegative = NEGATIVE.some((phrase) => findPhrase(text, phrase, false));
  const hitPositive = POSITIVE.some((phrase) => findPhrase(text, phrase, true));
  const hitConditional = CONDITIONAL.some((phrase) => findPhrase(text, phrase, false));

  if (hitNegative && hitPositive) return 'conditional';
  if (hitNegative) return 'negative';
  if (hitConditional) return 'conditional';
  if (hitPositive) return 'positive';
  return 'neutral';
}

/**
 * @param {string} answer
 * @param {{name: string, aliases?: string[]}} brand
 */
export function analyzeBrand(answer, brand) {
  const text = normalizeText(answer);
  const terms = [brand.name, ...(brand.aliases || [])];
  const positions = terms.flatMap((term) => findMentions(text, term)).sort((a, b) => a - b);

  if (positions.length === 0) {
    return { brand: brand.name, mentioned: false, position: null, mentionCount: 0, sentiment: 'neutral', context: '' };
  }

  const first = positions[0];
  const context = windowAround(text, first).trim().slice(0, 300);
  return {
    brand: brand.name,
    mentioned: true,
    position: first,
    mentionCount: positions.length,
    sentiment: classifySentiment(context),
    context
  };
}

/**
 * @param {string} answer
 * @param {Array<{name: string, aliases?: string[]}>} brands
 */
export function analyzeBrands(answer, brands = []) {
  return buildBrandCatalog(brands).map((brand) => analyzeBrand(answer, brand));
}

/** @param {string} rawUrl */
export function normalizeDomain(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
  if (!hasScheme && !/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/|$)/i.test(raw)) return '';
  try {
    return new URL(hasScheme ? raw : `https://${raw}`).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

/**
 * @param {Array<{url?: string, domain?: string, title?: string}>} citations
 */
export function extractCitations(citations = []) {
  const seen = new Set();
  const out = [];
  for (const citation of Array.isArray(citations) ? citations : []) {
    const domain = normalizeDomain(citation?.domain || citation?.url);
    if (!domain || seen.has(domain)) continue;
    seen.add(domain);
    out.push({ domain, url: String(citation?.url || ''), title: String(citation?.title || '') });
  }
  return out;
}

/** @param {Array<{url?: string, domain?: string}>} citations */
export function summarizeCitationDomains(citations = []) {
  const counts = new Map();
  for (const citation of Array.isArray(citations) ? citations : []) {
    const domain = normalizeDomain(citation?.domain || citation?.url);
    if (!domain) continue;
    counts.set(domain, (counts.get(domain) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));
}

/**
 * Intervalo de Wilson para proporcao. Reportar faixa evita "100% de 5".
 * @param {number} successes
 * @param {number} total
 * @param {number} [z]
 * @returns {[number, number]}
 */
export function wilsonInterval(successes, total, z = 1.96) {
  const n = Number(total) || 0;
  if (n <= 0) return [0, 0];
  const p = Math.min(1, Math.max(0, (Number(successes) || 0) / n));
  const denominator = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denominator;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denominator;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}

/**
 * Agrega uma rodada: quantas plataformas mencionaram a marca e com que faixa.
 * @param {Array<{brandMentions: Array<{brand: string, mentioned: boolean}>}>} analyses
 * @param {string} brandName
 */
export function aggregateMentionRate(analyses = [], brandName = '') {
  const total = Array.isArray(analyses) ? analyses.length : 0;
  if (!total || !brandName) {
    return { brand: brandName, total: 0, mentioned: 0, rate: 0, ci: [0, 0], bySentiment: {} };
  }
  const rows = analyses.map((analysis) => (analysis.brandMentions || []).find((item) => item.brand === brandName)).filter(Boolean);
  const mentioned = rows.filter((row) => row.mentioned).length;
  const bySentiment = rows.reduce((acc, row) => {
    if (!row.mentioned) return acc;
    acc[row.sentiment] = (acc[row.sentiment] || 0) + 1;
    return acc;
  }, {});
  return {
    brand: brandName,
    total,
    mentioned,
    rate: mentioned / total,
    ci: wilsonInterval(mentioned, total),
    bySentiment
  };
}

/**
 * Analise completa de uma rodada.
 * @param {{panels: Array<{name: string, text: string, status?: string}>}} run
 * @param {{brand: string, aliases?: string[], competitors?: string[]}} config
 */
export function analyzeRun(run, config) {
  const brand = { name: String(config.brand || '').trim(), aliases: config.aliases || [] };
  const competitors = (config.competitors || []).map((name) => ({ name: String(name).trim() })).filter((c) => c.name);
  const panels = (run?.panels || []).filter((panel) => panel.status === 'done' && panel.text);

  const analyses = panels.map((panel) => ({
    panel: panel.name,
    brandMentions: analyzeBrands(panel.text, [brand, ...competitors])
  }));

  const brandOnly = analyses.map((item) => ({
    brandMentions: item.brandMentions.filter((entry) => entry.brand === brand.name)
  }));

  return {
    brand: brand.name,
    panels: analyses,
    aggregate: aggregateMentionRate(brandOnly, brand.name),
    competitors: competitors.map((competitor) => ({
      name: competitor.name,
      ...aggregateMentionRate(analyses.map((item) => ({
        brandMentions: item.brandMentions.filter((entry) => entry.brand === competitor.name)
      })), competitor.name)
    }))
  };
}
