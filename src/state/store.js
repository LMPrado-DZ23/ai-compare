/**
 * Store mínimo: estado imutável + assinantes.
 * Ações específicas vivem em `src/app.js`; aqui só o transporte.
 */
export function createStore(initialState) {
  let state = initialState;
  const listeners = new Set();

  function notify(reason) {
    for (const listener of listeners) {
      try {
        listener(state, reason);
      } catch (error) {
        console.error('[store] listener falhou', error);
      }
    }
  }

  return {
    getState() {
      return state;
    },
    setState(next, reason = 'set') {
      if (next === state) return;
      state = next;
      notify(reason);
    },
    /** @param {(state:any) => any} updater */
    update(updater, reason = 'update') {
      const next = updater(state);
      if (next === undefined || next === state) return;
      state = next;
      notify(reason);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Helpers imutáveis usados pelas ações. */
export function withWorkspace(state, workspaceId, patch) {
  return {
    ...state,
    workspaces: state.workspaces.map((workspace) =>
      workspace.id === workspaceId ? { ...workspace, ...patch, updatedAt: Date.now() } : workspace,
    ),
  };
}

export function currentWorkspace(state) {
  return state.workspaces.find((workspace) => workspace.id === state.activeId) ?? state.workspaces[0];
}

export function viewSession(workspace, sessionId) {
  if (!workspace) return null;
  return workspace.sessions.find((session) => session.id === sessionId) ?? workspace.sessions.at(-1) ?? null;
}
