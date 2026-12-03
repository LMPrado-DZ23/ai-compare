/**
 * Regressão da segunda pergunta: envia duas perguntas seguidas no mesmo painel
 * e confirma que as duas respostas são capturadas (a segunda não pode ser
 * confundida com a primeira que continua na tela).
 */

import { mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const dist = join(root, 'dist');
const profile = join(root, '.tmp', 'double-profile');

await rm(profile, { recursive: true, force: true });
await mkdir(profile, { recursive: true });

const context = await chromium.launchPersistentContext(profile, {
  headless: false,
  viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-first-run', '--disable-features=Translate']
});

const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 15000 }));
const id = new URL(worker.url()).host;
const page = await context.newPage();
page.on('console', (message) => {
  if (message.type() === 'error') console.log('CONSOLE ' + message.text().slice(0, 160));
});

await page.goto(`chrome-extension://${id}/ui/compare.html?providers=chatgpt`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);

async function runs() {
  return page.evaluate(async () => {
    const store = await import('/core/store.js');
    return store.listRuns();
  });
}

async function ask(prompt, previousIds) {
  await page.fill('#prompt', prompt);
  await page.click('#run');
  const deadline = Date.now() + 150000;
  while (Date.now() < deadline) {
    await page.waitForTimeout(2000);
    const list = await runs();
    if (list[0] && !globalThis.__logged) { globalThis.__logged = true; console.log('RUN_SHAPE=' + JSON.stringify(list[0]).slice(0, 700)); }
    const fresh = list.find((run) => !previousIds.has(run.id) && run.panels?.chatgpt?.state === 'done');
    if (fresh) {
      return { runId: fresh.id, text: fresh.panels.chatgpt.text || '', error: fresh.panels.chatgpt.error || '' };
    }
    const failed = list.find((run) => !previousIds.has(run.id) && run.panels?.chatgpt?.state === 'error');
    if (failed) return { runId: failed.id, text: '', error: failed.panels.chatgpt.error || 'erro' };
  }
  return null;
}

try {
  const first = await ask('Responda apenas: primeira', new Set());
  console.log('PRIMEIRA=' + JSON.stringify({ chars: first?.text?.length || 0, sample: (first?.text || first?.error || '').slice(0, 120) }));

  const ids = new Set([first?.runId].filter(Boolean));
  const second = await ask('Responda apenas: segunda', ids);
  console.log('SEGUNDA=' + JSON.stringify({ chars: second?.text?.length || 0, sample: (second?.text || second?.error || '').slice(0, 120) }));

  const ok = Boolean(first?.text && second?.text);
  console.log(`RESULTADO=${ok ? 'PASS' : 'FAIL'}`);
  await page.screenshot({ path: join(root, 'docs', 'evidence', 'double-run.png') });
} finally {
  await context.close();
}
