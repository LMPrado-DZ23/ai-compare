import { platformRows, auditSummary } from '../core/platform-status.js';

const $ = (id) => document.getElementById(id);

const CATEGORY_LABELS = {
  todos: 'Todas',
  chat: 'Chat',
  pesquisa: 'Pesquisa',
  comparacao: 'Comparação',
  api: 'API',
  builder: 'Código/agentes',
  agente: 'Agente'
};

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) node.append(child);
  return node;
}

function toneFor(value) {
  if (/funciona|responde e captura|^sim$/i.test(value)) return 'ok';
  if (/não testado|não verificado|carrega, sem prova/i.test(value)) return 'warn';
  if (/bloqueado|exige login|captcha|falha|vazio/i.test(value)) return 'bad';
  return '';
}

function formatDate(iso) {
  if (!iso) return 'nunca';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'nunca';
  return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function field(label, value, isLink = false) {
  const valueNode = el('span', { class: 'field-value' });
  if (isLink) {
    valueNode.append(el('a', { href: value, target: '_blank', rel: 'noopener', text: value.replace(/^https:\/\//, '') }));
  } else if (value instanceof Node) {
    valueNode.append(value);
  } else {
    valueNode.textContent = value;
  }
  return el('div', { class: 'field' }, [el('span', { class: 'field-label', text: label }), valueNode]);
}

function badge(value) {
  return el('span', { class: `badge ${toneFor(value)}`, text: value });
}

function renderCard(row) {
  const initials = row.name.replace(/[^A-Za-zÀ-ÿ]/g, '').slice(0, 2).toUpperCase() || 'IA';
  const modalities = row.modalities.join(', ');
  const models = row.models.length ? row.models.join(', ') : 'não informado';
  const fallbacks = row.fallbacks.join(' → ');

  return el('article', { class: 'platform-card', 'data-id': row.id, 'data-category': row.category }, [
    el('header', { class: 'platform-head' }, [
      el('span', { class: 'platform-avatar', 'aria-hidden': 'true', text: initials }),
      el('div', { class: 'platform-title' }, [el('h2', { text: row.name }), el('p', { text: row.vendor })]),
      el('span', { class: 'chip-static', text: CATEGORY_LABELS[row.category] || row.category })
    ]),
    el('div', { class: 'platform-grid' }, [
      field('URL oficial', row.url, true),
      field('Modalidades', modalities),
      field('Modelos', models),
      field('Conexão', badge(row.connection)),
      field('Autenticação', badge(row.auth)),
      field('Iframe', badge(row.iframe)),
      field('Aba', badge(row.tab)),
      field('API', row.api),
      field('Adaptador', row.adaptador || row.adapter),
      field('Envio', row.sendMethod),
      field('Captura', row.captureMethod),
      field('Fallback', fallbacks),
      field('Último teste', formatDate(row.lastTest)),
      field('Motivo da falha', row.failure || '—')
    ])
  ]);
}

function render(filter) {
  const rows = platformRows().filter((row) => filter === 'todos' || row.category === filter);
  const host = $('catalogList');
  host.replaceChildren(...rows.map(renderCard));
}

function main() {
  const summary = auditSummary();
  $('catalogSummary').textContent = `${summary.total} plataformas · ${summary.measured} com alguma medição · ${summary.answering} com resposta capturada · ${summary.never} sem teste nenhum`;

  const categories = ['todos', ...new Set(platformRows().map((row) => row.category))];
  const filters = $('catalogFilters');
  filters.replaceChildren(
    ...categories.map((category, index) =>
      el('button', {
        type: 'button',
        class: `chip-static filter${index === 0 ? ' active' : ''}`,
        'data-filter': category,
        text: CATEGORY_LABELS[category] || category
      })
    )
  );

  filters.addEventListener('click', (event) => {
    const button = event.target.closest('[data-filter]');
    if (!button) return;
    for (const node of filters.querySelectorAll('.filter')) node.classList.toggle('active', node === button);
    render(button.dataset.filter);
  });

  render('todos');
}

main();
