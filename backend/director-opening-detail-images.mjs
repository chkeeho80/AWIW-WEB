import { createHash } from 'node:crypto';
import sharp from 'sharp';

export const DIRECTOR_OPENING_DETAIL_VERSION = 1;
export const DIRECTOR_OPENING_DETAIL_CLARIFICATION_VERSION = 2;
export const DIRECTOR_OPENING_DETAIL_IMAGE_COUNT = 5;
export const DIRECTOR_OPENING_DETAIL_IMAGE_TOKENS = 5120;
const MAX_DATA_URL = 3 * 1024 * 1024;
const hash = buffer => createHash('sha256').update(buffer).digest('hex');
const fail = () => Object.assign(new Error('Use the unchanged owned candidate and its complete bounded full-frame and four-quadrant visual proof.'),
  { code: 'director_opening_detail_images_invalid', statusCode: 400 });
const rectangles = (width, height) => {
  const x = Math.floor(width / 2), y = Math.floor(height / 2);
  return [{ left: 0, top: 0, width, height },
    { left: 0, top: 0, width: x, height: y }, { left: x, top: 0, width: width - x, height: y },
    { left: 0, top: y, width: x, height: height - y }, { left: x, top: y, width: width - x, height: height - y }];
};
const labels = ['CANDIDATE full frame', 'DETAIL top left', 'DETAIL top right', 'DETAIL bottom left', 'DETAIL bottom right'];
const dataBuffer = url => {
  if (typeof url !== 'string' || url.length > MAX_DATA_URL || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/u.test(url)) throw fail();
  const buffer = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  if (!buffer.length || buffer.length > 2 * 1024 * 1024) throw fail();
  return buffer;
};

// Coordinates refer to the auto-oriented original, never the resized full view.
// Each detail is a plain crop of those pixels, with no scene edit or enhancement.
export async function prepareDirectorOpeningDetailImages(buffer, { sourceId, sourceHash, fullDataUrl } = {}) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > 64 * 1024 * 1024 || hash(buffer) !== sourceHash) throw fail();
  try {
    const image = sharp(buffer, { limitInputPixels: 40_000_000, animated: false, failOn: 'error' }), metadata = await image.metadata();
    if (!['png', 'jpeg', 'webp', 'avif'].includes(metadata.format) || metadata.pages > 1 || !metadata.width || !metadata.height) throw fail();
    const oriented = await image.rotate().png().toBuffer(), size = await sharp(oriented).metadata();
    if (size.width < 2 || size.height < 2) throw fail();
    const regions = rectangles(size.width, size.height), fullBuffer = dataBuffer(fullDataUrl);
    const derivedFull = await sharp(buffer, { limitInputPixels: 40_000_000, animated: false, failOn: 'error' }).rotate()
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer();
    if (hash(derivedFull) !== hash(fullBuffer)) throw fail();
    const fullSize = await sharp(fullBuffer).metadata();
    const dataUrls = [fullDataUrl], images = [{ label: labels[0], kind: 'full', rect: regions[0],
      width: fullSize.width, height: fullSize.height, sha256: hash(fullBuffer) }];
    for (let index = 1; index < regions.length; index++) {
      const view = await sharp(oriented).extract(regions[index]).resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer({ resolveWithObject: true });
      const url = 'data:image/jpeg;base64,' + view.data.toString('base64'); dataBuffer(url);
      dataUrls.push(url); images.push({ label: labels[index], kind: 'detail', rect: regions[index], width: view.info.width, height: view.info.height, sha256: hash(view.data) });
    }
    const proof = { version: DIRECTOR_OPENING_DETAIL_VERSION, sourceId, sourceHash, sourceWidth: metadata.width, sourceHeight: metadata.height,
      orientation: metadata.orientation || 1, width: size.width, height: size.height, imageCount: DIRECTOR_OPENING_DETAIL_IMAGE_COUNT, images };
    validateDirectorOpeningDetailProof(proof, { sourceId, sourceHash }, dataUrls);
    return { proof, dataUrls };
  } catch (error) { if (error.code === 'director_opening_detail_images_invalid') throw error; throw fail(); }
}

export function validateDirectorOpeningDetailProof(proof, binding, dataUrls) {
  if (!proof || proof.version !== DIRECTOR_OPENING_DETAIL_VERSION || proof.sourceId !== binding.sourceId || proof.sourceHash !== binding.sourceHash
    || typeof proof.sourceId !== 'string' || !proof.sourceId || !/^[a-f0-9]{64}$/u.test(proof.sourceHash || '')
    || ![proof.width, proof.height, proof.sourceWidth, proof.sourceHeight].every(value => Number.isSafeInteger(value) && value >= 2)
    || proof.width * proof.height > 40_000_000 || !Number.isInteger(proof.orientation) || proof.orientation < 1 || proof.orientation > 8
    || proof.width !== (proof.orientation >= 5 ? proof.sourceHeight : proof.sourceWidth)
    || proof.height !== (proof.orientation >= 5 ? proof.sourceWidth : proof.sourceHeight)
    || proof.imageCount !== DIRECTOR_OPENING_DETAIL_IMAGE_COUNT || !Array.isArray(proof.images) || proof.images.length !== DIRECTOR_OPENING_DETAIL_IMAGE_COUNT
    || dataUrls !== undefined && (!Array.isArray(dataUrls) || dataUrls.length !== DIRECTOR_OPENING_DETAIL_IMAGE_COUNT)) throw fail();
  const expected = rectangles(proof.width, proof.height);
  for (const [index, image] of proof.images.entries()) {
    const scale = Math.min(1, 1024 / expected[index].width, 1024 / expected[index].height);
    if (image.label !== labels[index] || image.kind !== (index ? 'detail' : 'full') || !image.rect
      || Object.keys(image.rect).length !== 4 || Object.keys(expected[index]).some(key => image.rect[key] !== expected[index][key])
      || ![image.width, image.height].every(value => Number.isSafeInteger(value) && value > 0 && value <= 1024)
      || image.width !== Math.round(expected[index].width * scale) || image.height !== Math.round(expected[index].height * scale)
      || !/^[a-f0-9]{64}$/u.test(image.sha256 || '') || dataUrls && hash(dataBuffer(dataUrls[index])) !== image.sha256) throw fail();
  }
  return structuredClone(proof);
}

// A prospective reservation is budget input only; it cannot be pixel evidence.
export function directorOpeningDetailReservation() {
  const sourceId = 'future-candidate', sourceHash = 'a'.repeat(64), width = 8192, height = 4096;
  return { proof: { version: DIRECTOR_OPENING_DETAIL_VERSION, sourceId, sourceHash, sourceWidth: width, sourceHeight: height,
    orientation: 1, width, height, imageCount: DIRECTOR_OPENING_DETAIL_IMAGE_COUNT,
    images: rectangles(width, height).map((rect, index) => ({ label: labels[index], kind: index ? 'detail' : 'full', rect, width: 1024, height: 512, sha256: 'b'.repeat(64) })) },
    dataUrls: Array(DIRECTOR_OPENING_DETAIL_IMAGE_COUNT).fill('data:image/jpeg;base64,AA==') };
}
