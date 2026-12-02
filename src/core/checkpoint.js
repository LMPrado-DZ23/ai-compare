/**
 * Checkpoint de missão (Fase 7): durabilidade por passo e prevenção de duplicata.
 *
 * O debate inteiro + os passos da etapa atual são serializados no IndexedDB.
 * Um passo em `sent` sem resposta é um conflito: ao retomar, o usuário decide
 * capturar o que já existe, reenviar ou pular — nunca reenvia sozinho.
 */

export const CHECKPOINT_VERSION = 1;

export const STEP_STATE = Object.freeze({
  PENDING: 'pending',
  SENT: 'sent',
  ANSWERED: 'answered',
  SKIPPED: 'skipped',
});

function fail(message) {
  throw new Error(message);
}

function recordExists(debate, agentId) {
  return debate.records.some(
    (record) => record.round === debate.round && record.stage === debate.stage && record.agent === agentId,
  );
}

function agentsOf(debate) {
  return debate.stage === 'synthesis' ? [debate.synthesizerId] : debate.team.map((member) => member.id);
}

function requirementsOf(value) {
  return Array.isArray(value)
    ? value.filter((item) => typeof item === 'string' && item.trim()).slice(-10).map((item) => item.slice(0, 2000))
    : [];
}

/** Cria o checkpoint da etapa atual. */
export function createCheckpoint(debate, meta = {}) {
  if (!debate || typeof debate !== 'object') fail('Debate inválido.');
  if (typeof debate.id !== 'string' || !debate.id) fail('Debate sem id.');
  if (!Array.isArray(debate.team) || !debate.team.length) fail('Debate sem participantes.');
  const now = meta.now ?? Date.now();
  return {
    version: CHECKPOINT_VERSION,
    missionId: typeof meta.missionId === 'string' ? meta.missionId : debate.id,
    workspaceId: typeof meta.workspaceId === 'string' ? meta.workspaceId : null,
    savedAt: now,
    requirements: requirementsOf(meta.requirements),
    debate,
    steps: agentsOf(debate).map((agent) => ({
      round: debate.round,
      stage: debate.stage,
      agent,
      state: recordExists(debate, agent) ? STEP_STATE.ANSWERED : STEP_STATE.PENDING,
      captured: null,
    })),
  };
}

export function markStep(checkpoint, agentId, state, captured = null) {
  if (!Object.values(STEP_STATE).includes(state)) fail('Estado de passo inválido.');
  let found = false;
  const steps = checkpoint.steps.map((step) => {
    if (step.agent !== agentId) return step;
    found = true;
    return { ...step, state, captured: state === STEP_STATE.ANSWERED && typeof captured === 'string' ? captured : null };
  });
  if (!found) fail('Passo inexistente.');
  return { ...checkpoint, steps, savedAt: Date.now() };
}

export function pendingSteps(checkpoint) {
  return checkpoint.steps.filter((step) => step.state === STEP_STATE.PENDING);
}

/** Passos enviados sem resposta registrada: exigem decisão ao retomar. */
export function conflicts(checkpoint) {
  return checkpoint.steps.filter((step) => step.state === STEP_STATE.SENT);
}

/** Resolve um conflito sem reenviar por conta própria. */
export function resolveConflict(checkpoint, agentId, decision, captured = '') {
  if (decision === 'capture') {
    if (!captured.trim()) fail('Captura exige o texto da resposta.');
    return markStep(checkpoint, agentId, STEP_STATE.ANSWERED, captured.trim());
  }
  if (decision === 'resend') return markStep(checkpoint, agentId, STEP_STATE.PENDING);
  if (decision === 'skip') return markStep(checkpoint, agentId, STEP_STATE.SKIPPED);
  fail('Decisão inválida: capture, resend ou skip.');
}

/** Valida um checkpoint vindo do armazenamento (dado não confiável). */
export function parseCheckpoint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.version !== CHECKPOINT_VERSION) return null;
  const debate = raw.debate;
  if (!debate || typeof debate.id !== 'string' || !Array.isArray(debate.team) || !Array.isArray(debate.records)) return null;
  if (!Array.isArray(raw.steps)) return null;
  const steps = raw.steps.filter(
    (step) =>
      step &&
      typeof step.agent === 'string' &&
      Object.values(STEP_STATE).includes(step.state) &&
      typeof step.round === 'number' &&
      typeof step.stage === 'string',
  );
  if (!steps.length) return null;
  return {
    version: CHECKPOINT_VERSION,
    missionId: typeof raw.missionId === 'string' ? raw.missionId : debate.id,
    workspaceId: typeof raw.workspaceId === 'string' ? raw.workspaceId : null,
    savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : Date.now(),
    requirements: requirementsOf(raw.requirements),
    debate,
    steps: steps.map((step) => ({ ...step, captured: typeof step.captured === 'string' ? step.captured : null })),
  };
}

export function isResumable(checkpoint) {
  return Boolean(checkpoint) && checkpoint.debate?.status === 'RUNNING';
}
