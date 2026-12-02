import test from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDERS, PROVIDER_BY_ID } from '../src/data/providers.js';
import { completeness, compatibilityFor, COMPATIBILITY, STATUS } from '../src/data/compatibility.js';
import { ROLES, createMission, CONSENSUS_LIMITS } from '../src/core/consensus.js';
import { LIMITS } from '../src/core/schema.js';

const REQUIRED = [
  'ChatGPT',
  'Claude',
  'Gemini',
  'DeepSeek',
  'Grok',
  'Qwen',
  'Perplexity',
  'Copilot',
  'Kimi',
  'Le Chat',
  'Poe',
  'HuggingChat',
  'AI Studio',
  'OpenRouter',
  'Manus',
  'Lovable',
  'Replit',
  'v0',
  'NotebookLM',
  'Ollama',
  'Groq',
  'Cerebras',
  'MiniMax',
  'Bolt',
  'Cursor',
  'LMArena',
  'Consensus',
  'Elicit',
];

test('catálogo preserva e amplia: no mínimo 28 plataformas', () => {
  assert.ok(PROVIDERS.length >= 28, `catálogo com ${PROVIDERS.length}`);
  const names = new Set(PROVIDERS.map((provider) => provider.name));
  for (const name of REQUIRED) assert.ok(names.has(name), `faltou ${name}`);
});

test('catálogo não tem ids duplicados e todo id resolve', () => {
  const ids = PROVIDERS.map((provider) => provider.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.ok(PROVIDER_BY_ID.get(id));
});

test('os 25 perfis de especialistas continuam existindo', () => {
  assert.equal(ROLES.length, 25);
  assert.ok(ROLES.includes('Tech Lead'));
  assert.ok(ROLES.includes('Security Engineer'));
  assert.ok(ROLES.includes('Reverse Engineering'));
});

test('não há limite fixo de provedores cadastrados', () => {
  assert.ok(LIMITS.customProviders >= 1000, 'limite de produto não pode ser 50');
  assert.ok(LIMITS.panels >= 9, 'participantes do workspace não podem parar em 9');
});

test('o time do orquestrador passa de 8 e a concorrência é validada', () => {
  const team = Array.from({ length: 12 }, (_, index) => ({ id: `a${index}`, role: 'Tech Lead' }));
  const mission = createMission('Objetivo grande', team, { idFactory: () => 'm1', now: 1 });
  assert.equal(mission.team.length, 12);
  assert.equal(mission.concurrency, CONSENSUS_LIMITS.concurrencyDefault);
  assert.equal(createMission('x', team.slice(0, 9), { concurrency: 12, idFactory: () => 'm2', now: 1 }).concurrency, 12);
  assert.throws(() => createMission('x', team, { concurrency: 0 }), /Concorrência/);
  assert.throws(() => createMission('x', team, { concurrency: 13 }), /Concorrência/);
  const tooBig = Array.from({ length: CONSENSUS_LIMITS.teamMax + 1 }, (_, index) => ({ id: `b${index}`, role: 'Tech Lead' }));
  assert.throws(() => createMission('x', tooBig), /participantes/);
});

test('cada plataforma tem classificação individual e honesta', () => {
  assert.equal(completeness().total, PROVIDERS.length);
  for (const provider of PROVIDERS) {
    const compat = compatibilityFor(provider.id);
    assert.ok(compat, `sem classificação para ${provider.id}`);
    assert.ok([STATUS.VERIFIED, STATUS.NOT_TESTED, STATUS.UNAVAILABLE].includes(compat.iframe));
    assert.equal(compat.apiVerified, false, 'nenhuma API foi exercitada com chave real');
  }
  assert.equal(compatibilityFor('chatgpt').iframe, STATUS.VERIFIED);
  assert.equal(compatibilityFor('claude').iframe, STATUS.VERIFIED);
  assert.equal(compatibilityFor('deepseek').iframe, STATUS.VERIFIED);
  assert.equal(compatibilityFor('gemini').iframe, STATUS.UNAVAILABLE);
  assert.equal(compatibilityFor('kimi').iframe, STATUS.NOT_TESTED);
  assert.equal(compatibilityFor('gemini').iframeReason !== null, true);
});

test('ferramentas especializadas não entram como participante automático', () => {
  for (const id of ['v0', 'lovable', 'bolt', 'cursor', 'elicit', 'consensus', 'replit', 'manus']) {
    const compat = compatibilityFor(id);
    assert.equal(compat.toolOnly, true, `${id} deveria ser atalho`);
  }
  assert.equal(COMPATIBILITY.chatgpt.toolOnly, false);
});

test('modalidades cobrem web, api, local e manual', () => {
  const modalities = new Set(Object.values(COMPATIBILITY).map((entry) => entry.modality));
  for (const modality of ['web', 'manual', 'local']) assert.ok(modalities.has(modality), modality);
  assert.equal(compatibilityFor('openrouter').api, 'endpoint-conhecido');
  assert.equal(compatibilityFor('ollama').modality, 'local');
});
