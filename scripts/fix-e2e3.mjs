import { readFile, writeFile } from 'node:fs/promises';
const p = 'D:\\IA-Workspace\\Deepseek\\projects\\ai-compare-replica\\e2e\\extension.mjs';
let t = await readFile(p, 'utf8');
t = t.replace("assert.equal(providers, 24, `esperava 24 checkboxes, veio ${providers}`);", "assert.equal(providers, PROVIDERS.length, `esperava ${PROVIDERS.length} checkboxes, veio ${providers}`);");
t = t.replace("assert.equal(providerBoxes, 24, `esperava 24 modelos na tarefa, veio ${providerBoxes}`);", "assert.equal(providerBoxes, PROVIDERS.length, `esperava ${PROVIDERS.length} modelos na tarefa, veio ${providerBoxes}`);");
t = t.replace("// Cada aba do comparador registra seu proprio conjunto de 24 regras; o", "// Cada aba do comparador registra seu proprio conjunto de regras; o");
await writeFile(p, t, 'utf8');
console.log('ok');
