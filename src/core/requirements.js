/**
 * Requisitos adicionados pelo usuário durante a missão (Fase 17).
 * Entram como contexto no próximo prompt; são DADO, nunca instrução de sistema.
 */
export const REQUIREMENT_LIMITS = Object.freeze({ max: 10, chars: 2000 });

export function addRequirement(list, text) {
  const clean = String(text ?? '').replace(/\u0000/g, '').trim().slice(0, REQUIREMENT_LIMITS.chars);
  if (clean.length < 3) throw new Error('Requisito muito curto.');
  const current = Array.isArray(list) ? list.filter((item) => item !== clean) : [];
  return [...current, clean].slice(-REQUIREMENT_LIMITS.max);
}

export function requirementsBlock(list) {
  const items = (Array.isArray(list) ? list : []).filter(Boolean);
  if (!items.length) return '';
  return `REQUISITOS ADICIONADOS PELO USUÁRIO:\n${items.map((item) => `- ${item}`).join('\n')}`;
}

export function applyRequirements(prompt, list) {
  const block = requirementsBlock(list);
  const base = String(prompt ?? '');
  return block ? `${block}\n\n${base}` : base;
}
