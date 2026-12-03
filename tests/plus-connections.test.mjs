import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONNECTION_STATES,
  classifyProbe,
  connectionLabel,
  connectionRecord,
  connectionsSummary,
  operationalIds,
} from '../src/plus/core/connections.js';

const chatgpt = { id: 'chatgpt', name: 'ChatGPT', supportIframe: true };
const gemini = { id: 'gemini', name: 'Gemini', supportIframe: false };

test('sonda com campo de mensagem vira conectado', () => {
  const classified = classifyProbe({ ok: true, hasInput: true, needsLogin: false, limit: false }, chatgpt, undefined);
  assert.equal(classified.state, 'connected');
  assert.match(classified.detail, /campo/);
});

test('sonda que pede login vira login; se antes estava conectado, vira expirada', () => {
  const probe = { ok: true, hasInput: false, needsLogin: true, limit: false };
  assert.equal(classifyProbe(probe, chatgpt, undefined).state, 'login');
  assert.equal(classifyProbe(probe, chatgpt, 'connected').state, 'expired');
});

test('limite/captcha vence login e campo', () => {
  const classified = classifyProbe({ ok: true, hasInput: true, needsLogin: true, limit: true }, chatgpt, 'connected');
  assert.equal(classified.state, 'limit');
});

test('falha de sonda sem aba registrada fica não testada, não indisponível', () => {
  assert.equal(classifyProbe({ ok: false, reason: 'aba não registrada para esta missão' }, chatgpt).state, 'untested');
  assert.equal(classifyProbe({ ok: false, reason: 'Could not establish connection' }, chatgpt).state, 'unavailable');
});

test('provedor sem suporte a painel e sem campo é incompatível com painel', () => {
  const classified = classifyProbe({ ok: true, hasInput: false, needsLogin: false, limit: false }, gemini, undefined);
  assert.equal(classified.state, 'panel_incompatible');
});

test('registro guarda estado, detalhe, hora e fonte', () => {
  const record = connectionRecord({ state: 'connected', detail: 'campo de mensagem disponível' }, 1700000000000);
  assert.deepEqual(record, {
    state: 'connected',
    detail: 'campo de mensagem disponível',
    checkedAt: 1700000000000,
    source: 'probe',
  });
});

test('só estados operacionais entram no orquestrador', () => {
  const connections = {
    chatgpt: { state: 'connected' },
    claude: { state: 'available' },
    gemini: { state: 'login' },
    deepseek: { state: 'limit' },
    grok: { state: 'api' },
    qwen: { state: 'expired' },
  };
  assert.deepEqual(operationalIds(connections).sort(), ['chatgpt', 'claude', 'grok']);
  const summary = connectionsSummary(connections);
  assert.equal(summary.operational, 3);
  assert.equal(summary.counts.login, 1);
  assert.equal(summary.counts.limit, 1);
});

test('rótulo é legível e cai em não testado', () => {
  assert.equal(connectionLabel({ state: 'connected' }), CONNECTION_STATES.connected.label);
  assert.equal(connectionLabel(undefined), CONNECTION_STATES.untested.label);
  assert.equal(connectionLabel({ state: 'inexistente' }), CONNECTION_STATES.untested.label);
});
