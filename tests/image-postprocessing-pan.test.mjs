import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createImagePostprocessingPan } from '../src/image-postprocessing-pan.js';

function fixture({ withZoom = false } = {}) {
  const dom = new JSDOM('<div id="host"><div class="FIE_canvas-node" tabindex="0"><canvas></canvas><span id="handle"></span><input><textarea></textarea><select><option>One</option></select><button>Action</button><div contenteditable=""><span id="editable">Text</span></div></div><input id="outside-input"></div><div id="outside"></div>');
  const { document } = dom.window, host = document.querySelector('#host'), canvas = host.querySelector('.FIE_canvas-node'), target = host.querySelector('#handle');
  const moves = [], zooms = [], captures = [], releases = [], changes = [];
  let available = true;
  canvas.setPointerCapture = id => captures.push(id);
  canvas.releasePointerCapture = id => releases.push(id);
  canvas.getBoundingClientRect = () => ({ left: 30, top: 70, width: 800, height: 600 });
  const pan = createImagePostprocessingPan({ getHost: () => host, panBy: (x, y) => moves.push([x, y]), ...(withZoom ? { zoomBy: (multiplier, anchor) => zooms.push({ multiplier, anchor }) } : {}), canPan: () => available, onChange: value => changes.push(value) });
  pan.mount();
  const pointer = (type, element = target, props = {}) => {
    const event = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 100, clientY: 200, ...props });
    Object.defineProperty(event, 'pointerId', { value: props.pointerId ?? 7 });
    element.dispatchEvent(event); return event;
  };
  const key = (type, element = canvas, props = {}) => {
    const event = new dom.window.KeyboardEvent(type, { bubbles: true, cancelable: true, key: ' ', code: 'Space', ...props });
    element.dispatchEvent(event); return event;
  };
  const wheel = (element = target, props = {}) => {
    const event = new dom.window.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100, deltaMode: 0, clientX: 330, clientY: 270, ...props });
    element.dispatchEvent(event); return event;
  };
  return { dom, document, host, canvas, target, pan, pointer, key, wheel, moves, zooms, captures, releases, changes, set available(value) { available = value; }, close() { pan.dispose(); dom.window.close(); } };
}

test('hand mode captures before crop handles and passes incremental CSS deltas without scaling', t => {
  const f = fixture(); t.after(() => f.close());
  let targetDowns = 0;
  f.target.addEventListener('pointerdown', () => targetDowns++);
  assert.equal(f.pointer('pointerdown').defaultPrevented, false);
  assert.equal(targetDowns, 1);
  assert.equal(f.pan.toggle(), true); assert.deepEqual(f.changes, [true]);
  assert.equal(f.pointer('pointerdown').defaultPrevented, true);
  assert.equal(targetDowns, 1); assert.deepEqual(f.captures, [7]);
  assert.ok(f.host.classList.contains('ipp-pan-dragging'));
  assert.equal(f.pointer('pointermove', f.document, { pointerId: 8, clientX: 900 }).defaultPrevented, false);
  f.pointer('pointermove', f.document, { clientX: 126, clientY: 184 });
  f.pointer('pointermove', f.document, { clientX: 130, clientY: 180 });
  f.pointer('pointermove', f.document, { clientX: 130, clientY: 180 });
  assert.deepEqual(f.moves, [[26, -16], [4, -4]]);
  assert.equal(f.pointer('pointerup', f.document).defaultPrevented, true);
  assert.deepEqual(f.releases, [7]);
  assert.equal(f.host.classList.contains('ipp-pan-dragging'), false);
  assert.ok(f.host.classList.contains('ipp-pan-mode'));
});

test('Space enables temporary hand mode and releasing it ends the active drag', t => {
  const f = fixture(); t.after(() => f.close());
  assert.equal(f.key('keydown').defaultPrevented, true);
  assert.ok(f.host.classList.contains('ipp-pan-mode')); assert.equal(f.pan.enabled, false);
  assert.equal(f.pointer('pointerdown').defaultPrevented, true);
  f.pointer('pointermove', f.document, { clientX: 102, clientY: 207 });
  assert.equal(f.key('keyup', f.document).defaultPrevented, true);
  f.pointer('pointermove', f.document, { clientX: 110, clientY: 220 });
  assert.deepEqual(f.moves, [[2, 7]]); assert.deepEqual(f.releases, [7]);
  assert.equal(f.host.classList.contains('ipp-pan-mode'), false);
  assert.equal(f.pointer('pointerdown').defaultPrevented, false);
  assert.deepEqual(f.changes, []);
});

test('middle button pans without a mode toggle while ordinary left and right gestures remain native', t => {
  const f = fixture(); t.after(() => f.close());
  assert.equal(f.pointer('pointerdown', f.target, { button: 2 }).defaultPrevented, false);
  assert.equal(f.pointer('pointerdown', f.target, { button: 1 }).defaultPrevented, true);
  f.pointer('pointermove', f.document, { clientX: 90, clientY: 210 });
  f.pointer('pointerup', f.document, { button: 1 });
  assert.deepEqual(f.moves, [[-10, 10]]); assert.equal(f.pan.enabled, false);
  assert.equal(f.pointer('auxclick', f.target, { button: 1 }).defaultPrevented, true);
  assert.equal(f.pointer('auxclick', f.document.querySelector('#outside'), { button: 1 }).defaultPrevented, false);
  assert.equal(f.pointer('auxclick', f.target, { button: 2 }).defaultPrevented, false);
});

test('Space keyboard behavior is preserved for form controls and inherited contenteditable text', t => {
  const f = fixture(); t.after(() => f.close());
  for (const selector of ['input', 'textarea', 'select', 'button', '#editable']) {
    const control = f.host.querySelector(selector);
    assert.equal(f.key('keydown', control).defaultPrevented, false, selector);
    assert.equal(f.key('keyup', control).defaultPrevented, false, selector);
    assert.equal(f.host.classList.contains('ipp-pan-mode'), false, selector);
  }
  assert.equal(f.key('keydown', f.canvas, { key: 'a', code: 'KeyA' }).defaultPrevented, false);
  assert.equal(f.key('keydown', f.document.querySelector('#outside')).defaultPrevented, false);
});

test('moving focus into a control before Space keyup clears temporary pan without swallowing the control event', t => {
  const f = fixture(); t.after(() => f.close());
  f.key('keydown'); f.pointer('pointerdown');
  const control = f.document.querySelector('#outside-input');
  let keyups = 0; control.addEventListener('keyup', () => keyups++);
  assert.equal(f.key('keyup', control).defaultPrevented, false);
  assert.equal(keyups, 1); assert.deepEqual(f.releases, [7]);
  assert.equal(f.host.classList.contains('ipp-pan-mode'), false);
});

test('pointer cancel, lost capture, window blur and disposal each release and terminate the drag', async t => {
  for (const ending of ['pointercancel', 'lostpointercapture', 'blur', 'dispose']) await t.test(ending, t => {
    const f = fixture(); t.after(() => f.close());
    f.key('keydown'); f.pointer('pointerdown');
    if (ending === 'blur') f.dom.window.dispatchEvent(new f.dom.window.Event('blur'));
    else if (ending === 'dispose') f.pan.dispose();
    else f.pointer(ending, ending === 'lostpointercapture' ? f.canvas : f.document);
    f.pointer('pointermove', f.document, { clientX: 150, clientY: 250 });
    assert.deepEqual(f.moves, []); assert.deepEqual(f.releases, [7]);
    assert.equal(f.host.classList.contains('ipp-pan-dragging'), false);
    if (ending === 'blur' || ending === 'dispose') assert.equal(f.host.classList.contains('ipp-pan-mode'), false);
  });
});

test('loss of availability cancels a drag and unavailable or out-of-canvas gestures pass through', t => {
  const f = fixture(); t.after(() => f.close());
  f.pan.toggle(); f.pointer('pointerdown');
  f.available = false; f.pan.refresh();
  assert.deepEqual(f.releases, [7]);
  assert.equal(f.host.classList.contains('ipp-pan-mode'), false);
  assert.equal(f.pointer('pointermove', f.document, { clientX: 140 }).defaultPrevented, false);
  assert.equal(f.pointer('pointerdown', f.target, { button: 1 }).defaultPrevented, false);
  assert.equal(f.key('keydown').defaultPrevented, false);
  assert.equal(f.pan.toggle(), false);
  f.available = true; f.pan.refresh();
  assert.equal(f.pointer('pointerdown', f.document.querySelector('#outside-input')).defaultPrevented, false);
  assert.deepEqual(f.moves, []);
});

test('availability lost between refreshes stops a drag before calling panBy', t => {
  const f = fixture(); t.after(() => f.close());
  f.pan.toggle(); f.pointer('pointerdown'); f.available = false;
  assert.equal(f.pointer('pointermove', f.document, { clientX: 140 }).defaultPrevented, true);
  assert.deepEqual(f.moves, []); assert.deepEqual(f.releases, [7]);
});

test('document dragging still works when native pointer capture fails', t => {
  const f = fixture(); t.after(() => f.close());
  f.canvas.setPointerCapture = () => { throw new Error('capture unavailable'); };
  f.canvas.releasePointerCapture = () => { throw new Error('already released'); };
  f.pan.toggle(); f.pointer('pointerdown');
  f.pointer('pointermove', f.document.querySelector('#outside'), { clientX: 81, clientY: 150 });
  assert.deepEqual(f.moves, [[-19, -50]]);
  assert.doesNotThrow(() => f.pointer('pointercancel', f.document));
  assert.equal(f.host.classList.contains('ipp-pan-dragging'), false);
});

test('dispose removes listeners and repeated mounting never duplicates movement handlers', t => {
  const f = fixture(); t.after(() => f.close());
  f.pan.toggle(); f.pointer('pointerdown'); f.pan.dispose();
  assert.equal(f.pointer('pointerdown', f.target, { button: 1 }).defaultPrevented, false);
  assert.equal(f.key('keydown').defaultPrevented, false);
  f.pointer('pointermove', f.document, { clientX: 120 });
  assert.deepEqual(f.moves, []); assert.equal(f.pan.enabled, false);
  f.pan.mount(); f.pan.mount(); f.pan.toggle(); f.pointer('pointerdown');
  f.pointer('pointermove', f.document, { clientX: 109, clientY: 204 });
  assert.deepEqual(f.moves, [[9, 4]]);
  assert.deepEqual(f.captures, [7, 7]); assert.deepEqual(f.releases, [7]);
});

test('wheel captures before native Konva handlers and zooms around the pointer in canvas CSS pixels', t => {
  const f = fixture({ withZoom: true }); t.after(() => f.close());
  let nativeCalls = 0; f.target.addEventListener('wheel', () => nativeCalls++);
  const event = f.wheel();
  assert.equal(event.defaultPrevented, true); assert.equal(nativeCalls, 0);
  assert.equal(f.zooms.length, 1);
  assert.equal(f.zooms[0].multiplier, Math.exp(-.2));
  assert.deepEqual(f.zooms[0].anchor, { x: 300, y: 200 });
  assert.equal(f.pan.enabled, false); assert.deepEqual(f.moves, []);
});

test('wheel delta units are normalized and Ctrl+wheel uses the same anchored zoom', t => {
  const f = fixture({ withZoom: true }); t.after(() => f.close());
  f.wheel(f.target, { deltaY: -3, deltaMode: 1 });
  f.wheel(f.target, { deltaY: 1, deltaMode: 2 });
  assert.equal(f.wheel(f.target, { deltaY: -25, ctrlKey: true }).defaultPrevented, true);
  assert.equal(f.zooms[0].multiplier, Math.exp(3 * 16 * .002));
  assert.equal(f.zooms[1].multiplier, Math.exp(-600 * .002));
  assert.equal(f.zooms[2].multiplier, Math.exp(25 * .002));
  f.wheel(f.target, { deltaY: -1e10 });
  assert.ok(Number.isFinite(f.zooms.at(-1).multiplier));
});

test('wheel leaves unavailable views, non-canvas areas and unconfigured bridges native', t => {
  const f = fixture({ withZoom: true }), native = fixture(); t.after(() => { f.close(); native.close(); });
  f.available = false; assert.equal(f.wheel().defaultPrevented, false);
  f.available = true;
  assert.equal(f.wheel(f.document.querySelector('#outside-input')).defaultPrevented, false);
  assert.equal(f.wheel(f.target, { deltaY: 0, deltaX: 20 }).defaultPrevented, false);
  assert.equal(native.wheel().defaultPrevented, false);
  assert.deepEqual(f.zooms, []); assert.deepEqual(native.zooms, []);
});

test('wheel listener is removed on disposal and coexists with repeated mounting without duplicate zoom', t => {
  const f = fixture({ withZoom: true }); t.after(() => f.close());
  f.pan.dispose(); assert.equal(f.wheel().defaultPrevented, false); assert.deepEqual(f.zooms, []);
  f.pan.mount(); f.pan.mount();
  assert.equal(f.wheel().defaultPrevented, true); assert.equal(f.zooms.length, 1);
});
