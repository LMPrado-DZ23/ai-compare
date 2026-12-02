# Deploy na Vercel

> Para comparar provedores gratuitos (Cloudflare Pages, Netlify, GitHub Pages),
> veja [hospedagem.md](hospedagem.md). Este guia cobre a Vercel.

## 1. Pré-requisitos

- Conta na Vercel e o repositório `LMPrado-DZ23/ai-compare` no GitHub.
- Node 20+ local (para testar antes de subir).

## 2. Importar o projeto

1. Vercel → **Add New → Project → Import Git Repository** → `ai-compare`.
2. Framework Preset: **Other**.
3. Build Command: `npm run build:web` (vem do `vercel.json`; o build da extensão usa esbuild e não roda no deploy do site).
4. Output Directory: `dist` (idem).
5. Root Directory: `./`.

## 2.1 Deploy por linha de comando

Com um token em `VERCEL_TOKEN` (vercel.com/account/tokens):

```bash
npm run deploy
# ou
VERCEL_TOKEN=... VERCEL_TEAM_ID=team_xxx npm run deploy
```

O script autentica, confere se o projeto existe, vincula `.vercel/project.json`
e publica. Se o token não puder criar projeto, ele explica o motivo em vez de
falhar com erro genérico.

> **Permissão do token.** Tokens criados com escopo de projeto não criam projetos
> novos, e contas marcadas como `limited` pela Vercel só recebem deploy em projeto
> já existente. Nesses casos, crie o projeto pelo painel (2. acima) antes de rodar
> o script, ou gere um token com escopo de conta/equipe que tenha permissão de
> criação. O erro da API é `403 You don't have permission to create the project`.

O workflow `.github/workflows/deploy-vercel.yml` faz o mesmo no CI: se o segredo
`VERCEL_TOKEN` existir, publica a cada push na `main`; se não existir, apenas
ignora o deploy sem quebrar o pipeline. Opcionalmente configure também
`VERCEL_ORG_ID` e `VERCEL_PROJECT_ID` para fixar o projeto.

## 3. Variáveis de ambiente

Mínimo para o site funcionar (modo assistido, sem gateway):

```text
DZ23_ACCESS_TOKEN=<32+ caracteres aleatórios>
```

Para habilitar execução por IA, adicione as chaves dos provedores que quiser:

| Variável | Provedor | Modelo padrão | Custo |
|---|---|---|---|
| `OPENROUTER_API_KEY` | OpenRouter | `meta-llama/llama-3.3-70b-instruct:free` | grátis (sufixo `:free`) |
| `GEMINI_API_KEY` | Google Gemini | `gemini-2.5-flash` | exige `GEMINI_ALLOW_COST=true` |
| `GROQ_API_KEY` | Groq | `llama-3.3-70b-versatile` | exige `GROQ_ALLOW_COST=true` |
| `MISTRAL_API_KEY` | Mistral | `mistral-small-latest` | exige `MISTRAL_ALLOW_COST=true` |
| `CEREBRAS_API_KEY` | Cerebras | definir `CEREBRAS_MODEL` | exige `CEREBRAS_ALLOW_COST=true` |
| `DEEPSEEK_API_KEY` | DeepSeek | `deepseek-chat` | exige `DEEPSEEK_ALLOW_COST=true` |
| `OPENAI_API_KEY` | OpenAI | `gpt-4o-mini` | exige `OPENAI_ALLOW_COST=true` |
| `ANTHROPIC_API_KEY` | Anthropic | `claude-3-5-haiku-latest` | exige `ANTHROPIC_ALLOW_COST=true` |
| `OLLAMA_API_KEY` | Ollama Cloud | definir `OLLAMA_MODEL` | exige `OLLAMA_ALLOW_COST=true` |
| `HF_TOKEN` | Hugging Face | definir `HUGGINGFACE_MODEL` | exige `HUGGINGFACE_ALLOW_COST=true` |

Modelo diferente do padrão: `<PROVEDOR>_MODEL`.

> O bloqueio de custo é intencional: o servidor não consegue provar que a conta
> não será cobrada. Libere só depois de conferir preço e limites no provedor.

## 4. Deploy e verificação

Depois do deploy:

```bash
curl -s https://SEU-PROJETO.vercel.app/api/health
# {"ok":true,"gateway":"configured","providers":1,...}

curl -s -o /dev/null -w "%{http_code}\n" https://SEU-PROJETO.vercel.app/
# 200

curl -sI https://SEU-PROJETO.vercel.app/ | grep -i "content-security-policy"
```

Checklist pós-deploy:

- [ ] `/` carrega, sidebar e workspace aparecem
- [ ] Console sem violação de CSP
- [ ] `/api/health` responde `ok: true`
- [ ] Configurações → Gateway → conectar com o token mostra os modelos
- [ ] Rodada com 2 IAs executada em paralelo no Comparador
- [ ] Missão de consenso até `CONSENSUS` ou `PARTIAL`
- [ ] Exportar/importar backup
- [ ] Layout em 390 px sem overflow horizontal
- [ ] Instalar como app (PWA) em desktop e celular

## 5. Rotação e rollback

- **Token vazou:** troque `DZ23_ACCESS_TOKEN` e faça redeploy (Vercel → Deployments → Redeploy).
- **Provedor com custo inesperado:** remova a chave ou volte `*_ALLOW_COST=false`.
- **Rollback de código:** Vercel → Deployments → escolha o deploy anterior → **Promote to Production**.
- **Dados do usuário:** ficam no navegador. Backup via Configurações → Exportar.

## 6. Domínio próprio

Vercel → Settings → Domains → adicione o domínio e ajuste o DNS conforme instruído.
Depois atualize `robots.txt`, `sitemap.xml`, `index.html` (canonical/OG) e o README
com a URL final.
