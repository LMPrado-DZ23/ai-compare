/**
 * Classificação de autenticação por provedor (Fase 13).
 *
 * Valores conservadores: `unknown` até existir teste em perfil limpo. Não
 * inferir "sem login" só porque a página abriu.
 */
export const AUTH_MODES = Object.freeze({
  NO_LOGIN_REQUIRED: 'no-login',
  GUEST_MODE_LIMITED: 'guest',
  LOGIN_REQUIRED: 'login',
  LOCAL_NO_LOGIN: 'local',
  UNKNOWN: 'unknown',
});

export const AUTH_LABELS = Object.freeze({
  'no-login': 'Sem login',
  guest: 'Convidado (limitado)',
  login: 'Exige login',
  local: 'Local (sem login)',
  unknown: 'Não testado',
});

/** Só entra aqui o que foi observado em teste limpo, com data registrada. */
export const PROVIDER_AUTH = Object.freeze({
  duckai: 'guest',
  deepai: 'guest',
  ollama: 'local',
});

/** Gratuidade declarada (não é teste de envio). */
export const FREE_TIER = Object.freeze(new Set(['duckai', 'deepai', 'lumo', 'braveleo', 'ecogpt', 'ollama']));

export function isFreeTier(providerId) {
  return FREE_TIER.has(providerId);
}

export function authFor(providerId) {
  return PROVIDER_AUTH[providerId] ?? AUTH_MODES.UNKNOWN;
}

export function authLabel(providerId) {
  return AUTH_LABELS[authFor(providerId)] ?? AUTH_LABELS.unknown;
}

export function isNoLogin(providerId) {
  const mode = authFor(providerId);
  return mode === 'no-login' || mode === 'guest' || mode === 'local';
}

/** Filtros do diretório. `connected` é preenchido pela UI com o workspace atual. */
export function filterProviders(providers, filter, { connected = [] } = {}) {
  const list = Array.isArray(providers) ? providers : [];
  const connectedSet = new Set(connected);
  switch (filter) {
    case 'no-login':
      return list.filter((p) => isNoLogin(p.id));
    case 'free':
      return list.filter((p) => isFreeTier(p.id));
    case 'connected':
      return list.filter((p) => connectedSet.has(p.id));
    case 'api':
      return list.filter((p) => p.category === 'code');
    case 'local':
      return list.filter((p) => authFor(p.id) === 'local');
    default:
      return list;
  }
}
