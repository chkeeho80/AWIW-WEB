import { isPlainObject as plainObject } from './plain-values.mjs';
import { filterVersionForBrowsing } from './civitai-content-ratings.mjs';
import { fail } from './app-error.mjs';

const SOURCES = new Set(['all', 'recent', 'favorites', 'mine']);
const RECENT_LIMIT = 100, FAVORITE_LIMIT = 1000, PAGE_SIZE = 24;
const PREFIX = '/api/civitai/studio';
const json = value => { try { return JSON.parse(value); } catch { return null; } };
const copy = value => structuredClone(value);
const validId = value => {
  if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) throw fail(400, 'Choose a valid model version.');
  return Number(value);
};
const bounded = (value, max, label) => {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) throw fail(400, `${label} is invalid or too long.`);
  return value.trim();
};
const safeText = (value, max = 512) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max) : '';
const proxyURL = value => typeof value === 'string' && /^\/api\/civitai\/media\/[a-f0-9]{64}$/.test(value) ? value : null;
const cancelled = () => fail(499, 'The Studio resource request was cancelled.');
const checkSignal = signal => { if (signal.aborted) throw cancelled(); };

export function createStudioResourceLibrary({ db, civitai, tokenProvider = () => '', draftResources = () => [] } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS studio_resources(version_id INTEGER PRIMARY KEY,snapshot TEXT NOT NULL,selected_at INTEGER NOT NULL DEFAULT 0,favorite INTEGER NOT NULL DEFAULT 0,favorited_at INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS studio_resources_recent ON studio_resources(selected_at DESC);
  CREATE INDEX IF NOT EXISTS studio_resources_favorites ON studio_resources(favorite,favorited_at DESC);`);
  const lifecycle = new AbortController(), active = new Set();
  let closed = false, closePromise;
  const row = id => db.prepare('SELECT * FROM studio_resources WHERE version_id=?').get(id);
  const setting = key => json(db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value);
  const setSetting = (key, value) => db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value));
  const cached = id => civitai?.getCachedVersion?.(id) || null;
  const snapshot = version => ({ id: validId(version.id), modelId: validId(version.modelId), modelName: safeText(version.modelName), name: safeText(version.name), type: safeText(version.type, 100), baseModel: safeText(version.baseModel, 200) });

  async function profile(signal) {
    const hasApiKey = Boolean(await tokenProvider());
    checkSignal(signal);
    return { username: setting('studioResourceUsername') || '', hasApiKey };
  }

  // A history/favorite change and its bounded-history cleanup are one durable
  // unit. SAVEPOINT also works when the owning Studio service has a transaction.
  function transaction(work) {
    db.exec('SAVEPOINT studio_resource_write');
    try {
      const result = work();
      db.exec('RELEASE SAVEPOINT studio_resource_write');
      return result;
    } catch (error) {
      try { db.exec('ROLLBACK TO SAVEPOINT studio_resource_write'); } finally { db.exec('RELEASE SAVEPOINT studio_resource_write'); }
      throw error;
    }
  }

  function thumbnail(version) {
    const prefs = civitai?.contentRatings?.();
    if (!version || !prefs?.configured || civitai?.settings?.().mediaEnabled === false) return null;
    for (const image of filterVersionForBrowsing(version, prefs).images) {
      const url = proxyURL(image.posterUrl) || proxyURL(image.previewUrl);
      if (url) return url;
    }
    return null;
  }
  function item(version, { favorite, summary = false } = {}) {
    const identity = summary ? {id:validId(version.id),modelId:validId(version.modelId),...Object.fromEntries(['modelName','name','type','baseModel'].map(key=>[key,version[key]??''])),textTruncated:version.textTruncated===true} : {...snapshot(version),creator:safeText(version.creator,200)};
    return { ...identity, thumbnailUrl: thumbnail(version), favorite: favorite === undefined ? Boolean(row(version.id)?.favorite) : Boolean(favorite) };
  }
  function trimRecent() {
    db.prepare('UPDATE studio_resources SET selected_at=0 WHERE selected_at>0 AND version_id NOT IN (SELECT version_id FROM studio_resources WHERE selected_at>0 ORDER BY selected_at DESC,version_id DESC LIMIT ?)').run(RECENT_LIMIT);
    db.exec('DELETE FROM studio_resources WHERE selected_at=0 AND favorite=0');
  }
  function remember(version, { selected = false, favorite, summary = false } = {}) {
    return transaction(() => {
      const clean = snapshot(version), previous = row(clean.id), now = Date.now();
      if (favorite === true && !previous?.favorite && db.prepare('SELECT COUNT(*) AS n FROM studio_resources WHERE favorite=1').get().n >= FAVORITE_LIMIT) throw fail(400, 'Remove a saved Studio favorite before adding more than 1000.');
      const stored = summary || version.textTruncated === true ? {...clean,textTruncated:version.textTruncated===true||['modelName','name','type','baseModel'].some(key=>clean[key]!==version[key])} : clean;
      db.prepare('INSERT INTO studio_resources(version_id,snapshot,selected_at,favorite,favorited_at) VALUES(?,?,?,?,?) ON CONFLICT(version_id) DO UPDATE SET snapshot=excluded.snapshot,selected_at=excluded.selected_at,favorite=excluded.favorite,favorited_at=excluded.favorited_at').run(clean.id, JSON.stringify(stored), selected ? now : previous?.selected_at || 0, favorite === undefined ? previous?.favorite || 0 : Number(favorite), favorite === true ? now : previous?.favorited_at || 0);
      trimRecent();
      return item(version,{summary});
    });
  }
  function seedRecent() {
    if (setting('studioResourceHistorySeeded')) return;
    transaction(() => {
      const seen = new Set(), seedNow = Date.now();
      for (const reference of draftResources()) {
        const id = Number(reference.versionId);
        if (!Number.isSafeInteger(id) || id < 1 || seen.has(id)) continue;
        seen.add(id);
        const version = cached(id);
        if (version) db.prepare('INSERT OR IGNORE INTO studio_resources(version_id,snapshot,selected_at) VALUES(?,?,?)').run(id, JSON.stringify(snapshot(version)), Math.max(1, seedNow - seen.size));
        if (seen.size >= RECENT_LIMIT) break;
      }
      trimRecent();
      setSetting('studioResourceHistorySeeded', true);
    });
  }

  async function listResources(input, { signal }) {
    const source = input.source || 'all';
    if (!SOURCES.has(source)) throw fail(400, 'Choose a supported resource library.');
    const q = bounded(input.q ?? '', 512, 'Model search'), rawCursor = input.cursor ?? '';
    const cursor = input.view === 'summary' ? rawCursor : bounded(rawCursor, 2048, 'Resource cursor');
    if(input.view === 'summary')bounded(rawCursor,2048,'Resource cursor');
    if (['recent', 'favorites'].includes(source) && cursor && !/^local:\d{1,6}$/.test(cursor)) throw fail(400, 'The saved resource cursor is invalid.');
    const info = await profile(signal);
    if (source === 'recent' || source === 'favorites') {
      if(input.view!=='summary')seedRecent();
      const offset = cursor ? Number(cursor.slice(6)) : 0, needle = q.normalize('NFKC').toLowerCase();
      const rows = db.prepare(source === 'favorites' ? 'SELECT * FROM studio_resources WHERE favorite=1 ORDER BY favorited_at DESC,version_id DESC' : 'SELECT * FROM studio_resources WHERE selected_at>0 ORDER BY selected_at DESC,version_id DESC').all();
      const versions = rows.flatMap(entry => {
        const version = cached(entry.version_id) || json(entry.snapshot);
        return version ? [{ version, favorite: entry.favorite }] : [];
      }).filter(({ version }) => !needle || [version.modelName, version.name, version.type, version.baseModel].some(text => String(text || '').normalize('NFKC').toLowerCase().includes(needle)));
      return { ...info, items: versions.slice(offset, offset + PAGE_SIZE).map(({ version, favorite }) => item(version, { favorite, summary:input.view==='summary' })), nextCursor: offset + PAGE_SIZE < versions.length ? 'local:' + (offset + PAGE_SIZE) : null };
    }
    if (source === 'mine' && !info.username) return { ...info, items: [], nextCursor: null };
    if (!civitai?.handle) throw fail(503, 'Civitai model search is unavailable.');
    // With words Civitai's own order stands: the best match comes first. Without words, what is new.
    const params = new URLSearchParams({ q, limit: '20', ...(q ? {} : { sort: 'Newest' }) });
    if (cursor) params.set('cursor', cursor);
    if (source === 'mine') params.set('username', info.username);
    const [response, numbered] = await Promise.all([civitai.handle({ method: 'GET', path: '/api/civitai/search', query: params, signal }), source === 'all' && !cursor ? versionNumbered(q, signal) : null]);
    checkSignal(signal);
    const result = response?.data || {};
    if(input.view === 'summary'){
      const versionsPage = Array.isArray(result.versions), modelsPage = Array.isArray(result.items);
      if(versionsPage === modelsPage || result.versions !== undefined && !versionsPage || result.items !== undefined && !modelsPage || modelsPage && result.items.some(model=>!model||!Array.isArray(model.versions)))throw fail(502,'Civitai returned an invalid resource source page.');
    }
    const resolved = result.versions || (result.items || []).flatMap(model => model.versions || []), seen = new Set();
    if(input.view === 'summary'&&(resolved.length>200||resolved.some(version=>!version||!Number.isSafeInteger(version.id)||version.id<1||!Number.isSafeInteger(version.modelId)||version.modelId<1)||new Set(resolved.map(version=>version.id)).size!==resolved.length))throw fail(502,'Civitai returned an excessive or duplicate resource source page.');
    // Exact URL/AIR searches resolve an identity rather than running a catalog
    // query, so retain the explicit creator filter on that path as well.
    const versions = source === 'mine' && result.versions ? resolved.filter(version => String(version.creator || '').normalize('NFKC').toLowerCase() === info.username.normalize('NFKC').toLowerCase()) : resolved;
    return { ...info, items: [...(numbered ? [numbered] : []), ...versions].filter(version => !seen.has(version.id) && seen.add(version.id)).map(version => item(version,{summary:input.view==='summary'})), nextCursor: input.view==='summary'?result.nextCursor??null:result.nextCursor||null,
      ...(input.view==='summary'?{contentRatingsRevision:result.contentRatingsRevision??null}:{}) };
  }
  // Words that are only digits may be a version number, which Civitai's word search does not look at.
  async function versionNumbered(words, signal) {
    if (!/^[1-9]\d{0,14}$/.test(words)) return null;
    try { return (await civitai.handle({ method: 'GET', path: '/api/civitai/versions/' + words, query: new URLSearchParams({ scope: 'civitai' }), signal }))?.data || null; }
    catch (error) { if (error.statusCode === 404) return null; throw error; }
  }
  async function saveResourceProfile(input, { signal }) {
    const username = bounded(input.username, 100, 'Civitai username').replace(/^@/, '');
    if (username && !/^[\p{L}\p{N}_. -]+$/u.test(username)) throw fail(400, 'Enter a Civitai username, not a profile URL.');
    const info = await profile(signal);
    setSetting('studioResourceUsername', username);
    return { ...info, username };
  }
  function readResourcePreviews(input) {
    let ids;
    if (Array.isArray(input.ids)) {
      if (input.ids.length > 50) throw fail(400, 'Request at most 50 resource previews.');
      ids = [...new Set(input.ids.map(validId))];
    } else {
      const raw = bounded(input.ids ?? '', 1200, 'Resource preview IDs');
      ids = raw ? [...new Set(raw.split(',').map(validId))] : [];
      if (ids.length > 50) throw fail(400, 'Request at most 50 resource previews.');
    }
    return { items: ids.map(id => ({ id, thumbnailUrl: thumbnail(cached(id)) })) };
  }
  function rememberResource(input, selected) {
    const id = validId(input.versionId);
    if (!selected && typeof input.favorite !== 'boolean') throw fail(400, 'Favorite must be true or false.');
    const version = cached(id) || json(row(id)?.snapshot);
    if (!version) throw fail(404, 'This model version is not cached. Find it in the model picker first.');
    if (validId(version.id) !== id) throw fail(409, 'The cached model version identity changed. Search for it again.');
    return remember(version, selected ? { selected: true, summary:input.view==='summary' } : { favorite: input.favorite, summary:input.view==='summary' });
  }

  function operation(work) {
    return (input = {}, options = {}) => {
      let accepted, signal;
      try {
        if (closed) throw fail(503, 'The Studio resource library is closed.');
        if (!plainObject(input)) throw fail(400, 'Use a Studio resource request object.');
        if (!plainObject(options) || options.signal !== undefined && !(options.signal instanceof AbortSignal)) throw fail(400, 'Use valid Studio resource request options.');
        accepted = copy(input);
        signal = options.signal ? AbortSignal.any([lifecycle.signal, options.signal]) : lifecycle.signal;
        checkSignal(signal);
      } catch (error) { return Promise.reject(error); }
      let onAbort;
      const abort = new Promise((resolve, reject) => {
        onAbort = () => reject(cancelled());
        signal.addEventListener('abort', onAbort, { once: true });
      });
      const run = Promise.resolve().then(() => { checkSignal(signal); return work(accepted, { signal }); }).then(result => { checkSignal(signal); return copy(result); });
      // Caller cancellation may settle the race before an ignored-abort token
      // or provider read finishes. Keep the underlying run until it settles.
      active.add(run);void run.finally(()=>active.delete(run)).catch(()=>{});
      const result = Promise.race([run, abort]).finally(() => { signal.removeEventListener('abort', onAbort); });
      return result;
    };
  }
  const operations = Object.freeze({
    listResources: operation(listResources), getResourceProfile: operation((_input,{signal})=>profile(signal)), saveResourceProfile: operation(saveResourceProfile), readResourcePreviews: operation(readResourcePreviews),
    selectResource: operation(input => rememberResource(input, true)), setResourceFavorite: operation(input => rememberResource(input, false))
  });
  async function handle({ method, path, query = new URLSearchParams(), body = {}, signal }) {
    const params = query instanceof URLSearchParams ? query : new URLSearchParams(query), get = method === 'GET' || method === 'HEAD';
    const options = { signal };
    if (path === PREFIX + '/resources' && get) return { data: await operations.listResources(Object.fromEntries(params), options) };
    if (path === PREFIX + '/resource-profile' && get) return { data: await operations.getResourceProfile({}, options) };
    if (path === PREFIX + '/resource-profile' && method === 'POST') return { data: await operations.saveResourceProfile(body, options) };
    if (path === PREFIX + '/resource-previews' && get) return { data: await operations.readResourcePreviews({ ids: params.get('ids') || '' }, options) };
    const match = path.match(/^\/api\/civitai\/studio\/resources\/([1-9]\d*)\/(selected|favorite)$/);
    if (match && method === 'POST') {
      const input = { ...body, versionId: match[1] };
      return { data: await operations[match[2] === 'selected' ? 'selectResource' : 'setResourceFavorite'](input, options) };
    }
    return null;
  }
  function close() {
    if (!closePromise) {
      closed = true;
      lifecycle.abort();
      closePromise = Promise.allSettled([...active]).then(() => {});
    }
    return closePromise;
  }
  return { operations, handle, close };
}
