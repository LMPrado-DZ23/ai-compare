import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => readFile(join(root, file), 'utf8');
const vercel = JSON.parse(await read('vercel.json'));

function matchesRewrite(path) {
  const rewrite = vercel.rewrites?.[0];
  if (!rewrite) return false;
  const pattern = new RegExp(`^${rewrite.source}$`);
  return pattern.test(path);
}

test('vercel.json aponta para o build estático correto', () => {
  assert.equal(vercel.buildCommand, 'npm run build');
  assert.equal(vercel.outputDirectory, 'dist');
  assert.equal(vercel.framework, null);
  assert.equal(vercel.cleanUrls, true);
  assert.equal(vercel.trailingSlash, false);
});

test('SPA: rotas do app caem no index.html', () => {
  for (const route of ['/', '/workspace', '/compare', '/consensus', '/history', '/directory', '/library', '/settings']) {
    assert.equal(matchesRewrite(route), true, `rota ${route} não reescreve`);
  }
});

test('API, assets e arquivos com extensão não são reescritos', () => {
  for (const path of [
    '/api/gateway',
    '/api/health',
    '/assets/app.css',
    '/assets/icon-192.png',
    '/src/main.js',
    '/favicon.svg',
    '/manifest.webmanifest',
    '/sw.js',
    '/robots.txt',
  ]) {
    assert.equal(matchesRewrite(path), false, `${path} não deveria reescrever`);
  }
});

test('funções têm duração suficiente para o timeout interno', async () => {
  assert.ok(vercel.functions?.['api/gateway.js'], 'api/gateway.js sem configuração de função');
  assert.ok(vercel.functions['api/gateway.js'].maxDuration >= 30);
  // O gateway aborta em 25s; a plataforma precisa permitir mais que isso.
  const source = await read('server/gateway.mjs');
  assert.match(source, /timeoutMs:\s*25_000/);
});

test('headers de segurança presentes e coerentes com o app', () => {
  const headers = vercel.headers?.[0]?.headers ?? [];
  const get = (key) => headers.find((header) => header.key === key)?.value ?? '';
  assert.ok(get('Content-Security-Policy'));
  assert.equal(get('X-Frame-Options'), 'DENY');
  assert.equal(get('X-Content-Type-Options'), 'nosniff');
  assert.ok(get('Strict-Transport-Security').includes('max-age='));
  assert.ok(get('Referrer-Policy').includes('strict-origin'));
  assert.ok(get('Permissions-Policy').includes('camera=()'));
  assert.equal(get('Cross-Origin-Opener-Policy'), 'same-origin');

  const csp = get('Content-Security-Policy');
  assert.ok(csp.includes("default-src 'self'"));
  assert.ok(csp.includes("script-src 'self'"));
  assert.ok(!/script-src[^;]*unsafe-inline/.test(csp), 'script-src não pode permitir inline');
  assert.ok(!/script-src[^;]*unsafe-eval/.test(csp));
  assert.ok(!/style-src[^;]*unsafe-inline/.test(csp), 'style-src não pode permitir inline');
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.ok(csp.includes("object-src 'none'"));
  assert.ok(csp.includes("form-action 'self'"));
  assert.ok(csp.includes("connect-src 'self'"));
  assert.ok(csp.includes('https://openrouter.ai'));
  assert.ok(csp.includes('https://generativelanguage.googleapis.com'));
  assert.ok(!csp.includes('127.0.0.1'), 'CSP não deve liberar localhost em produção');
  assert.ok(!csp.includes('localhost'), 'CSP não deve liberar localhost em produção');
});

test('ícones do manifest existem como PNG', async () => {
  const manifest = JSON.parse(await read('manifest.webmanifest'));
  for (const icon of manifest.icons) {
    const path = join(root, icon.src.replace(/^\//, ''));
    const info = await stat(path);
    assert.ok(info.size > 500, `${icon.src} pequeno demais`);
    assert.match(icon.sizes, /^\d+x\d+$/);
  }
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.lang, 'pt-BR');
});

test('arquivos referenciados pelo HTML existem', async () => {
  const index = await read('index.html');
  for (const file of ['/assets/app.css', '/src/main.js', '/favicon.svg', '/manifest.webmanifest']) {
    assert.ok(index.includes(file), `index.html não referencia ${file}`);
    await stat(join(root, file.replace(/^\//, '')));
  }
});

test('service worker referencia apenas o próprio domínio', async () => {
  const sw = await read('sw.js');
  assert.ok(sw.includes('url.origin !== self.location.origin'));
  assert.ok(sw.includes("url.pathname.startsWith('/api/')"));
  assert.ok(!sw.includes('https://'), 'SW não deve conter URL externa');
});
