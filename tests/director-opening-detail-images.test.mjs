import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { prepareDirectorReference } from '../backend/director-reference-analysis.mjs';
import {
  DIRECTOR_OPENING_DETAIL_IMAGE_COUNT,
  DIRECTOR_OPENING_DETAIL_IMAGE_TOKENS,
  DIRECTOR_OPENING_DETAIL_VERSION,
  prepareDirectorOpeningDetailImages,
  validateDirectorOpeningDetailProof,
  directorOpeningDetailReservation,
} from '../backend/director-opening-detail-images.mjs';

const sha256 = buffer => createHash('sha256').update(buffer).digest('hex');
const decode = url => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
const colors = [[210, 38, 48], [34, 170, 85], [35, 75, 205], [234, 174, 32]];
const isInvalid = error => error.code === 'director_opening_detail_images_invalid' && error.statusCode === 400;

async function quadrantSource(width = 129, height = 97) {
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const color = colors[(y < Math.floor(height / 2) ? 0 : 2) + (x < Math.floor(width / 2) ? 0 : 1)];
    data.set(color, (y * width + x) * 3);
  }
  return sharp(data, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

async function prepare(buffer, sourceId = 'owned-opening') {
  const candidate = await prepareDirectorReference(async () => ({ buffer }), 'owner', { id: 'candidate', sourceId });
  const options = { sourceId, sourceHash: candidate.sha256, fullDataUrl: candidate.dataUrl };
  return { candidate, options, ...await prepareDirectorOpeningDetailImages(buffer, options) };
}

async function centerColor(buffer) {
  const { width, height } = await sharp(buffer).metadata();
  return [...await sharp(buffer).extract({ left: Math.floor(width / 2), top: Math.floor(height / 2), width: 1, height: 1 }).removeAlpha().raw().toBuffer()];
}

function assertColor(actual, expected) {
  assert.equal(actual.length, 3);
  actual.forEach((value, channel) => assert.ok(Math.abs(value - expected[channel]) <= 4,
    `Channel ${channel}: ${value} should represent original ${expected[channel]}.`));
}

test('five visual inputs retain the exact candidate full view and bind original bytes separately from every encoded view', async () => {
  const source = await quadrantSource(), before = Buffer.from(source), result = await prepare(source);
  assert.deepEqual(source, before, 'Preparing observations must not edit the candidate bytes.');
  assert.equal(result.proof.version, DIRECTOR_OPENING_DETAIL_VERSION);
  assert.equal(result.proof.imageCount, 5);
  assert.equal(result.dataUrls.length, DIRECTOR_OPENING_DETAIL_IMAGE_COUNT);
  assert.equal(result.dataUrls[0], result.candidate.dataUrl, 'The existing full candidate is supplied unchanged.');
  assert.equal(result.proof.sourceHash, sha256(source));
  assert.notEqual(result.proof.sourceHash, result.proof.images[0].sha256, 'The original PNG hash is not a derived JPEG receipt.');
  for (const [index, url] of result.dataUrls.entries()) {
    assert.equal(result.proof.images[index].sha256, sha256(decode(url)));
    assert.ok(url.length <= 3 * 1024 * 1024);
    assert.ok(decode(url).length <= 2 * 1024 * 1024);
    const image = await sharp(decode(url)).metadata();
    assert.deepEqual([image.width, image.height], [result.proof.images[index].width, result.proof.images[index].height]);
  }
  assert.equal(new Set(result.proof.images.map(image => image.sha256)).size, 5, 'Different pixels have distinct encoded receipts.');
  const validated = validateDirectorOpeningDetailProof(result.proof, result.options, result.dataUrls);
  validated.images[0].rect.left = 99;
  assert.equal(result.proof.images[0].rect.left, 0, 'The validated receipt is an independent snapshot.');
});

test('odd source dimensions form four exact nonoverlapping quadrants with no omitted border pixels', async () => {
  const source = await quadrantSource(), result = await prepare(source), { images } = result.proof;
  assert.deepEqual(images.map(image => image.rect), [
    { left: 0, top: 0, width: 129, height: 97 },
    { left: 0, top: 0, width: 64, height: 48 },
    { left: 64, top: 0, width: 65, height: 48 },
    { left: 0, top: 48, width: 64, height: 49 },
    { left: 64, top: 48, width: 65, height: 49 },
  ]);
  const coverage = new Uint8Array(129 * 97);
  for (const image of images.slice(1)) for (let y = image.rect.top; y < image.rect.top + image.rect.height; y++)
    for (let x = image.rect.left; x < image.rect.left + image.rect.width; x++) coverage[y * 129 + x]++;
  assert.ok(coverage.every(count => count === 1), 'Every original pixel belongs to exactly one detail view.');
  for (let index = 1; index < images.length; index++) {
    assert.deepEqual([images[index].width, images[index].height], [images[index].rect.width, images[index].rect.height]);
    assertColor(await centerColor(decode(result.dataUrls[index])), colors[index - 1]);
  }
});

test('EXIF orientation uses the auto-oriented original coordinate basis for rotations and reflections', async t => {
  const png = await quadrantSource();
  const ordering = [[0, 1, 2, 3], [1, 0, 3, 2], [3, 2, 1, 0], [2, 3, 0, 1],
    [0, 2, 1, 3], [2, 0, 3, 1], [3, 1, 2, 0], [1, 3, 0, 2]];
  for (let orientation = 1; orientation <= 8; orientation++) await t.test(`orientation ${orientation}`, async () => {
    const source = await sharp(png).jpeg({ quality: 100, chromaSubsampling: '4:4:4' }).withMetadata({ orientation }).toBuffer();
    const result = await prepare(source), { proof } = result;
    assert.deepEqual([proof.sourceWidth, proof.sourceHeight], [129, 97]);
    assert.equal(proof.orientation, orientation);
    assert.deepEqual([proof.width, proof.height], orientation >= 5 ? [97, 129] : [129, 97]);
    const normalized = await sharp(source).rotate().png().toBuffer();
    for (let index = 1; index < proof.images.length; index++) {
      const originalCrop = await sharp(normalized).extract(proof.images[index].rect).png().toBuffer();
      assertColor(await centerColor(decode(result.dataUrls[index])), await centerColor(originalCrop));
      assertColor(await centerColor(decode(result.dataUrls[index])), colors[ordering[orientation - 1][index - 1]]);
    }
    assert.deepEqual(validateDirectorOpeningDetailProof(proof, result.options, result.dataUrls), proof);
  });
});

test('large candidates keep original coordinates and derive detail resolution directly from original pixels', async () => {
  const source = await quadrantSource(3073, 2049), result = await prepare(source), { proof } = result;
  assert.deepEqual([proof.width, proof.height], [3073, 2049]);
  assert.deepEqual([proof.images[0].width, proof.images[0].height], [1024, 683]);
  for (let index = 1; index < proof.images.length; index++) {
    const image = proof.images[index];
    assert.ok(image.rect.width > 1500 && image.rect.height >= 1024, 'Receipt coordinates refer to the original, not the 1024 px overview.');
    assert.equal(image.width, 1024, 'Each quadrant retains twice the overview detail resolution.');
    assert.ok(image.height <= 1024);
    assertColor(await centerColor(decode(result.dataUrls[index])), colors[index - 1]);
    const originalCrop = await sharp(source).extract(image.rect).resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer();
    assert.equal(sha256(originalCrop), image.sha256, 'Every encoded detail matches the exact original-coordinate crop.');
  }
});

test('preparation rejects a changed source, a foreign full frame and unreadable or undersized candidate pixels', async () => {
  const source = await quadrantSource(), result = await prepare(source);
  const foreign = await sharp({ create: { width: 129, height: 97, channels: 3, background: '#006655' } }).png().toBuffer();
  const foreignCandidate = await prepareDirectorReference(async () => ({ buffer: foreign }), 'owner', { id: 'candidate', sourceId: 'owned-opening' });
  await assert.rejects(prepareDirectorOpeningDetailImages(foreign, result.options), isInvalid);
  await assert.rejects(prepareDirectorOpeningDetailImages(source, { ...result.options, sourceHash: 'a'.repeat(64) }), isInvalid);
  await assert.rejects(prepareDirectorOpeningDetailImages(source, { ...result.options, fullDataUrl: foreignCandidate.dataUrl }), isInvalid);
  await assert.rejects(prepareDirectorOpeningDetailImages(Buffer.from('not image pixels'), { ...result.options, sourceHash: sha256(Buffer.from('not image pixels')) }), isInvalid);
  const narrow = await sharp({ create: { width: 1, height: 8, channels: 3, background: '#fff' } }).png().toBuffer();
  const narrowFull = await prepareDirectorReference(async () => ({ buffer: narrow }), 'owner', { id: 'candidate', sourceId: 'owned-opening' });
  await assert.rejects(prepareDirectorOpeningDetailImages(narrow, { ...result.options, sourceHash: sha256(narrow), fullDataUrl: narrowFull.dataUrl }), isInvalid);
});

test('receipts reject source, count, coordinate, orientation, label and encoded-hash tampering', async t => {
  const result = await prepare(await quadrantSource());
  const changes = [
    ['source identity', proof => { proof.sourceId = 'other-opening'; }],
    ['source hash', proof => { proof.sourceHash = 'a'.repeat(64); }],
    ['view count', proof => { proof.imageCount = 4; }],
    ['omitted quadrant', proof => { proof.images.pop(); }],
    ['overlapping quadrant', proof => { proof.images[2].rect.left--; }],
    ['missing edge pixels', proof => { proof.images[4].rect.width--; }],
    ['extra coordinate', proof => { proof.images[1].rect.rotation = 90; }],
    ['source orientation', proof => { proof.orientation = 6; }],
    ['unbounded view dimensions', proof => { proof.images[1].width = 1025; }],
    ['bounded but incorrect view dimensions', proof => { proof.images[1].width--; }],
    ['image identity', proof => { proof.images[1].label = 'different frame'; }],
    ['crop kind', proof => { proof.images[1].kind = 'full'; }],
    ['encoded hash', proof => { proof.images[1].sha256 = 'b'.repeat(64); }],
  ];
  for (const [label, mutate] of changes) await t.test(label, () => {
    const proof = structuredClone(result.proof); mutate(proof);
    assert.throws(() => validateDirectorOpeningDetailProof(proof, result.options, result.dataUrls), isInvalid);
  });
  const swapped = [...result.dataUrls]; [swapped[1], swapped[2]] = [swapped[2], swapped[1]];
  assert.throws(() => validateDirectorOpeningDetailProof(result.proof, result.options, swapped), isInvalid);
  assert.throws(() => validateDirectorOpeningDetailProof(result.proof, result.options, result.dataUrls.slice(0, 4)), isInvalid);
  const corrupt = [...result.dataUrls]; corrupt[1] = 'data:image/jpeg;base64,AA==';
  assert.throws(() => validateDirectorOpeningDetailProof(result.proof, result.options, corrupt), isInvalid);
  const oversized = [...result.dataUrls]; oversized[1] = 'data:image/jpeg;base64,' + 'A'.repeat(3 * 1024 * 1024);
  assert.throws(() => validateDirectorOpeningDetailProof(result.proof, result.options, oversized), isInvalid);
});

test('prospective budgeting reserves exactly five images without pretending its placeholders prove candidate pixels', () => {
  const reservation = directorOpeningDetailReservation();
  assert.equal(DIRECTOR_OPENING_DETAIL_IMAGE_TOKENS, 5 * 1024);
  assert.equal(reservation.proof.imageCount, DIRECTOR_OPENING_DETAIL_IMAGE_COUNT);
  assert.equal(reservation.dataUrls.length, DIRECTOR_OPENING_DETAIL_IMAGE_COUNT);
  assert.throws(() => validateDirectorOpeningDetailProof(reservation.proof, reservation.proof, reservation.dataUrls), isInvalid);
});
