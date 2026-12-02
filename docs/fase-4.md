# Fase 4 — Participantes Web

Data: 2026-12-02 · v4.18.0

## Matriz

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 4.1 | Preencher, enviar e ler na conta Web | `extension-src/content.ts`: espera o campo (8 s), preenche textarea/contenteditable, clica em enviar, aguarda resposta estável (120 s) | PARTIAL — iframes reais carregam (E2E); enviar/ler com conta logada: NOT_TESTED |
| 4.2 | Fechar cookies/onboarding antes do envio | `dismissOverlays` (seletores por adapter) + `dismissConsent` (OneTrust/Cookiebot, texto Recusar/Aceitar, fechar diálogo) no load e antes de enviar | PASS (banner do Claude deixou de cobrir o painel no E2E) |
| 4.3 | Estados por participante | `carregando`/`pronto`/`recusou iframe`/`enviando`/`aguardando`/`resposta capturada`/`manual` no workspace e compare | PASS |
| 4.4 | Login detectado, sem tocar em credenciais | `loginMarker` no adapter → status `precisa de login`; nenhum acesso a cookie/senha | PASS (código); com login real: NOT_TESTED |
| 4.5 | Limite/captcha | `limitMarker` → status de limite e fallback manual | PASS (código); real: NOT_TESTED |
| 4.6 | Nova conversa por missão | botão “Nova conversa” recarrega a URL base do provedor | PASS |
| 4.7 | Timeout sem espera infinita | campo 8 s; resposta 120 s; `DZ23_STATUS failed` com motivo | PASS |
| 4.8 | Sessão normal do navegador | iframes usam o perfil do Chromium no E2E (sem cookies manipulados) | PASS |
| 4.9 | Debate com 3 contas reais | exige o dono | BLOCKED_BY_EXTERNAL_DEPENDENCY |
| 4.10 | Modo padrão “abas orquestradas” | adendo visual tornou painéis embutidos o padrão; abas continuam disponíveis | PARTIAL (desvio declarado) |

## O que o content script faz

1. Só age em iframe (`window.top !== window.self`).
2. Aceita `DZ23_ASK` apenas da origem `chrome-extension://<id>` e de
   `window.parent`.
3. Fecha banners, verifica login/limite, espera o campo, digita com eventos
   reais, clica em enviar se `submit`.
4. Aguarda texto estável (2 leituras) e devolve `DZ23_ANSWER`.
5. Falha vira `DZ23_STATUS failed` com motivo — nunca silêncio.

## Não testado

- Login/captcha reais e limite de uso de cada provedor.
- Preenchimento em produção com 3 contas simultâneas.
- Reuso de conversa entre rodadas (hoje abre nova conversa por missão).
- Throttling de abas em segundo plano.
