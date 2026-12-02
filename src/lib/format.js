const DATE = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
const DATE_TIME = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const RELATIVE = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
const NUMBER = new Intl.NumberFormat('pt-BR');

export function formatDate(value) {
  const date = new Date(Number(value) || Date.now());
  return DATE.format(date);
}

export function formatDateTime(value) {
  const date = new Date(Number(value) || Date.now());
  return DATE_TIME.format(date);
}

export function relativeTime(value) {
  const time = Number(value);
  if (!time) return '';
  const diff = time - Date.now();
  const abs = Math.abs(diff);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (abs < minute) return 'agora';
  if (abs < hour) return RELATIVE.format(Math.round(diff / minute), 'minute');
  if (abs < day) return RELATIVE.format(Math.round(diff / hour), 'hour');
  if (abs < 30 * day) return RELATIVE.format(Math.round(diff / day), 'day');
  return formatDate(time);
}

export function number(value) {
  return NUMBER.format(Number(value) || 0);
}

export function bytes(value) {
  const total = Number(value);
  if (!Number.isFinite(total) || total <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let index = 0;
  let size = total;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size.toFixed(size >= 10 || index === 0 ? 0 : 1)} ${units[index]}`;
}

export function truncate(value, max = 160) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export function wordCount(value) {
  const text = String(value ?? '').trim();
  return text ? text.split(/\s+/).length : 0;
}

export function plural(count, singular, pluralForm) {
  return `${number(count)} ${count === 1 ? singular : pluralForm}`;
}

export function pad2(value) {
  return String(value).padStart(2, '0');
}
