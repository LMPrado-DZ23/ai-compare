/**
 * Calibração: manda uma pergunta em cada site logado e despeja os elementos
 * que contêm a RESPOSTA, com seletor e texto — para eu corrigir o catálogo.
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
  { id: 'deepseek', url: 'https://chat.deepseek.com/' }
];

const PROMPT = 'Responda apenas: calibragem 123';

await mkdir(out, { recursive: true });
const browser = await chromium.connectOverCDP(CDP);
const context = browser.contexts()[0];

for (const site of sites) {
  const page = await context.newPage();
  const report = { id: site.id, status: '', candidates: [], error: '' };
  try {
    await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(6000);

    const typed = await page.evaluate((prompt) => {
      const visible = (el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 40 && rect.height > 10;
      };
      const inputs = [...document.querySelectorAll('div[contenteditable="true"], textarea')].filter(visible);
      const target = inputs[inputs.length - 1];
      if (!target) return { ok: false, reason: 'sem input' };
      target.focus();
      const text = prompt;
      if (target.tagName === 'TEXTAREA') {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        if (setter) setter.call(target, text);
        else target.value = text;
      } else {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(target);
        selection.removeAllRanges();
        selection.addRange(range);
        const inserted = document.execCommand('insertText', false, text);
        if (!inserted) target.textContent = text;
      }
      target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      return { ok: true, tag: target.tagName, cls: String(target.className).slice(0, 80) };
    }, PROMPT);

    report.typed = typed;
    await page.waitForTimeout(700);

    const submitted = await page.evaluate(() => {
      const buttons = [...document.querySelectorAll('button, div[role="button"]')];
      const send = buttons.find((el) => {
        const label = `${el.getAttribute('aria-label') || ''} ${el.getAttribute('data-testid') || ''} ${el.className || ''}`.toLowerCase();
        return /send|enviar|submit/.test(label) && !el.disabled;
      });
      if (send) {
        send.click();
        return { via: 'button', label: `${send.getAttribute('aria-label') || ''} ${send.getAttribute('data-testid') || ''}`.trim() };
      }
      const active = document.activeElement;
      const options = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
      active?.dispatchEvent(new KeyboardEvent('keydown', options));
      active?.dispatchEvent(new KeyboardEvent('keyup', options));
      return { via: 'enter' };
    });
    report.submitted = submitted;

    await page.waitForTimeout(30000);

    report.candidates = await page.evaluate(() => {
      const selectorOf = (el) => {
        if (el.id) return `#${CSS.escape(el.id)}`;
        const cls = String(el.className || '')
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 3)
          .map((name) => `.${CSS.escape(name)}`)
          .join('');
        const auth = el.getAttribute('data-message-author-role');
        const testid = el.getAttribute('data-testid');
        return `${el.tagName.toLowerCase()}${cls}${auth ? `[data-message-author-role="${auth}"]` : ''}${testid ? `[data-testid="${testid}"]` : ''}`;
      };
      const rows = [];
      for (const el of document.querySelectorAll('[data-message-author-role], [class*="markdown"], [class*="message"], [class*="response"], article, main p')) {
        const text = String(el.innerText || '').trim();
        if (text.length < 8) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 40) continue;
        rows.push({
          selector: selectorOf(el),
          auth: el.getAttribute('data-message-author-role') || '',
          cls: String(el.className || '').slice(0, 100),
          len: text.length,
          sample: text.replace(/\s+/g, ' ').slice(0, 90)
        });
      }
      return rows.sort((a, b) => a.len - b.len).slice(0, 25);
    });
    report.status = 'ok';
    await page.screenshot({ path: join(out, `calib-${site.id}.png`) });
    console.log(`${site.id}: ${typed.ok ? 'digitou' : 'SEM INPUT'} / ${submitted.via} / candidatos=${report.candidates.length}`);
  } catch (error) {
    report.error = String(error?.message || error).slice(0, 200);
    console.log(`${site.id}: ERRO ${report.error}`);
  } finally {
    await writeFile(join(out, `calib-${site.id}.json`), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    await page.close().catch(() => {});
  }
}

await browser.close();
