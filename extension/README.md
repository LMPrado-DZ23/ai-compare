# Extensão DZ23 AI Compare (Chrome/Edge)

Companheiro do site: abre o mesmo prompt nas IAs que você selecionou, sem
injetar nada nas páginas e sem pedir permissões de domínio.

## Instalar

1. Gere a pasta pronta: `npm run build:extension` (cria `dist-extension/`).
2. Chrome: `chrome://extensions` → ative **Modo do desenvolvedor** →
   **Carregar sem compactação** → escolha `dist-extension/`.
3. Edge: `edge://extensions` → **Carregar descompactado** → mesma pasta.

Também é possível carregar direto a pasta `extension/` (o `catalog.json` já
está versionado, mas `npm run build:extension` mantém em sincronia).

## O que ela faz

- Lista os 30 provedores do catálogo (mesma fonte do site).
- Guarda a seleção e o último prompt em `chrome.storage.local`.
- **Copiar prompt** para colar em qualquer chat.
- **Abrir selecionadas** abre cada site oficial em uma aba.
- Limite de 12 seleções, como no site.

## O que ela NÃO faz

- Não lê cookies, histórico, conversas ou conteúdo de páginas.
- Não injeta scripts, não automatiza envio e não captura respostas.
- Não pede `host_permissions`, `tabs`, `scripting` ou `clipboardRead`.
- Não envia dados para servidor algum.

Permissão única: `storage`.

## Verificação

```bash
npm run lint          # valida manifesto, catálogo e ausência de estilo inline
npm test              # testes de contrato da extensão
npm run test:e2e      # inclui abrir o popup em Chromium com a extensão carregada
```

O teste E2E carrega a extensão em um perfil temporário, abre o popup e verifica
a lista, a seleção padrão, a persistência e o botão de copiar.
