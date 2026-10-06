import { randomUUID } from 'node:crypto';
import { fail } from './civitai-client.mjs';
import { createCurateProvider } from './civitai-curate-provider.mjs';
import { createCurateBuffers } from './civitai-curate-buffers.mjs';
import { requireContentRatings, mediaAllowed } from './civitai-content-ratings.mjs';
import { curateStoredQueryRules } from './civitai-curate-query-input.mjs';

const TTL = 10 * 60_000, MAX_DURATION = 15 * 60_000;
const abortError = signal => signal.reason?.statusCode ? signal.reason : fail(499, 'The feed request was cancelled.');
const streamCount = rules => Math.max(1, rules.creators.length) * Math.max(1, rules.resources.length) * Math.max(1, rules.baseModels.length);
function selectorAt(rules, index) {
  const bases = Math.max(1, rules.baseModels.length), resources = Math.max(1, rules.resources.length);
  return { creator: rules.creators[Math.floor(index / (bases * resources))] || null, resource: rules.resources[Math.floor(index / bases) % resources] || null, baseModel: rules.baseModels[index % bases] || '' };
}
const mergeReasons = (a, b) => [...new Map([...a, ...b].map(reason => [JSON.stringify(reason), reason])).values()];

export async function createCurateQueries({ dataDir, client, normalizeRules, image, getFeed, getCache, saveCache, getContentRatings }) {
  const buffers = await createCurateBuffers({ dataDir });
  const provider = createCurateProvider({ client: { async request(...args) { const result = await client.request(...args); if (!Array.isArray(result.items) || result.items.length > 100) throw fail(502, 'Civitai returned an invalid image page.'); return result; } } });
  const sessions = new Map(), jobs = new Map(), active = new Set();
  let closed = false, resetting = null, providerRatingScope = '';
  const ratings = () => getContentRatings ? { ...requireContentRatings(getContentRatings()) } : null;
  const ratingScope = prefs => prefs ? JSON.stringify([prefs.revision, prefs.mask]) : '';
  async function releaseSession(key) { sessions.delete(key); await buffers.release(key); }
  async function prune() {
    for (const [key, session] of sessions) if (session.expires < Date.now() && !session.inUse) await releaseSession(key);
    for (const [key, job] of jobs) if (job.status !== 'running' && job.expires < Date.now()) jobs.delete(key);
  }
  const timer = setInterval(() => { void prune().catch(() => {}); }, 60_000); timer.unref();
  const snapshot = job => {
    if (ratingScope(ratings()) !== job.ratingScope) { job.controller.abort(fail(409, 'Content ratings changed. Refresh the feed.')); delete job.result; throw fail(409, 'Content ratings changed. Refresh the feed.'); }
    return structuredClone({ jobId: job.id, status: job.status, progress: job.progress, ...(job.result ? { result: job.result } : {}), ...(job.error ? { error: job.error, errorStatus: job.errorStatus } : {}) });
  };

  function summarySnapshot(job) {
    if (!job?.mcp) throw fail(404, 'This Curate query receipt is unavailable.');
    if (job.feedId) {
      let current;
      try { current = getFeed(job.feedId); } catch { /* Removed feeds invalidate their retained receipts. */ }
      if (current?.revision !== job.feedRevision) throw fail(409, 'The saved feed changed. Start a query using its current revision.');
    }
    return {
      ...snapshot(job),
      requestId: job.requestId,
      cancelRequested: job.cancelRequested === true,
      canCancel: job.status === 'running' && !job.controller.signal.aborted,
      expiresAt: job.status === 'running' ? null : new Date(job.expires).toISOString(),
    };
  }

  function createJob(body, { id = 'query_' + randomUUID(), mcp = false, intent = '', prefs = ratings() } = {}) {
    const job = {
      id, mcp, intent,
      requestId: mcp ? body.requestId : undefined,
      feedId: mcp ? body.feedId : undefined,
      feedRevision: mcp ? body.feedRevision : undefined,
      cancelRequested: false,
      ratingScope: ratingScope(prefs),
      status: 'running',
      progress: { completed: 0, total: 0 },
      controller: new AbortController(),
      expires: Date.now() + TTL,
    };
    jobs.set(job.id, job);
    job.promise = query(structuredClone(body), {
      signal: job.controller.signal,
      reservationId: mcp ? id : undefined,
      onProgress(progress, result) {
        if (job.status !== 'running') return;
        job.progress = progress;
        if (result) job.result = result;
      },
    }).then(result => {
      if (job.status !== 'running') return;
      job.status = 'done';
      job.result = result;
      job.expires = Date.now() + TTL;
    }, error => {
      // An explicit cancellation is a terminal receipt even if the provider
      // resolves later. Its requested status does not claim provider completion.
      if (job.cancelRequested) return;
      job.status = 'failed';
      job.error = error.message;
      job.errorStatus = error.statusCode || 503;
      delete job.result;
      job.expires = Date.now() + TTL;
    });
    return job;
  }

  function cancelJob(job) {
    if (job.status === 'running') {
      job.cancelRequested = true;
      job.status = 'failed';
      job.error = 'The feed request was cancelled.';
      job.errorStatus = 499;
      job.expires = Date.now() + TTL;
      delete job.result;
      job.controller.abort(fail(499, job.error));
    }
  }

  function admitJob() {
    if (closed || resetting) throw fail(503, 'Civitai settings are changing. Retry the feed shortly.');
    if (active.size >= 8 || [...jobs.values()].filter(job => job.status === 'running').length >= 8) {
      throw fail(503, 'Several feeds are already loading. Cancel one or wait for it to finish.');
    }
    while (jobs.size >= 32) {
      const key = [...jobs].find(([, job]) => job.status !== 'running')?.[0];
      if (!key) throw fail(503, 'Several feeds are already loading. Retry shortly.');
      jobs.delete(key);
    }
  }

  async function startSummary(body) {
    await prune();
    if (closed || resetting) throw fail(503, 'Civitai settings are changing. Retry the feed shortly.');
    const prefs = ratings();
    const intent = JSON.stringify([body, ratingScope(prefs)]);
    const id = 'query_' + body.requestId;
    const previous = jobs.get(id);
    if (previous) {
      if (!previous.mcp || previous.intent !== intent) throw fail(409, 'This Curate request ID already belongs to another query intent.');
      return { ...summarySnapshot(previous), reused: true };
    }
    const feed = body.feedId ? getFeed(body.feedId) : null;
    if (feed) {
      if (feed.revision !== body.feedRevision) throw fail(409, 'The saved feed revision changed.');
      curateStoredQueryRules(feed.rules);
    }
    const rules = feed?.rules || body.rules;
    const mature = prefs ? prefs.mask !== 1 : feed ? feed.mature : false;
    const signature = JSON.stringify([feed?.id || '', feed?.revision || 0, rules, mature,
      ...(prefs ? [prefs.revision, prefs.mask] : [])]);
    const cursor = body.cursor ? sessions.get(body.cursor) : null;
    if (body.cursor && (!cursor || cursor.signature !== signature || cursor.inUse || cursor.admissionId)) {
      throw fail(409, 'The query page changed or is already loading.');
    }
    admitJob();
    if (cursor) cursor.admissionId = id;
    const job = createJob(body, { id, mcp: true, intent, prefs });
    void job.promise.finally(() => {
      if (cursor?.admissionId === id) delete cursor.admissionId;
    });
    return { ...summarySnapshot(job), reused: false };
  }

  async function query(body, { signal: outerSignal, onProgress, reservationId } = {}) {
    if (closed || resetting) throw fail(503, 'Civitai settings are changing. Retry the feed shortly.');
    if (active.size >= 8) throw fail(503, 'Several feeds are already loading. Cancel one or wait for it to finish.');
    const prefs = ratings(), scope = ratingScope(prefs);
    if (providerRatingScope !== scope) { provider.clear(); providerRatingScope = scope; }
    const feed = body.feedId ? getFeed(body.feedId) : null, rules = feed?.rules || normalizeRules(body.rules), mature = prefs ? prefs.mask !== 1 : feed ? feed.mature : body.mature === true, limit = Number(body.limit || 24);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw fail(400, 'Choose between 1 and 50 feed results.');
    const signature = JSON.stringify([feed?.id || '', feed?.revision || 0, rules, mature, ...(prefs ? [prefs.revision, prefs.mask] : [])]), cursor = String(body.cursor || '');
    await prune();
    if (closed || resetting || active.size >= 8) throw fail(503, 'Several feeds are already loading or settings are changing. Retry shortly.');
    const original = cursor ? sessions.get(cursor) : null;
    if (cursor && (!/^curate_[a-f0-9-]{36}$/.test(cursor) || !original || original.signature !== signature)) throw fail(409, 'The feed or its page session changed. Refresh the feed.');
    if (original?.inUse || original?.admissionId && original.admissionId !== reservationId) throw fail(409, 'This page is already loading.');
    if (original) original.inUse = true;
    const controller = new AbortController(), signal = outerSignal ? AbortSignal.any([outerSignal, controller.signal]) : controller.signal;
    let finish;
    const operation = { controller, feedId: feed?.id, done: new Promise(resolve => { finish = resolve; }) }; active.add(operation);
    const timeout = setTimeout(() => controller.abort(fail(504, 'This feed took too long to load. Retry or narrow its filters.')), MAX_DURATION); timeout.unref();
    const owner = 'query_' + randomUUID();
    const session = original ? structuredClone(original) : { signature, streams: new Map(), seen: [], next: 0, expires: Date.now() + TTL };
    delete session.admissionId;
    const total = streamCount(rules), ordered = ['Newest', 'Oldest'].includes(rules.sort), localFilters = rules.includeTerms.length || rules.excludeTerms.length, perStream = localFilters ? 4 : limit;
    const used = new Map(), page = [], pageById = new Map(), seen = new Set(session.seen), completed = new Set(), preview = new Map();
    let requests = 0, scanned = 0, pendingCursor = null;
    const compare = (a, b) => (Date.parse(a.createdAt) - Date.parse(b.createdAt)) * (rules.sort === 'Newest' ? -1 : 1) || a.id - b.id;
    function check() { if (signal.aborted) throw abortError(signal); if (ratingScope(ratings()) !== scope) throw fail(409, 'Content ratings changed. Refresh the feed.'); if (feed) { let current; try { current = getFeed(feed.id); } catch { /* Removed feeds invalidate running work too. */ } if (current?.revision !== feed.revision) throw fail(409, 'The feed was edited while loading. Refresh to use its new rules.'); } }
    const streamAt = index => { if (!session.streams.has(index)) session.streams.set(index, { cursor: '', seenCursors: [''], buffer: null, offset: 0, length: 0, head: null, exhausted: false, pages: 0 }); return session.streams.get(index); };
    const canFetch = stream => !stream.exhausted && !stream.head && (used.get(stream) || 0) < perStream;
    const resultPage = (items, partial, nextCursor = null) => ({ items, nextCursor, partial, ...(prefs ? { contentRatingsRevision: prefs.revision, browsingLevel: prefs.mask } : {}), scannedCount: scanned, requestCount: requests, streamCount: total, ordering: ordered ? 'chronological' : total > 1 ? 'balanced' : 'provider', filteredLocally: Boolean(localFilters), stale: false, at: new Date().toISOString(), feedId: feed?.id || null, feedRevision: feed?.revision || null });
    function publish(items = []) {
      if (!onProgress) return;
      for (const item of items) if (!seen.has(item.id)) { const old = preview.get(item.id); preview.set(item.id, old ? { ...old, reasons: mergeReasons(old.reasons, item.reasons) } : item); }
      let candidates = [...preview.values()]; if (ordered) candidates.sort(compare);
      candidates = candidates.slice(0, limit); preview.clear(); for (const item of candidates) preview.set(item.id, item);
      onProgress({ completed: completed.size, total }, !cursor && candidates.length ? resultPage(candidates, true) : undefined);
    }
    async function fetchStream(index, stream) {
      check();
      const selector = selectorAt(rules, index), params = new URLSearchParams({ limit: String(Math.max(8, Math.ceil(limit / total))), type: 'image', withMeta: 'true', sort: rules.sort, period: rules.period, nsfw: mature ? 'true' : 'false' });
      if (prefs) { params.delete('nsfw'); params.set('browsingLevel', String(prefs.mask)); }
      if (selector.creator?.userId) params.set('userId', selector.creator.userId); else if (selector.creator?.username) params.set('username', selector.creator.username);
      if (selector.resource?.modelId) params.set('modelId', selector.resource.modelId); if (selector.resource?.modelVersionId) params.set('modelVersionId', selector.resource.modelVersionId); if (selector.baseModel) params.set('baseModels', selector.baseModel); if (stream.cursor) params.set('cursor', stream.cursor);
      const result = await provider.request('/api/v1/images?' + params, { signal, refresh: body.refresh === true }); check();
      const next = result.metadata?.nextCursor == null ? '' : String(result.metadata.nextCursor);
      if (next.length > 1024 || /[\u0000-\u001f]/.test(next) || next && stream.seenCursors.includes(next)) throw fail(502, 'Civitai repeated or returned an invalid page cursor.');
      const items = result.items.filter(raw => !prefs || mediaAllowed(raw, prefs.mask)).map(raw => image(raw, rules, selector)).filter(Boolean);
      scanned += result.items.length; requests++; used.set(stream, (used.get(stream) || 0) + 1);
      stream.buffer = items.length ? await buffers.put(items, owner) : null; stream.offset = 0; stream.length = items.length; stream.head = items.length ? { id: items[0].id, createdAt: items[0].createdAt } : null;
      stream.pages++; if (next) { stream.cursor = next; stream.seenCursors.push(next); } else stream.exhausted = true; if (stream.pages >= 256) stream.exhausted = true;
      publish(items);
    }
    async function heads() {
      let index = 0;
      const results = await Promise.allSettled(Array.from({ length: Math.min(4, total) }, async () => {
        try { while (index < total) {
          check(); const current = index++, stream = streamAt(current);
          while (canFetch(stream)) await fetchStream(current, stream);
          if (!completed.has(current)) { completed.add(current); publish(); }
        } } catch (error) { controller.abort(error); throw error; }
      }));
      const error = results.find(result => result.status === 'rejected'); if (error) throw controller.signal.aborted ? controller.signal.reason : error.reason;
    }
    async function consume(stream) {
      if (!stream.head) return false;
      const items = await buffers.read(stream.buffer), item = structuredClone(items[stream.offset++]);
      stream.head = stream.offset < stream.length ? { id: items[stream.offset].id, createdAt: items[stream.offset].createdAt } : null;
      if (!stream.head) stream.buffer = null;
      if (pageById.has(item.id)) { pageById.get(item.id).reasons = mergeReasons(pageById.get(item.id).reasons, item.reasons); return true; }
      if (seen.has(item.id)) return true;
      seen.add(item.id); page.push(item); pageById.set(item.id, item); return true;
    }
    try {
      await buffers.retain(owner, [...session.streams.values()].map(stream => stream.buffer));
      publish(); await heads();
      let idle = 0;
      while (page.length < limit && seen.size < 4096) {
        check();
        if (ordered) {
          await heads();
          if ([...session.streams.values()].some(stream => !stream.exhausted && !stream.head)) break;
          let best = null; for (const stream of session.streams.values()) if (stream.head && (!best || compare(stream.head, best.head) < 0)) best = stream;
          if (!best) break; await consume(best);
        } else {
          const index = session.next++ % total, stream = streamAt(index); let fetched = false;
          while (canFetch(stream)) { await fetchStream(index, stream); fetched = true; }
          const consumed = await consume(stream); idle = consumed || fetched ? 0 : idle + 1;
          if (idle >= total || ![...session.streams.values()].some(stream => stream.head || canFetch(stream))) break;
        }
      }
      check();
      const more = seen.size < 4096 && [...session.streams.values()].some(stream => stream.head || !stream.exhausted); let nextCursor = null;
      if (more) {
        while (sessions.size >= 64) { const key = [...sessions].find(([, value]) => !value.inUse)?.[0]; if (!key) throw fail(503, 'Several feed pages are loading. Try again shortly.'); await releaseSession(key); }
        nextCursor = 'curate_' + randomUUID(); pendingCursor = nextCursor; session.seen = [...seen]; session.expires = Date.now() + TTL; session.inUse = false;
        await buffers.retain(nextCursor, [...session.streams.values()].map(stream => stream.buffer)); sessions.set(nextCursor, session);
      }
      const result = resultPage(page, false, nextCursor);
      if (feed && !cursor) await saveCache(feed.id, { signature, result: { ...result, nextCursor: null } });
      check(); if (cursor) await releaseSession(cursor);
      onProgress?.({ completed: total, total }); return result;
    } catch (error) {
      const cancelled = outerSignal?.aborted || [409, 499, 504].includes(signal.reason?.statusCode);
      controller.abort(error); if (original) original.inUse = false;
      if (pendingCursor) await releaseSession(pendingCursor);
      const cached = feed && !cursor ? getCache(feed.id) : null;
      if (![409, 428, 499, 504].includes(error.statusCode) && !cancelled && ratingScope(ratings()) === scope && cached?.signature === signature) return { ...cached.result, items: cached.result.items.filter(raw => !prefs || mediaAllowed(raw, prefs.mask)).slice(0, limit), partial: false, nextCursor: null, stale: true, error: error.message };
      throw error;
    } finally { clearTimeout(timeout); try { await buffers.release(owner); } finally { active.delete(operation); finish(); } }
  }
  async function start(body) {
    await prune(); if (closed || resetting) throw fail(503, 'Civitai settings are changing. Retry the feed shortly.');
    const prefs = ratings();
    if ([...jobs.values()].filter(job => job.status === 'running').length >= 8) throw fail(503, 'Several feeds are already loading. Cancel one or wait for it to finish.');
    while (jobs.size >= 32) { const key = [...jobs].find(([, job]) => job.status !== 'running')?.[0]; if (!key) break; jobs.delete(key); }
    const job = createJob(body, { prefs });
    return snapshot(job);
  }
  return {
    query, start, startSummary,
    async getSummary(id) {
      await prune();
      return summarySnapshot(jobs.get(id));
    },
    async cancelSummary(id) {
      await prune();
      const job = jobs.get(id);
      summarySnapshot(job);
      cancelJob(job);
      return summarySnapshot(job);
    },
    async get(id) { await prune(); const job = jobs.get(id); if (!job) throw fail(404, 'This feed request expired. Refresh the feed.'); return snapshot(job); },
    async cancel(id) { const job = jobs.get(id); if (!job) throw fail(404, 'This feed request expired.'); cancelJob(job); return snapshot(job); },
    invalidateFeed(id) { for (const operation of active) if (operation.feedId === id) operation.controller.abort(fail(409, 'The feed was edited while loading. Refresh to use its new rules.')); },
    async resetProviderCache(afterClear) { if (resetting) return resetting; resetting = (async () => { for (const operation of active) operation.controller.abort(fail(409, 'Civitai settings changed. Refresh the feed.')); provider.clear(); await Promise.allSettled([...active].map(operation => operation.done)); for (const key of [...sessions.keys()]) await releaseSession(key); jobs.clear(); await afterClear?.(); })(); try { await resetting; } finally { resetting = null; } },
    async close() { closed = true; clearInterval(timer); for (const job of jobs.values()) job.controller.abort(fail(499, 'The feed service is closing.')); for (const operation of active) operation.controller.abort(fail(499, 'The feed service is closing.')); await provider.close(); await Promise.allSettled([...active].map(operation => operation.done)); await Promise.allSettled([...jobs.values()].map(job => job.promise)); await buffers.close(); sessions.clear(); jobs.clear(); },
  };
}
