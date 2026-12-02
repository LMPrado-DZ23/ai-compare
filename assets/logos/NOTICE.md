# Logomarcas — fontes e uso

Os arquivos desta pasta identificam o serviço de cada provedor no diretório.
Não são conteúdo deste projeto e continuam sendo marcas dos respectivos titulares.

## Origem

| Grupo | Fonte | Licença |
|---|---|---|
| SVG brancos (18) | [Simple Icons](https://simpleicons.org/) via `cdn.simpleicons.org/<slug>/ffffff` | Ícones em CC0 1.0; as marcas seguem dos titulares |
| Favicons coloridos (12) | Favicon oficial de cada site, obtido pelo serviço público do Google (`s2/favicons`, 128 px) | Marca do titular |

Provedores com SVG do Simple Icons: Claude, Gemini, Grok, DeepSeek, Qwen, Kimi,
Mistral, Poe, HuggingChat, MiniMax, Perplexity, NotebookLM, AI Studio, OpenRouter,
Ollama, v0, Replit, Cursor.

Provedores com favicon oficial: ChatGPT, Copilot, Z.ai, LMArena, Consensus,
Elicit, Groq, Cerebras, Lovable, Bolt, Manus, Genspark.

## Uso

- Uso **nominativo**: apenas para indicar qual serviço é aquele, ao lado de um
  link para o site oficial.
- O app declara não ser afiliado a nenhum provedor (ver `LICENSE`).
- Para trocar uma logo, substitua o arquivo e atualize `src/data/logos.js`
  (o teste `tests/logos.test.mjs` valida dimensões e integridade).
- Pedido de remoção por um titular: apague o arquivo, remova a entrada do mapa e
  a inicial da marca volta a ser exibida automaticamente.
