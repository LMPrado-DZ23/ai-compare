import { rename, rm } from 'node:fs/promises';

/**
 * Remove um diretório de build tolerando arquivo travado (Windows/sandbox).
 * Se o rm falhar com EPERM/EBUSY, renomeia para um lado e tenta limpar depois;
 * o build segue com um diretório novo.
 */
export async function removeDir(path) {
  try {
    await rm(path, { recursive: true, force: true });
    return;
  } catch (error) {
    if (error?.code !== 'EPERM' && error?.code !== 'EBUSY') throw error;
  }
  const aside = `${path}.old-${Date.now()}`;
  await rename(path, aside);
  await rm(aside, { recursive: true, force: true }).catch(() => undefined);
}
