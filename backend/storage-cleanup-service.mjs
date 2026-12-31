// Storage cleanup as the app runs it. Automatic, and shown in Settings › Storage: previews trimmed to their cap
// (least recently used first), logs older than 90 days and cleanup-trash batches past 30 days, at start and once a day,
// put off while something is being made. Only on request: finding ownerless working copies, moving them to the cleanup
// trash, putting a batch back and emptying the trash. A work deleted for good hands its copies here too (release): the
// copies only it named are deleted at once, not put in the cleanup trash.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fail } from './app-error.mjs';
import { isObject } from './plain-values.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { DAY_MS, copyTokens, createCleanupTrash, deleteCopies, findOwnerless, folderUsage, pruneOldEntries, trimCache } from './storage-cleanup.mjs';
import { storageCleanupLayout } from './storage-cleanup-stores.mjs';
import { pruneSharedFiles } from './shared-files.mjs';

export const LOG_KEEP_DAYS = 90, TRASH_KEEP_DAYS = 30, COPY_MIN_AGE_DAYS = 7;
const ROUTE = '#settings/general?open=storage';
const GBs = bytes => (bytes / 1e9).toFixed(2) + ' GB';

export async function createStorageCleanupService({ dataDir, appRoot, isBusy = () => false, cacheUse = {}, cacheSaved = {}, activityRows = null, onActivity = () => {},
  clock = Date.now, autoDelayMs = 2 * 60e3, autoEveryMs = DAY_MS, busyRetryMs = 30 * 60e3, rename, layout = storageCleanupLayout({ dataDir, appRoot }), log = console } = {}) {
  const trash = createCleanupTrash({ directory: layout.trashDirectory, keepDays: TRASH_KEEP_DAYS, clock, rename });
  const stores = new Map(layout.stores.map(store => [store.key, store]));
  let state = { lastAuto: null, lastMove: null, lastRestore: null }, failure = null, closed = false, timer = null, chain = Promise.resolve(), task = null, found = null, usage = null;
  try { state = { ...state, ...JSON.parse(await fs.readFile(layout.stateFile, 'utf8')) }; } catch (error) { if (error.code !== 'ENOENT') log.error('AWIW storage cleanup state could not be read:', error.message); }
  async function save() {
    await fs.mkdir(path.dirname(layout.stateFile), { recursive: true });
    const staged = layout.stateFile + '.' + randomUUID() + '.tmp'; await fs.writeFile(staged, JSON.stringify(state, null, 1), { flag: 'wx' });
    try { await replaceAtomicFile(staged, layout.stateFile); } catch (error) { await fs.rm(staged, { force: true }); throw error; }
  }
  const label = item => ({ labelEn: item.label[0], labelKo: item.label[1] });
  function record(action, titleEn, titleKo, facts, errors = []) {
    try { onActivity({ kind: 'change', data: { domain: 'assets', action, titleEn, titleKo, target: titleEn, route: ROUTE, detail: { facts, errors } } }); } catch { /* the activity list cannot stop a cleanup */ }
  }
  // One cleanup step at a time; a long one (finding, moving) shows as the running task.
  function serial(kind, work) {
    if (closed) return Promise.reject(fail(503, 'Storage cleanup is stopping.'));
    const run = chain.catch(() => {}).then(async () => { task = { kind, startedAt: new Date(clock()).toISOString(), progress: null }; try { return await work(); } finally { await pruneSharedFiles(layout.sharedDirectory).catch(error => log.error('AWIW could not drop unused shared files:', error.message)); task = null; usage = null; } });
    chain = run; return run;
  }

  // ---- automatic: caches to their cap, logs past 90 days, trash past 30 days
  async function auto({ reason = 'scheduled' } = {}) {
    const at = new Date(clock()).toISOString(), result = { at, reason, caches: [], logs: [], trash: null, errors: [] };
    for (const cache of layout.caches) {
      try { const outcome = await trimCache({ directory: cache.directory, capBytes: cache.capBytes, accept: cache.accept, lastUse: cacheUse[cache.key] || undefined, saved: cacheSaved[cache.key] || undefined, now: clock() });
        result.caches.push({ key: cache.key, capBytes: cache.capBytes, removedFiles: outcome.removedFiles, removedBytes: outcome.removedBytes, keptBytes: outcome.keptBytes, savedFiles: outcome.savedFiles, savedBytes: outcome.savedBytes }); }
      catch (error) { result.errors.push(`${cache.key}: ${error.message}`); }
    }
    for (const entry of layout.logs) {
      try { const outcome = await pruneOldEntries({ directory: entry.directory, days: LOG_KEEP_DAYS, accept: entry.accept, now: clock() }); result.logs.push({ key: entry.key, removed: outcome.removed, removedBytes: outcome.removedBytes }); }
      catch (error) { result.errors.push(`${entry.key}: ${error.message}`); }
    }
    if (activityRows) try { result.logs.push({ key: 'activity', removed: activityRows.pruneBefore(new Date(clock() - LOG_KEEP_DAYS * DAY_MS).toISOString()), removedBytes: 0 }); } catch (error) { result.errors.push('activity: ' + error.message); }
    try { result.trash = await trash.empty({ expired: true }); } catch (error) { result.errors.push('trash: ' + error.message); }
    state.lastAuto = result; await save().catch(error => log.error('AWIW storage cleanup state could not be saved:', error.message));
    const freed = result.caches.reduce((total, row) => total + row.removedBytes, 0) + result.logs.reduce((total, row) => total + row.removedBytes, 0) + (result.trash?.deletedBytes || 0);
    const removed = result.caches.reduce((total, row) => total + row.removedFiles, 0) + result.logs.reduce((total, row) => total + row.removed, 0) + (result.trash?.deleted || 0);
    if (removed || result.errors.length) {
      log.log(`AWIW storage cleanup (${reason}): ${removed} items, ${GBs(freed)} freed.${result.errors.length ? ' Not done: ' + result.errors.join('; ') : ''}`);
      record('storage-auto-cleanup', 'Automatic storage cleanup', '저장 공간 자동 정리', [
        ...result.caches.filter(row => row.removedFiles).map(row => ({ ...label(layout.caches.find(cache => cache.key === row.key)), value: `${row.removedFiles} · ${GBs(row.removedBytes)}` })),
        ...result.logs.filter(row => row.removed).map(row => ({ labelEn: row.key, labelKo: row.key, value: String(row.removed) })),
        ...(result.trash?.deleted ? [{ labelEn: 'Cleanup trash past 30 days', labelKo: '30일 지난 정리 휴지통', value: `${result.trash.deleted} · ${GBs(result.trash.deletedBytes)}` }] : []),
      ], result.errors);
    }
    return result;
  }
  function schedule(delay) {
    if (closed) return; clearTimeout(timer);
    timer = setTimeout(() => {
      // Never while a picture, video or sound is being made: try again a little later.
      let busy = false; try { busy = Boolean(isBusy()); } catch { busy = true; }
      if (busy) return schedule(busyRetryMs);
      void serial('auto', () => auto()).catch(error => log.error('AWIW storage cleanup failed:', error.message)).finally(() => schedule(autoEveryMs));
    }, delay);
    timer.unref?.();
  }
  if (autoDelayMs !== null) schedule(autoDelayMs);

  // ---- on request: find ownerless copies, move, put back, empty
  async function find() {
    const findId = 'find_' + randomUUID(), sources = await layout.owners();
    const result = await findOwnerless({ stores: layout.stores, sources, minAgeMs: COPY_MIN_AGE_DAYS * DAY_MS, now: clock(), onProgress: progress => { if (task) task.progress = progress; } });
    found = { findId, at: new Date(clock()).toISOString(), stores: result };
    return summary(found);
  }
  const summary = value => value && { findId: value.findId, at: value.at, count: value.stores.reduce((total, row) => total + row.count, 0), bytes: value.stores.reduce((total, row) => total + row.bytes, 0),
    stores: value.stores.map(row => ({ key: row.key, labelEn: row.label[0], labelKo: row.label[1], count: row.count, bytes: row.bytes, recent: row.recent, recentBytes: row.recentBytes, total: row.total, totalBytes: row.totalBytes, ...(row.error ? { error: row.error } : {}) })) };
  async function move(findId) {
    if (!found || found.findId !== findId) throw fail(409, 'Find the ownerless copies again; the list shown is no longer the latest.');
    // Look again right before moving: only what is still ownerless and was in the list shown is moved.
    const shown = new Set(found.stores.flatMap(row => row.items.map(item => row.key + '\n' + item.id)));
    const fresh = await findOwnerless({ stores: layout.stores, sources: await layout.owners(), minAgeMs: COPY_MIN_AGE_DAYS * DAY_MS, now: clock(), onProgress: progress => { if (task) task.progress = progress; } });
    const items = fresh.filter(row => !row.error).flatMap(row => row.items.filter(item => shown.has(row.key + '\n' + item.id)).map(item => ({ store: row.key, id: item.id, files: item.files, why: 'ownerless' })));
    const report = await trash.moveIn({ reason: 'ownerless', items, stores });
    found = null; state.lastMove = { at: new Date(clock()).toISOString(), batchId: report.batchId, moved: report.moved, movedBytes: report.movedBytes, failed: report.failed.length }; await save();
    log.log(`AWIW storage cleanup: moved ${report.moved} ownerless copies (${GBs(report.movedBytes)}) to the cleanup trash${report.failed.length ? `, ${report.failed.length} stayed` : ''}.`);
    record('storage-move-ownerless', 'Ownerless copies moved to the cleanup trash', '주인 없는 사본을 정리 휴지통으로 옮김', [{ labelEn: 'Moved', labelKo: '옮김', value: `${report.moved} · ${GBs(report.movedBytes)}` }], report.failed.slice(0, 20).map(row => `${row.store} ${row.id}: ${row.error}`));
    return { ...report, failed: report.failed.slice(0, 100), failedCount: report.failed.length };
  }
  async function restore(batchId) {
    const report = await trash.restore(batchId, { stores });
    log.log(`AWIW storage cleanup: put back ${report.restored} copies from ${batchId}.`);
    record('storage-restore', 'Copies put back from the cleanup trash', '정리 휴지통에서 사본을 되돌림', [{ labelEn: 'Put back', labelKo: '되돌림', value: `${report.restored} · ${GBs(report.restoredBytes)}` }], report.failed.slice(0, 20).map(row => `${row.store} ${row.id}: ${row.error}`));
    state.lastRestore = { at: new Date(clock()).toISOString(), batchId, restored: report.restored, restoredBytes: report.restoredBytes, failed: report.failed.length }; await save();
    return { ...report, failed: report.failed.slice(0, 100), failedCount: report.failed.length };
  }
  async function empty({ batchId, all }) {
    const report = await trash.empty(batchId ? { batchId } : { all: all === true });
    log.log(`AWIW storage cleanup: deleted ${report.deleted} cleanup-trash batches for good (${GBs(report.deletedBytes)}).`);
    record('storage-empty-trash', 'Cleanup trash emptied', '정리 휴지통 비움', [{ labelEn: 'Deleted for good', labelKo: '영구 삭제', value: `${report.deleted} · ${GBs(report.deletedBytes)}` }]);
    return report;
  }
  // A work deleted for good: the copies its record named are deleted with it (files and store rows) unless another
  // work, a canvas, the library or a trashed work still names them. Its own job history and deleted-work archive do
  // not keep them. Deletions arriving together share one look through the records.
  async function release(requests) {
    const named = requests.map(request => copyTokens(request.text)), all = new Set(named.flatMap(tokens => [...tokens]));
    if (!all.size) return requests.map(() => ({ deleted: 0 }));
    const result = await findOwnerless({ stores: layout.stores, sources: await layout.owners(), minAgeMs: -Infinity, now: clock(), ignoreGroups: ['history', 'archive'], onlyTokens: all });
    const taken = new Set(), reports = [];
    for (const [index, { reason = 'deleted-work', label: what = '' }] of requests.entries()) {
      const items = result.filter(row => !row.error).flatMap(row => row.items.filter(item => !taken.has(row.key + '\n' + item.id) && item.tokens.some(token => named[index].has(token)))
        .map(item => { taken.add(row.key + '\n' + item.id); return { store: row.key, id: item.id, files: item.files }; }));
      if (!items.length) { reports.push({ deleted: 0 }); continue; }
      const report = await deleteCopies({ items, stores }); reports.push(report);
      log.log(`AWIW storage cleanup: deleted ${report.deleted} copies only ${what || 'a deleted work'} (${reason}) used (${GBs(report.deletedBytes)})${report.failed.length ? `, ${report.failed.length} could not be deleted` : ''}.`);
      for (const row of report.failed.slice(0, 20)) log.error(`AWIW storage cleanup: could not delete ${row.store} ${row.id}: ${row.error}`);
      record('storage-release', 'Copies of a work deleted for good removed', '영구 삭제한 작업의 사본 삭제', [{ labelEn: 'Work', labelKo: '작업', value: what || reason }, { labelEn: 'Deleted', labelKo: '삭제', value: `${report.deleted} · ${GBs(report.deletedBytes)}` }], report.failed.slice(0, 20).map(row => `${row.store} ${row.id}: ${row.error}`));
    }
    return reports;
  }
  let waiting = [], gather = null;
  function queueRelease(request, gatherMs) {
    return new Promise(resolve => {
      waiting.push({ request, resolve }); if (gather) return;
      gather = setTimeout(() => { gather = null; const group = waiting; waiting = [];
        serial('release', () => release(group.map(entry => entry.request))).then(reports => group.forEach((entry, index) => entry.resolve(reports[index])),
          error => { log.error('AWIW could not delete the copies of a work deleted for good:', error.message); group.forEach(entry => entry.resolve({ deleted: 0, error: error.message })); });
      }, gatherMs);
    });
  }

  async function measure() {
    if (usage && clock() - usage.at < 5 * 60e3) return usage.value;
    const caches = await Promise.all(layout.caches.map(async cache => ({ key: cache.key, labelEn: cache.label[0], labelKo: cache.label[1], capBytes: cache.capBytes, ...await folderUsage(cache.directory) })));
    const copies = await Promise.all(layout.stores.map(async store => { try { const list = await store.list(); return { key: store.key, labelEn: store.label[0], labelKo: store.label[1], files: list.length, bytes: list.reduce((total, copy) => total + copy.bytes, 0) }; } catch (error) { return { key: store.key, labelEn: store.label[0], labelKo: store.label[1], files: 0, bytes: 0, error: error.message }; } }));
    const logs = await Promise.all(layout.logs.map(async entry => ({ key: entry.key, labelEn: entry.label[0], labelKo: entry.label[1], ...await folderUsage(entry.directory) })));
    const held = await Promise.all((layout.held || []).map(async entry => { const about = { key: entry.key, labelEn: entry.label[0], labelKo: entry.label[1] }; try { return { ...about, ...await entry.measure() }; } catch (error) { return { ...about, files: 0, bytes: 0, error: error.message }; } }));
    usage = { at: clock(), value: { caches, copies, logs, held } }; return usage.value;
  }
  async function status() {
    const batches = await trash.list();
    return { ...await measure(), keepDays: { logs: LOG_KEEP_DAYS, trash: TRASH_KEEP_DAYS, copiesOlderThan: COPY_MIN_AGE_DAYS },
      trash: { batches, items: batches.reduce((total, batch) => total + batch.items, 0), bytes: batches.reduce((total, batch) => total + batch.bytes, 0) },
      lastAuto: state.lastAuto, lastMove: state.lastMove, lastRestore: state.lastRestore, found: summary(found), failure, task: task && { ...task } };
  }

  // A long step keeps running after a quick answer; Settings and the AI read its progress and result from the status.
  async function background(kind, work) {
    if (task) throw fail(409, 'A cleanup step is already running. Wait for it to finish.');
    failure = null; const promise = serial(kind, work);
    promise.catch(error => { failure = { kind, error: error.message, at: new Date(clock()).toISOString() }; log.error(`AWIW storage cleanup ${kind} failed:`, error.message); });
    // One that fails at once says so in this answer too.
    const quick = await Promise.race([promise.then(value => ({ value })), new Promise(resolve => setTimeout(() => resolve(null), 1500))]);
    return { status: quick ? 200 : 202, data: quick ? quick.value : { running: kind } };
  }
  async function handle({ method, path: route, body = {} }) {
    if (route !== '/api/storage-cleanup' && !route.startsWith('/api/storage-cleanup/')) return null;
    if (route === '/api/storage-cleanup' && method === 'GET') return { data: await status() };
    if (method !== 'POST') throw fail(405, 'Use POST for this cleanup step.');
    if (!isObject(body)) throw fail(400, 'Say what to clean up.');
    if (route === '/api/storage-cleanup/find') return background('find', () => { found = null; return find(); });
    if (route === '/api/storage-cleanup/move') { if (typeof body.findId !== 'string') throw fail(400, 'Give the findId of the list that was shown.'); if (!found || found.findId !== body.findId) throw fail(409, 'Find the ownerless copies again; the list shown is no longer the latest.'); return background('move', () => move(body.findId)); }
    if (route === '/api/storage-cleanup/restore') { if (typeof body.batchId !== 'string') throw fail(400, 'Choose a batch in the cleanup trash.'); return background('restore', () => restore(body.batchId)); }
    if (route === '/api/storage-cleanup/empty') {
      if (body.confirm !== true) throw fail(400, 'Confirm that the cleanup trash is deleted for good.');
      if (body.batchId === undefined && body.all !== true) throw fail(400, 'Choose one batch or all of them.');
      return { data: await serial('empty', () => empty(body)) };
    }
    throw fail(404, 'Unknown cleanup step.');
  }
  return {
    handle, status, auto: options => serial('auto', () => auto(options)),
    // Called by the owners when a work is deleted for good; it never fails the deletion itself.
    release: (request, { gatherMs = 2000 } = {}) => closed ? Promise.resolve({ deleted: 0 }) : queueRelease(request, gatherMs),
    close() { closed = true; clearTimeout(timer); clearTimeout(gather); for (const entry of waiting) entry.resolve({ moved: 0, error: 'stopping' }); waiting = []; return chain.catch(() => {}); },
  };
}
