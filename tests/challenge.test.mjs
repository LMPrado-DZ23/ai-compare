import test from 'node:test';
import assert from 'node:assert/strict';
import { isChallengeTitle } from '../extension-src/adapters.ts';

test('título de desafio anti-bot é reconhecido', () => {
  for (const title of [
    'Vamos confirmar que você é humano',
    'Confirme que você é humano',
    'Verify you are human',
    'Just a moment...',
    'Checking your browser before accessing',
    'Unusual traffic from your network',
    'Executando verificação de segurança',
  ]) {
    assert.equal(isChallengeTitle(title), true, `deveria casar: ${title}`);
  }
});

test('título normal de provedor não vira captcha', () => {
  for (const title of [
    'ChatGPT',
    'Claude',
    'Google Gemini',
    'DeepSeek',
    'Perplexity',
    'Novo chat',
  ]) {
    assert.equal(isChallengeTitle(title), false, `não deveria casar: ${title}`);
  }
});
