import { createHash, randomUUID } from 'node:crypto';
import { parse as parseDevalue } from 'devalue';
import { fail } from './civitai-client.mjs';
import { collectionImageSource } from './civitai-collections.mjs';
import { createCurateProvider } from './civitai-curate-provider.mjs';
import { curateImageReferences } from './civitai-curate-images.mjs';
import { requireContentRatings, mediaAllowed, normalizeMediaRating } from './civitai-content-ratings.mjs';

const TTL = 10 * 60_000, FRESH_MS = 60_000, MAX_IMAGES = 100;
const title = 'Featured Images';
const positiveId = value => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
const route = (name, input) => '/api/trpc/homeBlock.' + name + '?input=' + encodeURIComponent(JSON.stringify({ json: input }));
const cancelled = signal => signal?.reason?.statusCode ? signal.reason : fail(499, 'The Featured Images request was cancelled.');
function sourceError(error) {
  const status = Number(error?.statusCode);
  if (status === 499 || status === 409) return fail(status, status === 499 ? 'The Featured Images request was cancelled.' : 'Civitai settings changed. Refresh Featured Images.');
  if (status === 401 || status === 403) return fail(status, 'Civitai did not allow Featured Images reading. Check the Civitai key and its read permission in Settings, then retry.');
  if (status === 429) return Object.assign(fail(429, 'Civitai is limiting Featured Images requests. Wait and retry.'), { retryAfterMs: Math.min(86400000, Math.max(1000, Number(error.retryAfterMs) || 1000)) });
  return fail(502, 'Civitai Featured Images is unavailable or its website response changed. Please retry later.');
}
function decode(raw) {
  const data = value => {
    if (typeof value === 'string') { try { return parseDevalue(value); } catch { throw sourceError({}); } }
    if (value && typeof value === 'object' && Object.hasOwn(value, 'json')) return value.json;
    throw sourceError({});
  };
  if (raw?.error) { const error = data(raw.error); throw sourceError({ statusCode: error?.data?.httpStatus }); }
  if (!raw?.result || !Object.hasOwn(raw.result, 'data')) throw sourceError({});
  return data(raw.result.data);
}

// Homepage data is intentionally separate from user registrations and custom
// feed rules. The website API can change; never substitute an ordinary feed.
export function createCivitaiFeatured({ client, normalizeImage, getContentRatings, detailsCache, getCacheIdentity = () => 'public' }) {
  if (typeof normalizeImage !== 'function') throw new TypeError('Featured Images requires an image normalizer.');
  const memory = new Map();
  const cache = detailsCache || { get: (id, key) => structuredClone(memory.get(key + ':' + id) || null),
    async put(image, key) { const id = key + ':' + image.id; memory.delete(id); while (memory.size >= 1000) memory.delete(memory.keys().next().value); memory.set(id, structuredClone(image)); }, async clear() { memory.clear(); }, async flush() {}, status: () => ({ error: null }) };
  const provider = createCurateProvider({ concurrency: 3, client: { async request(path, options) {
    const result = await client.request(path, { ...options, limit: 6 * 1024 * 1024 });
    if (path.startsWith('/api/v1/images?')) {
      if (!Array.isArray(result?.items) || result.items.length > 1 || result.items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw sourceError({});
      return result;
    }
    return decode(result);
  } } });
  const snapshots = new Map(), cursors = new Map(), syncPages = new Map(), tasks = new Map(), active = new Set();
  let latest = null, generation = 0, closed = false, resetting = null, closing = null, providerScope = '', running = 0, queue = [], cacheWriteError = false, cooldownUntil = 0, lastCredentialIdentity = String(getCacheIdentity() || 'public');
  const ratings = () => getContentRatings ? { ...requireContentRatings(getContentRatings()) } : { mask: 1, revision: 0 };
  const identity = () => String(getCacheIdentity() || 'public');
  const scope = prefs => JSON.stringify([prefs.mask, prefs.revision, identity()]);
  const policyKey = prefs => createHash('sha256').update(JSON.stringify([prefs.mask, identity()])).digest('hex');
  const check = (signal, started, prefs, startedScope = scope(prefs)) => {
    if (signal?.aborted) throw cancelled(signal);
    if (closed) throw fail(499, 'The Featured Images service is closing.');
    if (started !== generation || startedScope !== scope(ratings())) throw fail(409, 'Civitai settings changed. Refresh Featured Images.');
  };
  const taskKey = (id, startedScope) => startedScope + ':' + id;
  function getCached(id, prefs) {
    try { const image = cache.get(id, policyKey(prefs)); return image && mediaAllowed(image, prefs.mask) ? image : null; }
    catch { cacheWriteError = true; return null; }
  }
  function enriched(original, detail, collectionId) {
    return { ...original, ...detail, previewUrl: original.previewUrl || detail.previewUrl,
      width: detail.width || original.width, height: detail.height || original.height,
      resources: curateImageReferences({ resources: [...(original.resources || []), ...(detail.resources || [])] }),
      reasons: [{ kind: 'featured', label: title, evidence: collectionId }], enrichmentStatus: 'complete' };
  }
  function applyCached(snapshot) {
    snapshot.items = snapshot.items.map(item => {
      const detail = getCached(item.id, snapshot.prefs);
      if (!detail) return item;
      snapshot.details.add(item.id); return enriched(item, detail, snapshot.source.collectionId);
    });
  }
  function publish(task, detail) {
    for (const snapshot of snapshots.values()) if (snapshot.scope === task.scope && snapshot.items.some(item => item.id === task.imageId)) {
      snapshot.items = snapshot.items.map(item => item.id === task.imageId ? enriched(item, detail, snapshot.source.collectionId) : item);
      snapshot.details.add(task.imageId);
    }
  }
  function prune() {
    for (const [key, value] of snapshots) if (value.expires <= Date.now()) snapshots.delete(key);
    for (const [key, value] of cursors) if (!snapshots.has(value.snapshotId)) cursors.delete(key);
    for (const [key, value] of syncPages) if (!snapshots.has(value.snapshotId)) syncPages.delete(key);
    for (const [key, task] of tasks) if (!['queued', 'running'].includes(task.state) && task.expires <= Date.now()) tasks.delete(key);
    if (latest && !snapshots.has(latest.id)) latest = null;
  }
  function options(input) {
    if (Object.keys(input).some(key => !['limit', 'cursor', 'refresh'].includes(key))) throw fail(400, 'Choose only a Featured Images page, limit and refresh option.');
    const limit = input.limit ?? 24;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw fail(400, 'Choose between 1 and 50 Featured Images.');
    if (input.refresh !== undefined && typeof input.refresh !== 'boolean') throw fail(400, 'Refresh must be a boolean.');
    if (input.cursor !== undefined && input.cursor !== null && (typeof input.cursor !== 'string' || !/^featured_[a-f0-9-]{36}$/.test(input.cursor))) throw fail(400, 'Use a Featured Images page cursor.');
    if (input.cursor && input.refresh) throw fail(400, 'Refresh Featured Images from the first page.');
    return { limit, cursor: input.cursor || null, refresh: input.refresh === true };
  }
  function noteCooldown(error) {
    if (error?.statusCode === 429) cooldownUntil = Math.max(cooldownUntil, Date.now() + (Number.isFinite(error.retryAfterMs) && error.retryAfterMs > 0 ? Math.min(86400000, Math.max(1000, error.retryAfterMs)) : 1000));
  }
  const cooldownError = () => Object.assign(fail(429, 'Civitai is limiting Featured Images requests. Wait and retry.'), { retryAfterMs: Math.max(1, cooldownUntil - Date.now()) });
  function rejectTask(task, error) {
    if (['complete', 'failed'].includes(task.state)) return;
    noteCooldown(error);
    task.state = 'failed'; task.error = error?.statusCode === 404 ? fail(404, 'The selected Featured image is unavailable under current content settings.') : sourceError(error); task.retryAt = task.error.statusCode === 429 ? Date.now() + task.error.retryAfterMs : 0;
    task.expires = Date.now() + TTL; task.reject(task.error);
  }
  function haltBackground(error) {
    const pending = queue; queue = [];
    for (const task of pending) { task.controller.abort(error); rejectTask(task, error); }
    for (const task of tasks.values()) if (task.state === 'running') task.controller.abort(error);
  }
  async function readDetail(task) {
    const { imageId, prefs, started, scope: startedScope, controller } = task, signal = controller.signal;
    check(signal, started, prefs, startedScope);
    const params = new URLSearchParams({ imageId: String(imageId), limit: '1', type: 'image', withMeta: 'true', browsingLevel: String(prefs.mask) });
    const result = await provider.request('/api/v1/images?' + params, { signal });
    check(signal, started, prefs, startedScope);
    const raw = result.items[0];
    if (!raw || raw.id !== imageId || raw.type && raw.type !== 'image' || !mediaAllowed(raw, prefs.mask)) throw fail(404, 'The selected image is unavailable under current content settings.');
    const source = collectionImageSource(raw), normalized = source && normalizeImage(source);
    if (!normalized) throw fail(404, 'The selected image is unavailable under current content settings.');
    const originals = [...snapshots.values()].filter(snapshot => snapshot.scope === startedScope).flatMap(snapshot => snapshot.items.filter(item => item.id === imageId));
    // An omitted detail field is not evidence that previously supplied public
    // generation data disappeared. An explicit `none` response stays distinct.
    const supplied = originals.find(item => item.metadataStatus === 'present');
    if (normalized.metadataStatus === 'unknown' && supplied) {
      normalized.prompt = supplied.prompt || normalized.prompt; normalized.negativePrompt = supplied.negativePrompt || normalized.negativePrompt;
      normalized.meta = { ...supplied.meta, ...normalized.meta }; normalized.metadataStatus = 'present';
      normalized.promptTruncated = supplied.promptTruncated || normalized.promptTruncated;
    }
    normalized.resources = curateImageReferences({ resources: [...originals.flatMap(item => item.resources || []), ...(normalized.resources || [])] });
    normalized.contentRating = normalizeMediaRating(raw);
    if (!normalized.resources.length && typeof client.imageResources === 'function') {
      try {
        const references = await client.imageResources(imageId, { signal }); check(signal, started, prefs, startedScope);
        if (!Array.isArray(references) || references.length > 100 || references.some(item => !item || !positiveId(item.modelId) || !positiveId(item.versionId || item.modelVersionId) || item.imageId !== undefined && item.imageId !== imageId)) throw sourceError({});
        normalized.resources = curateImageReferences({ resources: references }); normalized.modelLinksStatus = 'complete';
      } catch (error) {
        check(signal, started, prefs, startedScope); normalized.modelLinksStatus = 'unconfirmed'; noteCooldown(error);
        if ([401, 403, 429].includes(error.statusCode)) {
          const pending = queue; queue = [];
          for (const queued of pending) { queued.controller.abort(error); rejectTask(queued, error); }
        }
      }
    } else normalized.modelLinksStatus = 'complete';
    check(signal, started, prefs, startedScope);
    try { await cache.put(normalized, task.policyKey); cacheWriteError = false; } catch { cacheWriteError = true; }
    check(signal, started, prefs, startedScope); publish(task, normalized);
    return normalized;
  }
  function pump() {
    while (!closed && !resetting && running < 3 && queue.length) {
      const task = queue.shift(); if (task.state !== 'queued') continue;
      task.state = 'running'; running++;
      Promise.resolve().then(() => readDetail(task)).then(detail => {
        task.state = 'complete'; task.value = detail; task.expires = Date.now() + TTL; task.resolve(detail);
      }, error => {
        rejectTask(task, error);
        if ([401, 403, 429].includes(error.statusCode)) { const pending = queue; queue = []; for (const queued of pending) { queued.controller.abort(error); rejectTask(queued, error); } }
      }).finally(() => { running--; pump(); });
    }
  }
  function ensureTask(snapshot, imageId, retry = false) {
    const key = taskKey(imageId, snapshot.scope), existing = tasks.get(key);
    if (existing && !(retry && existing.state === 'failed' && existing.retryAt <= Date.now())) { if (existing.state === 'complete' && existing.value) publish(existing, existing.value); return existing; }
    while (tasks.size >= 512) { const terminal = [...tasks].find(([, task]) => ['complete', 'failed'].includes(task.state)); if (!terminal) throw fail(503, 'Several Featured Images pages are already synchronizing.'); tasks.delete(terminal[0]); }
    let resolveTask, reject;
    const task = { imageId, scope: snapshot.scope, policyKey: policyKey(snapshot.prefs), prefs: snapshot.prefs, started: generation,
      state: 'queued', controller: new AbortController(), expires: Date.now() + TTL, promise: new Promise((resolve, failTask) => { resolveTask = resolve; reject = failTask; }), resolve: null, reject: null };
    task.resolve = resolveTask; task.reject = reject; task.promise.catch(() => {});
    tasks.set(key, task);
    if (cooldownUntil > Date.now()) rejectTask(task, cooldownError());
    else if (queue.length >= 200) rejectTask(task, fail(503, 'Several Featured Images pages are already synchronizing.'));
    else { queue.push(task); pump(); }
    return task;
  }
  function page(snapshot, offset, limit, cached = true, schedule = false, retry = false) {
    applyCached(snapshot);
    const selected = snapshot.items.slice(offset, offset + limit);
    if (schedule) for (const item of selected) if (!snapshot.details.has(item.id)) ensureTask(snapshot, item.id, retry);
    let nextCursor = null;
    if (offset + limit < snapshot.items.length) {
      nextCursor = [...cursors].find(([, value]) => value.snapshotId === snapshot.id && value.offset === offset + limit && value.limit === limit)?.[0];
      if (!nextCursor) {
        nextCursor = 'featured_' + randomUUID();
        while (cursors.size >= 64) cursors.delete(cursors.keys().next().value);
        cursors.set(nextCursor, { snapshotId: snapshot.id, offset: offset + limit, limit });
      }
    }
    let syncId = [...syncPages].find(([, value]) => value.snapshotId === snapshot.id && value.offset === offset && value.limit === limit)?.[0];
    if (!syncId) {
      syncId = 'featured_sync_' + randomUUID();
      while (syncPages.size >= 64) syncPages.delete(syncPages.keys().next().value);
      syncPages.set(syncId, { snapshotId: snapshot.id, offset, limit });
    }
    const items = snapshot.items.slice(offset, offset + limit).map(item => {
      const task = tasks.get(taskKey(item.id, snapshot.scope));
      const state = snapshot.details.has(item.id) ? 'complete' : task?.state === 'failed' ? 'failed' : 'pending';
      return { ...item, enrichmentStatus: state };
    });
    const completed = items.filter(item => item.enrichmentStatus === 'complete').length, failed = items.filter(item => item.enrichmentStatus === 'failed').length, pending = items.length - completed - failed;
    const working = items.some(item => ['queued', 'running'].includes(tasks.get(taskKey(item.id, snapshot.scope))?.state));
    return { items, nextCursor, syncId, source: snapshot.source, cached, stale: false,
      enrichment: { status: pending ? working ? 'running' : 'idle' : failed ? 'partial' : 'complete', pending, completed, total: items.length, failed, cacheError: cacheWriteError || Boolean(cache.status?.().error) },
      at: snapshot.at, contentRatingsRevision: snapshot.prefs.revision, browsingLevel: snapshot.prefs.mask };
  }
  async function load(prefs, signal, started, refresh, startedScope) {
    const blocks = await provider.request(route('getSystemHomeBlocks', {}), { signal, refresh });
    check(signal, started, prefs, startedScope);
    if (!Array.isArray(blocks) || blocks.length > 100) throw sourceError({});
    const candidates = blocks.filter(block => block?.userId === -1 && block.type === 'Collection' && block.metadata?.title === title && positiveId(block.id) && positiveId(block.metadata?.collection?.id));
    if (candidates.length !== 1) throw sourceError({});
    const selected = candidates[0], collectionId = selected.metadata.collection.id;
    const block = await provider.request(route('getHomeBlock', { id: selected.id }), { signal, refresh });
    check(signal, started, prefs, startedScope);
    if (block?.id !== selected.id || block.userId !== -1 || block.type !== 'Collection' || block.metadata?.title !== title || block.metadata?.collection?.id !== collectionId || block.collection?.id !== collectionId || !Array.isArray(block.collection.items) || block.collection.items.length > MAX_IMAGES) throw sourceError({});
    const items = [], seen = new Set();
    for (const entry of block.collection.items) {
      if (entry?.type !== 'image' || !mediaAllowed(entry.data, prefs.mask)) continue;
      const raw = collectionImageSource(entry.data); if (!raw || seen.has(raw.id)) continue;
      if (raw.meta === null) delete raw.meta;
      const image = normalizeImage(raw); if (!image) continue;
      seen.add(raw.id); items.push({ ...image, contentRating: normalizeMediaRating(raw), reasons: [{ kind: 'featured', label: title, evidence: collectionId }] });
    }
    check(signal, started, prefs, startedScope);
    const snapshot = { id: randomUUID(), source: { title, blockId: selected.id, collectionId }, items, details: new Set(), prefs, scope: startedScope,
      at: new Date().toISOString(), freshUntil: Date.now() + FRESH_MS, expires: Date.now() + TTL };
    applyCached(snapshot);
    while (snapshots.size >= 4) snapshots.delete(snapshots.keys().next().value);
    snapshots.set(snapshot.id, snapshot); latest = snapshot; prune(); return snapshot;
  }
  function operation(action) {
    return (input = {}, opts = {}) => {
      try {
        if (closed || resetting) throw fail(503, 'Featured Images is stopping or its settings are changing. Retry shortly.');
        if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail(400, 'Provide a Featured Images request object.');
        if (!opts || typeof opts !== 'object' || Array.isArray(opts) || opts.signal !== undefined && !(opts.signal instanceof AbortSignal)) throw fail(400, 'The Featured Images cancellation signal is invalid.');
        if (active.size >= 8) throw fail(503, 'Featured Images already has several pending requests. Retry shortly.');
        const controller = new AbortController(), signal = opts.signal ? AbortSignal.any([controller.signal, opts.signal]) : controller.signal;
        const prefs = ratings(), started = generation, startedScope = scope(prefs), snapshot = structuredClone(input), record = { controller, promise: null };
        if (providerScope !== startedScope) { if (lastCredentialIdentity !== identity()) { cooldownUntil = 0; lastCredentialIdentity = identity(); } haltBackground(fail(409, 'Civitai settings changed.')); tasks.clear(); provider.clear(); snapshots.clear(); cursors.clear(); syncPages.clear(); latest = null; providerScope = startedScope; }
        record.promise = Promise.resolve().then(() => { check(signal, started, prefs, startedScope); prune(); return action(snapshot, { signal, started, prefs, startedScope }); }).then(result => { check(signal, started, prefs, startedScope); return structuredClone(result); });
        active.add(record); void record.promise.finally(() => active.delete(record)).catch(() => {}); return record.promise;
      } catch (error) { return Promise.reject(error); }
    };
  }
  const operations = Object.freeze({
    query: operation(async (input, { signal, started, prefs, startedScope }) => {
      const { limit, cursor, refresh } = options(input);
      if (cursor) {
        const held = cursors.get(cursor), snapshot = held && snapshots.get(held.snapshotId);
        if (!held || !snapshot || held.limit !== limit || snapshot.scope !== startedScope) throw fail(409, 'This Featured Images page expired or its criteria changed. Refresh from the first page.');
        return page(snapshot, held.offset, limit, true, true);
      }
      const cached = latest?.scope === startedScope ? latest : null;
      if (!refresh && cached && cached.freshUntil > Date.now()) return page(cached, 0, limit, true, true);
      if (cooldownUntil > Date.now()) { const error = cooldownError(); if (cached) return { ...page(cached, 0, limit), stale: true, error: error.message, errorStatus: 429 }; throw error; }
      try { return page(await load(prefs, signal, started, refresh, startedScope), 0, limit, false, true, refresh); }
      catch (error) {
        check(signal, started, prefs, startedScope); noteCooldown(error); const safe = sourceError(error);
        if (cached && [401, 403, 429, 502, 503, 504].includes(safe.statusCode)) return { ...page(cached, 0, limit), stale: true, error: safe.message, errorStatus: safe.statusCode };
        throw safe;
      }
    }),
    readCache: operation(input => {
      const { limit, cursor, refresh } = options(input);
      if (cursor || refresh) throw fail(400, 'Read the first cached Featured Images page without refresh.');
      return { result: latest ? page(latest, 0, limit) : null };
    }),
    sync: operation((input, { startedScope }) => {
      if (Object.keys(input).some(key => key !== 'syncId') || typeof input.syncId !== 'string' || !/^featured_sync_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.syncId)) throw fail(400, 'Use a Featured Images synchronization ID.');
      const held = syncPages.get(input.syncId), snapshot = held && snapshots.get(held.snapshotId);
      if (!held || !snapshot || snapshot.scope !== startedScope) throw fail(409, 'This Featured Images page expired or its criteria changed. Refresh from the first page.');
      return page(snapshot, held.offset, held.limit);
    }),
    image: operation(async (input, { signal, started, prefs, startedScope }) => {
      if (Object.keys(input).some(key => key !== 'imageId') || !positiveId(input.imageId)) throw fail(400, 'Choose an exact Featured image ID.');
      const snapshot = [...snapshots.values()].reverse().find(value => value.scope === startedScope && value.items.some(image => image.id === input.imageId));
      if (!snapshot) throw fail(404, 'This Featured image is no longer in the current source. Refresh Featured Images.');
      applyCached(snapshot);
      if (snapshot.details.has(input.imageId)) return { image: snapshot.items.find(image => image.id === input.imageId) };
      const task = ensureTask(snapshot, input.imageId, true);
      let abort;
      try {
        await Promise.race([task.promise, new Promise((resolve, reject) => { abort = () => reject(cancelled(signal)); signal.addEventListener('abort', abort, { once: true }); if (signal.aborted) abort(); })]);
      } finally { signal.removeEventListener('abort', abort); }
      check(signal, started, prefs, startedScope);
      if (snapshots.get(snapshot.id) !== snapshot || snapshot.expires <= Date.now()) throw fail(409, 'This Featured image page expired. Refresh Featured Images.');
      return { image: snapshot.items.find(image => image.id === input.imageId) };
    }),
  });
  function resetProviderCache() {
    if (closed) return Promise.reject(fail(503, 'The Featured Images service is closing.'));
    if (resetting) return resetting;
    generation++; const error = fail(409, 'Civitai settings changed. Refresh Featured Images.'); haltBackground(error);
    const pending = [...tasks.values()].map(task => task.promise); tasks.clear(); snapshots.clear(); cursors.clear(); syncPages.clear(); latest = null; providerScope = ''; provider.clear();
    for (const record of active) record.controller.abort(error);
    resetting = Promise.allSettled([...pending, ...[...active].map(record => record.promise)]).then(() => cache.clear()).then(() => { cacheWriteError = false; }).finally(() => { resetting = null; pump(); });
    return resetting;
  }
  function close() {
    if (closing) return closing;
    closed = true; generation++; haltBackground(fail(499, 'The Featured Images service is closing.')); provider.close();
    const pending = [...tasks.values()].map(task => task.promise); tasks.clear(); snapshots.clear(); cursors.clear(); syncPages.clear(); latest = null;
    for (const record of active) record.controller.abort(fail(499, 'The Featured Images service is closing.'));
    closing = Promise.allSettled([...pending, ...[...active].map(record => record.promise)]).then(() => cache.flush()); return closing;
  }
  return { operations, resetProviderCache, close };
}
