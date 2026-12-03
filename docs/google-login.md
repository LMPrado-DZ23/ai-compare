# Login com Google

## Como o fluxo funciona

1. A extensão abre `accounts.google.com/o/oauth2/v2/auth` com `response_type=id_token`
   via `chrome.identity.launchWebAuthFlow`.
2. O Google devolve um `id_token` no fragmento da URL de retorno.
3. A extensão envia esse token para `POST /v1/auth/google`.
4. O backend valida no endpoint oficial `tokeninfo`: audiência (`aud`), e-mail verificado
   e expiração. Só então cria/reusa a conta e emite a sessão bearer.

O `GOOGLE_CLIENT_SECRET` fica só no servidor (não é usado neste fluxo, mas fica guardado
para troca de código no futuro). O cliente usa apenas o `GOOGLE_CLIENT_ID`, que é público.

## O que precisa ser configurado no Google Cloud (uma vez)

1. Google Cloud Console → APIs & Services → **Credentials** → OAuth client (Web).
2. Em **Authorized redirect URIs**, adicionar:
   ```
   https://<ID-DA-EXTENSAO>.chromiumapp.org/
   ```
   - Build carregado sem compactação: o ID aparece em `chrome://extensions`
     (ex.: `hdamgglhgmnbbdbfjipojdmcgbdbnlao`).
   - Publicado na Chrome Web Store: o ID é fixo e estável.
3. Em **Authorized JavaScript origins** não é necessário nada para este fluxo.
4. Scopes usados: `openid`, `email`, `profile` (não pedimos Drive nem nada sensível).

Enquanto o redirect URI não estiver cadastrado, o botão **Entrar com Google** abre a tela
do Google e falha com `redirect_uri_mismatch` — comportamento esperado, não bug do código.

## Variáveis no servidor

| Variável | Onde é usada |
|---|---|
| `GOOGLE_CLIENT_ID` | validação de `aud` no `/v1/auth/google` |
| `GOOGLE_CLIENT_SECRET` | reservado para troca de código (não usado no fluxo atual) |

Ambas já estão configuradas na Vercel (production) como Secret.
