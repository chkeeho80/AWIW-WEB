import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { toJSONSchema } from 'zod/v4';
import { createAppDirectorTools } from '../mcp/app-director-tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createDirectorMcpGuidance, directorMcpGuidanceQuerySchema } from '../backend/director-mcp-guidance.mjs';
import { directorMcpCreateSchema, directorMcpPlanSaveSchema, directorMcpRequirementsSaveSchema } from '../backend/director-mcp-authoring.mjs';

const projectId = 'film-guidance';
function fixture() {
  const owner = createDirectorMcpGuidance(), calls = [];
  const http = { async request(request, options) { calls.push({ request, options });
    if (request.path === '/api/director/mcp/guidance') return (await owner.handle({ method: 'GET', path: request.path, query: request.query })).data;
    return { accepted: request.body };
  } };
  const tools = new Map(createAppDirectorTools(http).map(tool => [tool.name, tool]));
  return { http, calls, tools };
}

test('guidance uses one exact read owner route with shared strict schema, signal and actor', async () => {
  const f = fixture(), tool = f.tools.get('awiw_app_director_guidance_get');
  assert.equal(tool.inputSchema, directorMcpGuidanceQuerySchema);
  assert.equal(tool.annotations.readOnlyHint, true); assert.equal(tool.appEffect.confirmation, 'none');
  const controller = new AbortController(), actor = { provider: 'fixture' };
  const value = await tool.execute({}, { signal: controller.signal, actor });
  assert.equal(value.topic, 'start');
  assert.deepEqual(f.calls, [{ request: { path: '/api/director/mcp/guidance', query: { topic: 'start' } }, options: { signal: controller.signal, actor } }]);
  for (const invalid of [{ topic: 'all' }, { topic: 'film-review', environmentId: 'env' }, { projectId: '../x' }, { topic: ['start'] },
    { topic: 'start', genre: 'radio' }, { topic: 'start', method: 'POST' }, { topic: 'start', limit: 1 }]) await assert.rejects(tool.execute(invalid));
  assert.equal(f.calls.length, 1, 'invalid selectors must not contact an owner');
});

test('gateway discovery and exact read consume useful topic content while action gateway refuses the same read', async t => {
  const f = fixture(), server = createAwiwMcpServer({ http: f.http, profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway' });
  const client = new Client({ name: 'director-guidance-fixture', version: '1' }, { versionNegotiation: { mode: 'legacy' } });
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(b); await client.connect(a);
  t.after(async () => { await client.close(); await server.close(); });
  const discovered = await client.callTool({ name: 'awiw_app_discover', arguments: { domain: 'director', limit: 50 } });
  assert.ok(discovered.structuredContent.data.items.some(row => row.name === 'awiw_app_director_guidance_get'));
  const described = await client.callTool({ name: 'awiw_app_describe', arguments: { toolName: 'awiw_app_director_guidance_get' } });
  assert.equal(described.structuredContent.data.invocation.gatewayName, 'awiw_app_read');
  assert.equal(f.calls.length, 0, 'discover/describe must not probe a model or work');
  const args = { toolName: 'awiw_app_director_guidance_get', argumentsJson: JSON.stringify({ topic: 'repair-choice' }) };
  const result = await client.callTool({ name: 'awiw_app_read', arguments: args });
  assert.notEqual(result.isError, true); assert.equal(result.structuredContent.data.topic, 'repair-choice');
  assert.ok(result.structuredContent.data.guidance.some(line => /one repair and then stop on failure/.test(line)));
  const denied = await client.callTool({ name: 'awiw_app_action', arguments: args });
  assert.equal(denied.isError, true); assert.equal(denied.structuredContent.error.status, 403);
  assert.equal(f.calls.length, 1);
});

test('plan/requirement adapters preserve shared interpretation, typed evidence and applied decision receipts', async () => {
  const f = fixture(), requestId = '11111111-2222-4333-8444-55555555555a';
  const receipt = await createDirectorMcpGuidance().read({ topic: 'repair-choice' });
  const repairDecisions = [{ defectId: 'edge', options: [{ action: 'trim', assessment: 'A usable source range preserves the event.' }],
    chosenAction: 'trim', reason: 'Preserve the good take.' }];
  const planInput = { projectId, requestId, expectedRevision: 3, appliedGuidance: receipt.appliedGuidance, repairDecisions };
  const plan = f.tools.get('awiw_app_director_plan_save');
  assert.deepEqual(toJSONSchema(plan.inputSchema).properties.appliedGuidance, toJSONSchema(directorMcpPlanSaveSchema).properties.appliedGuidance);
  await plan.execute(planInput);
  assert.deepEqual(f.calls.at(-1).request.body, { requestId, expectedRevision: 3, appliedGuidance: receipt.appliedGuidance, repairDecisions });
  const original = '11111111-2222-4333-8444-55555555555b';
  const interpretation = { mappings: [{ sourceRequestId: original, start: 0, end: 4, kind: 'required', requirementIds: ['sound'] }] };
  const requirement = { id: 'sound', text: 'Keep sound.', kind: 'required', sourceIds: [], evidence: { modalities: ['audio'] } };
  const change = { projectId, requestId, expectedRevision: 4, userInstruction: 'Keep sound.', reason: 'Follow the explicit user condition.',
    requirements: [requirement], requestInterpretation: interpretation };
  await f.tools.get('awiw_app_director_requirements_save').execute(change);
  const { projectId: omitted, ...body } = change;
  assert.equal(omitted, projectId); assert.deepEqual(f.calls.at(-1).request.body, directorMcpRequirementsSaveSchema.parse(body));
  const create = f.tools.get('awiw_app_director_film_create');
  assert.equal(create.inputSchema, directorMcpCreateSchema, 'creation reuses the strict shared original request/condition schema');
});
