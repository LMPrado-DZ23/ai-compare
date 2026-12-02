# Matriz de requisitos — DZ23 AI Compare (v4.19.2)

Status: **PASS** (verificado com comando/saída), **PARTIAL** (implementado com
limite declarado), **NOT_TESTED** (não exercitado), **BLOCKED** (dependência
externa), **N/A**.

## Fase 0 — auditoria e base

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 0.1 | Baseline registrado | `docs/fase-0-baseline.md`; `npm run check` verde | PASS |
| 0.2 | HEAD remoto × local 3.1.0 | rebase preservou intenção dos commits remotos; docs/fase-0 | PASS |
| 0.3 | ADR 0004 + threat model | `docs/adr/0004-extensao-orquestradora.md`, `docs/threat-model.md` | PASS |
| F1 | DNR sem escopo global e sem COOP/COEP | regra de sessão `tabIds`; teste de ataque E2E | PASS |
| F2 | Content script valida origem e fonte | `content.ts` + teste de origem forjada | PASS |
| F3 | Inerte fora de iframe | guarda `window.top === window.self` | PASS |
| F4 | Host normalizado (kimi/minimax/perplexity) | `adapters.json` + testes de resolução | PASS |
| F5 | Estratégia muda o prompt | `MODE_RULES` + teste dos 10 modos | PASS |
| F6 | Contexto limitado | teto 12k com truncamento e aviso | PASS |
| F7 | Autor da síntese não vota; notas agregadas | `tally` + `scoreProposals`; teste 3 participantes | PASS (JSON de missão legado: PARTIAL) |
| F8 | URL do NotebookLM | `https://notebooklm.google.com/` + teste | PASS |

## Fase 1 — arquitetura e permissões

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 1.1 | app.html + background + content + popup | `docs/fase-1.md`; E2E popup | PASS |
| 1.2 | Permissões mínimas | `storage`, `unlimitedStorage`, `declarativeNetRequest`, `sidePanel`; sem scripting/cookies/tabs/history/identity | PASS |
| 1.2b | hosts opcionais API/Ollama/gateway | `optional_host_permissions` + teste | PASS |
| 1.2c | DNR opcional | mantido fixo pelo modo padrão de painéis | PARTIAL (desvio) |
| 1.2d | Domínio personalizado em runtime | pedido existe; Chrome exige origem declarada | PARTIAL |
| 1.3 | CSP sem inline/eval | manifesto + lint + testes | PASS |

## Fase 2 — segurança do modo embutido

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 2.1 | Origem/fonte validadas | `protocol.ts` + `content.ts`; testes | PASS |
| 2.2 | Inerte fora de missão | guarda de iframe | PASS |
| 2.3 | Regra por aba (`tabIds`) | `background.ts`; frames reais carregam | PASS |
| 2.4 | Adaptadores como dados + schema | `adapters.json` + zod no build | PASS |
| 2.5 | Ataque externo | E2E: página externa não embute nem comanda | PASS |
| 2.5b | Provedor simulado com XFO | fixture local + build de teste | NOT_TESTED |

## Fase 3 — catálogo e modalidades

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 3.1 | 30 plataformas, classificação individual | `compatibility.js`, `docs/catalogo.md` | PASS |
| 3.2 | Adicionar pela interface | Diretório → Provedor personalizado | PASS |
| 3.3 | Remover/exportar/importar | `catalog.js` + 5 testes + UI | PASS (file picker: NOT_TESTED) |
| 3.4 | Ferramentas especializadas como atalho | `toolOnly` | PASS |
| 3.5 | Resposta com modalidade/latência | `record` guarda agente/etapa/horário | PARTIAL |

## Fase 4 — participantes Web

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 4.1 | Preencher/enviar/ler | `content.ts`; frames reais carregam; preenchimento não exercitado com conta | PARTIAL |
| 4.2 | Estados por participante | workspace/E2E status real | PASS |
| 4.3 | Login/limite detectados | `loginMarker`/`limitMarker` no adapter | PASS (real: NOT_TESTED) |
| 4.4 | Sessão normal do navegador | iframes usam perfil do Chromium no E2E | PASS |
| 4.5 | Debate com 3 contas reais | exige o dono | NOT_TESTED |
| 4.6 | Abas orquestradas como padrão | modo embutido virou padrão por adendo visual | PARTIAL (desvio declarado) |

## Fase 5 — API local e Zero Cost Lock

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 5.1 | Adaptadores HTTP por provedor | não implementados | NOT_TESTED |
| 5.3 | Chaves cifradas AES-GCM/PBKDF2 | não implementado | NOT_TESTED |
| 5.4 | Reserva/UNKNOWN/vencido/pago | `budget.js` + 5 testes | PASS (integração na execução: NOT_TESTED) |

## Fase 6 — consensus com réplica

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 6.1 | 5 etapas com crítica/réplica/síntese/voto | `debate.js` + testes de consenso/DEADLOCK | PASS |
| 6.2 | JSON com uma correção | `orchestrator.js` + teste | PASS |
| 6.3 | Verificação de fatos com fonte | não implementada | NOT_TESTED |
| 6.4 | Qualidade do consenso | auto-voto sinalizado, objeções abertas; resto pendente | PARTIAL |
| 6.5 | 10 modos com prompts distintos | teste compara os 10 | PASS |
| 6.6 | Time até 24 + concorrência 1–12 | `createDebate` + teste | PASS |
| 6.7 | Placar ponderado | `scoreProposals` + teste | PASS |
| 6.8 | Contexto enxuto | `truncateAll` + teste 8k×3 | PASS |
| 6.9 | CONSENSUS/PARTIAL/DEADLOCK/ABORTED | testes | PASS |
| 6.12 | Orquestrador integrado ao workspace | botão Iniciar debate + transporte por painel | PASS (contas reais: NOT_TESTED) |

## Fase 7 — persistência e retomada

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 7.1 | Checkpoint por passo | `checkpoint.js` + 6 testes | PASS |
| 7.2 | IndexedDB + boot | grava a cada etapa; lê no boot | PASS |
| 7.3 | Retomar continua | `runDebate` com estado existente + 2 testes | PASS |
| 7.4 | Conflito com decisão | diálogo Capturar/Reenviar/Pular | PASS (E2E: NOT_TESTED) |
| 7.6 | Export/import e cota | export/import existentes; 20 MB não testado | PARTIAL |

## Fase 8 — interface

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 8.1 | Layouts 1–9 e 6/9 ≥1920 | CSS + E2E screenshots 1366/1920/2560 | PASS (6/9 com 6+ IAs: NOT_TESTED) |
| 8.2 | Expandir, reordenar, remover | E2E expandir/Esc; drag implementado | PASS (drag sem E2E) |
| 8.3 | Redimensionar por divisores | não implementado | NOT_TESTED |
| 8.4 | Barra flutuante + Ctrl+Enter | workspace + E2E | PASS |
| 8.5 | Tela de debate (etapa/objeções/síntese) | painel de debate | PASS (placar/votos na tela: PARTIAL) |
| 8.6 | Tema/teclado/WCAG | dark/light + foco; axe não rodado | PARTIAL |

## Fase 9 — API Cloud

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 9.1 | Gateway com chaves no backend | `server/gateway.mjs` + `/api/health` unconfigured | BLOCKED_BY_EXTERNAL_DEPENDENCY (sem chaves na Vercel) |
| 9.2 | Token cifrado no cliente | não implementado | NOT_TESTED |

## Fase 10 — qualidade e entrega

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 10.1 | Lint/tsc/unidade | `npm run check` verde | PASS |
| 10.2 | Integração do orquestrador | 7 testes de orchestrator | PASS |
| 10.3 | E2E extensão real | 10/10 (Chromium + extensão) | PASS |
| 10.4 | Testes de ataque | 1 ataque externo + headers negativos | PASS |
| 10.5 | Persistência/duplicata | testes de checkpoint/retomada | PASS |
| 10.6 | Axe/WCAG | não executado | NOT_TESTED |
| 10.7 | Contas reais | depende do dono | BLOCKED_BY_EXTERNAL_DEPENDENCY |
| 10.8 | Release ZIP + docs + handoff | este pacote | PASS |

## Bloqueios externos reais

1. **Contas Web logadas** do dono para provar preenchimento/envio/leitura e o
   debate completo com 3 IAs.
2. **Chaves de API** (OpenRouter/Gemini/etc.) para validar a modalidade API Local
   e o Zero Cost Lock integrado.
3. **Vercel env** (`DZ23_ACCESS_TOKEN` + chave) para `/api/health` = configured.
4. **Chrome Web Store** (conta paga + revisão) — publicação fora do escopo.

## Módulos entregues entre 4.12 e 4.18

| Módulo | Evidência | Estado |
|---|---|---|
| Cofre de chaves AES-GCM/PBKDF2 310k + sessão em memória | `src/core/keys.js`, 6 testes | PASS |
| Adaptador HTTP (Ollama/OpenRouter/Groq/Cerebras/Mistral/DeepSeek/OpenAI/Anthropic) com fetch injetável | `src/core/api-local.js`, 8 testes | PASS (mock) / BLOCKED (real) |
| Retry exponencial + circuit breaker + concorrência | `src/core/resilience.js`, `src/core/limiter.js`, 8 testes | PASS (unitário) |
| Retry/circuito integrados ao caller orçado (re-reserva por tentativa) | `createBudgetedCaller`, 2 testes | PASS (mock) |
| Latência por resposta no debate | `elapsedMs` no registro + painel, 1 teste | PASS |
| Catálogo exportável/importável | `src/core/catalog.js`, 5 testes | PASS |

### Ainda em aberto

- UI de Ajustes para chaves (desbloquear/bloquear/apagar) e custo por chamada.
- Chamadas reais de API e contas Web reais (NOT_TESTED/BLOCKED).
- Integração do limitador no laço do orquestrador.
- Axe/WCAG, divisores, 6/9 painéis com 6+ IAs.
