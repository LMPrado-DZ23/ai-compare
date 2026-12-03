import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildAnalysisInput,
  isStable,
  isUsefulAnswer,
  normalizeText,
  pickBestAnswer,
  scoreAnswer,
  similarity,
  stripUiNoise,
  truncateForPrompt
} from '../src/core/extract.js';

test('normalizeText acha espaco e quebra de linha', () => {
  assert.equal(normalizeText('  a\r\n\r\n\r\nb  '), 'a\n\nb');
  assert.equal(normalizeText(null), '');
});

test('stripUiNoise remove cromo de interface e preserva o conteudo', () => {
  const raw = 'Resposta de verdade com conteudo.\nCopiar\nRegenerate\nOutra linha.';
  const cleaned = stripUiNoise(raw);
  assert.ok(cleaned.includes('Resposta de verdade'));
  assert.ok(cleaned.includes('Outra linha.'));
  assert.ok(!/^Copiar$/m.test(cleaned));
  assert.ok(!/^Regenerate$/m.test(cleaned));
});

test('isUsefulAnswer recusa placeholder curto', () => {
  assert.equal(isUsefulAnswer('ok'), false);
  assert.equal(isUsefulAnswer('Pensando…'), false);
  assert.equal(isUsefulAnswer('Esta e uma resposta longa o bastante para valer a pena.'), true);
});

test('pickBestAnswer escolhe o candidato mais informativo', () => {
  const best = pickBestAnswer([
    'curto',
    'Um texto bem maior, com pontuacao. Tem duas frases. E ainda um terceiro periodo!',
    'outro fragmento'
  ]);
  assert.match(best, /^Um texto bem maior/);
  assert.equal(pickBestAnswer(['a', '', 'b']), '');
});

test('scoreAnswer cresce com estrutura', () => {
  assert.ok(scoreAnswer('Um paragrafo.') < scoreAnswer('Um paragrafo.\n\nOutro paragrafo.'));
});

test('isStable compara capturas de streaming', () => {
  assert.equal(isStable('texto igual', 'texto igual'), true);
  assert.equal(isStable('a'.repeat(200), 'b'.repeat(200)), false);
  assert.equal(isStable('', 'algo'), false);
  assert.equal(isStable('Resposta completa com detalhes.', 'Resposta completa com detalhes!'), true);
});

test('similarity fica entre 0 e 1', () => {
  const value = similarity('abc def', 'abc xyz');
  assert.ok(value >= 0 && value <= 1);
  assert.equal(similarity('mesmo', 'mesmo'), 1);
});

test('truncateForPrompt corta e avisa', () => {
  const long = 'x'.repeat(50);
  const cut = truncateForPrompt(long, 10);
  assert.ok(cut.startsWith('xxxxxxxxxx'));
  assert.match(cut, /truncado/);
});

test('buildAnalysisInput distingue painel sem resposta', () => {
  const input = buildAnalysisInput([
    { name: 'A', status: 'done', text: 'resposta A' },
    { name: 'B', status: 'error', error: 'login exigido' }
  ]);
  assert.match(input, /### \[1\] A\nresposta A/);
  assert.match(input, /### \[2\] B\n\(sem resposta: login exigido\)/);
});
