import { copyFile, mkdir, realpath, lstat, open, unlink } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { isGeneratedVideoOutput } from './comfy-video-project-records.mjs';
import { fail } from './app-error.mjs';
import { mimeTypesFor } from './media-types.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { comfyApiUrl } from './comfy-transport.mjs';

const OUTPUT_VIDEO_MIME = mimeTypesFor(['.mp4', '.webm', '.mov']);
const MAX_BYTES = 4 * 1024 ** 3;

// Timeline preparation consumes a file, not a video-sized JS buffer. Its inputs
// are restricted to recorded outputs belonging to the selected environment.
export async function createComfyVideoOutputCache({ directory, getJob, getEnvironment, validateUrl, findOutput = async () => ({ state: 'unknown' }), fetcher = fetch, maxBytes = MAX_BYTES, timeoutMs = 600000, ephemeral = false }) {
  const root = resolve(directory);
  await mkdir(root, { recursive: true });
  const rootReal = await realpath(root), pending = new Map(), controllers = new Set();
  let closed = false, closing;
  async function guard() {
    if (closed) throw fail(503, 'Video output preparation is shutting down.');
    const info = await lstat(root);
    if (!info.isDirectory() || info.isSymbolicLink() || await realpath(root) !== rootReal) throw fail(403, 'The video output cache moved.');
  }
  async function existing(path) {
    await guard();
    const info = await lstat(path).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
    if (!info) return false;
    if (!info.isFile() || info.isSymbolicLink()) throw fail(403, 'The recorded video cache is not a regular file.');
    if (!info.size || info.size > maxBytes) throw fail(413, 'This recorded video exceeds the preparation limit or is empty.');
    return true;
  }
  async function download(environment, file, destination) {
    await guard();
    if (await existing(destination)) return;
    // A result moved out of ComfyUI's output folder can only be read where it lies.
    const moved = file.movedTo && await findOutput(environment, file);
    if (moved && moved.state !== 'present') throw fail(404, 'The moved video is not in its folder. Reconnect its drive or restore the file.');
    const base = await validateUrl(environment.url), params = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder || '', type: file.type || 'output' });
    await guard();
    const controller = new AbortController(); controllers.add(controller);
    // timeoutMs is how long the download may receive nothing (a large result arriving steadily is not cut off at ten minutes).
    let timeout; const still = () => { clearTimeout(timeout); timeout = setTimeout(() => controller.abort(), timeoutMs); };
    still();
    const temporary = join(rootReal, '.video-download-' + randomUUID());
    let handle;
    try {
      if (closed) throw fail(503, 'Video output preparation is shutting down.');
      if (moved) {
        if ((await lstat(moved.path)).size > maxBytes) throw fail(413, 'This recorded video exceeds the preparation limit.');
        await copyFile(moved.path, temporary); await guard();
        if (!await existing(destination)) await replaceAtomicFile(temporary, destination);
        return;
      }
      const response = await fetcher(comfyApiUrl('view?' + params, base), { signal: controller.signal, redirect: 'manual', headers: { ...(environment.token ? { Authorization: 'Bearer ' + environment.token } : {}), 'Comfy-Usage-Source': 'AWIW-WEB' } });
      if (!response.ok) throw fail(502, 'ComfyUI could not provide the recorded video.');
      if (Number(response.headers.get('content-length')) > maxBytes) throw fail(413, 'This recorded video exceeds the preparation limit.');
      if (!response.body) throw fail(502, 'The recorded video response is empty.');
      await guard(); handle = await open(temporary, 'wx', 0o600);
      let total = 0;
      for await (const chunk of response.body) {
        if (controller.signal.aborted || closed) throw fail(503, 'Video output preparation was stopped.');
        still(); total += chunk.length;
        if (total > maxBytes) { controller.abort(); throw fail(413, 'This recorded video exceeds the preparation limit.'); }
        let offset = 0;
        while (offset < chunk.length) { const { bytesWritten } = await handle.write(chunk, offset, chunk.length - offset); if (!bytesWritten) throw fail(500, 'The recorded video cache could not be written.'); offset += bytesWritten; }
      }
      if (!total) throw fail(502, 'The recorded video response is empty.');
      await handle.close(); handle = null; await guard();
      // Other preview consumers can publish this same immutable output first.
      if (!await existing(destination)) await replaceAtomicFile(temporary, destination);
    } catch (error) {
      if (error.statusCode) throw error;
      throw fail(502, controller.signal.aborted ? 'Preparing the recorded video timed out or was stopped.' : 'The recorded video could not be prepared.');
    } finally {
      clearTimeout(timeout); controller.abort(); controllers.delete(controller); await handle?.close();
      // This exact private temporary path was allocated above, never a user path.
      await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  }
  async function resolveFile(environmentId, promptId, fileIndex = 0) {
    await guard();
    if (typeof promptId !== 'string' || !promptId || !Number.isSafeInteger(fileIndex) || fileIndex < 0) throw fail(400, 'Choose a recorded video output.');
    const environment = getEnvironment(environmentId), job = await getJob(environmentId, promptId);
    if (job.status !== 'complete') throw fail(409, 'Wait for this scene to finish before using its video.');
    const file = job.files?.[fileIndex], extension = extname(file?.filename || '').toLowerCase();
    const mimeType = OUTPUT_VIDEO_MIME[extension];
    // Upscale windows are deliberately emitted by native VideoTrim into temp,
    // not promoted to user assets. Only the ephemeral cache may consume that
    // exact recorded terminal output; ordinary timeline inputs remain output-only.
    const allowed = ephemeral
      ? job.origin === 'composer-video-upscale' && job.outputNodeId != null && file?.nodeId != null
        && String(file.nodeId) === String(job.outputNodeId) && file.type === 'temp' && !file.subfolder
        && file.role !== 'reference' && /^ComfyUI_temp_video_[A-Za-z0-9_]+\.mp4$/.test(file.filename || '')
      : isGeneratedVideoOutput(file);
    if (!file || !mimeType || !allowed) throw fail(404, 'This job does not contain the selected generated video output.');
    const key = createHash('sha256').update(JSON.stringify([environmentId, promptId, file])).digest('hex'), path = join(rootReal, key);
    if (!pending.has(key)) {
      const operation = download(environment, file, path); pending.set(key, operation);
      operation.then(() => pending.delete(key), () => pending.delete(key));
    }
    await pending.get(key); await guard();
    const settings = job.settings;
    // Only the original native Composer video has a recorded fixed frame rate.
    // Imported assets and converted downloads must still be normalized on export.
    const generation = job.origin === 'composer-video' && extension === '.mp4' && file.role !== 'download'
      && ['width', 'height', 'frames'].every(key => Number.isSafeInteger(settings?.[key]) && settings[key] > 0)
      && Number.isFinite(settings?.fps) && settings.fps > 0
      ? Object.fromEntries(['width', 'height', 'frames', 'fps'].map(key => [key, settings[key]])) : undefined;
    const before = ephemeral ? await lstat(path) : null;
    const dispose = ephemeral ? async () => {
      await guard(); const current = await lstat(path).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
      if (!current) return;
      if (!current.isFile() || current.isSymbolicLink() || current.dev !== before.dev || current.ino !== before.ino || current.size !== before.size || current.mtimeMs !== before.mtimeMs || current.ctimeMs !== before.ctimeMs) throw fail(409, 'The temporary video cache changed before cleanup.');
      await unlink(path);
    } : undefined;
    return { path, filename: file.filename, mimeType, ...(generation ? { generation } : {}), ...(dispose ? { dispose } : {}) };
  }
  return { resolve: resolveFile,
    close() { if (closing) return closing; closed = true; for (const controller of controllers) controller.abort(); return closing = Promise.allSettled([...pending.values()]); },
  };
}
