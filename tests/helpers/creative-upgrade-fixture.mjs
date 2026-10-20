// Isolated simulated release: add one synthetic operation to the two module
// declarations in memory. Production files, server, transport and OAuth code
// remain unchanged. Never import this helper into the application.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

let raw = '';
for await (const chunk of process.stdin) {
  raw += chunk;
  assert.ok(Buffer.byteLength(raw) <= 64 * 1024, 'bounded synthetic credentials only');
}
const input = JSON.parse(raw);
const appMode = input.capability === 'app-use';
assert.ok(input.capability === undefined || appMode);
const fixtureRoot = resolve('.development/' + (appMode ? 'app-wide-mcp-2026-10-19' : 'creative-mcp-permission-2026-10-19') + '/oauth-fixtures');
assert.ok(resolve(input.directory).startsWith(fixtureRoot + sep));
const name = appMode ? 'awiw_future_app_status' : 'awiw_image_variation_generate';
const state = { calls: 0, modified: new Set() };
globalThis[Symbol.for('awiw.syntheticCreativeUpgrade')] = state;
const capabilityUrl = pathToFileURL(resolve('mcp/capabilities.mjs')).href;
const toolsUrl = pathToFileURL(resolve('mcp/tools.mjs')).href;
const descriptor = { name, domain: 'image', effect: 'create' };
const hook = registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url !== capabilityUrl && url !== toolsUrl) return result;
    if (appMode && url === capabilityUrl) return result;
    const source = Buffer.isBuffer(result.source) ? result.source.toString('utf8') : String(result.source);
    const marker = url === capabilityUrl
      ? 'export const CREATIVE_TOOL_REGISTRY = createCreativeToolRegistry([' : '  return [';
    assert.equal(source.split(marker).length, 2, 'fixture must patch one explicit declaration only');
    const declaration = url === capabilityUrl ? JSON.stringify(descriptor) + ',' : `{
      name: ${JSON.stringify(name)}, title: 'Synthetic future image operation',
      description: 'Fixture response only; never creates media or calls AWIW.',
      inputSchema: z.strictObject({ marker: z.literal('synthetic-upgrade') }),
      annotations: { readOnlyHint: ${appMode}, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      async execute(input) {
        globalThis[Symbol.for('awiw.syntheticCreativeUpgrade')].calls++;
        return { fixture: true, marker: input.marker };
      }
    },`;
    state.modified.add(url);
    return { ...result, source: source.replace(marker, marker + '\n' + declaration) };
  },
});

// The global fetch guard makes an accidental call to the user's running app,
// a generation route or any external service fail immediately.
let unexpectedFetches = 0;
globalThis.fetch = async () => { unexpectedFetches++; throw new Error('Fixture must not fetch AWIW or an external service.'); };
const { createRemoteMcpOAuth } = await import('../../backend/remote-mcp-oauth.mjs');
const { createRemotePlanningMcp } = await import('../../mcp/remote-http.mjs');
const { CREATIVE_CAPABILITY, APP_CAPABILITY, LEGACY_MCP_CAPABILITY_IDS, partnerToolNames } = await import('../../mcp/capabilities.mjs');
const { createAwiwTools } = await import('../../mcp/tools.mjs');
const { APP_GATEWAY_NAMES } = await import('../../mcp/app-tool-gateway.mjs');
const broadCapability = appMode ? APP_CAPABILITY : CREATIVE_CAPABILITY;
const persistence = { enabled: true, directory: input.directory, platform: 'win32',
  protect: async value => Buffer.from('synthetic:' + value).toString('base64'),
  unprotect: async value => {
    const decoded = Buffer.from(value, 'base64').toString();
    assert.ok(decoded.startsWith('synthetic:')); return decoded.slice(10);
  } };
const oauth = await createRemoteMcpOAuth({ issuer: input.issuer, resource: input.issuer + '/mcp',
  ownerBaseUrl: 'http://127.0.0.1:1', persistence, toolCapabilities: [broadCapability] });
const target = input.issuer + '/mcp-image';
const approvedBefore = oauth.approvedCount(), creativeApprovedBefore = oauth.partnerApprovedCount();
let newApprovals = 0;
oauth.approve = () => { newApprovals++; throw new Error('An upgrade cannot request another approval.'); };
const endpoint = createRemotePlanningMcp({ baseUrl: 'http://127.0.0.1:1', token: input.privateProbe,
  toolCapabilities: [broadCapability], getResource: path => input.issuer + path,
  authorizeBearer: (token, resource) => oauth.authorizeBearer(token, resource) });
const results = [];
try {
  for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
    for (const [kind, bearer] of [['creative', input.creativeBearer], ['legacy', input.legacyBearer]]) {
      const authorized = await oauth.authorizeBearer(bearer, target);
      assert.ok(authorized);
      assert.equal(authorized.scope, kind === 'creative' ? input.creativeScope : input.legacyScope);
      const requests = [];
      const transport = new StreamableHTTPClientTransport(new URL('http://localhost:54321/mcp-image'), {
        requestInit: { headers: { authorization: 'Bearer ' + bearer } },
        fetch: async (url, init) => {
          const request = new Request(url, init);
          request.headers.set('host', new URL(request.url).host);
          requests.push(JSON.parse(await request.clone().text()).method);
          return endpoint.handler(request);
        },
      });
      const client = new Client({ name: 'future-release-fixture', version: '1' }, { versionNegotiation: { mode } });
      try {
        await client.connect(transport);
        assert.equal(client.getProtocolEra(), era);
        const names = (await client.listTools()).tools.map(value => value.name);
        const selected = kind === 'creative' ? [broadCapability] : appMode ? [CREATIVE_CAPABILITY] : [...LEGACY_MCP_CAPABILITY_IDS];
        const expected = partnerToolNames(selected, { tools: createAwiwTools({}, { profile: 'partner', capabilities: selected }) });
        const gateway=appMode&&kind==='creative';let exposed=names.includes(name),authorizedToolCount=expected.length;
        assert.deepEqual([...names].sort(), (gateway?[...Object.values(APP_GATEWAY_NAMES),'awiw_show_media','awiw_media_chunk']:expected).sort());
        if(gateway){
          assert.equal(names.includes(name),false,'The imported entry catalog remains stable after a native function is added');
          const discovered=await client.callTool({name:APP_GATEWAY_NAMES.list,arguments:{query:name,limit:5}});
          assert.notEqual(discovered.isError,true);const data=discovered.structuredContent.data;
          assert.equal(data.authorizedToolCount,expected.length);assert.equal(data.total,1);assert.equal(data.items[0].name,name);
          assert.equal(data.items[0].details.invocation.gatewayName,APP_GATEWAY_NAMES.read);
          exposed=true;authorizedToolCount=data.authorizedToolCount;
        }
        assert.equal(exposed,kind==='creative');
        const callsBefore = state.calls;
        const result = await client.callTool(gateway?{name:APP_GATEWAY_NAMES.read,arguments:{toolName:name,argumentsJson:JSON.stringify({marker:'synthetic-upgrade'})}}:{ name, arguments: { marker: 'synthetic-upgrade' } }).catch(() => ({ isError: true }));
        if (kind === 'creative') {
          assert.notEqual(result.isError, true);
          assert.deepEqual(result.structuredContent, { data: { fixture: true, marker: 'synthetic-upgrade' } });
          assert.equal(state.calls, callsBefore + 1);
        } else {
          assert.equal(result.isError, true);
          assert.equal(state.calls, callsBefore, 'excluded future tool must never execute for an old bearer');
        }
        assert.ok(requests.includes('tools/list')); assert.ok(requests.includes('tools/call'));
        results.push({ era, kind, toolCount: names.length, authorizedToolCount, exposed, called: result.isError !== true });
      } finally { await client.close(); }
    }
  }
  assert.equal(state.modified.size, appMode ? 1 : 2); assert.equal(state.calls, 2); assert.equal(unexpectedFetches, 0);
  assert.equal(newApprovals, 0); assert.equal(oauth.pending().length, 0);
  assert.equal(oauth.approvedCount(), approvedBefore); assert.equal(oauth.partnerApprovedCount(), creativeApprovedBefore);
  process.stdout.write(JSON.stringify({ fixture: true, results, newApprovals, pendingApprovals: 0,
    approvedBefore, approvedAfter: oauth.approvedCount(), creativeApprovedBefore,
    creativeApprovedAfter: oauth.partnerApprovedCount(), unexpectedFetches }) + '\n');
} finally {
  await endpoint.close(); await oauth.close(); hook.deregister();
  delete globalThis[Symbol.for('awiw.syntheticCreativeUpgrade')];
}
