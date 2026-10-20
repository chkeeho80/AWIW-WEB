import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

async function fixture(t, env = {}, restore = [{ environmentId: 'owned-comfy', presetId: 'saved-preset' }]) {
  const scope = join(dirname(fileURLToPath(import.meta.url)), '..', '.development', 'test-data');
  await mkdir(scope, { recursive: true }); const prefix = join(scope, 'awiw-worker-bootstrap-'), root = await mkdtemp(prefix);
  const path = join(root, 'events.jsonl'), phases = [], waiters = []; let stderr = '', result;
  const worker = fork(fileURLToPath(new URL('../scripts/app-server-worker.mjs', import.meta.url)), [], {
    execArgv: ['--import', new URL('./helpers/app-server-worker-preload.mjs', import.meta.url).href],
    env: { ...process.env, AWIW_APP_INSTANCE_ID: 'fixture-worker', AWIW_APP_SUPERVISOR_ID: 'fixture-supervisor',
      AWIW_DATA_DIR: join(root, 'data'), AWIW_WORKER_BOOTSTRAP_EVENTS: path, AWIW_PREPARE_BUILTIN: '1', PORT: '4173', ...env },
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  worker.stdout.resume(); worker.stderr.on('data', data => { stderr += data; });
  worker.on('message', message => {
    phases.push(message);
    for (const waiter of waiters) if (waiter.match(message)) waiter.resolve(message);
  });
  const exited = new Promise((resolve, reject) => {
    worker.once('error', reject); worker.once('exit', (code, signal) => {
      result = { code, signal }; resolve(result);
      for (const waiter of waiters) waiter.reject(new Error('Worker exited before the expected event: ' + stderr));
    });
  });
  const waitFor = async match => {
    const found = phases.find(match); if (found) return found;
    if (result) throw new Error('Worker already exited: ' + stderr);
    let timer;
    try { return await new Promise((resolve, reject) => {
      const waiter = { match, resolve: value => { clearTimeout(timer); resolve(value); }, reject };
      waiters.push(waiter); timer = setTimeout(() => reject(new Error('Worker event timed out: ' + stderr)), 10000);
    }); } finally { clearTimeout(timer); }
  };
  async function stop() {
    if (!result && worker.connected) worker.send({ type: 'awiw:shutdown', action: 'stop', instanceId: 'fixture-worker' });
    return exited;
  }
  t.after(async () => {
    await stop();
    const offset = relative(scope, root); assert.ok(!isAbsolute(offset) && !offset.startsWith('..') && root.startsWith(prefix));
    await rm(root, { recursive: true, force: true });
  });
  worker.send({ type: 'awiw:bootstrap', instanceId: 'fixture-worker', restore });
  return { waitFor, stop, get stderr() { return stderr; }, read: async () => (await readFile(path, 'utf8')).trim().split('\n').map(line => JSON.parse(line)) };
}

test('normal managed IPC worker prepares the first builtin after readiness and owned runtime restoration', async t => {
  const f = await fixture(t);
  await f.waitFor(message => message.type === 'fixture:event' && message.phase === 'registry-refreshed');
  assert.deepEqual((await f.read()).map(row => row.phase), ['app-created', 'ready', 'openai-restored', 'remote-ai-restored', 'restored-runtime', 'prepare-default', 'registry-refreshed']);
  assert.equal((await f.stop()).code, 0);
});

test('managed worker explicit builtin opt-out restores only owned sessions without preparation or dependency access', async t => {
  const f = await fixture(t, { AWIW_PREPARE_BUILTIN: '0' });
  await f.waitFor(message => message.type === 'fixture:event' && message.phase === 'restored-runtime');
  assert.equal((await f.stop()).code, 0);
  assert.deepEqual((await f.read()).map(row => row.phase), ['app-created', 'ready', 'openai-restored', 'remote-ai-restored', 'restored-runtime', 'app-closed']);
});

test('managed worker restores the private actual launch config before builtin preparation without changing the saved preset', async t => {
  const config = { memory: 'automatic', manager: 'enabled', attention: 'sage', previewMethod: 'auto', disableSmartMemory: false,
    outputDirectory: 'C:\\AWIW\\output', modelsDirectory: '', extraModelPathsConfigs: ['C:\\AWIW\\models.yaml'], advancedArguments: '--vram-headroom 2' };
  const f = await fixture(t, {}, [{ environmentId: 'owned-comfy', presetId: 'saved-preset', config, command: ['not-a-launch-option'], logs: ['private-log'] }]);
  await f.waitFor(message => message.type === 'fixture:event' && message.phase === 'registry-refreshed');
  const rows = await f.read(), restored = rows.find(row => row.phase === 'restored-runtime');
  assert.deepEqual(restored, { phase: 'restored-runtime', environmentId: 'owned-comfy', presetId: 'saved-preset', config });
  assert.ok(rows.findIndex(row => row.phase === 'restored-runtime') < rows.findIndex(row => row.phase === 'prepare-default'));
  assert.equal((await f.stop()).code, 0);
});

test('builtin preparation failure is reported while the ready worker remains usable and closes cleanly', async t => {
  const f = await fixture(t, { AWIW_WORKER_BOOTSTRAP_FAIL: '1' });
  await f.waitFor(message => message.type === 'fixture:event' && message.phase === 'prepare-default');
  assert.equal((await f.stop()).code, 0);
  assert.match(f.stderr, /Built-in runtime preparation: fixture-preparation-failure/);
  assert.ok(!(await f.read()).some(row => row.phase === 'registry-refreshed'));
});

test('a saved ChatGPT restore failure cannot prevent remote connection restore or normal ready worker use', async t => {
  const f = await fixture(t, { AWIW_WORKER_BOOTSTRAP_OPENAI_FAIL: '1' });
  await f.waitFor(message => message.type === 'fixture:event' && message.phase === 'registry-refreshed');
  const phases = (await f.read()).map(row => row.phase);
  assert.ok(phases.indexOf('ready') < phases.indexOf('openai-restored'));
  assert.ok(phases.indexOf('openai-restored') < phases.indexOf('remote-ai-restored'));
  assert.match(f.stderr, /Saved ChatGPT connection could not be restored/);
  assert.doesNotMatch(f.stderr, /private-fixture-openai-failure/);
  assert.equal((await f.stop()).code, 0);
});
