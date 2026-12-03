# Deploy na Vercel — arena.dz23.com.br

## Estado real do deploy (2026-12-02)

| Item | Estado |
|---|---|
| Projeto | `dz23-arena` (renomeado de `ai-compare-replica`) no time **DZ23** (`dz-23`) |
| URL de produção | https://arena.dz23.com.br (alias: ai-compare-replica.vercel.app) |
| `/healthz` | 200 `{"ok":true,"service":"arena","storage":"memory"}` |
| `/v1/plans` | 200 `free`, `pro` (prova que o rewrite `/v1/*` funciona) |
| `/v1/auth/register` + `/v1/me` | 200 (memória: some no cold start) |
| Domínio próprio | **no ar**: `arena.dz23.com.br` com HTTPS 200 (certificado emitido) |
| KV | ainda não configurado |
| Chaves de provedor/Stripe/Resend | ainda não configuradas |

### Domínio (resolvido)

`dz23.com.br` já existe na Vercel, mas **em outro contexto** (conta pessoal, não no
time DZ23). Duas saídas:

1. Dashboard → trocar para o escopo dono do domínio → **Domains → dz23.com.br →
   Move** para o time `DZ23`; depois:
   ```powershell
   npx vercel domains add arena.dz23.com.br ai-compare-replica
   ```
2. Ou mover o projeto para o escopo que já tem o domínio e reativar ali.

O time `dz-23` agora tem o domínio e o subdomínio foi anexado ao projeto `dz23-arena`.

### Para persistir dados

Vercel → projeto → **Storage → Upstash Redis** (ou definir `ARENA_KV_URL` /
`ARENA_KV_TOKEN`). Sem isso o health mostra `storage: memory` e conta/sync não
sobrevivem a cold start.

## O que sobe

| Caminho | Função |
|---|---|
| `/healthz` | `api/health.js` — status, versão e tipo de storage |
| `/v1/*` | `api/gateway.js` — mesma API do backend local (`server/app.js`) |

A extensão **não** é servida pela Vercel: ela é instalada no Chrome (`dist/`).
A Vercel hospeda só o backend/landing.

## Passos

1. **Projeto**
   ```powershell
   cd D:\IA-Workspace\Deepseek\projects\ai-compare-replica
   npx vercel link          # cria .vercel/project.json
   ```
   Framework preset: **Other**. Build command: vazio. Output: vazio.

2. **Storage** (necessário para persistir usuários/sync)
   - Vercel → Storage → **Upstash Redis (KV)** → conectar ao projeto.
   - As variáveis entram sozinhas: `KV_REST_API_URL`, `KV_REST_API_TOKEN`
     (ou defina `ARENA_KV_URL` / `ARENA_KV_TOKEN` manualmente).
   - Sem isso o gateway sobe em memória: `/healthz` responde, mas conta e sync não
     sobrevivem a cold start.

3. **Chaves de provedor** (para a análise oficial)
   ```
   ARENA_OPENAI_KEY=...
   ARENA_ANTHROPIC_KEY=...
   ARENA_GEMINI_KEY=...
   ```
   Opcional: `ARENA_OPENAI_BASE`, `ARENA_ANTHROPIC_BASE`, `ARENA_GEMINI_BASE`
   para apontar a um proxy compatível.

4. **Deploy**
   ```powershell
   npx vercel deploy --prod
   ```

4.1 **Cobrança (P5, quando houver conta Stripe)**
   ```
   STRIPE_SECRET_KEY=sk_live_...            # ou sk_test_...
   ARENA_STRIPE_PRICE_PRO=price_...         # preço mensal do plano Pro
   ARENA_STRIPE_WEBHOOK_SECRET=whsec_...    # endpoint do webhook
   ARENA_APP_URL=https://arena.dz23.com.br
   ```
   Webhook no painel do Stripe: `https://arena.dz23.com.br/v1/billing/webhook`
   com os eventos `checkout.session.completed`, `customer.subscription.deleted`
   e `invoice.payment_failed`. Sem essas variáveis, checkout/portal respondem 503
   e o produto continua no plano free.

5. **Domínio**
   - Vercel → Project → Settings → Domains → adicionar `arena.dz23.com.br`.
   - No registrador (Registro.br), apontar o subdomínio para os nameservers que o
     dono já escolheu:
     ```
     ns1.vercel-dns.com
     ns2.vercel-dns.com
     ```
     (Trocar os NS do domínio inteiro move todos os subdomínios; se `dz23.com.br`
     já tem outros serviços, prefira **CNAME `arena` → `cname.vercel-dns.com`** em
     vez de trocar os NS.)

6. **Conferir**
   ```powershell
   curl https://arena.dz23.com.br/healthz
   curl https://arena.dz23.com.br/v1/plans
   ```

## Variáveis que a extensão usa

- Base: `https://arena.dz23.com.br` (fixa em `src/core/brand.js`).
- Login/cadastro: `POST /v1/auth/register` e `/v1/auth/login` (e-mail + senha).
- Sessão: bearer token de 32 bytes; servidor guarda só o SHA-256.
- Cota: `GET /v1/usage`; a análise consome 1 por chamada com sucesso.

## Limitações desta fase

- KV guarda o documento inteiro em uma chave (read-modify-write). Adequado ao
  volume atual; migrar para Postgres quando houver concorrência real.
- Sem e-mail transacional nesta fase (verificação de e-mail fica para P5).
- Sem Stripe ainda: `plans` já expõe `free` e `pro`, mas a cobrança é P5.
