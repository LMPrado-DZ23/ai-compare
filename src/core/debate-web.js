/**
 * Cola entre o motor de debate (src/plus/core) e os painéis web do comparador.
 *
 * Puro e testável em Node: o envio real (RUN_ALL para um painel) e a espera pela
 * captura (JOB_UPDATE) são injetados por quem usa. Aqui ficam a extração do JSON
 * que as IAs web embrulham em blocos de código, o timeout, o reaproveitamento das
 * respostas já capturadas e a exportação em Markdown.
 */
import { createDebate, record, DEBATE_LIMITS, DEBATE_MODES, DEBATE_STAGES, MODE_RULES } from '../plus/core/debate.js';
import { ROLES } from '../plus/core/consensus.js';
import { getProvider } from './catalog.js';
import { profileIdFromParticipant } from './api-profiles.js';

export const MODE_LABELS = Object.freeze({
  consensus: 'Consenso',
  best: 'Melhor resposta',
  fusion: 'Fusão',
  debate: 'Debate adversarial',
  devil: 'Advogado do diabo',
  audit: 'Auditoria técnica',
  brainstorm: 'Brainstorm',
  experts: 'Especialistas',
  competition: 'Competição',
  super: 'Super Consenso (100%)'
});

export const STATUS_LABELS = Object.freeze({
  RUNNING: 'Em andamento',
  CONSENSUS: 'Consenso',
  PARTIAL: 'Consenso parcial',
  DEADLOCK: 'Impasse',
  BUDGET_EXCEEDED: 'Orçamento esgotado',
  ABORTED: 'Interrompido',
  COMPLETED: 'Concluído (sem votação)'
});

export const STAGE_LABELS = Object.freeze({
  proposal: 'Propostas',
  critique: 'Crítica cega',
  rebuttal: 'Réplica',
  synthesis: 'Síntese',
  vote: 'Votação'
});

export const WEB_DEBATE_TIMEOUT_MS = 240_000;

/** Papéis sugeridos por posição (o usuário troca na tela). */
const DEFAULT_ROLE_ORDER = [
  'Orquestrador',
  'Arquiteto de Software',
  'Code Reviewer',
  'Security Engineer',
  'Produto & Requisitos',
  'QA Engineer',
  'Dados & Analytics',
  'Tech Lead'
];

export function modeOptions() {
  return DEBATE_MODES.map((id) => ({ id, label: MODE_LABELS[id] || id, votes: Boolean(MODE_RULES[id]?.vote) }));
}

export function roleOptions() {
  return [...ROLES];
}

export function defaultRoles(providerIds) {
  return providerIds.map((id, index) => ({ id, role: DEFAULT_ROLE_ORDER[index % DEFAULT_ROLE_ORDER.length] }));
}

/** Todos os objetos JSON de topo do texto (blocos cercados e chaves balanceadas). */
function jsonCandidates(raw) {
  const found = [];
  for (const match of raw.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) found.push(match[1].trim());
  let depth = 0;
  let begin = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"' && depth > 0) inString = true;
    else if (ch === '{') {
      if (depth === 0) begin = i;
      depth += 1;
    } else if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0) found.push(raw.slice(begin, i + 1).trim());
    }
  }
  return found;
}

/**
 * O exemplo de formato do prompt é JSON válido. Se a IA o repetir, ele não pode
 * virar voto nem crítica. Eco = os campos-chave do modelo ainda com o valor de
 * exemplo; um "..." isolado em campo secundário (ex.: evidence) não é eco.
 */
export function isTemplateEcho(json) {
  if (/"concede\|defend|"blocking\|major|"fato\|l|<id exato/.test(json)) return true;
  let value;
  try {
    value = JSON.parse(json);
  } catch {
    return false;
  }
  if (!value || typeof value !== 'object') return false;
  // "...", "…", "....", "……", ". . ." — só pontos/reticências e espaços.
  const placeholder = (text) => /^[.…\s]+$/.test(String(text ?? '')) && /[.…]/.test(String(text ?? ''));
  if ('approve' in value && placeholder(value.reason)) return true;
  if (Array.isArray(value.objections) && value.objections.some((item) => placeholder(item?.claim))) return true;
  if (Array.isArray(value.responses) && value.responses.some((item) => placeholder(item?.argument))) return true;
  return false;
}

/** Texto que o motor sempre recusa: leva ao pedido de correção, nunca a voto. */
export const TEMPLATE_ECHO_MARKER = 'RESPOSTA_INVALIDA: a IA repetiu o modelo de formato do prompt em vez de responder.';

/**
 * As IAs web devolvem o JSON dentro de bloco de código, com rótulo ("json",
 * "Copiar código") em volta. Devolve o objeto JSON da resposta, ignorando eco
 * do modelo do prompt. Com mais de um objeto diferente, não escolhe por conta
 * própria: devolve o texto para o motor recusar e pedir correção.
 */
export function extractJsonBlock(text) {
  const raw = String(text || '');
  const valid = [];
  let echoes = 0;
  for (const candidate of jsonCandidates(raw)) {
    try {
      const normalized = JSON.stringify(JSON.parse(candidate));
      if (isTemplateEcho(normalized)) echoes += 1;
      else if (!valid.includes(normalized)) valid.push(normalized);
    } catch {
      /* não é JSON */
    }
  }
  if (valid.length === 1) return valid[0];
  // Só eco (inclusive JSON puro vindo da API/Ollama): nunca devolver o eco ao motor.
  if (!valid.length && echoes) return TEMPLATE_ECHO_MARKER;
  return raw;
}

/** Ajusta o texto capturado ao que o motor aceita. */
export function normalizeAnswer(stage, text) {
  // Modelos de raciocínio (deepseek-r1, qwen3) prefixam o pensamento: não é resposta.
  const visible = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  const value = ['critique', 'rebuttal', 'vote'].includes(stage) ? extractJsonBlock(visible) : visible;
  return value.trim().slice(0, DEBATE_LIMITS.answer);
}

/**
 * Transporte para `runDebate`: manda o prompt ao painel do participante e espera
 * a captura. `send(providerId, prompt)` devolve o id do job; `waitFor(jobId,
 * providerId, timeoutMs)` resolve com o texto capturado ou rejeita.
 */
export function createWebTransport({ send, waitFor, timeoutMs = WEB_DEBATE_TIMEOUT_MS, onSend = () => {} }) {
  if (typeof send !== 'function' || typeof waitFor !== 'function') throw new Error('send e waitFor são obrigatórios.');
  return async function transport(request) {
    onSend(request);
    const jobId = await send(request.agentId, request.prompt);
    const text = await waitFor(jobId, request.agentId, timeoutMs);
    const answer = normalizeAnswer(request.stage, text);
    if (!answer) throw new Error(`${request.agentId}: resposta vazia`);
    return answer;
  };
}

/**
 * Espera do resultado de cada job de painel. O resultado final pode chegar
 * ANTES de a espera ser registrada (o JOB_UPDATE corre com a resposta do
 * RUN_ALL): ele fica guardado e é entregue na hora em que a espera nasce.
 */
export function createJobWaiters({ setTimer = setTimeout, clearTimer = clearTimeout, maxEarly = 50 } = {}) {
  const waiters = new Map();
  const early = new Map();
  const settle = (entry, message) => {
    if (message.state === 'done' && String(message.text || '').trim()) entry.resolve(message.text);
    else entry.reject(new Error(`${entry.label}: ${message.error || 'captura vazia'}`));
  };
  return {
    wait(jobId, label, timeoutMs) {
      return new Promise((resolve, reject) => {
        const entry = { label, resolve, reject, timer: null };
        if (early.has(jobId)) {
          const message = early.get(jobId);
          early.delete(jobId);
          settle(entry, message);
          return;
        }
        entry.timer = setTimer(() => {
          waiters.delete(jobId);
          reject(new Error(`${label}: sem resposta em ${Math.round(timeoutMs / 1000)} s`));
        }, timeoutMs);
        waiters.set(jobId, entry);
      });
    },
    /** Devolve true quando a mensagem é de um job do debate. */
    update(message, { acceptUnknown = false } = {}) {
      const final = message.state === 'done' || message.state === 'error';
      const entry = waiters.get(message.jobId);
      if (!entry) {
        if (!acceptUnknown || !final) return false;
        early.set(message.jobId, message);
        if (early.size > maxEarly) early.delete(early.keys().next().value);
        return true;
      }
      if (final) {
        clearTimer(entry.timer);
        waiters.delete(message.jobId);
        settle(entry, message);
      }
      return true;
    },
    cancelAll(reason = 'interrompido por você') {
      for (const [jobId, entry] of waiters) {
        clearTimer(entry.timer);
        entry.reject(new Error(reason));
        waiters.delete(jobId);
      }
      early.clear();
    },
    get pending() {
      return waiters.size;
    }
  };
}

/* ------------------------------------------------ retomada de debate */

export const DEBATE_CHECKPOINT_KEY = 'debateCheckpoint';
export const DEBATE_CHECKPOINT_VERSION = 4;

/**
 * Ponto de retomada: o estado do debate depois de cada resposta registrada,
 * com o necessário para refazer os transportes (nomes e modelo do Ollama).
 * Nunca guarda chave de API.
 */
export function debateCheckpoint(debate, { names = {}, ollamaModel = '', backends = {} } = {}) {
  return { version: DEBATE_CHECKPOINT_VERSION, savedAt: Date.now(), debate, names, ollamaModel: String(ollamaModel || ''), backends };
}

const isInt = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

/** Só participantes que a extensão sabe acionar: plataforma do catálogo, perfil de API ou extra. */
function knownParticipant(id) {
  if (typeof id !== 'string' || !id) return false;
  if (Object.values(EXTRA_PARTICIPANTS).includes(id)) return true;
  // Perfil de API: mesmo formato que sanitizeApiProfiles aceita para o id do perfil.
  if (/^[a-z0-9-]{1,40}$/i.test(profileIdFromParticipant(id))) return true;
  return Boolean(getProvider(id));
}

/** Mesmo contrato de createDebate/record: estado fora dele não é retomado. */
function validDebateShape(debate) {
  if (!DEBATE_MODES.includes(debate.mode) || !DEBATE_STAGES.includes(debate.stage)) return false;
  if (!isInt(debate.maxRounds, DEBATE_LIMITS.roundsMin, DEBATE_LIMITS.roundsMax) || !isInt(debate.round, 1, debate.maxRounds)) return false;
  if (!Array.isArray(debate.history) || !Array.isArray(debate.objections)) return false;
  const ids = debate.team.map((member) => member.id);
  if (new Set(ids).size !== ids.length) return false;
  if (!ids.every((id) => typeof debate.labels[id] === 'string' && /^P\d+$/.test(debate.labels[id]))) return false;
  if (!ids.includes(debate.synthesizerId)) return false;
  if (debate.records.length > DEBATE_LIMITS.records) return false;
  // Integridade contra quem escreve no storage da extensão não é garantida aqui (mesmo nível de
  // confiança da chave de API guardada no mesmo storage): o que se garante é um estado que o motor
  // poderia ter produzido.
  // Procedência das substituições: refaz a história a partir do time de partida. Cada saída
  // precisa ser de quem estava no time naquele momento e cada chegada de quem não estava;
  // o roster tem de ser exatamente o time de partida mais as chegadas.
  const substitutions = debate.substitutions ?? [];
  if (!Array.isArray(substitutions) || substitutions.length > DEBATE_LIMITS.records) return false;
  const initial = debate.initialTeam;
  if (!Array.isArray(initial) || initial.length < DEBATE_LIMITS.teamMin || initial.length > DEBATE_LIMITS.teamMax) return false;
  if (!initial.every(knownParticipant) || new Set(initial).size !== initial.length || !ids.every(knownParticipant)) return false;
  const present = new Set(initial);
  let lastRound = 1;
  for (const item of substitutions) {
    if (!item || typeof item.from !== 'string' || !knownParticipant(item.to)) return false;
    if (!isInt(item.round, lastRound, debate.round)) return false;
    if (!present.has(item.from) || present.has(item.to)) return false;
    present.delete(item.from);
    present.add(item.to);
    lastRound = item.round;
  }
  // Fora da competição o time atual é exatamente o resultado das substituições; na competição,
  // a eliminação tira do time sem substituição.
  if (!ids.every((id) => present.has(id))) return false;
  if (debate.mode !== 'competition' && present.size !== ids.length) return false;
  if (!Array.isArray(debate.roster) || debate.roster.some((id) => typeof id !== 'string')) return false;
  const roster = new Set(debate.roster);
  const expected = new Set([...initial, ...substitutions.map((item) => item.to)]);
  if (roster.size !== debate.roster.length || roster.size !== expected.size || ![...expected].every((id) => roster.has(id))) return false;
  // Rótulos cegos: só de quem passou pelo debate, um por participante, sem repetir.
  const labelEntries = Object.entries(debate.labels);
  if (!labelEntries.every(([id, label]) => roster.has(id) && typeof label === 'string' && /^P[1-9]\d*$/.test(label))) return false;
  if (new Set(labelEntries.map(([, label]) => label)).size !== labelEntries.length) return false;
  const replacedUntil = new Map();
  for (const item of substitutions) replacedUntil.set(item.from, Math.max(replacedUntil.get(item.from) ?? 0, item.round));
  return debate.records.every(
    (item) =>
      item &&
      typeof item === 'object' &&
      typeof item.agent === 'string' &&
      item.agent &&
      // Eliminado na competição mantém os registros antigos; quem saiu por substituição também.
      (ids.includes(item.agent) ||
        (replacedUntil.has(item.agent) && Number.isInteger(item.round) && item.round <= replacedUntil.get(item.agent)) ||
        (debate.mode === 'competition' && roster.has(item.agent) && Number.isInteger(item.round) && item.round < debate.round)) &&
      DEBATE_STAGES.includes(item.stage) &&
      isInt(item.round, 1, debate.maxRounds) &&
      typeof item.text === 'string' &&
      item.text.length <= DEBATE_LIMITS.answer
  );
}

/** Lê o ponto salvo; devolve null se não der para retomar com segurança. */
export function readDebateCheckpoint(raw) {
  if (!raw || raw.version !== DEBATE_CHECKPOINT_VERSION) return null;
  const debate = raw.debate;
  if (!debate || debate.status !== 'RUNNING' || typeof debate.goal !== 'string' || !debate.goal.trim()) return null;
  if (!Array.isArray(debate.team) || debate.team.length < 2 || !Array.isArray(debate.records)) return null;
  if (!debate.team.every((member) => member && typeof member.id === 'string' && member.id && typeof member.role === 'string')) return null;
  if (!debate.labels || typeof debate.labels !== 'object') return null;
  if (!validDebateShape(debate)) return null;
  if (debate.team.some((member) => member.id === EXTRA_PARTICIPANTS.OLLAMA) && !raw.ollamaModel) return null;
  const names = Object.fromEntries(
    Object.entries(raw.names && typeof raw.names === 'object' ? raw.names : {}).filter(([, value]) => typeof value === 'string').map(([key, value]) => [key, value.slice(0, 80)])
  );
  const backends = Object.fromEntries(
    Object.entries(raw.backends && typeof raw.backends === 'object' ? raw.backends : {}).filter(([, value]) => typeof value === 'string')
  );
  return { debate, names, ollamaModel: String(raw.ollamaModel || ''), backends, savedAt: Number(raw.savedAt) || 0 };
}

/** Resumo de uma linha para o botão de retomar. */
export function checkpointSummary(checkpoint) {
  const { debate } = checkpoint;
  const answered = debate.records.length;
  return `${MODE_LABELS[debate.mode] || debate.mode} · rodada ${debate.round}/${debate.maxRounds} · etapa ${STAGE_LABELS[debate.stage] || debate.stage} · ${answered} resposta(s) já registrada(s)`;
}

/** Participantes fora dos painéis web: a API das Configurações e o Ollama local. */
export const EXTRA_PARTICIPANTS = Object.freeze({
  API: 'api:byok',
  OLLAMA: 'local:ollama'
});

export const OLLAMA_DEFAULT = Object.freeze({ baseUrl: 'http://localhost:11434/v1', model: 'llama3.2', protocol: 'openai' });

/** Lista de modelos do Ollama (`/api/tags`), sem embeddings. */
export function parseOllamaModels(payload) {
  const models = Array.isArray(payload?.models) ? payload.models : [];
  return models
    .map((item) => String(item?.name || '').trim())
    .filter((name) => name && !/embed/i.test(name));
}

/** Transporte por chamada direta (API ou modelo local): `call(prompt)` devolve texto. */
export function createApiTransport(call) {
  if (typeof call !== 'function') throw new Error('call é obrigatório.');
  return async function transport(request) {
    const text = await call(request.prompt, request);
    const answer = normalizeAnswer(request.stage, text);
    if (!answer) throw new Error(`${request.agentId}: resposta vazia`);
    return answer;
  };
}

/** Encaminha cada participante para o seu transporte; o resto vai para `fallback` (painéis web). */
export function createRoutedTransport(routes, fallback) {
  return async function transport(request) {
    const route = routes?.[request.agentId];
    if (route) return route(request);
    if (!fallback) throw new Error(`${request.agentId}: sem transporte`);
    return fallback(request);
  };
}

/**
 * Cria o debate e, quando o objetivo é a mesma pergunta já comparada, grava as
 * respostas capturadas como propostas da rodada 1 (o orquestrador pula quem já
 * respondeu). Só entram painéis com texto útil.
 */
export function prepareDebate({ goal, team, mode, maxRounds, captured = [] }) {
  let debate = createDebate(goal, team, { mode, maxRounds });
  const ids = new Set(team.map((member) => member.id));
  let reused = 0;
  for (const item of captured) {
    if (!ids.has(item.providerId)) continue;
    const text = String(item.text || '').trim();
    if (text.length < 20) continue;
    debate = record(debate, item.providerId, text.slice(0, DEBATE_LIMITS.answer), { source: 'web' });
    reused += 1;
  }
  return { debate, reused };
}

function line(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/** Relatório em Markdown com toda a trilha: auditoria da decisão final. */
export function debateToMarkdown(debate, names = {}) {
  const who = (id) => names[id] || id;
  const out = [
    `# ${MODE_LABELS[debate.mode] || debate.mode}`,
    '',
    `**Objetivo:** ${line(debate.goal)}`,
    '',
    `**Resultado:** ${STATUS_LABELS[debate.status] || debate.status}` +
      (Number.isFinite(debate.agreement) ? ` · concordância ${debate.agreement}%` : '') +
      ` · rodada ${debate.round}/${debate.maxRounds}`,
    '',
    '## Participantes',
    ...debate.team.map((member) => `- ${debate.labels[member.id]} · ${who(member.id)} — ${member.role}`),
    ''
  ];
  if (debate.failure) out.push(`> **Interrompido:** ${line(debate.failure)}`, '');
  if (debate.vetoes?.length) {
    out.push(`> **Veto:** ${debate.vetoes.map(who).join(', ')} votou com bloqueio; não há consenso enquanto o bloqueio existir.`, '');
  }
  if (debate.superWithoutReviewers) {
    out.push('> **Super Consenso exige revisores independentes:** com 2 participantes, quem escreveu a síntese teria de aprovar o próprio texto.', '');
  }
  if (debate.status === 'COMPLETED' && debate.openBlocking) {
    out.push(`> Modo sem votação: ${debate.openBlocking} objeção(ões) bloqueante(s) seguem abertas.`, '');
  }
  if (debate.invalidTargetDiscarded) {
    out.push(`> ${debate.invalidTargetDiscarded} objeção(ões) contra participante inexistente foram descartadas.`, '');
  }
  if (debate.selfReviewDiscarded) {
    out.push(`> ${debate.selfReviewDiscarded} nota(s)/objeção(ões) sobre a própria proposta foram descartadas (revisão cega).`, '');
  }
  if (debate.rebuttalIgnored) {
    out.push(`> ${debate.rebuttalIgnored} resposta(s) de réplica citaram objeção inexistente e foram ignoradas (a objeção segue aberta).`, '');
  }
  if (debate.synthesis) out.push('## Síntese', '', debate.synthesis, '');
  const open = (debate.objections || []).filter((item) => item.status === 'open');
  if (open.length) {
    out.push('## Objeções em aberto', '');
    for (const item of open) out.push(`- [${item.severity}] ${who(item.author)} → ${item.target}: ${line(item.claim)}`);
    out.push('');
  }
  if (Array.isArray(debate.votes) && debate.votes.length) {
    out.push('## Votos', '');
    for (const vote of debate.votes) {
      const blocking = vote.blocking?.length ? ` · bloqueios: ${vote.blocking.map(line).join('; ')}` : '';
      out.push(`- ${who(vote.agent)}: ${vote.approve ? 'aprova' : 'reprova'} — ${line(vote.reason)}${blocking}`);
    }
    out.push('');
  }
  out.push('## Trilha', '');
  for (const item of debate.records) {
    out.push(`### R${item.round} · ${STAGE_LABELS[item.stage] || item.stage} · ${who(item.agent)}`, '', item.text, '');
  }
  return out.join('\n');
}
