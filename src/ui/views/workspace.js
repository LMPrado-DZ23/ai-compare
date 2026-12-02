import { html } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import { formatDateTime, number, truncate } from '../../lib/format.js';
import { navHref } from '../../lib/paths.js';
import { answeredCount, providerById, workspaceCounts } from '../context.js';
import { avatar, badge, emptyState, statTile } from '../components.js';
import { IS_EXTENSION, iframeUrl } from '../../lib/platform.js';

const MAX_DRAFT = 20000;

export function renderWorkspace(ctx) {
  const { workspace, state, lastSession } = ctx;
  const providers = workspace.providerIds.map((id) => providerById(state, id)).filter(Boolean);
  const counts = workspaceCounts(workspace);

  return html`<section class="view view-workspace">
    <header class="page-head">
      <div>
        <span class="eyebrow">Ambiente de trabalho</span>
        <h1>${workspace.name}</h1>
        <p>${workspace.description || 'Um espaço para comparar as IAs que você já usa.'}</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-ghost" data-action="edit-workspace">${icon('edit', 16)} Editar</button>
        <button type="button" class="btn btn-primary" data-action="open-add-provider">${icon('plus', 16)} Adicionar IA</button>
      </div>
    </header>

    <div class="stats">
      ${statTile('Painéis ativos', String(counts.panels).padStart(2, '0'), 'de 12 possíveis')}
      ${statTile('Rodadas', String(counts.sessions).padStart(2, '0'), 'salvas neste workspace')}
      ${statTile('Respostas', String(counts.answers).padStart(2, '0'), 'registradas manualmente')}
    </div>

    <section class="section" aria-labelledby="panels-title">
      <div class="section-head">
        <div>
          <h2 id="panels-title">Painéis de IA</h2>
          <p>Abrir abre o site oficial em outra aba. Nada é enviado automaticamente.</p>
        </div>
        <button type="button" class="btn btn-quiet" data-action="open-add-provider">Gerenciar painéis</button>
      </div>

      <div class="panel-grid ${providers.length <= 2 ? 'is-sparse' : ''}">
        ${providers.map((provider, index) => panelCard(ctx, provider, index))}
        ${
          providers.length < 12
            ? html`<button type="button" class="panel panel-add" data-action="open-add-provider">
                <span class="panel-add-icon">${icon('plus', 22)}</span>
                <strong>Adicionar painel</strong>
                <span>${number(ctx.allProviders.length)} IAs disponíveis</span>
              </button>`
            : ''
        }
      </div>
    </section>

    <section class="composer" aria-labelledby="composer-title">
      <div class="composer-head">
        <div class="composer-title">
          ${icon('sparkle', 18)}
          <h2 id="composer-title">Prompt universal</h2>
          ${badge('assistido', 'neutral')}
        </div>
        <div class="composer-tools">
          <button type="button" class="btn btn-quiet" data-action="open-library">${icon('book', 16)} Modelos</button>
          <button type="button" class="btn btn-quiet" data-action="clear-draft">${icon('x', 15)} Limpar</button>
        </div>
      </div>
      <label class="sr-only" for="prompt-main">Escreva o prompt</label>
      <textarea id="prompt-main" class="composer-input" rows="4" maxlength="${MAX_DRAFT}"
        placeholder="Escreva uma vez. Copie para cada IA, registre as respostas e compare.">${workspace.draft}</textarea>
      <div class="composer-foot">
        <span class="composer-hint">${icon('shield', 15)} Nenhuma mensagem sai deste navegador sem você mandar.</span>
        <span class="composer-count" id="draft-count">${workspace.draft.length} / ${number(MAX_DRAFT)}</span>
        <button type="button" class="btn btn-ghost" data-action="copy-prompt">${icon('copy', 16)} Copiar</button>
        ${
          IS_EXTENSION
            ? html`<button type="button" class="btn btn-ghost" data-action="open-compare-page">${icon('columns', 16)} Grade</button>
                <button type="button" class="btn btn-light" data-action="ask-panels">${icon('send', 16)} Enviar aos painéis</button>`
            : ''
        }
        <button type="button" class="btn btn-primary" data-action="create-session">${icon('arrow', 16)} Criar rodada</button>
      </div>
    </section>

    ${
      lastSession
        ? html`<section class="section">
            <div class="section-head">
              <div>
                <h2>Última rodada</h2>
                <p>${formatDateTime(lastSession.createdAt)} · ${answeredCount(lastSession)} de ${providers.length} respostas</p>
              </div>
              <a class="btn btn-quiet" href="${navHref('compare')}" data-nav="compare">${icon('columns', 16)} Abrir comparador</a>
            </div>
            <blockquote class="last-prompt">${truncate(lastSession.prompt, 260)}</blockquote>
          </section>`
        : html`<section class="section">
            ${emptyState({
              iconName: 'columns',
              title: 'Nenhuma rodada ainda',
              body: 'Escreva o prompt acima e clique em “Criar rodada”. Depois registre a resposta de cada IA para comparar.',
            })}
          </section>`
    }
  </section>`;
}

function panelCard(ctx, provider, index) {
  const { lastSession, workspace } = ctx;
  const answer = lastSession?.responses?.[provider.id];
  const canFrame = IS_EXTENSION && provider.supportIframe;
  const frameStatus = ctx.runtime?.frameStatus?.[provider.id];

  if (canFrame) {
    return html`<article class="panel panel-frame" data-provider="${provider.id}">
      <div class="panel-top">
        <span class="panel-index">${String(index + 1).padStart(2, '0')}</span>
        ${answer ? badge('respondido', 'ok') : badge('embutido', 'info')}
        <span class="frame-status ${frameStatus?.tone ?? ''}" data-frame-status="${provider.id}" role="status">
          ${frameStatus?.label ?? 'carregando…'}
        </span>
        <button type="button" class="icon-btn icon-btn-sm" data-action="reload-frame" data-id="${provider.id}"
          aria-label="Recarregar ${provider.name}" title="Recarregar">${icon('refresh', 14)}</button>
        <button type="button" class="icon-btn icon-btn-sm" data-action="expand-frame" data-id="${provider.id}"
          aria-label="Expandir ${provider.name}" title="Expandir">${icon('columns', 14)}</button>
        <a class="icon-btn icon-btn-sm" href="${provider.url}" target="_blank" rel="noopener noreferrer"
          aria-label="Abrir ${provider.name} em aba" title="Abrir em aba">${icon('external', 14)}</a>
        <button type="button" class="icon-btn icon-btn-sm" data-action="remove-provider" data-id="${provider.id}"
          aria-label="Remover ${provider.name}" title="Remover painel">${icon('x', 14)}</button>
      </div>
      <div class="panel-id compact">
        ${avatar(provider, 'sm')}
        <div>
          <h3>${provider.name}</h3>
          <span>${provider.company}</span>
        </div>
      </div>
      <iframe class="panel-frame" data-frame="${provider.id}" src="${iframeUrl(provider, workspace.draft)}"
        title="${provider.name} — painel embutido" allow="clipboard-read; clipboard-write; fullscreen"
        referrerpolicy="no-referrer" loading="lazy"></iframe>
      <div class="panel-foot">
        <button type="button" class="btn btn-quiet btn-sm" data-action="capture" data-id="${provider.id}">
          ${icon('edit', 15)} ${answer ? 'Editar resposta' : 'Registrar resposta'}
        </button>
      </div>
    </article>`;
  }

  return html`<article class="panel">
    <div class="panel-top">
      <span class="panel-index">${String(index + 1).padStart(2, '0')}</span>
      ${answer ? badge('respondido', 'ok') : badge(provider.supportIframe ? 'externo' : 'só em aba', 'neutral')}
      <button type="button" class="icon-btn icon-btn-sm" data-action="remove-provider" data-id="${provider.id}"
        aria-label="Remover ${provider.name}" title="Remover painel">${icon('x', 15)}</button>
    </div>
    <div class="panel-id">
      ${avatar(provider)}
      <div>
        <h3>${provider.name}</h3>
        <span>${provider.company}</span>
      </div>
    </div>
    <p class="panel-note">${provider.blockedReason ?? 'Use sua conta oficial. O DZ23 não vê nem guarda sua sessão no provedor.'}</p>
    <div class="panel-foot">
      <a class="btn btn-ghost btn-sm" href="${provider.url}" target="_blank" rel="noopener noreferrer"
        data-action="open-provider" data-id="${provider.id}">${icon('external', 15)} Abrir chat</a>
      <button type="button" class="btn btn-quiet btn-sm" data-action="capture" data-id="${provider.id}">
        ${icon('edit', 15)} ${answer ? 'Editar' : 'Registrar'}
      </button>
    </div>
  </article>`;
}
