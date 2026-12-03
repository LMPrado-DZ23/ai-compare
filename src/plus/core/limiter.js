/**
 * Limitador de concorrência (Fase 5.2) para chamadas de IA.
 *
 * Mantém no máximo N execuções simultâneas, enfileira o resto em ordem e não
 * trava quando uma tarefa rejeita. Simples, sem dependências.
 */
export function createLimiter({ concurrency = 4 } = {}) {
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('concurrency inválido.');
  let active = 0;
  const queue = [];

  function next() {
    if (active >= concurrency || !queue.length) return;
    const job = queue.shift();
    active += 1;
    Promise.resolve()
      .then(job.fn)
      .then(job.resolve, job.reject)
      .finally(() => {
        active -= 1;
        next();
      });
  }

  return {
    get active() {
      return active;
    },
    get pending() {
      return queue.length;
    },
    run(fn) {
      if (typeof fn !== 'function') return Promise.reject(new Error('fn obrigatória.'));
      return new Promise((resolve, reject) => {
        queue.push({ fn, resolve, reject });
        next();
      });
    },
  };
}
