/**
 * Login com Google.
 *
 * O cliente envia um `id_token` (obtido no navegador via Google Identity).
 * O servidor valida no endpoint oficial `tokeninfo` — sem SDK e sem guardar
 * segredo no cliente. Confere audiência (`aud` = nosso client id), e-mail
 * verificado e expiração.
 */

const TOKENINFO = 'https://oauth2.googleapis.com/tokeninfo';

/**
 * @param {string} idToken
 * @param {{clientId?: string, fetchImpl?: typeof fetch, now?: number}} [options]
 */
export async function verifyGoogleIdToken(idToken, options = {}) {
  const token = String(idToken || '').trim();
  if (!token) {
    const error = new Error('id_token ausente');
    error.status = 400;
    error.code = 'missing_token';
    throw error;
  }

  const fetchImpl = options.fetchImpl || fetch;
  const response = await fetchImpl(`${TOKENINFO}?id_token=${encodeURIComponent(token)}`);
  if (!response.ok) {
    const error = new Error('id_token inválido');
    error.status = 401;
    error.code = 'invalid_token';
    throw error;
  }

  const payload = await response.json().catch(() => null);
  if (!payload?.email) {
    const error = new Error('id_token sem e-mail');
    error.status = 401;
    error.code = 'invalid_token';
    throw error;
  }

  const expectedAudience = options.clientId || process.env.GOOGLE_CLIENT_ID;
  if (expectedAudience && payload.aud !== expectedAudience) {
    const error = new Error('audiência do token não confere');
    error.status = 401;
    error.code = 'wrong_audience';
    throw error;
  }

  if (String(payload.email_verified) !== 'true') {
    const error = new Error('e-mail do Google não verificado');
    error.status = 401;
    error.code = 'email_unverified';
    throw error;
  }

  const expiresAt = Number(payload.exp) * 1000;
  const now = options.now || Date.now();
  if (Number.isFinite(expiresAt) && expiresAt < now) {
    const error = new Error('id_token expirado');
    error.status = 401;
    error.code = 'expired_token';
    throw error;
  }

  return {
    email: String(payload.email).toLowerCase().trim(),
    name: String(payload.name || ''),
    subject: String(payload.sub || '')
  };
}
