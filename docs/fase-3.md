# Fase 3 — Catálogo personalizável e modalidades

Data: 2026-12-02 · v4.10.0

## Matriz

| ID | Critério | Evidência | Estado |
|---|---|---|---|
| 3.1 | Plataformas com modalidade e estado | `src/data/compatibility.js` + `docs/catalogo.md` (30 plataformas; `verified` só ChatGPT/Claude/DeepSeek) | PASS |
| 3.2 | Adicionar provedor pela interface | Diretório → Provedor personalizado → nome + URL HTTPS; extensão pede host em runtime | PASS (iframe de domínio novo: PARTIAL) |
| 3.3 | Remover/desativar do catálogo | botão de remover no card personalizado (remove do workspace também) | PASS (desativar sem excluir: NOT_TESTED) |
| 3.4 | Exportar catálogo personalizado | `serializeCustomProviders` + botão Exportar; JSON com versão, data e contagem | PASS |
| 3.5 | Importar com validação e sem duplicar | `parseCatalog` (HTTPS, versão, nome, limite) + `mergeCatalog` por URL canônica; 5 testes | PASS (diálogo de arquivo no navegador: E2E não executado) |
| 3.6 | Sem código no catálogo | export só nome/URL/empresa/cor/inicial; teste garante que campo extra não vaza | PASS |
| 3.7 | Ferramentas especializadas fora do debate | `toolOnly` em `compatibility.js` (v0, Lovable, Bolt, Cursor, Elicit, Consensus, Replit, Manus) | PASS |
| 3.8 | Cada resposta com provedor/modalidade/horário/latência | `record` guarda agente/etapa/horário; modalidade/latência na UI do debate ainda não | PARTIAL |
| 3.9 | URLs corrigidas (`check:urls`) | NotebookLM corrigido; `check:urls` depende de rede | PARTIAL |

## Formato do arquivo

```json
{
  "version": 1,
  "exportedAt": "2026-12-02T...",
  "count": 2,
  "providers": [{ "name": "Minha IA", "url": "https://...", "company": "Personalizado", "color": "#5e7469", "initial": "M", "category": "custom" }]
}
```

Regras: URL só HTTPS; duplicata por URL canônica (sem query/hash/barra final) é
ignorada; limite de 5000 no arquivo (guarda de armazenamento); nada é executado.

## Não testado

- Importação com o seletor de arquivo no Chromium (a validação/mesclagem tem teste
  unitário; o fluxo de UI não foi exercitado por E2E).
- Desativar provedor sem excluir e reordenar/favoritar na UI.
- Captura de latência/modalidade por resposta.
