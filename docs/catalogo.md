# Catálogo de plataformas e compatibilidade

Data: 2026-12-02 · 30 plataformas · 25 perfis de especialista preservados.

Regra: **nada é declarado funcional sem teste**. `verified` só existe para o que
foi exercitado com Chromium real nesta máquina. O resto é `not-tested` ou
`unavailable` (com motivo). O catálogo não exclui provedor por dificuldade de
integração; ele classifica.

| Plataforma | URL | Modalidade | Iframe | Adapter | Papel |
|---|---|---|---|---|---|
| ChatGPT | https://chatgpt.com/ | web | verified | verified | participante |
| Claude | https://claude.ai/new | web | verified | verified | participante |
| Gemini | https://gemini.google.com/app | web | unavailable | not-tested | participante |
| Grok | https://grok.com/ | web | not-tested | not-tested | participante |
| DeepSeek | https://chat.deepseek.com/ | web | verified | verified | participante |
| Qwen | https://chat.qwen.ai/ | web | not-tested | not-tested | participante |
| Kimi | https://www.kimi.com/ | web | not-tested | not-tested | participante |
| Le Chat (Mistral) | https://chat.mistral.ai/chat | web | not-tested | not-tested | participante |
| Microsoft Copilot | https://copilot.com/ | web | not-tested | not-tested | participante |
| Poe | https://poe.com/ | web | not-tested | not-tested | participante |
| HuggingChat | https://huggingface.co/chat/ | web | not-tested | not-tested | participante |
| Z.ai | https://chat.z.ai/ | web | not-tested | not-tested | participante |
| MiniMax | https://www.minimax.io/ | web | not-tested | not-tested | participante |
| Perplexity | https://www.perplexity.ai/ | web | not-tested | not-tested | participante |
| NotebookLM | https://notebooklm.google.com/ | web | unavailable | not-tested | participante |
| LMArena | https://arena.ai/ | web | not-tested | not-tested | participante |
| Consensus | https://consensus.app/ | manual | unavailable | not-tested | atalho |
| Elicit | https://elicit.com/ | manual | unavailable | not-tested | atalho |
| Google AI Studio | https://aistudio.google.com/ | web | not-tested | not-tested | participante |
| OpenRouter | https://openrouter.ai/chat | web | not-tested | not-tested | participante |
| Groq | https://console.groq.com/playground | web | not-tested | not-tested | participante |
| Cerebras | https://cloud.cerebras.ai/ | web | not-tested | not-tested | participante |
| Ollama | https://ollama.com/ | local | unavailable | not-tested | participante |
| v0 | https://v0.app/ | manual | not-tested | not-tested | atalho |
| Lovable | https://lovable.dev/ | manual | not-tested | not-tested | atalho |
| Bolt | https://bolt.new/ | manual | not-tested | not-tested | atalho |
| Replit | https://replit.com/ | manual | not-tested | not-tested | atalho |
| Cursor | https://cursor.com/ | manual | unavailable | not-tested | atalho |
| Manus | https://manus.im/ | manual | not-tested | not-tested | atalho |
| Genspark | https://www.genspark.ai/ | web | not-tested | not-tested | participante |

## Classificação

- `iframe verified`: ChatGPT, Claude, DeepSeek (E2E com Chromium real; Claude
  chegou na tela de login, o que já prova o enquadramento).
- `iframe unavailable`: Gemini/NotebookLM (Google bloqueia), Consensus/Elicit
  (aplicação bloqueia), Ollama/Cursor (site institucional) — motivo visível no
  Diretório e no workspace.
- `not-tested`: todo o resto. Não é apresentado como funcional.
- `apiVerified: false` em 100% das plataformas: nenhuma chamada de API com chave
  real foi exercitada. A coluna `api` só indica endpoint conhecido, não
  gratuidade nem funcionamento.
- Ferramentas especializadas (v0, Lovable, Bolt, Cursor, Elicit, Consensus,
  Replit, Manus) aparecem como atalho e não entram no debate automático.

## Limites

- **Catálogo:** sem teto fixo de produto. O schema guarda até 5000 provedores
  personalizados apenas como proteção de armazenamento.
- **Workspace:** até 24 participantes; o recorte de **9 painéis simultâneos é
  visual** (layout), não do motor.
- **Orquestrador:** time até 24, com `concurrency` configurável (1–12, padrão 4)
  para controlar recursos.
- Adicionar provedor pela interface não pede código: nome + URL HTTPS; na
  extensão o host é pedido em runtime e o novo provedor nasce `not-tested`.

## Como ampliar

1. Diretório → **Adicionar IA** (provedor personalizado) ou editar
   `src/data/providers.js` para entrar no catálogo padrão.
2. Atualizar `extension/adapters.json` com seletores **somente depois** de
   inspecionar o DOM real; até lá o provedor permanece `not-tested`.
3. Rodar `npm run check` e o E2E da extensão; sem isso, não muda a classificação.
