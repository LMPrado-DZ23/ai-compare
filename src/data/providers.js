/**
 * Catálogo de provedores oficiais.
 *
 * Regras de manutenção:
 * - `url` deve ser HTTPS, apontar para o domínio oficial e abrir direto na área de chat.
 * - `id` é estável: aparece em dados salvos, então nunca renomeie um id existente.
 * - `api` só existe quando há adaptador em `src/core/api.js`.
 */

/** @typedef {'chat'|'research'|'code'|'agents'|'custom'} ProviderCategory */

export const CATEGORIES = [
  { id: 'chat', label: 'Conversas', hint: 'Assistentes generalistas' },
  { id: 'research', label: 'Pesquisa', hint: 'Busca, fontes e análise' },
  { id: 'code', label: 'Código & API', hint: 'Build, IDE e endpoints' },
  { id: 'agents', label: 'Agentes', hint: 'Tarefas autônomas' },
  { id: 'custom', label: 'Personalizados', hint: 'Seus próprios links' },
];

const BASE_PROVIDERS = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    company: 'OpenAI',
    url: 'https://chatgpt.com/',
    color: '#10a37f',
    initial: 'C',
    category: 'chat',
    api: 'openai',
  },
  {
    id: 'claude',
    name: 'Claude',
    company: 'Anthropic',
    url: 'https://claude.ai/new',
    color: '#d97757',
    initial: 'C',
    category: 'chat',
    api: 'anthropic',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    company: 'Google',
    url: 'https://gemini.google.com/app',
    color: '#4285f4',
    initial: 'G',
    category: 'chat',
    api: 'gemini',
  },
  {
    id: 'grok',
    name: 'Grok',
    company: 'xAI',
    url: 'https://grok.com/',
    color: '#1b1f27',
    initial: 'G',
    category: 'chat',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    company: 'DeepSeek',
    url: 'https://chat.deepseek.com/',
    color: '#4d6bfe',
    initial: 'D',
    category: 'chat',
    api: 'deepseek',
  },
  {
    id: 'qwen',
    name: 'Qwen',
    company: 'Alibaba',
    url: 'https://chat.qwen.ai/',
    color: '#615ced',
    initial: 'Q',
    category: 'chat',
  },
  {
    id: 'kimi',
    name: 'Kimi',
    company: 'Moonshot AI',
    url: 'https://www.kimi.ai/',
    color: '#1f3a93',
    initial: 'K',
    category: 'chat',
  },
  {
    id: 'mistral',
    name: 'Le Chat',
    company: 'Mistral AI',
    url: 'https://chat.mistral.ai/chat',
    color: '#ff7000',
    initial: 'M',
    category: 'chat',
    api: 'mistral',
  },
  {
    id: 'copilot',
    name: 'Copilot',
    company: 'Microsoft',
    url: 'https://copilot.com/',
    color: '#0078d4',
    initial: 'C',
    category: 'chat',
  },
  {
    id: 'poe',
    name: 'Poe',
    company: 'Quora',
    url: 'https://poe.com/',
    color: '#5d5cde',
    initial: 'P',
    category: 'chat',
  },
  {
    id: 'huggingchat',
    name: 'HuggingChat',
    company: 'Hugging Face',
    url: 'https://huggingface.co/chat/',
    color: '#e5a400',
    initial: 'H',
    category: 'chat',
  },
  {
    id: 'zai',
    name: 'Z.ai',
    company: 'Zhipu AI',
    url: 'https://chat.z.ai/',
    color: '#1f6feb',
    initial: 'Z',
    category: 'chat',
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    company: 'MiniMax',
    url: 'https://www.minimax.io/',
    color: '#e23d3d',
    initial: 'M',
    category: 'chat',
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    company: 'Perplexity AI',
    url: 'https://www.perplexity.ai/',
    color: '#1fb8cd',
    initial: 'P',
    category: 'research',
  },
  {
    id: 'notebooklm',
    name: 'NotebookLM',
    company: 'Google',
    url: 'https://notebooklm.google.com/',
    color: '#2f6fd0',
    initial: 'N',
    category: 'research',
  },
  {
    id: 'lmarena',
    name: 'LMArena',
    company: 'LMArena',
    url: 'https://arena.ai/',
    color: '#7c3aed',
    initial: 'A',
    category: 'research',
  },
  {
    id: 'consensus',
    name: 'Consensus',
    company: 'Consensus',
    url: 'https://consensus.app/',
    color: '#0f766e',
    initial: 'C',
    category: 'research',
  },
  {
    id: 'elicit',
    name: 'Elicit',
    company: 'Elicit',
    url: 'https://elicit.com/',
    color: '#4f46e5',
    initial: 'E',
    category: 'research',
  },
  {
    id: 'aistudio',
    name: 'AI Studio',
    company: 'Google',
    url: 'https://aistudio.google.com/',
    color: '#34a853',
    initial: 'A',
    category: 'code',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    company: 'OpenRouter',
    url: 'https://openrouter.ai/chat',
    color: '#6467f2',
    initial: 'O',
    category: 'code',
    api: 'openrouter',
  },
  {
    id: 'groq',
    name: 'Groq',
    company: 'Groq',
    url: 'https://console.groq.com/playground',
    color: '#f55036',
    initial: 'G',
    category: 'code',
    api: 'groq',
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    company: 'Cerebras',
    url: 'https://cloud.cerebras.ai/',
    color: '#f15a24',
    initial: 'C',
    category: 'code',
    api: 'cerebras',
  },
  {
    id: 'ollama',
    name: 'Ollama',
    company: 'Ollama',
    url: 'https://ollama.com/',
    color: '#3a3f47',
    initial: 'O',
    category: 'code',
    api: 'ollama',
  },
  {
    id: 'v0',
    name: 'v0',
    company: 'Vercel',
    url: 'https://v0.app/',
    color: '#111418',
    initial: 'v0',
    category: 'code',
  },
  {
    id: 'lovable',
    name: 'Lovable',
    company: 'Lovable',
    url: 'https://lovable.dev/',
    color: '#f0618f',
    initial: 'L',
    category: 'code',
  },
  {
    id: 'bolt',
    name: 'Bolt',
    company: 'StackBlitz',
    url: 'https://bolt.new/',
    color: '#1389fd',
    initial: 'B',
    category: 'code',
  },
  {
    id: 'replit',
    name: 'Replit',
    company: 'Replit',
    url: 'https://replit.com/',
    color: '#f26207',
    initial: 'R',
    category: 'code',
  },
  {
    id: 'cursor',
    name: 'Cursor',
    company: 'Anysphere',
    url: 'https://cursor.com/',
    color: '#2a2d34',
    initial: 'C',
    category: 'code',
  },
  {
    id: 'manus',
    name: 'Manus',
    company: 'Manus',
    url: 'https://manus.im/',
    color: '#2b2f3a',
    initial: 'M',
    category: 'agents',
  },
  {
    id: 'genspark',
    name: 'Genspark',
    company: 'Genspark',
    url: 'https://www.genspark.ai/',
    color: '#0e9488',
    initial: 'G',
    category: 'agents',
  },
  {
    id: 'dola',
    name: 'Dola',
    company: 'Dola',
    url: 'https://www.dola.com/chat/',
    color: '#7c3aed',
    initial: 'D',
    category: 'chat',
  },
  {
    id: 'duckai',
    name: 'Duck.ai',
    company: 'DuckDuckGo',
    url: 'https://duck.ai/',
    color: '#de5833',
    initial: 'D',
    category: 'chat',
  },
  {
    id: 'deepai',
    name: 'DeepAI',
    company: 'DeepAI',
    url: 'https://deepai.org/chat',
    color: '#2563eb',
    initial: 'D',
    category: 'chat',
  },
  {
    id: 'mimo',
    name: 'MiMo Studio',
    company: 'Xiaomi',
    url: 'https://aistudio.xiaomimimo.com/#/c',
    color: '#ff6900',
    initial: 'M',
    category: 'chat',
  },
  {
    id: 'lumo',
    name: 'Lumo',
    company: 'Proton',
    url: 'https://lumo.proton.me/',
    color: '#6d4aff',
    initial: 'L',
    category: 'chat',
  },
  {
    id: 'braveleo',
    name: 'Brave Leo',
    company: 'Brave',
    url: 'https://brave.com/leo/',
    color: '#fb542b',
    initial: 'B',
    category: 'chat',
  },
  {
    id: 'ecogpt',
    name: 'EcoGPT',
    company: 'EcoGPT',
    url: 'https://ecogpt.com/',
    color: '#16a34a',
    initial: 'E',
    category: 'chat',
  },
];

/**
 * Metadados de enquadramento e automação por provedor.
 *
 * - supportIframe: o provedor aceita ser embutido (com os headers removidos
 *   pela extensão). `false` = só abre em aba, com motivo documentado.
 * - supportUrlQuery/urlTemplate: envia a pergunta pela URL ({query}), mais
 *   confiável do que digitar no campo.
 * - adapter: adaptador de preenchimento/leitura em extension-src/adapters.ts.
 * - enabled/hidden: controle de exibição no Diretório.
 */
const PROVIDER_FLAGS = {
  chatgpt: { supportIframe: true, supportUrlQuery: true, urlTemplate: 'https://chatgpt.com/?q={query}', adapter: 'chatgpt' },
  claude: { supportIframe: true, supportUrlQuery: false, adapter: 'claude' },
  gemini: {
    supportIframe: false,
    supportUrlQuery: false,
    adapter: 'gemini',
    blockedReason: 'Google recusa enquadramento; a IA entra pela aba orquestrada',
  },
  deepseek: { supportIframe: true, supportUrlQuery: false, adapter: 'deepseek' },
  perplexity: {
    supportIframe: false,
    supportUrlQuery: true,
    urlTemplate: 'https://www.perplexity.ai/search?q={query}',
    blockedReason: 'Perplexity recusa enquadramento; a IA entra pela aba orquestrada',
  },
  grok: { supportIframe: true, supportUrlQuery: false },
  qwen: { supportIframe: false, supportUrlQuery: false, blockedReason: 'Qwen recusa enquadramento; a IA entra pela aba orquestrada' },
  kimi: { supportIframe: true, supportUrlQuery: false },
  mistral: { supportIframe: true, supportUrlQuery: false },
  copilot: { supportIframe: true, supportUrlQuery: false },
  poe: { supportIframe: true, supportUrlQuery: false },
  huggingchat: { supportIframe: true, supportUrlQuery: false },
  zai: { supportIframe: true, supportUrlQuery: false },
  minimax: { supportIframe: true, supportUrlQuery: false },
  notebooklm: { supportIframe: false, blockedReason: 'Google bloqueia enquadramento' },
  lmarena: { supportIframe: true, supportUrlQuery: true, urlTemplate: 'https://arena.ai/?q={query}' },
  consensus: { supportIframe: false, blockedReason: 'aplicação bloqueia enquadramento' },
  elicit: { supportIframe: false, blockedReason: 'aplicação bloqueia enquadramento' },
  aistudio: { supportIframe: true, supportUrlQuery: false },
  openrouter: { supportIframe: true, supportUrlQuery: false },
  groq: { supportIframe: true, supportUrlQuery: false },
  cerebras: { supportIframe: true, supportUrlQuery: false },
  ollama: { supportIframe: false, blockedReason: 'site institucional, não é chat' },
  v0: { supportIframe: true, supportUrlQuery: false },
  lovable: { supportIframe: true, supportUrlQuery: false },
  bolt: { supportIframe: true, supportUrlQuery: false },
  replit: { supportIframe: true, supportUrlQuery: false },
  cursor: { supportIframe: false, blockedReason: 'site institucional, não é chat' },
  manus: { supportIframe: true, supportUrlQuery: false },
  genspark: { supportIframe: true, supportUrlQuery: false },
  dola: { supportIframe: false, blockedReason: 'enquadramento ainda não testado' },
  duckai: { supportIframe: false, blockedReason: 'consentimento/cookies bloqueiam iframe' },
  deepai: { supportIframe: false, blockedReason: 'enquadramento não testado; use atalho' },
  mimo: { supportIframe: false, blockedReason: 'enquadramento não testado; use atalho' },
  lumo: { supportIframe: false, blockedReason: 'enquadramento não testado; use atalho' },
  braveleo: { supportIframe: false, blockedReason: 'recurso do navegador Brave, não é site de chat' },
  ecogpt: { supportIframe: false, blockedReason: 'enquadramento não testado; use atalho' },
};

const DEFAULTS = { supportIframe: true, supportUrlQuery: false, enabled: true, hidden: false };

/** Catálogo final: dados do provedor + metadados de enquadramento. */
export const PROVIDERS = BASE_PROVIDERS.map((provider) => ({
  ...DEFAULTS,
  ...(PROVIDER_FLAGS[provider.id] ?? {}),
  ...provider,
})).filter((provider) => provider.enabled && !provider.hidden);

/** Metadados usados pelo build da extensão (inclui provedores ocultos). */
export const PROVIDER_METADATA = BASE_PROVIDERS.map((provider) => ({
  ...DEFAULTS,
  ...(PROVIDER_FLAGS[provider.id] ?? {}),
  ...provider,
}));
export const DEFAULT_PROVIDER_IDS = ['chatgpt', 'claude', 'gemini', 'deepseek'];

/** Limite de painéis por workspace. */
export const MAX_PANELS = 12;

/** Mapa id -> provedor para consultas O(1). */
export const PROVIDER_BY_ID = new Map(PROVIDERS.map((p) => [p.id, p]));

/** Rótulo curto de categoria. */
export function categoryLabel(id) {
  return CATEGORIES.find((c) => c.id === id)?.label ?? 'Serviço';
}
