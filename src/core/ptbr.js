/**
 * Texto em português do Brasil: concordância e plural.
 *
 * Evita o padrão "1 plataforma(s)" — que é feio e não é português nativo.
 */

/** @param {number} count @param {string} singular @param {string} plural */
export function plural(count, singular, plural) {
  const value = Number(count) || 0;
  return `${value} ${value === 1 ? singular : plural}`;
}

/** @param {number} count */
export function agendadas(count) {
  const value = Number(count) || 0;
  return `${value} ${value === 1 ? 'agendada' : 'agendadas'}`;
}

/** @param {number} count */
export function execucoesExportadas(count) {
  const value = Number(count) || 0;
  return `${value} ${value === 1 ? 'execução exportada' : 'execuções exportadas'}`;
}

/** @param {number} count */
export function respostasAnalisadas(count) {
  const value = Number(count) || 0;
  return value === 1 ? 'Analisada 1 resposta' : `Analisadas ${value} respostas`;
}
