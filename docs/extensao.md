# Extensão — arquitetura, instalação e limites

ZIP oficial em [Releases](https://github.com/LMPrado-DZ23/ai-compare/releases/latest).

## Instalar (Chrome / Edge)

1. Baixe e extraia o ZIP em uma pasta permanente.
2. `chrome://extensions` → **Modo do desenvolvedor** → **Carregar sem compactação** → escolha a pasta.
3. Fixe o ícone. Clicar nele abre **`app.html`** (o mesmo app do site).

Para desenvolvimento: `npm run build:extension` e carregue `dist-extension/`.

## Duas páginas

| Página | Para quê |
|---|---|
| `app.html` | Workspace completo (mesmo app da Vercel). Os painéis viram **iframes**; botão **Enviar aos painéis** preenche todos e captura respostas. |
| `compare.html?q=<texto>&sites=<ids>&columns=<1-4>` | Grade dedicada, “Enviar a todos”, respostas visíveis e **modo lote** (uma pergunta por linha, cada uma espera todos). |

O site na Vercel continua sem iframes: lá os painéis mantêm “Abrir chat”.

## Como o iframe é liberado (e com que escopo)

1. `host_permissions` cobrem somente os 30 domínios do catálogo (geradas do
   mesmo arquivo de provedores — sem cópia manual, sem `<all_urls>`).
2. A CSP da extensão lista `frame-src` apenas dos provedores com
   `supportIframe: true`.
3. A extensão registra uma **regra de sessão por aba** (`tabIds`) que remove
   `X-Frame-Options` e `Content-Security-Policy` **somente** em `sub_frame` dos
   domínios do catálogo, e apenas na aba do app/compare. `main_frame` intacto.
   Outra aba ou página externa mantém todas as proteções (teste de ataque no
   E2E). A regra morre quando a aba fecha.

> **Por que não `initiatorDomains`:** o Chrome atual não casa
> `initiatorDomains` com origens `chrome-extension://`; incluir o ID fez os
> frames deixarem de carregar. `tabIds` (regra de sessão) é o mecanismo
> suportado que dá o mesmo escopo prático: só a aba da extensão é afetada.

## Content script e protocolo

`content.js` (TypeScript strict, compilado por esbuild) roda em `all_frames` e só
age quando `window.top !== window.self` **e** a mensagem vem da origem exata da
extensão (`chrome-extension://<id>`) com `event.source === window.parent`.

```text
pai  → DZ23_ASK   { id, provider, text, submit }
filho→ DZ23_STATUS{ id, state: typed | sent | failed, reason? }
filho→ DZ23_ANSWER{ id, text }
```

- `targetOrigin` é sempre explícito (`PARENT_ORIGIN` no filho, origem do provedor
  no pai). Nunca `'*'`.
- Adaptadores iniciais: **ChatGPT, Claude, DeepSeek, Gemini** (`extension-src/adapters.ts`).
  Se o campo/botão não aparecer em até 8 s, o status vira `failed` com motivo e o
  painel orienta o envio manual — nada falha em silêncio.
- As respostas capturadas entram na sessão do app (Histórico/Consensus). A página
  `compare.html` também envia para o service worker, e o app drena ao abrir.

## Configuração remota (somente dados)

`config/providers.json` é publicado em
`https://dz23-ai-compare.vercel.app/config/providers.json` com `version` e as flags
por provedor (`supportIframe`, `supportUrlQuery`, `urlTemplate`, `adapter`,
`blockedReason`, `enabled`, `hidden`).

A extensão carrega com `loadRemoteConfig` (`extension-src/config.ts`):

1. cache válido em `chrome.storage.local` (6 h);
2. download HTTPS;
3. **validação com zod** (`configSchema`);
4. fallback para a cópia embutida.

Nunca há `eval`/`new Function`: o JSON é apenas lido e validado.

## Permissões

`declarativeNetRequest`, `storage`, `sidePanel`, `scripting` + hosts do catálogo.
Sem `cookies`, sem `tabs`, sem `clipboardRead`, sem `<all_urls>`.

- **Side panel:** `side_panel.default_path = app.html` (abertura manual pelo menu
  do Chrome; o ícone abre em aba).
- **Provedor personalizado:** o app pede permissão em runtime e o service worker
  cria uma regra dinâmica com o mesmo escopo. O iframe, porém, continua barrado
  pela CSP estática do manifesto — abre em aba.

## Modo lote

Em `compare.html`, “Lote” abre uma fila (uma pergunta por linha). Cada pergunta é
enviada a todos os painéis e a próxima só começa quando todos respondem, falham
ou estouram 120 s. “Parar” interrompe após a pergunta corrente.

## Limites e riscos

- Gemini/Google e apps que detectam enquadramento ficam “só em aba” (motivo
  visível no Diretório).
- Preenchimento/captura dependem dos seletores; provedores mudam layout com
  frequência.
- O login é feito por você dentro do iframe; a extensão não lê cookie nem senha.
- Embutir/automatizar interface de terceiros pode contrariar os termos de uso.
  O modo “abas” e o gateway por API não têm esse problema.
- Não está na Chrome Web Store: instalação por ZIP/pasta.
