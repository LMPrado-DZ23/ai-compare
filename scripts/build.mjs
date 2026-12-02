import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REDIRECTS_FILE, headersFile } from './platform-files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');

const COPY = ['index.html', 'favicon.svg', 'manifest.webmanifest', 'sw.js', 'robots.txt', 'sitemap.xml'];
const DIRS = ['assets', 'src'];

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

await rm(dist, { recursive: true, force: true });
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

// Arquivos de plataforma: Netlify e Cloudflare Pages leem estes dois do publish.
const vercel = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));
await writeFile(join(dist, '_headers'), headersFile(vercel), 'utf8');
await writeFile(join(dist, '_redirects'), REDIRECTS_FILE, 'utf8');

const files = await countFiles(dist);
console.log(`BUILD OK — dist/ com ${files} arquivos (${relative(root, dist)})`);
console.log(`PLATAFORMAS OK — _headers (${(vercel.headers ?? []).length} regras) e _redirects gerados`);
