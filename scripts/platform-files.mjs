/**
 * Gera os arquivos de plataforma (`_headers` e `_redirects`) a partir de
 * `vercel.json` — uma única fonte de verdade para cabeçalhos de segurança.
 *
 * Os dois arquivos são entendidos por Netlify e Cloudflare Pages (mesma
 * sintaxe). Com `BASE_PATH` (ex.: `/ai-compare/`), os caminhos são prefixados
 * para funcionar em hospedagem em subpasta.
 */

/** Normaliza o base: sempre começa e termina com `/`; raiz vira `/`. */
export function normalizeBase(value = '/') {
  const trimmed = String(value).trim();
  if (!trimmed || trimmed === '/') return '/';
  return `/${trimmed.replace(/^\/+|\/+$/g, '')}/`;
}

/** Converte o padrão da Vercel para o padrão aceito por `_headers`. */
function toPlatformPath(source, base) {
  const prefix = (path) => (base === '/' ? path : `${base.slice(0, -1)}${path}`);
  if (source === '/(.*)' || source === '/*') return prefix('/*');
  if (source.includes('(') && source.includes('|')) {
    const inner = source.slice(source.indexOf('(') + 1, source.lastIndexOf(')'));
    return inner.split('|').map((part) => prefix(`/${part.replace(/^\//, '')}`));
  }
  if (source.endsWith('/(.*)')) return prefix(`${source.slice(0, -4)}*`);
  return prefix(source);
}

/**
 * @param {{headers?: {source: string, headers: {key: string, value: string}[]}[]}} vercel
 * @param {string} basePath
 * @returns {string}
 */
export function headersFile(vercel = {}, basePath = '/') {
  const base = normalizeBase(basePath);
  const blocks = [];
  for (const rule of vercel.headers ?? []) {
    const entries = rule.headers ?? [];
    if (!entries.length) continue;
    for (const path of [toPlatformPath(rule.source, base)].flat()) {
      blocks.push([path, ...entries.map((header) => `${header.key}: ${header.value}`)].join('\n'));
    }
  }
  return `${blocks.join('\n\n')}\n`;
}

/** Fallback de SPA: rotas sem extensão caem no index. */
export function redirectsFile(basePath = '/') {
  const base = normalizeBase(basePath);
  return `${base}* ${base}index.html 200\n`;
}

/** Mantém compatibilidade com o uso na raiz. */
export const REDIRECTS_FILE = redirectsFile('/');

/** Verifica se o CSP gerado é o mesmo declarado na Vercel. */
export function cspFromHeaders(vercel) {
  const rule = (vercel.headers ?? []).find((item) => item.source === '/(.*)');
  return rule?.headers?.find((header) => header.key === 'Content-Security-Policy')?.value ?? '';
}
