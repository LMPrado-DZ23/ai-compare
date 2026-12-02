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
| **Painéis de IA** | Até 12 IAs por workspace. No site, “Abrir chat” abre a aba; na extensão, o painel vira iframe embutido com status, recarregar e expandir. |
| **Prompt universal** | Escreva uma vez, copie para cada IA e registre a resposta real. |
| **Comparador** | Respostas lado a lado, progresso, prompt de debate e exportação em Markdown, CSV ou JSON. |
| **Consensus Engine** | Propostas independentes → revisão cega → síntese → votação. Resultado `CONSENSUS` ou `PARTIAL`, com trilha de evidências. |
| **Gateway opcional** | Executa o mesmo prompt em vários modelos de uma vez, com chaves no servidor e token do operador. |
| **Biblioteca** | 8 modos de raciocínio + 8 modelos prontos + seus próprios prompts. |
| **Privacidade** | Sem conta, sem analytics, sem cookie de rastreamento. Dados no seu navegador. |
| **PWA** | Instalável, com shell offline e ícones próprios. |
| **Extensão Chrome/Edge** | O mesmo app em `app.html`, painéis embutidos no Workspace e `compare.html?q=&sites=` com grade 1–4, “Enviar a todos” e modo lote. |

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
npm run typecheck   # TypeScript strict da camada de extensão (tsc)
npm test            # 250 testes de unidade (node:test)
npm run test:e2e    # 19 cenários reais do site em Chromium
npm run test:e2e:extension  # 10 cenários com a extensão carregada de verdade
npm run build       # gera dist/ e dist-extension/
```

O que a suíte cobre de fato:

- **Unidade (250):** estado/limites, importação v1 → v2, URLs inseguras, Consensus,
  gateway, escape de HTML, vistas, Vercel, Cloudflare/Netlify, **protocolo
  DZ23_ASK/STATUS/ANSWER**, **schema zod da config remota (válido, inválido,
  fallback, cache)**, adaptadores e manifesto/DNR/CSP da extensão.
- **E2E do site (17):** boot, rodada, captura, workspaces, tema, paleta, foco,
  execução paralela, consenso completo, exportação, importação, XSS, mobile,
  persistência e modo assistido sem token.
- **E2E da extensão (10):** Workspace com 3 provedores em iframes reais (ChatGPT,
  Claude, DeepSeek), origem forjada ignorada, `compare.html` com q/sites/lote,
  site na Vercel sem iframes e headers anti-enquadramento preservados no topo.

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

![Workspace na extensão com painéis embutidos](docs/screenshot-app-extension.png)

A extensão reaproveita o mesmo app (`app.html`) e abre o ícone direto nele. No
Workspace, os painéis viram **iframes** com status, recarregar, expandir e abrir
em aba; o botão **Enviar aos painéis** dispara o prompt para todos e captura as
respostas no Histórico/Consensus. A página **compare.html?q=&sites=** traz a
grade 1–4 e o **modo lote**.

Baixe o ZIP em **[Releases](https://github.com/LMPrado-DZ23/ai-compare/releases/latest)**,
extraia e carregue em `chrome://extensions` (Modo do desenvolvedor → Carregar sem
compactação). Também funciona carregar `dist-extension/` direto:

```bash
npm run build:extension   # gera dist-extension/ (app + manifest + content script)
```

Permissões: `declarativeNetRequest`, `storage`, `sidePanel`, `scripting`, com
`host_permissions` só dos 30 domínios do catálogo (nunca `<all_urls>`). A regra
remove `X-Frame-Options`/CSP apenas em `sub_frame` desses domínios; o topo dos
sites continua protegido (há teste negativo). Guia e limites em
[docs/extensao.md](docs/extensao.md) e a matriz de requisitos em
[docs/matriz-requisitos.md](docs/matriz-requisitos.md).

## No ar

| O que | URL | Estado |
|---|---|---|
| Site (Vercel, com API) | <https://dz23-ai-compare.vercel.app/> | no ar |
| Espelho estático (GitHub Pages) | <https://lmprado-dz23.github.io/ai-compare/> | no ar, atualizado a cada push |
| Extensão (ZIP) | [última release](https://github.com/LMPrado-DZ23/ai-compare/releases/latest) | 4.0.0 com app + painéis embutidos |

O Vercel precisa de `DZ23_ACCESS_TOKEN` e de pelo menos uma chave de provedor
para ligar a execução automática (`/api/health` deve responder
`"gateway":"configured"`). Sem isso, o site abre em modo assistido.

O GitHub Pages é servido por `.github/workflows/pages.yml` com `BASE_PATH=/ai-compare/`.
Rota interna nele responde HTTP 404 (limitação do Pages) mas o `404.html` entrega o
app e a navegação funciona.

## Deploy na Vercel

Passo a passo completo em **[docs/deploy.md](docs/deploy.md)**. Resumo:

1. Importe o repositório na Vercel (framework **Other**, build `npm run build:web`, output `dist`).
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
extension/            fontes da extensão (compare.html/js, chave pública, manifest/rules gerados)
extension-src/        TypeScript strict: protocolo, adaptadores, config zod, content, background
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
- **Iframe não é universal:** Gemini (Google) e alguns apps continuam bloqueando;
  esses provedores ficam marcados como “só em aba”, com motivo no Diretório.
- **Escopo da regra DNR:** o Chrome não casa `initiatorDomains` com origens
  `chrome-extension://`; a remoção de XFO/CSP vale por `requestDomains` +
  `sub_frame`. O topo do site mantém as proteções (teste negativo).
- **Provedor personalizado** pede permissão e cria regra dinâmica, mas o iframe
  continua barrado pela CSP estática do manifesto — abre em aba.
- **Captura de resposta** depende do seletor de cada provedor; quando muda, o
  painel avisa e o envio é manual.
- **Lote** aguarda até 120 s por painel antes de seguir para a próxima pergunta.
- Cancelar no cliente não garante interromper a cobrança no provedor.

## Roadmap

- v4.1 — streaming das respostas e custo por chamada na interface.
- v4.2 — i18n (pt-BR, en, es) e seletores remotos por versão de layout.
- v4.3 — publicação da extensão na Chrome Web Store.

## Licença

MIT — veja [LICENSE](LICENSE). Nomes e marcas citadas pertencem aos respectivos
titulares; este projeto não é afiliado a nenhum provedor.
