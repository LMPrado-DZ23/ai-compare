/**
 * Painel com as IAs embutidas lado a lado.
 *
 * Como funciona:
 * - o painel abre um iframe por IA selecionada;
 * - a extensão remove `X-Frame-Options`/CSP apenas em respostas `sub_frame`
 *   dos domínios do catálogo (rules.json);
 * - o content script `inject.js` preenche o campo de mensagem de cada site
 *   quando o usuário clica em "Enviar a todos".
 *
 * O envio efetivo é opcional: o botão preenche; se o campo não for encontrado,
 * o painel avisa e o usuário cola manualmente.
 */
const params = new URLSearchParams(location.search);
const grid = document.getElementById('grid');
const promptField = document.getElementById('prompt');
const statusLine = document.getElementById('status-line');
const layout = document.getElementById('layout');

const state = { providers: [], sites: [], frames: new Map() };

function setStatus(text, tone = '') {
  statusLine.textContent = text;
  statusLine.className = tone;
}

async function load() {
  const catalog = await fetch('catalog.json').then((response) => response.json());
  state.providers = catalog.providers;

  const requested = (params.get('sites') ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  const byId = new Map(state.providers.map((provider) => [provider.id, provider]));
  state.sites = requested.map((id) => byId.get(id)).filter(Boolean).slice(0, 4);
  if (!state.sites.length) state.sites = state.providers.slice(0, 3);

  if (params.get('prompt')) promptField.value = params.get('prompt');
  layout.value = String(Math.min(4, Math.max(1, Number(params.get('columns')) || 2)));
  grid.dataset.columns = layout.value;

  render();
  setStatus(`${state.sites.length} painéis · preenchimento local`);
}

function render() {
  grid.replaceChildren(
    ...state.sites.map((provider) => {
      const panel = document.createElement('section');
      panel.className = 'panel';

      const head = document.createElement('header');
      head.className = 'panel-head';

      const name = document.createElement('span');
      name.className = 'panel-name';
      name.textContent = provider.name;

      const status = document.createElement('span');
      status.className = 'panel-status';
      status.textContent = 'carregando…';

      const reload = document.createElement('button');
      reload.type = 'button';
      reload.title = 'Recarregar painel';
      reload.textContent = '⟳';
      reload.addEventListener('click', () => {
        frame.src = provider.url;
        status.textContent = 'recarregando…';
      });

      const sendOne = document.createElement('button');
      sendOne.type = 'button';
      sendOne.title = `Enviar prompt só para ${provider.name}`;
      sendOne.textContent = '↵';
      sendOne.addEventListener('click', () => {
        const text = promptField.value.trim();
        if (!text) {
          promptField.focus();
          return;
        }
        frame.contentWindow?.postMessage({ source: 'dz23-panel', type: 'fill', text, submit: true }, new URL(provider.url).origin);
        status.textContent = 'envio solicitado…';
      });

      const external = document.createElement('button');
      external.type = 'button';
      external.title = 'Abrir em aba';
      external.textContent = '↗';
      external.addEventListener('click', () => chrome.tabs.create({ url: provider.url }));

      head.append(name, status, sendOne, reload, external);

      const frame = document.createElement('iframe');
      frame.src = provider.url;
      frame.title = provider.name;
      frame.setAttribute('allow', 'clipboard-read; clipboard-write');
      frame.addEventListener('load', () => {
        status.textContent = 'carregado';
        status.className = 'panel-status';
      });

      panel.append(head, frame);
      state.frames.set(provider.id, { frame, status });
      return panel;
    }),
  );
}

function fillAll() {
  const text = promptField.value.trim();
  if (!text) {
    setStatus('Escreva o prompt primeiro.', 'error');
    promptField.focus();
    return;
  }
  let sent = 0;
  for (const [id, entry] of state.frames) {
    const win = entry.frame.contentWindow;
    if (!win) continue;
    win.postMessage({ source: 'dz23-panel', type: 'fill', text, submit: true }, new URL(state.sites.find((p) => p.id === id).url).origin);
    entry.status.textContent = 'envio solicitado…';
    sent += 1;
  }
  setStatus(`Envio solicitado a ${sent} painel(is); aguarde a confirmação individual.`, '');
}

window.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.source !== 'dz23-inject') return;
  for (const [, entry] of state.frames) {
    if (entry.frame.contentWindow === event.source && event.origin === new URL(entry.frame.src).origin) {
      if (data.type === 'ready') {
        entry.status.textContent = 'pronto';
        entry.status.className = 'panel-status ok';
      } else if (data.type === 'status') {
        const ok = Boolean(data.detail?.ok);
        entry.status.textContent = ok ? (data.detail?.submitted ? 'envio acionado' : 'prompt preenchido') : `manual: ${data.detail?.reason ?? 'falhou'}`;
        entry.status.className = `panel-status ${ok ? 'ok' : 'error'}`;
      }
      break;
    }
  }
});

document.getElementById('send').addEventListener('click', fillAll);
document.getElementById('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(promptField.value);
    setStatus('Prompt copiado.', 'ok');
  } catch {
    setStatus('Clipboard indisponível.', 'error');
  }
});
document.getElementById('tabs').addEventListener('click', async () => {
  for (const provider of state.sites) await chrome.tabs.create({ url: provider.url, active: false });
  setStatus('Abas abertas.', 'ok');
});
layout.addEventListener('change', () => {
  grid.dataset.columns = layout.value;
});

load().catch((error) => setStatus(`Falha ao carregar: ${error.message}`, 'error'));
