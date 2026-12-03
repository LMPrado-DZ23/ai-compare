import { displayName, getProvider } from '../core/catalog.js';
import { listRuns } from '../core/store.js';
import { battleCandidates, usableAnswers, restoreLadder, serializeLadder, LADDER_KEY } from '../core/battle-store.js';
import { startBattle } from '../plus/core/battle.js';

const $ = (id) => document.getElementById(id);
const state = { candidates: [], ladder: null, current: null, voted: false };

function nameOf(providerId) {
  const provider = getProvider(providerId);
  return provider ? displayName(provider) : providerId;
}

function toast(text) {
  const node = $('toast');
  node.textContent = text;
  node.dataset.open = '1';
  setTimeout(() => {
    node.dataset.open = '0';
  }, 1800);
}

async function loadLadder() {
  const stored = await chrome.storage.local.get(LADDER_KEY);
  state.ladder = restoreLadder(stored?.[LADDER_KEY]);
}

async function saveLadder() {
  await chrome.storage.local.set({ [LADDER_KEY]: serializeLadder(state.ladder) });
}

function renderRanking() {
  const rows = state.ladder.table().filter((player) => player.games > 0);
  const body = $('ranking');
  body.replaceChildren();
  rows.forEach((player, index) => {
    const tr = document.createElement('tr');
    for (const value of [index + 1, nameOf(player.id), player.rating, player.wins, player.losses, player.draws, player.games]) {
      const td = document.createElement('td');
      td.textContent = String(value);
      tr.append(td);
    }
    body.append(tr);
  });
  $('rankEmpty').hidden = rows.length > 0;
}

function setVoting(enabled) {
  for (const id of ['voteA', 'voteB', 'voteDraw']) $(id).disabled = !enabled;
  $('next').hidden = enabled;
}

function nextBattle() {
  if (!state.candidates.length) {
    $('duel').hidden = true;
    $('empty').hidden = false;
    return;
  }
  const run = state.candidates[Math.floor(Math.random() * state.candidates.length)];
  const answers = usableAnswers(run);
  const battle = startBattle(answers.map((panel) => panel.providerId));
  const textOf = (providerId) => answers.find((panel) => panel.providerId === providerId)?.text || '';
  state.current = { run, battle };
  state.voted = false;
  $('question').textContent = run.prompt;
  $('answerA').textContent = textOf(battle.left);
  $('answerB').textContent = textOf(battle.right);
  $('labelA').textContent = 'Resposta A';
  $('labelB').textContent = 'Resposta B';
  $('reveal').textContent = '';
  $('duel').hidden = false;
  $('empty').hidden = true;
  setVoting(true);
}

async function vote(choice) {
  if (!state.current || state.voted) return;
  state.voted = true;
  setVoting(false);
  const { battle } = state.current;
  const result = battle.vote(choice, state.ladder);
  await saveLadder();
  const left = nameOf(result.left);
  const right = nameOf(result.right);
  $('labelA').textContent = `Resposta A · ${left}`;
  $('labelB').textContent = `Resposta B · ${right}`;
  const verdict = choice === 'draw' ? 'Empate' : `Você escolheu ${choice === 'a' ? left : right}`;
  $('reveal').textContent = `${verdict}. Elo: ${left} ${result.before.a} → ${result.a.rating}, ${right} ${result.before.b} → ${result.b.rating}.`;
  renderRanking();
  $('next').focus();
}

async function init() {
  await loadLadder();
  renderRanking();
  state.candidates = battleCandidates(await listRuns().catch(() => []));
  $('voteA').addEventListener('click', () => vote('a'));
  $('voteB').addEventListener('click', () => vote('b'));
  $('voteDraw').addEventListener('click', () => vote('draw'));
  $('next').addEventListener('click', nextBattle);
  $('resetRanking').addEventListener('click', async () => {
    if (!confirm('Zerar o ranking Elo? As batalhas já votadas serão esquecidas.')) return;
    state.ladder = restoreLadder(null);
    await saveLadder();
    renderRanking();
    toast('Ranking zerado.');
  });
  nextBattle();
}

init().catch((error) => toast(`Falha ao abrir: ${String(error?.message || error)}`));
