// The pictures of a canvas: their size, their shape, and what the picture editor is handed.
import { deflateSync } from 'node:zlib';
import { fail } from './app-error.mjs';
import { fileIndex, sourceId } from './canvas-jobs.mjs';
import { canvasMedia, ID } from './canvas-layout.mjs';

// Width and height of a PNG, JPEG or WebP, read from its header.
export function canvasImageSize(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 32) return null;
  if (buffer.readUInt32BE(0) === 0x89504e47) return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
  if (buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') { const tag = buffer.toString('latin1', 12, 16);
    if (tag === 'VP8X') return [1 + buffer.readUIntLE(24, 3), 1 + buffer.readUIntLE(27, 3)];
    if (tag === 'VP8 ') return [buffer.readUInt16LE(26) & 0x3fff, buffer.readUInt16LE(28) & 0x3fff];
    if (tag === 'VP8L') { const bits = buffer.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]; }
    return null; }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) { let at = 2;
    while (at + 9 < buffer.length) { if (buffer[at] !== 0xff) { at++; continue; } const marker = buffer[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [buffer.readUInt16BE(at + 7), buffer.readUInt16BE(at + 5)];
      if (marker === 0xff || (marker >= 0xd0 && marker <= 0xd9)) { at += 1; continue; }
      at += 2 + buffer.readUInt16BE(at + 2); } }
  return null;
}
const CRC = (() => { const table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } return table; })();
const crc32 = buffer => { let c = 0xffffffff; for (const byte of buffer) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const pngChunk = (type, data) => { const head = Buffer.alloc(8), tail = Buffer.alloc(4); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'latin1'); tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0); return Buffer.concat([head, data, tail]); };
// A plain white picture: "change the whole picture" for the picture editor.
export function canvasWhitePng(width, height) {
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const row = Buffer.alloc(1 + width * 3, 0xff); row[0] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), pngChunk('IEND', Buffer.alloc(0))]);
}

// A picture cut to another shape without squeezing it: null when its shape is already that one (within 2 %), else the largest
// part of that shape, centred on what draws the eye, made the given size.
export async function fitShape(buffer, width, height, known = null) { const { default: sharp } = await import('sharp');
  const meta = known ? { width: known[0] ?? known.width, height: known[1] ?? known.height } : await sharp(buffer).metadata();
  if (!(meta.width > 0 && meta.height > 0) || Math.abs(meta.width / meta.height - width / height) <= 0.02 * (width / height)) return null;
  if (!buffer) throw new Error('The picture is needed to cut it.');
  return sharp(buffer).resize({ width, height, fit: 'cover', position: sharp.strategy.attention }).png().toBuffer();
}

export function createCanvasPictures({ owned, files, jobs, imageEdit }) {
  const { dataUrl, sizeOf, keepFile } = files, { once, stopPrompt, wait, madeOn } = jobs;
  const forEdit = (board, item) => once(`edit:${board.environmentId}:${item.key}`, async () => sourceId(await imageEdit.source(board.environmentId, item.assetId ? { assetId: item.assetId } : { imageDataUrl: await dataUrl(board, item), name: 'Canvas picture.png' })));
  /** The part of a picture to change, given as a box in parts of it: painted as a person's hand would, white on black. */
  async function paintedBox(id, card, box) {
    const board = owned(id), item = canvasMedia(board, card), size = item?.kind === 'image' && await sizeOf(board, item).catch(() => null); if (!size) return '';
    const [left, top, w, h] = box.map((part, at) => Math.round(Math.min(1, Math.max(0, Number(part) || 0)) * size[at % 2])), width = Math.min(w, size[0] - left), height = Math.min(h, size[1] - top); if (width < 8 || height < 8) throw fail(400, 'The part to change is too small.');
    const { default: sharp } = await import('sharp'), white = await sharp({ create: { width, height, channels: 3, background: '#fff' } }).png().toBuffer();
    return (await keepFile(id, await sharp({ create: { width: size[0], height: size[1], channels: 3, background: '#000' } }).composite([{ input: white, left, top }]).png().toBuffer(), 'image/png', 'paint.png')).fileId;
  }
  // A picture made larger (`target`: 2x or 4k) by an upscale model (the app's image editing does it): which job made it, and its file.
  async function upscaled(boardId, source, target, signal) { const env = owned(boardId).environmentId;
    const began = await imageEdit.upscale(env, { sourceId: sourceId(await imageEdit.source(env, source)), target }), started = began?.promptId || began?.job?.promptId;
    if (!ID.test(started || '')) throw fail(502, 'The larger picture could not be started.'); await madeOn(boardId, started);
    const done = await wait(() => imageEdit.getJob(env, started), null, signal, 5 * 60000, () => stopPrompt(env, started)), index = fileIndex(done, /\.(png|jpe?g|webp)$/i); if (index < 0) throw fail(409, 'The engine finished without a picture.');
    return { started, index }; }
  return { forEdit, paintedBox, upscaled };
}
