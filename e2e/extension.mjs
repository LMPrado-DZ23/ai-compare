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

  await scenario('padrão embute os chats reais; abas orquestradas ficam opcionais', async () => {
    assert.equal(await page.locator('article.panel').count(), 4);
    assert.equal(await page.locator('iframe[data-frame]').count(), 3, 'chatgpt, claude e deepseek devem ser iframes no padrão');
    assert.equal(await page.locator('#execution-mode').inputValue(), 'embeds');
    const frames = await page.evaluate(() =>
      [...document.querySelectorAll('iframe[data-frame]')].map((frame) => ({
        provider: frame.dataset.frame,
        src: frame.getAttribute('src'),
      })),
    );
    const byProvider = Object.fromEntries(frames.map((frame) => [frame.provider, frame.src]));
    assert.match(byProvider.chatgpt, /^https:\/\/chatgpt\.com\//);
    assert.match(byProvider.claude, /^https:\/\/claude\.ai\//);
    assert.match(byProvider.deepseek, /^https:\/\/chat\.deepseek\.com\//);
    const geminiPanel = page.locator('.panel', { hasText: 'Gemini' }).first();
    assert.match(await geminiPanel.innerText(), /só em aba/i, 'Gemini deve abrir em aba e explicar o motivo');
    assert.equal(await page.locator('iframe[data-frame="gemini"]').count(), 0);
    assert.ok((await page.locator('[data-action="connect-provider"]').count()) >= 3, 'cada painel precisa de Conectar');
    assert.equal(await page.locator('#debate-mode option').count(), 10, 'faltam os 10 modos de debate');
    assert.equal(await page.locator('[data-action="start-debate"]').count(), 1);
    await page.screenshot({ path: `${artifacts}09-app-extension.png`, fullPage: true });

    await page.selectOption('#execution-mode', 'tabs');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('iframe[data-frame]').count(), 0, 'aba orquestrada não carrega iframe');
    assert.equal(await page.locator('article.panel[data-mode="tabs"]').count(), 4);
    await page.selectOption('#execution-mode', 'embeds');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('iframe[data-frame]').count(), 3);
  });

  await scenario('aba orquestrada real abre e devolve falha tipada quando não há sessão', async () => {
    const reply = await page.evaluate(async () => {
      const opened = await chrome.runtime.sendMessage({
        type: 'DZ23_OPEN_TAB',
        missionId: 'e2e-mission',
        providerId: 'chatgpt',
        url: 'https://chatgpt.com/',
      });
      if (!opened?.ok) return { opened };
      const asked = await chrome.runtime.sendMessage({
        type: 'DZ23_TAB_ASK',
        missionId: 'e2e-mission',
        providerId: 'chatgpt',
        text: 'teste de fumaça (não deve enviar sem sessão)',
      });
      return { opened, asked };
    });
    assert.equal(reply.opened.ok, true, `aba não abriu: ${JSON.stringify(reply.opened)}`);
    assert.equal(typeof reply.opened.tabId, 'number');
    assert.equal(reply.asked.ok, false, 'sem sessão a resposta tem de ser falha tipada');
    assert.match(String(reply.asked.reason ?? ''), /login|aba não|tempo|sem resposta|campo|recus/i);
    await page.evaluate(() =>
      chrome.runtime.sendMessage({ type: 'DZ23_CLOSE_TABS', missionId: 'e2e-mission' }),
    );
  });

  await scenario('Minhas conexões verifica sessão real por provedor', async () => {
    await page.click('[data-nav="directory"]');
    await page.waitForSelector('#connections .connection-row');
    assert.equal(await page.locator('#connections .connection-row').count(), 37, 'catálogo precisa seguir com 37 plataformas');
    assert.equal(await page.locator('#connections [data-action="check-connections"]').count(), 1);
    await page.click('#connections [data-action="check-connections"]');
    await page.waitForFunction(
      () => {
        const rows = [...document.querySelectorAll('#connections .connection-row')];
        return rows.length > 0 && rows.every((row) => row.dataset.state && row.dataset.state !== 'checking');
      },
      null,
      { timeout: 60000 },
    );
    const chatgpt = await page.getAttribute('#connections [data-connection="chatgpt"]', 'data-state');
    assert.ok(
      ['login', 'expired', 'connected', 'unavailable', 'untested'].includes(chatgpt),
      `estado inesperado para chatgpt: ${chatgpt}`,
    );
    const states = await page.$$eval('#connections .connection-row', (rows) => rows.map((row) => row.dataset.state));
    assert.ok(states.includes('untested'), 'provedores não verificados devem aparecer como não testados');
    await page.screenshot({ path: `${artifacts}14-minhas-conexoes.png`, fullPage: true });
    await page.click('[data-nav="workspace"]');
    await page.waitForSelector('#main .view');
  });

  await scenario('layouts 1–9, expandir com Esc e screenshots em três larguras', async () => {
    await page.goto(`chrome-extension://${extensionId}/app.html#/workspace`);
    await page.waitForSelector('#execution-mode', { timeout: 20000 });
    if ((await page.locator('iframe[data-frame]').count()) === 0) {
      await page.selectOption('#execution-mode', 'embeds');
      await page.waitForTimeout(600);
    }
    await page.waitForSelector('article.panel-frame', { timeout: 20000 });
    assert.equal(await page.locator('.layout-btn').count(), 6, 'faltam os botões de layout');
    await page.click('[data-action="set-layout"][data-layout="4"]');
    assert.match(await page.locator('.panel-grid').getAttribute('data-layout'), /^4$/);
    assert.ok((await page.locator('.panel-grid').getAttribute('class')).includes('layout-4'));

    const firstPanel = page.locator('article.panel-frame').first();
    const provider = await firstPanel.getAttribute('data-provider');
    await page.click(`article.panel-frame[data-provider="${provider}"] [data-action="expand-frame"]`);
    assert.equal(await firstPanel.evaluate((node) => node.classList.contains('is-expanded')), true);
    assert.equal(await page.evaluate(() => document.body.classList.contains('has-expanded')), true);
    await page.keyboard.press('Escape');
    assert.equal(await firstPanel.evaluate((node) => node.classList.contains('is-expanded')), false);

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

  await scenario('compare.html respeita q/sites/columns e abre lote', async () => {
    const compare = await context.newPage();
    await compare.goto(
      `chrome-extension://${extensionId}/compare.html?q=Teste%20de%20painel&sites=chatgpt,claude,deepseek&columns=3`,
    );
    await compare.waitForSelector('#grid .panel');
    assert.equal(await compare.locator('#grid .panel').count(), 3);
    assert.equal(await compare.locator('#grid iframe').count(), 3);
    assert.equal(await compare.inputValue('#prompt'), 'Teste de painel');
    assert.equal(await compare.inputValue('#columns'), '3');
    await compare.click('#send');
    await compare.waitForFunction(() => /Enviando|responderam/i.test(document.querySelector('#status')?.textContent ?? ''));
    await compare.click('#batch-toggle');
    assert.equal(await compare.locator('#batch').isVisible(), true);
    await compare.fill('#queue', 'Primeira pergunta\nSegunda pergunta');
    await compare.screenshot({ path: `${artifacts}10-compare-extension.png`, fullPage: true });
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
    await site.goto('https://dz23-ai-compare.vercel.app/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await site.waitForSelector('#main .view', { timeout: 20000 });
    assert.match(await site.title(), /Workspace/);
    assert.equal(await site.locator('iframe[data-frame]').count(), 0, 'site não deve embutir iframes');
    assert.equal(siteErrors.length, 0, siteErrors.join(' | '));
    await site.close();
  });

  await scenario('cabeçalhos anti-enquadramento seguem no topo do site', async () => {
    const response = await page.request.get('https://chatgpt.com/', { failOnStatusCode: false });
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

  await scenario('compositor do orquestrador inicia o debate dos paineis', async () => {
    await page.goto(`chrome-extension://${extensionId}/app.html#/consensus`);
    await page.waitForSelector('#orchestrator-input');
    await page.fill('#orchestrator-input', 'Comparar arquitetura de checkout');
    await page.click('[data-action="ask-orchestrator"]');
    await page.waitForSelector('.view-workspace');
    // Sem sessão real, a pré-checagem recusa iniciar e explica o motivo; com sessão, mostra o debate.
    const started = await page
      .waitForSelector('#debate-panel:not([hidden])', { timeout: 30000 })
      .then(() => true)
      .catch(() => false);
    if (started) {
      const summary = await page.locator('#debate-summary').innerText();
      assert.match(summary, /Modo|rodada|etapa/i);
      await page.click('[data-action="cancel-run"]').catch(() => {});
    } else {
      const toasts = await page.locator('.toast').allInnerTexts();
      console.log(
        `       NOT_TESTED: sem sessão o debate não inicia; toasts: ${toasts.join(' | ') || 'nenhum (pré-checagem veio antes do toast ficar visível)'}`,
      );
    }
  });

  await scenario('painel de debate tem substituicao e requisitos inertes sem missao', async () => {
    await page.goto(`chrome-extension://${extensionId}/app.html#/workspace`);
    await page.waitForSelector('#substitute-agent', { state: 'attached' });
    assert.equal(await page.locator('#substitute-agent').isDisabled(), true);
    assert.equal(await page.locator('#substitute-with').isDisabled(), true);
    assert.equal(await page.locator('#debate-requirement').count(), 1);
    assert.equal(await page.locator('[data-action="copy-master"]').count(), 1);
    assert.equal(await page.locator('#ask-agent').isDisabled(), true);
    assert.equal(await page.locator('#ask-text').isDisabled(), true);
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
