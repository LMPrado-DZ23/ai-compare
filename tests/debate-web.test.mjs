import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractJsonBlock,
  normalizeAnswer,
  createWebTransport,
  prepareDebate,
  debateToMarkdown,
  defaultRoles,
  modeOptions,
  MODE_LABELS
} from '../src/core/debate-web.js';
import { runDebate } from '../src/plus/core/orchestrator.js';
import { DEBATE_MODES, parseVote } from '../src/plus/core/debate.js';

test('extrai JSON de captura no formato do ChatGPT (rótulo + Copiar código)', () => {
  const captured = 'Claro! Aqui está:\njson\nCopiar código\n{"approve": true, "blocking": [], "reason": "ok {com chave}"}\nEspero ter ajudado.';
  assert.deepEqual(JSON.parse(extractJsonBlock(captured)), { approve: true, blocking: [], reason: 'ok {com chave}' });
});

test('extrai JSON de bloco cercado por crases', () => {
  const captured = 'Segue:\n```json\n{"responses": []}\n```';
  assert.deepEqual(JSON.parse(extractJsonBlock(captured)), { responses: [] });
});

test('sem JSON válido devolve o texto para o motor pedir correção', () => {
  assert.equal(extractJsonBlock('não sei {quebrado'), 'não sei {quebrado');
});

test('proposta não passa pela extração de JSON e respeita o limite', () => {
  assert.equal(normalizeAnswer('proposal', '  texto {"a":1}  '), 'texto {"a":1}');
  assert.equal(normalizeAnswer('proposal', 'x'.repeat(40000)).length, 30000);
});

test('transporte web envia ao painel e devolve a captura normalizada', async () => {
  const sent = [];
  const transport = createWebTransport({
    send: async (providerId, prompt) => {
      sent.push({ providerId, prompt });
      return `job-${sent.length}`;
    },
    waitFor: async (jobId) => `json\nCopiar código\n{"approve":true,"blocking":[],"reason":"${jobId}"}`
  });
  const answer = await transport({ agentId: 'chatgpt', prompt: 'P', stage: 'vote', round: 1 });
  assert.equal(JSON.parse(answer).reason, 'job-1');
  assert.deepEqual(sent, [{ providerId: 'chatgpt', prompt: 'P' }]);
});

test('transporte propaga falha do painel (timeout ou erro de captura)', async () => {
  const transport = createWebTransport({
    send: async () => 'job',
    waitFor: async () => {
      throw new Error('tempo esgotado');
    }
  });
  await assert.rejects(transport({ agentId: 'gemini', prompt: 'P', stage: 'proposal' }), /tempo esgotado/);
});

test('reaproveita respostas capturadas como propostas da rodada 1', () => {
  const team = defaultRoles(['chatgpt', 'gemini', 'claude']);
  const { debate, reused } = prepareDebate({
    goal: 'Qual banco usar?',
    team,
    mode: 'consensus',
    maxRounds: 2,
    captured: [
      { providerId: 'chatgpt', text: 'PostgreSQL pela consistência e ecossistema maduro.' },
      { providerId: 'gemini', text: 'curto' },
      { providerId: 'grok', text: 'Fora da equipe, não deve entrar no debate.' }
    ]
  });
  assert.equal(reused, 1);
  assert.equal(debate.records.length, 1);
  assert.equal(debate.records[0].agent, 'chatgpt');
});

test('debate completo com painéis web simulados chega a CONSENSUS e não fabrica voto', async () => {
  const team = defaultRoles(['chatgpt', 'gemini', 'claude']);
  const asked = [];
  const panel = async (providerId, prompt) => {
    asked.push({ providerId, prompt });
    if (prompt.includes('etapa proposal')) return `Proposta de ${providerId}: usar PostgreSQL com migrações versionadas.`;
    if (prompt.includes('etapa critique')) {
      const other = prompt.match(/\n(P\d+): /)[1];
      return `json\nCopiar código\n{"scores":{"${other}":{"precisao":90,"clareza":85}},"objections":[{"id":"o1","target":"${other}","claim":"Faltou plano de backup.","severity":"minor","type":"completude"}]}`;
    }
    if (prompt.includes('etapa rebuttal')) return '```json\n{"responses":[]}\n```';
    if (prompt.includes('etapa synthesis')) return 'Síntese: PostgreSQL, migrações versionadas, backups diários.';
    return '{"approve":true,"blocking":[],"reason":"atende ao objetivo"}';
  };
  let job = 0;
  const pending = new Map();
  const transport = createWebTransport({
    send: async (providerId, prompt) => {
      job += 1;
      pending.set(`j${job}`, panel(providerId, prompt));
      return `j${job}`;
    },
    waitFor: (jobId) => pending.get(jobId)
  });
  const { debate: initial } = prepareDebate({ goal: 'Qual banco usar?', team, mode: 'consensus', maxRounds: 2 });
  const result = await runDebate({ goal: 'Qual banco usar?', team, transport, debate: initial });
  assert.equal(result.status, 'CONSENSUS');
  assert.equal(result.agreement, 100);
  assert.equal(result.votes.length, 2, 'quem sintetizou não vota');
  assert.ok(!result.votes.some((vote) => vote.agent === result.synthesizerId));
  assert.ok(asked.every((item) => team.some((member) => member.id === item.providerId)));

  const md = debateToMarkdown(result, { chatgpt: 'ChatGPT', gemini: 'Gemini', claude: 'Claude' });
  assert.match(md, /\*\*Resultado:\*\* Consenso · concordância 100%/);
  assert.match(md, /## Síntese/);
  assert.match(md, /Gemini: aprova — atende ao objetivo/);
});

test('painel que não responde interrompe o debate em vez de inventar resposta', async () => {
  const team = defaultRoles(['chatgpt', 'gemini']);
  const transport = createWebTransport({
    send: async () => 'job',
    waitFor: async (_job, providerId) => {
      if (providerId === 'gemini') throw new Error('captura vazia');
      return 'Proposta longa o suficiente para contar.';
    }
  });
  const result = await runDebate({ goal: 'Teste', team, transport });
  assert.equal(result.status, 'ABORTED');
  assert.ok(!result.records.some((item) => item.agent === 'gemini'));
});

test('todo modo do motor tem rótulo na tela', () => {
  assert.equal(modeOptions().length, DEBATE_MODES.length);
  for (const mode of DEBATE_MODES) assert.ok(MODE_LABELS[mode], mode);
});

import {
  createApiTransport,
  createRoutedTransport,
  parseOllamaModels,
  EXTRA_PARTICIPANTS
} from '../src/core/debate-web.js';

test('lista modelos do Ollama sem os de embedding', () => {
  const models = parseOllamaModels({ models: [{ name: 'qwen3:8b' }, { name: 'nomic-embed-text:latest' }, {}] });
  assert.deepEqual(models, ['qwen3:8b']);
  assert.deepEqual(parseOllamaModels(null), []);
});

test('roteia web, API e local no mesmo debate', async () => {
  const calls = [];
  const transport = createRoutedTransport(
    {
      [EXTRA_PARTICIPANTS.OLLAMA]: createApiTransport(async (prompt) => {
        calls.push(['ollama', prompt]);
        return '<think>raciocínio</think>\n```json\n{"approve":false,"blocking":["sem backup"],"reason":"falta backup"}\n```';
      })
    },
    async (request) => {
      calls.push(['web', request.agentId]);
      return 'web';
    }
  );
  const local = await transport({ agentId: EXTRA_PARTICIPANTS.OLLAMA, prompt: 'P', stage: 'vote' });
  assert.equal(JSON.parse(local).approve, false);
  assert.equal(await transport({ agentId: 'chatgpt', prompt: 'P', stage: 'proposal' }), 'web');
  assert.deepEqual(calls, [['ollama', 'P'], ['web', 'chatgpt']]);
});

test('participante de API sem resposta falha em vez de virar aprovação', async () => {
  const transport = createApiTransport(async () => '   ');
  await assert.rejects(transport({ agentId: EXTRA_PARTICIPANTS.API, prompt: 'P', stage: 'vote' }), /resposta vazia/);
});

test('remove o bloco <think> de modelos de raciocínio', () => {
  assert.equal(normalizeAnswer('proposal', '<think>pensando {x}</think>\nUse PostgreSQL.'), 'Use PostgreSQL.');
});

test('relatório de debate interrompido mostra o motivo e a trilha parcial', () => {
  const { debate } = prepareDebate({
    goal: 'Teste',
    team: defaultRoles(['chatgpt', 'gemini']),
    mode: 'consensus',
    maxRounds: 1,
    captured: [{ providerId: 'chatgpt', text: 'Proposta capturada antes da falha.' }]
  });
  const md = debateToMarkdown({ ...debate, status: 'ABORTED', failure: 'gemini: resposta inválida em critique' }, { chatgpt: 'ChatGPT' });
  assert.match(md, /\*\*Resultado:\*\* Interrompido/);
  assert.match(md, /\*\*Interrompido:\*\* gemini: resposta inválida em critique/);
  assert.match(md, /Proposta capturada antes da falha\./);
});

test('eco do modelo do prompt não vira voto (consenso falso)', () => {
  const echo = 'Formato pedido: {"approve":true,"blocking":[],"reason":"..."}\nMeu voto: {"approve":false,"blocking":["sem backup"],"reason":"falta plano de backup"}';
  assert.deepEqual(JSON.parse(extractJsonBlock(echo)), { approve: false, blocking: ['sem backup'], reason: 'falta plano de backup' });
  // Caminho API/Ollama: só o JSON do modelo, sem texto em volta. Nunca pode chegar ao motor como voto.
  const onlyEcho = '{"approve":true,"blocking":[],"reason":"..."}';
  assert.notEqual(extractJsonBlock(onlyEcho), onlyEcho);
  assert.throws(() => parseVote(normalizeAnswer('vote', onlyEcho)), /JSON/);
});

test('dois objetos diferentes: não escolhe, devolve o texto para correção', () => {
  const two = '{"approve":true,"blocking":[],"reason":"a"} e também {"approve":false,"blocking":[],"reason":"b"}';
  assert.equal(extractJsonBlock(two), two);
  const same = '```json\n{"approve":true,"blocking":[],"reason":"ok"}\n```';
  assert.equal(JSON.parse(extractJsonBlock(same)).reason, 'ok', 'o mesmo objeto no bloco e nas chaves conta uma vez');
});

test('justificativa com barra vertical não é confundida com eco', () => {
  const vote = '{"approve":true,"blocking":[],"reason":"PostgreSQL | SQLite: os dois servem"}';
  assert.equal(JSON.parse(extractJsonBlock(vote)).reason, 'PostgreSQL | SQLite: os dois servem');
});

import { createJobWaiters } from '../src/core/debate-web.js';

test('resultado que chega antes da espera não se perde (corrida RUN_ALL × JOB_UPDATE)', async () => {
  const waiters = createJobWaiters();
  // O JOB_UPDATE final chega primeiro...
  assert.equal(waiters.update({ jobId: 'j1', state: 'done', text: 'resposta' }, { acceptUnknown: true }), true);
  // ...e só depois a espera é registrada: entrega na hora, sem esperar timeout.
  assert.equal(await waiters.wait('j1', 'Gemini', 1000), 'resposta');
  assert.equal(waiters.pending, 0);
});

test('mensagem de job alheio não é capturada pelo debate', () => {
  const waiters = createJobWaiters();
  assert.equal(waiters.update({ jobId: 'outro', state: 'done', text: 'x' }), false);
  assert.equal(waiters.update({ jobId: 'parcial', state: 'capturing', text: 'x' }, { acceptUnknown: true }), false);
});

test('parar cancela todas as esperas pendentes', async () => {
  const waiters = createJobWaiters();
  const pending = waiters.wait('j2', 'Claude', 60000);
  waiters.cancelAll('interrompido por você');
  await assert.rejects(pending, /interrompido por você/);
  assert.equal(waiters.pending, 0);
});

test('captura com erro rejeita com o nome do painel', async () => {
  const waiters = createJobWaiters();
  const pending = waiters.wait('j3', 'ChatGPT', 60000);
  waiters.update({ jobId: 'j3', state: 'error', error: 'campo de texto não encontrado' });
  await assert.rejects(pending, /ChatGPT: campo de texto não encontrado/);
});
