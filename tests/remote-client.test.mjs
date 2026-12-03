import test from 'node:test';
import assert from 'node:assert/strict';

import { createRelay } from '../relay/server.js';
import { createDeviceIdentity, decryptJson, deriveSharedKey, encryptJson, frameAad } from '../src/core/remote-crypto.js';
import { createRemoteClient, memoryStorageAdapter } from '../src/core/remote.js';

function waitForEvent(client, predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout esperando evento')), timeoutMs);
    const off = client.onEvent((event) => {
      if (!predicate(event)) return;
      clearTimeout(timer);
      off();
      resolve(event);
    });
  });
}

function phoneSocket(url) {
  const socket = new WebSocket(url);
  const inbox = [];
  const waiters = [];
  socket.addEventListener('message', (event) => {
    const data = JSON.parse(event.data);
    const waiter = waiters.shift();
    if (waiter) waiter(data);
    else inbox.push(data);
  });
  const opened = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('ws error')), { once: true });
  });
  return {
    opened,
    send: (value) => socket.send(JSON.stringify(value)),
    next(timeoutMs = 4000) {
      if (inbox.length) return Promise.resolve(inbox.shift());
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout no celular')), timeoutMs);
        waiters.push((value) => {
          clearTimeout(timer);
          resolve(value);
        });
      });
    },
    close: () => socket.close()
  };
}

test('fluxo completo: ticket, pareamento aprovado, busca cifrada e resposta', async () => {
  const relay = createRelay();
  const port = await relay.listen(0);
  const baseUrl = `http://127.0.0.1:${port}`;

  const desktop = createRemoteClient({ storage: memoryStorageAdapter(), baseUrl });
  let phone = null;
  try {
    await desktop.init();
    const ticket = await desktop.ticket();
    assert.match(ticket.ticketId, /^t_/);

    await desktop.connect();

    const phoneIdentity = await createDeviceIdentity();
    phone = phoneSocket(`ws://127.0.0.1:${port}/ws`);
    await phone.opened;
    phone.send({ type: 'hello', role: 'phone', deviceId: 'phone_test' });
    await phone.next();

    const approveEvent = waitForEvent(desktop, (event) => event.type === 'pair-request');
    phone.send({
      type: 'pair-request',
      ticketId: ticket.ticketId,
      phoneDeviceId: 'phone_test',
      phoneName: 'Celular de teste',
      phonePublicKey: phoneIdentity.publicKeyJwk,
      phoneFingerprint: phoneIdentity.fingerprint
    });

    const pendente = await phone.next();
    assert.equal(pendente.type, 'pair-pending');

    const pending = await approveEvent;
    const pair = await desktop.approve(pending.request);
    assert.equal(pair.pairId, pending.request.pairId);

    const approval = await phone.next();
    assert.equal(approval.type, 'pair-approve');

    const phoneKey = await deriveSharedKey(phoneIdentity.privateKeyJwk, desktop.identity.publicKeyJwk);
    const approvalPayload = await decryptJson(
      phoneKey,
      { ciphertext: approval.ciphertext, iv: approval.iv },
      frameAad('pair-approve', pair.pairId)
    );
    assert.equal(approvalPayload.pairId, pair.pairId);
    assert.equal(approvalPayload.phoneDeviceId, 'phone_test');

    const searchEvent = waitForEvent(desktop, (event) => event.type === 'search');
    const request = await encryptJson(
      phoneKey,
      { query: 'melhor banco digital', providers: ['chatgpt', 'gemini'] },
      frameAad('search-start', pair.pairId, 'req_42')
    );
    phone.send({ type: 'search-start', pairId: pair.pairId, requestId: 'req_42', ciphertext: request.ciphertext, iv: request.iv });

    const received = await searchEvent;
    assert.equal(received.requestId, 'req_42');
    assert.deepEqual(received.payload, { query: 'melhor banco digital', providers: ['chatgpt', 'gemini'] });

    await desktop.respond(pair.pairId, 'search-complete', 'req_42', {
      completed: true,
      answer: 'resposta consolidada'
    });

    const completion = await phone.next();
    assert.equal(completion.type, 'search-complete');
    const completionPayload = await decryptJson(
      phoneKey,
      { ciphertext: completion.ciphertext, iv: completion.iv },
      frameAad('search-complete', pair.pairId, 'req_42')
    );
    assert.equal(completionPayload.answer, 'resposta consolidada');
  } finally {
    desktop.close();
    phone?.close();
    await relay.close();
  }
});

test('revoke limpa o pareamento', async () => {
  const relay = createRelay();
  const port = await relay.listen(0);
  const storage = memoryStorageAdapter();
  const desktop = createRemoteClient({ storage, baseUrl: `http://127.0.0.1:${port}` });
  await desktop.init();
  await desktop.ticket();
  await desktop.connect();
  await desktop.revoke();
  assert.equal(desktop.pair, null);
  assert.equal(await storage.get('remotePair'), null);
  desktop.close();
  await relay.close();
});
