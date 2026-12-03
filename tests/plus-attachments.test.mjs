import test from 'node:test';
import assert from 'node:assert/strict';
import { createAttachment, composeGoal, preparePrompt, ATTACHMENT_LIMITS } from '../src/plus/core/attachments.js';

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

test('truncamento respeita o teto exato, inclusive o aviso', () => {
  const composed = composeGoal('oi', [createAttachment('a.txt', 'x'.repeat(1000))], 120);
  assert.equal(composed.length, 120, `esperado teto exato, veio ${composed.length}`);
  assert.ok(composed.endsWith('[... anexos truncados]'));
  const tiny = composeGoal('oi', [createAttachment('a.txt', 'y'.repeat(50))], 5);
  assert.equal(tiny.length, 5);
});

test('preparePrompt mantem anexo fora do draft persistido', () => {
  const attachments = [createAttachment('segredo.txt', 'CONTEUDO-QUE-NAO-PODE-PERSISTIR')];
  const { draft, goal } = preparePrompt('Resuma', attachments);
  assert.equal(draft, 'Resuma');
  assert.ok(!draft.includes('CONTEUDO-QUE-NAO-PODE-PERSISTIR'));
  assert.ok(goal.includes('CONTEUDO-QUE-NAO-PODE-PERSISTIR'));
  assert.ok(goal.startsWith('Resuma'));
});

test('limita a quantidade de anexos e valida o teto', () => {
  const many = Array.from({ length: ATTACHMENT_LIMITS.files + 3 }, (_, index) => createAttachment(`f${index}.txt`, `t${index}`));
  const composed = composeGoal('g', many);
  assert.equal((composed.match(/--- ANEXO:/g) ?? []).length, ATTACHMENT_LIMITS.files);
  assert.throws(() => composeGoal('g', [], 0), /Limite/);
});
