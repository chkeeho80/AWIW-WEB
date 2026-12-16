import sharp from 'sharp';
import { fail as appFail } from './app-error.mjs';

// A signature is stamped onto a picture in one place, here, for every caller: the picture editor's save,
// stamping many pictures at once, the AI tools and a video's watermark frame all send the same placement.
//
// placement: { signatureId, anchor — one of nine places (0 top-left … 8 bottom-right), kept MARGIN from the edges
//   by the turned signature's outline, so the same anchor fits pictures of any shape; or x, y — the centre, as a
//   share of the picture's width and height;
//   width — the signature's width (before turning) as a share of the picture's width;
//   angle — degrees, clockwise; opacity 0.1–1; tone 'auto' | 'light' | 'dark'; halo — a soft edge in the opposite colour }
// tone 'auto' reads the picture under the turned signature: brighter than BRIGHT_AT takes the dark version.

export const BRIGHT_AT = 0.55, MARGIN = 0.035;
const ANCHORS = [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0.5, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]];
const fail = message => appFail(400, message);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const number = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

export function normalizeSignaturePlacement(value) {
  const keys = ['signatureId', 'anchor', 'x', 'y', 'width', 'angle', 'opacity', 'tone', 'halo'];
  if (!object(value) || Object.keys(value).some(key => !keys.includes(key))) throw fail('Describe the signature with signatureId, x, y, width, angle, opacity, tone and halo.');
  if (typeof value.signatureId !== 'string' || !/^sig_[a-f0-9-]{36}$/.test(value.signatureId)) throw fail('Choose one of your saved signatures.');
  const anchored = value.anchor !== undefined && value.anchor !== null;
  if (anchored && !(Number.isInteger(value.anchor) && value.anchor >= 0 && value.anchor <= 8)) throw fail('The anchor is 0 (top-left) to 8 (bottom-right).');
  if (!anchored && (!number(value.x, 0, 1) || !number(value.y, 0, 1))) throw fail('Place the signature with an anchor, or x and y from 0 to 1 (its centre).');
  if (!number(value.width, 0.02, 1)) throw fail('The signature width must be from 0.02 to 1 of the picture width.');
  if (value.angle !== undefined && !number(value.angle, -180, 180)) throw fail('Turn the signature from -180 to 180 degrees.');
  if (value.opacity !== undefined && !number(value.opacity, 0.1, 1)) throw fail('Signature opacity must be from 0.1 to 1.');
  if (value.tone !== undefined && !['auto', 'light', 'dark'].includes(value.tone)) throw fail('Signature tone must be auto, light or dark.');
  if (value.halo !== undefined && typeof value.halo !== 'boolean') throw fail('The signature halo is on or off.');
  return { signatureId: value.signatureId, ...(anchored ? { anchor: value.anchor } : { x: value.x, y: value.y }), width: value.width, angle: Math.round((value.angle ?? 0) * 10) / 10, opacity: value.opacity ?? 0.85, tone: value.tone ?? 'auto', halo: value.halo ?? true };
}

const rgb = hex => ({ r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16) });

// The signature drawn at its size, turned, in the colour the place asks for — a transparent PNG, and where its
// top-left corner goes. Used by stampSignature and by a video, which lays the same picture over every frame.
export async function renderSignatureLayer({ record, mask, image, alt }, placement, { width: W, height: H, lum = null }) {
  const tone = placement.tone === 'auto' ? (lum !== null && lum > BRIGHT_AT ? 'dark' : 'light') : placement.tone;
  const targetWidth = Math.max(4, Math.round(W * placement.width));
  let layer;
  if (record.kind === 'image') {
    const file = tone === 'dark' && alt ? alt : image;
    layer = await sharp(file).ensureAlpha().resize({ width: targetWidth }).png().toBuffer();
  } else {
    const shape = await sharp(mask).ensureAlpha().resize({ width: targetWidth }).extractChannel(3).raw().toBuffer({ resolveWithObject: true });
    const { r, g, b } = rgb(tone === 'dark' ? record.dark : record.light);
    layer = await sharp({ create: { width: shape.info.width, height: shape.info.height, channels: 3, background: { r, g, b } } })
      .joinChannel(shape.data, { raw: { width: shape.info.width, height: shape.info.height, channels: 1 } }).png().toBuffer();
  }
  const size = await sharp(layer).metadata();
  // the halo: the same shape, blurred, in the opposite colour, under it
  const pad = placement.halo ? Math.max(2, Math.round(size.height * 0.12)) : 0;
  if (pad) {
    const alpha = await sharp(layer).extractChannel(3).raw().toBuffer();
    const halo = tone === 'dark' ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };
    const soft = await sharp({ create: { width: size.width, height: size.height, channels: 3, background: halo } })
      .joinChannel(alpha, { raw: { width: size.width, height: size.height, channels: 1 } })
      .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .blur(Math.max(0.6, pad / 2.2)).png().toBuffer();
    const faded = await sharp(soft).ensureAlpha().linear([1, 1, 1, tone === 'dark' ? 0.55 : 0.7], [0, 0, 0, 0]).png().toBuffer();
    layer = await sharp(faded).composite([{ input: layer, left: pad, top: pad }]).png().toBuffer();
  }
  if (placement.opacity < 1) layer = await sharp(layer).ensureAlpha().linear([1, 1, 1, placement.opacity], [0, 0, 0, 0]).png().toBuffer();
  if (placement.angle) layer = await sharp(layer).rotate(placement.angle, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const turned = await sharp(layer).metadata();
  // keep the whole turned signature inside the picture
  let cx = placement.x * W, cy = placement.y * H;
  if (placement.anchor !== undefined) { const [ax, ay] = ANCHORS[placement.anchor]; cx = (MARGIN + (1 - 2 * MARGIN) * ax) * W + (0.5 - ax) * turned.width; cy = (MARGIN + (1 - 2 * MARGIN) * ay) * H + (0.5 - ay) * turned.height; }
  cx = Math.min(Math.max(cx, turned.width / 2), W - turned.width / 2); cy = Math.min(Math.max(cy, turned.height / 2), H - turned.height / 2);
  const left = Math.round(cx - turned.width / 2), top = Math.round(cy - turned.height / 2);
  if (turned.width > W || turned.height > H) throw fail('The signature is larger than the picture. Make it smaller.');
  return { layer, left, top, width: turned.width, height: turned.height, tone };
}

// Mean brightness (0–1) of a picture inside a rectangle.
export async function brightnessUnder(buffer, { left, top, width, height }) {
  const { data, info } = await sharp(buffer).extract({ left, top, width, height }).removeAlpha().resize({ width: Math.min(64, width), height: Math.min(64, height), fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  let total = 0; for (let i = 0; i < data.length; i += info.channels) total += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
  return total / (data.length / info.channels);
}

export async function stampSignature(buffer, files, placement) {
  const meta = await sharp(buffer).metadata(), W = meta.width, H = meta.height;
  // measure where the signature will sit, read the picture there, then draw it in the tone that place asks for
  const probe = await renderSignatureLayer(files, { ...placement, tone: 'light' }, { width: W, height: H });
  const lum = await brightnessUnder(buffer, probe);
  const drawn = await renderSignatureLayer(files, placement, { width: W, height: H, lum });
  const out = await sharp(buffer).composite([{ input: drawn.layer, left: drawn.left, top: drawn.top }]).png().toBuffer();
  return { buffer: out, width: W, height: H, tone: drawn.tone, brightness: Math.round(lum * 1000) / 1000 };
}
