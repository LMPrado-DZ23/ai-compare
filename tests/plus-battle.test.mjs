import test from 'node:test';
import assert from 'node:assert/strict';
import { startBattle, createBattleLadder, BATTLE_CHOICES } from '../src/plus/core/battle.js';

function seeded(seq) {
  let i = 0;
  return () => seq[i++ % seq.length];
}

test('sorteia dois distintos e esconde o mapeamento em A/B', () => {
  const battle = startBattle(['chatgpt', 'claude', 'deepseek'], { random: seeded([0.1, 0.9, 0.2]) });
  assert.ok(battle.left && battle.right);
  assert.notEqual(battle.left, battle.right);
  assert.deepEqual(battle.reveal, { left: battle.left, right: battle.right });
  assert.throws(() => startBattle(['x']), /2 participantes/);
  assert.throws(() => startBattle(['x', 'x']), /distintos/);
});

test('voto A dá vitória ao participante em a; B ao de b', () => {
  const ladder = createBattleLadder(['chatgpt', 'claude']);
  const battle = startBattle(['chatgpt', 'claude'], { random: seeded([0, 0.9, 0.9]) });
  const result = battle.vote('a', ladder);
  assert.equal(result.a.wins, 1);
  assert.equal(result.choice, 'a');
  const after = ladder.get(battle.left);
  assert.equal(after.wins, 1);
  assert.ok(after.rating > ladder.get(battle.right).rating);
});

test('empate não altera rating e contabiliza draw', () => {
  const ladder = createBattleLadder(['a1', 'b1']);
  const battle = startBattle(['a1', 'b1'], { random: seeded([0, 0.9, 0.1]) });
  const before = ladder.get(battle.left).rating;
  battle.vote('draw', ladder);
  assert.equal(ladder.get(battle.left).rating, before);
  assert.equal(ladder.get(battle.left).draws, 1);
});

test('voto e ladder inválidos falham', () => {
  const ladder = createBattleLadder(['a1', 'b1']);
  const battle = startBattle(['a1', 'b1'], { random: seeded([0, 0.9, 0.9]) });
  assert.throws(() => battle.vote('x', ladder), /Voto inválido/);
  assert.throws(() => battle.vote('a', {}), /Ladder inválido/);
  assert.deepEqual(BATTLE_CHOICES, ['a', 'b', 'draw']);
});
