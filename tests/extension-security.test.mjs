import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const read = (path) => readFileSync(`${root}/${path}`, 'utf8');

test('DNR nao falsifica contexto nem remove COOP/COEP', () => {
  const background = read('extension-src/background.ts');
  assert.match(background, /updateSessionRules/);
  assert.match(background, /tabIds/);
  assert.match(background, /SUB_FRAME/);
  assert.doesNotMatch(background, /Sec-Fetch/);
  assert.doesNotMatch(background, /updateDynamicRules/);
  assert.doesNotMatch(background, /cross-origin-(opener|embedder)-policy/);
  assert.ok(!/['"]main_frame['"]/.test(background));
  assert.match(background, /x-frame-options/);
  assert.match(background, /content-security-policy/);
});

test('content script exige origem, pai e id da extensao', () => {
  const content = read('extension-src/content.ts');
  assert.match(content, /event\.origin/);
  assert.match(content, /window\.parent/);
  assert.match(content, /chrome\.runtime\.id/);
  assert.ok(!/eval\s*\(|new Function/.test(content));
});

test('postMessage usa origem explicita, nunca curinga', () => {
  const compare = read('extension/compare.js');
  assert.match(compare, /providerOrigin\(provider\)/);
  assert.doesNotMatch(compare, /postMessage\([^)]*,\s*['"]\*['"]/s);
});
