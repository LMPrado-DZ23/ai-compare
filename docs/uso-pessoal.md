# Uso pessoal: só a extensão

Resposta curta: **não precisa de Vercel nem de servidor.** A extensão sozinha faz o
produto inteiro. O backend é opcional e só acrescenta conta, sync e envio de e-mail.

## O que funciona só com a extensão

| Recurso | Precisa de servidor? |
|---|---|
| 24 plataformas lado a lado | não |
| Automação (escrever, enviar, capturar, link de share) | não |
| Análise com a **sua** chave (OpenAI/Anthropic/Gemini/Ollama) | não — a chave fica no navegador |
| GEO (menções, tom, Wilson, citações) | não |
| Histórico e favoritos | não (ficam no navegador; export/import JSON) |
| Tarefas agendadas rodando | não (alarme local, navegador aberto) |
| Resumo por e-mail da tarefa | **sim** (servidor + Resend) |
| Conta, sync entre máquinas, plano Pro | **sim** |
| Cobrança | **sim** (irrelevante para uso pessoal) |

## Instalação mínima

```powershell
cd D:\IA-Workspace\Deepseek\projects\ai-compare-replica
npm install
npm run build
```

1. `chrome://extensions` → modo desenvolvedor → **Carregar sem compactação**
2. escolha a pasta `dist/`
3. opcional: **Configurações** → URL base + modelo + chave → **Testar conexão**

Sem chave, a comparação continua: você vê as respostas lado a lado e copia. Só a
"Análise" (resumo/comparação/GEO textual) fica desligada.

## O que você perde sem servidor

- Resumo por e-mail das tarefas agendadas (as execuções continuam salvas no histórico).
- Favoritos/histórico sincronizados entre computadores (use Exportar/Importar JSON).
- Análise "oficial" com créditos da Arena — use a sua chave (BYOK), que é ilimitada
  pelo seu provedor.
- Botões de conta/assinatura nas Configurações respondem erro até existir backend; o
  resto da tela não depende disso.

## Se um dia quiser o servidor

Nada muda na extensão: basta apontar **Configurações → Servidor → URL do backend** para
`https://arena.dz23.com.br` (ou `http://localhost:8787` com `npm run server`) e criar a
conta. A extensão foi feita para funcionar com e sem ele.

## Aviso de uso pessoal

Automatizar 24 UIs de terceiros provavelmente contraria termos de uso de algumas
plataformas. Para uso pessoal, use as contas que você já usa normalmente e mantenha o
número de modelos por comparação baixo. Isso não é orientação jurídica.
