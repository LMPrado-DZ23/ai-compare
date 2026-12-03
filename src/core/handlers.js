/**
 * Motor de passos (v2).
 *
 * Cada plataforma descreve a automacao como uma lista de passos declarativos.
 * Este modulo e puro: valida, normaliza e planeja. Quem executa o DOM e o
 * content script — assim a parte que erra por seletor de terceiro nao
 * contamina a parte que da para testar em Node.
 *
 * Acoes:
 *   waitFor        espera um seletor existir e estar visivel
 *   focus          foca o elemento
 *   setValue       escreve o prompt (valor vindo do job)
 *   triggerEvents  dispara input/change/keyup para frameworks reagirem
 *   submit         envia: botao, Enter e/ou submit de formulario, com detector
 *   paste          cola arquivos (upload) no elemento
 *   wait           pausa fixa
 */

export const ACTIONS = Object.freeze(['waitFor', 'focus', 'setValue', 'triggerEvents', 'submit', 'paste', 'wait']);

export const SUBMIT_STRATEGIES = Object.freeze(['button', 'enter', 'form']);

function toArray(value) {
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string' && item.trim());
  if (typeof value === 'string' && value.trim()) return [value];
  return [];
}

/**
 * Resolve o valor que sera escrito no campo.
 * @param {string} spec
 * @param {{prompt?: string}} context
 */
export function resolveValue(spec, context = {}) {
  if (!spec) return '';
  const prompt = String(context.prompt ?? '');
  if (spec === 'prompt' || spec === '{prompt}') return prompt;
  return String(spec).replace(/\{prompt\}/g, prompt);
}

/**
 * Ordem efetiva de tentativas de envio, dado o que existe na pagina.
 * @param {string[]} strategies
 * @param {{button?: boolean, form?: boolean}} capabilities
 */
export function submitPlan(strategies = ['button', 'enter'], capabilities = {}) {
  const wanted = strategies.length ? strategies : ['button', 'enter'];
  return wanted.filter((strategy) => {
    if (strategy === 'button') return capabilities.button !== false;
    if (strategy === 'form') return capabilities.form === true;
    if (strategy === 'enter') return true;
    return false;
  });
}

/**
 * Valida e normaliza uma lista de passos. Devolve `{steps, issues}`.
 * @param {any} rawSteps
 */
export function normalizeSteps(rawSteps) {
  const issues = [];
  const steps = [];
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
    return { steps, issues: ['lista de passos vazia'] };
  }

  rawSteps.forEach((raw, index) => {
    const where = `passo ${index + 1}`;
    if (!raw || typeof raw !== 'object') {
      issues.push(`${where}: nao e objeto`);
      return;
    }
    const action = String(raw.action || '');
    if (!ACTIONS.includes(action)) {
      issues.push(`${where}: acao desconhecida "${action}"`);
      return;
    }

    if (action === 'wait') {
      const duration = Number(raw.durationMs);
      if (!Number.isFinite(duration) || duration < 0 || duration > 30000) {
        issues.push(`${where}: durationMs invalido`);
        return;
      }
      steps.push({ action, durationMs: duration });
      return;
    }

    if (action === 'submit') {
      const strategies = toArray(raw.strategies);
      const invalid = strategies.filter((item) => !SUBMIT_STRATEGIES.includes(item));
      if (invalid.length) issues.push(`${where}: estrategia invalida ${invalid.join(', ')}`);
      const success = raw.success && typeof raw.success === 'object' ? raw.success : {};
      steps.push({
        action,
        submitSelectors: toArray(raw.submitSelectors),
        strategies: strategies.filter((item) => SUBMIT_STRATEGIES.includes(item)),
        success: {
          selector: toArray(success.selector),
          whenEditorEmpty: success.whenEditorEmpty === true,
          whenEditorCleared: success.whenEditorCleared === true,
          waitMs: Number.isFinite(Number(success.waitMs)) ? Number(success.waitMs) : 4000
        },
        timeoutMs: Number.isFinite(Number(raw.timeoutMs)) ? Number(raw.timeoutMs) : 25000
      });
      return;
    }

    const selectors = toArray(raw.selectors);
    if (!selectors.length) {
      issues.push(`${where}: sem selectors`);
      return;
    }

    const step = { action, selectors };
    if (action === 'setValue') step.value = String(raw.value || 'prompt');
    if (action === 'triggerEvents') step.events = toArray(raw.events).length ? toArray(raw.events) : ['input', 'change'];
    if (action === 'paste') step.files = toArray(raw.files);
    if (action === 'waitFor') step.timeoutMs = Number.isFinite(Number(raw.timeoutMs)) ? Number(raw.timeoutMs) : 30000;
    steps.push(step);
  });

  return { steps, issues };
}

/**
 * Valida uma plataforma inteira no formato v2.
 * @param {any} provider
 */
export function validateProvider(provider) {
  const issues = [];
  const id = provider?.id || '(sem id)';

  const { issues: stepIssues } = normalizeSteps(provider?.steps);
  for (const issue of stepIssues) issues.push(`${id}: ${issue}`);

  const actions = (provider?.steps || []).map((step) => step?.action);
  if (!actions.includes('submit')) issues.push(`${id}: nenhum passo submit`);
  if (!actions.includes('setValue')) issues.push(`${id}: nenhum passo setValue`);

  const capture = provider?.capture;
  if (!capture || !toArray(capture.container).length) issues.push(`${id}: capture.container vazio`);
  if (!capture || !toArray(capture.content).length) issues.push(`${id}: capture.content vazio`);

  if (provider?.share) {
    if (!toArray(provider.share.trigger).length) issues.push(`${id}: share.trigger vazio`);
    if (typeof provider.share.urlPattern !== 'string' || !provider.share.urlPattern) issues.push(`${id}: share.urlPattern vazio`);
  }

  return issues;
}

/**
 * Descricao legivel do plano — usada no options (depuracao) e nos testes.
 * @param {any} provider
 */
export function describePlan(provider) {
  const { steps } = normalizeSteps(provider?.steps);
  return steps.map((step, index) => {
    if (step.action === 'submit') return `${index + 1}. submit (${step.strategies.join(' → ')})`;
    if (step.action === 'wait') return `${index + 1}. wait ${step.durationMs}ms`;
    if (step.action === 'setValue') return `${index + 1}. setValue ${step.value}`;
    return `${index + 1}. ${step.action}`;
  });
}
