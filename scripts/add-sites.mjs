// Adiciona um lote de plataformas ao catálogo + permissões no manifest.
// Uso único: node scripts/add-sites.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = 'D:\\IA-Workspace\\Deepseek\\projects\\ai-compare-replica';
const catalogPath = join(root, 'src', 'core', 'catalog.js');
const manifestPath = join(root, 'manifest.json');

const sites = [
  ['huggingchat', 'HuggingChat', 'https://huggingface.co/chat/', 'https://huggingface.co'],
  ['huggingface', 'Hugging Face', 'https://huggingface.co/', 'https://huggingface.co'],
  ['notebooklm', 'NotebookLM', 'https://notebooklm.google.com/', 'https://notebooklm.google.com'],
  ['lmarena', 'LMArena', 'https://lmarena.ai/', 'https://lmarena.ai'],
  ['consensus', 'Consensus', 'https://consensus.app/', 'https://consensus.app'],
  ['elicit', 'Elicit', 'https://elicit.com/', 'https://elicit.com'],
  ['genspark', 'Genspark', 'https://www.genspark.ai/', 'https://www.genspark.ai'],
  ['aistudio', 'Google AI Studio', 'https://aistudio.google.com/', 'https://aistudio.google.com'],
  ['openrouter', 'OpenRouter', 'https://openrouter.ai/chat', 'https://openrouter.ai'],
  ['groq', 'Groq', 'https://console.groq.com/playground', 'https://console.groq.com'],
  ['cerebras', 'Cerebras', 'https://chat.cerebras.ai/', 'https://chat.cerebras.ai'],
  ['manus', 'Manus', 'https://manus.im/', 'https://manus.im'],
  ['v0', 'v0', 'https://v0.dev/', 'https://v0.dev'],
  ['lovable', 'Lovable', 'https://lovable.dev/', 'https://lovable.dev'],
  ['bolt', 'Bolt', 'https://bolt.new/', 'https://bolt.new'],
  ['replit', 'Replit', 'https://replit.com/', 'https://replit.com'],
  ['cursor', 'Cursor', 'https://cursor.com/', 'https://cursor.com']
];

let catalog = await readFile(catalogPath, 'utf8');
const marker = '/** @type {Map<string, any>} */';
if (!catalog.includes(marker)) throw new Error('marcador não encontrado');
if (catalog.includes("id: 'huggingchat'")) {
  console.log('lote já aplicado');
} else {
  const entries = sites
    .map(([id, name, url, origin]) => `site({
    id: '${id}',
    name: '${name}',
    url: '${url}',
    origin: '${origin}',
    region: 'US',
    type: 'assistant',
    steps: chatSteps(
      ['textarea', 'div[contenteditable="true"]'],
      ['button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Enviar" i]']
    ),
    capture: CAP_GENERIC
  })`)
    .join(',\n  ');

  const tailMatch = catalog.match(/\n];\n\n\/\*\* Provedores na ordem da home/);
  if (!tailMatch) throw new Error('fim do array não encontrado');
  catalog = catalog.replace(tailMatch[0], `,\n  ${entries}${tailMatch[0]}`);

  const idsLine = sites.map(([id]) => `  '${id}'`).join(',\n');
  catalog = catalog.replace(/\n];\n\n\/\*\* Provedores na ordem da home/, `,\n${idsLine}\n];\n\n/** Provedores na ordem da home`);
  await writeFile(catalogPath, catalog, 'utf8');

  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const origins = sites.map(([, , , origin]) => `${origin.replace(/\/+$/, "")}/*`);
  manifest.host_permissions = [...new Set([...manifest.host_permissions, ...origins])];
  const patterns = sites.map(([, , url]) => `${new URL(url).origin}/*`);
  manifest.content_scripts[0].matches = [...new Set([...manifest.content_scripts[0].matches, ...patterns])];
  for (const block of manifest.content_scripts) {
    if (block.world === 'MAIN') block.matches = [...new Set([...block.matches, ...patterns])];
  }
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`adicionadas ${sites.length} plataformas`);
}
