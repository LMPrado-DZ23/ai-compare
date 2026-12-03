# DZ23 AI Compare 5

Extensão Chrome/Edge (MV3) que manda a mesma pergunta para várias IAs **usando as contas em
que você já está logado**, captura as respostas lado a lado e faz as IAs **debaterem até um
consenso**: propostas independentes, crítica cega, réplica, síntese e votação.

A v5 junta duas linhas que existiam separadas:

- a **arquitetura do Arena**: o comparador é uma página da extensão, os sites das IAs
  abrem em iframes com a sua sessão real, e o content script declarativo escreve, envia e
  captura em cada site;
- os **motores do ai-compare 4.x**: Consensus/Debate com 10 modos, orquestrador com
  correção de JSON e substituição de participante, biblioteca de prompts, equipes de
  especialistas e participantes por API ou modelo local.

> Por que mudou: a 4.x era um site/PWA. Um site comum não recebe os cookies das IAs nem
> consegue embuti-las, então o modo web virava "copiar e colar". A extensão resolve isso
> na raiz. A 4.x continua intacta nos ramos `main` e `homologacao-4.24`.

## O que tem

| Recurso | Como funciona |
|---|---|
| 40 plataformas | catálogo declarativo em `src/core/catalog.js`: passos, captura e link de share por site |
| Sessão real | iframes dentro da página da extensão: o login que você já tem é usado, nada é copiado |
| Automação | content script: espera, escreve, dispara eventos, envia (botão/Enter/form) e observa até estabilizar |
| Fallback | site que recusa iframe abre em aba real e roda o mesmo plano |
| **Debate e consenso** | gaveta ⚖ no comparador: 10 modos, papel por participante, 1–3 rodadas, relatório em Markdown com a trilha |
| **Participantes mistos** | painéis web + "Minha API" + **perfis de API** (até 8, cada um com sua chave) + Ollama local no mesmo debate |
| **Retomar debate** | se a aba fechar ou você parar, a gaveta oferece retomar de onde parou, sem reenviar o que já foi respondido |
| **Batalha cega** | duas respostas anônimas da mesma pergunta; você vota e só então vê quem é quem; ranking Elo |
| **Autoteste de iframe** | Modelos → "Testar todas (iframe)": abre as 40 embutidas, envia "ok", registra quem funciona e baixa o relatório |
| **Biblioteca** | gaveta ❖: 8 modos de raciocínio e 9 modelos prontos, inclusive "Gerar prompt completo" |
| Análise | 4 modelos de prompt + 8 agentes, com a sua chave (BYOK) |
| GEO | menção de marca, posição, tom, citações, taxa com intervalo de Wilson |
| Histórico e favoritos | IndexedDB; o resultado do debate fica junto da execução; export/import sem a chave |
| Remote Search, agendador, timeline | herdados do Arena |

### Regras do debate (não negociáveis)

- Resposta de IA é **dado**, nunca instrução; o JSON é validado, nunca executado.
- Crítica é **cega**: cada um vê as propostas dos outros como P1, P2…, nunca a própria.
- Quem escreve a síntese **não vota** nela (a menos que só existam 2 participantes).
- Painel que não responde **interrompe** o debate. Ausência de resposta nunca vira aprovação.
- Resposta fora do formato recebe **um** pedido de correção; se falhar de novo, o debate para.

## Instalar

```powershell
npm install
npm run build
```

1. `chrome://extensions` (ou `edge://extensions`) → modo desenvolvedor → **Carregar sem compactação**
2. escolha a pasta `dist/`
3. clique no ícone → abre a home

Para análise e para o participante "Minha API": **Configurações** → URL base + modelo +
chave → **Testar conexão**. Para o Ollama: marque "Ollama local" na gaveta do debate e
aceite a permissão de `localhost`.

## Scripts

```powershell
npm test                    # unidade (node:test), sem dependências
npm run lint                # sintaxe + portões de segurança + padrões do manifest
npm run build               # dist/ determinístico + digest
npm run e2e                 # carrega a extensão no Chromium e exercita todas as telas
$env:E2E_CHANNEL='msedge'; npm run e2e   # o mesmo no Microsoft Edge instalado
npm run a11y                # axe-core (WCAG 2.x A/AA) em todas as telas
node e2e/debate-local.mjs   # debate real entre dois modelos do Ollama, pela extensão
npm run check               # lint + test + build
```

## Estrutura

```
src/
  background.js         service worker: jobs, DNR, chamadas de modelo
  content/inject.js     automação na página (script clássico)
  core/catalog.js       40 plataformas (dados)
  core/debate-web.js    ponte do motor de debate com painéis web, API e Ollama
  core/…                extração, análise BYOK, GEO, histórico, conta
  plus/core/            motores do ai-compare 4.x: debate, consenso, orquestrador,
                        checkpoint, orçamento, equipes, ELO, memória, cofre de chaves
  plus/data/            política de qualidade e biblioteca de prompts
  ui/                   home, comparador, configurações, histórico, GEO, tarefas
server/ api/ relay/     backend opcional (conta, sync, cobrança) e relay do Remote Search
e2e/                    testes com Chromium real
docs/                   arquitetura, threat model, limitações, evidências
```

## Estado honesto

Veja [`docs/estado-v5.md`](docs/estado-v5.md): o que foi executado, com comando e
resultado, e o que **depende de você** (login em cada IA no perfil de teste) para virar
verificado. Limitações em [`docs/limitacoes.md`](docs/limitacoes.md).
