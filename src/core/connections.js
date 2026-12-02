/**
 * Estados das conexões Web (P0).
 *
 * Regras de honestidade:
 * - iframe carregado NÃO é sessão autenticada;
 * - sessão autenticada NÃO é integração automática funcional;
 * - provider só entra no orquestrador quando o estado é `connected` (campo de
 *   mensagem real presente na aba) ou `available` (sem login exigido).
 *
 * Este módulo é puro: classificação, transições e seleção de participantes.
 */

/** @typedef {'connected'|'available'|'login'|'expired'|'checking'|'api'|'limit'|'unavailable'|'panel_incompatible'|'untested'} ConnectionState */

export const CONNECTION_STATES = {
  connected: { label: 'Conectado', tone: 'ok', operational: true },
  available: { label: 'Disponível sem login', tone: 'ok', operational: true },
  login: { label: 'Precisa de login', tone: 'warn', operational: false },
  expired: { label: 'Sessão expirada', tone: 'warn', operational: false },
  checking: { label: 'Verificando', tone: 'info', operational: false },
  api: { label: 'API configurada', tone: 'ok', operational: true },
  limit: { label: 'Limite atingido', tone: 'error', operational: false },
  unavailable: { label: 'Indisponível', tone: 'error', operational: false },
  panel_incompatible: { label: 'Incompatível com painel', tone: 'neutral', operational: false },
  untested: { label: 'Não testado', tone: 'neutral', operational: false },
};

/**
 * @typedef {object} ProbeResult
 * @property {boolean} ok
 * @property {boolean} [hasInput]
 * @property {boolean} [needsLogin]
 * @property {boolean} [limit]
 * @property {string} [reason]
 */

/**
 * Classifica o resultado de uma sonda real de aba.
 * `previous` permite distinguir sessão expirada de "nunca conectado".
 * @param {ProbeResult | null} probe
 * @param {object} provider
 * @param {ConnectionState | undefined} previous
 * @returns {{ state: ConnectionState, detail: string }}
 */
export function classifyProbe(probe, provider, previous) {
  if (!probe || probe.ok !== true) {
    const reason = String(probe?.reason ?? 'sem resposta da aba');
    if (/não registrada|registrada/i.test(reason)) return { state: 'untested', detail: 'aba não registrada' };
    if (/login/i.test(reason)) return { state: previous === 'connected' ? 'expired' : 'login', detail: reason };
    return { state: 'unavailable', detail: reason.slice(0, 120) };
  }
  if (probe.limit) return { state: 'limit', detail: 'limite de uso ou captcha' };
  if (probe.needsLogin) return { state: previous === 'connected' ? 'expired' : 'login', detail: 'a página pede login' };
  if (probe.hasInput) return { state: 'connected', detail: 'campo de mensagem disponível' };
  if (provider?.supportIframe === false) return { state: 'panel_incompatible', detail: 'painel incorporado não suportado; use aba' };
  return { state: 'login', detail: 'campo de mensagem ausente' };
}

/**
 * Registro imutável de uma conexão após uma verificação.
 * @param {{ state: ConnectionState, detail: string }} classified
 * @param {number} now
 * @param {string} [source]
 */
export function connectionRecord(classified, now, source = 'probe') {
  return {
    state: classified.state,
    detail: classified.detail,
    checkedAt: now,
    source,
  };
}

/** Providers que o orquestrador pode convocar agora. */
export function operationalIds(connections) {
  return Object.entries(connections ?? {})
    .filter(([, entry]) => CONNECTION_STATES[entry?.state]?.operational)
    .map(([id]) => id);
}

/** Resumo legível para a UI e para o relatório. */
export function connectionsSummary(connections) {
  const counts = {};
  for (const entry of Object.values(connections ?? {})) {
    const state = entry?.state ?? 'untested';
    counts[state] = (counts[state] ?? 0) + 1;
  }
  const operational = operationalIds(connections).length;
  return { counts, operational };
}

/** Motivo curto para exibir ao lado do provedor. */
export function connectionLabel(entry) {
  const state = entry?.state ?? 'untested';
  return CONNECTION_STATES[state]?.label ?? CONNECTION_STATES.untested.label;
}
