import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Smoke de módulos: garante que cada arquivo de `src/` importa sem erro.
 * Pega imports ausentes e acesso a DOM em tempo de carga — os defeitos que o
 * `node --check` não vê.
 */
const MODULES = [
  '../src/lib/dom.js',
  '../src/lib/icons.js',
  '../src/lib/format.js',
  '../src/lib/download.js',
  '../src/state/store.js',
  '../src/core/schema.js',
  '../src/core/storage.js',
  '../src/core/consensus.js',
  '../src/core/gateway-client.js',
  '../src/data/providers.js',
  '../src/data/templates.js',
  '../src/data/policy.js',
  '../src/ui/context.js',
  '../src/ui/components.js',
  '../src/ui/views/workspace.js',
  '../src/ui/views/compare.js',
  '../src/ui/views/consensus.js',
  '../src/ui/views/meta.js',
  '../src/app.js',
];

for (const path of MODULES) {
  test(`importa sem erro: ${path}`, async () => {
    const module = await import(path);
    assert.ok(module, `módulo vazio: ${path}`);
  });
}

test('as vistas renderizam HTML a partir de um estado real', async () => {
  const { initialState } = await import('../src/core/schema.js');
  const { renderWorkspace } = await import('../src/ui/views/workspace.js');
  const { renderCompare } = await import('../src/ui/views/compare.js');
  const { renderConsensus } = await import('../src/ui/views/consensus.js');
  const { renderHistory, renderDirectory, renderLibrary, renderSettings } = await import('../src/ui/views/meta.js');
  const { PROVIDERS } = await import('../src/data/providers.js');

  const state = initialState();
  const workspace = state.workspaces[0];
  const ctx = {
    state,
    workspace,
    settings: state.settings,
    allProviders: PROVIDERS,
    lastSession: null,
    mission: null,
    storage: { mode: 'idb', estimate: null },
    runtime: {
      search: '',
      providerFilter: 'all',
      sessionId: null,
      providers: [],
      assignments: {},
      runs: {},
      busy: false,
      version: '3.0.0',
    },
  };

  for (const render of [
    renderWorkspace,
    renderCompare,
    renderConsensus,
    renderHistory,
    renderDirectory,
    renderLibrary,
    renderSettings,
  ]) {
    const output = String(render(ctx));
    assert.ok(output.length > 200, `${render.name} gerou saída vazia`);
    assert.ok(!output.includes('undefined'), `${render.name} vazou "undefined"`);
    assert.ok(!output.includes('[object Object]'), `${render.name} vazou objeto`);
    assert.ok(!/\bstyle=/.test(output), `${render.name} usa estilo inline`);
  }
});

test('vista de workspace escapa nome malicioso', async () => {
  const { initialState } = await import('../src/core/schema.js');
  const { renderWorkspace } = await import('../src/ui/views/workspace.js');
  const { PROVIDERS } = await import('../src/data/providers.js');
  const state = initialState();
  state.workspaces[0].name = '<img src=x onerror=alert(1)>';
  const output = String(
    renderWorkspace({
      state,
      workspace: state.workspaces[0],
      settings: state.settings,
      allProviders: PROVIDERS,
      lastSession: null,
      mission: null,
      storage: { mode: 'idb' },
      runtime: { search: '', providerFilter: 'all', sessionId: null, providers: [], assignments: {}, runs: {} },
    }),
  );
  assert.ok(!output.includes('<img src=x'), 'nome não foi escapado');
  assert.ok(output.includes('&lt;img'));
});
