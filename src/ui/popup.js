import { getSettings, getApiKey } from '../core/store.js';

const $ = (id) => document.getElementById(id);

function openCompare(query) {
  const suffix = query ? `?q=${encodeURIComponent(query)}` : '';
  chrome.tabs.create({ url: chrome.runtime.getURL(`ui/compare.html${suffix}`) });
}

async function init() {
  const settings = await getSettings();
  const key = await getApiKey();
  const apiReady = Boolean(settings.api.baseUrl && settings.api.model && key);
  $('summary').textContent = `${settings.enabledProviders.length} plataformas ativas · análise ${apiReady ? 'configurada' : 'sem chave'}`;

  $('open').addEventListener('click', () => openCompare($('q').value.trim()));
  $('options').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('q').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      openCompare($('q').value.trim());
    }
  });
}

init().catch((error) => {
  $('summary').textContent = `Falha: ${String(error?.message || error)}`;
});
