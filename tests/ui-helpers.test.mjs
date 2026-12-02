import test from 'node:test';
import assert from 'node:assert/strict';
import { RawHtml, escapeHtml, html, raw } from '../src/lib/dom.js';
import { bytes, plural, truncate, wordCount, pad2, formatDate, relativeTime } from '../src/lib/format.js';
import { BRAND_COLORS, ICON_NAMES, icon } from '../src/lib/icons.js';
import { PROVIDERS } from '../src/data/providers.js';

test('escapeHtml cobre os cinco caracteres perigosos', () => {
  assert.equal(escapeHtml(`<img src=x onerror="alert('x')">`), '&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;');
  assert.equal(escapeHtml('a & b'), 'a &amp; b');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(0), '0');
});

test('html escapa interpolação por padrão e respeita raw()', () => {
  const evil = '<script>alert(1)</script>';
  const template = html`<p>${evil}</p>`;
  assert.equal(String(template), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  assert.equal(String(html`<div>${raw('<b>ok</b>')}</div>`), '<div><b>ok</b></div>');
  assert.ok(template instanceof RawHtml);
});

test('html lida com arrays, null, undefined, booleanos e números', () => {
  assert.equal(String(html`<ul>${[1, 2, 3].map((n) => html`<li>${n}</li>`)}</ul>`), '<ul><li>1</li><li>2</li><li>3</li></ul>');
  assert.equal(String(html`a${null}b${undefined}c${false}d${true}e`), 'abcde');
  assert.equal(String(html`${0}`), '0');
  assert.equal(String(html`${''}`), '');
});

test('html também escapa atributos', () => {
  const value = '" onmouseover="alert(1)';
  assert.equal(String(html`<a title="${value}">x</a>`), '<a title="&quot; onmouseover=&quot;alert(1)">x</a>');
});

test('formatadores', () => {
  assert.equal(truncate('abcdefghij', 5), 'abcd…');
  assert.equal(truncate('abc', 5), 'abc');
  assert.equal(truncate(null, 5), '');
  assert.equal(wordCount('  uma  frase   aqui '), 3);
  assert.equal(wordCount(''), 0);
  assert.equal(plural(1, 'painel', 'painéis'), '1 painel');
  assert.equal(plural(3, 'painel', 'painéis'), '3 painéis');
  assert.equal(pad2(7), '07');
  assert.equal(bytes(0), '0 B');
  assert.equal(bytes(1536), '1.5 KB');
  assert.equal(bytes(-10), '0 B');
  assert.match(formatDate(1_700_000_000_000), /\d{2}/);
  assert.equal(relativeTime(Date.now()), 'agora');
});

test('todos os ícones usados pelas vistas existem', () => {
  const used = [
    'grid', 'columns', 'sparkle', 'clock', 'book', 'settings', 'search', 'plus', 'x', 'chevron', 'down',
    'external', 'copy', 'check', 'trash', 'edit', 'sun', 'moon', 'menu', 'arrow', 'shield', 'flame', 'target',
    'users', 'compass', 'help', 'scale', 'send', 'download', 'upload', 'key', 'alert', 'info', 'refresh',
    'play', 'stop', 'filter', 'star', 'link', 'code', 'file', 'message', 'globe', 'cpu', 'layers', 'terminal',
    'lock', 'eye', 'eye-off', 'zap', 'list', 'sliders', 'pause',
  ];
  for (const name of used) assert.ok(ICON_NAMES.includes(name), `ícone ausente: ${name}`);
  const rendered = String(icon('check', 20));
  assert.match(rendered, /<svg/);
  assert.ok(!rendered.includes('style='), 'ícone não pode usar estilo inline');
  assert.match(String(icon('inexistente')), /<svg/);
});

test('todo provedor tem cor de marca declarada', () => {
  for (const provider of PROVIDERS) {
    assert.ok(BRAND_COLORS[provider.id], `faltou cor para ${provider.id}`);
    assert.match(BRAND_COLORS[provider.id], /^#[0-9a-f]{6}$/i);
  }
});
