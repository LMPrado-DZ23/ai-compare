# F1 — Transporte por aba principal (parcial)

Data: 2026-12-05  
Base: `513281c2124a34e8ba1a472e970d613fc946c443`

## Implementado nesta fatia

- `extension-src/content.ts` instala um listener de transporte para a aba
  principal, sem ativar o protocolo de iframe nesse contexto.
- O transporte valida o formato do pedido, o host do adaptador, login/limite,
  campo e botão.
- Antes do clique, captura baseline da contagem/texto das respostas.
- Depois do clique, só aceita uma resposta posterior ao baseline e estável;
  isso evita reutilizar uma resposta antiga mesmo quando o provedor não expõe
  um marcador confiável da mensagem do usuário.
- `extension/compare.js` guarda os `tabId` criados por “Abrir em abas”, valida
  novamente a origem atual da aba e usa `chrome.tabs.sendMessage`.
- Aba fechada, origem alterada ou content script ausente viram erro explícito.

## Verificação executada

EVIDENCE: `npm run lint` → exit 0, 48 arquivos, 0 avisos.

EVIDENCE: `npm run typecheck` → exit 0.

EVIDENCE: `npm test` → 250 passed, 0 failed.

EVIDENCE: `npm run build` → site e extensão gerados, 37 provedores.

EVIDENCE: `npm run test:e2e:extension` → fixture local de aba capturou resposta
nova e renderizou o texto no painel; 10/11 cenários passaram. O único cenário
pendente é a página externa publicada, que não carregou `#main .view` no
ambiente desta execução.

## Limitações ainda abertas

- Não houve teste real com conta logada; isso exige autorização específica do
  proprietário e uma aba preparada por ele.
- A vinculação ainda é mantida na página `compare.html`; não é um binding
  durável por missão/conversa no service worker.
- O app principal/orquestrador ainda usa `askPanel()` para iframes e não usa o
  transporte de abas para o debate completo.
- O caminho DNR de iframes e a configuração remota continuam existentes; a
  remoção será tratada em fatias posteriores com regressões negativas.
- Nenhum cookie, token, senha ou armazenamento interno de site foi lido.

## Estado do gate

`F1 = PARCIALMENTE VERIFICADO`, não concluído. O transporte por aba tem fixture
E2E local aprovado, mas o aceite real do transporte depende de uma homologação
autorizada e o binding ainda precisa ser durável e integrado ao orquestrador.

Próxima ação segura: consolidar o binding contextual no service worker e criar
um contrato reutilizável para o orquestrador antes de pedir homologação real.
