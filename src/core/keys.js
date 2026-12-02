/**
 * Cofre de chaves local (Fase 5.3): AES-GCM 256 com chave derivada por PBKDF2
 * SHA-256 (>= 310 mil iterações). A senha nunca é guardada; o cofre só é aberto
 * em memória durante a sessão e o texto claro nunca vai para storage/log.
 */

export const VAULT_VERSION = 1;
export const KEY_ITERATIONS = 310_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const STORAGE_KEY = 'dz23KeyVault';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function fail(message) {
  throw new Error(message);
}

function toBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}

async function deriveKey(password, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function assertPassword(password) {
  if (typeof password !== 'string' || password.length < 8) fail('A senha local precisa de ao menos 8 caracteres.');
}

function assertIterations(iterations) {
  if (!Number.isInteger(iterations) || iterations < KEY_ITERATIONS) {
    fail(`PBKDF2 exige ao menos ${KEY_ITERATIONS} iterações.`);
  }
}

/** Cifra um segredo; devolve payload serializável (sem texto claro). */
export async function encryptSecret(password, plaintext, options = {}) {
  assertPassword(password);
  if (typeof plaintext !== 'string' || !plaintext) fail('Segredo vazio.');
  const iterations = options.iterations ?? KEY_ITERATIONS;
  assertIterations(iterations);
  const salt = options.salt ?? randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = await deriveKey(password, salt, iterations);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(plaintext));
  return {
    version: VAULT_VERSION,
    iterations,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
}

/** Decifra; senha errada ou dado corrompido falha fechado. */
export async function decryptSecret(password, payload) {
  assertPassword(password);
  if (!payload || payload.version !== VAULT_VERSION) fail('Payload de chave inválido.');
  assertIterations(payload.iterations);
  try {
    const key = await deriveKey(password, fromBase64(payload.salt), payload.iterations);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(payload.iv) },
      key,
      fromBase64(payload.ciphertext),
    );
    return decoder.decode(plaintext);
  } catch {
    fail('Senha incorreta ou cofre corrompido.');
  }
}

/** Cria o cofre cifrado a partir de {providerId: chave}. */
export async function createVault(password, secrets, options = {}) {
  assertPassword(password);
  if (!secrets || typeof secrets !== 'object') fail('Segredos inválidos.');
  const iterations = options.iterations ?? KEY_ITERATIONS;
  assertIterations(iterations);
  const now = options.now ?? Date.now();
  const entries = {};
  for (const [providerId, secret] of Object.entries(secrets)) {
    if (!/^[a-z0-9-]{1,40}$/.test(providerId)) fail(`Provedor inválido: ${providerId}`);
    entries[providerId] = await encryptSecret(password, String(secret), { iterations, now });
  }
  return { version: VAULT_VERSION, iterations, createdAt: now, entries };
}

/** Abre o cofre em memória (nunca persiste texto claro). */
export async function openVault(password, vault) {
  assertPassword(password);
  if (!vault || vault.version !== VAULT_VERSION) fail('Cofre inválido.');
  const secrets = {};
  for (const [providerId, payload] of Object.entries(vault.entries ?? {})) {
    secrets[providerId] = await decryptSecret(password, payload);
  }
  return secrets;
}

/** Valida o formato do cofre vindo do storage (dado não confiável). */
export function parseVault(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== VAULT_VERSION) return null;
  if (!raw.entries || typeof raw.entries !== 'object') return null;
  return raw;
}

export async function saveVault(adapter, password, secrets, options = {}) {
  if (!adapter || typeof adapter.set !== 'function') fail('Storage inválido.');
  const vault = await createVault(password, secrets, options);
  await adapter.set(STORAGE_KEY, vault);
  return vault;
}

export async function loadVault(adapter, password) {
  if (!adapter || typeof adapter.get !== 'function') fail('Storage inválido.');
  const vault = parseVault(await adapter.get(STORAGE_KEY));
  if (!vault) fail('Nenhum cofre salvo.');
  return openVault(password, vault);
}

/**
 * Verifica se existe cofre salvo, SEM decifrar (não confunde "sem cofre" com
 * "senha errada").
 */
export async function hasVault(adapter) {
  if (!adapter || typeof adapter.get !== 'function') fail('Storage inválido.');
  const raw = await adapter.get(STORAGE_KEY);
  if (!raw) return false;
  try {
    return Boolean(parseVault(raw));
  } catch {
    return false;
  }
}

export async function deleteVault(adapter) {  if (!adapter) fail('Storage inválido.');
  if (typeof adapter.remove === 'function') await adapter.remove(STORAGE_KEY);
  else if (typeof adapter.set === 'function') await adapter.set(STORAGE_KEY, null);
}

/** Sessão: chaves só em memória e só enquanto a aba está aberta. */
export function createSession() {
  let secrets = null;
  return {
    unlock(next) {
      secrets = { ...next };
    },
    lock() {
      secrets = null;
    },
    unlocked() {
      return secrets !== null;
    },
    get(providerId) {
      return secrets?.[providerId] ?? null;
    },
    providers() {
      return secrets ? Object.keys(secrets) : [];
    },
  };
}
