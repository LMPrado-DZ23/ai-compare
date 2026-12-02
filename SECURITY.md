# Segurança

## Modelo

- **Sem backend de dados.** Workspaces, rodadas e respostas vivem no navegador.
- **Gateway opcional** (`/api/gateway`) é o único componente servidor. Ele:
  - exige `DZ23_ACCESS_TOKEN` (>= 32 caracteres), comparado em tempo constante;
  - usa **allowlist fixa** de endpoints (não aceita URL, header ou modelo vindos do cliente);
  - aceita apenas os campos `provider` e `prompt` no corpo;
  - só executa provedor pago com `<PROVEDOR>_ALLOW_COST=true`;
  - aplica limite de 20 requisições por minuto por instância e timeout de 25 s;
  - nunca registra chaves ou conteúdo de prompt em log.
- **Chaves de provedor** ficam em variáveis de ambiente da Vercel. Nunca no cliente.
- **Token do operador** fica apenas em memória na aba: recarregou, pede de novo.
- **CSP** restritiva (`script-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`),
  sem script ou estilo inline no HTML.
- **Nenhuma dependência de runtime** no site: só módulos nativos.

## O que o gateway NÃO protege

- Não há autenticação multiusuário, contas, papéis ou auditoria por usuário.
- O rate limit é por instância serverless (best-effort), não distribuído.
- Quem tiver o token pode consumir a cota das suas chaves. Trate o token como senha.
- Cancelar no cliente não garante interrupção da cobrança no provedor.

## Recomendações de operação

1. Gere o token com `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
2. Mantenha `*_ALLOW_COST=false` até revisar o preço no painel do provedor.
3. Defina limites de gasto no provedor (OpenAI, Anthropic, Google etc.).
4. Rotacione o token se houver suspeita de exposição (basta trocar a env e redeployar).
5. Não compartilhe a URL com o token embutido em print, vídeo ou issue.

## Reportar vulnerabilidade

Abra um aviso privado em **Security → Report a vulnerability** no GitHub, com:
passos de reprodução, impacto e versão. Não abra issue pública com detalhes exploráveis.
