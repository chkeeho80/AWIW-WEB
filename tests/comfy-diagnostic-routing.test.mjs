import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createComfyService } from '../backend/comfy.mjs';

test('Comfy router reads retained diagnostics, forwards cancellation and preserves legacy UI logs', async t => {
  const dataDir = await realpath(await mkdtemp(join(tmpdir(), 'awiw-diagnostic-routing-')));
  const dir = join(dataDir, 'comfy'), root = join(dataDir, 'ComfyUI');
  await mkdir(dir); await mkdir(root);
  await writeFile(join(root, 'main.py'), 'raise RuntimeError("never execute")');
  const environment = { id: 'fixture', clientId: 'client', name: 'Diagnostic routing',
    root, python: process.execPath, url: 'http://127.0.0.1:8188/', token: 'fixture-current-secret' };
  const jobId = randomUUID();
  await writeFile(join(dir, 'state.json'), JSON.stringify({ environments: [environment], workflows: [], jobs: [] }));
  await writeFile(join(dir, 'management.json'), JSON.stringify({ jobs: [{
    id: jobId, environmentId: environment.id, kind: 'diagnostic', name: 'python', status: 'complete',
    output: 'Known token=fixture-current-secret\nPython 3.13 😀\n', target: root,
    startedAt: '2026-10-02T00:00:00.000Z', finishedAt: '2026-10-02T00:00:01.000Z',
  }], sessions: [], commands: [] }));
  const service = await createComfyService({ dataDir, resourceMonitor: { snapshot: async () => ({}), close: async () => {} } });
  t.after(async () => {
    await service.close();
    const child = relative(await realpath(tmpdir()), await realpath(dataDir));
    assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(dataDir, { recursive: true, force: true });
  });
  const before = await readFile(join(dir, 'management.json'), 'utf8');
  const path = `/api/comfy/environments/${environment.id}/management/mcp/diagnostics`;
  const call = (suffix = '', options = {}) => service.handle({ method: 'GET', path: path + suffix,
    body: {}, query: new URLSearchParams(), ...options });
  const list = (await call()).data;
  assert.equal(list.environmentId, environment.id);
  assert.equal(list.total, 1);
  assert.doesNotMatch(JSON.stringify(list), /fixture-current-secret|"(?:root|python|cwd|pid|output|error|target)"\s*:/);
  const detail = (await call('/' + jobId)).data;
  assert.equal(detail.jobId, jobId);
  assert.equal(detail.origin, 'legacy');
  assert.equal(detail.canCancel, false);
  const output = (await call(`/${jobId}/log`)).data;
  assert.equal(output.complete, true);
  assert.equal(JSON.stringify(output).includes('fixture-current-secret'), false);
  assert.ok(output.text.includes('Python 3.13 😀'));
  const status = code => error => error.statusCode === code;
  await assert.rejects(call('', { query: new URLSearchParams({ command: 'forbidden' }) }), status(400));
  await assert.rejects(call('', { query: new URLSearchParams('limit=1&limit=2') }), status(400));
  await assert.rejects(call('', { method: 'POST', body: { action: 'launch' } }), status(405));
  await assert.rejects(call('/run', { method: 'POST', body: { helper: '__proto__', requestId: randomUUID() } }), status(400));
  await assert.rejects(call(`/${jobId}/cancel`, { method: 'POST' }), status(409));
  const cancellation = new AbortController(); cancellation.abort();
  await assert.rejects(call('', { signal: cancellation.signal }), status(499));
  assert.equal(await readFile(join(dir, 'management.json'), 'utf8'), before);
  const browser = (await service.handle({ method: 'GET', path: `/api/comfy/environments/${environment.id}/jobs`,
    body: {}, query: new URLSearchParams() })).data;
  assert.equal(browser.jobs.find(job => job.id === jobId).output.includes('fixture-current-secret'), true);
});
