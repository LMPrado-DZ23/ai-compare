import test from 'node:test';
import assert from 'node:assert/strict';
import { runDebate } from '../src/plus/core/orchestrator.js';
import { DEBATE_STATUS } from '../src/plus/core/debate.js';

const TEAM = [{ id: 'alpha', role: 'Tech Lead' }, { id: 'beta', role: 'Security Engineer' }, { id: 'gamma', role: 'QA Engineer' }];

function makeTransport(prompts) {
  return async ({ agentId, stage, prompt, debate }) => {
    prompts.push({ agentId, stage, prompt });
    const labels = debate.labels;
    const others = Object.entries(labels).filter(([id]) => id !== agentId).map(([, label]) => label);
    if (stage === 'proposal') {
      if (agentId === 'alpha') return 'PROPOSTA-FILA: usar fila';
      if (agentId === 'beta') return 'PROPOSTA-CACHE: usar cache';
      return 'PROPOSTA-BANCO: usar banco';
    }
    if (stage === 'critique') {
      const objections = [];
      if (agentId === 'beta') objections.push({ id: 'o1', target: labels.alpha, claim: 'FALHA-FILA', evidence: 'teste de carga', severity: 'minor', type: 'fato' });
      if (agentId === 'gamma') objections.push({ id: 'o2', target: labels.beta, claim: 'CUSTO-CACHE', evidence: 'orçamento', severity: 'minor', type: 'fato' });
      return JSON.stringify({
        scores: Object.fromEntries(others.map((label) => [label, { precisao: 80, completude: 70, viabilidade: 75, coerencia: 80, seguranca: 75, originalidade: 60, clareza: 85 }])),
        objections,
      });
    }
    if (stage === 'rebuttal') {
      const mine = (debate.objections ?? []).filter((item) => item.status === 'open' && item.target === labels[agentId]);
      return JSON.stringify({ responses: mine.map((item) => ({ objection: item.id, verdict: 'concede', argument: 'aceito', evidence: 'dados' })) });
    }
    if (stage === 'synthesis') return 'SÍNTESE: fila + cache com rollback';
    if (stage === 'vote') return JSON.stringify({ approve: true, blocking: [], reason: 'objeções concedidas' });
    throw new Error(`etapa inesperada: ${stage}`);
  };
}

test('resposta de A entra no prompt de B, anonimizada, e réplica volta só ao autor', async () => {
  const prompts = [];
  const debate = await runDebate({ goal: 'Arquitetura de checkout', team: TEAM, transport: makeTransport(prompts) });
  assert.equal(debate.status, DEBATE_STATUS.CONSENSUS);

  const critiqueBeta = prompts.find((p) => p.stage === 'critique' && p.agentId === 'beta');
  assert.ok(critiqueBeta.prompt.includes('PROPOSTA-FILA'), 'B precisa ver a proposta de A');
  assert.ok(/P\d+/.test(critiqueBeta.prompt), 'propostas anonimizadas');
  assert.ok(!/alpha/.test(critiqueBeta.prompt), 'nome do autor A não pode vazar para B');

  const critiqueAlpha = prompts.find((p) => p.stage === 'critique' && p.agentId === 'alpha');
  assert.ok(!critiqueAlpha.prompt.includes('PROPOSTA-FILA'), 'A não critica a própria proposta');
  assert.ok(critiqueAlpha.prompt.includes('PROPOSTA-CACHE'));

  const rebuttalAlpha = prompts.find((p) => p.stage === 'rebuttal' && p.agentId === 'alpha');
  assert.ok(rebuttalAlpha.prompt.includes('FALHA-FILA'), 'A recebe a objeção contra ela');
  assert.ok(!rebuttalAlpha.prompt.includes('CUSTO-CACHE'), 'A não recebe objeção contra B');

  const rebuttalBeta = prompts.find((p) => p.stage === 'rebuttal' && p.agentId === 'beta');
  assert.ok(rebuttalBeta.prompt.includes('CUSTO-CACHE'));
  assert.ok(!rebuttalBeta.prompt.includes('FALHA-FILA'));

  const synthesis = prompts.find((p) => p.stage === 'synthesis');
  assert.ok(synthesis, 'síntese precisa acontecer');
  const voteAgents = prompts.filter((p) => p.stage === 'vote').map((p) => p.agentId);
  assert.ok(voteAgents.length >= 2, 'voto com pelo menos 2 participantes');
});
