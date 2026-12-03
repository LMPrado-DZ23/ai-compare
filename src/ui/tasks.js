import { PROVIDERS, displayName, providersInHomeOrder } from '../core/catalog.js';
import { CADENCES, createTask, getTasks, nextRunAt, removeTask, upsertTask, validateTask } from '../core/scheduler.js';
import { getSettings } from '../core/store.js';
import { agendadas, plural } from '../core/ptbr.js';

const $ = (id) => document.getElementById(id);
const state = { selected: new Set(), tasks: [] };

function toast(text) {
  const node = $('toast');
  node.textContent = text;
  node.dataset.open = '1';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    node.dataset.open = '0';
  }, 2400);
}

function setStatus(text, tone = '') {
  const node = $('status');
  node.textContent = text;
  if (tone) node.dataset.tone = tone;
  else delete node.dataset.tone;
}

function buildCadences() {
  const select = $('taskCadence');
  select.replaceChildren();
  for (const cadence of CADENCES) {
    const option = document.createElement('option');
    option.value = String(cadence.minutes);
    option.textContent = cadence.label;
    select.append(option);
  }
}

function buildProviders() {
  const host = $('taskProviders');
  host.replaceChildren();
  for (const provider of providersInHomeOrder(PROVIDERS)) {
    const label = document.createElement('label');
    label.className = 'provider';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = provider.id;
    input.checked = state.selected.has(provider.id);
    input.addEventListener('change', () => {
      if (input.checked) state.selected.add(provider.id);
      else state.selected.delete(provider.id);
    });
    const name = document.createElement('span');
    name.textContent = displayName(provider);
    label.append(input, name);
    host.append(label);
  }
}

function formatNext(task) {
  const next = nextRunAt(task);
  if (!next) return 'pausada';
  return `próxima: ${new Date(next).toLocaleString('pt-BR')}`;
}

function renderTasks() {
  const host = $('tasks');
  host.replaceChildren();
  $('tasksEmpty').hidden = state.tasks.length > 0;
  $('taskCount').textContent = agendadas(state.tasks.length);

  for (const task of state.tasks) {
    const row = document.createElement('div');
    row.className = 'row';

    const meta = document.createElement('div');
    meta.className = 'meta';
    const query = document.createElement('div');
    query.className = 'q';
    query.textContent = task.prompt;
    const sub = document.createElement('div');
    sub.className = 'sub';
    sub.textContent = `${formatNext(task)} · ${plural(task.providers.length, 'modelo', 'modelos')}${task.email ? ` · ${task.email}` : ''}`;
    meta.append(query, sub);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'btn';
    toggle.textContent = task.enabled === false ? 'Ativar' : 'Pausar';
    toggle.addEventListener('click', async () => {
      await upsertTask({ ...task, enabled: task.enabled === false });
      await refresh();
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn danger';
    remove.textContent = 'Excluir';
    remove.addEventListener('click', async () => {
      state.tasks = await removeTask(task.id);
      renderTasks();
    });

    row.append(meta, toggle, remove);
    host.append(row);
  }
}

async function refresh() {
  state.tasks = await getTasks();
  renderTasks();
}

async function createFromForm() {
  const providers = [...state.selected];
  const draft = createTask({
    prompt: $('taskPrompt').value,
    providers,
    cadenceMinutes: Number($('taskCadence').value),
    email: $('taskEmail').value
  });
  const issues = validateTask(draft);
  if (issues.length) {
    setStatus(issues.join('; '), 'error');
    return;
  }
  await upsertTask(draft);
  $('taskPrompt').value = '';
  setStatus('Tarefa agendada.', 'ok');
  await refresh();
}

async function init() {
  const settings = await getSettings();
  state.selected = new Set(settings.enabledProviders.slice(0, 3));
  buildCadences();
  buildProviders();
  await refresh();
  $('createTask').addEventListener('click', createFromForm);
}

init().catch((error) => setStatus(`Falha ao carregar: ${String(error?.message || error)}`, 'error'));
