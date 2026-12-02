import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVIDERS, PROVIDER_METADATA } from '../src/data/providers.js';
import { ADAPTERS, GENERIC_ADAPTER, adapterForHost, hosts, normalizeHost } from '../extension-src/adapters.ts';
import {
  parseAsk,
  parseContent,
  answerMessage,
  statusMessage,
  readyMessage,
  isAllowedOrigin,
  APP_SOURCE,
  CONTENT_SOURCE,
} from '../extension-src/protocol.ts';
import { configSchema, loadRemoteConfig } from '../extension-src/config.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const ext = (file) => join(root, 'extension', file);
const read = (file) => readFile(ext(file), 'utf8');

const manifest = JSON.parse(await read('manifest.json'));
const rules = JSON.parse(await read('rules.json'));
const config = JSON.parse(await read('config/providers.json'));
const compareHtml = await read('compare.html');
const compareJs = await read('compare.js');
const publicKey = (await readFile(join(root, 'extension', 'public-key.txt'), 'utf8')).trim();
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

function extensionIdFromKey(base64) {
  const digest = createHash('sha256').update(Buffer.from(base64, 'base64')).digest('hex').slice(0, 32);
  return [...digest].map((char) => String.fromCharCode(97 + parseInt(char, 16))).join('');
}

const ORIGINS = [...new Set(PROVIDER_METADATA.map(({ url }) => `${new URL(url).origin}/*`))];
const FRAME_HOSTS = [...new Set(PROVIDERS.filter((p) => p.supportIframe).map(({ url }) => new URL(url).origin))];

/* ------------------------------------------------------------------ *
 * Manifesto e permissões
 * ------------------------------------------------------------------ */

test('manifesto MV3 com permissões mínimas e sem <all_urls>', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions.slice().sort(), ['declarativeNetRequest', 'scripting', 'sidePanel', 'storage'].sort());
  assert.ok(!manifest.host_permissions.includes('<all_urls>'));
  assert.deepEqual(manifest.host_permissions.slice().sort(), ORIGINS.slice().sort());
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(manifest.background.type, 'module');
  assert.equal(manifest.side_panel.default_path, 'app.html');
  assert.equal(manifest.action.default_popup, undefined, 'ícone deve abrir app.html, não popup');
  assert.ok(manifest.key, 'chave fixa ausente');
  assert.equal(extensionIdFromKey(publicKey), extensionIdFromKey(manifest.key));
});

test('content script cobre o catálogo e roda em todos os frames', () => {
  assert.equal(manifest.content_scripts.length, 1);
  const script = manifest.content_scripts[0];
  assert.deepEqual(script.matches.slice().sort(), ORIGINS.slice().sort());
  assert.deepEqual(script.js, ['content.js']);
  assert.equal(script.all_frames, true);
});

test('CSP libera frame-src só dos provedores embutíveis', () => {
  const csp = manifest.content_security_policy.extension_pages;
  assert.ok(!/unsafe-eval|unsafe-inline/.test(csp));
  assert.ok(csp.includes('frame-src'));
  for (const origin of FRAME_HOSTS) assert.ok(csp.includes(origin), `frame-src sem ${origin}`);
  assert.ok(csp.includes('https://dz23-ai-compare.vercel.app'), 'connect-src da config remota');
  assert.ok(!csp.includes('*'), 'CSP não deve ter curinga');
});

test('regra DNR é sub_frame, com domínios do catálogo e sem COOP/COEP', () => {
  const rule = rules[0];
  assert.deepEqual(rule.condition.resourceTypes, ['sub_frame']);
  const domains = new Set(rule.condition.requestDomains);
  for (const provider of PROVIDER_METADATA) {
    assert.ok(domains.has(new URL(provider.url).hostname.replace(/^www\./, '')), `sem ${provider.id}`);
  }
  const removed = rule.action.responseHeaders.map((header) => header.header);
  assert.ok(removed.includes('x-frame-options'));
  assert.ok(removed.includes('content-security-policy'));
  assert.ok(!removed.some((header) => header.startsWith('cross-origin-')), 'COOP/COEP não devem ser removidos');
  const setHeaders = rule.action.requestHeaders.map((header) => header.header);
  for (const header of ['Sec-Fetch-Dest', 'Sec-Fetch-Site', 'Sec-Fetch-Mode', 'Sec-Fetch-User']) {
    assert.ok(setHeaders.includes(header), `sem ${header}`);
  }
});

/* ------------------------------------------------------------------ *
 * Configuração versionada
 * ------------------------------------------------------------------ */

test('config versionada espelha o catálogo e as flags', () => {
  assert.equal(config.version, pkg.version);
  assert.equal(config.providers.length, PROVIDER_METADATA.length);
  for (const [index, provider] of PROVIDER_METADATA.entries()) {
    const actual = config.providers[index];
    assert.equal(actual.id, provider.id);
    assert.equal(actual.url, provider.url);
    assert.equal(actual.supportIframe, provider.supportIframe);
    assert.equal(actual.enabled, provider.enabled);
  }
  assert.ok(config.providers.some((p) => p.supportIframe === false && p.blockedReason), 'faltou provedor só-em-aba');
});

test('schema zod aceita configuração válida e rejeita inválida', () => {
  assert.equal(configSchema.safeParse(config).success, true);
  assert.equal(configSchema.safeParse({ version: '1' }).success, false);
  assert.equal(configSchema.safeParse({ version: '1', providers: [] }).success, false);
  assert.equal(
    configSchema.safeParse({ version: '1', providers: [{ id: 'x', name: 'X', url: 'http://inseguro', supportIframe: true }] }).success,
    false,
  );
});

test('loadRemoteConfig cai no fallback quando a rede falha', async () => {
  const fallback = configSchema.parse(config);
  const result = await loadRemoteConfig({
    fallback,
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });
  assert.equal(result.source, 'fallback');
  assert.equal(result.config.providers.length, config.providers.length);
});

test('loadRemoteConfig usa cache válido antes da rede', async () => {
  const fallback = configSchema.parse(config);
  const now = Date.now();
  const result = await loadRemoteConfig({
    fallback,
    now: () => now,
    storage: {
      get: async () => ({ dz23Config: { fetchedAt: now - 1000, config } }),
      set: async () => undefined,
    },
    fetchImpl: async () => {
      throw new Error('não deveria buscar');
    },
  });
  assert.equal(result.source, 'cache');
});

/* ------------------------------------------------------------------ *
 * Protocolo
 * ------------------------------------------------------------------ */

test('parseAsk valida campos e limita tamanho', () => {
  const valid = {
    source: APP_SOURCE,
    type: 'DZ23_ASK',
    id: 'ask-12345678',
    provider: 'chatgpt',
    text: 'pergunta',
    submit: true,
  };
  assert.deepEqual(parseAsk(valid)?.provider, 'chatgpt');
  assert.equal(parseAsk({ ...valid, source: 'outro' }), null);
  assert.equal(parseAsk({ ...valid, text: '   ' }), null);
  assert.equal(parseAsk({ ...valid, text: 'x'.repeat(20001) }), null);
  assert.equal(parseAsk({ ...valid, id: 'curto' }), null);
  assert.equal(parseAsk('texto'), null);
});

test('parseAsk aceita seletores válidos e descarta inválidos', () => {
  const base = { source: APP_SOURCE, type: 'DZ23_ASK', id: 'ask-12345678', provider: 'chatgpt', text: 'oi' };
  const withSelectors = parseAsk({
    ...base,
    selectors: { input: ['#a'], send: ['#b'], answer: ['#c'] },
  });
  assert.deepEqual(withSelectors?.selectors, { input: ['#a'], send: ['#b'], answer: ['#c'] });
  assert.equal(parseAsk({ ...base, selectors: { input: [], send: [], answer: [] } })?.selectors, undefined);
});

test('parseContent valida mensagens do content script', () => {
  const answer = parseContent({ source: CONTENT_SOURCE, type: 'DZ23_ANSWER', id: 'ask-1', text: 'resposta' });
  assert.ok(answer && answer.type === 'DZ23_ANSWER');
  assert.equal(parseContent({ source: CONTENT_SOURCE, type: 'DZ23_STATUS', id: 'a', state: 'talvez' }), null);
  assert.equal(parseContent({ source: 'evil', type: 'DZ23_ANSWER', id: 'a', text: 'x' }), null);
  assert.equal(parseContent({ source: CONTENT_SOURCE, type: 'DZ23_READY', host: 'chatgpt.com' })?.type, 'DZ23_READY');
});

test('isAllowedOrigin é comparação exata', () => {
  assert.equal(isAllowedOrigin('https://chatgpt.com', ['https://chatgpt.com']), true);
  assert.equal(isAllowedOrigin('https://chatgpt.com.evil.com', ['https://chatgpt.com']), false);
  assert.equal(isAllowedOrigin('http://chatgpt.com', ['https://chatgpt.com']), false);
});

test('construtores de mensagem limitam texto', () => {
  assert.equal(statusMessage('a', 'sent').state, 'sent');
  assert.equal(statusMessage('a', 'failed', 'motivo').reason, 'motivo');
  assert.ok(answerMessage('a', 'x'.repeat(40000)).text.length <= 30000);
  assert.equal(readyMessage('chatgpt.com').host, 'chatgpt.com');
});

/* ------------------------------------------------------------------ *
 * Adaptadores, páginas e fontes
 * ------------------------------------------------------------------ */

test('adaptadores resolvem host normalizado (F4) e cobrem os quatro iniciais', () => {
  assert.equal(normalizeHost('WWW.ChatGPT.com'), 'chatgpt.com');
  for (const host of ['chatgpt.com', 'www.chatgpt.com', 'claude.ai', 'chat.deepseek.com', 'gemini.google.com']) {
    assert.ok(adapterForHost(host), `sem adaptador para ${host}`);
  }
  for (const host of ['kimi.com', 'www.kimi.com', 'minimax.io', 'perplexity.ai']) {
    assert.ok(adapterForHost(host), `F4: host ${host} não resolve`);
  }
  assert.equal(adapterForHost('exemplo.com'), null);
  for (const host of hosts()) {
    const adapter = adapterForHost(host);
    assert.ok(adapter.input.length && adapter.send.length && adapter.response.length, host);
  }
  assert.ok(GENERIC_ADAPTER.input.length && GENERIC_ADAPTER.response.length);
  assert.ok(Object.keys(ADAPTERS).length >= 7);
});

test('página compare tem fluxo de duas páginas e lote', () => {
  assert.match(compareHtml, /id="prompt"/);
  assert.match(compareHtml, /id="grid"/);
  assert.match(compareHtml, /id="queue"/);
  assert.match(compareJs, /URLSearchParams/);
  assert.match(compareJs, /sites/);
  assert.match(compareJs, /DZ23_ASK/);
  assert.match(compareJs, /DZ23_STORE_ANSWER/);
  assert.ok(!/eval\s*\(|new Function/.test(compareJs));
});

test('content script só age em iframe e valida origem', async () => {
  const source = await readFile(join(root, 'extension-src', 'content.ts'), 'utf8');
  assert.match(source, /window\.top === window\.self/);
  assert.match(source, /event\.origin !== PARENT_ORIGIN/);
  assert.match(source, /event\.source !== window\.parent/);
  assert.match(source, /chrome\.runtime\.id/);
  assert.ok(!/eval\s*\(|new Function/.test(source));
});

test('service worker usa permissão e regra dinâmica para domínio personalizado', async () => {
  const source = await readFile(join(root, 'extension-src', 'background.ts'), 'utf8');
  assert.match(source, /chrome\.permissions\.request/);
  assert.match(source, /updateDynamicRules/);
  assert.match(source, /requestDomains/);
  assert.ok(!/['"]main_frame['"]/.test(source));
});

test('arquivos da extensão existem e não há sobra de popup', async () => {
  for (const file of ['compare.html', 'compare.css', 'compare.js', 'public-key.txt']) {
    const info = await stat(ext(file));
    assert.ok(info.size > 100, `${file} vazio`);
  }
  for (const ghost of ['popup.html', 'popup.js', 'panel.html', 'inject.js', 'catalog.json']) {
    await assert.rejects(stat(ext(ghost)), `${ghost} não deveria existir`);
  }
});
