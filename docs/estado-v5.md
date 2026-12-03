# Estado da v5 (2026-12-02)

Ramo `v5-extensao`. Estados: `VERIFIED` (comando + saída), `NOT_TESTED`, `BLOCKED` (depende
de você), `ENGINE_ONLY` (motor portado e testado por unidade, ainda sem tela).

## Executado

| Item | Estado | Evidência |
|---|---|---|
| Testes de unidade | VERIFIED | `npm test` → 283 pass, 0 fail (131 do Arena, 128 dos motores do ai-compare, 15 da ponte de debate, 4 da chamada de modelo, 5 de regressão do motor) |
| Lint + portões de segurança | VERIFIED | `npm run lint` → ok; agora recusa padrão de host sem caminho |
| Build | VERIFIED | `npm run build` → 40 provedores, versão 5.0.0, digest no `dist/build-report.json` |
| E2E da extensão no Chromium | VERIFIED | `npm run e2e` → 34 PASS, 0 FAIL, duas execuções seguidas (home, comparador, biblioteca, debate abre/envia/para, DNR restrita, opções, tarefas, timeline, remote, GEO, console limpo) |
| Debate envia a etapa de propostas aos painéis web | VERIFIED | E2E: log "R1 · Propostas → Gemini", painéis saem de ociosa; `docs/evidence/debate.png` |
| Parar o debate devolve o controle sem inventar resultado | VERIFIED | E2E |
| Permissão de host das 16 plataformas novas | VERIFIED (corrigido) | `chrome.permissions.contains`: antes `false` para huggingface.co e openrouter.ai, depois `true` |
| Debate real entre dois modelos pela extensão | VERIFIED | `node e2e/debate-local.mjs qwen2.5-coder:7b qwen3:8b` → **CONSENSUS 100%** em 1 rodada, 283 s: propostas, crítica cega, réplica (1 correção de JSON atendida), síntese e votação. Trilha em `docs/evidence/debate-local.json` e `debate-local.png`. Com só 2 participantes, quem sintetiza também vota (regra do motor). |

## Defeitos achados e corrigidos nesta entrega

| Defeito | Origem | Como foi achado | Correção |
|---|---|---|---|
| Análise BYOK e participante de API nunca funcionavam no Chrome | Arena: `import()` dinâmico no service worker, proibido pelo Chrome | debate real com Ollama falhou com "import() is disallowed on ServiceWorkerGlobalScope" | import estático + lint que recusa `import(` em `background.js` |
| 16 plataformas sem permissão de host | Arena: padrões sem caminho ("https://site.com") | `chrome.permissions.contains` no Chromium | manifest com `/*` + lint + geradores corrigidos |
| Debate abortava se uma IA criticasse a própria proposta | ai-compare 4.x: `advance` lançava erro | debate real: qwen2.5vl:3b fez isso | descarta e conta (`selfReviewDiscarded`), sem aceitar autoavaliação; teste de regressão |
| "Parar" não cortava chamada de API/Ollama em andamento | nova | revisão do código | AbortController ligado ao botão |
| Chamada longa de modelo morria com o service worker | Chrome encerra o SW quando a resposta do fetch passa de 30 s | debate real com qwen3:8b | chamada feita pela página da extensão (`core/model-call.js`) |
| Réplica exigia JSON de quem não tinha objeção | ai-compare 4.x | debate real: qwen2.5-coder respondeu sem `responses` | só replica quem tem objeção aberta contra si |
| Réplica com id curto ou veredito em português derrubava o debate | ai-compare 4.x (e o exemplo do prompt ensinava id errado) | debate real com qwen2.5vl:3b | id curto aceito quando único, resposta a objeção inexistente ignorada (segue aberta), veredito pt-BR aceito |
| Debate que falhava perdia a trilha | nova | revisão | relatório parcial salvo com o motivo |
| E2E acusava erro de site de terceiro como erro da extensão | Arena | 2 falhas intermitentes | filtro pelo ID da extensão |

## Depende de você (BLOCKED)

| Item | Por quê | Como desbloquear |
|---|---|---|
| Envio e captura reais em ChatGPT, Gemini, Claude etc. | precisa de sessão logada; o perfil de teste começa vazio | abrir o perfil com `node e2e/open-for-login.mjs`, logar uma vez, rodar `node e2e/validate-automation.mjs` |
| Debate completo entre IAs web | mesma razão; o motor e a ponte já foram provados com modelos locais e com painéis simulados | idem, depois a gaveta ⚖ com 2+ painéis |
| "Minha API" com provedor pago | precisa da sua chave | Configurações → chave → Testar conexão |

Última evidência herdada do Arena (`docs/evidence/automation-validation.json`): ChatGPT
`no-input`, Gemini `sent-no-answer`. É o primeiro ponto a atacar quando houver sessão.

## Motores do ai-compare portados sem tela ainda (ENGINE_ONLY)

Estão em `src/plus/core/` com os testes originais passando, prontos para ganhar tela:

| Motor | O que faz |
|---|---|
| `battle.js` + `elo.js` | batalha cega A/B com ranking ELO |
| `checkpoint.js` | retomar debate interrompido (passos enviados sem resposta) |
| `budget.js` + `resilience.js` + `limiter.js` | orçamento por modelo, retry, circuit breaker, limite de concorrência |
| `team.js` | modelos de equipe e sugestão de time pelo tipo de pedido |
| `memory.js` + `requirements.js` + `attachments.js` | memória, requisitos e anexos de texto no objetivo |
| `keys.js` + `keys-store.js` | cofre de chaves cifrado com senha (PBKDF2 310k + AES-GCM) |
| `api-local.js` | chamadas diretas a 9 provedores de API e Ollama |

## Fora desta entrega

Workspaces múltiplos da 4.x (a v5 usa histórico + favoritos), gateway de servidor da 4.x
(substituído pelo backend do Arena em `server/`), i18n (só pt-BR).
