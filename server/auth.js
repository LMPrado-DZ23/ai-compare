/**
 * Senhas e sessões.
 *
 * - Senha: scrypt com salt aleatório por usuário (N=16384).
 * - Sessão: token aleatório de 32 bytes; o servidor guarda só o SHA-256.
 *   Token em claro nunca é persistido nem logado.
 */

import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SCRYPT_KEYLEN = 64;
const SESSION_DAYS = 30;

/** @param {string} password */
export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(String(password), salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

/**
 * Comparação em tempo constante.
 * @param {string} password
 * @param {string} stored
 */
export function verifyPassword(password, stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expected] = parts;
  try {
    const derived = scryptSync(String(password), salt, SCRYPT_KEYLEN);
    const target = Buffer.from(expected, 'hex');
    if (target.length !== derived.length) return false;
    return timingSafeEqual(derived, target);
  } catch {
    return false;
  }
}

export function createToken() {
  return randomBytes(32).toString('base64url');
}

/** @param {string} token */
export function tokenHash(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function sessionExpiry() {
  return Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
}

/** @param {unknown} email */
export function isValidEmail(email) {
  const value = String(email || '').trim();
  return value.length >= 5 && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

/** @param {unknown} password */
export function isValidPassword(password) {
  const value = String(password || '');
  return value.length >= 8 && value.length <= 200;
}
