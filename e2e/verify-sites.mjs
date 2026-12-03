/**
 * Verificação de seletores nas 24 plataformas (sem login, sem extensão).
 *
 * Abre cada plataforma no Chromium real, espera o DOM assentar e confere:
 *  - existe campo de entrada (input.selectors)?
 *  - existe botão/atalho de envio (submit.selectors)?
 *  - existem containers de resposta (capture.container/content)?
 *
 * Saída: docs/evidence/site-verification.json + resumo no console.
 * Isto NÃO prova automação ponta a ponta (precisa de conta logada); prova se o
 * seletor encontra o elemento na página pública, que é a causa nº 1 de falha.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PROVIDERS } from '../src/core/catalog.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const shots = join(root, 'docs', 'evidence');
const outFile = join(shots, 'site-verification.json');

const PER_SITE_TIMEOUT_MS = 30000;
const CONCURRENCY = 4;

async function checkSite(browser, provider) {
  const startedAt = Date.now();
  const context = await browser.newContext({
    locale: 'pt-BR',
    viewport: { width: 1280, height: 900 },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'
  });
  const page = await context.newPage();
  const record = {
    id: provider.id,
    name: provider.name,
    url: provider.url,
    status: 'unknown',
    input: false,
    submit: false,
    captureContainer: false,
    captureContent: false,
    title: '',
    notes: [],
    durationMs: 0
  };

  try {
    await page.goto(provider.url, { waitUntil: 'domcontentloaded', timeout: PER_SITE_TIMEOUT_MS });
    await page.waitForTimeout(5000);

    record.title = (await page.title()).slice(0, 120);
    const probe = async (selectors) =>
      page.evaluate((list) => {
        for (const selector of list) {
          let nodes;
          try {
            nodes = document.querySelectorAll(selector);
          } catch {
            continue;
          }
          for (const node of nodes) {
            const rect = node.getBoundingClientRect();
            const style = getComputedStyle(node);
            if (rect.width > 8 && rect.height > 8 && style.visibility !== 'hidden' && style.display !== 'none') {
              return { found: true, selector };
            }
          }
        }
        return { found: false, selector: '' };
      }, selectors);

    const input = await probe(provider.steps.find((step) => step.action === 'setValue')?.selectors || []);
    const submitStep = provider.steps.find((step) => step.action === 'submit');
    const submit = await probe(submitStep?.submitSelectors || []);
    const container = await probe(provider.capture.container || []);
    const content = await probe(provider.capture.content || []);

    record.input = input.found;
    record.submit = submit.found;
    record.captureContainer = container.found;
    record.captureContent = content.found;
    record.foundSelectors = { input: input.selector, submit: submit.selector, container: container.selector, content: content.selector };

    if (record.input) {
      record.status = 'composer-ok';
    } else {
      const body = (await page.evaluate(() => document.body?.innerText || '')).slice(0, 800).toLowerCase();
      const url = page.url().toLowerCase();
      const title = record.title.toLowerCase();
      const loginUrl = /\/(login|signin|sign-in|auth|sso)([/?]|$)/.test(url);
      const loginText = /(sign in|log in|entrar|登录|扫码|验证码|faça login|login ou)/.test(`${title} ${body}`);
      const challenge = /(captcha|verification|slide to verify|verify you are human|confirmar que você é humano|region ban|区域限制|cloudflare|checking your browser)/.test(
        `${title} ${body}`
      );
      if (loginUrl || loginText) {
        record.status = 'login-required';
        record.notes.push('página pede login antes do composer');
      } else if (challenge) {
        record.status = 'challenge';
        record.notes.push('captcha/verificação antes do composer');
      } else {
        record.status = 'no-composer';
      }
    }
  } catch (error) {
    const message = String(error?.message || error);
    if (/ERR_NAME_NOT_RESOLVED|ERR_CONNECTION|ERR_TIMED_OUT|Timeout/i.test(message)) {
      record.status = 'unreachable';
      record.notes.push(message.slice(0, 160));
    } else {
      record.status = 'error';
      record.notes.push(message.slice(0, 200));
    }
  } finally {
    record.durationMs = Date.now() - startedAt;
    await context.close().catch(() => {});
  }

  return record;
}

async function pool(items, limit, worker) {
  const results = [];
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const current = index++;
      if (current >= items.length) return;
      results[current] = await worker(items[current]);
    }
  });
  await Promise.all(runners);
  return results;
}

async function main() {
  await mkdir(shots, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const started = Date.now();
  let results;
  try {
    results = await pool(PROVIDERS, CONCURRENCY, (provider) => checkSite(browser, provider));
  } finally {
    await browser.close();
  }

  const summary = {
    checkedAt: new Date().toISOString(),
    total: results.length,
    composerOk: results.filter((item) => item.status === 'composer-ok').length,
    loginRequired: results.filter((item) => item.status === 'login-required').length,
    challenge: results.filter((item) => item.status === 'challenge').length,
    noComposer: results.filter((item) => item.status === 'no-composer').length,
    unreachable: results.filter((item) => item.status === 'unreachable').length,
    errors: results.filter((item) => item.status === 'error').length,
    elapsedMs: Date.now() - started,
    results
  };

  await writeFile(outFile, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  console.log(`verificação: ${summary.composerOk}/${summary.total} com composer encontrado em ${(summary.elapsedMs / 1000).toFixed(1)}s`);
  console.log(
    `login: ${summary.loginRequired} · desafio: ${summary.challenge} · sem composer: ${summary.noComposer} · fora do ar: ${summary.unreachable} · erro: ${summary.errors}`
  );
  for (const item of results) {
    console.log(`${item.status.padEnd(18)} ${item.id.padEnd(13)} input=${item.input ? 's' : 'n'} submit=${item.submit ? 's' : 'n'} capture=${item.captureContainer ? 's' : 'n'}`);
  }
}

main().catch((error) => {
  console.error(`verificação falhou: ${error?.message || error}`);
  process.exitCode = 1;
});
