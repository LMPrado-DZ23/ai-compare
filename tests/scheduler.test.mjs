import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CADENCES,
  buildTaskEmail,
  createTask,
  isDue,
  nextRunAt,
  validateTask
} from '../src/core/scheduler.js';

const base = {
  prompt: 'Qual o melhor banco digital do Brasil?',
  providers: ['chatgpt', 'gemini'],
  cadenceMinutes: 1440,
  email: 'dono@exemplo.com',
  enabled: true,
  createdAt: 1_000_000,
  lastRunAt: 0
};

test('validateTask aceita tarefa boa e recusa ruim', () => {
  assert.deepEqual(validateTask(base), []);
  assert.ok(validateTask({ ...base, prompt: 'curta' }).some((issue) => issue.includes('8')));
  assert.ok(validateTask({ ...base, providers: [] }).some((issue) => issue.includes('modelo')));
  assert.ok(validateTask({ ...base, providers: ['x'] }).some((issue) => issue.includes('modelo')));
  assert.ok(validateTask({ ...base, cadenceMinutes: 5 }).some((issue) => issue.includes('cadência')));
  assert.ok(validateTask({ ...base, email: 'nao-e-email' }).some((issue) => issue.includes('e-mail')));
  assert.deepEqual(validateTask(null), ['tarefa inválida']);
});

test('nextRunAt usa última execução e respeita disabled', () => {
  assert.equal(nextRunAt(base), 1_000_000 + 1440 * 60_000);
  assert.equal(nextRunAt({ ...base, lastRunAt: 2_000_000 }), 2_000_000 + 1440 * 60_000);
  assert.equal(nextRunAt({ ...base, enabled: false }), null);
  assert.equal(nextRunAt({ ...base, cadenceMinutes: 0 }), null);
});

test('isDue compara com o relógio', () => {
  const dueAt = nextRunAt(base);
  assert.equal(isDue(base, dueAt - 1), false);
  assert.equal(isDue(base, dueAt), true);
  assert.equal(isDue(base, dueAt + 5000), true);
  assert.equal(isDue({ ...base, enabled: false }, dueAt + 5000), false);
});

test('createTask aplica defaults e filtra provedores invalidos', () => {
  const task = createTask({ prompt: '  pergunta valida aqui  ', providers: ['chatgpt', 'nada'], email: '' }, 42);
  assert.equal(task.prompt, 'pergunta valida aqui');
  assert.deepEqual(task.providers, ['chatgpt']);
  assert.equal(task.cadenceMinutes, 1440);
  assert.equal(task.enabled, true);
  assert.equal(task.createdAt, 42);
  assert.match(task.id, /^task_/);
});

test('buildTaskEmail resume paineis e analise', () => {
  const email = buildTaskEmail(
    { prompt: 'Pergunta de teste' },
    {
      panels: [
        { name: 'ChatGPT', status: 'done', text: 'resposta boa' },
        { name: 'Gemini', status: 'error', error: 'login exigido' }
      ],
      analysis: 'resumo final'
    }
  );
  assert.match(email.subject, /Pergunta de teste/);
  assert.match(email.text, /respondidos: 1/);
  assert.match(email.text, /## ChatGPT/);
  assert.match(email.text, /falhou: login exigido/);
  assert.match(email.text, /resumo final/);
});

test('cadências disponíveis são diária e semanal', () => {
  assert.deepEqual(CADENCES.map((cadence) => cadence.id), ['daily', 'weekly']);
  assert.equal(CADENCES[0].minutes, 1440);
});
