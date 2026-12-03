import { chromeStorageAdapter, createRemoteClient } from '../core/remote.js';
import { getSettings, saveSettings } from '../core/store.js';

const $ = (id) => document.getElementById(id);
const state = { settings: null, client: null, connected: false };

function log(line) {
  const node = $('log');
  const stamp = new Date().toLocaleTimeString('pt-BR');
  node.textContent = `${node.textContent}${node.textContent ? '\n' : ''}[${stamp}] ${line}`;
  node.scrollTop = node.scrollHeight;
}

function setStatus(text, tone = '') {
  const node = $('status');
  node.textContent = text;
  if (tone) node.dataset.tone = tone;
  else delete node.dataset.tone;
}

function renderPair() {
  const pair = state.client?.pair;
  $('pairedCard').hidden = !pair;
  if (pair) {
    $('pairedInfo').textContent = `${pair.phoneName || 'celular'} · ${pair.phoneFingerprint || ''} · pareado em ${new Date(pair.createdAt).toLocaleString('pt-BR')}`;
  }
}

function renderPending(request) {
  $('pendingCard').hidden = !request;
  if (request) {
    $('pendingInfo').textContent = `${request.phoneName || 'celular'} quer parear · fingerprint ${request.phoneFingerprint || 'n/d'}`;
  }
}

function setConnected(value) {
  state.connected = value;
  $('connect').hidden = value;
  $('disconnect').hidden = !value;
  $('makeTicket').disabled = !value;
  $('relayStatus').textContent = value ? 'conectado' : 'desconectado';
}

async function connect() {
  const url = $('relayUrl').value.trim();
  state.settings = await saveSettings({ relayBase: url });
  state.client = createRemoteClient({ storage: chromeStorageAdapter(), baseUrl: state.settings.relayBase });

  state.client.onEvent((event) => {
    if (event.type === 'pair-request') {
      renderPending(event.request);
      log(`pedido de pareamento de ${event.request.phoneName || 'celular'}`);
      return;
    }
    if (event.type === 'search') {
      handleRemoteSearch(event);
      return;
    }
    if (event.type === 'error') {
      log(`erro: ${event.message}`);
      setStatus(event.message, 'error');
      return;
    }
    if (event.type === 'connected') {
      setConnected(true);
      setStatus('Conectado ao relay.', 'ok');
      log('conectado');
      return;
    }
    if (event.type === 'disconnected') {
      setConnected(false);
      log('desconectado');
    }
  });

  try {
    await state.client.init();
    $('fingerprint').textContent = await state.client.fingerprint();
    await state.client.connect();
    renderPair();
  } catch (error) {
    setStatus(`Falha ao conectar: ${String(error?.message || error)}`, 'error');
    log(String(error?.message || error));
  }
}

/** Busca pedida pelo celular: abre o comparador já preenchido. */
function handleRemoteSearch(event) {
  const { payload, pairId, requestId } = event;
  const providers = Array.isArray(payload?.providers) ? payload.providers.join(',') : '';
  const params = new URLSearchParams({ q: String(payload?.query || ''), providers, remote: pairId, requestId });
  chrome.tabs.create({ url: chrome.runtime.getURL(`ui/compare.html?${params.toString()}`) });
  log(`busca remota: "${String(payload?.query || '').slice(0, 60)}" (${providers || 'modelos padrão'})`);
}

async function makeTicket() {
  if (!state.client) return;
  try {
    const ticket = await state.client.ticket();
    $('ticketBox').hidden = false;
    $('ticketCode').textContent = ticket.ticketId;
    $('copyTicket').dataset.code = ticket.ticketId;
    log(`ticket ${ticket.ticketId} criado`);
  } catch (error) {
    setStatus(String(error?.message || error), 'error');
  }
}

async function approve() {
  try {
    const request = state.client?.pending;
    await state.client.approve(request);
    renderPending(null);
    renderPair();
    log('pareamento aprovado');
  } catch (error) {
    setStatus(String(error?.message || error), 'error');
  }
}

async function reject() {
  await state.client?.reject(state.client?.pending);
  renderPending(null);
  log('pareamento recusado');
}

async function revoke() {
  await state.client?.revoke();
  renderPair();
  log('pareamento removido');
}

/** O comparador avisa aqui quando termina uma busca remota. */
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'REMOTE_RESULT') return false;
  (async () => {
    try {
      if (!state.client?.pair?.pairId) throw new Error('sem pareamento');
      await state.client.respond(state.client.pair.pairId, 'search-complete', message.requestId, {
        completed: true,
        panels: message.panels,
        analysis: message.analysis || ''
      });
      log(`resultado enviado (${message.requestId})`);
      sendResponse({ ok: true });
    } catch (error) {
      log(`falha ao enviar resultado: ${String(error?.message || error)}`);
      sendResponse({ ok: false });
    }
  })();
  return true;
});

async function init() {
  state.settings = await getSettings();
  $('relayUrl').value = state.settings.relayBase;
  setConnected(false);

  $('connect').addEventListener('click', connect);
  $('disconnect').addEventListener('click', () => {
    state.client?.close();
    setConnected(false);
  });
  $('makeTicket').addEventListener('click', makeTicket);
  $('copyTicket').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('ticketCode').textContent || '');
    setStatus('Código copiado.', 'ok');
  });
  $('approve').addEventListener('click', approve);
  $('reject').addEventListener('click', reject);
  $('revoke').addEventListener('click', revoke);

  // Já deixa a identidade pronta e mostra o fingerprint, mesmo sem conectar.
  const probe = createRemoteClient({ storage: chromeStorageAdapter(), baseUrl: state.settings.relayBase });
  await probe.init();
  $('fingerprint').textContent = await probe.fingerprint();
}

init().catch((error) => setStatus(`Falha ao carregar: ${String(error?.message || error)}`, 'error'));
