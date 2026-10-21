import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';

const names = ['management', 'runtime', 'terminal', 'nodePack', 'image', 'imageEdits', 'music', 'radio',
  'videoSources', 'videoStorage', 'video', 'videoPrompt', 'videoOutputCache', 'videoProjectMedia', 'videoDelivery', 'videoProjects'];

async function fixture(t, { failFactory, failClose = [], onClose = {}, stored } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-comfy-lifecycle-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  if (stored !== undefined) {
    await mkdir(join(dataDir, 'comfy'));
    await writeFile(join(dataDir, 'comfy', 'state.json'), typeof stored === 'string' ? stored : JSON.stringify(stored));
  }
  const events = [], options = {}, services = {}, serviceFactories = {};
  for (const name of names) serviceFactories[name] = value => {
    options[name] = value; events.push(`start:${name}`);
    if (name === failFactory) throw new Error(`start failed:${name}`);
    let closing;
    const service = { handle: async () => null, jobs: () => [], activityRuns: () => [],
      close() {
        if (closing) return closing;
        closing = Promise.resolve().then(async () => {
          events.push(`close:${name}`); await onClose[name]?.(services);
          if (name === 'video') await options[name].sources.close();
          if (failClose.includes(name)) throw new Error(`close failed:${name}`);
        });
        return closing;
      },
    };
    if (name === 'videoProjectMedia') for (const method of ['probe', 'frame', 'assemblyKey', 'export', 'get', 'saveFilm'])
      service[method] = async () => { throw new Error(`Lifecycle fixture does not implement media.${method}.`); };
    services[name] = service; return service;
  };
  const resourceMonitor = { snapshot: async () => ({}), close: async () => { events.push('close:resources'); } };
  return { dataDir, events, options, services, open: () => createComfyService({ dataDir, resourceMonitor, serviceFactories }) };
}

test('partial Comfy initialization closes every successfully returned service and preserves both failures', async t => {
  const f = await fixture(t, { failFactory: 'imageEdits', failClose: ['terminal'] });
  await assert.rejects(f.open(), error => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.cause.message, 'start failed:imageEdits');
    assert.ok(error.errors.some(item => item.cause?.message === 'close failed:terminal'));
    return true;
  });
  for (const name of ['management', 'runtime', 'terminal', 'nodePack', 'music', 'radio', 'resources']) {
    assert.equal(f.events.filter(event => event === `close:${name}`).length, 1, name);
  }
  assert.ok(!f.events.includes('close:imageEdits'), 'A factory which never returned is not registered.');
});

test('a malformed saved state closes resources without replacing the original file', async t => {
  const f = await fixture(t, { stored: '{invalid state' });
  await assert.rejects(f.open(), SyntaxError);
  assert.deepEqual(f.events, ['close:resources']);
  assert.equal(await readFile(join(f.dataDir, 'comfy', 'state.json'), 'utf8'), '{invalid state');
});

test('shutdown starts both consumers before cache cleanup, drains producers and flushes settings despite cleanup errors', async t => {
  let cacheClosed;
  const cacheDone = new Promise(done => { cacheClosed = done; });
  const f = await fixture(t, { failClose: ['nodePack'], onClose: {
    videoProjects: () => cacheDone, videoDelivery: () => cacheDone,
    videoOutputCache: () => cacheClosed(),
    videoProjectMedia: async services => { await assert.rejects(services.video.directorFilmMedia.probeCandidate('env', { source: { kind: 'asset', assetId: 'unavailable' } }),
      error => error.statusCode === 503 && /closing/.test(error.message)); },
  } });
  const service = await f.open();
  await service.handle({ method: 'POST', path: '/api/comfy/workflows', body: {
    name: 'Keep this draft', workflow: { '1': { class_type: 'TestNode', inputs: { text: 'Preserved' } } },
  } });
  const first = service.close(), second = service.close();
  assert.equal(first, second, 'Every caller waits for the same shutdown.');
  await assert.rejects(first, error => error instanceof AggregateError && error.errors.some(item => item.cause?.message === 'close failed:nodePack'));
  const index = name => f.events.indexOf(`close:${name}`);
  assert.ok(index('videoProjects') < index('videoOutputCache'));
  assert.ok(index('videoDelivery') < index('videoOutputCache'));
  assert.ok(index('videoOutputCache') < index('videoProjectMedia'));
  assert.ok(index('videoProjectMedia') < index('video'));
  assert.ok(index('video') < index('videoSources'));
  assert.ok(index('videoPrompt') < index('video'));
  for (const name of names.filter(name => name !== 'image')) assert.equal(f.events.filter(event => event === `close:${name}`).length, 1, name);
  const stored = JSON.parse(await readFile(join(f.dataDir, 'comfy', 'state.json'), 'utf8'));
  assert.equal(stored.workflows[0].name, 'Keep this draft');
  assert.equal(stored.workflows[0].prompt['1'].inputs.text, 'Preserved');
  await assert.rejects(service.handle({ method: 'GET', path: '/api/comfy/environments' }), error => error.statusCode === 503);
});

test('shutdown aborts HTTP requests and ignores late websocket execution events before the final state flush', async t => {
  const environment = { id: 'environment', name: 'Fixture', url: 'http://127.0.0.1:8188/', clientId: 'fixture-client' };
  const f = await fixture(t, { stored: { environments: [environment], workflows: [], jobs: [
    { id: 'job', promptId: 'job', environmentId: 'environment', kind: 'execution', status: 'queued' },
  ] } });
  let socket, requests = 0, requestReady;
  const ready = new Promise(done => { requestReady = done; });
  t.mock.method(globalThis, 'fetch', async (_, { signal }) => {
    if (++requests === 1) return Response.json({ system: {}, devices: [] });
    return new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')), { once: true });
      requestReady();
    });
  });
  const originalWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = class {
    constructor() { socket = this; this.readyState = 1; this.listeners = new Map(); }
    addEventListener(kind, listener) { this.listeners.set(kind, listener); }
    emit() { this.listeners.get('message')?.({ data: JSON.stringify({ type: 'execution_success', data: { prompt_id: 'job' } }) }); }
    close() { this.readyState = 3; this.emit(); }
  };
  t.after(() => { globalThis.WebSocket = originalWebSocket; });
  const service = await f.open(); t.after(() => service.close());
  await f.options.image.check(environment);
  await service.handle({ method: 'POST', path: '/api/comfy/workflows', body: {
    name: 'Flush marker', workflow: { '1': { class_type: 'TestNode', inputs: {} } },
  } });
  const pending = f.options.image.request(environment, 'history');
  const rejected = assert.rejects(pending, error => error.statusCode === 502);
  await ready; await service.close(); await rejected;
  socket.emit();
  await assert.rejects(f.options.image.request(environment, 'history'), error => error.statusCode === 503);
  const saved = JSON.parse(await readFile(join(f.dataDir, 'comfy', 'state.json'), 'utf8'));
  assert.equal(saved.jobs[0].status, 'queued');
  assert.equal(service.activityJobs()[0].status, 'queued');
  assert.equal(socket.readyState, 3);
});

test('node-pack final guards ignore their own reservation while still observing every external owner', async t => {
  const f = await fixture(t);
  const service = await f.open(); t.after(() => service.close());
  let runtimeActive = false, consoleActive = false, managementActive = false, managementJobs = [], videoBusy = false;
  f.services.runtime.isActive = () => runtimeActive;
  f.services.terminal.isActive = () => consoleActive;
  f.services.management.hasActiveAction = () => managementActive;
  f.services.management.jobs = () => managementJobs;
  f.services.videoProjects.busy = () => videoBusy;
  f.services.nodePack.busy = () => true;
  const busy = f.options.nodePack.isBusy;
  assert.equal(busy('one'), false, 'The node-pack reservation does not reject its own final guard.');
  runtimeActive = true; assert.equal(busy('one'), true); runtimeActive = false;
  consoleActive = true; assert.equal(busy('one'), true); consoleActive = false;
  managementActive = true; assert.equal(busy('one'), true); managementActive = false;
  managementJobs = [{ environmentId: 'other', status: 'running' }]; assert.equal(busy('one'), false);
  managementJobs = [{ environmentId: 'one', status: 'queued' }]; assert.equal(busy('one'), true);
  managementJobs = [{ environmentId: 'one', status: 'complete' }]; assert.equal(busy('one'), false);
  videoBusy = true; assert.equal(busy('one'), true);
});

test('removed video narration API is unavailable without starting a narration owner', async t => {
  const f = await fixture(t);
  const service = await f.open(); t.after(() => service.close());
  assert.equal(Object.hasOwn(service, 'voiceVideos'), false);
  for (const [method, path] of [
    ['POST', '/api/comfy/environments/environment/video/narrations/probe'],
    ['POST', '/api/comfy/environments/environment/video/narrations'],
    ['GET', '/api/comfy/environments/environment/video/narrations'],
    ['GET', '/api/comfy/environments/environment/video/narrations/run-one'],
    ['POST', '/api/comfy/environments/environment/video/narrations/run-one/cancel'],
    ['POST', '/api/comfy/environments/environment/video/narrations/run-one/save'],
  ]) await assert.rejects(service.handle({ method, path, body: {} }), { statusCode: 404 });
});
