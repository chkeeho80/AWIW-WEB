import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { imagePostprocessingCropSnapshot, rebaseImagePostprocessingCrop, imagePostprocessingViewState, createImagePostprocessingViewport, imagePostprocessingDraftGeometry } from '../src/image-postprocessing-viewport.js';

const shown = (width = 456.354, height = 256.846) => ({ width, height, scaledBy: 1, x: 20, y: 30 });
const crop = { x: 0, y: 0, width: 456.354, height: 256.846, ratio: 16 / 9, ratioTitleKey: 'landscape' };
const sourceUrl = '/api/image-postprocessing/sources/original/file';
const live = extra => ({
  originalImage: { src: 'http://localhost:4173' + sourceUrl, width: 1162, height: 654 },
  shownImageDimensions: shown(), designLayer: {}, canvasWidth: 800, canvasHeight: 600,
  adjustments: { rotation: 0, isFlippedX: false, crop: { ...crop } }, resize: {}, zoom: { factor: 1, x: 0, y: 0 },
  toolId: 'Brightness', feedback: {}, isLoadingGlobally: false, haveNotSavedChanges: false, pastDesignStates: [], ...extra,
});
const copy = value => JSON.parse(JSON.stringify(value));
function merge(a, b) {
  const result = { ...a };
  for (const [key, value] of Object.entries(b || {})) result[key] = value && typeof value === 'object' && !Array.isArray(value) ? merge(result[key] || {}, value) : value;
  return result;
}
function fixture(state = live()) {
  let current = state, frames = new Map(), frameId = 0;
  const mutations = [], views = [], readies = [], errors = [];
  const host = { ownerDocument: { URL: 'http://localhost:4173', defaultView: {
    requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; }, cancelAnimationFrame(id) { frames.delete(id); },
  } }, getBoundingClientRect: () => ({ width: 1000, height: 700 }) };
  const editor = { updateState(callback) { const update = callback(current); if (update) { mutations.push(copy(update)); current = merge(current, update); } } };
  const viewport = createImagePostprocessingViewport({ getEditor: () => editor, getHost: () => host, onViewChange: value => views.push(value), onReady: value => readies.push(value), onError: value => errors.push(value), timeoutMs: 0 });
  async function flush() { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); await Promise.resolve(); }
  return { viewport, mutations, views, readies, errors, flush, get state() { return current; }, set state(value) { current = value; } };
}
const sourceCrop = (cut, preview, source) => ({ x: cut.x / preview.width * source.width, y: cut.y / preview.height * source.height, width: cut.width / preview.width * source.width, height: cut.height / preview.height * source.height });

test('shared work serialization uses one original pixel frame across browser preview sizes without becoming a different edit', () => {
  const original={width:789,height:444};
  const sourceCut={x:76.86997,y:43.25761,width:712.13004,height:400.74237};
  const design={imgSrc:sourceUrl,adjustments:{rotation:90,isFlippedX:true,crop:{...sourceCut,ratio:null,ratioTitleKey:null}},finetunes:['Brighten','Contrast'],finetunesProps:{brightness:-.04,contrast:5},annotations:{},resize:{width:400,height:225}};
  const serialized=[];
  for(const preview of [{width:759.6425253378379,height:427.47944391634985},{width:404.3722550675676,height:227.55548954372625},{width:667.2462908220722,height:375.4846047211661}]){
    const state=copy(design);state.shownImageDimensions={...preview,scaledBy:1.7};
    for(const key of ['x','y','width','height']){const axis=key==='x'||key==='width'?'width':'height';state.adjustments.crop[key]=Number((sourceCut[key]/original[axis]*preview[axis]).toFixed(5));}
    const before=copy(state),canonical=imagePostprocessingDraftGeometry(state,original);
    assert.deepEqual(state,before,'serializing a work must not mutate the live export');
    assert.deepEqual(imagePostprocessingDraftGeometry(canonical,original),canonical,'serialization must be idempotent');
    assert.deepEqual(canonical.shownImageDimensions,{...original,scaledBy:1});
    assert.deepEqual(canonical.resize,design.resize);assert.deepEqual(canonical.finetunesProps,design.finetunesProps);
    serialized.push(canonical);
  }
  assert.deepEqual(serialized[0],serialized[1]);assert.deepEqual(serialized[0],serialized[2]);
  const restored=rebaseImagePostprocessingCrop(imagePostprocessingCropSnapshot(serialized[0]),shown(1200,700),serialized[0].adjustments.crop);
  const pixels=sourceCrop(restored,shown(1200,700),original);
  for(const key of ['x','y','width','height'])assert.ok(Math.abs(pixels[key]-sourceCut[key])<.0005);
});

test('work geometry preserves absent crops and legacy annotation frames without inventing a crop', () => {
  const original={width:640,height:480},state={shownImageDimensions:shown(320,240),adjustments:{crop:{x:0,y:0,width:null,height:null,ratio:null}},annotations:{}};
  assert.deepEqual(imagePostprocessingDraftGeometry(state,original).adjustments,state.adjustments);
  const legacy={...state,annotations:{text:{x:10,y:20,text:'Keep me'}}};
  assert.equal(imagePostprocessingDraftGeometry(legacy,original),legacy);
  assert.equal(imagePostprocessingDraftGeometry(null,original),null);
  assert.equal(imagePostprocessingDraftGeometry(state,null),state);
  const tiny=copy(state);tiny.adjustments.crop={x:0,y:0,width:.000001,height:.000001};
  assert.equal(imagePostprocessingDraftGeometry(tiny,original),tiny);
});

test('a full-image crop saved in a small preview remains the full image in a larger browser', () => {
  const saved = { adjustments: { crop }, shownImageDimensions: shown() }, snapshot = imagePostprocessingCropSnapshot(saved), large = shown(900, 506.25);
  const rebased = rebaseImagePostprocessingCrop(snapshot, large, crop);
  assert.equal(rebased.width, 900); assert.equal(rebased.height, 506.25);
  assert.deepEqual(sourceCrop(rebased, large, { width: 1162, height: 654 }), { x: 0, y: 0, width: 1162, height: 654 });
  assert.equal(rebased.ratioTitleKey, 'landscape');
});

test('partial crop position, shape and source pixels survive viewport changes without touching output resize', () => {
  const old = shown(400, 300), cut = { ...crop, x: 40, y: 60, width: 200, height: 180, ratio: 'ellipse', noEffect: false }, next = shown(1000, 750);
  const rebased = rebaseImagePostprocessingCrop(imagePostprocessingCropSnapshot({ shownImageDimensions: old, adjustments: { crop: cut } }), next, cut);
  assert.deepEqual(sourceCrop(rebased, next, { width: 1600, height: 1200 }), sourceCrop(cut, old, { width: 1600, height: 1200 }));
  assert.equal(rebased.ratio, 'ellipse'); assert.equal(rebased.noEffect, false);
  assert.equal(imagePostprocessingCropSnapshot({ shownImageDimensions: old, adjustments: { crop: { x: 0, y: 0, width: null, height: null } } }), null);
  assert.equal(rebaseImagePostprocessingCrop(null, next), null);
});

test('restoration waits for measured live dimensions, then remaps only preview crop and fits without making an edit', async () => {
  const saved = { imgSrc: sourceUrl, shownImageDimensions: shown(), adjustments: { crop } };
  const f = fixture(live({ designLayer: undefined, shownImageDimensions: { width: 456.354, height: 256.846, scaledBy: 1 } }));
  let finished = false; const loading = f.viewport.start(saved).then(value => { finished = value; return value; });
  await f.flush(); assert.equal(finished, false); assert.equal(f.viewport.ready, false); assert.equal(f.mutations.length, 0);
  f.state = live({ shownImageDimensions: shown(900, 506.25), resize: { width: 1920, height: 1080 } });
  f.viewport.refresh(); await f.flush(); assert.equal(await loading, true);
  assert.equal(f.state.adjustments.crop.width, 900); assert.equal(f.state.adjustments.crop.height, 506.25);
  assert.deepEqual(f.state.resize, { width: 1920, height: 1080 });
  assert.equal(f.state.haveNotSavedChanges, false); assert.deepEqual(f.state.pastDesignStates, []);
  assert.equal(f.readies.length, 1);
  assert.ok(f.mutations.every(row => !Object.hasOwn(row, 'resize') && !Object.hasOwn(row, 'haveNotSavedChanges') && !Object.hasOwn(row, 'pastDesignStates')));
  f.viewport.dispose();
});

test('later viewport resizing and a newly authored partial crop preserve the latest crop across repeated size changes', async () => {
  const f = fixture(); const loading = f.viewport.start({ shownImageDimensions: shown(), adjustments: { crop } }); await f.flush(); await loading;
  const partial = { ...crop, x: 45.6354, y: 51.3692, width: 182.5416, height: 128.423 };
  f.state = { ...f.state, adjustments: { ...f.state.adjustments, crop: partial }, haveNotSavedChanges: true };
  f.viewport.observeDesignState(f.state);
  const expected = sourceCrop(partial, shown(), f.state.originalImage);
  for (const next of [shown(900, 506.25), shown(300, 168.75), shown(456.354, 256.846)]) {
    f.state = { ...f.state, shownImageDimensions: next }; f.viewport.refresh(); await f.flush();
    const actual = sourceCrop(f.state.adjustments.crop, next, f.state.originalImage);
    for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(actual[key] - expected[key]) < 0.000001, key);
  }
  assert.equal(f.state.haveNotSavedChanges, true);
  f.viewport.dispose();
});

test('fresh images acquire no synthetic crop and view fit or actual-size commands do not change output size or dirty state', async () => {
  const empty = { x: 0, y: 0, width: null, height: null, ratio: null };
  const f = fixture(live({ adjustments: { crop: empty }, shownImageDimensions: shown(581, 327) }));
  const loading = f.viewport.start(null, { sourceUrl }); await f.flush(); await loading;
  assert.deepEqual(f.state.adjustments.crop, empty);
  f.viewport.actualSize(); await Promise.resolve();
  assert.equal(f.state.zoom.factor, 2); assert.equal(f.views.at(-1).percent, 100);
  f.viewport.fit(); await Promise.resolve();
  const fittedWidth = f.state.originalImage.width * (581 / 1162) * f.state.zoom.factor;
  const fittedHeight = f.state.originalImage.height * (327 / 654) * f.state.zoom.factor;
  assert.ok(fittedWidth <= f.state.canvasWidth - 32 + 0.000001); assert.ok(fittedHeight <= f.state.canvasHeight - 32 + 0.000001);
  assert.ok(Math.abs(fittedWidth - (f.state.canvasWidth - 32)) < 0.000001 || Math.abs(fittedHeight - (f.state.canvasHeight - 32)) < 0.000001);
  assert.deepEqual(f.state.adjustments.crop, empty); assert.deepEqual(f.state.resize, {}); assert.equal(f.state.haveNotSavedChanges, false);
  f.viewport.dispose();
});

test('Crop Fit uses the whole unrotated source and Actual size uses source pixels while preserving a partial ROI and output resize', async () => {
  const partial = { ...crop, x: 80, y: 30, width: 150, height: 100 };
  const f = fixture(live({ shownImageDimensions: shown(900, 506.25), toolId: 'Crop', adjustments: { rotation: 90, isFlippedX: true, crop: partial }, resize: { width: 1920, height: 1080 }, zoom: { factor: 1.3, x: -20, y: -30 } }));
  const loading = f.viewport.start({ shownImageDimensions: shown(), adjustments: { crop: partial } }, { fit: false }); await f.flush(); await loading;
  assert.equal(f.views.at(-1).cropActive, true); assert.equal(f.views.at(-1).canZoom, true); assert.equal(f.views.at(-1).panEnabled, true);
  const roi = copy(f.state.adjustments.crop), base = Math.min(900 / 1162, 506.25 / 654);
  assert.equal(f.views.at(-1).percent, Math.round(base * 1.3 * 100));
  assert.equal(f.viewport.actualSize(), true); await Promise.resolve();
  assert.ok(Math.abs(f.state.zoom.factor * base - 1) < 0.000001); assert.equal(f.views.at(-1).percent, 100);
  assert.equal(f.viewport.fit(), true); await Promise.resolve();
  const width = 1162 * base * f.state.zoom.factor, height = 654 * base * f.state.zoom.factor;
  assert.ok(width <= 768 + 0.000001); assert.ok(height <= 568 + 0.000001);
  assert.ok(Math.abs(width - 768) < 0.000001 || Math.abs(height - 568) < 0.000001);
  assert.deepEqual(f.state.adjustments.crop, roi); assert.deepEqual(f.state.resize, { width: 1920, height: 1080 });
  assert.equal(f.state.adjustments.rotation, 90); assert.equal(f.state.adjustments.isFlippedX, true);
  assert.equal(f.state.haveNotSavedChanges, false); assert.deepEqual(f.state.pastDesignStates, []);
  f.viewport.dispose();
});

test('disposing an unfinished image resolves its readiness and a new source never receives stale crop coordinates', async () => {
  const f = fixture(live({ isLoadingGlobally: true }));
  const old = f.viewport.start({ imgSrc: sourceUrl, shownImageDimensions: shown(), adjustments: { crop } });
  f.viewport.dispose(); assert.equal(await old, false);
  const newSource = '/api/image-postprocessing/sources/new/file';
  const next = f.viewport.start(null, { sourceUrl: newSource });
  f.state = live({ shownImageDimensions: shown(700, 400), adjustments: { crop: { width: null, height: null, x: 0, y: 0 } } });
  await f.flush(); assert.equal(f.viewport.ready, false);
  f.state.originalImage.src = 'http://localhost:4173' + newSource;
  f.viewport.refresh(); await f.flush(); assert.equal(await next, true);
  assert.equal(f.state.adjustments.crop.width, null); assert.equal(f.readies.length, 1);
  f.viewport.dispose();
});

test('view metrics include Crop zoom but remain separate from image output resolution', () => {
  const state = live({ shownImageDimensions: shown(581, 327), zoom: { factor: 2 }, resize: {} });
  assert.deepEqual(imagePostprocessingViewState(state), { ready: true, cropActive: false, canZoom: true, panEnabled: true, factor: 2, percent: 100 });
  assert.equal(imagePostprocessingViewState({ ...state, resize: { width: 800, height: 450 }, zoom: { factor: 1 } }).percent, 100);
  assert.deepEqual(imagePostprocessingViewState({ ...state, toolId: 'Crop', resize: { width: 800, height: 450 } }), { ready: true, cropActive: true, canZoom: true, panEnabled: true, factor: 2, percent: 100 });
  assert.equal(imagePostprocessingViewState({ ...state, toolId: 'Crop', feedback: { duration: 0 } }).canZoom, false);
});

test('Crop zoom and pan preserve the examined center point, source ROI, history and output dimensions', async () => {
  const partial = { ...crop, x: 58.1, y: 32.7, width: 232.4, height: 163.5 };
  const f = fixture(live({ toolId: 'Crop', shownImageDimensions: shown(581, 327), adjustments: { crop: partial }, zoom: { factor: 2, x: -350, y: -250, extra: 'keep' }, resize: { width: 1920, height: 1080 } }));
  const loading = f.viewport.start(null, { sourceUrl, fit: false }); await f.flush(); await loading;
  const before = copy(f.state), center = { x: (400 - before.zoom.x) / before.zoom.factor, y: (300 - before.zoom.y) / before.zoom.factor };
  assert.equal(f.viewport.zoomBy(1.5), true); await Promise.resolve();
  assert.equal(f.state.zoom.factor, 3); assert.equal(f.views.at(-1).percent, 150);
  assert.equal((400 - f.state.zoom.x) / f.state.zoom.factor, center.x);
  assert.equal((300 - f.state.zoom.y) / f.state.zoom.factor, center.y);
  const zoomed = copy(f.state.zoom);
  assert.equal(f.viewport.panBy(25, -15), true); await Promise.resolve();
  assert.equal(f.state.zoom.x, zoomed.x + 25); assert.equal(f.state.zoom.y, zoomed.y - 15);
  assert.equal(f.state.zoom.factor, 3); assert.equal(f.state.zoom.extra, 'keep');
  assert.deepEqual(f.state.adjustments, before.adjustments); assert.deepEqual(f.state.resize, before.resize);
  assert.deepEqual(f.state.pastDesignStates, before.pastDesignStates); assert.equal(f.state.haveNotSavedChanges, before.haveNotSavedChanges);
  assert.ok(f.mutations.every(row => Object.keys(row).every(key => key === 'zoom')));
  f.viewport.dispose();
});

test('wheel zoom preserves a canvas-local pointer anchor across factor 1 and repeated zooming out in Crop', async () => {
  const partial = { ...crop, x: 58.1, y: 32.7, width: 232.4, height: 163.5 };
  const f = fixture(live({ toolId: 'Crop', canvasScale: 1.5, shownImageDimensions: shown(581, 327), adjustments: { crop: partial }, zoom: { factor: 1.2, x: -60, y: -40 }, resize: { width: 1920, height: 1080 } }));
  const loading = f.viewport.start(null, { sourceUrl, fit: false }); await f.flush(); await loading;
  const before = copy(f.state), anchor = { x: 230, y: 160 }, base = 0.5 * 1.5;
  const sourcePoint = { x: (anchor.x - before.zoom.x) / (base * before.zoom.factor), y: (anchor.y - before.zoom.y) / (base * before.zoom.factor) };
  for (const multiplier of [0.5, 0.8, 0.8, 0.8, 1.5]) {
    assert.equal(f.viewport.zoomBy(multiplier, anchor), true); await Promise.resolve();
    assert.ok(Math.abs((anchor.x - f.state.zoom.x) / (base * f.state.zoom.factor) - sourcePoint.x) < 0.000001);
    assert.ok(Math.abs((anchor.y - f.state.zoom.y) / (base * f.state.zoom.factor) - sourcePoint.y) < 0.000001);
    assert.equal(f.views.at(-1).percent, Math.round(base * f.state.zoom.factor * 100));
  }
  assert.deepEqual(f.state.adjustments, before.adjustments); assert.deepEqual(f.state.resize, before.resize);
  assert.deepEqual(f.state.pastDesignStates, before.pastDesignStates); assert.equal(f.state.haveNotSavedChanges, false);
  assert.ok(f.mutations.every(row => Object.keys(row).every(key => key === 'zoom')));
  f.viewport.dispose();
});

test('invalid zoom anchors use the viewport center and zero is a valid canvas-local coordinate', async () => {
  const f = fixture(live({ toolId: 'Crop', shownImageDimensions: shown(581, 327), zoom: { factor: 2, x: -350, y: -250 } }));
  const loading = f.viewport.start(null, { sourceUrl, fit: false }); await f.flush(); await loading;
  const before = copy(f.state);
  f.viewport.zoomBy(1.25); await Promise.resolve(); const centered = copy(f.state.zoom);
  for (const anchor of [null, {}, { x: 230 }, { x: 230, y: NaN }, { x: Infinity, y: 160 }, { x: '230', y: 160 }]) {
    f.state = copy(before); f.viewport.zoomBy(1.25, anchor); await Promise.resolve();
    assert.deepEqual(f.state.zoom, centered);
  }
  f.state = copy(before); f.viewport.zoomBy(1.25, { x: 0, y: 0 }); await Promise.resolve();
  assert.equal(f.state.zoom.x, before.zoom.x * 1.25); assert.equal(f.state.zoom.y, before.zoom.y * 1.25);
  assert.deepEqual(f.state.adjustments, before.adjustments); assert.deepEqual(f.state.resize, before.resize);
  f.viewport.dispose();
});

test('pan uses CSS pixels at responsive scales and exposes every corner without losing the image', async () => {
  const f = fixture(live({ toolId: 'Crop', canvasScale: 2, shownImageDimensions: shown(581, 327), adjustments: { crop: { ...crop, width: 100, height: 100 } }, zoom: { factor: 2, x: -400, y: -300 } }));
  const loading = f.viewport.start(null, { sourceUrl, fit: false }); await f.flush(); await loading;
  assert.equal(f.viewport.panBy(30, -20), true); await Promise.resolve();
  assert.equal(f.state.zoom.x, -370); assert.equal(f.state.zoom.y, -320);
  // Stage scale = canvasScale * zoom.factor; the source dimensions at scale 1
  // are 1162 x 654 CSS px, centered in the 800 x 600 CSS-pixel stage.
  const width = 1162 * 2, height = 654 * 2, left = (800 - 1162) / 2 * 2, top = (600 - 654) / 2 * 2;
  f.viewport.panBy(1e9, 1e9); await Promise.resolve();
  assert.equal(left + f.state.zoom.x, 800 - 32); assert.equal(top + f.state.zoom.y, 600 - 32);
  assert.ok(left + width + f.state.zoom.x > 800); assert.ok(top + height + f.state.zoom.y > 600);
  f.viewport.panBy(-1e9, -1e9); await Promise.resolve();
  assert.equal(left + width + f.state.zoom.x, 32); assert.equal(top + height + f.state.zoom.y, 32);
  assert.ok(left + f.state.zoom.x < 0); assert.ok(top + f.state.zoom.y < 0);
  assert.equal(f.state.adjustments.crop.width, 100); assert.equal(f.state.haveNotSavedChanges, false);
  f.viewport.dispose();
});

test('zoom bounds and inactive viewport guards apply without altering the crop or authoring state', async () => {
  const f = fixture(live({ toolId: 'Crop', shownImageDimensions: shown(581, 327) }));
  assert.equal(f.viewport.zoomBy(1.5), false); assert.equal(f.viewport.panBy(10, 20), false);
  const loading = f.viewport.start(null, { sourceUrl, fit: false }); await f.flush(); await loading;
  const before = copy(f.state.adjustments.crop);
  assert.equal(f.viewport.zoomBy(0), false); assert.equal(f.viewport.zoomBy(NaN), false); assert.equal(f.viewport.panBy(Infinity, 20), false);
  f.viewport.zoomBy(1e5); await Promise.resolve(); assert.equal(f.state.zoom.factor, 60);
  f.viewport.zoomBy(1e-7); await Promise.resolve(); assert.equal(f.state.zoom.factor, 0.03);
  const tinyWidth = 581 * 0.03, tinyHeight = 327 * 0.03;
  f.viewport.panBy(1e5, 1e5); await Promise.resolve();
  const left = (800 - 581) / 2 * 0.03 + f.state.zoom.x, top = (600 - 327) / 2 * 0.03 + f.state.zoom.y;
  assert.ok(left >= 0 && left + tinyWidth <= 800 + 0.000001); assert.ok(top >= 0 && top + tinyHeight <= 600 + 0.000001);
  assert.deepEqual(f.state.adjustments.crop, before); assert.equal(f.state.haveNotSavedChanges, false);
  f.viewport.dispose(); assert.equal(f.viewport.zoomBy(1.5), false); assert.equal(f.viewport.panBy(10, 20), false);
});

test('zoom and pan refreshes do not rebase a Crop ROI, while a new preview size preserves its source pixels', async () => {
  const partial = { ...crop, x: 45.6354, y: 51.3692, width: 182.5416, height: 128.423 };
  const f = fixture(live({ toolId: 'Crop', adjustments: { crop: partial } }));
  const loading = f.viewport.start(null, { sourceUrl, fit: false }); await f.flush(); await loading;
  const expected = sourceCrop(partial, shown(), f.state.originalImage);
  f.viewport.zoomBy(2); f.viewport.panBy(-40, 30); f.viewport.refresh(); await f.flush();
  assert.deepEqual(f.state.adjustments.crop, partial);
  f.state = { ...f.state, shownImageDimensions: shown(900, 506.25), canvasScale: 1.5 };
  f.viewport.refresh(); await f.flush();
  const actual = sourceCrop(f.state.adjustments.crop, shown(900, 506.25), f.state.originalImage);
  for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(actual[key] - expected[key]) < 0.000001, key);
  assert.equal(f.state.haveNotSavedChanges, false); assert.deepEqual(f.state.pastDesignStates, []);
  f.viewport.dispose();
});

test('a live container scale change does not rewrite a crop already expressed in the same preview coordinate system', async () => {
  const f = fixture(); const loading = f.viewport.start({ shownImageDimensions: shown(), adjustments: { crop } }); await f.flush(); await loading;
  const before = copy(f.state.adjustments.crop), count = f.mutations.length;
  f.state = { ...f.state, canvasWidth: 400, canvasHeight: 300, canvasScale: 0.5, shownImageDimensions: { ...f.state.shownImageDimensions, scaledBy: 0.5 } };
  f.viewport.refresh(); await f.flush();
  assert.deepEqual(f.state.adjustments.crop, before); assert.equal(f.mutations.length, count);
  assert.equal(f.state.haveNotSavedChanges, false); assert.deepEqual(f.state.resize, {});
  f.viewport.dispose();
});

test('rebasing and view commands preserve rotation, flip flags and other zoom metadata even with a shallow external state adapter', async () => {
  const originalAdjustments = { rotation: 90, isFlippedX: true, isFlippedY: true, extra: 'keep', crop: { ...crop } };
  let state = live({ adjustments: originalAdjustments, shownImageDimensions: shown(900, 506.25), zoom: { factor: 2, x: -50, y: -50, extra: 'keep' } });
  const host = { ownerDocument: { URL: 'http://localhost:4173', defaultView: {} }, getBoundingClientRect: () => ({ width: 1000, height: 700 }) };
  const editor = { updateState(fn) { const patch = fn(state); if (patch) state = { ...state, ...patch }; } };
  const viewport = createImagePostprocessingViewport({ getEditor: () => editor, getHost: () => host, timeoutMs: 0 });
  const loading = viewport.start({ shownImageDimensions: shown(), adjustments: originalAdjustments });
  viewport.fit(); await Promise.resolve(); assert.equal(await loading, true);
  assert.equal(state.adjustments.rotation, 90); assert.equal(state.adjustments.isFlippedX, true); assert.equal(state.adjustments.isFlippedY, true); assert.equal(state.adjustments.extra, 'keep');
  assert.equal(state.adjustments.crop.width, 900); assert.equal(state.zoom.extra, 'keep');
  viewport.actualSize(); await Promise.resolve(); assert.equal(state.zoom.extra, 'keep');
  viewport.dispose();
});

test('a delayed onModify snapshot cannot roll back a newer authored crop in the same viewport', async () => {
  const f = fixture(); const loading = f.viewport.start({ shownImageDimensions: shown(), adjustments: { crop } }); await f.flush(); await loading;
  const earlier = { ...f.state, adjustments: { ...f.state.adjustments, crop: { ...crop, x: 20, width: 200 } } };
  const latest = { ...crop, x: 60, width: 180 };
  f.state = { ...f.state, adjustments: { ...f.state.adjustments, crop: latest } };
  assert.equal(f.viewport.observeDesignState(earlier), true); await f.flush();
  assert.deepEqual(f.state.adjustments.crop, latest);
  f.viewport.dispose();
});

test('actual-size and displayed percent include responsive canvas scale after a live browser resize', async () => {
  const empty = { x: 0, y: 0, width: null, height: null, ratio: null };
  const f = fixture(live({ canvasScale: 1, shownImageDimensions: shown(400, 225.1291), adjustments: { crop: empty } }));
  const loading = f.viewport.start(null, { sourceUrl, fit: false }); await f.flush(); await loading;
  const before = imagePostprocessingViewState(f.state).percent;
  f.state = { ...f.state, canvasScale: 2, canvasWidth: 1600, canvasHeight: 1200, shownImageDimensions: { ...f.state.shownImageDimensions, scaledBy: 2 } };
  f.viewport.refresh(); await f.flush();
  assert.ok(Math.abs(f.views.at(-1).percent - before * 2) <= 1);
  f.viewport.actualSize(); await Promise.resolve();
  const actualScale = Math.min(f.state.shownImageDimensions.width / f.state.originalImage.width, f.state.shownImageDimensions.height / f.state.originalImage.height) * f.state.canvasScale * f.state.zoom.factor;
  assert.ok(Math.abs(actualScale - 1) < 0.000001); assert.equal(f.views.at(-1).percent, 100);
  assert.equal(f.state.haveNotSavedChanges, false); assert.deepEqual(f.state.adjustments.crop, empty);
  f.viewport.dispose();
});

test('actual-size and fit include responsive scaling of explicitly resized output without changing its pixel dimensions', async () => {
  const f = fixture(live({ canvasScale: 1.8, shownImageDimensions: shown(), resize: { width: 1920, height: 1080 } }));
  const loading = f.viewport.start({ shownImageDimensions: shown(), adjustments: { crop } }, { fit: false }); await f.flush(); await loading;
  f.viewport.actualSize(); await Promise.resolve();
  assert.ok(Math.abs(f.state.zoom.factor * 1.8 - 1) < 0.000001); assert.equal(f.views.at(-1).percent, 100);
  f.viewport.fit(); await Promise.resolve();
  const scaledWidth = 1920 * 1.8 * f.state.zoom.factor, scaledHeight = 1080 * 1.8 * f.state.zoom.factor;
  assert.ok(scaledWidth <= f.state.canvasWidth - 32 + 0.000001); assert.ok(scaledHeight <= f.state.canvasHeight - 32 + 0.000001);
  assert.deepEqual(f.state.resize, { width: 1920, height: 1080 }); assert.equal(f.state.haveNotSavedChanges, false);
  f.viewport.dispose();
});

test('a new Portrait crop survives a mutation refresh before the delayed onModify callback', async () => {
  const f = fixture(); const loading = f.viewport.start({ shownImageDimensions: shown(), adjustments: { crop } }); await f.flush(); await loading;
  const portrait = { ...crop, ratio: 9 / 16, ratioTitleKey: 'portrait', x: 150, y: 0, width: 144.475875, height: 256.846 };
  f.state = { ...f.state, toolId: 'Crop', adjustments: { ...f.state.adjustments, crop: portrait }, haveNotSavedChanges: true };
  const writes = f.mutations.length;
  f.viewport.refresh(); await f.flush();
  assert.deepEqual(f.state.adjustments.crop, portrait);
  assert.equal(f.mutations.length, writes, 'Same-preview refresh does not write any crop or zoom state.');
  // Even without an onModify delivery, the current crop becomes the baseline
  // for a later real preview coordinate-system change.
  f.state = { ...f.state, shownImageDimensions: shown(900, 506.25) };
  f.viewport.refresh(); await f.flush();
  const actual = sourceCrop(f.state.adjustments.crop, shown(900, 506.25), f.state.originalImage);
  const expected = sourceCrop(portrait, shown(), f.state.originalImage);
  for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(actual[key] - expected[key]) < 0.000001, key);
  assert.equal(f.state.adjustments.crop.ratio, 9 / 16);
  f.viewport.dispose();
});

test('replayed reducer callbacks still apply initial restoration rebasing exactly once', async () => {
  let state = live({ shownImageDimensions: shown(900, 506.25) });
  const host = { ownerDocument: { URL: 'http://localhost:4173', defaultView: {} }, getBoundingClientRect: () => ({ width: 1000, height: 700 }) };
  const editor = { updateState(fn) { fn(state); const patch = fn(state); if (patch) state = merge(state, patch); } };
  const viewport = createImagePostprocessingViewport({ getEditor: () => editor, getHost: () => host, timeoutMs: 0 });
  const loading = viewport.start({ shownImageDimensions: shown(), adjustments: { crop } });
  viewport.fit(); await Promise.resolve(); assert.equal(await loading, true);
  assert.equal(state.adjustments.crop.width, 900); assert.equal(state.adjustments.crop.height, 506.25);
  viewport.dispose();
});

test('initial readiness settles in an inactive tab even when requestAnimationFrame never runs', async () => {
  let state = live({ isLoadingGlobally: true }), frameCallbacks = [], canceled = [], readyCalls = 0;
  const host = { ownerDocument: { URL: 'http://localhost:4173', defaultView: {
    requestAnimationFrame(fn) { frameCallbacks.push(fn); return frameCallbacks.length; }, cancelAnimationFrame(id) { canceled.push(id); },
  } }, getBoundingClientRect: () => ({ width: 900, height: 650 }) };
  const editor = { updateState(fn) { const patch = fn(state); if (patch) state = merge(state, patch); } };
  const viewport = createImagePostprocessingViewport({ getEditor: () => editor, getHost: () => host, onReady: () => readyCalls++, timeoutMs: 1000 });
  const started = viewport.start(null, { sourceUrl });
  await pause(20); state = { ...state, isLoadingGlobally: false };
  assert.equal(await started, true); assert.equal(viewport.ready, true); assert.equal(readyCalls, 1);
  viewport.dispose();
  await pause(100); assert.equal(readyCalls, 1); assert.ok(canceled.length > 0);
  assert.ok(frameCallbacks.length > 0, 'The inactive animation frame was deliberately left unexecuted.');
});

test('a timeout cleans up initialization and late image readiness cannot reactivate the failed attempt', async () => {
  let state = live({ isLoadingGlobally: true }), frames = [], writes = 0, readyCalls = 0, errors = 0, observations = 0, disconnected = 0;
  class Observer { constructor(callback) { this.callback = callback; } observe() { observations++; } disconnect() { disconnected++; } }
  const host = { ownerDocument: { URL: 'http://localhost:4173', defaultView: {
    requestAnimationFrame(fn) { frames.push(fn); return frames.length; }, cancelAnimationFrame() {}, ResizeObserver: Observer, MutationObserver: Observer,
  } }, getBoundingClientRect: () => ({ width: 900, height: 650 }) };
  const views = [];
  const editor = { updateState(fn) { const patch = fn(state); if (patch) { writes++; state = merge(state, patch); } } };
  const viewport = createImagePostprocessingViewport({ getEditor: () => editor, getHost: () => host, onReady: () => readyCalls++, onError: () => errors++, onViewChange: value => views.push(value), timeoutMs: 35 });
  assert.equal(await viewport.start(null, { sourceUrl }), false);
  assert.equal(viewport.ready, false); assert.equal(errors, 1); assert.equal(disconnected, observations);
  state = { ...state, isLoadingGlobally: false }; frames.forEach(callback => callback()); viewport.refresh();
  await pause(120);
  assert.equal(viewport.ready, false); assert.equal(readyCalls, 0); assert.equal(writes, 0); assert.equal(views.at(-1).canZoom, false);
  viewport.dispose();
});

test('event-driven refresh updates Crop to Resize controls in an inactive tab after initial readiness', async () => {
  let state = live({ toolId: 'Crop' }), reads = 0, frames = new Map(), nextFrame = 0;
  const host = { ownerDocument: { URL: 'http://localhost:4173', defaultView: {
    requestAnimationFrame(fn) { frames.set(++nextFrame, fn); return nextFrame; }, cancelAnimationFrame(id) { frames.delete(id); },
  } }, getBoundingClientRect: () => ({ width: 900, height: 650 }) };
  const views = [], editor = { updateState(fn) { reads++; const patch = fn(state); if (patch) state = merge(state, patch); } };
  const viewport = createImagePostprocessingViewport({ getEditor: () => editor, getHost: () => host, onViewChange: value => views.push(value), timeoutMs: 1000 });
  assert.equal(await viewport.start(null, { sourceUrl }), true);
  assert.equal(views.at(-1).cropActive, true); assert.equal(views.at(-1).canZoom, true);
  state = { ...state, toolId: 'Resize' };
  viewport.refresh(); viewport.refresh(); viewport.refresh();
  await pause(110);
  assert.equal(views.at(-1).cropActive, false); assert.equal(views.at(-1).canZoom, true);
  assert.equal(frames.size, 0, 'The timer fallback canceled the inactive animation frame.');
  const settledReads = reads; await pause(110); assert.equal(reads, settledReads, 'No recurring polling remains after the event is handled.');
  viewport.dispose();
});

test('a delivered animation frame cancels its timer fallback and repeated refresh events are coalesced once', async () => {
  const f = fixture(); const started = f.viewport.start(null, { sourceUrl }); await f.flush(); await started;
  let calls = 0;
  // Count view publications by changing one state value per event, then ensure
  // the canceled fallback cannot publish or mutate again after its deadline.
  const before = f.views.length;
  f.state = { ...f.state, toolId: 'Crop' };
  f.viewport.refresh(); f.viewport.refresh(); await f.flush(); calls = f.views.length - before;
  assert.equal(calls, 1); const writes = f.mutations.length;
  await pause(110); assert.equal(f.views.length - before, 1); assert.equal(f.mutations.length, writes);
  f.viewport.dispose();
});
