import { authorized, catalog, generate, checkRateLimit, HttpError, LIMITS } from '../server/gateway.mjs';

/**
 * Handler Vercel (Node runtime).
 *
 * GET  /api/gateway  → lista de provedores habilitados (exige token)
 * POST /api/gateway  → executa um prompt em um provedor da allowlist
 */
const ALLOWED_ORIGINS = new Set([
  'https://dz23-ai-compare.vercel.app',
  'chrome-extension://kklbfhnjnamfbmogigpdeglnodagnabn',
]);

export default async function handler(req, res) {
  const requestId = crypto.randomUUID();
  const origin = req.headers?.origin;
  const originAllowed = typeof origin === 'string' && ALLOWED_ORIGINS.has(origin);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Request-Id', requestId);
  res.setHeader('Vary', 'Origin, Authorization');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (originAllowed) res.setHeader('Access-Control-Allow-Origin', origin);

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Max-Age', '600');
    return res.status(204).end();
  }

  if (!authorized(req.headers?.authorization, process.env)) {
    res.setHeader('WWW-Authenticate', 'Bearer');
    return res.status(401).json({ error: 'Token de acesso inválido ou ausente.', requestId });
  }

  if (req.method === 'GET') {
    return res.status(200).json({ providers: catalog(process.env), requestId });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Método não permitido.', requestId });
  }

  const declared = Number(req.headers?.['content-length'] ?? 0);
  if (Number.isFinite(declared) && declared > LIMITS.bodyBytes) {
    return res.status(413).json({ error: 'Corpo da requisição grande demais.', requestId });
  }

  if (!checkRateLimit(`ip:${req.headers?.['x-forwarded-for'] ?? 'local'}`)) {
    res.setHeader('Retry-After', '30');
    return res.status(429).json({ error: 'Muitas requisições. Aguarde antes de tentar de novo.', requestId });
  }

  try {
    const result = await generate(req.body, process.env);
    return res.status(200).json({ ...result, requestId });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ error: error.message, requestId });
    }
    return res.status(502).json({ error: 'Falha inesperada ao contatar o provedor.', requestId });
  }
}
