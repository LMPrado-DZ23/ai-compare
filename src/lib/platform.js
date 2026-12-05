/**
 * Plataforma de execução: site (Vercel) ou extensão (chrome-extension://).
 *
 * Na extensão os painéis viram iframes embutidos e a navegação usa hash
 * (`#/workspace`) para sobreviver a recarregamentos dentro do pacote.
 */
export const IS_EXTENSION =
  typeof location !== 'undefined' && location.protocol === 'chrome-extension:';

export const IS_WEB = !IS_EXTENSION;

/** Origem da página da extensão, usada no handshake com o content script. */
export const EXTENSION_ORIGIN = IS_EXTENSION ? location.origin : '';

/** URL única do Intelligence Center; a antiga tela compare foi descontinuada. */
export function comparePageUrl({ query = '', sites = [], columns = 2 } = {}) {
  void query;
  void sites;
  void columns;
  return 'app.html#/workspace';
}

/** Origem https do provedor, usada como targetOrigin explícito. */
export function providerOrigin(provider) {
  try {
    return new URL(provider.url).origin;
  } catch {
    return '';
  }
}

/** URL do iframe, aplicando `{query}` quando o provedor aceita pergunta na URL. */
export function iframeUrl(provider, query = '') {
  if (provider.supportUrlQuery && provider.urlTemplate && query) {
    return provider.urlTemplate.replace('{query}', encodeURIComponent(query));
  }
  return provider.url;
}
