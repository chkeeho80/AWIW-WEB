import sharp from 'sharp';
import { fail } from './civitai-studio-validation.mjs';

/** Whether this picture's ComfyUI graph goes along. A picture whose prompt is hidden never gives it: the graph holds the prompt. */
export const workflowGoes = (draft, image) => draft.sendWorkflow === true && !image.hideMeta;
/** How a picture's file goes up: a JPG, the file as it is, or the same picture without what is written in the file. */
export const sentForm = (draft, image) => draft.sendJpg !== false ? 'jpg' : workflowGoes(draft, image) ? 'original' : 'clean';
export const sentName = (name, form) => form === 'jpg' ? name.replace(/\.[^.]+$/, '') + '.jpg' : name;

/** A PNG without its text, EXIF and date parts; the picture itself is not touched. */
function cleanPng(bytes) {
  const kept = [bytes.subarray(0, 8)];
  for (let at = 8; at < bytes.length;) {
    const end = at + 12 + (at + 8 <= bytes.length ? bytes.readUInt32BE(at) : Infinity);
    if (end > bytes.length) throw fail(400, 'This picture file is damaged.');
    const kind = bytes.toString('latin1', at + 4, at + 8);
    if (!['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME'].includes(kind)) kept.push(bytes.subarray(at, end));
    at = end;
    if (kind === 'IEND') break;
  }
  return Buffer.concat(kept);
}

/** The bytes that go to Civitai for a picture file. */
export async function pictureToSend({ bytes, mime }, form) {
  if (form === 'original') return { bytes, mime };
  let about;
  try { about = await sharp(bytes).metadata(); } catch { throw fail(400, 'This picture file could not be read.'); }
  const written = about.exif || about.xmp || about.iptc || about.comments?.length;
  // A moving picture and a picture with more than 8 bits of light (HDR) would lose that as a JPG: they keep their format.
  const special = about.pages > 1 || about.format === 'heif' && about.bitsPerSample > 8;
  if (form === 'jpg' && !special) {
    if (about.format === 'jpeg' && !written) return { bytes, mime };
    return { bytes: await sharp(bytes).autoOrient().flatten({ background: '#fff' }).jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer(), mime: 'image/jpeg' };
  }
  if (about.format === 'png') return { bytes: cleanPng(bytes), mime };
  if (!written) return { bytes, mime };
  const again = sharp(bytes, { animated: about.pages > 1 });
  if (about.pages > 1) return { bytes: await again.webp({ quality: 95 }).toBuffer(), mime: 'image/webp' };
  const same = { jpeg: ['jpeg', { quality: 95, chromaSubsampling: '4:4:4' }], webp: ['webp', { quality: 95 }], heif: ['avif', { quality: 90, chromaSubsampling: '4:4:4', bitdepth: about.bitsPerSample > 8 ? about.bitsPerSample : 8 }] }[about.format];
  if (!same) throw fail(400, 'Send this picture as a JPG: its written data cannot be taken out in its own format.');
  return { bytes: await again.autoOrient().keepIccProfile()[same[0]](same[1]).toBuffer(), mime: 'image/' + same[0] };
}

const read = text => { if (typeof text !== 'string') return null; for (const one of [text, text.replace(/\bNaN\b/g, 'null')]) try { const value = JSON.parse(one); if (value && typeof value === 'object') return value; } catch { /* the second reading has no NaN */ } return null; };
/** The ComfyUI graph written in a picture, the way Civitai keeps it (`meta.comfy`, a JSON text up to 1 MB); null when there is none. */
export function comfyGraph(raw) {
  const workflow = read(raw?.workflow), prompt = read(raw?.prompt), nodes = Array.isArray(workflow?.nodes) ? workflow.nodes.length : 0;
  if (!nodes) return null;
  const text = JSON.stringify({ ...(prompt ? { prompt } : {}), workflow });
  return Buffer.byteLength(text) > 1024 * 1024 ? null : { nodes, text };
}
