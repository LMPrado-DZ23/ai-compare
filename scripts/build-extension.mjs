/**
 * Gera o catálogo da extensão a partir de `src/data/providers.js` e monta
 * `dist-extension/`. Uma fonte de verdade, dois produtos.
 */
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVIDERS } from '../src/data/providers.js';
import { LOGOS } from '../src/data/logos.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = join(root, 'extension');
const dist = join(root, 'dist-extension');
const logosSource = join(root, 'assets', 'logos');

const catalog = {
  generatedBy: 'scripts/build-extension.mjs',
  providers: PROVIDERS.map(({ id, name, company, url, initial, category }) => ({
    id,
    name,
    company,
    url,
    initial,
    category,
    logo: LOGOS[id] ?? null,
  })),
};

for (const provider of catalog.providers) {
  if (!provider.logo) throw new Error(`sem logomarca para ${provider.id}`);
  const file = join(logosSource, provider.logo.file);
  const info = await stat(file);
  if (info.size < 100) throw new Error(`logomarca suspeita: ${provider.logo.file}`);
}

// Mantém a pasta carregável direto do repositório (Load unpacked).
await cp(logosSource, join(source, 'logos'), { recursive: true });
await rm(join(source, 'logos', 'NOTICE.md'), { force: true });

const serialized = `${JSON.stringify(catalog, null, 2)}\n`;
await writeFile(join(source, 'catalog.json'), serialized, 'utf8');

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await cp(source, dist, { recursive: true });

// A extensão não publica testes, docs ou artefatos de build.
await rm(join(dist, 'README.md'), { force: true });

const manifest = JSON.parse(await readFile(join(dist, 'manifest.json'), 'utf8'));
if (manifest.manifest_version !== 3) throw new Error('manifest.json precisa ser MV3');
if (manifest.host_permissions?.length) throw new Error('extensão não pode pedir host_permissions');
if ((manifest.permissions ?? []).some((permission) => permission !== 'storage')) {
  throw new Error('permissões da extensão devem se limitar a storage');
}

console.log(`BUILD EXTENSION OK — ${catalog.providers.length} provedores e logos em dist-extension/`);
