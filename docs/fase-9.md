# Fase 9 — API Cloud opcional

Data: 2026-12-02 · v4.18.1

## Matriz

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 9.1 | Reaproveitar o gateway existente, chaves só no backend | `server/gateway.mjs` + `api/gateway.js`; nenhuma chave no cliente | PASS (código) |
| 9.2 | Extensão fala com o gateway por HTTPS | `gateway-client.js` usa `fetch` para a URL configurada; domínio em `optional_host_permissions` | PASS (código) |
| 9.3 | Token do operador criptografado | `src/core/keys.js` (AES-GCM/PBKDF2 310k) reutilizável para o token; UI de token ainda não existe | PARTIAL |
| 9.4 | Zero Cost Lock também no gateway | `server/gateway.mjs` bloqueia sem provedor configurado; `/api/health` responde `unconfigured` | PASS |
| 9.5 | Sem quebrar o site | site em produção 200 e E2E 15/15; gateway opcional | PASS |
| 9.6 | Documentar ativação | `docs/deploy.md` + `docs/extensao.md` (env `DZ23_ACCESS_TOKEN` e chave do provedor) | PASS |
| 9.7 | Preview ou BLOCKED | env da Vercel não configurada neste ambiente | BLOCKED_BY_EXTERNAL_DEPENDENCY |
| 9.8 | Extensão usando o gateway de ponta a ponta | exige env + token do dono | NOT_TESTED |

## Como ativar (quando o dono puder)

1. Na Vercel, definir `DZ23_ACCESS_TOKEN` e a chave do provedor (ex.:
   `GROQ_API_KEY` ou `OPENROUTER_API_KEY`).
2. Redeployar; `GET /api/health` deve deixar de responder `unconfigured`.
3. Na extensão, Ajustes → Gateway: colar URL e token; o token fica no cofre
   local e é enviado só para o domínio do gateway.
4. Testar uma chamada curta; conferir custo no painel do provedor.

## Não testado

- Chamada real pelo gateway sem env configurada (bloqueado por definição).
- Rotação/expiração do token e limite de gasto no servidor em produção.
- Fluxo de UI de token (não implementado; `keys.js` pronto).
