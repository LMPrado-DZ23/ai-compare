# Revisão final (Fase 10)

Data: 2026-12-02 · versão 4.18.0 · modalidade: **AUTO-REVISÃO** (sem subagente
independente nesta sessão). Cada item traz o comando e a saída.

## Evidência executada

| Verificação | Comando | Resultado |
|---|---|---|
| Sem `eval`/`new Function` em código de app/extensão | `Select-String src/**.js, extension-src/*.ts` | **nenhum** |
| Sem `innerHTML` no JS da extensão | `popup.js`, `compare.js`, `extension-src/*.ts` | **nenhum** |
| Sem token/chave no código | busca por `vck_`, `sk-…`, `VERCEL_TOKEN=` em `src`, `extension-src`, `extension/*.js` | **nenhum** |
| Content script valida origem e fonte | `content.ts` | `event.origin !== PARENT_ORIGIN`, `event.source !== window.parent`, `window.top === window.self` |
| `targetOrigin` explícito | `content.ts` / `app.js` | `postMessage(msg, PARENT_ORIGIN)` e origem do provedor |
| DNR restrita | `background.ts` | `updateSessionRules` + `tabIds`, `sub_frame`, domínios do catálogo, só XFO/CSP/CSP-RO |
| COOP/COEP intactos | `background.ts` | nenhuma remoção `cross-origin-*` |
| Chaves não vazam | `keys.js` + teste | payload não contém texto claro; export não inclui chaves |
| Testes e E2E | `npm run check`, E2E | **231 testes**, site 17/17, extensão 10/10 |

## Riscos residuais (declarados)

1. **Automação Web** depende de seletores de terceiros e pode contrariar termos de
   uso; falha cai para manual com causa explícita. Decisão do dono, registrada no
   ADR 0004.
2. **`tabIds` ≠ `initiatorDomains`**: o escopo é a aba da extensão, não a origem;
   outra aba não é afetada, e o topo do site mantém headers (teste negativo).
3. **Provedor que recusa iframe** (Gemini etc.) fica em aba; não é forçado.
4. **Confiança no conteúdo**: respostas são DADO, JSON é validado, mas nenhum
   modelo é imune a injeção de prompt; a revisão independente automática (6.4)
   ainda não existe.
5. **Chaves locais**: cofre AES-GCM/PBKDF2 testado, mas a UI de desbloquear/
   apagar ainda não existe; sem chave real, API Local continua `BLOCKED`.
6. **Sem teste real com contas Web**: ferramenta não foi exercitada ponta a ponta
   com login/captcha; `NOT_TESTED` explícito na matriz.
7. **Axios de rede/CORS por provedor** não documentados com fonte ainda; não
   inventados.
8. **Dependências**: `zod`/`esbuild`/`typescript`/`@types/chrome` só em
   desenvolvimento/build; app e extensão publicados não têm dependência de
   runtime de terceiros.

## O que a revisão NÃO cobre

- Auditoria de dependências por CVE (sem `npm audit` executado nesta sessão).
- Teste de penetração real contra páginas de provedores.
- Revisão independente por outro agente (declarada AUTO-REVISÃO).

## Conclusão

Não há achado crítico no código revisado por comando. O que impede declarar
"homologado" é ausência de teste real com as contas do dono e das chaves de API,
além das pendências de UI já listadas na matriz (`docs/matriz-requisitos.md`).
