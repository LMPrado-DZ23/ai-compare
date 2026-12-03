/**
 * Segunda pergunta numa conversa que já tem mensagens (ChatGPT simulado por rota local).
 * Prova: (1) o envio só conta quando aparece uma mensagem NOVA; (2) a captura pega o bloco
 * de resposta novo, mesmo curto ("ok"); (3) se o texto não entra no campo, o painel falha
 * rápido em vez de ficar "capturando".
 *
 * Uso: node e2e/second-turn.mjs   (usa dist/)
 */
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const profile = join(root, '.tmp', 'second-turn-profile');

/** Página que imita o ChatGPT com uma troca anterior já na tela. */
function fakeChat({ acceptsInput, answer }) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>fake</title></head><body>
<main style="padding:20px;font:16px sans-serif">
  <div data-message-author-role="user">Explique IA de forma simples</div>
  <div data-message-author-role="assistant"><div class="markdown">Resposta anterior bem longa sobre inteligência artificial e aprendizado de máquina.</div></div>
  <div id="thread"></div>
  <form id="f" onsubmit="return false">
    <textarea id="prompt-textarea" style="width:500px;height:60px"></textarea>
    <button type="button" data-testid="send-button" id="send" style="width:80px;height:30px">Enviar</button>
  </form>
</main>
<script>
  const ta = document.getElementById('prompt-textarea');
  ${acceptsInput ? '' : "ta.addEventListener('input', () => { ta.value = ''; });"}
  document.getElementById('send').addEventListener('click', () => {
    const text = ta.value.trim();
    if (!text) return;
    ta.value = '';
    const user = document.createElement('div');
    user.setAttribute('data-message-author-role', 'user');
    user.textContent = text;
    document.getElementById('thread').append(user);
    setTimeout(() => {
      const bot = document.createElement('div');
      bot.setAttribute('data-message-author-role', 'assistant');
      bot.innerHTML = '<div class="markdown">${answer}</div>';
      document.getElementById('thread').append(bot);
    }, 800);
  });
</script></body></html>`;
}

async function run(variant) {
  await rm(profile, { recursive: true, force: true });
  const context = await chromium.launchPersistentContext(profile, {
    headless: false,
    ignoreDefaultArgs: ['--enable-automation'],
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-first-run'],
    viewport: { width: 1400, height: 900 }
  });
  try {
    await context.route('https://chatgpt.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fakeChat(variant) })
    );
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    const id = new URL(worker.url()).host;
    const page = await context.newPage();
    const started = Date.now();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 200000 }),
      page.goto(`chrome-extension://${id}/ui/compare.html?selftest=chatgpt`, { waitUntil: 'domcontentloaded' })
    ]);
    const { readFile } = await import('node:fs/promises');
    const report = JSON.parse(await readFile(await download.path(), 'utf8'));
    return { item: report.results[0], seconds: Math.round((Date.now() - started) / 1000) };
  } finally {
    await context.close();
  }
}

const ok = await run({ acceptsInput: true, answer: 'ok' });
console.log('segunda pergunta, resposta curta:', ok.item.verdict, JSON.stringify(ok.item), `${ok.seconds}s`);
assert.equal(ok.item.verdict, 'APROVADO', JSON.stringify(ok.item));
assert.equal(ok.item.preview, 'ok');

const stuck = await run({ acceptsInput: false, answer: 'nunca' });
console.log('texto não entra no campo:', stuck.item.verdict, stuck.item.error, `${stuck.seconds}s`);
assert.notEqual(stuck.item.verdict, 'APROVADO');
assert.notEqual(stuck.item.status, 'capturing', 'não pode ficar capturando');
assert.match(stuck.item.error, /texto nao entrou no campo|envio nao confirmado/);
console.log('SECOND-TURN: PASS');
