import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { parseMcpArgs, MCP_HELP } from '../mcp/cli.mjs';
import { MCP_SCOPE_FLAGS, MCP_SCOPE_NAMES } from '../mcp/scopes.mjs';
import { DOWNLOAD_GROUPS } from '../src/download-categories.js';
import { FAMILY_ORDER } from '../src/model-families.js';

const find = (tools, name) => {
  const result = tools.find(tool => tool.name === `awiw_${name}`);
  assert.ok(result, `Missing awiw_${name}`);
  return result;
};
const settingsReads = ['settings_read', 'settings_downloads_read', 'settings_content_ratings_read'];
const settingsWrites = ['settings_civitai_update', 'settings_downloads_update', 'settings_content_ratings_update',
  'settings_asset_navigation_update', 'settings_civitai_check'];
const scopeTools = {
  allowWorkflowWrite: ['saved_workflow_save'],
  allowExecution: ['workflow_submit', 'job_cancel'],
  allowTaskControl: ['task_control', 'task_dismiss', 'tasks_dismiss_completed'],
  allowRuntimeControl: ['runtime_start', 'runtime_stop', 'runtime_restart'],
  allowSettingsWrite: settingsWrites,
  allowModelDownloads: ['model_hub_download_review', 'model_hub_download_start', 'model_hub_download_cancel'],
  allowCivitaiDownloads: ['civitai_download_review', 'civitai_download_start', 'civitai_download_cancel'],
  allowCurateWrite: ['civitai_curate_feed_create', 'civitai_curate_feed_update', 'civitai_curate_feed_favorite_set',
    'civitai_curate_feed_creator_add', 'civitai_curate_feed_remove', 'civitai_curate_collection_register',
    'civitai_curate_collection_unregister'],
  allowStudioWrite: ['civitai_studio_draft_create', 'civitai_studio_draft_update', 'civitai_studio_draft_image_update',
    'civitai_studio_draft_images_add', 'civitai_studio_draft_cover_set', 'civitai_studio_draft_attachment_add',
    'civitai_studio_draft_attachment_remove', 'civitai_studio_draft_duplicate', 'civitai_studio_draft_remove',
    'civitai_studio_template_save', 'civitai_studio_resource_profile_update',
    'civitai_studio_resource_recent_record', 'civitai_studio_resource_favorite_set',
    'civitai_studio_draft_images_reorder', 'civitai_studio_draft_image_remove', 'civitai_studio_draft_import'],
  allowStudioSubmit: ['civitai_studio_draft_review', 'civitai_studio_draft_submit', 'civitai_studio_draft_recover'],
  allowUpdatesRefresh: ['civitai_updates_refresh', 'civitai_update_refresh'],
  allowSourceSync: ['civitai_source_sync_set'],
  allowComfyUpdateCheck: ['comfy_management_update_check'],
  allowComfyMaintenance: ['comfy_management_review', 'comfy_management_apply', 'comfy_management_job_cancel'],
  allowLauncherPresets: ['runtime_preset_save', 'runtime_preset_select', 'runtime_preset_default', 'runtime_preset_delete'],
  allowComfyEnvironments: ['environment_check', 'environment_update', 'environment_remove', 'environment_setup_system', 'environment_setup_inspect', 'environment_setup_register'],
  allowComfyNodePack: ['comfy_node_pack_install', 'comfy_node_pack_update_preview', 'comfy_node_pack_update_apply'],
  allowConsoleRecords: ['comfy_console_session_remove', 'comfy_console_session_restore', 'comfy_console_saved_command_remove'],
  allowComfyDiagnostics: ['comfy_diagnostic_run', 'comfy_diagnostic_cancel'],
  allowStudioRefresh: ['civitai_studio_categories_refresh'],
  allowCurateQueries: ['civitai_curate_query_start', 'civitai_curate_query_cancel'],
};
const categoryKeys = Object.entries(FAMILY_ORDER).flatMap(([group, families]) =>
  families.filter(family => family !== 'OTHER').map(family => `${group}:${family}`));
const stamp = '2026-10-01T00:00:00.000Z';
const secret = 'fixture-private-secret token=fixture-credential https://private.invalid';
const routing = { defaultPath: 'C:/fixture-downloads', kinds: { loras: 'D:/fixture-loras', other: '' },
  categories: { 'checkpoints:XL': 'D:/fixture-xl', 'diffusion:WAN': 'D:/fixture-wan', 'loras:F1K': '' } };
const mutationInputs = {
  settings_civitai_update: { mediaEnabled: false },
  settings_downloads_update: { showDownloadLocationNotice: false },
  settings_content_ratings_update: { levels: ['PG', 'PG13'] },
  settings_asset_navigation_update: { visibility: 'auto' },
  settings_civitai_check: {},
};

test('scope isolation, pairwise combinations and full catalogs expose independent writes without HTTP', () => {
  const http = { request() { throw new Error('Discovery must not call HTTP.'); } };
  const scopes = Object.keys(scopeTools);
  assert.deepEqual(scopes, MCP_SCOPE_NAMES);
  const all = (1 << scopes.length) - 1, combinations = new Set([0, all]);
  for (let i = 0; i < scopes.length; i++) {
    combinations.add(1 << i); combinations.add(all ^ (1 << i));
    for (let j = i + 1; j < scopes.length; j++) combinations.add((1 << i) | (1 << j));
  }
  assert.equal(scopes.length, 21);
  assert.equal(combinations.size, 254, 'defaults, every single/pair, full catalog and each scope exclusion');
  for (const bits of combinations) {
    const options = Object.fromEntries(scopes.map((scope, index) => [scope, Boolean(bits & (1 << index))]));
    const tools = createAwiwTools(http, options);
    const expected = 81 + scopes.reduce((count, scope) => count + Number(options[scope]) * scopeTools[scope].length, 0);
    assert.equal(tools.length, expected, JSON.stringify(options));
    assert.equal(new Set(tools.map(tool => tool.name)).size, tools.length);
    for (const name of [...settingsReads, 'model_hub_list', 'model_hub_bundle_get', 'model_hub_jobs_list', 'model_hub_job_get',
      'civitai_search', 'civitai_resolve', 'civitai_version_get', 'civitai_download_destinations_list',
      'civitai_download_jobs_list', 'civitai_download_job_get', 'civitai_curate_feeds_list', 'civitai_curate_feed_get',
      'civitai_curate_catalog_get', 'civitai_curate_creators_search', 'civitai_curate_resources_find',
      'civitai_curate_feed_query', 'civitai_curate_feed_cache_get', 'civitai_curate_collections_list',
      'civitai_curate_collection_get', 'civitai_curate_collections_search', 'civitai_curate_collection_query',
      'civitai_curate_collection_cache_get', 'civitai_curate_rules_query', 'civitai_curate_query_get',
      'civitai_curate_image_resources_resolve', 'civitai_studio_drafts_list', 'civitai_studio_draft_get',
      'civitai_studio_draft_text_read', 'civitai_studio_draft_images_list', 'civitai_studio_categories_list',
      'civitai_studio_templates_list', 'civitai_studio_template_text_read', 'civitai_studio_submission_read',
      'civitai_studio_resources_list', 'civitai_studio_resource_profile_read', 'civitai_studio_resource_previews_read',
      'civitai_updates_list', 'civitai_update_get', 'civitai_update_text_read', 'civitai_source_sync_list',
      'civitai_source_sync_failures_list', 'comfy_management_review_get', 'runtime_preset_get', 'runtime_preset_preview', 'environment_get',
      'comfy_node_pack_status', 'comfy_console_sessions_list', 'comfy_console_session_get', 'comfy_console_output_read',
      'comfy_console_history_read', 'comfy_console_saved_commands_list', 'comfy_console_saved_command_get',
      'comfy_diagnostics_list', 'comfy_diagnostic_get', 'comfy_diagnostic_log_read',
      'civitai_studio_draft_export_read']) assert.ok(find(tools, name));
    for (const [scope, names] of Object.entries(scopeTools)) {
      for (const name of names) assert.equal(tools.some(tool => tool.name === `awiw_${name}`), options[scope], `${scope}: ${name}`);
    }
  }
  assert.equal(createAwiwTools(http).length, 81);
  assert.equal(createAwiwTools(http, { allowCurateQueries: true }).length, 83);
  assert.equal(createAwiwTools(http, { allowStudioRefresh: true }).length, 82);
  assert.equal(createAwiwTools(http, { allowStudioWrite: true }).length, 97);
  assert.equal(createAwiwTools(http, { allowComfyDiagnostics: true }).length, 83);
  assert.equal(createAwiwTools(http, { allowConsoleRecords: true }).length, 84);
  assert.equal(createAwiwTools(http, { allowComfyNodePack: true }).length, 84);
  assert.equal(createAwiwTools(http, { allowComfyEnvironments: true }).length, 87);
  assert.equal(createAwiwTools(http, { allowLauncherPresets: true }).length, 85);
  assert.equal(createAwiwTools(http, { allowRuntimeControl: true }).length, 84);
  assert.equal(createAwiwTools(http, { allowSettingsWrite: true }).length, 86);
  assert.equal(createAwiwTools(http, Object.fromEntries(scopes.filter(scope => scope !== 'allowStudioSubmit').map(scope => [scope, true]))).length, 152);
  assert.equal(createAwiwTools(http, Object.fromEntries(scopes.map(scope => [scope, true]))).length, 155);
  for (const scope of scopes) for (const value of ['true', 'false', 1, 0, null, {}, []]) {
    const tools = createAwiwTools(http, { [scope]: value });
    assert.equal(tools.length, 81, `${scope} must require literal true`);
    assert.throws(() => createAwiwMcpServer({ http, [scope]: value }), /boolean/, `${scope} must validate booleans`);
  }
});

test('settings annotations distinguish reads, key deletion, idempotent saves and external connection checks', () => {
  const tools = createAwiwTools({}, { allowSettingsWrite: true });
  for (const name of settingsReads) assert.deepEqual(find(tools, name).annotations,
    { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(find(tools, 'settings_civitai_update').annotations,
    { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false });
  for (const name of ['settings_downloads_update', 'settings_content_ratings_update', 'settings_asset_navigation_update']) {
    assert.deepEqual(find(tools, name).annotations,
      { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  }
  assert.deepEqual(find(tools, 'settings_civitai_check').annotations,
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true });
  for (const name of [...settingsReads, ...settingsWrites]) {
    assert.ok(find(tools, name).title);
    assert.ok(find(tools, name).description);
  }
});

test('settings tools use exact existing summary routes, minimal bodies and the caller signal', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createAwiwTools({ async request(request, options) { calls.push({ request, signal: options.signal }); return {}; } },
    { allowSettingsWrite: true });
  const cases = [
    ['settings_read', {}, { path: '/api/settings', query: { view: 'summary' } }],
    ['settings_downloads_read', {}, { path: '/api/settings/downloads', query: { view: 'summary' } }],
    ['settings_content_ratings_read', {}, { path: '/api/settings/content-ratings', query: { view: 'summary' } }],
    ...[{ apiKey: 'fixture-key' }, { apiKey: '' }, { mediaEnabled: false }, { apiKey: 'fixture-key', mediaEnabled: true }, { preferredDomain: 'civitai.red' }, { preferredDomain: 'civitai.com' }]
      .map(body => ['settings_civitai_update', body, { method: 'POST', path: '/api/settings/civitai', query: { view: 'summary' }, body }]),
    ...[{ showDownloadLocationNotice: false }, { downloadRouting: routing }, { downloadRouting: {}, showDownloadLocationNotice: true }]
      .map(body => ['settings_downloads_update', body, { method: 'POST', path: '/api/settings/downloads', query: { view: 'summary' }, body }]),
    ...[['PG'], ['PG', 'PG13', 'R', 'X', 'XXX']]
      .map(levels => ['settings_content_ratings_update', { levels },
        { method: 'POST', path: '/api/settings/content-ratings', query: { view: 'summary' }, body: { levels } }]),
    ...['auto', 'show', 'hide'].map(visibility => ['settings_asset_navigation_update', { visibility },
      { method: 'POST', path: '/api/settings/asset-navigation', query: { view: 'summary' }, body: { visibility } }]),
    ['settings_civitai_check', {}, { method: 'POST', path: '/api/settings/civitai/check', query: { view: 'summary' }, body: {} }],
  ];
  for (const [name, input] of cases) await find(tools, name).execute(input, { signal });
  assert.deepEqual(calls.map(call => call.request), cases.map(([, , request]) => request));
  assert.ok(calls.every(call => call.signal === signal));
  assert.ok(calls.every(call => !Object.hasOwn(call.request, 'headers')));
});

test('download routing schemas share every current group and known family without permitting arbitrary rule keys', () => {
  const tools = createAwiwTools({}, { allowSettingsWrite: true });
  const schema = find(tools, 'settings_downloads_update').inputSchema;
  const allRules = {
    defaultPath: '',
    kinds: Object.fromEntries(DOWNLOAD_GROUPS.map(group => [group.id, `C:/fixture/${group.id}`])),
    categories: Object.fromEntries(categoryKeys.map(key => [key, `D:/fixture/${key.replace(':', '/')}`])),
  };
  assert.equal(schema.safeParse({ downloadRouting: allRules }).success, true);
  for (const key of ['other:OTHER', 'loras:OTHER', 'checkpoints:WAN', 'diffusion:XL', 'loras:UNKNOWN', '__proto__', 'constructor']) {
    const categories = Object.fromEntries([[key, 'C:/fixture']]);
    assert.equal(schema.safeParse({ downloadRouting: { categories } }).success, false, key);
  }
  for (const key of ['lora', 'image', 'checkpoints:XL', '__proto__', 'constructor']) {
    const kinds = Object.fromEntries([[key, 'C:/fixture']]);
    assert.equal(schema.safeParse({ downloadRouting: { kinds } }).success, false, key);
  }
  assert.equal(schema.safeParse({ downloadRouting: { defaultPath: 'p'.repeat(4096) } }).success, true);
  assert.equal(find(tools, 'settings_civitai_update').inputSchema.safeParse({ apiKey: 'k'.repeat(4096) }).success, true);
});

test('strict settings schemas reject arbitrary routes, scopes, legacy fields and invalid values before HTTP', async () => {
  let calls = 0;
  const tools = createAwiwTools({ async request() { calls++; return {}; } }, { allowSettingsWrite: true });
  for (const name of [...settingsReads, ...settingsWrites]) {
    const valid = mutationInputs[name] ?? {};
    for (const extra of [{ url: 'https://private.invalid' }, { path: '/api/private' }, { method: 'DELETE' },
      { query: { view: 'full' } }, { body: {} }, { headers: { Authorization: secret } },
      { allowSettingsWrite: true }, { scope: 'browser' }, { command: 'run' }, { apiKey: secret, unexpected: true }]) {
      await assert.rejects(find(tools, name).execute({ ...valid, ...extra }), `${name}: ${Object.keys(extra).join(',')}`);
    }
  }
  const civitai = find(tools, 'settings_civitai_update');
  for (const input of [{}, { apiKey: undefined }, { mediaEnabled: undefined }, { apiKey: null }, { apiKey: 1 },
    { apiKey: {} }, { apiKey: 'k'.repeat(4097) }, { apiKey: 'key\nheader' }, { apiKey: 'key\rheader' },
    { mediaEnabled: 'true' }, { mediaEnabled: 1 }, { mediaEnabled: null }, { downloadRouting: {} },
    { preferredDomain: 'https://civitai.red' }, { preferredDomain: 'other.invalid' }, { preferredDomain: null }]) {
    await assert.rejects(civitai.execute(input));
  }
  const downloads = find(tools, 'settings_downloads_update');
  for (const input of [{}, { showDownloadLocationNotice: undefined }, { downloadSourceId: 'legacy-source' },
    { downloadSourceId: '', showDownloadLocationNotice: true }, { downloadDefaultPath: 'C:/fixture' },
    { downloadFallbackPath: 'C:/fixture' }, { showDownloadLocationNotice: 'false' },
    { showDownloadLocationNotice: null }, { downloadRouting: null }, { downloadRouting: [] },
    { downloadRouting: { apiKey: secret } }, { downloadRouting: { defaultPath: 1 } },
    { downloadRouting: { defaultPath: 'p'.repeat(4097) } }, { downloadRouting: { kinds: [] } },
    { downloadRouting: { kinds: { loras: {} } } }, { downloadRouting: { kinds: { loras: 'p'.repeat(4097) } } },
    { downloadRouting: { categories: { 'loras:XL': null } } },
    { downloadRouting: { categories: { 'loras:XL': 'p'.repeat(4097) } } },
    { downloadRouting: { categories: { 'loras:OTHER': 'C:/fixture' } } }]) await assert.rejects(downloads.execute(input));
  const ratings = find(tools, 'settings_content_ratings_update');
  for (const levels of [undefined, null, [], ['PG', 'PG', 'PG', 'PG', 'PG', 'PG'], 'PG', ['pg'], ['PG-13'],
    ['ALL'], ['PG', 'unknown'], [{ level: 'PG' }], [1]]) await assert.rejects(ratings.execute({ levels }));
  await assert.rejects(ratings.execute({ levels: ['PG'], configured: true }));
  await assert.rejects(ratings.execute({ levels: ['PG'], mask: 31 }));
  await assert.rejects(ratings.execute({ levels: ['PG'], revision: 1 }));
  const navigation = find(tools, 'settings_asset_navigation_update');
  for (const visibility of [undefined, null, true, 'always', 'Show', '', {}]) await assert.rejects(navigation.execute({ visibility }));
  await assert.rejects(navigation.execute({ visibility: 'show', visible: true }));
  await assert.rejects(navigation.execute({ visibility: 'show', activated: true }));
  await assert.rejects(find(tools, 'settings_civitai_check').execute({ apiKey: 'fixture-key' }));
  assert.equal(calls, 0);
});

test('existing settings summary retains its path-free contract while dedicated downloads return actual routing', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowSettingsWrite: true });
  const connection = { configured: true, source: 'local', mediaEnabled: false, preferredDomain: 'civitai.red',
    lastCheck: { at: stamp, status: 'reachable', keyPresent: true, error: secret, note: secret }, apiKey: secret, token: secret };
  const downloads = { downloadRouting: routing, downloadDefaultPath: 'C:/fixture-downloads', downloadFallbackPath: 'C:/fixture-fallback',
    showDownloadLocationNotice: true, downloadSourceId: 'legacy-source', apiKey: secret, error: secret };
  response = { civitai: connection, downloads, assetNavigation: { scope: 'computer', visibility: 'auto', visible: true, activated: false, apiKey: secret },
    general: { theme: secret }, apiKey: secret };
  assert.deepEqual(await find(tools, 'settings_read').execute({}), {
    scope: 'computer', civitai: { configured: true, source: 'local', mediaEnabled: false, preferredDomain: 'civitai.red',
      lastCheck: { at: stamp, status: 'reachable', keyPresent: true } },
    downloads: { downloadSourceId: 'legacy-source', showDownloadLocationNotice: true,
      routing: { hasDefaultPath: true, kindRules: 2, categoryRules: 3 } },
    assetNavigation: { scope: 'computer', visibility: 'auto', visible: true, activated: false },
    general: { scope: 'browser', serverReadable: false, fields: ['theme', 'locale', 'reducedMotion'] },
  });
  response = downloads;
  const expected = { downloadRouting: routing, downloadDefaultPath: 'C:/fixture-downloads', downloadFallbackPath: 'C:/fixture-fallback',
    showDownloadLocationNotice: true };
  for (const name of ['settings_downloads_read', 'settings_downloads_update']) {
    const result = await find(tools, name).execute(mutationInputs[name] ?? {});
    assert.deepEqual(result, expected);
    assert.doesNotMatch(JSON.stringify(result), /fixture-private-secret|legacy-source|apiKey|error/);
    result.downloadRouting.kinds.loras = 'caller mutation';
    result.downloadRouting.categories['checkpoints:XL'] = 'caller mutation';
    assert.equal(response.downloadRouting.kinds.loras, 'D:/fixture-loras');
    assert.equal(response.downloadRouting.categories['checkpoints:XL'], 'D:/fixture-xl');
  }
});

test('settings mutation projections omit owner credentials, errors, unchecked fields and browser settings', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowSettingsWrite: true });
  response = { configured: true, source: 'local', mediaEnabled: true, preferredDomain: 'civitai.red',
    lastCheck: { at: stamp, status: 'reachable', keyPresent: false, error: secret, note: secret, request: { Authorization: secret } },
    apiKey: secret, token: secret, downloads: routing, downloadRouting: routing, theme: secret, error: secret };
  assert.deepEqual(await find(tools, 'settings_civitai_update').execute({ apiKey: 'fixture-key' }),
    { configured: true, source: 'local', mediaEnabled: true, preferredDomain: 'civitai.red', lastCheck: { at: stamp, status: 'reachable', keyPresent: false } });
  response = { configured: true, levels: ['PG', 'PG13'], mask: 3, revision: 2, apiKey: secret, note: secret, error: secret, history: [secret] };
  for (const name of ['settings_content_ratings_read', 'settings_content_ratings_update']) {
    const result = await find(tools, name).execute(mutationInputs[name] ?? {});
    assert.deepEqual(result, { configured: true, levels: ['PG', 'PG13'], mask: 3, revision: 2 });
    result.levels.push('XXX');
    assert.deepEqual(response.levels, ['PG', 'PG13']);
  }
  response = { visibility: 'hide', visible: false, activated: true, scope: 'computer', apiKey: secret, settings: { theme: secret }, error: secret };
  assert.deepEqual(await find(tools, 'settings_asset_navigation_update').execute({ visibility: 'hide' }),
    { visibility: 'hide', visible: false, activated: true });
  response = { at: stamp, status: 'reachable', keyPresent: true, error: secret, note: secret, configured: true, apiKey: secret, request: { headers: secret } };
  assert.deepEqual(await find(tools, 'settings_civitai_check').execute({}), { at: stamp, status: 'reachable', keyPresent: true });
});

test('dedicated settings projections bound permitted text and reject nested credentials masquerading as scalars', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowSettingsWrite: true });
  response = { configured: { apiKey: secret }, source: { apiKey: secret }, mediaEnabled: { apiKey: secret },
    lastCheck: { at: { apiKey: secret }, status: { apiKey: secret }, keyPresent: { apiKey: secret } }, apiKey: secret };
  const connection = await find(tools, 'settings_civitai_update').execute({ mediaEnabled: false });
  assert.doesNotMatch(JSON.stringify(connection), /fixture-private-secret|apiKey/);
  response = { configured: { apiKey: secret }, levels: Array.from({ length: 100 }, () => ({ apiKey: secret })),
    mask: { apiKey: secret }, revision: { apiKey: secret }, error: secret };
  const ratings = await find(tools, 'settings_content_ratings_read').execute({});
  assert.doesNotMatch(JSON.stringify(ratings), /fixture-private-secret|apiKey|error/);
  assert.ok(!ratings.levels || ratings.levels.length <= 5);
  response = { visibility: { apiKey: secret }, visible: { apiKey: secret }, activated: { apiKey: secret }, error: secret };
  assert.doesNotMatch(JSON.stringify(await find(tools, 'settings_asset_navigation_update').execute({ visibility: 'auto' })), /fixture-private-secret|apiKey|error/);
  response = { at: 'a'.repeat(1000), status: 's'.repeat(1000), keyPresent: true, error: secret };
  const checked = await find(tools, 'settings_civitai_check').execute({});
  assert.ok(checked.at.length <= 100); assert.ok(checked.status.length <= 100);
  response = { downloadRouting: { defaultPath: 'd'.repeat(5000),
    kinds: { loras: 'k'.repeat(5000), checkpoints: { apiKey: secret }, unknown: secret },
    categories: { 'loras:XL': 'c'.repeat(5000), 'diffusion:WAN': { apiKey: secret }, 'loras:OTHER': secret, unknown: secret } },
    downloadDefaultPath: 'p'.repeat(5000), downloadFallbackPath: 'f'.repeat(5000), showDownloadLocationNotice: { apiKey: secret }, apiKey: secret };
  const downloads = await find(tools, 'settings_downloads_read').execute({});
  assert.doesNotMatch(JSON.stringify(downloads), /fixture-private-secret|apiKey|unknown|loras:OTHER/);
  for (const value of [downloads.downloadDefaultPath, downloads.downloadFallbackPath, downloads.downloadRouting?.defaultPath,
    ...Object.values(downloads.downloadRouting?.kinds ?? {}), ...Object.values(downloads.downloadRouting?.categories ?? {})]) {
    assert.equal(typeof value, 'string'); assert.ok(value.length <= 4096);
  }
  assert.ok(Object.keys(downloads.downloadRouting?.kinds ?? {}).length <= DOWNLOAD_GROUPS.length);
  assert.ok(Object.keys(downloads.downloadRouting?.categories ?? {}).length <= categoryKeys.length);
});

test('settings owner HTTP failures retain generic status without provider errors or submitted credentials', async t => {
  let status = 400, requests = 0;
  const client = createAwiwHttpClient({ fetchImpl: async () => {
    requests++;
    return Response.json({ error: secret, apiKey: 'submitted-fixture-key', stack: secret }, { status });
  } });
  t.after(() => client.close());
  const tools = createAwiwTools(client, { allowSettingsWrite: true });
  for (const name of settingsWrites) for (const code of [400, 401, 409, 413, 428, 500, 502, 504]) {
    status = code;
    const input = name === 'settings_civitai_update' ? { apiKey: 'submitted-fixture-key' } : mutationInputs[name];
    await assert.rejects(find(tools, name).execute(input), error => {
      assert.equal(error.statusCode, code);
      assert.doesNotMatch(error.message + JSON.stringify(error), /fixture-private-secret|fixture-credential|private\.invalid|submitted-fixture-key/);
      assert.equal(error.cause, undefined);
      return true;
    });
  }
  assert.equal(requests, settingsWrites.length * 8);
});

test('CLI settings scope is explicit, independent, valueless and documented', () => {
  assert.deepEqual(parseMcpArgs(['--allow-settings-write']), { allowSettingsWrite: true });
  const flags = ['--allow-settings-write', '--allow-workflow-write', '--allow-execution', '--allow-task-control', '--allow-runtime-control', '--allow-model-downloads', '--allow-civitai-downloads', '--allow-curate-write', '--allow-studio-write', '--allow-studio-submit', '--allow-updates-refresh', '--allow-source-sync', '--allow-comfy-update-check', '--allow-comfy-maintenance'];
  flags.push('--allow-launcher-presets', '--allow-comfy-environments', '--allow-comfy-node-pack', '--allow-console-records', '--allow-comfy-diagnostics', '--allow-studio-refresh', '--allow-curate-queries');
  assert.deepEqual(parseMcpArgs(flags), Object.fromEntries(Object.keys(scopeTools).map(scope => [scope, true])));
  assert.deepEqual([...flags].sort(), Object.keys(MCP_SCOPE_FLAGS).sort());
  assert.deepEqual(parseMcpArgs(['--url', 'http://127.0.0.1:4173', '--allow-settings-write', '--timeout-ms', '12000']),
    { url: 'http://127.0.0.1:4173', allowSettingsWrite: true, timeoutMs: 12000 });
  for (const args of [['--allow-settings-write', 'true'], ['--allow-settings-write', 'false'], ['--allow-settings-write', '1'],
    ['--allow-settings-write', '--allow-settings-write'], ['--allow-settings-write=true'], ['--allow-settings-write=false'],
    ['--help', '--allow-settings-write'], ['--allow-settings-write', '--help'], ['allowSettingsWrite', 'true']]) {
    assert.throws(() => parseMcpArgs(args));
  }
  assert.match(MCP_HELP, /--allow-settings-write/);
  for (const flag of flags) {
    assert.deepEqual(parseMcpArgs([flag]), { [MCP_SCOPE_FLAGS[flag]]: true });
    assert.match(MCP_HELP, new RegExp(flag));
    for (const args of [[flag, 'true'], [flag, 'false'], [flag, '1'], [flag, flag], [flag + '=true'], [flag + '=false']])
      assert.throws(() => parseMcpArgs(args));
  }
});
