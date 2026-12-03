/**
 * Captura o DOM real (logado) dos sites para recalibrar seletores.
 * Conecta no Chrome com depuração e NÃO fecha o navegador.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const out = join(root, 'docs', 'evidence');
const CDP = process.env.ARENA_CDP || 'http://127.0.0.1:9223';

const sites = [
  { id: 'chatgpt', url: 'https://chatgpt.com/' },
  { id: 'gemini', url: 'https://gemini.google.com/app' },
  { id: 'claude', url: 'https://claude.ai/new' },
  { id: 'deepseek', url: 'https://chat.deepseek.com/' }
];

await mkdir(out, { recursive: true });
const browser = await chromium.connectOverCDP(CDP);
const context = browser.contexts()[0];

for (const site of sites) {
  const page = await context.newPage();
  const report = { id: site.id, url: site.url, title: '', inputs: [], responses: [], error: '' };
  try {
    await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(7000);
    report.title = await page.title();
    report.url = page.url();

    report.inputs = await page.evaluate(() => {
      const describe = (el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        const attrs = {};
        for (const name of ['id', 'class', 'role', 'placeholder', 'aria-label', 'data-testid', 'contenteditable', 'type']) {
          const value = el.getAttribute(name);
          if (value) attrs[name] = String(value).slice(0, 120);
        }
        return {
          tag: el.tagName.toLowerCase(),
          attrs,
          visible: rect.width > 20 && rect.height > 10 && style.visibility !== 'hidden' && style.display !== 'none',
          rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) }
        };
      };
      const selector = 'textarea, [contenteditable="true"], input[type="text"], input[placeholder]';
      return [...document.querySelectorAll(selector)].slice(0, 25).map(describe);
    });

    report.responses = await page.evaluate(() => {
      const describe = (el) => {
        const rect = el.getBoundingClientRect();
        const attrs = {};
        for (const name of ['id', 'class', 'role', 'data-testid', 'data-message-author-role']) {
          const value = el.getAttribute(name);
          if (value) attrs[name] = String(value).slice(0, 120);
        }
        return {
          tag: el.tagName.toLowerCase(),
          attrs,
          rect: { w: Math.round(rect.width), h: Math.round(rect.height) }
        };
      };
      const selectors = [
        '[data-message-author-role]',
        '[data-testid*="conversation-turn"]',
        'article',
        '[class*="markdown"]',
        '[class*="message"]',
        '[class*="response"]',
        'main p'
      ];
      const seen = new Set();
      const rows = [];
      for (const selector of selectors) {
        for (const el of [...document.querySelectorAll(selector)].slice(0, 12)) {
          if (seen.has(el)) continue;
          seen.add(el);
          const text = String(el.innerText || '').trim();
          rows.push({ selector, ...describe(el), textLen: text.length, sample: text.slice(0, 100) });
        }
      }
      return rows.slice(0, 60);
    });

    await page.screenshot({ path: join(out, `dom-${site.id}.png`) });
    console.log(`${site.id}: title="${report.title}" inputs=${report.inputs.length} responses=${report.responses.length}`);
  } catch (error) {
    report.error = String(error?.message || error).slice(0, 200);
    console.log(`${site.id}: ERRO ${report.error}`);
  } finally {
    await writeFile(join(out, `dom-${site.id}.json`), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    await page.close().catch(() => {});
  }
}

await browser.close();
