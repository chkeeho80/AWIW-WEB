import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

// Home's one-shot making: one sentence becomes one finished result, saved as
// an asset. Every result made here is remembered so Home's sky shows Home's
// own results first, newest nearest.
export const HOME_KINDS = Object.freeze(['image']);
const ACTIVE = ['downloading', 'generating', 'saving'];
const LIMIT = 200;
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });

export function createHomeCreate({ dataDir, picture, now = () => new Date(), sleep = ms => new Promise(done => setTimeout(done, ms)) }) {
  const file = resolve(dataDir, 'home', 'creations.json');
  let creations = null, current = null, writing = Promise.resolve();

  async function load() {
    if (creations) return creations;
    try { const value = JSON.parse(await readFile(file, 'utf8')); creations = Array.isArray(value.items) ? value.items : []; }
    catch (error) { if (error.code !== 'ENOENT') throw error; creations = []; }
    return creations;
  }
  function save() {
    writing = writing.then(async () => {
      await mkdir(dirname(file), { recursive: true });
      const temp = file + '.tmp';
      await writeFile(temp, JSON.stringify({ version: 1, items: creations }, null, 1));
      await rename(temp, file);
    });
    return writing;
  }
  async function remember(entry) {
    await load();
    if (creations.some(item => item.assetId === entry.assetId)) return;
    creations.unshift(entry);
    creations.length = Math.min(creations.length, LIMIT);
    await save();
  }

  // The running job is the picture engine's job plus what Home asked for.
  async function job() {
    if (!current) return null;
    const inner = picture.job();
    if (!inner || inner.id !== current.innerId) return { ...current };
    const view = { ...current, status: inner.status, download: inner.download || null, progress: inner.progress || null, error: inner.error || null, result: null };
    if (inner.status === 'complete' && inner.image?.assetId) {
      view.result = { kind: current.kind, assetId: inner.image.assetId, url: inner.image.url, assetUrl: inner.image.assetUrl };
      if (!current.remembered) {
        current.remembered = true;
        await remember({ assetId: inner.image.assetId, kind: current.kind, idea: current.idea, model: current.model, createdAt: now().toISOString() });
      }
    }
    return view;
  }

  async function suggest({ idea, kind = 'auto', language = 'ko' } = {}) {
    if (kind !== 'auto' && !HOME_KINDS.includes(kind)) throw fail(400, 'Choose one of the kinds Home can make.', 'invalid-kind');
    const answer = await picture.suggest({ idea, language });
    return { kind: 'image', model: answer.model, prompt: answer.prompt, shape: answer.shape, reason: answer.reason, brain: answer.brain, models: answer.items, environment: answer.environment };
  }

  async function create({ kind = 'image', idea = '', model, prompt, shape } = {}) {
    if (!HOME_KINDS.includes(kind)) throw fail(400, 'Choose one of the kinds Home can make.', 'invalid-kind');
    const running = await job();
    if (running && ACTIVE.includes(running.status)) throw fail(409, 'Home is already making something.', 'busy');
    const text = typeof idea === 'string' ? idea.trim().slice(0, 600) : '';
    const started = await picture.create({ model, prompt, shape, name: 'Home ' + (text.slice(0, 40) || 'picture') });
    current = { id: started.id, innerId: started.id, kind, idea: text, model, prompt: started.prompt, shape: started.shape, startedAt: started.startedAt, status: started.status };
    // Remember the result even when nobody is watching Home when it lands.
    const mine = current;
    (async () => { try { for (let view = await job(); current === mine && view && ACTIVE.includes(view.status); view = await job()) await sleep(1500); } catch {} })();
    return job();
  }
  async function stop() {
    const running = await job();
    if (running && ACTIVE.includes(running.status)) picture.stop();
    return job();
  }
  async function sky() { return { items: (await load()).slice() }; }

  async function handle(method, pathname, body = {}) {
    const route = { '/api/home/sky': ['GET', sky], '/api/home/suggest': ['POST', () => suggest(body)], '/api/home/create': ['POST', () => create(body)],
      '/api/home/job': ['GET', async () => ({ job: await job() })], '/api/home/stop': ['POST', async () => ({ job: await stop() })] }[pathname];
    if (!route) return undefined;
    if (method !== route[0]) throw fail(405, 'Use ' + route[0] + '.', 'method');
    return route[1]();
  }
  return { kinds: HOME_KINDS, sky, suggest, create, job, stop, handle };
}
