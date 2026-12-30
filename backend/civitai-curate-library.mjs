import { isObject as object } from './plain-values.mjs';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fail } from './civitai-client.mjs';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { normalizeCurateRules, fold, text } from './civitai-curate-rules.mjs';

const copy = value => structuredClone(value);
const timestamp = () => new Date().toISOString();
function input(value) {
  if (!object(value)) throw fail(400, 'Provide a saved feed action object.');
  try { return copy(value); } catch { throw fail(400, 'The saved feed action could not be read.'); }
}

export async function createCurateLibrary({ dataDir, legacyFeeds = () => [], normalizeRules = normalizeCurateRules,
  validateText = text, onFeedChanged = () => {} }) {
  await mkdir(dataDir, { recursive: true });
  const file = join(dataDir, 'civitai-curate.json');
  let state = { feeds: [], cache: {}, catalog: null }, damage = null, unread = null;
  try { state = JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error instanceof SyntaxError) damage = error; else if (error.code !== 'ENOENT') throw error; }
  if (!object(state) || !Array.isArray(state.feeds) || !object(state.cache)
    || state.catalog !== null && !object(state.catalog)
    || state.selectedId != null && typeof state.selectedId !== 'string'
    || state.migrated !== undefined && typeof state.migrated !== 'boolean') { damage = new Error('Invalid saved Curate library.'); state = { feeds: [], cache: {}, catalog: null }; }
  const seen = new Set();
  const readFeed = feed => {
    if (!object(feed) || typeof feed.id !== 'string' || !/^feed_[a-f0-9-]{36}$/.test(feed.id) || seen.has(feed.id)
      || !Number.isSafeInteger(feed.revision) || feed.revision < 1
      || typeof feed.createdAt !== 'string' || !Number.isFinite(Date.parse(feed.createdAt))
      || typeof feed.updatedAt !== 'string' || !Number.isFinite(Date.parse(feed.updatedAt))) throw new Error('Invalid saved Curate feed.');
    seen.add(feed.id);
    const name = validateText(feed.name, 160, 'Feed name');
    if (!name) throw new Error('Invalid saved Curate feed name.');
    return { ...feed, name, rules: normalizeRules(feed.rules), mature: feed.mature === true, favorite: feed.favorite === true };
  };
  state.feeds = state.feeds.flatMap(feed => { try { return [readFeed(feed)]; } catch (error) { damage = error; return []; } });
  const store = createAtomicStateStore({ path: file, initialState: state });
  // What cannot be read stays under another name, the feeds that can be read go on, and the screen says so.
  if (damage) {
    const aside = `${file}.unread-${Date.now()}`;
    await copyFile(file, aside); await store.save(state);
    unread = { file: basename(aside), kept: state.feeds.length };
    console.error(`The saved Curate feeds could not all be read. The file was kept as ${aside}:`, damage.message);
  }
  if (!state.migrated) {
    const imported = copy(state);
    for (const item of await legacyFeeds()) {
      try {
        const rules = normalizeRules(item.rules || {
          creators: item.username ? [item.username] : [],
          resources: item.modelVersionId ? [`version:${item.modelVersionId}`] : item.modelId ? [`model:${item.modelId}`] : [],
          baseModels: item.baseModels || (item.base ? [item.base] : []), includeTerms: item.include || '',
          excludeTerms: item.exclude || '', sort: item.sort || 'Newest', period: item.period || 'AllTime',
        });
        const name = validateText(String(item.name || 'Imported feed'), 160, 'Feed name');
        if (!name) throw fail(400, 'Give the feed a name.');
        imported.feeds.push({ id: 'feed_' + randomUUID(), name,
          revision: 1, rules, mature: item.nsfw === 'true', favorite: false, createdAt: timestamp(), updatedAt: timestamp() });
      } catch { /* Invalid prototype records cannot become executable feeds. */ }
    }
    imported.migrated = true;
    await store.save(imported); state = imported;
  }

  let tail = Promise.resolve(), closed = false, closePromise;
  const find = (draft, feedId) => {
    const feed = draft.feeds.find(item => item.id === feedId);
    if (!feed) throw fail(404, 'Saved feed not found.');
    return feed;
  };
  function notify(feedId) {
    try { Promise.resolve(onFeedChanged(feedId)).catch(() => {}); } catch { /* Observers cannot undo a committed save. */ }
  }
  function mutate(change) {
    if (closed) return Promise.reject(fail(503, 'The Curate library is stopping.'));
    const result = tail.then(async () => {
      // Work from the latest committed state. Failed writes never expose a
      // phantom edit, consume a revision, or invalidate an existing query.
      const draft = copy(state), changed = change(draft);
      if (changed.write !== false) {
        await store.save(draft); state = draft;
        for (const feedId of changed.feeds || []) notify(feedId);
      }
      return copy(changed.value);
    });
    tail = result.then(() => {}, () => {});
    return result;
  }
  function listFeeds() {
    return copy({ items: state.feeds, selectedId: state.feeds.some(feed => feed.id === state.selectedId) ? state.selectedId : null, ...(unread ? { unread } : {}) });
  }
  function getFeed(feedId) { return copy(find(state, feedId)); }
  async function saveFeed(value, {preserveMature = false} = {}) {
    const body = input(value);
    return mutate(draft => {
      const existing = body.id ? find(draft, body.id) : null;
      if (existing && body.revision !== existing.revision) throw fail(409, 'This feed changed. Reload it before saving.');
      const name = validateText(String(body.name || ''), 160, 'Feed name');
      if (!name) throw fail(400, 'Give the feed a name.');
      if (!existing && draft.feeds.length >= 100) throw fail(409, 'This library already contains 100 feeds.');
      const item = { id: existing?.id || 'feed_' + randomUUID(), name, rules: normalizeRules(body.rules), mature: preserveMature && existing ? existing.mature === true : body.mature === true,
        favorite: existing?.favorite === true, revision: (existing?.revision || 0) + 1,
        createdAt: existing?.createdAt || timestamp(), updatedAt: timestamp() };
      if (existing) draft.feeds[draft.feeds.indexOf(existing)] = item; else draft.feeds.push(item);
      delete draft.cache[item.id];
      return { value: item, feeds: [item.id] };
    });
  }
  async function selectFeed(value) {
    const body = input(value);
    return mutate(draft => { draft.selectedId = body.id ? find(draft, body.id).id : null; return { value: { selectedId: draft.selectedId } }; });
  }
  async function setFavorite(feedId, value) {
    const body = input(value);
    if (typeof body.favorite !== 'boolean') throw fail(400, 'Favorite must be a boolean.');
    return mutate(draft => { const feed = find(draft, feedId); feed.favorite = body.favorite; return { value: feed }; });
  }
  async function addCreator(feedId, value, {maxCreators = Infinity} = {}) {
    const body = input(value), creator = normalizeRules({ creators: [{ username: body.username, userId: body.userId }] }).creators[0];
    return mutate(draft => {
      const feed = find(draft, feedId);
      if (feed.rules.creators.some(item => fold(item.username) === fold(creator.username) || creator.userId && item.userId === creator.userId)) {
        return { value: { feed, added: false }, write: false };
      }
      if (feed.rules.creators.length >= maxCreators) throw fail(409, 'This feed already contains the maximum number of creators for this action.');
      const updated = { ...feed, rules: normalizeRules({ ...feed.rules, creators: [...feed.rules.creators, creator] }), revision: feed.revision + 1, updatedAt: timestamp() };
      draft.feeds[draft.feeds.indexOf(feed)] = updated; delete draft.cache[feed.id];
      return { value: { feed: updated, added: true }, feeds: [feed.id] };
    });
  }
  async function removeFeed(feedId, {expectedRevision} = {}) {
    return mutate(draft => {
      const feed = find(draft, feedId);
      if (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)) throw fail(400, 'Use a valid saved feed revision.');
      if (expectedRevision !== undefined && feed.revision !== expectedRevision) throw fail(409, 'This feed changed. Reload it before removing it.');
      draft.feeds = draft.feeds.filter(feed => feed.id !== feedId); delete draft.cache[feedId];
      if (draft.selectedId === feedId) draft.selectedId = null;
      return { value: { removed: true }, feeds: [feedId] };
    });
  }
  function readFeedCache(feedId) { return copy(state.cache[feedId]); }
  async function saveFeedCache(feedId, value) {
    const cached = input(value);
    let signature;
    try { signature = JSON.parse(cached.signature); } catch { throw fail(400, 'The feed cache signature is invalid.'); }
    if (!Array.isArray(signature) || signature[0] !== feedId || !Number.isSafeInteger(signature[1]) || !object(cached.result) || !Array.isArray(cached.result.items)) {
      throw fail(400, 'The feed cache is invalid.');
    }
    return mutate(draft => {
      const feed = draft.feeds.find(item => item.id === feedId);
      if (!feed || feed.revision !== signature[1] || JSON.stringify(feed.rules) !== JSON.stringify(signature[2])) {
        throw fail(409, 'The feed was edited while loading. Refresh to use its new rules.');
      }
      draft.cache[feedId] = cached;
      const entries = Object.keys(draft.cache); if (entries.length > 16) delete draft.cache[entries[0]];
      return {};
    });
  }
  async function clearCache() { return mutate(draft => { draft.cache = {}; return {}; }); }
  function getCatalog() { return copy(state.catalog); }
  async function saveCatalog(value) {
    const catalog = input(value);
    return mutate(draft => { draft.catalog = catalog; return { value: catalog }; });
  }
  function close() {
    if (closePromise) return closePromise;
    closed = true;
    // Every admitted save is awaited by tail. A rejected transaction already
    // reported its failure and left state at the last durable snapshot.
    closePromise = tail.then(async () => { await store.flush().catch(() => {}); });
    return closePromise;
  }
  return Object.freeze({ listFeeds, getFeed, saveFeed, selectFeed, setFavorite, addCreator, removeFeed,
    readFeedCache, saveFeedCache, clearCache, getCatalog, saveCatalog, close });
}
