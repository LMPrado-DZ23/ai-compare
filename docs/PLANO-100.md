# Plano 100% — paridade funcional com o AI Compare 5.2.5

## O que "100%" pode e não pode significar

**Não pode** significar copiar o pacote. Três motivos técnicos, um jurídico:

1. O pacote deles chama servidores deles (`aicompare.club`, Firebase `aicompare-12989`,
   Stripe com price IDs deles). Copiar o código não faz esses serviços funcionarem para
   nós — quebraria em login, cobrança e análise.
2. O ID da extensão está amarrado ao pacote assinado da Chrome Web Store
   (`dkhpgbbhlnmjbkihoeniojpkggkabbbl`). O nosso é outro ID, por construção.
3. Metade do valor está em dados e textos deles (119 KB de handlers, 55 locales, prompts,
   personas). Reproduzir isso byte a byte é copiar obra alheia.
4. Juridicamente, redistribuir o código deles não é nosso.

**Pode** significar: mesma superfície de funcionalidade, mesmo comportamento observável
para o usuário, reimplementado por nós, com a marca DZ23 — incluindo o backend que hoje
não existe.

## Fases

| Fase | Entrega | Aceite verificável | Depende de |
|---|---|---|---|
| P0 | Marca DZ23, plano, decisões | build com nome DZ23; doc aprovado | nada |
| P1 | Motor de passos v2 (focus, setValue, triggerEvents, submit multi-estratégia com detector de sucesso, paste, wait) | testes de validação/plano + E2E de job | nada |
| P2 | 24 handlers migrados para v2, captura de link público, upload de arquivo | 24 configs válidas; captura de link testada em 2 sites reais | sua conta |
| P3 | Telas que faltam: homepage, favoritos, histórico completo, agentes, timeline/share | E2E de cada tela; navegação sem beco | nada |
| P4 | Backend: auth (e-mail/senha + Google), sync, análise com cota/pontos | docker-compose sobe; E2E contra backend local | domínio + OAuth |
| P5 | Stripe (checkout/portal/faturas/código), agendador com e-mail | fluxo de teste do Stripe; job agendado envia e-mail | conta Stripe + SMTP |
| P6 | Remote Search (pareamento, relay WS, E2E de frames) | pareamento real celular↔desktop | app mobile + dominio |
| P7 | i18n (pt-BR, en, es + os 55 do alvo), revisão independente, relatório de paridade | matriz 100% PASS ou NOT_TESTED justificado | revisão por outro agente |

## Decisões congeladas

- **Marca:** `Arena` (curto) / `Arena` (nome). Trocável em um único
  módulo (`src/core/brand.js`) e no manifest.
- **Backend próprio**, nunca o deles. Mesmo contrato de API, implementação nossa.
- **Sem config remota** e **sem DNR em main_frame** — desvios conscientes e documentados,
  que não afetam funcionalidade percebida.
- **Nenhum dado do usuário sai da máquina** sem o usuário pedir análise.

## Bloqueios externos (não são código)

| Item | Precisa de |
|---|---|
| P4 | domínio ou subdomínio + credencial OAuth Google |
| P5 | conta Stripe (modo teste serve) + SMTP/Resend |
| P6 | app mobile (ou PWA nosso) para parear |
| P2/P7 | sessão logada nas 24 plataformas |

Enquanto não houver credencial, P4–P6 rodam local (docker + Stripe CLI + MailHog) e ficam
marcados como verificado-local, não produção.

## Ordem de execução

P0 → P1 → P3 → P2 → P4 → P5 → P6 → P7. P2 vem depois de P3 porque validar 24 sites exige
a UI nova (favoritos/histórico) para repetir testes rápido.

## Status em 2026-12-02 (v0.3.0)

| Fase | Estado | Evidência |
|---|---|---|
| P0 marca | concluída | `src/core/brand.js`, manifest/package/telas |
| P1 motor v2 | concluída | `src/core/handlers.js`, 10 testes, catálogo migrado |
| P3 telas | **em andamento** | home, histórico, opções e favoritos prontos; falta timeline/share |
| P4 backend | **em andamento** | deploy real na Vercel funcionando (`ai-compare-replica.vercel.app`); falta KV, domínio próprio e chaves |
| P2 handlers reais | **parcial com evidência** | sonda: 15/24 com composer na página pública; 9 exigem login/captcha ou domínio morto |
| P5 Stripe/agendador | **concluída em local** | Stripe (checkout, portal, webhook) + agendador local com alarme e e-mail via Resend; produção depende de chaves |
| P6 Remote Search | **em andamento** | relay + cripto + cliente + UI + ticket verificados; falta app mobile e execução ponta a ponta |
| P7 i18n + revisão | não iniciada | — |

