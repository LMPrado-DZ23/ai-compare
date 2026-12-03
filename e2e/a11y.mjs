/**
 * Acessibilidade com axe-core em todas as telas da extensão (Chromium real).
 * Reprova em violação "serious" ou "critical" (WCAG 2.x A/AA). Ferramenta
 * automática não prova conformidade total: cobre o que é detectável por regra.
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const profile = join(root, '.tmp', `a11y-${Date.now()}`);
const axeSource = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const pages = ['home', 'compare', 'options', 'history', 'battle', 'catalog', 'tasks', 'timeline', 'report', 'remote', 'popup'];

await mkdir(join(root, 'docs', 'evidence'), { recursive: true });
const context = await chromium.launchPersistentContext(profile, {
  headless: false,
  viewport: { width: 1440, height: 900 },
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-first-run']
});
// Rede externa bloqueada: medimos a nossa UI, não a dos sites embutidos.
await context.route('**/*', (route) => (route.request().url().startsWith('chrome-extension://') ? route.continue() : route.abort()));

const report = [];
let failures = 0;
try {
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 15000 }));
  const id = new URL(worker.url()).host;
  for (const name of pages) {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/ui/${name}.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await page.evaluate(axeSource);
    const result = await page.evaluate(async () => {
      // Os iframes são sites de terceiros: fora do escopo desta auditoria.
      const out = await window.axe.run(
        { exclude: [['iframe']] },
        { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } }
      );
      return out.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) }));
    });
    const serious = result.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    failures += serious.length;
    report.push({ page: name, violations: result });
    console.log(`${serious.length ? 'FAIL' : 'PASS'} ${name}: ${result.length} violação(ões), ${serious.length} séria(s)`);
    for (const v of result) console.log(`   - [${v.impact}] ${v.id}: ${v.help} → ${v.nodes.join(' | ')}`);
    await page.close();
  }
} finally {
  await context.close().catch(() => {});
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
await writeFile(join(root, 'docs', 'evidence', 'a11y.json'), JSON.stringify({ checkedAt: new Date().toISOString(), report }, null, 2));
console.log(`\nA11Y: ${failures} violação(ões) séria(s)/crítica(s)`);
process.exit(failures ? 1 : 0);
