# Estado da v5 (2026-12-03)

Ramo `v5-extensao`. Estados: `VERIFIED` (comando + saída), `NOT_TESTED`, `BLOCKED` (depende do
dono), `ENGINE_ONLY` (motor portado e testado por unidade, ainda sem tela).

Cada passo foi revisado por **Codex** e **DeepSeek** (revisores independentes, só leitura). Os
achados entraram como correção + teste de regressão que falhava antes.

## Verificado

| Item | Estado | Evidência |
|---|---|---|
| Testes de unidade | VERIFIED | `npm test` → 355 pass, 0 fail |
| Lint + portões | VERIFIED | `npm run lint`: sintaxe, eval/innerHTML, http, padrões de host do manifest, `import()` no service worker |
| Build | VERIFIED | `npm run build` → 40 plataformas, v5.0.0, digest em `dist/build-report.json` |
| E2E Chromium | VERIFIED | `npm run e2e` → 44 PASS |
| E2E Microsoft Edge | VERIFIED | `E2E_CHANNEL=msedge npm run e2e` → 44 PASS (user agent `Edg/` conferido) |
| Acessibilidade | VERIFIED | `npm run a11y` → 0 violações sérias/críticas em 11 telas (axe-core 4.14, WCAG 2.0/2.1/2.2 A+AA) |
| Tela estreita (side panel) | VERIFIED | E2E mede gaveta em 400 e 768 px, sem rolagem horizontal; foco de teclado visível |
| Debate real entre modelos pela extensão | VERIFIED | `node e2e/debate-local.mjs qwen2.5-coder:7b qwen3:8b` → CONSENSUS 100% (`docs/evidence/debate-local.json`) |
| Retomar debate interrompido | VERIFIED | unidade + E2E: retoma sem reenviar o que já foi respondido |
| Batalha cega + Elo | VERIFIED | unidade + E2E: anônima até o voto, ranking salvo |
| Perfis de API como participantes | VERIFIED | unidade + E2E: chave nunca no DOM; campo vazio mantém a chave salva |
| Autoteste "Testar todas (iframe)" | VERIFIED (mecanismo) | E2E: relatório honesto sem login (nenhum falso APROVADO) |
| Paridade visual com o AI Compare original | VERIFIED | `e2e/render-reference.mjs` × `e2e/render-ours.mjs`, capturas em `docs/evidence/` |

## Limites aceitos pelos revisores

- Quem grava o `chrome.storage.local` da extensão consegue montar um ponto salvo coerente com o motor (e já lê a chave guardada ali). A validação garante estado que o motor poderia produzir, não assinatura.
- Chave curta (menos de 12 caracteres) colada a letra, número, `-` ou `_` não é ocultada (para "test" não apagar "contest").

## Depende do dono (BLOCKED)

| Item | Como desbloquear |
|---|---|
| **40 plataformas em iframe, aprovadas** (envio + captura real com a sua sessão) | Carregar `repo\dist` no Chrome (remover a 4.24 antiga), logar nas IAs, Comparar → ▦ Modelos → **Testar todas (iframe)**. O relatório JSON baixado vira a matriz `docs/matriz-provedores.md`. |
| Debate entre IAs web | Mesmo perfil logado, gaveta ⚖ com 2+ painéis |
| Provedores de API pagos | Cadastrar o perfil com a sua chave em Configurações → Testar |

## Motores do ai-compare sem tela (ENGINE_ONLY)

`budget.js`, `resilience.js`, `limiter.js` (orçamento, retry, concorrência), `team.js`
(sugestão de equipe), `memory.js`, `requirements.js`, `attachments.js`, `keys.js`/`keys-store.js`
(cofre com senha). Testados por unidade em `tests/plus-*.test.mjs`.

## Defeitos achados e corrigidos

| Defeito | Origem | Como foi achado |
|---|---|---|
| Análise BYOK nunca funcionava no Chrome (`import()` no service worker) | Arena | debate real |
| 16 plataformas sem permissão de host (padrão sem `/*`) | Arena | `chrome.permissions.contains` |
| Chamada longa morria com o service worker (fetch > 30 s) | nova | debate real com 8B |
| Debate abortava por autocrítica, id curto, veredito em pt-BR, réplica sem objeção | ai-compare 4.x | debate real |
| Consenso falso: eco do prompt como voto, "bloqueante" virando menor, voto com bloqueio sem veto, modos sem voto como "Consenso 100%", autor votando na própria síntese | ai-compare 4.x | revisão DeepSeek/Codex |
| Corrida RUN_ALL × JOB_UPDATE perdia resposta; comparação roubava painel no meio do debate | nova | revisão Codex |
| Chave ecoada pelo provedor (Bearer, sk-, AIza) podia ir para log/histórico | nova | revisão DeepSeek |
| Chave da análise voltava para o campo da tela (legível no DOM) | Arena | auditoria própria |
| Autoteste aprovaria "not ok" | nova | revisão Codex |
| Contraste abaixo de AA, checkbox aninhado em botão, nome acessível | Arena | axe-core |
| Chave partida entre pedaços SSE aparecia no streaming (prefixo, forma codificada em URL, chave com espaço) | nova | revisão DeepSeek/Codex (rodadas 9–11) |
| Streaming parava em texto sem espaço (chinês, minificado) | nova | revisão DeepSeek |
| Ponto salvo aceitava participante inventado, substituição incoerente, rótulo repetido | nova | revisão Codex/DeepSeek (rodadas 10–14) |
| Debate com perfil de API real perdia o ponto salvo | nova | revisão DeepSeek (rodada 14) |
