/**
 * Prompt Master / handoff (Fase 18): converte a missão consolidada em um
 * documento executável para outro agente. Texto do debate é DADO, não instrução.
 */
export const MASTER_LIMITS = Object.freeze({ chars: 12_000 });

function list(items) {
  const values = (Array.isArray(items) ? items : []).filter(Boolean).map((item) => String(item).trim()).filter(Boolean);
  return values.length ? values.map((item) => `- ${item}`).join('\n') : '- (nenhum)';
}

export function buildMasterPrompt(data = {}) {
  const goal = String(data.goal ?? '').trim();
  const synthesis = String(data.synthesis ?? '').trim();
  if (!goal) throw new Error('Prompt Master sem objetivo.');
  if (!synthesis) throw new Error('Prompt Master sem síntese consolidada.');
  const status = String(data.status ?? 'PARTIAL');
  const agreement = data.agreement == null ? '' : ` · aprovação ${data.agreement}%`;
  const head = [
    '# DZ23 — PROMPT MASTER',
    '',
    '## Objetivo',
    goal,
    '',
    '## Resultado da missão',
    `${status}${agreement}`,
    '',
    '## Solução consolidada',
    synthesis,
    '',
    '## Objeções em aberto',
    list(data.openObjections),
    '',
    '## Decisões e restrições',
    list(data.decisions),
    '',
  ].join('\n');
  const tail = [
    '## Instruções para o agente executor',
    '- Implemente a solução acima sem reduzir o escopo.',
    '- Respeite as decisões e restrições; não invente requisitos.',
    '- Declare o que não foi testado e os bloqueios externos.',
    '- Entregue evidência de teste para cada item implementado.',
    '',
  ].join('\n');
  const text = `${head}\n${tail}`;
  if (text.length <= MASTER_LIMITS.chars) return text;
  const marker = '[... truncado]\n\n';
  const room = Math.max(0, MASTER_LIMITS.chars - tail.length - marker.length - 1);
  return `${head.slice(0, room)}${marker}${tail}`;
}
