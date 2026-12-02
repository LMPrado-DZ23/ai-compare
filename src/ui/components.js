import { html, raw, setHtml, trapFocus } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { LOGOS } from '../data/logos.js';

/* ------------------------------------------------------------------ *
 * Peças de markup
 * ------------------------------------------------------------------ */

export function avatar(provider, size = 'md') {
  const initial = provider?.initial || (provider?.name ?? '?').slice(0, 1).toUpperCase();
  const brand = String(provider?.id ?? 'custom').replace(/[^\w-]/g, '');
  const logo = LOGOS[brand];
  return html`<span class="avatar avatar-${size}" data-brand="${brand}" data-logo="${logo ? logo.kind : 'none'}">
    ${logo ? html`<img class="avatar-img" src="assets/logos/${logo.file}" alt="" loading="lazy" decoding="async" />` : ''}
    <span class="avatar-initial" aria-hidden="true">${initial}</span>
  </span>`;
}

export function badge(label, tone = 'neutral') {
  return html`<span class="badge badge-${tone}">${label}</span>`;
}

export function statTile(label, value, hint = '') {
  return html`<div class="stat">
    <span class="stat-label">${label}</span>
    <strong class="stat-value">${value}</strong>
    ${hint ? html`<span class="stat-hint">${hint}</span>` : ''}
  </div>`;
}

export function emptyState({ iconName = 'sparkle', title, body, action = null }) {
  return html`<div class="empty">
    <div class="empty-icon">${icon(iconName, 26)}</div>
    <h2>${title}</h2>
    <p>${body}</p>
    ${action ?? ''}
  </div>`;
}

export function progressBar(percent, label = '') {
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  return html`<progress class="progress" max="100" value="${value}" aria-label="${label || 'Progresso'}">${value}%</progress>`;
}

export function kbd(keys) {
  return html`<kbd>${keys}</kbd>`;
}

/* ------------------------------------------------------------------ *
 * Toasts
 * ------------------------------------------------------------------ */

let toastHost = null;

function ensureToastHost() {
  if (toastHost?.isConnected) return toastHost;
  toastHost = document.createElement('div');
  toastHost.className = 'toasts';
  toastHost.id = 'toasts';
  toastHost.setAttribute('role', 'status');
  toastHost.setAttribute('aria-live', 'polite');
  document.body.appendChild(toastHost);
  return toastHost;
}

/**
 * @param {string} message
 * @param {'ok'|'error'|'info'} tone
 */
export function toast(message, tone = 'ok') {
  const host = ensureToastHost();
  while (host.children.length >= 4) host.firstElementChild?.remove();
  const node = document.createElement('div');
  node.className = `toast toast-${tone}`;
  node.innerHTML = String(html`${icon(tone === 'error' ? 'alert' : tone === 'info' ? 'info' : 'check', 16)}<span>${message}</span>`);
  host.appendChild(node);
  requestAnimationFrame(() => node.classList.add('is-in'));
  const remove = () => {
    node.classList.remove('is-in');
    setTimeout(() => node.remove(), 180);
  };
  node.addEventListener('click', remove);
  setTimeout(remove, tone === 'error' ? 6000 : 3600);
}

/* ------------------------------------------------------------------ *
 * Modal
 * ------------------------------------------------------------------ */

let activeModal = null;

/**
 * Abre um diálogo acessível (foco preso, Escape e backdrop).
 * @param {{title: string, body: any, footer?: any, size?: 'sm'|'md'|'lg', onClose?: () => void}} options
 */
export function showModal({ title, body, footer = '', size = 'md', onClose }) {
  closeModal();
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = String(html`<div class="modal modal-${size}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
    <header class="modal-head">
      <h2 id="modal-title">${title}</h2>
      <button type="button" class="icon-btn" data-modal-close aria-label="Fechar">${icon('x', 18)}</button>
    </header>
    <div class="modal-body">${body}</div>
    ${footer ? html`<footer class="modal-foot">${footer}</footer>` : ''}
  </div>`);
  document.body.appendChild(overlay);
  document.body.classList.add('has-overlay');
  const dialog = overlay.querySelector('.modal');
  const releaseTrap = trapFocus(dialog);

  const close = () => {
    if (activeModal !== overlay) return;
    activeModal = null;
    releaseTrap();
    document.body.classList.remove('has-overlay');
    overlay.remove();
    onClose?.();
  };

  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) close();
  });
  overlay.addEventListener('click', (event) => {
    if (event.target.closest('[data-modal-close]')) close();
  });
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
  });

  activeModal = overlay;
  requestAnimationFrame(() => overlay.classList.add('is-in'));
  return { close, element: dialog };
}

export function closeModal() {
  if (!activeModal) return;
  const node = activeModal;
  activeModal = null;
  document.body.classList.remove('has-overlay');
  node.remove();
}

export function isModalOpen() {
  return Boolean(activeModal);
}

/**
 * Confirmação assíncrona.
 * @returns {Promise<boolean>}
 */
export function confirmDialog({ title, body, confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const dialog = showModal({
      title,
      size: 'sm',
      body: html`<p class="modal-text">${body}</p>`,
      footer: html`<button type="button" class="btn btn-ghost" data-modal-close>${cancelLabel}</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${confirmLabel}</button>`,
      onClose: () => settle(false),
    });
    dialog.element.querySelector('[data-confirm]')?.addEventListener('click', () => {
      settle(true);
      dialog.close();
    });
  });
}

/* ------------------------------------------------------------------ *
 * Command palette
 * ------------------------------------------------------------------ */

/**
 * @param {{title: string, hint?: string, icon?: string, run: () => void}[]} items
 */
export function showPalette(items) {
  const overlay = document.createElement('div');
  overlay.className = 'overlay overlay-top';
  overlay.innerHTML = String(html`<div class="palette" role="dialog" aria-modal="true" aria-label="Comandos">
    <div class="palette-input">
      ${icon('search', 18)}
      <input type="search" id="palette-query" placeholder="Buscar comando, vista ou ação…" autocomplete="off" aria-label="Buscar comando" />
      <kbd>Esc</kbd>
    </div>
    <ul class="palette-list" id="palette-list" role="listbox" aria-label="Comandos disponíveis"></ul>
  </div>`);
  document.body.appendChild(overlay);
  const releaseTrap = trapFocus(overlay);
  const input = overlay.querySelector('#palette-query');
  const list = overlay.querySelector('#palette-list');
  let active = 0;
  let filtered = items;

  const close = () => {
    releaseTrap();
    overlay.remove();
    document.body.classList.remove('has-overlay');
  };

  function renderList() {
    setHtml(
      list,
      filtered.map(
        (item, index) => html`<li role="option" aria-selected="${index === active ? 'true' : 'false'}" class="${index === active ? 'is-active' : ''}" data-index="${index}">
          <span class="palette-icon">${icon(item.icon ?? 'chevron', 16)}</span>
          <span class="palette-label">${item.title}</span>
          ${item.hint ? html`<span class="palette-hint">${item.hint}</span>` : ''}
        </li>`,
      ),
    );
    const activeNode = list.querySelector('.is-active');
    activeNode?.scrollIntoView({ block: 'nearest' });
  }

  function filter(query) {
    const term = query.trim().toLowerCase();
    filtered = !term
      ? items
      : items.filter((item) => `${item.title} ${item.hint ?? ''}`.toLowerCase().includes(term));
    active = 0;
    renderList();
  }

  function choose(index) {
    const item = filtered[index];
    if (!item) return;
    close();
    item.run();
  }

  input.addEventListener('input', () => filter(input.value));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      active = Math.min(filtered.length - 1, active + 1);
      renderList();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      active = Math.max(0, active - 1);
      renderList();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(active);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });
  list.addEventListener('click', (event) => {
    const row = event.target.closest('[data-index]');
    if (row) choose(Number(row.dataset.index));
  });
  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) close();
  });
  document.body.classList.add('has-overlay');
  renderList();
  input.focus();
}
