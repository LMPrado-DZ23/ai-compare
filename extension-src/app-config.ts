/**
 * Carrega a configuração da extensão: remota (HTTPS) validada por zod, com
 * cache e fallback embutido. Exportado como ESM para a página usar.
 */
import { configSchema, loadRemoteConfig, type RemoteConfig } from './config.js';

export interface LoadedConfig {
  config: RemoteConfig;
  source: 'remote' | 'cache' | 'fallback';
}

function storageAdapter(): { get(keys: string[]): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> } | undefined {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return undefined;
  return {
    get: (keys) => chrome.storage.local.get(keys),
    set: (items) => chrome.storage.local.set(items),
  };
}

export async function loadAppConfig(fallbackUrl = 'config/providers.json'): Promise<LoadedConfig> {
  const response = await fetch(fallbackUrl, { cache: 'no-store' });
  if (!response.ok) throw new Error(`fallback indisponível (HTTP ${response.status})`);
  const fallback = configSchema.parse(await response.json());
  const result = await loadRemoteConfig({ fallback, storage: storageAdapter() });
  return { config: result.config, source: result.source };
}
