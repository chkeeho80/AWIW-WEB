import { containsPath } from './file-paths.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { managedComfyPaths } from './comfy-managed-paths.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

// First-run state for Home. The welcome flow shows while nothing of the
// user's own is registered, or once it has begun until it is finished or
// skipped: bringing in folders must not end it before the later steps. The model
// folders and the output folder of the built-in ComfyUI are registered by the app
// itself and do not count: with them a fresh installation was never welcomed.
const STEPS = ['assets', 'engine', 'civitai', 'ai'];

export function createOnboarding({ dataDir, appRoot, listModelSources, listImageSources }) {
  const file = path.join(dataDir, 'onboarding.json');
  // (A file that is there and cannot be read: the welcome was met before, and does not come back over a person's work.)
  async function read() {
    try { return JSON.parse(await readFile(file, 'utf8')); }
    catch (error) { return error.code === 'ENOENT' ? {} : { completedAt: new Date(0).toISOString() }; }
  }
  async function state() {
    const saved = await read(), { root, outputDirectory } = managedComfyPaths(appRoot), own = ({ path: folder }) => ![root, outputDirectory].some(place => containsPath(place, folder));
    const modelSources = listModelSources().filter(own).length, imageSources = listImageSources().filter(own).length;
    const completedAt = typeof saved.completedAt === 'string' ? saved.completedAt : null;
    const step = STEPS.includes(saved.step) ? saved.step : null;
    return { firstRun: !completedAt && (step !== null || (modelSources === 0 && imageSources === 0)), step, completedAt, outcome: saved.outcome || null, modelSources, imageSources };
  }
  async function write(value) { const temp = file + '.tmp'; await writeFile(temp, JSON.stringify(value)); await replaceAtomicFile(temp, file); }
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
  async function handle(method, pathname, body) {
    if (pathname === '/api/onboarding' && method === 'GET') return state();
    if (pathname === '/api/onboarding/complete' && method === 'POST') return complete(body?.outcome ?? 'finished');
    if (pathname === '/api/onboarding/progress' && method === 'POST') return progress(body?.step);
    return undefined;
  }
  return { state, progress, complete, handle };
}
