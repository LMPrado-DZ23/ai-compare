import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProviderConfig } from './extension-config.mjs';
import { removeDir } from './fs-utils.mjs';
import { headersFile, normalizeBase, redirectsFile } from './platform-files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');

const COPY = ['index.html', 'favicon.svg', 'manifest.webmanifest', 'sw.js', 'robots.txt', 'sitemap.xml'];
const DIRS = ['assets', 'src'];

/** Subpasta de hospedagem (GitHub Pages de projeto): `/ai-compare/`. */
const basePath = normalizeBase(process.env.BASE_PATH ?? '/');
/** URL pública usada em canonical/OG. */
const siteUrl = (process.env.SITE_URL ?? 'https://dz23-ai-compare.vercel.app/').replace(/\/?$/, '/');

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function countFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  let total = 0;
  for (const entry of entries) {
    total += entry.isDirectory() ? await countFiles(join(dir, entry.name)) : 1;
  }
  return total;
}

await removeDir(dist);
await mkdir(dist, { recursive: true });

for (const file of COPY) {
  if (!(await exists(join(root, file)))) {
    throw new Error(`Build falhou: arquivo obrigatório ausente (${file}).`);
  }
  await cp(join(root, file), join(dist, file));
}

for (const dir of DIRS) {
  await cp(join(root, dir), join(dist, dir), { recursive: true });
}

// Ajusta base e URLs absolutas conforme o destino.
let html = await readFile(join(dist, 'index.html'), 'utf8');
if (!html.includes('<base href="/"')) {
  throw new Error('index.html precisa conter <base href="/" /> para o build ajustar a subpasta.');
}
const buildVersion = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version;
html = html.replace('assets/app.css', `assets/app.css?v=${buildVersion}`);
html = html.replace('src/main.js', `src/main.js?v=${buildVersion}`);
const head = (pattern, replacement) => {
  if (!pattern.test(html)) throw new Error(`index.html sem o padrão esperado: ${pattern}`);
  html = html.replace(pattern, replacement);
};
html = html.replace('<base href="/" />', `<base href="${basePath}" />`);
head(/(<link rel="canonical" href=")[^"]+(" \/>)/, `$1${siteUrl}$2`);
head(/(<meta property="og:url" content=")[^"]+(" \/>)/, `$1${siteUrl}$2`);
head(/(<meta property="og:image" content=")[^"]+(" \/>)/, `$1${siteUrl}assets/og.svg$2`);
head(/(<meta name="twitter:image" content=")[^"]+(" \/>)/, `$1${siteUrl}assets/og.svg$2`);
await writeFile(join(dist, 'index.html'), html, 'utf8');

// Fallback de SPA para GitHub Pages (404.html) e hosts que leem _redirects.
await writeFile(join(dist, '404.html'), html, 'utf8');

// Configuração versionada consumida pela extensão (JSON, somente dados).
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
await mkdir(join(dist, 'config'), { recursive: true });
await writeFile(join(dist, 'config', 'providers.json'), `${JSON.stringify(buildProviderConfig(pkg.version), null, 2)}\n`, 'utf8');

// Arquivos de plataforma: Netlify e Cloudflare Pages leem estes dois do publish.
const vercel = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));
await writeFile(join(dist, '_headers'), headersFile(vercel, basePath), 'utf8');
await writeFile(join(dist, '_redirects'), redirectsFile(basePath), 'utf8');

const files = await countFiles(dist);
console.log(`BUILD OK — dist/ com ${files} arquivos (base ${basePath}, site ${siteUrl})`);
console.log(`PLATAFORMAS OK — _headers (${(vercel.headers ?? []).length} regras), _redirects e 404.html`);
