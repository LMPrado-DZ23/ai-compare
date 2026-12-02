/**
 * Smoke E2E contra uma URL pública (Vercel, GitHub Pages, Cloudflare Pages).
 *
 *   node e2e/live.mjs https://lmprado-dz23.github.io/ai-compare/
 */
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = process.argv[2];
if (!url) {
  console.error('uso: node e2e/live.mjs <url>');
  process.exit(1);
}
const base = url.endsWith('/') ? url : `${url}/`;
const artifacts = fileURLToPath(new URL('./artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
const results = [];

async function scenario(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`[ok]   ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.error(`[FAIL] ${name}\n       ${String(error?.message ?? error).split('\n').slice(0, 4).join('\n       ')}`);
  }
}

const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error' && !/Failed to load resource/i.test(message.text())) errors.push(message.text());
});

await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForSelector('#main .view');

await scenario('home carrega com painéis e logomarcas', async () => {
  assert.match(await page.title(), /Workspace/);
  assert.equal((await page.locator('h1').first().innerText()).trim(), 'Meu workspace');
  assert.equal(await page.locator('article.panel').count(), 4);
  const logos = await page.evaluate(() => [...document.querySelectorAll('.avatar-img')].map((img) => img.naturalWidth));
  assert.ok(logos.length >= 4 && logos.every((width) => width > 0), `logos: ${logos.join(',')}`);
  assert.equal(errors.length, 0, errors.join(' | '));
  await page.screenshot({ path: `${artifacts}live-home.png`, fullPage: true });
});

await scenario('cria rodada e registra resposta', async () => {
  await page.fill('#prompt-main', `Pergunta de verificação em ${new Date().toISOString()}`);
  await page.click('[data-action="create-session"]');
  await page.waitForURL(/\/compare$/);
  await page.locator('[data-action="capture"]').first().click();
  await page.fill('#capture-text', 'Resposta registrada pelo smoke test.');
  await page.click('#capture-form button[type="submit"]');
  await page.waitForSelector('.answer.has-answer');
  assert.match(await page.locator('.answer.has-answer').first().innerText(), /smoke test/);
  await page.screenshot({ path: `${artifacts}live-compare.png`, fullPage: true });
});

await scenario('navegação e Consensus abrem', async () => {
  await page.click('[data-nav="consensus"]');
  await page.waitForSelector('#mission-form');
  await page.click('[data-nav="settings"]');
  await page.waitForSelector('.view-settings');
});

await scenario('tema claro aplica e persiste', async () => {
  await page.click('[data-action="set-theme"][data-theme="light"]');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('#main .view');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
});

await scenario('deep link direto renderiza o app', async () => {
  await page.goto(`${base}consensus`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#main .view');
  assert.match(await page.locator('h1').first().innerText(), /Consensus/);
});

await scenario('gateway responde de forma coerente', async () => {
  const response = await page.request.get(new URL('api/health', base).href);
  if (response.status() === 404) {
    console.log('       (sem API neste host: modo assistido)');
    return;
  }
  assert.equal(response.status(), 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  const unauthorized = await page.request.get(new URL('api/gateway', base).href);
  assert.equal(unauthorized.status(), 401);
});

await browser.close();
const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram em ${base}`);
if (failed.length) process.exit(1);
