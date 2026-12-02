/**
 * Configuração remota versionada (somente dados) com validação de schema.
 *
 * Ordem: cache válido → download HTTPS → cópia embutida (fallback).
 * Nunca avalia strings; o JSON é apenas lido e validado.
 */
import { z } from 'zod';

const selectorSchema = z.object({
  input: z.array(z.string().min(1)).min(1),
  send: z.array(z.string().min(1)).min(1),
  answer: z.array(z.string().min(1)).min(1),
});

export const providerSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  company: z.string().max(80).optional(),
  url: z
    .string()
    .url()
    .refine((value) => value.startsWith('https://'), 'somente HTTPS'),
  initial: z.string().max(3).optional(),
  category: z.string().max(20).optional(),
  supportIframe: z.boolean(),
  supportUrlQuery: z.boolean().default(false),
  urlTemplate: z.string().max(500).optional(),
  adapter: z.string().max(40).optional(),
  blockedReason: z.string().max(200).optional(),
  enabled: z.boolean().default(true),
  hidden: z.boolean().default(false),
  selectors: selectorSchema.optional(),
});

export const configSchema = z.object({
  version: z.string().min(1).max(40),
  generatedAt: z.string().max(40).optional(),
  providers: z.array(providerSchema).min(1).max(200),
  adapters: z.record(z.string(), selectorSchema).optional(),
});

export type RemoteConfig = z.infer<typeof configSchema>;
export type ConfigSource = 'remote' | 'cache' | 'fallback';

export const CONFIG_URL = 'https://dz23-ai-compare.vercel.app/config/providers.json';
const CACHE_KEY = 'dz23Config';
const DEFAULT_MAX_AGE_MS = 6 * 60 * 60 * 1000;

export interface StorageLike {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export interface LoadOptions {
  fallback: RemoteConfig;
  url?: string;
  fetchImpl?: typeof fetch;
  storage?: StorageLike;
  maxAgeMs?: number;
  now?: () => number;
}

function readCache(value: unknown, maxAgeMs: number, now: number): RemoteConfig | null {
  if (typeof value !== 'object' || value === null) return null;
  const entry = value as { fetchedAt?: unknown; config?: unknown };
  if (typeof entry.fetchedAt !== 'number' || !Number.isFinite(entry.fetchedAt)) return null;
  if (now - entry.fetchedAt > maxAgeMs) return null;
  const parsed = configSchema.safeParse(entry.config);
  return parsed.success ? parsed.data : null;
}

export async function loadRemoteConfig(options: LoadOptions): Promise<{ config: RemoteConfig; source: ConfigSource }> {
  const { fallback, url = CONFIG_URL, fetchImpl = fetch, storage, maxAgeMs = DEFAULT_MAX_AGE_MS, now = Date.now } = options;

  if (storage) {
    try {
      const stored = await storage.get([CACHE_KEY]);
      const cached = readCache(stored[CACHE_KEY], maxAgeMs, now());
      if (cached) return { config: cached, source: 'cache' };
    } catch {
      /* cache é opcional */
    }
  }

  try {
    const response = await fetchImpl(url, { cache: 'no-store', credentials: 'omit' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const parsed = configSchema.safeParse(await response.json());
    if (!parsed.success) throw new Error('configuração remota inválida');
    if (storage) {
      await storage
        .set({ [CACHE_KEY]: { fetchedAt: now(), config: parsed.data } })
        .catch(() => undefined);
    }
    return { config: parsed.data, source: 'remote' };
  } catch {
    return { config: fallback, source: 'fallback' };
  }
}
