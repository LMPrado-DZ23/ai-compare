/**
 * Orquestrador do debate: liga o motor puro (`debate.js`) a um transporte.
 *
 * O transporte é injetado (painéis Web na UI, mock nos testes). Aqui ficam o
 * laço de etapas, a validação antecipada de JSON com uma correção, o abort e os
 * eventos de progresso. O debate roda na página do app, nunca no service worker.
 */
import {
  createDebate,
  record,
  advance,
  promptFor,
  abort,
  parseCritique,
  parseRebuttal,
  parseVote,
  DEBATE_STATUS,
} from './debate.js';
import { conflicts } from './checkpoint.js';

function validate(stage, raw) {
  if (stage === 'critique') parseCritique(raw);
  else if (stage === 'rebuttal') parseRebuttal(raw);
  else if (stage === 'vote') parseVote(raw);
}

function stageAgents(debate) {
  return debate.stage === 'synthesis' ? [debate.synthesizerId] : debate.team.map((member) => member.id);
}

/**
 * Executa uma missão até CONSENSUS/PARTIAL/DEADLOCK/ABORTED.
 *
 * @param {{
 *   goal: string,
 *   team: {id: string, role: string, modality?: string}[],
 *   transport: (request: {agentId: string, prompt: string, stage: string, round: number, debate: object, correction: boolean}) => Promise<string>,
 *   mode?: string,
 *   maxRounds?: number,
 *   target?: number,
 *   synthesizerId?: string,
 *   onEvent?: (event: {type: string, [key: string]: unknown}) => void,
 *   signal?: {aborted: boolean},
 *   correctionRetries?: number,
 * }} options
 */
export async function runDebate(options) {
  const {
    goal,
    team,
    transport,
    mode = 'consensus',
    maxRounds = 5,
    target,
    synthesizerId,
    onEvent = () => {},
    signal,
    correctionRetries = 1,
    debate: initialDebate,
    checkpoint,
    now = Date.now,
  } = options ?? {};

  if (typeof transport !== 'function') throw new Error('Transporte obrigatório.');
  if (checkpoint && conflicts(checkpoint).length) {
    throw new Error(
      `Há ${conflicts(checkpoint).length} passo(s) enviados sem resposta. Decida capturar, reenviar ou pular antes de continuar.`,
    );
  }
  let debate = initialDebate ?? createDebate(goal, team, { mode, maxRounds, target, synthesizerId });
  if (debate.status !== DEBATE_STATUS.RUNNING) throw new Error('Missão não está ativa.');
  if (!initialDebate) onEvent({ type: 'start', debate });
  else onEvent({ type: 'resume', debate });

  while (debate.status === DEBATE_STATUS.RUNNING) {
    for (const agentId of stageAgents(debate)) {
      const already = debate.records.some(
        (item) => item.round === debate.round && item.stage === debate.stage && item.agent === agentId,
      );
      if (already) continue;
      if (signal?.aborted) {
        debate = abort(debate);
        onEvent({ type: 'aborted', debate });
        return debate;
      }
      const prompt = promptFor(debate, agentId);
      let correction = false;
      let raw;
      const startedAt = now();
      onEvent({ type: 'step-sent', agentId, stage: debate.stage, round: debate.round, debate });
      try {
        raw = await transport({ agentId, prompt, stage: debate.stage, round: debate.round, debate, correction });
      } catch (error) {
        onEvent({ type: 'transport-error', agentId, stage: debate.stage, message: String(error?.message ?? error) });
        debate = abort(debate);
        onEvent({ type: 'aborted', debate });
        return debate;
      }

      if (['critique', 'rebuttal', 'vote'].includes(debate.stage)) {
        for (let attempt = 0; ; attempt += 1) {
          try {
            validate(debate.stage, raw);
            break;
          } catch (error) {
            if (attempt >= correctionRetries) {
              onEvent({ type: 'invalid', agentId, stage: debate.stage, message: String(error?.message ?? error) });
              throw new Error(`${agentId}: resposta inválida em ${debate.stage} (${error.message})`);
            }
            correction = true;
            const retryPrompt = `${prompt}\n\nSua resposta anterior foi inválida (${error.message}). Responda NOVAMENTE apenas com o JSON exato, sem texto fora do JSON.`;
            raw = await transport({
              agentId,
              prompt: retryPrompt,
              stage: debate.stage,
              round: debate.round,
              debate,
              correction,
            });
          }
        }
      }

      debate = record(debate, agentId, raw, { source: 'web', elapsedMs: Math.max(0, now() - startedAt) });
      onEvent({ type: 'step-answered', agentId, stage: debate.stage, round: debate.round, debate });
      onEvent({ type: 'recorded', agentId, stage: debate.stage, round: debate.round });
    }

    debate = advance(debate);
    onEvent({
      type: 'stage',
      stage: debate.stage,
      status: debate.status,
      round: debate.round,
      agreement: debate.agreement,
    });
  }

  onEvent({ type: 'done', debate });
  return debate;
}
