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
  ],
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    globals: { structuredClone: 'readonly' },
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
