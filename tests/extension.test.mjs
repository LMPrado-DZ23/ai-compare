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
const popupJs = await read('popup.js');
const popupHtml = await read('popup.html');

test('manifest é MV3 e pede apenas storage', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.optional_permissions, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.ok(manifest.action?.default_popup);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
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
  for (const file of ['popup.html', 'popup.css', 'popup.js', 'background.js', 'catalog.json', 'README.md']) {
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

test('popup abre em grade sem iframe nem permissão extra', () => {
  assert.ok(popupHtml.includes('id="grid"'), 'botão de grade ausente');
  assert.match(popupJs, /chrome\.windows\.create/);
  assert.match(popupJs, /chrome\.tabs\.create/);
  assert.ok(!/<iframe/i.test(popupHtml), 'popup não deve embutir iframe');
  assert.ok(!/createElement\(\s*['"]iframe['"]/i.test(popupJs), 'popup não deve criar iframe');
  assert.deepEqual(manifest.permissions, ['storage']);
});

test('extensão não acessa rede externa além de abrir abas', () => {
  assert.ok(!/fetch\(\s*['"]https?:/.test(popupJs));
  const urls = popupJs.match(/https?:\/\/[^\s'"]+/g) ?? [];
  assert.deepEqual(urls, []);
  const manifestText = JSON.stringify(manifest);
  assert.ok(!/https?:\/\//.test(manifestText), 'manifesto não deve conter URL remota');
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
