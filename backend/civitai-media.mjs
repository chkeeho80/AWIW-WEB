import { allowedMedia, fail } from './civitai-client.mjs';

export const IMAGE_RESPONSE_BYTES = 32 * 1024 * 1024;
export const VIDEO_RESPONSE_BYTES = 64 * 1024 * 1024;

// Grid thumbnails are separate from full previews. Only the known edge URL
// family can be resized remotely; every result is still bounded locally.
export function thumbnailVariant(value) {
  const url = allowedMedia(value);
  if (!url) return null;
  const parsed = new URL(url), parts = parsed.pathname.slice(1).split('/');
  if (!['image.civitai.com', 'images.civitai.com'].includes(parsed.hostname) || parsed.search || parsed.hash || parts.length < 4 || parts.some(p => !p || p === '.' || p === '..')) return null;
  const mediaId = parts.at(-3), transform = parts.at(-2), filename = parts.at(-1);
  if (!/^[a-z\d_-]{8,160}$/i.test(mediaId) || !/\.(?:jpe?g|png|webp|gif|avif)$/i.test(filename) || !transform.split(',').every(token => /^[a-z\d-]+=[^/]+$/i.test(token))) return null;
  const prefix = parsed.origin + '/' + parts.slice(0, -2).join('/');
  return `${prefix}/transcode=true,anim=false,width=768/${mediaId}.jpeg`;
}

// Only Civitai's known edge URL family supports these provider transformations.
// A managed blob or an unfamiliar path is never rewritten into guessed URLs.
export function previewVariants(value, type = 'image') {
  const url = allowedMedia(value);
  if (!url) return { poster: null, video: null, fallback: null };
  if (type !== 'video') return { poster: url, video: null, fallback: null };
  const original = { poster: null, video: url, fallback: null };
  const parsed = new URL(url), parts = parsed.pathname.slice(1).split('/');
  if (!['image.civitai.com', 'images.civitai.com'].includes(parsed.hostname) || parsed.search || parsed.hash || parts.length < 4 || parts.some(p => !p || p === '.' || p === '..')) return original;
  const mediaId = parts.at(-3), transform = parts.at(-2), filename = parts.at(-1);
  if (!/^[a-z\d_-]{8,160}$/i.test(mediaId) || !/\.(?:jpe?g|png|webp|gif|mp4|webm)$/i.test(filename) || !transform.split(',').every(token => /^[a-z\d-]+=[^/]+$/i.test(token))) return original;
  const prefix = parsed.origin + '/' + parts.slice(0, -2).join('/');
  return {
    poster: `${prefix}/transcode=true,anim=false,width=1600/${mediaId}.jpeg`,
    fallback: `${prefix}/transcode=true,anim=false,width=450/${mediaId}.jpeg`,
    video: `${prefix}/transcode=true,width=450/${mediaId}.mp4`,
  };
}

export function sniffMedia(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216) return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (/^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) return 'image/gif';
  if (bytes.toString('ascii', 4, 8) === 'ftyp') {
    const brand = bytes.toString('ascii', 8, 12);
    if (['avif', 'avis'].includes(brand)) return 'image/avif';
    if (bytes.length >= 16 && bytes.readUInt32BE(0) >= 16 && /^(?:isom|iso[2-9]|mp4[12]|M4V |avc1|dash|MSNV)$/.test(brand)) return 'video/mp4';
  }
  if (bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) && bytes.subarray(0, 4096).includes(Buffer.from([0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]))) return 'video/webm';
  return null;
}

export function verifyMedia(bytes, expected = 'image', declared = '') {
  const mime = sniffMedia(bytes), contentType = declared.split(';')[0].trim().toLowerCase();
  if (!mime || !mime.startsWith(expected + '/') || (contentType && contentType !== mime) || (expected === 'video' && !contentType)) throw fail(502, `The provider did not return a supported ${expected} with a matching media type.`);
  return mime;
}
