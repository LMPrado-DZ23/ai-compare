/**
 * Gera os arquivos de plataforma (`_headers` e `_redirects`) a partir de
 * `vercel.json` — uma única fonte de verdade para cabeçalhos de segurança.
 *
 * Os dois arquivos são entendidos por Netlify e Cloudflare Pages (mesma
 * sintaxe), então o mesmo `dist/` funciona nos três provedores.
 */

/** Converte o padrão da Vercel para o padrão aceito por `_headers`. */
function toPlatformPath(source) {
  if (source === '/(.*)' || source === '/*') return '/*';
  if (source.includes('(') && source.includes('|')) {
    const inner = source.slice(source.indexOf('(') + 1, source.lastIndexOf(')'));
    return inner.split('|').map((part) => `/${part.replace(/^\//, '')}`);
  }
  if (source.endsWith('/(.*)')) return `${source.slice(0, -4)}*`;
  return source;
}

/**
 * @param {{headers?: {source: string, headers: {key: string, value: string}[]}[]}} vercel
 * @returns {string}
 */
export function headersFile(vercel = {}) {
  const blocks = [];
  for (const rule of vercel.headers ?? []) {
    const entries = rule.headers ?? [];
    if (!entries.length) continue;
    for (const path of [toPlatformPath(rule.source)].flat()) {
      blocks.push([path, ...entries.map((header) => `${header.key}: ${header.value}`)].join('\n'));
    }
  }
  return `${blocks.join('\n\n')}\n`;
}

/** Fallback de SPA: rotas sem extensão caem no index. */
export const REDIRECTS_FILE = '/* /index.html 200\n';

/** Verifica se o CSP gerado é o mesmo declarado na Vercel. */
export function cspFromHeaders(vercel) {
  const rule = (vercel.headers ?? []).find((item) => item.source === '/(.*)');
  return rule?.headers?.find((header) => header.key === 'Content-Security-Policy')?.value ?? '';
}
