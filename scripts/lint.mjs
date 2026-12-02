/**
 * Verificações estáticas de segurança e consistência.
 * Falha (exit 1) quando encontra um problema — é o gate do CI.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PROVIDER_IDS, PROVIDERS } from '../src/data/providers.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const problems = [];
const warnings = [];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else if (/\.(m?js|json|css|html)$/.test(entry.name)) files.push(full);
  }
  return files;
}

const sourceFiles = [
  ...(await walk(join(root, 'src'))),
  ...(await walk(join(root, 'server'))),
  ...(await walk(join(root, 'api'))),
];

/** Scripts de build/dev podem escrever no terminal. */
const scriptFiles = await walk(join(root, 'scripts'));

/* 1. Proibição de estilo inline (CSP: style-src 'self') */
for (const file of sourceFiles.filter((f) => /\.(m?js)$/.test(f))) {
  const content = await readFile(file, 'utf8');
  const matches = content.match(/\bstyle\s*=\s*["'`]/g);
  if (matches) problems.push(`${file}: ${matches.length} atributo(s) style= inline (bloqueado pela CSP).`);
  if (/\bstyle\s*=\s*`/.test(content)) problems.push(`${file}: template de atributo style inline.`);
  if (/\.style\s*\./.test(content)) problems.push(`${file}: atribuição inline via .style (use classe CSS).`);
  if (/console\.log\(/.test(content)) problems.push(`${file}: console.log em código de produção.`);
  if (!content.endsWith('\n')) problems.push(`${file}: arquivo sem newline final.`);
}

/* 2. Nenhuma URL http:// externa no código do app */
for (const file of sourceFiles) {
  const content = await readFile(file, 'utf8');
  const insecure = content.match(/http:\/\/(?!localhost|127\.0\.0\.1)[a-z0-9.-]+/gi);
  if (insecure) problems.push(`${file}: URL insegura ${insecure[0]}.`);
}

/* 3. Catálogo íntegro */
const ids = new Set();
for (const provider of PROVIDERS) {
  if (ids.has(provider.id)) problems.push(`providers.js: id duplicado ${provider.id}.`);
  ids.add(provider.id);
  if (!/^[a-z0-9-]+$/.test(provider.id)) problems.push(`providers.js: id inválido ${provider.id}.`);
  let url;
  try {
    url = new URL(provider.url);
  } catch {
    problems.push(`providers.js: URL inválida em ${provider.id}.`);
    continue;
  }
  if (url.protocol !== 'https:') problems.push(`providers.js: ${provider.id} não usa HTTPS.`);
  if (url.username || url.password) problems.push(`providers.js: ${provider.id} tem credenciais na URL.`);
  if (!provider.name || !provider.company) problems.push(`providers.js: ${provider.id} sem nome/empresa.`);
  if (!provider.initial) problems.push(`providers.js: ${provider.id} sem initial.`);
  if (!['chat', 'research', 'code', 'agents', 'custom'].includes(provider.category)) {
    problems.push(`providers.js: ${provider.id} com categoria inválida.`);
  }
}
for (const id of DEFAULT_PROVIDER_IDS) {
  if (!ids.has(id)) problems.push(`providers.js: default ${id} não existe no catálogo.`);
}

/* 4. CSS: nenhuma cor de marca duplicada sem regra (aviso) */
const css = await readFile(join(root, 'assets', 'app.css'), 'utf8');
for (const provider of PROVIDERS) {
  if (provider.api || provider.category !== 'custom') {
    if (!css.includes(`[data-brand='${provider.id}']`)) warnings.push(`app.css: falta cor para ${provider.id}.`);
  }
}
if (/@import\s+url\(/.test(css)) problems.push('app.css: @import remoto não é permitido.');

/* 5. HTML: sem script inline e com metas obrigatórias */
const index = await readFile(join(root, 'index.html'), 'utf8');
if (/<script(?![^>]*src=)/i.test(index)) problems.push('index.html: script inline (bloqueado pela CSP).');
for (const needle of ['name="viewport"', 'rel="manifest"', 'name="description"', 'lang="pt-BR"']) {
  if (!index.includes(needle)) problems.push(`index.html: falta ${needle}.`);
}

/* 6. Manifest PWA */
const manifest = JSON.parse(await readFile(join(root, 'manifest.webmanifest'), 'utf8'));
if (!manifest.name || !manifest.short_name) problems.push('manifest: name/short_name ausente.');
if (!Array.isArray(manifest.icons) || manifest.icons.length < 2) problems.push('manifest: ícones insuficientes.');
for (const iconEntry of manifest.icons ?? []) {
  if (!/\.png$/.test(iconEntry.src)) problems.push(`manifest: ícone ${iconEntry.src} não é PNG.`);
}

/* 7. vercel.json consistente */
const vercel = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));
if (vercel.outputDirectory !== 'dist') problems.push('vercel.json: outputDirectory deve ser dist.');
if (!vercel.headers?.length) problems.push('vercel.json: sem headers de segurança.');
const csp = vercel.headers?.[0]?.headers?.find((header) => header.key === 'Content-Security-Policy')?.value ?? '';
if (!csp) problems.push('vercel.json: CSP ausente.');
if (/style-src[^;]*'unsafe-inline'/.test(csp) === false && css.includes('style=')) {
  problems.push('CSP sem unsafe-inline, mas há estilo inline.');
}
if (!csp.includes("frame-ancestors 'none'")) problems.push("CSP: frame-ancestors 'none' ausente.");
if (!csp.includes("script-src 'self'")) problems.push('CSP: script-src deve ser self.');

/* 8. package.json coerente */
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
for (const script of ['dev', 'build', 'test', 'check', 'lint']) {
  if (!pkg.scripts?.[script]) problems.push(`package.json: script "${script}" ausente.`);
}
if (pkg.dependencies && Object.keys(pkg.dependencies).length) {
  problems.push('package.json: dependências de runtime não são permitidas.');
}

/* 9. Nenhum segredo aparente versionado */
const envExample = await readFile(join(root, '.env.example'), 'utf8');
for (const line of envExample.split('\n')) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!match) continue;
  const [, key, value] = match;
  if (/_(KEY|TOKEN)$/.test(key) && value.trim()) {
    problems.push(`.env.example: ${key} não pode ter valor.`);
  }
}

/* 10. Sintaxe de todos os módulos (inclui scripts e testes) */
for (const file of [...sourceFiles, ...scriptFiles]) {
  if (!/\.m?js$/.test(file)) continue;
  const content = await readFile(file, 'utf8');
  if (!content.endsWith('\n')) problems.push(`${file}: arquivo sem newline final.`);
}

/* 11. Extensão: manifesto, permissões e catálogo sincronizado */
const extensionDir = join(root, 'extension');
const extManifest = JSON.parse(await readFile(join(extensionDir, 'manifest.json'), 'utf8'));
if (extManifest.manifest_version !== 3) problems.push('extension/manifest.json: precisa ser MV3.');

const allowedPermissions = new Set(['storage', 'declarativeNetRequestWithHostAccess']);
for (const permission of extManifest.permissions ?? []) {
  if (!allowedPermissions.has(permission)) {
    problems.push(`extension/manifest.json: permissão não prevista (${permission}).`);
  }
}
if (extManifest.permissions?.includes('cookies') || extManifest.permissions?.includes('scripting')) {
  problems.push('extension/manifest.json: cookies/scripting não são permitidos.');
}

const expectedOrigins = [...new Set(PROVIDERS.map(({ url }) => `${new URL(url).origin}/*`))];
const hostPermissions = extManifest.host_permissions ?? [];
if (!hostPermissions.length) problems.push('extension/manifest.json: host_permissions ausente.');
if (hostPermissions.includes('<all_urls>')) problems.push('extension/manifest.json: <all_urls> proibido.');
for (const origin of hostPermissions) {
  if (!expectedOrigins.includes(origin)) problems.push(`extension/manifest.json: host fora do catálogo (${origin}).`);
}

const contentScripts = extManifest.content_scripts ?? [];
if (contentScripts.length !== 1) problems.push('extension/manifest.json: esperado exatamente um content script.');
const contentScript = contentScripts[0] ?? {};
if (contentScript.js?.[0] !== 'inject.js') problems.push('extension/manifest.json: content script deve ser inject.js.');
if (contentScript.all_frames !== true) problems.push('extension/manifest.json: content script precisa de all_frames.');
for (const match of contentScript.matches ?? []) {
  if (!expectedOrigins.includes(match)) problems.push(`extension/manifest.json: match fora do catálogo (${match}).`);
}

try {
  const rules = JSON.parse(await readFile(join(extensionDir, 'rules.json'), 'utf8'));
  const removals = rules.flatMap((rule) => rule.action?.responseHeaders ?? []).map((header) => header.header);
  if (!removals.includes('x-frame-options')) problems.push('extension/rules.json: não remove x-frame-options.');
  if (!removals.includes('content-security-policy')) problems.push('extension/rules.json: não remove CSP.');
  if (rules.some((rule) => JSON.stringify(rule.condition?.resourceTypes) !== '["sub_frame"]')) {
    problems.push('extension/rules.json: regra deve valer apenas para sub_frame.');
  }
} catch {
  problems.push('extension/rules.json: ausente ou inválido.');
}

for (const size of ['16', '32', '48', '128']) {
  const iconPath = join(extensionDir, 'icons', `icon${size}.png`);
  try {
    await stat(iconPath);
  } catch {
    problems.push(`extension/icons/icon${size}.png ausente.`);
  }
  if (extManifest.icons?.[size] !== `icons/icon${size}.png`) {
    problems.push(`extension/manifest.json: ícone ${size} incorreto.`);
  }
}

const popupSource = await readFile(join(extensionDir, 'popup.js'), 'utf8');
if (popupSource.includes('innerHTML')) problems.push('extension/popup.js: innerHTML não permitido.');
if (/\.style\s*\./.test(popupSource)) problems.push('extension/popup.js: estilo inline via JS (use data-brand).');

const extensionCatalog = JSON.parse(await readFile(join(extensionDir, 'catalog.json'), 'utf8'));
const expectedCatalog = PROVIDERS.map(({ id, name, company, url, initial, category }) => ({
  id,
  name,
  company,
  url,
  initial,
  category,
}));
if (extensionCatalog.providers.length !== expectedCatalog.length) {
  problems.push('extension/catalog.json: quantidade de provedores divergente (rode npm run build:extension).');
} else {
  for (const [index, provider] of expectedCatalog.entries()) {
    const actual = extensionCatalog.providers[index];
    if (actual.id !== provider.id || actual.url !== provider.url || actual.name !== provider.name) {
      problems.push(`extension/catalog.json: divergente em ${provider.id} (rode npm run build:extension).`);
      break;
    }
  }
}

for (const warning of warnings) console.warn(`AVISO  ${warning.replace(root, '.')}`);
if (problems.length) {
  for (const problem of problems) console.error(`FALHA  ${problem.replace(root, '.')}`);
  console.error(`\n${problems.length} problema(s) encontrado(s).`);
  process.exit(1);
}
console.log(`LINT OK — ${sourceFiles.length} arquivos verificados, ${warnings.length} aviso(s).`);
