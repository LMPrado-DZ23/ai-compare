/**
 * Validação ponta a ponta nas plataformas que passaram na sonda de composer.
 *
 * Para cada site: escreve uma pergunta benigna, envia e espera a resposta
 * aparecer nos seletores de captura do catálogo. Sem login não dá para garantir
 * todas; o resultado de cada uma vira evidência, não promessa.
 *
 * Saída: docs/evidence/automation-validation.json
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PROVIDERS } from '../src/core/catalog.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const outFile = join(root, 'docs', 'evidence', 'automation-validation.json');

const PROMPT = 'Responda apenas: ok';
const ANSWER_TIMEOUT_MS = 75000;
const CONCURRENCY = 2;

/** @param {any} provider */
function plan(provider) {
  return {
    input: provider.steps.find((step) => step.action === 'setValue')?.selectors || [],
    submitSelectors: provider.steps.find((step) => step.action === 'submit')?.submitSelectors || [],
    success: provider.steps.find((step) => step.action === 'submit')?.success || {},
    capture: provider.capture
  };
}

async function typeAndSend(page, selectors, submitSelectors, prompt) {
  return page.evaluate(
    ({ selectors, submitSelectors, prompt }) => {
      const visible = (el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return rect.width > 8 && rect.height > 8 && style.visibility !== 'hidden' && style.display !== 'none';
      };
      const find = (list) => {
        for (const selector of list) {
          let nodes;
          try {
            nodes = document.querySelectorAll(selector);
          } catch {
            continue;
          }
          for (const node of nodes) if (visible(node)) return node;
        }
        return null;
      };

      const input = find(selectors);
      if (!input) return { ok: false, reason: 'sem input' };
      input.focus();

      if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
        const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(input, prompt);
        else input.value = prompt;
      } else {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(input);
        selection.removeAllRanges();
        selection.addRange(range);
        let inserted = false;
        try {
          inserted = document.execCommand('insertText', false, prompt);
        } catch {
          inserted = false;
        }
        if (!inserted) input.textContent = prompt;
      }
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: prompt }));

      const button = find(submitSelectors);
      let strategy = 'enter';
      if (button && !button.disabled) {
        button.click();
        strategy = 'button';
      } else {
        const options = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
        input.dispatchEvent(new KeyboardEvent('keydown', options));
        input.dispatchEvent(new KeyboardEvent('keypress', options));
        input.dispatchEvent(new KeyboardEvent('keyup', options));
      }
      return { ok: true, strategy };
    },
    { selectors, submitSelectors, prompt }
  );
}

async function readAnswer(page, capture) {
  return page.evaluate(
    (capture) => {
      const visible = (el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return rect.width > 4 && rect.height > 4 && style.visibility !== 'hidden' && style.display !== 'none';
      };
      let best = '';
      for (const selector of capture.container || []) {
        let containers = [];
        try {
          containers = document.querySelectorAll(selector);
        } catch {
          continue;
        }
        for (const container of containers) {
          if (!visible(container)) continue;
          let picked = '';
          for (const contentSelector of capture.content || []) {
            let nodes = [];
            try {
              nodes = container.querySelectorAll(contentSelector);
            } catch {
              continue;
            }
            for (const node of nodes) {
              const text = String(node.innerText || '').trim();
              if (text.length > picked.length) picked = text;
            }
          }
          if (!picked) picked = String(container.innerText || '').trim();
          if (picked.length > best.length) best = picked;
        }
      }
      return best;
    },
    capture
  );
}

async function validate(browser, provider, cdpMode = false) {
  const startedAt = Date.now();
  const { input, submitSelectors, success, capture } = plan(provider);
  const record = {
    id: provider.id,
    name: provider.name,
    status: 'pending',
    strategy: '',
    chars: 0,
    preview: '',
    notes: [],
    durationMs: 0
  };

  const context = cdpMode
    ? browser.contexts()[0]
    : await browser.newContext({
    locale: 'pt-BR',
    viewport: { width: 1280, height: 900 },
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'
      });
  const page = await context.newPage();

  try {
    await page.goto(provider.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(4500);

    const baseline = await readAnswer(page, capture);
    const sent = await typeAndSend(page, input, submitSelectors, PROMPT);
    if (!sent.ok) {
      record.status = 'no-input';
      record.notes.push(sent.reason);
      return record;
    }
    record.strategy = sent.strategy;
    await page.waitForTimeout(success.waitMs || 4000);

    const deadline = Date.now() + ANSWER_TIMEOUT_MS;
    let last = '';
    let stable = 0;
    let best = '';
    while (Date.now() < deadline) {
      await page.waitForTimeout(1500);
      const text = await readAnswer(page, capture);
      if (!text || text === baseline) continue;
      if (text.length > best.length) best = text;
      if (text === last) stable += 1;
      else {
        stable = 0;
        last = text;
      }
      if (stable >= 2 && best.length >= 10) break;
    }

    record.chars = best.length;
    record.preview = best.slice(0, 280).replace(/\s+/g, ' ');
    if (best.length >= 10) {
      record.status = 'answered';
    } else {
      record.status = 'sent-no-answer';
      record.notes.push('envio aceito, mas nenhum texto apareceu nos seletores de captura');
    }
  } catch (error) {
    const message = String(error?.message || error);
    if (/ERR_NAME_NOT_RESOLVED|ERR_CONNECTION|ERR_TIMED_OUT/i.test(message)) record.status = 'unreachable';
    else if (/Timeout/i.test(message)) record.status = 'timeout';
    else record.status = 'error';
    record.notes.push(message.slice(0, 200));
  } finally {
    record.durationMs = Date.now() - startedAt;
    if (!cdpArg) await context.close().catch(() => {});
  }
  return record;
}

async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const current = index++;
      if (current >= items.length) return;
      results[current] = await worker(items[current]);
    }
  });
  await Promise.all(runners);
  return results;
}

const cdpArg = process.argv.find((arg) => arg.startsWith('--cdp='));
const onlyArg = process.argv.find((arg) => arg.startsWith('--ids='));

async function main() {
  await mkdir(dirname(outFile), { recursive: true });
  const only = onlyArg ? new Set(onlyArg.slice(6).split(',')) : null;
  const targets = PROVIDERS.filter((provider) => provider.verified && (!only || only.has(provider.id)));
  console.log(`validando automação em ${targets.length} plataformas…`);

  const browser = cdpArg ? await chromium.connectOverCDP(cdpArg.slice(6)) : await chromium.launch({ headless: true });
  const started = Date.now();
  let results;
  try {
    results = await pool(targets, CONCURRENCY, (provider) => validate(browser, provider, Boolean(cdpArg)));
  } finally {
    await browser.close();
  }

  const summary = {
    checkedAt: new Date().toISOString(),
    prompt: PROMPT,
    total: results.length,
    answered: results.filter((item) => item.status === 'answered').length,
    sentNoAnswer: results.filter((item) => item.status === 'sent-no-answer').length,
    failed: results.filter((item) => !['answered', 'sent-no-answer'].includes(item.status)).length,
    elapsedMs: Date.now() - started,
    results
  };
  await writeFile(outFile, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');

  console.log(`resultado: ${summary.answered}/${summary.total} responderam · ${summary.sentNoAnswer} sem resposta · ${summary.failed} falhas · ${(summary.elapsedMs / 1000).toFixed(0)}s`);
  for (const item of results) {
    console.log(`${item.status.padEnd(16)} ${item.id.padEnd(13)} ${String(item.chars).padStart(5)} chars · ${item.strategy}`);
  }
}

main().catch((error) => {
  console.error(`validação falhou: ${error?.message || error}`);
  process.exitCode = 1;
});
