import test from 'node:test';
import assert from 'node:assert/strict';
import { callProvider, createBudgetedCaller, API_PROVIDERS } from '../src/plus/core/api-local.js';
import { createBudget, registerModel, snapshot, COST_CLASS } from '../src/plus/core/budget.js';

const NOW = 1_800_000_000_000;

function jsonResponse(body, { status = 200 } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
    async text() {
      return JSON.stringify(body);
    },
  };
}

test('Ollama: endpoint local, sem Authorization e extração message.content', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return jsonResponse({ message: { content: 'resposta local' } });
  };
  const result = await callProvider({ providerId: 'ollama', prompt: 'oi', fetchImpl });
  assert.equal(result.text, 'resposta local');
  assert.equal(captured.url, 'http://localhost:11434/api/chat');
  assert.equal(captured.init.headers.authorization, undefined);
  const body = JSON.parse(captured.init.body);
  assert.equal(body.stream, false);
  assert.deepEqual(body.messages, [{ role: 'user', content: 'oi' }]);
});

test('OpenRouter: Bearer, endpoint e choices[0].message.content', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return jsonResponse({ choices: [{ message: { content: 'resposta remota' } }] });
  };
  const result = await callProvider({ providerId: 'openrouter', prompt: 'oi', key: 'sk-or-teste', fetchImpl });
  assert.equal(result.text, 'resposta remota');
  assert.equal(captured.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(captured.init.headers.authorization, 'Bearer sk-or-teste');
  assert.ok(!captured.url.includes('sk-or-teste'), 'chave nunca vai na URL');
});

test('Anthropic usa x-api-key e content[].text', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return jsonResponse({ content: [{ text: 'claude' }] });
  };
  const result = await callProvider({ providerId: 'anthropic', prompt: 'oi', key: 'sk-ant', fetchImpl });
  assert.equal(result.text, 'claude');
  assert.equal(captured.init.headers['x-api-key'], 'sk-ant');
  assert.equal(captured.init.headers['anthropic-version'], '2023-06-01');
});

test('Gemini usa x-goog-api-key, modelo no caminho e candidates[].content.parts[]', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return jsonResponse({ candidates: [{ content: { parts: [{ text: 'gemini ok' }] } }] });
  };
  const result = await callProvider({ providerId: 'gemini', prompt: 'oi', key: 'g-key', model: 'gemini-2.0-flash', fetchImpl });
  assert.equal(result.text, 'gemini ok');
  assert.equal(captured.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent');
  assert.equal(captured.init.headers['x-goog-api-key'], 'g-key');
  assert.ok(!captured.url.includes('g-key'), 'chave nunca vai na URL');
  assert.deepEqual(JSON.parse(captured.init.body), { contents: [{ parts: [{ text: 'oi' }] }] });
});

test('erros: chave ausente, HTTP, vazio e timeout', async () => {
  await assert.rejects(() => callProvider({ providerId: 'openrouter', prompt: 'x' }), /Chave ausente/);
  await assert.rejects(
    () => callProvider({ providerId: 'openrouter', prompt: 'x', key: 'k', fetchImpl: async () => jsonResponse({ error: 'no' }, { status: 401 }) }),
    /HTTP 401/,
  );
  await assert.rejects(
    () => callProvider({ providerId: 'ollama', prompt: 'x', fetchImpl: async () => jsonResponse({ message: { content: '  ' } }) }),
    /Resposta vazia/,
  );
  const aborting = () => {
    const error = new Error('aborted');
    error.name = 'AbortError';
    throw error;
  };
  await assert.rejects(() => callProvider({ providerId: 'ollama', prompt: 'x', fetchImpl: aborting }), /Tempo esgotado/);
  await assert.rejects(() => callProvider({ providerId: 'desconhecido', prompt: 'x' }), /desconhecido/);
});

test('orçamento é reservado antes e commitado depois', async () => {
  let budget = createBudget({ limitUsd: 10, now: NOW });
  budget = registerModel(budget, { id: 'm1', class: COST_CLASS.FREE, source: 'docs', verifiedAt: NOW }, NOW);
  const caller = createBudgetedCaller({
    providerId: 'ollama',
    modelId: 'm1',
    budget,
    estimateUsd: 2,
    fetchImpl: async () => jsonResponse({ message: { content: 'ok' } }),
  });
  const result = await caller.call('oi');
  assert.equal(result.text, 'ok');
  assert.equal(snapshot(caller.budget).reservedUsd, 0);
  assert.equal(snapshot(caller.budget).spentUsd, 0);
});

test('retry no caller orçado re-reserva por tentativa e libera falhas', async () => {
  let budget = createBudget({ limitUsd: 10, now: NOW });
  budget = registerModel(budget, { id: 'm1', class: COST_CLASS.FREE, source: 'docs', verifiedAt: NOW }, NOW);
  let calls = 0;
  const caller = createBudgetedCaller({
    providerId: 'ollama',
    modelId: 'm1',
    budget,
    estimateUsd: 6,
    retry: { attempts: 2, sleep: async () => undefined },
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        const error = new Error('rede');
        error.code = 'network';
        throw error;
      }
      return jsonResponse({ message: { content: 'ok' } });
    },
  });
  const result = await caller.call('oi');
  assert.equal(result.text, 'ok');
  assert.equal(calls, 2);
  assert.equal(snapshot(caller.budget).reservedUsd, 0);
  assert.equal(snapshot(caller.budget).availableUsd, 10);
});

test('circuito aberto bloqueia sem chamar o provedor', async () => {
  const { createCircuitBreaker } = await import('../src/plus/core/resilience.js');
  let budget = createBudget({ limitUsd: 10, now: NOW });
  budget = registerModel(budget, { id: 'm1', class: COST_CLASS.FREE, source: 'docs', verifiedAt: NOW }, NOW);
  const breaker = createCircuitBreaker({ threshold: 1, cooldownMs: 60_000 });
  let calls = 0;
  const caller = createBudgetedCaller({
    providerId: 'ollama',
    modelId: 'm1',
    budget,
    breaker,
    retry: { attempts: 1 },
    fetchImpl: async () => {
      calls += 1;
      const error = new Error('rede');
      error.code = 'network';
      throw error;
    },
  });
  await assert.rejects(() => caller.call('oi'), /rede/);
  await assert.rejects(() => caller.call('oi'), /Circuito aberto/);
  assert.equal(calls, 1);
});

test('falha na chamada libera a reserva e modelo UNKNOWN bloqueia', async () => {
  let budget = createBudget({ limitUsd: 10, now: NOW });
  budget = registerModel(budget, { id: 'm1', class: COST_CLASS.FREE, source: 'docs', verifiedAt: NOW }, NOW);
  const caller = createBudgetedCaller({
    providerId: 'ollama',
    modelId: 'm1',
    budget,
    estimateUsd: 3,
    fetchImpl: async () => jsonResponse({ error: 'x' }, { status: 500 }),
  });
  await assert.rejects(() => caller.call('oi'), /HTTP 500/);
  assert.equal(snapshot(caller.budget).reservedUsd, 0);

  let unknown = createBudget({ limitUsd: 10, now: NOW });
  unknown = registerModel(unknown, { id: 'u', class: COST_CLASS.UNKNOWN }, NOW);
  const blocked = createBudgetedCaller({ providerId: 'ollama', modelId: 'u', budget: unknown, fetchImpl: async () => jsonResponse({}) });
  await assert.rejects(() => blocked.call('oi'), /UNKNOWN/);
  assert.equal(API_PROVIDERS.ollama.kind, 'ollama');
});
