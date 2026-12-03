/**
 * Content script: executa o plano de passos dentro da pagina da plataforma.
 *
 * Script classico (MV3 nao carrega ESM em content script). Nao importa nada:
 * recebe o plano pronto do service worker.
 *
 * Um job = lista de passos (waitFor, focus, setValue, triggerEvents, submit,
 * paste, wait) + configuracao de captura + share opcional.
 */
(function installArena() {
  'use strict';

  if (window.__arenaInstalled) return;
  window.__arenaInstalled = true;

  let runningJobId = '';
  const DONE_KEY = 'arenaDoneJobs';

  function readDone() {
    try {
      return JSON.parse(sessionStorage.getItem(DONE_KEY) || '[]');
    } catch {
      return [];
    }
  }

  function markDone(jobId) {
    try {
      const list = readDone().slice(-20);
      list.push(jobId);
      sessionStorage.setItem(DONE_KEY, JSON.stringify(list));
    } catch {
      /* sessionStorage pode estar bloqueado */
    }
  }

  function alreadyDone(jobId) {
    return readDone().includes(jobId);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function visible(element) {
    if (!element || !(element instanceof Element)) return false;
    const rect = element.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return false;
    const style = window.getComputedStyle(element);
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) !== 0;
  }

  /** @param {string[]} selectors */
  function firstVisible(selectors) {
    for (const selector of Array.isArray(selectors) ? selectors : []) {
      let nodes;
      try {
        nodes = document.querySelectorAll(selector);
      } catch {
        continue;
      }
      for (const node of nodes) {
        if (visible(node)) return node;
      }
    }
    return null;
  }

  async function waitForSelector(selectors, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const element = firstVisible(selectors);
      if (element) return element;
      await sleep(250);
    }
    return null;
  }

  function setNativeValue(element, value) {
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
    if (descriptor && descriptor.set) descriptor.set.call(element, value);
    else element.value = value;
  }

  function insertIntoEditable(element, value) {
    element.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
    let inserted = false;
    try {
      inserted = document.execCommand('insertText', false, value);
    } catch {
      inserted = false;
    }
    if (!inserted || !String(element.innerText || '').trim()) {
      element.textContent = value;
      element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
    }
  }

  function readEditorText(element) {
    if (!element) return '';
    if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) return String(element.value || '');
    return String(element.innerText || '');
  }

  function pressEnter(element) {
    const options = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    element.dispatchEvent(new KeyboardEvent('keydown', options));
    element.dispatchEvent(new KeyboardEvent('keypress', options));
    element.dispatchEvent(new KeyboardEvent('keyup', options));
  }

  function isDisabled(button) {
    return Boolean(button.disabled) || button.getAttribute('aria-disabled') === 'true' || button.getAttribute('disabled') !== null;
  }

  function submitButton(selectors) {
    const button = firstVisible(selectors);
    return button && !isDisabled(button) ? button : null;
  }

  function formOf(element) {
    return element && element.closest ? element.closest('form') : null;
  }

  /** Detecta sucesso do envio: seletor novo, editor esvaziado ou limpo. */
  /** Quantos elementos casam com os seletores (para saber se apareceu um NOVO). */
  function countMatches(selectors) {
    let total = 0;
    for (const selector of Array.isArray(selectors) ? selectors : []) {
      try {
        total += document.querySelectorAll(selector).length;
      } catch {
        /* seletor invalido */
      }
    }
    return total;
  }

  // Numa conversa que já tem mensagens, o seletor de sucesso já existe antes do envio:
  // só conta como enviado se aparecer um elemento NOVO.
  function submitSucceeded(step, editor, before = 0) {
    if (step.success.selector && step.success.selector.length) {
      if (countMatches(step.success.selector) > before) return true;
    }
    const text = readEditorText(editor);
    if (step.success.whenEditorEmpty && text.trim() === '') return true;
    if (step.success.whenEditorCleared && text.trim() === '') return true;
    return false;
  }

  async function runSubmit(step, editor, prompt) {
    const strategies = step.strategies.length ? step.strategies : ['button', 'enter'];
    const deadline = Date.now() + Math.min(step.timeoutMs, 30000);
    let used = '';
    if (prompt && editor && !readEditorText(editor).trim()) throw new Error('texto nao entrou no campo');
    const before = countMatches(step.success.selector);

    for (const strategy of strategies) {
      let action = null;
      if (strategy === 'button') {
        const button = submitButton(step.submitSelectors);
        if (button) {
          button.click();
          used = 'button';
          action = async () => button.click();
        }
      } else if (strategy === 'enter') {
        if (editor) {
          pressEnter(editor);
          used = used || 'enter';
          action = async () => pressEnter(editor);
        }
      } else if (strategy === 'form') {
        const form = formOf(editor);
        if (form) {
          used = used || 'form';
          action = async () => {
            if (typeof form.requestSubmit === 'function') form.requestSubmit();
            else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          };
          await action();
        }
      }

      if (!action && !used) continue;

      const waitUntil = Math.min(deadline, Date.now() + Math.max(1500, step.success.waitMs));
      while (Date.now() < waitUntil) {
        await sleep(300);
        if (submitSucceeded(step, editor, before)) return { ok: true, strategy: used };
        // reescrever o prompt se o site limpou antes de enviar
        if (editor && prompt && readEditorText(editor).trim() === '' && strategy === 'enter') {
          /* nada: o proximo laco tenta de novo */
        }
      }
      if (Date.now() >= deadline) break;
    }

    return { ok: false, strategy: used || 'none' };
  }

  /**
   * Melhor esforco: abre o menu de share e le um link de input do DOM.
   * Nunca usa clipboard (nao pedimos essa permissao).
   */
  async function tryShare(share) {
    if (!share || !share.trigger || !share.trigger.length) return '';
    const trigger = firstVisible(share.trigger);
    if (!trigger) return '';
    trigger.click();
    await sleep(900);
    const pattern = new RegExp(share.urlPattern);
    const inputs = [...document.querySelectorAll('input, textarea, a[href]')];
    for (const node of inputs) {
      const value = node instanceof HTMLAnchorElement ? node.href : node.value;
      if (value && pattern.test(value)) return String(value);
    }
    return '';
  }

  function readCandidates(captureConfig, withElements = false) {
    const containers = [];
    const rankOf = new Map();
    for (const [rank, selector] of (captureConfig.container || []).entries()) {
      try {
        for (const node of document.querySelectorAll(selector)) {
          if (!rankOf.has(node)) rankOf.set(node, rank);
          containers.push(node);
        }
      } catch {
        /* seletor invalido */
      }
    }
    const texts = [];
    for (const container of containers) {
      if (!visible(container)) continue;
      let picked = '';
      for (const selector of captureConfig.content || []) {
        let nodes = [];
        try {
          nodes = container.querySelectorAll(selector);
        } catch {
          nodes = [];
        }
        for (const node of nodes) {
          if (!visible(node)) continue;
          const text = String(node.innerText || '').trim();
          if (text.length > picked.length) picked = text;
        }
      }
      if (!picked) picked = String(container.innerText || '').trim();
      if (picked) texts.push(withElements ? { element: container, text: picked, rank: rankOf.get(container) ?? 0 } : picked);
    }
    return texts;
  }

  function clean(text) {
    return String(text || '')
      .split('\n')
      .map((line) => line.replace(/\s+$/, ''))
      .filter((line) => line && !/^(copy|copiar|regenerate|regenerar|share|compartilhar|edit|editar)$/i.test(line))
      .join('\n')
      .trim();
  }

  function pickLargest(texts) {
    let best = '';
    for (const text of texts) {
      const cleaned = clean(text);
      if (cleaned.length > best.length) best = cleaned;
    }
    return best;
  }

  function report(message) {
    try {
      chrome.runtime.sendMessage(message);
    } catch {
      /* worker dormindo */
    }
  }

  function resolvePrompt(spec, prompt) {
    if (!spec || spec === 'prompt' || spec === '{prompt}') return prompt;
    return String(spec).replace(/\{prompt\}/g, prompt);
  }

  async function runStep(step, state) {
    if (step.action === 'wait') {
      await sleep(step.durationMs);
      return;
    }

    if (step.action === 'submit') {
      const result = await runSubmit(step, state.editor, state.prompt);
      state.lastSubmit = result.strategy;
      if (!result.ok) throw new Error('envio nao confirmado');
      return;
    }

    if (step.action === 'paste') {
      // Sem arquivo no job e sem permissao de clipboard: registra e segue.
      state.warnings.push('passo paste ignorado (sem arquivo no job)');
      return;
    }

    const element = step.action === 'waitFor'
      ? await waitForSelector(step.selectors, step.timeoutMs)
      : firstVisible(step.selectors);

    if (!element) throw new Error(`${step.action}: elemento nao encontrado`);

    if (step.action === 'waitFor') return;

    if (step.action === 'focus') {
      element.focus();
      state.editor = element;
      return;
    }

    if (step.action === 'setValue') {
      const value = resolvePrompt(step.value, state.prompt);
      if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) setNativeValue(element, value);
      else insertIntoEditable(element, value);
      state.editor = element;
      return;
    }

    if (step.action === 'triggerEvents') {
      for (const eventName of step.events) {
        if (eventName === 'input') element.dispatchEvent(new InputEvent('input', { bubbles: true }));
        else element.dispatchEvent(new Event(eventName, { bubbles: true }));
      }
    }
  }

  async function runJob(job) {
    const { jobId, providerId, prompt, config, limits } = job;
    if (!jobId || !config || alreadyDone(jobId) || runningJobId) return;
    runningJobId = jobId;

    const captureMs = Number(limits?.captureMs) || 150000;
    const pollMs = Number(limits?.pollMs) || 900;
    const stableRounds = Number(limits?.stableRounds) || 2;
    const startedAt = Date.now();
    const state = { editor: null, prompt: String(prompt || ''), lastSubmit: '', warnings: [] };

    try {
      const baselineItems = readCandidates(config.capture || {}, true);
      const baselineElements = new Set(baselineItems.map((item) => item.element));
      const baselineList = baselineItems.map((item) => String(item.text || '').trim()).filter(Boolean);
      const baselineSet = new Set(baselineList);
      const baselineLongest = baselineList.sort((a, b) => b.length - a.length)[0] || '';

      // O que conta como resposta nova: texto que nao existia antes e que nao seja
      // apenas a resposta anterior ainda na tela (o caso da segunda pergunta).
      const freshPart = (value) => {
        const text = String(value || '').trim();
        if (!text) return '';
        if (baselineSet.has(text)) return '';
        if (baselineLongest && text.startsWith(baselineLongest)) return text.slice(baselineLongest.length).trim();
        if (baselineLongest && text.length <= baselineLongest.length && baselineLongest.includes(text)) return '';
        return text;
      };

      for (const step of config.steps || []) {
        await runStep(step, state);
      }

      report({ type: 'CS_PROGRESS', jobId, providerId, text: '', meta: { submit: state.lastSubmit } });

      let last = '';
      let stable = 0;
      let best = '';
      let bestFromBlock = false;
      let lastReport = 0;
      // Resposta curta ("ok", "Sim.") só vale vinda de um bloco de resposta novo e estável
      // por mais tempo: texto curto solto na página costuma ser interface ("Pensando…").
      const SHORT = 24;

      while (Date.now() - startedAt < captureMs) {
        await sleep(pollMs);
        let fresh = '';
        let fromBlock = false;
        const items = readCandidates(config.capture || {}, true);
        // Bloco de resposta que não existia antes do envio: é a resposta desta pergunta.
        const added = items.filter((item) => !baselineElements.has(item.element) && !item.element.contains(document.activeElement));
        // Do seletor mais específico que achou bloco novo, o último bloco (o mais recente).
        const bestRank = Math.min(...added.map((item) => item.rank));
        const newest = added.filter((item) => item.rank === bestRank).pop();
        if (newest) {
          fresh = String(newest.text || '').trim();
          fromBlock = Boolean(fresh);
        }
        if (!fresh) {
          for (const candidate of items) {
            const part = freshPart(candidate.text);
            if (part.length > fresh.length) fresh = part;
          }
        }
        if (!fresh) continue;
        const promptText = String(prompt || '').trim();
        if (promptText && fresh.startsWith(promptText)) fresh = fresh.slice(promptText.length).trim();
        if (!fresh) continue;
        if (fresh.length > best.length || (fromBlock && fresh !== best)) {
          best = fresh;
          bestFromBlock = fromBlock;
        }

        if (fresh === last) stable += 1;
        else {
          stable = 0;
          last = fresh;
        }

        if (Date.now() - lastReport > 1500) {
          lastReport = Date.now();
          report({ type: 'CS_PROGRESS', jobId, providerId, text: best });
        }

        if (stable >= stableRounds && best.length >= SHORT) break;
        if (stable >= stableRounds + 5 && bestFromBlock && best.length > 0) break;
      }

      if (best.length < SHORT && !(bestFromBlock && best.length > 0)) {
        report({ type: 'CS_DONE', jobId, providerId, ok: false, error: 'sem resposta utilizavel na captura' });
        return;
      }

      const sharedUrl = await tryShare(config.share).catch(() => '');
      markDone(jobId);
      report({
        type: 'CS_DONE',
        jobId,
        providerId,
        ok: true,
        text: best,
        shareUrl: sharedUrl,
        error: state.warnings.length ? state.warnings.join('; ') : ''
      });
    } catch (error) {
      report({ type: 'CS_DONE', jobId, providerId, ok: false, error: String(error?.message || error) });
    } finally {
      runningJobId = '';
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'CS_RUN' || !message.configs) return false;
    const origin = window.location.origin;
    const entry = Object.entries(message.configs).find(([, config]) => config?.origin === origin);
    if (!entry) return false;
    const [providerId, config] = entry;
    sendResponse({ ok: true, accepted: true });
    runJob({ jobId: message.jobId, providerId, prompt: message.prompt, config, limits: message.limits });
    return false;
  });

  // Plano B: a pagina carregou depois do job (aba propria, iframe tardio).
  chrome.runtime.sendMessage({ type: 'CS_HELLO', href: window.location.href }, (response) => {
    if (chrome.runtime.lastError || !response?.job) return;
    runJob(response.job);
  });
})();
// Avisa o comparador que esta pagina (iframe) carregou de verdade.
// Páginas de chat montam o campo depois do carregamento: reavisa quando ele aparece.
// depth: 0 = aba de topo, 1 = painel do comparador, 2+ = quadro interno do site (ignorado).
try {
  let depth = 0;
  for (let win = window; win !== win.parent && depth < 10; win = win.parent) depth += 1;
  let lastComposer = null;
  const report = () => {
    const hasComposer = [...document.querySelectorAll('textarea, [contenteditable="true"]')].some((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 40 && rect.height > 10;
    });
    if (hasComposer === lastComposer) return hasComposer;
    lastComposer = hasComposer;
    const contentLen = (document.body?.innerText || '').trim().length;
    chrome.runtime.sendMessage({ type: 'CS_READY', href: location.href, hasComposer, contentLen, depth }).catch(() => {});
    return hasComposer;
  };
  if (depth <= 1 && !report()) {
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (report() || tries >= 20) clearInterval(timer);
    }, 1000);
  }
} catch {
  /* sem runtime (aba comum) */
}