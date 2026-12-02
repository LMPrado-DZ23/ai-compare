# Fase 6 — Consensus com réplica (motor)

Data: 2026-12-02 · `src/core/debate.js`, `src/core/budget.js`

## Matriz

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 6.1 | Ciclo PROPOSAL→CRITIQUE→REBUTTAL→SYNTHESIS→VOTE em máquina de estados pura | `debate.js`; teste de fluxo completo até `CONSENSUS` | PASS |
| 6.1a | Crítica com notas por critério e objeções validadas (JSON) | `parseCritique`; teste de schema e rejeição | PASS |
| 6.1b | Réplica só das objeções contra o autor; concessão fecha, defesa mantém | `parseRebuttal` + `advance`; teste de DEADLOCK | PASS |
| 6.1c | Síntese separada e voto só de participantes (autor da síntese não vota) | `tally` + `selfVote`; teste 3 participantes | PASS |
| 6.1d | Objeção bloqueante não cai por maioria | teste DEADLOCK com defesa repetida | PASS |
| 6.2 | JSON tolera cercas de código; inválido falha explícito | `parseJson`; testes de erro | PASS (correção automática na conversa: NOT_TESTED) |
| 6.3 | Verificação de fatos com fonte/data | não implementada | NOT_TESTED |
| 6.4 | Avaliação independente, consenso falso, fontes | detecção de auto-voto e objeções abertas; resto depende da UI | PARTIAL |
| 6.5 | 10 modos com prompts distintos | `DEBATE_MODES` + `MODE_RULES`; teste compara 10 prompts | PASS (efeito no fluxo: brainstorming/competição testados; demais só prompt) |
| 6.6 | Configurável: time até 24, meta, rodadas, papéis, pesos | `createDebate` valida; teste time 12 + concorrência | PASS |
| 6.7 | Placar ponderado por critério e por rodada | `scoreProposals`; teste precisão 80 | PASS (desvio entre avaliadores/evolução: PARTIAL) |
| 6.8 | Contexto enxuto com teto e resumo | `truncateAll`; teste 8k × 3 | PASS |
| 6.9 | Parada CONSENSUS / PARTIAL / DEADLOCK | testes de consenso e deadlock | PASS (BUDGET_EXCEEDED/ABORTED: funções existem; teste de abort ausente) |
| 6.10 | Falha de participante, quórum ≥ 2 | `missing`; ausência registrada por etapa | PARTIAL (retry/quórum automático na orquestração: NOT_TESTED) |
| 6.11 | Protocolo Mestre versionado | `docs/protocolo-dz23.md` + `policy.js` | PASS |
| 5.4 | Zero Cost Lock: UNKNOWN/vencido/pago/fallback e reservas concorrentes | `budget.js` + 5 testes | PASS (integração com o orquestrador: NOT_TESTED) |
| 6.12 | Orquestrador dirige o laço com transporte injetável, retry de JSON e abort | `src/core/orchestrator.js` + 5 testes (consenso, correção, inválido persistente, falha, abort) | PASS |
| 6.13 | UI: botão Iniciar debate, 10 modos e painel de status/objeções/síntese | `workspace.js` + `app.js`; E2E confere 10 modos e botão | PARTIAL (transporte real pelos painéis: NOT_TESTED sem contas logadas) |

## Comandos

```text
node --test tests/debate.test.mjs   → 13 testes, 13 pass
npm run check                       → lint + tsc + 148 testes + build
```

## Não testado

- Ligar o motor à UI (debate dentro dos painéis) e capturar respostas reais.
- Verificação de fatos com busca e revisão independente automática.
- Orçamento integrado à execução real de APIs (sem chave, sem chamada).
- Publicação/PR: a entrega segue na `main` por autorização permanente do dono.
