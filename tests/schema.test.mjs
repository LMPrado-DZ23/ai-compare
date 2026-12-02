import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMITS,
  SCHEMA_VERSION,
  buildExport,
  initialState,
  newId,
  normalizeState,
  parseImport,
  safeHttpsUrl,
  text,
  oneLine,
} from '../src/core/schema.js';

const KNOWN = new Set(['chatgpt', 'claude', 'gemini']);

function normalize(raw, extra = {}) {
  return normalizeState(raw, { knownProviderIds: KNOWN, now: 1_700_000_000_000, ...extra });
}

test('estado inicial é válido e inclui um workspace', () => {
  const state = initialState();
  assert.equal(state.schemaVersion, SCHEMA_VERSION);
  assert.equal(state.workspaces.length, 1);
  assert.deepEqual(state.workspaces[0].providerIds, ['chatgpt', 'claude', 'gemini', 'deepseek']);
  assert.equal(state.settings.theme, 'dark');
  assert.equal(state.activeView, 'workspace');
});

test('normalizeState cria workspace padrão quando o dado é vazio ou inválido', () => {
  for (const raw of [null, undefined, 42, 'x', [], {}]) {
    const { state } = normalize(raw);
    assert.equal(state.workspaces.length, 1);
    assert.ok(state.workspaces[0].createdAt > 0);
  }
  // Ausência de dados é o primeiro acesso, não um erro: não deve gerar alerta.
  for (const raw of [null, undefined, [], {}]) {
    assert.equal(normalize(raw).warnings.length, 0);
  }
  // Dado presente mas inutilizável merece aviso.
  for (const raw of [42, 'x']) {
    assert.ok(normalize(raw).warnings.length >= 1);
  }
});

test('normalizeState limita workspaces, painéis, sessões e respostas', () => {
  const big = {
    workspaces: Array.from({ length: LIMITS.workspaces + 20 }, (_, index) => ({
      id: `ws-${index}`,
      name: `Workspace ${index}`,
      providerIds: ['chatgpt', 'claude', 'gemini', 'inventado', 'chatgpt'],
      sessions: Array.from({ length: LIMITS.sessionsPerWorkspace + 30 }, (_, sessionIndex) => ({
        id: `s-${index}-${sessionIndex}`,
        prompt: 'p'.repeat(LIMITS.prompt + 500),
        responses: Object.fromEntries(
          Array.from({ length: LIMITS.responsesPerSession + 10 }, (_, responseIndex) => [
            ['chatgpt', 'claude', 'gemini'][responseIndex % 3],
            'r'.repeat(LIMITS.response + 100),
          ]),
        ),
      })),
    })),
  };
  const { state } = normalize(big);
  assert.equal(state.workspaces.length, LIMITS.workspaces);
  assert.deepEqual(state.workspaces[0].providerIds, ['chatgpt', 'claude', 'gemini']);
  assert.equal(state.workspaces[0].sessions.length, LIMITS.sessionsPerWorkspace);
  assert.ok(state.workspaces[0].sessions[0].prompt.length <= LIMITS.prompt);
  assert.ok(Object.keys(state.workspaces[0].sessions[0].responses).length <= LIMITS.responsesPerSession);
  for (const value of Object.values(state.workspaces[0].sessions[0].responses)) {
    assert.ok(value.length <= LIMITS.response);
  }
});

test('ids duplicados de workspace são corrigidos e activeId inválido cai no primeiro', () => {
  const { state } = normalize({
    workspaces: [
      { id: 'ws-dup', name: 'A', providerIds: ['chatgpt'], sessions: [] },
      { id: 'ws-dup', name: 'B', providerIds: ['claude'], sessions: [] },
    ],
    activeId: 'nao-existe',
  });
  const ids = state.workspaces.map((workspace) => workspace.id);
  assert.equal(new Set(ids).size, 2);
  assert.equal(state.activeId, ids[0]);
});

test('sessões sem prompt e sem resposta são descartadas', () => {
  const { state } = normalize({
    workspaces: [
      {
        id: 'ws-a',
        name: 'A',
        providerIds: ['chatgpt'],
        sessions: [
          { id: 's1', prompt: '  ', responses: {} },
          { id: 's2', prompt: '', responses: { chatgpt: 'resposta' } },
          { id: 's3', prompt: 'vale', responses: { chatgpt: '  ' } },
        ],
      },
    ],
  });
  assert.equal(state.workspaces[0].sessions.length, 2);
  assert.equal(state.workspaces[0].sessions[0].prompt, '');
  assert.equal(state.workspaces[0].sessions[0].responses.chatgpt, 'resposta');
  assert.equal(state.workspaces[0].sessions[1].prompt, 'vale');
  assert.deepEqual(state.workspaces[0].sessions[1].responses, {});
});

test('safeHttpsUrl aceita apenas HTTPS público', () => {
  const ok = ['https://exemplo.com', 'https://chat.exemplo.ai/app', 'https://sub.dominio.com:443/x'];
  for (const value of ok) assert.ok(safeHttpsUrl(value), value);

  const blocked = [
    'http://exemplo.com',
    'javascript:alert(1)',
    'data:text/html,<script>',
    'https://user:pass@exemplo.com',
    'https://localhost',
    'https://127.0.0.1',
    'https://192.168.0.1',
    'https://servidor.local',
    'https://exemplo.com:8443',
    'exemplo.com',
    '',
    null,
    42,
  ];
  for (const value of blocked) assert.equal(safeHttpsUrl(value), null, String(value));
});

test('provedor personalizado inválido é descartado, válido é normalizado', () => {
  const { state, warnings } = normalize({
    customProviders: [
      { name: 'Bom', url: 'https://bom.example.com' },
      { name: 'Ruim', url: 'http://inseguro.example.com' },
      { name: '', url: 'https://sem-nome.example.com' },
    ],
    workspaces: [{ id: 'ws-a', name: 'A', providerIds: [], sessions: [] }],
  });
  assert.equal(state.customProviders.length, 1);
  assert.equal(state.customProviders[0].category, 'custom');
  assert.equal(state.customProviders[0].initial, 'B');
  assert.match(state.customProviders[0].id, /^custom-/);
  assert.ok(warnings.some((warning) => warning.includes('personalizados')));
});

test('texto é truncado e normalizado sem NUL', () => {
  assert.equal(text('a\r\nb', 10), 'a\nb');
  assert.equal(text('a\u0000b', 10), 'ab');
  assert.equal(text('x'.repeat(50), 10).length, 10);
  assert.equal(text(null, 10), '');
  assert.equal(oneLine('  nome   com   espaços  ', 100), 'nome com espaços');
});

test('buildExport inclui metadados e pode omitir a biblioteca', () => {
  const state = initialState();
  state.library.push({ id: 'tpl-1', title: 'T', group: 'G', prompt: 'P' });
  const full = buildExport(state, { now: 1_700_000_000_000 });
  assert.equal(full.app, 'dz23-ai-compare');
  assert.equal(full.schemaVersion, SCHEMA_VERSION);
  assert.equal(full.exportedAt, new Date(1_700_000_000_000).toISOString());
  assert.equal(full.library.length, 1);
  assert.equal(buildExport(state, { includeLibrary: false }).library.length, 0);
});

test('parseImport aceita exportação atual e preserva o conteúdo', () => {
  const state = initialState();
  state.workspaces[0].sessions.push({
    id: 'sessao-1',
    createdAt: 1_700_000_000_000,
    prompt: 'qual a melhor arquitetura?',
    responses: { chatgpt: 'monolito', claude: 'modular' },
  });
  const json = JSON.stringify(buildExport(state));
  const { state: imported, warnings } = parseImport(json, { knownProviderIds: KNOWN });
  assert.equal(imported.workspaces[0].sessions.length, 1);
  assert.equal(imported.workspaces[0].sessions[0].responses.claude, 'modular');
  assert.equal(warnings.length, 0);
});

test('parseImport converte backup legado v1', () => {
  const legacy = {
    version: 1,
    theme: 'light',
    workspaces: [
      {
        id: 'ws-old',
        name: 'Antigo',
        description: 'v1',
        createdAt: 1_600_000_000_000,
        providerIds: ['chatgpt', 'claude'],
        draft: 'rascunho',
        sessions: [{ id: 'old-1', createdAt: 1_600_000_000_000, prompt: 'p', responses: { chatgpt: 'r' } }],
      },
    ],
    library: [{ id: 'x', title: 'Meu', group: 'Pessoal', prompt: 'texto' }],
    customProviders: [],
  };
  const { state, warnings } = parseImport(JSON.stringify(legacy), { knownProviderIds: KNOWN });
  assert.equal(state.workspaces[0].name, 'Antigo');
  assert.equal(state.workspaces[0].sessions.length, 1);
  assert.equal(state.library.length, 1);
  assert.ok(warnings.some((warning) => warning.includes('v1')));
  assert.equal(state.settings.theme, 'light');
});

test('parseImport rejeita formatos desconhecidos e JSON inválido', () => {
  assert.throws(() => parseImport('{'), /JSON válido/);
  assert.throws(() => parseImport('null'), /formato desconhecido/i);
  assert.throws(() => parseImport(JSON.stringify({ version: 99, workspaces: [] })), /incompatível/);
  assert.throws(() => parseImport(JSON.stringify({ schemaVersion: 2 })), /incompatível/);
});

test('importação remove propriedades não previstas (sem prototype pollution)', () => {
  const payload = {
    schemaVersion: 2,
    workspaces: [
      {
        id: 'ws-a',
        name: 'A',
        providerIds: ['chatgpt'],
        sessions: [],
        __proto__: { polluted: true },
        extra: 'x',
      },
    ],
    __proto__: { polluted: true },
  };
  const { state } = normalize(payload);
  assert.equal(state.polluted, undefined);
  assert.equal(state.workspaces[0].extra, undefined);
  assert.equal({}.polluted, undefined);
});

test('newId gera ids com prefixo e caracteres seguros', () => {
  const id = newId('ws');
  assert.match(id, /^ws-[a-z0-9]+$/);
  assert.notEqual(id, newId('ws'));
});
