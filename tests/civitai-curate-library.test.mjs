import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { join, dirname, basename, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createCurateLibrary } from '../backend/civitai-curate-library.mjs';

async function fixture(t, options = {}) {
  const dataDir = await fs.mkdtemp(join(tmpdir(), 'awiw-curate-library-'));
  const file = join(dataDir, 'civitai-curate.json'), events = [];
  if (options.saved !== undefined) await fs.writeFile(file, JSON.stringify(options.saved));
  const create = () => createCurateLibrary({ dataDir, legacyFeeds: options.legacyFeeds, onFeedChanged: id => { events.push(id); return options.onFeedChanged?.(id); } });
  let library = await create();
  t.after(async () => {
    await library.close();
    assert.equal(dirname(dataDir), tmpdir()); assert.ok(basename(dataDir).startsWith('awiw-curate-library-'));
    await fs.rm(dataDir, { recursive: true, force: true });
  });
  return {
    get library() { return library; }, events, file, dataDir,
    disk: async () => JSON.parse(await fs.readFile(file, 'utf8')),
    async reopen() { await library.close(); library = await create(); return library; },
    async block(kind = 'write') {
      const target = kind === 'write' ? file + '.tmp' : file, backup = file + '.fixture-backup';
      for (const path of [target, backup]) assert.ok(resolve(path).startsWith(resolve(dataDir) + sep));
      if (kind === 'rename') await fs.rename(file, backup);
      await fs.mkdir(target);
      return async () => { await fs.rmdir(target); if (kind === 'rename') await fs.rename(backup, file); };
    },
  };
}
const rules = { creators: [{ username: 'Alice', userId: 10 }], includeTerms: ['coast'], sort: 'Newest' };
const cache = (feed, imageId = 1) => ({ signature: JSON.stringify([feed.id, feed.revision, feed.rules, false]), result: { feedId: feed.id, feedRevision: feed.revision, items: [{ id: imageId, prompt: 'coast' }] } });

test('legacy migration preserves the file shape, imports valid rules once and survives restart', async t => {
  let migrations = 0;
  const f = await fixture(t, { legacyFeeds: () => { migrations++; return [
    { name: 'Imported', username: 'alice', modelVersionId: 11, base: 'Pony', include: 'coast', nsfw: 'true' },
    { name: 'Invalid', username: 'has spaces' },
  ]; } });
  const [feed] = f.library.listFeeds().items;
  assert.equal(f.library.listFeeds().items.length, 1); assert.equal(feed.name, 'Imported');
  assert.equal(feed.mature, true); assert.equal(feed.revision, 1); assert.equal(feed.rules.resources[0].modelVersionId, 11);
  assert.deepEqual(feed.rules.includeTerms, ['coast']); assert.equal((await f.disk()).migrated, true);
  await f.reopen(); assert.equal(migrations, 1); assert.deepEqual(f.library.getFeed(feed.id), feed);
});

test('inputs, feed receipts, lists and cache/catalog reads are detached from committed state', async t => {
  const f = await fixture(t), body = { name: 'Original', rules: structuredClone(rules) };
  const pending = f.library.saveFeed(body); body.name = 'Too late'; body.rules.creators[0].username = 'TooLate';
  const feed = await pending, id = feed.id;
  assert.equal(feed.name, 'Original'); assert.equal(feed.rules.creators[0].username, 'Alice');
  feed.name = 'Receipt mutation'; feed.rules.creators.push({ username: 'invalid name', userId: 0 });
  const list = f.library.listFeeds(); list.items.splice(0); assert.equal(f.library.listFeeds().items.length, 1);
  const saved = f.library.getFeed(id), value = cache(saved), save = f.library.saveFeedCache(id, value);
  value.result.items[0].prompt = 'Mutated during save'; await save;
  f.library.readFeedCache(id).result.items[0].prompt = 'Mutated cache receipt';
  assert.equal(f.library.readFeedCache(id).result.items[0].prompt, 'coast');
  const catalog = { baseModels: ['Pony'], at: new Date().toISOString(), stale: false };
  const savingCatalog = f.library.saveCatalog(catalog); catalog.baseModels.push('Later');
  const returned = await savingCatalog; returned.baseModels.push('Receipt'); f.library.getCatalog().baseModels.push('Read');
  await f.library.selectFeed({ id });
  assert.equal(f.library.getFeed(id).name, 'Original'); assert.equal(f.library.getFeed(id).rules.creators.length, 1);
  assert.deepEqual(f.library.getCatalog().baseModels, ['Pony']);
  await f.reopen(); assert.equal(f.library.getFeed(id).name, 'Original'); assert.equal(f.library.readFeedCache(id).result.items[0].prompt, 'coast');
});

test('concurrent creator appends merge at commit, while favorite receipts retain their own result', async t => {
  const f = await fixture(t), feed = await f.library.saveFeed({ name: 'My feed', rules });
  await f.library.saveFeedCache(feed.id, cache(feed));
  const [a, b] = await Promise.all(['Bob', 'Carol'].map(username => f.library.addCreator(feed.id, { username })));
  assert.equal(a.feed.revision, 2); assert.equal(b.feed.revision, 3);
  assert.deepEqual(f.library.getFeed(feed.id).rules.creators.map(item => item.username), ['Alice', 'Bob', 'Carol']);
  assert.equal(f.library.readFeedCache(feed.id), undefined);
  const [fav, normal] = await Promise.all([true, false].map(favorite => f.library.setFavorite(feed.id, { favorite })));
  assert.equal(fav.favorite, true); assert.equal(normal.favorite, false); assert.equal(fav.revision, 3);
  assert.equal(f.library.getFeed(feed.id).revision, 3);
  const before = f.events.length, duplicate = await f.library.addCreator(feed.id, { username: 'ALICE' });
  assert.equal(duplicate.added, false); assert.equal(f.events.length, before);
  await assert.rejects(f.library.saveFeed({ ...feed, name: 'Old edit' }), { statusCode: 409 });
  await f.reopen(); assert.deepEqual(f.library.getFeed(feed.id).rules.creators.map(item => item.username), ['Alice', 'Bob', 'Carol']);
});

test('favorite and selection changes preserve feed revision and an older editor retains the favorite', async t => {
  const f = await fixture(t), feed = await f.library.saveFeed({ name: 'My feed', rules });
  await f.library.setFavorite(feed.id, { favorite: true }); await f.library.selectFeed({ id: feed.id });
  const edited = await f.library.saveFeed({ ...feed, name: 'Renamed' });
  assert.equal(edited.favorite, true); assert.equal(edited.revision, 2);
  await f.reopen(); assert.equal(f.library.listFeeds().selectedId, feed.id);
  await f.library.removeFeed(feed.id); assert.equal(f.library.listFeeds().selectedId, null);
  await f.reopen(); assert.equal(f.library.listFeeds().selectedId, null); assert.deepEqual(f.library.listFeeds().items, []);
});

const failedActions = [
  ['save', (library, feed) => library.saveFeed({ ...feed, name: 'Attempted edit' })],
  ['favorite', (library, feed) => library.setFavorite(feed.id, { favorite: true })],
  ['selection', library => library.selectFeed({ id: null })],
  ['creator', (library, feed) => library.addCreator(feed.id, { username: 'Bob' })],
  ['remove', (library, feed) => library.removeFeed(feed.id)],
  ['cache', (library, feed) => library.saveFeedCache(feed.id, cache(feed, 2))],
  ['clear-cache', library => library.clearCache()],
  ['catalog', library => library.saveCatalog({ baseModels: ['Flux'], at: new Date().toISOString(), stale: false })],
];
for (const [name, action] of failedActions) {
  test(`failed ${name} persistence keeps the last durable state and permits the same retry`, async t => {
    const f = await fixture(t), feed = await f.library.saveFeed({ name: 'Original', rules });
    await f.library.selectFeed({ id: feed.id }); await f.library.saveFeedCache(feed.id, cache(feed));
    const before = await f.disk(), events = [...f.events], repair = await f.block();
    try {
      await assert.rejects(action(f.library, feed), error => ['EISDIR', 'EPERM', 'EACCES'].includes(error.code));
      assert.deepEqual(f.library.getFeed(feed.id), before.feeds[0]);
      assert.equal(f.library.listFeeds().selectedId, before.selectedId);
      assert.deepEqual(f.library.readFeedCache(feed.id), before.cache[feed.id]);
      assert.deepEqual(f.library.getCatalog(), before.catalog); assert.deepEqual(f.events, events);
      assert.deepEqual(await f.disk(), before);
    } finally { await repair(); }
    await action(f.library, feed); await f.reopen();
    assert.notDeepEqual(await f.disk(), before);
  });
}

test('failed rename leaves no phantom revision or invalidation and a repaired destination can save', async t => {
  const f = await fixture(t), feed = await f.library.saveFeed({ name: 'Original', rules });
  const events = [...f.events], repair = await f.block('rename');
  try {
    await assert.rejects(f.library.addCreator(feed.id, { username: 'Bob' }));
    assert.deepEqual(f.library.getFeed(feed.id), feed); assert.deepEqual(f.events, events);
  } finally { await repair(); }
  assert.deepEqual((await f.disk()).feeds[0], feed);
  assert.equal((await f.library.addCreator(feed.id, { username: 'Bob' })).feed.revision, 2);
  await f.reopen(); assert.equal(f.library.getFeed(feed.id).revision, 2);
});

test('cache publication rechecks the committed feed revision after earlier queued edits or deletion', async t => {
  const f = await fixture(t), feed = await f.library.saveFeed({ name: 'Original', rules }), old = cache(feed);
  const editing = f.library.saveFeed({ ...feed, name: 'Edited' });
  const oldCache = f.library.saveFeedCache(feed.id, old);
  await editing; await assert.rejects(oldCache, { statusCode: 409 }); assert.equal(f.library.readFeedCache(feed.id), undefined);
  const current = f.library.getFeed(feed.id); await f.library.saveFeedCache(feed.id, cache(current));
  const deleting = f.library.removeFeed(feed.id), lateCache = f.library.saveFeedCache(feed.id, cache(current));
  await deleting; await assert.rejects(lateCache, { statusCode: 409 }); assert.equal(f.library.readFeedCache(feed.id), undefined);
  await f.reopen(); assert.deepEqual((await f.disk()).cache, {});
});

test('change observers run after durable publication and their failures do not fail a save', async t => {
  const checks = []; let f;
  f = await fixture(t, { onFeedChanged: id => {
    const current = f.library.listFeeds().items.find(feed => feed.id === id);
    checks.push(fs.readFile(f.file, 'utf8').then(data => assert.deepEqual(JSON.parse(data).feeds.find(feed => feed.id === id), current)));
    throw new Error('An observer failed after commit');
  } });
  const feed = await f.library.saveFeed({ name: 'Original', rules }); await Promise.all(checks.splice(0));
  await f.library.addCreator(feed.id, { username: 'Bob' }); await Promise.all(checks.splice(0));
  await f.library.removeFeed(feed.id); await Promise.all(checks);
});

test('close drains already admitted changes, rejects new mutations and stays usable after a reported write failure', async t => {
  const f = await fixture(t), feed = await f.library.saveFeed({ name: 'Original', rules });
  const first = f.library.addCreator(feed.id, { username: 'Bob' }), second = f.library.setFavorite(feed.id, { favorite: true });
  const closing = f.library.close(); assert.equal(f.library.close(), closing);
  await assert.rejects(f.library.selectFeed({ id: feed.id }), { statusCode: 503 });
  await Promise.all([first, second, closing]); await f.reopen();
  assert.equal(f.library.getFeed(feed.id).favorite, true); assert.equal(f.library.getFeed(feed.id).rules.creators.length, 2);
  const repair = await f.block();
  try { await assert.rejects(f.library.removeFeed(feed.id)); await f.library.close(); }
  finally { await repair(); }
  await f.reopen(); assert.equal(f.library.getFeed(feed.id).id, feed.id);
});

test('invalid saved schema is rejected without overwriting the original file', async t => {
  const dataDir = await fs.mkdtemp(join(tmpdir(), 'awiw-curate-library-')), file = join(dataDir, 'civitai-curate.json');
  t.after(async () => { assert.equal(dirname(dataDir), tmpdir()); assert.ok(basename(dataDir).startsWith('awiw-curate-library-')); await fs.rm(dataDir, { recursive: true, force: true }); });
  const original = JSON.stringify({ migrated: true, feeds: 'invalid', cache: {}, catalog: null }); await fs.writeFile(file, original);
  await assert.rejects(createCurateLibrary({ dataDir }), /Invalid saved Curate library/);
  assert.equal(await fs.readFile(file, 'utf8'), original);
});
