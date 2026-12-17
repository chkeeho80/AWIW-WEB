import sharp from 'sharp';
import { fail } from './app-error.mjs';

// The one small look an AI gets at a finished picture or contact sheet before (or without) saving it:
// a WebP of at most 768 px per edge and 256 KiB, nothing registered, no path or URL.
export const PREVIEW_EDGE = 768, PREVIEW_MAX_BYTES = 256 * 1024;
const READ = { limitInputPixels: 100000000, animated: false, failOn: 'error', sequentialRead: true };

export async function boundedWebpPreview(buffer) {
  const metadata = await sharp(buffer, READ).metadata();
  if (!['png', 'jpeg', 'webp', 'avif', 'heif'].includes(metadata.format)) throw fail(400, 'The output is not a supported raster image.');
  const { data, info } = await sharp(buffer, READ).rotate().resize({ width: PREVIEW_EDGE, height: PREVIEW_EDGE, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 75, effort: 2 }).toBuffer({ resolveWithObject: true });
  if (data.length > PREVIEW_MAX_BYTES) throw fail(413, 'This image exceeds the bounded preview output limit.');
  return { original: { width: metadata.width, height: metadata.height },
    preview: { mimeType: 'image/webp', data: data.toString('base64'), width: info.width, height: info.height, bytes: data.length } };
}
