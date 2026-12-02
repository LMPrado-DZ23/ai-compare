import test from 'node:test';
import assert from 'node:assert/strict';
import { createMission, record, promptFor, advance, participants, MODES, PROMPT_LIMITS } from '../src/core/consensus.js';
import { PROVIDER_BY_ID } from '../src/data/providers.js';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

const TEAM3 = [
  { id: 'a', role: 'Tech Lead' },
  { id: 'b', role: 'Security Engineer' },
  { id: 'c', role: 'QA Engineer' },
];

function fillStage(mission, text = 'resposta') {
  for (const agent of participants(mission)) {
    mission = record(mission, agent.id, `${text} ${agent.id}`, { now: 1 });
  }
  return mission;
}

test('F8: NotebookLM aponta para o domínio oficial', () => {
  assert.equal(PROVIDER_BY_ID.get('notebooklm').url, 'https://notebooklm.google.com/');
});

test('F5: cada estratégia muda o prompt', () => {
  const prompts = new Map();
  for (const mode of MODES) {
    let mission = createMission('Objetivo de teste', TEAM3, { mode, idFactory: () => `m-${mode}`, now: 1 });
    mission = fillStage(mission);
    const prompt = promptFor(mission, 'a');
    assert.ok(prompt.includes(`Estratégia: ${mode}`), `${mode} sem instrução de estratégia`);
    prompts.set(mode, prompt);
  }
  assert.equal(new Set(prompts.values()).size, MODES.length, 'prompts iguais entre estratégias');
});

function bigMission() {
  let mission = createMission('Objetivo', TEAM3, { maxRounds: 10, idFactory: () => 'm-big', now: 1 });
  mission = { ...mission, round: 10 };
  mission = fillStage(mission, 'x'.repeat(7900)); // proposal
  mission = advance(mission, { now: 1 });
  mission = fillStage(mission, 'y'.repeat(7900)); // review
  mission = advance(mission, { now: 1 }); // fusion: propostas + reviews
  return mission;
}

test('F6: prompt fica abaixo do teto mesmo com respostas grandes', () => {
  const mission = bigMission();
  const prompt = promptFor(mission, 'a');
  assert.ok(prompt.length < PROMPT_LIMITS.dataChars + 4000, `prompt grande: ${prompt.length}`);
  assert.ok(prompt.includes('[truncado]'), 'faltou marcador de truncamento');
});

test('F6: registros além do teto são omitidos com aviso', () => {
  const mission = bigMission();
  const prompt = promptFor(mission, 'a');
  assert.ok(prompt.includes('omitido(s) por limite de contexto'), 'faltou aviso de omissão');
});

test('F7: com 3 participantes, quem escreveu a síntese não conta no voto', () => {
  let mission = createMission('Objetivo', TEAM3, { idFactory: () => 'm3', now: 1 });
  mission = fillStage(mission); // proposal
  mission = advance(mission, { now: 1 });
  mission = fillStage(mission); // review
  mission = advance(mission, { now: 1 });
  mission = fillStage(mission); // fusion (participants = [team[0]])
  mission = advance(mission, { now: 1 });
  assert.equal(mission.stage, 'vote');

  mission = record(mission, 'a', JSON.stringify({ approve: false, blocking: ['discordo'], reason: 'autor' }), { now: 1 });
  mission = record(mission, 'b', JSON.stringify({ approve: true, blocking: [], reason: 'ok' }), { now: 1 });
  mission = record(mission, 'c', JSON.stringify({ approve: true, blocking: [], reason: 'ok' }), { now: 1 });

  const result = advance(mission, { now: 1 });
  assert.equal(result.agreement, 100, 'voto do autor da síntese não deveria bloquear');
  assert.equal(result.selfVote, false);
  assert.equal(result.status, 'CONSENSUS');
});

test('F7: com 2 participantes, auto-voto é sinalizado', () => {
  let mission = createMission('Objetivo', TEAM3.slice(0, 2), { idFactory: () => 'm4', now: 1 });
  mission = fillStage(mission);
  mission = advance(mission, { now: 1 });
  mission = fillStage(mission);
  mission = advance(mission, { now: 1 });
  mission = fillStage(mission);
  mission = advance(mission, { now: 1 });
  mission = record(mission, 'a', JSON.stringify({ approve: true, blocking: [], reason: 'ok' }), { now: 1 });
  mission = record(mission, 'b', JSON.stringify({ approve: true, blocking: [], reason: 'ok' }), { now: 1 });
  const result = advance(mission, { now: 1 });
  assert.equal(result.selfVote, true);
});

test('documentos da Fase 0 existem', async () => {
  for (const file of ['docs/adr/0004-extensao-orquestradora.md', 'docs/threat-model.md', 'docs/fase-0-baseline.md']) {
    const text = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.ok(text.length > 200, `${file} vazio`);
  }
  assert.ok(root);
});
