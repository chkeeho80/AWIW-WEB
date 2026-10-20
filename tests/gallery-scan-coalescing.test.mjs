import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as filesystem } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import sharp from 'sharp';
import { createGalleryService } from '../backend/gallery.mjs';
import { ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

async function deadline(promise) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('The controlled scan did not reach its gate.')), 3000);
    })]);
  } finally { clearTimeout(timer); }
}

async function fixture(t) {
  const parent = await ensureDevelopmentDirectory(workspaceRoot, 'runs', 'stabilization-round2-2026-10-20', 'gallery-scan-fixtures');
  const root = await filesystem.mkdtemp(join(parent, 'scan-')), source = join(root, 'images'), dataDir = join(root, 'data');
  await filesystem.mkdir(source);
  const png = await sharp({ create: { width: 4, height: 6, channels: 3, background: '#527d61' } }).png().toBuffer();
  let service = await createGalleryService({ dataDir, preparationDelayMs: 60000 });
  const gates = [];
  t.after(async () => {
    for (const gate of gates) gate.resolve();
    await service.close();
    const local = relative(parent, resolve(root));
    assert.ok(local.startsWith('scan-') && !local.includes(sep) && !local.includes('..'));
    await filesystem.rm(root, { recursive: true, force: true });
  });
  return {
    source, png, get service() { return service; },
    async restart() { await service.close(); service = await createGalleryService({ dataDir, preparationDelayMs: 60000 }); },
    holdTraversal() {
      const entered = deferred(), release = deferred(), original = filesystem.opendir;
      gates.push(release);
      let traversals = 0;
      t.mock.method(filesystem, 'opendir', async (...args) => {
        const directory = await original(...args);
        if (String(args[0]) !== source) return directory;
        traversals++;
        if (traversals !== 1) return directory;
        const entries = [];
        for await (const entry of directory) entries.push(entry);
        entered.resolve();
        await release.promise;
        return { async *[Symbol.asyncIterator]() { yield* entries; } };
      });
      return { entered: entered.promise, release: release.resolve, traversals: () => traversals };
    }
  };
}

test('a refresh during initial discovery indexes later files with one coalesced follow-up scan', async t => {
  const f = await fixture(t), gate = f.holdTraversal();
  const source = await f.service.addSource(f.source, { watch: false });
  await deadline(gate.entered);
  const image = join(f.source, 'created-after-enumeration.png');
  await filesystem.writeFile(image, f.png);
  for (let i = 0; i < 4; i++) await f.service.scanSource(source.id);
  assert.equal(gate.traversals(), 1, 'An overlapping refresh must not start another traversal concurrently.');
  gate.release();
  await deadline(f.service.waitForScans());
  const assets = f.service.listImages({ sourceId: source.id }).items;
  assert.equal(assets.length, 1, 'The accepted refresh must index the file created after the first enumeration.');
  assert.equal(assets[0].file, 'created-after-enumeration.png');
  assert.equal(gate.traversals(), 2, 'Repeated refreshes must share one follow-up reconciliation.');
  assert.deepEqual(await filesystem.readFile(image), f.png);
});

test('a refresh during startup reconciliation is included before scan waiting settles', async t => {
  const f = await fixture(t), source = await f.service.addSource(f.source, { watch: false });
  await f.service.waitForScans();
  const gate = f.holdTraversal();
  await f.restart();
  await deadline(gate.entered);
  await filesystem.writeFile(join(f.source, 'created-during-startup.png'), f.png);
  await f.service.scanSource(source.id);
  gate.release();
  await deadline(f.service.waitForScans());
  assert.equal(f.service.listImages({ sourceId: source.id }).total, 1, 'Waiting must include the refresh requested during startup.');
  assert.equal(f.service.listImages({ sourceId: source.id }).items[0].file, 'created-during-startup.png');
  assert.equal(gate.traversals(), 2);
});

test('concurrent public scan and resume requests share the source owner follow-up', async t => {
  for (const action of ['scan', 'resume']) await t.test(action, async t => {
    const f = await fixture(t), gate = f.holdTraversal();
    const source = await f.service.addSource(f.source, { watch: false });
    await deadline(gate.entered);
    await filesystem.writeFile(join(f.source, 'created-before-public-refresh.png'), f.png);
    const requests = Array.from({ length: 4 }, () => f.service.handle({ method: 'POST', path: `/api/gallery/sources/${source.id}/${action}`, body: {} }));
    gate.release();
    const responses = await Promise.all(requests);
    assert.ok(responses.every(response => response.status === 202));
    await deadline(f.service.waitForScans());
    assert.equal(f.service.listImages({ sourceId: source.id }).total, 1);
    assert.equal(gate.traversals(), 2, 'Public requests must not create another wave after the first scan settles.');
  });
});

test('public resume during an active canceled scan admits one replacement after it drains', async t => {
  const f = await fixture(t), gate = f.holdTraversal();
  const source = await f.service.addSource(f.source, { watch: false });
  await deadline(gate.entered);
  await filesystem.writeFile(join(f.source, 'kept-through-active-resume.png'), f.png);
  await f.service.pauseSource(source.id);
  const requests = Array.from({ length: 4 }, () => f.service.handle({ method: 'POST', path: `/api/gallery/sources/${source.id}/resume`, body: {} }));
  gate.release();
  await Promise.all(requests);
  await deadline(f.service.waitForScans());
  assert.equal(f.service.listSources()[0].paused, false);
  assert.equal(f.service.listSources()[0].status, 'ready');
  assert.equal(f.service.listImages({ sourceId: source.id }).total, 1);
  assert.equal(gate.traversals(), 2);
});

test('pausing a scan discards queued refreshes and a deliberate resume indexes the preserved file', async t => {
  const f = await fixture(t), gate = f.holdTraversal();
  const source = await f.service.addSource(f.source, { watch: false });
  await deadline(gate.entered);
  await filesystem.writeFile(join(f.source, 'kept-while-paused.png'), f.png);
  await f.service.scanSource(source.id);
  await f.service.pauseSource(source.id);
  gate.release();
  await deadline(f.service.waitForScans());
  await delay(10);
  assert.equal(gate.traversals(), 1);
  assert.equal(f.service.listSources()[0].status, 'paused');
  assert.equal(f.service.listImages({ sourceId: source.id }).total, 0);
  await f.service.resumeSource(source.id);
  await deadline(f.service.waitForScans());
  assert.equal(gate.traversals(), 2);
  assert.equal(f.service.listImages({ sourceId: source.id }).total, 1);
  assert.deepEqual(await filesystem.readFile(join(f.source, 'kept-while-paused.png')), f.png);
});

test('shutdown cancels the queued refresh without starting work against a closed catalog', async t => {
  const f = await fixture(t), gate = f.holdTraversal();
  const source = await f.service.addSource(f.source, { watch: false });
  await deadline(gate.entered);
  await f.service.scanSource(source.id);
  const closing = f.service.close();
  gate.release();
  await deadline(closing);
  assert.equal(gate.traversals(), 1);
});
