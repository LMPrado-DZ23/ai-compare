/** Configuração de provedores compartilhada pelos builds web e extensão. */
import { PROVIDER_METADATA } from '../src/data/providers.js';

export function buildProviderConfig(version) {
  return {
    version,
    generatedAt: new Date().toISOString(),
    providers: PROVIDER_METADATA.map(
      ({
        id,
        name,
        company,
        url,
        initial,
        category,
        supportIframe,
        supportUrlQuery,
        urlTemplate,
        adapter,
        blockedReason,
        enabled,
        hidden,
      }) => ({
        id,
        name,
        company,
        url,
        initial,
        category,
        supportIframe,
        supportUrlQuery,
        urlTemplate,
        adapter,
        blockedReason,
        enabled,
        hidden,
      }),
    ),
  };
}
