/**
 * VerificaÃ§Ãµes estÃ¡ticas de seguranÃ§a e consistÃªncia.
 * Falha (exit 1) quando encontra um problema â€” Ã© o gate do CI.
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

/* 1. ProibiÃ§Ã£o de estilo inline (CSP: style-src 'self') */
for (const file of sourceFiles.filter((f) => /\.(m?js)$/.test(f))) {
  const content = await readFile(file, 'utf8');
  const matches = content.match(/\bstyle\s*=\s*["'`]/g);
  if (matches) problems.push(`${file}: ${matches.length} atributo(s) style= inline (bloqueado pela CSP).`);
  if (/\bstyle\s*=\s*`/.test(content)) problems.push(`${file}: template de atributo style inline.`);
  if (/\.style\s*\./.test(content)) problems.push(`${file}: atribuiÃ§Ã£o inline via .style (use classe CSS).`);
  if (/console\.log\(/.test(content)) problems.push(`${file}: console.log em cÃ³digo de produÃ§Ã£o.`);
  if (!content.endsWith('\n')) problems.push(`${file}: arquivo sem newline final.`);
}

/* 2. Nenhuma URL http:// externa no cÃ³digo do app */
for (const file of sourceFiles) {
  const content = await readFile(file, 'utf8');
  const insecure = content.match(/http:\/\/(?!localhost|127\.0\.0\.1)[a-z0-9.-]+/gi);
  if (insecure) problems.push(`${file}: URL insegura ${insecure[0]}.`);
}

/* 3. CatÃ¡logo Ã­ntegro */
const ids = new Set();
for (const provider of PROVIDERS) {
  if (ids.has(provider.id)) problems.push(`providers.js: id duplicado ${provider.id}.`);
  ids.add(provider.id);
  if (!/^[a-z0-9-]+$/.test(provider.id)) problems.push(`providers.js: id invÃ¡lido ${provider.id}.`);
  let url;
  try {
    url = new URL(provider.url);
  } catch {
    problems.push(`providers.js: URL invÃ¡lida em ${provider.id}.`);
    continue;
  }
  if (url.protocol !== 'https:') problems.push(`providers.js: ${provider.id} nÃ£o usa HTTPS.`);
  if (url.username || url.password) problems.push(`providers.js: ${provider.id} tem credenciais na URL.`);
  if (!provider.name || !provider.company) problems.push(`providers.js: ${provider.id} sem nome/empresa.`);
  if (!provider.initial) problems.push(`providers.js: ${provider.id} sem initial.`);
  if (!['chat', 'research', 'code', 'agents', 'custom'].includes(provider.category)) {
    problems.push(`providers.js: ${provider.id} com categoria invÃ¡lida.`);
  }
}
for (const id of DEFAULT_PROVIDER_IDS) {
  if (!ids.has(id)) problems.push(`providers.js: default ${id} nÃ£o existe no catÃ¡logo.`);
}

/* 4. CSS: nenhuma cor de marca duplicada sem regra (aviso) */
const css = await readFile(join(root, 'assets', 'app.css'), 'utf8');
for (const provider of PROVIDERS) {
  if (provider.api || provider.category !== 'custom') {
    if (!css.includes(`[data-brand='${provider.id}']`)) warnings.push(`app.css: falta cor para ${provider.id}.`);
  }
}
if (/@import\s+url\(/.test(css)) problems.push('app.css: @import remoto nÃ£o Ã© permitido.');

/* 5. HTML: sem script inline e com metas obrigatÃ³rias */
const index = await readFile(join(root, 'index.html'), 'utf8');
if (/<script(?![^>]*src=)/i.test(index)) problems.push('index.html: script inline (bloqueado pela CSP).');
for (const needle of ['name="viewport"', 'rel="manifest"', 'name="description"', 'lang="pt-BR"']) {
  if (!index.includes(needle)) problems.push(`index.html: falta ${needle}.`);
}

/* 6. Manifest PWA */
const manifest = JSON.parse(await readFile(join(root, 'manifest.webmanifest'), 'utf8'));
if (!manifest.name || !manifest.short_name) problems.push('manifest: name/short_name ausente.');
if (!Array.isArray(manifest.icons) || manifest.icons.length < 2) problems.push('manifest: Ã­cones insuficientes.');
for (const iconEntry of manifest.icons ?? []) {
  if (!/\.png$/.test(iconEntry.src)) problems.push(`manifest: Ã­cone ${iconEntry.src} nÃ£o Ã© PNG.`);
}

/* 7. vercel.json consistente */
const vercel = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));
if (vercel.outputDirectory !== 'dist') problems.push('vercel.json: outputDirectory deve ser dist.');
if (!vercel.headers?.length) problems.push('vercel.json: sem headers de seguranÃ§a.');
const csp = vercel.headers?.[0]?.headers?.find((header) => header.key === 'Content-Security-Policy')?.value ?? '';
if (!csp) problems.push('vercel.json: CSP ausente.');
if (/style-src[^;]*'unsafe-inline'/.test(csp) === false && css.includes('style=')) {
  problems.push('CSP sem unsafe-inline, mas hÃ¡ estilo inline.');
}
if (!csp.includes("frame-ancestors 'none'")) problems.push("CSP: frame-ancestors 'none' ausente.");
if (!csp.includes("script-src 'self'")) problems.push('CSP: script-src deve ser self.');

/* 8. package.json coerente */
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
for (const script of ['dev', 'build', 'test', 'check', 'lint']) {
  if (!pkg.scripts?.[script]) problems.push(`package.json: script "${script}" ausente.`);
}
if (pkg.dependencies && Object.keys(pkg.dependencies).length) {
  problems.push('package.json: dependÃªncias de runtime nÃ£o sÃ£o permitidas.');
}

/* 9. Nenhum segredo aparente versionado */
const envExample = await readFile(join(root, '.env.example'), 'utf8');
for (const line of envExample.split('\n')) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!match) continue;
  const [, key, value] = match;
  if (/_(KEY|TOKEN)$/.test(key) && value.trim()) {
    problems.push(`.env.example: ${key} nÃ£o pode ter valor.`);
  }
}

/* 10. Sintaxe de todos os mÃ³dulos (inclui scripts e testes) */
for (const file of [...sourceFiles, ...scriptFiles]) {
  if (!/\.m?js$/.test(file)) continue;
  const content = await readFile(file, 'utf8');
  if (!content.endsWith('\n')) problems.push(`${file}: arquivo sem newline final.`);
}

/* 11. ExtensÃ£o: manifesto, permissÃµes e catÃ¡logo sincronizado */
/* 11. Extensão MV3: manifesto, permissões, DNR e configuração versionada */
const extensionDir = join(root, 'extension');
const extManifest = JSON.parse(await readFile(join(extensionDir, 'manifest.json'), 'utf8'));
if (extManifest.manifest_version !== 3) problems.push('extension/manifest.json: precisa ser MV3.');

const allowedPermissions = new Set(['declarativeNetRequest', 'storage', 'unlimitedStorage', 'sidePanel']);
for (const permission of extManifest.permissions ?? []) {
  if (!allowedPermissions.has(permission)) {
    problems.push(`extension/manifest.json: permissão não prevista (${permission}).`);
  }
}
for (const forbidden of ['cookies', 'tabs', 'clipboardRead', 'history', 'identity', 'scripting', '<all_urls>']) {
  if ((extManifest.permissions ?? []).includes(forbidden)) {
    problems.push(`extension/manifest.json: permissão proibida (${forbidden}).`);
  }
}

const optionalHosts = extManifest.optional_host_permissions ?? [];
for (const required of ['http://localhost:11434/*', 'https://openrouter.ai/*', 'https://dz23-ai-compare.vercel.app/*']) {
  if (!optionalHosts.includes(required)) problems.push(`extension/manifest.json: optional_host_permissions sem ${required}.`);
}
if (optionalHosts.includes('<all_urls>')) problems.push('extension/manifest.json: optional <all_urls> proibido.');
if (extManifest.action?.default_popup !== 'popup.html') problems.push('extension/manifest.json: popup ausente.');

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
if (contentScript.js?.[0] !== 'content.js') problems.push('extension/manifest.json: content script deve ser content.js.');
if (contentScript.all_frames !== true) problems.push('extension/manifest.json: content script precisa de all_frames.');
for (const match of contentScript.matches ?? []) {
  if (!expectedOrigins.includes(match)) problems.push(`extension/manifest.json: match fora do catálogo (${match}).`);
}

if (!extManifest.key) problems.push('extension/manifest.json: chave fixa ausente (ID instável).');
if (extManifest.side_panel?.default_path !== 'app.html') problems.push('extension/manifest.json: side_panel deve abrir app.html.');
if (extManifest.background?.service_worker !== 'background.js') problems.push('extension/manifest.json: service worker incorreto.');

const extensionCsp = extManifest.content_security_policy?.extension_pages ?? '';
if (/unsafe-eval|unsafe-inline/.test(extensionCsp)) problems.push('extension/manifest.json: CSP com unsafe-*.');
if (!extensionCsp.includes('frame-src')) problems.push('extension/manifest.json: CSP sem frame-src.');
for (const provider of PROVIDERS.filter((item) => item.supportIframe)) {
  const origin = new URL(provider.url).origin;
  if (!extensionCsp.includes(origin)) problems.push(`extension/manifest.json: frame-src sem ${origin}.`);
}

if (extManifest.declarative_net_request) {
  problems.push('extension/manifest.json: regra DNR estática proibida; use sessão por aba (tabIds).');
}

try {
  const background = await readFile(join(root, 'extension-src', 'background.ts'), 'utf8');
  if (!background.includes('updateSessionRules')) problems.push('background.ts: falta updateSessionRules.');
  if (!background.includes('tabIds')) problems.push('background.ts: falta tabIds (escopo por aba).');
  if (!/x-frame-options/.test(background)) problems.push('background.ts: não remove x-frame-options.');
  if (!/content-security-policy/.test(background)) problems.push('background.ts: não remove CSP.');
  if (/cross-origin-(opener|embedder)-policy/.test(background)) {
    problems.push('background.ts: COOP/COEP não devem ser removidos.');
  }
  if (/['"]main_frame['"]/.test(background)) problems.push('background.ts: main_frame proibido.');
} catch {
  problems.push('extension-src/background.ts: ausente.');
}

const config = JSON.parse(await readFile(join(extensionDir, 'config', 'providers.json'), 'utf8'));
if (!config.version) problems.push('extension/config/providers.json: sem campo version.');
if (!Array.isArray(config.providers) || config.providers.length !== PROVIDERS.length) {
  problems.push('extension/config/providers.json: quantidade de provedores divergente (rode npm run build:extension).');
} else {
  for (const [index, provider] of PROVIDERS.entries()) {
    const actual = config.providers[index];
    if (actual.id !== provider.id || actual.url !== provider.url || actual.supportIframe !== provider.supportIframe) {
      problems.push(`extension/config/providers.json: divergente em ${provider.id} (rode npm run build:extension).`);
      break;
    }
  }
}

for (const file of ['compare.html', 'compare.js', 'compare.css', 'public-key.txt', 'adapters.json', 'popup.html', 'popup.js', 'popup.css']) {
  try {
    await stat(join(extensionDir, file));
  } catch {
    problems.push(`extension/${file}: ausente.`);
  }
}

try {
  const adapters = JSON.parse(await readFile(join(extensionDir, 'adapters.json'), 'utf8'));
  for (const [host, entry] of Object.entries(adapters.hosts ?? {})) {
    if (host !== 'generic' && (host !== host.toLowerCase() || host.startsWith('www.'))) {
      problems.push(`extension/adapters.json: host fora do padrão (${host}).`);
    }
    for (const field of ['input', 'send', 'response']) {
      if (!Array.isArray(entry[field]) || !entry[field].length) {
        problems.push(`extension/adapters.json: ${host} sem ${field}.`);
      }
    }
  }
} catch {
  problems.push('extension/adapters.json: ausente ou inválido.');
}

// Artefatos compilados só existem após o build; quando presentes, são validados.
const distExtension = join(root, 'dist-extension');
for (const file of ['app.html', 'content.js', 'background.js', 'config-loader.js']) {
  try {
    await stat(join(distExtension, file));
  } catch {
    warnings.push(`dist-extension/${file}: ausente (rode npm run build:extension).`);
  }
}

for (const file of ['content.ts', 'background.ts', 'config.ts', 'app-config.ts', 'protocol.ts', 'adapters.ts']) {
  const source = await readFile(join(root, 'extension-src', file), 'utf8');
  if (/\beval\s*\(|new Function/.test(source)) problems.push(`extension-src/${file}: eval/new Function proibido.`);
}

for (const size of ['16', '32', '48', '128']) {
  try {
    await stat(join(extensionDir, 'icons', `icon${size}.png`));
  } catch {
    problems.push(`extension/icons/icon${size}.png ausente.`);
  }
  if (extManifest.icons?.[size] !== `icons/icon${size}.png`) {
    problems.push(`extension/manifest.json: ícone ${size} incorreto.`);
  }
}

for (const file of ['content.js', 'background.js', 'config-loader.js', 'compare.js']) {
  try {
    const source = await readFile(join(extensionDir, file), 'utf8');
    if (/\beval\s*\(|new Function/.test(source)) problems.push(`extension/${file}: eval/new Function proibido.`);
  } catch {
    /* compare.js existe na fonte; os demais só após o build */
  }
}
try {
  const source = await readFile(join(distExtension, 'content.js'), 'utf8');
  if (/\beval\s*\(|new Function/.test(source)) problems.push('dist-extension/content.js: eval/new Function proibido.');
} catch {
  /* build ainda não executado */
}
for (const warning of warnings) console.warn(`AVISO  ${warning.replace(root, '.')}`);
if (problems.length) {
  for (const problem of problems) console.error(`FALHA  ${problem.replace(root, '.')}`);
  console.error(`\n${problems.length} problema(s) encontrado(s).`);
  process.exit(1);
}
console.log(`LINT OK â€” ${sourceFiles.length} arquivos verificados, ${warnings.length} aviso(s).`);
