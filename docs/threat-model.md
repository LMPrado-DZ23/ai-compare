# Threat model (mini, STRIDE simplificado)

## Ativos

| Ativo | Por que importa |
|---|---|
| Chave de API do usuário | custo financeiro direto e acesso ao provedor |
| Conversas/histórico local | conteúdo privado (perguntas e respostas) |
| Sessões logadas nas 24 plataformas | a extensão escreve em páginas autenticadas |
| Integridade do pacote | código roda com permissões amplas |

## Atores e fronteiras de confiança

- **Usuário** — confiável.
- **Páginas das plataformas** — não confiáveis: qualquer página do catálogo pode hostilizar o content script (DOM adulterado, XSS interno, prompt injection na resposta).
- **Provedor de API** — semiconfiável: recebe o texto consolidado quando o usuário pede análise.
- **Outra extensão / site qualquer** — fora de fronteira; não deve alcançar nada nosso.

## Ameaças e mitigação

| # | Ameaça | Mitigação no código |
|---|---|---|
| T1 | Ataque de enquadramento: página externa embute ChatGPT e comanda o painel | DNR só na aba do comparador (`tabIds`) e só `sub_frame`; `main_frame` nunca é tocado |
| T2 | Extensão vira vetor de XSS ao renderizar resposta de terceiro | nenhum `innerHTML` no projeto (lint bloqueia); tudo por `textContent` |
| T3 | Execução remota de código | sem config remota, sem `eval`, sem `new Function` (lint e build bloqueiam) |
| T4 | Vazamento da chave | `apiSecret` em chave separada; export não inclui; nunca vai para content script nem para as páginas |
| T5 | Content script lendo toda a navegação | `matches` enumerado com 24 domínios; sem `<all_urls>`, sem leitura de clipboard |
| T6 | Prompt injection na resposta capturada | a análise recebe texto delimitado e o resultado é exibido como texto, não executado; o modelo não tem ferramentas |
| T7 | Job sequestrado por outra extensão/página | mensagens só por `chrome.runtime`; job amarrado a `providerId` + origem; jobId com nonce e TTL de 15 min |
| T8 | Exfiltração pelo provedor de API | escolha do usuário; a extensão não envia nada sem clique em Analisar |
| T9 | Pacote adulterado | build determinístico com digest em `dist/build-report.json`; sem dependências de runtime |
| T10 | Permissão excessiva | `clipboardRead`, `webNavigation`, `identity` **não** pedidos; lint verifica |

## Riscos aceitos (conscientes)

- **A extensão escreve em páginas autenticadas.** É a função do produto; mitigado por só agir quando o usuário clica em Comparar e por um job por vez.
- **Seletores são de terceiros.** Um site pode induzir captura errada; o pior caso é texto errado no painel, nunca execução.
- **XFO/CSP removidos na aba do comparador.** Necessário para embutir; o escopo é a aba e só `sub_frame`. A aba do comparador é nossa, sem formulário de terceiro.
- **Conteúdo capturado vai ao provedor escolhido** quando o usuário pede análise — é o mesmo que copiar e colar no chat do provedor.

## O que este documento não cobre

- Segurança do lado do provedor de API.
- Termos de uso das 24 plataformas automatizadas.
- Riscos de conta (CAPTCHA, bloqueio por automação) — ver `docs/limitacoes.md`.
