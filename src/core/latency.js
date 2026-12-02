/**
 * Média de latência dos registros do debate.
 *
 * Prefere `elapsedMs` (transporte Web) e cai para `latencyMs` (respostas de API);
 * ignora valores ausentes/inválidos e devolve `null` quando não há nada.
 */
export function averageLatency(records) {
  if (!Array.isArray(records)) return null;
  const values = records
    .map((record) => (Number.isFinite(record?.elapsedMs) ? record.elapsedMs : record?.latencyMs))
    .filter((value) => Number.isFinite(value) && value >= 0);
  if (!values.length) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}
