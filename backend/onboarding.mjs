import { readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { platform } from 'node:os';
import { managedComfyPaths } from './comfy-managed-paths.mjs';

// First-run state for Home. The welcome flow shows while nothing of the
// user's own is registered, or once it has begun until it is finished or
// skipped: bringing in folders must not end it before the later steps. The
// built-in ComfyUI output folder is registered by the app itself and does not count.
const STEPS = ['assets', 'engine', 'civitai', 'ai', 'picture'];
const key = value => platform() === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);

export function createOnboarding({ dataDir, appRoot, listModelSources, listImageSources }) {
  const file = path.join(dataDir, 'onboarding.json');
  async function read() { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return {}; } }
  async function state() {
    const saved = await read(), managed = key(managedComfyPaths(appRoot).outputDirectory);
    const modelSources = listModelSources().length, imageSources = listImageSources().filter(source => key(source.path) !== managed).length;
    const completedAt = typeof saved.completedAt === 'string' ? saved.completedAt : null;
    const step = STEPS.includes(saved.step) ? saved.step : null;
    return { firstRun: !completedAt && (step !== null || (modelSources === 0 && imageSources === 0)), step, completedAt, outcome: saved.outcome || null, modelSources, imageSources };
  }
  async function write(value) { const temp = file + '.tmp'; await writeFile(temp, JSON.stringify(value)); await rename(temp, file); }
  // Records the last step the flow finished, so it resumes there next visit.
  async function progress(step) {
    if (!STEPS.includes(step)) throw Object.assign(new Error(`Use one of: ${STEPS.join(', ')}.`), { statusCode: 400 });
    const saved = await read();
    if (typeof saved.completedAt === 'string') return state();
    await write({ ...saved, step, stepAt: new Date().toISOString() });
    return state();
  }
  async function complete(outcome = 'finished') {
    if (!['finished', 'skipped'].includes(outcome)) throw Object.assign(new Error('Use finished or skipped.'), { statusCode: 400 });
    await write({ completedAt: new Date().toISOString(), outcome });
    return state();
  }
  async function reset() { await write({}); return state(); }
  async function handle(method, pathname, body) {
    if (pathname === '/api/onboarding' && method === 'GET') return state();
    if (pathname === '/api/onboarding/complete' && method === 'POST') return complete(body?.outcome ?? 'finished');
    if (pathname === '/api/onboarding/progress' && method === 'POST') return progress(body?.step);
    if (pathname === '/api/onboarding/reset' && method === 'POST') return reset();
    return undefined;
  }
  return { state, progress, complete, reset, handle };
}
