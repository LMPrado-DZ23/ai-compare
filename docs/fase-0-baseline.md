# Fase 0 — baseline, diferenças e achados

Data: 2026-12-02 · HEAD: `4a0ae1a` → correções desta fase em `main`

## Baseline (comandos e saída)

```text
npm run lint        → LINT OK — 27 arquivos, 0 aviso
npm run typecheck   → tsc strict, 0 erros
npm test            → 120 testes, 120 pass, 0 fail
npm run build       → dist/ 70 arquivos; dist-extension/ 118 entradas
node e2e/run.mjs    → 13/13 cenários do site
node e2e/extension.mjs → 6/6 cenários; 3 provedores reais em iframe
```

Nada falhava no início desta fase. O que muda aqui é cobertura e correção dos
achados F1–F8.

## HEAD remoto × versão local 3.1.0

- `v3.1.0` (tag) = painéis embutidos simples (`panel.html`, `inject.js`, DNR
  estática ampla). O HEAD remoto tinha dois commits de outro agente sobre esses
  arquivos (envio explícito + validação de origem) e um commit de CI.
- O rebase preservou a intenção dos dois commits: a validação de origem e o envio
  explícito foram reimplementados na arquitetura TS (`content.ts`), e o CI voltou
  a tratar o deploy por workflow como opcional (a Vercel publica pela integração
  Git).
- A versão local virou **4.0.0** com app MV3 reaproveitado, `app.html`,
  `compare.html`, config remota e protocolo tipado.

## Achados F1–F8

| ID | Achado | Estado | Evidência |
|---|---|---|---|
| F1 | DNR removia XFO/CSP para qualquer página e removia COOP/COEP | **PASS (corrigido)** | `extension/rules.json` agora remove só `x-frame-options`, `content-security-policy` e `-report-only`; `resourceTypes:["sub_frame"]` + `requestDomains`; teste `regra DNR ... sem COOP/COEP`. `initiatorDomains` não é casado pelo Chrome para `chrome-extension://` (frames deixaram de carregar quando incluído) — desvio documentado em `docs/extensao.md`; teste negativo garante XFO/CSP no topo do site. |
| F2 | `inject.js` aceitava `postMessage` de qualquer pai e obedecia `submit:true` | **PASS (corrigido)** | `content.ts` exige `event.origin === chrome-extension://<id>` e `event.source === window.parent`; E2E “origem forjada” não captura resposta. Envio só ocorre quando o orquestrador pede explicitamente (`submit` default true, documentado). |
| F3 | `inject.js` rodava no uso normal do site | **PASS (corrigido)** | `content.ts` retorna se `window.top === window.self`; teste de fonte `content script só age em iframe`. |
| F4 | Seletores de kimi/minimax/perplexity nunca casavam por causa do `www.` | **PASS (corrigido)** | `extension/adapters.json` com hosts normalizados; `normalizeHost` + casamento por sufixo; testes cobrem `www.kimi.com`, `minimax.io`, `perplexity.ai`. Seletores desses três são genéricos (não verificados com conta real) — declarado. |
| F5 | `mission.mode` ignorado: estratégias geravam o mesmo prompt | **PASS (corrigido)** | `MODE_INSTRUCTIONS` + `Estratégia: <modo>`; teste `cada estratégia muda o prompt` compara os 4 modos. |
| F6 | Prompt crescia sem limite entre rodadas | **PASS (corrigido)** | `PROMPT_LIMITS` (4k por registro, 12k por prompt) com truncamento e aviso de omissão; testes com 8k × 3 e rodada 10. |
| F7 | Orquestrador votava na própria síntese; notas por critério não agregadas; JSON inválido de missão | **PARTIAL** | Voto do autor da síntese excluído com 3+ (com 2, `selfVote` sinalizado) e testado. Agregação de notas por critério e validação de JSON de missão ficam na Fase 6 (consensus com réplica). |
| F8 | URL do NotebookLM possivelmente errada | **PASS (corrigido)** | Catálogo agora usa `https://notebooklm.google.com/`; teste `F8`. |

## Adaptadores (Fase 2.4, adiantado)

`extension/adapters.json` é a fonte de dados (input, send, stop, response,
userMessage, streamingDone, dismiss, loginMarker, limitMarker, strategy),
validada por zod no build. O content script usa `adapterForHost(location.host)`
com normalização única e o painel pode sobrepor seletores via mensagem —
sempre dados, nunca código.

## Não testado nesta fase

- Preenchimento/leitura real em contas Web logadas (captcha, login, limites).
- Permissão opcional de DNR em runtime (diálogo do Chrome) e o modo embutido
  desligado por padrão — implementação fica para a Fase 2/1; hoje a DNR é
  declarada estática e o teste usa a extensão carregada.
- Agregação de notas por critério do Consensus (Fase 6).

## Riscos

- Automação Web contraria termos de uso (decisão do dono, com aviso).
- Seletores mudam; o produto cai para manual e declara o estado.
- `initiatorDomains` indisponível para origens de extensão no Chrome atual.
