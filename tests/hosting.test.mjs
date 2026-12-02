import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gatewayResponse, healthResponse } from '../server/edge.js';
import { cspFromHeaders, headersFile, normalizeBase, redirectsFile, REDIRECTS_FILE } from '../scripts/platform-files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => readFile(join(root, file), 'utf8');
const vercel = JSON.parse(await read('vercel.json'));

const SECRET = 's'.repeat(40);
const ENV = {
  DZ23_ACCESS_TOKEN: SECRET,
  GEMINI_API_KEY: 'g',
  GEMINI_ALLOW_COST: 'true',
};

function request(path, init = {}) {
  return new Request(`https://exemplo.test${path}`, init);
}

/* ------------------------------------------------------------------ *
 * Arquivos de plataforma
 * ------------------------------------------------------------------ */

test('_headers gerado espelha a CSP e os headers da Vercel', () => {
  const output = headersFile(vercel);
  assert.ok(output.includes('/*'));
  assert.ok(output.includes(`Content-Security-Policy: ${cspFromHeaders(vercel)}`));
  assert.ok(output.includes('Strict-Transport-Security:'));
  assert.ok(output.includes('X-Frame-Options: DENY'));
  assert.ok(output.includes('/assets/*'));
  assert.ok(output.includes('/src/*'));
  assert.ok(output.includes('/favicon.svg'));
  assert.ok(!output.includes('style-src') || !/style-src[^;]*unsafe-inline/.test(output));
});

test('_redirects faz fallback de SPA', () => {
  assert.equal(REDIRECTS_FILE, '/* /index.html 200\n');
});

test('hospedagem em subpasta prefixa headers e redirects', () => {
  assert.equal(normalizeBase('ai-compare'), '/ai-compare/');
  assert.equal(normalizeBase('/ai-compare/'), '/ai-compare/');
  assert.equal(normalizeBase('/'), '/');
  assert.equal(normalizeBase(''), '/');

  const headers = headersFile(vercel, '/ai-compare/');
  assert.ok(headers.includes('/ai-compare/*'));
  assert.ok(headers.includes('/ai-compare/assets/*'));
  assert.ok(headers.includes('/ai-compare/src/*'));
  assert.ok(!headers.includes('\n/*\n'));

  assert.equal(redirectsFile('/ai-compare/'), '/ai-compare/* /ai-compare/index.html 200\n');
});

test('netlify.toml publica dist e mapeia a API antes do SPA', async () => {
  const config = await read('netlify.toml');
  assert.match(config, /publish = "dist"/);
  assert.match(config, /functions = "netlify\/functions"/);
  const apiIndex = config.indexOf('from = "/api/gateway"');
  const spaIndex = config.indexOf('from = "/*"');
  assert.ok(apiIndex > 0 && spaIndex > apiIndex, 'API precisa vir antes do catch-all');
  for (const file of ['netlify/functions/gateway.mjs', 'netlify/functions/health.mjs']) {
    await stat(join(root, file));
  }
});

test('adaptadores de Cloudflare Pages existem no caminho certo', async () => {
  for (const file of ['functions/api/gateway.js', 'functions/api/health.js']) {
    const content = await read(file);
    assert.match(content, /export (async )?function onRequest/);
  }
});

/* ------------------------------------------------------------------ *
 * Portabilidade do núcleo
 * ------------------------------------------------------------------ */

test('núcleo do gateway não depende de APIs exclusivas do Node', async () => {
  for (const file of ['server/gateway.mjs', 'server/edge.js']) {
    const content = await read(file);
    assert.ok(!/from 'node:/.test(content), `${file} importa módulo node:`);
    assert.ok(!/require\(/.test(content), `${file} usa require`);
    assert.ok(!/\bBuffer\b/.test(content), `${file} usa Buffer`);
  }
});

/* ------------------------------------------------------------------ *
 * Handlers com Request/Response reais
 * ------------------------------------------------------------------ */

test('gatewayResponse: sem token devolve 401', async () => {
  const response = await gatewayResponse(request('/api/gateway'), ENV);
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('WWW-Authenticate'), 'Bearer');
  const body = await response.json();
  assert.match(body.error, /Token/);
});

test('gatewayResponse: token válido lista provedores', async () => {
  const response = await gatewayResponse(
    request('/api/gateway', { headers: { authorization: `Bearer ${SECRET}` } }),
    ENV,
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.providers.map((item) => item.id), ['gemini']);
});

test('gatewayResponse: método inválido devolve 405 com Allow', async () => {
  const response = await gatewayResponse(
    request('/api/gateway', { method: 'PUT', headers: { authorization: `Bearer ${SECRET}` } }),
    ENV,
  );
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('Allow'), 'GET, POST');
});

test('gatewayResponse: JSON inválido devolve 400', async () => {
  const response = await gatewayResponse(
    request('/api/gateway', {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' },
      body: '{quebrado',
    }),
    ENV,
  );
  assert.equal(response.status, 400);
});

test('gatewayResponse: provedor não habilitado devolve 403', async () => {
  const response = await gatewayResponse(
    request('/api/gateway', {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'openai', prompt: 'oi' }),
    }),
    ENV,
  );
  assert.equal(response.status, 403);
});

test('gatewayResponse: executa com provedor habilitado (fetch injetado)', async (t) => {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'resposta edge' }] } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  t.after(() => {
    globalThis.fetch = original;
  });

  const response = await gatewayResponse(
    request('/api/gateway', {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'gemini', prompt: 'explique' }),
    }),
    ENV,
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.text, 'resposta edge');
  assert.equal(body.provider, 'gemini');
  assert.match(body.requestId, /^[0-9a-f-]{36}$/);
});

test('healthResponse informa configuração sem vazar chaves', async () => {
  const configured = await healthResponse(ENV);
  const body = await configured.json();
  assert.equal(body.ok, true);
  assert.equal(body.gateway, 'configured');
  assert.equal(body.providers, 1);
  assert.ok(!JSON.stringify(body).includes('GEMINI_API_KEY'));

  const empty = await (await healthResponse({})).json();
  assert.equal(empty.gateway, 'unconfigured');
  assert.equal(empty.providers, 0);
});
