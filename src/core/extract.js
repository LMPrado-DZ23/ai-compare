/**
 * Limpeza e escolha da resposta capturada.
 *
 * O content script devolve o texto bruto do container que ele achou. Aqui
 * ficam as funcoes puras que decidem se aquilo e uma resposta de verdade:
 * normalizam espaco, removem ruido de UI e comparam capturas sucessivas para
 * saber quando a geracao parou.
 */

/** Linhas que sao cromo de interface, nao resposta. */
const UI_NOISE_LINES = [
  /^(copy|copy response|copiar|regenerate|regenerar|share|compartilhar)$/i,
  /^(good response|bad response|thumbs up|thumbs down)$/i,
  /^(stop generating|parar de gerar|thinking|pensando)[.…]*$/i,
  /^(chatgpt can make mistakes|o chatgpt pode cometer erros).*$/i,
  /^(you said|voce disse|chatgpt said|chatgpt disse)[:.]?$/i,
  /^(edit|editar|read aloud|ler em voz alta|more|mais)$/i,
  /^\d+\s*\/\s*\d+$/,
  /^[•·*-]?$/
];

/** @param {unknown} value */
export function normalizeText(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** @param {string} text */
export function stripUiNoise(text) {
  const lines = normalizeText(text).split('\n');
  const kept = lines.filter((line) => {
    const trimmed = line.trim();
    if (!trimmed) return true;
    return !UI_NOISE_LINES.some((pattern) => pattern.test(trimmed));
  });
  return normalizeText(kept.join('\n'));
}

/**
 * Uma captura pequena demais costuma ser "pensando", placeholder ou erro de
 * login. Nao e resposta util.
 * @param {string} text
 */
export function isUsefulAnswer(text) {
  const cleaned = stripUiNoise(text);
  if (cleaned.length < 24) return false;
  if (/^(loading|carregando|just a moment|checking your browser)/i.test(cleaned)) return false;
  return true;
}

/**
 * Pontua a qualidade para desempatar candidatos: texto longo, com paragrafos
 * e pontuacao vence um fragmento curto.
 * @param {string} text
 */
export function scoreAnswer(text) {
  const cleaned = stripUiNoise(text);
  if (!cleaned) return 0;
  const words = cleaned.split(/\s+/).filter(Boolean).length;
  const paragraphs = cleaned.split(/\n{2,}/).length;
  const punctuation = (cleaned.match(/[.!?;:]/g) || []).length;
  return cleaned.length + words * 2 + paragraphs * 20 + punctuation * 4;
}

/**
 * Escolhe a melhor captura entre varias (por exemplo, todos os containers de
 * resposta visiveis). Prefere a maior/pontuada e ignora duplicatas.
 * @param {string[]} candidates
 */
export function pickBestAnswer(candidates) {
  const seen = new Set();
  let best = '';
  let bestScore = 0;
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const cleaned = stripUiNoise(candidate);
    if (!isUsefulAnswer(cleaned)) continue;
    const key = cleaned.slice(0, 200);
    if (seen.has(key)) continue;
    seen.add(key);
    const score = scoreAnswer(cleaned);
    if (score > bestScore) {
      best = cleaned;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Duas capturas consecutivas "iguais o bastante" significam geracao parada.
 * @param {string} previous
 * @param {string} next
 * @param {number} [tolerance] fracao de diferenca aceita (0.02 = 2%)
 */
export function isStable(previous, next, tolerance = 0.02) {
  const a = normalizeText(previous);
  const b = normalizeText(next);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length === 0) return false;
  const delta = Math.abs(a.length - b.length) / Math.max(a.length, b.length);
  if (delta > 0.25) return false;
  return similarity(a, b) >= 1 - tolerance;
}

/**
 * Similaridade simples por tokens (Jaccard sobre bigramas de caracteres).
 * @param {string} a
 * @param {string} b
 */
export function similarity(a, b) {
  const grams = (value) => {
    const map = new Map();
    for (let i = 0; i < value.length - 1; i += 1) {
      const gram = value.slice(i, i + 2);
      map.set(gram, (map.get(gram) || 0) + 1);
    }
    return map;
  };
  const left = grams(normalizeText(a));
  const right = grams(normalizeText(b));
  if (left.size === 0 && right.size === 0) return 1;
  let intersection = 0;
  for (const [gram, count] of left) {
    const other = right.get(gram) || 0;
    intersection += Math.min(count, other);
  }
  const union = left.size + right.size - intersection;
  return union === 0 ? 1 : intersection / union;
}

/**
 * Corta o texto para caber no prompt de analise sem perder o comeco das
 * respostas. Cada painel recebe o mesmo teto.
 * @param {string} text
 * @param {number} [maxChars]
 */
export function truncateForPrompt(text, maxChars = 6000) {
  const cleaned = normalizeText(text);
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars)}\n[…truncado em ${maxChars} caracteres]`;
}

/**
 * Monta o bloco de contexto enviado ao modelo de analise.
 * @param {Array<{name: string, text: string, status?: string, error?: string}>} panels
 * @param {{maxPerPanel?: number}} [options]
 */
export function buildAnalysisInput(panels, options = {}) {
  const maxPerPanel = options.maxPerPanel || 6000;
  const blocks = (Array.isArray(panels) ? panels : []).map((panel, index) => {
    const header = `### [${index + 1}] ${panel.name}`;
    if (panel.status !== 'done' || !panel.text) {
      return `${header}\n(sem resposta: ${panel.error || panel.status || 'unknown'})`;
    }
    return `${header}\n${truncateForPrompt(panel.text, maxPerPanel)}`;
  });
  return blocks.join('\n\n');
}
