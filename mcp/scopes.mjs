// One registry keeps CLI parsing, stdio forwarding and server validation aligned.
// Feature modules still require literal true for their own independent scope.
export const MCP_SCOPE_FLAGS = Object.freeze({
  '--allow-workflow-write': 'allowWorkflowWrite',
  '--allow-execution': 'allowExecution',
  '--allow-task-control': 'allowTaskControl',
  '--allow-runtime-control': 'allowRuntimeControl',
  '--allow-settings-write': 'allowSettingsWrite',
  '--allow-model-downloads': 'allowModelDownloads',
  '--allow-civitai-downloads': 'allowCivitaiDownloads',
  '--allow-curate-write': 'allowCurateWrite',
  '--allow-studio-write': 'allowStudioWrite',
  '--allow-studio-submit': 'allowStudioSubmit',
  '--allow-updates-refresh': 'allowUpdatesRefresh',
  '--allow-source-sync': 'allowSourceSync',
  '--allow-comfy-update-check': 'allowComfyUpdateCheck',
  '--allow-comfy-maintenance': 'allowComfyMaintenance',
  '--allow-launcher-presets': 'allowLauncherPresets',
  '--allow-comfy-environments': 'allowComfyEnvironments',
  '--allow-comfy-node-pack': 'allowComfyNodePack',
  '--allow-console-records': 'allowConsoleRecords',
  '--allow-comfy-diagnostics': 'allowComfyDiagnostics',
  '--allow-studio-refresh': 'allowStudioRefresh',
  '--allow-curate-queries': 'allowCurateQueries',
});
export const MCP_SCOPE_NAMES = Object.freeze(Object.values(MCP_SCOPE_FLAGS));

export function mcpScopeOptions(options) {
  return Object.fromEntries(MCP_SCOPE_NAMES.map(name => {
    const value = options[name] === undefined ? false : options[name];
    if (typeof value !== 'boolean') throw new TypeError('Use explicit boolean MCP scopes.');
    return [name, value];
  }));
}

export function splitMcpOptions(options) {
  const scopes = mcpScopeOptions(options);
  const connection = Object.fromEntries(Object.entries(options).filter(([name]) => !Object.hasOwn(scopes, name)));
  return { scopes, connection };
}
