/**
 * E2E: carrega a extensao em Chromium real e exercita as paginas.
 *
 * Prova que o pacote de dist/ e carregavel e que as telas principais montam.
 * NAO prova automacao em site real: isso exige conta logada em cada plataforma
 * (ver docs/limitacoes.md).
 */

import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createRelay } from '../relay/server.js';
import { PROVIDERS } from '../src/core/catalog.js';
import { BRAND } from '../src/core/brand.js';
import { PROMPT_PACKS, TEMPLATES as PROMPT_LIBRARY } from '../src/plus/data/templates.js';
import { DEBATE_MODES } from '../src/plus/core/debate.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const dist = join(root, 'dist');
const profile = join(root, '.tmp', 'e2e-profile');
const shots = join(root, 'docs', 'evidence');

const results = [];
function pass(name, detail = '') {
  results.push(`PASS ${name}${detail ? ` — ${detail}` : ''}`);
  console.log(results.at(-1));
}
function fail(name, error) {
  const message = error instanceof Error ? error.message : String(error);
  results.push(`FAIL ${name} — ${message}`);
  console.error(results.at(-1));
}

async function extensionId(context) {
  const workers = context.serviceWorkers();
  if (workers.length) return new URL(workers[0].url()).host;
  const worker = await context.waitForEvent('serviceworker', { timeout: 15000 });
  return new URL(worker.url()).host;
}

async function main() {
  await rm(profile, { recursive: true, force: true });
  await mkdir(profile, { recursive: true });
  await mkdir(shots, { recursive: true });

  const context = await chromium.launchPersistentContext(profile, {
    headless: false,
    // E2E_CHANNEL=msedge roda no Microsoft Edge instalado (padrão: Chromium do Playwright).
    channel: process.env.E2E_CHANNEL || undefined,
    args: [
      `--disable-extensions-except=${dist}`,
      `--load-extension=${dist}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=Translate,DisableLoadExtensionCommandLineSwitch'
    ]
  });

  const relay = createRelay();
  const relayPort = await relay.listen(0);
  const consoleErrors = [];

  try {
    const id = await extensionId(context);
    const worker = context.serviceWorkers()[0];
    pass('extensao carregada', `id ${id}`);
    const userAgent = await worker.evaluate(() => navigator.userAgent);
    const browserName = /Edg\//.test(userAgent) ? 'Microsoft Edge' : /Chrome\//.test(userAgent) ? 'Chromium/Chrome' : 'desconhecido';
    if (process.env.E2E_CHANNEL === 'msedge') assert.equal(browserName, 'Microsoft Edge', `pedido Edge, rodou ${userAgent}`);
    pass('navegador', `${browserName} — ${userAgent.match(/(Edg|Chrome)\/[\d.]+/)?.[0] || userAgent}`);

    /* ----------------------------------------------------------------- home */
    const home = await context.newPage();
    await home.setViewportSize({ width: 1440, height: 1000 });
    await home.goto(`chrome-extension://${id}/ui/home.html`, { waitUntil: 'domcontentloaded' });
    await home.waitForSelector('#models .tile', { timeout: 10000 });
    assert.equal(await home.title(), BRAND.name, `titulo da home deveria ser ${BRAND.name}`);

    const models = await home.locator('#models .tile[data-id]').count();
    assert.equal(models, PROVIDERS.length, `esperava ${PROVIDERS.length} modelos, veio ${models}`);
    const agents = await home.locator('#agents .tile').count();
    assert.equal(agents, 8, `esperava 8 agentes, veio ${agents}`);
    const navs = await home.locator('.sidebar .nav-item').count();
    assert.ok(navs >= 5, `navegacao incompleta: ${navs}`);
    pass('home: modelos, agentes e navegacao', `${models} modelos, ${agents} agentes, ${navs} itens`);

    const chatgptTile = home.locator('#models .tile[data-id="chatgpt"]');
    await home.screenshot({ path: join(shots, 'home.png') });
    pass('screenshot da home');

    const pressedBefore = await chatgptTile.getAttribute('aria-pressed');
    await chatgptTile.click();
    await home.waitForTimeout(250);
    const pressedAfter = await chatgptTile.getAttribute('aria-pressed');
    assert.notEqual(pressedBefore, pressedAfter, 'clicar no modelo deveria alternar');
    pass('tile de modelo alterna', `${pressedBefore} -> ${pressedAfter}`);

    // Favoritos: semeia uma execucao e confere que a sidebar renderiza.
    await worker.evaluate(() =>
      chrome.storage.local.set({
        favoriteRuns: [{ id: 'run_fav', createdAt: Date.now(), prompt: 'Favorito de teste', panels: [] }]
      })
    );
    await home.reload({ waitUntil: 'domcontentloaded' });
    await home.waitForSelector('#favoritesList:not([hidden])', { timeout: 10000 });
    const favoriteText = String(await home.locator('#favoritesList').textContent());
    assert.match(favoriteText, /Favorito de teste/);
    pass('favoritos aparecem na sidebar');

    await home.fill('#q', 'Qual o melhor banco digital do Brasil?');
    const [compareFromHome] = await Promise.all([
      context.waitForEvent('page', { timeout: 15000 }),
      home.press('#q', 'Enter')
    ]);
    await compareFromHome.waitForLoadState('domcontentloaded');
    assert.match(compareFromHome.url(), /compare\.html\?q=/, `url inesperada: ${compareFromHome.url()}`);
    pass('envio da home abre o comparador');
    await compareFromHome.close();
    await home.close();

    /* ---------------------------------------------------------- comparador */
    const page = await context.newPage();
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      const url = message.location()?.url || '';
      // Só erros da NOSSA extensão. "chrome-extension://invalid/" é sonda de extensões
      // feita por site de terceiro dentro do painel, não defeito nosso.
      if (url.startsWith(`chrome-extension://${id}/`)) consoleErrors.push(`${url}: ${message.text()}`);
    });

    await page.goto(`chrome-extension://${id}/ui/compare.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#chips .chip', { state: 'attached', timeout: 10000 });

    const chips = await page.locator('#chips .chip').count();
    assert.equal(chips, PROVIDERS.length, `esperava ${PROVIDERS.length} chips, veio ${chips}`);
    pass(`${PROVIDERS.length} plataformas no seletor`);

    const panels = await page.locator('#panels .panel').count();
    assert.ok(panels >= 1 && panels <= 9, `paineis fora do limite: ${panels}`);
    pass('paineis montados', `${panels} paineis`);

    const panelIds = await page
      .locator('#panels .panel')
      .evaluateAll((nodes) => nodes.map((node) => node.dataset.provider));
    const catalog = new Map(PROVIDERS.map((provider) => [provider.id, provider]));
    const expectedFrames = panelIds.filter((id) => catalog.get(id)?.embed !== false).length;
    const frames = await page.locator('#panels iframe').count();
    assert.equal(frames, expectedFrames, `paineis embutiveis deveriam ter iframe (${expectedFrames}), veio ${frames}`);
    pass('iframes criados', `${frames} de ${panels} (os demais abrem em aba)`);

    // Alternar uma plataforma muda o numero de paineis.
    const before = await page.locator('#panels .panel').count();
    await page.click('#modelsToggle');
    await page.waitForTimeout(200);
    await page.locator('#chips .chip').nth(5).click();
    await page.waitForTimeout(300);
    const after = await page.locator('#panels .panel').count();
    assert.notEqual(before, after, 'clicar no chip deveria adicionar ou remover painel');
    pass('chip alterna painel', `${before} -> ${after}`);

    // Enviar sem prompt precisa recusar com mensagem, sem quebrar.
    await page.locator('#run').click();
    const status = await page.locator('#status').textContent();
    assert.match(String(status), /pergunta/i, `status inesperado: ${status}`);
    pass('validacao de prompt vazio');

    await page.screenshot({ path: join(shots, 'compare.png'), fullPage: false });
    pass('screenshot do comparador');

    // Pipeline de job: preencher e disparar tem de sair do estado "ociosa".
    await page.fill('#prompt', 'Qual o melhor banco digital do Brasil hoje?');
    await page.click('#run');
    await page.waitForTimeout(1200);
    const runStatus = String(await page.locator('#status').textContent());
    assert.match(runStatus, /Rodando|responderam|resposta/i, `status apos iniciar: ${runStatus}`);
    pass('job iniciado', runStatus.slice(0, 48));

    const states = await page.locator('#panels .dot').evaluateAll((nodes) => nodes.map((node) => node.dataset.state));
    assert.ok(states.some((state) => state !== 'idle'), `nenhum painel saiu de ociosa: ${states.join(',')}`);
    pass('painel saiu de ociosa', states.join(','));

    await page.click('#analysisToggle');
    await page.waitForTimeout(250);
    const favorite = page.locator('#favorite');
    assert.equal(await favorite.isDisabled(), false, 'botao Favoritar deveria habilitar depois de iniciar');
    await favorite.click();
    await page.waitForTimeout(400);
    assert.match(String(await favorite.textContent()), /Favoritado|Favoritar/);
    pass('favoritar execucao pelo comparador');

    /* ------------------------------------------- biblioteca (vinda do ai-compare) */
    await page.click('#libraryToggle');
    await page.waitForSelector('#libraryDrawer.visible', { timeout: 5000 });
    assert.equal(await page.locator('#analysisDrawer.visible').count(), 0, 'abrir a biblioteca deveria fechar a analise');
    const libraryItems = await page.locator('#libraryList .library-item').count();
    assert.equal(libraryItems, PROMPT_PACKS.length + PROMPT_LIBRARY.length, `itens da biblioteca: ${libraryItems}`);
    await page.fill('#prompt', 'Pergunta base');
    await page.locator('#libraryList .library-item button').first().click();
    const withPack = await page.inputValue('#prompt');
    assert.ok(withPack.startsWith(PROMPT_PACKS[0].prompt) && withPack.endsWith('Pergunta base'), 'modo de raciocinio deveria entrar antes da pergunta');
    pass('biblioteca de prompts', `${libraryItems} itens, aplica antes da pergunta`);

    /* -------------------------------------- debate e consenso (vindo do ai-compare) */
    await page.click('#debateToggle');
    await page.waitForSelector('#debateDrawer.visible', { timeout: 5000 });
    const modes = await page.locator('#debateMode option').count();
    assert.equal(modes, DEBATE_MODES.length, `modos de debate: ${modes}`);
    const panelCount = await page.locator('#panels .panel').count();
    const roleSelects = await page.locator('#debateTeam select').count();
    assert.equal(roleSelects, panelCount, `um papel por painel: ${roleSelects} vs ${panelCount}`);
    pass('gaveta de debate', `${modes} modos, ${roleSelects} participantes`);

    await page.fill('#prompt', 'Qual banco de dados usar para um SaaS pequeno?');
    await page.click('#debateStart');
    await page.waitForFunction(() => document.querySelectorAll('#debateLog li').length >= 2, null, { timeout: 10000 });
    assert.equal(await page.locator('#debateStop').isVisible(), true, 'botao Parar deveria aparecer durante o debate');
    assert.equal(await page.locator('#run').isDisabled(), true, 'Comparar deveria travar durante o debate');
    const debateLogText = String(await page.locator('#debateLog').textContent());
    assert.match(debateLogText, /Propostas →/, `log sem envio de proposta: ${debateLogText.slice(0, 200)}`);
    pass('debate envia a etapa de propostas aos paineis', debateLogText.slice(0, 80));
    await page.screenshot({ path: join(shots, 'debate.png') });
    await page.click('#debateStop');
    await page.waitForSelector('#debateStart:not([hidden])', { timeout: 15000 });
    assert.match(String(await page.locator('#debateLog').textContent()), /interrompido|Parando/i);
    assert.equal(await page.locator('#run').isDisabled(), false, 'Comparar deveria destravar ao parar');
    pass('parar debate devolve o controle sem inventar resultado');

    // Retomada: ponto salvo com a proposta do ChatGPT já respondida.
    await page.evaluate(async () => {
      const web = await import('/core/debate-web.js');
      const engine = await import('/plus/core/debate.js');
      const team = web.defaultRoles(['chatgpt', 'gemini']);
      let { debate } = web.prepareDebate({ goal: 'Retomada de teste', team, mode: 'consensus', maxRounds: 1 });
      debate = engine.record(debate, 'chatgpt', 'Proposta do ChatGPT já capturada antes da queda.');
      await chrome.storage.local.set({ [web.DEBATE_CHECKPOINT_KEY]: web.debateCheckpoint(debate, { names: { chatgpt: 'ChatGPT', gemini: 'Gemini' } }) });
    });
    await page.click('#debateToggle');
    await page.click('#debateToggle');
    await page.waitForSelector('#debateResumeBox:not([hidden])', { timeout: 5000 });
    assert.match(String(await page.locator('#debateResumeText').textContent()), /Retomada de teste.*1 resposta\(s\) já registrada\(s\)/);
    await page.click('#debateResume');
    await page.waitForFunction(() => /Propostas →/.test(document.getElementById('debateLog').textContent), null, { timeout: 30000 });
    const resumeLog = String(await page.locator('#debateLog').textContent());
    assert.match(resumeLog, /Propostas → Gemini/);
    assert.doesNotMatch(resumeLog, /Propostas → ChatGPT/, 'a proposta já registrada não pode ser reenviada');
    await page.click('#debateStop');
    await page.waitForSelector('#debateStart:not([hidden])', { timeout: 15000 });
    const kept = await worker.evaluate(async () => (await chrome.storage.local.get('debateCheckpoint')).debateCheckpoint);
    assert.ok(kept, 'interrompido continua disponível para retomar');
    await page.click('#debateDiscard');
    await page.waitForSelector('#debateResumeBox[hidden]', { state: 'attached', timeout: 5000 });
    pass('retomar debate continua de onde parou e nao reenvia o que foi respondido');

    // Perfis de API viram participantes marcáveis; a chave não aparece em lugar nenhum da tela.
    await worker.evaluate(() =>
      chrome.storage.local.set({
        apiProfiles: [{ id: 'p1', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b' }],
        apiProfileSecrets: { p1: 'gsk_SEGREDO_DE_TESTE_123456' },
        apiSecret: 'sk-SEGREDO_ANALISE_987654'
      })
    );
    await page.click('#debateToggle');
    await page.click('#debateToggle');
    await page.waitForSelector('#debateProfiles:not([hidden]) input', { timeout: 5000 });
    assert.match(String(await page.locator('#debateProfiles').textContent()), /Groq · llama-3.3-70b/);
    await page.locator('#debateProfiles input').check();
    await page.waitForFunction(() => /Groq/.test(document.getElementById('debateTeam').textContent), null, { timeout: 5000 });
    const compareHtml = await page.content();
    assert.doesNotMatch(compareHtml, /SEGREDO/, 'chave não pode ir para o DOM do comparador');
    await page.locator('#debateProfiles input').uncheck();
    pass('perfil de API vira participante do debate sem expor a chave');

    // Side panel / janela estreita: a gaveta não pode virar uma fita de 160 px.
    for (const width of [400, 768]) {
      await page.setViewportSize({ width, height: 820 });
      await page.waitForTimeout(250);
      const box = await page.locator('#debateDrawer').boundingBox();
      assert.ok(box && box.width >= width - 40, `gaveta em ${width}px ficou com ${box?.width}px`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `rolagem horizontal em ${width}px: ${overflow}px`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    pass('gaveta de debate usa a largura util em 400 e 768 px');
    await page.focus('#prompt');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
    assert.notEqual(outline, 'none', 'campo da pergunta sem foco visível');
    pass('foco de teclado visivel no campo da pergunta');

    // A liberacao de enquadramento tem que existir e ser estreita.
    // Cada aba do comparador registra seu proprio conjunto de regras; o
    // numero absoluto depende de quantas abas ficaram abertas.
    await page.waitForTimeout(400);
    const rules = await worker.evaluate(async () => chrome.declarativeNetRequest.getSessionRules());
    assert.ok(rules.length >= 24, `regras DNR inesperadas: ${rules.length}`);
    const bad = rules.filter((rule) => (rule.condition?.resourceTypes || []).some((type) => type !== 'sub_frame'));
    assert.deepEqual(bad, [], 'DNR nao pode atingir main_frame');
    const scoped = rules.every((rule) => Array.isArray(rule.condition?.tabIds) && rule.condition.tabIds.length === 1);
    assert.ok(scoped, 'toda regra DNR deve estar presa a uma aba');
    const removed = rules.every((rule) => {
      const response = rule.action?.responseHeaders || [];
      const request = rule.action?.requestHeaders || [];
      return response.every((header) => header.operation === 'remove') && request.every((header) => header.operation === 'set');
    });
    assert.ok(removed, 'DNR deveria apenas remover headers');
    pass('DNR restrita a sub_frame', `${rules.length} regras, por aba, apenas remocao`);

    /* -------------------------------------------------------------- opcoes */
    const options = await context.newPage();
    await options.goto(`chrome-extension://${id}/ui/options.html`, { waitUntil: 'domcontentloaded' });
    await options.waitForSelector('#providers .provider', { timeout: 10000 });
    const providers = await options.locator('#providers .provider').count();
    assert.equal(providers, PROVIDERS.length, `esperava ${PROVIDERS.length} checkboxes, veio ${providers}`);
    assert.ok(await options.locator('.sidebar').isVisible(), 'opcoes sem sidebar');
    assert.match(String(await options.locator('.page-title').textContent()), /Configura/);
    pass(`${PROVIDERS.length} plataformas nas opcoes`);

    // Chaves salvas (análise e perfil) nunca voltam para a tela de Configurações.
    await options.waitForSelector('#profileList .row', { timeout: 10000 });
    assert.match(String(await options.locator('#profileList').textContent()), /Groq · llama-3\.3-70b/);
    assert.equal(await options.inputValue('#apiKey'), '', 'campo da chave não pode vir preenchido');
    assert.match(String(await options.getAttribute('#apiKey', 'placeholder')), /chave salva/);
    assert.doesNotMatch(await options.content(), /SEGREDO/, 'chave não pode ir para o DOM das opções');
    await options.click('#save');
    await options.waitForTimeout(400);
    const keptKey = await worker.evaluate(async () => (await chrome.storage.local.get('apiSecret')).apiSecret);
    assert.equal(keptKey, 'sk-SEGREDO_ANALISE_987654', 'salvar com o campo vazio mantém a chave');
    pass('configuracoes: perfis listados, chaves fora do DOM, campo vazio mantem a chave');

    // Provedor que ECOA a chave (no erro e na resposta): a tela nunca pode mostrá-la.
    const echoServer = createServer((req, res) => {
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
      if (req.method === 'OPTIONS') {
        res.writeHead(204, cors);
        res.end();
        return;
      }
      const auth = String(req.headers.authorization || '');
      if (req.url.startsWith('/sse/')) {
        // Streaming com a chave partida: um caractere por evento SSE.
        res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream' });
        for (const ch of `eco ${auth} fim ${"texto depois da chave ".repeat(6)}`) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: ch } }] })}\n\n`);
        res.end('data: [DONE]\n\n');
        return;
      }
      if (req.url.startsWith('/bad/')) {
        res.writeHead(401, { ...cors, 'Content-Type': 'text/plain' });
        res.end(`invalid key: ${auth}`);
        return;
      }
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: `eco ${auth}` } }] }));
    });
    await new Promise((resolve) => echoServer.listen(0, '127.0.0.1', resolve));
    const echoPort = echoServer.address().port;
    const echoKey = 'sk-ECOADA-1234567890abcdef';
    try {
      for (const [base, expected] of [[`http://127.0.0.1:${echoPort}/v1`, /Conexão ok/], [`http://127.0.0.1:${echoPort}/bad/v1`, /Chave recusada/]]) {
        await options.fill('#apiBase', base);
        await options.fill('#apiModel', 'eco');
        await options.fill('#apiKey', echoKey);
        await options.click('#testApi');
        await options.waitForFunction((re) => new RegExp(re).test(document.getElementById('status').textContent), expected.source, { timeout: 15000 });
        const shown = String(await options.locator('#status').textContent());
        assert.doesNotMatch(shown, /ECOADA|1234567890abcdef/, `chave apareceu na tela: ${shown}`);
        assert.match(shown, /oculto/);
      }
    } finally {
      echoServer.close();
      await options.fill('#apiKey', '');
    }
    pass('analise no service worker oculta a chave ecoada pelo provedor (resposta e erro)');

    // Mesmo provedor, agora em streaming com a chave chegando 1 caractere por vez.
    const echoServer2 = echoServer;
    await new Promise((resolve) => echoServer2.listen(0, '127.0.0.1', resolve));
    const ssePort = echoServer2.address().port;
    try {
      const streamed = await options.evaluate(
        ({ base, key }) =>
          new Promise((resolve) => {
            const shown = [];
            const port = chrome.runtime.connect({ name: 'analyze' });
            port.onMessage.addListener((message) => {
              if (message.type === 'delta') shown.push(message.text);
              if (message.type === 'done' || message.type === 'error') resolve({ shown, final: message.text || message.message });
            });
            port.postMessage({ type: 'start', request: { protocol: 'openai', baseUrl: base, model: 'eco', apiKey: key, messages: [{ role: 'user', content: 'oi' }], stream: true } });
          }),
        { base: `http://127.0.0.1:${ssePort}/sse/v1`, key: echoKey }
      );
      assert.ok(streamed.shown.length > 0, 'houve deltas');
      for (const text of streamed.shown) {
        for (let n = 4; n <= echoKey.length; n += 1) assert.ok(!text.includes(echoKey.slice(0, n)), `delta mostrou "${echoKey.slice(0, n)}"`);
      }
      assert.match(streamed.final, /eco Bearer \[oculto\] fim/);
    } finally {
      echoServer2.close();
    }
    pass('streaming: chave partida em 1 caractere por evento nunca aparece, nem o começo');

    const presets = await options.locator('#apiPreset option').count();
    assert.ok(presets >= 6, `presets insuficientes: ${presets}`);
    pass('presets de API', `${presets - 1} disponiveis`);

    await options.screenshot({ path: join(shots, 'options.png') });
    pass('screenshot das opcoes');

    /* --------------------------------------------------------------- tarefas */
    const tasks = await context.newPage();
    await tasks.goto(`chrome-extension://${id}/ui/tasks.html`, { waitUntil: 'domcontentloaded' });
    await tasks.waitForSelector('#taskProviders .provider', { timeout: 10000 });
    const providerBoxes = await tasks.locator('#taskProviders .provider').count();
    assert.equal(providerBoxes, PROVIDERS.length, `esperava ${PROVIDERS.length} modelos na tarefa, veio ${providerBoxes}`);

    await tasks.fill('#taskPrompt', 'Qual o melhor banco digital para PJ hoje?');
    await tasks.fill('#taskEmail', 'dono@exemplo.com');
    await tasks.locator('#taskProviders .provider input').nth(0).check();
    await tasks.locator('#taskProviders .provider input').nth(1).check();
    await tasks.click('#createTask');
    await tasks.waitForSelector('#tasks .row', { timeout: 5000 });
    const taskRows = await tasks.locator('#tasks .row').count();
    assert.equal(taskRows, 1, `esperava 1 tarefa, veio ${taskRows}`);
    pass('tarefa agendada pela UI');

    await tasks.screenshot({ path: join(shots, 'tasks.png') });
    pass('screenshot das tarefas');
    await tasks.close();

    const alarm = await worker.evaluate(async () => chrome.alarms.get('arena-tasks'));
    assert.ok(alarm, 'alarme de tarefas não foi criado');
    pass('alarme de tarefas registrado', alarm ? `a cada ${alarm.periodInMinutes} min` : '');

    /* ------------------------------------------------------------- timeline */
    const seed = await context.newPage();
    await seed.goto(`chrome-extension://${id}/ui/history.html`, { waitUntil: 'domcontentloaded' });
    await seed.evaluate(async () => {
      const store = await import('/core/store.js');
      await store.saveRun({
        id: 'run_e2e_timeline',
        createdAt: Date.now(),
        prompt: 'Timeline de teste',
        panels: [
          {
            providerId: 'chatgpt',
            name: 'ChatGPT',
            status: 'done',
            text: 'Resposta sintética longa o suficiente para o teste da timeline.',
            shareUrl: 'https://chatgpt.com/share/e2e'
          }
        ],
        analysis: 'Análise sintética'
      });
    });
    await seed.close();

    const timeline = await context.newPage();
    await timeline.goto(`chrome-extension://${id}/ui/timeline.html`, { waitUntil: 'domcontentloaded' });
    await timeline.waitForSelector('.entry', { timeout: 10000 });
    const entries = await timeline.locator('.entry').count();
    assert.equal(entries, 1, `esperava 1 entrada, veio ${entries}`);
    assert.match(String(await timeline.locator('.entry-text').textContent()), /Resposta sintética/);
    assert.equal(await timeline.locator('#exportMarkdown').isDisabled(), false, 'export deveria habilitar');
    pass('timeline renderiza e habilita export');
    await timeline.screenshot({ path: join(shots, 'timeline.png') });
    pass('screenshot da timeline');
    await timeline.close();

    /* --------------------------------------------------------------- remote */
    const remote = await context.newPage();
    await remote.goto(`chrome-extension://${id}/ui/remote.html`, { waitUntil: 'domcontentloaded' });
    await remote.waitForFunction(() => {
      const node = document.querySelector('#fingerprint');
      return node && node.textContent && node.textContent !== '…';
    }, { timeout: 10000 });
    const fingerprint = String(await remote.locator('#fingerprint').textContent());
    assert.equal(fingerprint.length, 32, `fingerprint inesperado: ${fingerprint}`);

    await remote.fill('#relayUrl', `http://127.0.0.1:${relayPort}`);
    await remote.click('#connect');
    await remote.waitForFunction(() => document.querySelector('#relayStatus')?.textContent === 'conectado', { timeout: 15000 });
    pass('remote conectado ao relay local');

    await remote.click('#makeTicket');
    await remote.waitForSelector('#ticketBox:not([hidden])', { timeout: 10000 });
    const ticketCode = String(await remote.locator('#ticketCode').textContent());
    assert.match(ticketCode, /^t_/, `ticket inesperado: ${ticketCode}`);
    pass('ticket de pareamento gerado', ticketCode.slice(0, 12));
    await remote.screenshot({ path: join(shots, 'remote.png') });
    pass('screenshot do remote');
    await remote.close();

    /* ----------------------------------------------------------------- geo */
    const geo = await context.newPage();
    await geo.goto(`chrome-extension://${id}/ui/report.html`, { waitUntil: 'domcontentloaded' });
    await geo.waitForSelector('#status', { timeout: 10000 });
    await geo.waitForTimeout(500);
    const geoStatus = String(await geo.locator('#status').textContent());
    assert.match(geoStatus, /execu|compara/i, `status do GEO inesperado: ${geoStatus}`);
    pass('pagina GEO responde', geoStatus.slice(0, 60));

    await geo.screenshot({ path: join(shots, 'geo.png') });
    pass('screenshot do GEO');

    /* --------------------------------------------- autoteste: todas em iframe */
    const selftest = await context.newPage();
    selftest.on('console', (message) => {
      if (message.type() === 'error' && (message.location()?.url || '').startsWith(`chrome-extension://${id}/`)) {
        consoleErrors.push(`selftest: ${message.text()}`);
      }
    });
    const [download] = await Promise.all([
      selftest.waitForEvent('download', { timeout: 240000 }),
      selftest.goto(`chrome-extension://${id}/ui/compare.html?selftest=gemini,claude`, { waitUntil: 'domcontentloaded' })
    ]);
    const report = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(report.format, 'ai-compare-autoteste-iframe/v1');
    assert.deepEqual(report.results.map((item) => item.id).sort(), ['claude', 'gemini']);
    for (const item of report.results) {
      assert.ok(['APROVADO', 'SEM_RESPOSTA', 'SEM_CAMPO', 'NAO_EMBUTE', 'RESPOSTA_ERRADA', 'ERRO'].includes(item.verdict), item.verdict);
      // Perfil de teste sem login: aprovar aqui seria falso positivo.
      assert.notEqual(item.verdict, 'APROVADO', `${item.id} aprovado sem login: suspeito`);
    }
    const summaryText = String(await selftest.locator('#selftestSummary').textContent());
    assert.match(summaryText, /Concluído: 0 de 2 aprovadas/);
    const leftover = await selftest.evaluate(async () => (await import('/core/store.js')).listRuns());
    assert.ok(!leftover.some((run) => run.prompt === report.prompt), 'autoteste não pode ir para o histórico');
    pass('autoteste de iframe gera relatório honesto', report.results.map((item) => `${item.id}=${item.verdict}`).join(' '));
    await selftest.screenshot({ path: join(shots, 'selftest.png') });
    await selftest.close();

    /* ------------------------------------------------------- batalha cega */
    const battle = await context.newPage();
    battle.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(`battle: ${message.text()}`);
    });
    await battle.goto(`chrome-extension://${id}/ui/battle.html`, { waitUntil: 'domcontentloaded' });
    const filler = ' Explicação com detalhes suficientes para contar como resposta útil.'.repeat(4);
    await battle.evaluate(async (extra) => {
      const store = await import('/core/store.js');
      await store.saveRun({
        id: 'run_battle_e2e',
        createdAt: Date.now(),
        prompt: 'Qual banco de dados usar num SaaS pequeno?',
        panels: [
          { providerId: 'chatgpt', name: 'ChatGPT', status: 'done', text: `PostgreSQL.${extra}`, error: '' },
          { providerId: 'claude', name: 'Claude', status: 'done', text: `SQLite no começo.${extra}`, error: '' }
        ]
      });
    }, filler);
    await battle.reload({ waitUntil: 'domcontentloaded' });
    await battle.waitForSelector('#duel:not([hidden])', { timeout: 10000 });
    const labelsBefore = `${await battle.locator('#labelA').textContent()} ${await battle.locator('#labelB').textContent()}`;
    assert.doesNotMatch(labelsBefore, /ChatGPT|Claude/, 'nomes nao podem aparecer antes do voto');
    await battle.click('#voteA');
    await battle.waitForSelector('#next:not([hidden])', { timeout: 5000 });
    const labelsAfter = `${await battle.locator('#labelA').textContent()} ${await battle.locator('#labelB').textContent()}`;
    assert.match(labelsAfter, /ChatGPT/);
    assert.match(labelsAfter, /Claude/);
    assert.equal(await battle.locator('#voteB').isDisabled(), true, 'voto duplo deveria estar bloqueado');
    const rankingRows = await battle.locator('#ranking tr').count();
    assert.equal(rankingRows, 2, `ranking deveria ter 2 linhas, veio ${rankingRows}`);
    const saved = await worker.evaluate(async () => (await chrome.storage.local.get('eloLadder')).eloLadder);
    assert.equal(saved.players.reduce((sum, player) => sum + player.games, 0), 2, 'uma partida = um jogo para cada lado');
    await battle.reload({ waitUntil: 'domcontentloaded' });
    await battle.waitForSelector('#ranking tr', { timeout: 5000 });
    pass('batalha cega: anonima ate o voto, Elo salvo e recarregado');
    await battle.screenshot({ path: join(shots, 'battle.png') });
    await battle.close();

    /* -------------------------------------------------------------- console */
    assert.deepEqual(consoleErrors, [], `erros de console na extensao:\n${consoleErrors.join('\n')}`);
    pass('sem erro de console na extensao');

    console.log(`\nE2E: ${results.filter((line) => line.startsWith('PASS')).length} PASS, 0 FAIL`);
  } catch (error) {
    fail('e2e', error);
    console.log(`\nE2E: ${results.filter((line) => line.startsWith('PASS')).length} PASS, 1 FAIL`);
    process.exitCode = 1;
  } finally {
    await context.close();
    await relay.close().catch(() => {});
  }
}

main().catch((error) => {
  console.error(`e2e quebrou: ${error?.message || error}`);
  process.exitCode = 1;
});
