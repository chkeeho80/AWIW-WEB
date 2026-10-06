import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { parseMcpArgs } from '../mcp/cli.mjs';
import { pageEnvironments, runtimeSummary, resourceSummary, activityPage, activityDetail, settingsSummary } from '../mcp/projections.mjs';

test('MCP discovery offers a fixed read-only catalog without generic proxy or mutation tools', () => {
  const tools = createAwiwTools({ request() { throw new Error('Discovery must not call HTTP'); } });
  assert.equal(tools.length, 81); assert.equal(new Set(tools.map(tool => tool.name)).size, 81);
  for (const tool of tools) {
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.annotations.destructiveHint, false);
    assert.equal(tool.annotations.idempotentHint, !['awiw_civitai_curate_feed_query', 'awiw_civitai_curate_rules_query',
      'awiw_civitai_curate_collections_search', 'awiw_civitai_curate_collection_query'].includes(tool.name));
    assert.equal(tool.annotations.openWorldHint, ['awiw_nodes_search', 'awiw_node_describe', 'awiw_workflow_validate', 'awiw_job_get', 'awiw_job_outputs',
      'awiw_civitai_search', 'awiw_civitai_resolve', 'awiw_civitai_version_get', 'awiw_civitai_curate_catalog_get',
      'awiw_civitai_curate_creators_search', 'awiw_civitai_curate_resources_find', 'awiw_civitai_curate_feed_query',
      'awiw_civitai_curate_rules_query', 'awiw_civitai_curate_image_resources_resolve',
      'awiw_civitai_curate_collections_search', 'awiw_civitai_curate_collection_query', 'awiw_civitai_studio_resources_list',
      'awiw_comfy_registry_search', 'awiw_comfy_registry_package_get'].includes(tool.name));
    assert.ok(tool.description); assert.ok(tool.title);
    assert.equal(tool.inputSchema.safeParse({ url: 'http://example.org', command: 'run' }).success, false);
  }
  assert.ok(tools.every(tool => !/submit|cancel|install|launch|save_settings|proxy/.test(tool.name)));
  assert.deepEqual(tools.filter(tool => /command/.test(tool.name)).map(tool => tool.name).sort(),
    ['awiw_comfy_console_saved_command_get', 'awiw_comfy_console_saved_commands_list']);
});

test('tool routing reuses exact existing HTTP operations and carries the caller signal', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createAwiwTools({ async request(request, options) { calls.push({ request, signal: options.signal }); return { items: [] }; } });
  const run = async (name, args) => {
    const tool = tools.find(item => item.name === `awiw_${name}`);
    return tool.execute(tool.inputSchema.parse(args), { signal });
  };
  await run('environments_list', {}); await run('runtime_read', { environmentId: 'env-1' });
  await run('resources_read', {}); await run('nodes_search', { environmentId: 'env-1', query: 'Sampler' });
  await run('node_describe', { environmentId: 'env-1', classType: 'Load Image (Example)' });
  await run('workflow_validate', { environmentId: 'env-1', workflow: { '1': { class_type: 'SaveImage', inputs: {} } } });
  await run('saved_workflows_list', { query: 'Portrait' }); await run('activity_list', { view: 'history', from: '2026-10-01T12:34:00Z' });
  const activityId = 'f'.repeat(32);
  await run('activity_get', { activityId }); await run('activity_log_read', { activityId, after: 'opaque_cursor' });
  await run('settings_read', {});
  assert.deepEqual(calls.map(call => call.request.path), [
    '/api/comfy/environments', '/api/comfy/environments/env-1/runtime', '/api/comfy/system/resources',
    '/api/comfy/environments/env-1/nodes', '/api/comfy/environments/env-1/nodes/Load%20Image%20(Example)',
    '/api/comfy/environments/env-1/validate-workflow', '/api/comfy/workflows', '/api/activity',
    `/api/activity/${activityId}`, `/api/activity/${activityId}/log`, '/api/settings',
  ]);
  assert.ok(calls.every(call => call.signal === signal));
  assert.equal(calls.filter(call => call.request.method === 'POST').length, 1);
  assert.deepEqual(calls[5].request.body, { workflow: { '1': { class_type: 'SaveImage', inputs: {} } } });
  assert.deepEqual(calls[6].request.query, { view: 'summary', query: 'Portrait', offset: 0, limit: 30 });
  assert.equal(calls[7].request.query.from, '2026-10-01T12:34:00Z');
  assert.deepEqual(calls[9].request.query, { after: 'opaque_cursor', limit: 8000 });
});

test('tool schemas reject invalid IDs, oversized pages, unknown fields and both graph fields', () => {
  const tools = createAwiwTools({});
  const parse = (name, args) => tools.find(tool => tool.name === `awiw_${name}`).inputSchema.safeParse(args).success;
  for (const id of ['../x', 'env?x=1', 'env/x', '', 'x'.repeat(201)]) assert.equal(parse('runtime_read', { environmentId: id }), false);
  for (const limit of [0, 101, 1.2, '30']) assert.equal(parse('nodes_search', { environmentId: 'env', limit }), false);
  assert.equal(parse('activity_get', { activityId: 'arbitrary' }), false);
  assert.equal(parse('activity_log_read', { activityId: 'f'.repeat(32), limit: 16001 }), false);
  assert.equal(parse('workflow_validate', { environmentId: 'env', workflow: {}, prompt: {} }), false);
  assert.equal(parse('workflow_validate', { environmentId: 'env', workflow: [] }), false);
  assert.equal(parse('nodes_search', { environmentId: 'env', query: 'x'.repeat(201) }), false);
  assert.equal(parse('settings_read', { apiKey: 'secret' }), false);
});

test('environment and runtime summaries omit paths, credentials, commands and unbounded history', () => {
  const raw = { id: 'env', name: 'a'.repeat(300), connection: 'connected', hasToken: true, token: 'secret',
    root: 'C:/private', python: 'C:/private/python', url: 'http://host?token=secret', system: { secret: true } };
  const page = pageEnvironments({ items: [raw, { id: 'other' }] }, { offset: 0, limit: 1 });
  assert.equal(page.total, 2); assert.equal(page.hasMore, true); assert.equal(page.items[0].name.length, 200);
  assert.equal(JSON.stringify(page).includes('secret'), false); assert.equal(JSON.stringify(page).includes('private'), false);
  assert.deepEqual(pageEnvironments({ items: [raw] }, { offset: 99, limit: 1 }), { items: [], total: 1, offset: 1, limit: 1, hasMore: false });
  const runtime = runtimeSummary({ runtime: { ...raw, owned: true, state: 'ready', pid: 123, presetName: 'MyComfyUI',
    command: ['--token', 'secret'], config: { path: 'C:/private' }, error: 'token=secret' }, history: [raw], logs: { text: 'secret' } });
  assert.equal(runtime.runtime.pid, 123); assert.equal(runtime.hasError, true);
  assert.equal(JSON.stringify(runtime).includes('secret'), false); assert.equal(JSON.stringify(runtime).includes('private'), false);
});

test('settings summary does not disclose nested download routing paths or stored connection errors', () => {
  const result = settingsSummary({ civitai: { configured: true, source: 'saved', apiKey: 'secret',
    lastCheck: { at: 'now', status: 'error', error: 'token=secret' } },
  downloads: { downloadSourceId: 'source', showDownloadLocationNotice: true, downloadDefaultPath: 'C:/private',
    downloadFallbackPath: 'C:/private', downloadRouting: { defaultPath: 'C:/private', kinds: { lora: 'C:/private' }, categories: { image: 'C:/private' } } },
  assetNavigation: { visibility: 'auto', visible: true, secret: 'secret' } });
  assert.equal(JSON.stringify(result).includes('secret'), false); assert.equal(JSON.stringify(result).includes('private'), false);
  assert.deepEqual(result.downloads.routing, { hasDefaultPath: true, kindRules: 1, categoryRules: 1 });
  assert.equal(result.general.serverReadable, false);
  assert.deepEqual(result.civitai.lastCheck, { at: 'now', status: 'error' });
});

test('Activity results keep useful bounded facts and cursors, excluding raw control URLs and logs', () => {
  const raw = { id: 'f'.repeat(32), titleEn: 'Task', target: 'x'.repeat(3000), progress: { completed: 1, total: 10, secret: 'hidden' },
    controls: [{ action: 'cancel', url: '/api/never-proxy', body: { secret: 'hidden' } }],
    detail: { message: 'context', facts: Array.from({ length: 50 }, () => ({ labelEn: 'Fact', value: 'v'.repeat(5000), extra: 'hidden' })),
      errors: Array.from({ length: 30 }, () => ({ message: 'failure', internalSecret: 'hidden' })), log: 'unbounded hidden' } };
  const result = activityDetail(raw);
  assert.equal(result.target.length, 1000); assert.deepEqual(result.availableActions, ['cancel']);
  assert.equal(result.detail.facts.length, 40); assert.equal(result.detail.errors.length, 20);
  assert.equal(result.detail.facts[0].value.length, 2000); assert.equal(result.detail.truncated, true); assert.equal(result.detail.hasLog, true);
  assert.equal(JSON.stringify(result).includes('hidden'), false); assert.equal(JSON.stringify(result).includes('never-proxy'), false);
  const page = activityPage({ items: Array.from({ length: 110 }, () => raw), total: 110, nextCursor: 'cursor', counts: { active: 3, extra: 'hidden' } });
  assert.equal(page.items.length, 100); assert.equal(page.nextCursor, 'cursor'); assert.equal(page.total, 110);
  assert.deepEqual(page.counts, { active: 3 });
  assert.equal(JSON.stringify(page).includes('hidden'), false);
  assert.equal(Object.hasOwn(activityDetail({ detail: { facts: [{ value: { apiKey: 'hidden' } }] } }).detail.facts[0], 'value'), false);
});

test('resource projection handles unavailable counters and discards arbitrary nested fields', () => {
  assert.deepEqual(resourceSummary({ sampledAt: 'now', cpu: { usagePercent: null }, memory: { usedBytes: 100, totalBytes: 1000 },
    gpuStatus: 'unavailable', intervalMs: 2000, gpus: [], debug: 'hidden' }),
  { sampledAt: 'now', gpuStatus: 'unavailable', intervalMs: 2000, cpu: { usagePercent: null }, memory: { usedBytes: 100, totalBytes: 1000 }, gpus: [] });
  assert.equal(resourceSummary({ gpus: Array.from({ length: 100 }, () => ({ name: 'GPU', command: 'hidden' })) }).gpus.length, 64);
});

test('CLI accepts only the explicit local connection options without changing any client configuration', () => {
  assert.deepEqual(parseMcpArgs([]), {}); assert.deepEqual(parseMcpArgs(['--help']), { help: true });
  assert.deepEqual(parseMcpArgs(['--url', 'http://127.0.0.1:4173', '--timeout-ms', '12000']), { url: 'http://127.0.0.1:4173', timeoutMs: 12000 });
  for (const args of [['--url'], ['--timeout-ms', '9'], ['--timeout-ms', 'NaN'], ['--timeout-ms', '300001'], ['--unknown'],
    ['--url', 'a', '--url', 'b'], ['--help', '--url', 'a'], ['constructor', 'x'], ['__proto__', 'x'], ['toString', 'x']]) assert.throws(() => parseMcpArgs(args));
});
