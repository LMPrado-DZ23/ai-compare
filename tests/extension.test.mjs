import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIMITS } from '../src/core/schema.js';
import { PROVIDERS } from '../src/data/providers.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const ext = (file) => join(root, 'extension', file);
const read = (file) => readFile(ext(file), 'utf8');

const manifest = JSON.parse(await read('manifest.json'));
const catalog = JSON.parse(await read('catalog.json'));
const rules = JSON.parse(await read('rules.json'));
const popupJs = await read('popup.js');
const popupHtml = await read('popup.html');
const panelHtml = await read('panel.html');
const panelJs = await read('panel.js');
const injectJs = await read('inject.js');

const ORIGINS = [...new Set(PROVIDERS.map(({ url }) => `${new URL(url).origin}/*`))];

test('manifest é MV3 e pede o mínimo para painéis embutidos', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes('storage'));
  assert.ok(manifest.permissions.includes('declarativeNetRequestWithHostAccess'));
  for (const forbidden of ['cookies', 'tabs', 'scripting', 'clipboardRead', 'history', 'identity']) {
    assert.ok(!manifest.permissions.includes(forbidden), `permissão indevida: ${forbidden}`);
  }
  assert.deepEqual(manifest.host_permissions.slice().sort(), ORIGINS.slice().sort());
  assert.ok(!manifest.host_permissions.includes('<all_urls>'));
  assert.ok(manifest.action?.default_popup);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test('content scripts e host permissions espelham o catálogo', () => {
  assert.equal(manifest.content_scripts.length, 1);
  const script = manifest.content_scripts[0];
  assert.deepEqual(script.matches.slice().sort(), ORIGINS.slice().sort());
  assert.deepEqual(script.js, ['inject.js']);
  assert.equal(script.all_frames, true);
  assert.equal(script.run_at, 'document_idle');
});

test('regras removem X-Frame-Options/CSP e ajustam Sec-Fetch em sub_frame', () => {
  assert.ok(Array.isArray(rules) && rules.length >= 1);
  const rule = rules[0];
  assert.equal(rule.action.type, 'modifyHeaders');
  assert.deepEqual(rule.condition.resourceTypes, ['sub_frame']);

  const removed = rule.action.responseHeaders.map((header) => `${header.header}:${header.operation}`);
  assert.ok(removed.includes('x-frame-options:remove'));
  assert.ok(removed.includes('content-security-policy:remove'));

  const requestHeaders = (rule.action.requestHeaders ?? []).map((header) => header.header);
  for (const header of ['Sec-Fetch-Dest', 'Sec-Fetch-Site', 'Sec-Fetch-Mode', 'Sec-Fetch-User']) {
    assert.ok(requestHeaders.includes(header), `faltou ${header}`);
  }

  const domains = rule.condition.requestDomains ?? [];
  const expected = [...new Set(PROVIDERS.map(({ url }) => new URL(url).hostname.replace(/^www\./, '')))];
  assert.deepEqual(domains.slice().sort(), expected.slice().sort());
  assert.ok(!domains.includes('*'));
});

test('CSP da extensão não permite inline', () => {
  const csp = manifest.content_security_policy?.extension_pages ?? '';
  assert.match(csp, /script-src 'self'/);
  assert.ok(!csp.includes('unsafe-inline'));
  assert.ok(!csp.includes('unsafe-eval'));
});

test('catálogo da extensão espelha o do site', async () => {
  assert.equal(catalog.providers.length, PROVIDERS.length);
  const site = new Map(PROVIDERS.map((provider) => [provider.id, provider]));
  for (const provider of catalog.providers) {
    const original = site.get(provider.id);
    assert.ok(original, `provedor ${provider.id} não existe no site`);
    assert.equal(provider.url, original.url, `URL divergente em ${provider.id}`);
    assert.equal(provider.name, original.name);
    assert.equal(provider.company, original.company);
    assert.equal(provider.initial, original.initial);
    assert.equal(provider.category, original.category);
    assert.ok(provider.logo?.file, `logomarca ausente em ${provider.id}`);
    const info = await stat(ext(`logos/${provider.logo.file}`));
    assert.ok(info.size > 100, `logomarca vazia em ${provider.id}`);
  }
});

test('ícones e arquivos referenciados existem', async () => {
  for (const size of ['16', '32', '48', '128']) {
    const path = ext(`icons/icon${size}.png`);
    const info = await stat(path);
    assert.ok(info.size > 200, `icon${size}.png vazio`);
    assert.equal(manifest.icons[size], `icons/icon${size}.png`);
    assert.equal(manifest.action.default_icon[size], `icons/icon${size}.png`);
  }
  for (const file of [
    'popup.html',
    'popup.css',
    'popup.js',
    'background.js',
    'panel.html',
    'panel.css',
    'panel.js',
    'inject.js',
    'rules.json',
    'catalog.json',
    'README.md',
  ]) {
    await stat(ext(file));
  }
});

test('popup não usa HTML dinâmico, eval ou estilo inline via JS', () => {
  assert.ok(!popupJs.includes('innerHTML'));
  assert.ok(!popupJs.includes('outerHTML'));
  assert.ok(!/eval\s*\(/.test(popupJs));
  assert.ok(!/new Function/.test(popupJs));
  assert.ok(!/\.style\s*\./.test(popupJs), 'usar data-brand em vez de style');
  assert.ok(!/setAttribute\(\s*['"]style['"]/.test(popupJs));
  assert.ok(!popupHtml.includes('style='));
  assert.ok(!/<script(?![^>]*src=)/.test(popupHtml), 'script inline no popup');
});

test('painel embute as IAs e envia prompt sem eval', () => {
  assert.match(panelHtml, /id="grid"/);
  assert.match(panelJs, /createElement\('iframe'\)/);
  assert.match(panelJs, /postMessage\(/);
  assert.ok(!/eval\s*\(/.test(panelJs));
  assert.ok(!panelHtml.includes('style='));
  assert.ok(!/<script(?![^>]*src=)/.test(panelHtml), 'script inline no painel');
});

test('inject só aceita mensagem do próprio painel', () => {
  assert.match(injectJs, /event\.source !== window\.parent/);
  assert.match(injectJs, /data\.source !== 'dz23-panel'/);
  assert.match(injectJs, /contenteditable|TEXTAREA/);
  assert.ok(!/fetch\(/.test(injectJs), 'inject não deve fazer rede');
  assert.ok(!/document\.cookie/.test(injectJs), 'inject não deve tocar cookies');
});

test('extensão não usa iframe no popup, só no painel', () => {
  assert.ok(!/<iframe/i.test(popupHtml));
  assert.ok(!/createElement\(\s*['"]iframe['"]/i.test(popupJs));
  assert.match(panelJs, /createElement\('iframe'\)/);
});

test('extensão não acessa rede externa além de abrir abas/painéis', () => {
  assert.ok(!/fetch\(\s*['"]https?:/.test(popupJs));
  const manifestText = JSON.stringify(manifest);
  assert.ok(!/https?:\/\/(?!chatgpt\.com)/.test(manifestText.replace(/https:\/\/[^"]+\/\*/g, '')), 'manifesto com URL inesperada');
});

test('limite de seleção acompanha o site', () => {
  const declared = Number(popupJs.match(/MAX_SELECTION\s*=\s*(\d+)/)?.[1]);
  assert.equal(declared, 12);
  assert.equal(declared, LIMITS.panels);
});

test('seleção padrão existe no catálogo', () => {
  const ids = new Set(catalog.providers.map((provider) => provider.id));
  const defaults = popupJs.match(/\['chatgpt', 'claude', 'gemini', 'deepseek'\]/);
  assert.ok(defaults, 'seleção padrão mudou sem teste');
  for (const id of ['chatgpt', 'claude', 'gemini', 'deepseek']) assert.ok(ids.has(id));
});

test('todas as cores de marca da extensão cobrem o catálogo', async () => {
  const css = await read('popup.css');
  for (const provider of catalog.providers) {
    assert.ok(css.includes(`[data-brand='${provider.id}']`), `sem cor para ${provider.id}`);
  }
});
