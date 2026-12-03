/**
 * Entrada serverless na Vercel.
 *
 * O rewrite do vercel.json manda `/v1/*` para cá com `?__p=/v1/...`, porque o
 * runtime entrega a URL de destino, não a original. O gateway reconstruí o
 * caminho real antes de chamar o app — assim o mesmo router serve local e na
 * Vercel sem duplicar rota.
 */

import { createApp } from '../server/app.js';
import { createKvStore } from '../server/storeKv.js';

let appPromise = null;

function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const store = createKvStore();
      await store.ready();
      return createApp({ store, version: '0.1.0' });
    })();
  }
  return appPromise;
}

/**
 * Recupera o caminho original quando a Vercel reescreveu a URL.
 * @param {any} req
 */
export function originalUrl(req) {
  const raw = String(req?.url || '/');
  if (!raw.startsWith('/api/gateway')) return raw;

  const parsed = new URL(raw, 'http://localhost');
  const forwarded = parsed.searchParams.get('__p') || '';
  parsed.searchParams.delete('__p');
  const path = forwarded.startsWith('/') ? forwarded : `/${forwarded}`;
  const query = parsed.searchParams.toString();
  return query ? `${path}?${query}` : path;
}

export default async function handler(req, res) {
  try {
    const app = await getApp();
    req.url = originalUrl(req);
    await app(req, res);
  } catch (error) {
    console.error('arena gateway error:', error?.message || error);
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'internal_error', message: 'erro interno' } }));
  }
}
