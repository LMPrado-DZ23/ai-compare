# P0 — Causa raiz: login e sessões Web (2026-12-02)

## Sintoma

O dono não consegue entrar nas IAs dentro do DZ23; o concorrente mostra ChatGPT,
Claude e Gemini autenticados lado a lado.

## Causa raiz (por que o login falhava)

1. **O produto só sabia executar em painéis embutidos (iframe).**
   `content.ts` retornava cedo quando `window.top === window.self`, e o debate
   enviava `postMessage` apenas para `iframe[data-frame]`. Não existia nenhum
   caminho de aba.
2. **Login dentro de iframe é tecnicamente impossível para esses provedores.**
   - Google OAuth (Gemini, e login do ChatGPT via Google) envia
     `X-Frame-Options`/CSP `frame-ancestors` e quebra o fluxo quando emoldurado;
     o usuário fica preso em tela branca/loop.
   - Cloudflare (Claude) responde "Executando verificação de segurança" dentro do
     iframe; a verificação não conclui em contexto de terceiro.
   - Cookies de terceiros particionados/limitados impedem a sessão existente de
     valer no iframe da extensão.
3. **Consequência:** a única forma correta é a **aba real** com o perfil normal do
   navegador. Isso exige três coisas que faltavam: abrir/gerenciar abas, um
   transport por `chrome.tabs.sendMessage` e pré-checagem de sessão por aba.

## Referência analisada (AI Compare 5.2.5, pacote do dono)

Manifest da extensão concorrente, lido localmente:

- `content_scripts` com `all_frames: true` e `matches: <all_urls>`, em
  `document_start`;
- `declarative_net_request` com ruleset estático (`config/rules.json`);
- `content_security_policy.extension_pages` com `frame-src *`;
- `host_permissions: <all_urls>`, permissões `tabs`, `scripting`, `storage`.

Conclusão: o concorrente **embute os chats reais em iframes** e usa DNR para os
cabeçalhos, exatamente como o DZ23 faz — não existe truque de sessão. A diferença
era o padrão do DZ23: eu havia invertido para abas, escondendo os chats reais.
Correção: **painéis embutidos voltam a ser o padrão** (3 chats lado a lado +
Gemini em aba) e o modo abas fica como alternativa para provedor incompatível.

## O que foi implementado

- **Modo Abas orquestradas** (padrão na extensão):
  `background.ts` registra abas por missão (`DZ23_OPEN_TAB`, `autoDiscardable:false`),
  encaminha pedidos (`DZ23_TAB_ASK`), foca (`DZ23_FOCUS_TAB`), fecha no fim
  (`DZ23_CLOSE_TABS`) e responde sonda (`DZ23_TAB_PROBE`).
- **Content script** passou a operar na aba principal, aceitando apenas mensagem
  de runtime com `sender.id === chrome.runtime.id`; fora de missão permanece inerte.
- **Minhas conexões** (`src/core/connections.js` + UI no Diretório e Ajustes):
  estado por provedor com `Conectado`, `Disponível sem login`, `Precisa de login`,
  `Sessão expirada`, `Verificando`, `API configurada`, `Limite atingido`,
  `Indisponível`, `Incompatível com painel`, `Não testado`; botões
  **Verificar** (por provedor), **Verificar todas** e **Conectar** (abre a aba
  oficial focada e reverifica a cada 5 s por até 5 min).
- **Boot**: carrega o histórico de conexões e verifica as abas do workspace em
  segundo plano, sem exigir novo login.
- **Orquestrador**: `startDebate` só convoca provedores operacionais
  (`connected`/`available`/`api`); falha tipada impede resposta/voto fictício.

## Evidência real coletada (perfil sem sessão)

Sonda nas páginas ao vivo, com a extensão carregada:

| Provedor | Resultado | Classificação |
|---|---|---|
| chatgpt.com | 7 marcadores de login, sem campo | `login` |
| claude.ai | redireciona `/login`, 2 marcadores | `login` |
| gemini.google.com | redireciona para contas Google | `login` |
| chat.deepseek.com | desafio "confirme que você é humano" | `unavailable` (marcador `limitMarker` ainda vazio) |

E2E da extensão (13/13) inclui cenário que abre **aba real** do ChatGPT, envia e
recebe falha tipada "precisa de login", e cenário que renderiza **37** linhas em
Minhas conexões com estado real.

## O que NÃO foi provado

- Missão completa com 2+ contas autenticadas: depende de login humano no perfil de
  teste. As sessões do Chrome do dono não são transferíveis (copiar cookies é
  proibido pelo projeto).
- Reconhecimento de sessão **já autenticada** em produção: mesma dependência.
- Deploy Vercel: sem `.vercel/project.json` e sem token/CLI nesta máquina.

## Próximos passos técnicos

1. `limitMarker` do DeepSeek com o desafio observado (`iframe` Cloudflare / título).
2. Homologar os 12 provedores prioritários com conta real e preencher a matriz.
3. Deploy autorizado na Vercel quando houver vínculo do projeto.
