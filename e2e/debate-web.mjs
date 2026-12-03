/**
 * Debate e consenso entre PAINÉIS WEB (ChatGPT, Claude, Gemini simulados por rota local).
 *
 * Cada site falso imita os seletores reais do catálogo (campo, botão, bloco de resposta)
 * e responde conforme a etapa pedida no prompt do motor: proposta, crítica em JSON,
 * réplica, síntese e voto. A conversa cresce a cada etapa: é a "segunda pergunta" repetida
 * várias vezes no mesmo chat — exatamente o caminho que travava em "capturando".
 *
 * Sucesso só com CONSENSUS 100% salvo no histórico.
 * Uso: node e2e/debate-web.mjs
 */
import { rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const profile = join(root, '.tmp', 'debate-web-profile');
const evidence = join(root, 'docs', 'evidence');
// Uso: node e2e/debate-web.mjs [3,4,5,6]

/** Resposta do participante falso conforme a etapa do prompt (roda dentro da página). */
const RESPONDER = String.raw`
function answerFor(prompt, who) {
  const stage = (prompt.match(/etapa (\w+)\./) || [])[1] || 'proposal';
  if (stage === 'critique') {
    const labels = [...new Set([...prompt.matchAll(/(?:^|\s)(P\d+): /g)].map((m) => m[1]))];
    const scores = Object.fromEntries(labels.map((l) => [l, { precisao: 80, completude: 75, viabilidade: 80, coerencia: 85, seguranca: 80, originalidade: 60, clareza: 85 }]));
    return JSON.stringify({ scores, objections: [] });
  }
  if (stage === 'rebuttal') return JSON.stringify({ responses: [] });
  if (stage === 'synthesis') return 'Síntese de ' + who + ': usar SQLite no início e migrar para PostgreSQL quando houver concorrência de escrita; todas as propostas concordam.';
  if (stage === 'vote') return JSON.stringify({ approve: true, blocking: [], reason: who + ' aprova a síntese' });
  return 'Proposta de ' + who + ': SQLite para começar, com backup diário e plano de migração para PostgreSQL.';
}
`;

const ORDER = ['chatgpt', 'claude', 'gemini', 'deepseek', 'grok', 'perplexity'];
const { PROVIDERS } = await import('../src/core/catalog.js');

/** Monta HTML a partir de um seletor CSS simples (descendentes, tag, #id, .classe, [attr op "v"]). */
function fromSelector(selector, inner = '', extra = '') {
  const parts = selector.split(/\s+(?![^\[]*\])/).filter((p) => p && p !== '>');
  let html = inner;
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    let rest = parts[i];
    const tag = (rest.match(/^[a-z][\w-]*/i) || ['div'])[0];
    rest = rest.replace(/^[a-z][\w-]*/i, '');
    const classes = [];
    const attrs = [];
    for (const m of rest.matchAll(/\[([\w-]+)(?:([*^$~|]?=)"([^"]*)"(?:\s+i)?)?\]|\.([\w-]+)|#([\w-]+)/g)) {
      if (m[4]) classes.push(m[4]);
      else if (m[5]) attrs.push('id="' + m[5] + '"');
      else if (m[1] === 'class') classes.push(m[3]);
      else attrs.push(m[1] + '="' + (m[3] ?? '') + '"');
    }
    const last = i === parts.length - 1;
    const cls = classes.length ? ' class="' + classes.join(' ') + '"' : '';
    html = '<' + tag + cls + ' ' + attrs.join(' ') + ' ' + (last ? extra : '') + '>' + html + '</' + tag + '>';
  }
  return html;
}

function siteOf(id) {
  const provider = PROVIDERS.find((item) => item.id === id);
  const wait = provider.steps.find((step) => step.action === 'waitFor').selectors[0];
  const submit = provider.steps.find((step) => step.action === 'submit');
  const success = (submit.success?.selector || [])[0];
  const editable = /contenteditable/.test(wait);
  return {
    origin: provider.origin,
    input: fromSelector(wait, '', 'data-fake="input" style="display:block;width:420px;min-height:40px;border:1px solid #999"' + (editable ? '' : '')),
    send: fromSelector(submit.submitSelectors[0], 'Enviar', 'data-fake="send" style="display:inline-block;width:80px;height:30px"'),
    user: (t) => (success ? fromSelector(success, t, 'style="display:block"') : '<div class="fake-user">' + t + '</div>'),
    bot: (t) => fromSelector(provider.capture.container[0], fromSelector(provider.capture.content[0], t, 'style="display:block"'), 'style="display:block"')
  };
}

function fakePage(id) {
  const site = siteOf(id);
  return '<!doctype html><html><head><meta charset="utf-8"><title>' + id + '</title></head><body><main style="padding:16px;font:15px sans-serif">' +
    site.user('Pergunta anterior do usuário') +
    site.bot('Resposta anterior, longa o bastante para ser confundida com uma resposta nova se a captura errar.') +
    '<div id="thread"></div>' + site.input + site.send + '</main><script>' + RESPONDER + '\n' +
    'const input = document.querySelector("[data-fake=input]");\n' +
    'const read = () => (input.tagName === "TEXTAREA" ? input.value : input.innerText);\n' +
    'const clear = () => { if (input.tagName === "TEXTAREA") input.value = ""; else input.textContent = ""; };\n' +
    'const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);\n' +
    'const USER = ' + JSON.stringify(site.user('__T__')) + ';\nconst BOT = ' + JSON.stringify(site.bot('__T__')) + ';\n' +
    'document.querySelector("[data-fake=send]").addEventListener("click", () => {\n' +
    '  const text = read().trim(); if (!text) return; clear();\n' +
    '  const thread = document.getElementById("thread");\n' +
    '  thread.insertAdjacentHTML("beforeend", USER.replace("__T__", esc(text)));\n' +
    '  setTimeout(() => thread.insertAdjacentHTML("beforeend", BOT.replace("__T__", esc(answerFor(text, ' + JSON.stringify(id) + ')))), 700);\n' +
    '});\n</script></body></html>';
}

async function debateWith(count) {
  const ids = ORDER.slice(0, count);
  await rm(profile, { recursive: true, force: true });
  const context = await chromium.launchPersistentContext(profile, {
    headless: false,
    ignoreDefaultArgs: ['--enable-automation'],
    args: ['--disable-extensions-except=' + dist, '--load-extension=' + dist, '--no-first-run'],
    viewport: { width: 1600, height: 1000 }
  });
  const started = Date.now();
  try {
    for (const id of ids) {
      await context.route(siteOf(id).origin + '/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fakePage(id) }));
    }
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    const extId = new URL(worker.url()).host;
    const page = await context.newPage();
    await page.goto('chrome-extension://' + extId + '/ui/compare.html', { waitUntil: 'domcontentloaded' });
    await page.evaluate(async (list) => (await import('/core/store.js')).saveSettings({ enabledProviders: list, maxPanels: Math.max(6, list.length) }), ids);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#panels .panel');
    const panels = await page.locator('#panels .panel').evaluateAll((els) => els.map((el) => el.dataset.provider));
    await page.fill('#prompt', 'Para um SaaS pequeno com 1 desenvolvedor, PostgreSQL ou SQLite em produção?');
    await page.click('#debateToggle');
    await page.waitForSelector('#debateDrawer.visible');
    await page.selectOption('#debateRounds', '1');
    const team = await page.locator('#debateTeam .debate-member span').allTextContents();
    await page.click('#debateStart');
    // Fim do debate = resultado salvo no histórico (ou registro de encerramento no log).
    const deadline = Date.now() + 20 * 60 * 1000;
    while (Date.now() < deadline) {
      const finished = await page.evaluate(async () => {
        const runs = await (await import('/core/store.js')).listRuns();
        return runs.some((run) => run.debate) || [...document.querySelectorAll('#debateLog li')].some((li) => /^Resultado:/.test(li.textContent));
      });
      if (finished) break;
      await page.waitForTimeout(2000);
    }
    const log = await page.locator('#debateLog li').allTextContents();
    const runs = await page.evaluate(async () => (await import('/core/store.js')).listRuns());
    const saved = runs.find((run) => run.debate);
    await page.screenshot({ path: join(evidence, 'debate-web-' + count + '.png') });
    return {
      count,
      elapsedMs: Date.now() - started,
      panels,
      team,
      result: saved?.debate ? { status: saved.debate.status, agreement: saved.debate.agreement, rounds: saved.debate.rounds } : null,
      lastLog: log.slice(-4)
    };
  } finally {
    await context.close().catch(() => {});
  }
}

const counts = (process.argv[2] || '3,4,5,6').split(',').map(Number);
const results = [];
for (const count of counts) {
  const item = await debateWith(count);
  console.log(count + ' participantes:', JSON.stringify({ panels: item.panels, result: item.result, s: Math.round(item.elapsedMs / 1000) }));
  results.push(item);
}
await writeFile(join(evidence, 'debate-web.json'), JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2));
const ok = results.every((item) => item.result?.status === 'CONSENSUS' && item.result.agreement === 100 && item.panels.length === item.count);
console.log(ok ? 'DEBATE-WEB: PASS' : 'DEBATE-WEB: FAIL');
process.exit(ok ? 0 : 1);
