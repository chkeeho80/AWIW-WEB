import { constants, promises as fs } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import sharp from 'sharp';
import { CHARACTER_STORED_REFERENCE_ROLES, CHARACTER_REFERENCE_HISTORY_LIMIT, createCharacterDraft, normalizeCharacterCollection, characterIsDeleted } from '../src/character-studio-state.js';
import { fileSignature as signature } from './file-paths.mjs';
import { mimeTypesFor } from './media-types.mjs';

export const CHARACTER_PACK_LIMITS = Object.freeze({ jsonBytes: 64 * 1024 * 1024, imageBytes: 32 * 1024 * 1024, images: 64, pixels: 64 * 1024 * 1024 });
const format = 'awiw-character-pack', prefix = '/api/character-studio/pack';
// The picture formats sharp reads that a pack takes (an AV1 HEIF is taken as AVIF on its own).
const DECODED_MIME = mimeTypesFor(['png', 'jpeg', 'webp']);
const mimeExtensions = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/avif': '.avif' };
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = (statusCode, code, message, details) => Object.assign(new Error(message), { statusCode, code, ...(details ? { details } : {}) });
const keys = (value, allowed) => plain(value) && Object.keys(value).every(key => allowed.includes(key));
const fileKey = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
function jsonSize(value) {
  let bytes;
  try { bytes = Buffer.byteLength(JSON.stringify(value)); } catch { throw fail(400, 'CHARACTER_PACK_INVALID', 'Use a valid character pack JSON file.'); }
  if (bytes > CHARACTER_PACK_LIMITS.jsonBytes) throw fail(413, 'CHARACTER_PACK_TOO_LARGE', 'Character packs must fit within 64 MiB.');
  return bytes;
}
async function inspectImage(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > CHARACTER_PACK_LIMITS.imageBytes) throw fail(413, 'CHARACTER_PACK_TOO_LARGE', 'Character image bytes must fit within 32 MiB.');
  try {
    const image = sharp(buffer, { failOn: 'error', limitInputPixels: CHARACTER_PACK_LIMITS.pixels, sequentialRead: true });
    const metadata = await image.metadata();
    const mime = metadata.format === 'heif' && metadata.compression === 'av1' ? 'image/avif' : DECODED_MIME[metadata.format];
    if (!mime || (metadata.pages || 1) !== 1 || !Number.isSafeInteger(metadata.width) || !Number.isSafeInteger(metadata.height) || metadata.width * metadata.height > CHARACTER_PACK_LIMITS.pixels) throw Error('Unsupported still image.');
    // Decode once before accepting the file, not just its uncompressed header.
    await image.stats();
    return { mime, width: metadata.width, height: metadata.height };
  } catch { throw fail(400, 'CHARACTER_PACK_IMAGE_INVALID', 'A pack image could not be decoded as a supported PNG, JPEG, WebP or AVIF still image.'); }
}
function referencedAssets(character) {
  const result = new Set(character.candidates.map(row => row.assetId));
  if (character.canonicalId) result.add(character.canonicalId);
  for (const row of [...Object.values(character.references).filter(Boolean), ...Object.values(character.referenceHistory).flat()]) result.add(row.assetId);
  if (!result.size || result.size > CHARACTER_PACK_LIMITS.images) throw fail(413, 'CHARACTER_PACK_IMAGE_LIMIT', 'Choose a character with between one and 64 distinct saved images.');
  return [...result];
}
function describe(character, mediaByAsset) {
  const receipt = row => ({ mediaId: mediaByAsset.get(row.assetId), approved: row.approved === true,
    ...(mediaByAsset.has(row.sourceCanonicalId)?{sourceCanonicalMediaId:mediaByAsset.get(row.sourceCanonicalId)}:{}) });
  return {
    name: character.name, appearance: structuredClone(character.appearance), canonicalMediaId: mediaByAsset.get(character.canonicalId) || '',
    candidates: [...new Map(character.candidates.map(row => [mediaByAsset.get(row.assetId),{mediaId:mediaByAsset.get(row.assetId),...(['assets','character-edit'].includes(row.origin)?{origin:row.origin}:{})}])).values()],
    references: Object.fromEntries(Object.entries(character.references).filter(([, row]) => row).map(([role, row]) => [role, receipt(row)])),
    referenceHistory: Object.fromEntries(Object.entries(character.referenceHistory).filter(([, rows]) => rows.length).map(([role, rows]) => [role, [...new Map(rows.map(row => [mediaByAsset.get(row.assetId), receipt(row)])).values()]])),
    referencePrompts:structuredClone(character.referencePrompts),referenceGeneration:structuredClone(character.referenceGeneration),
    ...(character.referencePromptHistory?{referencePromptHistory:Object.fromEntries(Object.entries(character.referencePromptHistory).map(([role,rows])=>[role,rows.map(row=>{const canonicalMediaId=mediaByAsset.get(row.canonicalId);if(!canonicalMediaId)throw fail(409,'CHARACTER_PACK_PROMPT_BASELINE_MISSING','Retain the representative image associated with every archived prompt before exporting.');return {canonicalMediaId,prompt:row.prompt,archivedAt:row.archivedAt};})]))}:{}),
  };
}
function validateDescriptor(character, media) {
  if (!keys(character, ['name', 'appearance', 'canonicalMediaId', 'candidates', 'references', 'referenceHistory','referencePrompts','referenceGeneration','referencePromptHistory'])
    || typeof character.name !== 'string' || !plain(character.appearance) || typeof character.canonicalMediaId !== 'string'
    || !Array.isArray(character.candidates) || character.candidates.length < 1 || character.candidates.length > CHARACTER_PACK_LIMITS.images
    || !plain(character.references) || !plain(character.referenceHistory)) throw fail(400, 'CHARACTER_PACK_INVALID', 'The pack character description is invalid.');
  const used = new Set();
  const receipt = (row, candidate = false) => {
    if (!keys(row, candidate ? ['mediaId','origin'] : ['mediaId', 'approved','sourceCanonicalMediaId']) || !media.has(row.mediaId) || !candidate && typeof row.approved !== 'boolean'
      || row.origin!==undefined&&!['assets','character-edit'].includes(row.origin) || row.sourceCanonicalMediaId!==undefined&&!media.has(row.sourceCanonicalMediaId)) throw fail(400, 'CHARACTER_PACK_INVALID', 'Every character reference must name one verified pack image.');
    used.add(row.mediaId);
  };
  character.candidates.forEach(row => receipt(row, true));
  if (new Set(character.candidates.map(row => row.mediaId)).size !== character.candidates.length
    || character.canonicalMediaId && !character.candidates.some(row => row.mediaId === character.canonicalMediaId)) throw fail(400, 'CHARACTER_PACK_INVALID', 'The chosen face must belong to the pack candidates.');
  for (const [role, row] of Object.entries(character.references)) {
    if (!CHARACTER_STORED_REFERENCE_ROLES.includes(role) || !character.canonicalMediaId) throw fail(400, 'CHARACTER_PACK_INVALID', 'Use known reference roles linked to the selected face.');
    receipt(row);
  }
  for (const [role, rows] of Object.entries(character.referenceHistory)) {
    if (!CHARACTER_STORED_REFERENCE_ROLES.includes(role) || !character.canonicalMediaId || !Array.isArray(rows) || rows.length > CHARACTER_REFERENCE_HISTORY_LIMIT) throw fail(400, 'CHARACTER_PACK_INVALID', 'The pack reference history is invalid.');
    rows.forEach(row => receipt(row));
  }
  if (used.size !== media.size) throw fail(400, 'CHARACTER_PACK_INVALID', 'The pack includes images that are not part of this character.');
  // Reuse the character owner's strict appearance/name/canonical validation.
  const candidates = character.candidates.map(row => ({ assetId: row.mediaId,...(row.origin?{origin:row.origin}:{}) }));
  const convert = row => ({ assetId: row.mediaId, canonicalId: character.canonicalMediaId, approved: row.approved,...(row.sourceCanonicalMediaId?{sourceCanonicalId:row.sourceCanonicalMediaId}:{}) });
  const referencePromptHistory=character.referencePromptHistory===undefined?undefined:convertPromptHistory(character.referencePromptHistory,id=>media.has(id)?id:null);
  normalizeCharacterCollection({ items: [{ version: 1, id: 'pack-validation', name: character.name, appearance: character.appearance, candidates, canonicalId: character.canonicalMediaId,
    references: Object.fromEntries(Object.entries(character.references).map(([role, row]) => [role, convert(row)])), referenceHistory: Object.fromEntries(Object.entries(character.referenceHistory).map(([role, rows]) => [role, rows.map(convert)])),...(character.referencePrompts?{referencePrompts:character.referencePrompts}:{}),...(character.referenceGeneration?{referenceGeneration:character.referenceGeneration}:{}),...(referencePromptHistory?{referencePromptHistory}:{}),updatedAt: new Date().toISOString() }], openIds: ['pack-validation'], activeId: 'pack-validation' }, { strict: true });
}
function convertPromptHistory(value,assetOf){
  if(!plain(value)||Object.keys(value).some(role=>!CHARACTER_STORED_REFERENCE_ROLES.includes(role)))throw fail(400,'CHARACTER_PACK_INVALID','Use known view roles for archived prompts.');
  return Object.fromEntries(Object.entries(value).map(([role,rows])=>{if(!Array.isArray(rows))throw fail(400,'CHARACTER_PACK_INVALID','Invalid archived prompt list.');return [role,rows.map(row=>{const canonicalId=assetOf(row?.canonicalMediaId);if(!keys(row,['canonicalMediaId','prompt','archivedAt'])||!canonicalId)throw fail(400,'CHARACTER_PACK_INVALID','An archived prompt must retain its representative image.');return {canonicalId,prompt:row.prompt,archivedAt:row.archivedAt};})];}));
}
async function validatePack(pack) {
  jsonSize(pack);
  if (!keys(pack, ['format', 'version', 'character', 'media']) || pack.format !== format || pack.version !== 1 || !Array.isArray(pack.media) || pack.media.length < 1 || pack.media.length > CHARACTER_PACK_LIMITS.images) throw fail(400, 'CHARACTER_PACK_INVALID', 'Use an AWIW character pack version 1.');
  const media = new Map(); let total = 0;
  for (const entry of pack.media) {
    if (!keys(entry, ['id', 'mime', 'size', 'sha256', 'width', 'height', 'dataBase64']) || !identifier(entry.id) || media.has(entry.id) || !Object.hasOwn(mimeExtensions, entry.mime)
      || !Number.isSafeInteger(entry.size) || entry.size < 1 || entry.size > CHARACTER_PACK_LIMITS.imageBytes || !/^[a-f0-9]{64}$/.test(entry.sha256 || '')
      || typeof entry.dataBase64 !== 'string' || entry.dataBase64.length !== 4 * Math.ceil(entry.size / 3)) throw fail(400, 'CHARACTER_PACK_INVALID', 'A pack image entry is invalid.');
    total += entry.size;
    if (total > CHARACTER_PACK_LIMITS.imageBytes) throw fail(413, 'CHARACTER_PACK_TOO_LARGE', 'All original images together must fit within 32 MiB.');
    const buffer = Buffer.from(entry.dataBase64, 'base64');
    // Exact re-encoding validates characters and padding without a recursive
    // whole-payload RegExp, which can overflow on multi-megabyte originals.
    if (buffer.length !== entry.size || buffer.toString('base64') !== entry.dataBase64 || digest(buffer) !== entry.sha256) throw fail(400, 'CHARACTER_PACK_HASH_MISMATCH', 'A pack image does not match its recorded SHA256.');
    const info = await inspectImage(buffer);
    if (info.mime !== entry.mime || info.width !== entry.width || info.height !== entry.height) throw fail(400, 'CHARACTER_PACK_IMAGE_INVALID', 'Pack image dimensions or media type do not match its bytes.');
    if ([...media.values()].some(row => row.sha256 === entry.sha256)) throw fail(400, 'CHARACTER_PACK_INVALID', 'The pack contains a duplicate image payload.');
    media.set(entry.id, { ...info, buffer, sha256: entry.sha256 });
  }
  try { validateDescriptor(pack.character, media); }
  catch (error) { if (error.statusCode) throw error; throw fail(400, 'CHARACTER_PACK_INVALID', 'The pack character or reference links are invalid.'); }
  return { character: pack.character, media };
}
async function safeDirectory(directory) {
  const info = await fs.lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink() || fileKey(await fs.realpath(directory)) !== fileKey(directory)) throw fail(403, 'CHARACTER_PACK_PATH_INVALID', 'The pack import folder must be an ordinary local directory.');
}
async function createOrdinaryDirectory(directory) {
  const missing = []; let current = path.resolve(directory);
  for (;;) {
    try { await fs.lstat(current); break; }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const parent = path.dirname(current);
      if (parent === current) throw fail(403, 'CHARACTER_PACK_PATH_INVALID', 'The pack output directory has no accessible local parent.');
      missing.push(current); current = parent;
    }
  }
  await safeDirectory(current);
  for (const next of missing.reverse()) {
    await safeDirectory(current);
    try { await fs.mkdir(next); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    await safeDirectory(next); current = next;
  }
  return current;
}
async function createImportDirectory(outputDirectory, importId) {
  const current = await createOrdinaryDirectory(path.join(outputDirectory, 'imports'));
  const directory = path.join(current, importId);
  if (directory.length + 48 > 4096) throw fail(403, 'CHARACTER_PACK_PATH_INVALID', 'The pack output path is too long.');
  await safeDirectory(current); await fs.mkdir(directory); await safeDirectory(directory); return directory;
}

/** Portable originals use the Gallery read/index owners; this service never removes an existing asset or image. */
export function createCharacterPackService({ dataDir, outputDirectory, characterStudio, readImage, indexImageAsset } = {}) {
  if (typeof dataDir !== 'string' || !path.isAbsolute(dataDir) || !characterStudio?.get || !characterStudio?.importCollection || typeof readImage !== 'function' || typeof indexImageAsset !== 'function') throw new TypeError('Use the character and Gallery owners for character packs.');
  if (outputDirectory !== undefined && (typeof outputDirectory !== 'string' || !path.isAbsolute(outputDirectory))) throw new TypeError('Use an absolute local character pack image output directory.');
  outputDirectory = path.resolve(outputDirectory || path.join(dataDir, 'character-packs')); let tail = Promise.resolve();
  async function exportPack(body) {
    if (!keys(body, ['id']) || !identifier(body.id)) throw fail(400, 'CHARACTER_PACK_INVALID', 'Choose one saved character.');
    const initial = await characterStudio.get(), character = initial.state.items.find(row => row.id === body.id);
    if (!character || characterIsDeleted(character)) throw fail(404, 'CHARACTER_NOT_FOUND', 'Restore or open a saved character before exporting its pack.');
    const byAsset = new Map(), byHash = new Map(), media = []; let total = 0;
    for (const assetId of referencedAssets(character)) {
      let image;
      try { image = await readImage(assetId, { original: true }); }
      catch { throw fail(409, 'CHARACTER_PACK_IMAGE_MISSING', 'A character image is missing or changed. Restore that exact image before exporting the pack.'); }
      if (!Buffer.isBuffer(image?.buffer) || !image.buffer.length) throw fail(409, 'CHARACTER_PACK_IMAGE_MISSING', 'The exact original character image could not be read.');
      const info = await inspectImage(image?.buffer), sha256 = digest(image.buffer);
      if (byHash.has(sha256)) { byAsset.set(assetId, byHash.get(sha256)); continue; }
      total += image.buffer.length;
      if (total > CHARACTER_PACK_LIMITS.imageBytes) throw fail(413, 'CHARACTER_PACK_TOO_LARGE', 'All original images together must fit within 32 MiB.');
      const id = 'media_' + sha256; byAsset.set(assetId, id); byHash.set(sha256, id);
      media.push({ id, ...info, size: image.buffer.length, sha256, dataBase64: image.buffer.toString('base64') });
    }
    const latest = await characterStudio.get();
    if (!isDeepStrictEqual(latest.state.items.find(row => row.id === body.id), character)) throw fail(409, 'CHARACTER_CONFLICT', 'This character changed while its pack was being prepared. Export it again from the current version.');
    const pack = { format, version: 1, character: describe(character, byAsset), media }; jsonSize(pack); return pack;
  }
  async function importPack(body) {
    if (!keys(body, ['pack'])) throw fail(400, 'CHARACTER_PACK_INVALID', 'Choose one character pack.');
    const validated = await validatePack(body.pack), initial = await characterStudio.get();
    if (initial.state.items.filter(row => !characterIsDeleted(row)).length >= 64) throw fail(409, 'CHARACTER_LIMIT', 'Move another character to Trash before importing this pack.');
    const importId = randomUUID(), characterId = randomUUID(), files = [], assetMappings = []; let directory, indexingStarted = false;
    try {
      directory = await createImportDirectory(outputDirectory, importId);
      for (const [mediaId, image] of validated.media) {
        await safeDirectory(directory);
        const filename = path.join(directory, randomUUID() + mimeExtensions[image.mime]);
        const handle = await fs.open(filename, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o600);
        const initial = await handle.stat({ bigint: true }), file = { path: filename, mediaId, identity: [initial.dev, initial.ino].map(String).join(':') }; files.push(file);
        try { await handle.writeFile(image.buffer); await handle.sync(); file.signature = signature(await handle.stat({ bigint: true })); }
        finally { await handle.close(); }
      }
      for (const file of files) {
        await safeDirectory(directory); indexingStarted = true;
        const indexed = await indexImageAsset(file.path, { outputRoot: directory, expectedSignature: file.signature });
        if (!identifier(indexed?.assetId) || !identifier(indexed?.sourceId)) throw fail(502, 'CHARACTER_PACK_INDEX_FAILED', 'An imported image could not be registered in Assets.');
        assetMappings.push({ mediaId: file.mediaId, assetId: indexed.assetId, sourceId: indexed.sourceId });
      }
      const mappings = new Map(assetMappings.map(row => [row.mediaId, row])), description = validated.character;
      const receipt = row => { const indexed = mappings.get(row.mediaId), image = validated.media.get(row.mediaId); return { assetId: indexed.assetId, sourceId: indexed.sourceId, width: image.width, height: image.height,...(row.origin?{origin:row.origin}:{}),...(row.sourceCanonicalMediaId?{sourceCanonicalId:mappings.get(row.sourceCanonicalMediaId).assetId}:{}), ...(row.approved !== undefined ? { approved: row.approved, canonicalId: mappings.get(description.canonicalMediaId)?.assetId || '' } : {}) }; };
      const character = createCharacterDraft({ id: characterId, name: description.name, appearance: description.appearance,
        candidates: description.candidates.map(receipt), canonicalId: mappings.get(description.canonicalMediaId)?.assetId || '',
        references: Object.fromEntries(Object.entries(description.references).map(([role, row]) => [role, receipt(row)])),
        referenceHistory: Object.fromEntries(Object.entries(description.referenceHistory).map(([role, rows]) => [role, rows.map(receipt)])),
        ...(description.referencePrompts?{referencePrompts:description.referencePrompts}:{}),...(description.referenceGeneration?{referenceGeneration:description.referenceGeneration}:{}),...(description.referencePromptHistory?{referencePromptHistory:convertPromptHistory(description.referencePromptHistory,id=>mappings.get(id)?.assetId)}:{}) });
      // Re-read after indexing: another window may have saved an unrelated character.
      const latest = await characterStudio.get();
      const saved = await characterStudio.importCollection({ revision: latest.revision, state: { items: [character], openIds: [characterId], activeId: characterId } });
      return { revision: saved.revision, state: saved.state, characterId, importId, assetMappings };
    } catch (error) {
      if (!indexingStarted && directory) {
        for (const file of files) try { await safeDirectory(directory); const info = await fs.lstat(file.path, { bigint: true }); if (info.isFile() && !info.isSymbolicLink() && (file.signature ? signature(info) === file.signature : [info.dev, info.ino].map(String).join(':') === file.identity)) await fs.unlink(file.path); } catch { /* Retain uncertain files for recovery. */ }
        try { await safeDirectory(directory); await fs.rmdir(directory); } catch { /* Never recursively remove partial work. */ }
      }
      const remaining = [];
      for (const file of files) try { await fs.lstat(file.path); remaining.push({ path: file.path, mediaId: file.mediaId }); } catch (cause) { if (cause.code !== 'ENOENT') remaining.push({ path: file.path, mediaId: file.mediaId }); }
      if (indexingStarted || remaining.length) throw fail(502, 'CHARACTER_PACK_IMPORT_PARTIAL', 'The pack import did not finish. Its reconstructed files and any registered Assets were retained for recovery.', { importId, characterId, files: remaining, assetMappings, causeCode: error.code || 'IMPORT_FAILED' });
      throw error;
    }
  }
  const queuedImport = body => { const task = tail.then(() => importPack(body)); tail = task.catch(() => {}); return task; };
  return { exportPack, importPack: queuedImport,
    async handle({ method, path: route, body = {} } = {}) {
      if (![prefix + '/export', prefix + '/import'].includes(route)) return null;
      if (method !== 'POST') throw fail(405, 'CHARACTER_PACK_METHOD_INVALID', 'Use the explicit character pack export or import action.');
      return { data: route.endsWith('/export') ? await exportPack(body) : await queuedImport(body) };
    },
    async close() { await tail; },
  };
}
