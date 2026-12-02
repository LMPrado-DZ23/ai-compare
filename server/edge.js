/**
 * Camada HTTP compartilhada pelas funções serverless que usam a Web Fetch API
 * (Netlify Functions v2 e Cloudflare Pages Functions).
 *
 * A Vercel usa `api/gateway.js` (Node handler) e reaproveita o mesmo núcleo em
 * `server/gateway.mjs`.
 */
import { HttpError, LIMITS, authorized, catalog, checkRateLimit, generate } from './gateway.mjs';

const BASE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function json(status, payload, extra = {}) {
  return new Response(JSON.stringify(payload), { status, headers: { ...BASE_HEADERS, ...extra } });
}

function clientIp(request) {
  return (
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-nf-client-connection-ip') ??
    request.headers.get('x-real-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'local'
  );
}

/** Resposta de `/api/gateway` para qualquer runtime com Request/Response. */
export async function gatewayResponse(request, env) {
  if (!authorized(request.headers.get('authorization'), env)) {
    return json(401, { error: 'Token de acesso inválido ou ausente.' }, { 'WWW-Authenticate': 'Bearer' });
  }

  if (request.method === 'GET') {
    return json(200, { providers: catalog(env) });
  }

  if (request.method !== 'POST') {
    return json(405, { error: 'Método não permitido.' }, { Allow: 'GET, POST' });
  }

  const declared = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declared) && declared > LIMITS.bodyBytes) {
    return json(413, { error: 'Corpo da requisição grande demais.' });
  }

  if (!checkRateLimit(`ip:${clientIp(request)}`)) {
    return json(429, { error: 'Muitas requisições. Aguarde antes de tentar de novo.' }, { 'Retry-After': '30' });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'JSON inválido.' });
  }

  try {
    return json(200, await generate(body, env));
  } catch (error) {
    if (error instanceof HttpError) return json(error.status, { error: error.message });
    return json(502, { error: 'Falha inesperada ao contatar o provedor.' });
  }
}

/** Resposta de `/api/health` sem detalhes sensíveis. */
export function healthResponse(env) {
  const enabled = catalog(env).length;
  return json(200, {
    ok: true,
    gateway: enabled > 0 ? 'configured' : 'unconfigured',
    providers: enabled,
    ts: new Date().toISOString(),
  });
}
