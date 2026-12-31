import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import sharp from 'sharp';
import { DEFAULT_WAY, enlargedSize, isEnlarge } from '../shared/image-enlarge.js';
import { fail } from './app-error.mjs';
import { troubleText } from './file-trouble.mjs';
import { jobOver, waitForJob } from './job-wait.mjs';

const KEPT = 50, RUNNING = ['working', 'saving'], DAY = 24 * 60 * 60 * 1000;
const over = job => job.status === 'complete' ? job.outputsFinalized : jobOver(job) || job.status === 'unknown';

// A larger copy of a picture, drawn by the engine: of a library picture as it is, or of a picture being edited with its edits
// (what image-postprocessing.mjs saves). The original stays, and the prompt and the models go along into the copy.
// What is being made when AWIW closes is written in `stateFile` and goes on when it is open again and the engine runs (for a day).
export function createImageEnlarge({ postprocessing, engine, workEnvironment, cancelPrompt, stateFile = null, intervalMs = 700, engineWaitMs = 5000 }) {
  const jobs = new Map(), controllers = new Map(), working = new Set(), asked = new Map(); let closed = false, left = [];
  if (stateFile) try { left = JSON.parse(readFileSync(stateFile, 'utf8')).going.filter(({ job, body }) => typeof job?.id === 'string' && body?.sourceId); } catch { /* Nothing was being made. */ }
  const keep = () => {
    if (!stateFile || closed) return;
    const going = [...left, ...[...asked].map(([id, body]) => ({ job: jobs.get(id), body }))];
    try {
      if (!going.length) { rmSync(stateFile, { force: true }); return; }
      mkdirSync(dirname(stateFile), { recursive: true }); writeFileSync(stateFile + '.tmp', JSON.stringify({ going })); renameSync(stateFile + '.tmp', stateFile);
    } catch { /* It is made all the same; only a closed app would lose it. */ }
  };
  const environment = id => {
    const found = id || workEnvironment();
    if (!found) throw fail(409, 'The drawing engine is not ready yet.', 'no-engine');
    return found;
  };
  const view = job => structuredClone(job);

  /** After AWIW was opened again the engine may still be starting, or be off. */
  async function engineReady(job, signal) {
    for (;;) {
      const { items } = await engine.enlargeWays(job.environmentId).catch(() => ({ items: [] }));
      if (items.find(item => item.id === job.way)?.available) return;
      if (Date.now() - Date.parse(job.startedAt) > DAY) throw fail(409, 'The drawing engine is not ready yet.', 'no-engine');
      await pause(engineWaitMs, undefined, { signal });
    }
  }
  /** Out of the engine's hands: closed with AWIW, its own work goes on there and is asked for again. */
  const follow = ({ environmentId, promptId }, signal) => waitForJob({ signal, intervalMs, done: over, read: () => engine.enlargeJob(environmentId, promptId), readErrorsMs: 60000,
    progress: ({ status, progress }) => JSON.stringify([status, progress]), cancel: () => closed ? undefined : cancelPrompt(environmentId, promptId) });

  async function draw(job, picture, signal) {
    const size = enlargedSize(picture, job.target);
    if (!size) throw fail(409, 'This picture is already that large.', 'large-enough');
    const { environmentId } = job;
    let done = null;
    if (job.promptId) { await engineReady(job, signal); done = await follow(job, signal).catch(error => { if (signal.aborted) throw error; return null; }); }
    if (done?.status !== 'complete') {
      if (job.again) await engineReady(job, signal);
      job.promptId = (await engine.enlarge(environmentId, { buffer: picture.buffer, way: job.way, scale: size.scale, maxEdge: Math.max(size.width, size.height) })).promptId; keep();
      done = await follow(job, signal);
    }
    if (done.status !== 'complete') throw fail(502, done.error?.message || (typeof done.error === 'string' && done.error) || 'The engine did not finish the larger picture.', 'enlarge-failed');
    const drawn = await engine.enlarged(environmentId, job.promptId);
    job.status = 'saving';
    let large = sharp(drawn, { limitInputPixels: 80_000_000 }).removeAlpha().resize({ width: size.width, height: size.height, fit: 'fill' });
    // The engine draws colours only: what was see-through is enlarged beside it and put back.
    if (!(await sharp(picture.buffer).stats()).isOpaque) large = sharp(await large.png().toBuffer())
      .joinChannel(await sharp(picture.buffer).extractChannel('alpha').resize({ width: size.width, height: size.height, fit: 'fill' }).png().toBuffer());
    return { buffer: await large.png().toBuffer(), width: size.width, height: size.height, enlarge: { target: job.target, way: job.way } };
  }

  async function start({ assetId, environmentId, enlarge, ...edit } = {}) {
    if (closed) throw fail(503, 'Image editing is closed.');
    const chosen = { target: '4k', way: DEFAULT_WAY, ...enlarge };
    if (!isEnlarge(chosen)) throw fail(400, 'Choose 2x or 4k and one way of enlarging.');
    if (Boolean(assetId) === Boolean(edit.sourceId)) throw fail(400, 'Choose one picture to make larger.');
    const place = environment(environmentId), { items } = await engine.enlargeWays(place), way = items.find(item => item.id === chosen.way);
    if (!way?.available) throw fail(409, way?.reason || 'This way of enlarging is not on this PC.', 'no-way');
    const same = assetId && [...jobs.values()].find(job => job.assetId === assetId && job.target === chosen.target && job.way === chosen.way && RUNNING.includes(job.status));
    if (same) return view(same);
    const source = assetId ? await postprocessing.createSource({ assetId }) : postprocessing.getSource(edit.sourceId);
    if (assetId && !enlargedSize(source, chosen.target)) throw fail(409, 'This picture is already that large.', 'large-enough');
    return view(run({ id: randomUUID(), status: 'working', target: chosen.target, way: chosen.way, wayName: way.name, environmentId: place, ...(assetId ? { assetId } : {}), startedAt: new Date().toISOString() }, { ...edit, sourceId: source.id }));
  }
  function run(job, body) {
    const controller = new AbortController();
    jobs.set(job.id, job); controllers.set(job.id, controller); asked.set(job.id, body); keep();
    for (const [id, old] of jobs) if (jobs.size > KEPT && !RUNNING.includes(old.status)) jobs.delete(id);
    const work = postprocessing.save(body, { enlarge: picture => draw(job, picture, controller.signal) })
      .then(result => Object.assign(job, { status: 'complete', result }),
        error => Object.assign(job, controller.signal.aborted ? { status: 'stopped' } : { status: 'failed', error: { code: error.code || null, message: troubleText(error) } }))
      .finally(() => { working.delete(work); controllers.delete(job.id); if (!closed) { asked.delete(job.id); keep(); } });
    working.add(work);
    return job;
  }
  /** Goes on with what was being made when AWIW closed. */
  function resume() { for (const { job, body } of left.splice(0)) run({ ...job, status: 'working', again: true }, body); }

  async function handle({ method, path, query, body = {} }) {
    const [, id, stop] = /^\/api\/image-postprocessing\/enlarge(?:\/([a-f0-9-]{36})(\/stop)?)?$/.exec(path) || [];
    if (!id && path !== '/api/image-postprocessing/enlarge') return null;
    if (!id && method === 'GET') { const place = environment(query?.get('environmentId')); return { data: { environmentId: place, default: DEFAULT_WAY, ...await engine.enlargeWays(place) } }; }
    if (!id && method === 'POST') return { status: 202, data: { job: await start(body) } };
    if (id && method === (stop ? 'POST' : 'GET')) {
      const job = jobs.get(id);
      if (!job) throw fail(404, 'This enlarging is no longer known.');
      if (stop) controllers.get(id)?.abort();
      return { data: { job: view(job) } };
    }
    throw fail(405, 'Start or stop an enlarging with POST; read one with GET.');
  }
  return { start, resume, handle, async close() { closed = true; for (const controller of controllers.values()) controller.abort(); await Promise.allSettled([...working]); } };
}
