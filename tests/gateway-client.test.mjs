import test from 'node:test';
import assert from 'node:assert/strict';
import { GatewayError, generate, listModels, mapLimit } from '../src/core/gateway-client.js';

const TOKEN = 't'.repeat(32);

function response(body, { status = 200 } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

test('listModels exige token mínimo', async () => {
  await assert.rejects(listModels('', {}), (error) => error.code === 'missing_token');
  await assert.rejects(listModels('curto', {}), (error) => error.code === 'missing_token');
});

test('listModels devolve provedores e filtra entradas inválidas', async () => {
  const result = await listModels(TOKEN, {
    fetchImpl: async () =>
      response({
        providers: [
          { id: 'openrouter', model: 'free' },
          { id: 'gemini', model: 'flash' },
          { id: 42, model: 'x' },
          { id: 'sem-modelo' },
        ],
      }),
  });
  assert.deepEqual(result.providers, [
    { id: 'openrouter', model: 'free' },
    { id: 'gemini', model: 'flash' },
  ]);
});

test('listModels traduz 401, 429 e corpo não JSON', async () => {
  await assert.rejects(
    listModels(TOKEN, { fetchImpl: async () => response({ error: 'nope' }, { status: 401 }) }),
    (error) => error instanceof GatewayError && error.code === 'auth',
  );
  await assert.rejects(
    listModels(TOKEN, { fetchImpl: async () => response({ error: 'slow down' }, { status: 429 }) }),
    (error) => error.code === 'rate_limited',
  );
  await assert.rejects(
    listModels(TOKEN, { fetchImpl: async () => response('<html>erro</html>') }),
    (error) => error.code === 'bad_response' && /erro/i.test(error.message),
  );
});

test('generate valida prompt e token', async () => {
  await assert.rejects(generate(TOKEN, { provider: 'x', prompt: '' }, {}), (error) => error.code === 'empty_prompt');
  await assert.rejects(generate('', { provider: 'x', prompt: 'ok' }, {}), (error) => error.code === 'missing_token');
});

test('generate envia Authorization e devolve metadados', async () => {
  let captured;
  const result = await generate(
    TOKEN,
    { provider: 'openrouter', prompt: 'olá' },
    {
      fetchImpl: async (url, init) => {
        captured = { url, init };
        return response({
          text: 'resposta',
          provider: 'openrouter',
          model: 'modelo',
          usage: { total_tokens: 7 },
          latencyMs: 120,
        });
      },
    },
  );
  assert.equal(captured.url, '/api/gateway');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers.Authorization, `Bearer ${TOKEN}`);
  assert.deepEqual(JSON.parse(captured.init.body), { provider: 'openrouter', prompt: 'olá' });
  assert.deepEqual(result, {
    text: 'resposta',
    provider: 'openrouter',
    model: 'modelo',
    usage: { total_tokens: 7 },
    latencyMs: 120,
  });
});

test('generate normaliza erros de rede, timeout e resposta vazia', async () => {
  await assert.rejects(
    generate(TOKEN, { provider: 'x', prompt: 'ok' }, { fetchImpl: async () => Promise.reject(new TypeError('fetch failed')) }),
    (error) => error.code === 'network',
  );
  await assert.rejects(
    generate(TOKEN, { provider: 'x', prompt: 'ok' }, { fetchImpl: async () => response({ text: '' }) }),
    (error) => error.code === 'empty_answer',
  );
  await assert.rejects(
    generate(TOKEN, { provider: 'x', prompt: 'ok' }, { fetchImpl: async () => response({ error: 'x' }, { status: 403 }) }),
    (error) => error.code === 'forbidden',
  );
});

test('respeita abort externo', async () => {
  const controller = new AbortController();
  const pending = generate(TOKEN, { provider: 'x', prompt: 'ok' }, {
    signal: controller.signal,
    fetchImpl: (url, init) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      }),
  });
  controller.abort();
  await assert.rejects(pending, (error) => error.code === 'timeout');
});

test('mapLimit respeita concorrência e ordem', async () => {
  let active = 0;
  let peak = 0;
  const items = [30, 10, 20, 5, 15];
  const results = await mapLimit(items, 2, async (delay) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, delay));
    active -= 1;
    return delay;
  });
  assert.deepEqual(results, items);
  assert.ok(peak <= 2, `pico de concorrência foi ${peak}`);
});
