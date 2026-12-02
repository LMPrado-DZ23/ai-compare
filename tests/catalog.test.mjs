import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATALOG_VERSION,
  normalizeCatalogUrl,
  serializeCustomProviders,
  parseCatalog,
  mergeCatalog,
} from '../src/core/catalog.js';

const PROVIDERS = [
  { name: 'Minha IA', url: 'https://minha.example.com/chat', company: 'Eu', color: '#123456', initial: 'M' },
  { name: 'Outra', url: 'https://outra.example.com/' },
];

test('serializa com versão e só campos visuais', () => {
  const payload = serializeCustomProviders([...PROVIDERS, { name: 'X', url: 'https://x.example.com/', script: 'alert(1)' }], { now: 1 });
  assert.equal(payload.version, CATALOG_VERSION);
  assert.equal(payload.providers.length, 3);
  assert.equal(payload.providers[0].name, 'Minha IA');
  assert.ok(!('script' in payload.providers[2]), 'campo desconhecido não pode vazar');
  assert.equal(payload.exportedAt, new Date(1).toISOString());
});

test('normaliza URL para deduplicar', () => {
  assert.equal(normalizeCatalogUrl('https://WWW.Example.com/chat/?x=1#y'), 'https://www.example.com/chat');
  assert.equal(normalizeCatalogUrl('http://example.com'), null);
  assert.equal(normalizeCatalogUrl('javascript:alert(1)'), null);
});

test('parse aceita JSON string e rejeita versão/entrada inválida', () => {
  const parsed = parseCatalog(JSON.stringify({ version: 1, providers: PROVIDERS }));
  assert.equal(parsed.providers.length, 2);
  assert.throws(() => parseCatalog('{'), /JSON/);
  assert.throws(() => parseCatalog({ version: 2, providers: [] }), /Versão/);
  assert.throws(() => parseCatalog({ version: 1, providers: [{ name: 'x', url: 'http://inseguro' }] }), /HTTPS/);
  assert.throws(() => parseCatalog({ version: 1, providers: [{ name: '', url: 'https://x.com' }] }), /nome/);
});

test('parse remove duplicatas internas', () => {
  const parsed = parseCatalog({
    version: 1,
    providers: [PROVIDERS[0], { ...PROVIDERS[0], name: 'Cópia' }, { name: 'caixa', url: 'https://MINHA.example.com/chat/' }],
  });
  assert.equal(parsed.providers.length, 1);
});

test('merge adiciona só o que não existe e conta ignorados', () => {
  const current = [{ id: 'custom-1', ...PROVIDERS[0] }];
  const merged = mergeCatalog(current, [
    { ...PROVIDERS[0], name: 'Duplicada' },
    { name: 'Nova', url: 'https://nova.example.com/' },
  ]);
  assert.equal(merged.added, 1);
  assert.equal(merged.skipped, 1);
  assert.equal(merged.providers.length, 2);
  assert.match(merged.providers[1].id, /^custom-/);
});
