/**
 * Camada de sessão do cofre de chaves (Fase 5.3) usada pela UI de Ajustes.
 *
 * - `save` grava o cofre cifrado no adapter (chrome.storage.local ou memória).
 * - `unlock` decifra e mantém os segredos SÓ em memória até `lock`/reload.
 * - `get`/`has`/`list` nunca retornam o cofre cru; `wipe` apaga tudo.
 */
import { saveVault, loadVault, deleteVault, hasVault as hasStoredVault } from './keys.js';

export function createKeyStore({ adapter, password } = {}) {
  if (!adapter || typeof adapter.get !== 'function' || typeof adapter.set !== 'function') {
    throw new Error('Storage inválido.');
  }
  let secrets = null;

  return {
    get unlocked() {
      return secrets !== null;
    },
    async save(next) {
      if (!next || typeof next !== 'object') throw new Error('Segredos inválidos.');
      await saveVault(adapter, password, next);
      secrets = { ...next };
      return Object.keys(secrets);
    },
    async unlock() {
      secrets = await loadVault(adapter, password);
      return Object.keys(secrets);
    },
    async hasVault() {
      return hasStoredVault(adapter);
    },
    /**
     * Adiciona/substitui uma chave com a guarda anti-perda: se existe cofre e a
     * sessão não está aberta, recusa em vez de regravar por cima.
     */
    async add(providerId, secret) {
      if (typeof secret !== 'string' || !secret.trim()) throw new Error('Chave vazia.');
      if (!secrets) {
        if (await hasStoredVault(adapter)) throw new Error('Cofre trancado: desbloqueie antes de adicionar.');
        secrets = {};
      }
      const next = { ...secrets, [providerId]: secret.trim() };
      await saveVault(adapter, password, next);
      secrets = next;
      return Object.keys(secrets);
    },
    get(providerId) {
      return secrets?.[providerId] ?? null;
    },
    has(providerId) {
      return typeof secrets?.[providerId] === 'string' && secrets[providerId].length > 0;
    },
    list() {
      return Object.keys(secrets ?? {});
    },
    lock() {
      secrets = null;
    },
    async wipe() {
      await deleteVault(adapter);
      secrets = null;
    },
  };
}

/** Adapter em memória para testes e para o modo sem chrome.storage. */
export function memoryAdapter(initial = {}) {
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
  };
}

/** Adapter sobre chrome.storage.local (somente na extensão). */
export function chromeAdapter(chromeApi) {
  const area = chromeApi?.storage?.local;
  if (!area || typeof area.get !== 'function' || typeof area.set !== 'function') {
    throw new Error('chrome.storage.local indisponível.');
  }
  return {
    async get(key) {
      const result = await area.get(key);
      return result?.[key] ?? null;
    },
    async set(key, value) {
      await area.set({ [key]: value });
    },
    async remove(key) {
      if (typeof area.remove === 'function') await area.remove(key);
      else await area.set({ [key]: null });
    },
  };
}
