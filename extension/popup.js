/**
 * Popup da extensão.
 *
 * Regras:
 * - nenhuma permissão além de `storage`;
 * - nada é injetado em páginas de terceiros;
 * - o catálogo vem de `catalog.json`, gerado a partir de `src/data/providers.js`.
 */
const STORAGE_KEY = 'dz23-extension-state';
const MAX_SELECTION = 12;
const MAX_PROMPT = 20000;

const elements = {
  prompt: document.getElementById('prompt'),
  count: document.getElementById('count'),
  status: document.getElementById('status'),
  copy: document.getElementById('copy'),
  open: document.getElementById('open'),
  grid: document.getElementById('grid'),
  panels: document.getElementById('panels'),
  filter: document.getElementById('filter'),
  list: document.getElementById('list'),
  selectedCount: document.getElementById('selected-count'),
  version: document.getElementById('version'),
};

const state = { providers: [], selected: new Set(), prompt: '' };

function updateCount() {
  elements.count.textContent = `${state.prompt.length} / ${MAX_PROMPT.toLocaleString('pt-BR')}`;
  elements.selectedCount.textContent = String(state.selected.size);
  elements.open.textContent = state.selected.size
    ? `Abrir selecionadas (${state.selected.size})`
    : 'Abrir selecionadas';
  elements.open.disabled = state.selected.size === 0;
}

function persist() {
  clearTimeout(persist.timer);
  persist.timer = setTimeout(() => {
    chrome.storage.local.set({
      [STORAGE_KEY]: { prompt: state.prompt, selected: [...state.selected] },
    });
  }, 250);
}

function renderList() {
  const term = elements.filter.value.trim().toLowerCase();
  const rows = state.providers.filter(
    (provider) =>
      !term || `${provider.name} ${provider.company}`.toLowerCase().includes(term),
  );
  elements.list.replaceChildren(
    ...rows.map((provider) => {
      const item = document.createElement('li');
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = state.selected.has(provider.id);
      input.addEventListener('change', () => toggle(provider.id, input.checked));

      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.dataset.brand = provider.id;
      if (provider.logo) {
        chip.dataset.logo = provider.logo.kind;
        const image = document.createElement('img');
        image.src = `logos/${provider.logo.file}`;
        image.alt = '';
        image.loading = 'lazy';
        image.decoding = 'async';
        chip.append(image);
      } else {
        chip.dataset.logo = 'none';
        chip.textContent = provider.initial;
      }
      chip.setAttribute('aria-hidden', 'true');

      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = provider.name;

      const company = document.createElement('span');
      company.className = 'company';
      company.textContent = provider.company;

      label.append(input, chip, name, company);
      item.append(label);
      return item;
    }),
  );
}

function toggle(id, checked) {
  if (checked && state.selected.size >= MAX_SELECTION) {
    elements.status.textContent = `Limite de ${MAX_SELECTION}`;
    renderList();
    return;
  }
  if (checked) state.selected.add(id);
  else state.selected.delete(id);
  updateCount();
  persist();
}

async function load() {
  const catalog = await fetch('catalog.json').then((response) => response.json());
  state.providers = catalog.providers;
  const stored = await chrome.storage.local.get([STORAGE_KEY]);
  const saved = stored[STORAGE_KEY];
  if (saved?.prompt) {
    state.prompt = String(saved.prompt).slice(0, MAX_PROMPT);
    elements.prompt.value = state.prompt;
  }
  if (Array.isArray(saved?.selected)) {
    const valid = new Set(state.providers.map((provider) => provider.id));
    for (const id of saved.selected) if (valid.has(id)) state.selected.add(id);
  } else {
    for (const id of ['chatgpt', 'claude', 'gemini', 'deepseek']) {
      if (isKnown(id)) state.selected.add(id);
    }
  }
  updateCount();
  renderList();
}

function isKnown(id) {
  return state.providers.some((provider) => provider.id === id);
}

elements.prompt.addEventListener('input', () => {
  state.prompt = elements.prompt.value.slice(0, MAX_PROMPT);
  updateCount();
  persist();
});

elements.copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(state.prompt);
    elements.status.textContent = 'Copiado';
    elements.copy.textContent = 'Copiado';
    setTimeout(() => {
      elements.copy.textContent = 'Copiar prompt';
      elements.status.textContent = '';
    }, 1600);
  } catch {
    elements.status.textContent = 'Clipboard indisponível';
  }
});

elements.open.addEventListener('click', async () => {
  const targets = state.providers.filter((provider) => state.selected.has(provider.id));
  if (!targets.length) return;
  elements.status.textContent = 'Abrindo…';
  for (const provider of targets) {
    await chrome.tabs.create({ url: provider.url, active: false });
  }
  if (state.prompt) {
    await chrome.storage.local.set({ 'dz23-last-prompt': state.prompt });
  }
  window.close();
});

/**
 * Abre até 4 janelas lado a lado, uma por IA — o mais próximo de “comparar
 * lado a lado” sem embutir sites de terceiros em iframe (o que violaria os
 * termos deles e a política da Chrome Web Store).
 */
async function openGrid() {
  const targets = state.providers.filter((provider) => state.selected.has(provider.id)).slice(0, 4);
  if (!targets.length) {
    elements.status.textContent = 'Selecione ao menos uma IA';
    return;
  }
  const columns = targets.length > 1 ? 2 : 1;
  const rows = Math.ceil(targets.length / columns);
  const width = Math.max(480, Math.floor((screen.availWidth - 24) / columns));
  const height = Math.max(360, Math.floor((screen.availHeight - 60) / rows));
  elements.status.textContent = 'Abrindo em grade…';
  for (const [index, provider] of targets.entries()) {
    const column = index % columns;
    const row = Math.floor(index / columns);
    await chrome.windows.create({
      url: provider.url,
      type: 'normal',
      left: column * width,
      top: 40 + row * height,
      width,
      height,
      focused: index === 0,
    });
  }
  if (state.prompt) {
    await chrome.storage.local.set({ 'dz23-last-prompt': state.prompt });
  }
  window.close();
}

elements.grid.addEventListener('click', openGrid);

/** Abre a página de painéis com as IAs selecionadas e o prompt atual. */
function openPanels() {
  const selected = state.providers
    .filter((provider) => state.selected.has(provider.id))
    .slice(0, 4)
    .map((provider) => provider.id);
  if (!selected.length) {
    elements.status.textContent = 'Selecione ao menos uma IA';
    return;
  }
  const query = new URLSearchParams({
    sites: selected.join(','),
    prompt: state.prompt,
    columns: String(Math.min(2, selected.length)),
  });
  chrome.tabs.create({ url: `${chrome.runtime.getURL('panel.html')}?${query.toString()}` });
  window.close();
}

elements.panels.addEventListener('click', openPanels);

elements.filter.addEventListener('input', renderList);
elements.version.textContent = `v${chrome.runtime.getManifest().version}`;

load().catch(() => {
  elements.status.textContent = 'Falha ao carregar catálogo';
});
