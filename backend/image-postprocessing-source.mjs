import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { fail } from './app-error.mjs';

// A saved edit and its original must be compared using the same normalized bytes.
export const POSTPROCESS_MAX_BYTES = 64 * 1024 * 1024;
export const editorImageOptions = { limitInputPixels: 40_000_000, animated: false, failOn: 'error' };
export const digest = value => createHash('sha256').update(value).digest('hex');

export async function normalizedImage(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > POSTPROCESS_MAX_BYTES) throw fail(413, 'Use a still image smaller than 64 MiB.');
  try {
    const metadata = await sharp(buffer, editorImageOptions).metadata();
    if (!(['png', 'jpeg', 'webp', 'avif'].includes(metadata.format) || metadata.format === 'heif' && metadata.compression === 'av1') || (metadata.pages || 1) !== 1) throw Error();
    const { data, info } = await sharp(buffer, editorImageOptions).rotate().toColourspace('srgb').png().toBuffer({ resolveWithObject: true });
    if (data.length > POSTPROCESS_MAX_BYTES) throw fail(413, 'The normalized image exceeds 64 MiB.');
    return { buffer: data, width: info.width, height: info.height };
  } catch (error) { if (error.statusCode) throw error; throw fail(400, 'Choose a readable still PNG, JPEG, WebP or AVIF image up to 40 megapixels.'); }
}

export async function editorSourceDigest(buffer) {
  return digest((await normalizedImage(buffer)).buffer);
}
