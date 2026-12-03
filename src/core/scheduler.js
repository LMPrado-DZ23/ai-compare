/**
 * Agendamento local: a extensão decide quando rodar; o servidor só envia o
 * e-mail com o resultado. Funções puras — o alarme do Chrome e a UI usam isto.
 */

import { getProvider } from './catalog.js';

export const CADENCES = Object.freeze([
  { id: 'daily', label: 'Todo dia', minutes: 1440 },
  { id: 'weekly', label: 'Toda semana', minutes: 10080 }
]);

const MIN_MINUTES = 60;

/**
 * @param {any} task
 * @returns {string[]}
 */
export function validateTask(task) {
  const issues = [];
  if (!task || typeof task !== 'object') return ['tarefa inválida'];

  const prompt = String(task.prompt || '').trim();
  if (prompt.length < 8) issues.push('pergunta precisa de pelo menos 8 caracteres');
  if (prompt.length > 2000) issues.push('pergunta longa demais');

  const providers = Array.isArray(task.providers) ? task.providers.filter((id) => getProvider(id)) : [];
  if (!providers.length) issues.push('escolha pelo menos um modelo');
  if (providers.length > 9) issues.push('máximo de 9 modelos por tarefa');

  const minutes = Number(task.cadenceMinutes);
  if (!Number.isFinite(minutes) || minutes < MIN_MINUTES) issues.push('cadência inválida');

  const email = String(task.email || '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) issues.push('e-mail inválido');

  return issues;
}

/**
 * Próxima execução. Base é a última execução (ou a criação).
 * @param {{cadenceMinutes: number, enabled?: boolean, createdAt?: number, lastRunAt?: number}} task
 * @param {number} [now]
 */
export function nextRunAt(task, now = Date.now()) {
  if (!task || task.enabled === false) return null;
  const minutes = Number(task.cadenceMinutes);
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  const base = Number(task.lastRunAt) || Number(task.createdAt) || now;
  return base + minutes * 60_000;
}

/**
 * @param {any} task
 * @param {number} [now]
 */
export function isDue(task, now = Date.now()) {
  const next = nextRunAt(task, now);
  return next !== null && next <= now;
}

/**
 * Texto do e-mail com o resultado da execução.
 * @param {any} task
 * @param {{panels?: any[], analysis?: string, completedAt?: number}} run
 */
export function buildTaskEmail(task, run) {
  const panels = Array.isArray(run?.panels) ? run.panels : [];
  const done = panels.filter((panel) => panel.status === 'done');
  const lines = [
    `Tarefa: ${task.prompt}`,
    `Modelos: ${panels.length} · respondidos: ${done.length}`,
    '',
    ...panels.map((panel) => {
      const body = panel.status === 'done' ? String(panel.text || '').slice(0, 1500) : `(falhou: ${panel.error || panel.status})`;
      return `## ${panel.name}\n${body}\n`;
    })
  ];
  if (run?.analysis) lines.push('## Análise', String(run.analysis).slice(0, 4000));
  return {
    subject: `AI Compare: ${task.prompt.slice(0, 80)}`,
    text: lines.join('\n')
  };
}

/**
 * Gera uma tarefa a partir da UI, com defaults.
 * @param {any} input
 * @param {number} [now]
 */
export function createTask(input, now = Date.now()) {
  return {
    id: `task_${Math.random().toString(36).slice(2, 10)}`,
    prompt: String(input?.prompt || '').trim(),
    providers: (Array.isArray(input?.providers) ? input.providers : []).filter((id) => getProvider(id)),
    cadenceMinutes: Number(input?.cadenceMinutes) || 1440,
    email: String(input?.email || '').trim(),
    enabled: input?.enabled !== false,
    createdAt: now,
    lastRunAt: 0
  };
}

/* --------------------------------------------------------------- storage */

const TASKS_KEY = 'scheduledTasks';
const MAX_TASKS = 30;

function storageArea() {
  return typeof chrome !== 'undefined' ? chrome.storage?.local : null;
}

/** @returns {Promise<any[]>} */
export async function getTasks() {
  const area = storageArea();
  if (!area) return [];
  const stored = await area.get(TASKS_KEY);
  return Array.isArray(stored?.[TASKS_KEY]) ? stored[TASKS_KEY] : [];
}

/** @param {any[]} list */
export async function saveTasks(list) {
  const area = storageArea();
  if (!area) return false;
  await area.set({ [TASKS_KEY]: (Array.isArray(list) ? list : []).slice(0, MAX_TASKS) });
  return true;
}

/** @param {string} id */
export async function getTask(id) {
  return (await getTasks()).find((task) => task.id === id) || null;
}

/** @param {any} task */
export async function upsertTask(task) {
  const tasks = await getTasks();
  const index = tasks.findIndex((item) => item.id === task.id);
  if (index >= 0) tasks[index] = { ...tasks[index], ...task };
  else tasks.unshift(task);
  await saveTasks(tasks);
  return tasks;
}

/** @param {string} id */
export async function removeTask(id) {
  const tasks = (await getTasks()).filter((task) => task.id !== id);
  await saveTasks(tasks);
  return tasks;
}

/** @param {string} id @param {number} [at] */
export async function markTaskRun(id, at = Date.now()) {
  const tasks = await getTasks();
  const task = tasks.find((item) => item.id === id);
  if (!task) return null;
  task.lastRunAt = at;
  await saveTasks(tasks);
  return task;
}
