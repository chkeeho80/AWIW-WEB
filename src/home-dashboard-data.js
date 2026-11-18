import {sharedLiveFetch} from './shared-live-fetch.js';
import { imageRecentWorkItem, imageRecentWorkRequests } from './composer-recent-image.js';
import { videoRecentWorkItem } from './composer-recent-video.js';
import { homeReadinessEnvironment } from './home-readiness.js';

// Home reads existing owners. It does not create drafts, check model catalogs,
// scan remote Civitai feeds, change settings, or start an engine. A cold
// Featured cache may query the existing six-item first page once a minute.
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const list = value => Array.isArray(value) ? value : [];
const text = (value, limit = 240) => typeof value === 'string' ? value.slice(0, limit) : '';
const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const copy = value => structuredClone(value);
const visible = row => row && identifier(row.id) && !row.deletedAt && !row.purgedAt && !row.trashed && !row.archived;
const workKinds = ['image', 'music', 'voice', 'ai-influencer', 'motion'];
const limits = { assets: 9, works: 5, jobs: 3, featured: 6 };

export const homeDashboardTimestamp = row => Math.max(0, ...['updatedAt', 'savedAt', 'createdAt', 'modified'].map(key => Date.parse(row?.[key]) || 0));
const recent = rows => list(rows).filter(visible).slice().sort((a, b) => homeDashboardTimestamp(b) - homeDashboardTimestamp(a));
const assetThumbnail = assetId => identifier(assetId) ? '/api/gallery/images/' + encodeURIComponent(assetId) + '/thumbnail' : '';
const mediaUrl = value => typeof value === 'string' && value.length <= 2400 && /^\/api\/(?:gallery\/images\/[A-Za-z0-9_-]{1,200}\/(?:thumbnail|file)(?:\?v=[A-Za-z0-9_-]+)?|comfy\/environments\/[A-Za-z0-9_-]{1,200}\/(?:output\?promptId=[A-Za-z0-9_-]{1,200}&index=\d{1,5}|video\/project-exports\/[A-Za-z0-9_-]{1,200}\/(?:file|preview)|image\/edit\/(?:sources|results)\/[A-Za-z0-9_-]{1,200}\/file)|voice\/(?:sources|runs)\/[A-Za-z0-9_-]{1,200}\/file|image-postprocessing\/sources\/[A-Za-z0-9_-]{1,200}\/file)$/.test(value) ? value : '';

function workProjection(row, kind) {
  const snapshot = row.snapshot || {}, draft = snapshot.draft || {};
  const route = kind === 'film' ? 'director/film' : kind === 'ai-influencer' ? 'director/ai-influencer' : kind === 'character' ? 'composer/character-studio' : kind === 'image' && snapshot.editorVisible ? 'edit/image' : 'composer/' + kind;
  const parameter = kind === 'video' || kind === 'film' ? 'project' : kind === 'character' ? 'characterId' : 'work';
  // A Motion work shows the take it has open (or its newest finished one), as registered in Assets.
  const motionAsset = kind === 'motion' ? [snapshot.resultAssetId].find(identifier) : null;
  const projected = kind === 'video' ? videoRecentWorkItem(row) : kind === 'image' && !row.preview ? imageRecentWorkItem(row)
    : motionAsset ? { ...row, preview: { type: 'image', src: assetThumbnail(motionAsset), assetId: motionAsset } } : row;
  const preview = projected.preview;
  const safePreview = ['image', 'video', 'audio'].includes(preview?.type) && mediaUrl(preview.src)
    ? { type: preview.type, src: mediaUrl(preview.src), poster: mediaUrl(preview.poster), ...(identifier(preview.assetId) ? { assetId: preview.assetId } : {}) }
    : preview?.type === 'text' && text(preview.text) ? { type: 'text', text: text(preview.text, 1200) } : null;
  const thumbnailAssetId = [row.thumbnailAssetId, preview?.assetId, row.preview?.assetId, row.canonical?.assetId].find(identifier);
  return { id: row.id, kind, title: text(row.title || row.name || draft.title || draft.name, 300),
    href: '#' + route + '?' + new URLSearchParams({ [parameter]: row.id }),
    updatedAt: new Date(homeDashboardTimestamp(row) || 0).toISOString(), preview: safePreview,
    previewStatus: safePreview ? 'ready' : text(projected.previewStatus, 30) || 'no-result',
    ...(thumbnailAssetId ? { thumbnailAssetId } : {}),
    prompt: text(draft.positive || draft.prompt || snapshot.positive || snapshot.prompt || row.workSummary),
    model: kind === 'motion' ? 'SCAIL-2' : text(draft.modelName || draft.model || draft.recipeId || snapshot.recipeId || snapshot.modelId, 160),
    width: number(draft.width), height: number(draft.height), duration: number(draft.duration),
  };
}

export function readHomeDashboardCachedWorks(storage) {
  const rows = [], counts = {}, imageSources = new Map();
  for (const kind of workKinds) try {
    const raw = storage?.getItem('awiw.composer.works.' + kind + '.v1');
    if (!raw || raw.length > 2_000_000) continue;
    const state = JSON.parse(raw)?.state;
    if (!Array.isArray(state?.items)) continue;
    const tombstones = new Set(list(state.tombstones).map(value => typeof value === 'string' ? value : value?.id));
    const current = recent(state.items).filter(row => !tombstones.has(row.id));
    counts[kind] = current.length;
    for (const row of current.slice(0, limits.works)) {
      rows.push(workProjection(row, kind));
      if (kind === 'image') imageSources.set(row.id, row);
    }
  } catch { /* Home never repairs or writes authoring caches. */ }
  return { rows, counts, imageSources };
}

export function homeDashboardWorkRows({ cached = [], video = [], director = [], characters = [] } = {}) {
  const characterWorks = recent(characters).slice(0, limits.works).map(row => workProjection({ ...row,
    ...(row.preview?.assetId || row.canonical?.assetId ? { thumbnailAssetId: row.preview?.assetId || row.canonical.assetId } : {}),
    preview: row.preview?.assetId || row.canonical?.assetId ? { type: 'image', src: assetThumbnail(row.preview?.assetId || row.canonical.assetId) } : null,
  }, 'character'));
  const rows = [...cached, ...recent(video).slice(0, limits.works).map(row => workProjection(row, 'video')),
    ...recent(director).slice(0, limits.works).map(row => workProjection(row, 'film')), ...characterWorks];
  const seen = new Set();
  return rows.filter(row => visible(row) && row.href && !seen.has(row.kind + ':' + row.id) && (seen.add(row.kind + ':' + row.id), true))
    .sort((a, b) => homeDashboardTimestamp(b) - homeDashboardTimestamp(a));
}

export function homeDashboardDomains({ works = [], counts = {}, characters = [], characterTotal = null } = {}) {
  const domain = (kinds, count) => ({ latestWork: works.find(row => kinds.includes(row.kind)) || null, count: number(count) });
  const selectedCharacter = works.find(row => row.kind === 'character'), character = characters.find(row => row.id === selectedCharacter?.id);
  return {
    image: domain(['image'], counts.image), video: domain(['video', 'motion'], number(counts.video) !== null ? counts.video + (number(counts.motion) || 0) : null),
    sound: domain(['music', 'voice'], number(counts.music) !== null && number(counts.voice) !== null ? counts.music + counts.voice : null),
    character: { ...domain(['character'], characterTotal), approvedCount: number(character?.approvedCount), totalViews: 7 },
    direct: domain(['film', 'ai-influencer'], number(counts.film) !== null && number(counts['ai-influencer']) !== null ? counts.film + counts['ai-influencer'] : null),
    civitai: { latestWork: null, count: null },
  };
}

export function normalizeHomeProviders(health, usage) {
  return ['codex', 'claude'].map(id => {
    const state = list(health?.providers).find(row => row.id === id), quota = list(usage?.providers).find(row => row.provider === id || row.id === id);
    const windows = list(quota?.windows).filter(row => number(row.remainingPercent) !== null);
    const window = windows.find(row => row.id === 'primary') || windows.slice().sort((a, b) => (number(a.windowMinutes) ?? Infinity) - (number(b.windowMinutes) ?? Infinity))[0];
    return { id, label: id === 'codex' ? 'Codex' : 'Claude', connected: typeof state?.authenticated === 'boolean' ? state.authenticated : null,
      remainingPercent: quota?.status === 'ready' && window ? Math.min(100, window.remainingPercent) : null,
      usageLabel: text(window?.label, 100), resetAt: number(window?.resetsAt), status: text(quota?.status, 40),
    };
  });
}

export function normalizeHomeEnvironment(row, payload) {
  if (!row || !identifier(row.id)) return null;
  const runtimeChecked = Boolean(payload && typeof payload === 'object' && Object.hasOwn(payload, 'runtime')), run = payload?.runtime;
  const runtime = run ? { id: identifier(run.id) ? run.id : '', owned: run.owned === true, state: text(run.state, 40), presetId: text(run.presetId), startedAt: text(run.startedAt, 80), readyAt: text(run.readyAt, 80) } : null;
  return { id: row.id, name: text(row.name), type: text(row.type || row.ownership, 40), ownership: text(row.ownership, 40), connected: row.connection === 'connected',
    status: runtime?.state || (row.connection === 'connected' ? 'connected' : runtimeChecked && run === null ? 'stopped' : 'unknown'), runtimeChecked, owned: runtime?.owned === true,
    ownedRunId: runtime?.owned ? runtime.id : '', startedAt: runtime?.startedAt || '', readyAt: runtime?.readyAt || '', runtime };
}

export function normalizeHomeResource(sample) {
  if (!sample || typeof sample !== 'object') return null;
  const gpu = list(sample.gpus)[0], gib = value => number(value) === null ? null : value / 1024 ** 3;
  return { vramUsedGB: gib(gpu?.memoryUsedBytes), vramTotalGB: gib(gpu?.memoryTotalBytes), gpuName: text(gpu?.name),
    cpuPercent: number(sample.cpu?.usagePercent), gpuPercent: number(gpu?.usagePercent), sampledAt: text(sample.sampledAt || sample.at, 80) };
}

export function homeDashboardFeatured(result) {
  if (result !== null && (!result || !Array.isArray(result.items))) throw Error('Invalid result');
  const items = list(result?.items).filter(row => Number.isSafeInteger(row?.id) && row.id > 0 && row.contentRating?.blocked !== true).slice(0, limits.featured).map(row => ({
    id: row.id, username: text(row.username, 96), previewUrl: typeof row.previewUrl === 'string' && /^\/api\/civitai\/media\/[a-f0-9]{64}(?:\/thumbnail)?$/.test(row.previewUrl) ? row.previewUrl.replace(/(?:\/thumbnail)?$/, '/thumbnail?size=320') : '',
    createdAt: text(row.createdAt, 80),
  }));
  return { items, updatedAt: text(result?.at, 80) || null, total: null };
}

async function readOwner(fetcher, path, options, parentSignal, timeoutMs) {
  if (parentSignal.aborted) throw Error('Read canceled');
  const request = new AbortController(); let timer, rejectAbort;
  const canceled = new Promise((_, reject) => { rejectAbort = reject; });
  const abort = () => { request.abort(); rejectAbort(Error('Read canceled')); };
  parentSignal.addEventListener('abort', abort, { once: true });
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => { request.abort(); reject(Error('Read timed out')); }, timeoutMs); });
  try {
    return await Promise.race([(async () => {
      const response = await sharedLiveFetch(fetcher,path, { ...options, signal: request.signal, cache: 'no-store', headers: { Accept: 'application/json', ...options?.headers } });
      if (!response?.ok) throw Error('Read failed'); const payload = await response.json(); return payload?.data ?? payload;
    })(), timeout, canceled]);
  } finally { clearTimeout(timer); parentSignal.removeEventListener('abort', abort); }
}

const emptyState = () => ({ assets: [], works: [], domains: homeDashboardDomains(), jobs: [], environments: [], environment: null,
  resource: null, synavique: { providers: normalizeHomeProviders(), latestRoom: null, rooms: [] },
  featured: { items: [], updatedAt: null, total: null }, updates: null, dailyCounts: null, loading: [], errors: {} });

/** Bounded, independent Home reads; onChange receives detached snapshots. */
export function createHomeDashboardData({ fetcher = globalThis.fetch, storage = globalThis.localStorage, onChange = () => {}, timeoutMs = 15000, concurrency = 4, now = () => Date.now(), liveDetailsMs = 10000 } = {}) {
  let state = emptyState(), epoch = 0, controller = null, active = false, cached = { rows: [], counts: {}, imageSources: new Map() };
  let video = [], director = [], characters = [], characterTotal = null, health = null, usage = null, runtime = null;
  let livePending = null, featuredPending = null, lastResourceAt = -Infinity, lastRuntimeAt = -Infinity, lastFeaturedAttemptAt = -Infinity;
  const emit = () => { if (active) onChange(copy(state)); };
  const forgetRuntime = () => {
    runtime = null;
    const selected = state.environments.find(row => row.id === state.environment?.id);
    state.environment = normalizeHomeEnvironment(selected);
  };
  const rebuild = () => {
    const works = homeDashboardWorkRows({ cached: cached.rows, video, director, characters });
    state.works = works.slice(0, limits.works);
    state.domains = homeDashboardDomains({ works, counts: { ...cached.counts, ...(state.errors.video || state.loading.includes('video') ? {} : { video: recent(video).length }), ...(state.errors.director || state.loading.includes('director') ? {} : { film: recent(director).length }) }, characters, characterTotal });
    state.synavique.providers = normalizeHomeProviders(health, usage);
  };
  async function refresh() {
    active = true; controller?.abort(); const own = ++epoch, parent = controller = new AbortController();
    cached = readHomeDashboardCachedWorks(storage); state.errors = {}; forgetRuntime();
    const queue = [], current = () => active && own === epoch && !parent.signal.aborted;
    const enqueue = (key, path, apply, options) => { state.loading.push(key); queue.push({ key, path, apply, options }); };
    state.loading = [];
    enqueue('assets', '/api/gallery/recent?limit=9', value => { if (!Array.isArray(value.items)) throw Error('Invalid result'); state.assets = recent(value.items).slice(0, limits.assets); });
    enqueue('jobs', '/api/activity/work?limit=8', value => { if (!Array.isArray(value.items)) throw Error('Invalid result'); state.jobs = value.items.filter(row => identifier(row?.id)).slice(0, limits.jobs); });
    enqueue('environments', '/api/comfy/environments', value => {
      if (!Array.isArray(value.items)) throw Error('Invalid result');
      state.environments = value.items.filter(row => identifier(row?.id)).slice(0, 50);
      const selected = homeReadinessEnvironment(state.environments); state.environment = normalizeHomeEnvironment(selected);
      if (selected) {
        enqueue('runtime', '/api/comfy/environments/' + encodeURIComponent(selected.id) + '/runtime?view=summary', value => { runtime = value; state.environment = normalizeHomeEnvironment(selected, runtime); lastRuntimeAt = now(); });
        queue.unshift(queue.pop());
      }
    });
    enqueue('video', '/api/comfy/video/projects', value => { if (!Array.isArray(value.items)) throw Error('Invalid result'); video = recent(value.items); });
    enqueue('director', '/api/director/projects', value => { if (!Array.isArray(value.items)) throw Error('Invalid result'); director = recent(value.items); });
    enqueue('characters', '/api/character-assets?limit=5&offset=0', value => { if (!Array.isArray(value.items)) throw Error('Invalid result'); characters = recent(value.items); characterTotal = number(value.total); });
    enqueue('rooms', '/api/synavique/rooms', value => {
      if (!Array.isArray(value.rooms)) throw Error('Invalid result');
      state.synavique.rooms = recent(value.rooms).slice(0, 5).map(row => ({ id: row.id, title: text(row.title, 300), updatedAt: text(row.updatedAt, 80), running: row.running === true }));
      state.synavique.latestRoom = state.synavique.rooms[0] || null;
    });
    enqueue('featured', '/api/civitai/curate/featured/cache', value => {
      state.featured = homeDashboardFeatured(value.result);
      if (value.result === null && now() - lastFeaturedAttemptAt >= 60000) {
        lastFeaturedAttemptAt = now();
        enqueue('featuredQuery', '/api/civitai/curate/featured/query', result => { state.featured = homeDashboardFeatured(result); },
          { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify({ limit: limits.featured }) });
        queue.unshift(queue.pop());
      }
    });
    enqueue('updates', '/api/app/updates', value => { state.updates = value; });
    enqueue('resource', '/api/comfy/system/resources', value => { state.resource = normalizeHomeResource(value); lastResourceAt = now(); });
    const imageSource = cached.imageSources.get(cached.rows.find(row => row.kind === 'image')?.id);
    if (imageSource && !cached.rows.find(row => row.kind === 'image' && row.id === imageSource.id)?.preview) {
      for (const [index, reference] of imageRecentWorkRequests(imageSource).entries()) enqueue('imagePreview' + index,
        '/api/comfy/environments/' + encodeURIComponent(reference.environmentId) + '/image/jobs/' + encodeURIComponent(reference.promptId) + '?view=recent', job => {
          if (cached.rows.find(row => row.kind === 'image' && row.id === imageSource.id)?.preview || job?.promptId !== reference.promptId || job?.environmentId !== reference.environmentId) return;
          const projected = imageRecentWorkItem(imageSource, [job]);
          if (projected.preview) cached.rows = cached.rows.map(row => row.kind === 'image' && row.id === imageSource.id ? workProjection(projected, 'image') : row);
        });
    }
    // These cached native CLI probes are independent of cards and media. Never
    // request /config here: that endpoint also enumerates all model choices.
    enqueue('health', '/api/synavique/health?providers=codex,claude', value => { health = value; });
    enqueue('usage', '/api/synavique/usage?providers=codex,claude', value => { usage = value; });
    rebuild(); emit();
    async function read(task) {
      if (!current()) return;
      try {
        const value = await readOwner(fetcher, task.path, task.options, parent.signal, timeoutMs);
        if (current()) task.apply(value);
      } catch { if (current()) { state.errors[task.key] = 'Could not load this section'; if (task.key === 'runtime') forgetRuntime(); } }
      finally {
        if (current()) { state.loading = state.loading.filter(key => key !== task.key); rebuild(); emit(); }
      }
    }
    const worker = async () => { while (current() && queue.length) await read(queue.shift()); };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(4, Math.floor(concurrency) || 4)) }, worker));
    return copy(state);
  }
  // The shell may call this every three seconds. It never refreshes native AI
  // usage, saved-work lists or remote feeds; resource/runtime reads are throttled.
  function refreshLive() {
    if (!active || !controller || controller.signal.aborted) return Promise.resolve(copy(state));
    if (livePending) return livePending;
    const own = epoch, parent = controller, current = () => active && own === epoch && !parent.signal.aborted;
    const tasks = [];
    // A still-pending initial read already supplies this section. Avoid racing
    // it with a duplicate poll while slower independent native probes finish.
    if (!state.loading.includes('jobs')) tasks.push({ key: 'jobs', path: '/api/activity/work?limit=8', apply(value) {
      if (!Array.isArray(value.items)) throw Error('Invalid result'); state.jobs = value.items.filter(row => identifier(row?.id)).slice(0, limits.jobs);
    } });
    if (!state.loading.includes('resource') && now() - lastResourceAt >= liveDetailsMs) tasks.push({ key: 'resource', path: '/api/comfy/system/resources', apply(value) {
      state.resource = normalizeHomeResource(value); lastResourceAt = now();
    } });
    const selected = state.environments.find(row => row.id === state.environment?.id);
    if (selected && !state.loading.includes('runtime') && now() - lastRuntimeAt >= liveDetailsMs) tasks.push({ key: 'runtime', path: '/api/comfy/environments/' + encodeURIComponent(selected.id) + '/runtime?view=summary', apply(value) {
      runtime = value; state.environment = normalizeHomeEnvironment(selected, runtime); lastRuntimeAt = now();
    } });
    async function read(task) {
      if (!current()) return;
      try {
        const value = await readOwner(fetcher, task.path, undefined, parent.signal, timeoutMs);
        if (current()) { task.apply(value); delete state.errors[task.key]; }
      } catch { if (current()) { state.errors[task.key] = 'Could not load this section'; if (task.key === 'runtime') forgetRuntime(); } }
      finally { if (current()) emit(); }
    }
    const worker = async () => { while (current() && tasks.length) await read(tasks.shift()); };
    const task = Promise.all([worker(), worker()]).then(() => copy(state));
    livePending = task;
    void task.finally(() => { if (livePending === task) livePending = null; });
    return task;
  }
  function loadFeatured() {
    if (!active || !controller || controller.signal.aborted) return Promise.resolve(copy(state));
    if (featuredPending) return featuredPending;
    if (now() - lastFeaturedAttemptAt < 60000) return Promise.resolve(copy(state));
    lastFeaturedAttemptAt = now();
    const own = epoch, parent = controller, current = () => active && own === epoch && !parent.signal.aborted;
    state.loading.push('featuredQuery'); delete state.errors.featuredQuery; emit();
    // Explicit user action only: same ratings-aware owner as Curate, one page
    // with its normal six-image metadata sync; no cursors or feed scans.
    const task = (async () => {
      try {
        const value = await readOwner(fetcher, '/api/civitai/curate/featured/query',
          { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify({ limit: limits.featured }) }, parent.signal, timeoutMs);
        if (current()) state.featured = homeDashboardFeatured(value);
      } catch { if (current()) state.errors.featuredQuery = 'Could not load this section'; }
      finally { if (current()) { state.loading = state.loading.filter(key => key !== 'featuredQuery'); emit(); } }
      return copy(state);
    })();
    featuredPending = task;
    void task.finally(() => { if (featuredPending === task) featuredPending = null; });
    return task;
  }
  const stop = () => { active = false; ++epoch; controller?.abort(); controller = null; livePending = null; featuredPending = null; };
  return { start: refresh, refresh, refreshLive, loadFeatured, stop, get snapshot() { return copy(state); } };
}
