/**
 * Batalha cega local (Fase 11): sorteia dois participantes, esconde quem é
 * quem atrás de A/B e converte o voto no ladder Elo.
 *
 * O mapeamento A/B fica em `reveal` e só deve ser mostrado depois do voto.
 */
import { createLadder, ELO_K } from './elo.js';

export const BATTLE_CHOICES = ['a', 'b', 'draw'];

export function startBattle(participants, { random = Math.random } = {}) {
  if (!Array.isArray(participants) || participants.length < 2) {
    throw new Error('Batalha precisa de ao menos 2 participantes.');
  }
  const ids = [...new Set(participants.map((p) => (typeof p === 'string' ? p : p?.id)))];
  if (ids.length < 2) throw new Error('Participantes precisam ser distintos.');
  const first = Math.floor(random() * ids.length);
  let second = Math.floor(random() * (ids.length - 1));
  if (second >= first) second += 1;
  const swapped = random() < 0.5;
  const a = swapped ? ids[second] : ids[first];
  const b = swapped ? ids[first] : ids[second];
  return {
    left: a,
    right: b,
    reveal: { left: a, right: b },
    vote(choice, ladder, k = ELO_K) {
      const normalized = String(choice).toLowerCase();
      if (!BATTLE_CHOICES.includes(normalized)) throw new Error('Voto inválido.');
      if (!ladder || typeof ladder.vote !== 'function') throw new Error('Ladder inválido.');
      const outcome = normalized === 'draw' ? 'draw' : normalized;
      return { ...ladder.vote(a, b, outcome, k), choice: normalized, left: a, right: b };
    },
  };
}

/** Cria um ladder já registrado para os participantes informados. */
export function createBattleLadder(participants, initial) {
  const ladder = createLadder(initial);
  for (const participant of participants) ladder.register(typeof participant === 'string' ? participant : participant.id);
  return ladder;
}
