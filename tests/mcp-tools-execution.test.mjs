import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { savedWorkflowDetail, savedWorkflowReceipt } from '../mcp/workflow-projections.mjs';
import { jobsPage, jobDetail, jobOutputs, submissionReceipt, cancellationReceipt } from '../mcp/job-projections.mjs';

const catalog = (options, http = {}) => createAwiwTools(http, options);
const names = tools => tools.map(tool => tool.name);
const find = (tools, name) => tools.find(tool => tool.name === `awiw_${name}`);
const prompt = { '1': { class_type: 'EmptyImage', inputs: { width: 64, height: 64 } } };
const input = { environmentId: 'env-1', promptId: 'prompt-1' };

test('mutation capabilities are independent explicit startup scopes and never expand through input', async () => {
  const http = { request() { throw new Error('Scope discovery must not call HTTP.'); } };
  const defaults = catalog({}, http), write = catalog({ allowWorkflowWrite: true }, http), execute = catalog({ allowExecution: true }, http);
  assert.equal(defaults.length, 81); assert.equal(write.length, 82); assert.equal(execute.length, 83);
  assert.equal(catalog({ allowWorkflowWrite: true, allowExecution: true }, http).length, 84);
  assert.equal(catalog({ allowWorkflowWrite: 'true', allowExecution: 1 }, http).length, 81);
  assert.ok(!names(defaults).some(name => /_save$|_submit$|_cancel$/.test(name)));
  assert.ok(names(write).includes('awiw_saved_workflow_save')); assert.ok(!names(write).includes('awiw_workflow_submit'));
  assert.ok(names(execute).includes('awiw_workflow_submit')); assert.ok(!names(execute).includes('awiw_saved_workflow_save'));
  assert.ok(names(catalog({ allowWorkflowWrite: true, allowExecution: true })).every(name => !/interrupt|clear|shell|launch|runtime_start|delete|proxy/.test(name)));
  assert.equal(find(execute, 'workflow_submit').annotations.readOnlyHint, false);
  assert.equal(find(execute, 'workflow_submit').annotations.destructiveHint, false);
  assert.equal(find(execute, 'workflow_submit').annotations.idempotentHint, false);
  assert.equal(find(execute, 'job_cancel').annotations.destructiveHint, true);
  assert.equal(find(write, 'saved_workflow_save').annotations.idempotentHint, false);
  assert.equal(find(defaults, 'jobs_list').inputSchema.safeParse({ environmentId: 'env', allowExecution: true }).success, false);
});

test('saved workflows and owned jobs use fixed HTTP contracts with only expected fields', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = catalog({ allowWorkflowWrite: true, allowExecution: true }, {
    async request(request, options) { calls.push({ request, signal: options.signal }); return {}; },
  });
  const run = (name, args) => find(tools, name).execute(args, { signal });
  await run('saved_workflow_get', { workflowId: 'workflow-1' });
  await run('saved_workflow_save', { workflowId: 'workflow-1', environmentId: 'env-1', name: ' Portrait ', workflow: prompt });
  await run('jobs_list', { environmentId: 'env-1', query: 'Portrait', status: 'complete', limit: 5 });
  await run('job_get', input); await run('job_outputs', { ...input, offset: 4, limit: 2 });
  await run('workflow_submit', { environmentId: 'env-1', requestId: 'request-1', savedWorkflowId: 'workflow-1', name: 'Test' });
  await run('workflow_submit', { environmentId: 'env-1', requestId: 'request-2', workflow: prompt });
  await run('job_cancel', input);
  assert.deepEqual(calls.map(call => call.request), [
    { path: '/api/comfy/workflows/workflow-1' },
    { method: 'POST', path: '/api/comfy/workflows', query: { view: 'summary' }, body: { name: 'Portrait', environmentId: 'env-1', workflow: prompt, id: 'workflow-1' } },
    { path: '/api/comfy/environments/env-1/workflow-jobs', query: { query: 'Portrait', status: 'complete', offset: 0, limit: 5 } },
    { path: '/api/comfy/environments/env-1/workflow-jobs/prompt-1' },
    { path: '/api/comfy/environments/env-1/workflow-jobs/prompt-1/outputs', query: { offset: 4, limit: 2 } },
    { method: 'POST', path: '/api/comfy/environments/env-1/workflow-jobs/submit', body: { requestId: 'request-1', savedWorkflowId: 'workflow-1', name: 'Test' } },
    { method: 'POST', path: '/api/comfy/environments/env-1/workflow-jobs/submit', body: { requestId: 'request-2', workflow: prompt } },
    { method: 'POST', path: '/api/comfy/environments/env-1/workflow-jobs/prompt-1/cancel', body: {} },
  ]);
  assert.ok(calls.every(call => call.signal === signal));
});

test('mutating tools validate before HTTP and submission requires one source plus a stable request ID', async () => {
  let requests = 0;
  const tools = catalog({ allowWorkflowWrite: true, allowExecution: true }, { request() { requests++; return {}; } });
  const submit = find(tools, 'workflow_submit'), base = { environmentId: 'env', requestId: 'request', workflow: prompt };
  for (const invalid of [
    { environmentId: 'env', requestId: 'request' }, { ...base, savedWorkflowId: 'workflow' },
    { ...base, requestId: undefined }, { ...base, requestId: 'request/other' },
    { ...base, workflow: [] }, { ...base, prompt }, { ...base, method: 'DELETE' },
    { ...base, environmentId: '../env' }, { ...base, url: 'http://evil.test' },
    { ...base, name: 'x'.repeat(161) },
  ]) await assert.rejects(submit.execute(invalid));
  await assert.rejects(find(tools, 'saved_workflow_save').execute({ name: 'x', workflow: prompt, token: 'secret' }));
  await assert.rejects(find(tools, 'job_cancel').execute({ ...input, promptId: 'prompt?all=true' }));
  await assert.rejects(find(tools, 'job_outputs').execute({ ...input, limit: 101 }));
  await assert.rejects(find(tools, 'jobs_list').execute({ environmentId: 'env', query: 'x'.repeat(201) }));
  await assert.rejects(find(tools, 'jobs_list').execute({ environmentId: 'env', status: 'all' }));
  await assert.rejects(find(tools, 'jobs_list').execute({ environmentId: 'env', query: 'x\n' }));
  assert.equal(find(tools, 'jobs_list').inputSchema.safeParse({ environmentId: 'env', status: 'submitting' }).success, true);
  assert.equal(find(tools, 'jobs_list').inputSchema.safeParse({ environmentId: 'env', status: 'unknown' }).success, true);
  assert.equal(requests, 0);
});

test('saved workflow get preserves its explicit graph while mutation receipts cannot disclose one', () => {
  const graph = { nodes: [{ id: 1, type: 'EmptyImage', widgets_values: [64, 64] }] };
  const raw = { id: 'workflow', name: 'Portrait', updatedAt: 'now', prompt, graph,
    apiKey: 'secret', root: 'C:/private', debug: { private: true } };
  assert.deepEqual(savedWorkflowDetail(raw), { id: 'workflow', name: 'Portrait', updatedAt: 'now', prompt, graph });
  const result = savedWorkflowReceipt({ created: true, item: { ...raw, nodeCount: 1, hasPrompt: true, hasWorkflow: true } });
  assert.deepEqual(result, { created: true, item: { id: 'workflow', name: 'Portrait', updatedAt: 'now', nodeCount: 1, hasPrompt: true, hasWorkflow: true } });
  assert.ok(!JSON.stringify(result).includes('private')); assert.ok(!JSON.stringify(result).includes('EmptyImage'));
  assert.equal(Object.hasOwn(savedWorkflowReceipt({ item: { name: { token: 'secret' } } }).item, 'name'), false);
});

test('job summaries retain progress without graphs, raw errors, private paths or nested scalar surprises', () => {
  const raw = { id: 'prompt', promptId: 'prompt', environmentId: 'env', name: 'x'.repeat(300), status: 'running',
    requestId: 'request', submittedAt: 'now', progress: { status: 'running', percent: 25, queueRemaining: 3,
      node: { id: '3', label: 'Sampling', value: 2, max: 8, percent: 25, token: 'secret' }, debug: 'secret' },
    outputCount: 1, hasError: true, error: 'secret', prompt, graph: { secret: true }, root: 'C:/private',
    settings: { token: 'secret' }, files: [{ filename: 'private' }] };
  const detail = jobDetail({ job: raw, observation: { state: 'history', checkedAt: 'now', error: 'secret' } });
  assert.equal(detail.job.name.length, 200); assert.equal(detail.job.hasError, true);
  assert.deepEqual(detail.job.progress, { status: 'running', percent: 25, queueRemaining: 3,
    node: { id: '3', label: 'Sampling', value: 2, max: 8, percent: 25 } });
  assert.deepEqual(detail.observation, { state: 'history', checkedAt: 'now' });
  assert.ok(!JSON.stringify(detail).includes('secret')); assert.ok(!JSON.stringify(detail).includes('private'));
  assert.ok(!Object.hasOwn(jobDetail({ job: { name: { token: 'secret' } } }).job, 'name'));
  const page = jobsPage({ environmentId: 'env', items: Array.from({ length: 110 }, () => ({ ...raw, observation: { state: 'stored', token: 'secret' } })), total: 110, offset: 0, limit: 100, hasMore: true });
  assert.equal(page.items.length, 100); assert.equal(page.total, 110); assert.equal(page.hasMore, true);
  assert.deepEqual(page.items[0].observation, { state: 'stored' });
  assert.deepEqual(submissionReceipt({ job: raw, reused: true, debug: 'secret' }).job, detail.job);
  assert.deepEqual(cancellationReceipt({ job: raw, requested: true, exception: 'secret' }).job, detail.job);
});

test('output projections rebuild owned local references, bound pages and reject malicious URLs and indices', () => {
  const output = jobOutputs({ items: [
    { index: 0, kind: 'videos', filename: 'clip.mp4', subfolder: 'C:/private', url: 'https://evil.test/?token=secret' },
    { index: 1, kind: 'audio', filename: 'C:/private/clip.wav', url: 'file:///private' }, { index: -1, kind: 'images' }, { index: 0.1 },
    { index: '3' }, { index: 4, kind: { secret: true } },
  ], total: 6, offset: 0, limit: 30, hasMore: false, observation: { state: 'unavailable', error: 'secret' } }, input);
  assert.deepEqual(output.items, [
    { index: 0, kind: 'videos', filename: 'clip.mp4', url: '/api/comfy/environments/env-1/output?promptId=prompt-1&index=0' },
    { index: 1, kind: 'audio', url: '/api/comfy/environments/env-1/output?promptId=prompt-1&index=1' },
    { index: 4, url: '/api/comfy/environments/env-1/output?promptId=prompt-1&index=4' },
  ]);
  assert.deepEqual(output.observation, { state: 'unavailable' });
  assert.ok(!JSON.stringify(output).includes('secret')); assert.ok(!JSON.stringify(output).includes('private'));
  assert.equal(jobOutputs({ items: Array.from({ length: 110 }, (_, index) => ({ index, kind: 'images' })) }, input).items.length, 100);
});
