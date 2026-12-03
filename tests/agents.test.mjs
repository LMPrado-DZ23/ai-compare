import test from 'node:test';
import assert from 'node:assert/strict';

import { AGENTS, buildAgentSystem, getAgent, sanitizeAgentIds } from '../src/core/agents.js';

test('existem oito agentes com id unico e prompt', () => {
  assert.equal(AGENTS.length, 8);
  const ids = new Set(AGENTS.map((agent) => agent.id));
  assert.equal(ids.size, 8);
  for (const agent of AGENTS) {
    assert.ok(agent.name.length > 3, `${agent.id}: nome curto`);
    assert.ok(agent.prompt.length > 40, `${agent.id}: prompt curto`);
    assert.ok(agent.description.length > 10, `${agent.id}: descricao curta`);
  }
});

test('getAgent devolve o agente e null para desconhecido', () => {
  assert.equal(getAgent('grill').name, 'Sabatina');
  assert.equal(getAgent('nao-existe'), null);
});

test('buildAgentSystem junta os escolhidos e ignora invalidos', () => {
  const system = buildAgentSystem(['grill', 'socratico', 'inventado']);
  assert.match(system, /### Sabatina/);
  assert.match(system, /### Questionamento socrático/);
  assert.ok(!system.includes('inventado'));
  assert.equal(buildAgentSystem([]), '');
});

test('sanitizeAgentIds deduplica e descarta desconhecido', () => {
  assert.deepEqual(sanitizeAgentIds(['grill', 'grill', 'x', 42]), ['grill']);
  assert.deepEqual(sanitizeAgentIds(null), []);
  assert.deepEqual(sanitizeAgentIds('grill'), []);
});
