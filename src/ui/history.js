import { listRuns, deleteRun, clearRuns, toExportPayload, getSettings } from '../core/store.js';
import { plural } from '../core/ptbr.js';

const $ = (id) => document.getElementById(id);

function toast(text) {
  const node = $('toast');
  node.textContent = text;
  node.dataset.open = '1';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    node.dataset.open = '0';
  }, 2400);
}

function openRun(run) {
  const params = new URLSearchParams();
  params.set('q', run.prompt);
  params.set('providers', (run.panels || []).map((panel) => panel.providerId).join(','));
  if (run.agentIds?.length) params.set('agents', run.agentIds.join(','));
  chrome.tabs.create({ url: chrome.runtime.getURL(`ui/compare.html?${params.toString()}`) });
}

async function render() {
  const runs = await listRuns().catch(() => []);
  const host = $('runs');
  host.replaceChildren();
  $('empty').hidden = runs.length > 0;

  for (const run of runs) {
    const row = document.createElement('div');
    row.className = 'row';

    const meta = document.createElement('div');
    meta.className = 'meta';
    const query = document.createElement('div');
    query.className = 'q';
    query.textContent = run.prompt;
    const sub = document.createElement('div');
    sub.className = 'sub';
    const answers = (run.panels || []).filter((panel) => panel.status === 'done').length;
    const when = new Date(run.createdAt).toLocaleString('pt-BR');
    const debateLabels = { CONSENSUS: 'consenso', PARTIAL: 'consenso parcial', DEADLOCK: 'impasse', ABORTED: 'debate interrompido', BUDGET_EXCEEDED: 'orçamento esgotado', COMPLETED: 'concluído sem votação' };
    const debate = run.debate
      ? ` · debate: ${debateLabels[run.debate.status] || run.debate.status}${Number.isFinite(run.debate.agreement) ? ` (${run.debate.agreement}%)` : ''}`
      : '';
    sub.textContent = `${when} · ${plural(answers, 'resposta', 'respostas')} · ${plural((run.panels || []).length, 'modelo', 'modelos')}${debate}`;
    meta.append(query, sub);

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'btn';
    open.textContent = 'Reabrir';
    open.addEventListener('click', () => openRun(run));

    const timeline = document.createElement('button');
    timeline.type = 'button';
    timeline.className = 'btn';
    timeline.textContent = 'Linha do tempo';
    timeline.addEventListener('click', () => {
      chrome.tabs.create({ url: chrome.runtime.getURL(`ui/timeline.html?id=${encodeURIComponent(run.id)}`) });
    });

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn';
    copy.textContent = 'Copiar';
    copy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(run.debate?.markdown || run.analysis || (run.panels || []).map((panel) => `## ${panel.name}\n${panel.text}`).join('\n\n'));
      toast('Copiado.');
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn danger';
    remove.textContent = 'Excluir';
    remove.addEventListener('click', async () => {
      await deleteRun(run.id);
      await render();
    });

    row.append(meta, open, timeline, copy, remove);
    host.append(row);
  }
}

async function exportAll() {
  const [settings, runs] = await Promise.all([getSettings(), listRuns().catch(() => [])]);
  const blob = new Blob([JSON.stringify(toExportPayload({ settings, runs }), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ai-compare-historico-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
  toast(`${plural(runs.length, 'execução exportada', 'execuções exportadas')}.`);
}

async function init() {
  await render();
  $('export').addEventListener('click', exportAll);
  $('clear').addEventListener('click', async () => {
    await clearRuns();
    await render();
    toast('Histórico apagado.');
  });
}

init().catch((error) => toast(`Falha: ${String(error?.message || error)}`));
