# Política de privacidade — DZ23 AI Compare

Vigência: 2026-12-02 · versão 4.11.0

## Resumo

O DZ23 AI Compare roda **no seu navegador**. Não existe servidor DZ23 recebendo
suas conversas, prompts ou sessões. O site da Vercel hospeda apenas o app
estático e um gateway opcional que você mesmo precisa configurar.

## O que a extensão acessa

| Permissão | Para quê |
|---|---|
| `storage`, `unlimitedStorage` | salvar workspaces, histórico, catálogo, checkpoint de missão |
| `declarativeNetRequest` | remover XFO/CSP **apenas** em `sub_frame` dos provedores, **apenas na aba da extensão** |
| `sidePanel` | abrir o app no painel lateral |
| `host_permissions` (30 domínios do catálogo) | carregar os chats em iframe e preencher o campo de mensagem |
| `optional_host_permissions` | APIs, Ollama local e gateway, pedidos só quando você ativar |

Não usamos `cookies`, `history`, `identity`, `scripting` ou `<all_urls>`.

## O que NÃO fazemos

- Não lemos cookies, senhas, tokens de sessão nem histórico de navegação.
- Não enviamos suas conversas para servidor do DZ23.
- Não vendemos, compartilhamos ou usamos seus dados para anúncios.
- Não contornamos CAPTCHA, login, limite de uso ou anti-bot.
- Não executamos código remoto (`eval`/`new Function` são proibidos e testados).

## Login nos provedores

O login acontece **dentro do iframe**, na sessão normal do seu navegador. A
extensão nunca toca em credenciais: se o provedor pedir login, o painel avisa e
você decide.

## Dados locais

- Workspaces, histórico, catálogo e checkpoint ficam no IndexedDB/localStorage do
  seu perfil.
- Exportações (JSON/Markdown/CSV) são geradas por você e não incluem chaves.
- Chaves de API (quando a modalidade API Local existir) serão cifradas localmente
  com AES-GCM e mantidas em memória só durante a sessão; nunca em log/exportação.

## Terceiros

Ao abrir ChatGPT, Claude, Gemini, DeepSeek etc., valem as políticas desses
serviços. Seus prompts são enviados **por você** a eles, como no uso normal do
site. O modo "abas" e o gateway por API não alteram cabeçalhos de terceiros.

## Contato e remoção

Desinstalar a extensão remove os dados locais do perfil da extensão. Para apagar
um workspace, use a própria interface; para limpar tudo, remova a extensão ou os
dados do site nas configurações do navegador.

## Mudanças

Alterações relevantes serão registradas no `CHANGELOG.md` e nesta política, com
nova data de vigência.
