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

export function renderWorkspace(ctx) {
  const { workspace, state, lastSession } = ctx;
  const providers = workspace.providerIds.map((id) => providerById(state, id)).filter(Boolean);
  const counts = workspaceCounts(workspace);
  const layout = layoutFor(providers.length, ctx.runtime?.layout);
  const verdict = verdictFor(lastSession, providers);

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

    ${
      verdict
        ? html`<aside class="verdict" role="status">
            <span class="verdict-tag">${icon('sparkle', 14)} Veredito</span>
            <p>${verdict}</p>
            <a class="btn btn-quiet btn-sm" href="${navHref('compare')}" data-nav="compare">Comparação detalhada</a>
          </aside>`
        : ''
    }

    ${
      ctx.runtime?.checkpoint && isResumable(ctx.runtime.checkpoint)
        ? html`<aside class="resume-banner" role="status">
            <span>Missão interrompida em r${ctx.runtime.checkpoint.debate.round}/${ctx.runtime.checkpoint.debate.stage}.</span>
            <button type="button" class="btn btn-quiet btn-sm" data-action="resume-checkpoint">Retomar</button>
            <button type="button" class="btn btn-quiet btn-sm" data-action="discard-checkpoint">Descartar</button>
          </aside>`
        : ''
    }

    <div class="stats">
      ${statTile('Painéis ativos', String(counts.panels).padStart(2, '0'), `de ${LIMITS.panels} participantes`)}
      ${statTile('Rodadas', String(counts.sessions).padStart(2, '0'), 'salvas neste workspace')}
      ${statTile('Respostas', String(counts.answers).padStart(2, '0'), 'registradas manualmente')}
    </div>

    <section class="section" aria-labelledby="panels-title">
      <div class="section-head">
        <div>
          <h2 id="panels-title">Painéis de IA</h2>
          <p>${IS_EXTENSION ? 'Chats reais embutidos, com a sua sessão do navegador. O prompt só sai quando você manda.' : 'Abrir abre o site oficial em outra aba. Nada é enviado automaticamente.'}</p>
        </div>
        <div class="section-tools">
          ${
            IS_EXTENSION
              ? html`<div class="layout-picker" role="group" aria-label="Layout dos painéis">
                  ${[1, 2, 3, 4, 6, 9].map(
                    (option) =>
                      html`<button type="button" class="layout-btn ${layout === option ? 'is-active' : ''}"
                        data-action="set-layout" data-layout="${option}" aria-pressed="${layout === option}"
                        title="Layout ${option} coluna(s)${option > 4 ? ' (a partir de 1920px)' : ''}">${option}</button>`,
                  )}
                </div>`
              : ''
          }
          <button type="button" class="btn btn-quiet" data-action="open-add-provider">Gerenciar painéis</button>
        </div>
      </div>

      <div class="panel-grid layout-${layout} ${providers.length <= 2 ? 'is-sparse' : ''}" data-layout="${layout}">
        ${providers.map((provider, index) => panelCard(ctx, provider, index))}
        ${
          providers.length < LIMITS.panels
            ? html`<button type="button" class="panel panel-add" data-action="open-add-provider">
                <span class="panel-add-icon">${icon('plus', 22)}</span>
                <strong>Adicionar painel</strong>
                <span>${number(ctx.allProviders.length)} IAs disponíveis</span>
              </button>`
            : ''
        }
      </div>
    </section>

    <section class="composer ${IS_EXTENSION ? 'composer-floating' : ''}" aria-labelledby="composer-title">
      <div class="composer-head">
        <div class="composer-title">
          ${icon('sparkle', 18)}
          <h2 id="composer-title">Prompt universal</h2>
          ${badge(IS_EXTENSION ? 'painéis reais' : 'assistido', IS_EXTENSION ? 'ok' : 'neutral')}
        </div>
        <div class="composer-tools">
          <button type="button" class="btn btn-quiet" data-action="open-library">${icon('book', 16)} Modelos</button>
          <button type="button" class="btn btn-quiet" data-action="clear-draft">${icon('x', 15)} Limpar</button>
        </div>
      </div>
      <label class="sr-only" for="prompt-main">Escreva o prompt</label>
      <textarea id="prompt-main" class="composer-input" rows="3" maxlength="${MAX_DRAFT}"
        placeholder="Escreva uma vez. Envie para todos os painéis e compare as respostas.">${workspace.draft}</textarea>
      <div class="composer-foot">
        <span class="composer-hint">${icon('shield', 15)} Nenhuma mensagem sai deste navegador sem você mandar.</span>
        <span class="composer-count" id="draft-count">${workspace.draft.length} / ${number(MAX_DRAFT)}</span>
        <button type="button" class="btn btn-ghost" data-action="copy-prompt">${icon('copy', 16)} Copiar</button>
        ${
          IS_EXTENSION
            ? html`<button type="button" class="btn btn-ghost" data-action="open-compare-page">${icon('columns', 16)} Grade</button>
                <label class="sr-only" for="execution-mode">Modo de execução</label>
                <select id="execution-mode" class="debate-mode" aria-label="Modo de execução" title="Abas usam a sessão real do navegador; painéis embutidos podem ser recusados pelo provedor">
                  <option value="tabs" ${ctx.runtime?.executionMode === 'tabs' ? 'selected' : ''}>Abas orquestradas</option>
                  <option value="embeds" ${ctx.runtime?.executionMode === 'embeds' ? 'selected' : ''}>Painéis embutidos</option>
                </select>
                <button type="button" class="btn btn-ghost" data-action="open-provider-tabs" title="Abre as abas para você entrar na conta">${icon('external', 16)} Abrir abas</button>
                <button type="button" class="btn btn-ghost" data-action="open-grid" title="Abre cada IA em uma janela real, lado a lado (para quem recusa painel)">${icon('columns', 16)} Grade de janelas</button>
                <label class="sr-only" for="debate-mode">Modo de debate</label>
                <select id="debate-mode" class="debate-mode" aria-label="Modo de debate">
                  ${DEBATE_MODES.map((mode) => html`<option value="${mode}">${DEBATE_MODE_LABELS[mode] ?? mode}</option>`)}
                </select>
                <button type="button" class="btn btn-ghost" data-action="start-debate">${icon('sparkle', 16)} Iniciar debate</button>
                <button type="button" class="btn btn-ghost" data-action="start-quick-debate" title="Roda o consenso com 3 IAs operacionais">${icon('sparkle', 16)} Missão rápida (3)</button>
                <button type="button" class="btn btn-light" data-action="ask-panels">${icon('send', 16)} Enviar a todos</button>`
            : ''
        }
        <button type="button" class="btn btn-primary" data-action="create-session">${icon('arrow', 16)} Nova rodada</button>
      </div>
    </section>

    <section class="section debate-panel" id="debate-panel" aria-live="polite" hidden>
      <div class="section-head">
        <div>
          <h2>Debate orquestrado</h2>
          <p id="debate-summary">Aguardando início.</p>
        </div>
        <span id="debate-state" class="frame-status">—</span>
      </div>
      <div class="debate-requirement">
        <label class="sr-only" for="debate-requirement">Acrescentar requisito à missão</label>
        <textarea id="debate-requirement" rows="2" maxlength="2000" placeholder="Acrescentar requisito (vale para os próximos prompts)"></textarea>
        <button type="button" class="btn btn-ghost btn-sm" data-action="add-requirement">Acrescentar requisito</button>
      </div>
      <div class="debate-substitute">
        <select id="substitute-agent" class="select select-sm" aria-label="Participante a substituir" disabled></select>
        <input id="substitute-with" class="input" placeholder="id da IA substituta" aria-label="IA substituta" autocomplete="off" disabled />
        <button type="button" class="btn btn-quiet btn-sm" data-action="substitute-agent" disabled>Substituir</button>
      </div>
      <div class="debate-ask">
        <select id="ask-agent" class="select select-sm" aria-label="IA para a pergunta direcionada" disabled></select>
        <input id="ask-text" class="input" placeholder="pergunta só para esta IA" aria-label="Pergunta direcionada" autocomplete="off" disabled />
        <button type="button" class="btn btn-quiet btn-sm" data-action="ask-agent" disabled>Perguntar</button>
      </div>
      <ol id="debate-chat" class="debate-chat" aria-live="polite"></ol>
      <button type="button" class="btn btn-ghost btn-sm" data-action="copy-master">Copiar Prompt Master</button>
      <ul id="debate-objections" class="debate-objections"></ul>
      <details class="debate-trail">
        <summary>Trilha e síntese</summary>
        <pre id="debate-synthesis"></pre>
      </details>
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

function panelCard(ctx, provider, index) {  const { lastSession, workspace } = ctx;
  const answer = lastSession?.responses?.[provider.id];
  const useTabs = IS_EXTENSION && (ctx.runtime?.executionMode === 'tabs' || ctx.runtime?.tabProviders?.has?.(provider.id) === true);
  const canFrame = IS_EXTENSION && provider.supportIframe && !useTabs;
  const frameStatus = ctx.runtime?.frameStatus?.[provider.id];

  if (useTabs) {
    return html`<article class="panel" data-provider="${provider.id}" data-mode="tabs">
      <div class="panel-top">
        <span class="panel-index">${String(index + 1).padStart(2, '0')}</span>
        ${answer ? badge('respondido', 'ok') : badge('aba orquestrada', 'info')}
        <span class="frame-status ${frameStatus?.tone ?? ''}" data-frame-status="${provider.id}" role="status">
          ${frameStatus?.label ?? 'aguardando envio'}
        </span>
        <button type="button" class="icon-btn icon-btn-sm" data-action="focus-tab" data-id="${provider.id}"
          aria-label="Focar aba de ${provider.name}" title="Focar aba">${icon('external', 14)}</button>
        <button type="button" class="icon-btn icon-btn-sm" data-action="remove-provider" data-id="${provider.id}"
          aria-label="Remover ${provider.name}" title="Remover painel">${icon('x', 14)}</button>
      </div>
      <div class="panel-id compact">
        ${avatar(provider, 'sm')}
        <div>
          <h3>${provider.name}</h3>
          <span>${provider.company} · web</span>
        </div>
      </div>
      <p class="panel-note">${answer ? answer.slice(0, 240) : 'A resposta chega da aba real, com a sua sessão do navegador.'}</p>
      <div class="panel-foot">
        <button type="button" class="btn btn-ghost btn-sm" data-action="focus-tab" data-id="${provider.id}">
          ${icon('external', 15)} Focar aba
        </button>
        <button type="button" class="btn btn-quiet btn-sm" data-action="capture" data-id="${provider.id}">
          ${icon('edit', 15)} ${answer ? 'Editar resposta' : 'Registrar resposta'}
        </button>
      </div>
    </article>`;
  }

  if (canFrame) {
    return html`<article class="panel panel-frame" data-provider="${provider.id}" draggable="true">
      <div class="panel-top" data-drag-handle="true">
        <span class="panel-index">${String(index + 1).padStart(2, '0')}</span>
        ${answer ? badge('respondido', 'ok') : badge('embutido', 'info')}
        <span class="frame-status ${frameStatus?.tone ?? ''}" data-frame-status="${provider.id}" role="status">
          ${frameStatus?.label ?? 'carregando…'}
        </span>
        <button type="button" class="icon-btn icon-btn-sm" data-action="connect-provider" data-id="${provider.id}"
          aria-label="Entrar na conta de ${provider.name}" title="Entrar na conta (abre aba oficial)">${icon('external', 14)}</button>
        <button type="button" class="icon-btn icon-btn-sm" data-action="new-chat" data-id="${provider.id}"
          aria-label="Nova conversa em ${provider.name}" title="Nova conversa">${icon('plus', 14)}</button>
        <button type="button" class="icon-btn icon-btn-sm" data-action="reload-frame" data-id="${provider.id}"
          aria-label="Recarregar ${provider.name}" title="Recarregar">${icon('refresh', 14)}</button>
        <button type="button" class="icon-btn icon-btn-sm" data-action="expand-frame" data-id="${provider.id}"
          aria-label="Expandir ${provider.name}" title="Expandir (Esc volta)">${icon('columns', 14)}</button>
        <a class="icon-btn icon-btn-sm" href="${provider.url}" target="_blank" rel="noopener noreferrer"
          aria-label="Abrir ${provider.name} em aba" title="Abrir original">${icon('external', 14)}</a>
        <button type="button" class="icon-btn icon-btn-sm" data-action="remove-provider" data-id="${provider.id}"
          aria-label="Remover ${provider.name}" title="Remover painel">${icon('x', 14)}</button>
      </div>
      <div class="panel-id compact">
        ${avatar(provider, 'sm')}
        <div>
          <h3>${provider.name}</h3>
          <span>${provider.company} · web</span>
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
      ${IS_EXTENSION ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="focus-tab" data-id="${provider.id}">
        ${icon('external', 15)} Focar aba
      </button>` : ''}
      <button type="button" class="btn btn-quiet btn-sm" data-action="capture" data-id="${provider.id}">
        ${icon('edit', 15)} ${answer ? 'Editar' : 'Registrar'}
      </button>
    </div>
  </article>`;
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
