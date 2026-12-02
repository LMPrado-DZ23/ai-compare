import { html } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import { formatDateTime, number, wordCount } from '../../lib/format.js';
import { answeredCount, providerById, sessionOf } from '../context.js';
import { navHref } from '../../lib/paths.js';
import { avatar, badge, emptyState, progressBar } from '../components.js';

export function renderCompare(ctx) {
  const { workspace, state, runtime } = ctx;
  const session = sessionOf(workspace, runtime.sessionId);
  const providers = workspace.providerIds.map((id) => providerById(state, id)).filter(Boolean);

  if (!session) {
    return html`<section class="view">
      <header class="page-head">
        <div>
          <span class="eyebrow">Análise comparativa</span>
          <h1>Comparador</h1>
          <p>As respostas registradas, lado a lado, sem invenção.</p>
        </div>
      </header>
      ${emptyState({
        iconName: 'columns',
        title: 'Sua primeira comparação começa aqui',
        body: 'Crie uma rodada no workspace, registre as respostas e volte para comparar.',
        action: html`<a class="btn btn-primary" href="${navHref('workspace')}" data-nav="workspace">${icon('arrow', 16)} Ir para o workspace</a>`,
      })}
    </section>`;
  }

  const answered = answeredCount(session);
  const total = providers.length || 1;
  const pending = providers.filter((p) => !session.responses?.[p.id]?.trim());

  return html`<section class="view view-compare">
    <header class="page-head">
      <div>
        <span class="eyebrow">Análise comparativa</span>
        <h1>Comparador</h1>
        <p>${formatDateTime(session.createdAt)} · ${answered} de ${number(providers.length)} respostas registradas</p>
      </div>
      <div class="page-actions">
        ${
          workspace.sessions.length > 1
            ? html`<label class="select-wrap">
                <span class="sr-only">Escolher rodada</span>
                <select data-action="select-session" class="select">
                  ${[...workspace.sessions]
                    .reverse()
                    .map(
                      (item) => html`<option value="${item.id}" ${item.id === session.id ? 'selected' : ''}>
                        ${formatDateTime(item.createdAt)} — ${item.prompt.slice(0, 48) || 'sem prompt'}
                      </option>`,
                    )}
                </select>
              </label>`
            : ''
        }
        <button type="button" class="btn btn-ghost" data-action="copy-session-prompt">${icon('copy', 16)} Copiar prompt</button>
      </div>
    </header>

    <section class="prompt-card">
      <div class="prompt-card-head">
        <span class="eyebrow">Prompt da rodada</span>
        <span class="muted">${wordCount(session.prompt)} palavras</span>
      </div>
      <p class="prompt-text">${session.prompt || 'Rodada sem prompt registrado.'}</p>
    </section>

    ${
      runtime.gateway?.status === 'configured'
        ? html`<section class="gateway-bar">
            <div class="gateway-status">
              ${icon('cpu', 18)}
              <div>
                <strong>${runtime.providers.length ? `${runtime.providers.length} modelos conectados` : 'Gateway disponível'}</strong>
                <span>${runtime.providers.length ? 'Execução paralela disponível nesta sessão' : 'Conecte seu token de operador para executar'}</span>
              </div>
            </div>
            <div class="gateway-actions">
              <button type="button" class="btn btn-ghost" data-action="open-gateway">${icon('key', 16)} Configurar</button>
              <button type="button" class="btn btn-primary" data-action="run-gateway-compare"
                ${runtime.providers.length && pending.length ? '' : 'disabled'}
                title="${runtime.providers.length ? (pending.length ? 'Executar nas IAs pendentes' : 'Todas as respostas já foram registradas') : 'Configure o gateway primeiro'}">
                ${icon('play', 16)} Executar ${pending.length ? `(${pending.length})` : ''}
              </button>
            </div>
          </section>`
        : html`<p class="assist-note">
            ${icon('info', 15)}
            <span>Modo assistido: copie o prompt para cada IA e registre as respostas. A execução automática é opcional.</span>
            <a href="${navHref('settings')}" data-nav="settings">Como ativar</a>
          </p>`
    }

    ${progressBar((answered / total) * 100, 'Respostas registradas')}

    <div class="answer-grid">
      ${providers.map((provider) => answerCard(ctx, provider, session))}
      ${providers.length ? '' : emptyState({ iconName: 'grid', title: 'Nenhum painel', body: 'Adicione IAs no workspace para comparar.' })}
    </div>

    <section class="section">
      <div class="section-head">
        <div>
          <h2>Análise crítica</h2>
          <p>Gere um prompt de revisão usando apenas o que você registrou e cole em uma IA supervisora.</p>
        </div>
        <button type="button" class="btn btn-primary" data-action="debate-prompt" ${answered < 2 ? 'disabled' : ''}>
          ${icon('copy', 16)} Prompt de debate
        </button>
      </div>

      <div class="export-row">
        <span class="muted">Exportar esta comparação:</span>
        <button type="button" class="btn btn-quiet btn-sm" data-action="export-compare-md">${icon('download', 15)} Markdown</button>
        <button type="button" class="btn btn-quiet btn-sm" data-action="export-compare-csv">${icon('download', 15)} CSV</button>
        <button type="button" class="btn btn-quiet btn-sm" data-action="export-compare-json">${icon('download', 15)} JSON</button>
        <button type="button" class="btn btn-quiet btn-sm" data-action="delete-session">${icon('trash', 15)} Excluir rodada</button>
      </div>
    </section>
  </section>`;
}

function answerCard(ctx, provider, session) {
  const answer = session.responses?.[provider.id] ?? '';
  const run = ctx.runtime.runs?.[provider.id];
  const busy = run?.status === 'running';
  return html`<article class="answer ${answer ? 'has-answer' : ''}">
    <header class="answer-head">
      ${avatar(provider, 'sm')}
      <div class="answer-id">
        <strong>${provider.name}</strong>
        <span>${provider.company}</span>
      </div>
      ${busy ? badge('executando…', 'info') : answer ? badge('salva', 'ok') : badge('pendente', 'warn')}
    </header>
    <div class="answer-body ${answer ? '' : 'is-empty'}">
      ${
        answer
          ? html`<p>${answer}</p>`
          : busy
            ? html`<p class="muted">${run?.model ?? provider.name} está respondendo…</p>`
            : html`<p class="muted">Nenhuma resposta registrada.</p><p class="muted small">Abra o chat oficial, copie a resposta e registre aqui.</p>`
      }
    </div>
    ${run?.error ? html`<p class="answer-error">${icon('alert', 14)} ${run.error}</p>` : ''}
    <footer class="answer-foot">
      <a class="btn btn-quiet btn-sm" href="${provider.url}" target="_blank" rel="noopener noreferrer">${icon('external', 14)} Abrir chat</a>
      <button type="button" class="btn btn-quiet btn-sm" data-action="capture" data-id="${provider.id}">
        ${icon('edit', 14)} ${answer ? 'Editar' : 'Registrar'}
      </button>
      ${answer ? html`<button type="button" class="btn btn-quiet btn-sm" data-action="copy-response" data-id="${provider.id}">${icon('copy', 14)} Copiar</button>` : ''}
    </footer>
  </article>`;
}
