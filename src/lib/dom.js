/**
 * Utilitários de DOM.
 *
 * A tag `html` escapa toda interpolação por padrão. Para inserir markup já
 * confiável (ícones, fragmentos montados por nós) use `raw()` explicitamente.
 * Isso elimina a classe de bug de XSS por esquecer um `escape` no meio da vista.
 */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

export class RawHtml {
  constructor(value) {
    this.value = String(value);
  }

  toString() {
    return this.value;
  }
}

export const raw = (value) => new RawHtml(value);

function stringify(value) {
  if (value === null || value === undefined || value === false || value === true) return '';
  if (value instanceof RawHtml) return value.value;
  if (Array.isArray(value)) return value.map(stringify).join('');
  return escapeHtml(value);
}

export function html(strings, ...values) {
  let output = strings[0];
  for (let index = 0; index < values.length; index += 1) {
    output += stringify(values[index]) + strings[index + 1];
  }
  return new RawHtml(output);
}

/** Substitui o conteúdo de um elemento. */
export function setHtml(target, template) {
  if (!target) return;
  target.innerHTML = String(template);
}

export function setText(target, value) {
  if (target) target.textContent = String(value ?? '');
}

/** Converte um template em elemento. */
export function toElement(template) {
  const wrapper = document.createElement('template');
  wrapper.innerHTML = String(template).trim();
  return wrapper.content.firstElementChild;
}

export function $(selector, root = document) {
  return root.querySelector(selector);
}

export function $$(selector, root = document) {
  return [...root.querySelectorAll(selector)];
}

/** Delegação de eventos com seletor CSS. */
export function delegate(root, type, selector, handler) {
  const listener = (event) => {
    const target = event.target instanceof Element ? event.target.closest(selector) : null;
    if (target && root.contains(target)) handler(event, target);
  };
  root.addEventListener(type, listener);
  return () => root.removeEventListener(type, listener);
}

export function debounce(fn, wait = 200) {
  let timer;
  const debounced = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  debounced.cancel = () => clearTimeout(timer);
  return debounced;
}

/** Mantém o foco dentro de um diálogo e devolve ao elemento anterior ao fechar. */
export function trapFocus(container) {
  const previous = document.activeElement;
  const selector =
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function onKeydown(event) {
    if (event.key !== 'Tab') return;
    const focusable = [...container.querySelectorAll(selector)].filter((node) => node.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  container.addEventListener('keydown', onKeydown);
  const firstField = container.querySelector(selector);
  window.setTimeout(() => (firstField ?? container).focus(), 0);

  return () => {
    container.removeEventListener('keydown', onKeydown);
    if (previous instanceof HTMLElement) previous.focus();
  };
}

/** Rola para o topo do conteúdo ao trocar de vista. */
export function scrollTop() {
  const main = document.getElementById('main');
  if (main) main.scrollTo({ top: 0, behavior: 'instant' in main.scrollTo ? 'instant' : 'auto' });
  window.scrollTo({ top: 0 });
}
