import { mkdir, rm } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const profile = join(root, '.tmp', 'fallback-profile');
await rm(profile, { recursive: true, force: true });
await mkdir(profile, { recursive: true });
const ctx = await chromium.launchPersistentContext(profile, {
  headless: false,
  viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${join(root, 'dist')}`, `--load-extension=${join(root, 'dist')}`, '--no-first-run']
});
const w = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const id = new URL(w.url()).host;
const page = await ctx.newPage();
await page.goto(`chrome-extension://${id}/ui/compare.html?providers=chatgpt,arena,qwen,deepseek`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(13000);
const out = await page.evaluate(() => ({
  panels: [...document.querySelectorAll('#panels .panel')].map((p) => ({
    id: p.dataset.provider,
    iframe: Boolean(p.querySelector('iframe')),
    fallback: Boolean(p.querySelector('.panel-fallback')),
    state: p.querySelector('.panel-state')?.textContent
  }))
}));
console.log(JSON.stringify(out, null, 2));
await page.screenshot({ path: join(root, 'docs', 'evidence', 'fallback.png') });
await ctx.close();
