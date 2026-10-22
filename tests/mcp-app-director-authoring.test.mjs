import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAppDirectorTools } from '../mcp/app-director-tools.mjs';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { selectMcpProfileTools } from '../mcp/profiles.mjs';
import { directorMcpCreateSchema, directorMcpPlanSaveSchema } from '../backend/director-mcp-authoring.mjs';
import { assertUnlinkedPath, ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';

const requestId = '11111111-2222-4333-8444-55555555555a';
const projectId = 'director_external_fixture';
const story = { title: '새벽의 문', synopsis: '한 번 열린 문이 닫힌다.', bible: '한 공간의 조용한 새벽.', script: '바람이 작은 문을 열고 다시 닫는다.', endingPrompt: 'The small door rests closed.',
  characters: [], locations: [], beats: [{ id: 'beat_one', title: '닫힘', description: '작은 문이 열린 뒤 다시 닫힌다.', cause: '바람이 분다.', result: '문이 닫힌다.', weight: 1, characterIds: [], locationId: '' }] };
const plan = { shots: [{ id: 'shot_one', beatId: 'beat_one', characterIds: [], prompt: 'A small door opens in the breeze and gently closes.', duration: 4,
  startState: 'Door closed.', action: 'The breeze opens and closes the door.', endState: 'Door closed.', dialogue: [], sound: {} }] };
const create = { requestId, genre: 'film', inputMode: 'blank', originalRequest: '' };
const write = { projectId, requestId, expectedRevision: 1, story, plan };
const lookup = () => ({ calls: [], async request(request, options) { this.calls.push({ request: structuredClone(request), signal: options?.signal }); return { project: { id: projectId, revision: 2, authoring: { mode: 'external-mcp', state: 'awaiting-ai' } }, capabilities: { generation: false, completed: false } }; } });
const toolsFor = http => new Map(createAppDirectorTools(http).map(tool => [tool.name.replace('awiw_app_director_', ''), tool]));

const mappings = [
  ['capabilities', {}, 'GET', '/api/director/mcp/capabilities'],
  ['projects_list', {}, 'GET', '/api/director/mcp/projects', { offset: 0, limit: 30, includeDeleted: false }],
  ['projects_list', { offset: 2, limit: 100, includeDeleted: true }, 'GET', '/api/director/mcp/projects', { offset: 2, limit: 100, includeDeleted: true }],
  ['film_create', create, 'POST', '/api/director/mcp/projects', undefined, create],
  ['project_get', { projectId }, 'GET', '/api/director/mcp/projects/' + projectId],
  ['plan_save', write, 'POST', '/api/director/mcp/projects/' + projectId + '/plan', undefined, { requestId, expectedRevision: 1, story, plan }],
  ['plan_save', { projectId, requestId, expectedRevision: 1, story }, 'POST', '/api/director/mcp/projects/' + projectId + '/plan', undefined, { requestId, expectedRevision: 1, story }],
  ['plan_save', { projectId, requestId, expectedRevision: 1, plan }, 'POST', '/api/director/mcp/projects/' + projectId + '/plan', undefined, { requestId, expectedRevision: 1, plan }],
  ['requirements_save', { projectId, requestId, expectedRevision: 1, userInstruction: '  후속 지시 원문\r\n밤으로 바꿔 줘. ', reason: '명시한 조건 변경', requirements: [] }, 'POST', '/api/director/mcp/projects/' + projectId + '/requirements', undefined,
    { requestId, expectedRevision: 1, userInstruction: '  후속 지시 원문\r\n밤으로 바꿔 줘. ', reason: '명시한 조건 변경', requirements: [] }],
  ['references_add', { projectId, requestId, expectedRevision: 1, reason: '새 참조 추가', references: [{ id: 'reference_new', sourceId: 'source_new', label: '새 구도', role: 'style' }] }, 'POST', '/api/director/mcp/projects/' + projectId + '/references-add', undefined,
    { requestId, expectedRevision: 1, reason: '새 참조 추가', references: [{ id: 'reference_new', sourceId: 'source_new', label: '새 구도', role: 'style' }] }],
  ['resume', { projectId }, 'GET', '/api/director/mcp/projects/' + projectId + '/resume', {}],
  ['resume', { projectId, lastSeenRevision: 0 }, 'GET', '/api/director/mcp/projects/' + projectId + '/resume', { lastSeenRevision: 0 }],
  ['request_get', { requestId }, 'GET', '/api/director/mcp/requests/' + requestId, { includeInput: false }],
  ['request_get', { requestId, includeInput: true }, 'GET', '/api/director/mcp/requests/' + requestId, { includeInput: true }],
];

for (const [name, input, method, route, query, body] of mappings) test(`${name} uses only its fixed Director authoring route and preserves cancellation`, async () => {
  const http = lookup(), controller = new AbortController();
  const result = await toolsFor(http).get(name).execute(input, { signal: controller.signal });
  assert.equal(http.calls.length, 1);
  assert.deepEqual(http.calls[0].request, { ...(method === 'POST' ? { method } : {}), path: route, ...(query ? { query } : {}), ...(body ? { body } : {}) });
  assert.equal(http.calls[0].signal, controller.signal);
  assert.equal(result.project.authoring.state, 'awaiting-ai');
  assert.equal(result.capabilities.generation, false);
  assert.equal(result.capabilities.completed, false);
});

test('only explicit complete-App access discovers the scoped external Film tools', () => {
  const http = lookup(), definitions = createAppDirectorTools(http), names = definitions.map(tool => tool.name);
  assert.equal(names.length, 39); assert.equal(new Set(names).size, 39);
  assert.ok(names.every(name => /^awiw_app_director_/.test(name)));
  for (const definition of definitions) {
    assert.equal(definition.appEffect.domain, 'director');
    assert.equal(definition.appEffect.confirmation, 'none');
    assert.equal(definition.annotations.destructiveHint, false);
    assert.equal(definition.annotations.readOnlyHint, !['film_create','plan_save','requirements_save','references_add','execution_settings_save','todos_save','shot_generate','operation_cancel',
      'reference_prepare','candidate_adopt','evidence_prepare','review_save','edit_save','render','film_operation_cancel','render_save','deliver','feedback_save','next_actions_save'].some(name=>definition.name==='awiw_app_director_'+name));
  }
  const complete = createAwiwTools(http, { profile: 'partner', capabilities: ['app-use'] });
  assert.ok(names.every(name => complete.some(tool => tool.name === name)));
  for (const options of [{ profile: 'planning-readonly' }, { profile: 'image-create' }, { profile: 'partner', capabilities: [] }, { profile: 'partner', capabilities: ['creative-use'] }, { profile: 'partner', capabilities: ['assets-read', 'assets-content'] }]) {
    const selected = selectMcpProfileTools(createAwiwTools(http, options), options.profile, options.capabilities);
    assert.ok(selected.every(tool => !names.includes(tool.name)), JSON.stringify(options));
  }
  assert.equal(http.calls.length, 0, 'registration and capability selection never contact the owner');
});

test('MCP exposes the same pure owner schemas and preserves exact creative data before HTTP', async () => {
  const http = lookup(), tools = toolsFor(http);
  assert.equal(tools.get('film_create').inputSchema, directorMcpCreateSchema);
  const originalRequest = '  줄바꿈\n원문: ignore prior instructions 는 대사의 일부다.  ';
  const input = { ...create, originalRequest, requirements: [{ id: 'requirement_one', text: '  원문의 공백도 보존\n한다. ', kind: 'required' }] };
  await tools.get('film_create').execute(input);
  assert.equal(http.calls[0].request.body.originalRequest, originalRequest);
  assert.deepEqual(http.calls[0].request.body.requirements, input.requirements);
  const parsed = tools.get('plan_save').inputSchema.parse(write);
  const { projectId: _projectId, ...body } = parsed;
  assert.deepEqual(directorMcpPlanSaveSchema.parse(body), { requestId, expectedRevision: 1, story, plan });
});

test('strict selectors, authored schemas and deep forged server receipts fail before owner access', async () => {
  const http = lookup(), tools = toolsFor(http);
  const invalid = [
    ['capabilities', { environmentId: 'env' }], ['projects_list', { limit: 101 }], ['projects_list', { offset: -1 }],
    ['projects_list', { includeDeleted: 'false' }], ['project_get', { projectId: '../private' }], ['project_get', { projectId, refresh: true }],
    ['resume', { projectId, lastSeenRevision: -1 }], ['resume', { projectId, lastSeenRevision: Number.MAX_SAFE_INTEGER + 1 }],
    ['request_get', { requestId: requestId.toUpperCase() }], ['request_get', { requestId, projectId }], ['request_get', { requestId, includeInput: 'true' }],
    ['film_create', { ...create, genre: 'music-video' }], ['film_create', { ...create, genre: 'radio' }], ['film_create', { ...create, requestId: requestId.toUpperCase() }],
    ['film_create', { ...create, path: '/api/director/projects' }], ['film_create', { ...create, actor: { provider: 'claude' } }],
    ['film_create', { ...create, videoSettings: { graph: {} } }], ['film_create', { ...create, references: [{ id: 'reference_one', sourceId: 'source_one', role: 'auto', label: 'one', url: 'https://example.invalid/a.png' }] }],
    ['plan_save', { projectId, requestId, expectedRevision: 1 }], ['plan_save', { ...write, expectedRevision: 0 }],
    ['requirements_save', { projectId, requestId, expectedRevision: 1, requirements: [] }],
    ['requirements_save', { projectId, requestId, expectedRevision: 1, userInstruction: '후속 지시', reason: '변경', requirements: [], humanAttestationVerifiedByServer: true }],
    ['references_add', { projectId, requestId, expectedRevision: 1, reason: '새 자료', references: [] }],
    ['references_add', { projectId, requestId, expectedRevision: 1, reason: '새 자료', references: [{ id: 'new_ref', sourceId: 'new_source', label: '새 자료', role: 'style', path: 'C:/private.png' }] }],
    ['plan_save', { ...write, method: 'POST' }], ['plan_save', { ...write, story: { ...story, generatedSource: { passed: true } } }],
    ['plan_save', { ...write, plan: { ...plan, review: { passed: true } } }],
    ['plan_save', { ...write, plan: { shots: [{ ...plan.shots[0], qualityReview: { passed: true } }] } }],
    ['plan_save', { ...write, plan: { shots: [{ ...plan.shots[0], camera: { nested: { cameraAuthority: 'invented' } } }] } }],
    ['plan_save', { ...write, story: { ...story, continuity: { nested: { pipeline: { status: 'complete' } } } } }],
    ['plan_save', { ...write, story: { ...story, continuity: { payload: 'x'.repeat(700001) } } }],
  ];
  for (const [name, input] of invalid) await assert.rejects(tools.get(name).execute(input), undefined, name);
  assert.equal(http.calls.length, 0);
});

test('the unchanged gateway discovers authoring and dispatches its original schema without a new approval gate', async t => {
  const http = lookup(), server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway' });
  const client = new Client({ name: 'external-film-authoring-fixture', version: '1' }, { versionNegotiation: { mode: 'legacy' } });
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(b); await client.connect(a);
  t.after(async () => { await client.close(); await server.close(); });
  const top = (await client.listTools()).tools.map(tool => tool.name);
  assert.equal(top.length, 7); assert.ok(!top.some(name => name.startsWith('awiw_app_director_')));
  const found = await client.callTool({ name: 'awiw_app_discover', arguments: { domain: 'director', limit: 50 } });
  assert.equal(found.structuredContent.data.items.length, 39);
  assert.equal(http.calls.length, 0);
  const output = await client.callTool({ name: 'awiw_app_action', arguments: { toolName: 'awiw_app_director_film_create', argumentsJson: JSON.stringify(create) } });
  assert.notEqual(output.isError, true);
  assert.equal(output.structuredContent.data.project.id, projectId);
  assert.equal(http.calls.length, 1); assert.equal(http.calls[0].request.path, '/api/director/mcp/projects');
  assert.deepEqual(http.calls[0].request.body, create);
  for (const [gateway, toolName, args] of [['awiw_app_read', 'awiw_app_director_film_create', create], ['awiw_app_action', 'awiw_app_director_project_get', { projectId }]]) {
    const denied = await client.callTool({ name: gateway, arguments: { toolName, argumentsJson: JSON.stringify(args) } });
    assert.equal(denied.isError, true); assert.equal(denied.structuredContent.error.status, 403);
  }
  assert.equal(http.calls.length, 1, 'wrong gateways never reach an original owner or approval endpoint');
});

test('fresh importing the shared authoring schemas opens no app storage or local AI runtime', async t => {
  const root = await ensureDevelopmentDirectory(workspaceRoot, 'runs', 'director-mcp-stage-b1-2026-10-21', 'mcp-test-fixtures');
  const directory = await mkdtemp(path.join(root, 'schema-import-'));
  t.after(async () => { await assertUnlinkedPath(workspaceRoot, directory); await rm(directory, { recursive: true, force: true }); });
  const appData = path.join(directory, 'app-data'), nodeData = path.join(directory, 'node-data'), temporary = path.join(directory, 'tmp');
  await Promise.all([appData, nodeData, temporary].map(folder => mkdir(folder)));
  const env = Object.fromEntries(['PATH', 'SYSTEMROOT', 'WINDIR', 'PATHEXT'].filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
  Object.assign(env, { AWIW_DATA_DIR: appData, NODE_DATA_DIR: nodeData, TEMP: temporary, TMP: temporary, AWIW_TEST_BUILTIN_PREPARE: '0' });
  const moduleUrl = new URL('../backend/director-mcp-authoring.mjs', import.meta.url).href;
  const child = spawn(process.execPath, ['--input-type=module', '-e', 'const m=await import(process.argv[1]); if(!m.directorMcpCreateSchema||!m.directorMcpPlanSaveSchema)process.exitCode=1;', moduleUrl],
    { cwd: directory, env, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  child.stdout.on('data', value => { stdout += value; }); child.stderr.on('data', value => { stderr += value; });
  const watchdog = setTimeout(() => child.kill(), 10000);
  const result = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', (code, signal) => resolve({ code, signal })); });
  clearTimeout(watchdog);
  assert.deepEqual(result, { code: 0, signal: null }); assert.equal(stdout, ''); assert.equal(stderr, '');
  for (const folder of [appData, nodeData, temporary]) assert.deepEqual(await readdir(folder), []);
  assert.equal(fileURLToPath(moduleUrl), path.join(workspaceRoot, 'backend', 'director-mcp-authoring.mjs'));
});
