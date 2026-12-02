/* Service worker mínimo: abre o site quando o popup pede. */
const SITE = 'https://dz23-ai-compare.vercel.app';

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'open-site') {
    chrome.tabs.create({ url: SITE }).then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});
