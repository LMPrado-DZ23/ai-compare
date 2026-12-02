/**
 * Popup: atalho rápido. Salva o rascunho no storage e abre o app numa aba.
 * Sem HTML dinâmico, sem eval, sem rede.
 */
const field = document.getElementById('prompt');
const openButton = document.getElementById('open');
const saveButton = document.getElementById('save');

const DRAFT_KEY = 'dz23Draft';

async function restore() {
  const stored = await chrome.storage.local.get([DRAFT_KEY]);
  const draft = stored[DRAFT_KEY];
  if (typeof draft === 'string' && draft.trim()) field.value = draft;
}

async function persist() {
  const text = field.value.trim();
  await chrome.storage.local.set({ [DRAFT_KEY]: text.slice(0, 20000) });
  return text;
}

openButton.addEventListener('click', async () => {
  await persist();
  await chrome.tabs.create({ url: chrome.runtime.getURL('app.html') });
  window.close();
});

saveButton.addEventListener('click', async () => {
  await persist();
  saveButton.textContent = 'Salvo';
  setTimeout(() => {
    saveButton.textContent = 'Salvar prompt';
  }, 1200);
});

restore().catch(() => undefined);
