import test from 'node:test';
import assert from 'node:assert/strict';
import { MEMORY_LIMITS, createMemoryEntry, upsertMemory, memoryBlock, composeWithMemory } from '../src/plus/core/memory.js';

test('cria memoria valida e rejeita tipo/texto invalidos', () => {
  const entry = createMemoryEntry({ kind: 'decisao', text: '  usar Postgres  ', at: 1, id: 'm1' });
  assert.equal(entry.kind, 'decisao');
  assert.equal(entry.text, 'usar Postgres');
  assert.throws(() => createMemoryEntry({ kind: 'outro', text: 'x' }), /Tipo/);
  assert.throws(() => createMemoryEntry({ kind: 'requisito', text: '   ' }), /Texto/);
  const big = createMemoryEntry({ kind: 'restricao', text: 'x'.repeat(MEMORY_LIMITS.textChars + 10) });
  assert.equal(big.text.length, MEMORY_LIMITS.textChars);
});

test('upsert substitui pelo id e limita o total', () => {
  const first = createMemoryEntry({ kind: 'requisito', text: 'um', at: 1, id: 'a' });
  const updated = createMemoryEntry({ kind: 'requisito', text: 'um atualizado', at: 2, id: 'a' });
  const list = upsertMemory([first], updated);
  assert.equal(list.length, 1);
  assert.equal(list[0].text, 'um atualizado');
  let many = [];
  for (let i = 0; i < MEMORY_LIMITS.entries + 5; i += 1) {
    many = upsertMemory(many, createMemoryEntry({ kind: 'requisito', text: `r${i}`, at: i, id: `id${i}` }));
  }
  assert.equal(many.length, MEMORY_LIMITS.entries);
  assert.equal(many.at(-1).id, `id${MEMORY_LIMITS.entries + 4}`);
});

test('composicao respeita o teto do objetivo de 12000', () => {
  const base = 'x'.repeat(11_900);
  const composed = composeWithMemory(base, [createMemoryEntry({ kind: 'requisito', text: 'y'.repeat(4000), at: 1, id: 'r' })]);
  assert.ok(composed.length <= 12_000, `excedeu: ${composed.length}`);
  assert.ok(composed.includes('OBJETIVO ATUAL:'));
  assert.ok(composed.includes(base));
});

test('bloco de memoria trunca e composicao preserva o objetivo', () => {
  assert.equal(memoryBlock([]), '');
  const entries = [createMemoryEntry({ kind: 'preferencia', text: 'pt-BR', at: 1, id: 'p1' })];
  assert.match(memoryBlock(entries), /\[preferencia\] pt-BR/);
  const long = composeWithMemory('Objetivo curto', [createMemoryEntry({ kind: 'requisito', text: 'y'.repeat(5000), at: 1, id: 'r' })], 300);
  assert.ok(long.startsWith('MEMÓRIA DO PROJETO:'));
  assert.ok(long.includes('OBJETIVO ATUAL:\nObjetivo curto'));
  assert.ok(long.length <= 300 + 'OBJETIVO ATUAL:\nObjetivo curto'.length + 2);
  assert.equal(composeWithMemory('Só objetivo', []), 'Só objetivo');
});
