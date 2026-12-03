/**
 * Abre o Chromium com a extensão carregada e com CDP ligado, para o dono fazer
 * login nas plataformas. O processo fica vivo de propósito.
 *
 * Uso:
 *   node e2e/open-for-login.mjs            # abre as 24 plataformas
 *   node e2e/open-for-login.mjs --only=chatgpt,claude
 *
 * Depois, a validação pode se conectar a este mesmo navegador via CDP:
 *   node e2e/validate-automation.mjs --cdp=http://127.0.0.1:9223
 */

import { mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PROVIDERS } from '../src/core/catalog.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const dist = join(root, 'dist');
const useChromium = process.argv.includes('--chromium');
const profile = join(root, '.tmp', useChromium ? 'login-profile' : 'login-profile-chrome');
const CDP_PORT = Number(process.env.ARENA_CDP_PORT) || 9223;

const onlyArg = process.argv.find((arg) => arg.startsWith('--only='));
const only = onlyArg ? new Set(onlyArg.slice('--only='.length).split(',').map((id) => id.trim())) : null;
const reset = process.argv.includes('--reset');

const targets = PROVIDERS.filter((provider) => (only ? only.has(provider.id) : true));

async function main() {
  if (reset) await rm(profile, { recursive: true, force: true });
  await mkdir(profile, { recursive: true });

  const context = await chromium.launchPersistentContext(profile, {
    headless: false,
    channel: useChromium ? undefined : 'chrome',
    ignoreDefaultArgs: ['--enable-automation'],
    args: [
      `--disable-extensions-except=${dist}`,
      `--load-extension=${dist}`,
      `--remote-debugging-port=${CDP_PORT}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=Translate,DisableLoadExtensionCommandLineSwitch',
      '--start-maximized'
    ],
    viewport: null
  });

  // Descobre o id da extensão carregada (para o usuário conferir nas Configurações).
  let extensionId = '';
  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 10000 }));
    extensionId = new URL(worker.url()).host;
  } catch {
    extensionId = '(não detectado)';
  }

  console.log(`BROWSER_OPEN=1`);
  console.log(`CDP=http://127.0.0.1:${CDP_PORT}`);
  console.log(`EXT_ID=${extensionId}`);
  console.log(`PERFIL=${profile}`);
  console.log(`PLATAFORMAS=${targets.length}`);

  try {
    const probe = await context.newPage();
    await probe.goto('https://www.google.com/', { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
    const webdriver = await probe.evaluate(() => navigator.webdriver);
    console.log(`NAVIGATOR_WEBDRIVER=${String(webdriver)}`);
    await probe.close();
  } catch {
    console.log('NAVIGATOR_WEBDRIVER=indisponivel');
  }

  // Abre uma aba por plataforma. Sequencial para não afogar a rede.
  for (const provider of targets) {
    try {
      const page = await context.newPage();
      await page.goto(provider.url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      console.log(`Aberto: ${provider.name} — ${provider.url}`);
      await page.waitForTimeout(400);
    } catch (error) {
      console.log(`Falhou ao abrir ${provider.id}: ${String(error?.message || error).slice(0, 120)}`);
    }
  }

  console.log('');
  console.log('Faça login nas abas. Quando terminar, avise que eu rodo a validação.');
  console.log('Para fechar: feche a janela do navegador.');

  // Mantém o processo vivo até a janela ser fechada.
  await new Promise((resolvePromise) => {
    context.on('close', resolvePromise);
    process.on('SIGINT', () => {
      context.close().finally(resolvePromise);
    });
  });
}

main().catch((error) => {
  console.error(`não foi possível abrir o navegador: ${error?.message || error}`);
  process.exitCode = 1;
});
