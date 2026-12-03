import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KEY_ITERATIONS,
  VAULT_VERSION,
  encryptSecret,
  decryptSecret,
  createVault,
  openVault,
  parseVault,
  saveVault,
  loadVault,
  deleteVault,
  createSession,
} from '../src/plus/core/keys.js';

const PASSWORD = 'senha-local-forte';

function memoryAdapter() {
  const data = new Map();
  return {
    async get(key) {
      return data.get(key) ?? null;
    },
    async set(key, value) {
      data.set(key, value);
    },
    async remove(key) {
      data.delete(key);
    },
    raw(key) {
      return data.get(key);
    },
  };
}

test('cifra e decifra um segredo com AES-GCM', async () => {
  const payload = await encryptSecret(PASSWORD, 'sk-teste-123');
  assert.equal(payload.version, VAULT_VERSION);
  assert.ok(payload.iterations >= KEY_ITERATIONS);
  assert.ok(!JSON.stringify(payload).includes('sk-teste-123'), 'texto claro não pode aparecer');
  assert.equal(await decryptSecret(PASSWORD, payload), 'sk-teste-123');
});

test('senha errada falha fechado', async () => {
  const payload = await encryptSecret(PASSWORD, 'segredo');
  await assert.rejects(() => decryptSecret('outra-senha-longa', payload), /Senha incorreta/);
});

test('payload adulterado ou versão errada é rejeitado', async () => {
  const payload = await encryptSecret(PASSWORD, 'segredo');
  await assert.rejects(() => decryptSecret(PASSWORD, { ...payload, ciphertext: 'AAAA' }), /Senha incorreta/);
  await assert.rejects(() => decryptSecret(PASSWORD, { ...payload, version: 99 }), /inválido/);
  await assert.rejects(() => encryptSecret('curta', 'x'), /8 caracteres/);
  await assert.rejects(() => encryptSecret(PASSWORD, 'x', { iterations: 1000 }), /310000/);
});

test('cofre persiste cifrado e abre em memória', async () => {
  const adapter = memoryAdapter();
  await saveVault(adapter, PASSWORD, { openrouter: 'sk-or-1', ollama: 'local' });
  const stored = adapter.raw('dz23KeyVault');
  assert.ok(!JSON.stringify(stored).includes('sk-or-1'));
  const opened = await loadVault(adapter, PASSWORD);
  assert.equal(opened.openrouter, 'sk-or-1');
  assert.equal(opened.ollama, 'local');
  await assert.rejects(() => loadVault(adapter, 'senha-errada-123'), /Senha incorreta/);
});

test('parseVault rejeita lixo e deleteVault limpa', async () => {
  assert.equal(parseVault(null), null);
  assert.equal(parseVault({ version: 99, entries: {} }), null);
  const adapter = memoryAdapter();
  await saveVault(adapter, PASSWORD, { x: 'y' });
  await deleteVault(adapter);
  assert.equal(adapter.raw('dz23KeyVault'), undefined);
});

test('sessão só expõe chaves depois do unlock e some no lock', async () => {
  const session = createSession();
  assert.equal(session.unlocked(), false);
  assert.equal(session.get('openrouter'), null);
  session.unlock({ openrouter: 'sk-1' });
  assert.equal(session.unlocked(), true);
  assert.equal(session.get('openrouter'), 'sk-1');
  assert.deepEqual(session.providers(), ['openrouter']);
  session.lock();
  assert.equal(session.get('openrouter'), null);
});
