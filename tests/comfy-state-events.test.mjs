import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createComfyRuntime } from '../backend/comfy-runtime.mjs';
import { createComfyManagement } from '../backend/comfy-management.mjs';

async function fixture(t, name, state) {
  const dir = await mkdtemp(join(tmpdir(), 'awiw-state-events-'));
  await writeFile(join(dir, name + '.json'), JSON.stringify(state));
  const services = [];
  t.after(async () => {
    try { for (const service of services) await service.close(); }
    finally { await rm(dir, { recursive: true, force: true }); }
  });
  return { dir, services };
}

test('Launcher settings do not republish unchanged run history while interrupted runs are published once', async t => {
  const events = [], runs = [
    { id: 'old-run', environmentId: 'env', state: 'stopped', config: {}, finishedAt: '2026-09-01T00:00:00Z' },
    { id: 'interrupted-run', environmentId: 'env', state: 'running', config: {}, pid: 123 },
  ];
  const { dir, services } = await fixture(t, 'runtime', { environments: {}, runs });
  const root = join(dir, 'ComfyUI'); await mkdir(root); await writeFile(join(root, 'main.py'), '# fixture');
  const env = { id: 'env', name: 'Fixture', root, python: process.execPath, url: 'http://127.0.0.1:8188/' };
  const service = await createComfyRuntime({ dir, getEnv: () => env, onActivity: event => events.push(event) });
  services.push(service);
  assert.deepEqual(events.map(event => [event.kind, event.data.id, event.data.state]), [['comfy-runtime', 'interrupted-run', 'interrupted']]);
  await service.handle({ method: 'POST', path: '/api/comfy/environments/env/launch-options/presets', body: { action: 'save', name: 'Fixture preset', config: {} } });
  assert.equal(events.length, 1, 'Changing a preset has no new run to publish.');
  const saved = JSON.parse(await readFile(join(dir, 'runtime.json'), 'utf8'));
  assert.equal(saved.environments.env.presets[0].name, 'Fixture preset');
  assert.deepEqual(saved.runs[0], runs[0]);
});

test('Management command changes preserve job history and only publish interrupted jobs', async t => {
  const events = [], jobs = [
    { id: 'old-job', environmentId: 'env', status: 'complete', output: 'saved output' },
    { id: 'interrupted-job', environmentId: 'env', status: 'running', output: 'unfinished output' },
  ];
  const { dir, services } = await fixture(t, 'management', { jobs, sessions: [], commands: [] });
  const service = await createComfyManagement({ dir, getEnv: () => ({ id: 'env' }), log() {}, saveEnvironments() {}, onActivity: event => events.push(event) });
  services.push(service);
  const result = await service.handle({ method: 'POST', path: '/api/comfy/environments/env/console', body: { action: 'save-command', command: 'python --version', name: 'Python version' } });
  assert.equal(result.data.name, 'Python version');
  assert.deepEqual(events.map(event => [event.kind, event.data.id, event.data.status]), [['comfy-job', 'interrupted-job', 'interrupted']]);
  await service.handle({ method: 'POST', path: '/api/comfy/environments/env/console', body: { action: 'delete-command', id: result.data.id } });
  assert.equal(events.length, 1);
  await service.close();
  const saved = JSON.parse(await readFile(join(dir, 'management.json'), 'utf8'));
  assert.deepEqual(saved.jobs[0], jobs[0]); assert.equal(saved.commands.length, 0);
});
