import { html } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import { formatDateTime, number, truncate } from '../../lib/format.js';
import { navHref } from '../../lib/paths.js';
import { answeredCount, providerById, workspaceCounts } from '../context.js';
import { avatar, badge, emptyState, statTile } from '../components.js';
import { IS_EXTENSION, iframeUrl } from '../../lib/platform.js';
import { LIMITS } from '../../core/schema.js';
import { DEBATE_MODES } from '../../core/debate.js';
import { isResumable } from '../../core/checkpoint.js';

const DEBATE_MODE_LABELS = {
  consensus: 'Consenso',
  best: 'Melhor resposta',
  fusion: 'Fusão',
  debate: 'Debate adversarial',
  devil: 'Advogado do diabo',
  audit: 'Auditoria técnica',
  brainstorm: 'Brainstorming',
  experts: 'Especialistas',
  competition: 'Competição',
  super: 'Super Consensus',
};

const MAX_DRAFT = 20000;
const RESULT_TABS = [
  ['final', 'Resposta Final'],
  ['plan', 'Plano'],
  ['prompt', 'Prompt'],
  ['details', 'Detalhes'],
];

export function renderWorkspace(ctx) {
  return renderIntelligenceCenter(ctx);
}

function renderIntelligenceCenter(ctx) {
  const { workspace, state, lastSession, runtime } = ctx;
  const providers = (ctx.allProviders?.length ? ctx.allProviders : workspace.providerIds.map((id) => providerById(state, id))).filter(Boolean);

  return html`<section class="view view-workspace intelligence-only">
    <section class="intelligence-center" aria-label="AI Compare Intelligence Center">
      <aside class="ic-team" aria-label="Equipe de IAs">
        <div class="ic-panel-head ic-team-head"><div class="ic-team-heading"><span class="ic-team-icon" aria-hidden="true">${icon('users', 24)}</span><div><span class="eyebrow">${workspace.name}</span><h2>Equipe de IAs (${providers.length})</h2></div></div><div class="ic-team-actions"><span class="ic-catalog-count" title="Catálogo local medido; conexão depende de verificação">catálogo</span></div></div>
        <label class="sr-only" for="ic-provider-search">Buscar IA</label>
        <input id="ic-provider-search" class="input ic-search" type="search" placeholder="Buscar IA…" data-filter-target="ic-team-list" />
        <div class="ic-team-tabs" role="group" aria-label="Filtro da equipe"><button type="button" class="is-active" data-action="team-filter" data-team-filter="all">Todas (${providers.length})</button><button type="button" data-action="team-filter" data-team-filter="active">Ativas (0)</button><button type="button" data-action="team-filter" data-team-filter="selected">Selecionadas (${workspace.providerIds.length})</button></div>
        ${runtime?.discoveredTabs?.length ? html`<div class="ic-discovered-tabs" role="status"><div><strong>${runtime.discoveredTabs.length} aba(s) compatível(is) encontrada(s)</strong><span>${runtime.discoveredTabsConfirmed ? 'Verificação concluída antes do próximo debate.' : 'Verifique as sessões antes de enviar.'}</span></div><div class="ic-discovered-list">${runtime.discoveredTabs.map((tab) => html`<span class="${tab.ready ? 'is-ready' : 'is-unavailable'}">${providerById(state, tab.providerId)?.name ?? tab.providerId}${tab.active ? ' · ativa' : ''} · ${tab.ready ? 'pronta' : (tab.reason ?? 'indisponível')}</span>`)}</div><button type="button" class="btn btn-quiet btn-sm" data-action="confirm-discovered-tabs" ${runtime.discoveredTabsConfirmed ? 'disabled' : ''}>${runtime.discoveredTabsConfirmed ? 'Verificação concluída' : 'Usar abas encontradas'}</button></div>` : ''}
        <div class="ic-team-list" id="ic-team-list">${providers.map((provider) => { const selected = workspace.providerIds.includes(provider.id); return html`<button type="button" class="ic-agent-row ${selected ? 'is-selected' : ''}" data-action="toggle-provider" data-id="${provider.id}" data-provider="${provider.id}" data-search="${`${provider.name} ${provider.company}`.toLowerCase()}" aria-pressed="${selected}" title="${selected ? 'Selecionada para o workspace' : 'Catalogada; conexão não verificada'}">${avatar(provider, 'sm')}<span class="ic-agent-name">${provider.name}</span><span class="ic-agent-status is-cataloged" aria-label="catalogada"></span><span class="ic-agent-check" aria-hidden="true">${selected ? '✓' : ''}</span></button>`; })}</div>
        ${providers.length < 40 ? html`<span class="ic-more-agents">+ ${40 - providers.length} entradas históricas ainda não integradas (${providers.length} catalogadas agora)</span>` : ''}
      </aside>
      <section class="ic-orchestrator" aria-label="Chat com o orquestrador">
        <header class="ic-panel-head ic-orchestrator-head"><div class="ic-orchestrator-title"><img class="ic-orchestrator-avatar" src="assets/orchestrator-avatar.png" alt="" width="38" height="38" /><div><span class="eyebrow">Intelligence Center</span><h2>Chat com o Orquestrador</h2></div></div><span class="ic-panel-actions" aria-hidden="true">↥　⌁</span></header>
        ${workspace.draft ? html`<div class="ic-user-message"><strong>Você</strong><span>${workspace.draft}</span></div>` : html`<div class="ic-empty-chat">Escreva um objetivo e fale somente com o Orquestrador.</div>`}
        <div class="ic-orchestrator-card"><div class="ic-bot-line"><img class="ic-orchestrator-avatar ic-orchestrator-avatar-sm" src="assets/orchestrator-avatar.png" alt="" width="32" height="32" /><strong>Orquestrador AI</strong><span class="ic-card-state">${runtime?.debate ? 'online' : IS_EXTENSION ? 'pronto' : 'extensão necessária'}</span></div><p>${runtime?.debate ? 'Conduzindo o debate real entre as IAs selecionadas e consolidando as contribuições.' : 'Vou distribuir o objetivo, comparar propostas, conduzir críticas e consolidar uma resposta verificável.'}</p>${runtime?.debateError ? html`<div class="ic-run-error" role="alert">${runtime.debateError}</div>` : ''}<div class="ic-steps" aria-label="Etapas do debate"><span class="${runtime?.debate ? 'is-done' : ''}">1. Objetivo</span><i>›</i><span class="${runtime?.debate ? 'is-active' : ''}">2. Debate</span><i>›</i><span>3. Crítica</span><i>›</i><span>4. Consolidação</span><i>›</i><span>5. Entrega</span></div><div class="ic-progress"><span class="${runtime?.debate?.status === 'CONSENSUS' ? 'is-complete' : runtime?.debate ? 'is-running' : 'is-idle'}"></span></div><div class="ic-card-foot"><strong>${runtime?.debate?.status === 'CONSENSUS' ? 'Debate concluído' : runtime?.debate ? 'Debate em andamento…' : 'Pronto para iniciar'}</strong><span>${runtime?.debate ? `Rodada ${runtime.debate.round} · ${workspace.providerIds.length} IAs selecionadas` : 'Aguardando seu objetivo'}</span></div></div>
        ${runtime?.debate?.records?.length ? html`<div class="ic-debate-preview"><strong>Prévia do debate</strong>${runtime.debate.records.slice(-4).map((record) => html`<p><b>${record.agent}</b> · ${record.stage}: ${record.text.slice(0, 150)}</p>`)}</div>` : ''}
        <div class="ic-composer"><label class="sr-only" for="prompt-main">Fale com o Orquestrador</label><textarea id="prompt-main" rows="2" maxlength="${MAX_DRAFT}" placeholder="Converse com o Orquestrador…">${workspace.draft}</textarea><div class="ic-composer-foot"><div class="ic-composer-tools"><button type="button" class="ic-attach-btn" data-action="pick-attachment" title="Anexar documento ou código" aria-label="Anexar documento ou código">＋</button><input id="orchestrator-files" type="file" multiple accept=".txt,.md,.csv,.json,.log,.yml,.yaml,.js,.ts,.html,.css" hidden /><span id="orchestrator-attachments" class="ic-attachment-list" aria-live="polite"></span><span class="composer-count" id="draft-count">${workspace.draft.length} / ${number(MAX_DRAFT)}</span></div><button type="button" class="btn btn-primary ic-send" data-action="start-debate" aria-label="Iniciar debate">➤</button></div></div>
        <div class="ic-controls"><button type="button" class="btn btn-quiet btn-sm" data-action="open-library">${icon('book', 15)} Modelos</button><button type="button" class="btn btn-quiet btn-sm" data-action="clear-draft">${icon('x', 15)} Limpar</button>${IS_EXTENSION ? html`<select id="debate-mode" class="debate-mode" aria-label="Modo de debate">${DEBATE_MODES.map((mode) => html`<option value="${mode}">${DEBATE_MODE_LABELS[mode] ?? mode}</option>`)}</select>` : ''}</div>
      </section>
      <aside class="ic-result" aria-label="Resultado consolidado"><header class="ic-panel-head"><div><span class="eyebrow">Saída do debate</span><h2>Resultado Consolidado</h2></div></header><div class="ic-tabs" role="tablist" aria-label="Abas do resultado">${RESULT_TABS.map(([tab, label]) => html`<button type="button" role="tab" data-action="result-tab" data-tab="${tab}" aria-selected="${(runtime?.resultTab ?? 'final') === tab}" class="${(runtime?.resultTab ?? 'final') === tab ? 'is-active' : ''}">${label}</button>`)}</div><div class="ic-result-card">${renderResultPanel(runtime, workspace, lastSession)}</div><div class="ic-result-actions"><button type="button" class="btn btn-primary" data-action="accept-result" ${hasResult(lastSession, runtime) ? '' : 'disabled'}>${runtime?.resultAccepted ? '✓ Aceito' : '✓ Aceitar'}</button><button type="button" class="btn btn-quiet" data-action="review-result" ${hasContext(workspace, lastSession) ? '' : 'disabled'}>Revisar</button><button type="button" class="btn btn-quiet" data-action="repeat-debate" ${hasContext(workspace, lastSession) ? '' : 'disabled'}>Repetir</button></div></aside>
    </section>
  </section>`;
}

function hasResult(lastSession, runtime) {
  return Boolean(runtime?.debate?.synthesis || runtime?.debate?.records?.length || Object.keys(lastSession?.responses ?? {}).length);
}

function hasContext(workspace, lastSession) {
  return Boolean(workspace?.draft?.trim() || lastSession?.prompt?.trim());
}

function renderResultPanel(runtime, workspace, lastSession) {
  const tab = runtime?.resultTab ?? 'final';
  const debate = runtime?.debate;
  if (tab === 'prompt') {
    return html`<h3>Prompt do objetivo</h3><p>${workspace.draft || lastSession?.prompt || 'Nenhum prompt foi enviado ainda.'}</p>`;
  }
  if (tab === 'details') {
    const records = debate?.records?.length ?? 0;
    return html`<h3>Detalhes da missão</h3><p>Status: ${debate?.status ?? 'IDLE'} · Etapa: ${debate?.stage ?? 'aguardando'} · Rodada: ${debate?.round ?? '—'}.</p><p>${records} contribuição(ões) registradas; ${workspace.providerIds.length} participante(s) selecionado(s).</p><div class="ic-result-tools"><button type="button" class="btn btn-quiet btn-sm" data-action="copy-result">${icon('copy', 14)} Copiar</button><button type="button" class="btn btn-quiet btn-sm" data-action="export-result">${icon('download', 14)} Exportar</button></div>`;
  }
  if (tab === 'plan') {
    return html`<h3>Plano consolidado</h3><p>${debate?.synthesis ?? 'O plano será preenchido quando o motor concluir a consolidação real.'}</p>`;
  }
  return html`<h3>🏆 ${debate?.status === 'CONSENSUS' ? 'Plano final validado' : debate ? 'Resultado parcial' : 'Aguardando consolidação'}</h3><p>${debate?.synthesis ?? (lastSession ? `Última rodada registrada com ${Object.keys(lastSession.responses ?? {}).length} resposta(s).` : 'O resultado aparecerá aqui depois que o Orquestrador concluir a análise.')}</p>${debate?.agreement != null ? html`<div class="ic-score">${debate.agreement}% <small>concordância</small></div>` : ''}`;
}
/** Layouts permitidos; 6 e 9 dependem de >= 1920px (CSS). */
const LAYOUTS = [1, 2, 3, 4, 6, 9];

export function layoutFor(count, preferred) {
  const value = Number(preferred);
  if (LAYOUTS.includes(value)) return value;
  if (count <= 1) return 1;
  if (count <= 4) return 2;
  if (count <= 6) return 3;
  return 4;
}

/** Faixa de veredito: prévia local honesta, não um julgamento de IA. */
function verdictFor(session, providers) {
  if (!session) return '';
  const answers = providers
    .map((provider) => ({ provider, text: session.responses?.[provider.id] }))
    .filter((item) => typeof item.text === 'string' && item.text.trim());
  if (answers.length < 2) return '';
  const total = answers.reduce((sum, item) => sum + item.text.length, 0);
  const longest = [...answers].sort((a, b) => b.text.length - a.text.length)[0];
  return `${answers.length} de ${providers.length} responderam (${number(total)} caracteres). Prévia local: ${longest.provider.name} trouxe a resposta mais extensa — use a comparação para julgar conteúdo, evidência e consenso.`;
}
