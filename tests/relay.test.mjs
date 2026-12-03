import test from 'node:test';
import assert from 'node:assert/strict';

import { createRelay, decodeFrame } from '../relay/server.js';

function connect(url) {
  const socket = new WebSocket(url);
  const inbox = [];
  const waiters = [];

  socket.addEventListener('message', (event) => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      data = event.data;
    }
    const waiter = waiters.shift();
    if (waiter) waiter(data);
    else inbox.push(data);
  });

  const opened = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('ws error')), { once: true });
  });

  return {
    socket,
    opened,
    send: (value) => socket.send(JSON.stringify(value)),
    next(timeoutMs = 3000) {
      if (inbox.length) return Promise.resolve(inbox.shift());
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout esperando frame')), timeoutMs);
        waiters.push((value) => {
          clearTimeout(timer);
          resolve(value);
        });
      });
    },
    close: () => socket.close()
  };
}

test('decodeFrame le frame mascarado do cliente', () => {
  const payload = Buffer.from('{"a":1}', 'utf8');
  const mask = Buffer.from([1, 2, 3, 4]);
  const masked = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i += 1) masked[i] = payload[i] ^ mask[i % 4];
  const frame = Buffer.concat([Buffer.from([0x81, 0x80 | payload.length]), mask, masked]);
  const decoded = decodeFrame(frame);
  assert.equal(decoded.opcode, 1);
  assert.equal(decoded.payload.toString('utf8'), '{"a":1}');
  assert.equal(decoded.consumed, frame.length);
  assert.equal(decodeFrame(Buffer.from([0x81])), null);
});

test('relay: ticket, pareamento e roteamento cifrado', async () => {
  const relay = createRelay();
  const port = await relay.listen(0);
  const base = `http://127.0.0.1:${port}`;
  try {
    const health = await fetch(`${base}/healthz`).then((response) => response.json());
    assert.equal(health.ok, true);

    const ticket = await fetch(`${base}/pairing-tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: 'desk_1', deviceName: 'Notebook', publicKey: { x: '1' }, fingerprint: 'fp_desk' })
    }).then((response) => response.json());
    assert.match(ticket.ticketId, /^t_/);
    assert.ok(ticket.expiresAt > Date.now());

    const desktop = connect(`ws://127.0.0.1:${port}/ws`);
    await desktop.opened;
    desktop.send({ type: 'hello', role: 'desktop', deviceId: 'desk_1' });
    assert.equal((await desktop.next()).type, 'hello-ok');

    const phone = connect(`ws://127.0.0.1:${port}/ws`);
    await phone.opened;
    phone.send({ type: 'hello', role: 'phone', deviceId: 'phone_1' });
    assert.equal((await phone.next()).type, 'hello-ok');

    phone.send({
      type: 'pair-request',
      ticketId: ticket.ticketId,
      phoneDeviceId: 'phone_1',
      phoneName: 'Celular',
      phonePublicKey: { x: '2' },
      phoneFingerprint: 'fp_phone'
    });
    const pending = await phone.next();
    assert.equal(pending.type, 'pair-pending');
    assert.match(pending.pairId, /^p_/);

    const request = await desktop.next();
    assert.equal(request.type, 'pair-request');
    assert.equal(request.pairId, pending.pairId);
    assert.equal(request.phoneFingerprint, 'fp_phone');

    desktop.send({ type: 'pair-approve', pairId: request.pairId, ciphertext: 'c1', iv: 'iv1' });
    const approved = await phone.next();
    assert.equal(approved.type, 'pair-approve');
    assert.equal(approved.ciphertext, 'c1');

    phone.send({ type: 'search-start', pairId: request.pairId, requestId: 'req_1', ciphertext: 'c2', iv: 'iv2' });
    const start = await desktop.next();
    assert.equal(start.type, 'search-start');
    assert.equal(start.requestId, 'req_1');

    desktop.send({ type: 'search-complete', pairId: request.pairId, requestId: 'req_1', ciphertext: 'c3', iv: 'iv3' });
    const done = await phone.next();
    assert.equal(done.type, 'search-complete');
    assert.equal(done.ciphertext, 'c3');

    desktop.close();
    phone.close();
  } finally {
    await relay.close();
  }
});

test('relay recusa ticket inexistente e pareamento sem peer', async () => {
  const relay = createRelay();
  const port = await relay.listen(0);
  const base = `http://127.0.0.1:${port}`;
  try {
    const phone = connect(`ws://127.0.0.1:${port}/ws`);
    await phone.opened;
    phone.send({ type: 'hello', role: 'phone', deviceId: 'phone_x' });
    await phone.next();

    phone.send({ type: 'pair-request', ticketId: 't_nao_existe', phoneDeviceId: 'phone_x' });
    const error = await phone.next();
    assert.equal(error.type, 'error');
    assert.equal(error.code, 'unknown_ticket');

    const ticket = await fetch(`${base}/pairing-tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: 'desk_offline', publicKey: { x: '3' } })
    }).then((response) => response.json());

    phone.send({ type: 'pair-request', ticketId: ticket.ticketId, phoneDeviceId: 'phone_x' });
    const offline = await phone.next();
    assert.equal(offline.type, 'error');
    assert.equal(offline.code, 'desktop_offline');
    phone.close();
  } finally {
    await relay.close();
  }
});
