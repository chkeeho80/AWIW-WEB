import { createHash } from 'node:crypto';
import sharp from 'sharp';

const refuse = size => { throw Object.assign(new Error('This picture cannot be read.'), { size }); };
const still = ({ format, compression, pages, width, height }) => (['png', 'jpeg', 'webp', 'avif'].includes(format) || format === 'heif' && compression === 'av1') && (pages || 1) === 1 && width && height;

// A picture handed to a writing AI: checked to be one still picture, named, fingerprinted, and made small enough to read.
// The error it throws says whether the size was the reason (error.size); each caller words it for its own screen.
export async function readAiPicture(original, { name = 'Image', preview = true } = {}) {
  const { buffer } = original ?? {};
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > 64 * 1024 * 1024) refuse(true);
  const image = sharp(buffer, { limitInputPixels: 40_000_000, animated: false, failOn: 'error' }), metadata = await image.metadata();
  if (!still(metadata)) refuse(false);
  let dataUrl = null;
  if (preview) {
    const small = await image.rotate().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer();
    if (small.length > 2 * 1024 * 1024) refuse(false);
    dataUrl = 'data:image/jpeg;base64,' + small.toString('base64');
  }
  return { dataUrl, picture: { name: String(original.name || name).split(/[\\/]/).at(-1).replace(/[\x00-\x1f]/g, '').slice(0, 200), sha256: createHash('sha256').update(buffer).digest('hex'), bytes: buffer.length, width: metadata.width, height: metadata.height } };
}
