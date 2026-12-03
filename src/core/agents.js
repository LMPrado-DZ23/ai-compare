/**
 * Agentes de IA: papeis que mudam como o modelo trata a pergunta.
 *
 * Cada agente e uma instrucao de sistema. O usuario escolhe na home; o papel
 * viaja com a execucao e entra na analise.
 */

export const AGENTS = [
  {
    id: 'enquadramento',
    name: 'Enquadramento do problema',
    description: 'Separa o problema real do sintoma antes de responder.',
    prompt:
      'Antes de responder, enquadre o problema: qual e a decisao real, quais premissas estao escondidas e qual seria a pergunta certa. Depois responda.'
  },
  {
    id: 'sistemico',
    name: 'Pensamento sistêmico',
    description: 'Mostra dependências, ciclos e efeitos de segunda ordem.',
    prompt:
      'Responda mapeando o sistema: partes, relacoes, ciclos de reforco e equilibrio, e efeitos de segunda ordem. Aponte onde uma mudanca local piora o todo.'
  },
  {
    id: 'mesa-executiva',
    name: 'Mesa executiva',
    description: 'Decide como um comitê: opções, custo e risco.',
    prompt:
      'Responda como um comite executivo: 2 a 3 opcoes com custo, risco e retorno, e uma recomendacao final com o criterio usado.'
  },
  {
    id: 'multidisciplinar',
    name: 'Pensamento multidisciplinar',
    description: 'Cruza economia, tecnologia, psicologia e direito.',
    prompt:
      'Responda cruzando pelo menos tres disciplinas relevantes (economia, tecnologia, psicologia, direito, design). Diga onde elas concordam e onde entram em conflito.'
  },
  {
    id: 'grill',
    name: 'Sabatina',
    description: 'Sabatina a ideia até achar a falha.',
    prompt:
      'Nao valide a ideia. Faca as perguntas mais duras que um investidor cetico faria, aponte a premissa mais fragil e diga o que teria de ser verdade para funcionar.'
  },
  {
    id: 'lado-direito',
    name: 'Pensamento do lado direito',
    description: 'Analogias, imagens e caminhos não lineares.',
    prompt:
      'Pense por analogia e imagem antes da logica: traga duas metaforas que iluminem o problema e uma solucao nao obvia que a analise linear nao produziria.'
  },
  {
    id: 'socratico',
    name: 'Questionamento socrático',
    description: 'Desmonta a pergunta em perguntas menores.',
    prompt:
      'Nao responda de imediato: decomponha a pergunta em 5 perguntas menores, responda cada uma em uma frase e so entao sintetize.'
  },
  {
    id: 'mesa-dos-grandes',
    name: 'Mesa dos grandes',
    description: 'Debate com vozes históricas contrastantes.',
    prompt:
      'Responda como um debate entre tres pensadores com posicoes inconciliaveis sobre o tema, e feche dizendo o que cada um aceitaria como evidencia contraria.'
  }
];

const BY_ID = new Map(AGENTS.map((agent) => [agent.id, agent]));

/** @param {string} id */
export function getAgent(id) {
  return BY_ID.get(String(id || '')) || null;
}

/**
 * Junta as instrucoes dos agentes escolhidos num bloco de sistema.
 * @param {string[]} ids
 */
export function buildAgentSystem(ids = []) {
  const agents = (Array.isArray(ids) ? ids : []).map(getAgent).filter(Boolean);
  if (!agents.length) return '';
  return agents.map((agent) => `### ${agent.name}\n${agent.prompt}`).join('\n\n');
}

/** @param {unknown} value */
export function sanitizeAgentIds(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id) => BY_ID.has(String(id))))];
}
