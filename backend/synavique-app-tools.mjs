import { APP_GATEWAY_NAMES } from '../mcp/app-tool-gateway.mjs';
import { MEDIA_TOOL_NAMES } from '../mcp/media-tools.mjs';
import { localAppMcpConfiguration } from '../mcp/local-app-connection.mjs';

const profiles = new WeakMap();
const invalid = () => Object.assign(new Error('The current SYNAVIQUE app connection is unavailable.'), { code: 'SYNAVIQUE_APP_CONNECTION_CLOSED' });

// Only the running application issues this ephemeral configuration. It never
// edits native user configuration, stored room settings or another session.
export function synaviqueAppProfileConfiguration(profile) {
  const state = profiles.get(profile);
  if (!state || state.closed) throw invalid();
  return structuredClone(state.config);
}

// Work lifecycle context comes from the owning service, never a prompt or a
// copied public profile. It changes only the finite native turn budget.
export function synaviqueAppProfileRunContext(profile) {
  synaviqueAppProfileConfiguration(profile);
  return structuredClone(profiles.get(profile).runContext);
}

export function synaviqueAppProfilePreamble(profile) {
  synaviqueAppProfileConfiguration(profile);
  return 'This AWIW task is connected to the application-owned local MCP server named awiw_synavique_app. Use this attached server\'s awiw_app_* and media tools for this work. To show saved image, video or audio results in this conversation, call awiw_show_media with exact current asset IDs; successful presentations are rendered by this chat and retained with its history. Playback is not model perception. Other globally configured AWIW apps, codex_apps/awiw connectors, remote AWIW servers and browser sessions can point to different installations and data; do not substitute them for this connection. If the attached local server or a needed tool is unavailable, report that exact connection problem. Tool availability is not approval: follow the current user request and the existing per-call native permission controls.';
}

export function createSynaviqueAppTools({ baseUrl, appRoot, roomId, runId, provider, conversationPurpose, executionMode, lease }) {
  if (!['codex', 'claude'].includes(provider) || ![roomId, runId].every(value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value))) throw new TypeError('Bind the app connection to one current room, run and provider.');
  const hasRunContext = conversationPurpose !== undefined || executionMode !== undefined;
  if (hasRunContext && (!['director-ai-influencer', 'director-canvas'].includes(conversationPurpose) || !['production', 'read-only'].includes(executionMode))) throw new TypeError('Use one declared application-owned work lifecycle.');
  if (lease && (!hasRunContext || typeof lease.token !== 'string' || typeof lease.close !== 'function')) throw new TypeError('Use an application-owned work lease.');
  const config = localAppMcpConfiguration({ appRoot, baseUrl, presentation: 'gateway', executionConfirmation: 'client', ...(lease ? { influencerRunLease: lease.token } : {}) });
  const toolNames = [...Object.values(APP_GATEWAY_NAMES), ...MEDIA_TOOL_NAMES];
  const writes = new Set([APP_GATEWAY_NAMES.action, APP_GATEWAY_NAMES.ownerRequest]);
  const profile = Object.freeze({ kind: 'synavique-app-v1', serverName: 'awiw_synavique_app', roomId, runId, provider,
    toolNames: Object.freeze(toolNames), toolAccess: Object.freeze(toolNames.map(name => Object.freeze({ name, readOnly: !writes.has(name) }))) });
  const state = { config, closed: false, runContext: hasRunContext ? { purpose: conversationPurpose, mode: executionMode } : null };
  profiles.set(profile, state);
  return { profile, close() { state.closed = true; lease?.close(); } };
}
