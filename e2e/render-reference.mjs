/**
 * Renderiza a extensão de REFERÊNCIA (5.2.5, a mesma instalada no Chrome do dono)
 * num navegador controlado, com rede externa bloqueada, para eu ver e medir a UI
 * original — principalmente a tela de comparação.
 *
 * Não usa o perfil do usuário e não deixa a extensão falar com o servidor dela:
 * toda requisição http(s)/ws é abortada; só recursos da própria extensão passam.
 */

import { mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const reference = process.env.AI_COMPARE_REFERENCE || resolve(root, '..', '..', 'ai-compare-rea', 'app');
const out = join(root, 'docs', 'evidence');
const profile = join(root, '.tmp', 'reference-profile');
const extId = 'dkhpgbbhlnmjbkihoeniojpkggkabbbl';

await rm(profile, { recursive: true, force: true });
await mkdir(profile, { recursive: true });
await mkdir(out, { recursive: true });

const context = await chromium.launchPersistentContext(profile, {
  headless: false,
  viewport: { width: 1440, height: 900 },
  args: [
    `--disable-extensions-except=${reference}`,
    `--load-extension=${reference}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=Translate'
  ]
});

// Bloqueia o mundo externo: nada de aicompare.club, Firebase, GitHub raw.
await context.route('**/*', (route) => {
  const url = route.request().url();
  if (url.startsWith('chrome-extension://') || url.startsWith('data:') || url.startsWith('blob:')) {
    route.continue().catch(() => {});
  } else {
    route.abort().catch(() => {});
  }
});

const page = await context.newPage();

async function shot(url, file) {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3500);
    await page.screenshot({ path: join(out, file) });
    console.log(`OK ${file} <- ${url}`);
    return true;
  } catch (error) {
    console.log(`FALHOU ${file}: ${String(error?.message || error).slice(0, 140)}`);
    return false;
  }
}

try {
  await shot(`chrome-extension://${extId}/homepage/homepage.html`, 'reference-home.png');
  await shot(`chrome-extension://${extId}/iframe/iframe.html`, 'reference-compare.png');

  // Medidas do comparador, se ele renderizou algo.
  const metrics = await page.evaluate(() => {
    const pick = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        selector,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        display: style.display,
        gap: style.gap,
        padding: style.padding,
        gridTemplateColumns: style.gridTemplateColumns,
        background: style.backgroundColor
      };
    };
    const counts = {};
    for (const cls of ['panel', 'panel-container', 'iframe-container', 'chat-panel', 'sidebar', 'toolbar']) {
      counts[cls] = document.querySelectorAll(`[class*="${cls}"]`).length;
    }
    const rootEl = document.querySelector('#app, main, body > div');
    return {
      title: document.title,
      bodyClass: document.body.className,
      root: rootEl ? { tag: rootEl.tagName, cls: String(rootEl.className).slice(0, 120), width: Math.round(rootEl.getBoundingClientRect().width) } : null,
      samples: [pick('body'), pick('[class*=panel]'), pick('[class*=container]')].filter(Boolean),
      counts
    };
  });
  console.log('METRICS=' + JSON.stringify(metrics).slice(0, 1200));
} finally {
  await context.close();
}
