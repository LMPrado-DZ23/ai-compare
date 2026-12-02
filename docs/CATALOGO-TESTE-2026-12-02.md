# Catálogo testado no navegador — 2026-12-02

Teste real em Chromium (headless) dos **34 provedores que existiam no momento do probe**. Lumo, Brave Leo e EcoGPT foram adicionados depois e aparecem no fim da tabela como **NÃO TESTADOS**.
Cada linha: carregou? tem campo? pede login? bloqueia bot? A classificação é conservadora.

| Provedor | HTTP | Campo | Login | Anti-bot | Classificação | O que significa |
|---|---:|---:|:---:|:---:|---|---|
| ChatGPT (`chatgpt`) | 403 | 0 | não | sim | **BLOQUEADO (anti-bot)** | Site protege contra automação; usar no navegador normalmente. |
| Claude (`claude`) | 403 | 0 | não | sim | **BLOQUEADO (anti-bot)** | Site protege contra automação; usar no navegador normalmente. |
| Gemini (`gemini`) | 200 | 2 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| Grok (`grok`) | 200 | 3 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| DeepSeek (`deepseek`) | 403 | 0 | não | sim | **BLOQUEADO (anti-bot)** | Site protege contra automação; usar no navegador normalmente. |
| Qwen (`qwen`) | 200 | 1 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| Kimi (`kimi`) | 200 | 1 | não | não | **ANÔNIMO (campo presente)** | Sem parede de login detectada; envio real ainda não testado. |
| Le Chat (`mistral`) | 403 | 0 | não | sim | **BLOQUEADO (anti-bot)** | Site protege contra automação; usar no navegador normalmente. |
| Copilot (`copilot`) | 200 | 0 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| Poe (`poe`) | 403 | 0 | não | sim | **BLOQUEADO (anti-bot)** | Site protege contra automação; usar no navegador normalmente. |
| HuggingChat (`huggingchat`) | 200 | 1 | não | não | **ANÔNIMO (campo presente)** | Sem parede de login detectada; envio real ainda não testado. |
| Z.ai (`zai`) | 200 | 1 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| MiniMax (`minimax`) | 200 | 0 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| Perplexity (`perplexity`) | 200 | 1 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| NotebookLM (`notebooklm`) | 200 | 0 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| LMArena (`lmarena`) | 403 | 0 | não | sim | **BLOQUEADO (anti-bot)** | Site protege contra automação; usar no navegador normalmente. |
| Consensus (`consensus`) | 200 | 2 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| Elicit (`elicit`) | 200 | 0 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| AI Studio (`aistudio`) | 200 | 1 | não | não | **ANÔNIMO (campo presente)** | Sem parede de login detectada; envio real ainda não testado. |
| OpenRouter (`openrouter`) | 200 | 1 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| Groq (`groq`) | 200 | 0 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| Cerebras (`cerebras`) | 200 | 1 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| Ollama (`ollama`) | 200 | 0 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| v0 (`v0`) | 200 | 1 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| Lovable (`lovable`) | 403 | 0 | não | sim | **BLOQUEADO (anti-bot)** | Site protege contra automação; usar no navegador normalmente. |
| Bolt (`bolt`) | 200 | 2 | sim | sim | **BLOQUEADO (anti-bot)** | Site protege contra automação; usar no navegador normalmente. |
| Replit (`replit`) | 403 | 0 | não | sim | **BLOQUEADO (anti-bot)** | Site protege contra automação; usar no navegador normalmente. |
| Cursor (`cursor`) | 200 | 1 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| Manus (`manus`) | 200 | 1 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| Genspark (`genspark`) | 403 | 0 | não | sim | **BLOQUEADO (anti-bot)** | Site protege contra automação; usar no navegador normalmente. |
| Dola (`dola`) | 200 | 1 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| Duck.ai (`duckai`) | 200 | 2 | não | não | **ANÔNIMO (campo presente)** | Sem parede de login detectada; envio real ainda não testado. |
| DeepAI (`deepai`) | 200 | 7 | não | não | **ANÔNIMO (campo presente)** | Sem parede de login detectada; envio real ainda não testado. |
| MiMo Studio (`mimo`) | 200 | 1 | sim | não | **LOGIN NECESSÁRIO** | Chat exige conta; automação só com sessão do dono, não testada. |
| Lumo (`lumo`) | — | ? | ? | ? | **NÃO TESTADO** | Adicionado depois do probe; envio em perfil limpo pendente. |
| Brave Leo (`braveleo`) | — | ? | ? | ? | **NÃO TESTADO** | Recurso do navegador Brave; envio pendente. |
| EcoGPT (`ecogpt`) | — | ? | ? | ? | **NÃO TESTADO** | Adicionado depois do probe; envio pendente. |

## Resumo

- **10** bloqueados por anti-bot (Cloudflare/403) — não é falha do app; é proteção do site.
- **19** pedem login (uso normal exige a conta do dono).
- **5** abriram sem parede de login e com campo: Kimi, HuggingChat, AI Studio, Duck.ai, DeepAI.

## O que foi APROVADO

- **Uso como atalho no diretório**: todos os 37 (34 testados aqui + 3 adicionados depois, ainda não testados).
- **Iframe testado (só renderização)**: ChatGPT, Claude e DeepSeek carregam embutidos no E2E. Isso **não** aprova preencher/enviar/ler: essas três continuam `NOT_TESTED` para automação, como registra `docs/fase-4.md`.
- **Nenhum provedor está aprovado como automático** nesta rodada.
- **Sem login**: dos 5 sem parede, **Duck.ai e DeepAI** são os únicos candidatos a chat anônimo; Kimi/HuggingChat/AI Studio parecem landing/login implícito. **Nenhum dos 5 tem envio automatizado aprovado** — o Duck.ai tem modal de consentimento e o DeepAI mostrou área de conta.

## O que NÃO foi testado

- Envio/leitura de resposta com conta logada em cada provedor.
- Enquadramento (iframe) de cada um; só ChatGPT/Claude/DeepSeek têm E2E.
- Captcha/limite de uso real.

Artefatos: `e2e/artifacts/catalog-probe.json` + um PNG por provedor (ignorados pelo git).
