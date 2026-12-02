/**
 * Build da extensão MV3.
 *
 * Reaproveita o MESMO app (index.html, src/, assets/) e acrescenta a camada de
 * extensão: manifest gerado, regras DNR, config remota, content script e páginas
 * app.html/compare.html.
 */
import { build as esbuild } from 'esbuild';
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { buildProviderConfig } from './extension-config.mjs';
import { PROVIDER_METADATA } from '../src/data/providers.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = join(root, 'extension');
const dist = join(root, 'dist-extension');
const logosSource = join(root, 'assets', 'logos');
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

/* ---------------------------------------------------------------- *
 * Configuração versionada (dados puros, sem código)
 * ---------------------------------------------------------------- */

const config = buildProviderConfig(pkg.version);

await mkdir(join(source, 'config'), { recursive: true });
const configJson = `${JSON.stringify(config, null, 2)}\n`;
await writeFile(join(source, 'config', 'providers.json'), configJson, 'utf8');

/* ---------------------------------------------------------------- *
 * Chave fixa → ID estável da extensão
 * ---------------------------------------------------------------- */

const publicKey = (await readFile(join(source, 'public-key.txt'), 'utf8')).trim();
const keyDer = Buffer.from(publicKey, 'base64');
const extensionId = [...createHash('sha256').update(keyDer).digest('hex').slice(0, 32)]
  .map((char) => String.fromCharCode(97 + parseInt(char, 16)))
  .join('');

const origins = [...new Set(PROVIDER_METADATA.map(({ url }) => `${new URL(url).origin}/*`))];
const frameHosts = [...new Set(PROVIDER_METADATA.filter((p) => p.supportIframe).map(({ url }) => new URL(url).origin))];
const requestDomains = [...new Set(PROVIDER_METADATA.map(({ url }) => new URL(url).hostname.replace(/^www\./, '')))];

/* ---------------------------------------------------------------- *
 * Adaptadores = dados validados por schema (Fase 2.4)
 * ---------------------------------------------------------------- */

const adapterEntry = z.object({
  strategy: z.enum(['textarea', 'contenteditable', 'prosemirror']).optional(),
  input: z.array(z.string().min(1)).default([]),
  send: z.array(z.string().min(1)).default([]),
  stop: z.array(z.string().min(1)).default([]),
  response: z.array(z.string().min(1)).default([]),
  userMessage: z.array(z.string().min(1)).default([]),
  streamingDone: z.array(z.string().min(1)).default([]),
  dismiss: z.array(z.string().min(1)).default([]),
  loginMarker: z.array(z.string().min(1)).default([]),
  limitMarker: z.array(z.string().min(1)).default([]),
});

const adaptersSchema = z.object({
  version: z.string().min(1),
  hosts: z.record(z.string().min(1), adapterEntry),
});

const adapters = adaptersSchema.parse(JSON.parse(await readFile(join(source, 'adapters.json'), 'utf8')));
for (const host of Object.keys(adapters.hosts)) {
  if (host !== 'generic' && (host !== host.toLowerCase() || host.startsWith('www.'))) {
    throw new Error(`adapters.json: host fora do padrão normalizado (${host})`);
  }
}

/* ---------------------------------------------------------------- *
 * Manifest + regras DNR
 * ---------------------------------------------------------------- */

const manifest = {
  manifest_version: 3,
  name: 'DZ23 AI Compare',
  short_name: 'AI Compare',
  description: 'Compare suas IAs lado a lado, com painéis embutidos, prompt único e Consensus.',
  version: pkg.version,
  minimum_chrome_version: '110',
  permissions: ['declarativeNetRequest', 'storage', 'sidePanel', 'scripting'],
  host_permissions: origins,
  background: { service_worker: 'background.js', type: 'module' },
  action: { default_title: 'Abrir DZ23 AI Compare' },
  side_panel: { default_path: 'app.html' },
  content_scripts: [
    {
      matches: origins,
      js: ['content.js'],
      run_at: 'document_idle',
      all_frames: true,
    },
  ],
  declarative_net_request: {
    rule_resources: [{ id: 'frame_rules', enabled: true, path: 'rules.json' }],
  },
  content_security_policy: {
    extension_pages: `script-src 'self'; object-src 'self'; style-src 'self'; frame-src ${frameHosts.join(' ')}; img-src 'self' data:; connect-src 'self' https://dz23-ai-compare.vercel.app`,
  },
  icons: {
    16: 'icons/icon16.png',
    32: 'icons/icon32.png',
    48: 'icons/icon48.png',
    128: 'icons/icon128.png',
  },
  key: publicKey,
};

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
      ],
    },
    condition: {
      resourceTypes: ['sub_frame'],
      requestDomains,
      // Chrome não casa `initiatorDomains` com origens chrome-extension://;
      // o escopo efetivo é requestDomains + sub_frame (main_frame intacto).
    },
  },
];

await writeFile(join(source, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
await writeFile(join(source, 'rules.json'), `${JSON.stringify(rules, null, 2)}\n`, 'utf8');

/* ---------------------------------------------------------------- *
 * Montagem do pacote
 * ---------------------------------------------------------------- */

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

await cp(join(root, 'src'), join(dist, 'src'), { recursive: true });
await cp(join(root, 'assets'), join(dist, 'assets'), { recursive: true });
await cp(logosSource, join(dist, 'logos'), { recursive: true });
await rm(join(dist, 'logos', 'NOTICE.md'), { force: true });
await cp(join(source, 'icons'), join(dist, 'icons'), { recursive: true });
await cp(join(source, 'config'), join(dist, 'config'), { recursive: true });
await cp(join(source, 'compare.html'), join(dist, 'compare.html'));
await cp(join(source, 'compare.css'), join(dist, 'compare.css'));
await cp(join(source, 'manifest.json'), join(dist, 'manifest.json'));
await cp(join(source, 'rules.json'), join(dist, 'rules.json'));
await cp(join(source, 'adapters.json'), join(dist, 'adapters.json'));
await cp(join(root, 'favicon.svg'), join(dist, 'favicon.svg'));
await cp(join(root, 'manifest.webmanifest'), join(dist, 'manifest.webmanifest'));

// app.html é o mesmo index.html; a navegação usa hash dentro da extensão.
let appHtml = await readFile(join(root, 'index.html'), 'utf8');
if (!appHtml.includes('<base href="/"')) throw new Error('index.html precisa de <base href="/" />');
await writeFile(join(dist, 'app.html'), appHtml, 'utf8');

/* ---------------------------------------------------------------- *
 * TypeScript → JavaScript (esbuild, sem eval)
 * ---------------------------------------------------------------- */

const common = { bundle: true, target: 'chrome110', logLevel: 'silent', legalComments: 'none' };
await esbuild({ ...common, entryPoints: [join(root, 'extension-src/content.ts')], outfile: join(dist, 'content.js'), format: 'iife' });
await esbuild({ ...common, entryPoints: [join(root, 'extension-src/background.ts')], outfile: join(dist, 'background.js'), format: 'esm' });
await esbuild({ ...common, entryPoints: [join(root, 'extension-src/app-config.ts')], outfile: join(dist, 'config-loader.js'), format: 'esm' });
await cp(join(source, 'compare.js'), join(dist, 'compare.js'));

/* ---------------------------------------------------------------- *
 * Validações fail-closed
 * ---------------------------------------------------------------- */

const written = JSON.parse(await readFile(join(dist, 'manifest.json'), 'utf8'));
if (written.manifest_version !== 3) throw new Error('manifesto precisa ser MV3');
if (!written.key) throw new Error('manifesto sem chave fixa');
if (written.host_permissions.includes('<all_urls>')) throw new Error('<all_urls> proibido');
if (written.host_permissions.length !== origins.length) throw new Error('host_permissions fora do catálogo');
if (!written.content_security_policy.extension_pages.includes('frame-src')) throw new Error('CSP sem frame-src');
if (/unsafe-eval|unsafe-inline/.test(written.content_security_policy.extension_pages)) {
  throw new Error('CSP com unsafe-*');
}
const writtenRules = JSON.parse(await readFile(join(dist, 'rules.json'), 'utf8'));
if (writtenRules[0].condition.resourceTypes.join() !== 'sub_frame') throw new Error('DNR deve ser sub_frame');

const count = (await readdir(dist, { recursive: true })).length;
console.log(`BUILD EXTENSION OK — ${count} entradas, id ${extensionId}, ${config.providers.length} provedores`);
