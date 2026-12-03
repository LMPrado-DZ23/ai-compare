import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHECKPOINT_VERSION,
  STEP_STATE,
  createCheckpoint,
  markStep,
  pendingSteps,
  conflicts,
  resolveConflict,
  parseCheckpoint,
  isResumable,
} from '../src/plus/core/checkpoint.js';
import { createDebate, record } from '../src/plus/core/debate.js';

const TEAM = [
  { id: 'a', role: 'Tech Lead' },
  { id: 'b', role: 'Security Engineer' },
  { id: 'c', role: 'QA Engineer' },
];
const NOW = 1_800_000_000_000;

function fresh() {
  let debate = createDebate('Objetivo', TEAM, { idFactory: () => 'm1', now: NOW });
  debate = record(debate, 'a', 'proposta a', { now: NOW });
  return debate;
}

test('checkpoint nasce com passos pendentes e um respondido', () => {
  const checkpoint = createCheckpoint(fresh(), { workspaceId: 'ws1', now: NOW });
  assert.equal(checkpoint.version, CHECKPOINT_VERSION);
  assert.equal(checkpoint.workspaceId, 'ws1');
  assert.equal(pendingSteps(checkpoint).length, 2);
  assert.equal(checkpoint.steps.find((step) => step.agent === 'a').state, STEP_STATE.ANSWERED);
  assert.equal(isResumable(checkpoint), true);
});

test('markStep transita pending → sent → answered', () => {
  let checkpoint = createCheckpoint(fresh(), { now: NOW });
  checkpoint = markStep(checkpoint, 'b', STEP_STATE.SENT);
  assert.equal(conflicts(checkpoint).length, 1);
  checkpoint = markStep(checkpoint, 'b', STEP_STATE.ANSWERED, 'resposta capturada');
  assert.equal(conflicts(checkpoint).length, 0);
  assert.equal(checkpoint.steps.find((step) => step.agent === 'b').captured, 'resposta capturada');
});

test('conflito aceita captura, reenvio ou pulo — nunca decide sozinho', () => {
  let checkpoint = createCheckpoint(fresh(), { now: NOW });
  checkpoint = markStep(checkpoint, 'b', STEP_STATE.SENT);
  assert.throws(() => resolveConflict(checkpoint, 'b', 'capture', ''), /exige/);
  const captured = resolveConflict(checkpoint, 'b', 'capture', 'texto existente');
  assert.equal(captured.steps.find((step) => step.agent === 'b').state, STEP_STATE.ANSWERED);
  const resent = resolveConflict(checkpoint, 'b', 'resend');
  assert.equal(resent.steps.find((step) => step.agent === 'b').state, STEP_STATE.PENDING);
  const skipped = resolveConflict(checkpoint, 'b', 'skip');
  assert.equal(skipped.steps.find((step) => step.agent === 'b').state, STEP_STATE.SKIPPED);
  assert.throws(() => resolveConflict(checkpoint, 'b', 'talvez'), /inválida/);
});

test('round-trip de serialização preserva o debate', () => {
  const checkpoint = createCheckpoint(fresh(), { workspaceId: 'ws1', now: NOW });
  const parsed = parseCheckpoint(JSON.parse(JSON.stringify(checkpoint)));
  assert.equal(parsed.debate.id, 'm1');
  assert.equal(parsed.workspaceId, 'ws1');
  assert.equal(parsed.steps.length, 3);
});

test('parseCheckpoint rejeita lixo e checkpoint de versão antiga', () => {
  assert.equal(parseCheckpoint(null), null);
  assert.equal(parseCheckpoint({ version: 99, debate: {}, steps: [] }), null);
  assert.equal(parseCheckpoint({ version: CHECKPOINT_VERSION, debate: null, steps: [] }), null);
  assert.equal(
    parseCheckpoint({ version: CHECKPOINT_VERSION, debate: { id: 'x', team: [], records: [] }, steps: [{}] }),
    null,
  );
});

test('checkpoint preserva requisitos adicionais no round-trip', () => {
  const checkpoint = createCheckpoint(fresh(), { workspaceId: 'ws1', now: NOW, requirements: ['usar Postgres', 'sem fonte paga'] });
  const parsed = parseCheckpoint(JSON.parse(JSON.stringify(checkpoint)));
  assert.deepEqual(parsed.requirements, ['usar Postgres', 'sem fonte paga']);
  const noisy = createCheckpoint(fresh(), { requirements: ['ok', 42, '', 'x'.repeat(3000)] });
  assert.deepEqual(noisy.requirements, ['ok', 'x'.repeat(2000)]);
});

test('missão encerrada não é resumível', () => {
  const debate = { ...fresh(), status: 'CONSENSUS' };
  const checkpoint = createCheckpoint(debate, { now: NOW });
  assert.equal(isResumable(checkpoint), false);
});
