import { directorTypedPairFixture, directorTypedBlindFrameFixture, directorFrozenTypedFrameFixture, directorSourceExecutionFixture } from './helpers/director-typed-take-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import {
  inspectDirectorBlindFrames, preflightDirectorBlindFrames, directorBlindFrameReservation,
  observeDirectorTakeFramePairs, directorTakeFramePairObservationSchema,
  inspectDirectorTakeBoundary,
} from '../backend/director-take-boundary-inspector.mjs';

// Synthetic observations exercise transport and authority, not native accuracy.
const model = { id: 'vision', context: 8192 };
const regions = ['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'];
const frame = (facts, count = 1) => ({ subjectCount: count, framing: count ? 'full-body' : 'no-subject',
  bodyRegions: Object.fromEntries(regions.map(name => [name, count ? name === 'hands' ? 'occluded' : 'visible' : 'no-subject'])), facts });
const pair = () => directorTypedPairFixture({ first: frame('The visible person has both forearms behind the torso; hands are concealed.'),
  last: frame('The visible person has both arms beside the torso; the hands are concealed.'), framingChange: 'uncertain', evidence: 'The hands are concealed separately in both actual frames.' });
const hash = buffer => createHash('sha256').update(buffer).digest('hex');
const image = background => sharp({ create: { width: 1344, height: 768, channels: 3, background } }).png().toBuffer();

test('two complete frames get separate image budgets and preserve original pixel hashes without any expected state', async () => {
  const buffers = await Promise.all([image('#ff3300'), image('#0033ff')]), calls = [];
  const result = await inspectDirectorBlindFrames({ model, frames: buffers.map((buffer, index) => ({ buffer, time: index * 2, label: `C${index + 1}` })),
    runtime: { generate: async request => { calls.push(request); return pair(); } } });
  assert.equal(calls.length, 1); assert.equal(calls[0].schema, directorTakeFramePairObservationSchema);
  const content = calls[0].messages[1].content, data = JSON.parse(content[0].text);
  assert.deepEqual(data, { scope: 'blind-direct-images', frames: [{ label: 'C1', time: 0 }, { label: 'C2', time: 2 }] });
  assert.equal(content.filter(part => part.type === 'image_url').length, 2);
  for (const [index, part] of content.slice(1).entries()) {
    const decoded = Buffer.from(part.image_url.url.split(',')[1], 'base64'), metadata = await sharp(decoded).metadata();
    assert.equal(metadata.width, 1024); assert.equal(metadata.height, 585);
    const { data: pixels } = await sharp(decoded).raw().toBuffer({ resolveWithObject: true });
    assert.ok(pixels[index ? 2 : 0] > 200, 'separate first/last input colors retain their listed order');
  }
  assert.deepEqual(result.sourceHashes, buffers.map((buffer, index) => ({ label: `C${index + 1}`, sha256: hash(buffer) })));
  assert.equal(result.frames[0].bodyRegions.hands, 'occluded'); assert.equal(result.frames[1].bodyRegions.hands, 'occluded');
  assert.match(calls[0].messages[0].content, /Do not copy a later hand position/);
  assert.match(calls[0].messages[0].content, /front\/side\/back view or subject scale change alone does not establish actor turning or walking/);
  assert.match(calls[0].messages[0].content, /when the pixels cannot distinguish them, state that uncertainty/);
  assert.equal(JSON.stringify(result).includes('base64'), false);
});

test('one opening image uses the same blind observer without inventing a second frame or camera change', async () => {
  const buffer = await image('#777777'), expected = frame('The visible person has arms behind the torso and no visible hand.'), calls = [];
  const result = await inspectDirectorBlindFrames({ model, frames: [{ buffer, label: 'CANDIDATE', time: 0 }],
    runtime: { generate: async request => { calls.push(request); return directorTypedBlindFrameFixture(expected); } } });
  assert.equal(calls[0].schema.properties.first, undefined); assert.equal(calls[0].maxTokens, 700);
  assert.equal(calls[0].messages[1].content.filter(part => part.type === 'image_url').length, 1);
  assert.deepEqual(result.frames, [{ label: 'CANDIDATE', time: 0, ...directorFrozenTypedFrameFixture(expected) }]);
  assert.equal(result.change, undefined); assert.equal(result.sourceHashes[0].sha256, hash(buffer));
  assert.match(calls[0].messages[0].content, /ONE supplied image/);
  assert.deepEqual(directorBlindFrameReservation({ count: 1 }).map(row => row.label), ['CANDIDATE']);
});

test('three chronological pairs freeze every frame, including a valid empty room between occupied views', async () => {
  const buffer = await image('#aaaaaa'), calls = [];
  const result = await observeDirectorTakeFramePairs({ model, images: [0, 2, 4, 6, 8, 10].map(time => ({ buffer, time })),
    runtime: { generate: async request => {
      calls.push(request); const data = JSON.parse(request.messages[1].content[0].text);
      return data.frames[0].label === 'C3' ? directorTypedPairFixture({ first: frame('The room has no visible living subject.', 0), last: frame('The room remains empty in this crop.', 0), framingChange: 'different-view', evidence: 'The room alone is visible in these two frames.' }) : pair();
    } } });
  assert.equal(calls.length, 3); assert.deepEqual(result.frames.map(row => row.label), ['C1', 'C2', 'C3', 'C4', 'C5', 'C6']);
  assert.deepEqual(result.frames.map(row => row.time), [0, 2, 4, 6, 8, 10]);
  assert.deepEqual(result.frames.map(row => row.subjectCount), [1, 1, 0, 0, 1, 1]);
  assert.deepEqual(result.pairs.map(row => row.labels), [['C1', 'C2'], ['C3', 'C4'], ['C5', 'C6']]);
  assert.equal(result.attempts.length, 3); assert.equal(result.sourceHashes.length, 6);
});

test('malformed pair metadata gets one same-pixel retry and valid uncertainty is retained without optimistic retry', async () => {
  const buffer = await image('#aaaaaa'), calls = [], original = pair(); original.framingChange = 'uncertain';
  const result = await inspectDirectorBlindFrames({ model, frames: [{ buffer, label: 'C1', time: 0 }, { buffer, label: 'C2', time: 2 }],
    runtime: { generate: async request => { calls.push(request); return calls.length === 1 ? { ...original, first: { ...original.first, facts: '' } } : original; } } });
  assert.equal(calls.length, 2); assert.deepEqual(calls[0].messages[1].content.slice(1), calls[1].messages[1].content.slice(1));
  assert.match(JSON.parse(calls[1].messages[1].content[0].text).correction, /facts/);
  assert.equal(result.change.framingChange, 'uncertain'); assert.equal(result.attempts[0].raw.first.facts, '');
  assert.equal(result.attempts[1].error, undefined);
});

test('transport failure, cancellation and unreadable input never become a visual observation or optimistic retry', async () => {
  const buffer = await image('#aaaaaa'), frames = [{ buffer, label: 'CANDIDATE', time: 0 }];
  let calls = 0; const runtime = { generate: async () => { calls++; throw Object.assign(new Error('Transport unavailable'), { code: 'ECONNRESET' }); } };
  await assert.rejects(inspectDirectorBlindFrames({ runtime, model, frames }), { code: 'ECONNRESET' }); assert.equal(calls, 1);
  const abort = new AbortController(); abort.abort();
  await assert.rejects(inspectDirectorBlindFrames({ runtime, model, frames, signal: abort.signal }), { name: 'AbortError' }); assert.equal(calls, 1);
  await assert.rejects(inspectDirectorBlindFrames({ runtime, model, frames: [{ ...frames[0], label: 'EXPECTED hands at sides' }] }), { code: 'director_take_boundary_source_invalid' });
  await assert.rejects(observeDirectorTakeFramePairs({ runtime, model, images: Array(6).fill({ buffer, time: 0 }) }), { code: 'director_take_boundary_source_invalid' });
  assert.equal(calls, 1);
});

test('complete one/two-image schemas fit 8K and 16K; a too-small analyst rejects before any model call', async () => {
  for (const context of [8192, 16384]) for (const count of [1, 2]) assert.doesNotThrow(() => preflightDirectorBlindFrames({ id: 'vision', context }, { count }));
  const buffer = await image('#aaaaaa'); let calls = 0;
  await assert.rejects(inspectDirectorBlindFrames({ runtime: { generate: async () => { calls++; return pair(); } }, model: { id: 'small', context: 2500 },
    frames: [{ buffer, label: 'C1', time: 0 }, { buffer, label: 'C2', time: 2 }] }), { code: 'director_take_inspection_context_too_large' });
  assert.equal(calls, 0);
});

test('boundary reuse validates exact endpoint pixels and cannot bind frozen evidence to a replacement image', async () => {
  const buffer = await image('#aaaaaa'), replacement = await image('#000000');
  const frozen = await observeDirectorTakeFramePairs({ model, images: [0, 2, 4, 6, 8, 10].map(time => ({ buffer, time })), runtime: { generate: async () => pair() } });
  let calls = 0;
  await assert.rejects(inspectDirectorTakeBoundary({ runtime: { generate: async () => { calls++; } }, model: { ...model, context: 16384 },
    project: { story: {} }, shot: { id: 'shot', camera: {}, characterIds: [] }, frameObservations: frozen,
    firstImage: { buffer: replacement, time: 0 }, lastImage: { buffer, time: 10 } }), { code: 'director_take_boundary_source_invalid', statusCode: 409 });
  assert.equal(calls, 0);
});
