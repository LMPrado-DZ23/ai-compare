/**
 * Camada de persistência.
 *
 * Estratégia:
 * - IndexedDB é o armazenamento principal (cota na casa das centenas de MB).
 * - Se IndexedDB não estiver disponível (modo privado restritivo, iframe
 *   bloqueado, navegador antigo), cai para localStorage e avisa a interface.
 * - Se nem isso funcionar, opera em memória e reporta `mode === 'memory'`.
 *
 * A migração copia os dados do banco v1 (`store: "state"`) e do localStorage
 * legado (`dz23-ai-hub-v1`) sem apagar a origem.
 */

const DB_NAME = 'dz23-ai-compare';
const DB_VERSION = 2;
const STORE = 'kv';
const LEGACY_LOCAL_KEYS = ['dz23.ai-compare.v3', 'dz23-ai-hub-v1'];

/** @typedef {'idb'|'local'|'memory'} StorageMode */

let mode = /** @type {StorageMode} */ ('memory');
let dbPromise = null;
let queue = Promise.resolve();
const memory = new Map();
const listeners = new Set();

export class StorageQuotaError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StorageQuotaError';
  }
}

export function storageMode() {
  return mode;
}

export function onStorageModeChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setMode(next) {
  if (mode === next) return;
  mode = next;
  for (const listener of listeners) {
    try {
      listener(mode);
    } catch {
      /* um listener quebrado não derruba a persistência */
    }
  }
}

function openDatabase() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const database = request.result;
      const tx = request.transaction;
      if (!database.objectStoreNames.contains(STORE)) {
        const store = database.createObjectStore(STORE);
        // Copia o conteúdo do banco v1 (store "state") para o store novo.
        if (event.oldVersion >= 1 && database.objectStoreNames.contains('state')) {
          const legacy = tx.objectStore('state');
          const cursorRequest = legacy.openCursor();
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) {
              database.deleteObjectStore('state');
              return;
            }
            store.put(cursor.value, cursor.key);
            cursor.continue();
          };
        }
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Falha ao abrir IndexedDB'));
    request.onblocked = () => reject(new Error('IndexedDB bloqueado por outra aba'));
  });
  return dbPromise;
}

function idbGet(key) {
  return openDatabase().then(
    (database) =>
      new Promise((resolve, reject) => {
        const tx = database.transaction(STORE, 'readonly');
        const request = tx.objectStore(STORE).get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }),
  );
}

function idbSet(key, value) {
  return openDatabase().then(
    (database) =>
      new Promise((resolve, reject) => {
        const tx = database.transaction(STORE, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Falha ao gravar'));
        tx.objectStore(STORE).put(value, key);
      }),
  );
}

function idbDelete(key) {
  return openDatabase().then(
    (database) =>
      new Promise((resolve, reject) => {
        const tx = database.transaction(STORE, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Falha ao remover'));
        tx.objectStore(STORE).delete(key);
      }),
  );
}

function idbKeys() {
  return openDatabase().then(
    (database) =>
      new Promise((resolve, reject) => {
        const tx = database.transaction(STORE, 'readonly');
        const request = tx.objectStore(STORE).getAllKeys();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }),
  );
}

function localKey(key) {
  return `dz23.ai-compare::${key}`;
}

function localGet(key) {
  const raw = localStorage.getItem(localKey(key));
  return raw === null ? undefined : JSON.parse(raw);
}

function localSet(key, value) {
  try {
    localStorage.setItem(localKey(key), JSON.stringify(value));
  } catch (error) {
    const quota =
      error instanceof DOMException &&
      (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED');
    throw quota
      ? new StorageQuotaError('Armazenamento local cheio. Exporte seus dados e remova rodadas antigas.')
      : error;
  }
}

/** Inicializa a persistência e devolve o modo efetivo. */
export async function initStorage() {
  try {
    const database = await openDatabase();
    database.onversionchange = () => {
      database.close();
      dbPromise = null;
    };
    setMode('idb');
    return mode;
  } catch {
    try {
      const probe = '__dz23_probe__';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      setMode('local');
      return mode;
    } catch {
      setMode('memory');
      return mode;
    }
  }
}

export async function getItem(key) {
  if (mode === 'idb') {
    try {
      return await idbGet(key);
    } catch {
      setMode('local');
    }
  }
  if (mode === 'local') {
    try {
      return localGet(key);
    } catch {
      setMode('memory');
    }
  }
  return memory.get(key);
}

export function setItem(key, value) {
  const snapshot = structuredClone(value);
  const task = queue
    .catch(() => {})
    .then(async () => {
      if (mode === 'idb') {
        try {
          await idbSet(key, snapshot);
          return;
        } catch (error) {
          if (error?.name === 'QuotaExceededError') {
            throw new StorageQuotaError('Armazenamento do navegador cheio.');
          }
          setMode('local');
        }
      }
      if (mode === 'local') {
        try {
          localSet(key, snapshot);
          return;
        } catch (error) {
          if (error instanceof StorageQuotaError) throw error;
          setMode('memory');
        }
      }
      memory.set(key, snapshot);
    });
  queue = task;
  return task;
}

export async function removeItem(key) {
  if (mode === 'idb') {
    try {
      await idbDelete(key);
    } catch {
      setMode('local');
    }
  }
  if (mode === 'local') {
    try {
      localStorage.removeItem(localKey(key));
    } catch {
      /* ignora */
    }
  }
  memory.delete(key);
}

export async function listKeys() {
  if (mode === 'idb') {
    try {
      return await idbKeys();
    } catch {
      setMode('local');
    }
  }
  if (mode === 'local') {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith('dz23.ai-compare::')) keys.push(key.slice('dz23.ai-compare::'.length));
    }
    return keys;
  }
  return [...memory.keys()];
}

/**
 * Procura estado legado quando ainda não existe estado no formato atual.
 * Retorna o objeto cru encontrado (sem normalizar) e a origem.
 */
export async function findLegacyState() {
  for (const key of LEGACY_LOCAL_KEYS) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.workspaces)) return { value: parsed, origin: key };
    } catch {
      /* arquivo corrompido: ignora e tenta o próximo */
    }
  }
  return null;
}

/** Uso aproximado do armazenamento, quando a API estiver disponível. */
export async function storageEstimate() {
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (!estimate) return null;
    return { usage: estimate.usage ?? null, quota: estimate.quota ?? null };
  } catch {
    return null;
  }
}
