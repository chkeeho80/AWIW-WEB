import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import sharp from 'sharp';
import { brightnessUnder, normalizeSignaturePlacement, renderSignatureLayer, stampSignature } from './signature-stamp.mjs';
import { fail } from './app-error.mjs';
import { isObject as object } from './plain-values.mjs';

// "My signatures": the marks a person stamps on finished pictures and videos. Each is kept once, here, beside the
// picture editor's other files, and every caller (editor save, many pictures at once, video watermark, AI tools)
// reads it from here.
//   kind 'shape' — one shape (white + transparency) painted in a light colour on dark places and a dark colour on
//                  bright places. Text and AI-drawn signatures are shapes.
//   kind 'image' — a logo file in its own colours; an optional second file is used on bright places.
const idPattern = /^sig_[a-f0-9-]{36}$/, draftPattern = /^sigdraft_[a-f0-9-]{36}$/, colour = /^#[0-9a-f]{6}$/i;
const MAX_UPLOAD = 10 * 1024 * 1024, MAX_EDGE = 2048, DRAFT_LIFE = 60 * 60 * 1000;
export const SIGNATURE_DEFAULT_COLOURS = Object.freeze({ light: '#ffffff', dark: '#16161a' });

function decode(value) {
  const match = typeof value === 'string' && value.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || match[2].length > Math.ceil(MAX_UPLOAD / 3) * 4) throw fail(413, 'Use a PNG, JPEG or WebP picture up to 10 MiB.');
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > MAX_UPLOAD) throw fail(413, 'Use a PNG, JPEG or WebP picture up to 10 MiB.');
  return buffer;
}
const cleanName = value => { const name = String(value ?? '').replace(/[\x00-\x1f]/g, '').trim().slice(0, 60); if (!name) throw fail(400, 'Give the signature a name.'); return name; };

// A shape from any picture: its transparency when it has some, otherwise its brightness: white strokes on black, or ink on light paper.
export async function signatureShape(buffer) {
  let image;
  try { image = sharp(buffer, { limitInputPixels: 40_000_000, failOn: 'error' }); await image.metadata(); } catch { throw fail(400, 'This picture cannot be read.'); }
  const { data, info } = await image.clone().ensureAlpha().resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
  let transparent = 0; for (let i = 3; i < data.length; i += 4) if (data[i] < 250) transparent++;
  const alpha = Buffer.alloc(info.width * info.height);
  const useAlpha = transparent > alpha.length * 0.02;
  const grey = p => 0.2126 * data[p * 4] + 0.7152 * data[p * 4 + 1] + 0.0722 * data[p * 4 + 2], { width, height } = info;
  let edge = 0; for (let x = 0; x < width; x++) edge += grey(x) + grey((height - 1) * width + x); for (let y = 0; y < height; y++) edge += grey(y * width) + grey((y + 1) * width - 1);
  const paper = edge / (2 * (width + height)), ink = paper > 127;
  for (let p = 0; p < alpha.length; p++)
    alpha[p] = useAlpha ? data[p * 4 + 3] : Math.max(0, Math.min(255, Math.round(ink ? (paper - 28 - grey(p)) * 255 / (paper - 48) : (grey(p) - 28) * 255 / (235 - 28))));
  const shape = await sharp({ create: { width: info.width, height: info.height, channels: 3, background: '#ffffff' } }).joinChannel(alpha, { raw: { width: info.width, height: info.height, channels: 1 } }).png().toBuffer();
  return trimmed(shape);
}
async function trimmed(png) {
  try {
    if ((await sharp(png).stats()).channels.at(-1).max < 8) throw fail(400, 'The picture has no visible signature.');
    const out = await sharp(png).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 8 }).png().toBuffer({ resolveWithObject: true });
    if (out.info.width < 4 || out.info.height < 4) throw fail(400, 'The picture has no visible signature.');
    return out.data;
  } catch (error) { if (error.statusCode) throw error; throw fail(400, 'The picture has no visible signature.'); }
}
async function colourImage(buffer) {
  try { return await trimmed(await sharp(buffer, { limitInputPixels: 40_000_000, failOn: 'error' }).ensureAlpha().resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true }).png().toBuffer()); }
  catch (error) { if (error.statusCode) throw error; throw fail(400, 'This picture cannot be read.'); }
}

export function createSignatureStore({ db, directory, check = async () => {}, drawCandidates, readAsset }) {
  db.exec('CREATE TABLE IF NOT EXISTS signatures(id TEXT PRIMARY KEY,data TEXT NOT NULL);');
  const folder = join(directory, 'signatures');
  const drafts = new Map();
  const dto = (id, record) => ({ id, name: record.name, kind: record.kind, origin: record.origin, light: record.light, dark: record.dark, width: record.width, height: record.height, ratio: Math.round(record.width / record.height * 1000) / 1000, hasBrightVersion: Boolean(record.alt), url: `/api/image-postprocessing/signatures/${id}/file`, ...(record.alt ? { brightUrl: `/api/image-postprocessing/signatures/${id}/bright` } : {}), createdAt: record.createdAt, ...(record.updatedAt ? { updatedAt: record.updatedAt } : {}) });
  function get(id) {
    if (!idPattern.test(String(id))) throw fail(404, 'This signature is unavailable.');
    const row = db.prepare('SELECT data FROM signatures WHERE id=?').get(id); if (!row) throw fail(404, 'This signature is unavailable.');
    return JSON.parse(row.data);
  }
  const list = () => db.prepare('SELECT id,data FROM signatures ORDER BY rowid DESC LIMIT 200').all().map(row => dto(row.id, JSON.parse(row.data)));
  async function readFile(id, which = 'file') {
    const record = get(id); await check();
    const name = which === 'bright' ? record.alt : record.file; if (!name) throw fail(404, 'This signature has no version for bright places.');
    return fs.readFile(join(folder, name));
  }
  async function files(id) {
    const record = get(id);
    const main = await readFile(id);
    return { record, ...(record.kind === 'shape' ? { mask: main } : { image: main, alt: record.alt ? await readFile(id, 'bright') : null }) };
  }
  function colours(body, record = SIGNATURE_DEFAULT_COLOURS) {
    const light = body.light ?? record.light, dark = body.dark ?? record.dark;
    if (!colour.test(light) || !colour.test(dark)) throw fail(400, 'Signature colours must be #rrggbb.');
    return { light: light.toLowerCase(), dark: dark.toLowerCase() };
  }
  // body: { name, kind:'shape'|'image', dataUrl, brightDataUrl?, light?, dark?, origin? } or { name, draftId, light?, dark? }
  async function create(body = {}) {
    if (!object(body)) throw fail(400, 'Describe the signature.');
    const allowed = ['name', 'kind', 'dataUrl', 'brightDataUrl', 'light', 'dark', 'origin', 'draftId', 'assetId', 'brightAssetId'];
    if (Object.keys(body).some(key => !allowed.includes(key))) throw fail(400, 'Unknown signature field.');
    const name = cleanName(body.name), { light, dark } = colours(body);
    let kind, origin, main, alt = null, prompt;
    if (body.draftId !== undefined) {
      const draft = drafts.get(body.draftId); if (!draftPattern.test(String(body.draftId)) || !draft) throw fail(404, 'This drawn signature has expired. Draw it again.');
      kind = 'shape'; origin = 'ai'; main = draft.buffer; prompt = { recipeId: draft.recipeId, seed: draft.seed, text: draft.text, look: draft.look };
    } else {
      kind = body.kind; if (!['shape', 'image'].includes(kind)) throw fail(400, 'A signature is a shape or a logo picture.');
      origin = ['text', 'file'].includes(body.origin) ? body.origin : 'file';
      // A library picture can stand in for an uploaded file (the screen's "choose from assets"; the AI tools use this).
      const picture = async (dataUrl, assetId) => {
        if (assetId === undefined) return decode(dataUrl);
        if (dataUrl !== undefined || !/^image_[a-f0-9-]{36}$/.test(String(assetId)) || typeof readAsset !== 'function') throw fail(400, 'Choose one library picture or one file.');
        const { buffer } = await readAsset(assetId); if (!buffer?.length || buffer.length > MAX_UPLOAD) throw fail(413, 'Use a picture up to 10 MiB.'); return buffer;
      };
      if ((body.brightDataUrl !== undefined || body.brightAssetId !== undefined) && kind !== 'image') throw fail(400, 'Only a logo picture can have a second file for bright places.');
      main = kind === 'shape' ? await signatureShape(await picture(body.dataUrl, body.assetId)) : await colourImage(await picture(body.dataUrl, body.assetId));
      if (body.brightDataUrl !== undefined || body.brightAssetId !== undefined) alt = await colourImage(await picture(body.brightDataUrl, body.brightAssetId));
    }
    const meta = await sharp(main).metadata(), id = 'sig_' + randomUUID();
    await fs.mkdir(folder, { recursive: true }); await check();
    await fs.writeFile(join(folder, id + '.png'), main, { flag: 'wx' });
    if (alt) await fs.writeFile(join(folder, id + '-bright.png'), alt, { flag: 'wx' });
    const record = { name, kind, origin, light, dark, width: meta.width, height: meta.height, file: id + '.png', ...(alt ? { alt: id + '-bright.png' } : {}), digest: createHash('sha256').update(main).digest('hex'), ...(prompt ? { drawnWith: prompt } : {}), createdAt: new Date().toISOString() };
    db.prepare('INSERT INTO signatures VALUES(?,?)').run(id, JSON.stringify(record));
    if (body.draftId) drafts.delete(body.draftId);
    return dto(id, record);
  }
  function update(id, body = {}) {
    const record = get(id);
    if (!object(body) || Object.keys(body).some(key => !['name', 'light', 'dark'].includes(key))) throw fail(400, 'Change the name or colours of a signature.');
    const next = { ...record, ...(body.name !== undefined ? { name: cleanName(body.name) } : {}), ...colours(body, record), updatedAt: new Date().toISOString() };
    db.prepare('UPDATE signatures SET data=? WHERE id=?').run(JSON.stringify(next), id); return dto(id, next);
  }
  async function remove(id) {
    const record = get(id); await check();
    db.prepare('DELETE FROM signatures WHERE id=?').run(id);
    for (const name of [record.file, record.alt].filter(Boolean)) await fs.rm(join(folder, name), { force: true });
    return { removed: id };
  }
  // AI drafts stay in memory for an hour; only the one a person keeps is written to disk.
  async function draw(body = {}, signal) {
    if (typeof drawCandidates !== 'function') throw fail(503, 'Drawing signatures needs ComfyUI.');
    if (!object(body) || Object.keys(body).some(key => !['environmentId', 'text', 'look', 'models', 'count'].includes(key))) throw fail(400, 'Describe the signature to draw with environmentId, text, look, models and count.');
    const now = Date.now(); for (const [key, value] of drafts) if (now - value.at > DRAFT_LIFE) drafts.delete(key);
    const { results } = await drawCandidates(body.environmentId, { text: body.text, look: body.look, models: body.models, count: body.count ?? 2, signal });
    const items = [];
    for (const result of results) {
      let buffer; try { buffer = await signatureShape(result.buffer); } catch { continue; }
      const id = 'sigdraft_' + randomUUID(), meta = await sharp(buffer).metadata();
      drafts.set(id, { buffer, at: Date.now(), recipeId: result.recipeId, seed: result.seed, text: body.text, look: body.look });
      items.push({ id, recipeId: result.recipeId, seed: result.seed, ratio: Math.round(meta.width / meta.height * 1000) / 1000, url: `/api/image-postprocessing/signatures/drafts/${id}/file` });
    }
    while (drafts.size > 48) drafts.delete(drafts.keys().next().value);
    if (!items.length) throw fail(422, 'The drawings had no clear signature. Try again or change the words.');
    return { items };
  }
  function draft(id) { const value = drafts.get(id); if (!draftPattern.test(String(id)) || !value) throw fail(404, 'This drawn signature has expired.'); return value.buffer; }
  async function stamp(buffer, value) {
    const placement = normalizeSignaturePlacement(value), source = await files(placement.signatureId);
    const result = await stampSignature(buffer, source, placement);
    return { ...result, provenance: { ...placement, name: source.record.name, kind: source.record.kind, toneUsed: result.tone, brightness: result.brightness } };
  }
  // A video: the signature drawn for frames of the finished video (all the same size). An automatic colour
  // reads the spot under the signature on every given frame and uses their average, so one colour serves the
  // whole video. Returns the transparent layer and its top-left corner in the frame.
  async function layerOnFrames(value, { width, height, frames = [] }) {
    const placement = normalizeSignaturePlacement(value), source = await files(placement.signatureId);
    let lum = null;
    if (placement.tone === 'auto' && frames.length) {
      const probe = await renderSignatureLayer(source, { ...placement, tone: 'light' }, { width, height });
      let total = 0; for (const frame of frames) total += await brightnessUnder(frame, probe); lum = total / frames.length;
    }
    const drawn = await renderSignatureLayer(source, placement, { width, height, lum });
    return { buffer: drawn.layer, left: drawn.left, top: drawn.top, tone: drawn.tone, brightness: lum === null ? null : Math.round(lum * 1000) / 1000, name: source.record.name };
  }
  async function handle(route, method, body, signal) {
    if (route === '/api/image-postprocessing/signatures' && method === 'GET') return { data: { items: list() } };
    if (route === '/api/image-postprocessing/signatures' && method === 'POST') return { status: 201, data: await create(body) };
    if (route === '/api/image-postprocessing/signatures/drafts' && method === 'POST') return { data: await draw(body, signal) };
    const draftFile = route.match(/^\/api\/image-postprocessing\/signatures\/drafts\/(sigdraft_[a-f0-9-]{36})\/file$/);
    if (draftFile && ['GET', 'HEAD'].includes(method)) return { buffer: draft(draftFile[1]), mime: 'image/png' };
    const match = route.match(/^\/api\/image-postprocessing\/signatures\/(sig_[a-f0-9-]{36})(\/file|\/bright)?$/);
    if (match && match[2] && ['GET', 'HEAD'].includes(method)) return { buffer: await readFile(match[1], match[2].slice(1)), mime: 'image/png' };
    if (match && !match[2] && method === 'PUT') return { data: update(match[1], body) };
    if (match && !match[2] && method === 'DELETE') return { data: await remove(match[1]) };
    if (match && !match[2] && method === 'GET') return { data: dto(match[1], get(match[1])) };
    return null;
  }
  return { list, get: id => dto(id, get(id)), files, create, update, remove, draw, stamp, layerOnFrames, handle };
}
