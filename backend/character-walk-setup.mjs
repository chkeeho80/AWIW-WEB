import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// What a walk is cut out with: BEN3 (Prama LLC, MIT), a background-removal model, and the small ComfyUI node that
// loads it for ComfyUI's own Remove Background node. Neither ships with the app: both are fetched once, from pinned
// revisions and checked against pinned hashes, into the ComfyUI the app uses.
// Two calls in the node are put right after the file has been checked (`fix.edits`): its resize has a fallback for a
// Python without OpenCV (the app's ComfyUI has none) that hands the picture over in the wrong layout and fails, and
// ComfyUI 0.48's Remove Background node hands encode_image a resolution the node did not take (BEN3 keeps its own size).
const commit = 'ca2cffeee06141401bf860e7ca755d67dfc0b7be', revision = '7b3e49e2b12e5ea3fc18ca52a410dc9fe3e9f538';
export const WALK_CUT_PROFILE = Object.freeze({
  folder: 'ComfyUI-BEN3', repository: 'https://github.com/smthemex/ComfyUI-BEN3', commit,
  files: [
    ['__init__.py', 226, 'f9078a0aa307b509e7b1494c270f259105831e91c23aa81947eb8b138ab6ff57'],
    ['ben3_arch.py', 12705, 'ee96fa6f02abc100f803ab03dd01fbb4edc579678f6861adcb9609ad7ab64eab'],
    ['ben3_config.py', 4197, '64bb886ae3a324cea9421fbcb6181289858e6754d083cdce2d3f6a491f54ee23'],
    ['ben3_model.py', 8511, '7241162765db55799dfc3a0cf6f5682769c019d3df8a6953c13eb7740fa55762'],
    ['nodes.py', 3583, '8bff10d9c7e19b5e09a6a6c6b6708d03d15366d5985c2b45dd6fe82ab7f74765'],
  ].map(([name, bytes, sha256]) => ({ name, bytes, sha256, url: `https://raw.githubusercontent.com/smthemex/ComfyUI-BEN3/${commit}/${name}` })),
  fix: { name: 'ben3_model.py', edits: [
    { from: '            x = img_chw.permute(1, 2, 0).unsqueeze(0).float()\n            out = comfy.utils.common_upscale(x, size, size, "lanczos", "disabled")[0]\n            out = out.permute(2, 0, 1)\n',
      to: '            # AWIW: common_upscale takes NCHW; the original handed it NHWC, which fails without OpenCV.\n            out = comfy.utils.common_upscale(img_chw.unsqueeze(0).float(), size, size, "lanczos", "disabled")[0]\n' },
    { from: '    def encode_image(self, image):\n',
      to: '    def encode_image(self, image, image_size=None):  # AWIW: ComfyUI 0.48 passes the node\'s resolution; BEN3 keeps its own size.\n' },
  ] },
  model: { name: 'ben3.pth', bytes: 464534494, sha256: '9cdac727cb8df75158fc996af8c311b5f61590e638710b6b8af3c6eee4f90e97',
    url: `https://huggingface.co/PramaLLC/BEN3/resolve/${revision}/ben3.pth`, page: 'https://huggingface.co/PramaLLC/BEN3', license: 'MIT' },
});
const fixed = (item, bytes) => { if (item.name !== WALK_CUT_PROFILE.fix.name) return bytes;
  return Buffer.from(WALK_CUT_PROFILE.fix.edits.reduce((text, { from, to }) => {
    if (text.split(from).length !== 2) throw fail(502, 'The BEN3 node is not the pinned revision.'); return text.replace(from, to); }, bytes.toString('utf8')), 'utf8'); };
const hashFile = file => new Promise((resolve, reject) => { const digest = createHash('sha256'); createReadStream(file).on('data', chunk => digest.update(chunk)).on('error', reject).on('end', () => resolve(digest.digest('hex'))); });

// What is on disk. A file that is there but is neither the pinned one nor the one this installer writes was put
// there by someone else: it is reported and never overwritten.
export async function inspectWalkCut(root) {
  const folder = path.join(root, 'custom_nodes', WALK_CUT_PROFILE.folder), target = path.join(root, 'models', 'background_removal', WALK_CUT_PROFILE.model.name);
  let node = true, foreign = '';
  for (const item of WALK_CUT_PROFILE.files) {
    const bytes = await fs.readFile(path.join(folder, item.name)).catch(() => null);
    if (!bytes) { node = false; continue; }
    // (A checkout on Windows may hold the same text with CRLF line ends.) The file that gets the fix counts when it
    // is the pinned text with the fixes in it; with only some of them (an earlier install) it is simply written again.
    const { fix } = WALK_CUT_PROFILE, text = bytes.toString('utf8').replaceAll(String.fromCharCode(13, 10), String.fromCharCode(10)), mine = item.name === fix.name;
    const original = mine ? fix.edits.reduce((value, { from, to }) => value.replace(to, from), text) : text;
    if (sha(Buffer.from(original, 'utf8')) !== item.sha256) { node = false; foreign ||= WALK_CUT_PROFILE.folder + '/' + item.name; }
    else if (mine && fix.edits.some(({ to }) => !text.includes(to))) node = false;
  }
  const info = await fs.stat(target).catch(() => null);
  let model = false; if (info?.isFile()) { if (info.size === WALK_CUT_PROFILE.model.bytes) model = true; else foreign ||= 'models/background_removal/' + WALK_CUT_PROFILE.model.name; }
  return { folder, target, node, model, foreign };
}
export async function installWalkCut(root, { fetcher = fetch, onProgress = () => {}, signal } = {}) {
  if (!(await fs.stat(path.join(root, 'main.py')).catch(() => null))?.isFile()) throw fail(409, 'The ComfyUI folder could not be found.');
  const now = await inspectWalkCut(root);
  if (now.foreign) throw fail(409, 'A different ' + now.foreign + ' is already in ComfyUI. It was kept; move it away to let the app install BEN3.');
  if (!now.node) {
    onProgress({ stage: 'node' });
    const ready = [];
    for (const item of WALK_CUT_PROFILE.files) {
      const response = await fetcher(item.url, { redirect: 'error', signal }); if (!response.ok) throw fail(502, 'The BEN3 node could not be downloaded (' + response.status + ').');
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length !== item.bytes || sha(bytes) !== item.sha256) throw fail(502, 'The BEN3 node download did not match its pinned hash. Nothing was installed.');
      ready.push([item.name, fixed(item, bytes)]);
    }
    await fs.mkdir(now.folder, { recursive: true });
    for (const [name, bytes] of ready) await fs.writeFile(path.join(now.folder, name), bytes);
    await fs.writeFile(path.join(now.folder, '.awiw-walk-cut.json'), JSON.stringify({ repository: WALK_CUT_PROFILE.repository, commit, fixed: WALK_CUT_PROFILE.fix.name, installedAt: new Date().toISOString() }, null, 2));
  }
  if (!now.model) {
    const item = WALK_CUT_PROFILE.model; onProgress({ stage: 'model', downloadedBytes: 0 });
    const response = await fetcher(item.url, { signal }); if (!response.ok || !response.body) throw fail(502, 'The BEN3 model could not be downloaded (' + response.status + ').');
    await fs.mkdir(path.dirname(now.target), { recursive: true });
    const part = now.target + '.' + randomUUID() + '.part', digest = createHash('sha256'); let size = 0, told = 0;
    try {
      await pipeline(Readable.fromWeb(response.body), new Transform({ transform(chunk, _, done) {
        size += chunk.length; if (size > item.bytes) { done(fail(502, 'The BEN3 model download is larger than expected.')); return; }
        digest.update(chunk); if (size - told > 4 * 1024 ** 2) { told = size; onProgress({ stage: 'model', downloadedBytes: size }); } done(null, chunk);
      } }), createWriteStream(part, { flags: 'wx' }), { signal });
      if (size !== item.bytes || digest.digest('hex') !== item.sha256) throw fail(502, 'The BEN3 model download did not match its pinned hash. Nothing was installed.');
      await fs.rename(part, now.target);
    } finally { await fs.rm(part, { force: true }).catch(() => {}); }
  } else if (await hashFile(now.target) !== WALK_CUT_PROFILE.model.sha256) throw fail(409, 'The ben3.pth in ComfyUI is not the expected file. It was kept; move it away to let the app install BEN3.');
}

// The one setup a walk needs, for the ComfyUI the app is using: what is there, installing what is missing, and
// restarting ComfyUI (only one the app started itself) so the node is loaded.
export function createCharacterWalkSetup({ app, cutout, environmentId, inspect = inspectWalkCut, install = installWalkCut } = {}) {
  let job = null;
  const place = async () => {
    const id = await environmentId(); if (!id) return null;
    const list = (await app({ path: '/api/comfy/environments' })).data, item = (list?.items || list || []).find(one => one.id === id);
    return item ? { id, root: typeof item.root === 'string' && path.isAbsolute(item.root) ? item.root : '' } : null;
  };
  const loaded = async id => Boolean((await cutout().capabilities(id).catch(() => null))?.fine);
  async function status() {
    const base = { ready: false, bytes: WALK_CUT_PROFILE.model.bytes, page: WALK_CUT_PROFILE.model.page, license: WALK_CUT_PROFILE.model.license };
    if (job?.stage && !['done', 'failed'].includes(job.stage)) return { ...base, canInstall: false, installing: true, stage: job.stage, downloadedBytes: job.downloadedBytes || 0 };
    const here = await place().catch(() => null);
    if (!here) return { ...base, canInstall: false, why: 'offline', message: 'Start ComfyUI first.', ...(job?.error ? { error: job.error } : {}) };
    if (await loaded(here.id)) return { ...base, ready: true, canInstall: false };
    if (!here.root) return { ...base, canInstall: false, why: 'remote', message: 'This ComfyUI is not on this computer. Put the ComfyUI-BEN3 node and ben3.pth into it by hand.' };
    const disk = await inspect(here.root).catch(() => null);
    // (bytes: what is still to download; the node itself is a few kilobytes.)
    return { ...base, bytes: disk?.model ? 0 : base.bytes, canInstall: !disk?.foreign, installed: Boolean(disk?.node && disk?.model), ...(disk?.foreign ? { why: 'foreign', message: 'A different ' + disk.foreign + ' is already in ComfyUI.' } : disk?.node && disk?.model ? { why: 'restart', message: 'BEN3 is installed. Restart ComfyUI to load it.' } : {}), ...(job?.error ? { error: job.error } : {}) };
  }
  async function restart(here) {
    const query = { view: 'summary' }, at = '/api/comfy/environments/' + encodeURIComponent(here.id) + '/runtime';
    const runtime = (await app({ path: at, query })).data?.runtime;
    if (runtime?.state !== 'running' || !runtime.owned || !runtime.id) throw fail(409, 'BEN3 is installed. Restart ComfyUI to load it (it was not started by the app, so the app cannot restart it).');
    const queue = await cutout().queue(here.id).catch(() => null);
    if (queue && (queue.queue_running?.length || queue.queue_pending?.length)) throw fail(409, 'BEN3 is installed. ComfyUI is busy; restart it when its work is done.');
    await app({ method: 'POST', path: at + '/restart', query, body: { runId: runtime.id } });
    for (let n = 0; n < 150; n++) { await wait(2000); if (await loaded(here.id)) return; }
    throw fail(504, 'ComfyUI did not come back with BEN3 loaded. Check the ComfyUI log.');
  }
  function start() {
    if (job?.stage && !['done', 'failed'].includes(job.stage)) return job;
    const mine = job = { stage: 'checking', downloadedBytes: 0 };
    mine.done = (async () => {
      try {
        const here = await place(); if (!here) throw fail(503, 'Start ComfyUI first.');
        if (await loaded(here.id)) { mine.stage = 'done'; return; }
        if (!here.root) throw fail(409, 'This ComfyUI is not on this computer.');
        await install(here.root, { onProgress: value => Object.assign(mine, value) });
        mine.stage = 'restarting'; await restart(here); mine.stage = 'done';
      } catch (error) { mine.error = String(error?.message || 'BEN3 could not be installed.').slice(0, 400); mine.stage = 'failed'; }
    })();
    return mine;
  }
  return { status, ready: async () => { const id = await environmentId(); return Boolean(id && await loaded(id)); },
    async handle({ method }) {
      if (method === 'POST') { start(); return { status: 202, data: await status() }; }
      if (method !== 'GET' && method !== 'HEAD') throw fail(405, 'Method not allowed.');
      return { data: await status() };
    },
    busy: () => Boolean(job?.stage && !['done', 'failed'].includes(job.stage)) };
}
