/**
 * Regressões da 5ª rodada (DeepSeek e Codex REPROVARAM 365d261+616125c).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { backendFingerprint, findDuplicateBackend, isSafeBaseUrl, newProfileId } from '../src/core/api-profiles.js';
import { debateCheckpoint, readDebateCheckpoint, prepareDebate, defaultRoles } from '../src/core/debate-web.js';
import { redactSecrets } from '../src/core/analyze.js';

test('id de perfil apagado nunca é reaproveitado (debate retomado não troca de modelo)', () => {
  const ids = new Set(Array.from({ length: 200 }, () => newProfileId([])));
  assert.equal(ids.size, 200);
});

test('mesmo backend + mesmo modelo é o mesmo votante, mesmo com outro nome ou URL equivalente', () => {
  const a = { id: 'p1', protocol: 'openai', baseUrl: 'http://localhost:11434/v1/', model: 'qwen3:8b' };
  const b = { id: 'local:ollama', protocol: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', model: 'QWEN3:8B' };
  assert.equal(backendFingerprint(a), backendFingerprint(b));
  assert.deepEqual(findDuplicateBackend([a, b]).map((item) => item.id), ['p1', 'local:ollama']);
  assert.equal(findDuplicateBackend([a, { ...b, model: 'llama3.2' }]), null);
});

test('URL com credencial embutida é recusada (apareceria na tela)', () => {
  for (const url of ['https://user:pass@api.x.com/v1', 'https://api.x.com/v1?key=AIzaSECRET', 'https://api.x.com/v1#token']) {
    assert.equal(isSafeBaseUrl(url), false, url);
  }
  assert.equal(isSafeBaseUrl('https://api.x.com/v1'), true);
});

test('ponto salvo forjado ou corrompido não é oferecido para retomar', () => {
  const team = defaultRoles(['chatgpt', 'gemini']);
  const { debate } = prepareDebate({ goal: 'X', team, mode: 'consensus', maxRounds: 2 });
  const bad = [
    { ...debate, mode: 'invalid' },
    { ...debate, stage: 'xyz' },
    { ...debate, maxRounds: 999 },
    { ...debate, round: 99 },
    { ...debate, records: [null] },
    { ...debate, records: [{ agent: 'intruso', stage: 'proposal', round: 1, text: 'x' }] },
    { ...debate, history: 'nope' },
    { ...debate, team: [debate.team[0], { ...debate.team[0] }] },
    { ...debate, synthesizerId: 'ninguem' },
    { ...debate, labels: { chatgpt: 'P1' } }
  ];
  for (const state of bad) assert.equal(readDebateCheckpoint(debateCheckpoint(state)), null, JSON.stringify(state).slice(0, 80));
  assert.ok(readDebateCheckpoint(debateCheckpoint(debate)), 'estado válido continua aceito');
  const kept = readDebateCheckpoint(debateCheckpoint(debate, { names: { chatgpt: { x: 1 }, gemini: 'Gemini' }, backends: { a: 'f', b: 3 } }));
  assert.deepEqual(kept.names, { gemini: 'Gemini' }, 'nome que não é texto é descartado');
  assert.deepEqual(kept.backends, { a: 'f' });
});

test('ocultação cobre gsk_, xai-, hf_, x-api-key e a chave exata, sem apagar texto comum', () => {
  const out = redactSecrets(
    'gsk_ABCDEFGHIJKLMNOPQRST xai-ABCDEFGHIJKLMNOPQRS hf_ABCDEFGHIJKLMNOPQRS x-api-key: 3f9a8b7c6d5e prefix_sk-abcdefghijklmnopqr Bearer "tokenlongoabcdefghijkl"'
  );
  assert.doesNotMatch(out, /ABCDEFGHIJ|3f9a8b7c|abcdefghijklmnopqr|tokenlongo/);
  assert.equal(redactSecrets('the pk-2024-release-notes doc'), 'the pk-2024-release-notes doc');
  assert.equal(redactSecrets('falhou com minha-chave-local-xyz', ['minha-chave-local-xyz']), 'falhou com [oculto]');
});
