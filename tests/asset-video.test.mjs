import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createAssetVideos } from '../src/asset-video.js';

class Target extends EventTarget {
  dataset = {}; hidden = false;
  emit(type, data = {}) { const event = new Event(type); for (const [key, value] of Object.entries(data)) Object.defineProperty(event, key, { value }); this.dispatchEvent(event); }
  contains(target) { return target === this; }
}
function fixture({ hover = true, play } = {}) {
  const holder = new Target(), button = new Target(), video = new Target(), poster = new Target(), icon = new Target();
  holder.dataset.videoState = 'poster'; holder.closest = () => holder; holder.querySelector = selector => selector === '[data-video-play]' ? button : selector === 'img.asset-video-poster' ? poster : selector === 'img' ? icon : null;
  video.dataset = { assetVideo: hover ? 'hover' : 'detail', videoSrc: '/api/civitai/media/sample' };
  video.isConnected = true; video.currentTime = 0; video.readyState = 0; video.paused = true;
  video.calls = { play: 0, pause: 0, load: 0, source: 0 }; video.attributes = new Map();
  video.closest = selector => selector === '[data-asset-video-holder]' ? holder : selector === '[hidden],[inert]' && holder.hidden ? holder : null;
  video.hasAttribute = name => video.attributes.has(name); video.getAttribute = name => video.attributes.get(name) || null;
  video.setAttribute = (name, value) => { video.attributes.set(name, value); if (name === 'src') video.calls.source++; };
  video.removeAttribute = name => video.attributes.delete(name);
  video.play = () => { video.calls.play++; video.paused = false; video.readyState = 2; return play ? play() : Promise.resolve(); };
  video.pause = () => { video.calls.pause++; video.paused = true; video.emit('pause'); };
  video.load = () => { video.calls.load++; video.readyState = 0; };
  return { video, holder, button, poster, icon };
}
function setup(t, fixtures, { reduce = false } = {}) {
  const document = new Target(); document.hidden = false; let offscreen, disconnected = false;
  const root = { querySelectorAll: () => fixtures.map(f => f.video) };
  const controller = createAssetVideos({ getRoot: () => root, getDocument: () => document, reducedMotion: () => reduce,
    observerFactory: callback => { offscreen = callback; return { observe() {}, unobserve() {}, disconnect() { disconnected = true; } }; },
  });
  controller.sync(); t.after(() => controller.dispose());
  return { controller, document, fixtures, offscreen: target => offscreen([{ target, isIntersecting: false }]), isDisconnected: () => disconnected };
}

test('cards start with no video request, debounce fly-by hover, and cancel an asynchronous play on leave', async t => {
  let resolve; const f = fixture({ play: () => new Promise(done => { resolve = done; }) }); setup(t, [f]);
  assert.equal(f.video.calls.source, 0); assert.equal(f.video.calls.play, 0);
  f.holder.emit('pointerenter', { pointerType: 'mouse' }); f.holder.emit('pointerleave'); await delay(180);
  assert.equal(f.video.calls.source, 0, 'Passing over a card does not start a download');
  f.holder.emit('pointerenter', { pointerType: 'mouse' }); await delay(180);
  assert.equal(f.video.calls.source, 1); assert.equal(f.video.muted, true); assert.equal(f.video.loop, true);
  f.video.currentTime = 3; f.holder.emit('pointerleave'); resolve(); await Promise.resolve();
  assert.equal(f.video.paused, true); assert.equal(f.video.currentTime, 0); assert.equal(f.video.hasAttribute('src'), false); assert.equal(f.holder.dataset.videoState, 'poster');
});

test('keyboard focus, offscreen cleanup and document visibility allow only one active card', async t => {
  const first = fixture(), second = fixture(), f = setup(t, [first, second]);
  first.holder.emit('focusin'); await Promise.resolve(); assert.equal(first.holder.dataset.videoState, 'playing');
  second.holder.emit('focusin'); await Promise.resolve(); assert.equal(first.video.paused, true); assert.equal(first.video.hasAttribute('src'), false); assert.equal(second.video.paused, false);
  f.offscreen(second.holder); assert.equal(second.video.paused, true); assert.equal(second.holder.dataset.videoState, 'poster');
  first.holder.emit('focusin'); await Promise.resolve(); f.document.hidden = true; f.document.emit('visibilitychange');
  assert.equal(first.video.paused, true); assert.equal(first.video.hasAttribute('src'), false);
  f.document.hidden = false; f.controller.sync(); assert.equal(first.video.calls.play, 2, 'Returning to the tab does not restart video automatically');
});

test('detail Play is explicit and polling preserves a user pause and playback position', async t => {
  const clip = fixture({ hover: false }), f = setup(t, [clip]);
  assert.equal(clip.video.calls.source, 0); clip.button.emit('click'); await Promise.resolve();
  assert.equal(clip.video.calls.play, 1); clip.video.currentTime = 4.5; clip.video.pause();
  for (let n = 0; n < 5; n++) f.controller.sync();
  assert.equal(clip.video.calls.play, 1); assert.equal(clip.video.paused, true); assert.equal(clip.video.currentTime, 4.5); assert.equal(clip.holder.dataset.videoState, 'paused');
  clip.video.play(); clip.video.emit('playing'); f.offscreen(clip.holder);
  assert.equal(clip.video.paused, true); assert.equal(clip.video.currentTime, 4.5);
  f.fixtures.length = 0; f.controller.sync(); assert.equal(clip.video.hasAttribute('src'), false); assert.equal(clip.video.currentTime, 0);
  f.controller.dispose(); assert.equal(f.isDisconnected(), true);
});

test('a failed video poster reveals the fallback while keeping IMG play icons and explicit playback available', async t => {
  const clip = fixture({ hover: false }); setup(t, [clip]);
  clip.poster.emit('error');
  assert.equal(clip.poster.hidden, true, 'The failed thumbnail must be hidden even when an IMG icon precedes it.');
  assert.equal(clip.icon.hidden, false); assert.equal(clip.button.hidden, false);
  assert.equal(clip.holder.dataset.videoState, 'poster'); assert.equal(clip.video.calls.source, 0);
  clip.button.emit('click'); await Promise.resolve();
  assert.equal(clip.holder.dataset.videoState, 'playing'); assert.equal(clip.video.calls.play, 1);
});

test('reduced motion and touch keep cards still while detail play can recover from a rejected play', async t => {
  const card = fixture(); let fail = true;
  const detail = fixture({ hover: false, play: () => fail ? Promise.reject(new Error('Blocked')) : Promise.resolve() }); setup(t, [card, detail], { reduce: true });
  card.holder.emit('pointerenter', { pointerType: 'touch' }); card.holder.emit('focusin'); await delay(180);
  assert.equal(card.video.calls.source, 0);
  detail.button.emit('click'); await Promise.resolve(); assert.equal(detail.holder.dataset.videoState, 'error'); assert.equal(detail.video.paused, true);
  fail = false; detail.button.emit('click'); await Promise.resolve(); assert.equal(detail.holder.dataset.videoState, 'playing');
});

test('opening a detail hides and stops its browser card and unmount releases active media', async t => {
  const clip = fixture(), f = setup(t, [clip]); clip.holder.emit('focusin'); await Promise.resolve();
  clip.holder.hidden = true; f.controller.sync(); assert.equal(clip.video.paused, true); assert.equal(clip.video.hasAttribute('src'), false);
  clip.holder.hidden = false; clip.holder.emit('focusin'); await Promise.resolve(); f.controller.dispose();
  assert.equal(clip.video.paused, true); assert.equal(clip.video.hasAttribute('src'), false); const calls = clip.video.calls.play;
  clip.holder.emit('focusin'); assert.equal(clip.video.calls.play, calls, 'Disposed listeners cannot restart playback');
});

test('the visible AWIW motion setting governs hover even when the browser reports reduced motion', async t => {
  const previous = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: true });
  t.after(() => { if (previous === undefined) delete globalThis.matchMedia; else globalThis.matchMedia = previous; });
  let reduce = false;
  const document = new Target();
  document.body = { classList: { contains: name => name === 'reduce-motion' && reduce } };
  const card = fixture(), detail = fixture({ hover: false });
  const controller = createAssetVideos({ getRoot: () => ({ querySelectorAll: () => [card.video, detail.video] }), getDocument: () => document, observerFactory: () => null });
  t.after(() => controller.dispose()); controller.sync();
  card.holder.emit('pointerenter', { pointerType: 'mouse' }); await delay(180);
  assert.equal(card.video.paused, false, 'An unchecked app setting permits intentional hover playback.');
  assert.equal(card.holder.dataset.videoState, 'playing');
  card.holder.emit('pointerleave'); reduce = true;
  card.holder.emit('pointerenter', { pointerType: 'mouse' }); await delay(180);
  card.holder.emit('focusin'); await Promise.resolve();
  assert.equal(card.video.calls.play, 1, 'Enabling the app setting suppresses hover and focus playback.');
  assert.equal(card.video.hasAttribute('src'), false);
  detail.button.emit('click'); await Promise.resolve();
  assert.equal(detail.video.paused, false, 'Explicit detail playback remains available.');
});
