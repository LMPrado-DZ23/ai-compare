import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMasterPrompt, MASTER_LIMITS } from '../src/plus/core/handoff.js';

test('Prompt Master contem objetivo, sintese, status e objecoes', () => {
  const text = buildMasterPrompt({
    goal: 'CRM para barbearias',
    synthesis: 'Arquitetura modular com agenda e pagamentos.',
    status: 'CONSENSUS',
    agreement: 100,
    openObjections: ['faltou LGPD'],
    decisions: ['Postgres', 'sem fonte paga'],
  });
  assert.match(text, /# DZ23 — PROMPT MASTER/);
  assert.match(text, /CRM para barbearias/);
  assert.match(text, /CONSENSUS · aprovação 100%/);
  assert.match(text, /- faltou LGPD/);
  assert.match(text, /- Postgres/);
  assert.match(text, /não invente requisitos/);
});

test('Prompt Master valida campos e respeita o teto', () => {
  assert.throws(() => buildMasterPrompt({ synthesis: 'x' }), /sem objetivo/);
  assert.throws(() => buildMasterPrompt({ goal: 'x' }), /sem síntese/);
  const text = buildMasterPrompt({ goal: 'g', synthesis: 's'.repeat(MASTER_LIMITS.chars * 2) });
  assert.ok(text.length <= MASTER_LIMITS.chars);
  assert.match(text, /truncado/);
  assert.match(text, /## Instruções para o agente executor/, 'instruções não podem ser truncadas');
  assert.match(text, /Entregue evidência de teste/);
});
