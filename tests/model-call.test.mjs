import test from 'node:test';
import assert from 'node:assert/strict';

import { callModel } from '../src/core/model-call.js';

const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });

test('chama o endpoint OpenAI-compat do Ollama e devolve o texto', async () => {
  let seen;
  const text = await callModel({
    protocol: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen3:8b',
    prompt: 'Oi',
    fetchImpl: async (url, init) => {
      seen = { url, body: JSON.parse(init.body), auth: init.headers.Authorization };
      return ok({ choices: [{ message: { content: 'Olá' } }] });
    }
  });
  assert.equal(text, 'Olá');
  assert.equal(seen.url, 'http://localhost:11434/v1/chat/completions');
  assert.equal(seen.body.stream, false);
  assert.equal(seen.auth, undefined, 'sem chave não manda Authorization');
});

test('erro HTTP vira mensagem legível sem vazar a chave', async () => {
  await assert.rejects(
    callModel({
      protocol: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'x',
      apiKey: 'sk-segredo',
      prompt: 'Oi',
      fetchImpl: async () => ({ ok: false, status: 401, text: async () => 'invalid key' })
    }),
    (error) => /Chave recusada/.test(error.message) && !error.message.includes('sk-segredo')
  );
});

test('timeout e parada pelo usuário rejeitam com motivo distinto', async () => {
  const hang = (url, init) =>
    new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  await assert.rejects(
    callModel({ protocol: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'm', prompt: 'P', timeoutMs: 5000, fetchImpl: hang }),
    /sem resposta de m em 5 s/
  );
  const controller = new AbortController();
  const pending = callModel({ protocol: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'm', prompt: 'P', signal: controller.signal, fetchImpl: hang });
  controller.abort();
  await assert.rejects(pending, /interrompido por você/);
});

test('resposta vazia é falha, nunca texto em branco', async () => {
  await assert.rejects(
    callModel({ protocol: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'm', prompt: 'P', fetchImpl: async () => ok({ choices: [{ message: { content: '  ' } }] }) }),
    /resposta vazia/
  );
});

import { redactSecrets, describeError } from '../src/core/analyze.js';

test('chave ecoada pelo provedor nunca chega ao log', () => {
  const echoed = 'invalid key sk-proj-ABCDEFGHIJ123 Authorization: Bearer abcdefghijklmnopqrstuv AIzaSyA1234567890123456789012';
  const clean = redactSecrets(echoed);
  assert.doesNotMatch(clean, /ABCDEFGHIJ123|abcdefghijklmnopqrstuv|A1234567890123456789012/);
  assert.match(clean, /Bearer \[oculto\]/);
  assert.doesNotMatch(describeError(401, echoed), /abcdefghijklmnopqrstuv/);
});

import { isKeySafeUrl } from '../src/core/model-call.js';

test('com chave, http para host remoto é recusado antes de qualquer envio', async () => {
  let called = false;
  await assert.rejects(
    callModel({ protocol: 'openai', baseUrl: 'http://remote.example/v1', model: 'm', apiKey: 'sk-segredo-123456', prompt: 'P', fetchImpl: async () => { called = true; } }),
    /texto puro/
  );
  assert.equal(called, false);
  assert.equal(isKeySafeUrl('http://localhost:11434/v1'), true);
  assert.equal(isKeySafeUrl('https://api.openai.com/v1'), true);
});

test('resposta que ecoa a chave não leva a chave adiante', async () => {
  const text = await callModel({
    protocol: 'openai', baseUrl: 'https://api.exemplo.com/v1', model: 'm', apiKey: 'zz-chave-unica-998877', prompt: 'P',
    fetchImpl: async () => ok({ choices: [{ message: { content: 'Sua chave é zz-chave-unica-998877.' } }] })
  });
  assert.equal(text, 'Sua chave é [oculto].');
});

test('erro do provedor com a chave exata (qualquer formato) é ocultado', async () => {
  await assert.rejects(
    callModel({ protocol: 'openai', baseUrl: 'https://api.exemplo.com/v1', model: 'm', apiKey: 'chave-propria-sem-prefixo-42', prompt: 'P',
      fetchImpl: async () => ({ ok: false, status: 401, text: async () => 'invalid key chave-propria-sem-prefixo-42' }) }),
    (error) => !error.message.includes('chave-propria-sem-prefixo-42') && /\[oculto\]/.test(error.message)
  );
});
