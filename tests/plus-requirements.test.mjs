import test from 'node:test';
import assert from 'node:assert/strict';
import { addRequirement, requirementsBlock, applyRequirements, REQUIREMENT_LIMITS } from '../src/plus/core/requirements.js';

test('adiciona requisito, deduplica e limita', () => {
  let list = addRequirement([], '  usar Postgres  ');
  assert.deepEqual(list, ['usar Postgres']);
  list = addRequirement(list, 'usar Postgres');
  assert.equal(list.length, 1);
  list = addRequirement(list, 'sem fonte paga');
  assert.deepEqual(list, ['usar Postgres', 'sem fonte paga']);
  assert.throws(() => addRequirement([], '  '), /muito curto/);
  for (let index = 0; index < 15; index += 1) list = addRequirement(list, `req ${index}`);
  assert.equal(list.length, REQUIREMENT_LIMITS.max);
  assert.equal(addRequirement([], 'x'.repeat(3000))[0].length, REQUIREMENT_LIMITS.chars);
});

test('bloco e aplicacao preservam prompt original', () => {
  assert.equal(requirementsBlock([]), '');
  const block = requirementsBlock(['um', 'dois']);
  assert.match(block, /REQUISITOS ADICIONADOS/);
  assert.match(block, /- um/);
  const prompt = applyRequirements('PROMPT BASE', ['um']);
  assert.ok(prompt.startsWith('REQUISITOS ADICIONADOS'));
  assert.ok(prompt.endsWith('PROMPT BASE'));
  assert.equal(applyRequirements('SO PROMPT', []), 'SO PROMPT');
});
