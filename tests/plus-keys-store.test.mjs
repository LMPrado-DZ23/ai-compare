import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeyStore, memoryAdapter, chromeAdapter } from '../src/plus/core/keys-store.js';

const PASSWORD = 'senha-local-forte-123';

test('salva, tranca, destranca e lê sem expor o cofre cru', async () => {
  const store = createKeyStore({ adapter: memoryAdapter(), password: PASSWORD });
  assert.equal(store.unlocked, false);
  const keys = await store.save({ openrouter: 'sk-or-1', groq: 'gsk-2' });
  assert.deepEqual(keys.sort(), ['groq', 'openrouter']);
  assert.equal(store.unlocked, true);
  assert.equal(store.get('groq'), 'gsk-2');
  assert.equal(store.has('openrouter'), true);
  assert.deepEqual(store.list().sort(), ['groq', 'openrouter']);
  store.lock();
  assert.equal(store.unlocked, false);
  assert.equal(store.get('groq'), null);
});

test('unlock recarrega do storage cifrado e senha errada falha', async () => {
  const adapter = memoryAdapter();
  const first = createKeyStore({ adapter, password: PASSWORD });
  await first.save({ deepseek: 'sk-d' });

  const reopened = createKeyStore({ adapter, password: PASSWORD });
  assert.equal(reopened.unlocked, false);
  assert.deepEqual(await reopened.unlock(), ['deepseek']);
  assert.equal(reopened.get('deepseek'), 'sk-d');

  const wrong = createKeyStore({ adapter, password: 'senha-errada-000' });
  await assert.rejects(() => wrong.unlock());
  assert.equal(wrong.unlocked, false);
});

test('wipe apaga o cofre e zera a sessão', async () => {
  const adapter = memoryAdapter();
  const store = createKeyStore({ adapter, password: PASSWORD });
  await store.save({ openai: 'sk-1' });
  await store.wipe();
  assert.equal(store.unlocked, false);
  assert.deepEqual(store.list(), []);
  await assert.rejects(() => createKeyStore({ adapter, password: PASSWORD }).unlock(), /Nenhum cofre/);
});

test('chromeAdapter fala com chrome.storage.local', async () => {
  const backing = new Map();
  const area = {
    async get(key) {
      return backing.has(key) ? { [key]: backing.get(key) } : {};
    },
    async set(object) {
      for (const [key, value] of Object.entries(object)) backing.set(key, value);
    },
    async remove(key) {
      backing.delete(key);
    },
  };
  const chromeApi = { storage: { local: area } };
  const store = createKeyStore({ adapter: chromeAdapter(chromeApi), password: PASSWORD });
  await store.save({ gemini: 'g-key' });
  const reopened = createKeyStore({ adapter: chromeAdapter(chromeApi), password: PASSWORD });
  assert.deepEqual(await reopened.unlock(), ['gemini']);
  assert.equal(reopened.get('gemini'), 'g-key');
  await reopened.wipe();
  await assert.rejects(() => createKeyStore({ adapter: chromeAdapter(chromeApi), password: PASSWORD }).unlock(), /Nenhum cofre/);
});

test('chromeAdapter falha sem a API', () => {
  assert.throws(() => chromeAdapter(undefined), /chrome.storage.local/);
  assert.throws(() => chromeAdapter({ storage: {} }), /chrome.storage.local/);
});

test('hasVault distingue cofre existente de vazio sem decifrar', async () => {
  const store = createKeyStore({ adapter: memoryAdapter(), password: PASSWORD });
  assert.equal(await store.hasVault(), false);
  await store.save({ openrouter: 'sk-1' });
  assert.equal(await store.hasVault(), true);
  await store.wipe();
  assert.equal(await store.hasVault(), false);
});

test('add recusa sobrescrever cofre existente com senha errada (regressao)', async () => {
  const adapter = memoryAdapter();
  await createKeyStore({ adapter, password: PASSWORD }).save({ openrouter: 'sk-1' });
  const wrong = createKeyStore({ adapter, password: 'outra-senha-123' });
  await assert.rejects(() => wrong.add('openai', 'sk-2'), /trancado/);
  const ok = createKeyStore({ adapter, password: PASSWORD });
  assert.deepEqual(await ok.unlock(), ['openrouter']);
  assert.equal(ok.get('openrouter'), 'sk-1');
});

test('add cria cofre novo quando nao existe e valida chave vazia', async () => {
  const store = createKeyStore({ adapter: memoryAdapter(), password: PASSWORD });
  assert.deepEqual(await store.add('groq', 'gsk-1'), ['groq']);
  assert.equal(store.get('groq'), 'gsk-1');
  await assert.rejects(() => store.add('groq', '   '), /vazia/);
});

test('erro do storage falha fechado: add nao sobrescreve', async () => {
  const adapter = {
    async get() {
      throw new Error('io indisponivel');
    },
    async set() {},
    async remove() {},
  };
  const store = createKeyStore({ adapter, password: PASSWORD });
  await assert.rejects(() => store.add('openai', 'sk-x'), /io indisponivel/);
});

test('valida adapter e segredos', async () => {
  assert.throws(() => createKeyStore({}), /Storage inválido/);
  const store = createKeyStore({ adapter: memoryAdapter(), password: PASSWORD });
  await assert.rejects(() => store.save(null), /Segredos inválidos/);
});
