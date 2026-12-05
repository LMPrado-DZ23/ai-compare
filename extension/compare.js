/**
 * Página de comparação da extensão (duas páginas: app.html → compare.html).
 *
 * Parâmetros: ?q=<texto>&sites=<ids>&columns=<1-4>
 * Recebe DZ23_STATUS/DZ23_ANSWER do content script e encaminha as respostas
 * para o service worker, que as guarda para o app principal.
 */
import { loadAppConfig } from './config-loader.js';

const grid = document.getElementById('grid');
const promptField = document.getElementById('prompt');
const statusLine = document.getElementById('status');
const columns = document.getElementById('columns');
const batchSection = document.getElementById('batch');
const queue = document.getElementById('queue');
const batchProgress = document.getElementById('batch-progress');
const batchRun = document.getElementById('batch-run');
const batchStop = document.getElementById('batch-stop');

const state = {
  providers: [],
  panels: new Map(),
  tabs: new Map(),
  missionId: crypto.randomUUID(),
  pending: new Map(),
  batchRunning: false,
  stopRequested: false,
};

const params = new URLSearchParams(location.search);

function setStatus(text, tone = '') {
  statusLine.textContent = text;
  statusLine.className = tone;
}

function providerOrigin(provider) {
  try {
    return new URL(provider.url).origin;
  } catch {
    return '';
  }
}

function panelStatus(providerId, text, tone = '') {
  const panel = state.panels.get(providerId);
  if (!panel) return;
  panel.status.textContent = text;
  panel.status.className = `panel-status ${tone}`;
}

function renderPanel(provider) {
  const section = document.createElement('section');
  section.className = 'panel';
  section.dataset.provider = provider.id;

  const head = document.createElement('header');
  head.className = 'panel-head';

  const name = document.createElement('span');
  name.className = 'panel-name';
  name.textContent = provider.name;

  const company = document.createElement('span');
  company.className = 'panel-company';
  company.textContent = provider.company ?? '';

  const status = document.createElement('span');
  status.className = 'panel-status';
  status.textContent = provider.supportIframe ? 'carregando…' : 'só em aba';
  status.setAttribute('role', 'status');

  const reload = document.createElement('button');
  reload.type = 'button';
  reload.title = `Recarregar ${provider.name}`;
  reload.textContent = '⟳';
  reload.addEventListener('click', () => {
    if (frame) {
      frame.src = provider.url;
      panelStatus(provider.id, 'recarregando…');
    }
  });

  const external = document.createElement('a');
  external.href = provider.url;
  external.target = '_blank';
  external.rel = 'noopener noreferrer';
  external.title = 'Abrir em aba';
  external.textContent = '↗';

  head.append(name, company, status, reload, external);

  const answer = document.createElement('pre');
  answer.className = 'panel-answer';
  answer.hidden = true;

  let frame = null;
  if (provider.supportIframe) {
    frame = document.createElement('iframe');
    frame.src = provider.url;
    frame.title = `${provider.name} — painel embutido`;
    frame.setAttribute('allow', 'clipboard-read; clipboard-write; fullscreen');
    frame.referrerPolicy = 'no-referrer';
    frame.addEventListener('load', () => panelStatus(provider.id, 'carregado'));
  }

  section.append(head);
  if (frame) section.append(frame);
  section.append(answer);
  grid.append(section);
  state.panels.set(provider.id, { section, status, frame, answer });
}

function askProvider(providerId, id, text, submit = true) {
  const panel = state.panels.get(providerId);
  const provider = state.providers.find((item) => item.id === providerId);
  if (!provider) return Promise.resolve({ providerId, ok: false, reason: 'desconhecido' });
  const tabId = state.tabs.get(providerId);
  if (!panel?.frame?.contentWindow && typeof tabId !== 'number') {
    return Promise.resolve({ providerId, ok: false, reason: 'sem painel ou aba vinculada' });
  }
  if (!panel?.frame?.contentWindow && typeof tabId === 'number') {
    panelStatus(providerId, 'enviando na aba…', 'info');
    return chrome.runtime
      .sendMessage({
        type: 'DZ23_ASK_BOUND_TAB',
        missionId: state.missionId,
        providerId,
        id: `${id}:${providerId}`,
        text,
        submit,
      })
      .then((result) => {
        const answer = result?.result;
        if (result?.ok && answer?.ok && typeof answer.text === 'string') {
          panel.answer.hidden = false;
          panel.answer.textContent = answer.text.slice(0, 2000);
          panel.section.classList.add('has-answer');
          panelStatus(providerId, 'resposta capturada na aba', 'ok');
          void chrome.runtime
            .sendMessage({ type: 'DZ23_STORE_ANSWER', providerId, text: answer.text, prompt: promptField.value.trim() })
            .catch(() => undefined);
          return { providerId, ok: true, text: answer.text };
        }
        panelStatus(providerId, `manual: ${result?.reason ?? answer?.reason ?? 'envio não confirmado'}`, 'error');
        return { providerId, ok: false, reason: result?.reason ?? answer?.reason ?? 'envio não confirmado' };
      })
      .catch((error) => {
        panelStatus(providerId, 'manual: aba indisponível', 'error');
        return { providerId, ok: false, reason: String(error?.message ?? error) };
      });
  }
  const askId = `${id}:${providerId}`;
  panelStatus(providerId, 'enviando…', 'info');
  const promise = new Promise((resolve) => {
    const timer = setTimeout(() => {
      state.pending.delete(askId);
      panelStatus(providerId, 'manual: sem resposta', 'error');
      resolve({ providerId, ok: false, reason: 'timeout' });
    }, 120000);
    state.pending.set(askId, { resolve, timer });
  });
  panel.frame.contentWindow.postMessage(
    { source: 'dz23-app', type: 'DZ23_ASK', id: askId, provider: providerId, text, submit },
    providerOrigin(provider),
  );
  return promise;
}

function finishPending(askId, result) {
  const pending = state.pending.get(askId);
  if (!pending) return;
  clearTimeout(pending.timer);
  state.pending.delete(askId);
  pending.resolve(result);
}

window.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data.type !== 'string') return;
  const entry = [...state.panels.entries()].find(([, panel]) => panel.frame?.contentWindow === event.source);
  if (!entry) return;
  const [providerId, panel] = entry;
  const provider = state.providers.find((item) => item.id === providerId);
  if (!provider || event.origin !== providerOrigin(provider)) return;

  if (data.type === 'DZ23_READY') {
    panelStatus(providerId, 'pronto', 'ok');
    return;
  }
  if (data.type === 'DZ23_STATUS') {
    if (data.state === 'typed') panelStatus(providerId, 'prompt digitado', 'info');
    else if (data.state === 'sent') panelStatus(providerId, 'aguardando…', 'info');
    else if (data.state === 'failed') {
      panelStatus(providerId, `manual: ${data.reason ?? 'envie no painel'}`, 'error');
      finishPending(data.id, { providerId, ok: false, reason: data.reason ?? 'falhou' });
    }
    return;
  }
  if (data.type === 'DZ23_ANSWER' && typeof data.text === 'string' && data.text.trim()) {
    const text = data.text.trim();
    panel.answer.hidden = false;
    panel.answer.textContent = text.slice(0, 2000);
    panel.section.classList.add('has-answer');
    panelStatus(providerId, 'resposta capturada', 'ok');
    void chrome.runtime
      .sendMessage({ type: 'DZ23_STORE_ANSWER', providerId, text, prompt: promptField.value.trim() })
      .catch(() => undefined);
    finishPending(data.id, { providerId, ok: true, text });
  }
});

async function sendToAll(text) {
  const targets = [...state.panels.keys()].filter((id) => state.panels.get(id)?.frame || state.tabs.has(id));
  if (!targets.length) return [];
  const id = crypto.randomUUID();
  setStatus(`Enviando para ${targets.length} painel(is)…`, 'info');
  const results = await Promise.all(targets.map((providerId) => askProvider(providerId, id, text)));
  const ok = results.filter((result) => result.ok).length;
  setStatus(`${ok}/${targets.length} responderam.`, ok ? 'ok' : 'error');
  return results;
}

async function runBatch() {
  const prompts = queue.value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (!prompts.length) {
    setStatus('Adicione ao menos uma pergunta na fila.', 'error');
    return;
  }
  state.batchRunning = true;
  state.stopRequested = false;
  batchRun.disabled = true;
  batchStop.disabled = false;
  for (const [index, text] of prompts.entries()) {
    if (state.stopRequested) break;
    promptField.value = text;
    batchProgress.textContent = `Pergunta ${index + 1}/${prompts.length}: ${text.slice(0, 60)}`;
    await sendToAll(text);
  }
  state.batchRunning = false;
  batchRun.disabled = false;
  batchStop.disabled = true;
  batchProgress.textContent = state.stopRequested ? 'Fila interrompida.' : 'Fila concluída.';
}

document.getElementById('send').addEventListener('click', () => {
  const text = promptField.value.trim();
  if (!text) {
    promptField.focus();
    setStatus('Escreva o prompt primeiro.', 'error');
    return;
  }
  void sendToAll(text);
});

document.getElementById('tabs').addEventListener('click', async () => {
  for (const provider of state.providers) {
    const tab = await chrome.tabs.create({ url: provider.url, active: false });
    if (typeof tab.id === 'number') {
      const binding = await chrome.runtime.sendMessage({
        type: 'DZ23_BIND_TAB',
        missionId: state.missionId,
        providerId: provider.id,
        tabId: tab.id,
        origin: providerOrigin(provider),
      });
      if (binding?.ok) {
        state.tabs.set(provider.id, tab.id);
        panelStatus(provider.id, 'aba vinculada; aguardando carregamento', 'info');
      } else {
        panelStatus(provider.id, `manual: ${binding?.reason ?? 'não foi possível vincular a aba'}`, 'error');
      }
    }
  }
  setStatus('Abas abertas.', 'ok');
});

document.getElementById('batch-toggle').addEventListener('click', (event) => {
  const open = batchSection.hidden;
  batchSection.hidden = !open;
  event.currentTarget.setAttribute('aria-expanded', String(open));
});

batchRun.addEventListener('click', () => void runBatch());
batchStop.addEventListener('click', () => {
  state.stopRequested = true;
  batchStop.disabled = true;
});

columns.addEventListener('change', () => {
  grid.dataset.columns = columns.value;
});

async function init() {
  await chrome.runtime.sendMessage({ type: 'DZ23_ENABLE_FRAMES' }).catch(() => null);
  const { config, source } = await loadAppConfig();
  const enabled = config.providers.filter((provider) => provider.enabled && !provider.hidden);
  const requested = (params.get('sites') ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  const byId = new Map(enabled.map((provider) => [provider.id, provider]));
  const selected = requested.map((id) => byId.get(id)).filter(Boolean);
  state.providers = selected.length ? selected : enabled.filter((provider) => provider.supportIframe).slice(0, 3);
  if (!state.providers.length) {
    setStatus('Nenhum provedor selecionado.', 'error');
    return;
  }
  promptField.value = params.get('q') ?? '';
  const requestedColumns = Number(params.get('columns'));
  columns.value = String(Math.min(4, Math.max(1, Number.isFinite(requestedColumns) && requestedColumns > 0 ? requestedColumns : 2)));
  grid.dataset.columns = columns.value;
  state.providers.forEach(renderPanel);
  setStatus(`${state.providers.length} painéis · config ${source}`);
}

init().catch((error) => setStatus(`Falha ao carregar: ${error.message}`, 'error'));
