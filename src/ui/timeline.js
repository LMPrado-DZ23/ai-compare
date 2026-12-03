import { listRuns } from '../core/store.js';
import { buildTimelineMarkdown, summarizeRun, timelineEntries } from '../core/timeline.js';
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

function badge(entry) {
  const span = document.createElement('span');
  span.className = 'badge';
  span.dataset.s = entry.status === 'done' ? 'positive' : 'negative';
  span.textContent = entry.status === 'done' ? 'resposta' : 'falhou';
  return span;
}

function renderEntry(entry) {
  const card = document.createElement('article');
  card.className = 'card entry';

  const head = document.createElement('div');
  head.className = 'entry-head';
  const title = document.createElement('h2');
  title.className = 'section-title';
  title.textContent = entry.name;
  const meta = document.createElement('span');
  meta.className = 'hint';
  meta.textContent = `${entry.chars.toLocaleString('pt-BR')} caracteres`;
  head.append(title, badge(entry), meta);

  const body = document.createElement('pre');
  body.className = 'entry-text';
  body.textContent = entry.status === 'done' ? entry.text : entry.error || '(sem resposta)';

  card.append(head);
  if (entry.shareUrl) {
    const link = document.createElement('a');
    link.className = 'hint';
    link.href = entry.shareUrl;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = entry.shareUrl;
    card.append(link);
  }
  card.append(body);

  const actions = document.createElement('div');
  actions.className = 'actions';
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'btn';
  copy.textContent = 'Copiar resposta';
  copy.disabled = entry.status !== 'done';
  copy.addEventListener('click', async () => {
    await navigator.clipboard.writeText(entry.text);
    toast('Resposta copiada.');
  });
  actions.append(copy);
  card.append(actions);
  return card;
}

function download(markdown, name) {
  const blob = new Blob([markdown], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

async function init() {
  const params = new URLSearchParams(location.search);
  const wanted = params.get('id');
  const runs = await listRuns().catch(() => []);
  const run = wanted ? runs.find((item) => item.id === wanted) : runs[0];

  if (!run) {
    $('empty').hidden = false;
    return;
  }

  const summary = summarizeRun(run);
  $('title').textContent = run.prompt.slice(0, 80) || 'Linha do tempo';
  $('summary').textContent = `${new Date(run.createdAt).toLocaleString('pt-BR')} · ${summary.done}/${summary.total} responderam · ${plural(summary.withShareLink, 'link', 'links')}`;
  $('prompt').textContent = run.prompt;

  const entries = timelineEntries(run);
  const host = $('entries');
  host.replaceChildren(...entries.map(renderEntry));

  const markdown = () => buildTimelineMarkdown(run);
  $('copyMarkdown').disabled = false;
  $('exportMarkdown').disabled = false;
  $('copyMarkdown').addEventListener('click', async () => {
    await navigator.clipboard.writeText(markdown());
    toast('Markdown copiado.');
  });
  $('exportMarkdown').addEventListener('click', () => {
    const name = `ai-compare-${new Date(run.createdAt).toISOString().slice(0, 10)}.md`;
    download(markdown(), name);
    toast('Arquivo exportado.');
  });

  const reopen = $('reopen');
  reopen.hidden = false;
  const query = new URLSearchParams();
  query.set('q', run.prompt);
  const providerIds = (run.panels || []).map((panel) => panel.providerId).filter(Boolean);
  if (providerIds.length) query.set('providers', providerIds.join(','));
  reopen.href = `compare.html?${query.toString()}`;
}

init().catch((error) => toast(`Falha: ${String(error?.message || error)}`));
