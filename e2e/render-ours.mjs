/**
 * Renderiza a NOSSA extensão nas mesmas condições do render-reference.mjs
 * (1440x900, rede externa bloqueada) para comparar o visual lado a lado.
 */
import { mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const out = join(root, 'docs', 'evidence');
const profile = join(root, '.tmp', `ours-profile-${Date.now()}`);
await mkdir(out, { recursive: true });

const context = await chromium.launchPersistentContext(profile, {
  headless: false,
  viewport: { width: 1440, height: 900 },
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-first-run', '--no-default-browser-check']
});
await context.route('**/*', (route) => {
  const url = route.request().url();
  return url.startsWith('chrome-extension://') || url.startsWith('data:') ? route.continue() : route.abort();
});
try {
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 15000 }));
  const id = new URL(worker.url()).host;
  for (const [file, path] of [['ours-home.png', 'ui/home.html'], ['ours-compare.png', 'ui/compare.html']]) {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/${path}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: join(out, file) });
    console.log(`OK ${file}`);
    await page.close();
  }
} finally {
  await context.close().catch(() => {});
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
