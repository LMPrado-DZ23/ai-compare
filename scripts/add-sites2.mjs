import { readFile, writeFile } from 'node:fs/promises';

const root = 'D:\\IA-Workspace\\Deepseek\\projects\\ai-compare-replica';
const catalogPath = root + '\\src\\core\\catalog.js';
const manifestPath = root + '\\manifest.json';

const sites = [
  ['huggingchat', 'HuggingChat', 'https://huggingface.co/chat/', 'https://huggingface.co'],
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

const entries = sites
  .map(
    ([id, name, url, origin]) => `site({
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
  })`
  )
  .join(',\n  ');

let catalog = await readFile(catalogPath, 'utf8');
if (catalog.includes("id: 'huggingchat'")) {
  console.log('já aplicado');
} else {
  const providersEnd = '\n];\n\n/** @type {Map<string, any>} */';
  if (!catalog.includes(providersEnd)) throw new Error('fim de PROVIDERS não encontrado');
  catalog = catalog.replace(providersEnd, `,\n  ${entries}${providersEnd}`);

  const ids = sites.map(([id]) => `  '${id}'`).join(',\n');
  const homeEnd = '\n];\n\n/** Provedores na ordem da home';
  if (!catalog.includes(homeEnd)) throw new Error('fim de HOME_ORDER não encontrado');
  catalog = catalog.replace(homeEnd, `,\n${ids}${homeEnd}`);
  await writeFile(catalogPath, catalog, 'utf8');

  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const origins = sites.map(([, , , origin]) => `${origin.replace(/\/+$/, "")}/*`);
  const patterns = sites.map(([, , url]) => `${new URL(url).origin}/*`);
  manifest.host_permissions = [...new Set([...manifest.host_permissions, ...origins])];
  for (const block of manifest.content_scripts) {
    block.matches = [...new Set([...block.matches, ...patterns])];
  }
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`ok: ${sites.length} plataformas`);
}
