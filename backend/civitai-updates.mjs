import { fail } from './civitai-client.mjs';
import { createUpdatesLibrary, UPDATE_SOURCES, UPDATE_TTL, UPDATE_ARTICLE_REVISION, updateBucket, updateTime, cleanUpdateText, validUpdateId, updateProviderError } from './civitai-updates-library.mjs';
import { createUpdatesProvider, assertUpdatesActive, waitForUpdate } from './civitai-updates-provider.mjs';
import { createUpdatesMedia } from './civitai-updates-media.mjs';
import { createUpdatesHttpHandler } from './civitai-updates-http.mjs';

const plainObject = value => value && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const UpdatesAbortController = AbortController;

export async function createCivitaiUpdatesService({ dataDir, fetchImpl = fetch, getContentRatings } = {}) {
  const library = await createUpdatesLibrary({ dataDir, getContentRatings }), controller = new UpdatesAbortController();
  try {
    const provider = createUpdatesProvider({ fetchImpl, signal: controller.signal });
    const media = await createUpdatesMedia({ db: library.db, mediaDir: library.mediaDir, fetchImpl, signal: controller.signal });
    const running = new Map(), details = new Map(), active = new Set();
    let closing = false, closePromise, archiveTask = null, archivePending = 0, archiveErrors = 0;
    const snapshot = input => library.snapshot(input, { running, archivePending, archiveErrors });
    function refreshFeed(id, force) {
      if (running.has(id)) return running.get(id);
      const feed = library.readFeed(id);
      if (!force && !feed.error && feed.observedAt && (id !== 'articles' || feed.articleRevision === UPDATE_ARTICLE_REVISION) && Date.now() - Date.parse(feed.observedAt) < UPDATE_TTL) return Promise.resolve();
      const task = Promise.resolve().then(async () => {
        try {
          assertUpdatesActive(controller.signal); library.saveFeed({ ...feed, attemptedAt: updateTime() });
          const result = await provider.feed(id); assertUpdatesActive(controller.signal); library.commitFeed(feed, result);
        } catch (error) {
          assertUpdatesActive(controller.signal);
          library.saveFeed({ ...library.readFeed(id), attemptedAt: updateTime(), error: cleanUpdateText(error.message) });
        }
      }).finally(() => running.delete(id));
      running.set(id, task); void task.catch(() => {}); return task;
    }
    function detail(source, id, force = false) {
      if (!UPDATE_SOURCES.includes(source) || !validUpdateId(id)) return Promise.reject(fail(400, 'Invalid Updates identity.'));
      const current = library.readItem(source, id);
      if (!current || current.source !== source) return Promise.reject(fail(404, 'This update is not in the saved catalog.'));
      if (source === 'changelog' || !force && current.bodyCached && current.bodyUpdatedAt === current.updatedAt)
        return Promise.resolve({ item: current, cached: true, warning: '' });
      const key = updateBucket(source) + ':' + id;
      if (details.has(key)) return details.get(key);
      const task = Promise.resolve().then(async () => {
        try {
          const result = await provider.article(id, source), item = result.item;
          assertUpdatesActive(controller.signal); const latest = library.readItem(source, id);
          if (item.id !== id || item.source !== source) throw updateProviderError('the article detail did not match its request.');
          if (!latest || latest.source !== source) throw fail(409, 'The update changed in the catalog. Select it again.');
          if (item.author !== latest.author) throw updateProviderError('the article author did not match the saved catalog.');
          if (item.updatedAt !== latest.updatedAt) throw updateProviderError('the article body does not match the latest catalog revision. Refresh the feeds to check again.');
          library.commitDetail(latest, result); return { item: library.readItem(source, id), cached: false, warning: '' };
        } catch (error) {
          assertUpdatesActive(controller.signal); const fallback = library.readItem(source, id);
          if (fallback?.source === source && fallback.bodyCached) return { item: fallback, cached: true, warning: cleanUpdateText(error.message) };
          throw error;
        }
      }).finally(() => details.delete(key));
      details.set(key, task); void task.catch(() => {}); return task;
    }
    const pendingArticles = () => library.allItems().filter(item => updateBucket(item.source) === 'articles' && (!item.bodyCached || item.bodyUpdatedAt !== item.updatedAt));
    function archiveArticles() {
      if (archiveTask || closing || !pendingArticles().length) return;
      archiveErrors = 0; const attempted = new Set();
      archiveTask = Promise.resolve().then(async () => {
        // Re-read pending revisions so a feed refreshed during body archiving
        // does not leave its new articles permanently unvisited.
        for (let count = 0; count < 240 && !closing; count++) {
          const pending = pendingArticles().filter(item => !attempted.has(item.id + ':' + item.updatedAt));
          archivePending = pending.length; const item = pending[0]; if (!item) break;
          attempted.add(item.id + ':' + item.updatedAt);
          try { const result = await detail(item.source, item.id); if (result.warning) archiveErrors++; }
          catch (error) { if (!closing) archiveErrors++; if ([429, 503, 499].includes(error.statusCode)) break; }
        }
      }).catch(() => { if (!closing) archiveErrors++; }).finally(() => { archivePending = 0; archiveTask = null; });
      archivePending = pendingArticles().length;
    }
    async function refresh(input) {
      const source = input.source || 'all';
      if (!['all', 'articles', ...UPDATE_SOURCES].includes(source) || input.force !== undefined && typeof input.force !== 'boolean') throw fail(400, 'Invalid Updates source or refresh option.');
      const ids = source === 'all' ? ['changelog', 'articles'] : [updateBucket(source)];
      await Promise.all(ids.map(id => refreshFeed(id, input.force === true))); assertUpdatesActive(controller.signal);
      if (ids.includes('articles') && !library.readFeed('articles').error) archiveArticles();
      return snapshot(input.view === 'summary' ? { view: 'summary' } : {});
    }
    function operation(work, file = false) {
      return (value = {}, options = {}) => {
        if (closing) return Promise.reject(fail(503, 'The Updates service is stopping.'));
        let input, signal;
        try {
          if (!plainObject(value) || !plainObject(options) || options.signal !== undefined && !(options.signal instanceof AbortSignal)) throw fail(400, 'Provide an Updates action object and valid cancellation options.');
          input = structuredClone(value); signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
          assertUpdatesActive(signal);
        } catch (error) { return Promise.reject(error.statusCode ? error : fail(400, 'Provide a copyable Updates action object.')); }
        // The owned cache task outlives a disconnected viewer. Only stop()
        // cancels its provider work and prevents a late cache commit.
        const owned = Promise.resolve().then(async () => {
          assertUpdatesActive(signal); const result = await work(input);
          if (file && signal.aborted) { await result.handle.close(); assertUpdatesActive(signal); }
          return file ? result : structuredClone(result);
        });
        active.add(owned); void owned.finally(() => active.delete(owned)).catch(() => {});
        return waitForUpdate(owned, signal, file ? result => result.handle.close() : undefined);
      };
    }
    const read = async (input, force) => { const result = await detail(input.source, input.id, force); return { ...result, item: library.project(result.item) }; };
    const readCached = input => {
      if (!UPDATE_SOURCES.includes(input.source) || !validUpdateId(input.id)) throw fail(400, 'Invalid Updates identity.');
      const item = library.readItem(input.source, input.id);
      if (!item || item.source !== input.source) throw fail(404, 'This update is not in the saved catalog.');
      return { item: library.project(item), cached: true, warning: '' };
    };
    const operations = Object.freeze({ listUpdates: operation(snapshot), refreshUpdates: operation(refresh),
      getCachedUpdate: operation(readCached), getUpdate: operation(input => read(input, false)), refreshUpdate: operation(input => read(input, true)), openMedia: operation(input => media.open(input.mediaId), true) });
    const handle = createUpdatesHttpHandler(operations);
    function stop() { if (!closing) { closing = true; controller.abort(); } }
    function close() {
      if (!closePromise) { stop(); closePromise = (async () => {
        await Promise.allSettled([...active, ...running.values(), ...details.values(), media.drain(), ...(archiveTask ? [archiveTask] : [])]); library.close();
      })(); } return closePromise;
    }
    return { operations, handle, stop, close };
  } catch (error) { controller.abort(); library.close(); throw error; }
}
