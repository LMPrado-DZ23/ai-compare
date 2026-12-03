/**
 * Ranking local estilo Arena (Fase 11): Elo/Bradley-Terry por votos cegos.
 *
 * - `expectedScore` usa a escala Elo clássica (400 pontos = 10x de chance).
 * - `updateRatings` aceita 'a', 'b' ou 'draw' e devolve novos ratings + delta.
 * - `createLadder` guarda partidas, vitórias/derrotas e ordena por rating.
 * Nada aqui sai do navegador; é a base do "Battle" local.
 */

export const ELO_K = 32;
export const ELO_BASE = 1000;

export function expectedScore(ratingA, ratingB) {
  if (!Number.isFinite(ratingA) || !Number.isFinite(ratingB)) throw new Error('Rating inválido.');
  return 1 / (1 + 10 ** ((ratingB - ratingA) / 400));
}

export function updateRatings(ratingA, ratingB, outcome, k = ELO_K) {
  if (!['a', 'b', 'draw'].includes(outcome)) throw new Error('Resultado inválido.');
  if (!Number.isFinite(k) || k <= 0) throw new Error('K inválido.');
  const expectedA = expectedScore(ratingA, ratingB);
  const scoreA = outcome === 'a' ? 1 : outcome === 'draw' ? 0.5 : 0;
  const delta = Math.round(k * (scoreA - expectedA));
  return {
    a: ratingA + delta,
    b: ratingB - delta,
    delta,
    expectedA: Number(expectedA.toFixed(4)),
  };
}

export function createLadder(initial = ELO_BASE) {
  /** @type {Map<string, {id: string, rating: number, wins: number, losses: number, draws: number, games: number}>} */
  const players = new Map();

  const ensure = (id) => {
    if (!players.has(id)) players.set(id, { id, rating: initial, wins: 0, losses: 0, draws: 0, games: 0 });
    return players.get(id);
  };

  return {
    register(id, rating = initial) {
      players.set(id, { id, rating, wins: 0, losses: 0, draws: 0, games: 0 });
      return this.get(id);
    },
    get(id) {
      return players.get(id) ?? null;
    },
    /** Registra uma partida e devolve os dois jogadores atualizados. */
    vote(idA, idB, outcome, k = ELO_K) {
      if (idA === idB) throw new Error('Participantes iguais.');
      if (!['a', 'b', 'draw'].includes(outcome)) throw new Error('Resultado inválido.');
      if (!Number.isFinite(k) || k <= 0) throw new Error('K inválido.');
      const a = ensure(idA);
      const b = ensure(idB);
      const before = { a: a.rating, b: b.rating };
      const next = updateRatings(a.rating, b.rating, outcome, k);
      a.rating = next.a;
      b.rating = next.b;
      a.games += 1;
      b.games += 1;
      if (outcome === 'a') {
        a.wins += 1;
        b.losses += 1;
      } else if (outcome === 'b') {
        b.wins += 1;
        a.losses += 1;
      } else {
        a.draws += 1;
        b.draws += 1;
      }
      return { a: { ...a }, b: { ...b }, before, delta: next.delta };
    },
    table() {
      return [...players.values()].map((p) => ({ ...p })).sort((x, y) => y.rating - x.rating);
    },
  };
}
