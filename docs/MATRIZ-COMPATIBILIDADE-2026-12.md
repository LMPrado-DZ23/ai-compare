# Matriz de compatibilidade Web — 2026-12-02

Regra de leitura: **iframe carregado não é sessão autenticada** e **sessão
autenticada não é integração automática funcional**. Cada linha só sai de
`NOT_TESTED` com teste real daquele provedor com conta logada.

## Prioridade P0 (12 provedores)

| REQ | Provedor | Login | Sessão reconhecida | Painel | Aba | Envio | Captura | Debate | API | Limitações | Evidência | Data |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| W-01 | ChatGPT (`chatgpt.com`) | `NOT_TESTED` (real) / sonda: pede login | `login` detectado na sonda | suportado no catálogo | sim | `NOT_TESTED` | `NOT_TESTED` | `NOT_TESTED` | catálogo: sem API Web | iframe real carrega; sessão depende do perfil | sonda ao vivo + E2E 13/13 | 2026-12-02 |
| W-02 | Claude (`claude.ai`) | `NOT_TESTED` (real) / sonda: redireciona ao login | `login` detectado | suportado | sim | `NOT_TESTED` | `NOT_TESTED` | `NOT_TESTED` | sem | Cloudflare dentro do iframe sem sessão | sonda ao vivo | 2026-12-02 |
| W-03 | Gemini (`gemini.google.com`) | `NOT_TESTED` (real) / OAuth Google | `login` detectado | **não suportado** (aba) | sim | `NOT_TESTED` | `NOT_TESTED` | `NOT_TESTED` | sem | OAuth não emoldura; usar aba | sonda ao vivo + catálogo | 2026-12-02 |
| W-04 | DeepSeek (`chat.deepseek.com`) | `NOT_TESTED` | `unavailable` na sonda | suportado | sim | `NOT_TESTED` | `NOT_TESTED` | `NOT_TESTED` | sem | desafio anti-bot sem `limitMarker` (correção pendente) | sonda ao vivo | 2026-12-02 |
| W-05 | Grok (`grok.com`) | `NOT_TESTED` | `NOT_TESTED` | suportado | sim | `NOT_TESTED` | `NOT_TESTED` | `NOT_TESTED` | sem | — | catálogo | — |
| W-06 | Qwen (`chat.qwen.ai`) | `NOT_TESTED` | `NOT_TESTED` | suportado | sim | `NOT_TESTED` | `NOT_TESTED` | `NOT_TESTED` | sem | — | catálogo | — |
| W-07 | Perplexity (`perplexity.ai`) | `NOT_TESTED` | `NOT_TESTED` | suportado | sim | `NOT_TESTED` | `NOT_TESTED` | `NOT_TESTED` | sem | bom candidato a verificador (busca) | catálogo | — |
| W-08 | Le Chat (`chat.mistral.ai`) | `NOT_TESTED` | `NOT_TESTED` | suportado | sim | `NOT_TESTED` | `NOT_TESTED` | `NOT_TESTED` | sem | — | catálogo | — |
| W-09 | Kimi (`kimi.com`) | `NOT_TESTED` | `NOT_TESTED` | suportado | sim | `NOT_TESTED` | `NOT_TESTED` | `NOT_TESTED` | sem | — | catálogo | — |
| W-10 | Copilot (`copilot.com`) | `NOT_TESTED` | `NOT_TESTED` | suportado | sim | `NOT_TESTED` | `NOT_TESTED` | `NOT_TESTED` | sem | — | catálogo | — |
| W-11 | Z.ai (`chat.z.ai`) | `NOT_TESTED` | `NOT_TESTED` | suportado | sim | `NOT_TESTED` | `NOT_TESTED` | `NOT_TESTED` | sem | — | catálogo | — |
| W-12 | MiniMax (`minimax.io`) | `NOT_TESTED` | `NOT_TESTED` | suportado | sim | `NOT_TESTED` | `NOT_TESTED` | `NOT_TESTED` | sem | — | catálogo | — |

## Demais provedores (25)

Todos seguem no catálogo com `NOT_TESTED` e as mesmas regras: painel quando o
catálogo declara suporte, aba quando não declara, adaptador por host em
`extension/adapters.json`. Nenhum foi removido.

## O que a matriz prova e o que não prova

- **Provado**: hosts resolvem adaptador; sonda distingue login/campo/captcha;
  iframes reais carregam no painel; aba real abre e recebe falha tipada.
- **Não prova**: envio, captura, streaming e debate com conta logada — depende de
  login humano no perfil (sessões não são transferíveis).
- **Pendência técnica declarada**: `limitMarker` do DeepSeek para o desafio
  anti-bot observado; homologação dos 12 prioritários exige conta logada.
