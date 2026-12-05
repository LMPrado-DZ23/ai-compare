# F2 — Binding de abas e transporte do orquestrador

Data: 2026-12-05  
Base: `513281c2124a34e8ba1a472e970d613fc946c443`

## Implementado

- O service worker mantém bindings `{missão, provedor, tabId, origem}` em
  `chrome.storage.local`, com limite de 64 entradas.
- `DZ23_BIND_TAB` valida que a chamada veio de uma página da extensão, resolve o
  provedor no catálogo, aguarda a aba chegar à origem HTTPS oficial e só então
  persiste o vínculo.
- `DZ23_ASK_BOUND_TAB` revalida a origem atual antes de enviar
  `DZ23_TAB_ASK` ao content script da aba.
- `DZ23_UNBIND_MISSION` remove os vínculos da missão encerrada.
- `startDebate()` e `continueDebate()` abrem abas oficiais para a equipe Web,
  vinculam-nas à missão e usam o service worker como transporte do debate.
- O `compare.html` também usa o mesmo binding persistente; a UI só marca uma
  aba como vinculada após confirmação do service worker.

## Verificação

EVIDENCE: `npm run lint` -> 48 arquivos verificados, 0 avisos.

EVIDENCE: `npm run typecheck` -> exit 0.

EVIDENCE: `npm test` -> 251 testes passaram, 0 falharam.

EVIDENCE: `npm run test:e2e:extension` -> o cenário de aba principal passou,
  incluindo binding pelo service worker, captura e renderização da resposta.
  O cenário separado do site publicado continua falhando porque o ambiente não
  carregou `#main .view`; não é contado como aprovação do fluxo local.

## Limites

- Não foi usada conta real, cookie, token, senha ou armazenamento interno de
  site.
- A homologação com chats reais logados ainda exige uma execução pontual em
  abas do proprietário.
- O catálogo medido no HEAD continua com 37 provedores; a divergência para 40
  permanece documentada no F0.

Estado: 🌗 F2 parcialmente verificada; falta homologação real e a consolidação
das próximas fases de resiliência, debate e UX.
