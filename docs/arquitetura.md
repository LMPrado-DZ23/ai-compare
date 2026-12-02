# Arquitetura

## Visão em uma frase

Aplicativo estático (ESM nativo) que organiza comparações entre IAs, com um
gateway serverless opcional para executar o mesmo prompt em vários modelos.

```text
┌────────────────────────── navegador ──────────────────────────┐
│  index.html → src/main.js → src/app.js (shell + rotas)        │
│                                  │                            │
│    ┌──────────────┬──────────────┼──────────────┐             │
│    ▼              ▼              ▼              ▼             │
│  views/        state/store    core/schema    core/consensus    │
│  (HTML puro)   (observável)   (validação)    (máquina de estado)│
│                                  │                            │
│                         core/storage (IDB → localStorage)     │
│                                  │                            │
│                         core/gateway-client ─────┐            │
└──────────────────────────────────────────────────┼────────────┘
                                                   │ POST /api/gateway
                                        ┌──────────▼──────────┐
                                        │ server/gateway.mjs  │
                                        │ allowlist + token   │
                                        │ cost gate + timeout │
                                        └──────────┬──────────┘
                                                   │
                                     OpenRouter / Gemini / Groq /
                                     Mistral / Cerebras / DeepSeek /
                                     OpenAI / Anthropic / Ollama / HF
```

## Decisões

| Decisão | Motivo | Consequência |
|---|---|---|
| Sem framework e sem bundler | Build reprodutível, zero dependência de runtime, deploy trivial | ES modules direto no navegador; imports precisam de caminho relativo |
| Estado imutável em um store | Previsibilidade e testes sem DOM | Toda ação cria um novo objeto de estado |
| Persistência em IndexedDB com fallback | Cota de localStorage estoura com histórico real | Precisa de migração de versão do banco |
| Gateway com allowlist, não proxy aberto | Elimina SSRF e vazamento de chave | Novo provedor exige alterar `server/gateway.mjs` |
| Custo bloqueado por padrão | Evita cobrança acidental em conta com billing | Provedor pago só aparece com `<ID>_ALLOW_COST=true` |
| Texto de interface em pt-BR | Público inicial | i18n fica para a próxima versão |
| `html` escapando por padrão | Elimina XSS por esquecimento | Markup dinâmico precisa de `raw()` explícito |

## Fluxo de dados

1. `boot()` inicializa o storage, lê o estado, normaliza (`normalizeState`) e
   migra dados legados (`dz23-ai-hub-v1`) se existirem.
2. `store` guarda o estado. Toda mutação passa por `store.update`, que notifica
   assinantes e agenda persistência (debounce de 450 ms).
3. `renderView()` redesenha apenas a vista ativa; a shell (rail, topbar) é criada
   uma vez.
4. Eventos são delegados no `document.body`: `data-action` → `handleAction`,
   `data-nav` → rota. Nenhuma vista registra listener próprio, exceto formulários
   dentro de modais.
5. Missões do Consensus ficam em chave separada (`mission:<workspaceId>`) para não
   inflar o estado principal.

## Consensus Engine

Estados por rodada: `proposal → review → fusion → vote`.

- **proposal**: cada participante responde sem ver os outros.
- **review**: recebe as propostas anonimizadas (`P1`, `P2`…) e critica por critério.
- **fusion**: só o orquestrador (primeiro da equipe) consolida.
- **vote**: cada participante devolve JSON `{approve, blocking[], reason}`.

O avanço exige todas as respostas da etapa. Na votação:

```text
approvals = votos com approve=true e blocking vazio
agreement = round(approvals / votos * 100)
consenso  = agreement >= meta E nenhuma objeção bloqueante
senão     = nova rodada (se houver) ou PARTIAL
```

O motor é puro: recebe missão, devolve missão nova. Relógio e gerador de id são
injetáveis, o que torna os testes determinísticos.

## Segurança

Detalhada em [SECURITY.md](../SECURITY.md). Resumo: allowlist fixa, token com
comparação em tempo constante, corpo restrito a `provider` + `prompt`, CSP sem
inline, nenhum segredo no cliente.

## Extensão

A extensão é um produto separado que compartilha o catálogo:

```text
src/data/providers.js  ──build-extension.mjs──▶  extension/catalog.json
                                                          │
                                            extension/popup.js (fetch local)
```

- Permissão única: `storage`.
- Sem `host_permissions`, `content_scripts`, `tabs` ou `scripting`.
- O popup não injeta nada nas páginas: apenas cria abas com as URLs oficiais.
- `scripts/lint.mjs` falha se o catálogo da extensão divergir do site.

## Limites conhecidos

- Sem streaming (a resposta chega completa).
- Sem sincronização entre dispositivos.
- Token do operador é único (não há multiusuário).
- Rate limit por instância, não distribuído.
- Sem i18n; textos em pt-BR.
