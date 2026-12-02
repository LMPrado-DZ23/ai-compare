# Fase 7 — Persistência e retomada

Data: 2026-12-02 · `src/core/checkpoint.js` · `tests/checkpoint.test.mjs`

## Matriz

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 7.1 | Checkpoint por passo com id único e estado pending → sent → answered | `createCheckpoint`/`markStep`; teste de transição | PASS |
| 7.2 | Persistência no IndexedDB da extensão | app grava `debate-checkpoint` a cada etapa via `setItem`; boot lê com `parseCheckpoint` | PASS (gravação exercitada por código; leitura no boot) |
| 7.3 | Oferecer “Retomar missão em andamento” ao reabrir | banner Retomar **continua a missão**: pula passos já respondidos, envia só os pendentes e segue as etapas; 2 testes de retomada | PASS (com contas reais: NOT_TESTED) |
| 7.4 | Prevenção de duplicata: passo `sent` sem resposta exige decisão | `conflicts` + `resolveConflict(capture\|resend\|skip)`; **diálogo no workspace** pede a decisão por participante e só então continua | PASS (núcleo + UI) / E2E do diálogo: NOT_TESTED |
| 7.5 | Pausar/cancelar/recuperar após falha | abort do orquestrador + checkpoint dos estágios | PARTIAL |
| 7.6 | Exportação/importação e cota | exportação/importação já existentes; `storageEstimate` na UI | PARTIAL (teste de 20 MB não executado) |
| 7.7 | Exportação sem chaves/tokens | ainda não há armazenamento de chaves (Fase 5) | N/A nesta versão |

## Como funciona

1. Durante o debate, cada etapa concluída grava um checkpoint com o estado
   completo do debate + os passos da etapa atual.
2. Ao reabrir o app, o checkpoint é validado (`parseCheckpoint`) e, se a missão
   estava `RUNNING`, aparece o banner “Missão interrompida em rX/etapa”.
3. **Retomar** restaura o painel de debate e a trilha. **Descartar** remove o
   checkpoint. Nada é reenviado automaticamente.
4. Um passo em `sent` sem resposta é tratado como conflito: a decisão é sempre
   `capture` (usar o que existe), `resend` (reenviar) ou `skip` (pular).

## Não testado

- Diálogo de conflito na UI (o núcleo tem teste; a tela ainda não pede a decisão).
- Retomada com reenvio automático da etapa atual.
- Reinício real do navegador com 3 contas Web logadas.
- Teste de 20 MB de histórico e migração de cota.
