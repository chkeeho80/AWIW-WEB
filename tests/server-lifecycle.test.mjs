import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { lstat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createApp } from '../server.mjs';
import { createActivityService } from '../backend/activity.mjs';
import { createLibrary } from '../backend/library.mjs';
import { createCivitaiService } from '../backend/civitai.mjs';
import { createGalleryService } from '../backend/gallery.mjs';
import { createComfyService } from '../backend/comfy.mjs';
import { createPromptAiService } from '../backend/prompt-ai.mjs';
import { createHashEnrichment } from '../backend/hash-enrichment.mjs';
import { createComfyModelHub } from '../backend/comfy-model-hub.mjs';
import { request as httpRequest } from 'node:http';
import { once } from 'node:events';

async function directory(t) {
  const path = await mkdtemp(join(tmpdir(), 'awiw-server-lifecycle-'));
  t.after(async () => {
    assert.ok(resolve(path).startsWith(resolve(tmpdir()) + sep));
    await rm(path, { recursive: true, force: true });
  });
  return path;
}

function tracked(name, factory, events, { closeError, beforeClose } = {}) {
  return async options => {
    const service = await factory(options), close = service.close;
    service.close = async () => {
      events.push(name);
      beforeClose?.(service, options);
      await close.call(service);
      if (closeError) throw closeError;
    };
    if (name === 'activity') {
      const stop = service.stop;
      service.stop = () => { events.push('activityObserver'); stop.call(service); };
    }
    return service;
  };
}

const noExternalRequests = () => { throw new Error('This lifecycle test must remain offline.'); };

test('application startup supplies the product runtime directory independently of AI user data', async t => {
  const dataDir = await directory(t), appRoot = join(dataDir, 'product');
  let supplied;
  const app = await createApp({
    appRoot, dataDir, civitaiOptions: { fetchImpl: noExternalRequests },
    serviceFactories: { promptAi: options => { supplied = options; return createPromptAiService(options); } },
  });
  try {
    assert.equal(supplied.dataDir, dataDir);
    assert.equal(supplied.runtimeOptions.runtimeRoot, join(appRoot, 'runtimes', 'local-ai'));
    assert.equal((await app.promptAi.runtime.status()).ready, false);
  } finally { await app.close(); }
});

test('trusted startup proofs can explicitly isolate the AI runtime without touching the product directory', async t => {
  const dataDir = await directory(t), appRoot = join(dataDir, 'product'), runtimeRoot = join(dataDir, 'proof-runtimes', 'local-ai');
  const app = await createApp({
    appRoot, dataDir, civitaiOptions: { fetchImpl: noExternalRequests },
    promptAiOptions: { runtimeOptions: { runtimeRoot } },
  });
  try {
    assert.ok((await lstat(join(runtimeRoot, 'downloads'))).isDirectory());
    assert.equal(await lstat(join(appRoot, 'runtimes')).catch(() => null), null);
    assert.equal((await app.promptAi.runtime.status()).ready, false);
  } finally { await app.close(); }
});

test('partial application startup closes created consumers before stores and preserves the startup error', async t => {
  const dataDir = await directory(t), events = [], startupError = new Error('Model Hub initialization failed');
  const serviceFactories = {
    activity: tracked('activity', createActivityService, events),
    library: tracked('library', createLibrary, events),
    civitai: tracked('civitai', createCivitaiService, events),
    gallery: tracked('gallery', createGalleryService, events),
    comfy: tracked('comfy', createComfyService, events),
    modelHub: () => { throw startupError; },
  };
  await assert.rejects(createApp({ appRoot: dataDir,
    dataDir, serviceFactories, civitaiOptions: { fetchImpl: noExternalRequests },
    nativeFolderPicker: { close() { events.push('folderPicker'); } },
  }), error => error === startupError);
  assert.deepEqual(events, ['folderPicker', 'activityObserver', 'comfy', 'gallery', 'civitai', 'library', 'activity']);
  // A fresh startup on the same temporary data proves stores can be reopened.
  const app = await createApp({ appRoot: dataDir, dataDir, civitaiOptions: { fetchImpl: noExternalRequests } });
  await app.close();
});

test('startup and cleanup failures remain available without skipping later stores', async t => {
  const dataDir = await directory(t), events = [];
  const startupError = new Error('Gallery initialization failed'), cleanupError = new Error('Civitai cleanup failed');
  await assert.rejects(createApp({ appRoot: dataDir,
    dataDir, civitaiOptions: { fetchImpl: noExternalRequests },
    nativeFolderPicker: { close() { events.push('folderPicker'); } },
    serviceFactories: {
      activity: tracked('activity', createActivityService, events),
      library: tracked('library', createLibrary, events),
      civitai: tracked('civitai', createCivitaiService, events, { closeError: cleanupError }),
      gallery: () => { throw startupError; },
    },
  }), error => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.cause, startupError);
    assert.equal(error.errors[0], startupError);
    assert.equal(error.errors[1].cause, cleanupError);
    return true;
  });
  assert.deepEqual(events, ['folderPicker', 'activityObserver', 'civitai', 'library', 'activity']);
});

test('application shutdown attempts all services once, keeps dependencies open and aggregates failures', async t => {
  const dataDir = await directory(t), events = [], galleryError = new Error('Gallery close failed'), aiError = new Error('Prompt AI close failed');
  let gallery;
  const app = await createApp({ appRoot: dataDir,
    dataDir, civitaiOptions: { fetchImpl: noExternalRequests },
    serviceFactories: {
      activity: tracked('activity', createActivityService, events),
      library: tracked('library', createLibrary, events),
      civitai: tracked('civitai', createCivitaiService, events),
      gallery: async options => gallery = await tracked('gallery', createGalleryService, events, { closeError: galleryError })(options),
      comfy: tracked('comfy', createComfyService, events, { beforeClose(_, options) {
        assert.deepEqual(gallery.listSources(), []);
        assert.deepEqual(options.library.activitySources(), []);
      } }),
      hashEnrichment: tracked('hashEnrichment', createHashEnrichment, events),
      promptAi: tracked('promptAi', createPromptAiService, events, { closeError: aiError }),
    },
  });
  const closing = app.close();
  assert.equal(app.close(), closing);
  await assert.rejects(closing, error => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors.map(e => e.cause), [galleryError, aiError]);
    return true;
  });
  assert.deepEqual(events, ['activityObserver', 'hashEnrichment', 'comfy', 'gallery', 'civitai', 'promptAi', 'library', 'activity']);
  assert.equal(app.close(), closing);
});

test('HTTP shutdown cancels the pending native picker before draining requests', async t => {
  const dataDir = await directory(t);
  let opened, finishPick, pickerCloseCount = 0;
  const pickerOpened = new Promise(resolve => { opened = resolve; });
  const app = await createApp({ appRoot: dataDir,
    dataDir, civitaiOptions: { fetchImpl: noExternalRequests },
    nativeFolderPicker: {
      pick() { opened(); return new Promise(resolve => { finishPick = resolve; }); },
      close() { pickerCloseCount++; finishPick?.({ supported: true, cancelled: true }); },
    },
  });
  t.after(() => app.close());
  await listenForFetch(app.server);
  const url = 'http://127.0.0.1:' + app.server.address().port;
  const request = fetch(url + '/api/directories/pick', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: '{}',
  });
  await pickerOpened;
  const closing = app.close();
  const response = await request;
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { supported: true, cancelled: true });
  await closing;
  assert.equal(pickerCloseCount, 1);
  assert.equal(app.server.listening, false);
  await assert.rejects(fetch(url + '/api/health'));
});

test('shutdown cancels request producers before drain while retaining stores until a disconnected mutation commits', async t => {
  const dataDir = await directory(t), events = [];
  let entered, commit, stopped;
  const handlerEntered = new Promise(resolve => { entered = resolve; });
  const commitReady = new Promise(resolve => { commit = resolve; });
  const producerStopped = new Promise(resolve => { stopped = resolve; });
  const app = await createApp({ appRoot: dataDir,
    dataDir, civitaiOptions: { fetchImpl: noExternalRequests },
    httpShutdownOptions: { graceMs: 20, onDiagnostic() {} },
    serviceFactories: {
      gallery: async options => {
        const service = await tracked('gallery', createGalleryService, events)(options);
        const handle = service.handle, stop = service.stop;
        service.stop = () => { events.push('galleryStop'); stopped(); return stop.call(service); };
        service.handle = async request => {
          if (request.path !== '/api/gallery/test-commit') return handle.call(service, request);
          entered(); await commitReady;
          // Both real SQLite dependencies must still be accessible after a
          // client disconnect, through the accepted operation's finalizer.
          assert.deepEqual(options.library.listSources(), []);
          options.onActivity({ kind: 'prompt-saved', data: { id: 'shutdown-commit', name: 'saved' } });
          events.push('commit');
          return { data: { saved: true } };
        };
        return service;
      },
      library: tracked('library', createLibrary, events),
      activity: tracked('activity', createActivityService, events),
    },
  });
  t.after(() => app.close());
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const client = httpRequest({ host: '127.0.0.1', port: app.server.address().port,
    path: '/api/gallery/test-commit', method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' } });
  client.on('error', () => {}); client.end('{}');
  t.after(() => client.destroy());
  await handlerEntered;
  const disconnected = new Promise(resolve => client.once('close', resolve));
  let completed = false;
  const closing = app.close().then(() => { completed = true; });
  await producerStopped; await disconnected;
  assert.equal(completed, false);
  assert.ok(!events.includes('library'));
  commit(); await closing;
  assert.ok(events.indexOf('galleryStop') < events.indexOf('commit'));
  assert.ok(events.indexOf('commit') < events.indexOf('gallery'));
  assert.ok(events.indexOf('gallery') < events.indexOf('library'));
  assert.ok(events.indexOf('library') < events.indexOf('activity'));
  assert.equal(app.server.listening, false);
});

test('application shutdown reaches a blocked Model Hub request before closing its database', async t => {
  const dataDir = await directory(t), entered = Promise.withResolvers();
  let observed;
  const app = await createApp({ appRoot: dataDir,
    dataDir, civitaiOptions: { fetchImpl: noExternalRequests },
    httpShutdownOptions: { graceMs: 50, onDiagnostic() {} },
    modelHubOptions: { catalog: { bundles: [] }, resolvePaths: async ({ environment }) => ({ environment, folders: {}, fingerprint: 'offline-fixture' }) },
    serviceFactories: {
      modelHub: options => createComfyModelHub({ ...options, getLocalModels: async ({ signal }) => {
        observed = signal; entered.resolve();
        await once(signal, 'abort'); signal.throwIfAborted();
      } }),
    },
  });
  t.after(() => app.close());
  const { item } = await app.comfy.environments.save({ name: 'Offline fixture', url: 'http://127.0.0.1:8188/' });
  await listenForFetch(app.server);
  const request = fetch(`http://127.0.0.1:${app.server.address().port}/api/comfy/model-hub/catalog?environmentId=${item.id}`);
  await entered.promise;
  const closing = app.close(), response = await request;
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: { message: 'The local server is shutting down.' } });
  await closing;
  assert.equal(observed.aborted, true);
  assert.equal(app.server.listening, false);
});
