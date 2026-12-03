# Arquitetura

## Fluxo de uma comparação

```
[UI comparador] --RUN_ALL--> [service worker]
                                 |  cria job (chrome.storage.session)
                                 |  prepara DNR da aba (XFO/CSP só em sub_frame)
                                 v
                        tabs.sendMessage (todos os frames)
                                 |
                 [content script em cada iframe]
                  acha input -> escreve -> envia -> observa
                                 |
                    CS_PROGRESS / CS_DONE
                                 v
                     [service worker] --JOB_UPDATE--> [UI]
                                 |
                        grava no IndexedDB ao terminar
```

Plano B: `RUN_ALL` com `mode: "tabs"` abre cada plataforma em aba própria. O content
script pergunta ao worker (mensagem `CS_HELLO`) se há job pendente para a origem dele,
executa e devolve o resultado pelo mesmo caminho.

## Decisões

1. **Config no bundle, não remota.** O catálogo entra no pacote e no `dist`. Atualizar
   seletor exige novo build — mais lento que config remota, mas elimina a superfície
   "quem tem push muda o comportamento de todos".
2. **DNR com escopo mínimo.** Só `sub_frame`, só na aba do comparador (`tabIds`), só
   domínios do catálogo, e só `x-frame-options`/`content-security-policy`. Nada de
   `main_frame`, nada de `<all_urls>` (ver `docs/threat-model.md`).
3. **Content script só nos 24 domínios.** `matches` enumerado, não `<all_urls>`.
4. **BYOK.** A chave nunca sai do `chrome.storage.local`, em chave separada
   (`apiSecret`), e não entra no export. Não existe backend nosso.
5. **Protocolo inferido da URL.** O usuário cola a URL; `detectProtocol` decide entre
   OpenAI-compat, Anthropic e Gemini.
6. **Serviço de worker sem estado em memória.** Jobs vivem em `storage.session`, porque
   o service worker do MV3 é derrubado a qualquer momento.
7. **Classificação da resposta na UI, não no content script.** O content script devolve
   texto bruto; limpeza, estabilidade e escolha ficam em `core/extract.js` (puro,
   testável em Node).

## Modelo de dados

```js
Run = {
  id, createdAt, prompt, templateId,
  panels: [{ providerId, name, status, text, error }],
  analysis: "texto final"
}
```

`status ∈ idle | pending | running | capturing | done | error`.

## Limites de projeto

- `maxPanels` 1–9; `maxHistory` 10–1000.
- Captura com teto de 150 s e 2 rodadas estáveis.
- Análise com teto de 90 s e `AbortController`.

## Por que não framework

Sem bundler, sem dependência de UI. O build é cópia de arquivos — reproduzível e
auditável em minutos. O custo é não ter hot reload; o ganho é não ter cadeia de
suprimentos.
