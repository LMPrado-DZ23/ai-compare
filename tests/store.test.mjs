import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SETTINGS_DEFAULTS,
  mergeRuns,
  parseImportPayload,
  sanitizeSettings,
  toExportPayload
} from '../src/core/store.js';

test('sanitizeSettings aplica defaults', () => {
  const settings = sanitizeSettings(null);
  assert.deepEqual(settings.enabledProviders, SETTINGS_DEFAULTS.enabledProviders);
  assert.equal(settings.maxPanels, SETTINGS_DEFAULTS.maxPanels);
  assert.equal(settings.recordHistory, true);
  assert.equal(settings.iframeMode, true);
});

test('sanitizeSettings limita e descarta lixo', () => {
  const settings = sanitizeSettings({
    enabledProviders: ['chatgpt', 'inexistente', 'chatgpt'],
    maxPanels: 99,
    maxHistory: 2,
    templateId: 42,
    api: { baseUrl: 'https://x', model: 'm', protocol: 'rpc' }
  });
  assert.deepEqual(settings.enabledProviders, ['chatgpt']);
  assert.equal(settings.maxPanels, 9);
  assert.equal(settings.maxHistory, 10);
  assert.equal(settings.templateId, SETTINGS_DEFAULTS.templateId);
  assert.equal(settings.api.protocol, 'openai');
});

test('lista vazia de provedores volta ao default', () => {
  const settings = sanitizeSettings({ enabledProviders: [] });
  assert.deepEqual(settings.enabledProviders, SETTINGS_DEFAULTS.enabledProviders);
});

test('mergeRuns mantem a versao mais recente por id', () => {
  const merged = mergeRuns(
    [
      { id: 'a', createdAt: 1, prompt: 'antigo' },
      { id: 'b', createdAt: 5, prompt: 'b' }
    ],
    [
      { id: 'a', createdAt: 10, prompt: 'novo' },
      { id: 'c', createdAt: 2, prompt: 'c' }
    ]
  );
  assert.equal(merged.length, 3);
  assert.equal(merged[0].id, 'a');
  assert.equal(merged[0].prompt, 'novo');
  assert.ok(merged.findIndex((run) => run.id === 'c') > 0);
});

test('toExportPayload nunca inclui a chave', () => {
  const payload = toExportPayload({
    settings: { api: { baseUrl: 'https://x', model: 'm' }, apiKey: 'sk-secreta' },
    runs: [{ id: 'a', createdAt: 1 }]
  });
  const text = JSON.stringify(payload);
  assert.equal(payload.format, 'ai-compare-replica/v1');
  assert.ok(!text.includes('sk-secreta'));
  assert.equal(payload.runs.length, 1);
});

test('parseImportPayload valida o formato', () => {
  assert.throws(() => parseImportPayload(null), /invalido/);
  assert.throws(() => parseImportPayload({ format: 'outro' }), /formato/);
  const parsed = parseImportPayload({ format: 'ai-compare-replica/v1', settings: { maxPanels: 3 }, runs: [] });
  assert.equal(parsed.settings.maxPanels, 3);
});
