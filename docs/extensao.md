# Extensão — instalação e uso

O ZIP oficial fica em
[Releases](https://github.com/LMPrado-DZ23/ai-compare/releases/latest)
(`dz23-ai-compare-extension-3.0.0.zip`).

## Chrome / Edge

1. Baixe e extraia o ZIP em uma pasta que você vá manter.
2. Abra `chrome://extensions` (ou `edge://extensions`).
3. Ative **Modo do desenvolvedor**.
4. Clique em **Carregar sem compactação** e escolha a pasta extraída.
5. Fixe o ícone na barra para acesso rápido.

Alternativa para desenvolvimento: `npm run build:extension` e carregue
`dist-extension/` (ou a própria pasta `extension/`).

## O que ela faz

- Lista os 30 provedores com logomarca, filtro e busca.
- Guarda o último prompt e a seleção em `chrome.storage.local`.
- **Copiar prompt** para colar no chat oficial.
- **Abrir selecionadas (N)** cria uma aba por IA.
- **Abrir em grade (até 4)** posiciona até quatro janelas lado a lado — a forma
  legítima de comparar sem embutir sites de terceiros em `iframe`.
- **Abrir site** leva ao workspace completo, onde ficam histórico, Consensus
  Engine e exportação.

## Limites (de propósito)

| Não faz | Por quê |
|---|---|
| Embutir ChatGPT/Claude/Gemini em iframe | esses sites enviam `X-Frame-Options`/CSP que bloqueiam; contornar exigiria `host_permissions: <all_urls>` + injeção de script, o que viola os termos de uso e a política da Chrome Web Store |
| Preencher o prompt automaticamente no site | exigiria content script em todas as páginas e leitura do DOM alheio |
| Capturar respostas sozinho | mesma razão; no site, a captura é manual ou via gateway/API |
| Ler cookies ou histórico | privacidade: a extensão não pede essas permissões |

Permissão única: `storage`. Sem `host_permissions`, sem `content_scripts`, sem
`<all_urls>`.

## Verificação

```bash
npm run lint
npm test
npm run test:e2e:extension   # abre o popup em Chromium com a extensão carregada
```

O E2E valida: 30 provedores, 30 logomarcas carregadas, filtro, persistência de
prompt/seleção, cópia, abertura de abas e abertura em grade.

## Publicação em loja

A extensão não está na Chrome Web Store (exige conta de desenvolvedor paga e
revisão). Instalação por pasta/ZIP é o caminho suportado nesta versão. Para
publicar, o código já atende MV3 e o manifesto não usa permissões sensíveis.
