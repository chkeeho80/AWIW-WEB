import { allowedMedia, fail, plainText } from './civitai-client.mjs';
import { requireContentRatings, mediaAllowed } from './civitai-content-ratings.mjs';
import { IMAGE_RESPONSE_BYTES, verifyMedia } from './civitai-media.mjs';

const ROOT = '/api/civitai/curate/images/';
const messages = {
  400: 'Use one positive Civitai image ID and the summary preview view.',
  403: 'Online Civitai previews are disabled.',
  404: 'The selected Civitai image is unavailable for the current content ratings.',
  405: 'Use GET to read the selected Civitai image preview.',
  409: 'The Civitai settings or selected preview changed. Read this exact image again.',
  413: 'The selected Civitai image exceeds the bounded preview limit.',
  428: 'Choose Civitai content ratings before browsing.',
  429: 'Civitai is rate limiting previews. Retry later.',
  499: 'The selected Civitai image preview was cancelled.',
  502: 'Civitai returned an unsupported selected image preview.',
  503: 'The Civitai image preview service is unavailable.',
  504: 'The Civitai image preview request timed out.',
};
const safeText = (value, max) => typeof value === 'string'
  ? plainText(value, max).replace(/[\u0000-\u001f\u007f-\u009f\p{Cf}]/gu, '').slice(0, max) : '';
const sameFile = (before, after) => after.isFile() && ['dev', 'ino', 'size', 'mtimeNs'].every(key => before[key] === after[key]);

// This owner reads an exact provider identity through the same allowlisted
// preview cache as Curate. It never imports a provider image into Gallery.
export function createCurateImagePreview({ client, mediaURL, readMedia, getContentRatings, getMediaEnabled,
  loadSharp = () => import('sharp').then(module => module.default) } = {}) {
  let sharpPromise, generation = 0, closing = false, closePromise;
  const active = new Set();
  const invalidate = () => {
    generation++;
    for (const record of active) record.controller.abort(fail(409, messages[409]));
  };
  async function preview(imageId, suppliedSignal) {
    if (closing) throw fail(503, messages[503]);
    if (!client?.request || typeof mediaURL !== 'function' || typeof readMedia !== 'function'
      || typeof getContentRatings !== 'function' || typeof getMediaEnabled !== 'function') throw fail(503, messages[503]);
    const started = generation, controller = new AbortController();
    const signal = suppliedSignal ? AbortSignal.any([suppliedSignal, controller.signal]) : controller.signal;
    const record = { controller, promise: null };
    const check = prefs => {
      if (signal.aborted) throw fail(signal.reason?.statusCode === 409 ? 409 : 499, messages[signal.reason?.statusCode === 409 ? 409 : 499]);
      if (generation !== started) throw fail(409, messages[409]);
      if (getMediaEnabled() !== true) throw fail(403, messages[403]);
      const current = requireContentRatings(getContentRatings());
      if (prefs && (current.revision !== prefs.revision || current.mask !== prefs.mask)) throw fail(409, messages[409]);
      return { revision: current.revision, mask: current.mask };
    };
    record.promise = (async () => {
      const prefs = check();
      const page = await client.request('/api/v1/images?' + new URLSearchParams({ imageId, limit: 1, withMeta: 'true', browsingLevel: prefs.mask }),
        { signal, limit: 2 * 1024 * 1024 });
      check(prefs);
      if (!Array.isArray(page?.items) || page.items.length > 1 || page.items.some(item => !item || typeof item !== 'object'
        || Array.isArray(item) || !Number.isSafeInteger(item.id) || item.id <= 0)) throw fail(502, messages[502]);
      const image = page.items.find(item => item.id === imageId);
      if (!image || image.type && image.type !== 'image' || !mediaAllowed(image, prefs.mask)) throw fail(404, messages[404]);
      const url = allowedMedia(image.url);
      if (!url) throw fail(502, messages[502]);
      const cachePath = mediaURL(url);
      if (typeof cachePath !== 'string' || !/^\/api\/civitai\/media\/[a-f0-9]{64}$/.test(cachePath)) throw fail(502, messages[502]);
      const file = await readMedia(cachePath, { signal });
      let bytes;
      try {
        check(prefs);
        if (!file?.handle?.stat || !file.handle.read || !file.handle.close) throw fail(502, messages[502]);
        const before = await file.handle.stat({ bigint: true });
        if (!before.isFile() || before.size < 1n || before.size > BigInt(IMAGE_RESPONSE_BYTES)) throw fail(413, messages[413]);
        bytes = Buffer.alloc(Number(before.size));
        let offset = 0;
        while (offset < bytes.length) {
          check(prefs);
          const part = await file.handle.read(bytes, offset, bytes.length - offset, offset);
          if (!Number.isSafeInteger(part.bytesRead) || part.bytesRead < 1 || part.bytesRead > bytes.length - offset) throw fail(409, messages[409]);
          offset += part.bytesRead;
        }
        if (!sameFile(before, await file.handle.stat({ bigint: true }))) throw fail(409, messages[409]);
        verifyMedia(bytes, 'image', file.mime || '');
      } finally { await file?.handle?.close?.(); }
      check(prefs);
      sharpPromise ??= loadSharp(); const sharp = await sharpPromise;
      const options = { limitInputPixels: 100000000, animated: false, failOn: 'error', sequentialRead: true };
      const metadata = await sharp(bytes, options).metadata();
      if (!['png', 'jpeg', 'webp', 'avif', 'heif', 'gif'].includes(metadata.format)) throw fail(502, messages[502]);
      const { data, info } = await sharp(bytes, options).rotate().resize({ width: 768, height: 768, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 75, effort: 2 }).toBuffer({ resolveWithObject: true });
      if (!data.length || data.length > 256 * 1024 || !Number.isInteger(info.width) || info.width < 1 || info.width > 768
        || !Number.isInteger(info.height) || info.height < 1 || info.height > 768) throw fail(413, messages[413]);
      check(prefs);
      return { imageId, username: safeText(image.username || image.user?.username, 96), baseModel: safeText(image.baseModel, 256),
        pageUrl: `https://civitai.com/images/${imageId}`, mimeType: 'image/webp', data: data.toString('base64'),
        width: info.width, height: info.height, bytes: data.length };
    })();
    active.add(record);
    try { return await record.promise; }
    catch (error) {
      const statusCode = Number.isInteger(error?.statusCode) && Object.hasOwn(messages, error.statusCode)
        ? error.statusCode : signal.aborted ? signal.reason?.statusCode === 409 ? 409 : 499 : 502;
      throw fail(statusCode, messages[statusCode]);
    } finally { active.delete(record); }
  }
  return {
    async handle({ method, path, body = {}, query = new URLSearchParams(), signal }) {
      if (!path.startsWith(ROOT)) return null;
      const match = /^\/api\/civitai\/curate\/images\/([1-9]\d*)\/preview$/.exec(path), imageId = match ? Number(match[1]) : 0;
      if (!Number.isSafeInteger(imageId) || imageId <= 0 || !body || typeof body !== 'object'
        || ![Object.prototype, null].includes(Object.getPrototypeOf(body)) || Reflect.ownKeys(body).length) throw fail(400, messages[400]);
      if (!['GET', 'HEAD'].includes(method)) throw fail(405, messages[405]);
      const entries = [...query];
      if (entries.length !== 1 || entries[0][0] !== 'view' || entries[0][1] !== 'summary') throw fail(400, messages[400]);
      if (signal !== undefined && !(signal instanceof AbortSignal)) throw fail(400, messages[400]);
      return { data: await preview(imageId, signal) };
    },
    invalidate,
    close() {
      if (!closePromise) {
        closing = true;
        for (const record of active) record.controller.abort(fail(499, messages[499]));
        closePromise = Promise.allSettled([...active].map(record => record.promise)).then(() => {});
      }
      return closePromise;
    },
  };
}
