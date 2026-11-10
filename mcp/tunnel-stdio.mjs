// This child needs no provider credentials: the running AWIW HTTP owner owns
// them. Scrub inherited tunnel/provider secrets before importing app modules.
const url = process.env.AWIW_TUNNEL_AWIW_URL ?? 'http://127.0.0.1:4173';
const profile = process.env.AWIW_TUNNEL_PROFILE ?? 'planning-readonly';
const capabilityText = process.env.AWIW_TUNNEL_CAPABILITIES;
const discoveryPath = process.env.AWIW_TUNNEL_DISCOVERY_FILE;
const toolPresentation = process.env.AWIW_TUNNEL_TOOL_PRESENTATION ?? 'direct';
const eventsBridgeKey = process.env.AWIW_TUNNEL_EVENTS_BRIDGE;
const approvalCardKey = process.env.AWIW_TUNNEL_APPROVAL_CARD_BRIDGE;
const runtimeEnvironment = new Set(['PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'PATHEXT']);
for (const name of Object.keys(process.env)) if (!runtimeEnvironment.has(name.toUpperCase())) delete process.env[name];

try {
  if (process.argv.length !== 2) throw new Error();
  if (!['planning-readonly', 'image-create', 'partner'].includes(profile)) throw new Error();
  const { normalizeMcpCapabilities } = await import('./capabilities.mjs');
  if (capabilityText !== undefined && profile !== 'partner') throw new Error();
  const capabilities = normalizeMcpCapabilities(capabilityText === undefined ? undefined : JSON.parse(capabilityText));
  if (!['direct', 'gateway'].includes(toolPresentation) || toolPresentation === 'gateway'
    && !(profile === 'partner' && capabilities.includes('app-use'))) throw new Error();
  if (eventsBridgeKey !== undefined && (profile !== 'partner' || !capabilities.includes('app-use')
    || !/^[a-f0-9]{64}$/.test(eventsBridgeKey))) throw new Error();
  if (approvalCardKey !== undefined && (profile !== 'partner' || !capabilities.includes('app-use')
    || !/^[a-f0-9]{64}$/.test(approvalCardKey))) throw new Error();
  if (!/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?\/?$/i.test(url)) throw new Error();
  const base = new URL(url);
  if (base.port === '0') throw new Error();
  // Only the fixed owner environment selects a capability profile. Caller
  // arguments never select a profile, change scopes, shell command or node path.
  process.argv = [process.execPath, process.argv[1], '--profile', profile, '--url', url];
  if (capabilities.length) process.argv.push('--capabilities', capabilities.join(','));
  if (discoveryPath) process.env.AWIW_MCP_DISCOVERY_FILE = discoveryPath;
  if (toolPresentation === 'gateway') process.env.AWIW_MCP_TOOL_PRESENTATION = toolPresentation;
  // The managed owner chose this transport. Remote initialize.clientInfo and
  // tool arguments cannot select this provenance or claim a human approval.
  process.env.AWIW_MCP_MANAGED_CHATGPT = '1';
  if (eventsBridgeKey !== undefined) process.env.AWIW_MCP_EVENTS_BRIDGE = eventsBridgeKey;
  if (approvalCardKey !== undefined) process.env.AWIW_MCP_APPROVAL_CARD_BRIDGE = approvalCardKey;
  // Managed remote App connections confirm execution in their chat host. Direct
  // local STDIO keeps its existing local owner confirmation by default.
  if (profile === 'partner' && capabilities.includes('app-use')) process.env.AWIW_MCP_EXECUTION_CONFIRMATION = 'client';
  await import('./stdio.mjs');
} catch {
  process.stderr.write('Cannot start the AWIW planning tunnel. Use the managed loopback connection without arguments.\n');
  process.exitCode = 1;
}
