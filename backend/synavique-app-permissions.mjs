import { APP_GATEWAY_NAMES } from '../mcp/app-tool-gateway.mjs';
import { sanitizeActivityText } from './synavique-activity.mjs';

const secret = /token|password|passwd|secret|credential|authorization|cookie|api.?key|private.?key|dataurl|base64/i;

// These are the existing run-owned App entry points, not wildcard grants or
// new MCP capabilities. Owner-confirmed changes never enter a remembered grant.
const reads = Object.freeze([APP_GATEWAY_NAMES.list, APP_GATEWAY_NAMES.describe, APP_GATEWAY_NAMES.read, 'awiw_show_media', 'awiw_media_chunk']);
export const SYNAVIQUE_APP_APPROVAL_MODES = Object.freeze(['ask', 'read', 'actions']);
export const SYNAVIQUE_APP_SERVER = 'awiw_synavique_app';

/** What an AI wants to do in AWIW, line by line for the person who is asked: the tool, then each argument.
 * @param {string} tool the entry point that was called @param {any} input */
export function synaviqueAppCallLines(tool, input) {
  const { toolName, argumentsJson, approvalRequestId: _id, ...given } = input || {};
  // The gateway takes the arguments as one JSON text. What cannot be read as such is shown as it came: the gateway refuses it anyway.
  try { Object.assign(given, JSON.parse(argumentsJson || '{}')); } catch { given.argumentsJson = argumentsJson; }
  const lines = Object.entries(given).slice(0, 20)
    .map(([key, value]) => `${key}: ${secret.test(key) ? '[redacted]' : sanitizeActivityText((typeof value === 'string' ? value : (JSON.stringify(value) ?? '')).replace(/\s+/g, ' '), 280)}`);
  return [typeof toolName === 'string' ? sanitizeActivityText(toolName, 160) : tool, ...lines];
}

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
