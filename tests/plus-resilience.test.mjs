import test from 'node:test';
import assert from 'node:assert/strict';
import { isTransient, createCircuitBreaker, withRetry, createResilientRunner } from '../src/plus/core/resilience.js';

function netError(message = 'falha de rede') {
  const error = new Error(message);
  error.code = 'network';
  return error;
}

test('erros transitórios versus permanentes', () => {
  assert.equal(isTransient(netError()), true);
  const timeout = new Error('tempo');
  timeout.code = 'timeout';
  assert.equal(isTransient(timeout), true);
  const http = new Error('HTTP 503');
  http.code = 'http';
  assert.equal(isTransient(http), true);
  const http400 = new Error('HTTP 400');
  http400.code = 'http';
  assert.equal(isTransient(http400), false);
  const key = new Error('Chave ausente');
  key.code = 'key';
  assert.equal(isTransient(key), false);
});

test('retry tenta de novo e devolve o sucesso', async () => {
  const delays = [];
  let calls = 0;
  const result = await withRetry(
    async () => {
      calls += 1;
      if (calls < 3) throw netError();
      return 'ok';
    },
    { sleep: async (ms) => delays.push(ms), baseDelayMs: 100 },
  );
  assert.equal(result, 'ok');
  assert.equal(calls, 3);
  assert.deepEqual(delays, [100, 200]);
});

test('erro permanente não é repetido e limite de tentativas para', async () => {
  let calls = 0;
  const keyError = new Error('sem chave');
  keyError.code = 'key';
  await assert.rejects(
    () =>
      withRetry(async () => {
        calls += 1;
        throw keyError;
      }),
    /sem chave/,
  );
  assert.equal(calls, 1);

  let attempts = 0;
  await assert.rejects(
    () =>
      withRetry(
        async () => {
          attempts += 1;
          throw netError();
        },
        { attempts: 2, sleep: async () => undefined },
      ),
    /falha de rede/,
  );
  assert.equal(attempts, 2);
});

test('circuito abre após o limite, bloqueia e fecha depois do cooldown', () => {
  let clock = 1_000;
  const breaker = createCircuitBreaker({ threshold: 2, cooldownMs: 5_000, now: () => clock });
  assert.equal(breaker.allow(), true);
  breaker.failure();
  assert.equal(breaker.snapshot().state, 'closed');
  breaker.failure();
  assert.equal(breaker.snapshot().state, 'open');
  assert.equal(breaker.allow(), false);
  clock += 5_001;
  assert.equal(breaker.allow(), true);
  assert.equal(breaker.snapshot().state, 'closed');
  breaker.failure();
  assert.equal(breaker.snapshot().state, 'open', 'falha em meio-aberto reabre');
  breaker.success();
  assert.equal(breaker.snapshot().failures, 0);
});

test('runner bloqueia com circuito aberto e conta sucesso', async () => {
  const breaker = createCircuitBreaker({ threshold: 1, cooldownMs: 60_000 });
  const run = createResilientRunner({ breaker, retry: { sleep: async () => undefined } });
  await assert.rejects(() => run(async () => { throw netError(); }), /falha de rede/);
  await assert.rejects(() => run(async () => 'nunca'), /Circuito aberto/);
  breaker.success();
  assert.equal(await run(async () => 'ok'), 'ok');
});
