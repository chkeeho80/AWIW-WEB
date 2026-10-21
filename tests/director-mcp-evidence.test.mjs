import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { createDirectorMcpEvidence } from '../backend/director-mcp-evidence.mjs';

const revision = 'a'.repeat(64), source = { kind: 'job', promptId: 'native-fixture', fileIndex: 0 };
const input = { environmentId: 'env', source, sourceRevision: revision };
async function fixture() {
  const calls = [], measurement = { width: 640, height: 384, duration: 1, fps: 7, hasAudio: true };
  const times = [0, .1, .2, .45, .8]; let changed = false;
  const media = {
    async probeCandidate(_env, request) { if (changed || request.sourceRevision && request.sourceRevision !== revision) throw Object.assign(new Error('changed'), { statusCode: 409 }); return { ...measurement, revision }; },
    async temporalIndex() { return { sourceRevision: revision, fullFrameCoverage: true, frames: times.map((time, index) => ({ index, time, pts: 7 + time })) }; },
    async frameSheet(_env, request) {
      calls.push(request);
      const cellWidth = request.cellWidth, cellHeight = 192, columns = request.columns, rows = Math.ceil(request.frameIndices.length / columns);
      const tiles = await Promise.all(request.frameIndices.map(async (index, i) => ({ left: i % columns * cellWidth, top: Math.floor(i / columns) * cellHeight,
        input: await sharp({ create: { width: cellWidth, height: cellHeight, channels: 3, background: ['#ff0000', '#00ff00', '#0000ff', '#ff00ff', '#ffff00'][index] } }).png().toBuffer() })));
      const data = await sharp({ create: { width: columns * cellWidth, height: rows * cellHeight, channels: 3, background: '#000000' } }).composite(tiles).png().toBuffer();
      return { data: data.toString('base64'), mimeType: 'image/png', sourceRevision: revision, width: columns * cellWidth, height: rows * cellHeight,
        cellWidth, cellHeight, columns, rows, frameIndices: request.frameIndices };
    },
    async frameCandidate(_env, request) {
      calls.push(request); const buffer = await sharp({ create: { width: 640, height: 384, channels: 3, background: '#eec080' } }).png().toBuffer();
      return { dataUrl: 'data:image/png;base64,' + buffer.toString('base64'), time: request.time };
    },
    async audioSegment(_env, request) {
      calls.push(request); const bytes = Buffer.alloc(64); bytes.write('RIFF'); bytes.write('WAVE', 8);
      return { ...request, sourceRevision: revision, mimeType: 'audio/wav', data: bytes.toString('base64') };
    },
  };
  return { media, calls, measurement, times, change: () => { changed = true; }, service: createDirectorMcpEvidence({ media }) };
}

test('temporal evidence preserves every decoded frame and actual PTS, not fps times duration estimates', async () => {
  const f = await fixture(), manifest = await f.service.prepare({ ...input, kind: 'temporal', range: { start: .15, end: .9 } });
  assert.equal(manifest.fullFrameCoverage, true);
  assert.deepEqual(manifest.parts[0].frameIndices, [1, 2, 3, 4], 'The frame already displayed at trim-in remains included.');
  assert.deepEqual(manifest.parts[0].times, [.1, .2, .45, .8]);
  assert.ok(!JSON.stringify(manifest).includes('base64'));
  const result = await f.service.read(manifest, 0), content = result.content[0];
  assert.equal(content.type, 'image'); assert.equal(content.mimeType, 'image/jpeg');
  const bytes = Buffer.from(content.data, 'base64');
  assert.equal(result.part.mediaDigest, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(result.part.height, 216); assert.equal(result.part.width, 1280);
  assert.deepEqual(f.calls[0].frameIndices, [1, 2, 3, 4]);
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  const center = (160 + 100 * info.width) * info.channels;
  assert.ok(data[center + 1] > 220 && data[center] < 30, 'The first tile is the exact frame at native index 1.');
});

test('evidence issuance refuses altered manifests, changed sources, missing native identities and ambiguous timestamps', async () => {
  const f = await fixture(), manifest = await f.service.prepare({ ...input, kind: 'temporal' });
  await assert.rejects(f.service.read({ ...manifest, source: { kind: 'job', promptId: 'other', fileIndex: 0 } }, 0), { statusCode: 409 });
  await assert.rejects(f.service.read(manifest, 1), { statusCode: 409 });
  f.change(); await assert.rejects(f.service.read(manifest, 0), { statusCode: 409 });
  const missing = await fixture(); missing.media.temporalIndex = async () => ({ sourceRevision: revision, fullFrameCoverage: true, frames: [{ index: 1, time: 0, pts: 0 }] });
  await assert.rejects(missing.service.prepare({ ...input, kind: 'temporal' }), { statusCode: 422 });
  const duplicate = await fixture(); duplicate.media.temporalIndex = async () => ({ sourceRevision: revision, fullFrameCoverage: true,
    frames: [{ index: 0, time: 0, pts: 0 }, { index: 1, time: 0, pts: 0 }] });
  await assert.rejects(duplicate.service.prepare({ ...input, kind: 'temporal' }), { statusCode: 422 });
});

test('sampled pixels and decoded sound remain distinct evidence modalities and capabilities never infer perception', async () => {
  const f = await fixture();
  const sampled = await f.service.prepare({ ...input, kind: 'frames' });
  assert.equal(sampled.fullFrameCoverage, false); assert.ok(sampled.limitations[0].includes('cannot establish'));
  const pixels = await f.service.read(sampled, 0); assert.equal(pixels.content[0].type, 'image');
  const audio = await f.service.prepare({ ...input, kind: 'audio' });
  assert.equal(audio.parts.length, 1); assert.equal(audio.parts[0].modality, 'audio');
  const sound = await f.service.read(audio, 0); assert.equal(sound.content[0].type, 'audio');
  assert.equal(sound.content[0].mimeType, 'audio/wav');
  assert.equal(f.service.capabilities({ provider: 'claude' }).temporal, 'verified');
  assert.equal(f.service.capabilities({ provider: 'chatgpt' }).audio, 'unverified');
  assert.equal(f.service.capabilities().pixels, 'unverified');
  f.measurement.hasAudio = false; await assert.rejects(f.service.prepare({ ...input, kind: 'audio' }), { statusCode: 422 });
});
