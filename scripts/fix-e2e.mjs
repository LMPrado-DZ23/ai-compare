import { readFile, writeFile } from 'node:fs/promises';
const p = 'D:\\IA-Workspace\\Deepseek\\projects\\ai-compare-replica\\e2e\\extension.mjs';
let t = await readFile(p, 'utf8');
t = t.replace("assert.equal(models, 24, `esperava 24 modelos, veio ${models}`);", "assert.equal(models, PROVIDERS.length, `esperava ${PROVIDERS.length} modelos, veio ${models}`);");
t = t.replace("assert.equal(chips, 24, `esperava 24 chips, veio ${chips}`);", "assert.equal(chips, PROVIDERS.length, `esperava ${PROVIDERS.length} chips, veio ${chips}`);");
t = t.replace("pass('24 plataformas no seletor');", "pass(`${PROVIDERS.length} plataformas no seletor`);");
t = t.replace("pass('24 plataformas nas opcoes');", "pass(`${PROVIDERS.length} plataformas nas opcoes`);");
await writeFile(p, t, 'utf8');
console.log('e2e ajustado');
