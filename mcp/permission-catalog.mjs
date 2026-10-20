import { createAwiwTools } from './tools.mjs';
import { selectMcpProfileTools } from './profiles.mjs';
import { APP_CAPABILITY, MCP_CAPABILITIES, BASE_PLANNING_TOOLS, PARTNER_PROFILE, normalizeMcpCapabilities } from './capabilities.mjs';

const counts = new Map();
export function partnerToolCount(value) {
  const selected = normalizeMcpCapabilities(value), key = selected.join(',');
  if (!counts.has(key)) {
    const tools = createAwiwTools({}, { profile: PARTNER_PROFILE, capabilities: selected });
    counts.set(key, selectMcpProfileTools(tools, PARTNER_PROFILE, selected).length);
  }
  return counts.get(key);
}
export function capabilityCatalog() {
  return MCP_CAPABILITIES.map(({ id, label, scope, toolNames }) => ({ id, label, scope,
    toolCount: id === APP_CAPABILITY ? partnerToolCount([id]) - BASE_PLANNING_TOOLS.length : toolNames.length }));
}
