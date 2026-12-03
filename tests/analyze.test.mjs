import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PROTOCOLS,
  buildRequest,
  describeError,
  detectProtocol,
  extractDelta,
  extractFullText,
  isHttpUrl,
  normalizeBaseUrl,
  readSse
} from '../src/core/analyze.js';

function streamOf(chunks) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  });
}

test('detectProtocol infere pela URL', () => {
  assert.equal(detectProtocol('https://api.anthropic.com'), PROTOCOLS.ANTHROPIC);
  assert.equal(detectProtocol('https://generativelanguage.googleapis.com'), PROTOCOLS.GEMINI);
  assert.equal(detectProtocol('https://api.deepseek.com/v1'), PROTOCOLS.OPENAI);
  assert.equal(detectProtocol('http://localhost:11434/v1'), PROTOCOLS.OPENAI);
});

test('normalizeBaseUrl aceita host, /v1 e endpoint completo', () => {
  assert.equal(normalizeBaseUrl('openai', 'https://api.openai.com'), 'https://api.openai.com/v1');
  assert.equal(normalizeBaseUrl('openai', 'https://api.openai.com/v1/'), 'https://api.openai.com/v1');
  assert.equal(normalizeBaseUrl('openai', 'https://api.openai.com/v1/chat/completions'), 'https://api.openai.com/v1');
  assert.equal(normalizeBaseUrl('anthropic', 'https://api.anthropic.com/v1/messages'), 'https://api.anthropic.com');
  assert.equal(normalizeBaseUrl('gemini', 'https://generativelanguage.googleapis.com/v1beta'), 'https://generativelanguage.googleapis.com');
});

test('isHttpUrl recusa lixo', () => {
  assert.equal(isHttpUrl('https://ok.example'), true);
  assert.equal(isHttpUrl('file:///etc/passwd'), false);
  assert.equal(isHttpUrl('nao e url'), false);
});

test('buildRequest openai monta corpo e headers', () => {
  const built = buildRequest({
    protocol: 'openai',
    baseUrl: 'https://api.example.com/v1',
    model: 'modelo',
    apiKey: 'k',
    system: 'seja breve',
    messages: [{ role: 'user', content: 'oi' }],
    stream: true
  });
  assert.equal(built.url, 'https://api.example.com/v1/chat/completions');
  assert.equal(built.init.headers.Authorization, 'Bearer k');
  const body = JSON.parse(built.init.body);
  assert.equal(body.model, 'modelo');
  assert.equal(body.stream, true);
  assert.deepEqual(body.messages[0], { role: 'system', content: 'seja breve' });
});

test('buildRequest anthropic usa x-api-key e versiona', () => {
  const built = buildRequest({
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude',
    apiKey: 'k',
    messages: [{ role: 'user', content: 'oi' }]
  });
  assert.equal(built.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(built.init.headers['x-api-key'], 'k');
  assert.ok(built.init.headers['anthropic-version']);
  assert.equal(JSON.parse(built.init.body).max_tokens, 4096);
});

test('buildRequest gemini usa x-goog-api-key e stream', () => {
  const built = buildRequest({
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    model: 'gemini-2.5-flash',
    apiKey: 'k',
    messages: [{ role: 'user', content: 'oi' }]
  });
  assert.match(built.url, /models\/gemini-2\.5-flash:streamGenerateContent\?alt=sse$/);
  assert.equal(built.init.headers['x-goog-api-key'], 'k');
});

test('buildRequest recusa configuracao incompleta', () => {
  assert.throws(() => buildRequest({ protocol: 'openai', baseUrl: '', model: 'x', messages: [] }), /baseUrl/);
  assert.throws(() => buildRequest({ protocol: 'openai', baseUrl: 'https://a.example', model: '', messages: [] }), /model/);
});

test('extractDelta entende os tres protocolos', () => {
  assert.deepEqual(
    extractDelta('openai', { choices: [{ delta: { content: 'oi' } }] }),
    { text: 'oi', reasoning: '' }
  );
  assert.deepEqual(
    extractDelta('anthropic', { type: 'content_block_delta', delta: { type: 'text_delta', text: 'a' } }),
    { text: 'a', reasoning: '' }
  );
  const gemini = extractDelta('gemini', { candidates: [{ content: { parts: [{ text: 'x' }, { text: 'r', thought: true }] } }] });
  assert.equal(gemini.text, 'x');
  assert.equal(gemini.reasoning, 'r');
});

test('extractFullText le corpo nao-stream', () => {
  assert.equal(extractFullText('openai', { choices: [{ message: { content: 'ok' } }] }), 'ok');
  assert.equal(extractFullText('anthropic', { content: [{ type: 'text', text: 'a' }, { type: 'thinking', text: 'b' }] }), 'a');
  assert.equal(extractFullText('gemini', { candidates: [{ content: { parts: [{ text: 'g' }] } }] }), 'g');
  assert.equal(extractFullText('openai', null), '');
});

test('readSse concatena deltas e para no [DONE]', async () => {
  const body = streamOf([
    'data: {"choices":[{"delta":{"content":"Ola"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":" mundo"}}]}\n\n',
    'data: [DONE]\n\n'
  ]);
  const chunks = [];
  const text = await readSse(body, 'openai', (chunk) => chunks.push(chunk));
  assert.equal(text, 'Ola mundo');
  assert.deepEqual(chunks, ['Ola', ' mundo']);
});

test('readSse propaga erro do provedor', async () => {
  const body = streamOf(['data: {"error":{"message":"cota"}}\n\n']);
  await assert.rejects(() => readSse(body, 'openai'), /cota/);
});

test('describeError traduz status', () => {
  assert.match(describeError(401), /Chave recusada/);
  assert.match(describeError(429), /Limite/);
  assert.match(describeError(503), /fora do ar/);
});
