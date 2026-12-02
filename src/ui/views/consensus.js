import { html } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import { formatDateTime, number } from '../../lib/format.js';
import { providerById, providersOf } from '../context.js';
import { avatar, badge, emptyState, progressBar } from '../components.js';
import { STAGE_LABELS, ROLES, CRITERIA, progress as missionProgress } from '../../core/consensus.js';
import { CONSENSUS_MODES } from '../../data/policy.js';
import { navHref } from '../../lib/paths.js';
import { DEPARTMENTS, MODALITIES, PRIORITIES, suggestTeam } from '../../core/team.js';
import { compatibilityFor } from '../../data/compatibility.js';
import { authFor, isNoLogin } from '../../data/auth.js';

const STATUS_LABEL = {
  RUNNING: 'Em andamento',
  CONSENSUS: 'Consenso atingido',
  PARTIAL: 'Parcial',
  ABORTED: 'Encerrada',
};

export function renderConsensus(ctx) {
  const { mission, runtime } = ctx;
  return html`<section class="view view-consensus">
    <header class="page-head">
      <div>
        <span class="eyebrow">Inteligência coletiva</span>
        <h1>Consensus Engine</h1>
        <p>Propostas independentes, revisão cega, síntese e votação. Consenso não é prova de verdade.</p>
      </div>
      ${
        mission
          ? html`<div class="page-actions">
              <button type="button" class="btn btn-ghost" data-action="export-mission">${icon('download', 16)} Exportar missão</button>
              <button type="button" class="btn btn-danger-ghost" data-action="new-mission">${icon('refresh', 16)} Nova missão</button>
            </div>`
          : ''
      }
    </header>

    ${mission ? missionView(ctx, mission, runtime) : setupView(ctx)}
  </section>`;
}

/* ------------------------------------------------------------------ *
 * Configuração
 * ------------------------------------------------------------------ */

function setupView(ctx) {
  const { workspace, state, runtime } = ctx;
  const candidates = providersOf(state);
  const selected = new Set(runtime.team ?? (workspace.providerIds.length ? workspace.providerIds : candidates.slice(0, 4).map((p) => p.id)));
  const suggested = suggestTeam(workspace.draft || runtime.mission?.goal || '', candidates, { size: 4 });
  if (suggested.length < 2) suggested.push(...candidates.slice(0, 4).map((p) => ({ id: p.id, name: p.name, role: 'Tech Lead', department: 'Arquitetura' })));

  return html`<section class="section">
    ${candidates.length < 2
      ? emptyState({
          iconName: 'users',
          title: 'Adicione pelo menos duas IAs',
          body: 'A missão precisa de dois participantes ou mais. Configure os painéis no workspace primeiro.',
          action: html`<a class="btn btn-primary" href="${navHref('workspace')}" data-nav="workspace">${icon('arrow', 16)} Configurar workspace</a>`,
        })
      : html`<section class="project-memory" aria-label="Memória do projeto">
          <h2>Memória do projeto</h2>
          <p class="field-hint">O orquestrador leva estes itens para todas as missões deste workspace.</p>
          <div class="form-grid">
            <div class="field">
              <label for="memory-kind">Tipo</label>
              <select id="memory-kind" class="select">
                <option value="requisito">Requisito</option>
                <option value="decisao">Decisão</option>
                <option value="preferencia">Preferência</option>
                <option value="restricao">Restrição</option>
                <option value="arquitetura">Arquitetura</option>
              </select>
            </div>
            <div class="field">
              <label for="memory-text">Item</label>
              <textarea id="memory-text" rows="2" maxlength="2000" placeholder="Ex.: stack Node + Postgres; nunca usar fonte paga."></textarea>
            </div>
          </div>
          <button type="button" class="btn btn-ghost" data-action="add-memory">Adicionar à memória</button>
          <ul id="memory-list" class="memory-list" aria-live="polite"></ul>
        </section>
        <section class="orchestrator-chat" aria-label="Conversa com o orquestrador">
          <label for="orchestrator-input"><strong>Fale só com o orquestrador</strong></label>
          <textarea id="orchestrator-input" rows="3" maxlength="12000"
            placeholder="Escreva o que você quer. O orquestrador consulta as IAs, faz crítica e réplica e devolve a melhor resposta com a trilha."></textarea>
          <div class="orchestrator-chat-foot">
            <span>Ele usa a equipe do workspace e já abre a missão com esse objetivo; as rodadas rodam na tela abaixo.</span>
            <button type="button" class="btn btn-primary" data-action="ask-orchestrator">${icon('arrow', 16)} Enviar ao orquestrador</button>
          </div>
          <div class="orchestrator-attach">
            <label class="btn btn-quiet btn-sm" for="orchestrator-files">${icon('upload', 15)} Anexar texto</label>
            <input id="orchestrator-files" type="file" multiple accept=".txt,.md,.csv,.json,.log,.yml,.yaml,.js,.ts,.html,.css" hidden />
            <span class="field-hint">Até 5 arquivos de texto, 20 mil caracteres cada. Imagens ainda não são suportadas.</span>
          </div>
          <ul id="orchestrator-attachments" class="orchestrator-attachments" aria-live="polite"></ul>
        </section>
        <form id="mission-form" class="form mission-form">
          <div class="field">
            <label for="mission-goal">Objetivo da missão</label>
            <textarea id="mission-goal" name="goal" rows="5" maxlength="12000" required
              placeholder="Ex.: Definir a arquitetura do checkout do DZ23 para 10 mil pedidos por dia, com custo previsível e rollback seguro."></textarea>
            <span class="field-hint">Quanto mais específico o objetivo, melhor a qualidade das propostas.</span>
          </div>

          <div class="form-grid">
            <div class="field">
              <label for="mission-mode">Estratégia</label>
              <select id="mission-mode" name="mode" class="select">
                ${CONSENSUS_MODES.map((mode) => html`<option value="${mode.id}" title="${mode.hint}">${mode.label}</option>`)}
              </select>
            </div>
            <div class="field">
              <label for="mission-rounds">Rodadas máximas</label>
              <input id="mission-rounds" name="rounds" type="number" min="1" max="10" value="4" required />
            </div>
            <div class="field">
              <label for="mission-target">Meta de concordância (%)</label>
              <input id="mission-target" name="target" type="number" min="60" max="100" value="90" required />
            </div>
          </div>

          <fieldset class="field team-field">
            <legend>Equipe de inteligências artificiais</legend>
            <div class="team-modes" role="radiogroup" aria-label="Modo de seleção da equipe">
              <label><input type="radio" name="team-mode" value="auto" checked /> Orquestrador escolhe as melhores IAs</label>
              <label><input type="radio" name="team-mode" value="manual" /> Escolher minha equipe manualmente</label>
              <label><input type="radio" name="team-mode" value="all" /> Utilizar todas as IAs disponíveis e compatíveis</label>
            </div>
            <div class="team-panel" data-team-panel="auto">
              <p class="field-hint">Sugestão inicial do orquestrador; você pode ajustar antes de criar.</p>
              <ul class="team-suggested">
                ${suggested.map((provider, index) => html`<li>${avatar(provider, 'sm')}<span><strong>${provider.name}</strong> · ${ROLES[index % ROLES.length]} · ${DEPARTMENTS[index % DEPARTMENTS.length]}</span></li>`) }
              </ul>
              ${suggested.map((provider) => html`<input type="hidden" name="auto-team" value="${provider.id}" /><input type="hidden" name="auto-role" value="${provider.role}" />`)}
            </div>
            <div class="team-panel" data-team-panel="manual" hidden>
              <div class="team-grid" id="team-rows">
                ${suggested.map((provider, index) => html`<div class="team-row" data-team-row>
                  <input class="input" name="member" list="provider-options" value="${provider.id}" aria-label="Inteligência artificial participante" autocomplete="off" />
                  <select class="select select-sm" name="member-role" aria-label="Responsabilidade">
                    ${ROLES.map((role, roleIndex) => html`<option value="${role}" ${roleIndex === index % ROLES.length ? 'selected' : ''}>${role}</option>`)}
                  </select>
                  <select class="select select-sm" name="member-dept" aria-label="Departamento">
                    ${DEPARTMENTS.map((dept, deptIndex) => html`<option value="${dept}" ${deptIndex === index % DEPARTMENTS.length ? 'selected' : ''}>${dept}</option>`)}
                  </select>
                  <select class="select select-sm" name="member-modality" aria-label="Modalidade de conexão">
                    ${MODALITIES.map((modality) => html`<option value="${modality}">${modality}</option>`)}
                  </select>
                  <select class="select select-sm" name="member-priority" aria-label="Prioridade">
                    ${PRIORITIES.map((priority) => html`<option value="${priority}" ${priority === 'normal' ? 'selected' : ''}>${priority}</option>`)}
                  </select>
                  <input class="input" name="member-model" placeholder="modelo (opcional)" aria-label="Modelo" autocomplete="off" />
                  <select class="select select-sm" name="member-fallback" aria-label="Alternativa (fallback)">
                    <option value="">sem fallback</option>
                    ${candidates.filter((item) => item.id !== provider.id).map((item) => html`<option value="${item.id}">${item.name}</option>`)}
                  </select>
                  ${(() => {
                    const iframe = compatibilityFor(provider.id)?.iframe;
                    const auth = authFor(provider.id);
                    const tone = auth === 'local' || iframe === 'verified' ? 'ok' : iframe === 'unavailable' ? 'neutral' : 'info';
                    const label = auth === 'local'
                      ? 'local'
                      : isNoLogin(provider.id)
                        ? 'sem login (não testado)'
                        : iframe === 'verified'
                          ? 'iframe testado'
                          : iframe === 'unavailable'
                            ? 'somente aba'
                            : 'não testado';
                    return html`<span class="team-status" data-tone="${tone}">${label}</span>`;
                  })()}
                  <button type="button" class="icon-btn" data-action="team-remove" aria-label="Remover participante">×</button>
                </div>`)}
              </div>
              <button type="button" class="btn btn-quiet btn-sm" data-action="team-add">+ Adicionar outra IA</button>
            </div>
            <div class="team-panel" data-team-panel="all" hidden>
              <p class="field-hint">${number(candidates.length)} IAs entram na missão (até 64 no motor); impedimentos aparecem no diretório.</p>
              ${candidates.slice(0, 64).map((provider) => html`<input type="hidden" name="all-team" value="${provider.id}" />`)}
            </div>
            <details class="team-advanced">
              <summary>Orquestrador, sintetizador e revisor</summary>
              <div class="form-grid">
                <div class="field"><label for="mission-orchestrator">Orquestrador principal</label><select id="mission-orchestrator" name="orchestrator" class="select">${suggested.map((provider) => html`<option value="${provider.id}">${provider.name}</option>`)}</select></div>
                <div class="field"><label for="mission-synthesizer">Sintetizador</label><select id="mission-synthesizer" name="synthesizer" class="select">${suggested.map((provider) => html`<option value="${provider.id}">${provider.name}</option>`)}</select></div>
                <div class="field"><label for="mission-reviewer">Revisor independente</label><select id="mission-reviewer" name="reviewer" class="select">${suggested.map((provider) => html`<option value="${provider.id}">${provider.name}</option>`)}</select></div>
              </div>
              <div class="form-grid">
                <div class="field"><label for="team-name">Nome da equipe</label><input id="team-name" class="input" maxlength="40" placeholder="Ex.: CRM barbearias" autocomplete="off" /></div>
                <div class="field"><label for="team-templates">Equipes salvas</label><select id="team-templates" class="select"><option value="">—</option></select></div>
              </div>
              <div class="form-actions">
                <button type="button" class="btn btn-quiet btn-sm" data-action="save-team">Salvar equipe</button>
                <button type="button" class="btn btn-quiet btn-sm" data-action="duplicate-team">Duplicar</button>
                <button type="button" class="btn btn-danger-ghost btn-sm" data-action="delete-team">Excluir</button>
              </div>
            </details>
            <datalist id="provider-options">${candidates.map((provider) => html`<option value="${provider.id}">${provider.name}</option>`)}</datalist>
          </fieldset>

          <div class="form-actions">
            <button type="submit" class="btn btn-primary">${icon('play', 16)} Criar missão</button>
            <span class="muted">Critérios ponderados: ${Object.entries(CRITERIA)
              .map(([key, value]) => `${key} ${value}`)
              .join(' · ')}</span>
          </div>
        </form>`}
  </section>`;
}

function defaultRoleIndex(index) {
  const order = [0, 1, 7, 2, 5, 6, 8, 4];
  return order[index % order.length];
}

function modelLabel(runtime, gatewayProviderId) {
  const model = runtime.providers.find((item) => item.id === gatewayProviderId);
  return model ? `${model.id} · ${model.model}` : gatewayProviderId;
}

/* ------------------------------------------------------------------ *
 * Missão em andamento
 * ------------------------------------------------------------------ */

function missionView(ctx, mission, runtime) {
  const stageProgress = missionProgress(mission);
  const finished = mission.status !== 'RUNNING';
  const currentParticipants =
    mission.stage === 'fusion' ? [mission.team[0]] : mission.team;

  return html`<section class="mission">
    <div class="mission-summary">
      <div class="mission-cell">
        <span class="stat-label">Rodada</span>
        <strong>${mission.round} / ${mission.maxRounds}</strong>
      </div>
      <div class="mission-cell">
        <span class="stat-label">Etapa</span>
        <strong>${STAGE_LABELS[mission.stage]}</strong>
      </div>
      <div class="mission-cell">
        <span class="stat-label">Concordância</span>
        <strong>${mission.agreement === null || mission.agreement === undefined ? '—' : `${mission.agreement}%`}</strong>
      </div>
      <div class="mission-cell">
        <span class="stat-label">Status</span>
        ${badge(STATUS_LABEL[mission.status] ?? mission.status, finished ? (mission.status === 'CONSENSUS' ? 'ok' : 'warn') : 'info')}
      </div>
    </div>

    <p class="mission-goal">${mission.goal}</p>
    ${progressBar(stageProgress.percent, `Respostas da etapa (${stageProgress.done}/${stageProgress.total})`)}

    ${
      finished
        ? html`<div class="notice notice-${mission.status === 'CONSENSUS' ? 'ok' : 'warn'}">
            ${icon(mission.status === 'CONSENSUS' ? 'check' : 'info', 16)}
            <span>${
              mission.status === 'CONSENSUS'
                ? `Meta atingida com ${mission.agreement}% de aprovação e sem objeção bloqueante.`
                : mission.status === 'PARTIAL'
                  ? `Limite de rodadas atingido com ${mission.agreement ?? 0}% de concordância.`
                  : 'Missão encerrada antes do consenso.'
            }</span>
          </div>`
        : gatewayPanel(ctx, mission)
    }

    <div class="mission-participants">
      ${currentParticipants.map((agent) => participantCard(ctx, mission, agent, runtime))}
    </div>

    ${
      finished
        ? ''
        : html`<div class="mission-controls">
            <button type="button" class="btn btn-primary" data-action="advance-stage" ${stageProgress.done < stageProgress.total ? 'disabled' : ''}>
              ${icon('arrow', 16)} Avançar para ${nextStageLabel(mission)}
            </button>
            <button type="button" class="btn btn-ghost" data-action="run-stage" ${runtime.busy ? 'disabled' : ''}>
              ${icon('zap', 16)} Executar etapa via IA
            </button>
            <button type="button" class="btn btn-quiet" data-action="run-mission" ${runtime.busy ? 'disabled' : ''}>
              ${icon('play', 16)} Missão automática
            </button>
            ${runtime.busy ? html`<button type="button" class="btn btn-danger-ghost" data-action="cancel-run">${icon('stop', 16)} Cancelar</button>` : ''}
            <span class="muted small">${stageProgress.done} de ${stageProgress.total} respostas nesta etapa</span>
          </div>`
    }

    <details class="records">
      <summary>Histórico e evidências (${mission.records.length})</summary>
      <div class="records-list">
        ${mission.records.length
          ? mission.records.map(
              (record) => html`<details class="record">
                <summary>
                  <span class="record-stage">R${record.round} · ${STAGE_LABELS[record.stage]}</span>
                  <span class="record-agent">${agentName(ctx, record.agent)}</span>
                  <span class="record-source">${record.source ?? 'Web assistido'}</span>
                </summary>
                <pre class="record-body">${record.text}</pre>
              </details>`,
            )
          : html`<p class="muted">Nenhuma resposta registrada ainda.</p>`}
      </div>
    </details>
  </section>`;
}

function nextStageLabel(mission) {
  const order = ['proposal', 'review', 'fusion', 'vote'];
  const index = order.indexOf(mission.stage);
  if (index === order.length - 1) return mission.round >= mission.maxRounds ? 'encerrar' : 'nova rodada';
  return STAGE_LABELS[order[index + 1]];
}

function agentName(ctx, id) {
  return providerById(ctx.state, id)?.name ?? id;
}

function participantCard(ctx, mission, agent, runtime) {
  const provider = providerById(ctx.state, agent.id);
  const record = mission.records.find(
    (item) => item.agent === agent.id && item.round === mission.round && item.stage === mission.stage,
  );
  const run = runtime.runs?.[agent.id];

  return html`<article class="participant">
    <header class="participant-head">
      ${provider ? avatar(provider, 'sm') : icon('users', 18)}
      <div class="participant-id">
        <strong>${provider?.name ?? agent.id}</strong>
        <span>${agent.role}</span>
      </div>
      ${run?.status === 'running' ? badge('executando…', 'info') : record ? badge('registrada', 'ok') : badge('aguardando', 'warn')}
    </header>

    <div class="participant-tools">
      ${provider ? html`<a class="btn btn-quiet btn-sm" href="${provider.url}" target="_blank" rel="noopener noreferrer">${icon('external', 14)} Abrir chat</a>` : ''}
      <button type="button" class="btn btn-quiet btn-sm" data-action="copy-agent-prompt" data-id="${agent.id}">${icon('copy', 14)} Copiar prompt</button>
      ${runtime.assignments?.[agent.id] ? html`<span class="chip">${modelLabel(runtime, runtime.assignments[agent.id])}</span>` : ''}
    </div>

    <label class="sr-only" for="answer-${agent.id}">Resposta de ${provider?.name ?? agent.id}</label>
    <textarea id="answer-${agent.id}" class="participant-input" data-answer="${agent.id}" rows="7" maxlength="30000"
      placeholder="${mission.stage === 'vote' ? 'Cole o voto em JSON: {\"approve\": true, \"blocking\": [], \"reason\": \"...\"}' : 'Cole aqui a resposta real deste participante…'}">${record?.text ?? ''}</textarea>
    ${run?.error ? html`<p class="answer-error">${icon('alert', 14)} ${run.error}</p>` : ''}

    <footer class="participant-foot">
      <button type="button" class="btn btn-primary btn-sm" data-action="save-answer" data-id="${agent.id}">
        ${icon('check', 15)} ${record ? 'Atualizar' : 'Registrar'}
      </button>
      ${runtime.assignments?.[agent.id] ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="run-agent" data-id="${agent.id}" ${runtime.busy ? 'disabled' : ''}>${icon('zap', 15)} Executar</button>` : ''}
      <span class="muted small">${record ? formatDateTime(record.at) : 'Sem registro'}</span>
    </footer>
  </article>`;
}

function gatewayPanel(ctx, mission) {
  const { runtime } = ctx;
  if (runtime.gateway?.status !== 'configured') {
    return html`<p class="assist-note">
      ${icon('info', 15)}
      <span>Modo assistido: copie o prompt de cada participante, responda na IA escolhida e registre aqui.</span>
      <a href="${navHref('settings')}" data-nav="settings">Como ativar a execução automática</a>
    </p>`;
  }
  const missing = ctx.workspace.providerIds.filter((id) => providerById(ctx.state, id) && !runtime.assignments?.[id]);
  return html`<div class="gateway-panel ${runtime.providers.length ? 'is-ready' : ''}">
    <div class="gateway-status">
      ${icon(runtime.providers.length ? 'zap' : 'key', 18)}
      <div>
        <strong>${runtime.providers.length ? `${runtime.providers.length} modelos disponíveis` : 'Gateway disponível'}</strong>
        <span>${
          runtime.providers.length
            ? missing.length
              ? `${missing.length} participantes sem modelo atribuído`
              : 'Todos os participantes têm modelo atribuído'
            : 'Conecte seu token de operador para rodar a missão automaticamente.'
        }</span>
      </div>
    </div>
    <div class="gateway-actions">
      <button type="button" class="btn btn-ghost btn-sm" data-action="open-gateway">${icon('settings', 15)} Configurar</button>
      ${runtime.providers.length ? html`<button type="button" class="btn btn-quiet btn-sm" data-action="forget-gateway">Esquecer token</button>` : ''}
    </div>
  </div>`;
}
