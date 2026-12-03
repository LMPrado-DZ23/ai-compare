import { listRuns } from '../core/store.js';
import { analyzeRun } from '../core/geo.js';
import { plural, respostasAnalisadas } from '../core/ptbr.js';

const $ = (id) => document.getElementById(id);

let runs = [];
let lastResult = null;

function setStatus(text, tone = '') {
  const node = $('status');
  node.textContent = text;
  if (tone) node.dataset.tone = tone;
  else delete node.dataset.tone;
}

function percent(value) {
  return `${Math.round(Number(value) * 100)}%`;
}

function splitList(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function card(title, big, sub, extra) {
  const section = document.createElement('div');
  section.className = 'geo-card';
  const heading = document.createElement('h2');
  heading.textContent = title;
  const number = document.createElement('div');
  number.className = 'geo-big';
  number.textContent = big;
  if (sub) {
    const small = document.createElement('small');
    small.textContent = sub;
    number.append(small);
  }
  section.append(heading, number);
  if (extra) section.append(extra);
  return section;
}

function renderResult(result) {
  const host = $('result');
  host.replaceChildren();
  host.hidden = false;

  const { aggregate, panels } = result;
  host.append(
    card(
      'Taxa de menção',
      percent(aggregate.rate),
      `${aggregate.mentioned} de ${aggregate.total} plataformas`,
      (() => {
        const p = document.createElement('p');
        p.className = 'hint';
        p.textContent = `Intervalo de confiança 95%: ${percent(aggregate.ci[0])} – ${percent(aggregate.ci[1])}`;
        return p;
      })()
    )
  );

  const sentimentEntries = Object.entries(aggregate.bySentiment || {});
  const sentimentText = sentimentEntries.length
    ? sentimentEntries.map(([key, value]) => `${key}: ${value}`).join(' · ')
    : 'sem menções';
  const sentimentCard = card('Tom das menções', String(aggregate.mentioned), sentimentText);
  host.append(sentimentCard);

  if ((result.competitors || []).length) {
    const table = document.createElement('table');
    table.className = 'grid';
    const head = document.createElement('tr');
    for (const label of ['Concorrente', 'Taxa', 'IC 95%']) {
      const th = document.createElement('th');
      th.textContent = label;
      head.append(th);
    }
    const tbody = document.createElement('tbody');
    for (const competitor of result.competitors) {
      const row = document.createElement('tr');
      const name = document.createElement('td');
      name.textContent = competitor.name;
      const rate = document.createElement('td');
      rate.textContent = `${percent(competitor.rate)} (${competitor.mentioned}/${competitor.total})`;
      const ci = document.createElement('td');
      ci.textContent = `${percent(competitor.ci[0])} – ${percent(competitor.ci[1])}`;
      row.append(name, rate, ci);
      tbody.append(row);
    }
    table.append(head, tbody);
    host.append(card('Concorrentes', String(result.competitors.length), 'comparados', table));
  }

  const details = $('detailsBody');
  details.replaceChildren();
  $('details').hidden = false;
  const table = document.createElement('table');
  table.className = 'grid';
  const head = document.createElement('tr');
  for (const label of ['Plataforma', 'Menciona', 'Posição', 'Tom', 'Trecho']) {
    const th = document.createElement('th');
    th.textContent = label;
    head.append(th);
  }
  const tbody = document.createElement('tbody');
  for (const panel of panels) {
    const primary = (panel.brandMentions || []).find((entry) => entry.brand === result.brand) || {};
    const row = document.createElement('tr');
    const name = document.createElement('td');
    name.textContent = panel.panel;
    const mentioned = document.createElement('td');
    mentioned.textContent = primary.mentioned ? `sim (${primary.mentionCount}x)` : 'não';
    const position = document.createElement('td');
    position.textContent = primary.mentioned ? String(primary.position) : '—';
    const tone = document.createElement('td');
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.dataset.s = primary.sentiment || 'neutral';
    badge.textContent = primary.sentiment || 'neutral';
    tone.append(badge);
    const snippet = document.createElement('td');
    snippet.textContent = primary.context || '—';
    row.append(name, mentioned, position, tone, snippet);
    tbody.append(row);
  }
  table.append(head, tbody);
  details.append(table);
}

function analyze() {
  const run = runs.find((item) => item.id === $('run').value);
  if (!run) {
    setStatus('Escolha uma execução salva.', 'error');
    return;
  }
  const brand = $('brand').value.trim();
  if (!brand) {
    setStatus('Informe a marca que você quer medir.', 'error');
    $('brand').focus();
    return;
  }
  const result = analyzeRun(run, {
    brand,
    aliases: splitList($('aliases').value),
    competitors: splitList($('competitors').value)
  });
  lastResult = result;
  renderResult(result);
  $('exportGeo').disabled = false;
  setStatus(`${respostasAnalisadas(result.aggregate.total)} de ${new Date(run.createdAt).toLocaleString('pt-BR')}.`, 'ok');
}

function exportGeo() {
  if (!lastResult) return;
  const blob = new Blob([JSON.stringify(lastResult, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `geo-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

async function init() {
  runs = await listRuns().catch(() => []);
  const select = $('run');
  select.replaceChildren();
  if (!runs.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'Nenhuma execução salva';
    select.append(option);
    setStatus('Rode uma comparação primeiro: o GEO usa as respostas salvas no histórico.', 'error');
    $('analyze').disabled = true;

    const empty = document.createElement('div');
    empty.className = 'geo-card';
    const heading = document.createElement('h2');
    heading.textContent = 'Sem dados ainda';
    const text = document.createElement('p');
    text.className = 'hint';
    text.textContent =
      'O GEO não chama nenhuma IA: ele mede as respostas que você já coletou. Abra o comparador, rode uma pergunta e volte aqui.';
    const link = document.createElement('a');
    link.className = 'ghost';
    link.href = 'compare.html';
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'Abrir comparador';
    empty.append(heading, text, link);
    const host = $('result');
    host.replaceChildren(empty);
    host.hidden = false;
  } else {
    for (const run of runs) {
      const option = document.createElement('option');
      option.value = run.id;
      const done = (run.panels || []).filter((panel) => panel.status === 'done').length;
      option.textContent = `${new Date(run.createdAt).toLocaleString('pt-BR')} · ${run.prompt.slice(0, 60)} · ${plural(done, 'resposta', 'respostas')}`;
      select.append(option);
    }
    setStatus(`${plural(runs.length, 'execução disponível', 'execuções disponíveis')}.`);
  }
  $('analyze').addEventListener('click', analyze);
  $('exportGeo').addEventListener('click', exportGeo);
}

init().catch((error) => setStatus(`Falha ao carregar: ${String(error?.message || error)}`, 'error'));
