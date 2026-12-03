import test from 'node:test';
import assert from 'node:assert/strict';

import { createDeviceIdentity, decryptJson, deriveSharedKey, encryptJson, fingerprintOf, frameAad } from '../src/core/remote-crypto.js';

test('identidade tem chaves e fingerprint estavel', async () => {
  const identity = await createDeviceIdentity();
  assert.equal(identity.publicKeyJwk.crv, 'P-256');
  assert.ok(identity.privateKeyJwk.d);
  assert.equal(identity.fingerprint.length, 32);
  assert.equal(await fingerprintOf(identity.publicKeyJwk), identity.fingerprint);

  const outra = await createDeviceIdentity();
  assert.notEqual(outra.fingerprint, identity.fingerprint);
});

test('ECDH deriva a mesma chave dos dois lados', async () => {
  const desktop = await createDeviceIdentity();
  const phone = await createDeviceIdentity();
  const keyDesktop = await deriveSharedKey(desktop.privateKeyJwk, phone.publicKeyJwk);
  const keyPhone = await deriveSharedKey(phone.privateKeyJwk, desktop.publicKeyJwk);
  assert.equal(keyDesktop.algorithm.name, 'AES-GCM');

  const aad = frameAad('search-start', 'pair_1', 'req_1');
  const envelope = await encryptJson(keyDesktop, { query: 'melhor banco' }, aad);
  const decrypted = await decryptJson(keyPhone, envelope, aad);
  assert.deepEqual(decrypted, { query: 'melhor banco' });
});

test('AAD errado ou ciphertext adulterado falha', async () => {
  const a = await createDeviceIdentity();
  const b = await createDeviceIdentity();
  const keyA = await deriveSharedKey(a.privateKeyJwk, b.publicKeyJwk);
  const keyB = await deriveSharedKey(b.privateKeyJwk, a.publicKeyJwk);

  const envelope = await encryptJson(keyA, { ok: true }, frameAad('pair-approve', 'pair_1'));
  await assert.rejects(() => decryptJson(keyB, envelope, frameAad('search-start', 'pair_1')));

  const tampered = { ...envelope, ciphertext: `${envelope.ciphertext.slice(0, -4)}AAAA` };
  await assert.rejects(() => decryptJson(keyB, tampered, frameAad('pair-approve', 'pair_1')));
});

test('envelope incompleto é recusado com mensagem clara', async () => {
  const a = await createDeviceIdentity();
  const b = await createDeviceIdentity();
  const key = await deriveSharedKey(a.privateKeyJwk, b.publicKeyJwk);
  await assert.rejects(() => decryptJson(key, { ciphertext: 'x' }, {}), /envelope incompleto/);
});

test('IV é aleatório por frame', async () => {
  const a = await createDeviceIdentity();
  const b = await createDeviceIdentity();
  const key = await deriveSharedKey(a.privateKeyJwk, b.publicKeyJwk);
  const first = await encryptJson(key, { n: 1 }, {});
  const second = await encryptJson(key, { n: 1 }, {});
  assert.notEqual(first.iv, second.iv);
  assert.notEqual(first.ciphertext, second.ciphertext);
});
