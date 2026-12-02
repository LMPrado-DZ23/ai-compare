import { html } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import { formatDateTime, number, relativeTime, truncate } from '../../lib/format.js';
import { allSessions, answeredCount, matchesSearch, providersOf } from '../context.js';
import { avatar, badge } from '../components.js';
import { compatibilityFor } from '../../data/compatibility.js';
import { authFor, isFreeTier } from '../../data/auth.js';
import { CATEGORIES, PROVIDERS } from '../../data/providers.js';
import { PROMPT_PACKS, TEMPLATES } from '../../data/templates.js';
import { CONNECTION_STATES, connectionLabel } from '../../core/connections.js';

/**
 * Minhas conexões: estado real por provedor, com verificação e login oficial.
 * Iframe carregado não é sessão; por isso o estado vem de sonda de aba.
 */
export function connectionsSection(ctx) {
  const { runtime, state } = ctx;
  const providers = providersOf(state);
  const connections = runtime.connections ?? {};
  const operational = providers.filter((provider) => CONNECTION_STATES[connections[provider.id]?.state]?.operational).length;
  return html`<section class="section connections" id="connections" aria-labelledby="connections-title">
    <div class="section-head">
      <div>
        <h2 id="connections-title">Minhas conexões</h2>
        <p>${number(operational)} de ${number(providers.length)} prontas para o orquestrador. Estado vem da aba real, não do iframe.</p>
      </div>
      <button type="button" class="btn btn-primary" data-action="check-connections">${icon('refresh', 16)} Verificar todas</button>
    </div>
    <ul class="connection-list">
      ${providers.map((provider) => {
        const entry = connections[provider.id];
        const stateId = entry?.state ?? 'untested';
        const meta = CONNECTION_STATES[stateId] ?? CONNECTION_STATES.untested;
        const checked = entry?.checkedAt ? relativeTime(entry.checkedAt) : 'nunca';
        const needsLogin = stateId === 'login' || stateId === 'expired';
        return html`<li class="connection-row" data-connection="${provider.id}" data-state="${stateId}">
          ${avatar(provider, 'sm')}
          <div class="connection-id">
            <strong>${provider.name}</strong>
            <span>${provider.company}${provider.supportIframe ? '' : ' · só em aba'}${authFor(provider.id) === 'none' ? ' · sem login' : ''}</span>
          </div>
          <span class="connection-state ${meta.tone}" data-connection-state="${provider.id}">${connectionLabel(entry)}</span>
          <span class="connection-detail">${entry?.detail ?? 'ainda não verificado'}</span>
          <span class="connection-time">${checked}</span>
          <div class="connection-actions">
            <button type="button" class="btn btn-quiet btn-sm" data-action="check-connection" data-id="${provider.id}">Verificar</button>
            <button type="button" class="btn btn-quiet btn-sm" data-action="test-connection" data-id="${provider.id}">Testar envio</button>
            ${needsLogin ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="connect-provider" data-id="${provider.id}">Conectar</button>` : ''}
            <a class="btn btn-ghost btn-sm" href="${provider.url}" target="_blank" rel="noopener noreferrer">Abrir</a>
          </div>
        </li>`;
      })}
    </ul>
  </section>`;
}

/* ------------------------------------------------------------------ *
 * Histórico
 * ------------------------------------------------------------------ */

export function renderHistory(ctx) {
  const { state, runtime } = ctx;
  const sessions = allSessions(state).filter(
    (session) =>
      (!runtime.historyWorkspace || session.workspaceId === runtime.historyWorkspace) &&
      matchesSearch(session, runtime.search),
  );

  return html`<section class="view view-history">
    <header class="page-head">
      <div>
        <span class="eyebrow">Seu registro</span>
        <h1>Histórico</h1>
        <p>${number(allSessions(state).length)} rodadas salvas neste dispositivo.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-ghost" data-action="export-data">${icon('download', 16)} Exportar dados</button>
      </div>
    </header>

    <div class="toolbar">
      <div class="search-field">
        ${icon('search', 17)}
        <input id="history-search" type="search" placeholder="Pesquisar em prompts e respostas…" value="${runtime.search}"
          aria-label="Pesquisar histórico" data-filter-target="history-list" autocomplete="off" />
      </div>
      <label class="select-wrap">
        <span class="sr-only">Filtrar por workspace</span>
        <select class="select" data-action="filter-history-workspace">
          <option value="">Todos os workspaces</option>
          ${state.workspaces.map(
            (workspace) => html`<option value="${workspace.id}" ${runtime.historyWorkspace === workspace.id ? 'selected' : ''}>${workspace.name}</option>`,
          )}
        </select>
      </label>
    </div>

    <div class="list" id="history-list">
      ${sessions.length
        ? sessions.slice(0, 200).map(
            (session) => html`<article class="list-row" data-search="${`${session.prompt} ${Object.values(session.responses ?? {}).join(' ')}`.toLowerCase()}">
              <div class="list-icon">${icon('message', 18)}</div>
              <div class="list-main">
                <span class="list-meta">${session.workspaceName} · ${formatDateTime(session.createdAt)} · ${relativeTime(session.createdAt)}</span>
                <h3>${truncate(session.prompt || 'Rodada sem prompt', 180)}</h3>
                <span class="list-sub">${answeredCount(session)} respostas registradas</span>
              </div>
              <div class="list-actions">
                <button type="button" class="icon-btn" data-action="copy-session-prompt" data-session="${session.id}" data-ws="${session.workspaceId}" title="Copiar prompt" aria-label="Copiar prompt">${icon('copy', 16)}</button>
                <button type="button" class="icon-btn" data-action="open-session" data-session="${session.id}" data-ws="${session.workspaceId}" title="Ver comparação" aria-label="Ver comparação">${icon('chevron', 17)}</button>
                <button type="button" class="icon-btn icon-btn-danger" data-action="delete-session" data-session="${session.id}" data-ws="${session.workspaceId}" title="Excluir rodada" aria-label="Excluir rodada">${icon('trash', 16)}</button>
              </div>
            </article>`,
          )
        : html`<div class="empty-inline">${icon('clock', 24)}<p>Nenhuma rodada encontrada com esse filtro.</p></div>`}
    </div>
  </section>`;
}

/* ------------------------------------------------------------------ *
 * Diretório
 * ------------------------------------------------------------------ */

export function renderDirectory(ctx) {
  const { state, workspace, runtime } = ctx;
  const filter = runtime.providerFilter ?? 'all';
  const query = (runtime.search ?? '').trim().toLowerCase();
  const all = providersOf(state);
  const visible = all.filter(
    (provider) =>
      (filter === 'all' || provider.category === filter) &&
      (!query || `${provider.name} ${provider.company}`.toLowerCase().includes(query)),
  );

  return html`<section class="view view-directory">
    <header class="page-head">
      <div>
        <span class="eyebrow">Ecossistema</span>
        <h1>Diretório de IAs</h1>
        <p>${number(all.length)} serviços oficiais. Os links abrem no site do provedor.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-ghost" data-action="export-catalog">${icon('download', 16)} Exportar</button>
        <button type="button" class="btn btn-ghost" data-action="import-catalog">${icon('upload', 16)} Importar</button>
        <button type="button" class="btn btn-primary" data-action="new-custom-provider">${icon('plus', 16)} Provedor personalizado</button>
      </div>
    </header>

    ${connectionsSection(ctx)}

    <div class="toolbar">
      <div class="search-field">
        ${icon('search', 17)}
        <input id="directory-search" type="search" placeholder="Buscar por nome ou empresa…" value="${runtime.search}"
          aria-label="Buscar provedores" data-filter-target="directory-grid" autocomplete="off" />
      </div>
      <div class="chips" role="group" aria-label="Filtrar por categoria">
        ${[{ id: 'all', label: 'Todos' }, ...CATEGORIES.filter((category) => category.id !== 'custom')].map(
          (category) => html`<button type="button" class="chip ${filter === category.id ? 'is-on' : ''}"
            data-action="filter-providers" data-filter="${category.id}">${category.label}</button>`,
        )}
      </div>
    </div>

    <div class="chips directory-filters" role="group" aria-label="Filtrar por acesso">
      <button type="button" class="chip is-on" data-directory-filter="all" aria-pressed="true">Todas as IAs</button>
      <button type="button" class="chip" data-directory-filter="no-login" aria-pressed="false">Sem login</button>
      <button type="button" class="chip" data-directory-filter="free" aria-pressed="false">Gratuitas</button>
      <button type="button" class="chip" data-directory-filter="connected" aria-pressed="false">Minhas IAs</button>
      <button type="button" class="chip" data-directory-filter="api" aria-pressed="false">Por API</button>
      <button type="button" class="chip" data-directory-filter="local" aria-pressed="false">Locais</button>
    </div>

    <div class="directory-grid" id="directory-grid">
      ${visible.map((provider) => {
        const added = workspace.providerIds.includes(provider.id);
        const compat = compatibilityFor(provider.id);
        const iframeLabel =
          compat?.iframe === 'verified'
            ? 'iframe testado'
            : compat?.iframe === 'unavailable'
              ? 'só em aba'
              : 'iframe não testado';
        const iframeTone = compat?.iframe === 'verified' ? 'ok' : compat?.iframe === 'unavailable' ? 'neutral' : 'info';
        return html`<article class="directory-card" data-search="${`${provider.name} ${provider.company}`.toLowerCase()}" data-auth="${authFor(provider.id)}" data-category="${provider.category}" data-free="${isFreeTier(provider.id) ? '1' : '0'}" data-connected="${added ? '1' : '0'}" data-api="${provider.api ? '1' : '0'}">
          <header class="directory-head">
            ${avatar(provider)}
            <div>
              <h3>${provider.name}</h3>
              <span>${provider.company}</span>
            </div>
            <a class="icon-btn" href="${provider.url}" target="_blank" rel="noopener noreferrer" aria-label="Abrir ${provider.name}" title="Abrir">${icon('external', 16)}</a>
          </header>
          <footer class="directory-foot">
            ${badge(categoryName(provider.category), 'neutral')}
            ${badge(iframeLabel, iframeTone)}
            ${badge(compat?.modality ?? 'web', 'neutral')}
            <button type="button" class="btn btn-quiet btn-sm" data-action="toggle-provider" data-id="${provider.id}">
              ${icon(added ? 'check' : 'plus', 15)} ${added ? 'No workspace' : 'Adicionar'}
            </button>
            ${
              provider.category === 'custom'
                ? html`<button type="button" class="icon-btn icon-btn-sm" data-action="remove-custom-provider" data-id="${provider.id}"
                    aria-label="Remover ${provider.name} do catálogo" title="Remover do catálogo">${icon('x', 14)}</button>`
                : ''
            }
          </footer>
        </article>`;
      })}
      ${visible.length ? '' : html`<div class="empty-inline">${icon('search', 24)}<p>Nenhum provedor com esse filtro.</p></div>`}
    </div>
  </section>`;
}

function categoryName(id) {
  return CATEGORIES.find((category) => category.id === id)?.label ?? 'Serviço';
}

/* ------------------------------------------------------------------ *
 * Biblioteca de prompts
 * ------------------------------------------------------------------ */

export function renderLibrary(ctx) {
  const { state } = ctx;
  return html`<section class="view view-library">
    <header class="page-head">
      <div>
        <span class="eyebrow">Produtividade</span>
        <h1>Biblioteca</h1>
        <p>Modos de raciocínio e modelos prontos. Aplicar envia o texto para o prompt do workspace.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-primary" data-action="new-template">${icon('plus', 16)} Novo modelo</button>
      </div>
    </header>

    <section class="section">
      <div class="section-head">
        <div>
          <h2>Modos de raciocínio</h2>
          <p>${number(PROMPT_PACKS.length)} enquadramentos para forçar a IA a pensar melhor antes de responder.</p>
        </div>
      </div>
      <div class="card-grid">
        ${PROMPT_PACKS.map(
          (pack) => html`<article class="prompt-card">
            <div class="prompt-icon">${icon(pack.icon ?? 'sparkle', 20)}</div>
            <div class="prompt-main">
              <span class="eyebrow">${pack.group}</span>
              <h3>${pack.title}</h3>
              <p>${pack.summary}</p>
            </div>
            <div class="prompt-actions">
              <button type="button" class="btn btn-quiet btn-sm" data-action="copy-pack" data-id="${pack.id}">${icon('copy', 15)} Copiar</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="apply-pack" data-id="${pack.id}">${icon('arrow', 15)} Usar</button>
            </div>
          </article>`,
        )}
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <div>
          <h2>Modelos embarcados</h2>
          <p>Tarefas recorrentes com critério de entrega embutido.</p>
        </div>
      </div>
      <div class="card-grid">
        ${TEMPLATES.map(
          (template) => html`<article class="prompt-card">
            <div class="prompt-icon">${icon(iconForGroup(template.group), 20)}</div>
            <div class="prompt-main">
              <span class="eyebrow">${template.group}</span>
              <h3>${template.title}</h3>
              <p>${truncate(template.prompt, 150)}</p>
            </div>
            <div class="prompt-actions">
              <button type="button" class="btn btn-quiet btn-sm" data-action="copy-template" data-id="${template.id}">${icon('copy', 15)} Copiar</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="apply-template" data-id="${template.id}">${icon('arrow', 15)} Usar</button>
            </div>
          </article>`,
        )}
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <div>
          <h2>Seus modelos</h2>
          <p>${state.library.length ? `${number(state.library.length)} salvos neste dispositivo.` : 'Nada salvo ainda.'}</p>
        </div>
      </div>
      ${state.library.length
        ? html`<div class="card-grid">
            ${state.library.map(
              (template) => html`<article class="prompt-card">
                <div class="prompt-icon">${icon('star', 20)}</div>
                <div class="prompt-main">
                  <span class="eyebrow">${template.group}</span>
                  <h3>${template.title}</h3>
                  <p>${truncate(template.prompt, 150)}</p>
                </div>
                <div class="prompt-actions">
                  <button type="button" class="btn btn-quiet btn-sm" data-action="copy-template" data-id="${template.id}">${icon('copy', 15)} Copiar</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-action="apply-template" data-id="${template.id}">${icon('arrow', 15)} Usar</button>
                  <button type="button" class="icon-btn icon-btn-danger" data-action="delete-template" data-id="${template.id}" aria-label="Excluir modelo">${icon('trash', 15)}</button>
                </div>
              </article>`,
            )}
          </div>`
        : html`<div class="empty-inline">${icon('book', 24)}<p>Crie um modelo para reutilizar prompts longos.</p></div>`}
    </section>
  </section>`;
}

function iconForGroup(group) {
  return (
    {
      Engenharia: 'code',
      Design: 'compass',
      Estratégia: 'scale',
      Segurança: 'shield',
      Produtividade: 'zap',
      Conteúdo: 'file',
      Aprendizado: 'book',
    }[group] ?? 'sparkle'
  );
}

/* ------------------------------------------------------------------ *
 * Configurações
 * ------------------------------------------------------------------ */

export function renderSettings(ctx) {
  const { state, runtime, storage } = ctx;
  const settings = state.settings;
  const estimate = storage?.estimate;

  return html`<section class="view view-settings">
    <header class="page-head">
      <div>
        <span class="eyebrow">Preferências</span>
        <h1>Configurações</h1>
        <p>Aparência, gateway de IA e seus dados.</p>
      </div>
    </header>

    ${connectionsSection(ctx)}

    <section class="settings-card">
      <div class="settings-head">
        <div class="settings-icon" aria-hidden="true">**</div>
        <div>
          <h2>Chaves de API</h2>
          <p>Cifradas localmente (AES-GCM + PBKDF2). Nunca saem do navegador.</p>
        </div>
      </div>
      <div class="settings-row">
        <div>
          <strong>Senha local do cofre</strong>
          <span>Protege as chaves; não é enviada a nenhum servidor. Mínimo de 8 caracteres.</span>
        </div>
        <div class="row-actions">
          <input type="password" id="key-password" autocomplete="current-password" placeholder="Senha do cofre" />
          <button type="button" class="btn" data-action="keys-unlock">Desbloquear</button>
          <button type="button" class="btn btn-ghost" data-action="keys-lock">Bloquear</button>
        </div>
      </div>
      ${runtime.keyStore?.unlocked
        ? html`<div class="settings-row">
            <div>
              <strong>Chaves salvas</strong>
              <span>${runtime.keyStore.list().length ? runtime.keyStore.list().join(', ') : 'nenhuma chave salva'}</span>
            </div>
            <div class="row-actions">
              <button type="button" class="btn btn-danger" data-action="keys-wipe">Apagar todas</button>
            </div>
          </div>
          <div class="settings-row">
            <div>
              <strong>Apagar todas as chaves</strong>
              <span>Remove o cofre deste navegador. Não há como recuperar depois.</span>
            </div>
            <div></div>
          </div>`
        : html`<div class="settings-row">
            <div>
              <strong>Cofre bloqueado</strong>
              <span>Informe a senha e salve a primeira chave para criar o cofre; depois use Desbloquear.</span>
            </div>
          </div>`}
      <div class="settings-row">
        <div>
          <strong>Adicionar ou substituir chave</strong>
          <span>Salvar com o cofre fechado cria o cofre com a senha informada acima.</span>
        </div>
        <div class="row-actions">
          <select id="key-provider" aria-label="Provedor">
            ${['openrouter', 'groq', 'cerebras', 'mistral', 'deepseek', 'openai', 'anthropic', 'gemini'].map(
              (id) => html`<option value="${id}">${id}</option>`,
            )}
          </select>
          <input type="password" id="key-secret" autocomplete="off" placeholder="Cole a chave do provedor" />
          <button type="button" class="btn" data-action="keys-save">Salvar</button>
        </div>
      </div>
    </section>

    <section class="settings-card">
      <div class="settings-head">
        <div class="settings-icon">${icon('sun', 20)}</div>
        <div>
          <h2>Aparência</h2>
          <p>Tema e densidade da interface.</p>
        </div>
      </div>
      <div class="settings-row">
        <div>
          <strong>Tema</strong>
          <span>Seguir o sistema evita surpresa ao trocar de ambiente.</span>
        </div>
        <div class="segmented" role="group" aria-label="Tema">
          ${[
            ['dark', 'Escuro', 'moon'],
            ['light', 'Claro', 'sun'],
            ['system', 'Sistema', 'cpu'],
          ].map(
            ([value, label, iconName]) => html`<button type="button" class="segmented-btn ${settings.theme === value ? 'is-on' : ''}"
              data-action="set-theme" data-theme="${value}" aria-pressed="${settings.theme === value ? 'true' : 'false'}">${icon(iconName, 15)} ${label}</button>`,
          )}
        </div>
      </div>
      <div class="settings-row">
        <div>
          <strong>Densidade compacta</strong>
          <span>Mais itens visíveis em telas pequenas.</span>
        </div>
        <label class="switch">
          <input type="checkbox" data-action="toggle-compact" ${settings.compact ? 'checked' : ''} />
          <span class="switch-track" aria-hidden="true"></span>
          <span class="sr-only">Densidade compacta</span>
        </label>
      </div>
      <div class="settings-row">
        <div>
          <strong>Reduzir movimento</strong>
          <span>Desliga transições e animações.</span>
        </div>
        <label class="switch">
          <input type="checkbox" data-action="toggle-motion" ${settings.reduceMotion ? 'checked' : ''} />
          <span class="switch-track" aria-hidden="true"></span>
          <span class="sr-only">Reduzir movimento</span>
        </label>
      </div>
    </section>

    <section class="settings-card">
      <div class="settings-head">
        <div class="settings-icon">${icon('cpu', 20)}</div>
        <div>
          <h2>Gateway de IA</h2>
          <p>Execução paralela opcional. As chaves ficam no servidor; o token fica só nesta aba.</p>
        </div>
      </div>
      <div class="settings-row">
        <div>
          <strong>Token de acesso</strong>
          <span>${gatewayStatusLabel(runtime)}</span>
        </div>
        <div class="row-actions">
          <button type="button" class="btn btn-ghost" data-action="open-gateway">
            ${icon('key', 15)} ${runtime.gateway?.status === 'configured' ? (runtime.providers.length ? 'Gerenciar' : 'Conectar') : 'Ver status'}
          </button>
          ${runtime.providers.length ? html`<button type="button" class="btn btn-quiet" data-action="forget-gateway">Esquecer</button>` : ''}
        </div>
      </div>
      <p class="settings-note">${icon('info', 15)} ${
        runtime.gateway?.status === 'configured'
          ? 'O token é do operador, não do provedor. Marcando “lembrar”, ele fica no localStorage deste navegador.'
          : 'Este deploy não tem gateway configurado. O site funciona no modo assistido; para ligar a execução automática, defina DZ23_ACCESS_TOKEN e uma chave de provedor na Vercel.'
      }</p>
    </section>

    <section class="settings-card">
      <div class="settings-head">
        <div class="settings-icon">${icon('download', 20)}</div>
        <div>
          <h2>Seus dados</h2>
          <p>${storageLabel(storage?.mode)}${estimate?.usage ? ` · ${Math.round(estimate.usage / 1024)} KB usados` : ''}</p>
        </div>
      </div>
      <div class="settings-row">
        <div>
          <strong>Backup</strong>
          <span>Exporte um JSON com workspaces, respostas e modelos.</span>
        </div>
        <div class="row-actions">
          <button type="button" class="btn btn-ghost" data-action="export-data">${icon('download', 15)} Exportar</button>
          <button type="button" class="btn btn-quiet" data-action="import-data">${icon('upload', 15)} Importar</button>
        </div>
      </div>
      <div class="settings-row">
        <div>
          <strong>Apagar tudo</strong>
          <span>Remove workspaces, respostas e modelos deste navegador.</span>
        </div>
        <button type="button" class="btn btn-danger-ghost" data-action="reset-data">${icon('trash', 15)} Apagar dados</button>
      </div>
    </section>

    <section class="settings-card">
      <div class="settings-head">
        <div class="settings-icon">${icon('terminal', 20)}</div>
        <div>
          <h2>Atalhos</h2>
          <p>Funciona com Ctrl ou ⌘.</p>
        </div>
      </div>
      <div class="shortcuts">
        ${[
          ['K', 'Abrir paleta de comandos'],
          ['1…7', 'Trocar de vista'],
          ['Enter', 'Criar rodada (no prompt)'],
          ['Esc', 'Fechar diálogo'],
        ].map(
          ([keys, label]) => html`<div class="shortcut"><kbd>${keys}</kbd><span>${label}</span></div>`,
        )}
      </div>
    </section>

    <section class="settings-card">
      <div class="settings-head">
        <div class="settings-icon">${icon('globe', 20)}</div>
        <div>
          <h2>Extensão do navegador</h2>
          <p>Leve o catálogo e o prompt para a barra do Chrome ou Edge.</p>
        </div>
      </div>
      <div class="settings-row">
        <div>
          <strong>Instalar</strong>
          <span>Baixe o ZIP, extraia e carregue em chrome://extensions com o Modo do desenvolvedor ativo.</span>
        </div>
        <a class="btn btn-ghost" href="https://github.com/LMPrado-DZ23/ai-compare/releases/latest" target="_blank" rel="noopener noreferrer">
          ${icon('download', 15)} Baixar extensão
        </a>
      </div>
    </section>

    <section class="settings-card">
      <div class="settings-head">
        <div class="settings-icon">${icon('shield', 20)}</div>
        <div>
          <h2>Privacidade</h2>
          <p>Sem conta, sem rastreamento, sem analytics.</p>
        </div>
      </div>
      <ul class="check-list">
        <li>${icon('check', 15)} Prompts e respostas ficam neste navegador.</li>
        <li>${icon('check', 15)} Nenhum cookie de rastreamento é criado.</li>
        <li>${icon('check', 15)} Chats externos abrem com a sua sessão oficial.</li>
        <li>${icon('check', 15)} Sem gateway conectado, nada sai do dispositivo.</li>
      </ul>
    </section>

    <p class="about-line">
      DZ23 AI Compare v${runtime.version} · ${number(PROVIDERS.length)} provedores no catálogo ·
      <a href="https://github.com/LMPrado-DZ23/ai-compare" target="_blank" rel="noopener noreferrer">código aberto (MIT)</a>
    </p>
  </section>`;
}

function storageLabel(mode) {
  return (
    {
      idb: 'Dados no IndexedDB deste navegador',
      local: 'Dados no armazenamento local (modo de compatibilidade)',
      memory: 'Armazenamento indisponível: dados só nesta aba',
    }[mode] ?? 'Armazenamento desconhecido'
  );
}

function gatewayStatusLabel(runtime) {
  if (runtime.providers.length) return `${runtime.providers.length} modelos disponíveis nesta sessão`;
  if (runtime.gateway?.status === 'configured') return 'Gateway ativo: informe o token para conectar';
  if (runtime.gateway?.status === 'unavailable') return 'Sem API neste host: modo assistido';
  return 'Gateway não configurado neste deploy (modo assistido)';
}
