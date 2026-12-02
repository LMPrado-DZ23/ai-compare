/**
 * Zero Cost Lock (Fase 5.4): reserva de orçamento antes de qualquer chamada.
 *
 * - Modelo só roda se for FREE_VERIFIED com fonte e data dentro da validade;
 * - PAID exige autorização explícita e teto por missão;
 * - UNKNOWN ou classificação vencida ficam bloqueados;
 * - reservas concorrentes não ultrapassam o orçamento e o não usado é liberado.
 */

export const COST_CLASS = Object.freeze({
  FREE: 'free-verified',
  PAID: 'paid',
  UNKNOWN: 'unknown',
});

export const BUDGET_LIMITS = Object.freeze({
  validityDays: 30,
  maxUsd: 1000,
  dayLimitUsd: 1000,
});

function fail(message) {
  throw new Error(message);
}

function usd(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) fail('Valor em USD inválido.');
  return Math.round(value * 1e6) / 1e6;
}

/** Cria o orçamento de uma missão. */
export function createBudget(options = {}) {
  const now = options.now ?? Date.now();
  const limitUsd = usd(options.limitUsd ?? 0);
  const dayLimitUsd = usd(options.dayLimitUsd ?? limitUsd);
  if (limitUsd > BUDGET_LIMITS.maxUsd) fail('Limite acima do máximo permitido.');
  return {
    missionId: typeof options.missionId === 'string' ? options.missionId : 'mission',
    limitUsd,
    dayLimitUsd,
    allowPaid: options.allowPaid === true,
    maxPaidUsd: usd(options.maxPaidUsd ?? 0),
    models: {},
    reservations: [],
    spentUsd: usd(options.spentUsd ?? 0),
    daySpentUsd: usd(options.daySpentUsd ?? 0),
    createdAt: now,
    updatedAt: now,
  };
}

/** Registra (ou atualiza) a classificação de um modelo. */
export function registerModel(budget, model, now = Date.now()) {
  if (!model || typeof model.id !== 'string' || !model.id) fail('Modelo sem id.');
  const declared = [COST_CLASS.FREE, COST_CLASS.PAID, COST_CLASS.UNKNOWN].includes(model.class) ? model.class : COST_CLASS.UNKNOWN;
  const verifiedAt = typeof model.verifiedAt === 'number' ? model.verifiedAt : null;
  const validDays = Number.isInteger(model.validDays) ? model.validDays : BUDGET_LIMITS.validityDays;
  const expired = verifiedAt === null || now - verifiedAt > validDays * 86400000;
  const valid = declared === COST_CLASS.FREE && Boolean(model.source) && !expired;
  return {
    ...budget,
    models: {
      ...budget.models,
      [model.id]: {
        id: model.id,
        provider: typeof model.provider === 'string' ? model.provider : '',
        declared,
        source: typeof model.source === 'string' ? model.source.slice(0, 300) : '',
        verifiedAt,
        validDays,
        status: valid ? COST_CLASS.FREE : declared === COST_CLASS.PAID ? COST_CLASS.PAID : COST_CLASS.UNKNOWN,
        reason: valid
          ? null
          : declared === COST_CLASS.UNKNOWN
            ? 'modelo UNKNOWN'
            : declared === COST_CLASS.PAID
              ? 'modelo pago'
              : expired
                ? 'classificação vencida'
                : 'sem fonte verificada',
      },
    },
    updatedAt: now,
  };
}

function reservedUsd(budget) {
  return budget.reservations.filter((item) => item.status === 'reserved').reduce((sum, item) => sum + item.usd, 0);
}

/** Verifica se o modelo pode rodar agora (sem reservar). */
export function canRun(budget, modelId) {
  const model = budget.models[modelId];
  if (!model) return { allowed: false, reason: 'modelo UNKNOWN' };
  if (model.status === COST_CLASS.UNKNOWN) return { allowed: false, reason: model.reason ?? 'UNKNOWN' };
  if (model.status === COST_CLASS.PAID && !budget.allowPaid) return { allowed: false, reason: 'modelo pago sem autorização' };
  return { allowed: true, reason: null };
}

/** Reserva orçamento para uma chamada; falha fechado. */
export function reserve(budget, request) {
  const modelId = request?.modelId;
  const amount = usd(request?.usd ?? 0);
  const now = request?.now ?? Date.now();
  const gate = canRun(budget, modelId);
  if (!gate.allowed) fail(gate.reason);

  const model = budget.models[modelId];
  if (model.status === COST_CLASS.PAID) {
    if (amount > budget.maxPaidUsd) fail('Valor acima do teto pago autorizado.');
    const paidSpent = budget.reservations
      .filter((item) => item.status !== 'released' && item.class === COST_CLASS.PAID)
      .reduce((sum, item) => sum + item.usd, 0);
    if (paidSpent + amount > budget.maxPaidUsd) fail('Teto pago da missão atingido.');
  }

  if (budget.spentUsd + reservedUsd(budget) + amount > budget.limitUsd) fail('Orçamento da missão insuficiente.');
  if (budget.daySpentUsd + amount > budget.dayLimitUsd) fail('Limite diário atingido.');

  const reservation = {
    id: `res-${budget.reservations.length + 1}-${now}`,
    modelId,
    class: model.status,
    usd: amount,
    status: 'reserved',
    createdAt: now,
  };
  return {
    budget: { ...budget, reservations: [...budget.reservations, reservation], updatedAt: now },
    reservation,
  };
}

/** Fecha a reserva com o consumo real (ou zero). */
export function commit(budget, reservationId, actualUsd, now = Date.now()) {
  const actual = usd(actualUsd ?? 0);
  let found = false;
  const reservations = budget.reservations.map((item) => {
    if (item.id !== reservationId || item.status !== 'reserved') return item;
    found = true;
    return { ...item, status: 'committed', actualUsd: actual, closedAt: now };
  });
  if (!found) fail('Reserva inexistente ou já fechada.');
  return {
    ...budget,
    reservations,
    spentUsd: usd(budget.spentUsd + actual),
    daySpentUsd: usd(budget.daySpentUsd + actual),
    updatedAt: now,
  };
}

/** Libera reserva não usada (retry cancelado, falha antes da chamada). */
export function release(budget, reservationId, now = Date.now()) {
  let found = false;
  const reservations = budget.reservations.map((item) => {
    if (item.id !== reservationId || item.status !== 'reserved') return item;
    found = true;
    return { ...item, status: 'released', closedAt: now };
  });
  if (!found) fail('Reserva inexistente ou já fechada.');
  return { ...budget, reservations, updatedAt: now };
}

export function snapshot(budget) {
  const reserved = reservedUsd(budget);
  return {
    missionId: budget.missionId,
    limitUsd: budget.limitUsd,
    spentUsd: budget.spentUsd,
    reservedUsd: reserved,
    availableUsd: Math.max(0, Math.round((budget.limitUsd - budget.spentUsd - reserved) * 1e6) / 1e6),
    daySpentUsd: budget.daySpentUsd,
    dayLimitUsd: budget.dayLimitUsd,
    allowPaid: budget.allowPaid,
    models: Object.keys(budget.models).length,
  };
}
