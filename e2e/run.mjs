/**
 * E2E real em Chromium (Playwright) contra o servidor local.
 *
 *   node e2e/run.mjs
 *
 * Cobre: boot, rodada, captura de resposta, workspaces, tema, teclado,
 * gateway paralelo (rota interceptada), Consensus Engine completo,
 * exportacao, importacao, XSS, foco em modal e layout mobile.
 *
 * Nota: este arquivo evita acentos de proposito (compatibilidade de console
 * em qualquer terminal); os textos verificados na interface sao ASCII.
 */
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const PORT = 4199;
const BASE = `http://127.0.0.1:${PORT}`;
const rawBase = String(process.env.BASE_PATH ?? '').trim();
const basePath = !rawBase || rawBase === '/' ? '' : `/${rawBase.replace(/^\/+|\/+$/g, '')}/`;
const APP = `${BASE}${basePath || '/'}`;
const artifacts = fileURLToPath(new URL('./artifacts/', import.meta.url));
const root = fileURLToPath(new URL('..', import.meta.url));

await mkdir(artifacts, { recursive: true });

const results = [];
let browser;

async function waitForServer(timeout = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const response = await fetch(`${BASE}/api/health`);
      if (response.ok) return;
    } catch {
      /* ainda subindo */
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('servidor local nao respondeu');
}

async function newPage(viewport = { width: 1440, height: 900 }, setup) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/Failed to load resource/i.test(message.text())) {
      errors.push(`console: ${message.text()}`);
    }
  });
  if (setup) await setup(context, page);
  await page.goto(`${APP}workspace`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#main .view');
  return { context, page, errors };
}

async function shot(page, name) {
  await page.evaluate(() => {
    document.querySelectorAll('.toast').forEach((node) => node.remove());
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(120);
  await page.screenshot({ path: `${artifacts}${name}.png`, fullPage: true });
}

async function scenario(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log(`[ok]   ${name}`);
  } catch (error) {
    results.push({ name, ok: false, ms: Date.now() - started, error });
    console.error(`[FAIL] ${name}\n       ${String(error?.message ?? error).split('\n').slice(0, 5).join('\n       ')}`);
  }
}

/* ------------------------------------------------------------------ */

const server = spawn(process.execPath, ['scripts/serve.mjs', String(PORT)], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {
    ...process.env,
    DZ23_ACCESS_TOKEN: 'x'.repeat(40),
    BASE_PATH: basePath || '/',
    SERVE_DIST: basePath ? '1' : '0',
  },
});
let serverLog = '';
server.stdout.on('data', (chunk) => (serverLog += chunk));
server.stderr.on('data', (chunk) => (serverLog += chunk));

try {
  await waitForServer();
  browser = await chromium.launch({ channel: 'chrome' });

  await scenario('boot: workspace padrao, navegacao acessivel', async () => {
    const { context, page, errors } = await newPage();
    assert.match(await page.title(), /Workspace/);
    assert.equal((await page.locator('h1').first().innerText()).trim(), 'Meu workspace');
    assert.equal(await page.locator('[data-route]').count(), 7);
    assert.equal(await page.locator('[data-route="workspace"]').getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('a.skip-link').count(), 1, 'skip link ausente');
    assert.equal(await page.locator('article.panel').count(), 4);
    const logos = await page.evaluate(() =>
      [...document.querySelectorAll('.avatar-img')].map((img) => ({ w: img.naturalWidth, src: img.getAttribute('src') })),
    );
    assert.ok(logos.length >= 4, 'sem logomarcas no workspace');
    for (const logo of logos) assert.ok(logo.w > 0, `logo não carregou: ${logo.src}`);
    assert.equal(errors.length, 0, errors.join(' | '));
    await shot(page, '01-workspace');
    await context.close();
  });

  await scenario('rodada: prompt, criacao e captura de resposta', async () => {
    const { context, page, errors } = await newPage();
    await page.fill('#prompt-main', 'Qual a melhor arquitetura para um checkout de alto volume?');
    await page.click('[data-action="create-session"]');
    await page.waitForURL('**/compare');
    assert.match(await page.locator('.prompt-text').innerText(), /checkout/);

    await page.locator('[data-action="capture"]').first().click();
    await page.waitForSelector('#capture-text');
    await page.fill('#capture-text', 'Arquitetura com fila idempotente e ledger de eventos.');
    await page.click('#capture-form button[type="submit"]');
    await page.waitForSelector('.answer.has-answer');
    assert.match(await page.locator('.answer.has-answer').first().innerText(), /fila idempotente/);
    assert.equal(errors.length, 0, errors.join(' | '));
    await shot(page, '02-compare');
    await context.close();
  });

  await scenario('workspace: renomear e adicionar provedor pelo modal', async () => {
    const { context, page, errors } = await newPage();
    await page.click('[data-action="edit-workspace"]');
    await page.fill('#ws-name', 'Produto DZ23');
    await page.click('#workspace-form button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('h1')?.textContent.includes('Produto DZ23'));

    await page.click('[data-action="open-add-provider"]');
    await page.waitForSelector('.provider-picker');
    await page.locator('.provider-option', { hasText: 'Perplexity' }).click();
    await page.click('.modal [data-modal-close]');
    await page.waitForFunction(() => document.querySelectorAll('article.panel').length === 5);
    assert.equal(errors.length, 0, errors.join(' | '));
    await context.close();
  });

  await scenario('tema claro persiste apos recarregar', async () => {
    const { context, page } = await newPage();
    await page.click('[data-nav="settings"]');
    await page.click('[data-action="set-theme"][data-theme="light"]');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await page.waitForTimeout(400);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('#main .view');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    await shot(page, '03-settings-light');
    await context.close();
  });

  await scenario('teclado: paleta, Escape e foco preso no modal', async () => {
    const { context, page } = await newPage();
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.palette');
    await page.click('#palette-query');
    await page.keyboard.type('Comparador');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/compare');

    await page.click('[data-nav="settings"]');
    await page.click('[data-action="open-gateway"]');
    await page.waitForSelector('.modal');
    for (let index = 0; index < 12; index += 1) await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => Boolean(document.activeElement?.closest('.modal')));
    assert.equal(inside, true, 'foco escapou do modal');

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.modal'));
    const returned = await page.evaluate(() => document.activeElement?.dataset?.action);
    assert.equal(returned, 'open-gateway', 'foco nao voltou ao gatilho');
    await context.close();
  });

  await scenario('gateway: conexao, atribuicao e execucao paralela', async () => {
    const { context, page, errors } = await newPage(undefined, async (context) => {
      await context.route('**/api/health', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, gateway: 'configured', providers: 2 }),
        }),
      );
      await context.route('**/api/gateway', async (route) => {
        const request = route.request();
        if (request.method() === 'GET') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              providers: [
                { id: 'gemini', model: 'gemini-2.5-flash' },
                { id: 'deepseek', model: 'deepseek-chat' },
              ],
            }),
          });
        }
        const payload = request.postDataJSON();
        await new Promise((resolve) => setTimeout(resolve, 120));
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            text: `Resposta automatica de ${payload.provider} para: ${payload.prompt.slice(0, 40)}`,
            provider: payload.provider,
            model: 'modelo-teste',
            usage: { total_tokens: 12 },
            latencyMs: 120,
          }),
        });
      });
    });

    await page.fill('#prompt-main', 'Explique consistencia eventual em duas frases.');
    await page.click('[data-action="create-session"]');
    await page.waitForURL('**/compare');

    await page.click('[data-action="open-gateway"]');
    await page.waitForSelector('#gateway-token');
    await page.fill('#gateway-token', 't'.repeat(40));
    await page.click('[data-connect]');
    await page.waitForSelector('[data-consent]');
    await page.check('[data-consent]');
    await page.click('.modal [data-modal-close]');

    await page.click('[data-action="run-gateway-compare"]');
    await page.waitForFunction(() => document.querySelectorAll('.answer.has-answer').length >= 2, null, { timeout: 15000 });
    const text = await page.locator('.answer.has-answer').first().innerText();
    assert.match(text, /Resposta automatica de/);
    assert.equal(errors.length, 0, errors.join(' | '));
    await shot(page, '04-gateway');
    await context.close();
  });

  await scenario('consensus: missao completa ate o consenso', async () => {
    const { context, page, errors } = await newPage();
    await page.click('[data-nav="consensus"]');
    await page.waitForSelector('#mission-form');

    await page.check('[name="team-mode"][value="manual"]');
    await page.waitForSelector('[data-team-row]');
    while ((await page.locator('[data-team-row]').count()) > 2) {
      await page.click('[data-action="team-remove"]');
    }
    await page.fill('#mission-goal', 'Definir a arquitetura do checkout com rollback seguro.');
    await page.click('#mission-form button[type="submit"]');
    await page.waitForSelector('.mission');

    const answers = {
      proposal: 'Proposta independente com fila idempotente e ledger.',
      review: 'Revisao: falta teste de falha parcial e limite de custo.',
      fusion: 'Sintese consolidada com rollback por feature flag.',
      vote: JSON.stringify({ approve: true, blocking: [], reason: 'Sintese verificavel.' }),
    };

    async function answerStage(stage, expectedAgents) {
      const fields = page.locator('[data-answer]');
      await fields.first().waitFor();
      assert.equal(await fields.count(), expectedAgents, `etapa ${stage} com ${expectedAgents} participantes`);
      for (let index = 0; index < expectedAgents; index += 1) {
        const field = fields.nth(index);
        await field.fill(answers[stage]);
        await page.locator('[data-action="save-answer"]').nth(index).click();
      }
      await page.waitForFunction(
        (count) => document.querySelectorAll('.participant .badge-ok').length === count,
        expectedAgents,
      );
      await page.click('[data-action="advance-stage"]');
    }

    await answerStage('proposal', 2);
    await answerStage('review', 2);
    await answerStage('fusion', 1);
    await answerStage('vote', 2);

    await page.waitForSelector('.notice-ok', { timeout: 10000 });
    assert.match(await page.locator('.notice-ok').innerText(), /Meta atingida/i);
    assert.equal(errors.length, 0, errors.join(' | '));
    await shot(page, '05-consensus');
    await context.close();
  });

  await scenario('modo assistido: nao pede token quando o deploy nao tem gateway', async () => {
    const { context, page, errors } = await newPage();
    await page.fill('#prompt-main', 'Pergunta em modo assistido.');
    await page.click('[data-action="create-session"]');
    await page.waitForURL('**/compare');
    assert.equal(await page.locator('.assist-note').count(), 1, 'faltou o aviso de modo assistido');
    assert.equal(await page.locator('#gateway-token').count(), 0, 'nao deve pedir token sem gateway');
    await page.click('[data-nav="settings"]');
    assert.match(await page.locator('.view-settings').innerText(), /não configurado|modo assistido/i);
    assert.equal(await page.locator('#key-password').count(), 1, 'campo de senha do cofre ausente');
    assert.equal(await page.locator('[data-action="keys-wipe"]').count(), 0, 'apagar so deve aparecer com cofre aberto');
    assert.equal(errors.length, 0, errors.join(' | '));
    await context.close();
  });

  await scenario('exportacao gera download JSON', async () => {
    const { context, page } = await newPage();
    await page.click('[data-nav="settings"]');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('[data-action="export-data"]'),
    ]);
    assert.match(download.suggestedFilename(), /^dz23-ai-compare-\d{4}-\d{2}-\d{2}\.json$/);
    const path = `${artifacts}backup-exportado.json`;
    await download.saveAs(path);
    const content = JSON.parse(await readFile(path, 'utf8'));
    assert.equal(content.schemaVersion, 2);
    assert.ok(Array.isArray(content.workspaces));
    await context.close();
  });

  await scenario('importacao substitui dados com confirmacao', async () => {
    const { context, page } = await newPage();
    const backup = {
      app: 'dz23-ai-compare',
      schemaVersion: 2,
      workspaces: [
        {
          id: 'ws-importado',
          name: 'Importado do backup',
          description: 'teste e2e',
          providerIds: ['chatgpt', 'gemini'],
          sessions: [
            {
              id: 'sessao-importada',
              createdAt: Date.now(),
              prompt: 'pergunta importada',
              responses: { chatgpt: 'resposta importada' },
            },
          ],
        },
      ],
      customProviders: [],
      library: [{ id: 'tpl-importado', title: 'Modelo importado', group: 'Pessoal', prompt: 'texto' }],
    };
    const file = `${artifacts}import.json`;
    await writeFile(file, JSON.stringify(backup), 'utf8');

    await page.click('[data-nav="settings"]');
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.click('[data-action="import-data"]'),
    ]);
    await chooser.setFiles(file);
    await page.waitForSelector('.modal');
    await page.click('.modal [data-confirm]');
    await page.waitForFunction(() => document.querySelector('h1')?.textContent.includes('Importado'));
    assert.equal((await page.locator('h1').first().innerText()).trim(), 'Importado do backup');
    await context.close();
  });

  await scenario('seguranca: nome com HTML nao executa script', async () => {
    const { context, page } = await newPage();
    await page.click('[data-action="edit-workspace"]');
    await page.fill('#ws-name', '<img src=x onerror="window.__xss=1">');
    await page.click('#workspace-form button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('h1')?.textContent.includes('img'));
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    const html = await page.locator('h1').first().innerHTML();
    assert.ok(!html.includes('<img'), 'HTML injetado no titulo');
    await context.close();
  });

  await scenario('mobile: rail recolhida e navegacao por menu', async () => {
    const { context, page, errors } = await newPage({ width: 390, height: 844 });
    assert.equal(await page.locator('[data-action="toggle-rail"]').isVisible(), true);
    await page.click('[data-action="toggle-rail"]');
    await page.waitForFunction(() => document.getElementById('rail')?.classList.contains('is-open'));
    await page.click('[data-nav="directory"]');
    await page.waitForURL('**/directory');
    assert.equal(await page.locator('#directory-grid .directory-card').count() > 20, true);
    assert.equal(errors.length, 0, errors.join(' | '));
    await shot(page, '06-mobile-directory');
    await context.close();
  });

  await scenario('persistencia: dados sobrevivem ao reload', async () => {
    const { context, page } = await newPage();
    await page.fill('#prompt-main', 'prompt que precisa sobreviver');
    await page.waitForTimeout(700);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('#prompt-main');
    assert.equal(await page.inputValue('#prompt-main'), 'prompt que precisa sobreviver');
    await context.close();
  });

  await scenario('catalogo: selos e acoes ficam dentro do card', async () => {
    const { context, page, errors } = await newPage();
    await page.click('[data-nav="directory"]');
    await page.waitForSelector('.directory-card');
    const outside = await page.evaluate(() => {
      let count = 0;
      for (const card of document.querySelectorAll('.directory-card')) {
        const box = card.getBoundingClientRect();
        for (const el of card.querySelectorAll('.directory-foot > *')) {
          const rect = el.getBoundingClientRect();
          if (rect.right > box.right + 0.5 || rect.left < box.left - 0.5) count += 1;
        }
      }
      return count;
    });
    assert.equal(outside, 0, 'conteudo do card vazando para fora');
    assert.equal(errors.length, 0, `erros de pagina: ${errors.join(' | ')}`);
    await context.close();
  });
  await scenario('orquestrador: anexa documento de texto ao objetivo', async () => {
    const { context, page, errors } = await newPage();
    await page.click('[data-nav="consensus"]');
    await page.waitForSelector('#orchestrator-files', { state: 'attached' });
    await page.setInputFiles('#orchestrator-files', {
      name: 'notas.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('conteudo do anexo de teste', 'utf8'),
    });
    await page.waitForSelector('#orchestrator-attachments li');
    assert.match(await page.locator('#orchestrator-attachments').innerText(), /notas\.txt/);
    assert.equal(errors.length, 0, `erros de pagina: ${errors.join(' | ')}`);
    await context.close();
  });

  await scenario('diretorio: filtro sem login funciona', async () => {
    const { context, page, errors } = await newPage();
    await page.click('[data-nav="directory"]');
    await page.waitForSelector('[data-directory-filter="no-login"]');
    await page.click('[data-directory-filter="no-login"]');
    const visible = await page.locator('.directory-card:not([hidden])').evaluateAll((nodes) => nodes.map((node) => node.dataset.auth));
    assert.ok(visible.length > 0, 'filtro sem login nao pode zerar');
    assert.ok(visible.every((auth) => ['no-login', 'guest', 'local'].includes(auth)), `auth inesperada: ${visible.join(',')}`);
    await page.click('[data-directory-filter="all"]');
    assert.equal(errors.length, 0, `erros de pagina: ${errors.join(' | ')}`);
    await context.close();
  });

  await scenario('memoria do projeto persiste apos reload', async () => {
    const { context, page, errors } = await newPage();
    await page.click('[data-nav="consensus"]');
    await page.waitForSelector('#memory-text');
    await page.fill('#memory-text', 'usar Postgres e nunca fonte paga');
    await page.selectOption('#memory-kind', 'restricao');
    await page.click('[data-action="add-memory"]');
    await page.waitForSelector('#memory-list li');
    assert.match(await page.locator('#memory-list').innerText(), /Postgres/);
    await page.reload({ waitUntil: 'networkidle' });
    await page.click('[data-nav="consensus"]');
    await page.waitForSelector('#memory-list li');
    assert.match(await page.locator('#memory-list').innerText(), /Postgres/);
    assert.equal(errors.length, 0, `erros de pagina: ${errors.join(' | ')}`);
    await context.close();
  });

  await scenario('consensus: tres modos de equipe e adicionar participante', async () => {
    const { context, page, errors } = await newPage();
    await page.click('[data-nav="consensus"]');
    await page.waitForSelector('[name="team-mode"]');
    assert.equal(await page.locator('[name="team-mode"]').count(), 3);
    assert.equal(await page.locator('[data-team-panel="auto"]:not([hidden])').count(), 1);
    await page.check('[name="team-mode"][value="manual"]');
    await page.waitForSelector('[data-team-panel="manual"]:not([hidden])');
    const before = await page.locator('[data-team-row]').count();
    assert.equal(await page.locator('[data-team-row] .team-status').count(), before);
    assert.ok((await page.locator('[data-team-row] .team-status').first().innerText()).length > 0);
    await page.locator('[data-team-row] [name="member"]').first().fill('ollama');
    await page.waitForFunction(() => document.querySelector('[data-team-row] .team-status')?.textContent === 'local');
    await page.click('[data-action="team-add"]');
    assert.equal(await page.locator('[data-team-row]').count(), before + 1);
    await page.check('[name="team-mode"][value="all"]');
    await page.waitForSelector('[data-team-panel="all"]:not([hidden])');
    assert.ok((await page.locator('input[name="all-team"]').count()) >= 37);
    assert.equal(errors.length, 0, `erros de pagina: ${errors.join(' | ')}`);
    await context.close();
  });

  await scenario('pix: secao no menu, QR carregado e copiar', async () => {
    const { context, page, errors } = await newPage();
    await page.waitForSelector('.pix-support');
    assert.match(await page.locator('.pix-support').innerText(), /Apoie o DZ23/);
    const loaded = await page.locator('.pix-support .pix-qr').evaluate((img) => img.complete && img.naturalWidth > 0);
    assert.ok(loaded, 'QR Pix nao carregou');
    await page.click('[data-action="open-pix"]');
    await page.waitForSelector('#pix-dialog[open]');
    await page.click('#pix-dialog [data-action="close-pix"]');
    await page.waitForFunction(() => !document.getElementById('pix-dialog')?.open);
    assert.equal(await page.evaluate(() => document.getElementById('pix-dialog')?.open), false);
    await page.click('[data-action="copy-pix"]');
    await page.waitForFunction(() => document.body.innerText.includes('Pix copiado'));
    assert.equal(errors.length, 0, `erros de pagina: ${errors.join(' | ')}`);
    await context.close();
  });

  await scenario('consensus: equipe persiste modalidade, modelo e fallback', async () => {
    const { context, page, errors } = await newPage();
    await page.click('[data-nav="consensus"]');
    await page.check('[name="team-mode"][value="manual"]');
    await page.waitForSelector('[data-team-row]');
    const row = page.locator('[data-team-row]').first();
    await row.locator('[name="member-modality"]').selectOption('api-local');
    const fallback = await row.locator('[name="member-fallback"] option').nth(1).getAttribute('value');
    await row.locator('[name="member-fallback"]').selectOption(fallback);
    await row.locator('[name="member-model"]').fill('sonnet');
    await page.waitForTimeout(400);
    await page.reload({ waitUntil: 'networkidle' });
    await page.click('[data-nav="consensus"]');
    await page.waitForFunction(() => document.querySelector('[data-team-row] [name="member-modality"]')?.value === 'api-local');
    const restored = await page.evaluate(() => {
      const first = document.querySelector('[data-team-row]');
      return {
        mode: document.querySelector('[name="team-mode"]:checked')?.value,
        modality: first.querySelector('[name="member-modality"]')?.value,
        model: first.querySelector('[name="member-model"]')?.value,
        fallback: first.querySelector('[name="member-fallback"]')?.value,
      };
    });
    assert.deepEqual(restored, { mode: 'manual', modality: 'api-local', model: 'sonnet', fallback });
    await page.check('[name="team-mode"][value="all"]');
    await page.waitForTimeout(400);
    await page.reload({ waitUntil: 'networkidle' });
    await page.click('[data-nav="consensus"]');
    await page.waitForFunction(() => document.querySelector('[name="team-mode"]:checked')?.value === 'all');
    assert.equal(await page.locator('[name="team-mode"]:checked').inputValue(), 'all');
    assert.equal(errors.length, 0, `erros de pagina: ${errors.join(' | ')}`);
    await context.close();
  });

  await scenario('consensus: salva, carrega, duplica e exclui equipe', async () => {
    const { context, page, errors } = await newPage();
    await page.click('[data-nav="consensus"]');
    await page.check('[name="team-mode"][value="manual"]');
    await page.click('.team-advanced summary');
    await page.waitForSelector('#team-name');
    await page.locator('[data-team-row]').first().locator('[name="member-modality"]').selectOption('api-local');
    await page.fill('#team-name', 'CRM');
    await page.click('[data-action="save-team"]');
    await page.waitForFunction(() => [...document.querySelectorAll('#team-templates option')].some((option) => option.textContent === 'CRM'));
    await page.reload({ waitUntil: 'networkidle' });
    await page.click('[data-nav="consensus"]');
    await page.click('.team-advanced summary');
    await page.waitForFunction(() => [...document.querySelectorAll('#team-templates option')].some((option) => option.textContent === 'CRM'));
    await page.selectOption('#team-templates', { label: 'CRM' });
    await page.waitForFunction(() => document.querySelector('[data-team-row] [name="member-modality"]')?.value === 'api-local');
    await page.click('[data-action="duplicate-team"]');
    await page.waitForFunction(() => [...document.querySelectorAll('#team-templates option')].some((option) => option.textContent === 'CRM (cópia)'));
    await page.selectOption('#team-templates', { label: 'CRM (cópia)' });
    await page.click('[data-action="delete-team"]');
    await page.waitForFunction(() => [...document.querySelectorAll('#team-templates option')].some((option) => option.textContent === 'CRM'));
    assert.equal(errors.length, 0, `erros de pagina: ${errors.join(' | ')}`);
    await context.close();
  });

} catch (error) {
  console.error('Falha fatal no runner:', error);
  results.push({ name: 'runner', ok: false, error });
} finally {
  await browser?.close();
  server.kill();
}

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} cenarios passaram.`);
if (failed.length) {
  console.log('Servidor:', serverLog.split('\n').slice(0, 3).join(' '));
  process.exit(1);
}
