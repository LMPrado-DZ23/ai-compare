# Paridade com o AI Compare 5.2.5

Resposta curta: **não, não está exatamente igual.** O laço principal do produto é
equivalente; a superfície completa do alvo não é. Este documento diz o que é igual, o que
está mais fino e o que não existe aqui.

Referência: `../ai-compare-rea/relatorio.md` (281 arquivos, 12,1 MB, 78 arquivos JS).
Aqui: 3.706 linhas em `src/` + 464 linhas de teste, 18 arquivos, 127 KB.

## 1. Igual (mesma capacidade, mesmo resultado esperado)

| Capacidade | Observação |
|---|---|
| 24 plataformas | mesmas marcas e URLs do catálogo de referência |
| Laço comparar → capturar → analisar | pergunta vai para N painéis e volta resposta por painel |
| BYOK nos 3 protocolos | OpenAI-compat, Anthropic, Gemini; protocolo inferido da URL |
| GEO: menção, posição, tom, citações, Wilson | mesmas métricas centrais do `geo-analyzer` deles |
| 4 modelos de prompt | resumo, comparação item a item, memorando, diagnóstico GEO |
| Histórico local + export | execuções salvas, export/import JSON sem a chave |
| Enquadramento por remoção de XFO/CSP | mesma técnica (mas com escopo bem menor — §3) |
| Content script isolado + painéis | mesma arquitetura de execução |

## 2. Parecido, mas mais fino que o original

| Tema | Eles | Aqui |
|---|---|---|
| Automação por site | `searchHandler` com `focus`, `setValue`, `triggerEvents`, `submit` (botão + Enter + formulário, detectores de sucesso, `successWhenEditorEmpty`), `paste` para upload de arquivo, `deepResearchHandler` | escrever → enviar (botão, senão Enter) → capturar. Sem upload, sem deep research, sem detector de sucesso por site |
| Extração | `contentExtractor` com container, conteúdos, `exclude`, `thinkingSelector`, `fallbackSelectors`, `urlExtractor`, `latestVisibleResponse`, `shellPatterns` | container + conteúdo + limpeza genérica + estabilidade (2 rodadas) |
| GEO | 10 arquivos (~75 KB): analisador, coletor, agendador, store, UI de execução, relatório | analisador + relatório sobre o histórico; sem coletor agendado |
| Opções | 241 KB de JS, sites personalizados, backup Drive/WebDAV, painéis de API | 199 linhas: BYOK, plataformas, limites, export/import |
| UI | 595 KB de `iframe.js`, homepage, favoritos, histórico, painel de agentes, timeline | comparador (516 linhas), opções, GEO, popup |
| i18n | 55 locales | pt-BR |
| Agentes/prontidão | catálogo de 8 personas + import de `SKILL.md` de repo GitHub | 4 modelos de prompt |

## 3. Ausente de propósito (depende de servidor ou aumenta risco)

| Recurso do alvo | Por que não está aqui |
|---|---|
| Análise oficial no backend (`/officialAgentChat`), cota, pontos | exigiria servidor, conta, cobrança — é o negócio deles |
| Stripe, assinatura, VIP, faturas, indicação | idem |
| Sync em nuvem (Firestore/VPS), backup Drive/WebDAV | dado do usuário sairia da máquina |
| Remote Search (celular pareado, relay WebSocket, ECDH+AES-GCM) | precisa de relay e app mobile |
| Agendador com envio de e-mail | precisa de servidor de e-mail |
| Config remota de seletores (`raw.githubusercontent…/siteHandlers.json`) | trocável por risco de supply chain |
| Captura de link público (share) e clipboard hook em MAIN world | cliques automáticos em UI de terceiro sem supervisão |
| Bridge OpenClaw (68 KB) para agente externo | integração com plataforma de terceiro |
| DNR em `main_frame`, `<all_urls>`, `clipboardRead` | desliga proteções no navegador inteiro |

## 4. Números

| Métrica | Alvo | Aqui |
|---|---|---|
| Arquivos | 281 | 18 em `dist/` |
| Tamanho | 12,1 MB | 127 KB |
| JS analisado | 78 arquivos | 17 arquivos |
| Testes | não há suíte no pacote | 45 unidade + 16 E2E |
| Servidor | sim | não |
| Config remota | sim | não |

## 5. Veredito

- **Laço principal do produto:** equivalente.
- **Superfície completa:** aproximadamente metade. O que falta exige servidor, conta paga
  ou decisão de risco que não cabe a mim tomar sozinho.
- O que dá para fechar sem backend, em ordem de valor: (1) DSL de passos mais rica +
  captura de link público, (2) marcar `verified: true` nos sites com a sua conta,
  (3) mais i18n e telas de favoritos/histórico completas, (4) upload de arquivo.

## 6. Atualização 2026-12-02 (P0, P1 e início da P3)

- **P0 marca:** produto agora é `Arena`, sigla `DZ`, em manifest, package e
  todas as telas.
- **P1 motor v2:** `focus`, `setValue`, `triggerEvents`, `submit` com três estratégias
  (botão → Enter → formulário) e detector de sucesso (seletor, editor vazio, limpo),
  `wait`, `paste` (declarado; sem arquivo no job ainda não cola) e `waitFor`.
- **Captura de link:** implementada como melhor esforço sem permissão de clipboard —
  procura a URL no DOM depois de abrir o menu de share.
- Números: 59 testes, build com 46 arquivos/192,9 KB, E2E 20/20.
- `paste` com arquivo de verdade e os 24 seletores verificados continuam pendentes
  (P2), porque exigem sessão logada nas plataformas.


### Adendo: telas fiéis ao alvo

- ui/home.html: mesma estrutura da home de referência — sidebar com Configurações,
  Histórico, Scheduled tasks, Recommend, Avalie-nos, bloco Favoritos e usuário no rodapé;
  card "Models" com 24 tiles (ícone + checkbox), "Agentes de IA" com 8; barra de busca
  flutuante com clipe, ajustes e avatar.
- ui/history.html: lista de execuções com reabrir, copiar e excluir.
- Tema claro em todas as telas (o comparador deixou de ser escuro).
- Ícones de marca baixados para src/icons/sites/ (20 de 24; 4 com fallback de inicial).