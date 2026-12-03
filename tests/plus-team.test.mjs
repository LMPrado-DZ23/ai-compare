import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTeam, suggestTeam, detectNeeds, DEPARTMENTS, normalizeMember, normalizeConfig, MODALITIES, createTemplate, upsertTemplate, duplicateTemplate } from '../src/plus/core/team.js';

const catalog = [
  { id: 'chatgpt', name: 'ChatGPT' },
  { id: 'claude', name: 'Claude' },
  { id: 'deepseek', name: 'DeepSeek' },
  { id: 'perplexity', name: 'Perplexity' },
  { id: 'gemini', name: 'Gemini' },
];

test('objetivo de seguranca sugere departamento e papel corretos, sem ciclo cego', () => {
  const needs = detectNeeds('CRM com autenticação, LGPD e permissões');
  assert.equal(needs[0].dept, 'Segurança');
  assert.equal(needs[0].role, 'Security Engineer');
  const team = suggestTeam('CRM com autenticação, LGPD e permissões', catalog);
  assert.equal(team[0].department, 'Segurança');
  assert.equal(team[0].role, 'Security Engineer');
  assert.equal(new Set(team.map((m) => m.id)).size, team.length);
});

test('sugestao e deterministica e respeita o tamanho', () => {
  const a = suggestTeam('frontend e backend', catalog, { size: 3 });
  const b = suggestTeam('frontend e backend', catalog, { size: 3 });
  assert.deepEqual(a, b);
  assert.equal(a.length, 3);
  assert.ok(a.every((m) => DEPARTMENTS.includes(m.department)));
});

test('normaliza participante e configuracao com limites', () => {
  const member = normalizeMember({ id: 'claude', modality: 'api-local', priority: 'alta', model: 'sonnet', fallback: 'chatgpt' });
  assert.equal(member.modality, 'api-local');
  assert.equal(member.priority, 'alta');
  assert.equal(member.model, 'sonnet');
  const invalid = normalizeMember({ id: 'x', modality: 'fax', priority: 'urgente' });
  assert.equal(invalid.modality, 'web');
  assert.equal(invalid.priority, 'normal');
  assert.ok(MODALITIES.includes(invalid.modality));
  const config = normalizeConfig({ mode: 'manual', members: [member, { ...member }, normalizeMember({ id: 'gpt' })] });
  assert.equal(config.mode, 'manual');
  assert.equal(config.members.length, 2);
  assert.throws(() => normalizeMember({}), /sem IA/);
});

test('equipes nomeadas: cria, substitui por nome, duplica e limita', () => {
  const members = [normalizeMember({ id: 'chatgpt' }), normalizeMember({ id: 'claude', modality: 'api-local' })];
  const template = createTemplate({ name: 'CRM', members }, { at: 1 });
  assert.equal(template.name, 'CRM');
  assert.equal(template.members[1].modality, 'api-local');
  assert.throws(() => createTemplate({ name: 'x', members }), /muito curto/);
  assert.throws(() => createTemplate({ name: 'x'.repeat(41), members }), /acima de 40/);
  assert.throws(() => createTemplate({ name: 'So um', members: [normalizeMember({ id: 'a' })] }), /2 participantes/);
  const replaced = upsertTemplate([template], createTemplate({ name: 'CRM', members }, { at: 2 }));
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0].at, 2);
  const copy = duplicateTemplate(template, { at: 3 });
  assert.equal(copy.name, 'CRM (cópia)');
  const long = createTemplate({ name: 'E'.repeat(40), members }, { at: 4 });
  const longCopy = duplicateTemplate(long, { at: 5 });
  assert.notEqual(longCopy.name, long.name);
  assert.ok(longCopy.name.length <= 40);
  assert.equal(upsertTemplate([long], longCopy).length, 2);
  let many = [];
  for (let index = 0; index < 25; index += 1) {
    many = upsertTemplate(many, createTemplate({ name: `eq${index}`, members }, { at: index }));
  }
  assert.equal(many.length, 20);
});

test('resolveTeam valida modo, quorum, duplicatas e teto', () => {
  const manual = [{ id: 'a', role: 'Tech Lead' }, { id: 'b', role: 'QA Engineer' }, { id: 'a', role: 'Tech Lead' }];
  assert.deepEqual(resolveTeam('manual', { manual }).map((m) => m.id), ['a', 'b']);
  assert.equal(resolveTeam('all', { all: catalog.slice(0, 4) }).length, 4);
  assert.throws(() => resolveTeam('x', {}), /Modo/);
  assert.throws(() => resolveTeam('manual', { manual: [{ id: 'a', role: 'Tech Lead' }] }), /2 participantes/);
  assert.throws(() => resolveTeam('all', { all: catalog }, { max: 3 }), /máximo 3/);
});
