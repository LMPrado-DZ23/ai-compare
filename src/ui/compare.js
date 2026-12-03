import { PROVIDERS, displayName, getProvider } from '../core/catalog.js';
import { buildAnalysisInput, pickBestAnswer, isUsefulAnswer } from '../core/extract.js';
import { TEMPLATES, buildAnalysisPrompt, getTemplate } from '../core/prompts.js';
import { buildAgentSystem, sanitizeAgentIds } from '../core/agents.js';
import { buildTaskEmail, getTask } from '../core/scheduler.js';
import { plural } from '../core/ptbr.js';
import { getSession, requestJson } from '../core/account.js';
import {
  modeOptions,
  roleOptions,
  defaultRoles,
  createWebTransport,
  createJobWaiters,
  debateCheckpoint,
  readDebateCheckpoint,
  checkpointSummary,
  DEBATE_CHECKPOINT_KEY,
  createApiTransport,
  createRoutedTransport,
  parseOllamaModels,
  EXTRA_PARTICIPANTS,
  OLLAMA_DEFAULT,
  prepareDebate,
  debateToMarkdown,
  STAGE_LABELS,
  STATUS_LABELS,
  MODE_LABELS
} from '../core/debate-web.js';
import { runDebate } from '../plus/core/orchestrator.js';
import { callModel } from '../core/model-call.js';
import { participantId, profileIdFromParticipant, profileLabel, backendFingerprint, findDuplicateBackend } from '../core/api-profiles.js';
import { SELFTEST_PROMPT, VERDICT_HINTS, verdictFor, summarize, chunk } from '../core/selftest.js';

const SELFTEST_BATCH = 4;
const SELFTEST_LOAD_MS = 25000;
const SELFTEST_ANSWER_MS = 150000;
import { PROMPT_PACKS, TEMPLATES as PROMPT_LIBRARY } from '../plus/data/templates.js';
import {
  SETTINGS_DEFAULTS,
  getSettings,
  saveSettings,
  getApiKey,
  getApiProfiles,
  profileKeyStatus,
  getProfileSecret,
  saveRun,
  listRuns,
  deleteRun,
  clearRuns,
  toExportPayload,
  getFavorites,
  isFavorite,
  toggleFavoriteRun
} from '../core/store.js';

const $ = (id) => document.getElementById(id);

/** @type {{settings: any, selected: Set<string>, jobId: string|null, panels: Map<string, any>, run: any, analyzing: boolean}} */
const state = {
  settings: { ...SETTINGS_DEFAULTS },
  selected: new Set(),
  agents: [],
  jobId: null,
  panels: new Map(),
  run: null,
  analyzing: false,
  taskId: '',
  autoRan: false,
  ready: new Set(),
  readyInfo: new Map(),
  forceFrame: false,
  tabMode: new Set(),
  remote: null,
  debate: { running: false, signal: { aborted: false }, roles: new Map(), result: null, ollamaModels: [], profiles: [], chosenProfiles: new Set() }
};

/** Esperas dos jobs de painel do debate (inclui resultado que chega antes da espera). */
const jobWaiters = createJobWaiters();


function tabFallback(provider) {
  const fallback = document.createElement('div');
  fallback.className = 'panel-fallback';
  const text = document.createElement('p');
  text.textContent = 'Esta plataforma roda em aba. Ao comparar, ela abre sozinha e a resposta volta para este painel.';
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'ghost';
  open.textContent = 'Abrir agora';
  open.addEventListener('click', () => chrome.tabs.create({ url: provider.url, active: false }));
  fallback.append(text, open);
  return fallback;
}
function setStatus(text, tone = '') {
  const node = $('status');
  node.textContent = text;
  // "Pronto." sozinho no meio da tela é ruído: o original não mostra nada em repouso.
  node.dataset.idle = text === 'Pronto.' ? '1' : '0';
  if (tone) node.dataset.tone = tone;
  else delete node.dataset.tone;
}

function setHint(text) {
  const node = $('hint');
  if (node) node.textContent = text;
}

/* ------------------------------------------------------------------ chips */

function buildChips() {
  const host = $('chips');
  host.replaceChildren();
  for (const provider of PROVIDERS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip';
    button.dataset.provider = provider.id;
    button.textContent = displayName(provider);
    button.setAttribute('aria-pressed', String(state.selected.has(provider.id)));
    button.title = `${provider.region} · ${provider.type}`;
    button.addEventListener('click', () => {
      if (state.selected.has(provider.id)) {
        state.selected.delete(provider.id);
      } else {
        if (state.selected.size >= state.settings.maxPanels) {
          setStatus(`Máximo de ${state.settings.maxPanels} painéis. Desmarque um para escolher outro.`, 'error');
          return;
        }
        state.selected.add(provider.id);
      }
      button.setAttribute('aria-pressed', String(state.selected.has(provider.id)));
      buildPanels();
      if (!state.debate.running) buildDebateTeam();
    });
    host.append(button);
  }
}

/* ----------------------------------------------------------------- panels */

function selectedProviders() {
  return PROVIDERS.filter((provider) => state.selected.has(provider.id));
}

function frameSrc(provider, prompt) {
  if (provider.supportUrlQuery && prompt) {
    const separator = provider.url.includes('?') ? '&' : '?';
    return `${provider.url}${separator}q=${encodeURIComponent(prompt)}`;
  }
  return provider.url;
}

function buildPanels() {
  const host = $('panels');
  host.replaceChildren();
  state.panels.clear();

  const prompt = $('prompt').value.trim();
  const chosen = selectedProviders();
  const cols = Math.max(1, Math.min(state.settings.layoutCols || 3, chosen.length || 1));
  host.style.setProperty('--cols', String(cols));

  for (const provider of chosen) {
    const section = document.createElement('article');
    section.className = 'panel';
    section.dataset.provider = provider.id;

    const head = document.createElement('div');
    head.className = 'panel-head';
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.dataset.state = 'idle';
    dot.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'panel-name';
    name.textContent = provider.name;
    const stateLabel = document.createElement('span');
    stateLabel.className = 'panel-state';
    stateLabel.textContent = 'carregando';
    head.append(dot, name, stateLabel);

    const body = document.createElement('div');
    body.className = 'panel-body';
    body.style.flex = '1';
    body.style.display = 'flex';

    if (state.forceFrame || (state.settings.iframeMode && provider.embed !== false)) {
      const frame = document.createElement('iframe');
      frame.className = 'panel-frame';
      frame.src = frameSrc(provider, prompt);
      frame.title = `${provider.name} (embutido)`;
      // No autoteste todos os painéis precisam abrir, inclusive os fora da área visível.
      frame.loading = state.forceFrame ? 'eager' : 'lazy';
      frame.referrerPolicy = 'no-referrer';
      frame.addEventListener('load', () => {
        frame.dataset.loaded = '1';
        renderPanel(provider.id, { status: 'done' });
      });
      body.append(frame);
      setTimeout(() => {
        if (state.ready.has(provider.id) || state.forceFrame) return;
        state.tabMode.add(provider.id);
        body.replaceChildren(tabFallback(provider));
        const label = body.closest('.panel')?.querySelector('.panel-state');
        if (label) label.textContent = 'em aba';
      }, 12000);

      // Site pode recusar enquadramento (ou exigir login em aba de topo).
      // Depois de 12s sem load, oferece o plano B em vez de um quadro branco.
      const fallbackTimer = setTimeout(() => {
        // Página que já avisou que está viva (CS_READY) não perde o painel; no autoteste o
        // painel nunca é trocado pelo plano B, para o resultado medir o iframe.
        if (frame.dataset.loaded === '1' || state.forceFrame || state.readyInfo.has(provider.id)) return;
        frame.remove();
        const fallback = document.createElement('div');
        fallback.className = 'panel-fallback';
        const text = document.createElement('p');
        text.textContent = `${provider.name} não carregou embutido. Abra em uma aba: a resposta volta para este painel.`;
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'ghost';
        open.textContent = 'Abrir em aba';
        open.addEventListener('click', () => chrome.tabs.create({ url: provider.url, active: false }));
        fallback.append(text, open);
        body.append(fallback);
      }, 12000);
      frame.addEventListener('load', () => clearTimeout(fallbackTimer), { once: true });
    } else {
      state.tabMode.add(provider.id);
      body.append(tabFallback(provider));
    }

    const foot = document.createElement('div');
    foot.className = 'panel-foot';
    const info = document.createElement('span');
    info.textContent = '—';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'ghost';
    copy.textContent = 'Copiar';
    copy.disabled = true;
    copy.addEventListener('click', async () => {
      const panel = state.panels.get(provider.id);
      if (!panel?.text) return;
      await navigator.clipboard.writeText(panel.text);
      setStatus(`Resposta de ${provider.name} copiada.`, 'ok');
    });
    const shareLink = document.createElement('a');
    shareLink.className = 'ghost';
    shareLink.textContent = 'Link';
    shareLink.hidden = true;
    shareLink.target = '_blank';
    shareLink.rel = 'noopener';
    const openTab = document.createElement('button');
    openTab.type = 'button';
    openTab.className = 'ghost';
    openTab.textContent = 'Abrir em aba';
    openTab.addEventListener('click', () => chrome.tabs.create({ url: provider.url, active: false }));
    foot.append(info, shareLink, copy, openTab);

    section.append(head, body, foot);
    host.append(section);
    state.panels.set(provider.id, { dot, stateLabel, info, copy, shareLink, text: '', shareUrl: '', status: 'idle' });
  }

  updateAnalyzeButton();
}

function renderPanel(providerId, patch) {
  const panel = state.panels.get(providerId);
  if (!panel) return;
  Object.assign(panel, patch);
  const status = panel.status || 'idle';
  panel.dot.dataset.state = status;
  const labels = { idle: 'carregando', pending: 'na fila', running: 'enviando', capturing: 'capturando', done: 'Página carregada', error: 'falhou' };
  panel.stateLabel.textContent = labels[status] || status;
  if (panel.text) {
    panel.info.textContent = `${panel.text.length.toLocaleString('pt-BR')} caracteres`;
    panel.copy.disabled = false;
  } else if (panel.error) {
    panel.info.textContent = panel.error;
    panel.info.style.color = 'var(--err)';
  } else {
    panel.info.textContent = '—';
    panel.info.style.color = '';
  }
  if (panel.shareUrl && panel.shareLink) {
    panel.shareLink.href = panel.shareUrl;
    panel.shareLink.hidden = false;
  }
}

function updateAnalyzeButton() {
  const ready = [...state.panels.values()].some((panel) => panel.status === 'done' && isUsefulAnswer(panel.text));
  $('analyze').disabled = !ready || state.analyzing;
}

async function updateFavoriteButton() {
  const button = $('favorite');
  if (!state.run) {
    button.disabled = true;
    button.textContent = 'Favoritar';
    return;
  }
  button.disabled = false;
  const favorites = await getFavorites().catch(() => []);
  button.textContent = isFavorite(favorites, state.run.id) ? 'Favoritado' : 'Favoritar';
  button.setAttribute('aria-pressed', String(isFavorite(favorites, state.run.id)));
}

async function toggleRunFavorite() {
  if (!state.run) return;
  const result = await toggleFavoriteRun(state.run);
  $('favorite').textContent = result.active ? 'Favoritado' : 'Favoritar';
  $('favorite').setAttribute('aria-pressed', String(result.active));
  setStatus(result.active ? 'Execução salva nos favoritos.' : 'Execução removida dos favoritos.', 'ok');
}

/* ------------------------------------------------------------- comparison */

async function runComparison(mode = 'iframe') {
  if (state.debate.running) {
    setStatus('Há um debate em andamento usando os painéis. Pare o debate antes de comparar.', 'error');
    return;
  }
  const prompt = $('prompt').value.trim();
  if (!prompt) {
    setStatus('Escreva a pergunta antes de comparar.', 'error');
    $('prompt').focus();
    return;
  }
  const providers = selectedProviders();
  if (!providers.length) {
    setStatus('Selecione pelo menos uma plataforma.', 'error');
    return;
  }

  $('run').disabled = true;
  $('runTabs').disabled = true;
  setStatus(`Enviando para ${plural(providers.length, 'plataforma', 'plataformas')}…`);

  for (const provider of providers) renderPanel(provider.id, { status: 'pending', text: '', error: '' });

  const response = await chrome.runtime.sendMessage({
    type: 'RUN_ALL',
    prompt,
    providerIds: providers.map((provider) => provider.id),
    tabProviderIds: [...state.tabMode],
    iframeOnly: state.forceFrame,
    mode
  }).catch((error) => ({ ok: false, error: String(error?.message || error) }));

  if (!response?.ok) {
    setStatus(`Falha ao iniciar: ${response?.error || 'erro desconhecido'}`, 'error');
    $('run').disabled = false;
    $('runTabs').disabled = false;
    return;
  }

  state.jobId = response.jobId;
  state.run = {
    id: response.jobId,
    createdAt: Date.now(),
    prompt,
    templateId: $('template').value,
    agentIds: [...state.agents],
    panels: providers.map((provider) => ({
      providerId: provider.id,
      name: provider.name,
      status: 'pending',
      text: '',
      error: ''
    })),
    analysis: ''
  };
  setStatus('Rodando. As respostas aparecem conforme cada plataforma termina.');
  await updateFavoriteButton();
}

function onJobUpdate(message) {
  if (!state.jobId || message.jobId !== state.jobId) return;
  const provider = getProvider(message.providerId);
  if (!provider) return;

  renderPanel(message.providerId, {
    status: message.state,
    text: message.text || '',
    error: message.error || '',
    shareUrl: message.shareUrl || ''
  });

  if (state.run) {
    const entry = state.run.panels.find((panel) => panel.providerId === message.providerId);
    if (entry) {
      entry.status = message.state;
      // Resposta confirmada pelo content script pode ser curta ("ok", "Sim."): não descarta.
      const confirmed = message.state === 'done' ? String(message.text || '').trim() : '';
      entry.text = pickBestAnswer([message.text || entry.text]) || confirmed;
      entry.error = message.error || '';
      entry.shareUrl = message.shareUrl || '';
    }
  }

  const panels = [...state.panels.values()];
  const finished = panels.every((panel) => panel.status === 'done' || panel.status === 'error');
  if (finished) {
    $('run').disabled = false;
    $('runTabs').disabled = false;
    const done = panels.filter((panel) => panel.status === 'done').length;
    setStatus(`${done} de ${panels.length} responderam.`, done ? 'ok' : 'error');
    persistRun();
    if (state.taskId) sendTaskEmail().catch(() => {});
    if (state.remote?.requestId) sendRemoteResult().catch(() => {});
  }
  updateAnalyzeButton();
}

/** Devolve o resultado para a página do Remote Search, que cifra e envia. */
async function sendRemoteResult() {
  const panels = [...state.panels.entries()].map(([providerId, panel]) => ({
    providerId,
    name: panelName(providerId),
    status: panel.status,
    text: panel.text,
    error: panel.error
  }));
  await chrome.runtime.sendMessage({
    type: 'REMOTE_RESULT',
    requestId: state.remote.requestId,
    panels,
    analysis: state.run?.analysis || ''
  });
  setStatus('Resultado enviado ao celular.', 'ok');
}

/** @param {string} providerId */
function panelName(providerId) {
  return getProvider(providerId)?.name || providerId;
}

/** Envia o resumo da tarefa agendada para o e-mail do dono, via backend. */
async function sendTaskEmail() {
  const task = await getTask(state.taskId);
  if (!task || !task.email) return;

  const session = await getSession();
  if (!session?.token) {
    setStatus('Tarefa executada. Entre na conta DZ23 para receber o resumo por e-mail.');
    return;
  }

  const email = buildTaskEmail(task, {
    panels: state.run?.panels || [],
    analysis: state.run?.analysis || ''
  });

  try {
    await requestJson('/v1/notify', {
      method: 'POST',
      token: session.token,
      baseUrl: state.settings.backendBase,
      body: { to: task.email, subject: email.subject, text: email.text }
    });
    setStatus('Resumo enviado por e-mail.', 'ok');
  } catch (error) {
    setStatus(`Tarefa executada, mas o e-mail falhou: ${String(error?.message || error)}`, 'error');
  }
}

async function persistRun() {
  // Autoteste não vai para o histórico: é medição, não conversa.
  if (!state.run || !state.settings.recordHistory || state.selftest) return;
  try {
    await saveRun(state.run);
    const runs = await listRuns();
    const overflow = runs.length - state.settings.maxHistory;
    if (overflow > 0) {
      for (const run of runs.slice(state.settings.maxHistory)) await deleteRun(run.id);
    }
  } catch (error) {
    setStatus(`Resposta capturada, mas o histórico falhou: ${String(error?.message || error)}`, 'error');
  }
}

/* --------------------------------------------------------------- analysis */

function analysisInput() {
  return buildAnalysisInput(
    [...state.panels.entries()].map(([providerId, panel]) => ({
      name: getProvider(providerId)?.name || providerId,
      status: panel.status,
      text: panel.text,
      error: panel.error
    }))
  );
}

async function analyze() {
  if (state.analyzing) return;
  const apiKey = await getApiKey();
  const api = state.settings.api;
  if (!api.baseUrl || !api.model) {
    setStatus('Configure a URL e o modelo em Opções para usar a análise.', 'error');
    return;
  }

  const { text } = buildAnalysisPrompt($('template').value, analysisInput(), TEMPLATES);
  const agentSystem = buildAgentSystem(state.agents);
  const system = [api.system, agentSystem].filter(Boolean).join('\n\n');
  const output = $('analysisOutput');
  output.textContent = '';
  state.analyzing = true;
  updateAnalyzeButton();
  $('analysisHint').textContent = `Analisando com ${api.model}…`;

  const port = chrome.runtime.connect({ name: 'analyze' });
  port.onMessage.addListener(async (message) => {
    if (message.type === 'delta') {
      output.textContent = message.text;
      output.scrollTop = output.scrollHeight;
      return;
    }
    if (message.type === 'done') {
      output.textContent = message.text;
      state.analyzing = false;
      updateAnalyzeButton();
      $('analysisHint').textContent = `Analisado com ${api.model}.`;
      $('copyAnalysis').disabled = !message.text;
      if (state.run) {
        state.run.analysis = message.text;
        await persistRun();
      }
      return;
    }
    if (message.type === 'error') {
      state.analyzing = false;
      updateAnalyzeButton();
      $('analysisHint').textContent = 'A análise falhou.';
      setStatus(message.message, 'error');
    }
  });

  port.postMessage({
    type: 'start',
    request: {
      protocol: api.protocol,
      baseUrl: api.baseUrl,
      model: api.model,
      apiKey,
      system,
      messages: [{ role: 'user', content: text }],
      stream: true
    }
  });
}

/* ---------------------------------------------------------------- history */

async function openHistory() {
  const dialog = $('historyDialog');
  const host = $('historyList');
  host.replaceChildren();
  const runs = await listRuns().catch(() => []);
  if (!runs.length) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = 'Nenhuma comparação salva ainda.';
    host.append(empty);
  }
  for (const run of runs) {
    const item = document.createElement('div');
    item.className = 'history-item';
    const meta = document.createElement('div');
    meta.className = 'meta';
    const q = document.createElement('div');
    q.className = 'q';
    q.textContent = run.prompt;
    const when = document.createElement('div');
    when.className = 'hint';
    const done = (run.panels || []).filter((panel) => panel.status === 'done').length;
    when.textContent = `${new Date(run.createdAt).toLocaleString('pt-BR')} · ${plural(done, 'resposta', 'respostas')}`;
    meta.append(q, when);
    const load = document.createElement('button');
    load.type = 'button';
    load.className = 'ghost';
    load.textContent = 'Abrir';
    load.addEventListener('click', () => {
      $('prompt').value = run.prompt;
      $('analysisOutput').textContent = run.analysis || '';
      $('copyAnalysis').disabled = !run.analysis;
      dialog.close();
      setStatus('Execução carregada. Envie de novo para atualizar as respostas.');
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'danger';
    remove.textContent = 'Excluir';
    remove.addEventListener('click', async () => {
      await deleteRun(run.id);
      await openHistory();
    });
    item.append(meta, load, remove);
    host.append(item);
  }
  dialog.showModal();
}

async function exportHistory() {
  const runs = await listRuns().catch(() => []);
  const payload = toExportPayload({ settings: state.settings, runs });
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ai-compare-historico-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/* ------------------------------------------------------------------- init */

function fillTemplates() {
  const select = $('template');
  select.replaceChildren();
  for (const template of TEMPLATES) {
    const option = document.createElement('option');
    option.value = template.id;
    option.textContent = template.name;
    option.title = template.description;
    select.append(option);
  }
  select.value = state.settings.templateId;
  select.addEventListener('change', () => {
    state.settings.templateId = select.value;
  });
}

/* ----------------------------------------------------- debate e consenso */

function toggleDrawer(id) {
  for (const other of ['analysisDrawer', 'debateDrawer', 'libraryDrawer']) {
    if (other !== id) $(other).classList.remove('visible');
  }
  const drawer = $(id);
  drawer.classList.toggle('visible');
  if (drawer.classList.contains('visible')) drawer.open = true;
}

function fillDebateModes() {
  const select = $('debateMode');
  select.replaceChildren();
  for (const mode of modeOptions()) {
    const option = document.createElement('option');
    option.value = mode.id;
    option.textContent = mode.label;
    select.append(option);
  }
}

/** Participantes do debate: painéis web selecionados + API/Ollama marcados. */
function debateParticipants() {
  const list = selectedProviders().map((provider) => ({ id: provider.id, name: displayName(provider), modality: 'web' }));
  if ($('debateUseApi').checked && apiConfigured()) {
    list.push({ id: EXTRA_PARTICIPANTS.API, name: `API · ${state.settings.api.model}`, modality: 'api' });
  }
  for (const profile of state.debate.profiles) {
    if (state.debate.chosenProfiles.has(profile.id)) {
      list.push({ id: participantId(profile.id), name: `${profile.name} · ${profile.model}`, modality: 'api' });
    }
  }
  if ($('debateUseOllama').checked && $('ollamaModel').value) {
    list.push({ id: EXTRA_PARTICIPANTS.OLLAMA, name: `Ollama · ${$('ollamaModel').value}`, modality: 'local' });
  }
  return list;
}

function apiConfigured() {
  const api = state.settings.api || {};
  return Boolean(api.baseUrl && api.model);
}

async function renderProfileOptions() {
  const [profiles, keys] = await Promise.all([getApiProfiles().catch(() => []), profileKeyStatus().catch(() => ({}))]);
  state.debate.profiles = profiles;
  const host = $('debateProfiles');
  host.replaceChildren();
  for (const profile of profiles) {
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = state.debate.chosenProfiles.has(profile.id);
    box.disabled = state.debate.running;
    box.addEventListener('change', () => {
      if (box.checked) state.debate.chosenProfiles.add(profile.id);
      else state.debate.chosenProfiles.delete(profile.id);
      buildDebateTeam();
    });
    label.append(box, ` ${profileLabel(profile, keys[profile.id])}`);
    host.append(label);
  }
  host.hidden = profiles.length === 0;
}

function refreshApiOption() {
  const ok = apiConfigured();
  $('debateUseApi').disabled = !ok || state.debate.running;
  if (!ok) $('debateUseApi').checked = false;
  $('debateApiLabel').textContent = ok ? `Minha API (Configurações) · ${state.settings.api.model}` : 'Minha API — configure URL, modelo e chave em Configurações';
}

/** Pede a permissão de localhost (precisa de gesto do usuário) e lista os modelos do Ollama. */
async function enableOllama() {
  const hint = $('debateExtrasHint');
  const granted = await chrome.permissions.request({ origins: ['http://localhost/*'] }).catch(() => false);
  if (!granted) {
    $('debateUseOllama').checked = false;
    hint.textContent = 'Sem permissão para falar com o Ollama em localhost.';
    return;
  }
  hint.textContent = 'Procurando modelos no Ollama…';
  try {
    const response = await fetch('http://localhost:11434/api/tags');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const models = parseOllamaModels(await response.json());
    if (!models.length) throw new Error('nenhum modelo de chat instalado (ollama pull <modelo>)');
    state.debate.ollamaModels = models;
    const select = $('ollamaModel');
    select.replaceChildren();
    for (const name of models) {
      const option = document.createElement('option');
      option.value = name;
      option.textContent = name;
      select.append(option);
    }
    select.disabled = false;
    hint.textContent = `${plural(models.length, 'modelo local', 'modelos locais')} encontrado${models.length > 1 ? 's' : ''}.`;
  } catch (error) {
    $('debateUseOllama').checked = false;
    $('ollamaModel').disabled = true;
    hint.textContent = `Ollama indisponível em localhost:11434 (${String(error?.message || error)}).`;
  }
  buildDebateTeam();
}


function buildDebateTeam() {
  const host = $('debateTeam');
  host.replaceChildren();
  const providers = debateParticipants();
  const defaults = new Map(defaultRoles(providers.map((provider) => provider.id)).map((item) => [item.id, item.role]));
  for (const provider of providers) {
    const row = document.createElement('label');
    row.className = 'debate-member';
    const name = document.createElement('span');
    name.textContent = provider.name;
    name.title = provider.name;
    const select = document.createElement('select');
    select.setAttribute('aria-label', `Papel de ${provider.name}`);
    for (const role of roleOptions()) {
      const option = document.createElement('option');
      option.value = role;
      option.textContent = role;
      select.append(option);
    }
    select.value = state.debate.roles.get(provider.id) || defaults.get(provider.id);
    select.addEventListener('change', () => state.debate.roles.set(provider.id, select.value));
    select.disabled = state.debate.running;
    row.append(name, select);
    host.append(row);
  }
  if (providers.length < 2) {
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'O debate precisa de pelo menos 2 participantes (plataformas em Modelos, API ou Ollama).';
    host.append(hint);
  }
}

function debateLog(text, tone = '') {
  const item = document.createElement('li');
  item.textContent = text;
  if (tone) item.dataset.tone = tone;
  $('debateLog').append(item);
  item.scrollIntoView({ block: 'nearest' });
}

/** Manda um prompt para um único painel e devolve o id do job. */
async function sendToPanel(providerId, prompt) {
  renderPanel(providerId, { status: 'pending', text: '', error: '' });
  const response = await chrome.runtime.sendMessage({
    type: 'RUN_ALL',
    prompt,
    providerIds: [providerId],
    tabProviderIds: state.tabMode.has(providerId) ? [providerId] : [],
    mode: 'iframe'
  });
  if (!response?.ok) throw new Error(`${panelName(providerId)}: ${response?.error || 'falha ao enviar'}`);
  return response.jobId;
}

/** Espera a captura do painel; rejeita em erro ou tempo esgotado. */
function waitForPanel(jobId, providerId, timeoutMs) {
  return jobWaiters.wait(jobId, panelName(providerId), timeoutMs);
}

function onDebateJobUpdate(message) {
  const known = jobWaiters.update(message, {
    // Resultado de job do debate que chegou antes da espera: guarda e entrega depois.
    acceptUnknown: state.debate.running && message.jobId !== state.jobId
  });
  if (known) renderPanel(message.providerId, { status: message.state, text: message.text || '', error: message.error || '' });
  return known;
}

function setDebateRunning(running) {
  state.debate.running = running;
  $('debateStart').hidden = running;
  $('debateStop').hidden = !running;
  $('debateMode').disabled = running;
  $('debateUseOllama').disabled = running;
  $('ollamaModel').disabled = running || !state.debate.ollamaModels.length;
  if (running) $('debateUseApi').disabled = true;
  else refreshApiOption();
  $('debateRounds').disabled = running;
  $('debateReuse').disabled = running;
  $('run').disabled = running;
  for (const select of $('debateTeam').querySelectorAll('select')) select.disabled = running;
}

function stopDebate() {
  state.debate.signal.aborted = true;
  state.debate.onStop?.();
  jobWaiters.cancelAll('interrompido por você');
  debateLog('Parando…', 'error');
}

/** Participantes de um debate salvo, com os nomes que ele tinha. */
function resumeParticipants(resume) {
  return resume.debate.team.map((member) => ({
    id: member.id,
    name: resume.names[member.id] || panelName(member.id),
    modality: member.modality || 'web'
  }));
}

let checkpointWrites = Promise.resolve();

function saveDebateCheckpoint(debate, names, ollamaModel, backends) {
  checkpointWrites = checkpointWrites
    .then(() => chrome.storage.local.set({ [DEBATE_CHECKPOINT_KEY]: debateCheckpoint(debate, { names, ollamaModel, backends }) }))
    .catch(() => {});
  return checkpointWrites;
}

async function clearDebateCheckpoint() {
  await checkpointWrites;
  await chrome.storage.local.remove(DEBATE_CHECKPOINT_KEY).catch(() => {});
}

async function refreshResumeBox() {
  const stored = await chrome.storage.local.get(DEBATE_CHECKPOINT_KEY).catch(() => ({}));
  const raw = stored?.[DEBATE_CHECKPOINT_KEY];
  const checkpoint = readDebateCheckpoint(raw);
  if (raw && !checkpoint && !state.debate.running) await clearDebateCheckpoint();
  state.debate.checkpoint = checkpoint;
  $('debateResumeBox').hidden = !checkpoint || state.debate.running;
  if (checkpoint) $('debateResumeText').textContent = `Debate interrompido: "${checkpoint.debate.goal.slice(0, 80)}" — ${checkpointSummary(checkpoint)}.`;
}

async function startDebate(resume = null) {
  if (state.debate.running) return;
  const goal = resume ? resume.debate.goal : $('prompt').value.trim();
  if (!goal) {
    setStatus('Escreva a pergunta (o objetivo do debate) no campo de baixo.', 'error');
    $('prompt').focus();
    return;
  }
  const providers = resume ? resumeParticipants(resume) : debateParticipants();
  if (providers.length < 2) {
    setStatus('O debate precisa de pelo menos 2 participantes.', 'error');
    return;
  }
  const team = resume
    ? resume.debate.team
    : providers.map((provider, index) => ({
        id: provider.id,
        role: state.debate.roles.get(provider.id) || defaultRoles(providers.map((item) => item.id))[index].role,
        modality: provider.modality
      }));
  const mode = resume ? resume.debate.mode : $('debateMode').value;
  const maxRounds = resume ? resume.debate.maxRounds : Number($('debateRounds').value) || 2;
  const ollamaModel = resume ? resume.ollamaModel : $('ollamaModel').value;
  const captured =
    !resume && $('debateReuse').checked && state.run && state.run.prompt === goal
      ? state.run.panels.filter((panel) => panel.status === 'done' && isUsefulAnswer(panel.text))
      : [];

  let apiKey = '';
  if (team.some((member) => member.id === EXTRA_PARTICIPANTS.API)) {
    try {
      apiKey = await getApiKey();
    } catch (error) {
      setStatus(`Não consegui ler a chave da API: ${String(error?.message || error)}`, 'error');
      return;
    }
  }

  // Retomada com painéis web: abre os painéis do debate salvo antes de enviar.
  const webIds = team.filter((member) => (member.modality || 'web') === 'web').map((member) => member.id);
  if (resume && webIds.length) {
    state.selected = new Set(webIds);
    buildPanels();
    await waitUntil(() => webIds.every((id) => state.readyInfo.has(id)), 20000);
  }

  // Cada participante de API/local é congelado aqui (perfil + chave lidos uma vez):
  // apagar ou editar o perfil no meio do debate não troca quem está votando.
  const nameOf = (id) => providers.find((provider) => provider.id === id)?.name || id;
  const profilesNow = await getApiProfiles().catch(() => []);
  state.debate.profiles = profilesNow;
  const backends = {};
  for (const member of team) {
    if (member.id === EXTRA_PARTICIPANTS.API) {
      const api = state.settings.api;
      backends[member.id] = { protocol: api.protocol, baseUrl: api.baseUrl, model: api.model, apiKey };
    } else if (member.id === EXTRA_PARTICIPANTS.OLLAMA) {
      backends[member.id] = { protocol: OLLAMA_DEFAULT.protocol, baseUrl: OLLAMA_DEFAULT.baseUrl, model: ollamaModel, apiKey: '' };
    } else if (profileIdFromParticipant(member.id)) {
      const profile = profilesNow.find((item) => item.id === profileIdFromParticipant(member.id));
      if (!profile) {
        setStatus(`O perfil de API de "${nameOf(member.id)}" não existe mais.`, 'error');
        return;
      }
      backends[member.id] = { ...profile, apiKey: await getProfileSecret(profile.id) };
    }
  }
  const duplicate = findDuplicateBackend(Object.entries(backends).map(([id, backend]) => ({ ...backend, id })));
  if (duplicate) {
    setStatus(`${nameOf(duplicate[0].id)} e ${nameOf(duplicate[1].id)} usam o mesmo backend e modelo: seriam o mesmo votante duas vezes.`, 'error');
    return;
  }
  const fingerprints = Object.fromEntries(Object.entries(backends).map(([id, backend]) => [id, backendFingerprint(backend)]));
  if (resume) {
    const changed = Object.keys(fingerprints).find((id) => resume.backends[id] !== fingerprints[id]);
    if (changed) {
      setStatus(`${nameOf(changed)} mudou (URL ou modelo) desde que o debate começou: retomar trocaria quem vota. Descarte e comece de novo.`, 'error');
      return;
    }
  }

  let prepared;
  try {
    prepared = resume ? { debate: resume.debate, reused: 0 } : prepareDebate({ goal, team, mode, maxRounds, captured });
  } catch (error) {
    setStatus(`Debate não iniciou: ${String(error?.message || error)}`, 'error');
    return;
  }

  $('debateLog').replaceChildren();
  $('debateOutput').textContent = '';
  $('debateCopy').disabled = true;
  state.debate.signal = { aborted: false };
  state.debate.result = null;
  setDebateRunning(true);
  debateLog(`${MODE_LABELS[mode]} · ${plural(team.length, 'participante', 'participantes')} · até ${plural(maxRounds, 'rodada', 'rodadas')}.`);
  if (prepared.reused) debateLog(`${plural(prepared.reused, 'resposta capturada reaproveitada', 'respostas capturadas reaproveitadas')} como proposta.`);
  setStatus('Debate em andamento. Os painéis recebem cada etapa em sequência.');

  const names = Object.fromEntries(providers.map((provider) => [provider.id, provider.name]));
  const logSend = (request) =>
    debateLog(`R${request.round} · ${STAGE_LABELS[request.stage] || request.stage} → ${names[request.agentId]}${request.correction ? ' (pedido de correção do JSON)' : ''}`);
  // "Parar" corta também a chamada de API/Ollama em andamento, não só a espera dos painéis.
  const controller = new AbortController();
  const stopped = new Promise((_, reject) => {
    state.debate.onStop = () => {
      controller.abort();
      reject(new Error('interrompido por você'));
    };
  });
  stopped.catch(() => {});
  const routes = {};
  if (team.some((member) => member.id === EXTRA_PARTICIPANTS.API)) {
    const frozen = backends[EXTRA_PARTICIPANTS.API];
    const call = createApiTransport((prompt) =>
      callModel({ protocol: frozen.protocol, baseUrl: frozen.baseUrl, model: frozen.model, apiKey: frozen.apiKey, prompt, timeoutMs: 180000, signal: controller.signal })
    );
    routes[EXTRA_PARTICIPANTS.API] = (request) => {
      logSend(request);
      return Promise.race([call(request), stopped]);
    };
  }
  if (team.some((member) => member.id === EXTRA_PARTICIPANTS.OLLAMA)) {
    const model = ollamaModel;
    const call = createApiTransport((prompt) =>
      callModel({ protocol: OLLAMA_DEFAULT.protocol, baseUrl: OLLAMA_DEFAULT.baseUrl, model, apiKey: '', prompt, timeoutMs: 300000, signal: controller.signal })
    );
    routes[EXTRA_PARTICIPANTS.OLLAMA] = (request) => {
      logSend(request);
      return Promise.race([call(request), stopped]);
    };
  }
  for (const member of team) {
    const profileId = profileIdFromParticipant(member.id);
    if (!profileId) continue;
    const frozen = backends[member.id];
    const call = createApiTransport((prompt) =>
      callModel({
        protocol: frozen.protocol,
        baseUrl: frozen.baseUrl,
        model: frozen.model,
        apiKey: frozen.apiKey,
        prompt,
        timeoutMs: 180000,
        signal: controller.signal
      })
    );
    routes[member.id] = (request) => {
      logSend(request);
      return Promise.race([call(request), stopped]);
    };
  }
  const webTransport = createWebTransport({
    send: sendToPanel,
    waitFor: waitForPanel,
    onSend: logSend
  });
  const transport = createRoutedTransport(routes, (request) => Promise.race([webTransport(request), stopped]));

  let result = null;
  let latest = prepared.debate;
  try {
    result = await runDebate({
      goal,
      team,
      mode,
      maxRounds,
      transport,
      debate: prepared.debate,
      signal: state.debate.signal,
      onEvent: (event) => {
        if (event.debate) {
          latest = event.debate;
          // Só estado em andamento é ponto de retomada (o evento final "aborted" não sobrescreve).
          if (latest.status === 'RUNNING') saveDebateCheckpoint(latest, names, ollamaModel, fingerprints);
        }
        if (event.type === 'transport-error') debateLog(`Falha em ${names[event.agentId] || event.agentId}: ${event.message}`, 'error');
        if (event.type === 'invalid') debateLog(`${names[event.agentId] || event.agentId} respondeu fora do formato: ${event.message}`, 'error');
        if (event.type === 'stage' && event.status === 'RUNNING') {
          debateLog(`Etapa: ${STAGE_LABELS[event.stage] || event.stage} (rodada ${event.round})`);
        }
      }
    });
  } catch (error) {
    debateLog(`Debate interrompido: ${String(error?.message || error)}`, 'error');
    // Falhou no meio: guarda a trilha até onde foi, marcada como interrompida.
    result = { ...latest, status: 'ABORTED', failure: String(error?.message || error) };
  }

  setDebateRunning(false);
  // Terminou de verdade: não há o que retomar. Interrompido fica salvo para retomar.
  if (result && result.status !== 'ABORTED') await clearDebateCheckpoint();
  refreshResumeBox();
  state.debate.result = result;
  const markdown = debateToMarkdown(result, names);
  $('debateOutput').textContent = markdown;
  $('debateCopy').disabled = false;
  // Concluído sem votação só é "bom" se não ficou bloqueante aberta.
  const good = result.status === 'CONSENSUS' || (result.status === 'COMPLETED' && !result.openBlocking);
  debateLog(
    `Resultado: ${STATUS_LABELS[result.status] || result.status}${Number.isFinite(result.agreement) ? ` · ${result.agreement}% de concordância` : ''}`,
    good ? 'ok' : result.status === 'ABORTED' ? 'error' : ''
  );
  setStatus(`Debate encerrado: ${STATUS_LABELS[result.status] || result.status}.`, good ? 'ok' : '');
  await persistDebate(goal, result, markdown);
}

async function persistDebate(goal, result, markdown) {
  if (!state.settings.recordHistory) return;
  const summary = {
    mode: result.mode,
    status: result.status,
    agreement: Number.isFinite(result.agreement) ? result.agreement : null,
    rounds: result.round,
    team: result.team,
    synthesis: result.synthesis || '',
    markdown
  };
  if (state.run && state.run.prompt === goal) {
    state.run.debate = summary;
  } else {
    state.run = {
      id: `debate_${Date.now()}`,
      createdAt: Date.now(),
      prompt: goal,
      templateId: $('template').value,
      agentIds: [],
      panels: result.team.map((member) => ({ providerId: member.id, name: member.id, status: 'done', text: '', error: '' })),
      analysis: '',
      debate: summary
    };
  }
  await persistRun();
}

/* --------------------------------------------------- biblioteca de prompts */

function buildLibrary() {
  const host = $('libraryList');
  host.replaceChildren();
  const sections = [
    { title: 'Modos de raciocínio', items: PROMPT_PACKS },
    { title: 'Modelos prontos', items: PROMPT_LIBRARY }
  ];
  for (const section of sections) {
    const group = document.createElement('section');
    group.className = 'library-group';
    const heading = document.createElement('h3');
    heading.textContent = section.title;
    group.append(heading);
    for (const item of section.items) {
      const row = document.createElement('div');
      row.className = 'library-item';
      const text = document.createElement('p');
      text.textContent = item.title;
      const small = document.createElement('small');
      small.textContent = item.summary || item.group || '';
      text.append(small);
      const use = document.createElement('button');
      use.type = 'button';
      use.className = 'ghost';
      use.textContent = 'Usar';
      use.addEventListener('click', () => {
        const current = $('prompt').value.trim();
        // O campo da pergunta é de uma linha: o modo entra antes da pergunta, separado por espaço.
        $('prompt').value = `${item.prompt} ${current}`.trim();
        $('prompt').focus();
        setStatus(`"${item.title}" aplicado à pergunta.`, 'ok');
      });
      row.append(text, use);
      group.append(row);
    }
    host.append(group);
  }
}

/* ------------------------------------------- autoteste: todas em iframe */

function waitUntil(check, timeoutMs, stepMs = 500) {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (check() || Date.now() - started >= timeoutMs) return resolve(check());
      setTimeout(tick, stepMs);
    };
    tick();
  });
}

function renderSelfTest(results, done) {
  const body = $('selftestRows');
  body.replaceChildren();
  for (const item of results) {
    const tr = document.createElement('tr');
    tr.dataset.verdict = item.verdict;
    for (const value of [item.name, item.verdict, item.frameLoaded ? 'sim' : 'não', item.hasComposer ? 'sim' : 'não', item.preview || item.error || '—']) {
      const td = document.createElement('td');
      td.textContent = String(value);
      tr.append(td);
    }
    tr.title = VERDICT_HINTS[item.verdict] || '';
    body.append(tr);
  }
  const sum = summarize(results);
  $('selftestSummary').textContent = `${done ? 'Concluído' : 'Em andamento'}: ${sum.approved} de ${sum.total} aprovadas em iframe.`;
}

function downloadSelfTest(report) {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ai-compare-autoteste-iframe-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Abre as plataformas em lotes, sempre embutidas, envia a pergunta-teste e registra a prova. */
async function runSelfTest(providerIds = null) {
  if (state.debate.running || state.selftest) return;
  const targets = providerIds ? PROVIDERS.filter((provider) => providerIds.includes(provider.id)) : PROVIDERS;
  const previous = new Set(state.selected);
  const previousPrompt = $('prompt').value;
  const results = [];
  const batches = chunk(targets, SELFTEST_BATCH);
  try {
    state.selftest = true;
    state.forceFrame = true;
    $('selftestDialog').showModal();
    renderSelfTest(results, false);
    for (const [index, batch] of batches.entries()) {
      setStatus(`Autoteste: lote ${index + 1} de ${batches.length} — ${batch.map((provider) => provider.name).join(', ')}`);
      state.selected = new Set(batch.map((provider) => provider.id));
      state.ready.clear();
      state.readyInfo.clear();
      state.tabMode.clear();
      state.run = null;
      state.jobId = null;
      $('prompt').value = '';
      buildPanels();
      await waitUntil(() => batch.every((provider) => state.readyInfo.has(provider.id)), SELFTEST_LOAD_MS);
      const loaded = new Map(
        batch.map((provider) => [provider.id, document.querySelector(`.panel[data-provider="${provider.id}"] iframe`)?.dataset.loaded === '1'])
      );
      const started = Date.now();
      $('prompt').value = SELFTEST_PROMPT;
      await runComparison('iframe');
      await waitUntil(
        () => Boolean(state.run) && state.run.panels.every((panel) => panel.status === 'done' || panel.status === 'error'),
        SELFTEST_ANSWER_MS
      );
      for (const provider of batch) {
        const entry = state.run?.panels.find((panel) => panel.providerId === provider.id) || {};
        const ready = state.readyInfo.get(provider.id) || null;
        const frameNow = document.querySelector(`.panel[data-provider="${provider.id}"] iframe`)?.dataset.loaded === '1';
        const probe = { frameLoaded: loaded.get(provider.id) || frameNow || Boolean(ready), ready, status: entry.status || 'pending', text: entry.text || '', error: entry.error || '' };
        results.push({
          id: provider.id,
          name: provider.name,
          url: provider.url,
          verdict: verdictFor(probe),
          frameLoaded: probe.frameLoaded,
          hasComposer: Boolean(ready?.hasComposer),
          finalHref: ready?.href || '',
          status: probe.status,
          chars: probe.text.length,
          preview: probe.text.slice(0, 160),
          error: probe.error,
          durationMs: Date.now() - started
        });
      }
      renderSelfTest(results, false);
    }
  } finally {
    const report = {
      format: 'ai-compare-autoteste-iframe/v1',
      checkedAt: new Date().toISOString(),
      version: chrome.runtime.getManifest().version,
      prompt: SELFTEST_PROMPT,
      summary: summarize(results),
      results
    };
    state.selftestReport = report;
    renderSelfTest(results, true);
    state.selftest = false;
    state.forceFrame = false;
    state.selected = previous;
    state.run = null;
    state.jobId = null;
    $('prompt').value = previousPrompt;
    buildPanels();
    setStatus(`Autoteste concluído: ${report.summary.approved} de ${report.summary.total} aprovadas em iframe. Relatório baixado.`, report.summary.approved === report.summary.total ? 'ok' : 'error');
    downloadSelfTest(report);
  }
}

async function init() {
  state.settings = await getSettings();
  state.selected = new Set(state.settings.enabledProviders.slice(0, state.settings.maxPanels));

  const params = new URLSearchParams(location.search);
  const providersParam = params.get('providers');
  if (providersParam) {
    const ids = providersParam
      .split(',')
      .map((id) => id.trim())
      .filter((id) => getProvider(id));
    if (ids.length) state.selected = new Set(ids.slice(0, state.settings.maxPanels));
  }
  state.agents = sanitizeAgentIds((params.get('agents') || '').split(',').map((id) => id.trim()));
  state.taskId = String(params.get('task') || '');
  const remotePair = params.get('remote');
  const remoteRequest = params.get('requestId');
  state.remote = remotePair && remoteRequest ? { pairId: remotePair, requestId: remoteRequest } : null;

  fillTemplates();

  // DNR tem que estar ativa ANTES de criar os iframes — senão o primeiro load
  // bate no XFO/CSP e o painel fica com a página de erro do Chrome.
  await chrome.runtime.sendMessage({ type: 'REGISTER_COMPARE' }).catch(() => null);
  const prepared = await chrome.runtime.sendMessage({ type: 'PREPARE_TAB' }).catch(() => null);
  if (!prepared?.ok) {
    setStatus('Sem permissão para liberar enquadramento nesta aba; as plataformas vão abrir em abas.', 'error');
  }

  buildChips();
  buildPanels();
  fillDebateModes();
  buildDebateTeam();
  buildLibrary();

  const presetPrompt = params.get('q');
  if (presetPrompt) {
    $('prompt').value = presetPrompt;
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'PANEL_READY') {
      // Quadro interno do site (depth > 1) não fala pelo painel.
      if (Number(message.depth) > 1) return false;
      const before = state.readyInfo.get(message.providerId);
      state.readyInfo.set(message.providerId, {
        hasComposer: Boolean(message.hasComposer) || Boolean(before?.hasComposer),
        contentLen: Math.max(Number(message.contentLen) || 0, before?.contentLen || 0),
        href: String(message.href || '')
      });
      if (message.hasComposer || Number(message.contentLen) > 80) state.ready.add(message.providerId);
      return false;
    }
    if (message?.type === 'JOB_UPDATE' && !onDebateJobUpdate(message)) onJobUpdate(message);
    return false;
  });

  $('composer').addEventListener('submit', (event) => {
    event.preventDefault();
    runComparison('iframe');
  });
  $('layoutToggle').addEventListener('click', async () => {
    const next = ((state.settings.layoutCols || 3) % 4) + 1;
    state.settings = await saveSettings({ layoutCols: next });
    buildPanels();
    setStatus(next === 1 ? 'Layout: 1 coluna.' : `Layout: ${next} colunas.`);
  });
  $('expandToggle').addEventListener('click', () => {
    const panel = $('modelsPanel');
    panel.hidden = !panel.hidden;
  });
  $('refreshPanels').addEventListener('click', () => {
    for (const frame of document.querySelectorAll('#panels iframe')) frame.src = frame.src;
    setStatus('Plataformas recarregadas.');
  });
  $('modelsToggle').addEventListener('click', () => {
    const panel = $('modelsPanel');
    panel.hidden = !panel.hidden;
  });
  $('analysisToggle').addEventListener('click', () => toggleDrawer('analysisDrawer'));
  $('libraryToggle').addEventListener('click', () => toggleDrawer('libraryDrawer'));
  $('debateUseApi').addEventListener('change', buildDebateTeam);
  $('debateUseOllama').addEventListener('change', () => {
    if ($('debateUseOllama').checked) enableOllama();
    else {
      $('ollamaModel').disabled = true;
      buildDebateTeam();
    }
  });
  $('ollamaModel').addEventListener('change', buildDebateTeam);
  $('debateResume').addEventListener('click', (event) => {
    event.preventDefault();
    if (!state.debate.checkpoint) return;
    $('debateResumeBox').hidden = true;
    startDebate(state.debate.checkpoint).catch((error) => {
      setDebateRunning(false);
      setStatus(`Não consegui retomar: ${String(error?.message || error)}`, 'error');
    });
  });
  $('debateDiscard').addEventListener('click', async (event) => {
    event.preventDefault();
    await clearDebateCheckpoint();
    refreshResumeBox();
  });
  $('debateToggle').addEventListener('click', () => {
    refreshResumeBox();
    renderProfileOptions().then(buildDebateTeam);
    refreshApiOption();
    buildDebateTeam();
    toggleDrawer('debateDrawer');
  });
  $('debateStart').addEventListener('click', (event) => {
    event.preventDefault();
    startDebate().catch((error) => {
      setDebateRunning(false);
      setStatus(`Debate interrompido por erro inesperado: ${String(error?.message || error)}`, 'error');
    });
  });
  $('debateStop').addEventListener('click', (event) => {
    event.preventDefault();
    stopDebate();
  });
  $('debateCopy').addEventListener('click', async (event) => {
    event.preventDefault();
    await navigator.clipboard.writeText($('debateOutput').textContent || '');
    setStatus('Relatório do debate copiado.', 'ok');
  });
  $('accountButton').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('runTabs').addEventListener('click', () => runComparison('tabs'));
  $('runSelfTest').addEventListener('click', () => runSelfTest());
  $('closeSelftest').addEventListener('click', () => $('selftestDialog').close());
  $('downloadSelftest').addEventListener('click', () => state.selftestReport && downloadSelfTest(state.selftestReport));
  $('analyze').addEventListener('click', analyze);
  $('favorite').addEventListener('click', toggleRunFavorite);
  $('copyAnalysis').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('analysisOutput').textContent || '');
    setStatus('Análise copiada.', 'ok');
  });
  $('openOptions').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('openHistory').addEventListener('click', openHistory);
  $('closeHistory').addEventListener('click', () => $('historyDialog').close());
  $('exportHistory').addEventListener('click', exportHistory);
  $('clearHistory').addEventListener('click', async () => {
    await clearRuns();
    await openHistory();
  });

  $('prompt').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      runComparison('iframe');
    }
  });

  const provider = getProvider([...state.selected][0]);
  setHint(provider ? `${plural(state.selected.size, 'plataforma', 'plataformas')} · Ctrl+Enter envia` : 'Ctrl+Enter envia');
  window.addEventListener('beforeunload', () => {
    chrome.runtime.sendMessage({ type: 'RELEASE_TAB' }).catch(() => null);
  });

  // ?selftest=all ou ?selftest=chatgpt,claude: autoteste de iframe direto pela URL.
  const selftestParam = params.get('selftest');
  if (selftestParam) {
    const ids = selftestParam === 'all' ? null : selftestParam.split(',').map((id) => id.trim()).filter((id) => getProvider(id));
    setTimeout(() => runSelfTest(ids), 800);
  }

  // Modo tarefa agendada e modo remoto: roda sozinho assim que os painéis carregarem.
  if (state.taskId || state.remote?.requestId) {
    setTimeout(() => {
      if (state.autoRan) return;
      state.autoRan = true;
      runComparison('iframe');
    }, 1500);
  }
}

init().catch((error) => setStatus(`Falha ao iniciar: ${String(error?.message || error)}`, 'error'));
