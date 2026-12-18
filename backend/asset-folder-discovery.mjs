import { readdir, stat, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { directoryRoots } from './directories.mjs';
import { containsPath as inside } from './file-paths.mjs';

// First-run discovery: looks for the folders other image apps keep their
// models and outputs in, and counts what is there. It only lists and counts;
// registering a folder stays the user's choice through the source owners.
// No .bin here: a wide folder search would take unrelated .bin data files for model folders.
const MODEL_EXTENSIONS = new Set(['.safetensors', '.ckpt', '.gguf', '.pt', '.pth', '.sft']);
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const SKIP_DIRS = new Set(['windows', 'program files', 'program files (x86)', 'programdata', '$recycle.bin', 'system volume information',
  'recovery', 'perflogs', 'node_modules', '.git', '__pycache__', 'venv', '.venv', 'python_embeded', 'site-packages', 'appdata']);
const COUNT_LIMIT = 60000, COUNT_DEPTH = 7, COUNT_BUDGET_MS = 6000;

async function isDir(target) { try { return (await stat(target)).isDirectory(); } catch { return false; } }
async function isFile(target) { try { return (await stat(target)).isFile(); } catch { return false; } }
async function children(target) {
  try { return (await readdir(target, { withFileTypes: true })).filter(entry => entry.isDirectory() && !entry.isSymbolicLink()).map(entry => entry.name); }
  catch { return []; }
}

// Each recogniser receives a folder and answers with the app it belongs to.
const RECOGNISERS = [
  async dir => await isDir(path.join(dir, 'ComfyUI', 'models')) && /comfyui/i.test(path.basename(dir))
    ? { app: 'ComfyUI', root: dir, models: path.join(dir, 'ComfyUI', 'models'), images: path.join(dir, 'ComfyUI', 'output') } : null,
  async dir => await isFile(path.join(dir, 'main.py')) && await isDir(path.join(dir, 'models')) && await isDir(path.join(dir, 'custom_nodes'))
    ? { app: 'ComfyUI', root: dir, models: path.join(dir, 'models'), images: path.join(dir, 'output') } : null,
  // ComfyUI Desktop keeps a base folder with models/ and output/ but no main.py.
  async dir => /^comfyui$/i.test(path.basename(dir)) && await isDir(path.join(dir, 'models')) && await isDir(path.join(dir, 'output'))
    ? { app: 'ComfyUI', root: dir, models: path.join(dir, 'models'), images: path.join(dir, 'output') } : null,
  async dir => await isDir(path.join(dir, 'Data', 'Models'))
    ? { app: 'Stability Matrix', root: dir, models: path.join(dir, 'Data', 'Models'), images: path.join(dir, 'Data', 'Images') } : null,
  async dir => (await isFile(path.join(dir, 'webui.py')) || await isFile(path.join(dir, 'launch.py'))) && await isDir(path.join(dir, 'models', 'Stable-diffusion'))
    ? { app: /forge/i.test(dir) ? 'Forge' : 'Stable Diffusion WebUI', root: dir, models: path.join(dir, 'models'), images: path.join(dir, 'outputs') } : null,
  async dir => await isFile(path.join(dir, 'entry_with_update.py')) && await isDir(path.join(dir, 'models'))
    ? { app: 'Fooocus', root: dir, models: path.join(dir, 'models'), images: path.join(dir, 'outputs') } : null,
  async dir => await isDir(path.join(dir, 'Fooocus', 'models')) && await isFile(path.join(dir, 'Fooocus', 'entry_with_update.py'))
    ? { app: 'Fooocus', root: dir, models: path.join(dir, 'Fooocus', 'models'), images: path.join(dir, 'Fooocus', 'outputs') } : null,
  async dir => await isFile(path.join(dir, 'invokeai.yaml')) && await isDir(path.join(dir, 'models'))
    ? { app: 'InvokeAI', root: dir, models: path.join(dir, 'models'), images: path.join(dir, 'outputs', 'images') } : null,
];

// Folders people build by hand: a models folder laid out like ComfyUI or
// WebUI, and an output folder. Their app is unknown, so they carry a kind.
const MODEL_SUBFOLDERS = new Set(['checkpoints', 'loras', 'lora', 'diffusion_models', 'unet', 'vae', 'stable-diffusion', 'clip', 'text_encoders', 'embeddings', 'controlnet', 'upscale_models']);
RECOGNISERS.push(
  async dir => (await children(dir)).filter(name => MODEL_SUBFOLDERS.has(name.toLowerCase())).length >= 2
    ? { app: 'models-folder', root: dir, models: dir, images: null } : null,
  async dir => /^(outputs?|output[ _-].*|.*[ _-]outputs?)$/i.test(path.basename(dir))
    ? { app: 'images-folder', root: dir, models: null, images: dir } : null,
);

async function recognise(dir) {
  for (const test of RECOGNISERS) { const found = await test(dir); if (found) return found; }
  return null;
}
// The output folder of the ComfyUI installed at dir, or null when dir is not a ComfyUI folder.
export async function comfyOutputFolder(dir) {
  const found = await recognise(dir);
  return found?.app === 'ComfyUI' ? found.images : null;
}

async function count(root, kind, signal) {
  const extensions = kind === 'models' ? MODEL_EXTENSIONS : IMAGE_EXTENSIONS, started = Date.now();
  const result = { files: 0, loras: 0, bytes: 0, partial: false };
  let visited = 0;
  async function walk(dir, depth) {
    if (signal?.aborted || result.partial) return;
    if (depth > COUNT_DEPTH || visited >= COUNT_LIMIT || Date.now() - started > COUNT_BUDGET_MS) { result.partial = true; return; }
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (++visited >= COUNT_LIMIT) { result.partial = true; return; }
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name.toLowerCase())) await walk(full, depth + 1); continue; }
      if (!entry.isFile() || !extensions.has(path.extname(entry.name).toLowerCase())) continue;
      result.files++;
      if (kind === 'models') {
        if (/lora|lycoris/i.test(path.relative(root, full))) result.loras++;
        try { result.bytes += (await stat(full)).size; } catch { /* A vanished file is simply not counted. */ }
      }
    }
  }
  await walk(root, 0);
  return result;
}

// Places worth a look: every drive root and the user's own folders, two levels down.
async function searchRoots() {
  const home = homedir(), roots = (await directoryRoots()).map(item => item.path);
  return [...new Set([...roots, path.join(home, 'Documents'), path.join(home, 'Desktop'), path.join(home, 'Downloads')].map(value => path.resolve(value)))];
}

export async function discoverAssetFolders({ appRoot = '', registered = async () => ({ models: [], images: [] }), signal, roots } = {}) {
  const started = Date.now(), seen = new Map();
  const candidates = [];
  for (const base of roots || await searchRoots()) {
    signal?.throwIfAborted();
    if (!await isDir(base)) continue;
    const level1 = (await children(base)).filter(name => !SKIP_DIRS.has(name.toLowerCase()) && !name.startsWith('.'));
    candidates.push(base);
    for (const name of level1) {
      const one = path.join(base, name);candidates.push(one);
      for (const inner of (await children(one)).filter(n => !SKIP_DIRS.has(n.toLowerCase()) && !n.startsWith('.')).slice(0, 80)) candidates.push(path.join(one, inner));
    }
  }
  for (const dir of candidates) {
    signal?.throwIfAborted();
    if (appRoot && inside(appRoot, dir)) continue;
    const found = await recognise(dir);
    if (!found) continue;
    let real;try { real = await realpath(found.models || found.images); } catch { continue; }
    if (appRoot && inside(appRoot, real)) continue;
    // A recognised app owns the folders inside it; a generic match inside one is skipped.
    if ([...seen.keys()].some(existing => inside(existing, real) || inside(real, existing))) continue;
    if (found.images && !found.models && [...seen.values()].some(other => other.images && inside(other.images, found.images))) continue;
    seen.set(real, found);
  }
  const current = await registered();
  const covered = (list, target) => list.some(source => inside(source, target) || inside(target, source));
  const items = [];
  for (const [, found] of seen) {
    signal?.throwIfAborted();
    const modelsPath = found.models ? await realpath(found.models).catch(() => null) : null;
    const models = modelsPath ? await count(modelsPath, 'models', signal) : null;
    const imagesPath = found.images && await isDir(found.images) ? found.images : null;
    const images = imagesPath ? await count(imagesPath, 'images', signal) : null;
    if (!models?.files && !images?.files) continue;
    items.push({
      app: found.app, root: found.root,
      models: models?.files ? { path: modelsPath, count: models.files, loras: models.loras, bytes: models.bytes, partial: models.partial, registered: covered(current.models, modelsPath) } : null,
      images: images?.files ? { path: imagesPath, count: images.files, partial: images.partial, registered: covered(current.images, imagesPath) } : null,
    });
  }
  items.sort((a, b) => ((b.models?.count || 0) + (b.images?.count || 0)) - ((a.models?.count || 0) + (a.images?.count || 0)));
  return { items, searchedFolders: candidates.length, elapsedMs: Date.now() - started };
}

// A folder the person picked by hand: use the app layout when it is one,
// otherwise count models and images in the folder itself.
export async function inspectAssetFolder(target, { appRoot = '', registered = async () => ({ models: [], images: [] }), signal } = {}) {
  if (typeof target !== 'string' || !path.isAbsolute(target) || target.includes('\0')) throw Object.assign(new Error('Choose a full folder path.'), { statusCode: 400 });
  let dir;try { dir = await realpath(target); } catch { throw Object.assign(new Error('The folder could not be found or read.'), { statusCode: 400 }); }
  if (!await isDir(dir)) throw Object.assign(new Error('The path is not a folder.'), { statusCode: 400 });
  if (appRoot && inside(appRoot, dir)) throw Object.assign(new Error('This folder belongs to AWIW itself.'), { statusCode: 400 });
  const found = await recognise(dir) || { app: 'folder', root: dir, models: dir, images: dir };
  const current = await registered();
  const covered = (list, value) => list.some(source => inside(source, value) || inside(value, source));
  const models = found.models ? await count(found.models, 'models', signal) : null;
  const imagesPath = found.images && await isDir(found.images) ? found.images : null;
  const images = imagesPath ? await count(imagesPath, 'images', signal) : null;
  return {
    app: found.app, root: found.root,
    models: models?.files ? { path: found.models, count: models.files, loras: models.loras, bytes: models.bytes, partial: models.partial, registered: covered(current.models, found.models) } : null,
    images: images?.files ? { path: imagesPath, count: images.files, partial: images.partial, registered: covered(current.images, imagesPath) } : null,
  };
}
