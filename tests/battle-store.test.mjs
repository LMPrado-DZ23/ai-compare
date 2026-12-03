import test from 'node:test';
import assert from 'node:assert/strict';

import { battleCandidates, usableAnswers, restoreLadder, serializeLadder, LADDER_VERSION } from '../src/core/battle-store.js';
import { startBattle } from '../src/plus/core/battle.js';

const long = (text) => `${text} ${'detalhe relevante. '.repeat(8)}`;

test('só entram execuções com duas ou mais respostas úteis', () => {
  const runs = [
    { id: 'r1', createdAt: 1, panels: [{ providerId: 'chatgpt', status: 'done', text: long('A') }, { providerId: 'gemini', status: 'error', text: '' }] },
    { id: 'r2', createdAt: 3, panels: [{ providerId: 'chatgpt', status: 'done', text: long('A') }, { providerId: 'claude', status: 'done', text: long('B') }] },
    { id: 'r3', createdAt: 2, panels: [{ providerId: 'grok', status: 'done', text: long('C') }, { providerId: 'qwen', status: 'done', text: long('D') }] },
    { id: 'r4', createdAt: 4 }
  ];
  assert.deepEqual(battleCandidates(runs).map((run) => run.id), ['r2', 'r3']);
  assert.equal(usableAnswers(runs[0]).length, 1);
});

test('ranking persiste e volta igual, com vitórias e jogos', () => {
  const ladder = restoreLadder(null);
  const battle = startBattle(['chatgpt', 'claude'], { random: () => 0 });
  battle.vote('a', ladder);
  const saved = serializeLadder(ladder);
  assert.equal(saved.version, LADDER_VERSION);
  const back = restoreLadder(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(back.table(), ladder.table());
  assert.equal(back.table()[0].wins, 1);
  assert.equal(back.table()[0].games, 1);
});

test('dado salvo corrompido não cria jogador nem partida', () => {
  const back = restoreLadder({ version: LADDER_VERSION, players: [{ id: '' }, null, { id: 'x', rating: 'NaN', wins: -3, games: 1.5 }] });
  assert.deepEqual(back.table(), [{ id: 'x', rating: 1000, wins: 0, losses: 0, draws: 0, games: 0 }]);
  assert.deepEqual(restoreLadder({ version: 99, players: [{ id: 'y' }] }).table(), []);
});
