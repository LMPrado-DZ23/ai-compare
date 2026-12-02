/**
 * Anexos de texto para o orquestrador (Fase 12).
 *
 * Imagens e binários NÃO entram aqui: só texto já lido, com nome e limites.
 * O conteúdo é dado não confiável e vai apenas como parte do objetivo.
 */
export const ATTACHMENT_LIMITS = Object.freeze({
  files: 5,
  perFileChars: 20_000,
  totalChars: 60_000,
});

export function createAttachment(name, text) {
  if (typeof name !== 'string' || !name.trim()) throw new Error('Nome do anexo inválido.');
  if (typeof text !== 'string') throw new Error('Conteúdo do anexo inválido.');
  const clean = text.replace(/\u0000/g, '').slice(0, ATTACHMENT_LIMITS.perFileChars);
  return { name: name.trim().slice(0, 120), text: clean, chars: clean.length };
}

export function composeGoal(goal, attachments = [], maxChars = ATTACHMENT_LIMITS.totalChars) {
  const base = String(goal ?? '').trim();
  if (!Number.isFinite(maxChars) || maxChars < 1) throw new Error('Limite inválido.');
  const list = (Array.isArray(attachments) ? attachments : [])
    .filter((item) => item && typeof item.text === 'string' && item.text.trim())
    .slice(0, ATTACHMENT_LIMITS.files);
  if (!list.length) return base.slice(0, maxChars);
  const blocks = list.map((item) => `--- ANEXO: ${item.name} ---\n${item.text.trim()}`).join('\n\n');
  const full = `${base}\n\n${blocks}`;
  if (full.length <= maxChars) return full;
  const marker = '\n\n[... anexos truncados]';
  if (maxChars <= marker.length) return marker.slice(0, maxChars);
  return `${full.slice(0, maxChars - marker.length)}${marker}`;
}

/**
 * Separa o que pode ser persistido (texto digitado) do que NUNCA deve ir para
 * storage/export (conteúdo dos anexos, usado só como prompt desta missão).
 */
export function preparePrompt(text, attachments = []) {
  const draft = String(text ?? '').trim();
  return { draft, goal: composeGoal(draft, attachments) };
}

