import { isAbsolute, resolve } from 'node:path';
import { APP_CAPABILITY, PARTNER_PROFILE } from './capabilities.mjs';

// Both the native connection guide and in-app conversations use the same
// permission/profile contract. Presentation changes discovery, not authority.
export function localAppMcpConfiguration({ appRoot, baseUrl, nodeExecutable = process.execPath, presentation = 'direct', executionConfirmation = 'local', influencerRunLease }) {
  if (!isAbsolute(appRoot || '') || !isAbsolute(nodeExecutable || '') || !['direct', 'gateway'].includes(presentation) || !['local', 'client'].includes(executionConfirmation)) throw new TypeError('Use an installed app root, Node executable and supported tool presentation.');
  if (influencerRunLease !== undefined && (typeof influencerRunLease !== 'string' || !/^[a-f0-9]{64}$/.test(influencerRunLease))) throw new TypeError('Use a server-issued AI creation run lease.');
  let url;
  try { url = new URL(baseUrl); } catch { throw new TypeError('Use the running AWIW loopback origin.'); }
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new TypeError('Use the running AWIW loopback origin.');
  return {
    command: nodeExecutable,
    args: [resolve(appRoot, 'mcp', 'stdio.mjs'), '--url', url.origin, '--profile', PARTNER_PROFILE, '--capabilities', APP_CAPABILITY],
    cwd: resolve(appRoot),
    ...(presentation === 'gateway' || influencerRunLease !== undefined ? { env: {
      ...(presentation === 'gateway' ? { AWIW_MCP_TOOL_PRESENTATION: 'gateway', AWIW_MCP_EXECUTION_CONFIRMATION: executionConfirmation } : {}),
      ...(influencerRunLease !== undefined ? { AWIW_MCP_INFLUENCER_RUN_LEASE: influencerRunLease } : {}),
    } } : {}),
  };
}
