const rules = {
  'no-undef': 'error',
  'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'all' }],
  'no-unreachable': 'error',
};

export default [{
  files: [
    'backend/atomic-file-replace.mjs',
    'backend/comfy-video-project-records.mjs',
    'backend/comfy-inspection-memory.mjs',
    'backend/comfy-video-director-verification.mjs',
    'backend/director-inspection-memory.mjs',
    'backend/voice-transcription-timing.mjs',
  ],
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    globals: { structuredClone: 'readonly' },
  },
  rules,
}, {
  files: [
    'backend/director-mcp-film-actions.mjs',
    'backend/director-audio-measurement.mjs',
    'backend/director-mcp-audio-measurement-receipts.mjs',
    'backend/comfy-video-audio-cues.mjs',
    'backend/director-mcp-film-audio.mjs',
    'backend/director-mcp-film-repair.mjs',
    'backend/director-mcp-change-history.mjs',
    'backend/director-mcp-derived-references.mjs',
    'backend/director-mcp-errors.mjs',
    'backend/director-mcp-guidance.mjs',
    'backend/director-mcp-requirements.mjs',
    'backend/director-mcp-evidence.mjs',
    'backend/director-mcp-film-media.mjs',
    'backend/director-mcp-film-impact.mjs',
    'backend/director-mcp-film-policy.mjs',
    'backend/director-mcp-film-references.mjs',
    'backend/director-mcp-film.mjs',
    'mcp/director-media-results.mjs',
    'mcp/app-director-film-tools.mjs',
  ],
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    globals: { structuredClone: 'readonly', Buffer: 'readonly', AbortController: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly' },
  },
  rules,
}, {
  files: [
    'src/lazy-workspace.js',
    'src/composer-video-project-state.js',
    'src/composer-video-audio-record.js',
    'src/composer-video-settings.js',
    'src/composer-video-single.js',
    'src/composer-video-archive.js',
    'src/composer-video-shell.js',
  ],
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    globals: { document: 'readonly' },
  },
  rules,
}];
