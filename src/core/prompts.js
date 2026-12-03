/**
 * Modelos de prompt de analise.
 *
 * Sao textos de produto: cada um pede um tipo de saida diferente para o mesmo
 * conjunto de respostas. O usuario pode editar no options; estes sao os
 * defaults.
 */

export const TEMPLATES = [
  {
    id: 'resumo',
    name: 'Resumo comparativo',
    description: 'O que as plataformas concordam e onde divergem.',
    prompt: [
      'Abaixo estao respostas de varias IAs para a mesma pergunta.',
      '',
      'Escreva um resumo para decidir o que ler primeiro:',
      '1. 3 a 5 pontos em que as respostas concordam (o que parece mais confiavel).',
      '2. Divergencias ou conflitos, com quem disse o que.',
      '3. Qual resposta vale mais a pena ler por inteiro e por que.',
      '4. Se so desse para ler uma, qual seria. Uma frase de justificativa.',
      '',
      'Seja denso e direto. Nao repita o texto das respostas.',
      '',
      '{input}'
    ].join('\n')
  },
  {
    id: 'diferencas',
    name: 'Comparacao item a item',
    description: 'Tabela de concordancia, conflito e confiabilidade.',
    prompt: [
      'Compare as respostas abaixo item a item. Use uma tabela com as colunas:',
      'tema | o que cada plataforma afirma | concordam? | quem parece mais confiavel e por que.',
      '',
      'Depois da tabela, liste em 3 bullets os pontos em que as respostas se contradizem de forma relevante.',
      '',
      '{input}'
    ].join('\n')
  },
  {
    id: 'memorando',
    name: 'Memorando de decisao',
    description: 'Recomendacao, risco e proximo passo.',
    prompt: [
      'Transforme as respostas abaixo em um memorando de uma pagina:',
      '1. Recomendacao (o que fazer).',
      '2. Por que, citando as respostas.',
      '3. Riscos e o que pode dar errado.',
      '4. Proximo passo concreto.',
      '',
      'Tom direto, sem introducao.',
      '',
      '{input}'
    ].join('\n')
  },
  {
    id: 'geo',
    name: 'Diagnostico GEO',
    description: 'Como as IAs falam de uma marca.',
    prompt: [
      'As respostas abaixo sao de um mesmo pedido sobre um tema de mercado.',
      'O objetivo e diagnosticar a visibilidade de uma marca (Generative Engine Optimization).',
      '',
      'Entregue:',
      '1. Diagnostico em uma frase: a marca aparece, some ou aparece mal?',
      '2. Em quais plataformas ela e mencionada, e com que enquadramento.',
      '3. Que informacao falta ou esta confusa a respeito dela.',
      '4. O que a marca deveria publicar para ser citada melhor.',
      '5. Prioridades P0/P1/P2.',
      '',
      'Nao de aula de SEO generico. Fale da marca neste conjunto de respostas.',
      '',
      '{input}'
    ].join('\n')
  }
];

export const DEFAULT_TEMPLATE_ID = 'resumo';

/**
 * @param {string} id
 * @param {Array<typeof TEMPLATES[number]>} [templates]
 */
export function getTemplate(id, templates = TEMPLATES) {
  return templates.find((template) => template.id === id) || templates.find((t) => t.id === DEFAULT_TEMPLATE_ID) || templates[0];
}

/**
 * Aplica `{input}` (e mantem chaves desconhecidas intactas, para o usuario ver
 * o erro em vez de um prompt silenciosamente quebrado).
 * @param {string} prompt
 * @param {string} input
 */
export function renderPrompt(prompt, input) {
  return String(prompt || '').replace(/\{input\}/g, String(input ?? ''));
}

/**
 * @param {string} id
 * @param {string} analysisInput
 * @param {Array<typeof TEMPLATES[number]>} [templates]
 */
export function buildAnalysisPrompt(id, analysisInput, templates = TEMPLATES) {
  const template = getTemplate(id, templates);
  return {
    templateId: template.id,
    text: renderPrompt(template.prompt, analysisInput)
  };
}

/**
 * Valida templates editados pelo usuario: id unico, nome curto, `{input}`
 * presente. Retorna a lista de problemas (vazia = ok).
 * @param {Array<{id?: string, name?: string, prompt?: string}>} templates
 */
export function validateTemplates(templates) {
  const issues = [];
  if (!Array.isArray(templates) || templates.length === 0) return ['nenhum template'];
  const ids = new Set();
  for (const template of templates) {
    const where = template?.id || '(sem id)';
    if (!/^[a-z0-9-]{2,32}$/.test(String(template?.id || ''))) issues.push(`${where}: id invalido`);
    if (ids.has(template?.id)) issues.push(`${where}: id duplicado`);
    ids.add(template?.id);
    if (!String(template?.name || '').trim()) issues.push(`${where}: nome vazio`);
    if (!String(template?.prompt || '').includes('{input}')) issues.push(`${where}: falta {input}`);
  }
  return issues;
}
