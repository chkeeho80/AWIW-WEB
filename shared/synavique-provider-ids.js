export const SYNAVIQUE_PROVIDERS = Object.freeze(['codex', 'claude', 'grok', 'gemini']);
export const synaviqueProviderName = id => ({ codex: 'Codex', claude: 'Claude', grok: 'Grok', gemini: 'Gemini' })[id] || 'SYNAVIQUE';
