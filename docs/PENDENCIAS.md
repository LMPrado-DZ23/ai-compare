# Pendências executáveis (retomada)

Data: 2026-12-02 · HEAD de referência: `main` @ 4.23.0 · 234 testes · E2E site 17/17 · extensão 10/10.

Este é o backlog do que **não** depende de credenciais do dono. Cada item tem
critério de aceite e evidência exigida. O que depende de conta/chave está em
`docs/matriz-requisitos.md` como `BLOCKED_BY_EXTERNAL_DEPENDENCY`.

## 1. UI de chaves (prioridade máxima)

- Onde: `src/ui/views/settings.js` (seção Segurança) + `src/app.js`.
- Fazer: senha local → `createVault`/`saveVault`; desbloquear → `openVault` +
  `createSession` (memória); listar provedores com chave; **apagar todas** com
  confirmação; nunca exibir a chave depois de salva.
- Aceite: nenhuma chave em log/export/URL; apagar remove do storage; sem
  desbloqueio, chamada de API falha com mensagem clara.
- Evidência: teste de unidade do fluxo de sessão (já existe em `keys.test.mjs`)
  + E2E de Ajustes: salvar chave falsa, recarregar, desbloquear, apagar.

## 2. Custo por chamada na UI

- Onde: painel de debate (`updateDebateUI`) e Ajustes.
- Fazer: mostrar `usd` commitado por resposta de API e total da missão a partir
  de `budget.snapshot`; Web mostra “sem custo”.
- Aceite: número vem do orçamento, não de estimativa inventada; sem API, mostra
  “—”.
- Evidência: teste de `budget.snapshot` (existe) + E2E com resposta simulada.

## 3. Limite de concorrência no orquestrador

- Onde: `src/core/orchestrator.js`.
- Fazer: aceitar `limiter`/`concurrency`; rodar os participantes da etapa pelo
  `createLimiter`, coletar respostas e só então gravar (ordem determinística).
- Aceite: com `concurrency: 2` e 4 agentes, no máximo 2 transportes simultâneos;
  sem limitador, comportamento atual (sequencial) inalterado.
- Evidência: teste novo com transporte que conta paralelismo + reserva por
  tentativa (`createBudgetedCaller` já cobre).

## 4. Axe/WCAG automatizado

- Onde: `e2e/run.mjs` (site) e `e2e/extension.mjs`.
- Fazer: rodar axe-core nas rotas principais; falhar em violação séria/crítica.
- Aceite: zero violações `serious`/`critical`; se houver, corrigir ou declarar
  exceção com justificativa no próprio teste.
- Evidência: relatório do axe anexado ao artefato do E2E.

## 5. Divisores e 6/9 painéis

- Onde: `src/ui/views/workspace.js` + CSS.
- Fazer: redimensionar painéis (pointer events, persistir larguras), layout 6 e
  9 com 6+ IAs em telas ≥1920/2560, manter 1–4 atual.
- Aceite: três larguras com screenshot; arrastar não quebra iframe; larguras
  persistem no reload.
- Evidência: E2E de extensão com screenshots 1366/1920/2560 (já existe base).

## 6. E2E do diálogo de conflito e importação por file picker

- Onde: `e2e/run.mjs`.
- Fazer: semear checkpoint com passo `sent` e abrir “Retomar” → diálogo nativo;
  testar Capturar/Reenviar/Pular; importar catálogo por `setInputFiles`.
- Aceite: cada ação leva ao estado esperado e não reenvia à toa.
- Evidência: cenário E2E dedicado.

## Ordem sugerida

1 → 2 → 3 → 4 → 5 → 6. Os itens 1–3 fecham Fase 5 na interface e no motor; 4–5
fecham Fase 8; 6 fecha a lacuna de teste da Fase 7.
