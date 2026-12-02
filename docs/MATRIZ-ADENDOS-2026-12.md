# Matriz de rastreabilidade — adendos 2026-12

Commit de código: HEAD local da branch `homologacao-4.24` (não publicado).
Legenda: PASS = verificado com evidência executada · PARTIAL = parte verificada, parte pendente · NOT_TESTED = não exercitado · BLOCKED = depende de terceiro/credencial.

| Requisito | Critério | Evidência | Estado |
|---|---|---|---|
| Catálogo 37 plataformas | 34 preservadas + Lumo/Brave Leo/EcoGPT | `tests/policy-audit.test.mjs` (37 == config == hosts); build 37 | PASS |
| Classificação de autenticação | sem login/convidado/login/local/desconhecido | `src/data/auth.js` + testes; sem ping real | PARTIAL |
| Filtros do diretório | 6 filtros funcionais | E2E "diretorio: filtro sem login" (21/21) | PASS |
| 10 modos de consenso | política e motor alinhados | `policy-audit` (10 ids) + testes de modo | PASS (código) |
| Modos com IAs reais | comportamento por modo em execução real | não executado | NOT_TESTED |
| Equipe: 3 modos | auto/manual/todas na UI e missão com 2 participantes | E2E modos + missão com respostas manuais (sem IA real) | PARTIAL |
| Campos por participante | modalidade/modelo/prioridade/fallback/papel/departamento | `team.test` + E2E persistência após reload | PASS (config) |
| Equipes nomeadas | salvar/carregar/duplicar/excluir | `team.test` + E2E isolado | PASS |
| Substituição no motor | preserva histórico, novo rótulo, sem votos | `substitution.test` (2) | PASS |
| Substituição na UI | controles inertes fora de RUNNING | E2E extensão 11/11 | PASS (UI) |
| Fallback no início | falha → substituto; sem fallback aborta | `fallback.test` (3) | PASS (motor) |
| Fallback na retomada | usa workspace do checkpoint | código revisado; sem E2E | PARTIAL |
| Memória por projeto | persistida, injetada, recarregada | E2E "memoria persiste apos reload" | PASS |
| Requisitos no debate | injetados e persistidos no checkpoint | `requirements.test` + `checkpoint.test` | PASS |
| Prompt Master | documento executável com instruções preservadas | `handoff.test` (2) | PASS |
| Pergunta direcionada | Q/A no chat sem alterar registros/votos/placar | código + E2E controles inertes; IA real NOT_TESTED | PARTIAL |
| Segurança DNR | sem Sec-Fetch/COOP/COEP/main_frame; tabIds | `extension-security.test` (3) | PASS |
| Gateway | auth, allowlist, CORS restrito, 401/405/413/429 | `gateway.test` + `gateway-handler.test` (5) | PARTIAL (deploy BLOCKED) |
| Pix | CRC16, copiar, abrir/fechar ampliado | `pix.test` (3) + E2E Pix; salvar imagem e leitura física não exercitados | PARTIAL |
| Build resiliente | dist travado não derruba build | `fs-utils.test` (4) | PASS |
| Missão real CRM | contas Web/API reais | sem credenciais | BLOCKED |
| Release/deploy | autorização + cota Vercel | não liberado | BLOCKED |

## Evidência global (local)

- `npm run check` = CHECK=0 (build web + extensão + lint + typecheck + testes).
- **266 testes** em node:test.
- E2E site **21/21**; extensão **11/11**.
- `git diff --check origin/main...HEAD` limpo.

## O que não foi testado

- Contas Web reais (ChatGPT, Claude, Gemini), fallback real, retomada com provedores.
- Gateway em produção e custo real.
- Leitura física do QR Pix por aplicativo bancário.
- Hierarquia de equipes com dezenas de IAs em execução real.
