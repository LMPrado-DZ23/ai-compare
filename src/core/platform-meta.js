/**
 * Ficha técnica de cada plataforma: fabricante, categoria, modalidades, modelos
 * e suporte a API. O catálogo junta isto com os passos de automação.
 *
 * Regra: nada aqui é "funcional". Funcional é o resultado do teste
 * (`src/data/platform-audit.json`), com data e motivo de falha.
 */

/** @type {Record<string, {vendor: string, category: string, modalities: string[], models?: string[], api?: string, docs?: string}>} */
export const PLATFORM_META = {
  chatgpt: { vendor: 'OpenAI', category: 'chat', modalities: ['texto', 'imagem', 'voz', 'arquivos'], models: ['GPT-5.x', 'o-series'], api: 'OpenAI-compat', docs: 'https://platform.openai.com/docs' },
  claude: { vendor: 'Anthropic', category: 'chat', modalities: ['texto', 'imagem', 'arquivos'], models: ['Claude Opus 5', 'Claude Sonnet 5'], api: 'Anthropic Messages', docs: 'https://docs.anthropic.com' },
  gemini: { vendor: 'Google', category: 'chat', modalities: ['texto', 'imagem', 'voz', 'vídeo', 'arquivos'], models: ['Gemini 3 Pro', 'Gemini 3 Flash'], api: 'Gemini API', docs: 'https://ai.google.dev' },
  grok: { vendor: 'xAI', category: 'chat', modalities: ['texto', 'imagem'], models: ['Grok 4', 'Grok 4 Fast'], api: 'xAI API', docs: 'https://docs.x.ai' },
  deepseek: { vendor: 'DeepSeek', category: 'chat', modalities: ['texto', 'arquivos'], models: ['DeepSeek V3.x', 'DeepSeek R1'], api: 'OpenAI-compat', docs: 'https://api-docs.deepseek.com' },
  qwen: { vendor: 'Alibaba', category: 'chat', modalities: ['texto', 'imagem'], models: ['Qwen3 Max', 'Qwen3 Coder'], api: 'DashScope', docs: 'https://help.aliyun.com' },
  qianwen: { vendor: 'Alibaba', category: 'chat', modalities: ['texto', 'imagem'], models: ['Qwen3'], api: 'DashScope' },
  kimi: { vendor: 'Moonshot AI', category: 'chat', modalities: ['texto', 'arquivos'], models: ['Kimi K2', 'Kimi K1.5'], api: 'Moonshot API', docs: 'https://platform.moonshot.ai' },
  mistral: { vendor: 'Mistral AI', category: 'chat', modalities: ['texto', 'imagem', 'código'], models: ['Mistral Large', 'Codestral'], api: 'Mistral API', docs: 'https://docs.mistral.ai' },
  copilot: { vendor: 'Microsoft', category: 'chat', modalities: ['texto', 'imagem', 'voz'], models: ['GPT-5', 'MAI'], api: 'Azure OpenAI' },
  poe: { vendor: 'Quora', category: 'chat', modalities: ['texto', 'imagem'], models: ['multi-provedor'], api: 'Poe API' },
  huggingchat: { vendor: 'Hugging Face', category: 'chat', modalities: ['texto', 'imagem'], models: ['open-source'], api: 'Inference API', docs: 'https://huggingface.co/docs' },
  zai: { vendor: 'Zhipu AI', category: 'chat', modalities: ['texto', 'imagem'], models: ['GLM-5'], api: 'Zhipu API', docs: 'https://docs.z.ai' },
  chatglm: { vendor: 'Zhipu AI', category: 'chat', modalities: ['texto'], models: ['GLM-5'], api: 'Zhipu API' },
  minimax: { vendor: 'MiniMax', category: 'chat', modalities: ['texto', 'imagem', 'vídeo'], models: ['MiniMax M2', 'Hailuo'], api: 'MiniMax API', docs: 'https://platform.minimaxi.com' },
  doubao: { vendor: 'ByteDance', category: 'chat', modalities: ['texto', 'imagem', 'voz'], models: ['Doubao 2.x'], api: 'Volcengine Ark' },
  yiyan: { vendor: 'Baidu', category: 'chat', modalities: ['texto', 'imagem'], models: ['ERNIE 5'], api: 'Baidu Qianfan' },
  yuanbao: { vendor: 'Tencent', category: 'chat', modalities: ['texto', 'imagem'], models: ['Hunyuan'], api: 'Tencent Hunyuan' },
  metaso: { vendor: 'Metaso', category: 'pesquisa', modalities: ['texto', 'arquivos'], models: ['Metaso Research'], api: 'não pública' },
  perplexity: { vendor: 'Perplexity', category: 'pesquisa', modalities: ['texto', 'arquivos'], models: ['Sonar'], api: 'Sonar API', docs: 'https://docs.perplexity.ai' },
  notebooklm: { vendor: 'Google', category: 'pesquisa', modalities: ['texto', 'áudio', 'arquivos'], models: ['Gemini'], api: 'não pública' },
  lmarena: { vendor: 'LMArena', category: 'comparação', modalities: ['texto', 'imagem'], models: ['multi-provedor'], api: 'não pública' },
  arena: { vendor: 'Arena', category: 'comparação', modalities: ['texto', 'imagem', 'vídeo'], models: ['multi-provedor'], api: 'não pública' },
  consensus: { vendor: 'Consensus', category: 'pesquisa', modalities: ['texto'], models: ['multi-provedor'], api: 'não pública' },
  elicit: { vendor: 'Elicit', category: 'pesquisa', modalities: ['texto', 'arquivos'], models: ['multi-provedor'], api: 'não pública' },
  genspark: { vendor: 'MainFunc', category: 'pesquisa', modalities: ['texto', 'imagem', 'arquivos'], models: ['multi-provedor'], api: 'não pública' },
  aistudio: { vendor: 'Google', category: 'api', modalities: ['texto', 'imagem', 'vídeo'], models: ['Gemini'], api: 'Gemini API', docs: 'https://ai.google.dev' },
  openrouter: { vendor: 'OpenRouter', category: 'api', modalities: ['texto', 'imagem'], models: ['multi-provedor'], api: 'OpenAI-compat', docs: 'https://openrouter.ai/docs' },
  groq: { vendor: 'Groq', category: 'api', modalities: ['texto', 'áudio'], models: ['Llama', 'Mixtral'], api: 'OpenAI-compat', docs: 'https://console.groq.com/docs' },
  cerebras: { vendor: 'Cerebras', category: 'api', modalities: ['texto'], models: ['Llama'], api: 'OpenAI-compat' },
  manus: { vendor: 'Monica', category: 'agente', modalities: ['texto', 'arquivos'], models: ['multi-provedor'], api: 'não pública' },
  v0: { vendor: 'Vercel', category: 'builder', modalities: ['texto', 'código'], models: ['v0'], api: 'v0 API' },
  lovable: { vendor: 'Lovable', category: 'builder', modalities: ['texto', 'código'], models: ['multi-provedor'], api: 'não pública' },
  bolt: { vendor: 'StackBlitz', category: 'builder', modalities: ['texto', 'código'], models: ['multi-provedor'], api: 'não pública' },
  replit: { vendor: 'Replit', category: 'builder', modalities: ['texto', 'código'], models: ['multi-provedor'], api: 'Replit API' },
  cursor: { vendor: 'Anysphere', category: 'builder', modalities: ['texto', 'código'], models: ['multi-provedor'], api: 'Cursor API' },
  xiaohongshu: { vendor: 'Xiaohongshu', category: 'chat', modalities: ['texto', 'imagem'], models: ['Dots'], api: 'não pública' },
  zhida: { vendor: 'Zhihu', category: 'pesquisa', modalities: ['texto'], models: ['ZhihuAI'], api: 'não pública' },
  dots: { vendor: 'Dots', category: 'chat', modalities: ['texto', 'voz'], models: ['dots.llm'], api: 'não pública' },
  nanoai: { vendor: 'NanoAI', category: 'chat', modalities: ['texto'], models: ['desconhecido'], api: 'não pública' }
};
