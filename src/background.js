/**
 * Service worker.
 *
 * Responsabilidades:
 *  - distribuir um prompt para as plataformas escolhidas (iframe ou aba)
 *  - recolher progresso/resposta e repassar para a pagina de comparacao
 *  - liberar enquadramento (XFO/CSP) SO na aba da comparacao e SO em sub_frame
 *  - executar a analise BYOK e devolver o stream para a UI
 *
 * Jobs vivem em chrome.storage.session: o service worker pode morrer entre
 * mensagens e o job nao pode se perder.
 */

import { PROVIDERS, getProvider } from './core/catalog.js';
import { getTasks, isDue, markTaskRun } from './core/scheduler.js';
// Import estatico de proposito: o Chrome proibe import dinamico em service worker.
import { buildRequest, readSse, extractFullText, describeError, redactSecrets, streamSafeText } from './core/analyze.js';

const JOB_TTL_MS = 15 * 60 * 1000;
const SESSION = chrome.storage.session;

/** @type {{jobs: Record<string, any>, compareTabId: number|null}} */
let state = { jobs: {}, compareTabId: null };
let hydrated = null;

async function hydrate() {
  if (hydrated) return hydrated;
  hydrated = (async () => {
    if (!SESSION) return state;
    const stored = await SESSION.get(['jobs', 'compareTabId']);
    state = {
      jobs: stored?.jobs && typeof stored.jobs === 'object' ? stored.jobs : {},
      compareTabId: Number.isFinite(stored?.compareTabId) ? stored.compareTabId : null
    };
    return state;
  })();
  return hydrated;
}

async function persist() {
  if (!SESSION) return;
  await SESSION.set({ jobs: state.jobs, compareTabId: state.compareTabId });
}

function pruneJobs() {
  const now = Date.now();
  for (const [id, job] of Object.entries(state.jobs)) {
    if (now - Number(job.createdAt || 0) > JOB_TTL_MS) delete state.jobs[id];
  }
}

function ruleIdBase(tabId) {
  return 100000 + (Math.abs(Number(tabId)) % 100000) * 100;
}

/** Libera enquadramento apenas na aba da comparacao e apenas em sub_frame. */
async function prepareTab(tabId) {
  if (!Number.isFinite(tabId)) return { ok: false, reason: 'tab invalida' };
  const base = ruleIdBase(tabId);
  const spoofProviders = PROVIDERS.filter((provider) => provider.spoofNavigation);

  const rules = PROVIDERS.map((provider, index) => ({
    id: base + index,
    priority: 1,
    action: {
      type: 'modifyHeaders',
      responseHeaders: [
        { header: 'x-frame-options', operation: 'remove' },
        { header: 'content-security-policy', operation: 'remove' }
      ]
    },
    condition: {
      tabIds: [tabId],
      resourceTypes: ['sub_frame'],
      requestDomains: [new URL(provider.origin).hostname]
    }
  }));

  // Alguns sites recusam iframe só por causa dos cabeçalhos Sec-Fetch-*;
  // para eles a requisição parece uma navegação normal (mesma tática do alvo).
  for (const [index, provider] of spoofProviders.entries()) {
    rules.push({
      id: base + 50 + index,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [
          { header: 'Sec-Fetch-Dest', operation: 'set', value: 'document' },
          { header: 'Sec-Fetch-Site', operation: 'set', value: 'same-origin' },
          { header: 'Sec-Fetch-Mode', operation: 'set', value: 'navigate' },
          { header: 'Sec-Fetch-User', operation: 'set', value: '?1' },
          { header: 'Upgrade-Insecure-Requests', operation: 'set', value: '1' }
        ]
      },
      condition: {
        tabIds: [tabId],
        resourceTypes: ['sub_frame'],
        requestDomains: [new URL(provider.origin).hostname]
      }
    });
  }

  const existing = await chrome.declarativeNetRequest.getSessionRules();
  const stale = existing.map((rule) => rule.id).filter((id) => id >= base && id < base + 100);
  if (stale.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: stale });
  await chrome.declarativeNetRequest.updateSessionRules({ addRules: rules });
  return { ok: true, rules: rules.length, scope: 'sub_frame', tabId };
}

async function releaseTab(tabId) {
  const base = ruleIdBase(tabId);
  // Alguns sites recusam iframe só por causa dos cabeçalhos Sec-Fetch-*;
  // para eles a requisição parece uma navegação normal (mesma tática do alvo).
  for (const [index, provider] of spoofProviders.entries()) {
    rules.push({
      id: base + 50 + index,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [
          { header: 'Sec-Fetch-Dest', operation: 'set', value: 'document' },
          { header: 'Sec-Fetch-Site', operation: 'set', value: 'same-origin' },
          { header: 'Sec-Fetch-Mode', operation: 'set', value: 'navigate' },
          { header: 'Sec-Fetch-User', operation: 'set', value: '?1' },
          { header: 'Upgrade-Insecure-Requests', operation: 'set', value: '1' }
        ]
      },
      condition: {
        tabIds: [tabId],
        resourceTypes: ['sub_frame'],
        requestDomains: [new URL(provider.origin).hostname]
      }
    });
  }

  const existing = await chrome.declarativeNetRequest.getSessionRules();
  const stale = existing.map((rule) => rule.id).filter((id) => id >= base && id < base + 100);
  if (stale.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: stale });
}

/**
 * Avisa a UI. A pagina de comparacao e uma pagina de extensao, nao um content
 * script: `tabs.sendMessage` nao a alcanca. `runtime.sendMessage` entrega em
 * todos os contextos da extensao e cada pagina filtra pelo jobId.
 */
async function notifyCompare(message) {
  try {
    await chrome.runtime.sendMessage(message);
  } catch {
    /* nenhuma pagina aberta */
  }
}

function providerConfig(provider) {
  return {
    origin: provider.origin,
    steps: provider.steps,
    capture: provider.capture,
    share: provider.share || null,
    supportUrlQuery: provider.supportUrlQuery
  };
}

/**
 * Uma unica mensagem para todos os frames da aba: cada frame reconhece a
 * plataforma pela propria origem e executa so a parte dele.
 */
async function broadcastJob(job, onlyIds = null) {
  const tabId = state.compareTabId;
  if (!Number.isFinite(tabId)) return;
  const configs = {};
  const ids = onlyIds || Object.keys(job.panels);
  for (const providerId of ids) {
    const provider = getProvider(providerId);
    if (provider) configs[providerId] = providerConfig(provider);
  }
  if (!Object.keys(configs).length) return;
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'CS_RUN',
      jobId: job.id,
      prompt: job.prompt,
      configs,
      limits: { captureMs: 150000, stableRounds: 2, pollMs: 900 }
    });
  } catch {
    /* nenhum content script pronto ainda; o HELLO cobre o caso */
  }
}

async function createJob(prompt, providerIds) {
  const ids = (Array.isArray(providerIds) ? providerIds : []).filter((id) => getProvider(id));
  if (!ids.length) throw new Error('nenhuma plataforma selecionada');
  const text = String(prompt || '').trim();
  if (!text) throw new Error('prompt vazio');

  const id = `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const panels = {};
  for (const providerId of ids) {
    panels[providerId] = { state: 'pending', started: false, text: '', error: '' };
  }
  state.jobs[id] = { id, prompt: text, createdAt: Date.now(), panels, status: 'running' };
  pruneJobs();
  await persist();
  return state.jobs[id];
}

async function openProviderTabs(prompt, providerIds) {
  let opened = 0;
  for (const providerId of providerIds) {
    const provider = getProvider(providerId);
    if (!provider) continue;
    const url = provider.supportUrlQuery ? `${provider.url}?q=${encodeURIComponent(prompt)}` : provider.url;
    await chrome.tabs.create({ url, active: false });
    opened += 1;
  }
  return { ok: true, opened };
}

/**
 * Analise BYOK em streaming. O resultado volta pelo port aberto pela UI.
 * @param {chrome.runtime.Port} port
 * @param {any} request
 */
async function runAnalysis(port, request) {
  let built;
  // Mesma regra das chamadas do debate: chave nunca vai em http para host remoto.
  try {
    const target = new URL(String(request.baseUrl || ''));
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
    if (request.apiKey && target.protocol !== 'https:' && !(target.protocol === 'http:' && local)) {
      port.postMessage({ type: 'error', message: 'URL sem https: a chave não é enviada em texto puro para host remoto' });
      return;
    }
  } catch {
    /* URL inválida: buildRequest recusa abaixo */
  }
  try {
    built = buildRequest({
      protocol: request.protocol,
      baseUrl: request.baseUrl,
      model: request.model,
      apiKey: request.apiKey,
      system: request.system,
      messages: request.messages,
      stream: request.stream !== false
    });
  } catch (error) {
    port.postMessage({ type: 'error', message: error.message });
    return;
  }

  const controller = new AbortController();
  // Padrão 90 s; o debate com modelo local pede mais (até 5 min).
  const timeoutMs = Math.min(Math.max(Number(request.timeoutMs) || 90000, 10000), 300000);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // Provedor que ecoa a chave (no erro ou na resposta) não a leva para a tela.
  const secrets = [request.apiKey];
  const redact = (value) => redactSecrets(value, secrets);
  try {
    const response = await fetch(built.url, { ...built.init, signal: controller.signal });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      port.postMessage({ type: 'error', message: describeError(response.status, detail, secrets) });
      return;
    }
    if (request.stream === false || !response.body) {
      const data = await response.json();
      port.postMessage({ type: 'done', text: redact(extractFullText(request.protocol, data)) });
      return;
    }
    // A chave pode vir partida entre pedaços: os últimos caracteres ficam retidos até
    // completar (streamSafeText); só o texto acumulado e já ocultado vai para a tela.
    let shown = '';
    const text = await readSse(response.body, request.protocol, (_chunk, full) => {
      const safe = streamSafeText(full, secrets);
      if (safe === shown) return;
      shown = safe;
      port.postMessage({ type: 'delta', text: safe });
    });
    port.postMessage({ type: 'done', text: redact(text) });
  } catch (error) {
    port.postMessage({
      type: 'error',
      message: error?.name === 'AbortError' ? `Chamada excedeu ${Math.round(timeoutMs / 1000)}s` : redact(String(error?.message || error))
    });
  } finally {
    clearTimeout(timer);
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'analyze') return;
  port.onMessage.addListener((message) => {
    if (message?.type !== 'start') return;
    runAnalysis(port, message.request).catch((error) => {
      port.postMessage({ type: 'error', message: String(error?.message || error) });
    });
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    await hydrate();
    switch (message?.type) {
      case 'REGISTER_COMPARE': {
        state.compareTabId = sender.tab?.id ?? message.tabId ?? null;
        await persist();
        sendResponse({ ok: true, tabId: state.compareTabId });
        return;
      }
      case 'PREPARE_TAB': {
        sendResponse(await prepareTab(sender.tab?.id ?? message.tabId));
        return;
      }
      case 'RELEASE_TAB': {
        await releaseTab(sender.tab?.id ?? message.tabId);
        sendResponse({ ok: true });
        return;
      }
      case 'RUN_ALL': {
        const job = await createJob(message.prompt, message.providerIds);
        sendResponse({ ok: true, jobId: job.id, panels: job.panels });
        const ids = Object.keys(job.panels);
        const requestedTabs = Array.isArray(message.tabProviderIds) ? message.tabProviderIds : [];
        // iframeOnly: autoteste de embutido. Nunca cai para aba, mesmo que o catálogo marque embed:false.
        const tabIds = message.iframeOnly ? [] : ids.filter((id) => requestedTabs.includes(id) || getProvider(id)?.embed === false);
        const frameIds = ids.filter((id) => !tabIds.includes(id));
        if (message.mode === 'tabs') {
          await openProviderTabs(job.prompt, ids);
        } else {
          if (frameIds.length) setTimeout(() => { broadcastJob(job, frameIds).catch(() => {}); }, 150);
          if (tabIds.length) await openProviderTabs(job.prompt, tabIds);
        }
        return;
      }
      case 'OPEN_TABS': {
        const job = state.jobs[message.jobId];
        const ids = job ? Object.keys(job.panels) : message.providerIds;
        sendResponse(await openProviderTabs(job?.prompt || '', ids));
        return;
      }
      case 'CS_READY': {
        const readyProvider = PROVIDERS.find((item) => message.href && message.href.startsWith(item.origin));
        if (readyProvider) {
          await notifyCompare({
            type: 'PANEL_READY',
            providerId: readyProvider.id,
            hasComposer: Boolean(message.hasComposer),
            contentLen: Number(message.contentLen) || 0,
            href: String(message.href || '').slice(0, 300),
            depth: Number(message.depth) || 0
          });
        }
        sendResponse({ ok: Boolean(readyProvider) });
        return;
      }

      case 'CS_HELLO': {
        const provider = PROVIDERS.find((item) => message.href && message.href.startsWith(item.origin));
        if (!provider) {
          sendResponse({ job: null });
          return;
        }
        const job = Object.values(state.jobs)
          .filter((candidate) => candidate.status === 'running' && candidate.panels[provider.id] && !candidate.panels[provider.id].started)
          .sort((a, b) => b.createdAt - a.createdAt)[0];
        if (!job) {
          sendResponse({ job: null });
          return;
        }
        job.panels[provider.id].started = true;
        await persist();
        sendResponse({
          job: {
            jobId: job.id,
            providerId: provider.id,
            prompt: job.prompt,
            config: providerConfig(provider),
            limits: { captureMs: 150000, stableRounds: 2, pollMs: 900 }
          }
        });
        return;
      }
      case 'CS_PROGRESS':
      case 'CS_DONE': {
        const job = state.jobs[message.jobId];
        if (!job) {
          sendResponse({ ok: false });
          return;
        }
        const entry = job.panels[message.providerId];
        if (entry) {
          entry.state = message.type === 'CS_DONE' ? (message.ok ? 'done' : 'error') : 'capturing';
          if (typeof message.text === 'string') entry.text = message.text;
          if (message.error) entry.error = message.error;
          if (message.shareUrl) entry.shareUrl = String(message.shareUrl);
        }
        if (Object.values(job.panels).every((panel) => panel.state === 'done' || panel.state === 'error')) {
          job.status = 'finished';
        }
        await persist();
        await notifyCompare({
          type: 'JOB_UPDATE',
          jobId: job.id,
          providerId: message.providerId,
          state: entry?.state,
          text: entry?.text,
          error: entry?.error,
          shareUrl: entry?.shareUrl || '',
          status: job.status
        });
        sendResponse({ ok: true });
        return;
      }
      case 'JOB_SNAPSHOT': {
        sendResponse({ jobs: state.jobs, compareTabId: state.compareTabId });
        return;
      }
      default:
        sendResponse({ ok: false, error: 'mensagem desconhecida' });
    }
  })().catch((error) => {
    try {
      sendResponse({ ok: false, error: String(error?.message || error) });
    } catch {
      /* canal fechado */
    }
  });
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  releaseTab(tabId).catch(() => {});
  if (state.compareTabId === tabId) {
    state.compareTabId = null;
    persist().catch(() => {});
  }
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'compare-selection', title: 'Comparar com IAs', contexts: ['selection'] });
  ensureTaskAlarm().catch(() => {});
});

/* ------------------------------------------------------- tarefas agendadas */

const TASKS_ALARM = 'arena-tasks';

async function ensureTaskAlarm() {
  const existing = await chrome.alarms.get(TASKS_ALARM).catch(() => null);
  if (!existing) chrome.alarms.create(TASKS_ALARM, { periodInMinutes: 5, delayInMinutes: 1 });
}

/** Abre o comparador para cada tarefa vencida (o navegador precisa estar aberto). */
async function runDueTasks() {
  const tasks = await getTasks().catch(() => []);
  for (const task of tasks) {
    if (!isDue(task)) continue;
    await markTaskRun(task.id).catch(() => {});
    const params = new URLSearchParams({
      task: task.id,
      q: task.prompt,
      providers: task.providers.join(',')
    });
    await chrome.tabs.create({ url: chrome.runtime.getURL(`ui/compare.html?${params.toString()}`), active: false }).catch(() => {});
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== TASKS_ALARM) return;
  runDueTasks().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  ensureTaskAlarm().catch(() => {});
  runDueTasks().catch(() => {});
});

/** Icone da barra abre (ou foca) a tela inicial. */
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL('ui/home.html');
  const existing = await chrome.tabs.query({ url: `${url}*` });
  if (existing.length && existing[0].id) {
    await chrome.tabs.update(existing[0].id, { active: true });
    return;
  }
  await chrome.tabs.create({ url });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== 'compare-selection') return;
  const text = String(info.selectionText || '').trim();
  const suffix = text ? `?q=${encodeURIComponent(text)}` : '';
  chrome.tabs.create({ url: chrome.runtime.getURL(`ui/compare.html${suffix}`) }).catch(() => {});
});
