/**
 * Diagnóstico do enquadramento: por que os iframes ficam vazios.
 *
 * Abre o comparador com 3 plataformas, espera e reporta, por painel:
 * URL do frame, se carregou, tamanho do body e título. Também lista as regras
 * DNR da sessão e o texto de status da página.
 */

import { mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const dist = join(root, 'dist');
const profile = join(root, '.tmp', 'diag-profile');
const ids = (process.argv.find((arg) => arg.startsWith('--ids='))?.slice(6) || 'chatgpt,gemini,grok').split(',');

await rm(profile, { recursive: true, force: true });
await mkdir(profile, { recursive: true });

const context = await chromium.launchPersistentContext(profile, {
  headless: false,
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-first-run', '--disable-features=Translate']
});

try {
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 15000 }));
  const extensionId = new URL(worker.url()).host;
  console.log('EXT_ID=' + extensionId);

  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') console.log('CONSOLE_ERR ' + message.text().slice(0, 200));
  });

  const url = `chrome-extension://${extensionId}/ui/compare.html?providers=${ids.join(',')}`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);

  console.log('PAGE=' + page.url());
  console.log('PANELS=' + (await page.locator('#panels .panel').count()));
  console.log('STATUS=' + String(await page.locator('#status').textContent()).trim());
  console.log('FRAMES_INITIAL=' + page.frames().map((f) => f.url()).join(' | ').slice(0, 400));

  const rules = await worker.evaluate(async () => chrome.declarativeNetRequest.getSessionRules());
  console.log('DNR_RULES=' + rules.length);
  if (rules[0]) console.log('DNR_SAMPLE=' + JSON.stringify(rules[0]).slice(0, 300));

  await page.waitForTimeout(12000);

  const frames = page.frames().filter((frame) => frame !== page.mainFrame());
  console.log('FRAMES=' + frames.length);
  for (const frame of frames) {
    let info = { url: frame.url(), title: '', bodyLen: 0, error: '' };
    try {
      info.title = await frame.title();
    } catch (error) {
      info.error = String(error?.message || error).slice(0, 80);
    }
    try {
      info.bodyLen = await frame.evaluate(() => document.body?.innerText?.length || 0);
    } catch (error) {
      info.error = (info.error + ' ' + String(error?.message || error)).slice(0, 120);
    }
    console.log(`FRAME ${info.url.slice(0, 90)} title="${info.title.slice(0, 40)}" body=${info.bodyLen} ${info.error}`);
  }

  await page.screenshot({ path: join(root, 'docs', 'evidence', 'diagnose-frames.png') });
  console.log('SCREENSHOT=docs/evidence/diagnose-frames.png');
} finally {
  await context.close();
}
