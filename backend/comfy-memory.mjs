// The one way AWIW asks a ComfyUI to let go of its loaded models (POST /free).
//
// Every feature used to free memory on its own terms: the Director canvas after
// three quiet minutes of its own (even while Create > Image was busy), Motion after
// five, Create > Video after every run, and a few places before a large model.
// Each new picture or video then loaded its model from disk again. Now:
//
// - idle:      the only automatic release. A ComfyUI that no feature has used for
//              IDLE_RELEASE_MS is let go, so models stay loaded while someone keeps
//              making things in any screen.
// - make-room: a feature about to load a much larger model (a different video
//              model, lip sync, the image analyst) asks for room. It is refused
//              while any other feature has work running, preparing or queued.
// - manual:    the person pressed a release button.
//
// Before every release the whole app is asked whether it is busy (every
// registered feature) and ComfyUI's own queue must be empty. Each release, and
// each refused make-room/manual request, is written to Activity: who asked, when,
// why, and what happened.

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
export const IDLE_RELEASE_MS = 10 * 60 * 1000;
const KINDS = new Set(['idle', 'make-room', 'manual']);
const HISTORY = 100;

const WHO = {
  app: ['AWIW', 'AWIW'], canvas: ['Director canvas', '감독 캔버스'], 'voice-character': ['Character voice', '인물 목소리'],
  'take-inspection': ['Director take check', '감독 테이크 검사'], 'create-video': ['Create > Video', '영상 만들기'],
  'create-music': ['Create > Music', '음악 만들기'], 'image-editor': ['Image editor', '이미지 편집'], person: ['You', '사용자'],
  submitting: ['A job being sent to ComfyUI', 'ComfyUI로 보내는 작업'], 'video-upscale': ['Video upscale', '영상 업스케일'],
  'video-ideas': ['Video ideas', '영상 아이디어'], 'image-remix': ['Image remix', '이미지 리믹스'], motion: ['Motion', '모션'],
  maintenance: ['ComfyUI maintenance', 'ComfyUI 정비'],
};
const who = (by, ko) => (WHO[by] || [by, by])[ko ? 1 : 0];

export function createComfyMemory({ getEnvironment, request, onActivity = () => {}, clock = () => Date.now(), idleMs = IDLE_RELEASE_MS, tickMs = 30000 }) {
  const busyChecks = new Map(), lastUse = new Map(), pending = new Map(), history = [];
  let closed = false;

  // A feature registers how to tell whether it has work running, preparing or
  // waiting on an environment (or anywhere, when it does not know which).
  function register(name, check) { busyChecks.set(name, check); return () => { if (busyChecks.get(name) === check) busyChecks.delete(name); }; }
  // Any submission or finished run on a ComfyUI counts as use.
  function used(environmentId) { if (environmentId) lastUse.set(environmentId, clock()); }

  async function busyFeatures(environmentId, except) {
    const names = [];
    for (const [name, check] of busyChecks) {
      if (name === except) continue;
      try { if (await check(environmentId)) names.push(name); } catch { names.push(name); }
    }
    return names;
  }

  function record(entry) {
    history.push(entry); if (history.length > HISTORY) history.shift();
    if (!entry.released && entry.kind === 'idle') return;
    const why = entry.released ? '' : entry.blockedBy?.length ? entry.blockedBy.map(name => who(name)).join(', ') : entry.why;
    const whyKo = entry.released ? '' : entry.blockedBy?.length ? entry.blockedBy.map(name => who(name, true)).join(', ') : entry.why;
    try {
      onActivity({ kind: 'change', data: { domain: 'comfy', action: entry.released ? 'memory-released' : 'memory-kept',
        titleEn: entry.released ? 'Released ComfyUI models' : 'Kept ComfyUI models loaded', titleKo: entry.released ? 'ComfyUI 모델 메모리 비움' : 'ComfyUI 모델 메모리 유지',
        target: who(entry.by), environmentId: entry.environmentId, route: '#comfy/launcher',
        detail: { facts: [
          { labelEn: 'Asked by', labelKo: '요청', value: who(entry.by) + ' · ' + who(entry.by, true) },
          { labelEn: 'Why', labelKo: '이유', value: entry.reason },
          ...(entry.released ? [] : [{ labelEn: 'Kept because', labelKo: '유지한 이유', value: why + (whyKo !== why ? ' · ' + whyKo : '') }]),
        ], errors: entry.error ? [entry.error] : [] } } });
    } catch { /* Activity is a record; it never blocks memory decisions. */ }
  }

  async function attempt(environmentId, { kind, by, reason }) {
    const at = new Date(clock()).toISOString(), base = { at, environmentId, kind, by, reason };
    const environment = getEnvironment(environmentId);
    if (kind === 'idle' && clock() - (lastUse.get(environmentId) ?? clock()) < idleMs) return { ...base, released: false, why: 'recently-used' };
    const blockedBy = await busyFeatures(environmentId, kind === 'make-room' ? by : null);
    if (blockedBy.length) return { ...base, released: false, why: 'busy', blockedBy };
    const queue = await request(environment, 'queue');
    if (!Array.isArray(queue?.queue_running) || !Array.isArray(queue?.queue_pending)) throw fail(502, 'ComfyUI did not confirm that its queue is idle.');
    if (queue.queue_running.length || queue.queue_pending.length) { if (kind === 'idle') used(environmentId); return { ...base, released: false, why: 'queue' }; }
    // Checked again: a feature may have started while the queue was read.
    const late = await busyFeatures(environmentId, kind === 'make-room' ? by : null);
    if (late.length) return { ...base, released: false, why: 'busy', blockedBy: late };
    await request(environment, 'free', { method: 'POST', body: { unload_models: true, free_memory: true } });
    lastUse.delete(environmentId);
    return { ...base, released: true, why: 'released' };
  }

  // Returns { requested, reason, ... } so existing callers keep their shape.
  async function release(environmentId, { kind = 'manual', by = 'person', reason = '' } = {}) {
    if (!KINDS.has(kind)) throw fail(500, 'Choose idle, make-room or manual memory release.');
    const key = environmentId + '|' + kind + '|' + by;
    if (pending.has(key)) return pending.get(key);
    const operation = (async () => {
      let entry;
      try { entry = await attempt(environmentId, { kind, by, reason: reason || kind }); }
      catch (error) {
        entry = { at: new Date(clock()).toISOString(), environmentId, kind, by, reason: reason || kind, released: false, why: 'error', error: error.message };
        // An idle check on a ComfyUI that went away is not news: it is simply no longer watched.
        if (kind === 'idle') { lastUse.delete(environmentId); history.push(entry); if (history.length > HISTORY) history.shift(); } else record(entry);
        throw error;
      }
      record(entry);
      return { requested: entry.released, reason: entry.released ? 'requested' : entry.why === 'recently-used' ? 'recently-used' : entry.why === 'error' ? 'error' : 'busy',
        ...(entry.blockedBy ? { blockedBy: entry.blockedBy } : {}), at: entry.at };
    })();
    pending.set(key, operation);
    try { return await operation; } finally { if (pending.get(key) === operation) pending.delete(key); }
  }

  const timer = setInterval(() => {
    if (closed) return;
    for (const [environmentId, at] of [...lastUse]) {
      if (clock() - at < idleMs) continue;
      try { getEnvironment(environmentId); } catch { lastUse.delete(environmentId); continue; }
      void release(environmentId, { kind: 'idle', by: 'app', reason: 'unused for ' + Math.round(idleMs / 60000) + ' minutes' }).catch(() => {});
    }
  }, tickMs);
  timer.unref?.();

  const releases = environmentId => structuredClone(history.filter(row => !environmentId || row.environmentId === environmentId));
  return {
    register, used, release, releases,
    // Started with models possibly already loaded: these count as just used.
    seed(ids = []) { for (const id of ids) if (!lastUse.has(id)) used(id); },
    close() { closed = true; clearInterval(timer); },
    async handle({ method, path, query }) {
      if (path === '/api/comfy/memory/releases') {
        if (method !== 'GET') throw fail(405, 'Use GET to read memory releases.');
        const id = typeof query?.get === 'function' ? query.get('environmentId') : query?.environmentId;
        return { data: { items: releases(id || ''), idleMinutes: Math.round(idleMs / 60000) } };
      }
      const match = path.match(/^\/api\/comfy\/environments\/([^/]+)\/(?:video\/)?memory\/release$/);
      if (!match) return null;
      if (method !== 'POST') throw fail(405, 'Use POST to release loaded models.');
      const data = await release(decodeURIComponent(match[1]), { kind: 'manual', by: 'person', reason: 'release button' });
      return { status: data.requested ? 200 : 409, data };
    },
  };
}
