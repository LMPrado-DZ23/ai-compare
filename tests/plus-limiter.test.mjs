import test from 'node:test';
import assert from 'node:assert/strict';
import { createLimiter } from '../src/plus/core/limiter.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('respeita o limite de concorrência e mantém fila', async () => {
  const limiter = createLimiter({ concurrency: 2 });
  let running = 0;
  let peak = 0;
  const releases = [];
  const job = () =>
    new Promise((resolve) => {
      running += 1;
      peak = Math.max(peak, running);
      releases.push(() => {
        running -= 1;
        resolve('ok');
      });
    });
  const results = [limiter.run(job), limiter.run(job), limiter.run(job)];
  await tick();
  assert.equal(limiter.active, 2);
  assert.equal(limiter.pending, 1);
  releases.shift()();
  await tick();
  releases.shift()();
  await tick();
  releases.shift()();
  assert.deepEqual(await Promise.all(results), ['ok', 'ok', 'ok']);
  assert.equal(peak, 2);
  assert.equal(limiter.active, 0);
});

test('rejeição não trava a fila e propaga o erro', async () => {
  const limiter = createLimiter({ concurrency: 1 });
  const failing = limiter.run(async () => {
    throw new Error('falhou');
  });
  const ok = limiter.run(async () => 'depois');
  await assert.rejects(() => failing, /falhou/);
  assert.equal(await ok, 'depois');
  await tick();
  assert.equal(limiter.active, 0);
});

test('valida concorrência e função', async () => {
  assert.throws(() => createLimiter({ concurrency: 0 }), /concurrency/);
  assert.throws(() => createLimiter({ concurrency: 2.5 }), /concurrency/);
  const limiter = createLimiter();
  await assert.rejects(() => limiter.run(null), /fn obrigatória/);
  assert.equal(await limiter.run(async () => 42), 42);
});
