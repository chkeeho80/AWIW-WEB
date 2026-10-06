import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {createCivitaiSourceSync} from '../backend/civitai-source-sync.mjs';
import {createSourceSyncHttpHandler} from '../backend/civitai-source-sync-http.mjs';
import {createCivitaiService} from '../backend/civitai.mjs';
import {createLibrary} from '../backend/library.mjs';
import {createCivitaiCatalogHttpHandler} from '../backend/civitai-catalog-http.mjs';
import {mkdir} from 'node:fs/promises';

const deferred = () => {let resolve; const promise = new Promise(done => {resolve = done;}); return {promise, resolve};};
async function until(read, predicate) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const value = read();
    if (predicate(value)) return value;
    await pause(2);
  }
  assert.fail('The isolated source operation did not reach the expected state.');
}

async function fixture(t, {sourceCount = 2, modelCount = 2} = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'awiw-source-summary-'));
  const consent = new DatabaseSync(path.join(directory, 'consent.sqlite3'));
  const db = new DatabaseSync(path.join(directory, 'sync.sqlite3'));
  consent.exec('CREATE TABLE folders(id TEXT PRIMARY KEY,name TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT \'ready\',paused INTEGER NOT NULL DEFAULT 0)');
  for (let index = 0; index < sourceCount; index++) consent.prepare('INSERT INTO folders(id,name) VALUES(?,?)').run('source_' + index, 'Folder ' + index);
  const models = new Map(), listeners = new Set(), state = {calls: [], changes: [], scans: [], setHook: null,
    provider: async () => ({status: 'matched', cached: false})};
  for (let index = 0; index < modelCount; index++) {
    const id = 'model_' + index;
    models.set(id, {id, sourceId: 'source_0', file: 'private-original-' + index + '.ckpt', fileRevision: 'revision_' + index,
      availability: 'available', path: 'C:\\private-installation\\' + id});
  }
  const emit = (type, sourceId) => {for (const listener of listeners) listener({type, sourceId});};
  const library = {
    listSources: () => consent.prepare('SELECT * FROM folders ORDER BY id').all().map(row => ({id: row.id, name: row.name,
      path: 'C:\\private-installation\\' + row.id, status: row.status, userPaused: Boolean(row.paused),
      civitaiAutoSync: Boolean(row.enabled), modelCount: [...models.values()].filter(item => item.sourceId === row.id).length,
      lastScanAt: null, error: 'private path C:\\installation\\secret', watchError: ''})),
    getModel: id => models.get(id) || null,
    listModels: ({sourceId, offset = 0, limit = 500}) => {
      const selected = [...models.values()].filter(item => item.sourceId === sourceId);
      return {items: structuredClone(selected.slice(offset, offset + limit)), total: selected.length};
    },
    subscribe: listener => {listeners.add(listener); return () => listeners.delete(listener);},
    isSourceBusy: () => false,
    async setSourceAutoSync(id, enabled) {
      state.changes.push({id, enabled});
      if (state.setHook) await state.setHook(id, enabled);
      consent.prepare('UPDATE folders SET enabled=? WHERE id=?').run(enabled ? 1 : 0, id);
      emit('auto-sync-changed', id);
    },
    async scanSource(id) {state.scans.push(id); consent.prepare('UPDATE folders SET status=\'ready\' WHERE id=?').run(id); emit('scan-finished', id);},
  };
  let owner, handle;
  async function open() {
    owner = createCivitaiSourceSync({db, library, retryBaseMs: 30000,
      syncOne: async (...args) => {state.calls.push(args[0]); return state.provider(...args);}});
    handle = createSourceSyncHttpHandler(owner.operations);
    await owner.waitForIdle();
  }
  await open();
  const server = http.createServer(async (request, response) => {
    const controller = new AbortController();
    response.once('close', () => {if (!response.writableEnded) controller.abort();});
    try {
      let raw = '';
      for await (const chunk of request) raw += chunk;
      const url = new URL(request.url, 'http://127.0.0.1');
      const result = await handle({method: request.method, path: url.pathname, query: url.searchParams,
        body: raw ? JSON.parse(raw) : {}, signal: controller.signal});
      if (response.destroyed) return;
      response.writeHead(result?.status || 200, {'Content-Type': 'application/json', Connection: 'close'});
      response.end(JSON.stringify(result?.data));
    } catch (error) {
      if (response.destroyed) return;
      response.writeHead(error.statusCode || 500, {'Content-Type': 'application/json', Connection: 'close'});
      response.end(JSON.stringify({error: {message: error.message}}));
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const send = (suffix = '', {body, query = 'view=summary', method = body === undefined ? 'GET' : 'POST'} = {}) => new Promise((resolve, reject) => {
    const bytes = body === undefined ? undefined : JSON.stringify(body);
    const request = http.request({host: '127.0.0.1', port: server.address().port,
      path: '/api/civitai/source-sync' + suffix + (query ? '?' + query : ''), method,
      headers: {'Content-Type': 'application/json', ...(bytes === undefined ? {} : {'Content-Length': Buffer.byteLength(bytes)})}}, response => {
      let raw = ''; response.setEncoding('utf8'); response.on('data', chunk => {raw += chunk;});
      response.on('end', () => resolve({status: response.statusCode, body: raw ? JSON.parse(raw) : null, bytes: Buffer.byteLength(raw)}));
    });
    request.on('error', reject); request.end(bytes);
  });
  const snapshot = () => ({consent: consent.prepare('SELECT * FROM folders ORDER BY id').all().map(row => ({...row})),
    queue: db.prepare('SELECT * FROM source_sync_items ORDER BY asset_id').all().map(row => ({...row})),
    state: db.prepare('SELECT * FROM source_sync_state ORDER BY source_id').all().map(row => ({...row})),
    control: {...db.prepare('SELECT * FROM source_sync_control').get()}});
  t.after(async () => {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    await owner.close(); db.close(); consent.close();
    const relative = path.relative(path.resolve(tmpdir()), path.resolve(directory));
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative) && path.basename(directory).startsWith('awiw-source-summary-'));
    await rm(directory, {recursive: true, force: true});
  });
  return {state, library, models, consent, db, server, send, snapshot, owner: () => owner,
    direct: input => handle(input), reopen: async () => {await owner.close(); await open();}};
}

test('summary source reads page and filter local metadata without queue, scan or provider mutations', async t => {
  const f = await fixture(t, {sourceCount: 4}), before = f.snapshot();
  const first = await f.send('', {query: 'view=summary&offset=0&limit=2'});
  assert.equal(first.status, 200); assert.equal(first.body.total, 4); assert.equal(first.body.nextOffset, 2); assert.equal(first.body.hasMore, true);
  const next = await f.send('', {query: 'view=summary&offset=2&limit=2'});
  assert.deepEqual([...first.body.items, ...next.body.items].map(item => item.sourceId), ['source_0', 'source_1', 'source_2', 'source_3']);
  assert.equal(next.body.nextOffset, null); assert.equal(next.body.hasMore, false);
  const chosen = await f.send('', {query: 'view=summary&sourceId=source_1'});
  assert.equal(chosen.body.sourceId, 'source_1'); assert.equal(chosen.body.total, 1); assert.equal(chosen.body.items[0].enabled, false);
  assert.equal(chosen.body.items[0].modelCount, 0); assert.equal(chosen.body.items[0].hasError, true);
  assert.equal((await f.send('', {query: 'view=summary&offset=100000'})).body.items.length, 0);
  assert.equal((await f.send('', {query: 'view=summary&sourceId=missing'})).status, 404);
  assert.deepEqual(f.snapshot(), before); assert.deepEqual(f.state.calls, []); assert.deepEqual(f.state.scans, []);
  assert.ok(!JSON.stringify(first.body).includes('private')); assert.ok(!JSON.stringify(first.body).includes('ckpt'));
});

test('all summary inputs reject malformed fields before any consent change or scan', async t => {
  const f = await fixture(t), before = f.snapshot();
  for (const query of ['view=summary&view=summary', 'view=raw', 'view=summary&offset=01', 'view=summary&offset=100001',
    'view=summary&limit=0', 'view=summary&limit=101', 'view=summary&limit=2%0A', 'view=summary&sourceId=source_0%0A',
    'view=summary&sourceId=', 'view=summary&sourceId=%E2%80%8B', 'view=summary&sourceId=/folder', 'view=summary&q=folder']) {
    assert.equal((await f.send('', {query})).status, 400, query);
  }
  for (const body of [{}, {sourceIds: [], action: 'enable'}, {sourceIds: ['source_0', 'source_0'], action: 'enable'},
    {sourceIds: ['source_0', 'missing'], action: 'enable'}, {sourceIds: ['source_0\n'], action: 'enable'},
    {sourceIds: [1], action: 'enable'}, {sourceIds: Array.from({length: 101}, (_, index) => 'source_' + index), action: 'enable'},
    {sourceIds: ['source_0'], action: 'pause'}, {sourceIds: ['source_0'], enabled: true},
    {sourceIds: ['source_0'], action: 'enable', path: 'C:\\private'}, {sourceIds: ['source_0'], action: 'disable\n'}]) {
    assert.equal((await f.send('', {body})).status, 400);
  }
  assert.equal((await f.send('', {body: {sourceIds: ['source_0'], action: 'enable'}, query: 'view=summary&offset=0'})).status, 400);
  assert.equal((await f.send('', {body: {extra: true}, method: 'GET'})).status, 400);
  assert.equal((await f.send('/source_0', {body: {action: 'enable'}})).status, 405);
  assert.equal((await f.send('/failures', {body: {sourceIds: ['source_0'], action: 'enable'}})).status, 405);
  assert.deepEqual(f.snapshot(), before); assert.deepEqual(f.state.changes, []); assert.deepEqual(f.state.calls, []); assert.deepEqual(f.state.scans, []);
});

test('explicit consent changes return exact selected folders, preserve UI actions and survive reopening', async t => {
  const f = await fixture(t);
  const enabled = await f.send('', {body: {sourceIds: ['source_1', 'source_0'], action: 'enable'}});
  assert.equal(enabled.status, 202); assert.deepEqual(new Set(enabled.body.items.map(item => item.sourceId)), new Set(['source_0', 'source_1']));
  assert.ok(enabled.body.items.every(item => item.enabled)); await f.owner().waitForIdle(); assert.equal(f.state.calls.length, 2);
  const raw = await f.send('', {query: ''}); assert.equal(raw.body.items[0].path, 'C:\\private-installation\\source_0');
  assert.ok(Object.hasOwn(raw.body.items[0], 'civitaiSync')); assert.ok(!Object.hasOwn(raw.body.items[0], 'sourceId'));
  const paused = await f.send('/source_0', {query: '', body: {action: 'pause'}});
  assert.equal(paused.status, 202); assert.equal(paused.body.civitaiSync.status, 'paused');
  await f.reopen(); assert.equal((await f.send('', {query: 'view=summary&sourceId=source_0'})).body.items[0].status, 'paused');
  assert.equal((await f.send('/source_0', {query: '', body: {action: 'resume'}})).status, 202);
  const disabled = await f.send('', {body: {sourceIds: ['source_0'], action: 'disable'}});
  assert.equal(disabled.body.items[0].enabled, false); assert.equal(disabled.body.items[0].status, 'disabled');
  await f.reopen(); const restored = (await f.send('')).body.items;
  assert.equal(restored.find(item => item.sourceId === 'source_0').enabled, false);
  assert.equal(restored.find(item => item.sourceId === 'source_1').enabled, true);
  assert.equal(f.state.calls.length, 2, 'Restart reuses completion checkpoints rather than repeating remote work.');
  assert.deepEqual(await f.direct({method: 'GET', path: '/api/civitai/source-sync', query: {view: 'summary', sourceId: 'source_1'}}),
    {data: (await f.send('', {query: 'view=summary&sourceId=source_1'})).body});
});

test('failure pages expose only exact identities, typed phase/reason and paging metadata', async t => {
  const f = await fixture(t, {modelCount: 3});
  f.state.provider = async (_id, _signal, options) => {options.onPhase('metadata'); throw Object.assign(Error('C:\\private\\file?token=secret'), {statusCode: 409, reasonCode: 'hash-ambiguous'});};
  await f.send('', {body: {sourceIds: ['source_0'], action: 'enable'}}); await f.owner().waitForIdle();
  const first = await f.send('/failures', {query: 'view=summary&sourceId=source_0&limit=2'});
  assert.equal(first.status, 200); assert.equal(first.body.total, 3); assert.equal(first.body.nextOffset, 2);
  assert.deepEqual(Object.keys(first.body.items[0]), ['assetId', 'sourceId', 'phase', 'reasonCode', 'updatedAt']);
  assert.ok(first.body.items.every(item => item.phase === 'metadata' && item.reasonCode === 'hash-ambiguous'));
  assert.ok(!JSON.stringify(first.body).includes('private')); assert.ok(!JSON.stringify(first.body).includes('original'));
  const last = await f.send('/failures', {query: 'view=summary&sourceId=source_0&offset=2&limit=2'});
  assert.equal(last.body.items.length, 1); assert.equal(last.body.hasMore, false); assert.equal(last.body.nextOffset, null);
  f.db.prepare('UPDATE source_sync_items SET reason_code=?,updated_at=?').run('secret provider error', '2026-01-01T00:00:00Z');
  const legacy = (await f.send('/failures', {query: 'view=summary&limit=1'})).body.items[0];
  assert.equal(legacy.reasonCode, null); assert.equal(legacy.updatedAt, '2026-01-01T00:00:00.000Z');
  const before = f.snapshot(); await f.send('/failures'); assert.deepEqual(f.snapshot(), before);
  assert.equal((await f.send('/failures', {query: 'view=summary&sourceId=missing'})).status, 404);
  assert.match((await f.send('/failures', {query: ''})).body.items[0].error, /private/);
});

test('maximum100 folder page remains bounded without losing rows and label sanitation is explicit', async t => {
  const f = await fixture(t, {sourceCount: 101, modelCount: 0});
  const hostile = '🙂"\u200b'.repeat(3000);
  f.consent.prepare('UPDATE folders SET name=?').run(hostile);
  const result = await f.send('', {query: 'view=summary&limit=100'});
  assert.equal(result.status, 200); assert.equal(result.body.items.length, 100); assert.equal(result.body.total, 101);
  assert.equal(result.body.nextOffset, 100); assert.ok(result.bytes < 512000, result.bytes);
  assert.ok(result.body.items.every(item => item.textTruncated && Buffer.byteLength(JSON.stringify(item.name)) - 2 <= 512));
  const rest = await f.send('', {query: 'view=summary&offset=100&limit=100'});
  assert.equal(rest.body.items.length, 1); assert.equal(rest.body.nextOffset, null);
  f.consent.prepare('UPDATE folders SET name=? WHERE id=?').run('C:\\private-parent\\visible-folder', 'source_0');
  const label = (await f.send('', {query: 'view=summary&sourceId=source_0'})).body.items[0];
  assert.equal(label.name, 'visible-folder'); assert.equal(label.textTruncated, true);
});

test('a rejected batch restores consent and sanitized errors never reveal source storage details', async t => {
  const f = await fixture(t), before = f.snapshot();
  f.state.setHook = (id, enabled) => {if (id === 'source_1' && enabled) throw Error('C:\\secret-database\\key');};
  const result = await f.send('', {body: {sourceIds: ['source_0', 'source_1'], action: 'enable'}});
  assert.equal(result.status, 503); assert.ok(!JSON.stringify(result.body).includes('secret')); await f.owner().waitForIdle();
  assert.deepEqual(f.snapshot(), before); assert.deepEqual(f.state.calls, []);
  f.state.setHook = null;
  f.db.exec("CREATE TRIGGER fail_queue BEFORE UPDATE ON source_sync_state WHEN NEW.source_id='source_1' BEGIN SELECT RAISE(ABORT,'private queue'); END;");
  assert.equal((await f.send('', {body: {sourceIds: ['source_0', 'source_1'], action: 'enable'}})).status, 503);
  assert.deepEqual(f.snapshot(), before); assert.deepEqual(f.state.calls, []);
});

test('pre-aborted requests make no changes while accepted consent finishes after caller cancellation and close waits', async t => {
  const f = await fixture(t), cancelled = new AbortController(); cancelled.abort();
  await assert.rejects(f.direct({method: 'POST', path: '/api/civitai/source-sync', query: new URLSearchParams('view=summary'),
    body: {sourceIds: ['source_0'], action: 'enable'}, signal: cancelled.signal}), {statusCode: 499});
  assert.deepEqual(f.state.changes, []);
  const entered = deferred(), release = deferred(), controller = new AbortController();
  f.state.setHook = async () => {entered.resolve(); await release.promise;};
  const call = f.direct({method: 'POST', path: '/api/civitai/source-sync', query: new URLSearchParams('view=summary'),
    body: {sourceIds: ['source_0'], action: 'enable'}, signal: controller.signal});
  await entered.promise; controller.abort(); let closed = false;
  const closing = f.owner().close(); closing.then(() => {closed = true;}); await pause(5); assert.equal(closed, false);
  release.resolve(); assert.equal((await call).data.items[0].enabled, true); await closing;
  assert.equal(f.consent.prepare('SELECT enabled FROM folders WHERE id=\'source_0\'').get().enabled, 1);
  assert.deepEqual(f.state.calls, [], 'Shutdown drains accepted consent without starting new provider work.');
});

test('an actual disconnected HTTP caller recovers its admitted consent through a later local read', async t => {
  const f = await fixture(t), entered = deferred(), release = deferred();
  f.state.setHook = async () => {entered.resolve(); await release.promise;};
  const body = JSON.stringify({sourceIds: ['source_0'], action: 'enable'});
  const request = http.request({host: '127.0.0.1', port: f.server.address().port, path: '/api/civitai/source-sync?view=summary', method: 'POST',
    headers: {'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body)}});
  request.on('error', () => {}); request.end(body); await entered.promise; request.destroy(); await pause(5); release.resolve();
  await until(() => f.consent.prepare('SELECT enabled FROM folders WHERE id=\'source_0\'').get().enabled, value => value === 1);
  await f.owner().waitForIdle(); assert.equal((await f.send('', {query: 'view=summary&sourceId=source_0'})).body.items[0].enabled, true);
  assert.equal(f.state.changes.length, 1); assert.equal(f.state.calls.length, 2);
});

test('disable aborts only selected active folder and close drains ignored cancellation without late completion', async t => {
  const f = await fixture(t), entered = deferred(), release = deferred(); let signal;
  f.state.provider = async (_id, supplied, options) => {signal = supplied; options.onPhase('hashing', {completed: 1, total: 10}); entered.resolve(); await release.promise; return {status: 'matched'};};
  await f.send('', {body: {sourceIds: ['source_0', 'source_1'], action: 'enable'}}); await entered.promise;
  const running = (await f.send('', {query: 'view=summary&sourceId=source_0'})).body.items[0];
  assert.equal(running.status, 'running'); assert.equal(running.phase, 'hashing'); assert.equal(running.bytesDone, 1); assert.equal(running.bytesTotal, 10);
  await f.send('', {body: {sourceIds: ['source_1'], action: 'disable'}}); assert.equal(signal.aborted, false);
  await f.send('', {body: {sourceIds: ['source_0'], action: 'disable'}}); assert.equal(signal.aborted, true);
  let closed = false; const closing = f.owner().close(); closing.then(() => {closed = true;}); await pause(5); assert.equal(closed, false);
  release.resolve(); await closing; const row = f.db.prepare('SELECT * FROM source_sync_items WHERE asset_id=\'model_0\'').get();
  assert.equal(row.state, 'queued'); assert.equal(row.outcome, ''); assert.equal(f.state.calls.length, 1);
  await f.reopen(); assert.equal((await f.send('')).body.items[0].status, 'disabled'); assert.equal(f.state.calls.length, 1);
});

test('persisted authentication block and provider backoff remain typed local states after reopening', async t => {
  const f = await fixture(t);
  f.state.provider = async () => {throw Object.assign(Error('provider token private'), {statusCode: 429, retryAfterMs: 60000});};
  await f.send('', {body: {sourceIds: ['source_0'], action: 'enable'}}); await f.owner().waitForIdle();
  const waiting = (await f.send('', {query: 'view=summary&sourceId=source_0'})).body.items[0];
  assert.equal(waiting.status, 'waiting'); assert.equal(waiting.hasError, true); assert.ok(Date.parse(waiting.retryAt) > Date.now());
  await f.reopen(); assert.equal(f.state.calls.length, 1); assert.equal((await f.send('', {query: 'view=summary&sourceId=source_0'})).body.items[0].retryAt, waiting.retryAt);
  f.state.provider = async () => {throw Object.assign(Error('private credential'), {statusCode: 401});};
  await f.send('/source_0', {query: '', body: {action: 'retry'}}); await f.owner().waitForIdle();
  const blocked = (await f.send('', {query: 'view=summary&sourceId=source_0'})).body.items[0]; assert.equal(blocked.status, 'error'); assert.equal(blocked.hasError, true);
  assert.equal(blocked.failed, 0); assert.equal(blocked.pending, 2); assert.equal(blocked.retryAt, null);
  const before = f.snapshot(); await f.send('/failures'); assert.deepEqual(f.snapshot(), before); assert.equal((await f.send('/failures')).body.total, 0);
});

test('summary receipts reject malformed owner pages and wrong selected outcomes without leaking raw fields', async t => {
  const f = await fixture(t), operations = f.owner().operations;
  const original = (await operations.listSourceSync()).items;
  const invalidPages = [{items: [...original, original[0]]}, {items: [{...original[0], modelCount: -1}]},
    {items: [{...original[0], civitaiSync: {...original[0].civitaiSync, total: 9007199254740992}}]}];
  for (const page of invalidPages) {
    const handler = createSourceSyncHttpHandler({...operations, listSourceSync: async () => page});
    await assert.rejects(handler({method: 'GET', path: '/api/civitai/source-sync', query: new URLSearchParams('view=summary')}), {statusCode: 502});
  }
  for (const items of [[original[1]], [original[0], original[0]], [{...original[0], civitaiAutoSync: true}]]) {
    const handler = createSourceSyncHttpHandler({...operations, changeSourceSync: async () => ({items})});
    await assert.rejects(handler({method: 'POST', path: '/api/civitai/source-sync', query: new URLSearchParams('view=summary'),
      body: {sourceIds: ['source_0'], action: 'enable'}}), {statusCode: 502});
  }
});

test('actual Civitai service routes source summaries past catalog dispatch and guards explicit consent before effects', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'awiw-source-service-summary-'));
  const dataDir = path.join(directory, 'state'), folder = path.join(directory, 'models');
  await mkdir(folder);
  const library = await createLibrary({dataDir});
  const source = await library.addSource(folder), calls = [];
  const service = await createCivitaiService({dataDir, library, fetchImpl: async (...args) => {
    calls.push(args); throw Error('The complete source summary fixture must remain offline.');
  }});
  t.after(async () => {
    await service.close(); await library.close();
    const relative = path.relative(path.resolve(tmpdir()), path.resolve(directory));
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative) && path.basename(directory).startsWith('awiw-source-service-summary-'));
    await rm(directory, {recursive: true, force: true});
  });
  await service.waitForSourceSync();
  const request = (suffix = '', {method = 'GET', body = {}, query = {view: 'summary', sourceId: source.id, offset: '0', limit: '1'}} = {}) =>
    service.handle({method, path: '/api/civitai/source-sync' + suffix, body, query: new URLSearchParams(query)});
  const before = library.listSources();
  const list = await request();
  assert.equal(list.data.items[0].sourceId, source.id); assert.equal(list.data.items[0].enabled, false); assert.equal(list.data.total, 1);
  assert.deepEqual((await request('/failures')).data, {items: [], total: 0, offset: 0, limit: 1, nextOffset: null, hasMore: false, sourceId: source.id});
  assert.deepEqual(library.listSources(), before); assert.equal(calls.length, 0);
  for (const body of [{sourceIds: [source.id, 'missing'], action: 'enable'}, {sourceIds: [source.id, source.id], action: 'enable'},
    {sourceIds: [source.id], action: 'pause'}]) {
    await assert.rejects(request('', {method: 'POST', body, query: {view: 'summary'}}), {statusCode: 400});
  }
  assert.equal(library.listSources()[0].civitaiAutoSync, false);
  const changed = await request('', {method: 'POST', body: {sourceIds: [source.id], action: 'enable'}, query: {view: 'summary'}});
  assert.equal(changed.status, 202); assert.equal(changed.data.items[0].sourceId, source.id); assert.equal(changed.data.items[0].enabled, true);
  await library.waitForScan(source.id); await service.waitForSourceSync();
  assert.equal((await request()).data.items[0].status, 'complete'); assert.equal((await request()).data.items[0].sourceStatus, 'ready');
  assert.equal(calls.length, 0, 'An explicitly enabled empty fixture folder never needs a provider request.');
  assert.equal((await request('', {method: 'POST', body: {sourceIds: [source.id], action: 'disable'}, query: {view: 'summary'}})).data.items[0].enabled, false);
  assert.equal((await service.handle({method: 'GET', path: '/api/civitai/source-sync'})).data.items[0].path, folder);
});

test('catalog summary dispatch owns all existing catalog routes and leaves other summary owners untouched', async () => {
  let invoked = 0;
  const owner = new Proxy({}, {get() {return () => {invoked++; throw Object.assign(Error('Reached catalog owner'), {statusCode: 404});};}});
  const handle = createCivitaiCatalogHttpHandler(owner), query = new URLSearchParams('view=summary&sourceId=source_fixture&limit=1');
  for (const path of ['/api/civitai/source-sync', '/api/civitai/source-sync/failures', '/api/civitai/curate/feeds',
    '/api/civitai/studio/drafts', '/api/civitai/updates', '/api/civitai/updates/changelog/1/text']) {
    assert.equal(await handle({method: 'GET', path, query}), null, path);
  }
  assert.equal(invoked, 0);
  for (const [path, method, body] of [
    ['/api/civitai/search', 'GET'], ['/api/civitai/resolve', 'POST', {identity: 'version:11'}],
    ['/api/civitai/versions/11', 'GET'], ['/api/civitai/jobs', 'GET'],
    ['/api/civitai/jobs/job_00000000-0000-0000-0000-000000000001', 'GET'],
    ['/api/civitai/jobs/job_00000000-0000-0000-0000-000000000001/cancel', 'POST'],
    ['/api/civitai/download/destinations', 'GET'],
    ['/api/civitai/download/review', 'POST', {versionId: 11, fileId: 12}],
    ['/api/civitai/download', 'POST', {reviewId: '00000000-0000-0000-0000-000000000001'}],
  ]) {
    await assert.rejects(handle({method, path, body, query: new URLSearchParams('view=summary')}), {statusCode: 404}, path);
  }
  assert.equal(invoked, 9);
  // Unsupported summary actions remain rejected before the raw owner can run.
  for (const path of ['/api/civitai/download/plan', '/api/civitai/jobs/job_00000000-0000-0000-0000-000000000001/retry']) {
    await assert.rejects(handle({method: 'POST', path, body: {}, query: new URLSearchParams('view=summary')}), {statusCode: 405});
  }
  assert.equal(invoked, 9);
});
