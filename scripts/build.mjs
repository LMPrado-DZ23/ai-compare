/**
 * Build deterministico: copia src/ + manifest para dist/.
 *
 * Nao gera timestamp, nao minifica, nao baixa nada. Duas execucoes seguidas
 * produzem bytes identicos — e o teste pode comparar hashes.
 */

import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const dist = join(root, 'dist');

/** Nao apagar nada fora de dist/. */
function assertSafeTarget(target) {
  const normalized = resolve(target);
  if (!normalized.startsWith(root) || normalized === root) {
    throw new Error(`recusado apagar fora do projeto: ${normalized}`);
  }
}

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

async function sha256(file) {
  return createHash('sha256').update(await readFile(file)).digest('hex');
}

async function main() {
  assertSafeTarget(dist);
  await rm(dist, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });

  await cp(join(root, 'manifest.json'), join(dist, 'manifest.json'));
  // Copia o CONTEUDO de src/ para a raiz de dist/: o manifest aponta
  // "background.js" e "ui/compare.html" a partir da raiz da extensao.
  for (const entry of await readdir(join(root, 'src'))) {
    await cp(join(root, 'src', entry), join(dist, entry), { recursive: true });
  }

  const manifest = JSON.parse(await readFile(join(dist, 'manifest.json'), 'utf8'));

  // Valida que todo arquivo citado no manifest existe no dist.
  const referenced = new Set();
  if (manifest.background?.service_worker) referenced.add(manifest.background.service_worker);
  if (manifest.action?.default_popup) referenced.add(manifest.action.default_popup);
  if (manifest.side_panel?.default_path) referenced.add(manifest.side_panel.default_path.split('?')[0]);
  if (manifest.options_page) referenced.add(manifest.options_page);
  for (const entry of manifest.content_scripts || []) {
    for (const file of entry.js || []) referenced.add(file);
    for (const file of entry.css || []) referenced.add(file);
  }

  const missing = [];
  for (const file of referenced) {
    try {
      await stat(join(dist, file));
    } catch {
      missing.push(file);
    }
  }
  if (missing.length) throw new Error(`manifest aponta para arquivo inexistente: ${missing.join(', ')}`);

  // Valida o catalogo (24 provedores, ids unicos, https).
  const catalog = await import(`file://${join(dist, 'core/catalog.js')}`);
  const issues = catalog.validateCatalog();
  if (issues.length) throw new Error(`catalogo invalido:\n- ${issues.join('\n- ')}`);

  // Nada de eval/new Function no pacote.
  const files = await walk(dist);
  const offenders = [];
  for (const file of files) {
    if (!file.endsWith('.js')) continue;
    const code = await readFile(file, 'utf8');
    if (/\bnew Function\s*\(/.test(code) || /(^|[^.\w])eval\s*\(/.test(code)) {
      offenders.push(relative(dist, file));
    }
  }
  if (offenders.length) throw new Error(`codigo dinamico proibido em: ${offenders.join(', ')}`);

  // Manifest do dist e o mesmo do repo.
  const manifestDigest = await sha256(join(dist, 'manifest.json'));
  const manifestSource = await sha256(join(root, 'manifest.json'));
  if (manifestDigest !== manifestSource) throw new Error('manifest do dist difere do repo');

  const inventory = [];
  let total = 0;
  for (const file of files.sort()) {
    const size = (await stat(file)).size;
    total += size;
    inventory.push({ path: relative(dist, file), bytes: size, sha256: await sha256(file) });
  }

  const report = {
    files: inventory.length,
    bytes: total,
    manifest: manifest.version,
    providers: catalog.PROVIDERS.length,
    digest: createHash('sha256').update(inventory.map((item) => `${item.path}:${item.sha256}`).join('\n')).digest('hex')
  };
  await writeFile(join(dist, 'build-report.json'), `${JSON.stringify(report, null, 2)}\n`);

  console.log(`dist pronto: ${report.files} arquivos, ${(report.bytes / 1024).toFixed(1)} KB`);
  console.log(`provedores: ${report.providers} · versao: ${report.manifest}`);
  console.log(`digest do conteudo: ${report.digest}`);
}

main().catch((error) => {
  console.error(`build falhou: ${error.message}`);
  process.exitCode = 1;
});
