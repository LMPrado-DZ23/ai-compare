import { PROVIDERS } from '../data/providers.js';

export function providersOf(state) {
  return [...PROVIDERS, ...state.customProviders];
}

export function providerById(state, id) {
  return providersOf(state).find((provider) => provider.id === id) ?? null;
}

export function workspaceOf(state) {
  return state.workspaces.find((workspace) => workspace.id === state.activeId) ?? state.workspaces[0];
}

export function sessionOf(workspace, sessionId) {
  if (!workspace) return null;
  return workspace.sessions.find((session) => session.id === sessionId) ?? workspace.sessions.at(-1) ?? null;
}

export function answeredCount(session) {
  if (!session) return 0;
  return Object.values(session.responses ?? {}).filter((value) => value.trim()).length;
}

export function workspaceCounts(workspace) {
  const sessions = workspace?.sessions ?? [];
  const answers = sessions.reduce((total, session) => total + answeredCount(session), 0);
  return {
    panels: workspace?.providerIds.length ?? 0,
    sessions: sessions.length,
    answers,
  };
}

/** Sessões de todos os workspaces, ordenadas da mais recente para a mais antiga. */
export function allSessions(state) {
  return state.workspaces
    .flatMap((workspace) =>
      workspace.sessions.map((session) => ({
        ...session,
        workspaceId: workspace.id,
        workspaceName: workspace.name,
      })),
    )
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function matchesSearch(session, query) {
  const term = String(query ?? '').trim().toLowerCase();
  if (!term) return true;
  return [session.prompt, ...Object.values(session.responses ?? {})]
    .join(' ')
    .toLowerCase()
    .includes(term);
}
