/**
 * Converte um registro do debate em uma mensagem de chat legível.
 * Texto do participante é DADO: nada aqui é avaliado como código.
 */
const STAGE_LABEL = {
  proposal: 'Proposta',
  critique: 'Crítica',
  rebuttal: 'Réplica',
  synthesis: 'Síntese',
  vote: 'Voto',
};

function parseJson(raw) {
  try {
    return JSON.parse(String(raw).replace(/^```(?:json)?/i, '').replace(/```$/, '').trim());
  } catch {
    return null;
  }
}

export function findRecord(records, { agentId, stage, round }) {
  return (
    [...(Array.isArray(records) ? records : [])]
      .reverse()
      .find((item) => (item.agent ?? item.agentId) === agentId && item.stage === stage && (item.round ?? 0) === (round ?? 0)) ?? null
  );
}

export function chatEntry(record, agentName) {
  const stage = record?.stage ?? 'proposal';
  const raw = String(record?.text ?? '');
  const label = STAGE_LABEL[stage] ?? stage;
  let body = raw.trim();
  if (stage === 'critique') {
    const data = parseJson(raw);
    if (data) {
      const objections = Array.isArray(data.objections) ? data.objections : [];
      body = objections.length
        ? objections.map((item) => `[${item.severity ?? '—'}/${item.type ?? '—'}] ${item.target ?? '?'}: ${item.claim ?? ''}`).join('\n')
        : 'Sem objeções registradas.';
    }
  } else if (stage === 'rebuttal') {
    const data = parseJson(raw);
    if (data) {
      const responses = Array.isArray(data.responses) ? data.responses : [];
      body = responses.length
        ? responses.map((item) => `${item.verdict ?? '—'} em ${item.objection ?? '?'}: ${item.argument ?? ''}`).join('\n')
        : 'Nenhuma réplica registrada.';
    }
  } else if (stage === 'vote') {
    const data = parseJson(raw);
    if (data) body = `${data.approve ? 'Aprova' : 'Não aprova'}${data.reason ? `: ${data.reason}` : ''}${Array.isArray(data.blocking) && data.blocking.length ? ` (bloqueios: ${data.blocking.join(', ')})` : ''}`;
  }
  return {
    key: `${record?.round ?? 0}:${stage}:${record?.agent ?? record?.agentId ?? '?'}`,
    who: agentName || record?.agent || record?.agentId || 'Participante',
    label,
    body: body.slice(0, 2000),
  };
}

export function finalEntry(debate) {
  return {
    key: 'final',
    who: 'Orquestrador',
    label: 'Resultado',
    body: `${debate?.status ?? 'DESCONHECIDO'}${debate?.agreement != null ? ` · ${debate.agreement}% de aprovação` : ''}\n${debate?.synthesis ?? ''}`.trim().slice(0, 4000),
  };
}
