import { PROVIDERS, displayName, getProvider, providersInHomeOrder } from '../core/catalog.js';
import { AGENTS } from '../core/agents.js';
import { getSettings, saveSettings, getFavorites } from '../core/store.js';

const $ = (id) => document.getElementById(id);
const AGENTS_KEY = 'selectedAgents';

const state = {
  settings: null,
  providers: new Set(),
  agents: new Set()
};

function toast(text) {
  const node = $('toast');
  node.textContent = text;
  node.dataset.open = '1';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    node.dataset.open = '0';
  }, 2600);
}

function glyphColor(seed) {
  let hash = 0;
  for (const char of String(seed)) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return `hsl(${hash} 55% 42%)`;
}

function modelIcon(provider) {
  const img = document.createElement('img');
  img.alt = '';
  img.src = `../icons/sites/${provider.id}.png`;
  img.addEventListener('error', () => {
    const glyph = document.createElement('span');
    glyph.className = 'glyph';
    glyph.style.background = glyphColor(provider.id);
    glyph.textContent = provider.name.slice(0, 1).toUpperCase();
    img.replaceWith(glyph);
  });
  return img;
}

function buildModels() {
  const host = $('models');
  host.replaceChildren();
  for (const provider of providersInHomeOrder(PROVIDERS)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tile';
    button.dataset.id = provider.id;
    button.setAttribute('aria-pressed', String(state.providers.has(provider.id)));
    button.title = `${provider.name} · ${provider.region}`;

    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = state.providers.has(provider.id);
    box.tabIndex = -1;
    box.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = displayName(provider);

    button.append(box, modelIcon(provider), label);
    button.addEventListener('click', () => toggleProvider(provider.id));
    host.append(button);
  }

  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'tile add';
  add.title = 'Configurar plataformas';
  add.setAttribute('aria-label', 'Configurar plataformas');
  add.textContent = '+';
  add.addEventListener('click', () => chrome.runtime.openOptionsPage());
  host.append(add);
}

function buildAgents() {
  const host = $('agents');
  host.replaceChildren();
  for (const agent of AGENTS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tile';
    button.dataset.id = agent.id;
    button.setAttribute('aria-pressed', String(state.agents.has(agent.id)));
    button.title = agent.description;

    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = state.agents.has(agent.id);
    box.tabIndex = -1;
    box.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = agent.name;

    button.append(box, label);
    button.addEventListener('click', () => toggleAgent(agent.id));
    host.append(button);
  }
}

function syncTile(id, pressed) {
  const tile = document.querySelector(`.tile[data-id="${id}"]`);
  if (!tile) return;
  tile.setAttribute('aria-pressed', String(pressed));
  const box = tile.querySelector('input');
  if (box) box.checked = pressed;
}

async function toggleProvider(id) {
  if (state.providers.has(id)) {
    if (state.providers.size === 1) {
      toast('Mantenha pelo menos um modelo.');
      return;
    }
    state.providers.delete(id);
  } else {
    if (state.providers.size >= state.settings.maxPanels) {
      toast(`Máximo de ${state.settings.maxPanels} modelos por comparação.`);
      return;
    }
    state.providers.add(id);
  }
  syncTile(id, state.providers.has(id));
  state.settings = await saveSettings({ enabledProviders: [...state.providers] });
}

function toggleAgent(id) {
  if (state.agents.has(id)) state.agents.delete(id);
  else state.agents.add(id);
  syncTile(id, state.agents.has(id));
  chrome.storage.local.set({ [AGENTS_KEY]: [...state.agents] }).catch(() => {});
}

async function renderFavorites() {
  const list = $('favoritesList');
  const empty = $('favoritesEmpty');
  const favorites = await getFavorites().catch(() => []);
  list.replaceChildren();
  if (!favorites.length) {
    list.hidden = true;
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  list.hidden = false;

  for (const run of favorites.slice(0, 5)) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'nav-item';
    item.style.alignItems = 'flex-start';
    item.title = run.prompt;
    const star = document.createElement('span');
    star.textContent = '★';
    star.style.color = '#9a6b12';
    star.style.flex = 'none';
    const text = document.createElement('span');
    text.className = 'label';
    text.textContent = run.prompt;
    text.style.overflow = 'hidden';
    text.style.textOverflow = 'ellipsis';
    text.style.whiteSpace = 'nowrap';
    item.append(star, text);
    item.addEventListener('click', () => {
      const params = new URLSearchParams();
      params.set('q', run.prompt);
      params.set('providers', (run.panels || []).map((panel) => panel.providerId).join(','));
      if (run.agentIds?.length) params.set('agents', run.agentIds.join(','));
      chrome.tabs.create({ url: chrome.runtime.getURL(`ui/compare.html?${params.toString()}`) });
    });
    list.append(item);
  }
}

function openCompare() {
  const query = $('q').value.trim();
  if (!query) {
    $('q').focus();
    toast('Escreva a pergunta para comparar.');
    return;
  }
  const params = new URLSearchParams();
  params.set('q', query);
  params.set('providers', [...state.providers].join(','));
  if (state.agents.size) params.set('agents', [...state.agents].join(','));
  const url = chrome.runtime.getURL(`ui/compare.html?${params.toString()}`);
  chrome.tabs.create({ url });
}

async function init() {
  state.settings = await getSettings();
  state.providers = new Set(state.settings.enabledProviders.slice(0, state.settings.maxPanels));

  const stored = await chrome.storage.local.get(AGENTS_KEY).catch(() => ({}));
  const savedAgents = Array.isArray(stored?.[AGENTS_KEY]) ? stored[AGENTS_KEY] : [];
  state.agents = new Set(savedAgents.filter((id) => AGENTS.some((agent) => agent.id === id)));

  buildModels();
  buildAgents();
  await renderFavorites();

  $('composer').addEventListener('submit', (event) => {
    event.preventDefault();
    openCompare();
  });
  $('attach').addEventListener('click', () => toast('Anexos entram na fase P2 do plano.'));
  $('tune').addEventListener('click', () => chrome.runtime.openOptionsPage());

  for (const button of document.querySelectorAll('[data-soon]')) {
    button.addEventListener('click', () => {
      const map = {
        agendador: 'Tarefas agendadas chegam na fase P5 (servidor + e-mail).',
        avaliar: 'A avaliação abre quando houver listagem na loja.'
      };
      toast(map[button.dataset.soon] || 'Em breve.');
    });
  }

  $('userAvatar').textContent = 'DZ';
  $('userName').textContent = 'Anônimo';
  $('userPlan').textContent = 'Grátis · sem conta';
}

init().catch((error) => toast(`Falha ao carregar: ${String(error?.message || error)}`));
