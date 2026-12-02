/**
 * Resolve o caminho base da aplicação.
 *
 * Em produção na raiz (`/`) o base é vazio. Em GitHub Pages de projeto
 * (`/ai-compare/`) o base vem da tag `<base href>` injetada no build, então
 * links e rotas continuam funcionando sem reescrever cada template.
 */

function detectBase() {
  if (typeof document === 'undefined' || !document.baseURI) return '';
  try {
    const path = new URL(document.baseURI).pathname.replace(/\/+$/, '');
    return path === '/' ? '' : path;
  } catch {
    return '';
  }
}

export const BASE = detectBase();

/** Caminho absoluto respeitando o base (ex.: `/ai-compare/compare`). */
export function navHref(view = '') {
  const clean = String(view).replace(/^\/+|\/+$/g, '');
  return clean ? `${BASE}/${clean}` : `${BASE}/`;
}
