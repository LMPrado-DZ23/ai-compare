/**
 * Resiliência de chamadas (Fase 5.2): circuito por provedor + retry com backoff.
 *
 * - Circuito fecha após N falhas, bloqueia por um cooldown e testa meio-aberto.
 * - Retry só para erros transitórios (rede/timeout/5xx), com espera injetável
 *   para testes determinísticos; erro de chave/prompt nunca é repetido.
 */

const TRANSIENT_CODES = new Set(['network', 'timeout', 'http']);

export function isTransient(error) {
  if (!error) return false;
  if (error.transient === true) return true;
  if (TRANSIENT_CODES.has(error.code)) {
    if (error.code !== 'http') return true;
    return /\b(429|5\d\d)\b/.test(String(error.message ?? ''));
  }
  return false;
}

export function createCircuitBreaker({ threshold = 3, cooldownMs = 30_000, now = Date.now } = {}) {
  if (!Number.isInteger(threshold) || threshold < 1) throw new Error('threshold inválido.');
  let failures = 0;
  let openedAt = null;
  return {
    allow() {
      if (openedAt === null) return true;
      if (now() - openedAt >= cooldownMs) {
        openedAt = null;
        failures = threshold - 1; // meio-aberto: uma falha reabre
        return true;
      }
      return false;
    },
    success() {
      failures = 0;
      openedAt = null;
    },
    failure() {
      failures += 1;
      if (failures >= threshold) openedAt = now();
    },
    snapshot() {
      return {
        state: openedAt === null ? 'closed' : 'open',
        failures,
        openedAt,
        retryInMs: openedAt === null ? 0 : Math.max(0, cooldownMs - (now() - openedAt)),
      };
    },
  };
}

const sleepDefault = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Executa com retry exponencial limitado; devolve o resultado ou o último erro. */
export async function withRetry(fn, options = {}) {
  const {
    attempts = 3,
    baseDelayMs = 200,
    maxDelayMs = 2_000,
    isRetryable = isTransient,
    sleep = sleepDefault,
    onRetry = () => {},
  } = options;
  if (typeof fn !== 'function') throw new Error('fn obrigatória.');
  if (!Number.isInteger(attempts) || attempts < 1) throw new Error('attempts inválido.');
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn({ attempt });
    } catch (error) {
      lastError = error;
      const retryable = isRetryable(error);
      if (!retryable || attempt === attempts) throw error;
      const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      onRetry({ attempt, delay, error });
      await sleep(delay);
    }
  }
  throw lastError;
}

/** Combina circuito + retry: bloqueia antes de tentar e conta sucesso/falha. */
export function createResilientRunner({ breaker, retry } = {}) {
  return async function run(fn, options = {}) {
    if (breaker && !breaker.allow()) {
      const error = new Error('Circuito aberto: provedor em cooldown.');
      error.code = 'circuit-open';
      throw error;
    }
    try {
      const result = await withRetry(fn, { ...retry, ...options });
      breaker?.success();
      return result;
    } catch (error) {
      breaker?.failure();
      throw error;
    }
  };
}
