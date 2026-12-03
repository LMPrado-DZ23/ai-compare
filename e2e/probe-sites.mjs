/**
 * Sonda de DOM para plataformas que falharam na verificação.
 *
 * Uso: node e2e/probe-sites.mjs claude deepseek poe
 *
 * Lista os elementos editáveis e os botões visíveis, para eu ajustar o catálogo
 * com base no que a página realmente tem — sem chutar seletor.
 */

import { chromium } from 'playwright';
import { getProvider } from '../src/core/catalog.js';

const ids = process.argv.slice(2);
if (!ids.length) {
  console.error('informe ids: node e2e/probe-sites.mjs claude poe');
  process.exit(1);
}

const browser = await chromium.launch({ headless: true });
try {
  for (const id of ids) {
    const provider = getProvider(id);
    if (!provider) {
      console.log(`\n## ${id}: desconhecido`);
      continue;
    }
    const context = await browser.newContext({
      locale: 'pt-BR',
      viewport: { width: 1280, height: 900 },
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'
    });
    const page = await context.newPage();
    console.log(`\n## ${id} — ${provider.url}`);
    try {
      await page.goto(provider.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(6000);
      console.log(`title: ${(await page.title()).slice(0, 100)}`);
      console.log(`url final: ${page.url()}`);
      const data = await page.evaluate(() => {
        const visible = (el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return rect.width > 8 && rect.height > 8 && style.visibility !== 'hidden' && style.display !== 'none';
        };
        const brief = (el) => ({
          tag: el.tagName.toLowerCase(),
          id: el.id || '',
          cls: String(el.className || '').slice(0, 80),
          placeholder: el.getAttribute('placeholder') || '',
          aria: el.getAttribute('aria-label') || '',
          role: el.getAttribute('role') || '',
          type: el.getAttribute('type') || '',
          ce: el.getAttribute('contenteditable') || '',
          testid: el.getAttribute('data-testid') || ''
        });
        const editables = [...document.querySelectorAll('textarea, input[type="text"], input[type="search"], [contenteditable="true"], [role="textbox"]')]
          .filter(visible)
          .slice(0, 12)
          .map(brief);
        const buttons = [...document.querySelectorAll('button, [role="button"]')]
          .filter(visible)
          .filter((el) => /send|enviar|submit|ask|pergunt|发送/i.test(`${el.getAttribute('aria-label') || ''} ${el.getAttribute('data-testid') || ''} ${el.textContent || ''}`))
          .slice(0, 8)
          .map(brief);
        const files = document.querySelectorAll('input[type="file"]').length;
        const body = (document.body?.innerText || '').slice(0, 300).replace(/\s+/g, ' ');
        return { editables, buttons, files, body };
      });
      console.log('editáveis:', JSON.stringify(data.editables, null, 1));
      console.log('botões de envio:', JSON.stringify(data.buttons, null, 1));
      console.log('input[type=file]:', data.files);
      console.log('texto:', data.body);
    } catch (error) {
      console.log(`erro: ${String(error?.message || error).slice(0, 200)}`);
    } finally {
      await context.close().catch(() => {});
    }
  }
} finally {
  await browser.close();
}
