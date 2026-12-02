# Fase 1 — Arquitetura e permissões

Data: 2026-12-02 · v4.8.0

## Matriz

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 1.1a | `app.html` é a UI e o orquestrador (debate fora do SW) | `src/app.js` + `core/orchestrator.js`; debate executado na página | PASS |
| 1.1b | `background.js` roteia mensagens, registra regra por aba e guarda respostas | `extension-src/background.ts` | PASS |
| 1.1c | Content scripts preenchem/enviam/leem | `extension-src/content.ts`; E2E 3 provedores reais | PASS (contas logadas: NOT_TESTED) |
| 1.1d | Popup de atalho | `extension/popup.html/js/css`; E2E “popup salva o rascunho” | PASS |
| 1.2a | Permissões fixas `storage` + `unlimitedStorage` | manifesto; teste de contrato | PASS |
| 1.2b | `host_permissions` só do catálogo Web, sem `<all_urls>` | 30 origens geradas; teste | PASS |
| 1.2c | `optional_host_permissions` para APIs, Ollama e gateway | manifesto com OpenRouter/Gemini/Groq/Cerebras/Mistral/DeepSeek/OpenAI/Anthropic/HF/gateway/`localhost:11434` | PASS |
| 1.2d | `declarativeNetRequestWithHostAccess` opcional | mantido **fixo** porque o modo de painéis é o padrão visual aprovado | PARTIAL (desvio documentado) |
| 1.2e | Sem `cookies`, `tabs`, `history`, `identity`, `scripting` | manifesto + lint + teste | PASS |
| 1.2f | Domínio de provedor personalizado pedido em runtime | `background.ts` `permissions.request`; falta wildcard opcional para qualquer domínio | PARTIAL |
| 1.3 | CSP sem inline/eval e sem estilo inline | manifesto + lint + testes | PASS |

## Desvios declarados

- **DNR fixo**: a especificação original previa `declarativeNetRequestWithHostAccess`
  opcional; o adendo visual tornou os painéis embutidos o modo padrão, então a
  permissão fica fixa. O escopo é por aba (`tabIds`) e `sub_frame`.
- **Provedor personalizado**: a permissão de host é pedida em runtime, mas o
  Chrome exige que a origem esteja declarada em `optional_host_permissions`. Para
  domínio arbitrário isso exigiria um curinga opcional; hoje o provedor novo
  funciona em aba e o iframe depende de a origem estar coberta.

## Não testado

- Fluxo real de `permissions.request` para um domínio novo (diálogo do Chrome).
- Instalação em Edge (mesmo manifest, não exercitado).
