import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { DEFAULT_WAY, enlargedSize, isEnlarge } from '../shared/image-enlarge.js';
import { fail } from './app-error.mjs';
import { troubleText } from './file-trouble.mjs';
import { jobOver, waitForJob } from './job-wait.mjs';

const KEPT = 50, RUNNING = ['working', 'saving'];
const over = job => job.status === 'complete' ? job.outputsFinalized : jobOver(job) || job.status === 'unknown';

// A larger copy of a picture, drawn by the engine: of a library picture as it is, or of a picture being edited with its edits
// (what image-postprocessing.mjs saves). The original stays, and the prompt and the models go along into the copy.
export function createImageEnlarge({ postprocessing, engine, listEnvironments, cancelPrompt, intervalMs = 700 }) {
  const jobs = new Map(), controllers = new Map(), working = new Set(); let closed = false;
  const environment = id => {
    const found = id || (listEnvironments() || []).find(item => item.setup?.managed && item.setup.origin === 'awiw')?.id;
    if (!found) throw fail(409, 'The drawing engine is not ready yet.', 'no-engine');
    return found;
  };
  const view = job => structuredClone(job);

  async function draw(job, picture, signal) {
    const size = enlargedSize(picture, job.target);
    if (!size) throw fail(409, 'This picture is already that large.', 'large-enough');
    const { environmentId } = job, { promptId } = await engine.enlarge(environmentId, { buffer: picture.buffer, way: job.way, scale: size.scale, maxEdge: Math.max(size.width, size.height) });
    const done = await waitForJob({ signal, intervalMs, done: over, read: () => engine.enlargeJob(environmentId, promptId), readErrorsMs: 60000,
      progress: ({ status, progress }) => JSON.stringify([status, progress]), cancel: () => cancelPrompt(environmentId, promptId) });
    if (done.status !== 'complete') throw fail(502, done.error?.message || (typeof done.error === 'string' && done.error) || 'The engine did not finish the larger picture.', 'enlarge-failed');
    const drawn = await engine.enlarged(environmentId, promptId);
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
    const job = { id: randomUUID(), status: 'working', target: chosen.target, way: chosen.way, wayName: way.name, environmentId: place, ...(assetId ? { assetId } : {}), startedAt: new Date().toISOString() };
    const controller = new AbortController();
    jobs.set(job.id, job); controllers.set(job.id, controller);
    for (const [id, old] of jobs) if (jobs.size > KEPT && !RUNNING.includes(old.status)) jobs.delete(id);
    const work = postprocessing.save({ ...edit, sourceId: source.id }, { enlarge: picture => draw(job, picture, controller.signal) })
      .then(result => Object.assign(job, { status: 'complete', result }),
        error => Object.assign(job, controller.signal.aborted ? { status: 'stopped' } : { status: 'failed', error: { code: error.code || null, message: troubleText(error) } }))
      .finally(() => { working.delete(work); controllers.delete(job.id); });
    working.add(work);
    return view(job);
  }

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
  return { start, handle, async close() { closed = true; for (const controller of controllers.values()) controller.abort(); await Promise.allSettled([...working]); } };
}
