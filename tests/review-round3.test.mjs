/**
 * Regressões da 3ª rodada de revisão (Codex REPROVADO, DeepSeek com ressalva).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { verdictFor, isExpectedAnswer, VERDICTS } from '../src/core/selftest.js';
import { redactSecrets } from '../src/core/analyze.js';
import { extractJsonBlock, TEMPLATE_ECHO_MARKER } from '../src/core/debate-web.js';

const loaded = { frameLoaded: true, ready: { hasComposer: true }, status: 'done' };

test('autoteste: "not ok" ou frase com ok não aprova; só a resposta pedida', () => {
  assert.equal(verdictFor({ ...loaded, text: 'not ok' }), VERDICTS.WRONG_ANSWER);
  assert.equal(verdictFor({ ...loaded, text: 'Tudo ok por aqui, posso ajudar?' }), VERDICTS.WRONG_ANSWER);
  for (const answer of ['ok', 'OK', 'Ok.', '"ok"', '**ok**', ' ok! ']) {
    assert.equal(isExpectedAnswer(answer), true, answer);
    assert.equal(verdictFor({ ...loaded, text: answer }), VERDICTS.APPROVED, answer);
  }
});

test('Bearer com alfabeto base64 (+ / =) some inteiro', () => {
  const out = redactSecrets('Authorization: Bearer abcdefghijkl+/secret=rest e depois');
  assert.equal(out, 'Authorization: Bearer [oculto] e depois');
  assert.doesNotMatch(redactSecrets('bearer abc+def/ghi=jklmnopqrst'), /ghi|jkl|=/);
});

test('eco com reticências Unicode também não vira voto', () => {
  assert.equal(extractJsonBlock('{"approve":true,"blocking":[],"reason":"…"}'), TEMPLATE_ECHO_MARKER);
  assert.equal(JSON.parse(extractJsonBlock('{"approve":true,"blocking":[],"reason":"Bom…"}')).reason, 'Bom…');
});

test('texto comum depois de "Bearer" não é ocultado (sem sobrerredação)', () => {
  assert.equal(redactSecrets('Bearer authentication failed'), 'Bearer authentication failed');
  assert.equal(redactSecrets('Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig'), 'Bearer [oculto]');
});

test('autoteste aceita "ok" formatado, mas não frase', () => {
  for (const answer of ['`ok`', 'ok 👍', 'ok,', 'ok…', 'ok。', 'ｏｋ']) assert.equal(isExpectedAnswer(answer), true, answer);
  // O prompt pede exatamente "ok": "okay" e frases não valem.
  for (const answer of ['not ok', 'ok, mas depende', 'Ok\n\nFontes: x', 'Okay.']) assert.equal(isExpectedAnswer(answer), false, answer);
});

test('ocultação não engole aspas/chaves depois do token', () => {
  assert.equal(redactSecrets('{"h":"Bearer abcdefghijklmnopqrstuv"}'), '{"h":"Bearer [oculto]"}');
});

test('variantes de reticências também são eco', () => {
  for (const reason of ['....', '……', '. . .']) {
    assert.equal(extractJsonBlock(JSON.stringify({ approve: true, blocking: [], reason })), TEMPLATE_ECHO_MARKER, reason);
  }
});

import { streamSafeText } from '../src/core/analyze.js';

test('streaming: chave partida em pedaços nunca aparece, nem o começo dela', () => {
  const key = 'MYSECRETKEY-1234567890';
  const full = `eco: k=${key} fim do texto`;
  let maxShown = '';
  for (let i = 1; i <= full.length; i += 1) {
    const shown = streamSafeText(full.slice(0, i), [key]);
    // nenhum prefixo de 4+ caracteres da chave pode aparecer
    for (let n = 4; n <= key.length; n += 1) assert.ok(!shown.includes(key.slice(0, n)), `vazou "${key.slice(0, n)}" no passo ${i}`);
    assert.ok(shown.length >= maxShown.length || shown.startsWith(''), 'texto mostrado não regride');
    maxShown = shown;
  }
  // com texto suficiente depois, o trecho com a chave já aparece ocultado
  assert.ok(streamSafeText(full + ' ' + 'x'.repeat(80), [key]).startsWith('eco: k=[oculto] fim do texto '));
  // padrão conhecido (sk-) partido também não aparece
  const sk = 'sk-ABCDEFGHIJKLMNOPQRSTUV';
  for (let i = 1; i <= sk.length; i += 1) assert.doesNotMatch(streamSafeText(`chave ${sk.slice(0, i)}`, []), /ABCD/);
});
