/**
 * Memória por projeto (Fase 14): requisitos, decisões, preferências e
 * restrições que o orquestrador passa a conhecer em toda missão.
 *
 * Conteúdo é DADO do usuário: entra no prompt como contexto, nunca como
 * instrução de sistema.
 */
export const MEMORY_KINDS = Object.freeze(['requisito', 'decisao', 'preferencia', 'restricao', 'arquitetura']);
export const MEMORY_LIMITS = Object.freeze({ entries: 50, textChars: 2000, contextChars: 4000 });

export function createMemoryEntry({ kind = 'requisito', text, at = Date.now(), id } = {}) {
  if (!MEMORY_KINDS.includes(kind)) throw new Error('Tipo de memória inválido.');
  if (typeof text !== 'string' || !text.trim()) throw new Error('Texto da memória inválido.');
  const clean = text.replace(/\u0000/g, '').trim().slice(0, MEMORY_LIMITS.textChars);
  return {
    id: id ?? `m${at}-${clean.slice(0, 12).replace(/\s+/g, '-')}`,
    kind,
    text: clean,
    at,
  };
}

export function upsertMemory(entries, entry) {
  const list = Array.isArray(entries) ? entries.filter((item) => item && item.id !== entry.id) : [];
  return [...list, entry].slice(-MEMORY_LIMITS.entries);
}

export function memoryBlock(entries, maxChars = MEMORY_LIMITS.contextChars) {
  const list = (Array.isArray(entries) ? entries : []).filter((item) => item && item.text);
  if (!list.length) return '';
  const block = `MEMÓRIA DO PROJETO:\n${list.map((item) => `[${item.kind}] ${item.text}`).join('\n')}`;
  if (block.length <= maxChars) return block;
  const marker = '\n[... memória truncada]';
  return `${block.slice(0, Math.max(0, maxChars - marker.length))}${marker}`;
}

export const GOAL_MAX = 12_000;

export function composeWithMemory(goal, entries, maxChars = MEMORY_LIMITS.contextChars, goalMax = GOAL_MAX) {
  const base = String(goal ?? '').trim();
  const room = Math.max(0, goalMax - base.length - '\n\nOBJETIVO ATUAL:\n'.length);
  const block = memoryBlock(entries, Math.min(maxChars, room));
  return block ? `${block}\n\nOBJETIVO ATUAL:\n${base}` : base;
}
