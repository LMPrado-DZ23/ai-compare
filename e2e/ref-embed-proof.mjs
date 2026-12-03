/**
 * O original consegue embutir DeepSeek/Arena? Teste direto: carrega a extensão
 * de referência e cria um iframe para cada site dentro de uma página dela,
 * com as regras DNR dela ativas.
 */

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const reference = resolve(root, '..', 'ai-compare-rea', 'app');
const profile = join(root, '.tmp', 'ref-embed-profile');
const out = join(root, 'docs', 'evidence');

const targets = [
  { id: 'deepseek', url: 'https://chat.deepseek.com/' },
  { id: 'arena', url: 'https://arena.ai/text/side-by-side' },
  { id: 'qwen', url: 'https://chat.qwen.ai/' },
  { id: 'metaso', url: 'https://metaso.cn/' }
];

await rm(profile, { recursive: true, force: true });
await mkdir(profile, { recursive: true });
await mkdir(out, { recursive: true });

const context = await chromium.launchPersistentContext(profile, {
  headless: false,
  viewport: { width: 1280, height: 900 },
  args: [`--disable-extensions-except=${reference}`, `--load-extension=${reference}`, '--no-first-run', '--disable-features=Translate']
});

const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 20000 }));
const id = new URL(worker.url()).host;
console.log('EXT_REF=' + id);

const page = await context.newPage();
await page.goto(`chrome-extension://${id}/homepage/homepage.html`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);

const results = [];
for (const target of targets) {
  await page.evaluate((url) => {
    document.querySelectorAll('iframe[data-test-ref]').forEach((el) => el.remove());
    const frame = document.createElement('iframe');
    frame.dataset.testRef = '1';
    frame.src = url;
    frame.style.cssText = 'position:fixed;left:0;top:0;width:900px;height:700px;z-index:99999;background:#fff;border:1px solid #ccc';
    document.body.append(frame);
  }, target.url);

  await page.waitForTimeout(12000);

  const frames = page.frames().filter((frame) => frame.url().includes(new URL(target.url).hostname));
  const frame = frames[frames.length - 1];
  let info = { id: target.id, url: frame?.url() || '', title: '', bodyLen: 0, error: '' };
  if (frame) {
    try {
      info.title = (await frame.title()).slice(0, 80);
      info.bodyLen = await frame.evaluate(() => document.body?.innerText?.trim().length || 0);
    } catch (error) {
      info.error = String(error?.message || error).slice(0, 120);
    }
  }
  results.push(info);
  console.log(`${info.id}: title="${info.title}" body=${info.bodyLen} ${info.error}`);
  await page.screenshot({ path: join(out, `ref-embed-${target.id}.png`) });
}

await writeFile(join(out, 'ref-embed.json'), `${JSON.stringify(results, null, 2)}\n`, 'utf8');
await context.close();
