# Matriz de requisitos e evidências

Data: 2026-12-02 · alvo: `dist/` gerado por `npm run build` (digest no fim).

| REQ | Descrição | Critério de aceitação | Evidência | Estado | Artefato |
|---|---|---|---|---|---|
| R01 | Catálogo de 24 plataformas | 24 ids únicos, URL https, `origin` coerente | `npm test` �?' catalog 5/5; build imprime `provedores: 24` | PASS | `src/core/catalog.js` |
| R02 | Schema de automação válido | `validateCatalog()` vazio; build falha se inválido | build aborta com issues; teste injeta catálogo quebrado e detecta | PASS | `scripts/build.mjs` |
| R03 | Motor de automação na página | escrever, enviar e capturar em site real | não executado (exige login nas 24) | NOT_TESTED | `src/content/inject.js` |
| R04 | Captura: limpeza, escolha, estabilidade | testes de `stripUiNoise`, `pickBestAnswer`, `isStable` | `npm test` �?' extract 9/9 | PASS | `src/core/extract.js` |
| R05 | Comparador multipainel | 24 chips, painéis = seleção, chip alterna painel, validação de prompt vazio | E2E 4 PASS | PASS | `src/ui/compare.*` |
| R06 | Plano B em abas | abre aba e devolve resposta | implementado; não exercitado ponta a ponta | NOT_TESTED | `background.js` (`mode: tabs`, `CS_HELLO`) |
| R07 | DNR com escopo mínimo | 24 regras, somente `sub_frame`, somente remoção de header | E2E inspeciona `getSessionRules()` via service worker | PASS | `background.js#prepareTab` |
| R08 | Cliente BYOK nos 3 protocolos | URL, headers e corpo corretos; SSE e corpo único parseados | `npm test` �?' analyze 11/11 | PASS | `src/core/analyze.js` |
| R09 | Chamada real ao provedor | 1 requisição com chave do usuário | não executado (sem chave nesta sessão) | NOT_TESTED | �?" |
| R10 | Modelos de análise | 4 templates, `{input}` obrigatório, id inválido cai no default | `npm test` �?' prompts 5/5 | PASS | `src/core/prompts.js` |
| R11 | Métricas GEO | menção com limite de palavra, tom com negação, Wilson, citações | `npm test` �?' geo 8/8 | PASS | `src/core/geo.js` |
| R12 | Tela GEO | estado vazio e tabela por plataforma | E2E cobre estado vazio; tabela com dados não exercitada | PARTIAL | `src/ui/report.*` |
| R13 | Histórico e export sem segredo | merge por id, export sem chave, import validado | `npm test` �?' store 6/6 | PASS | `src/core/store.js` |
| R14 | Persistência em IndexedDB | gravar e reler execução no navegador | não exercitado no E2E | NOT_TESTED | `src/core/store.js` |
| R15 | Build determinístico | dois builds �?' mesmo digest | duas execuções �?' `06d10a8e�?�` igual; confirmado antes do E2E | PASS | `scripts/build.mjs` |
| R16 | Portão de segurança | sem `eval`, `new Function`, `innerHTML`, `http://`; manifest MV3 | `npm run lint` �?' `lint ok: 17 arquivos` | PASS | `scripts/lint.mjs` |
| R17 | E2E em Chromium real | extensão carrega, telas montam, console limpo | `node e2e/extension.mjs` �?' 14 PASS, 0 FAIL | PASS | `e2e/extension.mjs` |
| R18 | Acessibilidade | labels, foco visível, `aria-live`, contraste | inspeção manual das telas; sem axe | PARTIAL | `src/ui/*.css` |
| R19 | Documentação | arquitetura, threat model, limitações | arquivos presentes | PASS | `docs/` |
| R20 | Backend local sobe e responde | `npm run server` + `/healthz` 200 | smoke HTTP: `healthz ok`, `register`, `me`, `sync`, `plans` | PASS | `server/index.js` |
| R21 | Conta por e-mail | registro, login, logout, `/v1/me`; senha scrypt e sessão bearer | 10 testes de servidor + 6 de cliente | PASS | `server/auth.js`, `src/core/account.js` |
| R22 | Sync isolado por usuário | A grava, B não lê | teste `sync grava, le e isola usuarios` | PASS | `server/app.js` |
| R23 | Cota com 429 | 21ª chamada recusa sem tocar no provedor | teste `quota esgotada` + `analysis` com cota | PASS | `server/app.js` |
| R24 | Proxy de análise em streaming | repassa SSE e consome 1 crédito no sucesso | teste com upstream stub (`"content":"oi"`) | PASS | `server/app.js` |
| R25 | Deploy Vercel (gateway + KV) | `/v1/*` e `/healthz` na Vercel; KV persiste entre instâncias | `https://arena.dz23.com.br/healthz` 200 com HTTPS; `/v1/plans` e `/v1/auth/register` 200; KV ainda ausente (`storage: memory`) | PARTIAL | `api/`, `vercel.json` |
| R26 | Assinatura Pro no Stripe | checkout/portal criam sessão; webhook assinado eleva e derruba plano | 8 testes: HMAC válido/inválido/expirado, upgrade/downgrade via webhook, 503 sem chave, URL de checkout | PASS | `server/billing.js` |
| R27 | Cobrança no painel da extensão | botão Assinar Pro / Gerenciar assinatura conforme plano | botões ligados ao backend; clique não exercitado no E2E | PARTIAL | `src/ui/options.js` |
| R28 | Agendador com e-mail | tarefa agendada roda e envia e-mail | UI + alarme de 5 min no E2E; envio por e-mail testado só com provedor mock | PARTIAL | `src/core/scheduler.js`, `server/mailer.js` |
| R29 | Remote Search | parear celular, receber busca cifrada, responder | relay + ECDH/AES-GCM + cliente testados (10 testes); E2E conecta a UI ao relay e gera ticket; execução de busca pelo celular não exercitada ponta a ponta | PARTIAL | `relay/`, `src/core/remote*.js`, `ui/remote.*` |
| R30 | Verificação das plataformas | saber quais sites realmente têm composer | sonda real: 15/24 composer-ok, 6 login, 2 captcha, 1 domínio morto; flags `verified` atualizadas por evidência | PASS | `e2e/verify-sites.mjs`, `docs/evidence/site-verification.json` |

## Níveis de maturidade (§19)

| Nível | Resultado | Evidência |
|---|---|---|
| Código implementado | **sim** | 58 arquivos em `dist/`, 266,6 KB |
| Build aprovado | **sim** | `npm run build` �?' `dist pronto` + `build-report.json` |
| Testes aprovados | **sim** | 128 unidade + 30 E2E, 0 falhas |
| Homologação concluída | **não** | automação em site real e provedor real não exercitados; sem revisão independente |
| Produção verificada | **não** | sem deploy; distribuição por pasta/zip |

## Status de entrega

**PARTIAL** �?" o núcleo é verificável e está verde; o que depende de conta/sessão do
dono permanece `NOT_TESTED`, declarado em `docs/limitacoes.md`.

## Reproduzir

```powershell
npm ci
npm run lint
npm test
npm run build
npm run e2e        # precisa de Chromium do Playwright
cat dist/build-report.json
```
