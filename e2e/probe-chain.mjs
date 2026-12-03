/**
 * Fluxo completo em uma única aba: digita um token único, envia, espera e
 * localiza no DOM o menor elemento que contém a resposta — com a cadeia de
 * ancestrais (classe/atributos) para virar seletor de captura.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const out = join(root, 'docs', 'evidence');
const CDP = process.env.ARENA_CDP || 'http://127.0.0.1:9223';
const TOKEN = 'zq7calib';

const sites = [
  { id: 'chatgpt', url: 'https://chatgpt.com/' },
  { id: 'gemini', url: 'https://gemini.google.com/app' },
  { id: 'deepseek', url: 'https://chat.deepseek.com/' }
];

await mkdir(out, { recursive: true });
const browser = await chromium.connectOverCDP(CDP);
const context = browser.contexts()[0];

for (const site of sites) {
  const page = await context.newPage();
  const report = { id: site.id, typed: null, submitted: null, chains: [] };
  try {
    await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(6000);

    report.typed = await page.evaluate((token) => {
      const visible = (el) => el.getBoundingClientRect().height > 10;
      const inputs = [...document.querySelectorAll('div[contenteditable="true"], textarea')].filter(visible);
      const target = inputs[inputs.length - 1];
      if (!target) return { ok: false };
      target.focus();
      if (target.tagName === 'TEXTAREA') {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        setter ? setter.call(target, `Diga apenas: ${token}`) : (target.value = `Diga apenas: ${token}`);
      } else {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(target);
        selection.removeAllRanges();
        selection.addRange(range);
        if (!document.execCommand('insertText', false, `Diga apenas: ${token}`)) target.textContent = `Diga apenas: ${token}`;
      }
      target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: `Diga apenas: ${token}` }));
      return { ok: true, tag: target.tagName };
    }, TOKEN);

    await page.waitForTimeout(600);
    report.submitted = await page.evaluate(() => {
      const send = [...document.querySelectorAll('button, div[role="button"]')].find((el) => {
        const label = `${el.getAttribute('aria-label') || ''} ${el.getAttribute('data-testid') || ''}`.toLowerCase();
        return /send|enviar|submit/.test(label) && !el.disabled;
      });
      if (send) {
        send.click();
        return 'button';
      }
      const active = document.activeElement;
      const options = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
      active?.dispatchEvent(new KeyboardEvent('keydown', options));
      active?.dispatchEvent(new KeyboardEvent('keyup', options));
      return 'enter';
    });

    await page.waitForTimeout(22000);

    report.chains = await page.evaluate((token) => {
      const describe = (el) => {
        const attrs = {};
        for (const name of ['id', 'role', 'data-testid', 'data-message-author-role']) {
          const value = el.getAttribute(name);
          if (value) attrs[name] = String(value).slice(0, 50);
        }
        return { tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 100), attrs, textLen: String(el.innerText || '').trim().length };
      };
      const hits = [];
      for (const el of document.querySelectorAll('p, div, span, article, code')) {
        const text = String(el.innerText || '').trim();
        if (!text.includes(token)) continue;
        if (text.length > 300) continue;
        const chain = [];
        let node = el;
        for (let depth = 0; depth < 4 && node; depth += 1) {
          chain.push(describe(node));
          node = node.parentElement;
        }
        hits.push(chain);
        if (hits.length >= 2) break;
      }
      return hits;
    }, TOKEN);

    console.log(`${site.id}: digitou=${report.typed?.ok} submit=${report.submitted} cadeias=${report.chains.length}`);
    for (const chain of report.chains) {
      console.log('  ' + chain.map((item) => `${item.tag}.${item.cls.split(' ').slice(0, 3).join('.')}${item.attrs['data-message-author-role'] ? '[' + item.attrs['data-message-author-role'] + ']' : ''}`).join(' < '));
    }
    await page.screenshot({ path: join(out, `chain-${site.id}.png`) });
  } catch (error) {
    console.log(`${site.id}: ERRO ${String(error?.message || error).slice(0, 140)}`);
  } finally {
    await writeFile(join(out, `chain-${site.id}.json`), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    await page.close().catch(() => {});
  }
}

await browser.close();
