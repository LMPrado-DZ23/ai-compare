# ADR 0004 — Extensão orquestradora de debate (MV3)

- Status: aceito
- Data: 2026-12-02
- Contexto: DZ23 AI Compare 4.0.0 (app + extensão MV3 com painéis embutidos)

## Decisão

A extensão é o produto principal e roda **sem servidor**. O app (`app.html`) é a
sede da UI **e do orquestrador**; o service worker só roteia mensagens, gerencia
abas e regras DNR. O debate nunca roda no service worker (MV3 o encerra em ~30 s
ocioso).

Modalidades de participante, combináveis na mesma missão:

| Modalidade | Como | Custo |
|---|---|---|
| **Web** (padrão) | contas já logadas no navegador, via abas orquestradas | zero |
| **API Local** | chaves do usuário, cifradas na extensão (WebCrypto) | conforme provedor |
| **Local** | Ollama em `localhost:11434` | zero |
| **Manual** | copiar/colar (WEB_ASSISTED) | zero |
| **API Cloud** (opcional) | gateway da Vercel, chaves só no backend | conforme provedor |

O site da Vercel continua no ar em modo assistido + página de download + gateway
opcional; o build dele não pode quebrar.

## Decisão do dono sobre automação Web

O dono autorizou automatizar **as próprias contas Web** (preencher, enviar, ler),
aceitando o risco de termos de uso. Implementação:

- `WEB_COMPATIBLE` só onde funciona tecnicamente; ativação **por provedor** com
  aviso de risco na primeira vez;
- **sem** contornar CAPTCHA, login, limite de uso ou anti-bot; se o provedor
  bloquear, o participante cai para `WEB_ASSISTED` (manual);
- modo padrão **abas orquestradas**, sem alterar cabeçalhos;
- modo **painéis embutidos** é opcional, com consentimento explícito.

## Alternativas consideradas

1. **Somente API** — simples e estável, mas exige chave paga/gratuita e ignora as
   contas que o usuário já tem (contraria Web First/Free First).
2. **Somente manual** — zero risco, mas não é orquestrador.
3. **Servidor próprio orquestrando** — quebra Local First e expõe sessões.
4. **Painéis embutidos como padrão** — visualmente melhor, porém enfraquece
   proteções de terceiros e é frágil (CSP/anti-bot); por isso é opcional.

## Consequências

- A extensão precisa de `storage`, `unlimitedStorage` e hosts Web do catálogo;
  hosts de API/Ollama/gateway e `declarativeNetRequestWithHostAccess` são
  **opcionais**, pedidos em runtime.
- O modo embutido usa regra DNR dinâmica restrita a `sub_frame` + `requestDomains`
  + `initiatorDomains`, removendo só `x-frame-options` e CSP; desligar remove a
  regra. Nunca `main_frame`, nunca COOP/COEP.
- Automação Web é frágil por natureza: seletores mudam, há captcha e throttling.
  O produto declara estado real por participante e nunca finge sucesso.

## Riscos assumidos

- Termos de uso de cada provedor (decisão do dono, com aviso).
- Detecção/limite de uso: tratado como estado `limitMarker` e queda para manual.
- Chaves locais: cifradas, em memória só durante a sessão; nunca em exportação.
