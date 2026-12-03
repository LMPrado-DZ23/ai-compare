/**
 * Roda o autoteste "Testar todas (iframe)" nas 40 plataformas com a extensão de dist/
 * e salva o relatório em docs/evidence/ (depois: node scripts/selftest-to-matrix.mjs <arquivo>).
 *
 * Usa o perfil de login de e2e/open-for-login.mjs (.tmp/login-profile-chrome): as plataformas
 * em que o dono entrou nesse perfil podem ser aprovadas; as outras ficam com o veredito honesto
 * (SEM_CAMPO, NAO_EMBUTE…). Nada de senha: o login é sempre feito pelo dono.
 *
 * Uso: node e2e/selftest-all.mjs [--only=chatgpt,claude] [--chromium] [--profile=pasta]
 * (o Chrome de marca ignora --load-extension; use --chromium com uma cópia do perfil)
 */
import { mkdir, copyFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const useChromium = process.argv.includes('--chromium');
const profileArg = process.argv.find((arg) => arg.startsWith('--profile='));
const profile = profileArg ? resolve(profileArg.slice('--profile='.length)) : join(root, '.tmp', useChromium ? 'login-profile' : 'login-profile-chrome');
const onlyArg = process.argv.find((arg) => arg.startsWith('--only='));
const which = onlyArg ? onlyArg.slice('--only='.length) : 'all';

await mkdir(profile, { recursive: true });
const context = await chromium.launchPersistentContext(profile, {
  headless: false,
  channel: useChromium ? undefined : 'chrome',
  ignoreDefaultArgs: ['--enable-automation'],
  acceptDownloads: true,
  args: [
    `--disable-extensions-except=${dist}`,
    `--load-extension=${dist}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=Translate,DisableLoadExtensionCommandLineSwitch'
  ],
  viewport: { width: 1600, height: 1000 }
});

try {
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 20000 }));
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 45 * 60 * 1000 }),
    page.goto(`chrome-extension://${id}/ui/compare.html?selftest=${which}`, { waitUntil: 'domcontentloaded' })
  ]);
  const out = join(root, 'docs', 'evidence', `autoteste-iframe-bruto-${new Date().toISOString().slice(0, 10)}.json`);
  await copyFile(await download.path(), out);
  await page.screenshot({ path: join(root, 'docs', 'evidence', 'selftest-all.png'), fullPage: true });
  console.log(`RELATORIO=${out}`);
  console.log(`RESUMO=${String(await page.locator('#selftestSummary').textContent()).trim()}`);
} finally {
  await context.close();
}
