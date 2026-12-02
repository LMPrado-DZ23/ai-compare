# Extensão DZ23 AI Compare (Chrome/Edge)

Companheiro do site: abre o mesmo prompt em várias IAs — em **painéis embutidos
lado a lado**, em abas ou em janelas posicionadas.

## Instalar

1. Gere a pasta pronta: `npm run build:extension` (cria `dist-extension/`).
2. Chrome: `chrome://extensions` → ative **Modo do desenvolvedor** →
   **Carregar sem compactação** → escolha `dist-extension/`.
3. Edge: `edge://extensions` → **Carregar descompactado** → mesma pasta.

Ou baixe o ZIP em [Releases](https://github.com/LMPrado-DZ23/ai-compare/releases/latest).

## Três modos

| Modo | O que faz |
|---|---|
| **Painéis lado a lado** | Abre uma página da extensão com até 4 IAs em iframes, prompt único e “Enviar a todos”. É o modo parecido com o extension original de referência. |
| **Abrir em abas** | Uma aba por IA, sem embutir nada. |
| **Abrir em grade** | Até 4 janelas posicionadas lado a lado. |

## Como os painéis funcionam (e os limites)

- A extensão declara `host_permissions` apenas para os **30 domínios do
  catálogo** — nunca `<all_urls>`.
- Uma regra `declarativeNetRequest` remove `X-Frame-Options` e
  `Content-Security-Policy` **somente em respostas `sub_frame` desses domínios**
  e ajusta `Sec-Fetch-*`, para o site não recusar o iframe.
- Um content script (`inject.js`) preenche o campo de mensagem da página. Se o
  site mudar o seletor, o painel avisa e você cola manualmente.
- O envio automático (clicar em enviar) é opcional e fica desligado por padrão.

**Riscos que você assume ao usar os painéis:** embutir e automatizar interfaces
de terceiros pode contrariar os termos de uso desses serviços e, em tese, afetar
a conta. Use por sua conta e risco; para uso estritamente conforme, prefira o
modo “abrir em abas” ou o gateway por API no site.

## O que ela NÃO faz

- Não lê cookies, histórico ou conversas.
- Não envia dados para servidor próprio.
- Não injeta anúncios nem redireciona links.

## Verificação

```bash
npm run lint          # manifesto, regras DNR, catálogo e ausência de estilo inline
npm test              # contrato da extensão
npm run test:e2e:extension  # popup, painel, grade e abas em Chromium real
```

