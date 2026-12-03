/**
 * Quais plataformas realmente carregam dentro de um iframe (com a regra DNR
 * removendo XFO/CSP)? Abre o comparador uma vez por plataforma e mede.
 *
 * Saída: docs/evidence/embed-matrix.json + resumo.
 */

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PROVIDERS } from '../src/core/catalog.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const profile = join(root, '.tmp', 'embed-profile');
const outFile = join(root, 'docs', 'evidence', 'embed-matrix.json');

const CONCURRENCY = 3;
const WAIT_MS = 9000;

await rm(profile, { recursive: true, force: true });
await mkdir(profile, { recursive: true });

const context = await chromium.launchPersistentContext(profile, {
  headless: false,
  args: [`--disable-extensions-except=${join(root, 'dist')}`, `--load-extension=${join(root, 'dist')}`, '--no-first-run', '--disable-features=Translate']
});

async function extensionId() {
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 15000 }));
  return new URL(worker.url()).host;
}

async function probe(id) {
  const page = await context.newPage();
  const record = { id, status: 'unknown', title: '', bodyLen: 0, frameUrl: '', error: '' };
  try {
    await page.goto(`chrome-extension://${await extensionId()}/ui/compare.html?providers=${id}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(WAIT_MS);
    const frames = page.frames().filter((frame) => frame !== page.mainFrame());
    const frame = frames[0];
    if (!frame) {
      record.status = 'no-frame';
      return record;
    }
    record.frameUrl = frame.url();
    if (frame.url().startsWith('chrome-error://')) {
      record.status = 'blocked';
      return record;
    }
    try {
      record.title = (await frame.title()).slice(0, 80);
      record.bodyLen = await frame.evaluate(() => document.body?.innerText?.length || 0);
    } catch (error) {
      record.error = String(error?.message || error).slice(0, 100);
    }
    record.status = record.bodyLen > 30 ? 'embeds' : 'empty';
  } catch (error) {
    record.status = 'error';
    record.error = String(error?.message || error).slice(0, 120);
  } finally {
    await page.close().catch(() => {});
  }
  return record;
}

async function pool(items, limit, worker) {
  const results = new Array(items.length);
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

let results = [];
try {
  results = await pool(PROVIDERS, CONCURRENCY, (provider) => probe(provider.id));
} finally {
  await context.close();
}

const summary = {
  checkedAt: new Date().toISOString(),
  total: results.length,
  embeds: results.filter((item) => item.status === 'embeds').length,
  blocked: results.filter((item) => item.status === 'blocked').length,
  empty: results.filter((item) => item.status === 'empty').length,
  errors: results.filter((item) => !['embeds', 'blocked', 'empty'].includes(item.status)).length,
  results
};
await writeFile(outFile, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');

console.log(`embutíveis: ${summary.embeds}/${summary.total} · bloqueadas: ${summary.blocked} · vazias: ${summary.empty} · erro: ${summary.errors}`);
for (const item of results) {
  console.log(`${item.status.padEnd(9)} ${item.id.padEnd(13)} body=${String(item.bodyLen).padStart(5)} ${item.frameUrl.slice(0, 60)}`);
}
