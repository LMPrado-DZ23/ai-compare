import test from 'node:test';
import assert from 'node:assert/strict';
import { expectedScore, updateRatings, createLadder, ELO_K } from '../src/plus/core/elo.js';

test('expectedScore é 0.5 entre iguais e cresce com a diferença', () => {
  assert.equal(expectedScore(1000, 1000), 0.5);
  assert.ok(expectedScore(1200, 1000) > 0.5);
  assert.ok(expectedScore(800, 1000) < 0.5);
  assert.throws(() => expectedScore(Number.NaN, 1000), /Rating/);
});

test('updateRatings move o vencedor para cima e o perdedor para baixo', () => {
  const win = updateRatings(1000, 1000, 'a');
  assert.equal(win.a, 1016);
  assert.equal(win.b, 984);
  assert.equal(win.delta, 16);

  const draw = updateRatings(1000, 1000, 'draw');
  assert.equal(draw.delta, 0);
  assert.equal(draw.a, 1000);

  const upset = updateRatings(900, 1100, 'a');
  assert.ok(upset.delta > win.delta, 'vitória contra favorito vale mais');
  assert.throws(() => updateRatings(1000, 1000, 'x'), /Resultado/);
  assert.throws(() => updateRatings(1000, 1000, 'a', 0), /K inválido/);
});

test('ladder registra partidas, contagens e ordena por rating', () => {
  const ladder = createLadder();
  ladder.register('chatgpt');
  ladder.register('claude');
  ladder.register('deepseek');

  ladder.vote('claude', 'chatgpt', 'a');
  ladder.vote('claude', 'deepseek', 'a');
  ladder.vote('chatgpt', 'deepseek', 'b');

  const top = ladder.table();
  assert.equal(top[0].id, 'claude');
  assert.equal(top[0].wins, 2);
  assert.equal(top[0].games, 2);
  assert.equal(ladder.get('deepseek').losses, 1);
  assert.equal(ladder.get('deepseek').wins, 1);
  assert.equal(top.length, 3);
});

test('voto inválido não registra jogadores fantasmas', () => {
  const ladder = createLadder();
  assert.throws(() => ladder.vote('ghost-a', 'ghost-b', 'x'), /Resultado/);
  assert.throws(() => ladder.vote('ghost-a', 'ghost-b', 'a', 0), /K/);
  assert.equal(ladder.table().length, 0);
});

test('voto com participantes iguais falha e K maior move mais', () => {
  const ladder = createLadder();
  assert.throws(() => ladder.vote('x', 'x', 'a'), /iguais/);
  const low = updateRatings(1000, 1000, 'a', 8);
  const high = updateRatings(1000, 1000, 'a', ELO_K);
  assert.ok(high.delta > low.delta);
});
