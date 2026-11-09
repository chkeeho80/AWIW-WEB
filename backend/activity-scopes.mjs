// Pure Activity filter catalog; no SQLite owner is imported by MCP registration.
export const ACTIVITY_SCOPES = {
  'mcp-calls': { domain:'mcp', actions:['mcp-call'] },
  'folder-sync-failures': {domain:'assets',actions:['scan'],statuses:['failed','partial','interrupted']},
  'folder-scans': {domain:'assets',actions:['scan']},
  'model-files': { domain:'assets', actions:['rename','move','quarantine','restore','model-delete'] },
  'comfy-updates': { domain:'comfy', actions:['core-update','nodes-update','git-update'] },
  'comfy-nodes': { domain:'comfy', actions:['node-git-install','node-local-install','node-registry-install','node-dependencies','node-enable','node-disable','node-remove','node-restore'] },
  'comfy-runtime': { domain:'comfy', actions:['launch'] },
  'comfy-model-downloads': { domain:'comfy', actions:['model-download'] },
  'prompt-ai': { domain:'prompts', actions:['ai'] },
  'music-ai': { domain:'prompts', actions:['music-ai'] },
  'radio-ai': { domain:'prompts', actions:['radio-ai'] },
  'director-ai': { domain:'prompts', actions:['director-ai'] },
  'civitai-downloads': { domain:'civitai', actions:['download'] },
};
