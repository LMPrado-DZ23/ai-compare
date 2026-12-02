# Auditoria externa — confronto com o HEAD

Data: 2026-12-02 · commit de código auditado: `13aca96` · commits posteriores são documentais.

## Classificação

| Achado da auditoria | Classificação | Evidência |
|---|---|---|
| `extension/rules.json` removia XFO/CSP de qualquer site | **ALREADY_FIXED** | arquivo não existe; regras de sessão com `tabIds` em `extension-src/background.ts` |
| Remoção de CSP/XFO para iframes | **PARTIAL (por desenho)** | só `sub_frame`, só na aba registrada, modo opt-in; provedores mantêm proteção nas demais abas |
| Remoção de COOP/COEP | **NOT_REPRODUCED** | nenhuma ocorrência no código atual |
| Falsificação de `Sec-Fetch-*` | **CONFIRMED → FIXED** | `requestHeaders` removido em `4bb221e`; teste agora exige ausência |
| Regra dinâmica global de XFO/CSP para domínio personalizado | **CONFIRMED → FIXED** | `updateDynamicRules` removido; provedor personalizado usa aba |
| `postMessage` com `targetOrigin` curinga | **NOT_REPRODUCED** | `compare.js` usa `providerOrigin(provider)`; `content.ts` valida origem e `window.parent` |
| Heap OOM em `tests/schema.test.mjs` | **NOT_REPRODUCED** | 14/14 em ~3,3 s; suíte completa 266/266 |
| Lint 26 arquivos / 102 testes | **ALREADY_FIXED** | 48 arquivos, 0 avisos; 266 testes |
| Contagens 24 / 30 IAs | **ALREADY_FIXED** | catálogo 37; motor até 64; 9 painéis é limite visual |
| Gateway não configurado no deploy | **BLOCKED_BY_EXTERNAL_DEPENDENCY** | `/settings` sem chaves; modo assistido ativo |
| Missão real com IAs/contas | **BLOCKED** | sem sessões autenticadas neste ambiente |
| 10 modos de consenso com comportamento próprio | **PARTIAL** | motor tem os 10 modos e testes de diferença; homologação real não executada |
| Eliminar copiar/colar | **PARTIAL / NOT_TESTED** | compositor → workspace → `startDebate`; envio real nos provedores não testado |
| Chat principal como entrada | **PARTIAL** | compositor único + transcript do debate; intervenções no meio da missão não implementadas |
| Seleção dinâmica de IAs | **PARTIAL** | 3 modos funcionais; busca, modalidade, modelo, fallback, equipes salvas e persistência pendentes |
| Memória por projeto | **PARTIAL** | persistida e injetada; documentos/evidências e backup pendentes |
| Anexos | **PARTIAL** | texto; PDF/DOCX/imagens não suportados |
| Fila/checkpoints/idempotência | **PARTIAL** | checkpoint e retomada existentes; fila persistente e cotas pendentes |
| Pix | **PARTIAL** | CRC `8FF0`, copiar e abrir/fechar testados; salvar imagem e leitura física por app não exercitados |

## Comandos executados

- `node --test tests/schema.test.mjs` → 14/14, sem OOM.
- `npm run check` → CHECK=0 (lint, typecheck, 266 testes, build).
- `node e2e/run.mjs` → 21/21 (site).
- `node scripts/lint.mjs` → 48 arquivos, 0 avisos.

## Correções desta rodada

1. Removida a falsificação de `Sec-Fetch-Dest/Site/Mode` das regras DNR.
2. Removida a regra dinâmica que retirava XFO/CSP globalmente para domínios personalizados.
3. Teste de contrato atualizado para exigir a ausência dessas modificações (não afrouxado).

## Não testado / bloqueado

- Contas Web reais (ChatGPT, Claude, Gemini, DeepSeek) e APIs reais.
- Gateway Vercel sem chaves (BLOCKED_BY_EXTERNAL_DEPENDENCY).
- Leitura física do QR Pix por aplicativo bancário.
- Matriz de compatibilidade real dos 37 provedores (apenas catálogo/alcance).

## Correcoes adicionais (HEAD seguinte)

- **10 modos de consenso**: `CONSENSUS_MODES` passou de 4 para 10 (devil, audit, brainstorm, experts, competition, super), alinhado a `DEBATE_MODES`; teste garante os 10 ids.
- **Consistencia do catalogo**: teste compara catalogo (37), `extension/config/providers.json`, `host_permissions` e versao do manifest com `package.json` — impede a divergencia 24/30/37.
- **Regressao de seguranca**: teste exige ausencia de `Sec-Fetch`, `updateDynamicRules`, COOP/COEP e `main_frame`; exige `tabIds`, `SUB_FRAME`, origem explicita no `postMessage` e checagem de origem no content script.
- Suite: 266 testes; CHECK=0.

## Gateway (P0) — codigo e testes

- Preflight CORS adicionado ao handler Vercel (OPTIONS 204 + ACAO; cabecalhos Authorization/Content-Type).
- `tests/gateway-handler.test.mjs`: 401 sem token, 405 metodo invalido, 413 corpo grande, 429 com Retry-After, GET autenticado sem vazar chaves.
- Auth fail-closed, allowlist fixa, Zero Cost Lock, timeout, 429/5xx e rate limit ja cobertos em `tests/gateway.test.mjs`.
- Deploy real continua **BLOCKED_BY_EXTERNAL_DEPENDENCY** (sem chaves na Vercel).
