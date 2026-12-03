import test from 'node:test';
import assert from 'node:assert/strict';

import {
  sanitizeApiProfiles,
  isSafeBaseUrl,
  participantId,
  profileIdFromParticipant,
  newProfileId,
  profileLabel,
  MAX_API_PROFILES
} from '../src/core/api-profiles.js';

test('perfil válido é normalizado e ganha o protocolo pela URL', () => {
  const [anthropic, ollama] = sanitizeApiProfiles([
    { id: 'p1', name: '  Claude  API ', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-5' },
    { id: 'p2', baseUrl: 'http://localhost:11434/v1', model: 'qwen3:8b' }
  ]);
  assert.deepEqual(anthropic, { id: 'p1', name: 'Claude API', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-5', protocol: 'anthropic' });
  assert.equal(ollama.name, 'qwen3:8b', 'sem nome usa o modelo');
  assert.equal(ollama.protocol, 'openai');
});

test('chave nunca vai por http para host remoto', () => {
  assert.equal(isSafeBaseUrl('http://api.exemplo.com/v1'), false);
  assert.equal(isSafeBaseUrl('http://127.0.0.1:11434/v1'), true);
  assert.equal(isSafeBaseUrl('https://openrouter.ai/api/v1'), true);
  assert.equal(isSafeBaseUrl('javascript:alert(1)'), false);
  // Perfil http sem chave (Ollama em outra máquina) é aceito no formato; a chave é barrada no
  // cadastro e em toda chamada (ver model-call.test: "com chave, http para host remoto é recusado").
  assert.equal(sanitizeApiProfiles([{ id: 'x', baseUrl: 'http://192.168.0.5:11434/v1', model: 'm' }]).length, 1);
  assert.deepEqual(sanitizeApiProfiles([{ id: 'y', baseUrl: 'http://u:p@api.exemplo.com/v1', model: 'm' }]), []);
});

test('entradas inválidas, duplicadas e excesso são descartados', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, baseUrl: 'https://api.openai.com/v1', model: 'gpt' }));
  assert.equal(sanitizeApiProfiles(many).length, MAX_API_PROFILES);
  assert.deepEqual(
    sanitizeApiProfiles([null, { id: 'a', baseUrl: 'https://x.ai', model: '' }, { id: 'b', baseUrl: 'https://x.ai', model: 'm' }, { id: 'b', baseUrl: 'https://y.ai', model: 'n' }]).map((p) => p.id),
    ['b']
  );
  assert.equal(sanitizeApiProfiles([{ id: '<img>', baseUrl: 'https://x.ai', model: 'm' }])[0].id, 'img', 'id só com [a-z0-9-]');
});

test('id de participante ida e volta; rótulo nunca mostra chave', () => {
  assert.equal(profileIdFromParticipant(participantId('p3')), 'p3');
  assert.equal(profileIdFromParticipant('chatgpt'), '');
  // Id aleatório: nunca reaproveita o de um perfil apagado.
  const id = newProfileId([{ id: 'p1' }], () => '0f8e-ABC');
  assert.equal(id, 'p-0f8eabc');
  assert.notEqual(newProfileId([]), newProfileId([]));
  assert.equal(profileLabel({ name: 'Groq', model: 'llama' }, false), 'Groq · llama (sem chave)');
});
