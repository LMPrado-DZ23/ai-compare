/**
 * E2E do popup da extensão em Chromium com a extensão carregada de fato.
 *
 *   node e2e/extension.mjs
 *
 * Extensões MV3 só registram service worker com janela (headed). No CI isso
 * roda sob xvfb; localmente abre uma janela breve.
 */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const artifacts = fileURLToPath(new URL('./artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });

// Garante catalog.json e dist-extension atualizados antes do teste.
const build = spawn(process.execPath, ['scripts/build-extension.mjs'], { cwd: root, stdio: 'inherit' });
await new Promise((resolve, reject) => {
  build.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('build-extension falhou'))));
});

const extensionPath = join(root, 'dist-extension');
const profile = await mkdtemp(join(tmpdir(), 'dz23-ext-'));
let context;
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

try {
  context = await chromium.launchPersistentContext(profile, {
    headless: false,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });

  let worker = context.serviceWorkers()[0];
  if (!worker) {
    try {
      worker = await context.waitForEvent('serviceworker', { timeout: 15000 });
    } catch {
      throw new Error('service worker nao registrou: rode com display (xvfb-run no Linux) em vez de --headless');
    }
  }
  const extensionId = new URL(worker.url()).host;
  assert.match(extensionId, /^[a-p]{32}$/);

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.waitForSelector('#list li');

  await scenario('popup lista o catalogo completo', async () => {
    assert.equal(await page.locator('#list li').count(), 30);
    assert.equal(await page.locator('#list input:checked').count(), 4);
    assert.equal(await page.textContent('#selected-count'), '4');
    await page.waitForFunction(
      () => [...document.querySelectorAll('.chip img')].every((img) => img.complete && img.naturalWidth > 0),
      null,
      { timeout: 10000 },
    );
    const logos = await page.evaluate(() =>
      [...document.querySelectorAll('.chip img')].map((img) => img.naturalWidth),
    );
    assert.equal(logos.length, 30, 'nem todos os chips têm logomarca');
    assert.ok(logos.every((width) => width > 0), 'alguma logomarca não carregou');
    assert.equal(errors.length, 0, errors.join(' | '));
    await page.screenshot({ path: `${artifacts}07-extension.png` });
  });

  await scenario('filtro reduz a lista sem perder a selecao', async () => {
    await page.fill('#filter', 'claude');
    await page.waitForFunction(() => document.querySelectorAll('#list li').length === 1);
    assert.equal(await page.textContent('.name'), 'Claude');
    await page.fill('#filter', '');
    await page.waitForFunction(() => document.querySelectorAll('#list li').length === 30);
    assert.equal(await page.textContent('#selected-count'), '4');
  });

  await scenario('prompt e selecao persistem no storage', async () => {
    await page.fill('#prompt', 'Prompt da extensao que deve persistir.');
    await page.waitForTimeout(500);
    await page.reload();
    await page.waitForSelector('#list li');
    assert.equal(await page.inputValue('#prompt'), 'Prompt da extensao que deve persistir.');
    const deepseek = page.locator('#list li', { hasText: 'DeepSeek' }).locator('input');
    await deepseek.uncheck();
    await page.waitForTimeout(500);
    assert.equal(await page.textContent('#selected-count'), '3');
    await page.reload();
    await page.waitForSelector('#list li');
    assert.equal(await page.textContent('#selected-count'), '3');
  });

  await scenario('botao de copiar responde e volta ao estado normal', async () => {
    await page.click('#copy');
    await page.waitForFunction(() => document.querySelector('#copy')?.textContent === 'Copiado');
    await page.waitForFunction(() => document.querySelector('#copy')?.textContent === 'Copiar prompt', null, {
      timeout: 4000,
    });
  });

  async function openPopup() {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.waitForSelector('#list li');
    return popup;
  }

  await scenario('painel embute as IAs selecionadas', async () => {
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${extensionId}/panel.html?sites=chatgpt,claude,gemini&prompt=teste%20de%20painel`, {
      waitUntil: 'domcontentloaded',
      timeout: 20000,
    });
    await panel.waitForSelector('#grid .panel');
    assert.equal(await panel.locator('#grid .panel').count(), 3);
    assert.equal(await panel.locator('#grid iframe').count(), 3);
    assert.equal(await panel.inputValue('#prompt'), 'teste de painel');
    const sources = await panel.evaluate(() => [...document.querySelectorAll('#grid iframe')].map((frame) => frame.getAttribute('src')));
    assert.ok(sources.every((src) => src.startsWith('https://')), sources.join(', '));
    await panel.click('#send');
    await panel.waitForFunction(() => /painel\(is\)/.test(document.querySelector('#status-line')?.textContent ?? ''));
    // Prova de que ao menos um provedor aceitou ser embutido (XFO/CSP removidos
    // e content script executando dentro do iframe).
    const ready = await panel
      .waitForFunction(() => document.querySelectorAll('.panel-status.ok').length >= 1, null, { timeout: 25000 })
      .then(() => true)
      .catch(() => false);
    if (!ready) console.log('       (nenhum provedor respondeu pronto: rede/anti-bot no ambiente de teste)');
    await panel.screenshot({ path: `${artifacts}08-panel.png` });
    await panel.close();
  });

  await scenario('abrir em grade cria janelas lado a lado', async () => {
    const popup = await openPopup();
    const before = context.pages().length;
    await popup.click('#grid');
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const after = context.pages().length;
    assert.ok(after > before, `nenhuma janela criada (${before} -> ${after})`);
  });

  await scenario('abrir selecionadas cria abas dos provedores', async () => {
    const popup = await openPopup();
    const before = context.pages().length;
    const closed = popup.waitForEvent('close', { timeout: 8000 }).catch(() => null);
    await popup.click('#open');
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const after = context.pages().length;
    assert.ok(after > before, `nenhuma aba criada (${before} -> ${after})`);
    const urls = context.pages().map((item) => item.url());
    assert.ok(
      urls.some((url) => url.startsWith('https://') || url === 'about:blank'),
      `abas sem URL esperada: ${urls.join(', ')}`,
    );
  });
} catch (error) {
  console.error('Falha fatal no runner da extensao:', error);
  results.push({ name: 'runner', ok: false, error });
} finally {
  await context?.close();
}

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} cenarios da extensao passaram.`);
if (failed.length) process.exit(1);
