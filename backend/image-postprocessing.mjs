import { promises as fs, constants } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { openAppDatabase } from './app-database.mjs';
import { crc32 } from 'node:zlib';
import sharp from 'sharp';
import { readImageMetadata } from './gallery-metadata.mjs';
import { parseCubeLut, cubeLutNeutralRamp, LUT_MAX_BYTES } from './image-postprocessing-lut.mjs';
import { managedOutputDirectory, verifiedCharacterOutput } from './generation-output-folders.mjs';
import { normalizeImageTransformRequest, renderImageTransforms } from './image-postprocessing-transforms.mjs';
import { createSignatureStore } from './signature-store.mjs';
import { fail } from './app-error.mjs';
import { isObject as object } from './plain-values.mjs';

export const POSTPROCESS_MAX_BYTES = 64 * 1024 * 1024;
export const POSTPROCESS_UPLOAD_BYTES = 10 * 1024 * 1024;
export const POSTPROCESS_JSON_LIMIT = Math.ceil(POSTPROCESS_MAX_BYTES / 3) * 4 + 2 * 1024 * 1024;
const MAX_STATE_BYTES = 512 * 1024, MAX_PIXELS = 40_000_000;
const options = { limitInputPixels: MAX_PIXELS, animated: false, failOn: 'error' };
const digest = value => createHash('sha256').update(value).digest('hex');
const cleanName = value => String(value || 'Image.png').split(/[\\/]/).at(-1).replace(/[\x00-\x1f]/g, '').slice(0, 200) || 'Image.png';
const idPattern = /^post_[a-f0-9-]{36}$/, lutPattern = /^lut_[a-f0-9]{64}$/;
const require = createRequire(import.meta.url);

export function decodePostprocessingImage(value, maxBytes = POSTPROCESS_MAX_BYTES) {
  const match = typeof value === 'string' && value.match(/^data:image\/(png|jpeg|webp|avif);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || match[2].length > Math.ceil(maxBytes / 3) * 4) throw fail(413, `Use a still image smaller than ${Math.floor(maxBytes / 1024 / 1024)} MiB.`);
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > maxBytes) throw fail(413, `Use a still image smaller than ${Math.floor(maxBytes / 1024 / 1024)} MiB.`);
  if (!buffer.length || buffer.toString('base64') !== match[2]) throw fail(400, 'The image encoding is invalid.');
  return buffer;
}

async function normalizedImage(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > POSTPROCESS_MAX_BYTES) throw fail(413, 'Use a still image smaller than 64 MiB.');
  try {
    const metadata = await sharp(buffer, options).metadata();
    if (!(['png', 'jpeg', 'webp', 'avif'].includes(metadata.format) || metadata.format === 'heif' && metadata.compression === 'av1') || (metadata.pages || 1) !== 1) throw Error();
    const { data, info } = await sharp(buffer, options).rotate().toColourspace('srgb').png().toBuffer({ resolveWithObject: true });
    if (data.length > POSTPROCESS_MAX_BYTES) throw fail(413, 'The normalized image exceeds 64 MiB.');
    return { buffer: data, width: info.width, height: info.height };
  } catch (error) { if (error.statusCode) throw error; throw fail(400, 'Choose a readable still PNG, JPEG, WebP or AVIF image up to 40 megapixels.'); }
}

export async function editorSourceDigest(buffer) {
  return digest((await normalizedImage(buffer)).buffer);
}

function stateValue(value) {
  if (value === undefined || value === null) return null;
  if (!object(value)) throw fail(400, 'The image editing state is invalid.');
  let text; try { text = JSON.stringify(value); } catch { throw fail(400, 'The image editing state is invalid.'); }
  if (Buffer.byteLength(text) > MAX_STATE_BYTES) throw fail(413, 'The image editing state exceeds 512 KiB.');
  return JSON.parse(text);
}

// A fresh Filerobot export can resample the image through its preview canvas
// even when no pixel operation was made. In that case keep the validated local
// source pixels instead. This is intentionally limited to the vendor's known,
// empty design state; an unknown operation must keep using the rendered PNG.
function usesUnchangedSource(state, source) {
  const only = (value, keys) => object(value) && Object.keys(value).every(key => keys.includes(key));
  const empty = value => object(value) && Object.keys(value).length === 0;
  if (!only(state, ['imgSrc', 'finetunes', 'finetunesProps', 'filter', 'adjustments', 'annotations', 'resize', 'shownImageDimensions']) ||
      state.imgSrc !== `/api/image-postprocessing/sources/${source.id}/file` ||
      !Array.isArray(state.finetunes) || state.finetunes.length || !empty(state.finetunesProps) ||
      state.filter !== null || !empty(state.annotations) || !empty(state.resize)) return false;
  const { adjustments, shownImageDimensions: shown } = state;
  if (!only(adjustments, ['crop', 'rotation', 'isFlippedX', 'isFlippedY']) || adjustments.rotation !== 0 ||
      adjustments.isFlippedX !== false || adjustments.isFlippedY !== false ||
      !only(shown, ['width', 'height', 'scaledBy']) || !Number.isFinite(shown.width) || shown.width <= 0 ||
      !Number.isFinite(shown.height) || shown.height <= 0) return false;
  const crop = adjustments.crop;
  if (!only(crop, ['ratio', 'ratioTitleKey', 'width', 'height', 'x', 'y']) ||
      !(crop.ratio === null || Number.isFinite(crop.ratio) && crop.ratio > 0)) return false;
  // Filerobot serializes crop coordinates to five decimal places. The shown
  // dimensions retain full precision, so a full-image crop differs by <= 5e-6.
  const same = (left, right) => Number.isFinite(left) && Math.abs(left - right) <= 0.00001;
  return same(crop.x, 0) && same(crop.y, 0) &&
    (crop.width === null && crop.height === null || same(crop.width, shown.width) && same(crop.height, shown.height));
}

async function generationText(buffer) {
  const metadata = await readImageMetadata({ async read(target, offset, length, position) {
    const bytesRead = buffer.copy(target, offset, position, position + length); return { bytesRead, buffer: target };
  } }, buffer.length);
  const entries = Object.entries(metadata.raw || {}).filter(([name, value]) => name !== 'awiw_postprocessing' && typeof value === 'string' && Buffer.byteLength(value) <= 1024 * 1024);
  return Object.fromEntries(entries.slice(0, 48));
}

export function embedPostprocessingMetadata(png, values) {
  const chunks = [];
  for (const [name, value] of Object.entries(values)) {
    if (!/^[\x20-\x7e]{1,79}$/.test(name)) continue;
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    if (Buffer.byteLength(text) > 1024 * 1024) continue;
    const data = Buffer.from(name + '\0' + text), chunk = Buffer.alloc(data.length + 12);
    chunk.writeUInt32BE(data.length); chunk.write('tEXt', 4); data.copy(chunk, 8); chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4); chunks.push(chunk);
  }
  return Buffer.concat([png.subarray(0, -12), ...chunks, png.subarray(-12)]);
}

async function anchoredDirectory(directory) {
  const target = resolve(directory); await fs.mkdir(target, { recursive: true });
  const initial = await fs.lstat(target), real = await fs.realpath(target);
  if (!initial.isDirectory() || initial.isSymbolicLink() || real.toLowerCase() !== target.toLowerCase()) throw fail(409, 'The image editing folder cannot be redirected.');
  return { path: target, async check() {
    const current = await fs.lstat(target);
    if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== initial.dev || current.ino !== initial.ino || (await fs.realpath(target)).toLowerCase() !== real.toLowerCase()) throw fail(409, 'The image editing folder changed. Restart after restoring it.');
  } };
}

export async function createImagePostprocessingService({ directory, outputDirectory, managedOutputRoot, validateCharacterContext, readCharacterSource, readGalleryImage, indexImageAsset, drawSignatures, ffmpegPath = process.env.AWIW_FFMPEG_PATH || require('ffmpeg-static'), spawnProcess = spawn, processTimeoutMs = 60000 } = {}) {
  const storage = await anchoredDirectory(directory), output = await anchoredDirectory(outputDirectory);
  const db = openAppDatabase(join(storage.path, 'postprocessing.sqlite3'));
  db.exec(`CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS luts(id TEXT PRIMARY KEY,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS results(asset_id TEXT PRIMARY KEY,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS transform_requests(id TEXT PRIMARY KEY,digest TEXT NOT NULL,data TEXT NOT NULL);`);
  const signatures = createSignatureStore({ db, directory: storage.path, check: () => storage.check(), drawCandidates: (...args) => drawSignatures?.(...args), readAsset: readGalleryImage ? id => readGalleryImage(id) : undefined });
  let closed = false, active = 0, closing; const processes = new Set(), saving = new Set(), idleResolvers = [];
  const assertOpen = () => { if (closed) throw fail(503, 'Image editing is closed.'); };
  const sourceDto = item => ({ id: item.id, url: `/api/image-postprocessing/sources/${item.id}/file`, name: item.name, width: item.width, height: item.height, originalAssetId: item.originalAssetId, sourceAssetId: item.sourceAssetId, createdAt: item.createdAt, ...(item.previousPostprocessing ? { previousPostprocessing: item.previousPostprocessing } : {}) });
  const getSource = id => { assertOpen(); if (!idPattern.test(String(id))) throw fail(404, 'The editing image is unavailable.'); const row = db.prepare('SELECT data FROM sources WHERE id=?').get(id); if (!row) throw fail(404, 'The editing image is unavailable.'); return { id, ...JSON.parse(row.data) }; };
  async function readSource(id) {
    const item = getSource(id); await storage.check();
    const filename = join(storage.path, item.id + '.png'), info = await fs.lstat(filename).catch(() => null);
    if (!info?.isFile() || info.isSymbolicLink() || info.size !== item.bytes) throw fail(409, 'The editing source changed. Open it again.');
    const file = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try { const current = await file.stat(); if (current.dev !== info.dev || current.ino !== info.ino || current.size !== info.size) throw fail(409, 'The editing source changed.'); const buffer = await file.readFile(); await storage.check(); if (digest(buffer) !== item.digest) throw fail(409, 'The editing source changed.'); return { ...item, buffer }; }
    finally { await file.close(); }
  }
  async function openSource(id) {
    const value = await readSource(id);
    return { buffer: value.buffer, mime: 'image/png', size: value.buffer.length };
  }
  async function createSource(body = {}) {
    assertOpen(); let buffer, name, sourceAssetId = '', originalAssetId = '', previousPostprocessing;
    let characterOutput;
    if (body.characterSource !== undefined) {
      const pointer = body.characterSource;
      if (body.assetId || body.dataUrl || !object(pointer) || Object.keys(pointer).some(key => !['environmentId', 'sourceId'].includes(key)) || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(pointer.environmentId || '') || !/^edit_[a-f0-9-]{36}$/.test(pointer.sourceId || '') || typeof readCharacterSource !== 'function') throw fail(400, 'Choose the exact retained native Character result.');
      const retained = await readCharacterSource(pointer.environmentId, pointer.sourceId);
      characterOutput = verifiedCharacterOutput(retained.characterOutput); buffer = retained.buffer; name = retained.name;
      if (/^image_[a-f0-9-]{36}$/.test(retained.sourceAssetId || '')) sourceAssetId = originalAssetId = retained.sourceAssetId;
      if (body.characterContext && !isDeepStrictEqual(body.characterContext, characterOutput.context)) throw fail(409, 'The native result belongs to a different Character edit.');
    } else if (body.characterContext !== undefined) {
      if (typeof validateCharacterContext !== 'function') throw fail(503, 'Character output ownership is unavailable.');
      characterOutput = verifiedCharacterOutput(await validateCharacterContext(body.characterContext, body.assetId ? { sourceAssetId: body.assetId } : {}));
    }
    if (body.characterSource !== undefined) { /* Bytes and output authority came from the existing native owner. */ }
    else if (typeof body.assetId === 'string' && body.assetId) {
      if (body.dataUrl !== undefined || !/^image_[a-f0-9-]{36}$/.test(body.assetId) || !readGalleryImage) throw fail(400, 'Choose one existing image or upload one image.');
      const source = await readGalleryImage(body.assetId); buffer = source.buffer; name = source.name; sourceAssetId = body.assetId;
      const prior = db.prepare('SELECT data FROM results WHERE asset_id=?').get(body.assetId);
      previousPostprocessing = prior ? JSON.parse(prior.data) : object(source.postprocessing) ? source.postprocessing : undefined;
      // Only the service catalog / trusted Gallery callback can claim an Asset
      // ancestry. An arbitrary PNG text chunk must not claim another Asset.
      originalAssetId = /^image_[a-f0-9-]{36}$/.test(previousPostprocessing?.originalAssetId) ? previousPostprocessing.originalAssetId : body.assetId;
    } else { buffer = decodePostprocessingImage(body.dataUrl, POSTPROCESS_UPLOAD_BYTES); name = body.name; }
    const image = await normalizedImage(buffer), text = await generationText(buffer), id = 'post_' + randomUUID();
    if (!previousPostprocessing) { const metadata = await readImageMetadata({ async read(target, offset, length, position) { return { bytesRead: buffer.copy(target, offset, position, position + length) }; } }, buffer.length); try { previousPostprocessing = JSON.parse(metadata.raw?.awiw_postprocessing || 'null'); } catch {} }
    const record = { name: cleanName(name), width: image.width, height: image.height, bytes: image.buffer.length, digest: digest(image.buffer), sourceAssetId, originalAssetId, createdAt: new Date().toISOString(), generationText: text, ...(previousPostprocessing ? { previousPostprocessing } : {}), ...(characterOutput ? { characterOutput } : {}) };
    await storage.check(); await fs.writeFile(join(storage.path, id + '.png'), image.buffer, { flag: 'wx' }); await storage.check();
    db.prepare('INSERT INTO sources VALUES(?,?)').run(id, JSON.stringify(record)); return sourceDto({ id, ...record });
  }
  const lutSwatches=new Map();
  const lutDto = item => {
    if(!lutSwatches.has(item.digest))lutSwatches.set(item.digest,cubeLutNeutralRamp(item));
    return { id: item.id, name: item.name, title: item.title, size: item.size, digest: item.digest, swatch:lutSwatches.get(item.digest),...(item.createdAt?{createdAt:item.createdAt}:{}) };
  };
  async function addLut(body = {}) {
    assertOpen(); const parsed = {...parseCubeLut(body.content, body.name),createdAt:new Date().toISOString()}, id = 'lut_' + parsed.digest;
    db.prepare('INSERT INTO luts VALUES(?,?) ON CONFLICT(id) DO NOTHING').run(id, JSON.stringify(parsed)); return lutDto(getLut(id));
  }
  function getLut(id) {
    if (!lutPattern.test(String(id))) throw fail(404, 'The selected LUT is unavailable.');
    const row = db.prepare('SELECT data FROM luts WHERE id=?').get(id); if (!row) throw fail(404, 'The selected LUT is unavailable.'); return { id, ...JSON.parse(row.data) };
  }
  function runLut(buffer, directory) {
    assertOpen();
    return new Promise((resolveJob, reject) => {
      let child, settled = false, abortError, bytes = 0, stderr = ''; const chunks = [];
      const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); processes.delete(cancel); error ? reject(error) : resolveJob(value); };
      const cancel = error => { if (abortError) return; abortError = error; child?.kill('SIGKILL'); };
      const timer = setTimeout(() => cancel(fail(408, 'LUT processing exceeded its time limit. The original is unchanged.')), processTimeoutMs);
      try { child = spawnProcess(ffmpegPath, ['-v', 'error', '-nostdin', '-threads', '1', '-filter_threads', '1', '-protocol_whitelist', 'file,pipe', '-f', 'image2pipe', '-c:v', 'png', '-i', 'pipe:0', '-vf', 'format=rgb24,lut3d=file=look.cube:interp=tetrahedral', '-frames:v', '1', '-an', '-threads', '1', '-c:v', 'png', '-f', 'image2pipe', 'pipe:1'], { cwd: directory, stdio: ['pipe', 'pipe', 'pipe'], shell: false, windowsHide: true }); }
      catch (error) { finish(error); return; }
      processes.add(cancel); child.stdin.on('error', () => {}); child.stdin.end(buffer);
      child.stdout.on('data', chunk => { bytes += chunk.length; if (bytes > POSTPROCESS_MAX_BYTES) cancel(fail(413, 'The LUT image exceeds 64 MiB.')); else chunks.push(chunk); });
      child.stderr.on('data', chunk => { if (stderr.length < 2048) stderr += chunk.toString('utf8').slice(0, 2048 - stderr.length); });
      child.on('error', error => finish(error.code === 'ENOENT' ? fail(503, 'FFmpeg is unavailable. Restore the installed application dependencies.') : error));
      child.on('close', code => { if (abortError) finish(abortError); else if (code !== 0) finish(fail(422, 'The LUT could not be applied. ' + stderr.trim().slice(-800))); else finish(null, Buffer.concat(chunks)); });
    });
  }
  async function cleanupScratch(scratch) {
    // The only recursive removal target is a newly created single child of
    // this anchored service folder; never remove a path supplied by requests.
    const absolute = resolve(scratch), child = relative(storage.path, absolute);
    if (!/^lut-job-[A-Za-z0-9]+$/.test(child)) throw fail(409, 'The temporary LUT folder is outside image editing storage.');
    await storage.check(); const info = await fs.lstat(absolute);
    if (!info.isDirectory() || info.isSymbolicLink() || (await fs.realpath(absolute)).toLowerCase() !== absolute.toLowerCase()) throw fail(409, 'The temporary LUT folder changed.');
    await fs.rm(absolute, { recursive: true, force: true });
  }
  async function render(body = {}) {
    assertOpen(); if (active >= 2) throw fail(429, 'Image editing is busy. Try again in a moment.'); active++;
    let scratch;
    try {
      const transform = body.operations !== undefined ? normalizeImageTransformRequest(body) : null;
      const source = await readSource(body.sourceId), designState = transform ? { schemaVersion:1, operations:transform.operations } : stateValue(body.designState);
      const image = transform ? await renderImageTransforms(source.buffer,transform.operations) : body.dataUrl && !usesUnchangedSource(designState, source) ? await normalizedImage(decodePostprocessingImage(body.dataUrl)) : { buffer: source.buffer, width: source.width, height: source.height };
      const strength = body.lutStrength === undefined ? 1 : body.lutStrength;
      if (typeof strength !== 'number' || !Number.isFinite(strength) || strength < 0 || strength > 1) throw fail(400, 'LUT strength must be from 0 to 1.');
      const lut = body.lutId ? getLut(body.lutId) : null; let buffer = image.buffer;
      if (lut && strength > 0) {
        await storage.check(); scratch = await fs.mkdtemp(join(storage.path, 'lut-job-')); await fs.writeFile(join(scratch, 'look.cube'), lut.content, { flag: 'wx' });
        const opaque = await runLut(buffer, scratch), base = await sharp(buffer, options).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const looked = await sharp(opaque, options).removeAlpha().raw().toBuffer();
        if (looked.length !== image.width * image.height * 3) throw fail(422, 'The LUT output dimensions changed.');
        const pixels = Buffer.from(base.data);
        for (let pixel = 0, rgb = 0; pixel < pixels.length; pixel += 4, rgb += 3) for (let channel = 0; channel < 3; channel++) pixels[pixel + channel] = Math.round(pixels[pixel + channel] * (1 - strength) + looked[rgb + channel] * strength);
        buffer = await sharp(pixels, { raw: { width: image.width, height: image.height, channels: 4 } }).png().toBuffer();
      }
      const selectedLut = lut ? { ...lutDto(lut), strength } : null;
      // The signature goes on last, over the finished picture, so crops and colour never touch it.
      let signature = null;
      if (body.signature !== undefined && body.signature !== null) { const stamped = await signatures.stamp(buffer, body.signature); buffer = stamped.buffer; signature = stamped.provenance; }
      const postprocessing = { schemaVersion: 1, operation: transform ? 'image-transform' : 'basic-image-edit', engine: transform ? 'Sharp' : 'Filerobot', colorSpace: 'srgb', sourceId: source.id, sourceAssetId: source.sourceAssetId, originalAssetId: source.originalAssetId, sourceDigest: source.digest, width: image.width, height: image.height, designState, lut: selectedLut, ...(signature ? { signature } : {}), createdAt: new Date().toISOString() };
      return { source, buffer, width: image.width, height: image.height, designState, lut: selectedLut, postprocessing };
    } finally { if (scratch) await cleanupScratch(scratch).catch(() => {}); active--; if (!active) for (const done of idleResolvers.splice(0)) done(); }
  }
  async function preview(body) { const rendered = await render(body); return { dataUrl: 'data:image/png;base64,' + rendered.buffer.toString('base64'), width: rendered.width, height: rendered.height }; }
  async function saveResult(body) {
    const rendered = await render(body), { source } = rendered, id = randomUUID();
    const characterOutput = source.characterOutput ? verifiedCharacterOutput(source.characterOutput) : null;
    if (characterOutput && !managedOutputRoot) throw fail(503, 'The managed Character output root is unavailable.');
    const target = characterOutput ? await anchoredDirectory(await managedOutputDirectory(managedOutputRoot, characterOutput.folder)) : output;
    assertOpen(); const provenance = rendered.postprocessing;
    const buffer = embedPostprocessingMetadata(rendered.buffer, { ...source.generationText, awiw_postprocessing: provenance });
    if (buffer.length > POSTPROCESS_MAX_BYTES) throw fail(413, 'The edited image and preserved metadata exceed 64 MiB. Reduce its dimensions before saving.');
    const stem = cleanName(body.name || source.name).replace(/\.[^.]*$/, '').replace(/[<>:"/\\|?*]/g, '-').slice(0, 100) || 'Image';
    const filename = join(target.path, stem + '-edited-' + id + '.png');
    await target.check(); await fs.writeFile(filename, buffer, { flag: 'wx' }); await target.check();
    const indexed = await indexImageAsset?.(filename, { outputRoot: target.path, postprocessing: provenance });
    if (!indexed?.assetId) throw fail(503, 'The edited image was saved, but could not be added to Assets.');
    db.prepare('INSERT INTO results VALUES(?,?)').run(indexed.assetId, JSON.stringify(provenance));
    return { ...indexed, url: `/api/gallery/images/${encodeURIComponent(indexed.assetId)}/file`, width: rendered.width, height: rendered.height, postprocessing: provenance, source: sourceDto(source) };
  }
  function save(body) { const job = saveResult(body); saving.add(job); return job.finally(() => saving.delete(job)); }
  // One library picture gets the signature as a new saved copy: the original and its metadata stay as they are,
  // and an automatic colour is decided from that picture's own spot. Used by "stamp on several pictures" and by AI tools.
  async function stampAsset(body = {}) {
    assertOpen();
    if (!object(body) || Object.keys(body).some(key => !['assetId', 'signature'].includes(key)) || !/^image_[a-f0-9-]{36}$/.test(String(body.assetId || '')) || !object(body.signature)) throw fail(400, 'Choose a library picture and a signature placement.');
    const source = await createSource({ assetId: body.assetId });
    return save({ sourceId: source.id, signature: body.signature });
  }
  const transformPending=new Map();
  function transformPreview(body){return preview(normalizeImageTransformRequest(body));}
  async function transformSave(body){
    assertOpen();
    const input=normalizeImageTransformRequest(body);
    if(!input.requestId)return save(input);
    const requestDigest=digest(JSON.stringify(input)),prior=db.prepare('SELECT digest,data FROM transform_requests WHERE id=?').get(input.requestId);
    if(prior){if(prior.digest!==requestDigest)throw fail(409,'This request identity belongs to different image operations.');return JSON.parse(prior.data);}
    const pending=transformPending.get(input.requestId);
    if(pending){if(pending.digest!==requestDigest)throw fail(409,'This request identity belongs to different image operations.');return pending.promise;}
    const promise=save(input).then(result=>{db.prepare('INSERT INTO transform_requests VALUES(?,?,?)').run(input.requestId,requestDigest,JSON.stringify(result));return result;});
    saving.add(promise);
    transformPending.set(input.requestId,{digest:requestDigest,promise});
    try{return await promise;}finally{transformPending.delete(input.requestId);saving.delete(promise);}
  }
  async function handle({ pathname, path: routePath, method, body, signal } = {}) {
    const route = String(pathname || routePath || '').replace(/\/$/, ''); if (!route.startsWith('/api/image-postprocessing')) return null;
    if (route === '/api/image-postprocessing/sources' && method === 'POST') return { status: 201, data: await createSource(body) };
    if (route === '/api/image-postprocessing/signatures/stamp' && method === 'POST') return { status: 201, data: await stampAsset(body) };
    if (route.startsWith('/api/image-postprocessing/signatures')) { assertOpen(); const answer = await signatures.handle(route, method, body, signal); if (answer) return answer; }
    const match = route.match(/^\/api\/image-postprocessing\/sources\/(post_[a-f0-9-]{36})(\/file)?$/);
    if (match && ['GET', 'HEAD'].includes(method)) { if (match[2]) { const image = await openSource(match[1]); return { buffer: image.buffer, mime: image.mime }; } return { data: sourceDto(getSource(match[1])) }; }
    if (route === '/api/image-postprocessing/luts' && method === 'POST') return { status: 201, data: await addLut(body) };
    if (route === '/api/image-postprocessing/luts' && method === 'GET') return { data: { items: db.prepare('SELECT id,data FROM luts ORDER BY rowid DESC LIMIT 100').all().map(row => lutDto({ id: row.id, ...JSON.parse(row.data) })) } };
    if (route === '/api/image-postprocessing/preview' && method === 'POST') return { data: await preview(body) };
    if (route === '/api/image-postprocessing/save' && method === 'POST') return { status: 201, data: await save(body) };
    if (route === '/api/image-postprocessing/transform-preview' && method === 'POST') return { data: await transformPreview(body) };
    if (route === '/api/image-postprocessing/transform-save' && method === 'POST') return { status: 201, data: await transformSave(body) };
    throw fail(404, 'This image editing action is unavailable.');
  }
  async function close() { if (closing) return closing; closed = true; closing = (async () => { for (const cancel of processes) cancel(fail(503, 'Image editing stopped.')); await Promise.allSettled([...saving, ...(active ? [new Promise(done => idleResolvers.push(done))] : [])]); db.close(); })(); return closing; }
  return { signatures, stampAsset, createSource, getSource: id => sourceDto(getSource(id)), readSource, openSource, addLut, render, preview, save, transformPreview, transformSave, handle, close };
}
