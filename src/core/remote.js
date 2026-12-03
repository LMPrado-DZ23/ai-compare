/**
 * Cliente do Remote Search no desktop (extensão).
 *
 * Responsabilidade: identidade do dispositivo, ticket de pareamento, socket com
 * o relay, aprovação do celular e cifra/decifra dos frames. A execução da busca
 * fica fora daqui (quem chama assina o evento 'search').
 *
 * Sem chrome API direta: recebe `storage`, `WebSocketImpl` e `fetchImpl`, o que
 * permite testar o fluxo completo contra o relay de verdade no Node.
 */

import { createDeviceIdentity, decryptJson, deriveSharedKey, encryptJson, frameAad, fingerprintOf } from './remote-crypto.js';

const K_IDENTITY = 'remoteIdentity';
const K_PAIR = 'remotePair';
const K_PENDING = 'remotePending';

/** @param {number} ms */
function withTimeout(promise, ms, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))
  ]);
}

function toWsUrl(baseUrl) {
  const url = new URL(baseUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/ws';
  url.search = '';
  return url.toString();
}

/**
 * @param {{storage: {get: (k:string)=>Promise<any>, set: (k:string,v:any)=>Promise<any>, remove: (k:string)=>Promise<any>}, baseUrl: string, WebSocketImpl?: any, fetchImpl?: typeof fetch}} options
 */
export function createRemoteClient(options) {
  const storage = options.storage;
  const baseUrl = String(options.baseUrl || '').replace(/\/+$/, '');
  const WebSocketImpl = options.WebSocketImpl || globalThis.WebSocket;
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  let identity = null;
  let pair = null;
  let pending = null;
  let socket = null;
  let sharedKey = null;
  const listeners = new Set();

  function emit(event) {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch {
        /* listener quebrado não derruba o cliente */
      }
    }
  }

  async function loadIdentity() {
    if (identity) return identity;
    const stored = await storage.get(K_IDENTITY);
    if (stored?.privateKeyJwk && stored?.publicKeyJwk) {
      identity = stored;
      return identity;
    }
    identity = await createDeviceIdentity();
    await storage.set(K_IDENTITY, identity);
    return identity;
  }

  async function loadPair() {
    if (pair) return pair;
    pair = (await storage.get(K_PAIR)) || null;
    return pair;
  }

  async function savePair(value) {
    pair = value;
    sharedKey = null;
    if (value) await storage.set(K_PAIR, value);
    else await storage.remove(K_PAIR);
  }

  async function shared() {
    if (sharedKey) return sharedKey;
    if (!pair?.phonePublicKey) throw new Error('sem pareamento ativo');
    const me = await loadIdentity();
    sharedKey = await deriveSharedKey(me.privateKeyJwk, pair.phonePublicKey);
    return sharedKey;
  }

  function send(frame) {
    if (!socket || socket.readyState !== 1) throw new Error('relay desconectado');
    socket.send(JSON.stringify(frame));
  }

  function handleFrame(frame) {
    if (!frame || typeof frame !== 'object') return;

    if (frame.type === 'pair-request') {
      pending = frame;
      emit({ type: 'pair-request', request: frame });
      return;
    }

    if (frame.type === 'search-start') {
      shared()
        .then((key) =>
          decryptJson(key, { ciphertext: frame.ciphertext, iv: frame.iv }, frameAad('search-start', frame.pairId, frame.requestId))
        )
        .then((payload) => emit({ type: 'search', pairId: frame.pairId, requestId: frame.requestId, payload }))
        .catch((error) => emit({ type: 'error', message: `frame de busca inválido: ${error.message}` }));
      return;
    }

    if (frame.type === 'error') {
      emit({ type: 'error', message: frame.message || frame.code || 'erro do relay' });
    }
  }

  return {
    get identity() {
      return identity;
    },
    get pair() {
      return pair;
    },
    get pending() {
      return pending;
    },

    async init() {
      await loadIdentity();
      await loadPair();
      return { identity, pair };
    },

    onEvent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async ticket() {
      const me = await loadIdentity();
      const response = await fetchImpl(`${baseUrl}/pairing-tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: me.fingerprint,
          deviceName: 'DZ23 AI Compare Desktop',
          publicKey: me.publicKeyJwk,
          fingerprint: me.fingerprint
        })
      });
      if (!response.ok) throw new Error(`ticket falhou: HTTP ${response.status}`);
      const payload = await response.json();
      return { ...payload, fingerprint: me.fingerprint };
    },

    async connect() {
      await loadIdentity();
      if (!WebSocketImpl) throw new Error('WebSocket indisponível');
      socket = new WebSocketImpl(toWsUrl(baseUrl));
      const me = identity;

      const ready = new Promise((resolve, reject) => {
        socket.addEventListener('open', () => {
          try {
            socket.send(JSON.stringify({ type: 'hello', role: 'desktop', deviceId: me.fingerprint }));
          } catch (error) {
            reject(error);
          }
        });
        socket.addEventListener('message', (event) => {
          let frame;
          try {
            frame = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
          } catch {
            return;
          }
          if (frame.type === 'hello-ok') resolve(frame);
          else handleFrame(frame);
        });
        socket.addEventListener('error', () => reject(new Error('falha ao conectar no relay')));
        socket.addEventListener('close', () => emit({ type: 'disconnected' }));
      });

      await withTimeout(ready, 8000, 'relay não respondeu ao hello');
      emit({ type: 'connected' });
      return true;
    },

    /** Aprova o celular pendente e guarda o pareamento. */
    async approve(request = pending) {
      if (!request?.pairId) throw new Error('sem pedido de pareamento');
      const me = await loadIdentity();
      const approval = await encryptJson(
        await deriveSharedKey(me.privateKeyJwk, request.phonePublicKey),
        {
          pairId: request.pairId,
          desktopDeviceId: me.fingerprint,
          phoneDeviceId: request.phoneDeviceId,
          approvedAt: new Date().toISOString()
        },
        frameAad('pair-approve', request.pairId)
      );
      send({
        type: 'pair-approve',
        pairId: request.pairId,
        phoneDeviceId: request.phoneDeviceId,
        ciphertext: approval.ciphertext,
        iv: approval.iv
      });
      await savePair({
        pairId: request.pairId,
        phoneDeviceId: request.phoneDeviceId,
        phoneName: request.phoneName,
        phonePublicKey: request.phonePublicKey,
        phoneFingerprint: request.phoneFingerprint,
        createdAt: Date.now()
      });
      pending = null;
      await storage.remove(K_PENDING);
      return pair;
    },

    async reject(request = pending) {
      if (!request?.pairId) return;
      try {
        send({ type: 'pair-reject', pairId: request.pairId, phoneDeviceId: request.phoneDeviceId });
      } catch {
        /* relay pode ter caído */
      }
      pending = null;
      await storage.remove(K_PENDING);
    },

    /** Responde uma busca com payload cifrado. */
    async respond(pairId, type, requestId, payload) {
      const envelope = await encryptJson(await shared(), payload, frameAad(type, pairId, requestId));
      send({ type, pairId, requestId, ciphertext: envelope.ciphertext, iv: envelope.iv });
    },

    async revoke() {
      try {
        if (pair) send({ type: 'pair-reject', pairId: pair.pairId, phoneDeviceId: pair.phoneDeviceId });
      } catch {
        /* ignore */
      }
      await savePair(null);
      pending = null;
      await storage.remove(K_PENDING);
    },

    async fingerprint() {
      const me = await loadIdentity();
      return me.fingerprint;
    },

    close() {
      try {
        socket?.close();
      } catch {
        /* ignore */
      }
      socket = null;
    }
  };
}

/** Adaptador de storage para chrome.storage.local. */
export function chromeStorageAdapter() {
  return {
    async get(key) {
      const stored = await chrome.storage.local.get(key);
      return stored?.[key] ?? null;
    },
    async set(key, value) {
      await chrome.storage.local.set({ [key]: value });
    },
    async remove(key) {
      await chrome.storage.local.remove(key);
    }
  };
}

/** Adaptador de storage em memória (testes). */
export function memoryStorageAdapter(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    async get(key) {
      return data.has(key) ? data.get(key) : null;
    },
    async set(key, value) {
      data.set(key, value);
    },
    async remove(key) {
      data.delete(key);
    },
    dump() {
      return Object.fromEntries(data);
    }
  };
}

export { fingerprintOf };
