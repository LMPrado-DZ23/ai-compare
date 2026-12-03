/**
 * Batalha cega sobre o histórico: escolhe execuções com pelo menos duas
 * respostas úteis e guarda o ranking Elo entre sessões.
 *
 * Puro (sem chrome.*): a página injeta leitura/escrita do storage.
 */
import { createLadder, ELO_BASE } from '../plus/core/elo.js';
import { isUsefulAnswer } from './extract.js';

export const LADDER_KEY = 'eloLadder';
export const LADDER_VERSION = 1;

/** Respostas da execução que valem para batalha (capturadas e úteis). */
export function usableAnswers(run) {
  return (Array.isArray(run?.panels) ? run.panels : []).filter(
    (panel) => panel?.providerId && panel.status === 'done' && isUsefulAnswer(panel.text)
  );
}

/** Execuções com 2+ respostas úteis, mais recentes primeiro. */
export function battleCandidates(runs) {
  return (Array.isArray(runs) ? runs : [])
    .filter((run) => usableAnswers(run).length >= 2)
    .sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
}

/** Reconstrói o ranking salvo; dado inválido é ignorado, nunca inventa partida. */
export function restoreLadder(saved) {
  const ladder = createLadder(ELO_BASE);
  const players = saved?.version === LADDER_VERSION && Array.isArray(saved.players) ? saved.players : [];
  for (const item of players) {
    if (!item || typeof item.id !== 'string' || !item.id) continue;
    const rating = Number.isFinite(item.rating) ? item.rating : ELO_BASE;
    ladder.register(item.id, rating);
    const stored = ladder.get(item.id);
    for (const key of ['wins', 'losses', 'draws', 'games']) {
      const value = Number(item[key]);
      stored[key] = Number.isInteger(value) && value >= 0 ? value : 0;
    }
  }
  return ladder;
}

export function serializeLadder(ladder) {
  return { version: LADDER_VERSION, players: ladder.table() };
}
