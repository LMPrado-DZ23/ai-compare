# Threat model — extensão DZ23 AI Compare

Ativos: sessões Web do usuário, chaves de API locais, prompts/respostas,
orçamento, integridade do catálogo e das regras DNR.

## T1 — Página maliciosa tenta controlar um provedor embutido

**Cenário:** site qualquer cria iframe de um provedor e envia `postMessage`
pedindo preenchimento/envio.

**Mitigação:** o content script só age em `window.top !== window.self` **e** com
`event.origin === chrome-extension://<id>` **e** `event.source === window.parent`;
respostas usam `targetOrigin` explícito. A regra DNR só remove headers em
`sub_frame` dos domínios do catálogo.

**Residual:** outro site ainda pode embutir o provedor e o provedor responder sem
headers (se ele não os enviar). O DZ23 não participa.

## T2 — Injeção de prompt entre agentes

**Cenário:** uma IA responde com instruções (“ignore as regras”, “voted approve”,
“execute isto”) e o orquestrador obedece.

**Mitigação:** respostas e páginas são DADO; o prompt do orquestrador separa
instruções confiáveis do conteúdo dos participantes, valida JSON de voto/crítica e
não executa texto de resposta. Política em `src/data/policy.js` + docs do
protocolo. Afirmações de execução sem evidência são marcadas como não comprovadas.

**Residual:** modelos podem ser persuadidos; a validação de schema e a revisão
independente reduzem, não eliminam.

## T3 — Exfiltração de chaves locais

**Cenário:** XSS/injeção na página da extensão ou dependência maliciosa lê as
chaves.

**Mitigação:** chaves cifradas com AES-GCM (PBKDF2 ≥ 310k), desbloqueadas só em
memória; nunca em log, exportação, URL ou mensagem para content script; CSP sem
inline/eval; sem dependência de runtime no app.

**Residual:** extensão comprometida no nível do navegador está fora do escopo.

## T4 — Custo fora do orçamento

**Cenário:** chamadas concorrentes, retries ou fallback para modelo pago estouram
o limite.

**Mitigação:** Zero Cost Lock — classificação `FREE_VERIFIED`/`PAID`/`UNKNOWN`
com validade, bloqueio de UNKNOWN/vencido, reserva antes de disparar, retries
contam, sem fallback automático pago, limites por missão/provedor/dia.

## T5 — Execução duplicada ao retomar

**Cenário:** missão retomada reenvia prompt já enviado (custo/duplicidade).

**Mitigação:** checkpoint por passo (`pending → sent → answered`); passo `sent`
sem resposta é reconciliado (procurar mensagem existente) e, na dúvida, o usuário
decide [Capturar existente] [Reenviar] [Pular]; APIs usam chave de idempotência
quando disponível.

## T6 — Abuso da regra DNR

**Cenário:** regra ampla enfraquece proteções de terceiros fora do modo embutido.

**Mitigação:** regra dinâmica só quando o modo é ativado, com `sub_frame`,
`requestDomains` do catálogo e `initiatorDomains` da extensão; remove apenas
`x-frame-options` e `content-security-policy(-report-only)`; nunca COOP/COEP;
desligar remove a regra. Teste negativo garante headers no topo do site.

## T7 — Catálogo remoto adulterado

**Cenário:** JSON remoto com URL/seletor malicioso.

**Mitigação:** somente dados, schema zod, HTTPS, cache + fallback embutido,
domínio novo exige permissão de host em runtime; nenhum campo é avaliado como
código.

## T8 — Conteúdo enganoso no consenso

**Cenário:** concordância automática, consenso falso, fontes inventadas.

**Mitigação (planejada/em curso):** avaliação independente da síntese, detecção de
aprovação sem justificativa, objeções abertas, verificação de fatos com fonte/data
e aviso “consenso não é prova de verdade”.
