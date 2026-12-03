/**
 * Timeline de uma execução: normaliza os painéis e exporta Markdown.
 *
 * Puro: recebe o objeto salvo no histórico e devolve dados prontos para a UI.
 */

/**
 * @param {{panels?: any[], analysis?: string, prompt?: string, createdAt?: number}} run
 */
export function timelineEntries(run) {
  const panels = Array.isArray(run?.panels) ? run.panels : [];
  return panels.map((panel, index) => ({
    index: index + 1,
    name: String(panel?.name || panel?.providerId || `Modelo ${index + 1}`),
    status: panel?.status === 'done' ? 'done' : panel?.status || 'error',
    text: String(panel?.text || ''),
    shareUrl: String(panel?.shareUrl || ''),
    error: String(panel?.error || ''),
    chars: String(panel?.text || '').length
  }));
}

/**
 * Markdown pronto para colar em nota, issue ou e-mail.
 * @param {any} run
 */
export function buildTimelineMarkdown(run) {
  const prompt = String(run?.prompt || '(sem pergunta)');
  const when = run?.createdAt ? new Date(run.createdAt).toLocaleString('pt-BR') : 'data desconhecida';
  const lines = [`# ${prompt}`, '', `Executado em ${when}`, ''];

  for (const entry of timelineEntries(run)) {
    lines.push(`## ${entry.name}`);
    if (entry.shareUrl) lines.push(`Link: ${entry.shareUrl}`);
    lines.push('');
    lines.push(entry.status === 'done' ? entry.text : `_(sem resposta: ${entry.error || entry.status})_`);
    lines.push('');
  }

  if (run?.analysis) {
    lines.push('## Análise', '', String(run.analysis), '');
  }
  return lines.join('\n').trimEnd() + '\n';
}

/**
 * Resumo curto para lista/SEO interno.
 * @param {any} run
 */
export function summarizeRun(run) {
  const entries = timelineEntries(run);
  return {
    prompt: String(run?.prompt || ''),
    createdAt: Number(run?.createdAt) || 0,
    total: entries.length,
    done: entries.filter((entry) => entry.status === 'done').length,
    withShareLink: entries.filter((entry) => entry.shareUrl).length,
    chars: entries.reduce((sum, entry) => sum + entry.chars, 0),
    hasAnalysis: Boolean(String(run?.analysis || '').trim())
  };
}
