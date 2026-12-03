/**
 * Remote Search: criptografia do pareamento e dos frames.
 *
 * - Cada dispositivo tem um par ECDH P-256 (chave privada fica só nele).
 * - O segredo compartilhado vira uma chave AES-GCM-256.
 * - Cada frame cifra com IV aleatório e AAD amarrando tipo + pairId + requestId,
 *   então um frame não pode ser reaproveitado em outro contexto.
 *
 * Usa WebCrypto puro: roda no navegador e no Node (testes).
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

function subtle() {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) throw new Error('WebCrypto indisponível neste ambiente');
  return cryptoApi.subtle;
}

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value) {
  const padded = String(value).replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(String(value).length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Gera a identidade do dispositivo.
 * @returns {Promise<{publicKeyJwk: any, privateKeyJwk: any, fingerprint: string}>}
 */
export async function createDeviceIdentity() {
  const api = subtle();
  const pair = await api.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const publicKeyJwk = await api.exportKey('jwk', pair.publicKey);
  const privateKeyJwk = await api.exportKey('jwk', pair.privateKey);
  return { publicKeyJwk, privateKeyJwk, fingerprint: await fingerprintOf(publicKeyJwk) };
}

/**
 * Impressão digital estável da chave pública (o usuário compara no pareamento).
 * @param {any} publicKeyJwk
 */
export async function fingerprintOf(publicKeyJwk) {
  const raw = `${publicKeyJwk.crv}:${publicKeyJwk.x}:${publicKeyJwk.y}`;
  const digest = await subtle().digest('SHA-256', enc.encode(raw));
  return toBase64Url(digest).slice(0, 32);
}

/**
 * Deriva a chave AES-GCM a partir da chave privada local e da pública do par.
 * @param {any} privateKeyJwk
 * @param {any} peerPublicKeyJwk
 */
export async function deriveSharedKey(privateKeyJwk, peerPublicKeyJwk) {
  const api = subtle();
  const privateKey = await api.importKey('jwk', privateKeyJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const peerKey = await api.importKey('jwk', peerPublicKeyJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const bits = await api.deriveBits({ name: 'ECDH', public: peerKey }, privateKey, 256);
  return api.importKey('raw', bits, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/**
 * @param {CryptoKey} key
 * @param {any} payload
 * @param {Record<string, string>} aad
 */
export async function encryptJson(key, payload, aad = {}) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await subtle().encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(JSON.stringify(aad)) },
    key,
    enc.encode(JSON.stringify(payload))
  );
  return { ciphertext: toBase64Url(ciphertext), iv: toBase64Url(iv) };
}

/**
 * @param {CryptoKey} key
 * @param {{ciphertext: string, iv: string}} envelope
 * @param {Record<string, string>} aad
 */
export async function decryptJson(key, envelope, aad = {}) {
  if (!envelope?.ciphertext || !envelope?.iv) throw new Error('envelope incompleto');
  const plaintext = await subtle().decrypt(
    { name: 'AES-GCM', iv: fromBase64Url(envelope.iv), additionalData: enc.encode(JSON.stringify(aad)) },
    key,
    fromBase64Url(envelope.ciphertext)
  );
  return JSON.parse(dec.decode(plaintext));
}

/** AAD canônico de um frame. */
export function frameAad(type, pairId, requestId = '') {
  return { type, pairId, requestId };
}
