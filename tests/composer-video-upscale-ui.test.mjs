import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createVideoUpscale } from '../src/composer-video-upscale.js';
import { setLocale } from '../src/i18n.js';

const source = (id = 'take') => ({ kind: 'job', promptId: id, fileIndex: 0 });
const clip = (name = 'First clip', extra = {}) => ({ source: source(), name, sourceInfo: { width: 640, height: 384, fps: 24, hasAudio: true, revision: 'media1' }, ...extra });
const context = extra => ({ environmentId: 'env', projectId: 'project', revision: 3, disabled: false, autoReleaseMemory: true, timeline: [clip()], preview: clip('Preview clip'), ...extra });
const catalog = extra => ({ ready: true, engines: [{ id: 'seedvr2', name: 'SeedVR2', ready: true, missingNodes: [], models: ['seedvr2.safetensors', 'seedvr2-alt.safetensors'], vaes: ['seedvr2_vae.safetensors'], defaults: { model: 'seedvr2.safetensors', vae: 'seedvr2_vae.safetensors' }, limits: { maxSide: 2048, maxPixels: 2097152, maxFps: 60, windowFrames: 9, scales: [2] } }], ...extra });
const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
async function until(check) { for (let n = 0; n < 100; n++) { if (check()) return; await pause(10); } assert.fail('Upscale dialog did not settle.'); }
function fixture(t, options = {}) {
  const dom = new JSDOM('<button id="open">AI upscale</button><div id="root"></div>', { url: 'http://localhost:4173' });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new dom.window.Event('close')); };
  const root = dom.window.document.querySelector('#root'), opener = dom.window.document.querySelector('#open'), calls = [], submissions = [],navigation=[];
  const dialog = createVideoUpscale({ fetcher: async (url, init) => { calls.push({ url, init }); return options.fetcher ? options.fetcher(url, init) : json(options.catalog || catalog()); },
    onSubmit: options.onSubmit || (payload => { submissions.push(payload); return true; }),navigate:(...args)=>navigation.push(args) });
  opener.focus(); dialog.open({ host: root, context: options.context || context() });
  const click = action => { const node = root.querySelector(`[data-vu-action="${action}"]`); assert.ok(node, action); node.click(); };
  const selectTarget = value => { const input = root.querySelector(`[data-vu-target="${value}"]`); input.checked = true; input.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  const select = (field, value) => { const node = root.querySelector(`[data-vu-field="${field}"]`); node.value = value; node.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  t.after(() => { dialog.destroy(); dom.window.close(); setLocale('en'); });
  return { dialog, root, opener, dom, calls, submissions,navigation, click, selectTarget, select };
}

test('missing SeedVR2 files open their exact Model Hub bundle for the current execution without exporting',async t=>{
 const f=fixture(t,{context:context({executionEnvironmentId:'running'}),catalog:catalog({ready:false,engines:[{id:'seedvr2',ready:false,models:[],vaes:[],missingNodes:[]}]})});
 await until(()=>!f.root.querySelector('[data-vu-action=refresh]').disabled);
 assert.equal(f.root.querySelector('[data-vu-action=hub]').hidden,false);f.click('hub');
 assert.deepEqual(f.navigation,[['comfy','model-hub?environmentId=running&bundle=seedvr2-core&returnTo=composer%2Fvideo']]);
 assert.equal(f.root.querySelector('dialog'),null);assert.equal(f.submissions.length,0);assert.equal(f.calls.length,1);
});

test('upscale opens a review for the full timeline by default and submits only the explicit 2x MP4 request', async t => {
  const f = fixture(t); await until(() => !f.root.querySelector('[data-vu-action=submit]').disabled);
  assert.equal(f.root.querySelector('[data-vu-target=sequence]').checked, true);
  assert.match(f.root.querySelector('[data-vu-dimensions]').textContent, /640 × 384 → 1280 × 768/);
  assert.match(f.root.textContent, /windows of 9 frames/); assert.match(f.root.textContent, /frame rate and audio/); assert.match(f.root.textContent, /Track the new MP4 in Exports/);
  assert.equal(f.submissions.length, 0); assert.equal(f.calls[0].url, '/api/comfy/environments/env/video/upscale/catalog');
  assert.ok(f.calls.every(call => !call.init.method)); f.click('submit'); await until(() => f.root.querySelector('dialog') === null);
  assert.deepEqual(f.submissions, [{ target: 'sequence', upscale: { engine: 'seedvr2', model: 'seedvr2.safetensors', vae: 'seedvr2_vae.safetensors', scale: 2 }, format: 'mp4' }]);
  assert.equal(f.dom.window.document.activeElement, f.opener);
});

test('single-video upscale explains source-only and saved mixed output while retaining the existing export targets', async t => {
  const f = fixture(t,{context:context({singleVideo:true})});
  await until(()=>!f.root.querySelector('[data-vu-action=submit]').disabled);
  assert.equal(f.root.querySelector('[data-vu-sequence-label]').textContent,'Video with trim and soundtrack');
  assert.equal(f.root.querySelector('[data-vu-clip-label]').textContent,'Selected video');
  assert.match(f.root.querySelector('[data-vu-sequence-help]').textContent,/saved video range and soundtrack/);
  assert.match(f.root.querySelector('[data-vu-clip-help]').textContent,/trim and original audio/);
  assert.doesNotMatch(f.root.querySelector('.cv-upscale-targets').textContent,/timeline|clips, in order/i);
  f.click('submit');await until(()=>f.submissions.length===1);
  assert.deepEqual(f.submissions,[{target:'sequence',upscale:{engine:'seedvr2',model:'seedvr2.safetensors',vae:'seedvr2_vae.safetensors',scale:2},format:'mp4'}]);
});

test('single-video upscale disables mixed output without a saved video range and keeps source-only export available', async t => {
  const f = fixture(t,{context:context({singleVideo:true,timeline:[]})});
  await until(()=>!f.root.querySelector('[data-vu-action=submit]').disabled);
  assert.equal(f.root.querySelector('[data-vu-target=sequence]').disabled,true);
  assert.equal(f.root.querySelector('[data-vu-target=clip]').checked,true);
  assert.match(f.root.querySelector('[data-vu-sequence-help]').textContent,/No saved video range/);
  f.click('submit');await until(()=>f.submissions.length===1);
  assert.equal(f.submissions[0].target,'clip');assert.equal(f.submissions[0].source,undefined);
});

test('single-video target wording follows context updates and Korean labels without changing the shared sequence mode', async t => {
  setLocale('ko');const f = fixture(t,{context:context({singleVideo:true})});
  await until(()=>!f.root.querySelector('[data-vu-action=submit]').disabled);
  assert.equal(f.root.querySelector('[data-vu-sequence-label]').textContent,'자르기·오디오를 적용한 영상');
  assert.equal(f.root.querySelector('[data-vu-clip-label]').textContent,'선택한 영상');
  assert.doesNotMatch(f.root.querySelector('.cv-upscale-targets').textContent,/타임라인|클립/);
  f.dialog.setContext(context());
  assert.equal(f.root.querySelector('[data-vu-sequence-label]').textContent,'타임라인 전체');
  assert.equal(f.root.querySelector('[data-vu-clip-label]').textContent,'미리보기 클립');
  assert.equal(f.submissions.length,0);
});

test('upscale catalog follows the running engine separately from the project owner and closes a stale review',async t=>{
  const f=fixture(t,{context:context({executionEnvironmentId:'running'})});await until(()=>!f.root.querySelector('[data-vu-action=submit]').disabled);
  assert.equal(f.calls[0].url,'/api/comfy/environments/running/video/upscale/catalog');assert.equal(f.submissions.length,0);
  f.dialog.setContext(context({executionEnvironmentId:'another'}));assert.equal(f.root.querySelector('dialog'),null);assert.equal(f.submissions.length,0);
});

test('an imported preview without a timeline defaults to clip and advanced model choices remain installed choices', async t => {
  const imported = clip('Downloaded video', { source: { kind: 'asset', assetId: 'video_asset' }, sourceInfo: { width: 512, height: 512 } });
  const f = fixture(t, { context: context({ timeline: [], preview: imported, autoReleaseMemory: false }) });
  await until(() => !f.root.querySelector('[data-vu-action=submit]').disabled);
  assert.equal(f.root.querySelector('[data-vu-target=clip]').checked, true); assert.equal(f.root.querySelector('[data-vu-target=sequence]').disabled, true);
  assert.match(f.root.textContent, /512 × 512 → 1024 × 1024/); assert.match(f.root.textContent, /Auto release is off/);
  f.root.querySelector('[data-vu-models]').open = true; const modelField = f.root.querySelector('[data-vu-field=model]'); modelField.focus();
  f.select('model', 'seedvr2-alt.safetensors'); assert.equal(f.root.querySelector('[data-vu-field=model]'), modelField); assert.equal(f.dom.window.document.activeElement, modelField);
  f.click('refresh'); await until(() => !f.root.querySelector('[data-vu-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-vu-field=model]').value, 'seedvr2-alt.safetensors'); f.click('submit'); await until(() => f.submissions.length === 1);
  assert.equal(f.submissions[0].target, 'clip'); assert.equal(f.submissions[0].upscale.model, 'seedvr2-alt.safetensors');
  assert.equal(f.submissions[0].source, undefined, 'Composer owns the captured source identity and revision.');
});

test('2x size limits cover every sequence clip and changing to a smaller preview clears the reason', async t => {
  const f = fixture(t, { context: context({ timeline: [clip(), clip('Large second clip', { sourceInfo: { width: 1000, height: 800 } })] }) });
  await until(() => f.root.textContent.includes('Large second clip (2000 × 1600)'));
  assert.equal(f.root.querySelector('[data-vu-action=submit]').disabled, true); assert.equal(f.root.querySelector('[data-vu-mixed]').hidden, false);
  f.click('submit'); assert.equal(f.submissions.length, 0); f.selectTarget('clip');
  assert.equal(f.root.querySelector('[data-vu-action=submit]').disabled, false); assert.equal(f.root.querySelector('[data-vu-error]').hidden, true);
  f.dialog.setContext(context({ timeline: [clip()], preview: clip('Very wide preview', { sourceInfo: { width: 1200, height: 200 } }) }));
  assert.match(f.root.textContent, /Very wide preview/); assert.equal(f.root.querySelector('[data-vu-action=submit]').disabled, true);
});

test('high-frame-rate sources cannot silently convert to the engine limit', async t => {
  const fast = clip('120 FPS clip', { sourceInfo: { width: 320, height: 192, fps: 120 } });
  const f = fixture(t, { context: context({ timeline: [clip(), fast], preview: clip('24 FPS clip') }) });
  await until(() => f.root.textContent.includes('supports up to 60 FPS'));
  assert.equal(f.root.querySelector('[data-vu-action=submit]').disabled, true);
  f.click('submit'); assert.equal(f.submissions.length, 0);
  f.selectTarget('clip'); assert.equal(f.root.querySelector('[data-vu-action=submit]').disabled, false);
  f.dialog.setContext(context({ timeline: [], preview: fast }));
  assert.equal(f.root.querySelector('[data-vu-action=submit]').disabled, true);
  assert.match(f.root.textContent, /120 FPS clip uses 120 FPS/);
});

test('unavailable nodes and failed catalog requests show a retry path without executing exports or HTML', async t => {
  let read = 0;
  const f = fixture(t, { fetcher: async () => {
    if (++read === 1) return json({ error: { message: 'ComfyUI is not running.' } }, 409);
    if (read === 2) return json(catalog({ ready: false, reason: '<script>Install SeedVR2</script>', engines: [{ ...catalog().engines[0], ready: false, missingNodes: ['SeedVR2VideoUpscaler'], models: [], vaes: [] }] }));
    return json(catalog());
  } });
  await until(() => f.root.textContent.includes('ComfyUI is not running.')); assert.equal(f.root.querySelector('[data-vu-action=submit]').disabled, true);
  f.click('refresh'); await until(() => f.root.textContent.includes('Missing ComfyUI nodes'));
  assert.equal(f.root.querySelector('script'), null); assert.match(f.root.querySelector('[data-vu-error]').textContent, /<script>/);
  assert.equal(f.root.querySelector('[data-vu-action=submit]').disabled, true); assert.equal(f.submissions.length, 0);
  f.click('refresh'); await until(() => !f.root.querySelector('[data-vu-action=submit]').disabled); assert.equal(f.submissions.length, 0);
});

test('closing or changing project revision aborts stale catalog data and prevents late state from reopening a dialog', async t => {
  let resolve;
  const f = fixture(t, { fetcher: async () => new Promise(done => resolve = done) });
  const request = f.calls[0]; f.dialog.setContext(context({ revision: 4 })); assert.equal(request.init.signal.aborted, true);
  assert.equal(f.root.querySelector('dialog'), null); resolve(json(catalog())); await pause(20); assert.equal(f.root.querySelector('dialog'), null);
  f.opener.focus(); f.dialog.open({ host: f.root, context: context({ environmentId: '' }) });
  assert.match(f.root.textContent, /Choose a ComfyUI environment/); assert.equal(f.calls.length, 1);
  const cancel = new f.dom.window.Event('cancel', { cancelable: true }); f.root.querySelector('dialog').dispatchEvent(cancel);
  assert.equal(cancel.defaultPrevented, true); assert.equal(f.dom.window.document.activeElement, f.opener);
});

test('submit errors remain retryable, block accidental close while starting and keep progress ownership in composer', async t => {
  let attempts = 0, release;
  const f = fixture(t, { onSubmit: async () => { if (++attempts === 1) throw new Error('Source changed. Refresh the clip.'); return new Promise(resolve => release = resolve); } });
  await until(() => !f.root.querySelector('[data-vu-action=submit]').disabled); f.click('submit');
  await until(() => f.root.textContent.includes('Source changed.')); assert.equal(f.root.querySelector('[data-vu-action=submit]').disabled, false);
  f.click('submit'); await until(() => release); assert.equal(f.root.querySelector('[data-vu-action=close]').disabled, true);
  f.root.querySelector('dialog').dispatchEvent(new f.dom.window.Event('cancel', { cancelable: true })); assert.ok(f.root.querySelector('dialog').open);
  release(true); await until(() => !f.root.querySelector('dialog')); assert.equal(attempts, 2);
});

test('same-project busy updates disable submission, and backdrop clicks restore focus', async t => {
  const f = fixture(t); await until(() => !f.root.querySelector('[data-vu-action=submit]').disabled);
  f.dialog.setContext(context({ disabled: true, disabledReason: 'Project is saving.' }));
  assert.equal(f.root.querySelector('[data-vu-action=submit]').disabled, true); assert.match(f.root.textContent, /Project is saving/);
  f.dialog.setContext(context()); assert.equal(f.root.querySelector('[data-vu-action=submit]').disabled, false);
  const modal = f.root.querySelector('dialog'); modal.getBoundingClientRect = () => ({ left: 20, right: 500, top: 20, bottom: 500 });
  modal.dispatchEvent(new f.dom.window.MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 }));
  assert.equal(f.root.querySelector('dialog'), null); assert.equal(f.dom.window.document.activeElement, f.opener); assert.equal(f.submissions.length, 0);
});

test('Korean modal explains source, temporal processing, memory and missing selection without invented dimensions', async t => {
  setLocale('ko'); const f = fixture(t, { context: context({ timeline: [], preview: clip('기존 영상', { sourceInfo: {} }) }) });
  await until(() => !f.root.querySelector('[data-vu-action=submit]').disabled);
  assert.match(f.root.textContent, /AI 영상 업스케일/); assert.match(f.root.textContent, /인접한 프레임/); assert.match(f.root.textContent, /프레임 9개씩/);
  assert.match(f.root.querySelector('[data-vu-dimensions]').textContent, /원본 해상도를 확인/);
  f.dialog.setContext(context({ timeline: [], preview: null })); assert.equal(f.root.querySelector('[data-vu-action=submit]').disabled, true);
  assert.match(f.root.textContent, /완성된 영상을 먼저 미리보기/);
});


test('upscale renders Korean catalog blockers and preserves exact missing node names', async t => {
  setLocale('ko');
  const f=fixture(t,{catalog:catalog({ready:false,reason:'Update ComfyUI for compatible native video restoration nodes: SeedVR2Preprocess.',reasonCode:'videoUpscaleNodes',reasonValues:{nodes:['SeedVR2Preprocess']},engines:[{id:'seedvr2',ready:false,missingNodes:['SeedVR2Preprocess'],models:[],vaes:[]}]})});
  await until(()=>f.root.querySelector('[data-vu-error]').textContent.includes('SeedVR2Preprocess'));
  assert.match(f.root.querySelector('[data-vu-error]').textContent,/영상 복원 노드.*업데이트.*SeedVR2Preprocess/);
  assert.equal(f.root.querySelector('[data-vu-action=submit]').disabled,true);
  assert.equal(f.submissions.length,0);
});
