import test from 'node:test';
import assert from 'node:assert/strict';
import { createAttachment, composeGoal, ATTACHMENT_LIMITS } from '../src/core/attachments.js';

test('cria anexo, remove NUL e respeita o limite por arquivo', () => {
  const a = createAttachment('  notas.txt  ', 'a\u0000b');
  assert.equal(a.name, 'notas.txt');
  assert.equal(a.text, 'ab');
  assert.equal(a.chars, 2);
  const big = createAttachment('grande.txt', 'x'.repeat(ATTACHMENT_LIMITS.perFileChars + 50));
  assert.equal(big.text.length, ATTACHMENT_LIMITS.perFileChars);
  assert.throws(() => createAttachment('', 'x'), /Nome/);
  assert.throws(() => createAttachment('a.txt', null), /Conteúdo/);
});

test('compõe objetivo com anexos nomeados, sem alterar o texto original', () => {
  const goal = 'Analise o contrato';
  const attachments = [createAttachment('contrato.md', '# Cláusula 1'), createAttachment('dados.csv', 'a,b\n1,2')];
  const composed = composeGoal(goal, attachments);
  assert.ok(composed.startsWith('Analise o contrato'));
  assert.ok(composed.includes('--- ANEXO: contrato.md ---'));
  assert.ok(composed.includes('# Cláusula 1'));
  assert.ok(composed.includes('--- ANEXO: dados.csv ---'));
  assert.equal(attachments[0].text, '# Cláusula 1');
});

test('ignora anexos vazios e trunca no teto total', () => {
  assert.equal(composeGoal('oi', []), 'oi');
  assert.equal(composeGoal('oi', [createAttachment('v.txt', '   ')]), 'oi');
  const composed = composeGoal('oi', [createAttachment('a.txt', 'x'.repeat(1000))], 120);
  assert.ok(composed.length <= 150);
  assert.ok(composed.includes('anexos truncados'));
});

test('limita a quantidade de anexos e valida o teto', () => {
  const many = Array.from({ length: ATTACHMENT_LIMITS.files + 3 }, (_, index) => createAttachment(`f${index}.txt`, `t${index}`));
  const composed = composeGoal('g', many);
  assert.equal((composed.match(/--- ANEXO:/g) ?? []).length, ATTACHMENT_LIMITS.files);
  assert.throws(() => composeGoal('g', [], 0), /Limite/);
});
