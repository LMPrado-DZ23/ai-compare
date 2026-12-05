# F3 — Checkpoint de passo em voo

Data: 2026-12-05

## Implementado

- `runDebate()` emite `step-sent` antes de chamar uma IA e `step-answered`
  depois que a resposta é registrada.
- O app persiste esses eventos no checkpoint local.
- Um transporte interrompido deixa o passo como `sent`, produzindo conflito
  explícito na retomada.
- A retomada mantém a regra fail-closed existente: nenhum passo em conflito é
  reenviado sem capturar, reenviar ou pular por decisão do usuário.
- O binding da aba faz handshake `DZ23_TAB_PING` antes de ser confirmado, para
  evitar envio antes de o content script terminar de carregar.

## Evidência

EVIDENCE: `npm test` -> 252 testes passaram, incluindo checkpoint de passo em
voo, eventos `step-sent`/`step-answered` e o contrato do handshake.

EVIDENCE: `npm run lint` -> 48 arquivos, 0 avisos.

EVIDENCE: `npm run typecheck` -> exit 0.

Estado: 🌗 F3 parcialmente verificada; falta exercitar fechamento/reabertura do
app em Chromium com uma aba real ou fixture interrompida, além da homologação
em contas reais.
