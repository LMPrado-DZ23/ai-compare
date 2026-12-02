/**
 * Servidor local sem dependências.
 * Serve o site e as duas rotas de API usando o mesmo código da Vercel.
 *
 *   node scripts/serve.mjs            # porta 4173
 *   PORT=8080 node scripts/serve.mjs
 *
 * Variáveis lidas de `.env.local` (se existir) e do ambiente.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorized, catalog, generate, HttpError } from '../server/gateway.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
/** `SERVE_DIST=1` serve o build de `dist/` (necessário para testar subpasta). */
const root = process.env.SERVE_DIST === '1' ? join(repoRoot, 'dist') : repoRoot;
const port = Number(process.argv[2] ?? process.env.PORT ?? 4173);
const rawBase = String(process.env.BASE_PATH ?? '').trim();
const basePath = !rawBase || rawBase === '/' ? '' : `/${rawBase.replace(/^\/+|\/+$/g, '')}/`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

async function loadEnvFile() {
  try {
    const content = await readFile(join(repoRoot, '.env.local'), 'utf8');
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const index = trimmed.indexOf('=');
      if (index < 1) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch {
    /* arquivo opcional */
  }
}

async function readBody(req, limit = 600_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Corpo grande demais.');
    chunks.push(chunk);
  }
  if (!chunks.length) return null;
  const raw = Buffer.concat(chunks).toString('utf8');
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'JSON inválido.');
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function serveStatic(res, pathname) {
  const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = join(root, safe);
  if (!filePath.startsWith(resolve(root))) {
    res.writeHead(403).end('Proibido');
    return;
  }
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = join(filePath, 'index.html');
  } catch {
    filePath = join(root, 'index.html');
  }
  try {
    const content = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(content);
  } catch {
    res.writeHead(404).end('Não encontrado');
  }
}

await loadEnvFile();

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);

  if (url.pathname === '/api/health') {
    const enabled = catalog(process.env).length;
    sendJson(res, 200, { ok: true, gateway: enabled > 0 ? 'configured' : 'unconfigured', providers: enabled });
    return;
  }

  if (url.pathname === '/api/gateway') {
    if (!authorized(req.headers.authorization, process.env)) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      sendJson(res, 401, { error: 'Token de acesso inválido ou ausente.' });
      return;
    }
    if (req.method === 'GET') {
      sendJson(res, 200, { providers: catalog(process.env) });
      return;
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Método não permitido.' });
      return;
    }
    try {
      const body = await readBody(req);
      const result = await generate(body, process.env);
      sendJson(res, 200, result);
    } catch (error) {
      sendJson(res, error instanceof HttpError ? error.status : 502, {
        error: error instanceof HttpError ? error.message : 'Falha inesperada.',
      });
    }
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    sendJson(res, 404, { error: 'Rota de API inexistente.' });
    return;
  }

  // Simula hospedagem em subpasta (GitHub Pages de projeto).
  if (basePath) {
    if (url.pathname === '/' || url.pathname === basePath.slice(0, -1)) {
      res.writeHead(302, { Location: basePath }).end();
      return;
    }
    if (!url.pathname.startsWith(basePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Fora do caminho base');
      return;
    }
    await serveStatic(res, url.pathname.slice(basePath.length - 1));
    return;
  }

  await serveStatic(res, url.pathname);
});

server.listen(port, () => {
  const configured = catalog(process.env).length;
  console.log(`DZ23 AI Compare — http://localhost:${port}${basePath || '/'}`);
  console.log(`Gateway: ${configured ? `${configured} provedor(es) configurado(s)` : 'sem provedores (modo assistido)'}`);
});
