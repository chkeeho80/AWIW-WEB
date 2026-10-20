import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { createComfyService } from '../backend/comfy.mjs';
import { createComfyTerminal } from '../backend/comfy-terminal.mjs';

const sleep = ms => new Promise(resolveWait => setTimeout(resolveWait, ms));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const quote = value => process.platform === 'win32' ? `"${value}"` : `'${value.replaceAll("'", "'\\''")}'`;
async function fixture(t, { serviceFactories = {} } = {}) {
  const base = await mkdtemp(join(tmpdir(), 'awiw-comfy-ownership-')), root = join(base, 'ComfyUI');
  await mkdir(join(root, 'custom_nodes', 'fixture-node'), { recursive: true }); await mkdir(join(root, 'comfy'));
  await writeFile(join(root, 'main.py'), `
    const {createServer}=require('node:http');
    const port=Number(process.argv[process.argv.indexOf('--port')+1]);
    createServer((req,res)=>{
      res.setHeader('Content-Type','application/json');
      if(req.url==='/system_stats')return res.end(JSON.stringify({system:{comfyui_version:'ownership-fixture'},devices:[]}));
      if(req.url==='/queue')return res.end(JSON.stringify({queue_running:[],queue_pending:[]}));
      res.statusCode=404;res.end('{}');
    }).listen(port,'127.0.0.1',()=>console.log('AWIW_OWNERSHIP_RUNTIME_FIXTURE'));
  `);
  await writeFile(join(root, 'comfy/cli_args.py'), 'parser.add_argument("--listen")\nparser.add_argument("--port")');
  await writeFile(join(root, 'custom_nodes/fixture-node/__init__.py'), '# synthetic package, never imported');
  // Keep this released environment address separate from the other fixtures'
  // high listener range and Windows' standard outbound dynamic port range.
  // This is internal test isolation; the product's real port guards stay intact.
  const listener = createServer(); await listenForFetch(listener, { portRange: [20000, 40000] });
  const port = listener.address().port; await new Promise(done => listener.close(done));
  const service = await createComfyService({ dataDir: join(base, 'data'), serviceFactories });
  const url = `http://127.0.0.1:${port}/`;
  const request = async (path, body, method = body ? 'POST' : 'GET') => {
    try { return (await service.handle({ path: '/api/comfy' + path, body, method })).data; }
    catch (error) { error.message += ` [synthetic ownership endpoint: ${url}]`; throw error; }
  };
  const environment = await request('/environments', { name: 'Ownership fixture', root, python: process.execPath, url });
  const call = (suffix, body, method) => request(`/environments/${environment.id}${suffix ? '/' + suffix : ''}`, body, method);
  const until = async (suffix, predicate) => { let value; for (let attempt = 0; attempt < 250; attempt++) { value = await call(suffix); if (predicate(value)) return value; await sleep(20); } throw new Error(`Fixture ${suffix} did not finish at ${url}: ${JSON.stringify(value)}`); };
  const command = async (name, code) => { const file = join(root, name + '.cjs'); await writeFile(file, code); return `${quote(process.execPath)} ${quote(file)}`; };
  t.after(async () => { await service.close(); assert.ok(resolve(base).startsWith(resolve(tmpdir()) + sep)); await rm(base, { recursive: true, force: true }); });
  return { base, root, port, service, request, environment, call, until, command };
}
const conflict = error => error.statusCode === 409;

test('live persistent console prevents connection editing and deletion; ending it permits both without touching installation files', async t => {
  const f = await fixture(t), consoleState = await f.call('terminal', { action: 'create' }), id = consoleState.session.id;
  assert.equal(consoleState.session.status, 'ready');
  await assert.rejects(f.request('/environments', { ...f.environment, name: 'Not yet' }), conflict);
  await assert.rejects(f.request('/setup/register', { ...f.environment, port: f.port, name: 'Not yet' }), conflict);
  await assert.rejects(f.call('', {}, 'DELETE'), conflict);
  assert.equal((await f.request('/environments')).items[0].name, 'Ownership fixture');
  await f.call('terminal', { action: 'end', sessionId: id });
  const edited = await f.request('/setup/register', { ...f.environment, port: f.port, name: 'After console ended' });
  assert.equal(edited.name, 'After console ended');
  assert.deepEqual(await f.call('', {}, 'DELETE'), { removed: true });
  assert.equal((await f.request('/environments')).items.length, 0);
  assert.match(await readFile(join(f.root, 'custom_nodes/fixture-node/__init__.py'), 'utf8'), /synthetic package/);
});

test('running terminal commands block Launcher startup and both review/apply of installation changes', async t => {
  const f = await fixture(t);
  const plan = await f.call('review', { kind: 'node-disable', name: 'fixture-node' });
  const id = (await f.call('terminal', { action: 'create' })).session.id;
  const releaseFile = join(f.root, 'terminal-release');
  const command = await f.command('terminal-wait', `const fs=require('node:fs');console.log("TERMINAL_BUSY");const waiting=setInterval(()=>{if(fs.existsSync(${JSON.stringify(releaseFile)}))clearInterval(waiting);},20);`);
  try {
    await f.call('terminal', { action: 'command', sessionId: id, command });
    await f.until('terminal', result => result.session.output.includes('TERMINAL_BUSY'));
    await assert.rejects(f.call('runtime/start', {}), conflict);
    await assert.rejects(f.call('review', { kind: 'node-disable', name: 'fixture-node' }), conflict);
    await assert.rejects(f.call('apply', { planId: plan.id }), conflict);
    assert.equal((await stat(join(f.root, 'custom_nodes/fixture-node'))).isDirectory(), true);
  } finally { await writeFile(releaseFile, 'release'); }
  await f.until('terminal', result => result.session.status === 'ready');
  const job = await f.call('apply', { planId: plan.id });
  await f.until('jobs', result => result.jobs.some(item => item.id === job.id && item.status === 'complete'));
  assert.equal((await stat(join(f.root, 'custom_nodes/fixture-node.disabled'))).isDirectory(), true);
});

test('owned Launcher runtime blocks installation edits and registration changes while allowing an independent diagnostic console', async t => {
  const f = await fixture(t); await f.call('runtime/start', {});
  const running = await f.until('runtime', result => result.runtime.owned && result.runtime.state === 'running'
    && result.runtime.readyAt && result.logs.entries.some(entry => entry.text.includes('AWIW_OWNERSHIP_RUNTIME_FIXTURE')));
  const management = await f.call('management');
  assert.equal(management.runtime.owned, true, 'Updates must see the same owned process as Launcher');
  assert.equal(management.operation.runtime.pid, running.runtime.pid);
  assert.equal(management.operation.blocker.code, 'runtime_running');
  assert.equal(management.operation.canReview, true, 'Running Comfy only prevents applying updates');
  assert.equal(management.operation.canApply, false);
  await assert.rejects(f.call('review', { kind: 'node-disable', name: 'fixture-node' }), conflict);
  await assert.rejects(f.request('/environments', { ...f.environment, name: 'Not yet' }), conflict);
  await assert.rejects(f.call('', {}, 'DELETE'), conflict);
  const id = (await f.call('terminal', { action: 'create' })).session.id;
  await f.call('terminal', { action: 'command', sessionId: id, command: 'echo RUNTIME_DIAGNOSTIC_ALLOWED' });
  const consoleState = await f.until('terminal', result => result.session.status === 'ready');
  assert.match(consoleState.session.output, /RUNTIME_DIAGNOSTIC_ALLOWED/);
  await f.call('runtime/stop', {});
  const stopped = await f.call('jobs');
  assert.equal(stopped.operation.runtime.owned, false);
  assert.equal(stopped.operation.canApply, true, 'An idle diagnostic shell does not block an update');
  await assert.rejects(f.call('', {}, 'DELETE'), conflict, 'the idle shell still owns its connection');
  await f.call('terminal', { action: 'end', sessionId: id });
  assert.deepEqual(await f.call('', {}, 'DELETE'), { removed: true });
});

test('legacy management work blocks new terminal commands, new sessions, Launcher startup, and connection mutation', async t => {
  const f = await fixture(t), id = (await f.call('terminal', { action: 'create' })).session.id;
  const legacy = await f.call('console', { action: 'create' });
  const releaseFile = join(f.root, 'management-release');
  const command = await f.command('management-wait', `const fs=require('node:fs');console.log("MANAGEMENT_BUSY");const waiting=setInterval(()=>{if(fs.existsSync(${JSON.stringify(releaseFile)}))clearInterval(waiting);},20);`);
  await f.call('console', { action: 'run', sessionId: legacy.id, command });
  try {
    await f.until('jobs', result => result.jobs.some(item => item.status === 'running' && item.kind === 'console'));
    await assert.rejects(f.call('terminal', { action: 'command', sessionId: id, command: 'echo not-yet' }), conflict);
    await assert.rejects(f.call('runtime/start', {}), conflict);
    await assert.rejects(f.request('/environments', { ...f.environment, name: 'Not yet' }), conflict);
    await assert.rejects(f.call('', {}, 'DELETE'), conflict);
    await f.call('terminal', { action: 'end', sessionId: id });
    await assert.rejects(f.call('terminal', { action: 'create' }), conflict);
  } finally {
    // Keep the operation alive through every assertion, even on a loaded runner.
    // Always release the fixture so an assertion failure cannot leave a child.
    await writeFile(releaseFile, 'release');
  }
  await f.until('jobs', result => result.jobs.every(item => !['running', 'queued'].includes(item.status)));
  assert.equal((await f.call('terminal', { action: 'create' })).session.status, 'ready');
});

test('simultaneous installation apply and terminal execution cannot both acquire the same environment', async t => {
  const f = await fixture(t), plan = await f.call('review', { kind: 'node-disable', name: 'fixture-node' });
  const id = (await f.call('terminal', { action: 'create' })).session.id;
  const command = await f.command('overlap-wait', 'console.log("OVERLAP_FIXTURE");setTimeout(()=>{},400);');
  const results = await Promise.allSettled([f.call('apply', { planId: plan.id }), f.call('terminal', { action: 'command', sessionId: id, command })]);
  await f.until('terminal', result => result.session.status === 'ready');
  await f.until('jobs', result => result.jobs.every(item => !['running', 'queued'].includes(item.status)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1, 'installation mutation and arbitrary terminal command must not overlap');
  assert.equal(results.find(result => result.status === 'rejected').reason.statusCode, 409);
});

test('pending asynchronous console admission blocks installation apply before shell creation or command input', async t => {
  let gate;
  const f = await fixture(t, { serviceFactories: {
    terminal: options => createComfyTerminal({ ...options, isEnvironmentBusy: async id => {
      const pending = gate;
      if (pending) { pending.entered.resolve(); await pending.release.promise; }
      return options.isEnvironmentBusy(id);
    } }),
  } });
  const plan = await f.call('review', { kind: 'node-disable', name: 'fixture-node' });
  let id;
  for (const action of ['create', 'command']) {
    gate = { entered: deferred(), release: deferred() };
    const pending = f.call('terminal', action === 'create' ? { action } : { action, sessionId: id, command: 'echo RESERVED_CONSOLE_ADMISSION' });
    try {
      await gate.entered.promise;
      await assert.rejects(f.call('apply', { planId: plan.id }), conflict, `${action} admission must reserve the environment before awaiting its busy check`);
      assert.equal((await stat(join(f.root, 'custom_nodes/fixture-node'))).isDirectory(), true);
      assert.deepEqual((await f.call('jobs')).jobs, [], 'rejected installation admission must not create a job');
    } finally { gate.release.resolve(); gate = undefined; }
    const result = await pending; id = result.session.id;
    await f.until('terminal', value => value.session.status === 'ready');
  }
  await f.call('terminal', { action: 'end', sessionId: id });
});
