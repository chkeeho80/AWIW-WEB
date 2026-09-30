import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, stat, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { createComfyService } from '../backend/comfy.mjs';
import { parseConsoleCommand } from '../backend/comfy-management.mjs';
const exists = path => stat(path).then(() => true).catch(() => false);
async function fixture(t, { script = '' } = {}) {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-comfy-management-')), root = join(temp, 'ComfyUI'), source = join(temp, 'source');
  await mkdir(join(root, 'custom_nodes', 'example-node'), { recursive: true }); await mkdir(source);
  await writeFile(join(root, 'main.py'), script || '# fixture only'); await writeFile(join(root, 'custom_nodes', 'example-node', '__init__.py'), '# original code'); await writeFile(join(source, '__init__.py'), '# imported code');
  const portServer = createServer(); await new Promise(resolve => portServer.listen(0, '127.0.0.1', resolve)); const port = portServer.address().port; await new Promise(resolve => portServer.close(resolve));
  const service = await createComfyService({ dataDir: join(temp, 'data') });
  const request = (path, body, method = body ? 'POST' : 'GET') => service.handle({ method, path: '/api/comfy' + path, body });
  const env = (await request('/environments', { name: 'Fixture', root, python: process.execPath, url: `http://127.0.0.1:${port}` })).data;
  const call = (action, body, method) => request(`/environments/${env.id}/${action}`, body, method);
  async function finish(id) { for (let i = 0; i < 500; i++) { const job = (await call('jobs')).data.jobs.find(job => job.id === id); if (!['queued', 'running'].includes(job.status)) return job; await new Promise(resolve => setTimeout(resolve, 10)); } throw new Error('Fixture job did not finish'); }
  t.after(async () => { await service.close(); await new Promise(resolve => setTimeout(resolve, 25)); await rm(temp, { recursive: true, force: true }); });
  return { temp, root, source, env, request, call, finish, port };
}
test('review/apply node disable, enable, recoverable removal and restore preserve original files', async t => {
  const f = await fixture(t);
  let plan = (await f.call('review', { kind: 'node-disable', name: 'example-node' })).data;
  assert.equal(await exists(join(f.root, 'custom_nodes', 'example-node')), true, 'review does not change files');
  let job = await f.finish((await f.call('apply', { planId: plan.id })).data.id); assert.equal(job.status, 'complete');
  assert.equal(await readFile(join(f.root, 'custom_nodes', 'example-node.disabled', '__init__.py'), 'utf8'), '# original code');
  await assert.rejects(f.call('apply', { planId: plan.id }), /expired/);
  plan = (await f.call('review', { kind: 'node-enable', name: 'example-node.disabled' })).data; await f.finish((await f.call('apply', { planId: plan.id })).data.id);
  plan = (await f.call('review', { kind: 'node-remove', name: 'example-node' })).data; job = await f.finish((await f.call('apply', { planId: plan.id })).data.id);
  assert.equal(await exists(join(f.root, 'custom_nodes', 'example-node')), false); assert.equal(await readFile(join(job.backup, '__init__.py'), 'utf8'), '# original code');
  plan = (await f.call('review', { kind: 'node-restore', jobId: job.id })).data; await f.finish((await f.call('apply', { planId: plan.id })).data.id);
  assert.equal(await readFile(join(f.root, 'custom_nodes', 'example-node', '__init__.py'), 'utf8'), '# original code');
});
test('local node import binds review to source contents and never executes install scripts', async t => {
  const f = await fixture(t); await writeFile(join(f.source, 'install.py'), 'raise RuntimeError("must never run")');
  let plan = (await f.call('review', { kind: 'node-local-install', name: 'imported', source: f.source })).data;
  await writeFile(join(f.source, '__init__.py'), '# changed after review');
  let job = await f.finish((await f.call('apply', { planId: plan.id })).data.id); assert.equal(job.status, 'failed'); assert.match(job.error, /changed after review/); assert.equal(await exists(join(f.root, 'custom_nodes', 'imported')), false);
  plan = (await f.call('review', { kind: 'node-local-install', name: 'imported', source: f.source })).data;
  job = await f.finish((await f.call('apply', { planId: plan.id })).data.id); assert.equal(job.status, 'complete');
  assert.equal(await readFile(join(f.root, 'custom_nodes', 'imported', '__init__.py'), 'utf8'), '# changed after review');
  assert.equal(await exists(join(f.root, 'custom_nodes', 'imported', 'install.py')), true);
});
test('management rejects path escapes, unsafe repository inputs, changed environment, retired installer and external process changes', async t => {
  const f = await fixture(t);
  await assert.rejects(f.call('review', { kind: 'node-remove', name: '../other' }), /valid package/);
  await assert.rejects(f.call('review', { kind: 'node-git-install', name: 'new-node', repository: 'file:///private' }), /public HTTPS/);
  await assert.rejects(f.call('review', { kind: 'install', target: f.root, python: process.execPath }), error => error.statusCode === 410 && /official installation guide/.test(error.message));
  const plan = (await f.call('review', { kind: 'node-disable', name: 'example-node' })).data;
  await f.request('/environments', { id: f.env.id, name: 'changed', url: f.env.url, root: f.root, python: '' });
  await assert.rejects(f.call('apply', { planId: plan.id }), /environment changed/);
  const listener = createServer(); await new Promise(resolve => listener.listen(f.port, '127.0.0.1', resolve)); t.after(() => new Promise(resolve => listener.close(resolve)));
  await assert.rejects(f.call('review', { kind: 'node-remove', name: 'example-node' }), /Stop the ComfyUI/);
  await assert.rejects(f.call('review', { kind: 'launch' }), /already in use/);
  await assert.rejects(f.call('stop', {}), /does not own/);
});
test('owned runtime captures output, prevents connection deletion, and stops only its own test process', async t => {
  const f = await fixture(t, { script: 'console.log("fixture runtime ready"); setInterval(() => {}, 1000);' });
  const plan = (await f.call('review', { kind: 'launch', flags: ['--cpu'] })).data;
  const started = (await f.call('apply', { planId: plan.id })).data;
  for (let i = 0; i < 100; i++) { const snapshot = (await f.call('jobs')).data; if (snapshot.runtime.owned && snapshot.jobs.find(job => job.id === started.id)?.output.includes('fixture runtime ready')) break; await new Promise(resolve => setTimeout(resolve, 10)); }
  const snapshot = (await f.call('jobs')).data; assert.equal(snapshot.runtime.owned, true); assert.match(snapshot.jobs[0].output, /fixture runtime ready/);
  await assert.rejects(f.request(`/environments/${f.env.id}`, {}, 'DELETE'), /Stop the owned runtime/);
  await f.call('stop', {}); const job = await f.finish(started.id); assert.equal(job.status, 'stopped'); assert.equal((await f.call('jobs')).data.runtime.owned, false);
});
test('explicit console commands run inside the selected root, persist templates, and can be interrupted', async t => {
  const f = await fixture(t), session = (await f.call('console', { action: 'create', title: 'Test console' })).data;
  await f.call('console', { action: 'save-command', name: 'Folder', command: 'python -e "console.log(process.cwd())"' });
  let running = (await f.call('console', { action: 'run', sessionId: session.id, command: 'python -e "console.log(process.cwd())"' })).data;
  let job = await f.finish(running.activeJobId); assert.equal(job.status, 'complete'); assert.ok(job.output.includes(f.root));
  running = (await f.call('console', { action: 'run', sessionId: session.id, command: 'python -e "console.log(123); setInterval(() => {}, 1000)"' })).data;
  // Direct service calls expose the live session; termination clears its active ID.
  // Keep the ID obtained when run began, as an HTTP client's response would.
  const interruptedJobId = running.activeJobId;
  await f.call('console', { action: 'interrupt', sessionId: session.id }); job = await f.finish(interruptedJobId); assert.equal(job.status, 'canceled');
  await f.call('console', { action: 'end', sessionId: session.id });
  await assert.rejects(f.call('console', { action: 'run', sessionId: session.id, command: 'python --version' }), /not ready/);
  const persisted = JSON.parse(await readFile(join(f.temp, 'data', 'comfy', 'management.json'), 'utf8')); assert.equal(persisted.commands[0].name, 'Folder'); assert.equal(persisted.sessions[0].status, 'ended');
  assert.deepEqual(parseConsoleCommand('"C:\\Python Test\\python.exe" -c "print(1)"'), ['C:\\Python Test\\python.exe', '-c', 'print(1)']);
  assert.deepEqual(parseConsoleCommand('python --version && other'), ['python', '--version', '&&', 'other'], 'shell operators remain literal arguments');
  assert.throws(() => parseConsoleCommand('python\nother'), /one line/);
});
test('dependency review is bounded to package requirements and an invalid baseline stops before installation', async t => {
  const f = await fixture(t), venv = join(f.root, 'venv'), bin = join(venv, process.platform === 'win32' ? 'Scripts' : 'bin'), python = join(bin, process.platform === 'win32' ? 'python.exe' : 'python');
  await mkdir(bin, { recursive: true }); await copyFile(process.execPath, python); await writeFile(join(venv, 'pyvenv.cfg'), 'fixture = true'); await writeFile(join(venv, 'marker.txt'), 'original environment');
  await writeFile(join(f.root, 'custom_nodes', 'example-node', 'requirements.txt'), '# fixture: no network package installation\n');
  await f.request('/environments', { id: f.env.id, name: f.env.name, url: f.env.url, root: f.root, python });
  const plan = (await f.call('review', { kind: 'node-dependencies', name: 'example-node' })).data;
  assert.equal(plan.requirements.length, 1); assert.ok(plan.backupBytes > 0); assert.equal(await exists(join(f.root, 'awiw-backups')), false);
  // The isolated executable is Node, deliberately not Python: -m pip exits before
  // any package operation. A failed baseline must not attempt installation or
  // replace the still unchanged Python environment with its recovery copy.
  const job = await f.finish((await f.call('apply', { planId: plan.id })).data.id);
  assert.equal(job.status, 'failed'); assert.equal(job.recovery, 'not-needed'); assert.equal(job.dependencyCheck.status, 'unverified'); assert.equal(job.dependencyCheck.phase, 'before'); assert.equal(await readFile(join(venv, 'marker.txt'), 'utf8'), 'original environment'); assert.ok(await exists(join(job.backup, 'marker.txt'))); assert.doesNotMatch(job.output, /\$ .*pip install/);
  await writeFile(join(f.root, 'custom_nodes', 'example-node', 'requirements.txt'), '-r ../../../outside.txt\n'); await writeFile(join(f.temp, 'outside.txt'), 'private');
  await assert.rejects(f.call('review', { kind: 'node-dependencies', name: 'example-node' }), /inside the selected package/);
});
