# DZ23 AI Compare

**Um prompt. Várias IAs. Uma decisão.**

Workspace para comparar respostas de ChatGPT, Gemini, Claude, Grok, DeepSeek,
Qwen e mais 26 serviços — com registro assistido, comparação lado a lado,
Consensus Engine com revisão cega e execução paralela opcional por gateway.

[![CI](https://github.com/LMPrado-DZ23/ai-compare/actions/workflows/ci.yml/badge.svg)](https://github.com/LMPrado-DZ23/ai-compare/actions/workflows/ci.yml)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-c8f14e.svg)](LICENSE)
[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/LMPrado-DZ23/ai-compare)

![Tela do workspace](docs/screenshot-workspace.png)

## O que ele faz

| Recurso | Como funciona |
|---|---|
| **Workspaces** | Separe contextos (produto, estudo, cliente). Cada um tem seus painéis e histórico. |
| **Painéis de IA** | Até 12 IAs por workspace. “Abrir chat” leva ao site oficial com a sua sessão. |
| **Prompt universal** | Escreva uma vez, copie para cada IA e registre a resposta real. |
| **Comparador** | Respostas lado a lado, progresso, prompt de debate e exportação em Markdown, CSV ou JSON. |
| **Consensus Engine** | Propostas independentes → revisão cega → síntese → votação. Resultado `CONSENSUS` ou `PARTIAL`, com trilha de evidências. |
| **Gateway opcional** | Executa o mesmo prompt em vários modelos de uma vez, com chaves no servidor e token do operador. |
| **Biblioteca** | 8 modos de raciocínio + 8 modelos prontos + seus próprios prompts. |
| **Privacidade** | Sem conta, sem analytics, sem cookie de rastreamento. Dados no seu navegador. |
| **PWA** | Instalável, com shell offline e ícones próprios. |
| **Extensão Chrome/Edge** | **Painéis embutidos lado a lado** (até 4 IAs), abas ou grade de janelas; prompt único e “Enviar a todos”. |

## Requisitos

- Node 20+ (só para desenvolvimento e build; o site em si não tem dependências).
- Chrome, Edge, Firefox ou Safari recente.

## Rodar localmente

```bash
git clone https://github.com/LMPrado-DZ23/ai-compare.git
cd ai-compare
npm ci
npm run dev          # http://localhost:4173
```

Sem gateway, o app funciona 100% no modo assistido (copiar/colar).

Para testar o gateway local, copie `.env.example` para `.env.local`, preencha
`DZ23_ACCESS_TOKEN` e a chave de pelo menos um provedor, e rode `npm run dev`.
O servidor local já expõe `/api/gateway` e `/api/health` com o mesmo código da Vercel.

## Qualidade

```bash
npm run lint        # CSP, catálogo, URLs, segredos, manifest, extensão
npm test            # 106 testes de unidade (node:test)
npm run test:e2e    # 12 cenários reais do site em Chromium
npm run test:e2e:extension  # 5 cenários do popup com a extensão carregada
npm run build       # gera dist/ e dist-extension/
```

O que a suíte cobre de fato:

- **Unidade (106):** normalização/limites do estado, importação e migração v1 → v2,
  URLs inseguras, Consensus Engine (papéis, anonimização, votos, objeção
  bloqueante, limite de rodadas), gateway (falha fechada de autenticação, allowlist,
  bloqueio de custo, timeout, truncamento, ausência de vazamento de chave),
  cliente do gateway (erros HTTP, abort, concorrência), escape de HTML, render
  das sete vistas, configuração da Vercel, adaptadores de Cloudflare/Netlify e
  contrato da extensão.
- **E2E do site (12):** boot, criação de rodada, captura de resposta, renomear
  workspace e adicionar provedor, tema persistente, paleta de comandos, foco
  preso no modal, execução paralela com rota interceptada, missão de consenso
  completa até `CONSENSUS`, exportação, importação, XSS em nome de workspace,
  layout mobile e persistência após reload.
- **E2E da extensão (5):** popup com os 30 provedores, filtro, persistência de
  prompt e seleção, botão de copiar e abertura de abas.

Screenshots de cada cenário ficam em `e2e/artifacts/` e são publicados como
artefato no GitHub Actions.

Checagem de links do catálogo (opcional, depende de rede):

```bash
npm run check:urls
```

Resultado da última execução: 24 dos 30 provedores responderam 2xx; 6 devolveram
403 por proteção anti-bot (Claude, Poe, Mistral, LMArena, Lovable, Genspark) —
os endereços estão corretos e abrem normalmente no navegador.

### Extensão

![Popup da extensão](docs/screenshot-extension.png)

Baixe o ZIP em **[Releases](https://github.com/LMPrado-DZ23/ai-compare/releases/latest)**,
extraia e carregue em `chrome://extensions` (Modo do desenvolvedor → Carregar sem
compactação). Também funciona carregar `dist-extension/` direto:

```bash
npm run build:extension   # gera dist-extension/ e sincroniza catálogo + logos
```

Guia completo em [docs/extensao.md](docs/extensao.md).

## No ar

| O que | URL | Estado |
|---|---|---|
| Site (Vercel, com API) | <https://dz23-ai-compare.vercel.app/> | no ar |
| Espelho estático (GitHub Pages) | <https://lmprado-dz23.github.io/ai-compare/> | no ar, atualizado a cada push |
| Extensão (ZIP) | [última release](https://github.com/LMPrado-DZ23/ai-compare/releases/latest) | 3.1.0 com painéis embutidos |

O Vercel precisa de `DZ23_ACCESS_TOKEN` e de pelo menos uma chave de provedor
para ligar a execução automática (`/api/health` deve responder
`"gateway":"configured"`). Sem isso, o site abre em modo assistido.

O GitHub Pages é servido por `.github/workflows/pages.yml` com `BASE_PATH=/ai-compare/`.
Rota interna nele responde HTTP 404 (limitação do Pages) mas o `404.html` entrega o
app e a navegação funciona.

## Deploy na Vercel

Passo a passo completo em **[docs/deploy.md](docs/deploy.md)**. Resumo:

1. Importe o repositório na Vercel (framework **Other**, build `npm run build`, output `dist`).
2. Configure `DZ23_ACCESS_TOKEN` (32+ caracteres aleatórios).
3. Configure as chaves dos provedores que quiser habilitar.
4. Deploy. Verifique `/api/health`.

> Se o projeto não estiver ligado ao Git, um push **não** publica sozinho: use
> **Deployments → Redeploy** ou reconecte em **Settings → Git**. O workflow
> `deploy-vercel.yml` publica automaticamente quando o segredo `VERCEL_TOKEN`
> existir no repositório.

O `vercel.json` já traz CSP, HSTS, `X-Frame-Options`, cache de assets e rewrites
explícitos por rota. Nenhuma variável é obrigatória para o site abrir — sem
gateway ele é um workspace local completo.

## Arquitetura

```text
index.html            entrada (ESM nativo, sem build de bundler)
assets/app.css        design system e layout
src/main.js           bootstrap e service worker
src/app.js            shell, rotas, ações, gateway
src/core/             schema, consensus, storage, gateway-client
src/data/             catálogo de provedores, prompts, protocolo
src/lib/              dom (html escapado), ícones, formato, download
src/ui/               componentes e vistas por rota
server/gateway.mjs    allowlist, token, cost gate (usado pela Vercel e pelo dev server)
api/gateway.js        handler serverless
api/health.js         health check
extension/            popup MV3 (mesmo catálogo, permissão só de storage)
tests/ e2e/           unidade, navegador e extensão
```

Detalhes e decisões em [docs/arquitetura.md](docs/arquitetura.md).

## Segurança

- Chaves de IA **nunca** vão para o navegador; ficam nas variáveis da Vercel.
- O token do operador fica só em memória (recarregou, pede de novo).
- Gateway com **allowlist fixa** de endpoints: não aceita URL do cliente (sem SSRF).
- Provedor pago só roda com `<PROVEDOR>_ALLOW_COST=true`.
- Saída do modelo é sempre tratada como dado, nunca instrução.
- CSP sem script/estilo inline; ver [SECURITY.md](SECURITY.md).

## Limites conhecidos

- **Sem streaming:** a resposta chega completa, não token a token.
- **Sem sincronização** entre dispositivos ou navegadores.
- **Token único de operador:** não há multiusuário, contas ou auditoria por usuário.
- **Rate limit por instância** serverless (best-effort), não distribuído.
- **Sem i18n:** interface em pt-BR.
- **Extensão** é publicada fora da Chrome Web Store: instalação por pasta
  descompactada (sem atualização automática).
- Cancelar no cliente não garante interromper a cobrança no provedor.

## Roadmap

- v3.1 — streaming das respostas e custo por chamada na interface.
- v3.2 — i18n (pt-BR, en, es) e temas por workspace.
- v3.3 — publicação da extensão na Chrome Web Store.

## Licença

MIT — veja [LICENSE](LICENSE). Nomes e marcas citadas pertencem aos respectivos
titulares; este projeto não é afiliado a nenhum provedor.
