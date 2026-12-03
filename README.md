# Arena

Extensão Chrome (MV3) que manda a mesma pergunta para 24 IAs, captura as respostas
lado a lado e analisa o conjunto com a **sua** chave de API. Inclui um módulo de
**GEO** (como as IAs falam de uma marca).

Backend em produção: **https://ai-compare-replica.vercel.app** (domínio rena.dz23.com.br pendente de mover na Vercel). Alvo final: **https://arena.dz23.com.br**
Reconstrução própria das capacidades do AI Compare 5.2.5 (análise em
`../ai-compare-rea/relatorio.md`) — sem copiar código, sem servidor do fornecedor.

## O que tem

| Recurso | Como funciona |
|---|---|
| 24 plataformas | catálogo declarativo em `core/catalog.js`: passos, captura e link de share por site |
| Automação | content script executa o plano: espera, escreve, dispara eventos, envia (botão/Enter/form) e observa até estabilizar |
| Comparação | painéis embutidos (iframe) ou em abas, com status por plataforma |
| Análise | 4 modelos de prompt + 8 agentes; OpenAI-compat, Anthropic ou Gemini, chave local |
| GEO | menção de marca, posição, tom, citações e taxa com intervalo de Wilson |
| Histórico | IndexedDB, export/import JSON sem a chave |
| Favoritos | execuções salvas, lista na sidebar da home |
| Remote Search | celular pareia por relay WebSocket e pede busca; frames cifrados (ECDH + AES-GCM) |
| Agendador | tarefa local roda no alarme e pode enviar resumo por e-mail |
| Enquadramento | libera XFO/CSP **só** na aba do comparador e **só** em `sub_frame` |

## Instalar

```powershell
npm install
npm run build          # gera dist/ (determinístico)
```

1. `chrome://extensions` → modo desenvolvedor → **Carregar sem compactação**
2. escolha `dist/`
3. clique no ícone → abre a home

Para a análise: **Configurações** → URL base + modelo + chave → **Testar conexão**.

## Scripts

```powershell
npm test               # 112 testes de unidade (node:test), sem dependências
npm run lint           # sintaxe + portões de segurança (eval, innerHTML, http://)
npm run build          # dist/ + build-report.json com digest
npm run e2e            # carrega a extensão em Chromium real e exercita as telas
npm run check          # lint + test + build
```

## Estrutura

```
src/
  background.js        service worker: jobs, DNR, análise em streaming
  content/inject.js    automação na página (script clássico, sem imports)
  core/catalog.js      24 plataformas (dados)
  core/handlers.js     validação e plano dos passos
  core/extract.js      limpeza, escolha e estabilidade da resposta
  core/analyze.js      cliente BYOK dos 3 protocolos
  core/agents.js       8 papéis de agente
  core/prompts.js      modelos de análise
  core/geo.js          métricas de visibilidade de marca
  core/store.js        settings, histórico, favoritos, export/import
  core/brand.js        marca e domínio (fonte única)
  core/api.js          contrato do backend (arena.dz23.com.br)
  ui/                  home, comparador, configurações, histórico, GEO
scripts/               build e lint
e2e/                   teste de extensão real
docs/                  arquitetura, threat model, matriz, limitações, plano 100%
```

## Backend (P4 em andamento)

`server/` roda local sem dependências; `api/` expõe o mesmo app na Vercel.

```powershell
npm run server          # http://localhost:8787
curl http://localhost:8787/healthz
```

| Rota | O que faz |
|---|---|
| `GET /healthz` | status, versão, tipo de storage |
| `POST /v1/auth/register` / `login` / `logout` | conta por e-mail + senha (scrypt, sessão bearer) |
| `GET /v1/me` | usuário, plano e cota |
| `GET/PUT /v1/sync` | sync de favoritos/settings por usuário |
| `GET /v1/plans` / `GET /v1/usage` | planos e consumo |
| `POST /v1/analysis` | proxy de análise com cota (chave fica no servidor) |
| `POST /v1/billing/checkout` / `portal` | assinatura Pro no Stripe (503 sem chave) |
| `POST /v1/billing/webhook` | assinatura conferida (HMAC + tolerância); eleva/derruba plano |

Deploy: `docs/deploy-vercel.md` (DNS `ns1/ns2.vercel-dns.com`, KV para persistir).
Sem KV o gateway sobe em memória e o health responde, mas nada persiste.

## Estado honesto

- **Testado**: 112 testes de unidade, build determinístico, E2E 22/22 carregando a
  extensão em Chromium (home, 24 modelos, 8 agentes, favoritos, comparador, opções,
  GEO, console limpo).
- **Não testado**: automação em site real com conta logada (precisa de sessão sua);
  seletores são candidatos e vão apodrecer; upload de arquivo; timeline/share;
  backend e cobrança (fases P4–P6).

Detalhes em [`docs/limitacoes.md`](docs/limitacoes.md), plano em
[`docs/PLANO-100.md`](docs/PLANO-100.md) e níveis em
[`docs/matriz-requisitos.md`](docs/matriz-requisitos.md).
