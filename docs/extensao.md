# Extensão — instalação e uso

ZIP oficial em [Releases](https://github.com/LMPrado-DZ23/ai-compare/releases/latest).

## Chrome / Edge

1. Baixe e extraia o ZIP em uma pasta que você vá manter.
2. Abra `chrome://extensions` (ou `edge://extensions`).
3. Ative **Modo do desenvolvedor**.
4. Clique em **Carregar sem compactação** e escolha a pasta extraída.
5. Fixe o ícone na barra.

Para desenvolvimento: `npm run build:extension` e carregue `dist-extension/`.

## Três modos de uso

| Modo | Como | Quando usar |
|---|---|---|
| **Painéis lado a lado** | Abre `panel.html` com até 4 iframes das IAs, prompt único e “Enviar a todos” | Quando quer ver as respostas na mesma tela, como no app de referência |
| **Abrir em abas** | Uma aba por IA selecionada | Uso estritamente conforme os termos |
| **Abrir em grade** | Até 4 janelas posicionadas lado a lado | Quando o site recusa iframe |

### Como os painéis funcionam

1. A extensão pede `host_permissions` **somente para os 30 domínios do catálogo**
   (nunca `<all_urls>`).
2. Uma regra `declarativeNetRequest` remove `X-Frame-Options` e
   `Content-Security-Policy` **apenas em respostas `sub_frame` desses domínios**
   e ajusta os cabeçalhos `Sec-Fetch-*` para o site não detectar o enquadramento.
3. Dentro de cada iframe, o content script `inject.js` localiza o campo de
   mensagem e o preenche quando você clica em “Enviar a todos” (com retry de até
   8 s, porque as interfaces montam depois do load).
4. Se o campo não for encontrado, o painel mostra “manual: campo não encontrado”
   e você cola com Ctrl+V.

**Limites:** alguns provedores (ex.: Gemini) podem continuar em branco por
detecção de enquadramento ou políticas adicionais do Google; nesses casos use
“Abrir em abas” ou a grade de janelas. O preenchimento pode quebrar quando o site
muda o seletor.

**Risco:** embutir e automatizar a interface de terceiros pode contrariar os
termos de uso desses serviços. É uma escolha sua; o modo “abas” e o gateway por
API não têm esse problema.

## Privacidade

- Não lê cookies, histórico ou conversas.
- Não envia dados para servidor da extensão (não existe servidor).
- O prompt e a seleção ficam em `chrome.storage.local`.
- As permissões de host existem para: embutir os painéis e preencher o campo.

## Publicação em loja

Não está na Chrome Web Store. Instalação por ZIP/pasta é o caminho suportado.
Para publicar, revise as políticas sobre modificação de cabeçalhos e automação de
terceiros — a Chrome Web Store pode recusar o modo de painéis.
