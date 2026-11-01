import { APP_GATEWAY_NAMES } from '../mcp/app-tool-gateway.mjs';

// These are the existing run-owned App entry points, not wildcard grants or
// new MCP capabilities. Owner-confirmed changes never enter a remembered grant.
const reads = Object.freeze([APP_GATEWAY_NAMES.list, APP_GATEWAY_NAMES.describe, APP_GATEWAY_NAMES.read, 'awiw_show_media', 'awiw_media_chunk']);
export const SYNAVIQUE_APP_APPROVAL_MODES = Object.freeze(['ask', 'read', 'actions']);
export const SYNAVIQUE_APP_SERVER = 'awiw_synavique_app';

export function synaviqueAppApprovalMode(settings) {
  const mode = settings?.permissions?.appApproval ?? 'ask';
  if (!SYNAVIQUE_APP_APPROVAL_MODES.includes(mode)) throw Object.assign(new Error('Choose a supported AWIW approval setting.'), { code: 'INVALID_APP_APPROVAL' });
  return mode;
}

export function synaviqueAppApprovedTools(settings) {
  const mode = synaviqueAppApprovalMode(settings);
  return mode === 'ask' ? [] : mode === 'read' ? [...reads] : [...reads, APP_GATEWAY_NAMES.action];
}

export function synaviqueCodexAppApprovalTools(settings) {
  const approved = new Set(synaviqueAppApprovedTools(settings));
  return Object.fromEntries([...reads, APP_GATEWAY_NAMES.action, APP_GATEWAY_NAMES.ownerRequest]
    .map(name => [name, { approval_mode: approved.has(name) ? 'approve' : 'prompt' }]));
}

export function synaviqueClaudeAppApprovalTools(settings) {
  return synaviqueAppApprovedTools(settings).map(name => `mcp__${SYNAVIQUE_APP_SERVER}__${name}`);
}

export function synaviqueClaudeAppAskTools(settings) {
  const approved = new Set(synaviqueAppApprovedTools(settings));
  return [...reads, APP_GATEWAY_NAMES.action, APP_GATEWAY_NAMES.ownerRequest].filter(name => !approved.has(name))
    .map(name => `mcp__${SYNAVIQUE_APP_SERVER}__${name}`);
}
