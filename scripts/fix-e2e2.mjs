import { readFile, writeFile } from 'node:fs/promises';
const p = 'D:\\IA-Workspace\\Deepseek\\projects\\ai-compare-replica\\e2e\\extension.mjs';
let t = await readFile(p, 'utf8');
t = t.replace("assert.equal(boxes, 24, `esperava 24 checkboxes, veio ${boxes}`);", "assert.equal(boxes, PROVIDERS.length, `esperava ${PROVIDERS.length} checkboxes, veio ${boxes}`);");
await writeFile(p, t, 'utf8');
console.log('ok');
