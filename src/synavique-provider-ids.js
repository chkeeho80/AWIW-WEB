export const SYNAVIQUE_PROVIDERS = Object.freeze(['codex', 'claude', 'grok', 'gemini']);
export const SYNAVIQUE_PEERS = Object.freeze(['codex', 'claude']);
export const synaviqueProviderName = id => ({ codex: 'Codex', claude: 'Claude', grok: 'Grok', gemini: 'Gemini' })[id] || 'SYNAVIQUE';
export const synaviqueProviderMark = id => ({ codex: 'Cx', claude: 'Cl', grok: 'Gk', gemini: 'Ge' })[id] || 'S';
