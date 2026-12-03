/**
 * Conecta no Chrome do dono (CDP 9223, perfil copiado) e verifica:
 *  1. se a extensão Arena está carregada no perfil;
 *  2. em quais plataformas a sessão está logada.
 *
 * Não fecha o navegador e não altera nada nas contas.
 */

import { chromium } from 'playwright';

const CDP = process.env.ARENA_CDP || 'http://127.0.0.1:9223';
const EXT_ID = 'hdamgglhgmnbbdbfjipojdmcgbdbnlao';

const browser = await chromium.connectOverCDP(CDP);
const context = browser.contexts()[0];

async function probe(provider) {
  const page = await context.newPage();
  const result = { id: provider.id, title: '', login: null, bytes: 0, error: '' };
  try {
    await page.goto(provider.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(4000);
    result.title = (await page.title()).slice(0, 80);
    const info = await page.evaluate(() => {
      const text = (document.body?.innerText || '').slice(0, 4000);
      const hasComposer = Boolean(
        document.querySelector('textarea, [contenteditable="true"], input[type="text"], input[placeholder]')
      );
      return { text, hasComposer };
    });
    result.bytes = info.text.length;
    const lower = info.text.toLowerCase();
    const wall = /(fa[çc]a login|entrar|sign in|log in|login to|crie uma conta|create an account|continue with google)/i.test(info.text);
    result.login = wall && !info.hasComposer ? 'muro' : 'ok';
    result.sample = info.text.replace(/\s+/g, ' ').slice(0, 120);
  } catch (error) {
    result.error = String(error?.message || error).slice(0, 120);
  } finally {
    await page.close().catch(() => {});
  }
  return result;
}

const providers = [
  { id: 'claude', url: 'https://claude.ai/new' },
  { id: 'chatgpt', url: 'https://chatgpt.com/' },
  { id: 'gemini', url: 'https://gemini.google.com/app' },
  { id: 'deepseek', url: 'https://chat.deepseek.com/' },
  { id: 'perplexity', url: 'https://www.perplexity.ai/' },
  { id: 'copilot', url: 'https://copilot.microsoft.com/' },
  { id: 'poe', url: 'https://poe.com/' },
  { id: 'kimi', url: 'https://www.kimi.com/' },
  { id: 'qwen', url: 'https://chat.qwen.ai/' },
  { id: 'grok', url: 'https://grok.com/' }
];

// Extensão carregada?
let extensionOk = false;
try {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${EXT_ID}/ui/home.html`, { waitUntil: 'domcontentloaded', timeout: 20000 });
  const title = await page.title();
  extensionOk = /Arena/i.test(title);
  console.log(`EXTENSAO=${extensionOk ? 'ok' : 'ausente'} titulo="${title}"`);
  await page.close();
} catch (error) {
  console.log(`EXTENSAO=erro ${String(error?.message || error).slice(0, 100)}`);
}

for (const provider of providers) {
  const r = await probe(provider);
  console.log(`${r.login === 'ok' ? 'LOGADO ' : 'MURO   '} ${r.id.padEnd(11)} ${String(r.bytes).padStart(5)}b "${(r.sample || r.error || '').slice(0, 70)}"`);
}

await browser.close();
