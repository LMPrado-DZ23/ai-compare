/**
 * Converte o relatório do autoteste ("Testar todas (iframe)") na matriz de
 * provedores versionada: docs/matriz-provedores.md + docs/evidence/autoteste-iframe.json.
 *
 * Uso: node scripts/selftest-to-matrix.mjs <caminho-do-relatorio.json>
 *      (sem argumento: pega o mais recente em %USERPROFILE%\Downloads)
 */
import { copyFile, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PROVIDERS } from '../src/core/catalog.js';
import { VERDICT_HINTS, summarize } from '../src/core/selftest.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function latestReport() {
  const dir = join(homedir(), 'Downloads');
  const files = (await readdir(dir)).filter((name) => /^ai-compare-autoteste-iframe-.*\.json$/.test(name));
  if (!files.length) throw new Error(`nenhum relatório ai-compare-autoteste-iframe-*.json em ${dir}`);
  const withTime = await Promise.all(files.map(async (name) => ({ name, time: (await stat(join(dir, name))).mtimeMs })));
  return join(dir, withTime.sort((a, b) => b.time - a.time)[0].name);
}

const source = process.argv[2] ? resolve(process.argv[2]) : await latestReport();
const report = JSON.parse(await readFile(source, 'utf8'));
if (report.format !== 'ai-compare-autoteste-iframe/v1' || !Array.isArray(report.results)) {
  throw new Error('arquivo não é um relatório de autoteste válido');
}

const byId = new Map(report.results.map((item) => [item.id, item]));
const sum = summarize(report.results);
const cell = (text) => String(text ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const lines = [
  '# Matriz de provedores — iframe (autoteste real)',
  '',
  `Gerada de \`docs/evidence/autoteste-iframe.json\` (${report.checkedAt}, extensão ${report.version}).`,
  `Pergunta enviada: "${report.prompt}". **${sum.approved} de ${sum.total} aprovadas em iframe.**`,
  '',
  'APROVADO = carregou embutido, recebeu a pergunta e a resposta "ok" foi capturada, na sessão real do dono.',
  '',
  '| Plataforma | Veredito | Embutiu | Campo | Captura | Observação |',
  '|---|---|---|---|---|---|'
];
for (const provider of PROVIDERS) {
  const item = byId.get(provider.id);
  if (!item) {
    lines.push(`| ${cell(provider.name)} | NÃO TESTADO | — | — | — | fora deste relatório |`);
    continue;
  }
  lines.push(
    `| ${cell(item.name)} | ${item.verdict} | ${item.frameLoaded ? 'sim' : 'não'} | ${item.hasComposer ? 'sim' : 'não'} | ${cell(item.preview || item.error || '—').slice(0, 60)} | ${cell(VERDICT_HINTS[item.verdict] || '')} |`
  );
}
lines.push('', '## Contagem', '', ...Object.entries(sum.counts).map(([verdict, count]) => `- ${verdict}: ${count}`), '');

await copyFile(source, join(root, 'docs', 'evidence', 'autoteste-iframe.json'));
await writeFile(join(root, 'docs', 'matriz-provedores.md'), lines.join('\n'));
console.log(`matriz gerada: ${sum.approved}/${sum.total} aprovadas (fonte: ${source})`);
