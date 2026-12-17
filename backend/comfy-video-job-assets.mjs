import { promises as fs } from 'node:fs';
import path from 'node:path';
import { creationSource } from './reminique-evidence.mjs';
import { strictlyInsidePath as inside, fileSignature as signature } from './file-paths.mjs';
import { fail } from './app-error.mjs';
import { previewAudioFile } from './audio-output-preview.mjs';

const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const identity = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const key = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const VIDEO = new Set(['.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi']);
const AUDIO = new Set(['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.opus']);

function recordedPath(root, file, noun = 'video') {
  if (typeof file.filename !== 'string' || !file.filename || file.filename.length > 255 || /[<>:"/\\|?*\x00-\x1f]/.test(file.filename) || /[. ]$/.test(file.filename)) throw fail(409, `The recorded ${noun} filename is invalid.`);
  const folder = file.subfolder || '';
  if (typeof folder !== 'string' || folder.length > 1600 || /^[\\/]|^[A-Za-z]:/.test(folder)) throw fail(409, `The recorded ${noun} folder is invalid.`);
  const parts = folder.split(/[\\/]/).filter(Boolean);
  if (parts.some(part => part === '.' || part === '..' || /[<>:"|?*\x00-\x1f]/.test(part) || /[. ]$/.test(part))) throw fail(409, `The recorded ${noun} folder is invalid.`);
  return path.join(root, ...parts, file.filename);
}

// Connect an already-saved, owned result to Assets. This service never fetches,
// converts, copies or generates media, including when its selected format failed.
export function createComfyVideoJobAssets({ kind = 'video', getJob, getOutputLocation, indexVideo, onRegistration = async () => {}, previewAudio = previewAudioFile } = {}) {
  if (!['video', 'music'].includes(kind)) throw new TypeError('Choose video or music asset registration.');
  const audio = kind !== 'video', extensions = audio ? AUDIO : VIDEO, origin = 'composer-' + kind, noun = audio ? 'audio' : 'video', label = audio ? 'Music' : 'Video';
  const pending = new Map(), attempted = new Set(); let closed = false, queue = Promise.resolve();
  const ordinary = job => job?.origin === origin && !job.purpose && !job.relay && !job.director && !job.directorVerification && !job.directorProjectId;
  // The finished output this composer recorded for the job: its own, complete, and of this composer's media type.
  async function recorded(environmentId, promptId, fileIndex) {
    const job = await getJob(environmentId, promptId);
    if (!job || job.environmentId !== environmentId || job.promptId !== promptId || !ordinary(job)) throw fail(404, `This ${noun} result does not belong to the selected ${label} composer environment.`);
    if (job.status !== 'complete' || job.outputsFinalized === false) throw fail(409, `Wait for the ${noun} result to finish before opening it in Assets.`);
    const file = job.files?.[fileIndex];
    if (!file || !extensions.has(path.extname(file.filename || '').toLowerCase()) || file.type && file.type !== 'output') throw fail(404, `This result does not contain the selected saved ${noun}. Choose its ${audio ? 'audio' : 'MP4 video'} output.`);
    return { job, file };
  }
  // Where that output is on this PC, inside the verified ComfyUI output folder, with a check that it is still the same file.
  async function place(environmentId, job, file) {
    const location = await getOutputLocation(environmentId);
    if (!location?.browseable || typeof location.root !== 'string' || !path.isAbsolute(location.root)) throw fail(409, `This ComfyUI output folder cannot be verified on this PC. Open or register the ${noun} from its actual saved folder instead.`);
    const root = path.resolve(location.root), rootInfo = await fs.lstat(root, { bigint: true });
    if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink() || key(await fs.realpath(root)) !== key(root)) throw fail(403, 'The ComfyUI output folder moved or redirects to another location.');
    let filename;
    if (file.role === 'download') {
      if (job.delivery?.localSaved !== true || typeof file.localPath !== 'string' || !path.isAbsolute(file.localPath)) throw fail(409, `This converted ${noun} has no verified local copy. Its original output can still be opened in Assets.`);
      filename = path.resolve(file.localPath);
      if (key(filename) !== key(recordedPath(root, file, noun))) throw fail(409, `The converted ${noun} no longer matches its recorded output folder.`);
    } else filename = recordedPath(root, file, noun);
    if (!inside(root, filename)) throw fail(403, `The recorded ${noun} is outside the ComfyUI output folder.`);
    const inspect = async () => {
      const currentRoot = await fs.lstat(root, { bigint: true });
      if (!currentRoot.isDirectory() || currentRoot.isSymbolicLink() || currentRoot.dev !== rootInfo.dev || currentRoot.ino !== rootInfo.ino || key(await fs.realpath(root)) !== key(root)) throw fail(403, `The ComfyUI output folder changed while opening the ${noun}.`);
      let parent = path.dirname(filename);
      while (key(parent) !== key(root)) {
        const info = await fs.lstat(parent);
        if (!info.isDirectory() || info.isSymbolicLink() || key(await fs.realpath(parent)) !== key(parent)) throw fail(403, `Linked ${noun} output folders are not accepted.`);
        parent = path.dirname(parent);
      }
      const info = await fs.lstat(filename, { bigint: true });
      if (!info.isFile() || info.isSymbolicLink() || key(await fs.realpath(filename)) !== key(filename)) throw fail(403, `Only the original regular ${noun} file can be opened in Assets.`);
      if (info.size < 1n) throw fail(409, `The saved ${noun} file is empty.`);
      return signature(info);
    };
    return { root, filename, inspect };
  }
  const unavailable = error => ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code) ? fail(409, `The saved ${noun} or its local output folder is unavailable. Refresh the output folder before trying again.`) : error;
  // Music only: what the AI can know of a finished song before (or without) saving it, measured from the file.
  async function preview(environmentId, promptId, fileIndex, signal) {
    if (closed) throw fail(503, `${label} output previews are shutting down.`);
    if (!audio) throw fail(404, 'Video outputs are previewed as frames by the video media owner.');
    if (!identity(environmentId) || !identity(promptId) || !Number.isSafeInteger(fileIndex) || fileIndex < 0) throw fail(400, `Choose a recorded ${noun} file index. Paths and URLs are not accepted.`);
    try {
      const { job, file } = await recorded(environmentId, promptId, fileIndex), { filename, inspect } = await place(environmentId, job, file);
      const before = await inspect(), measured = await previewAudio(filename, { signal });
      if (await inspect() !== before) throw fail(409, `The saved ${noun} changed while it was measured.`);
      const registration = job.assetRegistrations?.[fileIndex];
      return { environmentId, promptId, fileIndex, name: file.filename, savedAssetId: registration?.status === 'complete' ? registration.assetId : null, ...measured };
    } catch (error) { throw unavailable(error); }
  }
  async function connect(environmentId, promptId, body = {}) {
    if (closed) throw fail(503, `${label} asset registration is shutting down.`);
    if (!identity(environmentId) || !identity(promptId) || !plain(body) || Object.keys(body).some(name => name !== 'fileIndex') || !Number.isSafeInteger(body.fileIndex) || body.fileIndex < 0) throw fail(400, `Choose a recorded ${noun} file index. Paths and URLs are not accepted.`);
    const operationKey = JSON.stringify([environmentId, promptId, body.fileIndex]);
    if (pending.has(operationKey)) return pending.get(operationKey);
    let owned = false;
    const operation = (async () => {
      const { job, file } = await recorded(environmentId, promptId, body.fileIndex);
      owned = true;
      if (!plain(job.settings) || typeof (job.recipeId || job.settings.recipeId) !== 'string') throw fail(409, `The original ${noun} generation settings are unavailable.`);
      const { root, filename, inspect } = await place(environmentId, job, file);
      const fileSignature = await inspect();
      const generation = { version: 1, environmentId, promptId, fileIndex: body.fileIndex, recipeId: job.recipeId || job.settings.recipeId, settings: structuredClone(job.settings), ...(job.createdAt ? { createdAt: job.createdAt } : {}) };
      // Keep the closed origin label after job history expires. Do not copy
      // work ids or change the settings used to reproduce the result.
      const source = creationSource(job.madeBy);
      if (source) generation.creationSource = source;
      // Serialize only the small catalog mutations; sibling results must not
      // race to register the same previously-unregistered output subfolder.
      const indexed = queue.then(async () => {
        if (await inspect() !== fileSignature) throw fail(409, `The saved ${noun} changed before it could be registered.`);
        return indexVideo(filename, { [audio ? 'musicGeneration' : 'videoGeneration']: generation, expectedSignature: fileSignature, outputRoot: root });
      });
      queue = indexed.catch(() => {});
      const asset = await indexed;
      if (await inspect() !== fileSignature) throw fail(409, `The saved ${noun} changed while it was registered. Refresh its folder before reusing settings.`);
      const receipt = { assetId: asset.assetId, path: filename, environmentId, promptId, fileIndex: body.fileIndex };
      await onRegistration(environmentId, promptId, body.fileIndex, { status: 'complete', ...receipt });
      return receipt;
    })().catch(async error => {
      error = unavailable(error);
      if (owned) await onRegistration(environmentId, promptId, body.fileIndex, { status: 'failed', fileIndex: body.fileIndex, error: error.message }).catch(() => {});
      throw error;
    });
    pending.set(operationKey, operation);
    try { return await operation; } finally { if (pending.get(operationKey) === operation) pending.delete(operationKey); }
  }
  async function ensure(job) {
    if (closed || !ordinary(job) || job.status !== 'complete' || job.outputsFinalized !== true) return null;
    const fileIndex = job.files?.findIndex(file => file.role !== 'download' && (!file.type || file.type === 'output') && extensions.has(path.extname(file.filename || '').toLowerCase())) ?? -1;
    if (fileIndex < 0 || job.assetRegistrations?.[fileIndex]) return null;
    const operationKey = JSON.stringify([job.environmentId, job.promptId, fileIndex]);
    if (attempted.has(operationKey)) return pending.get(operationKey)?.catch(() => null) || null;
    attempted.add(operationKey);
    // Registration failure is separate from generation/save success. A manual
    // connect retries it; polling must never become an unbounded retry loop.
    return connect(job.environmentId, job.promptId, { fileIndex }).catch(() => null);
  }
  return { connect, ensure, preview, async handle({ method, path: route, body }) {
    const look = audio && new RegExp('^/api/comfy/environments/([^/]+)/' + kind + '/jobs/([^/]+)/outputs/(\\d{1,4})/preview$').exec(route);
    if (look) {
      if (method !== 'GET') throw fail(405, `Use GET to preview a finished ${noun} output.`);
      let environmentId, promptId; try { environmentId = decodeURIComponent(look[1]); promptId = decodeURIComponent(look[2]); } catch { throw fail(400, `Choose valid recorded ${noun} identifiers.`); }
      return { data: await preview(environmentId, promptId, Number(look[3])) };
    }
    const match = new RegExp('^/api/comfy/environments/([^/]+)/' + kind + '/jobs/([^/]+)/asset$').exec(route);
    if (!match) return null;
    if (method !== 'POST') throw fail(405, `Use POST to connect saved ${noun} to Assets.`);
    let environmentId, promptId; try { environmentId = decodeURIComponent(match[1]); promptId = decodeURIComponent(match[2]); } catch { throw fail(400, `Choose valid recorded ${noun} identifiers.`); }
    return { data: await connect(environmentId, promptId, body) };
  }, close() { closed = true; return Promise.allSettled([...pending.values()]).then(() => undefined); } };
}
