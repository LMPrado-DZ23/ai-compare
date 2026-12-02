/**
 * Validação do Pix Copia e Cola (EMV® QRCPS-MPM).
 * CRC16-CCITT-FALSE: polinômio 0x1021, init 0xFFFF, sobre os bytes até "6304".
 */
export function crc16(text) {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(String(text))) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function validatePix(code) {
  const value = String(code ?? '').trim();
  if (!value) return { ok: false, reason: 'Pix vazio' };
  const index = value.lastIndexOf('6304');
  if (index < 0) return { ok: false, reason: 'Sem campo 6304' };
  const base = value.slice(0, index + 4);
  const provided = value.slice(index + 4, index + 8).toUpperCase();
  if (!/^[0-9A-F]{4}$/.test(provided)) return { ok: false, reason: 'CRC ausente' };
  const expected = crc16(base);
  return { ok: provided === expected, expected, provided, crc: expected };
}

export function pixField(code, id) {
  const value = String(code ?? '');
  const pattern = new RegExp(`${id}(\\d{2})`, 'g');
  let match;
  while ((match = pattern.exec(value))) {
    if (match.index === 0 || !/^\d{2}$/.test(value.slice(match.index - 2, match.index))) {
      return value.slice(match.index + 2 + 2, match.index + 2 + 2 + Number(match[1]));
    }
  }
  return null;
}
