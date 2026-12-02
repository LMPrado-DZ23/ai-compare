# Fase 5 — API Local, cofre de chaves e Zero Cost Lock

Data: 2026-12-02 · v4.12.0

## Matriz

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 5.1 | Adaptadores HTTP por provedor | `src/core/api-local.js`: Ollama, OpenRouter, Groq, Cerebras, Mistral, DeepSeek, OpenAI, Anthropic e **Gemini** (`x-goog-api-key`, modelo no caminho) — mock de `fetch`; chamada real sem chave não roda | PASS (mock) / BLOCKED (real) |
| 5.2 | Timeout/abort/retry/backoff/circuit breaker | `callProvider` (AbortController) + `src/core/resilience.js` + `createBudgetedCaller` com retry re-reservando por tentativa e circuito por provedor; testes incluem retry no caller e bloqueio com circuito aberto | PASS (unitário/mock) |
| 5.3 | Chaves cifradas AES-GCM + PBKDF2 ≥310k, só em memória | `src/core/keys.js` + 6 testes (round-trip, senha errada, adulteração, storage, sessão) | PASS |
| 5.3b | Nunca em log/exportação/URL/content script | cofre não é exportado; payload não contém texto claro (teste) | PASS |
| 5.3c | Botão “apagar todas as chaves” | `deleteVault` pronto; UI de Ajustes ainda não | PARTIAL |
| 5.4 | Zero Cost Lock (UNKNOWN/vencido/pago/fallback/reserva) | `src/core/budget.js` + 5 testes | PASS (integração na chamada HTTP: NOT_TESTED) |
| 5.5 | Contas Web não têm custo monetário | fluxo Web não passa por orçamento | PASS |

## Cofre

- `encryptSecret`/`decryptSecret`: AES-GCM 256, PBKDF2-SHA256 com 310.000
  iterações, salt/IV aleatórios, payload versionado.
- `createVault`/`openVault`: mapa `providerId → segredo`; `saveVault`/`loadVault`/
  `deleteVault` com adapter de storage (chrome.storage.local na extensão).
- `parseVault` valida o que vem do disco; `createSession` mantém as chaves apenas
  em memória enquanto a aba está aberta (`unlock`/`lock`/`get`).
- Texto claro nunca é persistido; senha não é guardada. Senha curta (<8) e
  iterações abaixo do piso são rejeitadas.

## Não testado / bloqueado

- Chamadas reais aos provedores de API (falta chave; sem chave o teste real é
  `BLOCKED_BY_EXTERNAL_DEPENDENCY`).
- CORS/headers por provedor (Anthropic exige header específico; Ollama exige
  `OLLAMA_ORIGINS`) — documentar na implementação, não inventar aqui.
- UI de chaves/custos em Ajustes e o botão “apagar todas as chaves”.
- Integração do orçamento na chamada HTTP (reservar → chamar → commit).
