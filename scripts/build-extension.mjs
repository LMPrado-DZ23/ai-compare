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

// Host permissions e content scripts saem do catálogo: uma fonte de verdade.
const origins = [...new Set(PROVIDERS.map(({ url }) => `${new URL(url).origin}/*`))];
const manifestPath = join(source, 'manifest.json');
const manifestData = JSON.parse(await readFile(manifestPath, 'utf8'));
manifestData.host_permissions = origins;
manifestData.content_scripts = [
  {
    matches: origins,
    js: ['inject.js'],
    run_at: 'document_idle',
    all_frames: true,
  },
];
await writeFile(manifestPath, `${JSON.stringify(manifestData, null, 2)}\n`, 'utf8');

const rules = [
  {
    id: 1,
    priority: 1,
    action: {
      type: 'modifyHeaders',
      requestHeaders: [
        { header: 'Sec-Fetch-Dest', operation: 'set', value: 'document' },
        { header: 'Sec-Fetch-Site', operation: 'set', value: 'same-origin' },
        { header: 'Sec-Fetch-Mode', operation: 'set', value: 'navigate' },
        { header: 'Sec-Fetch-User', operation: 'set', value: '?1' },
        { header: 'Upgrade-Insecure-Requests', operation: 'set', value: '1' },
      ],
      responseHeaders: [
        { header: 'x-frame-options', operation: 'remove' },
        { header: 'content-security-policy', operation: 'remove' },
        { header: 'content-security-policy-report-only', operation: 'remove' },
        { header: 'cross-origin-opener-policy', operation: 'remove' },
        { header: 'cross-origin-embedder-policy', operation: 'remove' },
      ],
    },
    // Só frames dos domínios do catálogo: o resto do navegador fica intacto.
    condition: {
      resourceTypes: ['sub_frame'],
      requestDomains: [...new Set(PROVIDERS.map(({ url }) => new URL(url).hostname.replace(/^www\./, '')))],
    },
  },
];
await writeFile(join(source, 'rules.json'), `${JSON.stringify(rules, null, 2)}\n`, 'utf8');

const removals = rules.flatMap((rule) => rule.action?.responseHeaders ?? []).map((header) => header.header);
if (!removals.includes('x-frame-options') || !removals.includes('content-security-policy')) {
  throw new Error('rules.json precisa remover x-frame-options e content-security-policy');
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
if (manifest.host_permissions.includes('<all_urls>')) throw new Error('host_permissions não pode ser <all_urls>');
if (manifest.host_permissions.length !== origins.length) {
  throw new Error('host_permissions deve cobrir exatamente os domínios do catálogo');
}
if (manifest.content_scripts?.[0]?.matches?.length !== origins.length) {
  throw new Error('content_scripts deve cobrir exatamente os domínios do catálogo');
}
for (const permission of manifest.permissions ?? []) {
  if (!['storage', 'declarativeNetRequestWithHostAccess'].includes(permission)) {
    throw new Error(`permissão não prevista: ${permission}`);
  }
}

console.log(`BUILD EXTENSION OK — ${catalog.providers.length} provedores, logos e painéis em dist-extension/`);
