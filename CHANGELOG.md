# Changelog

Todas as mudanças relevantes deste projeto. Formato baseado em
[Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e versionamento
semântico.

## [4.24.0] — 2026-12-02

### Adicionado

- **Abas orquestradas como modo padrão**: cada IA abre em aba real com a sessão
  normal do navegador; `background` registra as abas por missão, encaminha
  perguntas, foca e fecha; `content` opera na aba principal aceitando apenas
  mensagem da própria extensão.
- **Minhas conexões** (Diretório e Ajustes): estado real por provedor
  (`conectado`, `precisa de login`, `sessão expirada`, `limite`, `indisponível`,
  `incompatível com painel`, `não testado`), com **Verificar**, **Verificar
  todas** e **Conectar** (abre o login oficial e reverifica sozinho).
- **Sonda de sessão por aba** (`DZ23_TAB_PROBE`): distingue campo de mensagem
  presente, login pendente e captcha/limite — iframe carregado não conta como
  sessão.
- **Pré-checagem no orquestrador**: só participantes operacionais entram na
  missão; os demais aparecem com motivo, sem resposta/voto fictício.

### Corrigido

- Login dentro de painel embutido era impossível (OAuth/Cloudflare bloqueiam
  iframe); o fluxo oficial agora acontece em aba, com reverificação automática.
- Rótulo do logotipo (`label-content-name-mismatch`) corrigido: axe sem
  violações na página da extensão.

### Testes

- 274 testes unitários; E2E da extensão **13/13** (inclui aba real e 37 linhas de
  conexões); E2E do site **21/21**.

## [4.23.0] — 2026-12-02

### Adicionado

- **Memória persistente por projeto**: requisitos, decisões, preferências,
  restrições e arquitetura, isolados por workspace, injetados no objetivo do
  debate e recarregados na interface; limite de 12.000 caracteres no total.
- **Chat do debate**: proposta, crítica, réplica, voto e resultado final com
  autor identificado; sem duplicatas e com `textContent` (sem XSS).
- **Equipe até 64 participantes** no motor e na UI (antes 24/8); testes com
  **16** e **32** participantes provam o fim do teto de 8.

### Corrigido

- Chat procurava `agentId`, mas o registro grava `agent` (`findRecord` cobre os dois).
- Memória não recarregava após reload; agora `hydrateMemory()` roda na view.
- Objetivo composto podia passar de 12.000 caracteres; truncamento com teste.

### Testes

- **234 testes**; E2E site **17/17** (memória após reload); extensão 10/10.
- Contas Web reais e envio nos 3 novos provedores seguem `NOT_TESTED`.
## [4.22.0] — 2026-12-02

### Adicionado

- **Catálogo com 37 plataformas**: Lumo (Proton), Brave Leo e EcoGPT, sem remover
  nenhuma das 34 anteriores.
- **Classificação de autenticação** por provedor: sem login, convidado limitado,
  login, local e não testado — conservadora, sem inferir acesso.
- **Filtros no Diretório**: Todas, Sem login, Gratuitas, Minhas IAs, Por API e
  Locais.
- **Chat do debate**: proposta, crítica (objeções com severidade), réplica
  (veredito), voto e resultado final, com autor identificado; texto inserido com
  `textContent` e sem duplicatas.
- **Correção**: o chat procurava `agentId`, mas o registro grava `agent`;
  `findRecord` aceita os dois, com teste de regressão.

### Limites declarados

- Envio real em Lumo, Brave Leo e EcoGPT: **não testado**.
- Missão real com contas Web autenticadas: **não testada**.
- 227 testes; E2E site 16/16; extensão 10/10.
## [4.21.0] — 2026-12-02

### Adicionado

- **Anexos de texto no orquestrador**: até 5 arquivos (txt/md/csv/json/log/
  yaml/js/ts/html/css), 20 mil caracteres por arquivo e 60 mil no total, com
  chips na interface e o conteúdo entrando no objetivo da missão.
- **Privacidade**: o anexo **não** é gravado no rascunho, no armazenamento nem
  na exportação; `preparePrompt` mantém o conteúdo só na memória da missão
  (`startDebate(goalOverride)`).

### Corrigido

- Truncamento respeita o teto exato, incluindo o marcador de corte.
- Testes cobrem limite exato e ausência do anexo no draft persistido.

### Limites declarados

- **Imagens não são suportadas** (nem upload Web nem multimodal de API).
- **PDF/DOCX não são extraídos**; usar texto puro/colar.
- 219 testes; E2E site 15/15; extensão 10/10.
## [4.20.0] — 2026-12-02

### Adicionado

- **Fluxo único do orquestrador**: o compositor "Fale só com o orquestrador"
  grava o texto como objetivo, leva ao workspace e chama `startDebate`, que
  pergunta a cada painel e roda PROPOSAL → CRITIQUE → REBUTTAL → SYNTHESIS →
  VOTE. O formulário de missão continua na tela para configuração manual.
- **Prova A→B**: `tests/debate-flow.test.mjs` captura os prompts reais do motor
  e verifica que a proposta de A chega a B anonimizada (Pn, sem nome do autor),
  que A não critica a própria proposta e que a réplica volta só ao autor.
- **Batalha cega** (`src/core/battle.js`): sorteio A/B, revelação só no voto e
  atualização do ladder Elo local.
- E2E da extensão cobre o compositor iniciando o debate (10/10).

### Testes

- **214 testes**; E2E site 14/14; extensão 10/10.
- Contas Web/API reais seguem `NOT_TESTED`.
## [4.19.2] — 2026-12-02

### Adicionado

- **Dola** no Diretório com o **ícone oficial** (PNG 198×198, kind color) e cor
  de marca `#7c3aed`.
- **Duck.ai**, **DeepAI** e **MiMo Studio** como atalhos gratuitos acessíveis
  pelo navegador (`supportIframe: false` com motivo explícito; nenhum deles é
  declarado automático).
- Catálogo em **34 provedores**; manifesto e config regenerados.

### Corrigido

- Cores de marca `[data-brand]` para os quatro provedores novos (antes caíam no
  fallback cinza; lint acusava 4 avisos).
- Build versiona `app.css`/`main.js` e `/assets` deixou de ter cache de 1h
  (correção de CSS antigo em cache).

### Testes

- **209 testes**; E2E site 14/14; extensão 9/9. Os três novos provedores seguem
  `NOT_TESTED` para automação.
## [4.19.1] — 2026-12-02

### Corrigido

- **CSS antigo em cache**: `assets/app.css` e `src/main.js` passam a ser
  referenciados com `?v=<versão>` no build, e `/assets/*` na Vercel deixa de
  usar `max-age=3600` (agora `max-age=0, must-revalidate`). Isso explica o
  print em que o rodapé do card ainda vazava: o navegador servia o CSS anterior.
- E2E do diretório continua exigindo 0 elementos fora do card em 30 cards.

## [4.19.0] — 2026-12-02

### Adicionado

- **UI de chaves em Ajustes**: senha local, desbloquear/bloquear, escolher
  provedor, salvar chave e **apagar todas** (com confirmação). Cifra AES-GCM +
  PBKDF2 310k via `keys.js`; `chrome.storage.local` na extensão, memória no site.
- Camada `keys-store` (save/unlock/lock/list/wipe/add/hasVault) e
  `chromeAdapter`, com **10 testes**.

### Corrigido

- **Perda de dados**: salvar com senha errada não sobrescreve mais o cofre
  (guarda em `add`, com teste de regressão que falha se removida).
- `hasVault` valida o cofre com `parseVault` e **falha fechada** em erro de
  storage; cofre ilegível/legado não vira impasse (save recria, wipe remove).
- Sessão preservada: `unlock`/`wipe` com senha errada não derrubam mais o cofre
  aberto; estado só é registrado após sucesso.
- **Diretório**: selos e botão “Adicionar” não vazam mais para fora do card
  (`min-width: 0` + `flex-wrap` no rodapé); E2E novo mede 0 elementos fora do
  card em 30 cards.

### Testes

- **204 testes**; E2E site 13/13; extensão 9/9.
- E2E do cofre na extensão: ainda `NOT_TESTED` (ver `docs/PENDENCIAS.md`).
## [4.18.1] — 2026-12-02

### Corrigido

- **Build determinístico**: `extension/config/providers.json` não carrega mais
  `generatedAt`; rodar o build não deixa a árvore suja.
- **Média de latência**: passa a incluir `latencyMs` das respostas de API, não
  só `elapsedMs` do transporte Web; extraída para `src/core/latency.js` com
  **4 testes** (elapsedMs, latencyMs, mistura, inválidos).
- **Skip link**: removida a duplicata no shell (o `index.html` já tinha); E2E
  exige exatamente um e o foco respeita `prefers-reduced-motion`.

### Testes

- **194 testes**; E2E site 13/13; extensão 9/9.

## [4.18.0] — 2026-12-02

### Entrega

- Matriz de requisitos atualizada para **4.18.0**, com os módulos 4.12–4.18
  (cofre, API local, retry/circuito, limitador, latência, catálogo).
- Relatório de testes e handoff sincronizados com **189 testes** e o estado real
  (PASS/PARTIAL/NOT_TESTED/BLOCKED).

## [4.17.0] — 2026-12-02

### Adicionado

- **Limitador de concorrência (Fase 5.2)**: `src/core/limiter.js` com fila em
  ordem, no máximo N tarefas simultâneas, rejeição que não trava a fila e
  validação de entrada. 3 testes determinísticos.

### Notas

- O limitador ainda não está ligado ao laço do orquestrador; integração fica
  `NOT_TESTED`.
## [4.16.0] — 2026-12-02

### Adicionado

- **Latência por resposta no debate**: o orquestrador mede o tempo de cada
  transporte (relógio injetável nos testes) e grava `elapsedMs` no registro; o
  painel de debate mostra a média em ms por resposta.
- Teste com relógio controlado (25 ms por chamada) sem depender de tempo real.

### Testes

- 186 testes de unidade; E2E site 13/13; extensão 9/9.

## [4.15.0] — 2026-12-02

### Adicionado

- **Retry/circuito integrados ao caller orçado**: `createBudgetedCaller` agora
  aceita `retry` e `breaker`; cada tentativa **reserva de novo**, libera em
  falha e só commita no sucesso. Circuito aberto bloqueia antes de chamar.
- 2 testes novos: retry com re-reserva (orçamento volta a 10 disponível) e
  circuito aberto sem chamar o provedor (1 chamada no total).

### Testes

- 185 testes de unidade; E2E site 13/13; extensão 9/9.
- Chamada real segue `BLOCKED_BY_EXTERNAL_DEPENDENCY` (sem chave/Ollama).
## [4.14.0] — 2026-12-02

### Adicionado

- **Resiliência de chamadas (Fase 5.2)**: `src/core/resilience.js` com
  - retry exponencial limitado (padrão 3 tentativas, 200 ms → 2 s) **só para
    erros transitórios** (rede, timeout, HTTP 429/5xx); erro de chave/prompt não
    é repetido;
  - **circuit breaker** por provedor (limite de falhas, cooldown e teste
    meio-aberto) e `createResilientRunner` que bloqueia com circuito aberto;
  - espera injetável para testes determinísticos.
- 5 testes novos (transitório × permanente, backoff, esgotamento, circuito,
  runner bloqueando com circuito aberto).

### Notas

- A integração do retry/circuito dentro de `createBudgetedCaller` ainda não foi
  feita: `NOT_TESTED` (o orçamento já reserva/commita por chamada).
## [4.13.0] — 2026-12-02

### Adicionado

- **Adaptador HTTP da API Local** (`src/core/api-local.js`): Ollama,
  OpenRouter, Groq, Cerebras, Mistral, DeepSeek, OpenAI e Anthropic, com
  `fetch` injetável, timeout via AbortController, erros tipados
  (`timeout/http/parse/empty/network`) e extração por provedor.
- **Chamada com Zero Cost Lock**: `createBudgetedCaller` reserva antes,
  commit do custo real depois e libera a reserva em falha.
- Chave nunca vai na URL; Anthropic usa `x-api-key` + versão; Ollama não usa
  Authorization.
- 6 testes novos com mock de rede (inclui reserva/commit/release e bloqueio de
  modelo UNKNOWN).

### Notas

- Chamada **real** aos provedores segue `BLOCKED_BY_EXTERNAL_DEPENDENCY` (sem
  chave/Ollama neste ambiente); o contrato está coberto por mock.
## [4.12.0] — 2026-12-02

### Adicionado

- **Cofre de chaves local (Fase 5.3)**: `src/core/keys.js` com AES-GCM 256 e
  PBKDF2-SHA256 (310.000 iterações), salt/IV aleatórios, payload versionado,
  save/load/delete com adapter de storage, validação do cofre e sessão em memória
  (`unlock`/`lock`).
- Senha curta e iterações abaixo do piso são rejeitadas; texto claro nunca é
  persistido (teste verifica que não aparece no payload).
- 6 testes novos: round-trip, senha errada, adulteração, storage cifrado,
  parse/delete e ciclo de sessão.

### Testes

- 172 testes de unidade (aprox.); E2E site 13/13; extensão 9/9.

### Notas

- Chamadas HTTP reais aos provedores e a UI de chaves ficam `NOT_TESTED`;
  sem chave, a modalidade API Local é `BLOCKED_BY_EXTERNAL_DEPENDENCY`.
## [4.11.0] — 2026-12-02

### Entrega (Fase 10)

- **Matriz de requisitos consolidada** (`docs/matriz-requisitos.md`): fases 0–10
  com PASS/PARTIAL/NOT_TESTED/BLOCKED e evidência por linha.
- **Relatório de testes** (`docs/RELATORIO-TESTES.md`): comandos, saídas,
  cobertura por suíte, screenshots e o que não foi testado.
- **Handoff técnico** (`docs/HANDOFF.md`): mapa do código, decisões que não podem
  regredir, pendências e como provar cada uma.
- **Política de privacidade** (`docs/privacidade.md`) + justificativa de cada
  permissão.
- **ZIP do projeto** publicado junto do ZIP da extensão.

### Números

- 166 testes de unidade; E2E site 13/13; extensão 9/9; CI/Vercel/Pages verdes.

## [4.10.0] — 2026-12-02

### Adicionado

- **Catálogo personalizado exportável/importável** (Fase 3):
  `src/core/catalog.js` serializa com versão/data, valida HTTPS/nome/limite,
  deduplica por URL canônica e mescla sem sobrescrever o existente.
- Botões **Exportar** e **Importar** no Diretório, com contagem de adicionados e
  ignorados; remover provedor personalizado também o tira dos workspaces.
- 5 testes novos de catálogo (versão, URL insegura, duplicata interna, mesclagem,
  campo desconhecido não vaza).

### Testes

- 166 testes de unidade; E2E site 13/13; extensão 9/9.
- Importação via seletor de arquivo no navegador: `NOT_TESTED` (unitário cobre).
## [4.9.0] — 2026-12-02

### Adicionado

- **Diálogo de conflito na retomada**: quando há passo `sent` sem resposta, o
  workspace lista cada participante com **Capturar** (colar a resposta existente),
  **Reenviar** ou **Pular**; só depois de resolver todos a missão continua.
- Nada é reenviado automaticamente; a decisão é sempre do usuário.
- Fase 7 passa a ter UI completa para o núcleo que já existia.

### Testes

- 162 testes de unidade; E2E site 13/13; extensão 9/9; check verde.
- E2E do diálogo (criar checkpoint com conflito e clicar) ainda `NOT_TESTED`.

## [4.8.0] — 2026-12-02

### Adicionado

- **Popup de atalho** (Fase 1): prompt + “Salvar prompt” + “Abrir workspace”. O
  rascunho vai para `chrome.storage.local` e é aplicado pelo app quando o
  workspace está vazio.
- **Permissões limpas**: `storage`, `unlimitedStorage`, `declarativeNetRequest`
  e `sidePanel`; **sem `scripting`**, cookies, tabs, history ou identity.
- **`optional_host_permissions`** para APIs (OpenRouter/Gemini/Groq/Cerebras/
  Mistral/DeepSeek/OpenAI/Anthropic/Hugging Face), gateway da Vercel e
  `http://localhost:11434/*` (Ollama).
- `docs/fase-1.md` com matriz e desvios (DNR fixo por causa do modo padrão de
  painéis; domínio personalizado ainda depende de origem coberta).

### Testes

- E2E novo do popup (salva rascunho no storage): extensão **9/9**.
- Site 13/13; check verde com 162 testes.
## [4.7.0] — 2026-12-02

### Adicionado

- **Retomada que continua a missão**: `runDebate` aceita um estado existente,
  **pula passos já respondidos**, envia apenas os pendentes e segue as etapas a
  partir da atual. O botão **Retomar** do workspace agora continua de verdade.
- Retomada com passo `sent` sem resposta é **recusada** com mensagem clara
  (decisão capturar/reenviar/pular continua no núcleo, sem auto-resolver).
- 2 testes novos de retomada (continuação sem reenvio; recusa de conflito).

### Testes

- 161 testes de unidade; E2E site 13/13; extensão 8/8; check verde.

## [4.6.0] — 2026-12-02

### Adicionado

- **Checkpoint de missão (Fase 7)**: `src/core/checkpoint.js` serializa o debate
  e os passos da etapa (`pending → sent → answered/skipped`), valida o que vem
  do IndexedDB e detecta passo **enviado sem resposta**.
- **Retomada explícita**: banner no workspace quando há missão interrompida, com
  **Retomar** (restaura painel/trilha) e **Descartar**. Nada é reenviado
  automaticamente.
- Conflito de duplicata tem decisão obrigatória: `capture`, `resend` ou `skip`
  (núcleo testado).
- Persistência a cada etapa do debate via `setItem('debate-checkpoint')`.

### Testes

- 6 testes novos de checkpoint (transições, conflito, serialização, lixo/versão,
  missão encerrada).
- 159 testes de unidade; E2E site 13/13; extensão 8/8.

### Notas

- A UI ainda não pergunta a decisão de conflito (o núcleo já suporta) e a
  retomada não reenfileira a etapa sozinha — `PARTIAL`, declarado em
  `docs/fase-7.md`.

## [4.5.0] — 2026-12-02

### Adicionado

- **Orquestrador ligado ao motor**: `src/core/orchestrator.js` conduz
  PROPOSAL → CRITIQUE → REBUTTAL → SYNTHESIS → VOTE com transporte injetável,
  validação antecipada de JSON, **uma tentativa de correção** por resposta,
  abort por sinal/erro e eventos de progresso.
- **Iniciar debate no workspace**: seletor com os **10 modos**, time montado a
  partir dos painéis embutidos e painel de debate (etapa, rodada, aprovação,
  objeções abertas e síntese) atualizado sem recarregar os iframes.
- Transporte real usa `DZ23_ASK`/`DZ23_ANSWER` dos painéis; respostas também
  alimentam a sessão/Histórico.

### Testes

- 5 testes novos do orquestrador (consenso, correção de JSON, inválido
  persistente, falha de transporte, abort).
- 153 testes de unidade; E2E site 13/13; extensão 8/8.

### Notas

- O laço completo com **contas Web reais** (preencher/enviar/ler) continua
  `NOT_TESTED`; Gemini segue só em aba.

## [4.4.0] — 2026-12-02

### Segurança

- **Iframes liberados apenas na aba da extensão**: a regra DNR estática deu
  lugar a uma **regra de sessão com `tabIds`**, que remove
  `X-Frame-Options`/`Content-Security-Policy` só em `sub_frame` dos domínios do
  catálogo e só na aba do app/compare. Outra aba ou página externa mantém todas
  as proteções; a regra morre quando a aba fecha.
- **Teste de ataque E2E**: página externa tenta embutir ChatGPT e enviar
  `DZ23_ASK` → não carrega e não comanda nada. O teste negativo de headers no
  topo continua passando.
- F1 fechado na prática: sem regra global, sem COOP/COEP e sem `main_frame`.

### Notas

- `initiatorDomains` não é suportado para origens `chrome-extension://` no Chrome
  atual; `tabIds` é o mecanismo suportado com o mesmo escopo prático.
- E2E da extensão: 8/8; site 13/13; 148 testes de unidade.

## [4.3.0] — 2026-12-02

### Adicionado

- **Motor de debate (Fase 6)**: `src/core/debate.js` com
  PROPOSAL → CRITIQUE → REBUTTAL → SYNTHESIS → VOTE, crítica com notas por
  critério + objeções validadas, réplica com concessão/defesa, síntese separada,
  voto sem o autor da síntese, DEADLOCK por objeção bloqueante repetida e placar
  ponderado.
- **10 modos**: consenso, melhor, fusão, debate adversarial, advogado do diabo,
  auditoria técnica, brainstorming (sem voto, com ranking), especialistas,
  competição (elimina o pior) e super consensus (100%).
- **Zero Cost Lock (Fase 5.4)**: `src/core/budget.js` com classificação
  FREE_VERIFIED/PAID/UNKNOWN, validade de 30 dias, bloqueio de UNKNOWN/vencido,
  autorização de pago com teto, reserva concorrente e commit do consumo real.
- **Protocolo Mestre** em `docs/protocolo-dz23.md` e matriz em `docs/fase-6.md`.

### Notas

- O motor é puro e testado; a ligação com a UI dos painéis e a captura real de
  respostas ficam para o próximo ciclo (`NOT_TESTED`).

## [4.2.0] — 2026-12-02

### Adicionado

- **Catálogo preservado e classificado**: 30 plataformas (28 exigidas + Z.ai e
  Genspark), 25 perfis de especialista, sem teto fixo de provedores cadastrados.
- Classificação individual por plataforma em `src/data/compatibility.js` e
  `docs/catalogo.md`; `verified` só ChatGPT, Claude e DeepSeek; `apiVerified`
  falso em 100%.
- Provedor personalizado pela interface, com pedido de host em runtime na
  extensão e status `not-tested`.
- Workspace com 24 participantes (recorte visual de 9) e orquestrador com até 24
  e `concurrency` 1–12.

## [4.1.0] — 2026-12-02

### Adicionado

- **Workspace multi-IA**: layouts 1, 2, 3, 4, 6 e 9 (6/9 a partir de 1920px),
  persistidos por workspace; expandir painel em tela cheia com **Esc** para
  voltar; reordenar painéis arrastando o cabeçalho (persistido sem recarregar os
  iframes); “Nova conversa” por painel.
- **Barra de prompt flutuante** (sticky) com “Enviar a todos”, “Grade” e atalho
  **Ctrl+Enter** para enviar aos painéis.
- **Faixa de veredito** no topo: quantas IAs responderam, total de caracteres e
  prévia local (rotulada como heurística) com link para a comparação detalhada.
- **Handshake de 10 s**: se o content script não responder, o painel declara
  “recusou iframe — use Abrir original”, nunca fica em branco sem explicação.
- Cabeçalho de 36px por painel com estado real e ações (nova conversa, recarregar,
  expandir, abrir original, remover).

### Corrigido

- Botões de layout renderizavam como texto (interpolação de array sem `html`).
- Ação de layout usava variável inexistente e caía no catch.

## [4.0.0] — 2026-12-02

### Adicionado

- **Extensão MV3 com o app completo**: o mesmo `index.html`/`src`/`assets`
  roda como `app.html` (hash routing) e o ícone abre essa página; o site na
  Vercel continua igual e sem iframes.
- **Painéis embutidos no Workspace**: até 12 painéis, com iframe, status de
  carregamento, recarregar, expandir e abrir em aba. Provedores marcados como
  `supportIframe: false` mostram o motivo e continuam em aba.
- **Fluxo de duas páginas**: `compare.html?q=&sites=&columns=` com grade 1–4,
  “Enviar a todos”, respostas capturadas e **modo lote** (fila sequencial).
- **Content script em TypeScript strict** com protocolo `DZ23_ASK` →
  `DZ23_STATUS` → `DZ23_ANSWER`, origem exata nos dois lados e `targetOrigin`
  explícito. Adaptadores iniciais: ChatGPT, Claude, DeepSeek e Gemini.
- **Configuração remota versionada** (`config/providers.json` na Vercel) validada
  com **zod**, cache em `chrome.storage.local` e cópia embutida como fallback.
- **Permissões mínimas**: `declarativeNetRequest`, `storage`, `sidePanel`,
  `scripting`; `host_permissions` geradas do catálogo (30 domínios, sem
  `<all_urls>`); CSP `frame-src` restrita aos provedores embutíveis.
- **Regra DNR** só em `sub_frame` dos domínios do catálogo, removendo
  `X-Frame-Options`/CSP e ajustando `Sec-Fetch-*`; `main_frame` intacto.
- **Domínio personalizado**: pedido de permissão em runtime + regra dinâmica
  (por CSP, o iframe de domínio fora da lista abre em aba — documentado).
- **Build** com esbuild: `dist/` (web) e `dist-extension/` (extensão), com
  `npm run typecheck` (tsc strict) no `check`.
- Testes: protocolo/config/adaptadores, manifesto/DNR/CSP, E2E com extensão
  carregada (3 provedores reais em painel), origem forjada ignorada, headers
  anti-enquadramento preservados no topo e regressão do site.

### Alterado

- `npm run check` agora inclui `typecheck`.
- Versão 4.0.0 (arquitetura de extensão com app embutido).

### Notas

- Chrome não casa `initiatorDomains` com origens `chrome-extension://`; o escopo
  efetivo é `requestDomains` + `sub_frame`. O teste negativo comprova que o topo
  do site mantém XFO/CSP.
- Envio/captura dependem dos seletores de cada provedor; quando falham, o painel
  orienta o envio manual.

## [3.1.0] — 2026-12-02

### Adicionado

- **Painéis embutidos lado a lado na extensão** (até 4 IAs): a extensão remove
  `X-Frame-Options`/CSP apenas em `sub_frame` dos 30 domínios do catálogo e
  ajusta `Sec-Fetch-*`; um content script preenche o campo de mensagem com retry.
  Verificado em Chromium real: ChatGPT e Claude carregam dentro do painel.
- Botão “Enviar a todos”, envio individual por painel, colunas 1–4 e fallback
  para abrir em abas/janelas quando o site recusa iframe.
- Permissões da extensão: `storage` + `declarativeNetRequestWithHostAccess`, com
  `host_permissions` geradas do catálogo (sem `<all_urls>`).
- `docs/extensao.md` reescrito com os três modos, limites e riscos de ToS.

### Corrigido

- Rewrites da Vercel: `cleanUrls: true` anulava `/index.html`; desligado, todas
  as rotas (`/workspace`, `/compare`, `/consensus`, `/settings`) respondem 200.
- Canonical/OG passam a ser injetados por destino no build (Vercel ou Pages).
- Modo assistido não pede mais token quando o deploy não tem gateway.

## [3.0.0] — 2026-12-02

Reescrita completa a partir do release candidate V3, mantendo o produto e
corrigindo os defeitos encontrados na auditoria.

### Adicionado

- **Logomarcas dos 30 provedores**: 18 SVGs brancos do Simple Icons (CC0) sobre a
  cor da marca e 12 favicons oficiais em fundo neutro, com fallback automático
  para a inicial. Arquivos locais (sem hotlink), com `NOTICE` de fontes e marcas.
- **Extensão em grade**: abre até 4 IAs lado a lado em janelas posicionadas —
  alternativa legítima ao iframe bloqueado pelos provedores.
- **Modo assistido explícito**: quando o deploy não tem gateway, a interface não
  pede token e mostra o aviso de modo assistido.
- **Token opcionalmente lembrado** no navegador (consentimento explícito).
- **Hospedagem em subpasta**: build aceita `BASE_PATH`/`SITE_URL`; GitHub Pages
  publica em `/ai-compare/` via `pages.yml`, com rewrites gerados por plataforma.
- **Smoke E2E contra URL pública** (`e2e/live.mjs`).

- Arquitetura modular em ESM nativo: `core`, `data`, `lib`, `state`, `ui`.
- Consensus Engine com máquina de estados pura, anonimização na revisão,
  votação em JSON validado, objeção bloqueante e limite de rodadas.
- Gateway privado com allowlist fixa, token de operador em tempo constante,
  bloqueio de custo por provedor, timeout de 25 s e rate limit por instância.
- Execução paralela no comparador (até 3 requisições simultâneas) e missão
  automática no Consensus.
- Persistência em IndexedDB com migração do banco v1 e fallback para
  `localStorage` e memória, com aviso de degradação.
- 8 modos de raciocínio e 8 modelos de prompt na biblioteca.
- PWA: manifest, service worker, ícones 192/512/180, `robots.txt`, `sitemap.xml`
  e card social (`assets/og.svg`).
- Exportação de comparação em Markdown, CSV e JSON.
- Paleta de comandos (Ctrl/⌘ K), atalhos de vista (Ctrl/⌘ 1–7) e trap de foco
  em diálogos com retorno ao gatilho.
- **Extensão MV3** companion com o mesmo catálogo (gerado), permissão única
  `storage`, popup com prompt, cópia e abertura das IAs selecionadas.
- Suíte de 106 testes de unidade, 12 cenários E2E do site e 5 da extensão.
- Adaptadores de hospedagem para **Cloudflare Pages** (`functions/api/`) e
  **Netlify** (`netlify/functions/`), com `_headers` e `_redirects` gerados a
  partir do `vercel.json`; núcleo do gateway sem dependência de `node:`.
- CI no GitHub Actions (lint, unidade, build, E2E e E2E da extensão com xvfb).

### Corrigido

- **CSP quebrava os avatares:** estilos inline removidos; cores por
  `data-brand` no CSS.
- **Perda silenciosa de dados** ao estourar a cota do `localStorage`.
- **Re-render a cada tecla** em buscas e no prompt (agora filtragem local e
  persistência com debounce).
- **Token do operador reinjetado no DOM** a cada render; agora fica só em memória.
- **Consensus exigia todas as chaves** e alternava provedores por paridade;
  agora há atribuição explícita por participante.
- **`openrouter/free` inválido** como modelo padrão; trocado por modelo
  `:free` real.
- **Resposta longa derrubava a chamada;** agora é truncada com aviso.
- **`npm run dev`** dependia de pacote não instalado; agora há servidor próprio.
- Documentação divergente sobre a contagem de testes; agora os números são os da
  execução real.

### Removido

- `dist/` versionado e a duplicação de fontes.
- Código comprimido em linhas únicas e o bundle manual sem módulos.

### Segurança

- `style-src 'self'` mantido, agora compatível com a interface.
- `script-src 'self'` sem exceções.
- `frame-ancestors 'none'`, `object-src 'none'`, HSTS e cache de assets.
- Nenhuma dependência de runtime no site.

## [2.0.0] — 2026-12-01

- Versão anterior recebida: Consensus Engine, 25 papéis, BYOK direto do
  navegador, 18 testes, sem verificação de navegador. Mantida apenas como
  histórico; substituída pela 3.0.0.
