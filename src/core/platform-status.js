import { PROVIDERS } from './catalog.js';
import { PLATFORM_AUDIT } from '../data/platform-audit.js';

/**
 * Junta a ficha técnica do catálogo com o resultado dos testes reais.
 * Campos sem medição ficam explicitamente "não testado".
 */
export function platformRows() {
  return PROVIDERS.map((provider) => {
    const audit = PLATFORM_AUDIT[provider.id] || {};
    const dates = [audit.iframeCheckedAt, audit.siteCheckedAt, audit.runCheckedAt].filter(Boolean).sort();
    const iframe =
      audit.iframe === 'ok'
        ? 'funciona'
        : audit.iframe === 'bloqueado'
          ? 'bloqueado pelo site'
          : audit.iframe === 'vazio'
            ? 'carrega vazio'
            : 'não testado';

    const connection = audit.run === 'respondeu' ? 'responde e captura' : audit.iframe === 'ok' ? 'carrega, sem prova de resposta' : 'não testado';
    const auth = audit.siteStatus === 'login-required' ? 'exige login' : audit.siteStatus === 'challenge' ? 'captcha/desafio' : 'não verificado';

    return {
      id: provider.id,
      name: provider.name,
      vendor: provider.vendor,
      url: provider.url,
      category: provider.category,
      modalities: provider.modalities,
      models: provider.models,
      connection,
      auth,
      iframe,
      tab: 'sim',
      api: provider.api,
      adapter: provider.adapter,
      sendMethod: provider.sendMethod,
      captureMethod: provider.captureMethod,
      fallbacks: provider.fallbacks,
      lastTest: dates[dates.length - 1] || '',
      failure: audit.failure || (audit.siteStatus === 'login-required' ? 'login necessário' : '')
    };
  });
}

export function auditSummary() {
  const rows = platformRows();
  return {
    total: rows.length,
    measured: rows.filter((row) => row.lastTest).length,
    answering: rows.filter((row) => row.connection === 'responde e captura').length,
    never: rows.filter((row) => !row.lastTest).length
  };
}
