# Onde hospedar de graça

O projeto tem duas camadas com necessidades diferentes:

| Camada | Precisa de | Funciona sem servidor? |
|---|---|---|
| Site (workspaces, comparador, histórico, exportação, PWA) | arquivos estáticos | sim |
| Gateway (`/api/gateway`) — executa o prompt nas IAs automaticamente | função serverless | não; sem ela o app fica no modo assistido (copiar/colar) |

O repositório já vem com adaptador para **Vercel**, **Netlify** e
**Cloudflare Pages**. Nos três, o mesmo `npm run build:web` gera `dist/` com
`_headers` e `_redirects` prontos.

## Comparativo (planos gratuitos, 2026)

| Provedor | Estático | Função grátis | Limite que dói | Cartão? |
|---|---|---|---|---|
| **Cloudflare Pages** | ilimitado | 100 mil req/dia | CPU 10 ms por requisição; timeout de função generoso | não |
| **Netlify** | 100 GB/mês | 125 mil invocações/mês | timeout de 10 s no plano free | não |
| **Vercel** | 100 GB/mês | 60 s por função | limite de execução e de invocações do Hobby | não |
| **GitHub Pages** | 1 GB, 100 GB/mês | — | só estático; precisa de domínio próprio ou `usuario.github.io` | não |
| **Render** | 100 GB/mês | só serviços pagos | sem API no plano free | não |
| **Surge.sh** | ilimitado (estático) | — | só estático, sem funções | não |
| **Firebase Hosting** | 10 GB | Cloud Functions exige plano Blaze | cobrança por uso | sim (Blaze) |

## Recomendação

1. **Cloudflare Pages** — melhor combinação gratuita: banda ilimitada, 100 mil
   requisições de função por dia, domínio próprio grátis e sem cartão.
2. **Netlify** — mais simples de configurar; atenção ao timeout de 10 s, que
   corta respostas longas de IA no plano free.
3. **GitHub Pages** — ótimo para o site no modo assistido, mas **sem gateway** e
   apenas na raiz do domínio (`usuario.github.io`) ou com domínio próprio.

## Cloudflare Pages (passo a passo)

1. Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
2. Selecione o repositório `LMPrado-DZ23/ai-compare`.
3. Build command: `npm run build:web` · Build output: `dist`.
4. **Settings → Variables and Secrets** (Production e Preview):
   - `DZ23_ACCESS_TOKEN` = 32+ caracteres aleatórios (obrigatório);
   - `OPENROUTER_API_KEY` (grátis) e/ou `GEMINI_API_KEY` + `GEMINI_ALLOW_COST=true`.
5. Deploy e valide:
   - `https://SEU-PROJETO.pages.dev/api/health` → `{"ok":true,...}`
   - Abra o site → **Ajustes → Gateway → Conectar** com o mesmo token.
6. Cloudflare lê `dist/_headers` (CSP, HSTS) e `dist/_redirects` (SPA)
   automaticamente — não precisa configurar nada à mão.

As funções ficam em `functions/api/` e usam apenas APIs Web (sem `node:`), então
rodam no runtime padrão do Pages.

## Netlify (passo a passo)

1. Netlify → **Add new site → Import an existing project** → GitHub → repositório.
2. O `netlify.toml` já define build (`npm run build:web`), publish (`dist`) e a
   pasta de funções (`netlify/functions`). Só confirmar.
3. **Site configuration → Environment variables**:
   - `DZ23_ACCESS_TOKEN`, chaves dos provedores (mesmos nomes da Vercel).
4. Deploy. As rotas `/api/gateway` e `/api/health` são mapeadas para as funções
   em `netlify/functions/`, antes do fallback de SPA.
5. **Limite:** funções do plano free têm timeout de 10 s. Se as respostas forem
   longas, use modelos rápidos (Groq, Cerebras) ou migre para Cloudflare/Vercel.

## GitHub Pages (somente estático)

Serve o site, mas **sem gateway** (o app abre no modo assistido). Duas condições:

- publicar na raiz (`usuario.github.io`) ou usar domínio próprio — o app usa
  caminhos absolutos (`/assets`, `/src`);
- configurar Pages para servir a pasta `dist` (via GitHub Actions ou branch
  `gh-pages`).

Se quiser o gateway junto, prefira Cloudflare Pages ou Netlify.

## O que muda sem o gateway

- O prompt continua sendo escrito uma vez e copiado para cada IA.
- As respostas são registradas manualmente.
- Consensus Engine continua funcionando (fluxo manual).
- Nada quebra e nada vaza: o app não faz chamada externa sem gateway.

## Testar o deploy

```bash
curl -s https://SEU-DOMINIO/api/health
curl -sI https://SEU-DOMINIO/ | grep -i "content-security-policy"
```

Depois, no site: **Ajustes → Gateway → Conectar** e execute uma rodada com duas
IAs. Se aparecer “Nenhum gateway conectado”, a função não subiu — confira o log
do provedor e a variável `DZ23_ACCESS_TOKEN`.
