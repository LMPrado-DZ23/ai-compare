/**
 * Lint do que importa neste projeto:
 *  - sintaxe de cada arquivo JS (ESM ou classico)
 *  - proibidos: eval, new Function, document.write, innerHTML
 *  - http:// so para localhost/127.0.0.1
 *  - manifest valido e com permissoes declaradas uma vez
 *
 * Nao e um lint de estilo. E um portao de seguranca e de sintaxe.
 */

import { readdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

const RULES = [
  { name: 'eval', pattern: /(^|[^.\w])eval\s*\(/m, message: 'eval nao e permitido' },
  { name: 'new Function', pattern: /\bnew Function\s*\(/m, message: 'new Function nao e permitido' },
  { name: 'document.write', pattern: /document\.write\s*\(/m, message: 'document.write nao e permitido' },
  { name: 'innerHTML', pattern: /\.innerHTML\s*=/m, message: 'innerHTML nao e permitido (use textContent/DOM API)' },
  { name: 'http inseguro', pattern: /http:\/\/(?!localhost|127\.0\.0\.1)/m, message: 'URL http:// fora de localhost' }
];

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

function checkSyntax(file, code) {
  const isClassic = file.endsWith('content/inject.js');
  const args = isClassic ? ['--check'] : ['--check', '--input-type=module'];
  try {
    execFileSync(process.execPath, args, { input: code, stdio: ['pipe', 'pipe', 'pipe'] });
    return null;
  } catch (error) {
    return String(error.stderr || error.message).split('\n').slice(0, 4).join(' ');
  }
}

async function main() {
  const issues = [];
  const files = [];
  for (const dir of ['src', 'server', 'api']) {
    try {
      files.push(...(await walk(join(root, dir))));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  for (const file of files) {
    const rel = relative(root, file);
    const code = await readFile(file, 'utf8');

    if (extname(file) === '.js') {
      const syntax = checkSyntax(file, code);
      if (syntax) issues.push(`${rel}: sintaxe — ${syntax}`);
    }

    for (const rule of RULES) {
      if (rule.pattern.test(code)) issues.push(`${rel}: ${rule.message}`);
    }
    // Service worker MV3 nao aceita import() dinamico: falha so em runtime, no Chrome.
    if (/^src[\\/]background\.js$/.test(rel) && /\bimport\s*\(/.test(code)) {
      issues.push(`${rel}: import() dinamico nao funciona em service worker`);
    }
  }

  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  if (manifest.manifest_version !== 3) issues.push('manifest: precisa ser MV3');
  if (!manifest.background?.service_worker) issues.push('manifest: sem service worker');
  if (manifest.background?.type !== 'module') issues.push('manifest: service worker precisa ser module');

  const perms = manifest.permissions || [];
  for (const needed of ['storage', 'tabs', 'declarativeNetRequestWithHostAccess']) {
    if (!perms.includes(needed)) issues.push(`manifest: falta permissao ${needed}`);
  }
  if (perms.includes('clipboardRead')) issues.push('manifest: clipboardRead nao e necessario');
  if ((manifest.content_scripts || []).some((entry) => (entry.matches || []).includes('<all_urls>'))) {
    issues.push('manifest: content script em <all_urls> nao e permitido');
  }
  if (!manifest.options_page) issues.push('manifest: options_page ausente');

  // Padrão de host sem caminho ("https://site.com") é inválido para o Chrome:
  // a permissão é ignorada e o painel perde cookies e liberação de iframe.
  const validPattern = /^(https:\/\/(\*\.)?[^/*]+|http:\/\/(localhost|127\.0\.0\.1))\/.*$/;
  for (const pattern of [...(manifest.host_permissions || []), ...(manifest.optional_host_permissions || [])]) {
    if (pattern === 'https://*/*') continue;
    if (!validPattern.test(pattern)) issues.push(`manifest: padrao de host invalido "${pattern}" (precisa de caminho, ex.: /*)`);
  }
  for (const entry of manifest.content_scripts || []) {
    for (const pattern of entry.matches || []) {
      if (!validPattern.test(pattern)) issues.push(`manifest: match invalido em content_scripts "${pattern}"`);
    }
  }

  if (issues.length) {
    console.error(`lint falhou (${issues.length}):`);
    for (const issue of issues) console.error(`- ${issue}`);
    process.exitCode = 1;
    return;
  }
  console.log(`lint ok: ${files.length} arquivos em src/, manifest valido`);
}

main().catch((error) => {
  console.error(`lint quebrou: ${error.message}`);
  process.exitCode = 1;
});
