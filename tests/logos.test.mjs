import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOGOS } from '../src/data/logos.js';
import { PROVIDERS } from '../src/data/providers.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const logosDir = join(root, 'assets', 'logos');

function readUInt32(buffer, offset) {
  return buffer.readUInt32BE(offset);
}

test('todo provedor tem logomarca declarada', () => {
  for (const provider of PROVIDERS) {
    assert.ok(LOGOS[provider.id], `sem logo para ${provider.id}`);
    assert.match(LOGOS[provider.id].file, /^[a-z0-9-]+\.(svg|png)$/);
    assert.ok(['mask', 'color'].includes(LOGOS[provider.id].kind));
  }
  assert.equal(Object.keys(LOGOS).length, PROVIDERS.length);
});

test('arquivos de logo existem e são válidos', async () => {
  for (const [id, logo] of Object.entries(LOGOS)) {
    const path = join(logosDir, logo.file);
    const buffer = await readFile(path);
    assert.ok(buffer.length > 100, `${id}: arquivo pequeno demais`);
    if (logo.file.endsWith('.png')) {
      assert.equal(buffer.slice(0, 4).toString('hex'), '89504e47', `${id}: não é PNG`);
      const width = readUInt32(buffer, 16);
      const height = readUInt32(buffer, 20);
      assert.ok(width >= 32 && height >= 32, `${id}: ${width}x${height} pequeno`);
      assert.equal(logo.kind, 'color', `${id}: PNG deve ser kind=color`);
    } else {
      const text = buffer.toString('utf8');
      assert.ok(text.includes('<svg'), `${id}: SVG inválido`);
      assert.equal(logo.kind, 'mask', `${id}: SVG deve ser kind=mask`);
    }
  }
});

test('não há logo órfã na pasta', async () => {
  const files = (await readdir(logosDir)).filter((file) => /\.(svg|png)$/.test(file));
  const declared = new Set(Object.values(LOGOS).map((logo) => logo.file));
  for (const file of files) assert.ok(declared.has(file), `logo órfã: ${file}`);
});

test('SVG branco do Simple Icons é monocromático', async () => {
  const svg = await readFile(join(logosDir, 'claude.svg'), 'utf8');
  assert.match(svg, /fill="#ffffff"|fill="#fff"/i);
  const png = await readFile(join(logosDir, 'chatgpt.png'));
  assert.equal(png.slice(0, 4).toString('hex'), '89504e47');
});
