/**
 * Seleção de equipe (Fase 16): modos, especialidades e validação.
 * A sugestão automática é baseada em necessidades detectadas no objetivo;
 * não distribui papéis em ciclo cego.
 */
export const TEAM_MODES = Object.freeze(['auto', 'manual', 'all']);
export const DEPARTMENTS = Object.freeze([
  'Arquitetura', 'Frontend', 'Backend', 'Dados', 'Segurança', 'DevOps',
  'QA', 'UI/UX', 'Produto', 'Pesquisa', 'Performance', 'Documentação',
]);

export const NEEDS = Object.freeze([
  { test: /seguran|lgpd|auth|permiss/i, dept: 'Segurança', role: 'Security Engineer' },
  { test: /arquitet|microsservi|escala/i, dept: 'Arquitetura', role: 'Tech Lead' },
  { test: /front|interface|ui\/ux|design/i, dept: 'UI/UX', role: 'Frontend Engineer' },
  { test: /back|api|banco|dados|sql/i, dept: 'Backend', role: 'Backend Engineer' },
  { test: /devops|infra|deploy|kubernetes/i, dept: 'DevOps', role: 'DevOps Engineer' },
  { test: /teste|qualidade|qa/i, dept: 'QA', role: 'QA Engineer' },
  { test: /pesquis|mercado|concorr/i, dept: 'Pesquisa', role: 'Tech Lead' },
  { test: /perform|latência|otimiz/i, dept: 'Performance', role: 'Tech Lead' },
]);

export function detectNeeds(goal) {
  const text = String(goal ?? '');
  const found = NEEDS.filter((need) => need.test.test(text)).map((need) => ({ dept: need.dept, role: need.role }));
  if (found.length) return found;
  return [
    { dept: 'Arquitetura', role: 'Tech Lead' },
    { dept: 'QA', role: 'QA Engineer' },
    { dept: 'Pesquisa', role: 'Tech Lead' },
  ];
}

/** Escolhe IAs distintas para as necessidades; determinístico pela ordem do catálogo. */
export function suggestTeam(goal, providers, { size = 4 } = {}) {
  const pool = (Array.isArray(providers) ? providers : []).filter((item) => item && item.id);
  if (!pool.length) return [];
  const needs = detectNeeds(goal);
  const chosen = [];
  for (const need of needs) {
    const pick = pool.find((item) => !chosen.some((c) => c.id === item.id));
    if (!pick) break;
    chosen.push({ id: pick.id, name: pick.name, role: need.role, department: need.dept });
  }
  while (chosen.length < Math.min(size, pool.length)) {
    const pick = pool.find((item) => !chosen.some((c) => c.id === item.id));
    if (!pick) break;
    chosen.push({ id: pick.id, name: pick.name, role: 'Tech Lead', department: DEPARTMENTS[chosen.length % DEPARTMENTS.length] });
  }
  return chosen.slice(0, size);
}

export const MODALITIES = Object.freeze(['web', 'api-local', 'api-cloud', 'local', 'manual']);
export const PRIORITIES = Object.freeze(['alta', 'normal', 'baixa']);

export function normalizeMember(member = {}) {
  const id = String(member.id ?? '').trim();
  if (!id) throw new Error('Participante sem IA.');
  return {
    id,
    role: String(member.role ?? 'Tech Lead'),
    department: DEPARTMENTS.includes(member.department) ? member.department : 'Arquitetura',
    modality: MODALITIES.includes(member.modality) ? member.modality : 'web',
    model: String(member.model ?? '').trim().slice(0, 80),
    fallback: String(member.fallback ?? '').trim().slice(0, 80),
    priority: PRIORITIES.includes(member.priority) ? member.priority : 'normal',
  };
}

export function normalizeConfig(config = {}, { max = 64 } = {}) {
  const mode = TEAM_MODES.includes(config.mode) ? config.mode : 'auto';
  const seen = new Set();
  const members = (Array.isArray(config.members) ? config.members : [])
    .map((member) => normalizeMember(member))
    .filter((member) => {
      if (seen.has(member.id)) return false;
      seen.add(member.id);
      return true;
    })
    .slice(0, max);
  return { mode, members };
}

export function createTemplate({ name, mode = 'manual', members = [] } = {}, { at = Date.now() } = {}) {
  const raw = String(name ?? '').trim();
  if (raw.length > 40) throw new Error('Nome da equipe acima de 40 caracteres.');
  const label = raw;
  if (label.length < 2) throw new Error('Nome da equipe muito curto.');
  const config = normalizeConfig({ mode, members });
  if (config.members.length < 2) throw new Error('Equipe precisa de ao menos 2 participantes.');
  return { id: `t${at}-${label.toLowerCase().replace(/\s+/g, '-')}`, name: label, mode: config.mode, members: config.members, at };
}

export function upsertTemplate(templates, template) {
  const list = (Array.isArray(templates) ? templates : []).filter((item) => item && item.id !== template.id && item.name !== template.name);
  return [...list, template].slice(-20);
}

export function duplicateTemplate(template, { at = Date.now() } = {}) {
  const base = String(template?.name ?? '');
  const suffix = ' (cópia)';
  const name = base.length + suffix.length <= 40 ? `${base}${suffix}` : `${base.slice(0, 40 - suffix.length).trimEnd()}${suffix}`;
  return createTemplate({ name, mode: template.mode, members: template.members }, { at });
}

export function resolveTeam(mode, { auto = [], manual = [], all = [] } = {}, { max = 64 } = {}) {
  if (!TEAM_MODES.includes(mode)) throw new Error('Modo de equipe inválido.');
  const source = mode === 'manual' ? manual : mode === 'all' ? all : auto;
  const list = (Array.isArray(source) ? source : []).filter((item) => item && item.id);
  const unique = [];
  for (const item of list) {
    if (!unique.some((entry) => entry.id === item.id)) unique.push({ id: item.id, role: item.role ?? 'Tech Lead', department: item.department ?? 'Arquitetura' });
  }
  if (unique.length < 2) throw new Error('A equipe precisa de ao menos 2 participantes.');
  if (unique.length > max) throw new Error(`A equipe aceita no máximo ${max} participantes.`);
  return unique;
}
