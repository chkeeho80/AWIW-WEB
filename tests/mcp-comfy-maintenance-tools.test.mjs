import test from 'node:test';
import assert from 'node:assert/strict';
import * as z from 'zod/v4';
import { createComfyMaintenanceTools } from '../mcp/comfy-maintenance-tools.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { comfyMaintenanceReviewSummary, comfyMaintenanceReceiptSummary, comfyMaintenanceCheckSummary,
  comfyMaintenanceReviewResponse } from '../backend/comfy-maintenance-mcp-projections.mjs';

const environmentId = 'env-fixture', planId = '11111111-1111-4111-8111-111111111111';
const jobId = '22222222-2222-4222-8222-222222222222', reviewDigest = 'a'.repeat(64);
const stamp = '2026-10-02T00:00:00.000Z', expires = '2026-10-02T00:10:00.000Z';
const privateValue = 'maintenance-private-fixture C:/private/python.exe token=fixture-secret';
const allScopes = { allowComfyUpdateCheck: true, allowComfyMaintenance: true };
const names = ['review_get', 'update_check', 'review', 'apply', 'job_cancel'];
const inputs = { review_get: { environmentId, planId }, update_check: { environmentId },
  review: { environmentId, kind: 'core-update' }, apply: { environmentId, planId, reviewDigest }, job_cancel: { environmentId, jobId } };
const find = (tools, name) => { const tool = tools.find(item => item.name === 'awiw_comfy_management_' + name); assert.ok(tool, name); return tool; };
const rejected = error => error.statusCode === 502;
const operation = patch => ({ runtime: { state: 'stopped', owned: false }, blocker: null, canReview: true, canApply: true, ...patch });
const job = patch => ({ id: jobId, environmentId, kind: 'core-update', status: 'queued', startedAt: stamp, finishedAt: null,
  canCancel: true, cancelRequested: false, hasError: false, recovery: null, stage: null, ...patch });
const target = patch => ({ id: 'core', installedVersion: '0.37.0', latestVersion: '0.38.0', installedRevision: 'b'.repeat(40), latestRevision: 'c'.repeat(40), ...patch });
const intent = patch => ({ sourceChanges: true, dependencyChanges: false, runInstallScript: false, restartRequired: true,
  sourceRecoveryCount: 1, backupBytes: 0, backupFiles: 0, preservedRuntimeCount: 3, registryPackageId: null, registryVersion: null,
  archiveSha256: null, archiveBytes: 0, unpackedBytes: 0, dependencyCount: 0, requirementFileCount: 0, manifestCount: 0, ...patch });
const review = patch => ({ environmentId, planId, reviewDigest, kind: 'core-update', state: 'reviewed', expiresAt: expires,
  reviewComplete: true, targets: [target()], intent: intent(), warnings: ['Recovery branches preserve reviewed source revisions.'], warningsTruncated: false,
  operation: operation(), job: null, receiptRetainedLimit: 100, ...patch });
const action = patch => ({ environmentId, planId, reviewDigest, job: job(), receiptRetainedLimit: 100, replayed: false, cancelRequested: false, ...patch });
const check = patch => ({ environmentId, checkedAt: stamp, rowCount: 3,
  stateCounts: { available: 1, current: 1, ahead: 0, diverged: 0, unknown: 0, excluded: 1, failed: 0 },
  hasErrors: false, rowsTruncated: false, operation: operation(), ...patch });
const poison = value => Array.isArray(value) ? value.map(poison) : value && typeof value === 'object'
  ? { ...Object.fromEntries(Object.entries(value).map(([key, item]) => [key, poison(item)])), path: privateValue, python: privateValue,
    target: privateValue, commands: [[privateValue]], output: privateValue, error: privateValue, apiKey: privateValue, repository: privateValue } : value;
const assertPublic = value => assert.doesNotMatch(JSON.stringify(value), /maintenance-private-fixture|private\/python|fixture-secret|"(?:path|python|target|commands|output|error|apiKey|repository|pid)":/);
const maxLabel = budget => { let result = ''; for (const character of '😀"\\한'.repeat(budget)) {
  if (Buffer.byteLength(JSON.stringify(result + character)) - 2 > budget) break; result += character;
} return result; };

test('Comfy update checking and maintenance grants are independent and unavailable by default', () => {
  const http = { request() { throw Error('Discovery must not contact the owner.'); } };
  const defaults = ['awiw_comfy_management_review_get'];
  assert.deepEqual(createComfyMaintenanceTools(http).map(tool => tool.name), defaults);
  const legacyScopes = { allowWorkflowWrite: true, allowExecution: true, allowTaskControl: true, allowRuntimeControl: true,
    allowSettingsWrite: true, allowModelDownloads: true, allowCivitaiDownloads: true, allowCurateWrite: true,
    allowStudioWrite: true, allowStudioSubmit: true, allowUpdatesRefresh: true, allowSourceSync: true };
  for (const options of [legacyScopes, { allowComfyUpdateCheck: 1, allowComfyMaintenance: 'true' }, { allowComfyUpdateCheck: false, allowComfyMaintenance: false }])
    assert.deepEqual(createComfyMaintenanceTools(http, options).map(tool => tool.name), defaults);
  assert.deepEqual(createComfyMaintenanceTools(http, { allowComfyUpdateCheck: true }).map(tool => tool.name), defaults.concat('awiw_comfy_management_update_check'));
  assert.deepEqual(createComfyMaintenanceTools(http, { allowComfyMaintenance: true }).map(tool => tool.name),
    defaults.concat(['awiw_comfy_management_review', 'awiw_comfy_management_apply', 'awiw_comfy_management_job_cancel']));
  const tools = createComfyMaintenanceTools(http, allScopes);
  assert.deepEqual(tools.map(tool => tool.name), names.map(name => 'awiw_comfy_management_' + name));
  const hints = { review_get: [true, false, true, false], update_check: [false, false, false, true],
    review: [false, false, false, true], apply: [false, true, true, true], job_cancel: [false, true, true, false] };
  for (const name of names) {
    const tool = find(tools, name), [readOnlyHint, destructiveHint, idempotentHint, openWorldHint] = hints[name];
    assert.deepEqual(tool.annotations, { readOnlyHint, destructiveHint, idempotentHint, openWorldHint });
    assert.ok(tool.title); assert.ok(tool.description);
  }
  assert.match(find(tools, 'update_check').description, /FETCH_HEAD/);
  assert.match(find(tools, 'review').description, /without executing package code/);
  assert.match(find(tools, 'apply').description, /Never create a new review/);
  assert.match(find(tools, 'job_cancel').description, /not proof the job stopped/);
});

test('maintenance schemas reflect strict named variants with no arbitrary action authority', () => {
  const tools = createComfyMaintenanceTools({ request() {} }, allScopes);
  for (const name of names) {
    const schema = z.toJSONSchema(find(tools, name).inputSchema);
    const variants = schema.oneOf ?? schema.anyOf ?? [schema];
    assert.ok(variants.every(item => item.type === 'object' && item.additionalProperties === false));
    assert.ok(variants.every(item => item.properties.environmentId));
    assert.doesNotMatch(JSON.stringify(schema), /"(?:command|repository|source|destination|python|flags|url|path|scope|method)":/);
  }
  const reviewVariants = z.toJSONSchema(find(tools, 'review').inputSchema).oneOf;
  assert.equal(reviewVariants.length, 8);
  for (const item of reviewVariants.filter(item => item.properties.runInstallScript))
    assert.equal(item.properties.runInstallScript.default, false);
});

test('maintenance named operations use exact shared-owner routes, bodies and cancellation signals', async () => {
  const base = `/api/comfy/environments/${environmentId}/management/mcp`, calls = [], signal = new AbortController().signal;
  const tools = createComfyMaintenanceTools({ async request(request, options) {
    calls.push({ request, signal: options.signal });
    if (request.path.endsWith('/update-check')) return check();
    if (request.path.endsWith('/apply')) return action();
    if (request.path.endsWith('/cancel')) return action({ job: job({ cancelRequested: true }), cancelRequested: true });
    if (request.path.endsWith('/review')) {
      const body = request.body, ids = body.nodeIds ?? [body.nodeId ?? (body.kind === 'node-registry-install' ? body.packageId : body.kind === 'node-restore' ? 'restored-node' : 'core')];
      return review({ kind: body.kind, targets: ids.map(id => target({ id })), intent: intent({
        runInstallScript: body.runInstallScript ?? false,
        ...(body.kind === 'node-registry-install' ? { registryPackageId: body.packageId, registryVersion: body.version,
          archiveSha256: reviewDigest, archiveBytes: 100, unpackedBytes: 200 } : {}) }) });
    }
    return review();
  } }, allScopes);
  const variants = [
    { kind: 'core-update' }, { kind: 'core-update', runInstallScript: true },
    { kind: 'nodes-update', nodeIds: ['Node α', '.disabled/Node β.py'] },
    { kind: 'node-enable', nodeId: '.disabled/Node β.py' }, { kind: 'node-disable', nodeId: 'Node α' },
    { kind: 'node-remove', nodeId: 'Node α' }, { kind: 'node-restore', jobId },
    { kind: 'node-dependencies' }, { kind: 'node-dependencies', nodeId: 'Node α' },
    { kind: 'node-registry-install', packageId: 'fixture.nodes', version: '1.2.3' },
  ];
  for (const name of ['review_get', 'update_check']) await find(tools, name).execute(inputs[name], { signal });
  for (const variant of variants) await find(tools, 'review').execute({ environmentId, ...variant }, { signal });
  await find(tools, 'apply').execute(inputs.apply, { signal });
  await find(tools, 'job_cancel').execute(inputs.job_cancel, { signal });
  const expected = [{ path: base + '/reviews/' + planId }, { method: 'POST', path: base + '/update-check', body: {} },
    ...variants.map(variant => ({ method: 'POST', path: base + '/review', body: {
      ...variant, ...(['core-update', 'nodes-update', 'node-registry-install'].includes(variant.kind) ? { runInstallScript: variant.runInstallScript ?? false } : {}) } })),
    { method: 'POST', path: base + '/apply', body: { planId, reviewDigest } },
    { method: 'POST', path: base + '/jobs/' + jobId + '/cancel', body: {} }];
  assert.deepEqual(calls.map(item => item.request), expected);
  assert.ok(calls.every(item => item.signal === signal && !item.request.query && !item.request.headers));
});

test('malformed identifiers, unreviewed script intent and arbitrary targets fail before HTTP', async () => {
  let calls = 0; const tools = createComfyMaintenanceTools({ async request() { calls++; return {}; } }, allScopes);
  for (const name of names) {
    for (const extra of [{ command: 'run' }, { path: 'C:/private' }, { url: 'https://private.invalid' }, { method: 'POST' },
      { headers: { Authorization: privateValue } }, { body: {} }, { target: 'other' }, { scope: true }, { cursor: 'next' }])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], ...extra }));
    for (const id of ['', '../env', 'env/other', 'env?query', 'env%2Fother', 'env\n', 'env\r\n', 'x'.repeat(201), '\u0000', '\ud800', null, 1])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], environmentId: id }));
  }
  for (const name of ['review_get', 'apply']) for (const id of ['', 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', planId + '\n', 'not-a-uuid', undefined, null])
    await assert.rejects(find(tools, name).execute({ ...inputs[name], planId: id }));
  for (const digest of ['', reviewDigest.toUpperCase(), reviewDigest + '\n', 'a'.repeat(63), undefined, null])
    await assert.rejects(find(tools, 'apply').execute({ ...inputs.apply, reviewDigest: digest }));
  for (const name of ['review', 'job_cancel']) for (const id of ['', '../job', 'job/other', 'job\n', 'x'.repeat(201), undefined, null])
    await assert.rejects(find(tools, name).execute(name === 'review' ? { environmentId, kind: 'node-restore', jobId: id } : { environmentId, jobId: id }));
  for (const nodeId of ['', '.', '..', '.disabled/', '.disabled/..', 'C:/private', 'C:\\private', 'node/other', 'node\n', 'node\u200b', 'x'.repeat(266), '\ud800', null])
    for (const kind of ['node-enable', 'node-disable', 'node-remove', 'node-dependencies'])
      await assert.rejects(find(tools, 'review').execute({ environmentId, kind, nodeId }));
  for (const nodeIds of [[], ['same', 'same'], Array.from({ length: 33 }, (_, i) => 'node-' + i), ['bad/path'], 'nodes', null])
    await assert.rejects(find(tools, 'review').execute({ environmentId, kind: 'nodes-update', nodeIds }));
  for (const kind of ['launch', 'install', 'git-update', 'diagnostic', 'console', 'node-git-install', 'node-local-install', '', null])
    await assert.rejects(find(tools, 'review').execute({ environmentId, kind }));
  for (const runInstallScript of ['false', 0, null])
    await assert.rejects(find(tools, 'review').execute({ ...inputs.review, runInstallScript }));
  for (const kind of ['node-enable', 'node-dependencies'])
    await assert.rejects(find(tools, 'review').execute({ environmentId, kind, nodeId: 'node', runInstallScript: true }));
  for (const packageId of ['', '../package', 'a/b', 'a?query', 'a%2Fpath', 'package\n', '.hidden', 'x'.repeat(181), undefined])
    await assert.rejects(find(tools, 'review').execute({ environmentId, kind: 'node-registry-install', packageId, version: '1.2.3' }));
  for (const version of ['', 'v1.2.3', 'latest', '1.2', '1.2.3+cpu', '1.2.3/path', '1.2.3\n', '1'.repeat(101) + '.2.3', null])
    await assert.rejects(find(tools, 'review').execute({ environmentId, kind: 'node-registry-install', packageId: 'fixture', version }));
  await assert.rejects(find(tools, 'update_check').execute({ environmentId, offset: 0 }));
  await assert.rejects(find(tools, 'update_check').execute({ environmentId, limit: 100 }));
  assert.equal(calls, 0);
  const schema = find(tools, 'review').inputSchema;
  assert.equal(schema.safeParse({ environmentId, kind: 'nodes-update', nodeIds: ['.disabled/' + '한'.repeat(255)] }).success, true);
  assert.equal(schema.safeParse({ environmentId, kind: 'node-dependencies' }).success, true);
});

test('review receipts preserve exact bounded targets, blockers and intent while stripping raw source fields', async () => {
  let response = poison(review()); const tools = createComfyMaintenanceTools({ async request() { return response; } }, allScopes);
  const pending = await find(tools, 'review').execute(inputs.review); assertPublic(pending);
  assert.equal(pending.planId, planId); assert.equal(pending.reviewDigest, reviewDigest); assert.equal(pending.intent.sourceRecoveryCount, 1);
  response = poison(review({ state: 'accepted', job: job({ status: 'interrupted', finishedAt: stamp, hasError: true, recovery: 'retained' }) }));
  const accepted = await find(tools, 'review_get').execute(inputs.review_get); assertPublic(accepted); assert.equal(accepted.job.status, 'interrupted');
  response = review({ warningsTruncated: true, reviewComplete: false });
  assert.equal((await find(tools, 'review_get').execute(inputs.review_get)).reviewComplete, false);
  response = review({ operation: operation({ runtime: { state: 'running', owned: true }, blocker: { kind: 'runtime', code: 'runtime_running' }, canApply: false }) });
  assert.equal((await find(tools, 'review_get').execute(inputs.review_get)).operation.canReview, true);
  for (const state of ['failed', 'interrupted']) {
    response = review({ operation: operation({ runtime: { state, owned: false } }) });
    assert.equal((await find(tools, 'review_get').execute(inputs.review_get)).operation.runtime.state, state);
  }
  for (const patch of [{ environmentId: 'other' }, { planId: 'other' }, { planId: planId + '\n' }, { reviewDigest: 'x'.repeat(64) }, { reviewDigest: reviewDigest + '\n' },
    { kind: 'console' }, { state: 'expired' }, { expiresAt: 'not-a-date' }, { receiptRetainedLimit: 99 }, { targets: [] },
    { targets: [target(), target()] }, { targets: [target({ id: 'C:/private' })] }, { targets: [target({ id: 'node\n' })] },
    { targets: [target({ installedVersion: '1.2.3\n' })] }, { targets: [target({ latestRevision: 'c'.repeat(39) })] },
    { intent: intent({ dependencyChanges: 'false' }) }, { intent: intent({ backupBytes: -1 }) }, { intent: intent({ sourceRecoveryCount: 33 }) },
    { intent: intent({ preservedRuntimeCount: 4 }) }, { intent: intent({ archiveSha256: 'x'.repeat(64) }) },
    { intent: intent({ archiveBytes: 128 * 1024 ** 2 + 1 }) }, { intent: intent({ unpackedBytes: 512 * 1024 ** 2 + 1 }) },
    { intent: intent({ dependencyCount: -1 }) }, { intent: intent({ dependencyCount: 1001 }) }, { intent: intent({ dependencyCount: 1 }) },
    { intent: intent({ requirementFileCount: -1 }) }, { intent: intent({ requirementFileCount: 1025 }) },
    { intent: intent({ manifestCount: '0' }) }, { intent: intent({ manifestCount: 32001 }) },
    { intent: intent({ archiveSha256: reviewDigest }) }, { intent: intent({ archiveBytes: 1 }) }, { intent: intent({ unpackedBytes: 1 }) },
    { intent: intent({ registryPackageId: 'fixture' }) }, { warnings: ['x'.repeat(769)] }, { warnings: ['warn\n'] }, { warnings: ['\ud800'] },
    { warnings: Array.from({ length: 33 }, () => 'warning') }, { warningsTruncated: true }, { reviewComplete: 'true' },
    { state: 'accepted' }, { job: job() }, { state: 'accepted', job: job({ environmentId: 'other' }) },
    { state: 'accepted', job: job({ kind: 'nodes-update' }) },
    { operation: operation({ blocker: { kind: 'runtime', code: 'console_busy' } }) },
    { operation: operation({ blocker: { kind: 'management', code: 'management_busy' } }) }]) {
    response = review(patch); await assert.rejects(find(tools, 'review_get').execute(inputs.review_get), rejected);
  }
  response = review({ planId: '33333333-3333-4333-8333-333333333333' });
  await assert.rejects(find(tools, 'review_get').execute(inputs.review_get), rejected);
});

test('fresh review replies cannot silently substitute selected nodes, kind, Registry version or install script intent', async () => {
  let response; const tools = createComfyMaintenanceTools({ async request() { return response; } }, allScopes);
  const cases = [
    [{ environmentId, kind: 'core-update' }, review({ targets: [target({ id: 'other' })] })],
    [{ environmentId, kind: 'core-update' }, review({ intent: intent({ runInstallScript: true }) })],
    [{ environmentId, kind: 'node-remove', nodeId: 'node-a' }, review({ kind: 'node-disable', targets: [target({ id: 'node-a' })] })],
    [{ environmentId, kind: 'node-remove', nodeId: 'node-a' }, review({ kind: 'node-remove', targets: [target({ id: 'node-b' })] })],
    [{ environmentId, kind: 'node-dependencies' }, review({ kind: 'node-dependencies', targets: [target({ id: 'node-a' })] })],
    [{ environmentId, kind: 'nodes-update', nodeIds: ['a', 'b'] }, review({ kind: 'nodes-update', targets: [target({ id: 'a' })] })],
    [{ environmentId, kind: 'nodes-update', nodeIds: ['a', 'b'] }, review({ kind: 'nodes-update', targets: [target({ id: 'a' }), target({ id: 'c' })] })],
    [{ environmentId, kind: 'node-registry-install', packageId: 'fixture', version: '1.2.3' }, review({ kind: 'node-registry-install', targets: [target({ id: 'other' })], intent: intent({ registryPackageId: 'other', registryVersion: '1.2.3', archiveSha256: reviewDigest }) })],
    [{ environmentId, kind: 'node-registry-install', packageId: 'fixture', version: '1.2.3' }, review({ kind: 'node-registry-install', targets: [target({ id: 'fixture' })], intent: intent({ registryPackageId: 'fixture', registryVersion: '1.2.4', archiveSha256: reviewDigest }) })],
  ];
  for (const [input, invalid] of cases) { response = invalid; await assert.rejects(find(tools, 'review').execute(input), rejected); }
});

test('accepted apply and cancellation replies are pinned to exact receipt, environment and job without guessing success', async () => {
  let response = poison(action()); const tools = createComfyMaintenanceTools({ async request() { return response; } }, allScopes);
  const accepted = await find(tools, 'apply').execute(inputs.apply); assertPublic(accepted); assert.equal(accepted.replayed, false);
  response = poison(action({ replayed: true, job: job({ status: 'complete', finishedAt: stamp, recovery: 'retained' }) }));
  const replayed = await find(tools, 'apply').execute(inputs.apply); assertPublic(replayed); assert.equal(replayed.replayed, true); assert.equal(replayed.job.status, 'complete');
  response = poison(action({ replayed: true, cancelRequested: true, job: job({ status: 'running', cancelRequested: true }) }));
  const canceled = await find(tools, 'job_cancel').execute(inputs.job_cancel); assertPublic(canceled); assert.equal(canceled.job.status, 'running');
  for (const patch of [{ environmentId: 'other' }, { planId: '33333333-3333-4333-8333-333333333333' }, { reviewDigest: 'b'.repeat(64) },
    { receiptRetainedLimit: 40 }, { job: job({ environmentId: 'other' }) }, { job: job({ kind: 'console' }) },
    { job: job({ status: 'canceling' }) }, { job: null }, { replayed: 'true' }, { cancelRequested: true },
    { job: job({ recovery: privateValue }) }, { job: job({ stage: privateValue }) }]) {
    response = action(patch); await assert.rejects(find(tools, 'apply').execute(inputs.apply), rejected);
  }
  response = action({ job: job({ id: 'other-job' }) });
  await assert.rejects(find(tools, 'job_cancel').execute(inputs.job_cancel), rejected);
});

test('fresh check reports all aggregate states and conservative inventory cap without raw comparisons or false completeness', async () => {
  let response = poison(check()); const tools = createComfyMaintenanceTools({ async request() { return response; } }, allScopes);
  const aggregate = await find(tools, 'update_check').execute(inputs.update_check); assertPublic(aggregate);
  assert.equal(aggregate.stateCounts.excluded, 1); assert.equal(aggregate.rowCount, 3);
  response = check({ rowCount: 513, stateCounts: { available: 510, current: 1, ahead: 0, diverged: 0, unknown: 0, excluded: 1, failed: 1 }, hasErrors: true, rowsTruncated: true });
  const capped = await find(tools, 'update_check').execute(inputs.update_check); assert.equal(capped.rowsTruncated, true); assert.equal(capped.hasErrors, true);
  response = check({ rowCount: 0, stateCounts: { available: 0, current: 0, ahead: 0, diverged: 0, unknown: 0, excluded: 0, failed: 0 } });
  assert.equal((await find(tools, 'update_check').execute(inputs.update_check)).rowCount, 0);
  for (const patch of [{ environmentId: 'other' }, { checkedAt: 'not-a-date' }, { rowCount: 514 }, { rowCount: 2 }, { rowsTruncated: true }, { hasErrors: true },
    { stateCounts: { available: 1, current: 1, ahead: 0, diverged: 0, unknown: 0, excluded: 1 } },
    { stateCounts: { available: -1, current: 3, ahead: 0, diverged: 0, unknown: 0, excluded: 1, failed: 0 } },
    { operation: operation({ canApply: false }) }]) {
    response = check(patch); await assert.rejects(find(tools, 'update_check').execute(inputs.update_check), rejected);
  }
});

test('largest accepted Unicode reviews remain within MCP protocol budget with no omitted targets', async () => {
  const nodeIds = Array.from({ length: 32 }, (_, i) => '.disabled/' + '한'.repeat(250) + String(i).padStart(5, '0'));
  const response = poison(review({ kind: 'nodes-update', targets: nodeIds.map(id => target({ id, installedVersion: 'x'.repeat(80), latestVersion: 'x'.repeat(80),
    installedRevision: reviewDigest, latestRevision: reviewDigest })), intent: intent({ sourceRecoveryCount: 32, backupBytes: Number.MAX_SAFE_INTEGER, backupFiles: Number.MAX_SAFE_INTEGER }),
    warnings: Array.from({ length: 32 }, () => maxLabel(768)) }));
  const tools = createComfyMaintenanceTools({ async request() { return response; } }, allScopes);
  const result = await find(tools, 'review').execute({ environmentId, kind: 'nodes-update', nodeIds });
  assertPublic(result); assert.equal(result.targets.length, 32);
  assert.ok(Buffer.byteLength(JSON.stringify({ data: result })) <= 512000);
});

test('the actual backend summary contract round-trips through MCP for every named review and accepted receipt', async () => {
  let response; const tools = createComfyMaintenanceTools({ async request() { return response; } }, allScopes);
  const variants = [{ kind: 'core-update' }, { kind: 'nodes-update', nodeIds: ['Node α', '.disabled/Node β'] },
    { kind: 'node-enable', nodeId: '.disabled/Node β' }, { kind: 'node-disable', nodeId: 'Node α' },
    { kind: 'node-remove', nodeId: 'Node α' }, { kind: 'node-restore', jobId },
    { kind: 'node-dependencies' }, { kind: 'node-registry-install', packageId: 'fixture.nodes', version: '1.2.3' }];
  for (const variant of variants) {
    const ids = variant.nodeIds ?? [variant.nodeId ?? (variant.kind === 'node-registry-install' ? variant.packageId : variant.kind === 'node-restore' ? 'restored-node' : 'core')];
    const plan = { id: planId, environmentId, kind: variant.kind, expiresAt: Date.parse(expires),
      name: ids[0], ...(variant.packageId ? { nodeId: variant.packageId, version: variant.version,
        archiveSha256: reviewDigest, archiveBytes: 100, unpackedBytes: 200, dependencies: ['fixture-dependency>=1'],
        dependencyFiles: [{ path: privateValue }, { path: privateValue }], manifests: ['requirements.txt'] } : {}),
      ...(variant.kind === 'node-dependencies' ? { requirements: [{ path: privateValue }, { path: privateValue }] } : {}),
      ...(variant.kind === 'core-update' || variant.kind === 'nodes-update' ? { targets: ids.map(id => ({ id,
        installedVersion: '1.0.0', latestVersion: '1.2.3', head: 'b'.repeat(40), commit: 'c'.repeat(40), path: privateValue,
        requirements: ['requirements.txt'], dependencyFiles: [{ path: privateValue }, { path: privateValue }] })) } : {}),
      warnings: ['Recovery reference retained. https://private.invalid/resource C:/private/python.exe token=fixture-secret'],
      requiresEnvironment: true, preservedPackages: [{ name: 'torch' }, { name: 'torchvision' }, { name: 'torchaudio' }] };
    const projected = comfyMaintenanceReviewSummary(plan, environmentId, { reviewDigest, operation: operation(),
      selected: variant.nodeId ? [{ id: variant.nodeId, version: '1.0.0', head: 'b'.repeat(40) }] : [] });
    response = comfyMaintenanceReviewResponse(projected, environmentId);
    const pending = await find(tools, 'review').execute({ environmentId, ...variant });
    assertPublic(pending); assert.equal(pending.kind, variant.kind); assert.equal(pending.targets.length, ids.length);
    assert.equal(pending.intent.dependencyCount, variant.packageId ? 1 : 0);
    assert.equal(pending.intent.requirementFileCount, ['core-update', 'nodes-update'].includes(variant.kind) ? 2 * ids.length
      : ['node-dependencies', 'node-registry-install'].includes(variant.kind) ? 2 : 0);
    const acceptedJob = { ...job({ kind: variant.kind }), planId, maintenance: { reviewDigest, review: projected },
      target: privateValue, commands: [[privateValue]], output: privateValue };
    response = comfyMaintenanceReviewResponse({ ...projected, state: 'accepted', job: acceptedJob }, environmentId);
    const retained = await find(tools, 'review_get').execute(inputs.review_get);
    assertPublic(retained); assert.equal(retained.job.kind, variant.kind);
    response = comfyMaintenanceReceiptSummary(acceptedJob, environmentId, { replayed: true });
    const replayed = await find(tools, 'apply').execute(inputs.apply);
    assertPublic(replayed); assert.equal(replayed.replayed, true);
  }
  response = comfyMaintenanceCheckSummary({ checkedAt: stamp,
    rows: [{ id: 'core', state: 'available', path: privateValue }, { id: 'Node α', state: 'excluded', error: privateValue }] }, environmentId, operation());
  const compared = await find(tools, 'update_check').execute(inputs.update_check);
  assertPublic(compared); assert.equal(compared.rowCount, 2); assert.equal(compared.stateCounts.excluded, 1);
});

test('each maintenance call is a single explicit HTTP operation and errors do not disclose provider detail', async t => {
  let status = 409, calls = 0;
  const http = createAwiwHttpClient({ fetchImpl: async () => { calls++; return Response.json({ error: privateValue, stack: privateValue }, { status }); } });
  t.after(() => http.close()); const tools = createComfyMaintenanceTools(http, allScopes);
  for (const code of [400, 401, 403, 404, 409, 413, 429, 499, 502, 503, 504]) {
    status = code;
    for (const name of names) {
      const before = calls;
      await assert.rejects(find(tools, name).execute(inputs[name]), error => {
        assert.equal(error.statusCode, code); assert.doesNotMatch(error.message, /maintenance-private-fixture|fixture-secret|python\.exe/); return true;
      });
      assert.equal(calls, before + 1);
    }
  }
});
