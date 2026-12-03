/**
 * Biblioteca de prompts embarcada.
 *
 * `packs` são modos de raciocínio reaproveitáveis: o texto entra no prompt
 * final para orientar *como* a IA deve pensar, não apenas o que responder.
 */

export const PROMPT_PACKS = [
  {
    id: 'problem-framing',
    title: 'Enquadrar o problema',
    group: 'Raciocínio',
    icon: 'target',
    summary: 'Separa sintoma de causa antes de propor solução.',
    prompt:
      'Antes de responder, enquadre o problema: (1) qual é o objetivo declarado; (2) qual é o problema real por trás dele; (3) apresente o argumento mais forte a favor e o mais forte contra a leitura atual (steelman dos dois lados); (4) liste o que está fora do escopo. Só então proponha caminhos, com critérios de aceite e o primeiro passo verificável.',
  },
  {
    id: 'systems',
    title: 'Pensamento sistêmico',
    group: 'Raciocínio',
    icon: 'layers',
    summary: 'Variáveis, laços de feedback e alavancas.',
    prompt:
      'Analise como um sistema: identifique componentes, entradas, saídas, estoques e fluxos; mapeie laços de reforço e de equilíbrio; aponte pontos de alavancagem e efeitos de segunda ordem. Referencie como líderes do setor resolvem o mesmo problema e destaque o que não se aplica ao meu contexto.',
  },
  {
    id: 'roundtable',
    title: 'Mesa executiva',
    group: 'Raciocínio',
    icon: 'users',
    summary: 'Finanças, produto, engenharia, risco e marca na mesma mesa.',
    prompt:
      'Responda como uma mesa executiva. Cada perspectiva — finanças, risco/auditoria, engenharia, produto, comercial e marca — apresenta sua leitura em até 5 linhas, com o número ou fato que sustenta a posição. Feche com a decisão recomendada, o que cada área precisa ceder e o gatilho que faria a mesa mudar de ideia.',
  },
  {
    id: 'multidisciplinary',
    title: 'Lentes multidisciplinares',
    group: 'Raciocínio',
    icon: 'compass',
    summary: 'Economia, psicologia, biologia, física aplicadas ao caso.',
    prompt:
      'Examine o caso através de pelo menos cinco lentes: econômica (incentivos e custo de oportunidade), psicológica (vieses e carga cognitiva), biológica (adaptação e energia), física (restrições e escala) e histórica (analogias e fracassos parecidos). Para cada lente, uma conclusão acionável e uma armadilha a evitar.',
  },
  {
    id: 'grill',
    title: 'Sabatina impiedosa',
    group: 'Raciocínio',
    icon: 'flame',
    summary: 'Perguntas que expõem premissas frágeis.',
    prompt:
      'Sabatine a minha proposta. Faça perguntas duras e específicas, uma rodada por vez, até que restem apenas premissas verificadas. Para cada pergunta, diga qual resposta me daria segurança e qual resposta me obrigaria a mudar de plano. Não aceite generalidades minhas como resposta.',
  },
  {
    id: 'socratic',
    title: 'Cadeia socrática',
    group: 'Raciocínio',
    icon: 'help',
    summary: 'Por quê, qual a evidência e qual o contraexemplo.',
    prompt:
      'Conduza uma cadeia socrática: para cada afirmação central, pergunte "por quê?" três vezes, exija a evidência disponível e proponha um contraexemplo concreto. Encerre com o grau de confiança de cada conclusão e o teste mais barato capaz de derrubá-la.',
  },
  {
    id: 'red-team',
    title: 'Red team',
    group: 'Segurança',
    icon: 'shield',
    summary: 'Ataque a solução e priorize o que dói.',
    prompt:
      'Atue como revisor adversarial. Ataque a solução: premissas falsas, falhas de autorização, vazamento de dados, abuso de recursos, dependências frágeis, casos de borda e falhas operacionais. Classifique por probabilidade × impacto, proponha a mitigação mínima proporcional e o teste que prova a correção.',
  },
  {
    id: 'jury',
    title: 'Júri cético',
    group: 'Raciocínio',
    icon: 'scale',
    summary: 'Três pareceres independentes antes do veredito.',
    prompt:
      'Emita três pareceres independentes sobre a mesma questão — um cético, um entusiasta e um pragmático. Cada um lista evidências a favor, evidências contra e o que mudaria seu voto. Só então consolide um veredito, deixando explícito o que é fato, o que é inferência e o que é opinião.',
  },
];

export const TEMPLATES = [
  {
    id: 't-prompt',
    title: 'Gerar prompt completo',
    group: 'Prompts',
    prompt:
      'Escreva um prompt completo e pronto para colar em um agente de IA que vai executar o pedido abaixo. O prompt precisa ter: (1) objetivo em uma frase; (2) contexto e onde estão os arquivos ou dados; (3) regras de trabalho e o que é proibido; (4) etapas em ordem, cada uma com critério de aceite verificável; (5) como provar que terminou (comandos, testes, evidências); (6) o que fica fora do escopo; (7) formato da entrega final. Escreva em português, direto, sem enfeite, e não invente fatos que não estão no pedido: marque como [PREENCHER] o que faltar. Pedido:',
  },
  {
    id: 't-code-review',
    title: 'Revisão profunda de código',
    group: 'Engenharia',
    prompt:
      'Atue como Principal Software Engineer e DevSecOps. Audite o código fornecido: encontre a causa raiz dos defeitos, classifique risco, proponha a correção mínima e segura, e descreva o teste que prova a correção. Declare explicitamente o que não foi executado. Não reescreva o projeto inteiro sem necessidade.',
  },
  {
    id: 't-architecture',
    title: 'Arquitetura de produto',
    group: 'Engenharia',
    prompt:
      'Projete a arquitetura full-stack deste produto: domínio, componentes, fluxos, modelo de dados, autorização, ameaças e mitigações, observabilidade, estratégia de testes, custo e plano incremental com critérios de aceite. Aponte o que é decisão irreversível e o que pode esperar.',
  },
  {
    id: 't-ux',
    title: 'Auditoria de UI/UX',
    group: 'Design',
    prompt:
      'Audite a interface descrita com foco em hierarquia, clareza, consistência, acessibilidade WCAG 2.2 AA, responsividade, performance percebida e diferenciação visual. Traga achados com evidência e severidade, e proponha correções com esforço estimado.',
  },
  {
    id: 't-compare',
    title: 'Comparar alternativas',
    group: 'Estratégia',
    prompt:
      'Compare criticamente as alternativas: defina critérios e pesos, separe fato de hipótese, explicite trade-offs, riscos e pré-requisitos. Termine com uma recomendação defensável e a condição que a invalidaria.',
  },
  {
    id: 't-summary',
    title: 'Síntese executiva',
    group: 'Produtividade',
    prompt:
      'Resuma o material em: decisão principal, fatos verificados, riscos, pendências, próximos passos com responsável e prazo, e questões ainda abertas. Não invente evidências. Máximo de 400 palavras.',
  },
  {
    id: 't-debug',
    title: 'Diagnóstico de bug',
    group: 'Engenharia',
    prompt:
      'Diagnostique o defeito descrito. Formule hipóteses ranqueadas por probabilidade, diga como testar cada uma com o menor custo, isole a camada responsável (interface, rede, API, dados, infra) e proponha a correção com teste de regressão. Registre o que já foi descartado e por quê.',
  },
  {
    id: 't-copy',
    title: 'Reescrita de texto',
    group: 'Conteúdo',
    prompt:
      'Reescreva o texto para ficar claro, direto e humano. Remova redundância, jargão vazio e muletas de IA. Preserve os fatos e o tom da marca. Entregue duas versões (mais curta e mais completa) e explique em uma linha a diferença.',
  },
  {
    id: 't-study',
    title: 'Plano de estudo',
    group: 'Aprendizado',
    prompt:
      'Monte um plano de estudo para o objetivo descrito, partindo do meu nível atual. Organize em semanas, com um projeto prático por etapa, critério de conclusão verificável, recursos primários e as três armadilhas mais comuns de quem aprende esse assunto.',
  },
];

/** Prompt de revisão crítica montado a partir das respostas registradas. */
export function debatePrompt({ prompt, answers }) {
  const blocks = answers
    .map((a, i) => `--- RESPOSTA ${i + 1} (${a.name}) ---\n${a.text}`)
    .join('\n\n');
  return [
    'Você é um revisor independente. Analise criticamente as respostas abaixo, todas produzidas para o mesmo pedido.',
    'Identifique: consensos reais, divergências, erros factuais, pressupostos sem evidência, riscos e pontos fortes de cada uma.',
    'Não trate maioria como verdade. Separe o que pode ser verificado do que é opinião.',
    '',
    'PEDIDO ORIGINAL:',
    prompt,
    '',
    blocks,
    '',
    'Entregue: (1) consensos; (2) divergências e como verificá-las; (3) erros ou lacunas; (4) recomendação fundamentada; (5) incertezas restantes.',
  ].join('\n');
}
