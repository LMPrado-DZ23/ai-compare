/**
 * Verifica se as URLs do catálogo respondem (HEAD, com fallback GET).
 * Não faz parte do CI: depende de rede e de anti-bot de terceiros.
 *
 *   node scripts/check-urls.mjs
 */
import { PROVIDERS } from '../src/data/providers.js';

const TIMEOUT = 12_000;
const results = [];

async function probe(provider) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  try {
    let response = await fetch(provider.url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; DZ23-link-check/1.0)' },
    });
    if (response.status === 405 || response.status === 403 || response.status === 501) {
      response = await fetch(provider.url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; DZ23-link-check/1.0)' },
      });
    }
    return { status: response.status, final: response.url };
  } catch (error) {
    return { status: 0, final: '', error: error?.name === 'AbortError' ? 'timeout' : String(error?.message ?? error) };
  } finally {
    clearTimeout(timer);
  }
}

const queue = [...PROVIDERS];
const workers = Array.from({ length: 6 }, async () => {
  while (queue.length) {
    const provider = queue.shift();
    if (!provider) break;
    const result = await probe(provider);
    const blocked = result.status === 403 || result.status === 429;
    results.push({ id: provider.id, url: provider.url, blocked, ...result });
    const mark = result.status >= 200 && result.status < 400 ? 'ok   ' : blocked ? 'bot  ' : 'falha';
    console.log(`${mark} ${String(result.status).padStart(3)} ${provider.id.padEnd(14)} ${result.final || result.url}`);
  }
});

await Promise.all(workers);

// 403/429 indicam proteção anti-bot, não link morto.
const failed = results.filter((item) => !(item.status >= 200 && item.status < 400) && !item.blocked);
const blocked = results.filter((item) => item.blocked);
console.log(`\n${results.length - failed.length - blocked.length}/${results.length} responderam; ${blocked.length} bloquearam bot.`);
if (blocked.length) {
  console.log('Protegidos por anti-bot (verificar manualmente):');
  for (const item of blocked) console.log(`- ${item.id}: HTTP ${item.status} (${item.url})`);
}
if (failed.length) {
  console.log('Falhas:');
  for (const item of failed) console.log(`- ${item.id}: ${item.status || item.error} (${item.url})`);
}
process.exit(failed.length ? 1 : 0);
