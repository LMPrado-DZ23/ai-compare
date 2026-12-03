/**
 * Prova real do debate com participantes fora do navegador.
 *
 * Carrega a extensão no Chromium, configura "Minha API" apontando para o
 * endpoint OpenAI-compatível do Ollama local e marca também o participante
 * "Ollama", com outro modelo. O debate roda pelo service worker de verdade,
 * contra modelos de verdade, sem nenhum painel web.
 *
 * Pré-requisito: Ollama em localhost:11434 com os modelos abaixo (ou passe
 * outros: node e2e/debate-local.mjs <modeloApi> <modeloOllama>).
 *
 * A permissão de localhost é opcional no produto (pedida com clique). Só aqui,
 * numa cópia do dist, ela entra como obrigatória: o Playwright não clica no
 * diálogo de permissão do Chrome.
 */
import { chromium } from 'playwright';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const testDist = join(root, '.tmp', 'dist-local');
const profile = join(root, '.tmp', `debate-local-${Date.now()}`);
const evidence = join(root, 'docs', 'evidence');
const apiModel = process.argv[2] || 'qwen3.5:4b';
const ollamaModel = process.argv[3] || 'qwen2.5-coder:7b';

await rm(testDist, { recursive: true, force: true });
await cp(dist, testDist, { recursive: true });
const manifestPath = join(testDist, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
manifest.host_permissions = [...manifest.host_permissions, 'http://localhost/*'];
await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
await mkdir(evidence, { recursive: true });

const context = await chromium.launchPersistentContext(profile, {
  headless: false,
  args: [`--disable-extensions-except=${testDist}`, `--load-extension=${testDist}`, '--no-first-run']
});
const started = Date.now();
let report;
try {
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 15000 }));
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`chrome-extension://${id}/ui/compare.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(
    async ({ model }) => {
      // Participante "por API" via perfil (endpoint OpenAI-compatível do Ollama), como o usuário cadastraria.
      const store = await import('/core/store.js');
      await store.saveApiProfiles([{ id: 'p1', name: 'Perfil API', baseUrl: 'http://localhost:11434/v1', model }]);
    },
    { model: apiModel }
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#chips .chip', { state: 'attached' });

  // Sem painéis web: tira todas as plataformas selecionadas.
  await page.click('#modelsToggle');
  const pressed = page.locator('#chips .chip[aria-pressed="true"]');
  while ((await pressed.count()) > 0) await pressed.first().click();
  if ((await page.locator('#panels .panel').count()) !== 0) throw new Error('ainda há painéis web selecionados');
  await page.click('#modelsToggle');

  await page.fill('#prompt', 'Para um SaaS pequeno com 1 desenvolvedor, PostgreSQL ou SQLite em produção? Responda em até 6 linhas.');
  await page.click('#debateToggle');
  await page.waitForSelector('#debateDrawer.visible');
  await page.selectOption('#debateRounds', '1');
  await page.waitForSelector('#debateProfiles:not([hidden]) input', { timeout: 10000 });
  await page.locator('#debateProfiles input').check();
  await page.check('#debateUseOllama');
  await page.waitForFunction(() => !document.getElementById('ollamaModel').disabled, null, { timeout: 20000 });
  await page.selectOption('#ollamaModel', ollamaModel);
  const team = await page.locator('#debateTeam .debate-member span').allTextContents();
  console.log('participantes:', team.join(' | '));

  await page.click('#debateStart');
  await page.waitForSelector('#debateStart:not([hidden])', { timeout: 20 * 60 * 1000 });

  const log = await page.locator('#debateLog li').allTextContents();
  const markdown = String(await page.locator('#debateOutput').textContent());
  const runs = await page.evaluate(async () => (await import('/core/store.js')).listRuns());
  const saved = runs.find((run) => run.debate);
  await page.screenshot({ path: join(evidence, 'debate-local.png') });
  report = {
    checkedAt: new Date().toISOString(),
    apiModel,
    ollamaModel,
    elapsedMs: Date.now() - started,
    team,
    log,
    result: saved?.debate ? { status: saved.debate.status, agreement: saved.debate.agreement, rounds: saved.debate.rounds } : null,
    markdownChars: markdown.length,
    markdownHead: markdown.slice(0, 1200)
  };
} finally {
  await context.close().catch(() => {});
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}

await writeFile(join(evidence, 'debate-local.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ result: report?.result, elapsedMs: report?.elapsedMs, lastLog: report?.log?.slice(-4) }, null, 2));
// Esta prova só passa com consenso real; qualquer outro desfecho fica registrado e falha.
const ok = report?.result?.status === 'CONSENSUS' && report.result.agreement === 100;
process.exit(ok ? 0 : 1);
