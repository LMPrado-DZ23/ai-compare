/**
 * Gera (uma vez) a chave pública que fixa o ID da extensão.
 *
 * O ID estável permite usar `initiatorDomains` nas regras DNR e manter
 * configurações entre recarregamentos. A chave privada NÃO é usada nem guardada:
 * só a pública entra no manifesto.
 */
import { createHash, generateKeyPairSync } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const keyPath = join(root, 'extension', 'public-key.txt');

function extensionId(der) {
  const digest = createHash('sha256').update(der).digest('hex').slice(0, 32);
  return [...digest].map((char) => String.fromCharCode(97 + parseInt(char, 16))).join('');
}

let base64;
try {
  base64 = (await readFile(keyPath, 'utf8')).trim();
  console.log('Chave existente reaproveitada.');
} catch {
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  base64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  await writeFile(keyPath, `${base64}\n`, 'utf8');
  console.log('Chave pública criada em extension/public-key.txt');
}

const der = Buffer.from(base64, 'base64');
console.log(`ID da extensão: ${extensionId(der)}`);
