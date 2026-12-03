import test from 'node:test';
import assert from 'node:assert/strict';

import { MAX_FAVORITES, isFavorite, mergeFavorites, toggleFavorite } from '../src/core/store.js';

const run = { id: 'run_1', createdAt: 1, prompt: 'pergunta', panels: [] };

test('toggleFavorite adiciona no topo', () => {
  const list = toggleFavorite([], run);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'run_1');
  assert.ok(list[0].favoritedAt > 0);
  assert.equal(isFavorite(list, 'run_1'), true);
});

test('toggleFavorite remove quando ja existe', () => {
  const list = toggleFavorite([run], run);
  assert.deepEqual(list, []);
  assert.equal(isFavorite(list, 'run_1'), false);
});

test('toggleFavorite ignora execucao sem id', () => {
  assert.deepEqual(toggleFavorite([run], {}), [run]);
  assert.deepEqual(toggleFavorite(null, run).length, 1);
});

test('toggleFavorite respeita o teto', () => {
  let list = [];
  for (let i = 0; i < MAX_FAVORITES + 5; i += 1) {
    list = toggleFavorite(list, { id: `run_${i}`, prompt: 'p' });
  }
  assert.equal(list.length, MAX_FAVORITES);
  assert.equal(list[0].id, `run_${MAX_FAVORITES + 4}`);
  assert.ok(!list.some((item) => item.id === 'run_0'));
});

test('isFavorite aceita lista vazia ou invalida', () => {
  assert.equal(isFavorite([], 'x'), false);
  assert.equal(isFavorite(null, 'x'), false);
});

test('mergeFavorites mantem o mais recente por id e ordena', () => {
  const merged = mergeFavorites(
    [{ id: 'a', favoritedAt: 10, prompt: 'local' }],
    [
      { id: 'a', favoritedAt: 20, prompt: 'remoto' },
      { id: 'b', favoritedAt: 5, prompt: 'b' }
    ]
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'a');
  assert.equal(merged[0].prompt, 'remoto');
  assert.equal(merged[1].id, 'b');
});

test('mergeFavorites tolera entradas sem id', () => {
  assert.deepEqual(mergeFavorites([{ prompt: 'x' }], [null]), []);
});
