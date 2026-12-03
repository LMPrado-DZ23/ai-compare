/**
 * Relay do Remote Search — sem dependências.
 *
 * HTTP: GET /healthz, POST /pairing-tickets
 * WS:   /ws
 *
 * O relay é burro de propósito: ele encaminha frames JSON entre o desktop
 * (extensão) e o celular, sem ver o conteúdo (os payloads já vão cifrados com
 * ECDH + AES-GCM). O que ele guarda é só roteamento: ticket, pareamento e Quem
 * é Quem. Não é hospedável na Vercel (WebSocket de longa duração): sobe em
 * Render/Fly/VPS com `node relay/server.js`.
 */

import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 64 * 1024;
const TICKET_TTL_MS = 5 * 60_000;

/** @typedef {{socket: import('node:net').Socket, deviceId: string, role: string, alive: boolean}} Conn */

/**
 * @param {{port?: number, log?: (line: string) => void}} [options]
 */
export function createRelay(options = {}) {
  const log = options.log || (() => {});
  /** @type {Map<string, any>} */
  const tickets = new Map();
  /** @type {Map<string, Conn>} */
  const connections = new Map();
  /** @type {Map<string, any>} */
  const pairs = new Map();

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://relay');
    const origin = req.headers.origin || '';
    const cors = origin
      ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          Vary: 'Origin'
        }
      : {};

    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      res.end();
      return;
    }

    if (req.method === 'GET' && url.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors });
      res.end(JSON.stringify({ ok: true, service: 'arena-relay', connections: connections.size, pairs: pairs.size }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/pairing-tickets') {
      const body = await readJson(req);
      if (!body?.deviceId || !body?.publicKey) {
        res.writeHead(400, { 'Content-Type': 'application/json', ...cors });
        res.end(JSON.stringify({ error: { code: 'invalid_ticket', message: 'deviceId e publicKey obrigatórios' } }));
        return;
      }
      const ticketId = `t_${randomBytes(9).toString('base64url')}`;
      const ticket = {
        ticketId,
        desktopDeviceId: String(body.deviceId),
        desktopName: String(body.deviceName || 'Arena'),
        publicKey: body.publicKey,
        fingerprint: String(body.fingerprint || ''),
        createdAt: Date.now(),
        expiresAt: Date.now() + TICKET_TTL_MS,
        used: false
      };
      tickets.set(ticketId, ticket);
      res.writeHead(201, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors });
      res.end(JSON.stringify({ ticketId, expiresAt: ticket.expiresAt }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify({ error: { code: 'not_found', message: 'rota inexistente' } }));
  });

  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://relay');
    if (url.pathname !== '/ws' || req.headers.upgrade?.toLowerCase() !== 'websocket') {
      socket.destroy();
      return;
    }
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');
    socket.write(
      ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n')
    );

    const conn = { socket, deviceId: '', role: '', alive: true };
    let buffer = Buffer.alloc(0);

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const frame = decodeFrame(buffer);
        if (!frame) break;
        buffer = buffer.subarray(frame.consumed);
        if (frame.opcode === 0x8) {
          sendFrame(socket, 0x8, Buffer.alloc(0));
          socket.end();
          return;
        }
        if (frame.opcode === 0x9) {
          sendFrame(socket, 0xa, frame.payload);
          continue;
        }
        if (frame.opcode !== 0x1) continue;
        if (frame.payload.length > MAX_PAYLOAD) {
          socket.destroy();
          return;
        }
        let message;
        try {
          message = JSON.parse(frame.payload.toString('utf8'));
        } catch {
          sendJson(socket, { type: 'error', code: 'invalid_json', message: 'frame precisa ser JSON' });
          continue;
        }
        handleMessage(conn, message);
      }
    });

    socket.on('close', () => {
      conn.alive = false;
      if (conn.deviceId && connections.get(conn.deviceId) === conn) connections.delete(conn.deviceId);
    });
    socket.on('error', () => {
      conn.alive = false;
    });
  });

  /**
   * @param {Conn} conn
   * @param {any} message
   */
  function handleMessage(conn, message) {
    const type = String(message?.type || '');

    if (type === 'hello') {
      conn.deviceId = String(message.deviceId || '');
      conn.role = String(message.role || '');
      if (!conn.deviceId) {
        sendJson(conn.socket, { type: 'error', code: 'no_device', message: 'hello sem deviceId' });
        return;
      }
      connections.set(conn.deviceId, conn);
      sendJson(conn.socket, { type: 'hello-ok', deviceId: conn.deviceId });
      log(`hello ${conn.role} ${conn.deviceId.slice(0, 8)}`);
      return;
    }

    if (type === 'pair-request') {
      const ticket = tickets.get(String(message.ticketId || ''));
      if (!ticket) {
        sendJson(conn.socket, { type: 'error', code: 'unknown_ticket', message: 'ticket inexistente ou expirado' });
        return;
      }
      if (ticket.used) {
        sendJson(conn.socket, { type: 'error', code: 'ticket_used', message: 'ticket já usado' });
        return;
      }
      if (Date.now() > ticket.expiresAt) {
        tickets.delete(ticket.ticketId);
        sendJson(conn.socket, { type: 'error', code: 'ticket_expired', message: 'ticket expirado' });
        return;
      }

      const pairId = `p_${randomUUID()}`;
      ticket.used = true;
      pairs.set(pairId, {
        pairId,
        desktopDeviceId: ticket.desktopDeviceId,
        phoneDeviceId: String(message.phoneDeviceId || conn.deviceId),
        createdAt: Date.now()
      });

      const desktop = connections.get(ticket.desktopDeviceId);
      if (!desktop) {
        sendJson(conn.socket, { type: 'error', code: 'desktop_offline', message: 'desktop não está conectado' });
        return;
      }
      sendJson(desktop.socket, {
        type: 'pair-request',
        pairId,
        ticketId: ticket.ticketId,
        phoneDeviceId: String(message.phoneDeviceId || conn.deviceId),
        phoneName: String(message.phoneName || 'celular'),
        phonePublicKey: message.phonePublicKey,
        phoneFingerprint: String(message.phoneFingerprint || '')
      });
      sendJson(conn.socket, { type: 'pair-pending', pairId });
      return;
    }

    const pair = pairs.get(String(message.pairId || ''));
    if (!pair) {
      sendJson(conn.socket, { type: 'error', code: 'unknown_pair', message: 'pareamento inexistente' });
      return;
    }

    const isDesktop = conn.deviceId === pair.desktopDeviceId;
    const targetId = isDesktop ? pair.phoneDeviceId : pair.desktopDeviceId;
    const target = connections.get(targetId);
    if (!target) {
      sendJson(conn.socket, { type: 'error', code: 'peer_offline', message: 'o outro dispositivo está offline' });
      return;
    }

    if (!['pair-approve', 'pair-reject', 'search-start', 'search-progress', 'search-complete', 'search-error'].includes(type)) {
      sendJson(conn.socket, { type: 'error', code: 'unknown_type', message: `tipo não roteável: ${type}` });
      return;
    }

    sendJson(target.socket, { ...message, pairId: pair.pairId });
  }

  return {
    server,
    state: { tickets, connections, pairs },
    listen(port = 0) {
      return new Promise((resolve) => {
        server.listen(port, '127.0.0.1', () => resolve(server.address().port));
      });
    },
    close() {
      for (const conn of connections.values()) conn.socket.destroy();
      connections.clear();
      return new Promise((resolve) => server.close(() => resolve()));
    }
  };
}

function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_PAYLOAD) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

/** Envia um frame de servidor (sem máscara). */
function sendFrame(socket, opcode, payload) {
  const length = payload.length;
  let header;
  if (length < 126) {
    header = Buffer.from([0x80 | opcode, length]);
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  socket.write(Buffer.concat([header, payload]));
}

function sendJson(socket, value) {
  sendFrame(socket, 0x1, Buffer.from(JSON.stringify(value), 'utf8'));
}

/**
 * Decodifica um frame. Devolve null se ainda faltam bytes.
 * Suporta apenas frames mascarados do cliente (obrigatório no protocolo).
 * @param {Buffer} buffer
 */
export function decodeFrame(buffer) {
  if (buffer.length < 2) return null;
  const first = buffer[0];
  const second = buffer[1];
  const opcode = first & 0x0f;
  const masked = (second & 0x80) !== 0;
  let length = second & 0x7f;
  let offset = 2;

  if (length === 126) {
    if (buffer.length < 4) return null;
    length = buffer.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (buffer.length < 10) return null;
    length = Number(buffer.readBigUInt64BE(2));
    offset = 10;
  }

  if (!masked) return { opcode, payload: Buffer.alloc(0), consumed: offset, unmasked: true };

  if (buffer.length < offset + 4) return null;
  const mask = buffer.subarray(offset, offset + 4);
  offset += 4;
  if (buffer.length < offset + length) return null;

  const payload = Buffer.alloc(length);
  for (let i = 0; i < length; i += 1) payload[i] = buffer[offset + i] ^ mask[i % 4];
  return { opcode, payload, consumed: offset + length };
}

// Execução direta: `node relay/server.js`
if (process.argv[1] && process.argv[1].endsWith('relay/server.js')) {
  const relay = createRelay({ log: (line) => console.log(`[relay] ${line}`) });
  const port = Number(process.env.RELAY_PORT) || 8788;
  relay.listen(port).then(() => {
    console.log(`arena relay em ws://127.0.0.1:${port}/ws (health: /healthz)`);
  });
}
