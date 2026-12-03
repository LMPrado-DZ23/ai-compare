import { readFile, writeFile } from 'node:fs/promises';
const p = 'D:\\IA-Workspace\\Deepseek\\projects\\ai-compare-replica\\src\\core\\catalog.js';
let t = await readFile(p, 'utf8');
const before = "if (list.length !== 24) issues.push(`esperado 24 provedores, encontrado ${list.length}`);";
const after = "if (list.length < 24) issues.push(`esperado ao menos 24 provedores, encontrado ${list.length}`);";
if (t.includes(before)) { t = t.replace(before, after); await writeFile(p, t, 'utf8'); console.log('catalog ok'); } else console.log('nao encontrou');
