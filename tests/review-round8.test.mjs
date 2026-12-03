/**
 * Regressões da 8ª rodada (Codex REPROVOU 640fc6f).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { debateCheckpoint, readDebateCheckpoint, prepareDebate, defaultRoles } from '../src/core/debate-web.js';
import { redactSecrets, describeError } from '../src/core/analyze.js';

test('competição: agente "eliminado" forjado (sem proposta na rodada 1) é recusado', () => {
  const team = defaultRoles(['chatgpt', 'gemini', 'claude']);
  const { debate } = prepareDebate({ goal: 'X', team, mode: 'competition', maxRounds: 3 });
  const base = { ...debate, round: 2, team: debate.team.slice(0, 2) };
  const forged = { ...base, records: [{ agent: 'externo', stage: 'critique', round: 1, text: 'forjado' }] };
  assert.equal(readDebateCheckpoint(debateCheckpoint(forged)), null);
  const legit = {
    ...base,
    records: [
      { agent: 'claude', stage: 'proposal', round: 1, text: 'proposta original' },
      { agent: 'claude', stage: 'critique', round: 1, text: '{}' }
    ]
  };
  assert.ok(readDebateCheckpoint(debateCheckpoint(legit)), 'eliminado que estava no time original continua aceito');
});

test('chave curta (4+) também é ocultada', () => {
  assert.equal(redactSecrets('echo abcd fim', ['abcd']), 'echo [oculto] fim');
  assert.doesNotMatch(describeError(401, 'bad key abcd', ['abcd']), /abcd/);
});

test('service worker: análise passa a chave conhecida para ocultar erro, resposta e deltas', async () => {
  // O service worker depende de chrome.*; o comportamento real é provado no E2E (servidor que ecoa a chave).
  const source = await readFile(new URL('../src/background.js', import.meta.url), 'utf8');
  assert.match(source, /describeError\(response\.status, detail, secrets\)/);
  assert.match(source, /type: 'done', text: redact\(/);
  assert.match(source, /type: 'delta', chunk, text: safe/);
});
