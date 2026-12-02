import test from 'node:test';
import assert from 'node:assert/strict';
import { PIX } from '../src/data/pix.js';
import { crc16, validatePix, pixField } from '../src/core/pix.js';

test('codigo Pix oficial tem CRC16 valido', () => {
  const result = validatePix(PIX.code);
  assert.equal(result.ok, true, `CRC esperado ${result.expected}, veio ${result.provided}`);
  assert.match(PIX.code, /br\.gov\.bcb\.pix/);
  assert.equal(pixField(PIX.code, '59'), PIX.beneficiary.toUpperCase());
});

test('codigo adulterado falha e motivo e explicito', () => {
  const bad = PIX.code.replace('LEANDRO MARCOS PRADO', 'OUTRA PESSOA');
  const result = validatePix(bad);
  assert.equal(result.ok, false);
  assert.notEqual(result.expected, result.provided);
  assert.equal(validatePix('sem crc').ok, false);
  assert.equal(validatePix('').ok, false);
});

test('CRC e estavel para o payload base', () => {
  const base = PIX.code.slice(0, PIX.code.lastIndexOf('6304') + 4);
  assert.equal(crc16(base), PIX.code.slice(-4));
  assert.equal(crc16('123456789'), '29B1');
});
