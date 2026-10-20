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
  rules: {
    'no-undef': 'error',
    'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'all' }],
    'no-unreachable': 'error',
  },
}];
