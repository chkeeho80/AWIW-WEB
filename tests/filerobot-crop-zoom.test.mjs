import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { awiwCropZoomBoundBox, buildFilerobotCropZoom, FILEROBOT_CROP_ZOOM_BASE_SHA256, FILEROBOT_CROP_ZOOM_OUTPUT_SHA256, FILEROBOT_CROP_ZOOM_FILENAME, FILEROBOT_CROP_ZOOM_PATCHES } from '../scripts/patch-filerobot-crop-zoom.mjs';

const directory = new URL('../public/vendor/filerobot/', import.meta.url);
const original = await readFile(new URL('filerobot-4.9.1.min.js', directory));
const originalText = original.toString('utf8');
const generated = buildFilerobotCropZoom(original);
const hash = value => createHash('sha256').update(value).digest('hex');
const zoom = (box, factor, x, y) => ({ ...box, x: box.x * factor + x, y: box.y * factor + y, width: box.width * factor, height: box.height * factor });
const round = value => Math.round(value * 1000000) / 1000000;
const comparable = box => Object.fromEntries(Object.entries(box).map(([key, value]) => [key, typeof value === 'number' ? round(value) : value]));

// Execute the exact original FIE boundResizing function from its pinned bundle.
// Supply its tiny minifier helpers so geometry tests do not need a React DOM.
const begin = originalText.indexOf('function OF('), end = originalText.indexOf('function kF(', begin);
assert.ok(begin > 0 && end > begin);
const officialBounds = vm.runInNewContext('(' + originalText.slice(begin, end) + ')', {
  nk: value => Math.round(value * 100) / 100,
  SF: Object.keys,
  r: (object, key, value) => (object[key] = value, object),
  qy: value => value,
  fO: (value, minimum, maximum) => Math.min(maximum ?? Infinity, Math.max(minimum ?? -Infinity, value)),
});

test('the crop zoom bundle is reproducible from one verified official baseline with exactly one match per patch', async () => {
  assert.equal(hash(original), FILEROBOT_CROP_ZOOM_BASE_SHA256);
  assert.equal(generated.outputSha256, FILEROBOT_CROP_ZOOM_OUTPUT_SHA256);
  assert.equal(hash(await readFile(new URL(FILEROBOT_CROP_ZOOM_FILENAME, directory))), FILEROBOT_CROP_ZOOM_OUTPUT_SHA256);
  assert.ok(Object.values(generated.counts).every(count => count === 1));
  assert.match(generated.source, /Released under the MIT license/);
  assert.match(generated.source, /awiwCropZoom===!0/);
  assert.throws(() => buildFilerobotCropZoom(Buffer.concat([original, Buffer.from(' ')])), /baseline hash differs/);
  new vm.Script(generated.source);
});

test('the patch keeps native zoom disabled in Crop by default and enables it only with the explicit boolean option', () => {
  const stage = FILEROBOT_CROP_ZOOM_PATCHES.find(row => row.id === 'stage-zoom-and-input-gate');
  const enabled = new Function('toolId', 'config', `var v={config},y,Dx={},kC={CROP:'Crop'},d=toolId,b,w;${stage.after};return w;`);
  assert.equal(enabled('Crop', {}), false); assert.equal(enabled('Crop', { awiwCropZoom: false }), false);
  assert.equal(enabled('Crop', { awiwCropZoom: 'true' }), false); assert.equal(enabled('Crop', { awiwCropZoom: true }), true);
  assert.equal(enabled('Crop', { awiwCropZoom: true, disableZooming: true }), false);
  assert.equal(enabled('Brightness', {}), true);
});

test('with the option disabled the crop bounding callback delegates unchanged without reading Stage zoom', () => {
  const patch = FILEROBOT_CROP_ZOOM_PATCHES.find(row => row.id === 'crop-absolute-bounds-mapping');
  let stageRead = false, received;
  const fn = new Function('awiwCropZoom', 'b', 'C', 'P', '_', 'e', 'S', 'OF', 'awiwCropZoomBoundBox', 'return (' + patch.after.slice('boundBoxFunc:'.length) + ');')(
    false, { current: { getStage() { stageRead = true; throw Error('Stage must not be read'); } } }, { current: {} }, false, false, () => 2, {},
    (oldBox, newBox) => (received = { oldBox, newBox }, newBox), awiwCropZoomBoundBox,
  );
  const a = { x: 1, y: 2, width: 20, height: 10 }, b = { x: 3, y: 4, width: 40, height: 20 };
  assert.equal(fn(a, b), b); assert.equal(stageRead, false); assert.equal(received.oldBox, a); assert.equal(received.newBox, b);
});

test('the opt-in crop callback reads Stage zoom/pan and maps absolute rectangles through the original bounds', () => {
  const patch = FILEROBOT_CROP_ZOOM_PATCHES.find(row => row.id === 'crop-absolute-bounds-mapping');
  const viewport = { factor: 2.5, x: -123, y: 64 }, old = { x: 20, y: 30, width: 120, height: 80, rotation: 0 }, next = { x: 10, y: 20, width: 150, height: 100, rotation: 0 };
  let received;
  const fn = new Function('awiwCropZoom', 'b', 'C', 'P', '_', 'e', 'S', 'OF', 'awiwCropZoomBoundBox', 'return (' + patch.after.slice('boundBoxFunc:'.length) + ');')(
    true, { current: { getStage: () => ({ getAttr: name => name === 'zoomFactor' ? viewport.factor : null, x: () => viewport.x, y: () => viewport.y }) } }, { current: {} }, false, false, () => 2, {},
    (oldBox, newBox) => (received = { oldBox, newBox }, newBox), awiwCropZoomBoundBox,
  );
  assert.deepEqual(comparable(fn(zoom(old, 2.5, -123, 64), zoom(next, 2.5, -123, 64))), comparable(zoom(next, 2.5, -123, 64)));
  assert.deepEqual(comparable(received.oldBox), old); assert.deepEqual(comparable(received.newBox), next);
});

for (const entry of [
  { name: 'source boundaries', restrictions: {}, ratio: false },
  { name: 'fixed Portrait aspect ratio', restrictions: {}, ratio: 9 / 16 },
  { name: 'native min/max restrictions', restrictions: { minWidth: 30, minHeight: 20, maxWidth: 110, maxHeight: 70 }, ratio: false },
  { name: 'native locked position', restrictions: { lockCropAreaAt: 'center-center' }, ratio: 1 },
]) test(`crop zoom preserves ${entry.name} under responsive canvas scale, zoom and pan`, () => {
  const allowed = { abstractX: 20, abstractY: 40, width: 600, height: 400, scaledBy: 0.5 };
  const oldBox = { x: 60, y: 70, width: 160, height: 100, rotation: 0 }, newBox = { x: -20, y: -10, width: 500, height: 400, rotation: 0 };
  const delegate = (old, next) => officialBounds(old, next, allowed, entry.ratio, entry.restrictions);
  const expected = delegate(oldBox, newBox);
  for (const viewport of [{ factor: 1, x: 0, y: 0 }, { factor: 3, x: -180, y: 45 }, { factor: 0.4, x: 100, y: 150 }]) {
    const actual = awiwCropZoomBoundBox(zoom(oldBox, viewport.factor, viewport.x, viewport.y), zoom(newBox, viewport.factor, viewport.x, viewport.y), viewport, delegate);
    assert.deepEqual(comparable(actual), comparable(zoom(expected, viewport.factor, viewport.x, viewport.y)));
  }
});

test('pure view zoom and pan do not alter the crop instruction objects passed to the bounding delegate', () => {
  const old = Object.freeze({ x: 20, y: 30, width: 200, height: 120 }), next = Object.freeze({ x: 30, y: 40, width: 240, height: 150 });
  const before = JSON.stringify({ old, next });
  awiwCropZoomBoundBox(old, next, { factor: 4, x: -200, y: -300 }, (a, b) => ({ ...b }));
  assert.equal(JSON.stringify({ old, next }), before);
});
