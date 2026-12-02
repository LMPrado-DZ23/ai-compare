# Relatório de testes — DZ23 AI Compare

Data: 2026-12-02 · versão 4.20.0

## Comandos e resultados

| Comando | Resultado |
|---|---|
| `npm run lint` | LINT OK — 27 arquivos, 0 aviso |
| `npm run typecheck` | tsc strict, 0 erro |
| `npm test` | **214 testes, 214 pass, 0 fail** |
| `npm run build` | dist/ 76 arquivos; dist-extension/ 127 entradas |
| `node e2e/run.mjs` | **14/14** cenários do site |
| `node e2e/extension.mjs` | **10/10** cenários com extensão carregada |
| `node e2e/live.mjs <url>` | **6/6** contra a produção |
| CI (GitHub Actions) | verde nos commits da entrega |
| Vercel | deploy verde; `/`, `/workspace`, `/consensus`, `/config/providers.json` = 200 |
| GitHub Pages | verde |

## Cobertura por suíte

- **Unidade (214):** schema/estado, migração v1→v2, URLs inseguras, consensus
  legado, debate (5 etapas, DEADLOCK, 10 modos, contexto), orquestrador (laço,
  retry de JSON, retomada, abort), orçamento (UNKNOWN/vencido/pago/reservas),
  checkpoint (passos, conflito, serialização), catálogo (export/import/merge),
  protocolo DZ23, adaptadores, manifesto/DNR/CSP, Vercel/Netlify/hospedagem.
- **E2E site (14):** boot, rodada, captura, workspaces, tema, paleta, foco,
  execução paralela, consenso legado completo, exportação/importação, XSS,
  mobile, persistência, modo assistido sem token.
- **E2E extensão (10):** Workspace com 3 provedores reais em iframe, layouts 1–9
  e screenshots em 1366/1920/2560, expandir com Esc, origem forjada ignorada,
  `compare.html` com q/sites/lote, **ataque externo**, regressão do site,
  headers anti-enquadramento preservados no topo, popup salvando rascunho.

## Evidências visuais

- `e2e/artifacts/09-app-extension.png` — workspace com IAs embutidas
- `e2e/artifacts/11-workspace-1366.png`
- `e2e/artifacts/12-workspace-1920.png`
- `e2e/artifacts/13-workspace-2560.png`
- `e2e/artifacts/10-compare-extension.png` — compare/lote

## O que NÃO foi testado (declarado)

- Missão completa com **contas Web reais** (preencher, enviar, ler) e retomada
  após reiniciar o navegador.
- **Chaves de API** reais e a modalidade API Local; `/api/health` configured.
- Diálogo de conflito da retomada por E2E (núcleo testado).
- Importação de catálogo via seletor de arquivo no navegador (núcleo testado).
- Axe/WCAG automatizado; redimensionamento por divisores; 6/9 painéis com 6+ IAs.
- Teste de ataque com provedor **simulado** em localhost (o ataque com provedor
  real e o teste negativo de headers estão cobertos).

## Riscos

- Automação Web contraria termos de uso (decisão do dono, com aviso).
- Seletores de provedores mudam; falha cai para manual com causa explícita.
- `tabIds` substitui `initiatorDomains` (não suportado para
  `chrome-extension://`); escopo é a aba, não a origem da extensão.
- Provedores que recusam iframe continuam em aba (Gemini etc.).
