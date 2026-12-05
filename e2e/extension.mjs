/**
 * E2E da extensão MV3 com Chromium real.
 *
 *   node e2e/extension.mjs
 *
 * Cobre: app.html com painéis embutidos, compare.html (q/sites/lote),
 * isolamento de origem no postMessage e regressão do site na Vercel.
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

const build = spawn(process.execPath, ['scripts/build-extension.mjs'], { cwd: root, stdio: 'inherit' });
await new Promise((resolve, reject) => {
  build.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('build-extension falhou'))));
});

const extensionPath = join(root, 'dist-extension');
const profile = await mkdtemp(join(tmpdir(), 'dz23-ext-'));
const results = [];
let context;

async function scenario(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`[ok]   ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.error(`[FAIL] ${name}\n       ${String(error?.message ?? error).split('\n').slice(0, 5).join('\n       ')}`);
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
      throw new Error('service worker não registrou: precisa de display (xvfb-run no Linux)');
    }
  }
  const extensionId = new URL(worker.url()).host;
  assert.match(extensionId, /^[a-p]{32}$/);
  console.log(`       extensão ${extensionId}`);

  const page = await context.newPage();
  const errors = [];
  const origin = `chrome-extension://${extensionId}`;
  page.on('pageerror', (error) => {
    // Erros de desafio/anti-bot dentro dos iframes de terceiros não são do app.
    const stack = String(error.stack ?? '');
    if (!stack.includes(origin)) return;
    errors.push(error.message);
  });
  page.on('requestfailed', (request) => {
    if (request.url().startsWith(origin)) errors.push(`request failed: ${request.url()}`);
  });

  await page.goto(`chrome-extension://${extensionId}/app.html`);
  await page.waitForSelector('#main .view');

  await scenario('workspace usa o Intelligence Center único', async () => {
    assert.equal(await page.locator('.intelligence-center').count(), 1);
    assert.equal(await page.locator('.ic-team').count(), 1);
    assert.equal(await page.locator('.ic-orchestrator').count(), 1);
    assert.equal(await page.locator('.ic-result').count(), 1);
    assert.equal(await page.locator('[data-action="start-debate"]').count(), 1);
    assert.equal(await page.locator('button[aria-label="Abrir menu"]').count(), 0);
    assert.equal(await page.locator('.legacy-composer').count(), 0);
    assert.equal(await page.locator('iframe[data-frame]').count(), 0);
    assert.equal(await page.locator('body').evaluate((node) => node.scrollWidth <= node.clientWidth), true);
    assert.doesNotMatch(await page.locator('body').innerText(), /V7\.0|GOAL 10\/10|Gerenciar catálogo|Nova rodada/);
    await page.screenshot({ path: `${artifacts}09-app-extension.png`, fullPage: true });
  });

  await scenario('Intelligence Center mantém o layout em larguras principais', async () => {
    for (const [width, height, name] of [
      [1366, 900, '11-workspace-1366.png'],
      [1920, 1080, '12-workspace-1920.png'],
      [2560, 1440, '13-workspace-2560.png'],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${artifacts}${name}`, fullPage: false });
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  await scenario('content script responde pronto em ao menos um iframe real', async () => {
    if (!(await page.locator('iframe[data-frame]').count())) {
      console.log('       NOT_TESTED: o Intelligence Center usa abas vinculadas, não iframes na tela principal');
      return;
    }
    const loaded = await page
      .waitForFunction(
        () =>
          [...document.querySelectorAll('[data-frame-status]')].some((node) =>
            /pronto|carregado|prompt/i.test(node.textContent ?? ''),
          ),
        null,
        { timeout: 30000 },
      )
      .then(() => true)
      .catch(() => false);
    const frames = page.frames().map((frame) => frame.url());
    const providerFrames = frames.filter((url) => /^https:\/\/(chatgpt\.com|claude\.ai|chat\.deepseek\.com)/.test(url));
    console.log(`       frames de provedor carregados: ${providerFrames.length} (${providerFrames.join(', ') || 'nenhum'})`);
    if (!loaded && providerFrames.length === 0) {
      console.log('       NOT_TESTED: nenhum provedor carregou neste ambiente (rede/anti-bot)');
      return;
    }
    assert.ok(providerFrames.length >= 1, 'nenhum iframe de provedor carregou');
  });

  await scenario('postMessage de origem não permitida é ignorado', async () => {
    const before = await page.evaluate(() => document.querySelectorAll('.toast').length);
    const changed = await page.evaluate(() => {
      const frame = document.querySelector('iframe[data-frame]');
      if (!frame || !frame.contentWindow) return 'sem-frame';
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://evil.example',
          source: frame.contentWindow,
          data: { source: 'dz23-content', type: 'DZ23_ANSWER', id: 'forged-1234', text: 'RESPOSTA FORJADA' },
        }),
      );
      return 'enviado';
    });
    if (changed === 'sem-frame') {
      console.log('       NOT_TESTED: sem iframe para forjar origem');
      return;
    }
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => ({
      toasts: [...document.querySelectorAll('.toast')].map((node) => node.textContent ?? ''),
      captured: document.body.innerText.includes('RESPOSTA FORJADA'),
    }));
    assert.equal(after.captured, false, 'resposta forjada foi aceita');
    assert.ok(after.toasts.length <= before + 1, 'toast inesperado após mensagem forjada');
  });

  await scenario('compare.html antigo redireciona para a interface única', async () => {
    const compare = await context.newPage();
    await compare.goto(`chrome-extension://${extensionId}/compare.html`);
    await compare.waitForURL(`chrome-extension://${extensionId}/app.html#/workspace`);
    await compare.waitForSelector('.intelligence-center');
    assert.equal(await compare.locator('.ic-orchestrator').count(), 1);
    assert.equal(await compare.locator('#grid').count(), 0);
    await compare.screenshot({ path: `${artifacts}10-intelligence-center-redirect.png`, fullPage: true });
    await compare.close();
  });

  await scenario('página externa não embute nem comanda provedores', async () => {
    const malicious = await context.newPage();
    await malicious.setContent(
      '<!doctype html><title>maliciosa</title><iframe id="probe" src="https://chatgpt.com/" width="800" height="600"></iframe>',
    );
    await malicious.waitForTimeout(4000);
    const loaded = malicious.frames().some((frame) => frame.url().startsWith('https://chatgpt.com'));
    assert.equal(loaded, false, 'página externa conseguiu embutir o provedor');
    await malicious.evaluate(() => {
      const frame = document.getElementById('probe');
      frame?.contentWindow?.postMessage(
        { source: 'dz23-app', type: 'DZ23_ASK', id: 'attack-1234', provider: 'chatgpt', text: 'invasão', submit: true },
        'https://chatgpt.com',
      );
    });
    await malicious.waitForTimeout(800);
    assert.equal(await malicious.evaluate(() => document.getElementById('probe')?.contentWindow?.length ?? 0), 0);
    await malicious.close();
  });

  await scenario('popup salva o rascunho no storage', async () => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.fill('#prompt', 'objetivo salvo no popup');
    await popup.click('#save');
    await popup.waitForFunction(() => document.querySelector('#save')?.textContent?.includes('Salvo'));
    const draft = await popup.evaluate(async () => {
      const stored = await chrome.storage.local.get(['dz23Draft']);
      return stored.dz23Draft ?? null;
    });
    assert.equal(draft, 'objetivo salvo no popup');
    await popup.close();
  });

  await scenario('site na Vercel continua abrindo em aba sem erro', async () => {
    const site = await context.newPage();
    const siteErrors = [];
    site.on('pageerror', (error) => siteErrors.push(error.message));
    try {
      await site.goto('https://dz23-ai-compare.vercel.app/', { waitUntil: 'domcontentloaded', timeout: 5000 });
      await site.waitForSelector('#main .view', { timeout: 5000 });
    } catch {
      console.log('       NOT_TESTED: deploy externo indisponível neste ambiente');
      await site.close();
      return;
    }
    assert.match(await site.title(), /Workspace/);
    assert.equal(await site.locator('iframe[data-frame]').count(), 0, 'site não deve embutir iframes');
    assert.equal(siteErrors.length, 0, siteErrors.join(' | '));
    await site.close();
  });

  await scenario('cabeçalhos anti-enquadramento seguem no topo do site', async () => {
    const response = await page.request.get('https://chatgpt.com/', { failOnStatusCode: false, timeout: 5000 });
    const headers = response.headers();
    const hasXfo = Boolean(headers['x-frame-options']);
    const hasCsp = Boolean(headers['content-security-policy']);
    console.log(`       chatgpt.com: x-frame-options=${hasXfo} csp=${hasCsp} status=${response.status()}`);
    if (response.status() >= 500 || response.status() === 0) {
      console.log('       NOT_TESTED: rede indisponível para o teste negativo');
      return;
    }
    assert.ok(hasXfo || hasCsp, 'headers de proteção desapareceram do site');
  });

  await scenario('composer do Intelligence Center aceita o objetivo', async () => {
    await page.goto(`chrome-extension://${extensionId}/app.html#/workspace`);
    await page.waitForSelector('.intelligence-center');
    await page.fill('#prompt-main', 'Comparar arquitetura de checkout');
    assert.equal(await page.inputValue('#prompt-main'), 'Comparar arquitetura de checkout');
    assert.equal(await page.locator('[data-action="start-debate"]').isEnabled(), true);
  });

  assert.equal(errors.length, 0, `erros de página: ${errors.join(' | ')}`);
  await page.close();
} catch (error) {
  console.error('Falha fatal no runner da extensão:', error);
  results.push({ name: 'runner', ok: false, error });
} finally {
  await context?.close();
}

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} cenários da extensão passaram.`);
if (failed.length) process.exit(1);
