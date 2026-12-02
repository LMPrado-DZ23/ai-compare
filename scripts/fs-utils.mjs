import { rename, rm } from 'node:fs/promises';

/**
 * Remove um diretório de build tolerando arquivo travado ou sandbox restrito.
 * Ordem: rm → rename para um lado e rm de novo → desiste com aviso (best-effort).
 * Só engole EPERM/EBUSY; qualquer outro erro continua sendo lançado.
 */
export async function removeDir(path, { rmFn = rm, renameFn = rename, warn = console.warn } = {}) {
  try {
    await rmFn(path, { recursive: true, force: true });
    return true;
  } catch (error) {
    if (error?.code !== 'EPERM' && error?.code !== 'EBUSY') throw error;
  }
  const aside = `${path}.old-${Date.now()}`;
  try {
    await renameFn(path, aside);
  } catch (error) {
    if (error?.code !== 'EPERM' && error?.code !== 'EBUSY') throw error;
    warn(`[build] não foi possível limpar ${path} (${error.code}); seguindo sobre o diretório existente.`);
    return false;
  }
  try {
    await rmFn(aside, { recursive: true, force: true });
  } catch (error) {
    if (error?.code !== 'EPERM' && error?.code !== 'EBUSY') throw error;
  }
  return true;
}
