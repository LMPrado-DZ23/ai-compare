# Matriz de requisitos — extensão MV3 (v4.0.0)

Legenda: **PASS** (verificado com comando/saída), **PARTIAL** (implementado, com
limite declarado), **NOT_TESTED** (não exercitado), **N/A**.

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| REQ-01 | Build gera site (`dist/`) e extensão (`dist-extension/`) sem duplicar o app | `npm run build` → `BUILD OK — dist/ 70 arquivos` + `BUILD EXTENSION OK — 118 entradas` | PASS |
| REQ-02 | Extensão tem `app.html` (mesmo app) e o ícone abre essa página | `manifest.action` sem `default_popup`; `background.ts` `chrome.action.onClicked` → `tabs.create(app.html)`; E2E abre `app.html` | PASS |
| REQ-03 | App também disponível como side panel | `manifest.side_panel.default_path = app.html`; `sidePanel.setPanelBehavior` | PARTIAL (abertura manual no navegador não testada) |
| REQ-04 | Detecta ambiente: extensão embute, site mantém “Abrir chat” | `src/lib/platform.js` (`IS_EXTENSION`); E2E: 3 iframes na extensão e 0 no site | PASS |
| REQ-05 | Painéis com iframe, status, recarregar, abrir em aba, expandir | `src/ui/views/workspace.js`; E2E conta 3 iframes e status | PASS |
| REQ-06 | Grade 1–4 colunas e limite de 12 painéis | `compare.html` + `columns`; `LIMITS.panels=12` (teste de schema) | PASS |
| REQ-07 | Permissões mínimas e hosts gerados do catálogo | `manifest.permissions` = declarativeNetRequest, storage, sidePanel, scripting; `host_permissions` = 30 origens; teste `manifesto MV3...` | PASS |
| REQ-08 | Sem `<all_urls>` | lint + teste de manifesto | PASS |
| REQ-09 | CSP `frame-src` só dos provedores embutíveis | `content_security_policy` gerada; teste percorre `supportIframe` | PASS |
| REQ-10 | DNR remove XFO/CSP apenas em `sub_frame` | `rules.json` `resourceTypes:["sub_frame"]`; teste negativo: `chatgpt.com` topo responde com `x-frame-options=true csp=true` | PASS |
| REQ-11 | DNR limitada por `initiatorDomains` da extensão | Chrome não casa `initiatorDomains` com `chrome-extension://`; removido após teste (frames não carregavam). Escopo efetivo: `requestDomains` + `sub_frame` | PARTIAL (desvio documentado) |
| REQ-12 | Provedor personalizado pede permissão e cria regra dinâmica | `background.ts` `chrome.permissions.request` + `updateDynamicRules`; sem teste de UI | PARTIAL (iframe bloqueado pela CSP estática → abre em aba) |
| REQ-13 | Content script só age em iframe e valida origem | `content.ts` `window.top===self`, `event.origin===PARENT_ORIGIN`, `event.source===parent`; teste de fonte + E2E origem forjada ignorada | PASS |
| REQ-14 | Protocolo ASK/STATUS/ANSWER com `targetOrigin` explícito | `protocol.ts` + `postMessage(..., PARENT_ORIGIN)`; testes de parse | PASS |
| REQ-15 | Adaptadores iniciais: ChatGPT, Claude, DeepSeek, Gemini | `adapters.ts`; teste `adaptadores dos quatro...` | PASS (seletores; preenchimento real por provedor NOT_TESTED) |
| REQ-16 | Falha não é silenciosa: status `failed` + envio manual | `content.ts` posta `failed` com motivo; painel mostra “manual: …” | PARTIAL (mensagem verificada por código, não por UI real) |
| REQ-17 | Respostas capturadas alimentam Histórico/Consensus | app escuta `DZ23_ANSWER` e grava sessão (`silent`); compare envia ao SW e o app drena no boot | PARTIAL (não validado ponta a ponta com resposta real) |
| REQ-18 | Config remota versionada, validada por zod, com fallback | `config/providers.json` + `config.ts`; testes de schema, fallback e cache | PASS |
| REQ-19 | Sem eval/new Function; JSON é só dado | lint/testes varrem `extension-src` e `dist-extension` | PASS |
| REQ-20 | Modo lote sequencial | `compare.js` fila + `runBatch`; E2E abre lote e valida UI | PARTIAL (execução completa não rodada) |
| REQ-21 | TypeScript strict | `npm run typecheck` (tsc strict, `noUncheckedIndexedAccess`) → 0 erros | PASS (só a camada `extension-src`; app compartilhado segue JS) |
| REQ-22 | E2E com extensão carregada: cada iframe no domínio correto | `node e2e/extension.mjs` → `frames de provedor carregados: 3 (chatgpt.com, claude.ai/login, chat.deepseek.com)` | PASS |
| REQ-23 | Teste negativo de headers no site | `chatgpt.com: x-frame-options=true csp=true` | PASS |
| REQ-24 | postMessage de origem não permitida é ignorado | E2E “origem forjada” sem captura nem toast | PASS |
| REQ-25 | Regressão do site na Vercel | E2E abre `https://dz23-ai-compare.vercel.app/`, título Workspace, 0 iframes, sem erro de página | PASS |
| REQ-26 | Sem cookies/senha/token no código | nenhuma permissão `cookies`/`clipboardRead`; grep de `document.cookie` no content | PASS |
| REQ-27 | Teclado/foco/aria nos painéis | iframes com `title`, botões com `aria-label`, foco visível no CSS | PARTIAL (auditoria de teclado não executada) |

## Comandos usados

```bash
npm ci
npm run check          # lint + typecheck + 120 testes + build
node e2e/run.mjs       # 13 cenários do site
node e2e/extension.mjs # 6 cenários da extensão (Chromium real)
node e2e/live.mjs https://dz23-ai-compare.vercel.app/
```

## Não testado

- Preenchimento e leitura de resposta em cada provedor com conta logada (captcha,
  Cloudflare, login).
- Conclusão de um lote completo com respostas reais.
- Abertura do side panel em versões distintas de Chrome/Edge.
- Iframe de provedor personalizado (CSP estática impede; abre em aba).
