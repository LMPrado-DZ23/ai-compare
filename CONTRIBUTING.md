# Contribuindo

## Antes de abrir PR

```bash
npm ci
npm run lint      # segurança estática, catálogo, CSP, manifest
npm test          # unidade (schema, consenso, gateway, dom)
npm run test:e2e  # navegador real (Chromium)
npm run build
```

Os quatro comandos precisam passar. O CI roda exatamente isso.

## Regras do projeto

- **Sem dependências de runtime.** O site é ESM nativo; qualquer biblioteca nova
  precisa de justificativa forte e entra só como devDependency.
- **Sem `innerHTML` com dado do usuário.** Use a tag `html` de `src/lib/dom.js`,
  que escapa toda interpolação. `raw()` é exceção para markup próprio.
- **Sem estilo inline.** A CSP não permite. Use classes e custom properties no CSS.
- **Sem `console.log`** em `src/`, `server/` ou `api/` (o lint falha).
- **Ids estáveis.** `provider.id` aparece em dados salvos; renomear quebra históricos.
- **Toda URL de provedor é HTTPS pública.** O lint valida.
- **Acessibilidade não é opcional:** foco visível, rótulos, `aria-current`,
  contraste AA e respeito a `prefers-reduced-motion`.

## Estrutura

```text
src/core/     regras puras (schema, consenso, gateway-client, storage)
src/data/     catálogo de provedores, prompts e protocolo
src/lib/      utilitários (dom, ícones, formato, download)
src/state/    store observável
src/ui/       componentes e vistas
server/       gateway (usado pela Vercel e pelo servidor local)
api/          handlers serverless
scripts/      build, serve, lint, verificação de URLs
tests/        testes de unidade (node:test)
e2e/          cenários de navegador (Playwright)
```

## Commits

Conventional Commits curtos, em português ou inglês, com escopo:

```text
feat(consensus): votação com objeção bloqueante
fix(gateway): truncar resposta longa em vez de falhar
docs(readme): passo a passo de deploy
```

## Checklist de revisão

- [ ] Teste novo cobre o comportamento alterado
- [ ] `npm run lint && npm test && npm run test:e2e` verdes
- [ ] Nenhum segredo, chave ou token no diff
- [ ] Texto de interface em pt-BR consistente
- [ ] Nenhuma regressão de acessibilidade (teclado, foco, rótulos)
