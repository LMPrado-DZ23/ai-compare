# Handoff técnico — DZ23 AI Compare

Versão 4.23.0 · repo `LMPrado-DZ23/ai-compare` · site
`https://dz23-ai-compare.vercel.app/`

## O que é

Extensão MV3 + site estático que abrem várias IAs reais lado a lado (contas já
logadas no navegador) e um orquestrador que conduz
`PROPOSAL → CRITIQUE → REBUTTAL → SYNTHESIS → VOTE`, com réplica, objeções,
votação sem auto-voto, placar e retomada de missão.

## Mapa do código

| Caminho | Papel |
|---|---|
| `src/app.js` | shell, rotas (hash na extensão), ações, ponte postMessage, debate |
| `src/core/debate.js` | motor puro de 5 etapas, 10 modos, crítica/réplica/voto |
| `src/core/orchestrator.js` | laço, transporte injetável, retry de JSON, resume |
| `src/core/checkpoint.js` | passos `pending/sent/answered/skipped`, conflito |
| `src/core/budget.js` | Zero Cost Lock (FREE_VERIFIED/PAID/UNKNOWN, reservas) |
| `src/core/catalog.js` | export/import/merge do catálogo personalizado |
| `src/core/compatibility.js` | classificação por plataforma (verificado/não testado) |
| `src/data/providers.js` | 30 plataformas + flags de iframe/URL/adaptador |
| `extension-src/content.ts` | preenche/envia/ler no iframe; origem exata |
| `extension-src/background.ts` | regra DNR de sessão por aba, respostas, hosts |
| `extension/adapters.json` | seletores por host (dado, validado no build) |
| `extension/compare.html/js` | grade `?q=&sites=&columns=`, lote |
| `extension/popup.*` | atalho (prompt + abrir workspace) |
| `scripts/build.mjs` / `build-extension.mjs` | dist/ (site) e dist-extension/ |
| `docs/` | ADR, threat model, fases, catálogo, matriz, testes, privacidade |

## Rodar

```bash
npm ci
npm run check                 # lint + tsc strict + 259 testes + build
npm run dev                   # site local (gateway mock)
node e2e/run.mjs              # 21 cenários do site
node e2e/extension.mjs        # 10 cenários com extensão carregada (precisa display)
npm run build:extension       # dist-extension/ para carregar sem compactação
```

## Decisões que não devem regredir

1. **Segurança do iframe**: regra de sessão com `tabIds`, só `sub_frame`, só
   domínios do catálogo, sem COOP/COEP, sem `main_frame`; página externa não
   carrega nem comanda (E2E).
2. **Origem no content script**: `event.origin === chrome-extension://<id>` e
   `event.source === window.parent`; nunca `targetOrigin: '*'`.
3. **Autor da síntese não vota**; objeção bloqueante não cai por maioria.
4. **Nada é reenviado sozinho** ao retomar: conflito exige decisão.
5. **Sem segredos** em repo, exportação, log ou mensagem para content script.

## Pendências e como continuar

| Pendência | Onde | Como provar |
|---|---|---|
| Preencher/enviar/ler com contas reais | `content.ts` | teste manual com 3 contas; capturar resposta |
| API Local + chaves cifradas | novo `src/core/keys.js` + UI Ajustes | WebCrypto AES-GCM/PBKDF2 ≥310k, teste de não vazamento |
| Orçamento ligado à chamada | `orchestrator.js` + `budget.js` | reservar antes, commit depois, teste concorrente |
| Verificação de fatos | `debate.js` (6.3) | fonte + data na síntese |
| Axe/WCAG e divisores | `assets/app.css` | axe sem violações sérias; drag testado |
| 6/9 painéis com 6+ IAs | workspace | screenshots 1366/1920/2560 |
| Gateway configured | Vercel env | `/api/health` = configured |
| Publicação na store | pacote à parte | revisão humana |

## Bloqueios externos

- Contas Web do dono (login/captcha/limite) para o teste ponta a ponta.
- Chaves de API para a modalidade API Local.
- Variáveis na Vercel para o gateway.
- Conta paga na Chrome Web Store (não publicar sem autorização).
