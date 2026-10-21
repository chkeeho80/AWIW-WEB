import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createVideoAudioTrack, safeVideoAudioUrl, videoAudioAtTime, videoAudioTrackPayload } from '../src/composer-video-audio.js';
import { createVideoComposer } from '../src/composer-video.js';

const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
const info = (id = 'music-one', revision = 'audio-v1') => ({ duration: 12, filename: id + '.wav', mimeType: 'audio/wav', revision, url: `/api/comfy/environments/env/video/project-audio-sources/asset/${id}/file?revision=${revision}` });
const track = (changes = {}) => ({ source: { kind: 'asset', assetId: 'music-one' }, sourceInfo: info(), trimStart: 0, trimEnd: null, offset: 0, volumeDb: -12, fadeIn: 0, fadeOut: 0, originalVolumeDb: 0, ...changes });
async function until(check) { for (let count = 0; count < 220; count++) { if (check()) return; await pause(10); } assert.fail('Soundtrack UI did not settle'); }

function domFixture(t, html = '<div id="root"><div data-cva-card></div><div data-cva-track></div><div class="cv-stage"><video></video></div></div>') {
  const dom = new JSDOM(html, { url: 'http://localhost:4173' }), originals = {};
  for (const key of ['document', 'window', 'AbortController', 'DOMException', 'FileReader']) { originals[key] = Object.getOwnPropertyDescriptor(globalThis, key); Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] }); }
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const paused = new WeakMap(), plays = [], pauses = [];
  Object.defineProperty(dom.window.HTMLMediaElement.prototype, 'paused', { configurable: true, get() { return paused.get(this) ?? true; } });
  dom.window.HTMLMediaElement.prototype.play = function () { paused.set(this, false); plays.push(this); this.dispatchEvent(new dom.window.Event('play')); return Promise.resolve(); };
  dom.window.HTMLMediaElement.prototype.pause = function () { paused.set(this, true); pauses.push(this); this.dispatchEvent(new dom.window.Event('pause')); };
  const root = dom.window.document.querySelector('#root');
  t.after(() => { dom.window.close(); for (const key of Object.keys(originals)) { if (originals[key]) Object.defineProperty(globalThis, key, originals[key]); else delete globalThis[key]; } });
  return { dom, root, plays, pauses, setPaused: (element, value) => paused.set(element, value) };
}

function helperFixture(t, { audioTrack = null, fetchOverride } = {}) {
  const f = domFixture(t), changes = [], calls = [], context = { environmentId: 'env', projectId: 'project-one', track: audioTrack, timelineDuration: 8, timelineTime: 0, timelinePreview: false, disabled: false, video: f.root.querySelector('video') };
  const helper = createVideoAudioTrack({ getContext: () => context, onChange: value => { context.track = value; changes.push(value); }, fetcher: async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', headers: options.headers, body: options.body && JSON.parse(options.body), signal: options.signal });
    const custom = await fetchOverride?.(url, options); if (custom) return custom;
    if (url.startsWith('/api/gallery/images?')) return json({ items: [{ id: 'music-one', file: 'Song.wav', mediaType: 'audio', availability: 'available', duration: 12, sourceName: 'Music' }, { id: 'radio-one', file: 'Dialogue.wav', mediaType: 'audio', availability: 'available', duration: 12, sourceName: 'Radio' }], total: 2 });
    if (url.endsWith('/audio/probe')) return json(info(JSON.parse(options.body).source.assetId));
    if (url.endsWith('/audio/sources')) return json({ source: { kind: 'upload', uploadId: 'upload-one' }, ...info('upload-one'), url: '/api/comfy/environments/env/video/project-audio-sources/upload/upload-one/file?revision=audio-v1' });
    throw new Error('Unexpected soundtrack request ' + url);
  } });
  helper.mount(f.root); t.after(() => helper.unmount());
  const click = action => { const control = f.root.querySelector(`[data-cva-action="${action}"]`); assert.ok(control, action); control.click(); };
  const input = (key, value) => { const field = f.root.querySelector(`[data-cva-field="${key}"]`); assert.ok(field, key); field.focus(); field.value = value; field.dispatchEvent(new f.dom.window.Event('input', { bubbles: true })); return field; };
  const select = async (id = 'music-one') => { click('library'); await until(() => f.root.querySelector(`[data-cva-asset="${id}"]`)); f.root.querySelector(`[data-cva-asset="${id}"]`).click(); await until(() => changes.length && !helper.busy()); };
  return { ...f, context, helper, changes, calls, click, input, select };
}

test('soundtrack references keep only opaque source identity and revision, while media URLs remain local', () => {
  assert.deepEqual(videoAudioTrackPayload(track({ source: { kind: 'asset', assetId: 'a', path: 'C:/private.wav' } })), { source: { kind: 'asset', assetId: 'a' }, sourceInfo: { revision: 'audio-v1' }, trimStart: 0, trimEnd: null, offset: 0, volumeDb: -12, fadeIn: 0, fadeOut: 0, originalVolumeDb: 0 });
  assert.equal(videoAudioTrackPayload({ source: { kind: 'asset' } }), null);
  for (const value of ['https://outside/audio.mp3', '//outside/file', 'javascript:alert(1)', '/api/comfy/\\evil', '/api/gallery/\nfile']) assert.equal(safeVideoAudioUrl(value), '');
  assert.equal(safeVideoAudioUrl(info().url), info().url);
});

test('preview timing honors trim, timeline offset and fades at a shorter video end', () => {
  const value = track({ trimStart: 2, trimEnd: 12, offset: 1, volumeDb: 0, fadeIn: 4, fadeOut: 4 });
  assert.deepEqual(videoAudioAtTime(value, .5, 5), { active: false, time: 2, gain: 0 });
  assert.deepEqual(videoAudioAtTime(value, 2, 5), { active: true, time: 3, gain: .5 });
  assert.deepEqual(videoAudioAtTime(value, 4, 5), { active: true, time: 5, gain: .5 });
  assert.deepEqual(videoAudioAtTime(value, 5, 5), { active: false, time: 2, gain: 0 });
  assert.ok(Math.abs(videoAudioAtTime(track(), 1, 8).gain - 10 ** (-12 / 20)) < .000001);
  assert.equal(videoAudioAtTime(value, NaN, 5).active, false);
});

test('audio-only Music and Radio chooser probes on selection, preserves originals and restores focus', async t => {
  const f = helperFixture(t); const opener = f.root.querySelector('[data-cva-action=library]'); opener.focus(); f.click('library');
  await until(() => f.root.querySelector('[data-cva-asset=radio-one]'));
  const request = new URL(f.calls[0].url, 'http://localhost'); assert.equal(request.searchParams.get('mediaType'), 'audio'); assert.equal(request.searchParams.get('limit'), '24'); assert.equal(f.calls.length, 1); assert.equal(f.changes.length, 0);
  f.root.querySelector('[data-cva-asset=radio-one]').click(); await until(() => f.context.track && !f.helper.busy());
  assert.deepEqual(f.calls.find(call => call.method === 'POST').body, { source: { kind: 'asset', assetId: 'radio-one' } }); assert.equal(f.calls[1].headers['X-AWIW-Request'], '1');
  assert.equal(f.context.track.volumeDb, -12); assert.equal(f.context.track.sourceInfo.filename, 'radio-one.wav'); assert.equal(f.root.querySelector('.cv-audio-picker'), null); assert.equal(f.dom.window.document.activeElement.dataset.cvaAction, 'library');
  f.root.querySelector('[data-cva-action=remove]').focus(); f.click('remove'); assert.equal(f.context.track, null); assert.equal(f.root.querySelector('[data-cva-field]'), null); assert.equal(f.calls.some(call => call.method === 'DELETE'), false); assert.match(f.root.querySelector('[data-cva-track]').textContent, /Add music or dialogue/);
  f.root.querySelector('[data-cva-action=library]').focus(); f.click('library'); await until(() => f.root.querySelector('.cv-audio-picker'));
  f.root.querySelector('.cv-audio-picker').dispatchEvent(new f.dom.window.Event('cancel', { cancelable: true })); assert.equal(f.root.querySelector('.cv-audio-picker'), null); assert.equal(f.dom.window.document.activeElement.dataset.cvaAction, 'library');
});

test('audio asset search is bounded, debounced and waits for IME composition', async t => {
  const f = helperFixture(t); f.click('library'); await until(() => f.root.querySelector('[data-cva-asset]'));
  const search = f.root.querySelector('[data-cva-search]'); search.value = '대'; search.dispatchEvent(new f.dom.window.InputEvent('input', { bubbles: true, isComposing: true })); await pause(200); assert.equal(f.calls.length, 1);
  search.value = '대사'; search.dispatchEvent(new f.dom.window.Event('compositionend', { bubbles: true })); await until(() => f.calls.length === 2);
  const request = new URL(f.calls[1].url, 'http://localhost'); assert.equal(request.searchParams.get('q'), '대사'); assert.equal(request.searchParams.get('offset'), '0'); assert.equal(request.searchParams.get('limit'), '24');
});

test('timing edits keep invalid values local and explain fades and timeline overlap', async t => {
  const f = helperFixture(t, { audioTrack: track() }); assert.equal(f.root.querySelector('[data-cva-field=offset]').max, '3600'); assert.match(f.root.textContent, /0 dB keeps the original volume/);
  f.input('trimStart', 2); f.input('trimEnd', 6); f.input('fadeIn', 3); const fade = f.input('fadeOut', 2);
  assert.equal(f.context.track.fadeOut, 0); assert.match(fade.validationMessage, /must fit inside/); assert.equal(f.helper.validate(), false);
  f.input('fadeOut', 1); assert.equal(f.helper.validate(), true); f.input('offset', 10); assert.equal(f.helper.validate(), false); assert.match(f.root.querySelector('[data-cva-message]').textContent, /starts after the video ends/);
  f.input('offset', 0); assert.equal(f.helper.validate(), true); assert.equal(f.root.querySelector('[data-cva-message]').hidden, true);
});

test('unreadable assets and expired source replies preserve the current track', async t => {
  let pending, mode = 'error';
  const f = helperFixture(t, { audioTrack: track(), fetchOverride: async url => url.endsWith('/audio/probe') ? mode === 'error' ? json({ error: { message: 'Audio asset is missing.' } }, 404) : new Promise(resolve => { pending = resolve; }) : null });
  f.click('library'); await until(() => f.root.querySelector('[data-cva-asset=radio-one]')); f.root.querySelector('[data-cva-asset=radio-one]').click(); await until(() => !f.helper.busy() && f.root.textContent.includes('Audio asset is missing.'));
  assert.equal(f.context.track.source.assetId, 'music-one'); mode = 'pending'; f.root.querySelector('[data-cva-asset=radio-one]').click(); await until(() => pending);
  f.context.projectId = 'project-two'; f.helper.paint(); f.context.projectId = 'project-one'; f.helper.paint(); pending(json(info('radio-one'))); await pause(20);
  assert.equal(f.context.track.source.assetId, 'music-one'); assert.equal(f.changes.length, 0); assert.equal(f.root.querySelector('.cv-audio-picker'), null); assert.equal(f.helper.busy(), false);
});

test('external audio upload checks size before reading and applies only server metadata', async t => {
  const f = helperFixture(t); const upload = file => { const input = f.root.querySelector('[data-cva-upload]'); Object.defineProperty(input, 'files', { configurable: true, value: [file] }); input.dispatchEvent(new f.dom.window.Event('change', { bubbles: true })); };
  const large = new f.dom.window.File(['x'], 'too-large.wav', { type: 'audio/wav' }); Object.defineProperty(large, 'size', { value: 32 * 1024 ** 2 + 1 }); upload(large); assert.equal(f.calls.length, 0); assert.match(f.root.textContent, /32 MiB or less/);
  upload(new f.dom.window.File(['audio'], 'upload.wav', { type: 'audio/wav' })); await until(() => f.context.track && !f.helper.busy());
  assert.deepEqual(f.context.track.source, { kind: 'upload', uploadId: 'upload-one' }); assert.equal(f.calls[0].body.name, 'upload.wav'); assert.match(f.calls[0].body.dataUrl, /^data:audio\/wav;base64,/); assert.equal(f.context.track.sourceInfo.duration, 12);
  assert.equal(videoAudioTrackPayload(f.context.track).sourceInfo.url, undefined);
});

test('recovered audio references are re-probed at their pinned revision without losing editable settings', async t => {
  const f = helperFixture(t, { audioTrack: track({ sourceInfo: { revision: 'audio-v2' }, trimStart: 2, offset: 1, fadeIn: .5, volumeDb: -8 }), fetchOverride: async url => url.endsWith('/audio/probe') ? json(info('music-one', 'audio-v2')) : null });
  await f.helper.restore(); assert.deepEqual(f.calls[0].body, { source: { kind: 'asset', assetId: 'music-one' }, sourceRevision: 'audio-v2' });
  assert.equal(f.context.track.trimStart, 2); assert.equal(f.context.track.volumeDb, -8); assert.equal(f.context.track.sourceInfo.duration, 12); assert.equal(f.context.track.sourceInfo.revision, 'audio-v2');
});

test('soundtrack preview stays in timeline time through clip changes, seek, pause and mute', async t => {
  const f = helperFixture(t, { audioTrack: track({ trimStart: 2, trimEnd: 10, offset: 1, volumeDb: -6, originalVolumeDb: -6, fadeIn: 1, fadeOut: 2 }) }), video = f.context.video;
  video.volume = .8; video.playbackRate = 1.25; f.context.timelinePreview = true; f.context.timelineTime = 2; f.setPaused(video, false); f.helper.sync(); await pause(0);
  const audio = f.root.querySelector('[data-cva-player]'); assert.equal(audio.currentTime, 3); assert.equal(audio.playbackRate, 1.25); assert.ok(Math.abs(audio.volume - 10 ** (-6 / 20)) < .00001); assert.ok(Math.abs(video.volume - .8 * 10 ** (-6 / 20)) < .00001); assert.equal(audio.paused, false);
  const next = f.dom.window.document.createElement('video'); next.volume = .6; next.muted = true; f.root.querySelector('.cv-stage').replaceChildren(next); f.context.video = next; f.setPaused(next, false); f.context.timelineTime = 6; f.helper.sync();
  assert.equal(audio.currentTime, 7); assert.equal(audio.muted, true); assert.equal(video.volume, .8); assert.ok(Math.abs(next.volume - .6 * 10 ** (-6 / 20)) < .00001);
  f.setPaused(next, true); f.helper.sync(); assert.equal(audio.paused, true); f.context.timelineTime = .5; f.helper.sync(); assert.equal(audio.currentTime, 2);
  f.context.timelinePreview = false; f.helper.sync(); assert.equal(next.volume, .6); assert.equal(audio.paused, true);
});

test('a failed soundtrack preview retries on the next video play without retry loops', async t => {
  const f = helperFixture(t, { audioTrack: track() }), video = f.context.video, basePlay = f.dom.window.HTMLMediaElement.prototype.play; let failures = 1;
  f.dom.window.HTMLMediaElement.prototype.play = function () { return this.tagName === 'AUDIO' && failures-- > 0 ? Promise.reject(new Error('Autoplay blocked')) : basePlay.call(this); };
  f.context.timelinePreview = true; f.context.timelineTime = 1; f.setPaused(video, false); f.helper.sync(); await until(() => f.root.textContent.includes('Soundtrack preview could not play'));
  f.helper.sync(); assert.equal(f.root.querySelector('[data-cva-player]').paused, true);
  f.setPaused(video, true); await video.play(); await until(() => !f.root.querySelector('[data-cva-player]').paused); assert.equal(f.root.querySelector('[data-cva-message]').hidden, true);
});

const models = { primary: 'ltx.safetensors', secondary: '', textEncoder: 'text.safetensors', projection: 'projection.safetensors', vae: 'vae.safetensors', audioVae: '' };
const defaults = { mode: 'text', negativePrompt: '', width: 640, height: 384, frames: 49, fps: 24, seed: 0, steps: 20, cfg: 3, memoryMode: 'balanced', generateAudio: false, models, loras: [], sourceId: '', lastSourceId: '', output: { format: 'mp4', folder: '', embedWorkflow: true } };
const recipe = { id: 'ltx23', name: 'LTX', available: true, modes: ['text', 'image'], defaults, models: { primary: [models.primary], secondary: [], textEncoders: [models.textEncoder], projections: [models.projection], vaes: [models.vae] }, limits: { width: { min: 256, max: 1280, step: 32 }, height: { min: 256, max: 1280, step: 32 }, frames: { min: 9, max: 241, step: 8, offset: 1 }, fps: { min: 8, max: 60 }, steps: { min: 2, max: 60 }, cfg: { min: 1, max: 10 } } };

const retainedClip = index => ({ id: 'clip-' + index, name: 'Video ' + index, source: { kind: 'asset', assetId: 'video-' + index }, sourceInfo: { duration: 4, width: 640, height: 384, fps: 24, hasAudio: index === 0, filename: 'clip.mp4', url: '/api/comfy/environments/env/video/project-sources/asset/video-' + index + '/file?revision=v1', revision: 'v1' }, trimStart: 0, trimEnd: null });

async function composerFixture(t, { audioTrack = null, saved, offline = false, fetchOverride, projectChanges = {}, sceneSettings, multiClip = false } = {}) {
  const f = domFixture(t, '<div id="root"></div>'), calls = [], store = new Map(saved ? [['awiw.composer.video.v1', JSON.stringify(saved)]] : []), toasts = [];
  const project = { id: 'project-one', environmentId: 'env', name: 'Soundtrack project', revision: 1, scenes: [{ id: 'setup-one', name: 'Generation 1', settings: { ...defaults, recipeId: 'ltx23', prompt: 'A tree in the wind.' }, random: true, candidates: [] }], clips: [], timeline: (multiClip ? [0, 1] : [0]).map(retainedClip), audioTrack, clipNames: [], hiddenJobIds: [], run: null, exports: [] };
  Object.assign(project, structuredClone(projectChanges));
  if (sceneSettings) project.scenes[0].settings = structuredClone(sceneSettings);
  const fetcher = async (url, options = {}) => {
    const body = options.body && JSON.parse(options.body); calls.push({ url, body, headers: options.headers }); const custom = await fetchOverride?.(url, options); if (custom) return custom;
    if (url.endsWith('/environments')) return json({ items: [{ id: 'env', name: 'My Comfy', root: 'C:/Comfy' }] });
    if (url.endsWith('/video/upscale/catalog')) return json({ ready: true, engines: [{ id: 'seedvr2', name: 'SeedVR2', ready: true, models: ['seed.safetensors'], vaes: ['seed-vae.safetensors'], defaults: { model: 'seed.safetensors', vae: 'seed-vae.safetensors' }, limits: { scales: [2], maxSide: 2048, maxPixels: 2097152, windowFrames: 9 } }] });
    if (url.endsWith('/catalog')) return offline ? json({ error: { message: 'ComfyUI is offline' } }, 409) : json({ recipes: [recipe], options: { memoryModes: [{ id: 'balanced' }] } });
    if (url.endsWith('/projects')) return json({ items: [project] });
    if (url.endsWith('/projects/project-one')) return json(project);
    if (url.endsWith('/jobs')) return json({ items: [] });
    if (url.startsWith('/api/gallery/images?')) return json({ items: [{ id: 'music-one', file: 'Song.wav', mediaType: 'audio', availability: 'available', duration: 12 }], total: 1 });
    if (url.endsWith('/audio/probe')) return json(info(body.source.assetId, body.sourceRevision || 'audio-v1'));
    if (url.endsWith('/save')) { assert.equal(body.revision, project.revision); const priorVideo = [...project.clips, ...project.timeline]; for (const key of ['name', 'clipNames', 'hiddenJobIds', 'autoReleaseMemory']) project[key] = structuredClone(body[key]); project.scenes = body.scenes.map(scene => ({ ...structuredClone(scene), candidates: project.scenes.find(row => row.id === scene.id)?.candidates || [] })); for (const key of ['clips', 'timeline']) project[key] = body[key].map(item => ({ ...structuredClone(item), sourceInfo: priorVideo.find(row => row.id === item.id)?.sourceInfo })); const prior = project.audioTrack; project.audioTrack = body.audioTrack ? { ...body.audioTrack, sourceInfo: prior?.sourceInfo || info(body.audioTrack.source.assetId) } : null; project.revision++; return json(project); }
    if (url.endsWith('/export')) { project.exports.push({ id: 'export-' + project.exports.length, status: 'complete', url: '/api/comfy/environments/env/video/project-exports/test/file', duration: 8, ...body }); project.revision++; return json(project); }
    throw new Error('Unexpected composer request ' + url);
  };
  const client = createVideoComposer({ fetcher, pollMs: 100000, storage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) }, toast: value => toasts.push(value) }); client.mount(f.root); t.after(() => client.unmount());
  const click = (action, value) => { const button = [...f.root.querySelectorAll(`[data-cv-action="${action}"]`)].find(item => value === undefined || item.dataset.value === value); assert.ok(button, action); button.click(); };
  await until(() => multiClip ? f.root.querySelector('[data-cv-action=new-project]')?.disabled === false : !f.root.querySelector('[data-cv-action=refresh]').disabled); return { ...f, client, project, store, calls, click, toasts };
}

test('offline single-video composer imports audio, autosaves an opaque reference and exports with a clear WebP warning', async t => {
  const f = await composerFixture(t, { offline: true }); assert.equal(f.root.querySelector('.cv-workspace').dataset.videoReadonly, 'false'); assert.equal(f.project.timeline.length, 1); assert.equal(f.root.querySelector('.creation-dock [data-cv-action=launcher]').hidden, false); assert.equal(f.root.querySelector('.creation-dock [data-cv-action=export]').disabled, false);
  await pause(750); assert.equal(f.calls.some(call => call.url.endsWith('/save')), false, 'Opening a saved project alone must not create an unrelated autosave');
  const previousRevision = f.project.revision; f.root.querySelector('[data-cva-action=library]').click(); await until(() => f.root.querySelector('[data-cva-asset=music-one]'));
  f.root.querySelector('[data-cva-asset=music-one]').click(); await until(() => f.project.audioTrack?.source.assetId === 'music-one' && f.root.querySelector('[data-cv-storage]').dataset.state === 'saved');
  const saves = f.calls.filter(call => call.url.endsWith('/save')); assert.equal(saves.length, 1); const save = saves[0]; assert.equal(save.body.revision, previousRevision); assert.deepEqual(save.body.audioTrack.source, { kind: 'asset', assetId: 'music-one' }); assert.deepEqual(save.body.audioTrack.sourceInfo, { revision: 'audio-v1' }); assert.equal(save.body.audioTrack.sourceInfo.url, undefined);
  assert.equal(f.project.revision, save.body.revision + 1); assert.deepEqual(f.project.audioTrack.source, save.body.audioTrack.source); assert.deepEqual(f.toasts, []); assert.equal(f.root.querySelector('.creation-dock').textContent.includes('Project saved'), false); assert.match(f.root.querySelector('[data-cv-storage]').title, /Project saved/);
  f.click('export'); await until(() => f.root.querySelector('.cv-export-dialog').open); assert.match(f.root.querySelector('[data-cv-export-help]').textContent, /soundtrack is mixed with the video sound/); const format = f.root.querySelector('[data-cv-export=format]'); format.value = 'webp'; format.dispatchEvent(new f.dom.window.Event('change', { bubbles: true })); assert.match(f.root.querySelector('[data-cv-export-help]').textContent, /cannot contain sound/);
  format.value = 'mp4'; format.dispatchEvent(new f.dom.window.Event('change', { bubbles: true })); f.click('confirm-export'); await until(() => f.calls.some(call => call.url.endsWith('/export'))); assert.equal(f.calls.find(call => call.url.endsWith('/export')).body.revision, save.body.revision + 1); assert.ok(f.project.audioTrack); assert.deepEqual(f.toasts, []);
});

test('opening and refreshing an older single-video manual work leaves stored settings intact until an author edits', async t => {
  let clipSupported = false;
  const settings = { ...defaults, recipeId: 'ltx23', prompt: 'Keep this saved scene.', loras: [{ name: 'legacy-lora.safetensors', strengthModel: .7 }] };
  const f = await composerFixture(t, {
    sceneSettings: settings,
    projectChanges: { saveKind: 'manual', savedAt: '2026-10-01T00:00:00.000Z' },
    fetchOverride: async url => {
      if (!url.endsWith('/video/catalog')) return;
      // Inventory arrives after the work; the loader supplies an omitted weight.
      await pause(60);
      return json({ recipes: [{ ...recipe, loraSupport: { clip: clipSupported } }], options: { memoryModes: [{ id: 'balanced' }] } });
    },
  });
  await pause(750);
  assert.equal(f.calls.filter(call => call.url.endsWith('/save')).length, 0);
  assert.deepEqual(f.project.scenes[0].settings, settings);
  assert.equal(f.project.saveKind, 'manual');
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).recovery['env:project-one'], undefined);

  clipSupported = true;
  f.click('refresh');
  await until(() => !f.root.querySelector('[data-cv-action=refresh]').disabled);
  await pause(750);
  assert.equal(f.calls.filter(call => call.url.endsWith('/save')).length, 0, 'Catalog hydration and refresh are reads');
  assert.deepEqual(f.project.scenes[0].settings, settings);
  assert.equal(f.project.savedAt, '2026-10-01T00:00:00.000Z');

  const input = f.root.querySelector('[data-cv-field=prompt]');
  input.value = 'An intentional new camera movement.';
  input.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  await until(() => f.project.scenes[0].settings.prompt === input.value && f.root.querySelector('[data-cv-storage]').dataset.state === 'saved');
  const saves = f.calls.filter(call => call.url.endsWith('/save'));
  assert.equal(saves.length, 1);
  assert.equal(saves[0].body.revision, 1);
  assert.equal(saves[0].body.saveKind, 'auto');
  assert.equal(saves[0].body.scenes[0].settings.decodingProfileId, 'standard');
  assert.equal(saves[0].body.scenes[0].settings.loras[0].strengthClip, .7);
});

test('soundtrack edits survive quiet refresh and recovery records retain only a pinned source reference', async t => {
  const f = await composerFixture(t, { audioTrack: track() }); const field = f.root.querySelector('[data-cva-field=volumeDb]'); field.focus(); field.value = '-18'; field.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  const saved = JSON.parse(f.store.get('awiw.composer.video.v1')), recovery = saved.recovery['env:project-one']; assert.equal(recovery.audioTrack.volumeDb, -18); assert.deepEqual(recovery.audioTrack.sourceInfo, { revision: 'audio-v1' });
  f.click('refresh'); await until(() => !f.root.querySelector('[data-cv-action=refresh]').disabled); assert.equal(f.root.querySelector('[data-cva-field=volumeDb]').value, '-18'); assert.equal(f.root.querySelector('[data-cva-field=volumeDb]'), field);
  f.client.unmount(); f.client.mount(f.root); await until(() => !f.root.querySelector('[data-cv-action=refresh]').disabled); assert.equal(f.root.querySelector('[data-cva-field=volumeDb]').value, '-18'); assert.match(f.root.querySelector('[data-cva-card]').textContent, /music-one.wav/); assert.equal(f.root.querySelector('[data-cva-track]'), null);
});

test('invalid single-video soundtrack overlap blocks mixed export, while isolated video upscale remains usable', async t => {
  const f = await composerFixture(t, { audioTrack: track({ offset: 12 }) }); f.click('export'); await pause(20); assert.equal(f.root.querySelector('.cv-export-dialog').open, false); assert.equal(f.calls.some(call => call.url.endsWith('/export')), false);
  assert.equal(f.root.querySelector('[data-cv-action=upscale-sequence]'), null);
  f.click('upscale-clip'); await until(() => f.root.querySelector('[data-vu-action=submit]') && !f.root.querySelector('[data-vu-action=submit]').disabled); f.root.querySelector('[data-vu-action=submit]').click(); await until(() => f.calls.some(call => call.url.endsWith('/export')));
  const output = f.calls.find(call => call.url.endsWith('/export')).body; assert.equal(output.target, 'clip'); assert.deepEqual(output.source, { kind: 'asset', assetId: 'video-0' }); assert.equal(output.audioTrack, undefined); assert.equal(f.project.audioTrack.offset, 12);
});

test('archived playback synchronizes the retained soundtrack after each saved clip without enabling audio edits or saving', async t => {
  const f = await composerFixture(t, { audioTrack: track({ originalVolumeDb: -12 }), multiClip: true }), retained = structuredClone(f.project); f.click('archive-play'); await until(() => f.root.querySelector('.cv-stage video') && !f.root.querySelector('.cv-stage video').paused);
  const first = f.root.querySelector('.cv-stage video'), audio = f.root.querySelector('[data-cva-player]'); Object.defineProperty(first, 'duration', { value: 4 }); first.currentTime = 2; first.dispatchEvent(new f.dom.window.Event('timeupdate')); assert.equal(audio.currentTime, 2); assert.ok(first.volume < .3);
  first.currentTime = 4; first.dispatchEvent(new f.dom.window.Event('timeupdate')); await until(() => f.root.querySelector('[data-cv-action=archive-clip][aria-pressed=true]')?.dataset.value === 'clip-1'); const second = f.root.querySelector('.cv-stage video'); second.currentTime = 1; second.dispatchEvent(new f.dom.window.Event('timeupdate')); assert.equal(audio.currentTime, 5); assert.equal(first.volume, 1);
  f.click('archive-play'); assert.equal(audio.paused, true); assert.equal(f.root.querySelector('[data-cv-single-tools]').hidden, true); assert.ok([...f.root.querySelectorAll('[data-cva-card] button,[data-cva-card] input')].every(control => control.disabled)); assert.equal(f.calls.some(call => call.url.endsWith('/save')), false); assert.deepEqual(f.project, retained);
});

test('individual archived clip playback honors its saved trim without advancing or changing the retained work', async t => {
  const timeline = [{...retainedClip(0),trimStart:1,trimEnd:3},{...retainedClip(1),trimStart:.5,trimEnd:2.5}];
  const f = await composerFixture(t,{multiClip:true,projectChanges:{timeline}}), retained = structuredClone(f.project);
  f.click('archive-clip','clip-1');
  const video = f.root.querySelector('.cv-stage video');assert.ok(video);
  Object.defineProperty(video,'duration',{value:4});video.currentTime=0;
  await video.play();assert.equal(video.currentTime,.5);
  video.currentTime=2.5;video.dispatchEvent(new f.dom.window.Event('timeupdate'));
  assert.equal(video.paused,true);
  assert.equal(f.root.querySelector('[data-cv-action=archive-clip][aria-pressed=true]').dataset.value,'clip-1');
  assert.equal(f.calls.some(call=>call.url.endsWith('/save')),false);assert.deepEqual(f.project,retained);
});

test('repeated-source archived placements retain the selected placement name after export and return refresh', async t => {
  const original = retainedClip(0), timeline = [
    {...structuredClone(original),id:'opening',name:'Opening placement',trimStart:.5,trimEnd:2},
    {...structuredClone(original),id:'ending',name:'Ending placement',trimStart:2,trimEnd:4},
  ];
  const f = await composerFixture(t,{multiClip:true,projectChanges:{timeline}});
  f.click('archive-clip','ending');
  const assertSelected = () => {
    assert.equal(f.root.querySelector('[data-cv-action=archive-clip][aria-pressed=true]').dataset.value,'ending');
    assert.equal(f.root.querySelector('[data-cv-preview-name]').textContent,'Ending placement');
  };
  assertSelected();
  f.click('export');await until(()=>f.root.querySelector('.cv-export-dialog').open);
  f.click('confirm-export');await until(()=>f.calls.some(call=>call.url.endsWith('/export'))&&!f.root.querySelector('.cv-export-dialog').open);
  assertSelected();assert.equal(f.calls.find(call=>call.url.endsWith('/export')).body.target,'sequence');
  f.client.unmount();f.client.mount(f.root);
  await until(()=>f.root.querySelector('[data-cv-action=new-project]')?.disabled===false);
  assertSelected();assert.deepEqual(f.project.timeline,timeline);
  assert.equal(f.calls.some(call=>call.url.endsWith('/save')),false);
});

test('single-video sound labels distinguish its mixed preview from the unchanged download', async t => {
  const f = await composerFixture(t, { audioTrack: track() }); assert.equal(f.root.querySelector('.cv-result-audio').textContent, 'Video sound + soundtrack'); assert.match(f.root.querySelector('[data-cva-export-note]').textContent, /Video download keeps its original sound/);
  f.root.querySelector('[data-cva-action=remove]').click(); assert.equal(f.root.querySelector('.cv-result-audio').textContent, 'Includes audio'); assert.equal(f.root.querySelector('[data-cva-export-note]'), null);
});
