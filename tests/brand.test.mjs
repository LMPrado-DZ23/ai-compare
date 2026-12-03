import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BRAND } from '../src/core/brand.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('marca e domínio do produto', () => {
  assert.equal(BRAND.name, 'DZ23 AI Compare');
  assert.equal(BRAND.mark, 'AC');
  assert.equal(BRAND.domain, 'arena.dz23.com.br');
  assert.equal(BRAND.baseUrl, `https://${BRAND.domain}`);
  assert.match(BRAND.baseUrl, /^https:\/\//);
});

test('manifest usa a mesma marca e aponta a home no dominio', async () => {
  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  assert.equal(manifest.name, BRAND.name);
  assert.equal(manifest.homepage_url, BRAND.baseUrl);
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version.split('.')[0], '5');
});
