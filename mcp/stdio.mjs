import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createAwiwHttpClient } from './awiw-http-client.mjs';
import { createAwiwMcpServer } from './server.mjs';
import { MCP_HELP, parseMcpArgs } from './cli.mjs';
import { splitMcpOptions } from './scopes.mjs';
import { createMcpDiscoveryReporter, observeMcpDiscovery } from './discovery-diagnostics.mjs';
import { managedChatGptActor } from './actor.mjs';

try {
  const { profile, capabilities, ...options } = parseMcpArgs(process.argv.slice(2));
  if (options.help) process.stderr.write(MCP_HELP);
  else {
    const { scopes, connection } = splitMcpOptions(options);
    // No application bootstrap/import here: the web server owns stores and
    // Comfy processes. Protocol probes can safely start a sibling MCP process.
    const discoveryPath = process.env.AWIW_MCP_DISCOVERY_FILE;
    const toolPresentation = process.env.AWIW_MCP_TOOL_PRESENTATION ?? 'direct';
    const executionConfirmation = process.env.AWIW_MCP_EXECUTION_CONFIRMATION ?? 'local';
    const managedChatGpt = process.env.AWIW_MCP_MANAGED_CHATGPT === '1';
    const eventsBridgeKey = process.env.AWIW_MCP_EVENTS_BRIDGE;
    const approvalCardKey = process.env.AWIW_MCP_APPROVAL_CARD_BRIDGE;
    const influencerRunLease = process.env.AWIW_MCP_INFLUENCER_RUN_LEASE;
    delete process.env.AWIW_MCP_DISCOVERY_FILE;
    delete process.env.AWIW_MCP_TOOL_PRESENTATION;
    delete process.env.AWIW_MCP_EXECUTION_CONFIRMATION;
    delete process.env.AWIW_MCP_MANAGED_CHATGPT;
    delete process.env.AWIW_MCP_EVENTS_BRIDGE;
    delete process.env.AWIW_MCP_APPROVAL_CARD_BRIDGE;
    delete process.env.AWIW_MCP_INFLUENCER_RUN_LEASE;
    if (eventsBridgeKey !== undefined && (!managedChatGpt || profile !== 'partner' || !capabilities?.includes('app-use')
      || !/^[a-f0-9]{64}$/.test(eventsBridgeKey))) throw new TypeError('Invalid managed Events bridge.');
    if (approvalCardKey !== undefined && (!managedChatGpt || profile !== 'partner' || !capabilities?.includes('app-use')
      || !/^[a-f0-9]{64}$/.test(approvalCardKey))) throw new TypeError('Invalid managed approval card bridge.');
    if (!['local', 'client'].includes(executionConfirmation) || executionConfirmation === 'client'
      && !(profile === 'partner' && capabilities?.includes('app-use'))) throw new TypeError('Invalid execution confirmation mode.');
    if (influencerRunLease !== undefined && (profile !== 'partner' || !capabilities?.includes('app-use')
      || !/^[a-f0-9]{64}$/.test(influencerRunLease))) throw new TypeError('Invalid AI creation run lease.');
    const http = createAwiwHttpClient({ ...connection, maxResponseBytes: 4_000_000,
      ...(influencerRunLease !== undefined ? { influencerRunLease } : {}),
      ...(approvalCardKey !== undefined ? { approvalCardKey } : {}),
      ...(eventsBridgeKey !== undefined ? { eventsKey: eventsBridgeKey } : {}) });
    const reporter = await createMcpDiscoveryReporter(discoveryPath).catch(() => null);
    const transport = observeMcpDiscovery(new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: 4_000_000 }), reporter);
    const handle = serveStdio(() => createAwiwMcpServer({ http, profile, capabilities, toolPresentation, executionConfirmation,
      ...(approvalCardKey !== undefined ? { youtubeActionCardBridge: { request: (op, input, { signal } = {}) => {
        if (!['prepare', 'status', 'decide'].includes(op)) throw new TypeError('Invalid YouTube action card operation.');
        return http.request({ method: 'POST', path: '/api/youtube/action-card/' + op, body: input },
          { ...(signal ? { signal } : {}), actor: managedChatGptActor() });
      } } } : {}),
      ...(approvalCardKey !== undefined ? { privateUploadCardBridge: { request: (op, input, { signal } = {}) => {
        if (!['prepare', 'status', 'decide'].includes(op)) throw new TypeError('Invalid private upload card operation.');
        return http.request({ method: 'POST', path: '/api/youtube/private-upload-card/' + op, body: input },
          { ...(signal ? { signal } : {}), actor: managedChatGptActor() });
      } } } : {}),
      ...(approvalCardKey !== undefined ? { approvalCardBridge: { request: (op, input, { signal } = {}) => {
        if (!['prepare', 'status', 'decide'].includes(op)) throw new TypeError('Invalid approval card operation.');
        return http.request({ method: 'POST', path: '/api/youtube/approval-probe/' + op, body: input },
          { ...(signal ? { signal } : {}), actor: managedChatGptActor() });
      } } } : {}),
      ...(eventsBridgeKey !== undefined ? { eventsBridge: { request: (method, params, { signal } = {}) => http.request({
        method: 'POST', path: '/api/mcp/events/protocol', body: { method, params },
      }, { ...(signal ? { signal } : {}), actor: managedChatGptActor() }) } } : {}),
      ...(managedChatGpt ? { actor: managedChatGptActor(), onToolCall: async event => {
        try { await http.request({ method: 'POST', path: '/api/mcp/audit', body: event }, { signal: AbortSignal.timeout(2000) }); }
        catch { process.stderr.write('AWIW MCP audit event could not be recorded.\n'); throw new Error('Audit observer unavailable.'); }
      } } : {}), ...scopes }), {
      transport, legacy: 'serve', onerror: () => process.stderr.write('AWIW MCP transport error.\n'),
    });
    let closing;
    const close = () => closing ??= Promise.allSettled([http.close(), handle.close()]).then(() => reporter?.close());
    process.stdin.once('end', close);
    process.stdin.once('error', close);
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
      void close().then(() => { process.exitCode = 0; });
    });
  }
} catch {
  process.stderr.write('Cannot start AWIW MCP. Use --help and a valid HTTP loopback URL.\n');
  process.exitCode = 1;
}
