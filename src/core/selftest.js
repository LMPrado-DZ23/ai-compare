/**
 * Autoteste "todas em iframe": regra de veredito por plataforma.
 *
 * APROVADO só com prova completa: o site carregou EMBUTIDO (não caiu para aba),
 * a pergunta foi enviada pela extensão e a resposta capturada contém o que foi
 * pedido. Painel carregado, campo achado ou botão clicado não bastam.
 */
export const SELFTEST_PROMPT = 'Responda apenas com a palavra: ok';
/** A resposta, sem pontuação/aspas/crase/emoji nas pontas, precisa ser exatamente "ok" (ou "okay"). */
export function isExpectedAnswer(text) {
  const core = String(text || '').trim().toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  return core === 'ok' || core === 'okay';
}

export const VERDICTS = Object.freeze({
  APPROVED: 'APROVADO',
  NO_ANSWER: 'SEM_RESPOSTA',
  NO_COMPOSER: 'SEM_CAMPO',
  NOT_EMBEDDED: 'NAO_EMBUTE',
  WRONG_ANSWER: 'RESPOSTA_ERRADA',
  ERROR: 'ERRO'
});

/** Explicação curta para a tela e para o relatório. */
export const VERDICT_HINTS = Object.freeze({
  APROVADO: 'Carregou embutido, recebeu a pergunta e a resposta foi capturada.',
  SEM_RESPOSTA: 'Enviou, mas nenhuma resposta foi capturada (seletor de captura ou fim de geração).',
  SEM_CAMPO: 'Carregou embutido, mas não achou onde escrever (provável login, captcha ou seletor desatualizado).',
  NAO_EMBUTE: 'O site não carregou dentro do painel (recusa iframe ou redireciona para login fora do site).',
  RESPOSTA_ERRADA: 'Capturou texto, mas não a resposta pedida (pode ter capturado a página em vez da resposta).',
  ERRO: 'O envio falhou.'
});

/**
 * @param {{frameLoaded: boolean, ready: {hasComposer: boolean}|null, status: string, text: string, error: string}} probe
 */
export function verdictFor(probe) {
  const text = String(probe?.text || '').trim();
  if (!probe?.frameLoaded || !probe?.ready) return VERDICTS.NOT_EMBEDDED;
  if (probe.status === 'done' && text) return isExpectedAnswer(text) ? VERDICTS.APPROVED : VERDICTS.WRONG_ANSWER;
  if (!probe.ready.hasComposer) return VERDICTS.NO_COMPOSER;
  if (probe.status === 'error') {
    return /campo|input|composer|texto não encontrado/i.test(String(probe.error || '')) ? VERDICTS.NO_COMPOSER : VERDICTS.ERROR;
  }
  return VERDICTS.NO_ANSWER;
}

export function summarize(results) {
  const counts = Object.fromEntries(Object.values(VERDICTS).map((verdict) => [verdict, 0]));
  for (const item of results) counts[item.verdict] = (counts[item.verdict] || 0) + 1;
  return { total: results.length, approved: counts[VERDICTS.APPROVED], counts };
}

export function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
