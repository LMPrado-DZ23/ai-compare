import { PROVIDERS } from '../core/catalog.js';
import { BRAND } from '../core/brand.js';
import { PRESETS, detectProtocol, isHttpUrl } from '../core/analyze.js';
import { plural } from '../core/ptbr.js';
import {
  getSettings,
  saveSettings,
  getApiKey,
  saveApiKey,
  listRuns,
  clearRuns,
  toExportPayload,
  parseImportPayload,
  mergeRuns,
  getFavorites,
  setFavorites,
  mergeFavorites
} from '../core/store.js';
import {
  login,
  logout,
  me,
  normalizeSession,
  register,
  usage,
  validateCredentials,
  requestJson,
  getSession,
  saveSession,
  clearSession
} from '../core/account.js';

const $ = (id) => document.getElementById(id);

function setStatus(text, tone = '') {
  const node = $('status');
  node.textContent = text;
  if (tone) node.dataset.tone = tone;
  else delete node.dataset.tone;
}

let settings = null;

function renderProviders() {
  const host = $('providers');
  host.replaceChildren();
  for (const provider of PROVIDERS) {
    const label = document.createElement('label');
    label.className = 'provider';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = provider.id;
    input.checked = settings.enabledProviders.includes(provider.id);
    input.addEventListener('change', () => {
      const set = new Set(settings.enabledProviders);
      if (input.checked) set.add(provider.id);
      else set.delete(provider.id);
      settings.enabledProviders = [...set];
    });
    const name = document.createElement('span');
    name.textContent = provider.name;
    const meta = document.createElement('span');
    meta.className = 'hint';
    meta.textContent = `${provider.region} · ${provider.type}`;
    label.append(input, name, meta);
    host.append(label);
  }
}

function renderPresets() {
  const select = $('apiPreset');
  select.replaceChildren();
  const empty = document.createElement('option');
  empty.value = '';
  empty.textContent = '— escolher —';
  select.append(empty);
  for (const preset of PRESETS) {
    const option = document.createElement('option');
    option.value = preset.id;
    option.textContent = `${preset.name} (${preset.model})`;
    select.append(option);
  }
  select.addEventListener('change', () => {
    const preset = PRESETS.find((item) => item.id === select.value);
    if (!preset) return;
    $('apiBase').value = preset.baseUrl;
    $('apiModel').value = preset.model;
    updateProtocolLabel();
  });
}

function updateProtocolLabel() {
  const base = $('apiBase').value.trim();
  if (!base) {
    $('protocol').textContent = '';
    return;
  }
  const protocol = detectProtocol(base);
  $('protocol').textContent = isHttpUrl(base) ? `protocolo detectado: ${protocol}` : 'URL inválida';
}

async function testConnection() {
  const baseUrl = $('apiBase').value.trim();
  const model = $('apiModel').value.trim();
  const apiKey = $('apiKey').value.trim();
  if (!isHttpUrl(baseUrl) || !model) {
    setStatus('Preencha URL e modelo antes de testar.', 'error');
    return;
  }
  setStatus('Testando…');
  const port = chrome.runtime.connect({ name: 'analyze' });
  const timer = setTimeout(() => setStatus('Teste sem resposta em 30s.', 'error'), 30000);
  port.onMessage.addListener((message) => {
    clearTimeout(timer);
    if (message.type === 'done') setStatus(`Conexão ok: "${String(message.text).slice(0, 80)}"`, 'ok');
    else if (message.type === 'error') setStatus(message.message, 'error');
  });
  port.postMessage({
    type: 'start',
    request: {
      protocol: detectProtocol(baseUrl),
      baseUrl,
      model,
      apiKey,
      messages: [{ role: 'user', content: 'Responda apenas: ok' }],
      stream: false,
      maxTokens: 16
    }
  });
}

async function save() {
  const baseUrl = $('apiBase').value.trim();
  const model = $('apiModel').value.trim();
  if (baseUrl && !isHttpUrl(baseUrl)) {
    setStatus('URL da API inválida.', 'error');
    return;
  }
  settings = await saveSettings({
    enabledProviders: settings.enabledProviders,
    maxPanels: Number($('maxPanels').value),
    maxHistory: Number($('maxHistory').value),
    backendBase: $('backendBase').value.trim(),
    iframeMode: $('iframeMode').checked,
    recordHistory: $('recordHistory').checked,
    api: {
      baseUrl,
      model,
      protocol: detectProtocol(baseUrl),
      system: $('apiSystem').value.trim()
    }
  });
  await saveApiKey($('apiKey').value.trim());
  setStatus('Salvo.', 'ok');
}

async function exportData() {
  const runs = await listRuns().catch(() => []);
  const payload = toExportPayload({ settings, runs });
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ai-compare-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
  setStatus(`Exportado com ${plural(runs.length, 'execução', 'execuções')}. A chave não foi incluída.`, 'ok');
}

async function importData(file) {
  const text = await file.text();
  let payload;
  try {
    payload = parseImportPayload(JSON.parse(text));
  } catch (error) {
    setStatus(`Import falhou: ${String(error?.message || error)}`, 'error');
    return;
  }
  settings = await saveSettings(payload.settings);
  setStatus(`Importado: ${plural(payload.runs.length, 'execução', 'execuções')} no arquivo (o histórico atual não foi apagado).`, 'ok');
  fillForm();
}

function fillForm() {
  $('apiBase').value = settings.api.baseUrl;
  $('apiModel').value = settings.api.model;
  $('apiSystem').value = settings.api.system;
  $('maxPanels').value = String(settings.maxPanels);
  $('maxHistory').value = String(settings.maxHistory);
  $('backendBase').value = settings.backendBase;
  $('iframeMode').checked = settings.iframeMode;
  $('recordHistory').checked = settings.recordHistory;
  updateProtocolLabel();
  renderProviders();
}

/* ------------------------------------------------------------------ conta */

let session = null;

function accountStatus(text, tone = '') {
  const node = $('accountStatus');
  node.textContent = text;
  if (tone) node.dataset.tone = tone;
  else delete node.dataset.tone;
}

async function refreshAccount() {
  session = await getSession();
  const signedIn = Boolean(session?.token);

  $('accountLogin').hidden = signedIn;
  $('accountRegister').hidden = signedIn;
  $('accountGoogle').hidden = signedIn;
  $('accountLogout').hidden = !signedIn;
  $('accountSync').hidden = !signedIn;
  $('accountUpgrade').hidden = true;
  $('accountPortal').hidden = true;

  if (!signedIn) {
    $('accountWho').textContent = 'sem conta';
    accountStatus('Sem conta: comparação local funciona normalmente.');
    return;
  }

  $('accountWho').textContent = `${session.user.email} · ${session.user.plan}`;
  try {
    const baseUrl = settings.backendBase;
    const info = await me(session.token, { baseUrl });
    const use = await usage(session.token, { baseUrl });
    $('accountWho').textContent = `${info.user.email} · ${info.plan}`;
    $('accountUpgrade').hidden = info.plan === 'pro';
    $('accountPortal').hidden = info.plan !== 'pro';
    accountStatus(`Cota deste mês: ${use.used}/${use.limit}.`, 'ok');
  } catch (error) {
    if (error.status === 401) {
      await clearSession();
      await refreshAccount();
      accountStatus('Sessão expirada: entre de novo.', 'error');
      return;
    }
    accountStatus(String(error.message || error), 'error');
  }
}

async function googleLogin() {
  if (!chrome.identity?.launchWebAuthFlow) {
    accountStatus('Login com Google indisponível nesta versão do Chrome.', 'error');
    return;
  }
  const redirectUri = chrome.identity.getRedirectURL();
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', BRAND.googleClientId);
  url.searchParams.set('response_type', 'id_token');
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('nonce', crypto.randomUUID());
  url.searchParams.set('prompt', 'select_account');

  accountStatus('Abrindo login do Google…');
  try {
    const responseUrl = await chrome.identity.launchWebAuthFlow({ url: url.toString(), interactive: true });
    if (!responseUrl) throw new Error('login cancelado');
    const params = new URLSearchParams(new URL(responseUrl).hash.slice(1));
    const idToken = params.get('id_token');
    if (!idToken) throw new Error('Google não devolveu id_token');

    const payload = await requestJson('/v1/auth/google', {
      method: 'POST',
      baseUrl: settings.backendBase,
      body: { idToken }
    });
    session = normalizeSession(payload);
    await saveSession(session);
    accountStatus('Sessão iniciada com o Google.', 'ok');
    await refreshAccount();
  } catch (error) {
    accountStatus(String(error?.message || error), 'error');
  }
}

async function doAuth(kind) {  const email = $('accountEmail').value.trim();
  const password = $('accountPassword').value;
  const issues = validateCredentials(email, password);
  if (issues.length) {
    accountStatus(issues.join('; '), 'error');
    return;
  }
  accountStatus(kind === 'login' ? 'Entrando…' : 'Criando conta…');
  try {
    const baseUrl = settings.backendBase;
    const payload = kind === 'login' ? await login(email, password, { baseUrl }) : await register(email, password, { baseUrl });
    session = normalizeSession(payload);
    await saveSession(session);
    $('accountPassword').value = '';
    accountStatus(kind === 'login' ? 'Sessão iniciada.' : 'Conta criada.', 'ok');
    await refreshAccount();
  } catch (error) {
    accountStatus(String(error.message || error), 'error');
  }
}

async function doLogout() {
  if (session?.token) await logout(session.token, { baseUrl: settings.backendBase }).catch(() => {});
  await clearSession();
  session = null;
  accountStatus('Sessão encerrada.');
  await refreshAccount();
}

async function doSyncFavorites() {
  if (!session?.token) return;
  const baseUrl = settings.backendBase;
  accountStatus('Sincronizando…');
  try {
    const favorites = await getFavorites();
    await requestJson('/v1/sync', {
      method: 'PUT',
      token: session.token,
      baseUrl,
      body: { data: { favoriteRuns: favorites } }
    });
    const remote = await requestJson('/v1/sync', { token: session.token, baseUrl });
    const incoming = remote?.data?.favoriteRuns;
    if (Array.isArray(incoming)) {
      await setFavorites(mergeFavorites(await getFavorites(), incoming));
    }
    accountStatus('Favoritos sincronizados.', 'ok');
  } catch (error) {
    accountStatus(String(error.message || error), 'error');
  }
}

async function openBilling(path) {
  if (!session?.token) return;
  accountStatus('Abrindo cobrança…');
  try {
    const result = await requestJson(path, {
      method: 'POST',
      token: session.token,
      baseUrl: settings.backendBase,
      body: { plan: 'pro' }
    });
    if (!result?.url) throw new Error('servidor não devolveu URL de cobrança');
    chrome.tabs.create({ url: result.url, active: true });
    accountStatus('Conclua o pagamento na aba aberta; o plano muda no webhook.', 'ok');
  } catch (error) {
    accountStatus(String(error.message || error), 'error');
  }
}

async function testServer() {
  const base = $('backendBase').value.trim() || settings.backendBase;
  const node = $('serverStatus');
  node.textContent = 'Testando…';
  delete node.dataset.tone;
  try {
    const health = await requestJson('/healthz', { baseUrl: base });
    node.textContent = `ok · ${health.service} ${health.version} · storage ${health.storage || 'n/d'}`;
    node.dataset.tone = 'ok';
  } catch (error) {
    node.textContent = String(error.message || error);
    node.dataset.tone = 'error';
  }
}

async function init() {
  settings = await getSettings();
  const key = await getApiKey();
  $('apiKey').value = key;
  renderPresets();
  fillForm();
  $('apiBase').addEventListener('input', updateProtocolLabel);
  $('testApi').addEventListener('click', testConnection);
  $('save').addEventListener('click', save);
  $('exportData').addEventListener('click', exportData);
  $('importData').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    if (file) importData(file);
  });
  $('clearData').addEventListener('click', async () => {
    await clearRuns();
    setStatus('Histórico apagado.', 'ok');
  });
  $('accountLogin').addEventListener('click', () => doAuth('login'));
  $('accountGoogle').addEventListener('click', googleLogin);
  $('accountRegister').addEventListener('click', () => doAuth('register'));
  $('accountLogout').addEventListener('click', doLogout);
  $('accountSync').addEventListener('click', doSyncFavorites);
  $('accountUpgrade').addEventListener('click', () => openBilling('/v1/billing/checkout'));
  $('accountPortal').addEventListener('click', () => openBilling('/v1/billing/portal'));
  $('testServer').addEventListener('click', testServer);
  await refreshAccount();
  $('status').textContent = 'Configuração carregada.';
}

init().catch((error) => setStatus(`Falha ao carregar: ${String(error?.message || error)}`, 'error'));
