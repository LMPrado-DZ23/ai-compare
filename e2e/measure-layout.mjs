import { mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const dist = join(root, 'dist');
const profile = join(root, '.tmp', 'measure-profile');

await rm(profile, { recursive: true, force: true });
await mkdir(profile, { recursive: true });

const context = await chromium.launchPersistentContext(profile, {
  headless: false,
  viewport: { width: 430, height: 900 },
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-first-run']
});

try {
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 15000 }));
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/ui/compare.html?providers=chatgpt,gemini,claude`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);

  const metrics = await page.evaluate(() => {
    const rect = (el) => (el ? { w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height), x: Math.round(el.getBoundingClientRect().x) } : null);
    const main = document.querySelector('main');
    const panels = document.querySelector('#panels');
    const list = [...document.querySelectorAll('#panels .panel')].map((el) => rect(el));
    return {
      viewport: { w: innerWidth, h: innerHeight },
      body: { cls: document.body.className, w: Math.round(document.body.getBoundingClientRect().width) },
      main: rect(main),
      mainStyle: main ? { maxWidth: getComputedStyle(main).maxWidth, margin: getComputedStyle(main).margin, padding: getComputedStyle(main).padding } : null,
      panels: rect(panels),
      grid: panels ? getComputedStyle(panels).gridTemplateColumns : null,
      colsVar: panels ? getComputedStyle(panels).getPropertyValue('--cols') : null,
      panelsList: list,
      bar: rect(document.querySelector('#composer')),
      bodyRect: rect(document.body),
      parent: (() => { const p = main?.parentElement; return p ? { tag: p.tagName, cls: String(p.className), w: Math.round(p.getBoundingClientRect().width) } : null; })(),
      mainComputedWidth: main ? getComputedStyle(main).width : null,
      mainFlex: main ? getComputedStyle(main).flex : null,
      mainAlignSelf: main ? getComputedStyle(main).alignSelf : null
    };
  });
  console.log(JSON.stringify(metrics, null, 2));
  await page.screenshot({ path: join(root, 'docs', 'evidence', 'narrow.png') });
} finally {
  await context.close();
}
