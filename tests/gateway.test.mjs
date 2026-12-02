import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HttpError,
  LIMITS,
  PROVIDERS,
  authorized,
  catalog,
  checkRateLimit,
  generate,
  resetRateLimit,
  resolveProvider,
  validateBody,
} from '../server/gateway.mjs';

const SECRET = 'a'.repeat(40);

function env(overrides = {}) {
  return {
    DZ23_ACCESS_TOKEN: SECRET,
    OPENROUTER_API_KEY: 'or-key',
    ...overrides,
  };
}

function fakeResponse(payload, { status = 200, ok = status >= 200 && status < 300 } = {}) {
  return {
    status,
    ok,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  };
}

test('authorized falha fechada em todos os casos ruins', () => {
  assert.equal(authorized(`Bearer ${SECRET}`, env()), true);
  assert.equal(authorized(undefined, env()), false);
  assert.equal(authorized('', env()), false);
  assert.equal(authorized(`Bearer ${SECRET}`, env({ DZ23_ACCESS_TOKEN: '' })), false);
  assert.equal(authorized(`Bearer ${SECRET}`, env({ DZ23_ACCESS_TOKEN: 'curto' })), false);
  assert.equal(authorized(`Bearer ${'b'.repeat(40)}`, env()), false);
  assert.equal(authorized(SECRET, env()), false, 'sem o prefixo Bearer deve falhar');
  assert.equal(authorized(`bearer ${SECRET}`, env()), false, 'prefixo é case-sensitive');
});

test('catalog só lista provedor com chave, modelo válido e custo liberado', () => {
  const only = catalog(env());
  assert.deepEqual(only.map((item) => item.id), ['openrouter']);
  assert.equal(only[0].model, PROVIDERS.openrouter.defaultModel);
  assert.equal(only[0].free, true);

  const withGemini = catalog(env({ GEMINI_API_KEY: 'g' }));
  assert.ok(!withGemini.some((item) => item.id === 'gemini'), 'Gemini pago exige ALLOW_COST');

  const geminiApproved = catalog(env({ GEMINI_API_KEY: 'g', GEMINI_ALLOW_COST: 'true' }));
  assert.ok(geminiApproved.some((item) => item.id === 'gemini'));

  const openrouterPaid = catalog(env({ OPENROUTER_MODEL: 'anthropic/claude-3.5-sonnet' }));
  assert.deepEqual(openrouterPaid, [], 'modelo pago no openrouter exige ALLOW_COST');

  const openrouterPaidApproved = catalog(
    env({ OPENROUTER_MODEL: 'anthropic/claude-3.5-sonnet', OPENROUTER_ALLOW_COST: 'true' }),
  );
  assert.equal(openrouterPaidApproved.length, 1);
});

test('resolveProvider ignora modelo com caracteres inválidos', () => {
  assert.equal(resolveProvider('openrouter', env({ OPENROUTER_MODEL: 'modelo com espaço' })), null);
  assert.equal(resolveProvider('openrouter', env({ OPENROUTER_MODEL: '../../etc/passwd' })), null);
  assert.equal(resolveProvider('inexistente', env()), null);
});

test('validateBody rejeita campos extras, provedor desconhecido e prompt grande', () => {
  assert.deepEqual(validateBody({ provider: 'openrouter', prompt: 'oi' }), { provider: 'openrouter', prompt: 'oi' });
  const invalid = [
    null,
    'texto',
    [],
    {},
    { provider: 'openrouter' },
    { provider: 'openrouter', prompt: '   ' },
    { provider: 'openrouter', prompt: 'ok', model: 'x' },
    { provider: 'openrouter', prompt: 'ok', key: 'sk' },
    { provider: 'desconhecido', prompt: 'ok' },
    { provider: 'openrouter', prompt: 'x'.repeat(LIMITS.prompt + 1) },
  ];
  for (const body of invalid) {
    assert.throws(() => validateBody(body), HttpError, JSON.stringify(body)?.slice(0, 60));
  }
});

test('generate: openrouter usa endpoint fixo, Bearer e devolve texto/uso', async () => {
  let captured;
  const fetcher = async (url, init) => {
    captured = { url, init };
    return fakeResponse({
      model: 'meta-llama/llama-3.3-70b-instruct:free',
      choices: [{ message: { content: 'resposta do modelo' } }],
      usage: { total_tokens: 42 },
    });
  };
  const result = await generate({ provider: 'openrouter', prompt: 'pergunta' }, env(), { fetcher });

  assert.equal(captured.url, PROVIDERS.openrouter.url);
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers.Authorization, 'Bearer or-key');
  assert.equal(captured.init.redirect, 'error');
  const body = JSON.parse(captured.init.body);
  assert.equal(body.model, PROVIDERS.openrouter.defaultModel);
  assert.deepEqual(body.messages, [{ role: 'user', content: 'pergunta' }]);
  assert.equal(result.text, 'resposta do modelo');
  assert.equal(result.provider, 'openrouter');
  assert.deepEqual(result.usage, { total_tokens: 42 });
  assert.ok(result.latencyMs >= 0);
  assert.match(result.requestId, /^[0-9a-f-]{36}$/);
});

test('generate: gemini monta URL do modelo e lê candidates', async () => {
  let captured;
  const fetcher = async (url, init) => {
    captured = { url, init };
    return fakeResponse({ candidates: [{ content: { parts: [{ text: 'olá ' }, { text: 'mundo' }] } }] });
  };
  const result = await generate(
    { provider: 'gemini', prompt: 'oi' },
    env({ GEMINI_API_KEY: 'gk', GEMINI_ALLOW_COST: 'true' }),
    { fetcher },
  );
  assert.match(captured.url, /models\/gemini-2\.5-flash:generateContent$/);
  assert.equal(captured.init.headers['x-goog-api-key'], 'gk');
  assert.equal(result.text, 'olá mundo');
});

test('generate: anthropic envia versão e lê content', async () => {
  let captured;
  const fetcher = async (url, init) => {
    captured = { url, init };
    return fakeResponse({ content: [{ text: 'claude diz' }], model: 'claude-3-5-haiku-latest' });
  };
  const result = await generate(
    { provider: 'anthropic', prompt: 'oi' },
    env({ ANTHROPIC_API_KEY: 'ak', ANTHROPIC_ALLOW_COST: 'true' }),
    { fetcher },
  );
  assert.equal(captured.init.headers['x-api-key'], 'ak');
  assert.equal(captured.init.headers['anthropic-version'], '2023-06-01');
  assert.equal(result.text, 'claude diz');
});

test('generate: ollama lê message.content', async () => {
  const fetcher = async () =>
    fakeResponse({ message: { content: 'ollama ok' }, model: 'llama3.2' });
  const result = await generate(
    { provider: 'ollama', prompt: 'oi' },
    env({ OLLAMA_API_KEY: 'ok', OLLAMA_MODEL: 'llama3.2', OLLAMA_ALLOW_COST: 'true' }),
    { fetcher },
  );
  assert.equal(result.text, 'ollama ok');
});

test('generate mapeia 429, 5xx, conteúdo bloqueado e resposta vazia', async () => {
  await assert.rejects(
    generate({ provider: 'openrouter', prompt: 'x' }, env(), { fetcher: async () => fakeResponse({}, { status: 429 }) }),
    (error) => error instanceof HttpError && error.status === 429,
  );
  await assert.rejects(
    generate({ provider: 'openrouter', prompt: 'x' }, env(), { fetcher: async () => fakeResponse({}, { status: 500 }) }),
    (error) => error instanceof HttpError && error.status === 502,
  );
  await assert.rejects(
    generate(
      { provider: 'gemini', prompt: 'x' },
      env({ GEMINI_API_KEY: 'g', GEMINI_ALLOW_COST: 'true' }),
      { fetcher: async () => fakeResponse({ promptFeedback: { blockReason: 'SAFETY' } }) },
    ),
    (error) => error instanceof HttpError && error.status === 422,
  );
  await assert.rejects(
    generate({ provider: 'openrouter', prompt: 'x' }, env(), {
      fetcher: async () => fakeResponse({ choices: [{ message: { content: '   ' } }] }),
    }),
    (error) => error instanceof HttpError && error.status === 502,
  );
});

test('generate trata timeout e falha de rede', async () => {
  const abortError = Object.assign(new Error('aborted'), { name: 'AbortError' });
  await assert.rejects(
    generate({ provider: 'openrouter', prompt: 'x' }, env(), { fetcher: async () => Promise.reject(abortError) }),
    (error) => error instanceof HttpError && error.status === 504,
  );
  await assert.rejects(
    generate({ provider: 'openrouter', prompt: 'x' }, env(), { fetcher: async () => Promise.reject(new TypeError('rede')) }),
    (error) => error instanceof HttpError && error.status === 502,
  );
});

test('generate trunca resposta longa em vez de falhar', async () => {
  const long = 'a'.repeat(LIMITS.response + 500);
  const result = await generate({ provider: 'openrouter', prompt: 'x' }, env(), {
    fetcher: async () => fakeResponse({ choices: [{ message: { content: long } }] }),
  });
  assert.equal(result.truncated, true);
  assert.match(result.text, /resposta truncada/);
  assert.ok(result.text.length < long.length);
});

test('generate não vaza a chave em mensagens de erro', async () => {
  try {
    await generate({ provider: 'openrouter', prompt: 'x' }, env({ OPENROUTER_API_KEY: 'segredo-super-secreto' }), {
      fetcher: async () => fakeResponse({}, { status: 500 }),
    });
    assert.fail('deveria lançar');
  } catch (error) {
    assert.ok(!error.message.includes('segredo-super-secreto'));
  }
});

test('checkRateLimit corta após o limite e libera na janela seguinte', () => {
  resetRateLimit();
  const options = { now: 1_000_000, max: 2, windowMs: 1000 };
  assert.equal(checkRateLimit('a', options), true);
  assert.equal(checkRateLimit('a', options), true);
  assert.equal(checkRateLimit('a', options), false);
  assert.equal(checkRateLimit('b', options), true);
  assert.equal(checkRateLimit('a', { ...options, now: 1_001_100 }), true);
  resetRateLimit();
});
