import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { completedVideoDurationMs, createVideoComposer, restoreVideoDraft, safeVideoMediaUrl, videoFrameCount } from '../src/composer-video.js';

const models = { primary: 'LTX/ltx-2.3-dev.safetensors', secondary: '', textEncoder: 'gemma.safetensors', projection: 'projection.safetensors', vae: 'ltx-vae.safetensors' };
const recipe = { id: 'ltx23', name: 'LTX 2.3', available: true, modes: ['text', 'image'], models: { primary: [models.primary, 'unrelated-image.safetensors'], secondary: [], textEncoders: [models.textEncoder], projections: [models.projection], vaes: [models.vae] }, suggestedModels: [models.primary], defaults: { width: 640, height: 384, frames: 49, fps: 24, steps: 20, cfg: 3, models }, limits: { width: { min: 256, max: 1280, step: 32 }, height: { min: 256, max: 1280, step: 32 }, frames: { min: 9, max: 241, step: 8, offset: 1 }, fps: { min: 8, max: 60 }, steps: { min: 2, max: 60 }, cfg: { min: 1, max: 10 } } };
async function until(check) { for (let i = 0; i < 180; i++) { if (check()) return; await pause(10); } assert.fail('Video UI did not settle'); }
async function fixture(t, { saved, offline = false, catalog = {}, fetchOverride, storageAvailable = true } = {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost:4173' }), original = {};
  for (const key of ['document', 'window', 'AbortController', 'DOMException', 'FileReader']) { original[key] = Object.getOwnPropertyDescriptor(globalThis, key); Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] }); }
  const store = new Map(saved ? [['awiw.composer.video.v1', JSON.stringify(saved)]] : []), calls = [], navigation = [], workflows = [],toasts=[];
  let mediaRevision=1;let jobs = [], environments = [{ id: 'env', name: 'My Comfy', root: 'C:/Comfy' }],projects=[];
  const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
  const sourceInfo=source=>source.kind==='asset'?{duration:4,width:640,height:360,fps:24,filename:'import.mp4',mimeType:'video/mp4',revision:'v'+mediaRevision,url:'/api/comfy/environments/env/video/project-sources/asset/'+source.assetId+'/file?revision=v'+mediaRevision}:(()=>{const job=jobs.find(item=>item.promptId===source.promptId),file=job?.files?.[source.fileIndex||0];return {...file,duration:file?.duration||file?.durationSeconds||4,width:file?.width||job?.settings?.width||640,height:file?.height||job?.settings?.height||384,fps:job?.settings?.fps||24};})();
  const fetcher = async (url, options = {}) => {
    calls.push({ url, body: options.body ? JSON.parse(options.body) : undefined, signal: options.signal });
    const overridden = await fetchOverride?.(url, options); if (overridden) return overridden;
    if (url.endsWith('/environments')) return json({ items: environments });
    if (url.endsWith('/catalog')) return offline ? json({ error: { message: 'ComfyUI is offline' } }, 409) : json({ recipes: [recipe], options: { memoryModes: [{ id: 'balanced' }, { id: 'conservative' }] }, recommendation: { memoryMode: 'balanced', gpuName: 'Test GPU', vramBytes: 24 * 1024 ** 3, ramBytes: 64 * 1024 ** 3, message: 'Begin with a short clip.' }, ...catalog });
    if(url.endsWith('/projects')){
      const env=decodeURIComponent(url.match(/\/environments\/([^/]+)/)[1]);if(!options.body)return json({items:projects.filter(item=>item.environmentId===env)});const body=JSON.parse(options.body),project={id:'project-'+(projects.length+1),environmentId:env,name:body.name||'Video project '+(projects.length+1),autoReleaseMemory:body.autoReleaseMemory!==false,revision:1,scenes:[{id:'scene-first-'+(projects.length+1),name:'Scene 1',settings:body.draft,random:body.random!==false,continuation:null,selectedCandidateId:'',trimStart:0,trimEnd:null,candidates:[]}],clips:[],timeline:[],clipNames:[],hiddenJobIds:[],run:null,exports:[]};projects.push(project);return json(project,201);
    }
    const projectMatch=/\/projects\/(project-\d+)(?:\/(save|generate|stop|export|takes\/remove))?$/.exec(url);
    if(projectMatch){const project=projects.find(item=>item.id===projectMatch[1]);assert.ok(project);const body=options.body?JSON.parse(options.body):{};
      if(projectMatch[2]==='save'){if(body.revision!==project.revision)return json({error:{message:'Project revision conflict'}},409);project.name=body.name;project.autoReleaseMemory=body.autoReleaseMemory!==false;project.scenes=body.scenes.map(item=>({...item,candidates:project.scenes.find(row=>row.id===item.id)?.candidates||[]}));const prior=[...project.clips,...project.timeline],resolveInfo=item=>!item.refreshSource&&(prior.find(row=>row.id===item.id)?.sourceInfo||prior.find(row=>row.sourceInfo?.revision&&row.sourceInfo.revision===item.sourceInfo?.revision)?.sourceInfo)||sourceInfo(item.source);const clips=(body.clips||[]).map(({refreshSource,...item})=>({...item,sourceInfo:resolveInfo({...item,refreshSource})}));project.timeline=(body.timeline||[]).map(item=>({...item,sourceInfo:resolveInfo(item)}));project.clips=clips;project.clipNames=body.clipNames||project.clipNames;project.hiddenJobIds=body.hiddenJobIds||project.hiddenJobIds;for(const item of [...project.clips,...project.timeline]){const alias=project.clipNames.find(alias=>JSON.stringify(alias.source)===JSON.stringify(item.source));if(alias)item.name=alias.name;}project.revision++;}
      if(projectMatch[2]==='generate'){const item=project.scenes.find(item=>item.id===body.sceneIds[0]),job={promptId:'video-1',name:'LTX 2.3',createdAt:new Date().toISOString(),status:'queued',settings:structuredClone(item.settings),files:[],graph:{nodes:[],links:[]}};jobs=[job];item.candidates.push(job);item.selectedCandidateId=job.promptId;project.run={id:'run1',status:'running',sceneIds:body.sceneIds,currentSceneId:item.id};project.revision++;}
      if(projectMatch[2]==='stop'){jobs=jobs.map(item=>({...item,status:'canceled'}));project.run.status='interrupted';project.revision++;}
      if(projectMatch[2]==='export'){project.exports.push({id:'export1',status:'complete',url:'/api/comfy/environments/env/video/project-exports/export1/file',duration:3,...body});project.revision++;}
      if(projectMatch[2]==='takes/remove'){
        if(body.revision!==project.revision)return json({error:{message:'Project revision conflict'}},409);
        const scene=project.scenes.find(item=>item.id===body.sceneId);assert.ok(scene);scene.candidates=scene.candidates.filter(item=>item.promptId!==body.promptId);project.hiddenJobIds=[...new Set([...project.hiddenJobIds,body.promptId])];
        if(scene.selectedCandidateId===body.promptId){scene.selectedCandidateId=scene.candidates.findLast(item=>item.status==='complete')?.promptId||scene.candidates.at(-1)?.promptId||'';scene.trimStart=0;scene.trimEnd=null;}project.revision++;
      }
      project.scenes=project.scenes.map(item=>({...item,candidates:item.candidates.map(candidate=>jobs.find(job=>job.promptId===candidate.promptId)||candidate)}));return json(project);
    }
    if (url.endsWith('/jobs')) return json({ items: jobs });
    if (url.includes('/jobs/')) return json(jobs.find(item => url.endsWith('/' + item.promptId)));
    if (url.endsWith('/generate')) { const { settings } = JSON.parse(options.body); const job = { promptId: 'video-1', name: 'LTX 2.3', createdAt: new Date().toISOString(), status: 'queued', settings, files: [], graph: { nodes: [], links: [] } }; jobs = [job]; return json({ job, prompt_id: job.promptId }, 202); }
    if (url.endsWith('/cancel')) { jobs = jobs.map(item => item.promptId === JSON.parse(options.body).promptId ? { ...item, status: 'canceled' } : item); return json({ requested: true }); }
    if (url.endsWith('/sources')) return json({ id: 'source-1', name: 'Starting image.png', width: 1024, height: 768, url: '/api/comfy/environments/env/video/sources/source-1/file' });
    if (url.endsWith('/runtime/start')) return json({ runtime: { state: 'starting' } }, 202);
    if(url.endsWith('/memory/release'))return json({requested:true,reason:'requested'});
    throw new Error('Unexpected Video request: ' + url);
  };
  const client = createVideoComposer({ fetcher, storage: storageAvailable ? { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) } : null, pollMs: 100000, toast:value=>toasts.push(value),navigate: (...args) => navigation.push(args), openWorkflow: value => workflows.push(value) });
  const root = dom.window.document.querySelector('#root'); client.mount(root);
  t.after(() => { client.unmount(); dom.window.close(); for (const key of Object.keys(original)) { if (original[key]) Object.defineProperty(globalThis, key, original[key]); else delete globalThis[key]; } });
  const input = (key, value) => { const field = root.querySelector(`[data-cv-field="${key}"]`); assert.ok(field, key); if (field.type === 'checkbox') field.checked = value; else field.value = value; field.dispatchEvent(new dom.window.Event(field.tagName === 'SELECT' || field.type === 'checkbox' ? 'change' : 'input', { bubbles: true })); };
  const click = (action, value) => { if(action==='scene'){const field=root.querySelector('[data-cv-generation]');field.value=value;field.dispatchEvent(new dom.window.Event('change',{bubbles:true}));return;}const control = [...root.querySelectorAll(`[data-cv-action="${action}"]`)].find(item => value === undefined || item.dataset.value === value); assert.ok(control, action); control.click(); };
  await until(() => !root.querySelector('[data-cv-action=refresh]').disabled);
  return { client, root, dom, calls, store, navigation, workflows,toasts, input, click, jobs: () => jobs,project:()=>projects[0],projects:()=>projects,setJobs: value => { jobs = value; }, setEnvironments: value => { environments = value; },setMediaRevision:value=>{mediaRevision=value;} };
}

test('Video restores only its known draft fields and never accepts executable media URLs', () => {
  const draft = restoreVideoDraft({ recipeId: 'ltx23', prompt: 'A scene', width: NaN, sourceId: 'source', memoryMode: 'bogus', models: { primary: 'custom.safetensors', unknown: 'discard' }, output: { folder: 'Scenes', embedWorkflow: false }, random: false });
  assert.equal(draft.width, 640); assert.equal(draft.memoryMode, 'balanced'); assert.equal(draft.models.unknown, undefined); assert.equal(draft.random, undefined); assert.equal(draft.output.embedWorkflow, false);
  for (const value of ['https://outside/video.mp4', '//example/video.mp4', 'javascript:alert(1)', '/api/comfy/\\evil', '/api/comfy/\nfile']) assert.equal(safeVideoMediaUrl(value), '');
  assert.equal(safeVideoMediaUrl('/api/comfy/environments/a/output?promptId=b&index=0'), '/api/comfy/environments/a/output?promptId=b&index=0');
});

test('duration rounds to valid model frame counts and respects the cap', () => {
  assert.equal(videoFrameCount(5, 16, { frameStep: 4, frameOffset: 1, minFrames: 9, maxFrames: 241 }), 81);
  assert.equal(videoFrameCount(3, 24, { frameStep: 8, frameOffset: 1, minFrames: 9, maxFrames: 241 }), 73);
  assert.equal(videoFrameCount(1000, 60, { frameStep: 8, maxFrames: 241 }), 241);
  assert.equal(videoFrameCount(NaN, 24), 9);
});

test('Video generates in background, cancels the exact job and restores its settings without replacing the next draft during polling', async t => {
  const f = await fixture(t);
  f.input('prompt', 'A paper bird unfolds and flies.'); f.input('random', false); f.input('seed', 123); f.input('duration', 3);
  f.root.querySelector('button[type=submit]').click(); await until(() => f.root.querySelector('[data-cv-action=stop]'));
  const settings = f.jobs()[0].settings;
  assert.equal(settings.seed, 123); assert.equal(settings.frames, 73); assert.equal(settings.models.primary, models.primary); assert.equal(settings.sourceId, '');
  f.click('stop-project'); await until(() => f.root.textContent.includes('Canceled'));
  assert.deepEqual(f.calls.find(item => item.url.endsWith('/stop')).body, {});
  f.input('prompt', 'Next draft'); const prompt = f.root.querySelector('[data-cv-field=prompt]');
  assert.equal(f.root.querySelector('[data-cv-field=prompt]'), prompt); assert.equal(prompt.value, 'Next draft');
  f.click('reuse'); await until(() => f.root.querySelector('[data-cv-field=prompt]').value === 'A paper bird unfolds and flies.'); assert.equal(f.root.querySelector('[data-cv-field=random]').checked, false);
  f.click('workflow'); assert.equal(f.workflows[0].format, 'comfy-ui'); assert.equal(f.workflows[0].environmentId, 'env');
  assert.ok(!f.root.querySelector('.cv-editing-grid').contains(f.root.querySelector('button[type=submit]')));
});

test('custom model suggestions are never silently selected and missing selections remain visible', async t => {
  const custom = { ...recipe, setupRequired: true, defaults: { ...recipe.defaults, models: { ...models, primary: '' } } };
  const f = await fixture(t, { catalog: { recipes: [custom] } });
  const primary = f.root.querySelector('[data-cv-field="models.primary"]');
  assert.equal(primary.value, ''); assert.equal(primary.closest('details').open, true); assert.equal(f.root.querySelector('button[type=submit]').disabled, true);
  assert.equal(primary.querySelectorAll('optgroup').length, 2);
  assert.ok(f.root.querySelector('[data-cv-field=recipeId] optgroup').label.includes('Choose model files'));
  f.input('models.primary', models.primary); assert.equal(f.root.querySelector('button[type=submit]').disabled, false);
  assert.equal(f.calls.filter(item => item.url.endsWith('/generate')).length, 0);
});

test('offline Video keeps its independent prompt draft and starts the saved launcher preset', async t => {
  const f = await fixture(t, { offline: true, saved: { environmentId: 'env', draft: { prompt: 'Keep this video draft', recipeId: 'ltx23' } } });
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value, 'Keep this video draft'); assert.equal(f.root.querySelector('button[type=submit]').disabled, true);
  f.click('start'); await until(() => f.calls.some(item => item.url.endsWith('/runtime/start')));
  assert.deepEqual(f.calls.find(item => item.url.endsWith('/runtime/start')).body, {});
  assert.equal(f.calls.filter(item => item.url.endsWith('/generate')).length, 0); assert.equal(f.store.has('awiw.composer.image.v1'), false);
});

test('I2V rehydrates a persistent source and gallery handoff never starts generation', async t => {
  const f = await fixture(t, { saved: { environmentId: 'env', draft: { ...recipe.defaults, recipeId: 'ltx23', mode: 'image', sourceId: 'existing-source', prompt: 'A breeze' } } });
  assert.deepEqual(f.calls.find(item => item.url.endsWith('/sources')).body, { sourceId: 'existing-source' });
  assert.ok(f.root.querySelector('.cv-source img')); assert.equal(f.root.querySelector('button[type=submit]').disabled, false);
  f.click('remove-image'); assert.equal(f.root.querySelector('button[type=submit]').disabled, true);
  assert.equal(f.client.openImage({ assetId: 'image-local', environmentId: 'env' }), true);
  await until(() => f.root.querySelector('.cv-source img'));
  assert.deepEqual(f.calls.filter(item => item.url.endsWith('/sources')).at(-1).body, { assetId: 'image-local' });
  assert.deepEqual(f.navigation.at(-1), ['composer', 'video']);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value, 'A breeze');
  assert.equal(f.calls.filter(item => item.url.endsWith('/generate')).length, 0);
});

test('starting image upload is environment-scoped and only the opaque source id is persisted', async t => {
  const f = await fixture(t); f.input('prompt', 'The leaves sway'); f.input('mode', 'image');
  const input = f.root.querySelector('[data-cv-upload]'), file = new f.dom.window.File(['image bytes'], 'reference.png', { type: 'image/png' });
  Object.defineProperty(input, 'files', { value: [file] }); input.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  await until(() => f.root.querySelector('.cv-source img'));
  const call = f.calls.find(item => item.url.endsWith('/sources'));
  assert.equal(call.url, '/api/comfy/environments/env/video/sources'); assert.equal(call.body.name, 'reference.png'); assert.match(call.body.dataUrl, /^data:image\/png;base64,/);
  const saved = f.store.get('awiw.composer.video.v1'); assert.ok(!saved.includes('base64')); assert.equal(JSON.parse(saved).draft.sourceId, 'source-1');
  f.input('random', false); f.root.querySelector('button[type=submit]').click(); await until(() => f.calls.some(item => item.url.endsWith('/generate')));
  assert.equal(f.jobs()[0].settings.sourceId, 'source-1');
});

test('unsupported or oversized image input cannot create a source', async t => {
  const f = await fixture(t); f.input('mode', 'image');
  let input = f.root.querySelector('[data-cv-upload]');
  Object.defineProperty(input, 'files', { value: [new f.dom.window.File(['text'], 'bad.txt', { type: 'text/plain' })] }); input.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  await until(() => f.root.textContent.includes('Choose a PNG'));
  input = f.root.querySelector('[data-cv-upload]');
  Object.defineProperty(input, 'files', { value: [{ name: 'large.png', type: 'image/png', size: 16 * 1024 * 1024 + 1 }] }); input.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  await until(() => f.root.textContent.includes('smaller than 16 MB'));
  assert.equal(f.calls.filter(item => item.url.endsWith('/sources')).length, 0); assert.equal(f.root.querySelector('button[type=submit]').disabled, true);
});

test('Wan duration uses its own four-frame interval and no source means no submission', async t => {
  const wan = { ...recipe, id: 'wan22-i2v', name: 'Wan 2.2', modes: ['image'], defaults: { ...recipe.defaults, fps: 16, models: { ...models, secondary: 'wan-low.safetensors', projection: '' } }, models: { ...recipe.models, secondary: ['wan-low.safetensors'], projections: [] }, limits: { ...recipe.limits, width: { min: 256, max: 1280, step: 16 }, frames: { min: 9, max: 241, step: 4, offset: 1 } } };
  const f = await fixture(t, { catalog: { recipes: [wan] } }); f.input('duration', 4.25);
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.frames, 69); assert.equal(f.root.querySelector('[data-cv-field=width]').step, '16');
  assert.equal(f.root.querySelector('button[type=submit]').disabled, true); assert.ok(f.root.querySelector('[data-cv-action=choose-image]'));
});

test('polling preserves the attached video, playback position, actions and form focus', async t => {
  const f = await fixture(t), now = new Date().toISOString();
  const complete = { promptId: 'finished', name: 'Finished video', createdAt: now, status: 'complete', settings: { ...recipe.defaults, recipeId: 'ltx23', prompt: 'Previous scene' }, graph: { nodes: [] }, files: [{ filename: 'scene.mp4', url: '/api/comfy/environments/env/output?promptId=finished&index=0' }] };
  const running = { promptId: 'active', name: 'Next video', createdAt: now, status: 'running', progress: { node: { value: 1, max: 20 } }, files: [] };
  f.setJobs([complete, running]); f.click('refresh'); await until(() => f.root.querySelector('[data-cv-action=select-job]'));f.click('select-job','finished');await until(() => f.root.querySelector('.cv-stage video'));
  const video = f.root.querySelector('.cv-stage video'), stage = video.parentElement, reuse = f.root.querySelector('[data-cv-action=reuse]'); video.currentTime = 1.2;
  f.setJobs([complete, { ...running, progress: { node: { value: 9, max: 20 } } }]); f.click('refresh'); await until(() => f.root.querySelector('progress')?.value === 9);
  assert.equal(f.root.querySelector('.cv-stage video'), video); assert.equal(video.parentElement, stage); assert.equal(video.currentTime, 1.2); assert.equal(f.root.querySelector('[data-cv-action=reuse]'), reuse);
  assert.equal(f.root.querySelector('[data-cv-action=stop]').dataset.value, 'active');
});

test('stale environment replies do not restore old results and switching clears cross-environment sources', async t => {
  let hold = false, release;
  const f = await fixture(t, { fetchOverride: async url => hold && url.endsWith('/jobs') ? new Promise(resolve => { release = resolve; }) : null });
  f.input('prompt', 'Keep across environments'); hold = true; f.click('refresh'); await until(() => release);
  f.client.unmount(); hold = false; f.setEnvironments([{ id: 'new-env', name: 'New Comfy', root: 'C:/Other' }]); f.client.mount(f.root);
  await until(() => f.root.textContent.includes('New Comfy') && !f.root.querySelector('[data-cv-action=refresh]').disabled);
  release(new Response(JSON.stringify({ items: [{ promptId: 'stale', status: 'complete', files: [{ filename: 'stale.mp4', url: '/api/comfy/stale' }] }] })));
  await pause(30); assert.equal(f.root.querySelector('video'), null); assert.equal(f.root.querySelector('[data-cv-field=prompt]').value, 'Keep across environments');
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).environmentId, 'new-env');
});

test('a generation connection loss requires reconciliation before a second submission', async t => {
  const f = await fixture(t, { fetchOverride: async url => { if (url.endsWith('/generate')) throw new TypeError('network disconnected'); return null; } });
  f.input('prompt', 'A cloud moves'); f.root.querySelector('button[type=submit]').click();
  await until(() => f.root.querySelector('[data-cv-action=recover]'));
  assert.equal(f.root.querySelector('button[type=submit]').disabled, true);
  f.root.querySelector('button[type=submit]').click(); assert.equal(f.calls.filter(item => item.url.endsWith('/generate')).length, 1);
  f.click('recover'); await until(() => !f.root.querySelector('button[type=submit]').disabled);
});

test('Video uses hardware recommendation without changing prompts or choosing unknown files', async t => {
  const f = await fixture(t); f.input('prompt', 'Keep my motion'); f.input('memoryMode', 'conservative'); f.click('recommend');
  assert.equal(f.root.querySelector('[data-cv-field=memoryMode]').value, 'balanced'); assert.equal(f.root.querySelector('[data-cv-field=prompt]').value, 'Keep my motion');
  assert.ok(f.root.textContent.includes('Test GPU')); assert.ok(f.root.textContent.includes('24.0 GB VRAM')); assert.ok(f.root.textContent.includes('64 GB RAM'));
  assert.equal(f.calls.filter(item => item.url.endsWith('/generate')).length, 0);
});

test('generation setups remain durable and independent while a new project timeline is empty',async t=>{
  const f=await fixture(t);assert.equal(f.root.querySelectorAll('.cv-clip').length,0);assert.ok(f.root.querySelector('.cv-timeline-empty'));f.input('prompt','Scene one motion');f.click('duplicate-scene');
  assert.equal(f.root.querySelectorAll('[data-cv-generation] option').length,2);assert.equal(f.root.querySelectorAll('.cv-clip').length,0);f.input('prompt','Independent duplicate');
  f.click('save-project');await until(()=>f.project().scenes.length===2);
  assert.equal(f.project().scenes[0].settings.prompt,'Scene one motion');assert.equal(f.project().scenes[1].settings.prompt,'Independent duplicate');assert.deepEqual(f.project().timeline,[]);
  f.click('delete-scene');assert.equal(f.root.querySelectorAll('[data-cv-generation] option').length,1);assert.equal(f.root.querySelector('[data-cv-action=delete-scene]').disabled,true);
});

test('project switching flushes local edits and restores the selected server project',async t=>{
  const f=await fixture(t);f.input('prompt','First project');f.click('new-project');await until(()=>f.projects().length===2&&f.root.querySelector('[data-cv-project]').value==='project-2');
  assert.equal(f.project().scenes[0].settings.prompt,'First project');f.input('prompt','Second project');
  const selector=f.root.querySelector('[data-cv-project]');selector.value='project-1';selector.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  await until(()=>f.root.querySelector('[data-cv-field=prompt]').value==='First project');assert.equal(f.projects()[1].scenes[0].settings.prompt,'Second project');
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-cv-project]').value==='project-1'&&!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(f.projects().length,2,'Remount must not migrate the same draft into another project');assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'First project');
});

test('autosave is serialized and never replaces focused draft input after edits during the request',async t=>{
  let hold=true,release;
  const f=await fixture(t,{fetchOverride:async(url,options)=>{if(url.endsWith('/save')&&hold){hold=false;await new Promise(resolve=>{release=resolve;});}return null;}});
  f.input('prompt','First save');await until(()=>release);const input=f.root.querySelector('[data-cv-field=prompt]');input.focus();input.setSelectionRange(2,4);f.input('prompt','Newer typing while saving');release();
  await until(()=>f.project().scenes[0].settings.prompt==='Newer typing while saving');assert.equal(f.root.querySelector('[data-cv-field=prompt]'),input);assert.equal(f.dom.window.document.activeElement,input);
  assert.equal(f.calls.filter(item=>item.url.endsWith('/save')).length,2);assert.equal(f.calls.filter(item=>item.url.endsWith('/save'))[1].body.revision,2);
});

test('revision conflicts preserve local recovery and block generation until explicitly resolved',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/save')?new Response(JSON.stringify({error:{message:'Project revision conflict'}}),{status:409}):null});
  f.input('prompt','My unsaved change');await until(()=>f.root.querySelector('[data-cv-action=reload-project]'));
  const stored=JSON.parse(f.store.get('awiw.composer.video.v1'));assert.equal(stored.recovery['env:project-1'].scenes[0].settings.prompt,'My unsaved change');assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'My unsaved change');
  f.click('reload-project');await until(()=>f.root.querySelector('[data-cv-field=prompt]').value==='');assert.equal(f.project().scenes[0].settings.prompt,'');
});

test('pending scenes submit as one ordered serial run and freeze mutations while allowing scene inspection',async t=>{
  const f=await fixture(t);f.input('prompt','First shot');f.click('add-scene');f.input('prompt','Second shot');const ids=[...f.root.querySelectorAll('[data-cv-generation] option')].map(item=>item.value);
  f.click('generate-pending');await until(()=>f.project().run?.status==='running');assert.deepEqual(f.calls.find(item=>item.url.endsWith('/generate')).body.sceneIds,ids);
  assert.equal(f.root.querySelector('.cv-fields').disabled,true);assert.equal(f.root.querySelector('[data-cv-action=add-scene]').disabled,true);f.click('scene',ids[0]);await until(()=>f.root.querySelector('[data-cv-field=prompt]').value==='First shot');
  f.click('stop-project');await until(()=>f.project().run.status==='interrupted');assert.equal(f.root.querySelector('.cv-fields').disabled,false);
});

test('selected take trims validate against real video duration and export uses the saved revision',async t=>{
  const f=await fixture(t),first=f.project().scenes[0],now=new Date().toISOString();
  const take={promptId:'take-1',status:'complete',name:'Take',createdAt:now,settings:{...recipe.defaults,prompt:'A scene'},files:[{filename:'clip.mp4',url:'/api/comfy/environments/env/output?promptId=take-1&index=0'}]};
  first.candidates=[take];first.selectedCandidateId=take.promptId;f.setJobs([take]);f.click('refresh');await until(()=>f.root.querySelector('.cv-stage video'));f.click('import-candidate');
  const video=f.root.querySelector('.cv-stage video');Object.defineProperty(video,'duration',{value:4});video.dispatchEvent(new f.dom.window.Event('loadedmetadata'));
  const editTrim=(key,value)=>{const input=f.root.querySelector(`[data-cv-trim="${key}"]`);input.value=value;input.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));return input;};
  editTrim('trimStart',1);editTrim('trimEnd',3);const bad=editTrim('trimEnd',5);assert.ok(bad.validationMessage);assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).recovery['env:project-1'].timeline[0].trimEnd,3);
  editTrim('trimEnd',3);f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};f.dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  f.click('export');await until(()=>f.root.querySelector('.cv-export-dialog').open);f.click('confirm-export');await until(()=>f.calls.some(item=>item.url.endsWith('/export')));
  assert.equal(f.project().timeline[0].trimStart,1);assert.equal(f.project().timeline[0].trimEnd,3);assert.equal(f.calls.find(item=>item.url.endsWith('/export')).body.revision,2);assert.ok(f.root.querySelector('[data-cv-exports] a'));
});

test('active runs block all draft mutations and finish polling without becoming stuck',async t=>{
  const f=await fixture(t);f.input('prompt','Original scene');f.root.querySelector('button[type=submit]').click();await until(()=>f.project().run?.status==='running');
  const title=f.root.querySelector('[data-cv-project-name]');assert.equal(title.disabled,true);title.value='Should not save';title.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.equal(f.client.openPrompt({text:'Unexpected overwrite'}),false);assert.equal(f.client.openImage({assetId:'unexpected-image'}),false);assert.equal(f.root.querySelector('[data-cv-action=reuse]').disabled,true);
  f.project().run={...f.project().run,status:'failed',error:{message:'Missing source image for the next scene'}};f.setJobs(f.jobs().map(item=>({...item,status:'failed'})));f.click('refresh');
  await until(()=>f.root.textContent.includes('Missing source image for the next scene')&&!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(f.root.querySelector('.cv-fields').disabled,false);assert.equal(f.root.querySelector('[data-cv-project-name]').disabled,false);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Original scene');assert.equal(f.project().name,'Video project 1');
});

test('late source responses cannot attach an image to a different selected scene',async t=>{
  let release;const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/sources')?new Promise(resolve=>{release=resolve;}):null});
  f.input('prompt','First scene');f.click('add-scene');const ids=[...f.root.querySelectorAll('[data-cv-generation] option')].map(item=>item.value);f.input('prompt','Second scene');
  assert.equal(f.client.openImage({assetId:'image-for-second'}),true);await until(()=>release);f.click('scene',ids[0]);await until(()=>f.root.querySelector('[data-cv-field=prompt]').value==='First scene');
  release(new Response(JSON.stringify({id:'late-source',name:'Late.png',width:640,height:384,url:'/api/comfy/environments/env/video/sources/late-source/file'})));await until(()=>f.toasts.some(item=>item.includes('scene changed')));
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.sourceId,'');assert.equal(f.root.querySelector('.cv-source img'),null);
  f.click('scene',ids[1]);await until(()=>f.root.querySelector('[data-cv-field=prompt]').value==='Second scene');assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.sourceId,'');
});

test('rapid project changes ignore a slower previous project response',async t=>{
  let hold=false,release;const f=await fixture(t,{fetchOverride:async url=>hold&&url.endsWith('/projects/project-1')?new Promise(resolve=>{release=resolve;}):null});
  f.input('prompt','Project one');f.click('new-project');await until(()=>f.projects().length===2&&f.root.querySelector('[data-cv-project]').value==='project-2');f.input('prompt','Project two');await until(()=>f.projects()[1].scenes[0].settings.prompt==='Project two');
  const choose=id=>{const control=f.root.querySelector('[data-cv-project]');control.value=id;control.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));};
  hold=true;choose('project-1');await until(()=>release);choose('project-2');await until(()=>f.calls.filter(item=>item.url.endsWith('/projects/project-2')).length>=1);await pause(20);
  release(new Response(JSON.stringify(f.project())));await pause(25);assert.equal(f.root.querySelector('[data-cv-project]').value,'project-2');assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Project two');
});

test('history preview cannot edit a selected scene trim and continuation warnings remain visible',async t=>{
  const f=await fixture(t),makeTake=id=>({promptId:id,status:'complete',name:id,createdAt:new Date().toISOString(),settings:{...recipe.defaults,prompt:'A scene'},files:[{filename:id+'.mp4',duration:4,url:'/api/comfy/environments/env/output?promptId='+id+'&index=0'}]});
  const selected=makeTake('selected'),history=makeTake('history');f.project().scenes[0].candidates=[selected];f.project().scenes[0].selectedCandidateId=selected.promptId;f.setJobs([selected,history]);f.click('refresh');await until(()=>f.root.querySelector('.cv-stage video'));f.click('import-candidate');await until(()=>f.root.querySelector('[data-cv-trim]'));
  f.click('select-job','history');await until(()=>f.root.querySelector('.cv-stage video')?.getAttribute('src')===history.files[0].url);assert.equal(f.root.querySelector('[data-cv-trim]'),null);
  f.click('timeline-clip',f.root.querySelector('.cv-clip').dataset.clipId);f.click('continue-scene');await until(()=>f.root.querySelectorAll('[data-cv-generation] option').length===2);await until(()=>f.project().scenes.length===2);f.project().scenes[1].staleContinuation=true;f.click('refresh');await until(()=>f.root.textContent.includes('earlier take or its trim changed'));
  assert.equal(f.root.textContent.includes('composerVideo.staleContinuation'),false);
});

test('sequence playback advances at each selected take trim and stops after the last scene',async t=>{
  const f=await fixture(t),makeTake=id=>({promptId:id,status:'complete',name:id,createdAt:new Date().toISOString(),settings:{...recipe.defaults,prompt:'A scene'},files:[{filename:id+'.mp4',duration:4,url:'/api/comfy/environments/env/output?promptId='+id+'&index=0'}]});
  f.dom.window.HTMLMediaElement.prototype.play=function(){return Promise.resolve();};f.dom.window.HTMLMediaElement.prototype.pause=function(){};
  const takes=[makeTake('scene-one'),makeTake('scene-two')],first=f.project().scenes[0];first.candidates=[takes[0]];first.selectedCandidateId=takes[0].promptId;first.trimStart=.5;first.trimEnd=2;
  f.project().scenes.push({...structuredClone(first),id:'scene-second',name:'Scene 2',candidates:[takes[1]],selectedCandidateId:takes[1].promptId,trimStart:1,trimEnd:3});f.project().timeline=takes.map((take,index)=>({id:'clip-'+index,name:'Clip '+index,source:{kind:'job',promptId:take.promptId,fileIndex:0},sourceInfo:{...take.files[0],duration:4},trimStart:index?1:.5,trimEnd:index?3:2}));f.setJobs(takes);f.click('refresh');await until(()=>f.root.querySelectorAll('.cv-clip').length===2);
  f.click('play-sequence');await until(()=>f.root.querySelector('.cv-stage video')?.currentTime===.5);const firstVideo=f.root.querySelector('.cv-stage video');firstVideo.currentTime=2;firstVideo.dispatchEvent(new f.dom.window.Event('timeupdate'));
  await until(()=>f.root.querySelector('.cv-stage video')?.getAttribute('src')===takes[1].files[0].url&&f.root.querySelector('.cv-stage video').currentTime===1);const secondVideo=f.root.querySelector('.cv-stage video');secondVideo.currentTime=3;secondVideo.dispatchEvent(new f.dom.window.Event('timeupdate'));
  await until(()=>f.root.querySelector('[data-cv-action=play-sequence]').textContent==='Play sequence');assert.equal(f.root.querySelector('.cv-clip.is-selected').dataset.clipId,'clip-1');
});

test('a full take with fractional frame duration exports without trim step mismatch or truncation',async t=>{
  const f=await fixture(t),take={promptId:'fractional-take',status:'complete',name:'Fractional duration',createdAt:new Date().toISOString(),settings:{...recipe.defaults,frames:25,fps:24},files:[{filename:'fractional.mp4',url:'/api/comfy/environments/env/output?promptId=fractional-take&index=0'}]};
  f.project().scenes[0].candidates=[take];f.project().scenes[0].selectedCandidateId=take.promptId;f.setJobs([take]);f.click('refresh');await until(()=>f.root.querySelector('.cv-stage video'));f.click('import-candidate');
  const video=f.root.querySelector('.cv-stage video');Object.defineProperty(video,'duration',{value:25/24});video.dispatchEvent(new f.dom.window.Event('loadedmetadata'));
  const trim=f.root.querySelector('[data-cv-trim=trimEnd]');assert.equal(trim.valueAsNumber,25/24);assert.equal(trim.validity.stepMismatch,false);assert.equal(trim.reportValidity(),true);
  f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};f.dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  f.click('export');await until(()=>f.root.querySelector('.cv-export-dialog').open);f.click('confirm-export');await until(()=>f.calls.some(item=>item.url.endsWith('/export')));
  assert.equal(f.project().scenes[0].trimEnd,null,'The full take must remain untrimmed, including its fractional last frame.');
});

test('duration remains primary when FPS changes and memory controls stay outside the scrolling inspector',async t=>{
  const f=await fixture(t);f.input('duration',3);f.input('fps',16);assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.frames,49);assert.equal(f.root.querySelector('[data-cv-field=frames]').closest('details').open,false);
  assert.equal(f.root.querySelectorAll('[data-cv-field=memoryMode]').length,1);assert.ok(f.root.querySelector('.cv-toolbar').contains(f.root.querySelector('[data-cv-field=memoryMode]')));assert.ok(f.root.textContent.includes('keeps your requested duration'));
  f.input('prompt','Keep the motion while adjusting memory');const auto=f.root.querySelector('[data-cv-auto-release]');assert.equal(auto.checked,true);auto.checked=false;auto.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  await until(()=>f.project().autoReleaseMemory===false);assert.equal(f.project().scenes[0].settings.prompt,'Keep the motion while adjusting memory');f.click('release-memory');await until(()=>f.toasts.some(item=>item.includes('Requested model unloading')));
  assert.deepEqual(f.calls.find(item=>item.url.endsWith('/memory/release')).body,{});assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep the motion while adjusting memory');
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cv-auto-release]').checked,false);
});

test('Video reuses the verified asset LoRA picker, shows metadata and preserves separate expert weights',async t=>{
  const asset={id:'video-lora',file:'motion.safetensors',fileRevision:'revision-motion',availability:'available',displayName:'Ocean motion',hasPreview:true,previewRevision:'preview-v1',metadataSummary:{version:'v1',baseModel:'Wan 2.2'}};
  const videoRecipe={...recipe,loraSupport:{available:true,clip:true,phases:['both','high','low']}};
  const f=await fixture(t,{catalog:{recipes:[videoRecipe],options:{loras:['motion.safetensors'],memoryModes:['balanced','conservative']}},fetchOverride:async(url)=>{
    if(url.startsWith('/api/models?'))return new Response(JSON.stringify({items:[asset],total:1}));
    if(url.endsWith('/lora-transfer'))return new Response(JSON.stringify({verified:true,environmentId:'env',modelId:asset.id,fileRevision:asset.fileRevision,lora:{name:'motion.safetensors'}}));return null;
  }});
  f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};f.dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  assert.equal(f.root.querySelector('[data-cv-action=lora-advanced]'),null);
  f.input('prompt','Slow waves');f.click('add-lora');await until(()=>f.root.querySelector('[data-clp-action=add-asset]'));f.root.querySelector('[data-clp-action=add-asset]').click();await until(()=>f.root.querySelector('.cv-lora-thumb img'));
  assert.equal(f.root.querySelector('.cv-lora-name strong').textContent,'Ocean motion');assert.equal(f.root.querySelector('.cv-lora-thumb img').getAttribute('src'),'/api/models/video-lora/preview?v=preview-v1');assert.equal(f.root.querySelector('[data-cv-field="loras.0.strengthModel"]'),null);
  f.root.querySelector('[data-clp-action=close]').click();f.input('loras.0.weight',.6);f.click('lora-advanced');f.input('loras.0.strengthClip',.25);f.input('loras.0.phase','high');
  assert.equal(f.root.querySelector('[data-cv-action=lora-advanced]').textContent,'Advanced weights');assert.ok(f.root.querySelector('.cv-loras').textContent.includes('Text weight is shared across both stages.'));
  await until(()=>f.project().scenes[0].settings.loras?.[0]?.phase==='high');assert.deepEqual(f.project().scenes[0].settings.loras,[{name:'motion.safetensors',strengthModel:.6,strengthClip:.25,phase:'high'}]);assert.equal(f.project().scenes[0].settings.prompt,'Slow waves');
  f.click('duplicate-scene');f.input('loras.0.strengthModel',.8);const first=f.root.querySelector('[data-cv-generation] option').value;f.click('scene',first);await until(()=>f.root.querySelector('[data-cv-field="loras.0.strengthModel"]').value==='0.6');assert.equal(f.calls.filter(item=>item.url.endsWith('/generate')).length,0);
});

test('failed takes hide trim loading and converted downloads keep canonical playback',async t=>{
  const f=await fixture(t),failed={promptId:'failed-take',status:'failed',error:{message:'Could not save output'},createdAt:new Date().toISOString(),settings:recipe.defaults,files:[]};f.project().scenes[0].candidates=[failed];f.project().scenes[0].selectedCandidateId=failed.promptId;f.setJobs([failed]);f.click('refresh');await until(()=>f.root.textContent.includes('Could not save output'));assert.equal(f.root.querySelector('[data-cv-trim]'),null);assert.equal(f.root.textContent.includes('Loading the video duration'),false);
  const complete={...failed,status:'complete',error:null,files:[{role:'download',filename:'scene.avi',mimeType:'video/x-msvideo',url:'/api/comfy/environments/env/video/converted/scene.avi'},{role:'preview',filename:'scene.mp4',mimeType:'video/mp4',url:'/api/comfy/environments/env/output?promptId=failed-take&index=0'}]};f.project().scenes[0].candidates=[complete];f.setJobs([complete]);f.click('refresh');await until(()=>f.root.querySelector('.cv-stage video'));assert.equal(f.root.querySelector('.cv-stage video').getAttribute('src'),complete.files[1].url);assert.equal(f.root.querySelector('[data-cv-result] a[download]').getAttribute('href'),complete.files[0].url);
  assert.equal(f.root.querySelector('[data-cv-workflow-help]').hidden,true);f.input('output.format','webp');assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.output.format,'webp');assert.equal(f.root.querySelector('[data-cv-workflow-help]').hidden,false);assert.ok(f.root.querySelector('[data-cv-workflow-help]').textContent.includes('converted files may omit it'));
  f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};f.dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};f.click('import-candidate');f.click('export');await until(()=>f.root.querySelector('.cv-export-dialog').open);const format=f.root.querySelector('[data-cv-export=format]');assert.deepEqual([...format.options].map(item=>item.value),['mp4','webm','avi','webp']);format.value='webm';f.click('confirm-export');await until(()=>f.calls.some(item=>item.url.endsWith('/export')));assert.equal(f.calls.find(item=>item.url.endsWith('/export')).body.format,'webm');
});

test('storage warning follows only the current selected files and ignores stale HDD responses',async t=>{
  let release;const f=await fixture(t,{fetchOverride:async(url,options)=>{if(!url.endsWith('/video/storage'))return null;const {models:selected}=JSON.parse(options.body);if(selected.some(item=>item.name===models.primary))return new Promise(resolve=>{release=resolve;});return new Response(JSON.stringify({models:selected.map(item=>({...item,mediaType:'ssd',drive:'C:\\'})),issues:[]}));}});
  await until(()=>release);f.input('models.primary','unrelated-image.safetensors');await until(()=>f.calls.filter(item=>item.url.endsWith('/video/storage')).length===2);
  release(new Response(JSON.stringify({models:[{role:'diffusion_models',name:models.primary,mediaType:'hdd',drive:'D:\\'}],issues:[]})));await pause(25);assert.equal(f.root.querySelector('.cv-storage-warning'),null);
  assert.ok(f.calls.filter(item=>item.url.endsWith('/video/storage'))[0].signal.aborted);assert.equal(f.root.querySelector('[data-cv-field="models.primary"]').value,'unrelated-image.safetensors');
});

test('model-loading phases stay indeterminate and failed conversion retains the playable result',async t=>{
  const f=await fixture(t),job={promptId:'loading-model',status:'running',createdAt:new Date().toISOString(),stage:{id:'loading'},progress:{node:{id:'1',label:'LTX model',value:null,max:null}},files:[]};f.setJobs([job]);f.click('refresh');await until(()=>f.root.querySelector('.cv-progress'));assert.ok(f.root.querySelector('.cv-progress').textContent.includes('Loading models'));assert.equal(f.root.querySelector('progress').hasAttribute('value'),false);
  f.setJobs([{...job,stage:{id:'preparing-sampling'}}]);f.click('refresh');await until(()=>f.root.textContent.includes('model weights may still be transferring'));
  const completed={...job,status:'complete',settings:recipe.defaults,stage:{id:'complete'},delivery:{status:'failed',error:{message:'Requested container unavailable'}},files:[{role:'preview',filename:'saved.mp4',url:'/api/comfy/environments/env/output?promptId=loading-model&index=0'}]};f.setJobs([completed]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);f.click('select-job',completed.promptId);await until(()=>f.root.querySelector('.cv-stage video'));assert.ok(f.root.textContent.includes('video was generated and its MP4 is saved'));assert.ok(f.root.textContent.includes('Requested container unavailable'));assert.equal(f.root.querySelector('[data-cv-result] a[download]').getAttribute('href'),completed.files[0].url);
  const player=f.root.querySelector('.cv-stage video');f.setJobs([{...completed,delivery:{status:'complete',warning:'The converted video is available here, but the save folder could not be reached.'}}]);f.click('refresh');await until(()=>f.root.textContent.includes('save folder could not be reached'));assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(f.root.textContent.includes('Requested container unavailable'),false);
});

test('manual Save reports status inline after New project and serially saves edits made while saving',async t=>{
  let release,hold=true;const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/save')&&hold?new Promise(resolve=>{release=()=>resolve(null);}):null});
  const status=f.root.querySelector('[data-cv-storage]'),save=f.root.querySelector('[data-cv-action=save-project]');assert.equal(save.disabled,true);assert.equal(status.parentElement.className,'cv-project-bar');assert.equal(status.previousElementSibling.dataset.cvAction,'new-project');assert.equal(f.root.querySelector('.cv-project-identity [data-cv-storage]'),null);assert.equal(f.root.querySelector('.cv-submit [data-cv-storage]'),null);
  const panes=[...f.root.querySelector('.cv-editing-grid').children];assert.deepEqual(panes.map(item=>item.className),['cv-media-bin','cv-inspector','cv-results']);
  f.input('prompt','First manual edit');assert.equal(save.disabled,false);assert.equal(status.dataset.state,'dirty');f.click('save-project');await until(()=>release);assert.equal(save.disabled,true);assert.equal(status.dataset.state,'saving');
  f.input('prompt','Edit during save');hold=false;release();await until(()=>f.project().scenes[0].settings.prompt==='Edit during save'&&status.dataset.state==='saved');assert.equal(save.disabled,true);assert.equal(f.calls.filter(item=>item.url.endsWith('/save')).length,2);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Edit during save');
});

test('project and environment pickers use keyboard selection without losing their existing change boundary',async t=>{
  const f=await fixture(t);const single=f.root.querySelector('[data-cv-project]');assert.equal(single.hidden,true);assert.ok(single.nextElementSibling.classList.contains('choice-picker--static'));
  f.input('prompt','Saved in the first project');f.click('new-project');await until(()=>f.projects().length===2&&f.root.querySelector('[data-cv-project]').value==='project-2');
  const picker=f.root.querySelector('[data-cv-project]').nextElementSibling.querySelector('[role=combobox]');picker.focus();picker.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'End',bubbles:true}));assert.equal(picker.getAttribute('aria-expanded'),'true');picker.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await until(()=>f.root.querySelector('[data-cv-field=prompt]').value==='Saved in the first project');assert.equal(f.root.querySelector('[data-cv-project]').value,'project-1');
  f.setEnvironments([{id:'env',name:'My Comfy',root:'C:/Comfy'},{id:'other',name:'Other Comfy',root:'D:/Comfy'}]);f.click('refresh');await until(()=>f.root.querySelector('[data-cv-environment]')?.nextElementSibling?.querySelector('[role=combobox]'));
  const environment=f.root.querySelector('[data-cv-environment]').nextElementSibling.querySelector('[role=combobox]');environment.focus();environment.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'End',bubbles:true}));environment.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await until(()=>f.calls.some(item=>item.url==='/api/comfy/environments/other/video/catalog'));assert.equal(f.root.querySelector('[data-cv-environment]').value,'other');
  f.client.unmount();assert.equal(f.dom.window.document.querySelector('.choice-picker-list'),null);
});

test('take removal confirms without mutation, saves pending edits, preserves history and stable take numbers',async t=>{
  const f=await fixture(t),first={promptId:'failed-first',takeNumber:1,status:'failed',createdAt:new Date().toISOString(),settings:recipe.defaults,files:[]},second={...first,promptId:'success-second',takeNumber:2,status:'complete',files:[{filename:'kept.mp4',duration:3,url:'/api/comfy/environments/env/output?promptId=success-second&index=0'}]};
  f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};f.dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  f.project().scenes[0].candidates=[first,second];f.project().scenes[0].selectedCandidateId=first.promptId;f.setJobs([first,second]);f.click('refresh');await until(()=>f.root.querySelectorAll('[data-cv-action=remove-take]').length===2);
  f.click('remove-take',first.promptId);assert.equal(f.root.querySelector('.cv-take-dialog').open,true);assert.ok(f.root.querySelector('.cv-take-dialog').textContent.includes('video files and generation history remain'));assert.equal(f.calls.filter(item=>item.url.endsWith('/takes/remove')).length,0);
  f.click('close-remove-take');assert.equal(f.root.querySelector('.cv-take-dialog').open,false);assert.equal(f.project().scenes[0].candidates.length,2);
  f.input('prompt','Keep this pending edit');f.click('remove-take',first.promptId);f.click('confirm-remove-take');await until(()=>f.project().scenes[0].candidates.length===1&&f.root.querySelector('.cv-take-dialog').open===false);
  const removal=f.calls.find(item=>item.url.endsWith('/takes/remove')),save=f.calls.findLast(item=>item.url.endsWith('/save'));assert.equal(removal.body.revision,2);assert.ok(f.calls.indexOf(save)<f.calls.indexOf(removal));assert.equal(f.project().scenes[0].settings.prompt,'Keep this pending edit');assert.equal(f.project().scenes[0].selectedCandidateId,second.promptId);assert.equal(f.root.querySelector('[data-cv-action=candidate] strong').textContent,'Scene 1 · Clip 2');assert.equal(f.jobs().length,2);assert.equal(f.root.querySelectorAll('[data-cv-action=select-job]').length,0);assert.deepEqual(f.project().hiddenJobIds,[first.promptId]);assert.equal(f.root.querySelector('.cv-stage video').getAttribute('src'),second.files[0].url);
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-cv-action=candidate] strong')?.textContent==='Scene 1 · Clip 2');assert.equal(f.root.querySelectorAll('[data-cv-action=candidate]').length,1);
});

test('take removal errors preserve the selected take, and continuation or active generation prevents removal',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/takes/remove')?new Response(JSON.stringify({error:{message:'Take became linked to a continuation'}}),{status:409}):null}),take={promptId:'keep',takeNumber:4,status:'complete',createdAt:new Date().toISOString(),settings:recipe.defaults,files:[{filename:'kept.mp4',duration:3,url:'/api/comfy/environments/env/output?promptId=keep&index=0'}]};
  f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};f.dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const scene=f.project().scenes[0];scene.candidates=[take];scene.selectedCandidateId=take.promptId;scene.trimStart=.25;scene.trimEnd=2;f.setJobs([take]);f.click('refresh');await until(()=>f.root.querySelector('[data-cv-action=remove-take]'));
  f.click('remove-take',take.promptId);f.click('confirm-remove-take');await until(()=>f.root.querySelector('[data-cv-take-error]').textContent.includes('linked'));assert.equal(f.root.querySelector('.cv-take-dialog').open,true);assert.equal(f.project().scenes[0].selectedCandidateId,'keep');assert.equal(f.project().scenes[0].trimStart,.25);assert.equal(f.project().scenes[0].candidates.length,1);f.click('close-remove-take');
  f.project().scenes.push({...structuredClone(scene),id:'next',name:'Next',continuation:{sceneId:scene.id,candidateId:take.promptId},selectedCandidateId:'',candidates:[]});f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cv-action=remove-take]').disabled,true);
  f.project().scenes.pop();f.project().run={status:'running',sceneIds:[scene.id],currentSceneId:scene.id};f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cv-action=remove-take]').disabled,true);assert.equal(f.calls.filter(item=>item.url.endsWith('/takes/remove')).length,1);
});

test('portrait preview follows the selected take and actual video dimensions without changing the landscape draft',async t=>{
  const f=await fixture(t),take={promptId:'portrait',status:'complete',createdAt:new Date().toISOString(),settings:{...recipe.defaults,width:384,height:640},files:[{filename:'portrait.mp4',duration:2,url:'/api/comfy/environments/env/output?promptId=portrait&index=0'}]};
  f.setJobs([take]);f.click('refresh');await until(()=>f.root.querySelector('[data-cv-action=select-job]'));f.click('select-job',take.promptId);await until(()=>f.root.querySelector('.cv-stage video'));
  const video=f.root.querySelector('.cv-stage video'),stage=video.parentElement;assert.equal(stage.style.getPropertyValue('--cv-media-ratio'),'0.6');assert.equal(f.root.querySelector('[data-cv-field=width]').value,'640');assert.equal(f.root.querySelector('[data-cv-field=height]').value,'384');
  Object.defineProperties(video,{videoWidth:{value:512},videoHeight:{value:1024},duration:{value:2}});video.dispatchEvent(new f.dom.window.Event('loadedmetadata'));assert.equal(stage.style.getPropertyValue('--cv-media-ratio'),'0.5');
  video.currentTime=.75;f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('.cv-stage video'),video);assert.equal(video.currentTime,.75);assert.equal(stage.style.getPropertyValue('--cv-media-ratio'),'0.5');assert.equal(f.root.querySelector('[data-cv-field=width]').value,'640');
});

test('bin and timeline thumbnails preserve attached media across polls and update status without restarting',async t=>{
  const f=await fixture(t),take={promptId:'stable-thumb',takeNumber:1,name:'Video',status:'complete',createdAt:new Date().toISOString(),settings:recipe.defaults,files:[{filename:'stable.mp4',duration:2,url:'/api/comfy/environments/env/output?promptId=stable-thumb&index=0'}]},recent={...take,promptId:'recent-thumb',status:'running',name:'Creating video'};
  const scene=f.project().scenes[0];scene.candidates=[take];scene.selectedCandidateId=take.promptId;f.project().timeline=[{id:'stable-clip',name:'Independent clip',source:{kind:'job',promptId:take.promptId,fileIndex:0},trimStart:0,trimEnd:null}];f.setJobs([take,recent]);f.click('refresh');await until(()=>f.root.querySelector('[data-cv-timeline] video'));
  const selectors=['[data-bin-job="stable-thumb"] video','[data-bin-job="recent-thumb"] video','[data-cv-timeline] video'],videos=selectors.map(selector=>f.root.querySelector(selector));assert.ok(videos.every(Boolean));videos.forEach((video,index)=>{video.currentTime=(index+1)/10;});
  const removed=[];const observer=new f.dom.window.MutationObserver(records=>{for(const record of records)for(const node of record.removedNodes)if(videos.some(video=>node===video||node.contains?.(video)))removed.push(node);});observer.observe(f.root,{subtree:true,childList:true});
  const verify=()=>videos.forEach((video,index)=>{assert.equal(f.root.querySelector(selectors[index]),video);assert.equal(video.isConnected,true);assert.equal(video.currentTime,(index+1)/10);});
  for(let index=0;index<3;index++){f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);verify();}
  f.setJobs([take,{...recent,name:'Completed video',status:'complete'}]);f.project().scenes[0].name='Updated setup';f.project().revision++;f.click('refresh');await until(()=>f.root.querySelector('.cv-run strong')?.textContent==='Completed video');verify();assert.equal(f.root.querySelector('[data-bin-job="stable-thumb"] strong').textContent,'Independent clip');assert.ok(f.root.querySelector('.cv-clip').textContent.includes('Independent clip'));
  await pause(0);observer.disconnect();assert.equal(removed.length,0);
  const changed={...take,files:[{...take.files[0],url:'/api/comfy/environments/env/output?promptId=stable-thumb&index=1'}]};f.setJobs([changed,recent]);f.click('refresh');await until(()=>f.root.querySelector('[data-cv-candidates] video')?.getAttribute('src')===changed.files[0].url+'#t=0.01');assert.notEqual(f.root.querySelector(selectors[0]),videos[0]);assert.equal(f.root.querySelector(selectors[1]),videos[1]);
});

test('completed video timing uses only an ordered execution timestamp pair, never queue time or the current clock',()=>{
  const job={status:'complete',createdAt:'2026-09-27T10:00:00.000Z',startedAt:'2026-09-27T11:00:00.000Z',finishedAt:'2026-09-27T11:16:23.460Z'};
  assert.equal(completedVideoDurationMs(job),983460);assert.equal(completedVideoDurationMs({...job,finishedAt:job.startedAt}),0);
  for(const patch of [{startedAt:null},{finishedAt:null},{startedAt:''},{finishedAt:'invalid'},{startedAt:'0'},{finishedAt:Date.now()},{finishedAt:'2026-09-27T10:59:59.999Z'},{startedAt:'2026-02-30T11:00:00.000Z'},{status:'running'},{status:'failed'}])assert.equal(completedVideoDurationMs({...job,...patch}),null,JSON.stringify(patch));
  assert.equal(completedVideoDurationMs({...job,startedAt:'2026-09-27T20:00:00+09:00'}),983460);
  assert.equal(completedVideoDurationMs({status:'complete',createdAt:job.createdAt,finishedAt:job.finishedAt,progress:{startedAt:1,endedAt:2000}}),null);
});

test('finished takes show stable generation time in result, takes and history across refresh, selection and remount',async t=>{
  const f=await fixture(t),take={promptId:'timed-take',takeNumber:1,name:'Timed video',status:'complete',createdAt:'2026-09-27T10:00:00.000Z',startedAt:'2026-09-27T11:00:00.000Z',finishedAt:'2026-09-27T11:16:23.460Z',settings:recipe.defaults,files:[{filename:'timed.mp4',duration:2,url:'/api/comfy/environments/env/output?promptId=timed-take&index=0'}]},unknown={...take,promptId:'untimed-take',takeNumber:2,startedAt:null,files:[]};
  const scene=f.project().scenes[0];scene.candidates=[take,unknown];scene.selectedCandidateId=take.promptId;f.setJobs([take,unknown]);f.click('refresh');await until(()=>f.root.querySelector('[data-cv-result] [data-cv-generation-time]'));
  const verify=()=>{for(const selector of ['[data-cv-result]','[data-cv-take-id="timed-take"]']){const timing=f.root.querySelector(selector+' [data-cv-generation-time]');assert.ok(timing.textContent.includes('16m 23s'));assert.ok(timing.title.includes('Includes model loading'));assert.ok(timing.title.includes('Excludes queue wait and additional format conversion'));}assert.ok(f.root.querySelector('[data-cv-result] [data-cv-generation-time]').textContent.includes('Queue wait excluded'));assert.equal(f.root.querySelector('[data-cv-take-id="untimed-take"] [data-cv-generation-time]'),null);assert.equal(f.root.querySelector('.cv-run[data-value="untimed-take"] [data-cv-generation-time]'),null);};verify();
  const player=f.root.querySelector('.cv-stage video');player.currentTime=.8;f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);verify();assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.currentTime,.8);
  f.click('candidate',unknown.promptId);await until(()=>!f.root.querySelector('.cv-stage video'));assert.equal(f.root.querySelector('[data-cv-result] [data-cv-generation-time]'),null);f.click('candidate',take.promptId);await until(()=>f.root.querySelector('.cv-stage video'));verify();
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);verify();
});

test('history timing recovered later updates without resetting its video and hours remain readable',async t=>{
  const f=await fixture(t),take={promptId:'recovered-time',name:'History video',status:'complete',createdAt:'2026-09-27T10:00:00.000Z',settings:recipe.defaults,files:[{filename:'history.mp4',url:'/api/comfy/environments/env/output?promptId=recovered-time&index=0'}]};
  f.setJobs([take]);f.click('refresh');await until(()=>f.root.querySelector('[data-cv-action=select-job]'));f.click('select-job',take.promptId);await until(()=>f.root.querySelector('.cv-stage video'));assert.equal(f.root.querySelector('[data-cv-result] [data-cv-generation-time]'),null);
  const player=f.root.querySelector('.cv-stage video');player.currentTime=.5;f.setJobs([{...take,startedAt:'2026-09-27T11:00:00.000Z',finishedAt:'2026-09-27T12:02:03.123Z'}]);f.click('refresh');await until(()=>f.root.querySelector('[data-cv-result] [data-cv-generation-time]')?.textContent.includes('1h 2m 3s'));assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.currentTime,.5);
});


const timelineJob=(id='timeline-source')=>({promptId:id,takeNumber:1,name:'Paper boat',status:'complete',createdAt:'2026-09-28T01:00:00Z',settings:{...recipe.defaults,recipeId:'ltx23',prompt:'Original motion'},files:[{filename:'boat.mp4',duration:4,url:'/api/comfy/environments/env/output?promptId='+id+'&index=0'}]});
async function showHistory(f,job){f.setJobs([job]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);f.click('select-job',job.promptId);await until(()=>f.root.querySelector('.cv-stage video'));}
function editClipTrim(f,key,value){const input=f.root.querySelector(`[data-cv-trim="${key}"]`);assert.ok(input);input.value=value;input.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));return input;}

test('previewing and generating only fill the bin; explicit insertion creates independently trimmed timeline instances',async t=>{
  const f=await fixture(t),job=timelineJob();f.input('prompt','Keep my next generation');await showHistory(f,job);
  assert.equal(f.root.querySelectorAll('.cv-clip').length,0);assert.equal(f.root.querySelector('[data-cv-action=export]').disabled,true);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep my next generation');
  f.click('import-candidate');const first=f.root.querySelector('.cv-clip').dataset.clipId;editClipTrim(f,'trimStart',.5);editClipTrim(f,'trimEnd',2);f.click('duplicate-clip');const second=f.root.querySelector('.cv-clip.is-selected').dataset.clipId;assert.notEqual(first,second);editClipTrim(f,'trimStart',1);editClipTrim(f,'trimEnd',3);
  f.click('save-project');await until(()=>f.project().timeline.length===2);assert.deepEqual(f.project().timeline.map(item=>[item.trimStart,item.trimEnd]),[[.5,2],[1,3]]);assert.deepEqual(f.project().timeline.map(item=>item.source),[{kind:'job',promptId:job.promptId,fileIndex:0},{kind:'job',promptId:job.promptId,fileIndex:0}]);assert.equal(f.project().scenes.length,1);
  f.click('move-left',second);f.click('timeline-clip',first);assert.equal(f.root.querySelector('[data-cv-trim=trimStart]').value,'0.5');f.click('remove-clip');f.click('save-project');await until(()=>f.project().timeline.length===1);assert.equal(f.project().timeline[0].id,second);assert.equal(f.jobs().length,1);
  f.click('select-job',job.promptId);assert.equal(f.root.querySelector('[data-cv-trim]'),null);assert.equal(f.root.querySelectorAll('.cv-clip').length,1);
  f.click('save-project');f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelectorAll('.cv-clip').length===1);assert.equal(f.root.querySelector('.cv-clip').dataset.clipId,second);
});

test('timeline drag uses before and after insertion positions and canceled or foreign drags cannot mutate the edit',async t=>{
  const f=await fixture(t),job=timelineJob();await showHistory(f,job);f.click('import-candidate');const first=f.root.querySelector('.cv-clip').dataset.clipId;
  const drag=(target,type,x=0)=>{const event=new f.dom.window.MouseEvent(type,{bubbles:true,cancelable:true,clientX:x});Object.defineProperty(event,'dataTransfer',{value:{setData(){},effectAllowed:'',dropEffect:''}});target.dispatchEvent(event);return event;};
  const bin=f.root.querySelector('[data-bin-job]'),target=f.root.querySelector('.cv-clip');target.getBoundingClientRect=()=>({left:100,width:200});drag(bin,'dragstart');drag(target,'dragover',110);assert.equal(target.dataset.drop,'before');drag(target,'drop',110);assert.equal(f.root.querySelectorAll('.cv-clip').length,2);assert.equal(f.root.querySelectorAll('.cv-clip')[1].dataset.clipId,first);assert.equal(f.root.querySelector('[data-drop]'),null);
  const second=f.root.querySelector('.cv-clip'),last=f.root.querySelectorAll('.cv-clip')[1];last.getBoundingClientRect=()=>({left:100,width:200});drag(second,'dragstart');drag(last,'dragover',290);assert.equal(last.dataset.drop,'after');drag(last,'drop',290);assert.equal(f.root.querySelector('.cv-clip').dataset.clipId,first);
  drag(bin,'dragstart');drag(f.root.querySelector('[data-cv-timeline]'),'dragover');assert.ok(f.root.querySelector('.is-drop-end'));drag(bin,'dragend');assert.equal(f.root.querySelector('.is-drop-end'),null);drag(f.root.querySelector('[data-cv-timeline]'),'drop');assert.equal(f.root.querySelectorAll('.cv-clip').length,2);
  drag(bin,'dragstart');drag(f.root.querySelector('[data-cv-timeline]'),'dragover');f.root.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(f.root.querySelector('.is-drop-end'),null);drag(f.root.querySelector('[data-cv-timeline]'),'drop');assert.equal(f.root.querySelectorAll('.cv-clip').length,2);
});

test('Gallery videos enter the durable bin while offline, with trusted previews and explicit timeline insertion only',async t=>{
  const f=await fixture(t,{offline:true});f.input('prompt','Keep this setting');f.client.unmount();assert.equal(f.client.receiveVideo({assetId:'asset-local',name:'Imported boat',videoUrl:'https://untrusted/ignore.mp4'}),true);f.client.mount(f.root);
  await until(()=>f.root.querySelector('[data-bin-import]'));assert.equal(f.project().clips.length,1);assert.deepEqual(f.project().clips[0].source,{kind:'asset',assetId:'asset-local'});assert.equal(f.project().timeline.length,0);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep this setting');assert.ok(f.root.querySelector('.cv-stage video').getAttribute('src').startsWith('/api/comfy/'));assert.ok(!f.store.get('awiw.composer.video.v1').includes('untrusted'));
  f.click('import-candidate');f.click('save-project');await until(()=>f.project().timeline.length===1);f.click('preview-import',f.project().clips[0].id);f.click('remove-import',f.project().clips[0].id);f.click('save-project');await until(()=>f.project().clips.length===0);assert.equal(f.project().timeline.length,1);assert.equal(f.calls.filter(item=>item.url.endsWith('/generate')).length,0);
});

test('a rejected imported source rolls back its bin entry and allows retry without losing other edits',async t=>{
  let reject=true;const f=await fixture(t,{fetchOverride:async(url,options)=>{if(url.endsWith('/save')&&JSON.parse(options.body).clips?.some(item=>item.source.assetId==='bad-asset')&&reject)return new Response(JSON.stringify({error:{message:'The source file changed. Import its current version.'}}),{status:409});}});
  f.input('prompt','Do not lose this');assert.equal(await f.client.receiveVideo({id:'bad-asset',name:'Changed video'}),false);assert.equal(f.project().clips.length,0);assert.equal(f.root.querySelectorAll('[data-bin-import]').length,0);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Do not lose this');assert.ok(f.toasts.some(item=>item.includes('source file changed')));assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  f.input('negativePrompt','A newer edit');reject=false;assert.equal(await f.client.receiveVideo('bad-asset'),true);assert.equal(f.project().clips.length,1);assert.equal(f.project().scenes[0].settings.negativePrompt,'A newer edit');assert.equal(f.project().timeline.length,0);
});

test('continuing a timeline clip creates a separate generation setup and never inserts a generated clip automatically',async t=>{
  const f=await fixture(t),job=timelineJob();await showHistory(f,job);f.click('import-candidate');const clipId=f.root.querySelector('.cv-clip').dataset.clipId;editClipTrim(f,'trimEnd',2);f.click('continue-scene');
  assert.equal(f.root.querySelectorAll('[data-cv-generation] option').length,2);assert.equal(f.root.querySelectorAll('.cv-clip').length,1);assert.equal(f.root.querySelector('[data-cv-field=mode]').value,'image');f.input('prompt','The boat reaches shore');f.root.querySelector('button[type=submit]').click();await until(()=>f.project().run?.status==='running');assert.deepEqual(f.project().scenes[1].continuation,{timelineId:clipId});assert.equal(f.project().timeline[0].trimEnd,2);assert.equal(f.project().timeline.length,1);assert.equal(f.project().scenes[1].candidates.length,1);
});

test('singleton generation setup is plain text and multiple setups retain keyboard choice behavior',async t=>{
  const f=await fixture(t);const single=f.root.querySelector('[data-cv-generation]');assert.equal(single.hidden,true);assert.ok(single.nextElementSibling.classList.contains('choice-picker--static'));f.click('add-scene');const select=f.root.querySelector('[data-cv-generation]');assert.equal(select.hidden,true);assert.ok(select.nextElementSibling.querySelector('.choice-picker-trigger'));assert.equal(f.root.querySelectorAll('.cv-clip').length,0);
});


test('reimporting a changed asset refreshes its bin source but preserves older timeline versions and duplicate trims',async t=>{
  const f=await fixture(t);assert.equal(await f.client.receiveVideo({id:'versioned-asset',name:'Boat'}),true);f.click('import-candidate');f.click('save-project');await until(()=>f.project().timeline.length===1);const first=f.project().timeline[0].id;assert.equal(f.project().timeline[0].sourceInfo.revision,'v1');
  f.setMediaRevision(2);assert.equal(await f.client.receiveVideo('versioned-asset'),true);assert.equal(f.project().clips.length,1);assert.equal(f.project().clips[0].sourceInfo.revision,'v2');assert.equal(f.project().timeline[0].sourceInfo.revision,'v1');assert.ok(f.root.querySelector('.cv-stage video').getAttribute('src').endsWith('v2'));
  f.click('timeline-clip',first);assert.ok(f.root.querySelector('.cv-stage video').getAttribute('src').endsWith('v1'));f.click('duplicate-clip');f.click('save-project');await until(()=>f.project().timeline.length===2);assert.deepEqual(f.project().timeline.map(item=>item.sourceInfo.revision),['v1','v1']);
  f.click('preview-import',f.project().clips[0].id);f.click('import-candidate');f.click('save-project');await until(()=>f.project().timeline.length===3);assert.deepEqual(f.project().timeline.map(item=>item.sourceInfo.revision),['v1','v1','v2']);
});

test('polling during a native drag retains the source and drop position until drop completes',async t=>{
  const f=await fixture(t),job=timelineJob();await showHistory(f,job);const bin=f.root.querySelector('[data-bin-job]');
  const drag=(target,type)=>target.dispatchEvent(new f.dom.window.MouseEvent(type,{bubbles:true,cancelable:true}));drag(bin,'dragstart');drag(f.root.querySelector('[data-cv-timeline]'),'dragover');assert.ok(f.root.querySelector('.is-drop-end'));
  f.setJobs([{...job,name:'Updated source title'}]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-bin-job]'),bin);assert.ok(bin.isConnected);assert.ok(f.root.querySelector('.is-drop-end'));
  drag(f.root.querySelector('[data-cv-timeline]'),'drop');assert.equal(f.root.querySelectorAll('.cv-clip').length,1);assert.equal(f.root.querySelector('.is-drop-end'),null);assert.ok(f.root.querySelector('.cv-clip').textContent.includes('Updated source title'));
});


test('polling a newer project never advances an unsaved local timeline revision behind the user’s back',async t=>{
  const f=await fixture(t),job=timelineJob();await showHistory(f,job);f.click('import-candidate');const localClip=f.root.querySelector('.cv-clip').dataset.clipId;
  f.project().revision++;f.project().name='Changed in another view';f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);f.click('save-project');await until(()=>f.root.textContent.includes('Project revision conflict'));
  const failed=f.calls.findLast(item=>item.url.endsWith('/save'));assert.equal(failed.body.revision,1);assert.equal(f.project().timeline.length,0);const local=JSON.parse(f.store.get('awiw.composer.video.v1')).recovery['env:project-1'];assert.equal(local.timeline[0].id,localClip);assert.equal(local.revision,1);assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
});


test('migrated clips obtain duration from unselected timeline thumbnails and retain their media during the update',async t=>{
  const f=await fixture(t),one=timelineJob('legacy-one'),two=timelineJob('legacy-two');delete one.files[0].duration;delete two.files[0].duration;
  f.project().timeline=[one,two].map((job,index)=>({id:'legacy-'+index,name:'Legacy '+index,source:{kind:'job',promptId:job.promptId,fileIndex:0},sourceInfo:{filename:job.files[0].filename,url:job.files[0].url},trimStart:0,trimEnd:null}));f.setJobs([one,two]);f.click('refresh');await until(()=>f.root.querySelectorAll('[data-cv-timeline] video').length===2);
  assert.equal(f.root.querySelector('.cv-clip.is-selected'),null);assert.ok(f.root.querySelector('[data-cv-timeline]').textContent.includes('Loading the video duration'));
  const thumbs=[...f.root.querySelectorAll('[data-cv-timeline] video')];for(const video of thumbs){Object.defineProperty(video,'duration',{value:25/24});video.currentTime=.02;video.dispatchEvent(new f.dom.window.Event('loadedmetadata'));}
  assert.ok(!f.root.querySelector('[data-cv-timeline]').textContent.includes('Loading the video duration'));assert.ok(f.root.querySelector('[data-cv-scene-count]').textContent.includes('2.1 s'));assert.equal(f.root.querySelector('.cv-clip.is-selected'),null);assert.equal(f.root.querySelector('.cv-stage video'),null);
  assert.deepEqual([...f.root.querySelectorAll('[data-cv-timeline] video')],thumbs);assert.ok(thumbs.every(video=>video.isConnected&&video.currentTime===.02));assert.equal(f.calls.filter(call=>call.url.endsWith('/save')).length,0);
  f.click('timeline-clip','legacy-0');assert.equal(f.root.querySelector('[data-cv-trim=trimEnd]').valueAsNumber,25/24);
});

test('clip duration caches are isolated by source revision and authoritative source duration wins over browser metadata',async t=>{
  const f=await fixture(t),source={kind:'asset',assetId:'same-asset'},url='/api/comfy/environments/env/video/project-sources/asset/same-asset/file';
  f.project().timeline=[{id:'old',name:'Old revision',source,sourceInfo:{filename:'asset.mp4',url:url+'?revision=old',revision:'old'},trimStart:0,trimEnd:null},{id:'new',name:'New revision',source,sourceInfo:{filename:'asset.mp4',url:url+'?revision=new',revision:'new'},trimStart:0,trimEnd:null},{id:'known',name:'Inspected revision',source,sourceInfo:{filename:'asset.mp4',url:url+'?revision=known',revision:'known',duration:5},trimStart:0,trimEnd:null}];f.click('refresh');await until(()=>f.root.querySelectorAll('[data-cv-timeline] video').length===3);
  for(const [id,seconds] of [['old',2],['new',7],['known',99]]){const video=f.root.querySelector(`[data-clip-id="${id}"] video`);Object.defineProperty(video,'duration',{value:seconds});video.dispatchEvent(new f.dom.window.Event('loadedmetadata'));}
  assert.ok(f.root.querySelector('[data-cv-scene-count]').textContent.includes('14.0 s'));for(const [id,expected] of [['old',2],['new',7],['known',5]]){f.click('timeline-clip',id);assert.equal(f.root.querySelector('[data-cv-trim=trimEnd]').valueAsNumber,expected);}
  f.click('duplicate-clip');const duplicate=f.root.querySelector('.cv-clip.is-selected').dataset.clipId;assert.notEqual(duplicate,'known');assert.equal(f.root.querySelector('[data-cv-trim=trimEnd]').valueAsNumber,5);
});


test('unsaved duplicate recovery preserves its old source revision after the bin has a newer version',async t=>{
  const f=await fixture(t);await f.client.receiveVideo('revision-recovery');f.click('import-candidate');f.click('save-project');await until(()=>f.project().timeline.length===1);const oldId=f.project().timeline[0].id;f.setMediaRevision(2);await f.client.receiveVideo('revision-recovery');f.click('timeline-clip',oldId);f.click('duplicate-clip');const duplicate=f.root.querySelector('.cv-clip.is-selected').dataset.clipId;
  assert.equal(f.project().timeline.length,1);f.client.unmount();const local=JSON.parse(f.store.get('awiw.composer.video.v1')).recovery['env:project-1'];assert.equal(local.timeline.find(item=>item.id===duplicate).sourceInfo.revision,'v1');
  f.client.mount(f.root);await until(()=>f.root.querySelectorAll('.cv-clip').length===2);assert.ok(f.root.querySelector('.cv-stage video').getAttribute('src').endsWith('v1'));f.click('save-project');await until(()=>f.project().timeline.length===2);assert.equal(f.project().timeline.find(item=>item.id===duplicate).sourceInfo.revision,'v1');assert.equal(f.project().clips[0].sourceInfo.revision,'v2');
});

test('project transitions lock outgoing edits until the selected project response arrives',async t=>{
  let hold=false,release;const f=await fixture(t,{fetchOverride:async(url,options)=>{if(hold&&url.endsWith('/projects/project-1')&&!options.body)return new Promise(resolve=>{release=resolve;});}});f.input('prompt','First project');f.click('new-project');await until(()=>f.projects().length===2&&!f.root.querySelector('[data-cv-action=new-project]').disabled);f.input('prompt','Second project');f.click('save-project');await until(()=>!f.root.querySelector('[data-cv-action=save-project]').textContent.includes('Saving'));
  hold=true;const select=f.root.querySelector('[data-cv-project]');select.value='project-1';select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await until(()=>release);assert.equal(f.root.querySelector('fieldset').disabled,true);assert.equal(f.root.querySelector('[data-cv-project-name]').disabled,true);f.input('prompt','An edit during navigation');assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.prompt,'Second project');
  release(new Response(JSON.stringify(f.project())));await until(()=>!f.root.querySelector('fieldset').disabled);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'First project');assert.equal(f.projects()[1].scenes[0].settings.prompt,'Second project');
});


test('valid trim input updates the timeline immediately while incomplete input stays focused without premature validation',async t=>{
  const f=await fixture(t),job=timelineJob();await showHistory(f,job);f.click('import-candidate');const end=f.root.querySelector('[data-cv-trim=trimEnd]');end.focus();let reports=0;end.reportValidity=()=>{reports++;return !end.validationMessage;};
  end.value='.5';end.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));assert.ok(f.root.querySelector('[data-cv-scene-count]').textContent.includes('0.5 s'));assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).recovery['env:project-1'].timeline[0].trimEnd,.5);assert.equal(reports,0);
  end.value='';end.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));assert.ok(end.validationMessage);assert.equal(reports,0);assert.ok(f.root.querySelector('[data-cv-scene-count]').textContent.includes('0.5 s'));f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cv-trim=trimEnd]'),end);assert.equal(end.value,'');
  end.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));assert.equal(reports,1);end.value='1';end.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));assert.equal(end.validationMessage,'');assert.ok(f.root.querySelector('[data-cv-scene-count]').textContent.includes('1.0 s'));assert.equal(reports,1);
});

function binKeys(f){return [...f.root.querySelectorAll('[data-cv-bin-key]')].map(item=>item.dataset.cvBinKey);}
function setBinChoice(f,key,value){const field=f.root.querySelector(`[data-cv-bin-${key}]`);field.value=value;field.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));}
function renameBin(f,key,name){
  f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};f.dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  f.click('rename-clip',key);const input=f.root.querySelector('[data-cv-rename-name]');input.value=name;input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));f.click('confirm-rename');return input;
}

test('one clip bin merges project candidates, imports and all history by source identity without losing removal ownership',async t=>{
  const f=await fixture(t),jobs=Array.from({length:25},(_,index)=>({...timelineJob('merged-'+index),name:'Same displayed title',createdAt:new Date(Date.UTC(2026,8,28,0,index)).toISOString()}));
  const scene=f.project().scenes[0];scene.candidates=[jobs[0]];scene.selectedCandidateId=jobs[0].promptId;
  f.project().scenes.push({...structuredClone(scene),id:'second-owner',name:'Second owner'});
  f.project().clips=[{id:'imported-job',name:'Imported job',source:{kind:'job',promptId:jobs[1].promptId,fileIndex:0},sourceInfo:jobs[1].files[0]}, {id:'missing-import',name:'Unavailable gallery clip',source:{kind:'asset',assetId:'missing'}}];
  f.setJobs(jobs);f.click('refresh');await until(()=>binKeys(f).length===26);
  assert.equal(f.root.querySelectorAll('[data-cv-bin-key="job:merged-0:0"]').length,1);assert.equal(f.root.querySelectorAll('[data-cv-bin-key="job:merged-1:0"]').length,1);
  assert.ok(f.root.querySelector('[data-cv-bin-key="job:merged-0:0"] [data-cv-action=remove-take]'));assert.ok(f.root.querySelector('[data-cv-bin-key="job:merged-1:0"] [data-cv-action=remove-import]'));
  const missing=f.root.querySelector('[data-cv-bin-key="asset:missing"]');assert.equal(missing.querySelector('[data-cv-action=rename-clip]').disabled,false);assert.equal(missing.querySelector('[data-cv-action=remove-import]').disabled,false);
  assert.equal(binKeys(f)[0],'job:merged-24:0');assert.equal(binKeys(f).at(-1),'asset:missing');assert.equal(f.root.querySelectorAll('.cv-run-list').length,1);assert.equal(f.root.querySelector('.cv-media-bin').textContent.includes('Recent generations'),false);
  assert.equal(f.project().timeline.length,0);assert.equal(f.jobs().length,25);
});

test('bin sort and status filters use keyboard choices, persist locally and never change the timeline or selected player',async t=>{
  const f=await fixture(t),older={...timelineJob('older'),name:'Zebra',createdAt:'2026-09-26T00:00:00Z'},newer={...timelineJob('newer'),name:'Apple',createdAt:'2026-09-28T00:00:00Z'},failed={...timelineJob('failed'),name:'Canceled clip',status:'canceled',files:[],createdAt:'2026-09-27T00:00:00Z'},running={...timelineJob('running'),name:'Working',status:'running',files:[],createdAt:'2026-09-27T01:00:00Z'};
  f.setJobs([older,failed,newer,running]);f.click('refresh');await until(()=>binKeys(f).length===4);f.click('select-job',older.promptId);f.click('import-candidate');f.click('save-project');await until(()=>f.project().timeline.length===1);
  const timeline=structuredClone(f.project().timeline),player=f.root.querySelector('.cv-stage video');player.currentTime=.6;
  assert.deepEqual(binKeys(f),['job:newer:0','job:running:0','job:failed:0','job:older:0']);
  const sort=f.root.querySelector('[data-cv-bin-sort]');assert.equal(sort.hidden,true);const picker=sort.nextElementSibling.querySelector('[role=combobox]');picker.focus();picker.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'End',bubbles:true}));picker.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));assert.equal(sort.value,'name');assert.deepEqual(binKeys(f),['job:newer:0','job:failed:0','job:running:0','job:older:0']);
  setBinChoice(f,'sort','oldest');assert.deepEqual(binKeys(f),['job:older:0','job:failed:0','job:running:0','job:newer:0']);
  setBinChoice(f,'filter','failed');assert.deepEqual(binKeys(f),['job:failed:0']);setBinChoice(f,'filter','active');assert.deepEqual(binKeys(f),['job:running:0']);setBinChoice(f,'filter','complete');assert.deepEqual(binKeys(f),['job:older:0','job:newer:0']);
  assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.currentTime,.6);assert.deepEqual(f.project().timeline,timeline);
  const stored=JSON.parse(f.store.get('awiw.composer.video.v1'));assert.equal(stored.binSort,'oldest');assert.equal(stored.binFilter,'complete');
  f.client.unmount();f.client.mount(f.root);await until(()=>binKeys(f).length===2);assert.equal(f.root.querySelector('[data-cv-bin-sort]').value,'oldest');assert.equal(f.root.querySelector('[data-cv-bin-filter]').value,'complete');assert.deepEqual(binKeys(f),['job:older:0','job:newer:0']);
});

test('renaming a source updates bin, preview and all placements while retaining player, thumbnail, trims and immutable generation records',async t=>{
  const f=await fixture(t),job=timelineJob('named');const scene=f.project().scenes[0];scene.candidates=[job];scene.selectedCandidateId=job.promptId;f.setJobs([job]);f.click('refresh');await until(()=>f.root.querySelector('[data-bin-job=named]'));
  f.click('candidate',job.promptId);f.click('import-candidate');f.click('duplicate-clip');editClipTrim(f,'trimStart',1);editClipTrim(f,'trimEnd',3);
  const player=f.root.querySelector('.cv-stage video'),thumbnail=f.root.querySelector('[data-bin-job=named] video');player.currentTime=1.25;thumbnail.currentTime=.1;
  const original=structuredClone(job),input=renameBin(f,'job:named:0','  Paper boat close-up  ');assert.equal(input.maxLength,160);assert.equal(f.root.querySelector('.cv-rename-dialog').open,false);
  assert.equal(f.root.querySelector('[data-bin-job=named] strong').textContent,'Paper boat close-up');assert.equal(f.root.querySelector('[data-cv-preview-name]').textContent,'Paper boat close-up');assert.ok([...f.root.querySelectorAll('.cv-clip strong')].every(item=>item.textContent==='Paper boat close-up'));
  assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.currentTime,1.25);assert.equal(f.root.querySelector('[data-bin-job=named] video'),thumbnail);assert.equal(thumbnail.currentTime,.1);
  const field=f.root.querySelector('[data-cv-clip-name]');assert.equal(field.maxLength,160);field.focus();field.value='Final boat';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));assert.equal(f.root.querySelector('[data-cv-clip-name]'),field);assert.equal(f.dom.window.document.activeElement,field);
  f.click('save-project');await until(()=>f.project().clipNames[0]?.name==='Final boat');assert.deepEqual(f.project().timeline.map(item=>[item.trimStart,item.trimEnd]),[[0,null],[1,3]]);assert.ok(f.project().timeline.every(item=>item.name==='Final boat'));assert.deepEqual(f.jobs()[0],original);assert.deepEqual(f.project().scenes[0].candidates[0],original);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cv-clip-name]'),field);assert.equal(field.value,'Final boat');assert.equal(f.root.querySelector('.cv-stage video'),player);
  f.click('candidate',job.promptId);f.click('import-candidate');assert.equal(f.root.querySelector('.cv-clip.is-selected strong').textContent,'Final boat');f.click('save-project');await until(()=>f.project().timeline.length===3);f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-bin-job=named]'));assert.equal(f.root.querySelector('[data-bin-job=named] strong').textContent,'Final boat');
});

test('rename cancel and blank input preserve names, and failed saves retain source aliases in local recovery',async t=>{
  let fail=false;const f=await fixture(t,{fetchOverride:async(url)=>fail&&url.endsWith('/save')?new Response(JSON.stringify({error:{message:'Disk temporarily unavailable'}}),{status:500}):null}),job={...timelineJob('rename-failed'),status:'failed',files:[]};f.setJobs([job]);f.click('refresh');await until(()=>f.root.querySelector('[data-bin-job=rename-failed]'));
  const input=renameBin(f,'job:rename-failed:0','   ');assert.equal(f.root.querySelector('.cv-rename-dialog').open,true);assert.ok(input.validationMessage);assert.equal(f.root.querySelector('[data-bin-job=rename-failed] strong').textContent,'Paper boat');f.click('cancel-rename');assert.equal(f.project().clipNames.length,0);
  fail=true;renameBin(f,'job:rename-failed:0','Retry this idea');f.click('save-project');await until(()=>f.root.querySelector('[data-cv-storage]').dataset.state==='error');assert.equal(f.project().clipNames.length,0);assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).recovery['env:project-1'].clipNames[0].name,'Retry this idea');
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-bin-job=rename-failed] strong')?.textContent==='Retry this idea');assert.equal(f.jobs()[0].name,'Paper boat');fail=false;f.click('save-project');await until(()=>f.project().clipNames[0]?.name==='Retry this idea');assert.equal(f.project().clipNames[0].source.fileIndex,0);
});

test('legacy custom placement names remain stored until explicit rename and source-version trims are never merged',async t=>{
  const f=await fixture(t),source={kind:'asset',assetId:'versions'},url='/api/comfy/environments/env/video/project-sources/asset/versions/file';
  f.project().clips=[{id:'bin-version',name:'New imported source',source,sourceInfo:{filename:'video.mp4',url:url+'?revision=v2',revision:'v2',duration:5}}];
  f.project().timeline=[{id:'old-version',name:'Boat detail',source,sourceInfo:{filename:'video.mp4',url:url+'?revision=v1',revision:'v1',duration:4},trimStart:1,trimEnd:3},{id:'new-version',name:'Another old custom title',source,sourceInfo:{filename:'video.mp4',url:url+'?revision=v2',revision:'v2',duration:5},trimStart:0,trimEnd:4}];f.click('refresh');await until(()=>f.root.querySelectorAll('.cv-clip').length===2);
  assert.equal(f.root.querySelector('[data-bin-import=bin-version] strong').textContent,'Boat detail');assert.ok([...f.root.querySelectorAll('.cv-clip strong')].every(item=>item.textContent==='Boat detail'));f.input('prompt','Unrelated edit');f.click('save-project');await until(()=>f.project().scenes[0].settings.prompt==='Unrelated edit');assert.deepEqual(f.project().timeline.map(item=>item.name),['Boat detail','Another old custom title']);
  f.click('timeline-clip','old-version');const player=f.root.querySelector('.cv-stage video');assert.ok(player.src.includes('revision=v1'));renameBin(f,'asset:versions','Shared boat');f.click('save-project');await until(()=>f.project().clipNames[0]?.name==='Shared boat');assert.ok(f.project().timeline.every(item=>item.name==='Shared boat'));assert.equal(f.project().clips[0].name,'Shared boat');assert.deepEqual(f.project().timeline.map(item=>[item.sourceInfo.revision,item.trimStart,item.trimEnd]),[['v1',1,3],['v2',0,4]]);assert.equal(f.root.querySelector('.cv-stage video'),player);assert.ok(player.src.includes('revision=v1'));
});

function enableDialogs(f){f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};f.dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};}

test('terminal history removal confirms, persists per project and stays removed after polling and remount without changing jobs or the timeline',async t=>{
  const f=await fixture(t),failed={...timelineJob('hide-failed'),status:'failed',files:[]},canceled={...timelineJob('hide-canceled'),status:'canceled',files:[]},complete=timelineJob('keep-complete');enableDialogs(f);f.setJobs([failed,canceled,complete]);f.click('refresh');await until(()=>binKeys(f).length===3);
  f.click('select-job',complete.promptId);f.click('import-candidate');f.click('save-project');await until(()=>f.project().timeline.length===1);const timeline=structuredClone(f.project().timeline),originalJobs=structuredClone(f.jobs());
  f.click('select-job',failed.promptId);f.click('remove-history',failed.promptId);const dialog=f.root.querySelector('.cv-take-dialog');assert.equal(dialog.open,true);assert.ok(dialog.textContent.includes('Saved video files and Activity diagnostics'));assert.equal(dialog.querySelector('[data-cv-action=confirm-remove-take]').textContent,'Remove from bin');f.click('close-remove-take');assert.deepEqual(f.project().hiddenJobIds,[]);assert.equal(binKeys(f).length,3);
  f.input('prompt','Keep the next generation draft');f.click('remove-history',failed.promptId);f.click('confirm-remove-take');await until(()=>!dialog.open&&!binKeys(f).includes('job:hide-failed:0'));
  assert.deepEqual(f.project().hiddenJobIds,[failed.promptId]);assert.equal(f.root.querySelector('[data-cv-preview-name]').textContent,'');assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep the next generation draft');assert.deepEqual(f.project().timeline,timeline);assert.deepEqual(f.jobs(),originalJobs);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(binKeys(f).includes('job:hide-failed:0'),false);f.client.unmount();f.client.mount(f.root);await until(()=>binKeys(f).length===2);assert.equal(binKeys(f).includes('job:hide-failed:0'),false);assert.deepEqual(f.jobs(),originalJobs);
  f.click('remove-history',canceled.promptId);f.click('confirm-remove-take');await until(()=>binKeys(f).length===1);assert.deepEqual(f.project().hiddenJobIds,[failed.promptId,canceled.promptId]);f.click('new-project');await until(()=>f.projects().length===2&&binKeys(f).length===3);assert.deepEqual(f.projects()[1].hiddenJobIds,[]);assert.deepEqual(f.jobs(),originalJobs);
});

test('history removal waits for durable success and a failed request keeps its card, preview and editable draft for retry',async t=>{
  let hold=false,release;const f=await fixture(t,{fetchOverride:async(url,options)=>hold&&url.endsWith('/save')&&JSON.parse(options.body).hiddenJobIds?.length?new Promise(resolve=>{release=resolve;}):null}),job=timelineJob('delayed-hide');enableDialogs(f);await showHistory(f,job);f.input('prompt','My next idea');f.click('remove-history',job.promptId);hold=true;f.click('confirm-remove-take');await until(()=>release);
  const player=f.root.querySelector('.cv-stage video');player.currentTime=.3;assert.ok(f.root.querySelector('[data-bin-job=delayed-hide]'));assert.equal(f.root.querySelector('[data-cv-project-name]').disabled,true);assert.deepEqual(f.project().hiddenJobIds,[]);assert.equal(f.root.querySelector('[data-cv-action=close-remove-take]').disabled,true);
  release(new Response(JSON.stringify({error:{message:'Disk is unavailable'}}),{status:500}));await until(()=>f.root.querySelector('[data-cv-take-error]').textContent==='Disk is unavailable');assert.ok(f.root.querySelector('[data-bin-job=delayed-hide]'));assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.currentTime,.3);assert.equal(f.root.querySelector('[data-cv-project-name]').disabled,false);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'My next idea');assert.deepEqual(f.project().hiddenJobIds,[]);assert.equal(f.jobs().length,1);
  hold=false;f.click('confirm-remove-take');await until(()=>f.root.querySelector('.cv-take-dialog').open===false);assert.equal(f.root.querySelector('[data-bin-job=delayed-hide]'),null);assert.equal(f.root.querySelector('.cv-stage video'),null);assert.equal(f.project().scenes[0].settings.prompt,'My next idea');assert.equal(f.jobs().length,1);
});

test('an older server that ignores hidden IDs cannot falsely confirm a removal or a recovered hide in a later save',async t=>{
  let oldServer=false;const f=await fixture(t,{fetchOverride:async(url,options)=>{
    if(!oldServer||!url.endsWith('/save'))return null;const body=JSON.parse(options.body);if(!body.hiddenJobIds?.length)return null;
    const project=f.project();project.name=body.name;project.scenes=body.scenes.map(item=>({...item,candidates:project.scenes.find(row=>row.id===item.id)?.candidates||[]}));project.revision++;const reply=structuredClone(project);delete reply.hiddenJobIds;return new Response(JSON.stringify(reply));
  }}),job={...timelineJob('old-server-hide'),status:'failed',files:[]};enableDialogs(f);f.setJobs([job]);f.click('refresh');await until(()=>binKeys(f).length===1);oldServer=true;f.click('remove-history',job.promptId);f.click('confirm-remove-take');await until(()=>f.root.querySelector('[data-cv-take-error]').textContent.includes('Restart AWIW'));
  assert.equal(f.root.querySelector('.cv-take-dialog').open,true);assert.ok(f.root.querySelector('[data-bin-job=old-server-hide]'));assert.deepEqual(f.project().hiddenJobIds,[]);f.click('close-remove-take');oldServer=false;f.click('remove-history',job.promptId);f.click('confirm-remove-take');await until(()=>binKeys(f).length===0);
  oldServer=true;f.input('prompt','Keep recovered edits');f.click('save-project');await until(()=>f.root.querySelector('[data-cv-storage]').dataset.state==='error');const stored=JSON.parse(f.store.get('awiw.composer.video.v1'));assert.deepEqual(stored.recovery['env:project-1'].hiddenJobIds,[job.promptId]);assert.equal(stored.recovery['env:project-1'].scenes[0].settings.prompt,'Keep recovered edits');
});

test('history removal honors active, timeline, continuation and busy safeguards while hidden fallback keeps other project owners visible',async t=>{
  const f=await fixture(t),linked=timelineJob('linked-history'),activeJob={...timelineJob('active-history'),status:'running',files:[]},continued={...timelineJob('continued-history'),status:'failed',files:[]},other=timelineJob('busy-history');enableDialogs(f);f.project().timeline=[{id:'linked',name:linked.name,source:{kind:'job',promptId:linked.promptId,fileIndex:0},sourceInfo:linked.files[0],trimStart:0,trimEnd:null}];f.project().scenes[0].continuation={sceneId:'earlier',candidateId:continued.promptId};f.setJobs([linked,activeJob,continued,other]);f.click('refresh');await until(()=>binKeys(f).length===4);
  for(const id of [linked.promptId,activeJob.promptId,continued.promptId])assert.equal(f.root.querySelector(`[data-cv-action=remove-history][data-value="${id}"]`).disabled,true,id);
  f.project().run={status:'running',sceneIds:[f.project().scenes[0].id],currentSceneId:f.project().scenes[0].id};f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cv-action=remove-history][data-value=busy-history]').disabled,true);
  f.project().run=null;f.project().scenes[0].continuation=null;const owned={...timelineJob('owned-twice'),status:'failed',files:[]};f.project().scenes[0].candidates=[owned];f.project().scenes.push({...structuredClone(f.project().scenes[0]),id:'second-owner'});f.project().hiddenJobIds=[owned.promptId];f.setJobs([owned]);f.click('refresh');await until(()=>f.root.querySelector('[data-bin-job=owned-twice]'));assert.equal(f.root.querySelectorAll('[data-bin-job=owned-twice]').length,1);f.click('remove-take',owned.promptId);f.click('confirm-remove-take');await until(()=>f.project().scenes[0].candidates.length===0);assert.ok(f.root.querySelector('[data-bin-job=owned-twice]'));f.click('remove-take',owned.promptId);f.click('confirm-remove-take');await until(()=>!f.root.querySelector('[data-bin-job=owned-twice]'));assert.equal(f.jobs()[0].promptId,owned.promptId);
});

const audioRecipe=()=>({...recipe,audioSupport:{available:true,reason:'',missingNodes:[]},models:{...recipe.models,audioVaes:['ltx-2.3-audio-vae.safetensors']},defaults:{...recipe.defaults,generateAudio:true,models:{...models,audioVae:'ltx-2.3-audio-vae.safetensors'}}});

test('fresh LTX audio defaults persist and disabled audio remains silent after remount while generation records keep the chosen setting',async t=>{
  const r=audioRecipe(),f=await fixture(t,{catalog:{recipes:[r]}});assert.equal(f.root.querySelector('[data-cv-field=generateAudio]').checked,true);assert.equal(f.root.querySelector('[data-cv-field="models.audioVae"]').value,r.defaults.models.audioVae);assert.ok(f.root.querySelector('[data-cv-audio]').textContent.includes('Describe dialogue, voices, ambience or sound effects'));assert.equal(f.project().scenes[0].settings.generateAudio,true);
  f.input('prompt','A little bird whistles in the rain');f.input('generateAudio',false);assert.equal(f.root.querySelector('[data-cv-field="models.audioVae"]'),null);assert.equal(f.root.querySelector('[data-cv-audio-mode]').textContent,'Silent video');f.click('save-project');await until(()=>f.project().scenes[0].settings.generateAudio===false);assert.equal(f.project().scenes[0].settings.models.audioVae,r.defaults.models.audioVae);
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cv-field=generateAudio]').checked,false);f.input('generateAudio',true);assert.equal(f.root.querySelector('[data-cv-field="models.audioVae"]').value,r.defaults.models.audioVae);
  f.root.querySelector('button[type=submit]').click();await until(()=>f.jobs().length===1);assert.equal(f.jobs()[0].settings.generateAudio,true);assert.equal(f.jobs()[0].settings.models.audioVae,r.defaults.models.audioVae);assert.equal(f.jobs()[0].settings.prompt,'A little bird whistles in the rain');
});

test('LTX requires a compatible audio VAE only for audio generation and unavailable runtimes can still turn saved audio off',async t=>{
  const r=audioRecipe();r.defaults.models.audioVae='';const f=await fixture(t,{catalog:{recipes:[r]}});f.input('prompt','Ocean surf');assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.equal(f.root.querySelector('[data-cv-field="models.audioVae"]').value,'');f.input('generateAudio',false);assert.equal(f.root.querySelector('button[type=submit]').disabled,false);f.input('generateAudio',true);f.input('models.audioVae',r.models.audioVaes[0]);assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  r.audioSupport={available:false,missingNodes:['LTXVAudioVAEDecode'],reason:'Audio decode node is missing.'};f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.ok(f.root.querySelector('[data-cv-audio]').textContent.includes('Audio decode node is missing.'));assert.equal(f.root.querySelector('[data-cv-field=generateAudio]').disabled,false);f.input('generateAudio',false);assert.equal(f.root.querySelector('[data-cv-field=generateAudio]').disabled,true);assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
});

test('legacy recipes replay silently, explicit preset changes use new audio defaults and failed saves retain audio recovery',async t=>{
  const r=audioRecipe(),wan={...recipe,id:'wan22-i2v',name:'Wan',audioSupport:{available:false},defaults:{...recipe.defaults,generateAudio:false}},legacy={recipeId:'ltx23',prompt:'Legacy silent motion',models,...recipe.defaults};let fail=false;const f=await fixture(t,{saved:{environmentId:'env',draft:legacy},catalog:{recipes:[r,wan]},fetchOverride:async url=>fail&&url.endsWith('/save')?new Response(JSON.stringify({error:{message:'Audio draft disk error'}}),{status:500}):null});
  assert.equal(restoreVideoDraft({generateAudio:'true'}).generateAudio,false);assert.equal(restoreVideoDraft({generateAudio:true,models:{audioVae:r.models.audioVaes[0]}}).models.audioVae,r.models.audioVaes[0]);assert.equal(f.root.querySelector('[data-cv-field=generateAudio]').checked,false);
  f.input('recipeId','wan22-i2v');assert.equal(f.root.querySelector('[data-cv-field=generateAudio]'),null);assert.ok(f.root.querySelector('.cv-audio-mode').textContent.includes('silent video'));f.input('recipeId','ltx23');assert.equal(f.root.querySelector('[data-cv-field=generateAudio]').checked,true);f.click('save-project');await until(()=>f.project().scenes[0].settings.generateAudio===true);
  const oldJob={...timelineJob('legacy-silent'),settings:legacy};await showHistory(f,oldJob);f.click('reuse');await until(()=>f.root.querySelector('[data-cv-field=generateAudio]').checked===false);assert.ok(f.root.querySelector('.cv-result-settings').textContent.includes('Silent video'));
  fail=true;f.input('generateAudio',true);f.input('models.audioVae',r.models.audioVaes[0]);f.click('save-project');await until(()=>f.root.querySelector('[data-cv-storage]').dataset.state==='error');const stored=JSON.parse(f.store.get('awiw.composer.video.v1'));assert.equal(stored.recovery['env:project-1'].scenes[0].settings.generateAudio,true);assert.equal(stored.recovery['env:project-1'].scenes[0].settings.models.audioVae,r.models.audioVaes[0]);
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cv-field=generateAudio]').checked,true);assert.equal(f.root.querySelector('[data-cv-field="models.audioVae"]').value,r.models.audioVaes[0]);
});

test('audio previews and sequence playback remain unmuted while WebP explicitly warns about sound loss',async t=>{
  const f=await fixture(t,{catalog:{recipes:[audioRecipe()]}}),one={...timelineJob('with-audio'),settings:{...recipe.defaults,generateAudio:true}},two={...timelineJob('with-audio-two'),settings:{...recipe.defaults,generateAudio:true}};one.files[0].hasAudio=true;two.files[0].hasAudio=true;enableDialogs(f);f.dom.window.HTMLMediaElement.prototype.play=function(){return Promise.resolve();};f.dom.window.HTMLMediaElement.prototype.pause=function(){};
  f.setJobs([one,two]);f.project().timeline=[one,two].map((job,index)=>({id:'audio-'+index,name:job.name,source:{kind:'job',promptId:job.promptId,fileIndex:0},sourceInfo:job.files[0],trimStart:0,trimEnd:1}));f.click('refresh');await until(()=>f.root.querySelectorAll('.cv-clip').length===2);f.click('timeline-clip','audio-0');let player=f.root.querySelector('.cv-stage video');assert.equal(player.controls,true);assert.equal(player.hasAttribute('muted'),false);assert.equal(player.muted,false);assert.equal(f.root.querySelector('.cv-result-audio').textContent,'Includes audio');player.volume=.4;
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.volume,.4);assert.equal(player.muted,false);assert.ok([...f.root.querySelectorAll('[data-cv-bin] video')].every(video=>video.hasAttribute('muted')));
  f.click('play-sequence');player=f.root.querySelector('.cv-stage video');player.currentTime=1;player.dispatchEvent(new f.dom.window.Event('timeupdate'));await until(()=>f.root.querySelector('.cv-clip.is-selected')?.dataset.clipId==='audio-1');assert.equal(f.root.querySelector('.cv-stage video').muted,false);f.click('play-sequence');
  f.input('output.format','webp');assert.ok(f.root.querySelector('[data-cv-output-format-help]').textContent.includes('cannot contain audio'));f.click('export');await until(()=>f.root.querySelector('.cv-export-dialog').open);const format=f.root.querySelector('[data-cv-export=format]');format.value='webp';format.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));assert.ok(f.root.querySelector('[data-cv-export-help]').textContent.includes('source videos keep their sound'));format.value='mp4';format.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));assert.ok(f.root.querySelector('[data-cv-export-help]').textContent.includes('Audio from the timeline clips is kept'));assert.equal(f.jobs()[0].settings.generateAudio,true);
});

test('enabling audio in an older silent draft fills only an empty selection from an installed exact default',async t=>{
  const r=audioRecipe(),f=await fixture(t,{saved:{environmentId:'env',draft:{...recipe.defaults,recipeId:'ltx23',models}},catalog:{recipes:[r]}});assert.equal(f.root.querySelector('[data-cv-field=generateAudio]').checked,false);f.input('generateAudio',true);assert.equal(f.root.querySelector('[data-cv-field="models.audioVae"]').value,r.defaults.models.audioVae);assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.models.audioVae,r.defaults.models.audioVae);
  const explicit={...timelineJob('explicit-audio'),settings:{...recipe.defaults,recipeId:'ltx23',generateAudio:false,models:{...models,audioVae:'previous-explicit-audio.safetensors'}}};await showHistory(f,explicit);f.click('reuse');await until(()=>f.root.querySelector('[data-cv-field=generateAudio]').checked===false);f.input('generateAudio',true);assert.equal(f.root.querySelector('[data-cv-field="models.audioVae"]').value,'previous-explicit-audio.safetensors');assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
});

test('offline LTX drafts identify unknown audio readiness and supported runtimes explain a missing audio model',async t=>{
  let offline=true;const r=audioRecipe();r.models.audioVaes=[];r.defaults.models.audioVae='';r.audioSupport.reason='Install the LTX audio VAE to generate sound.';
  const f=await fixture(t,{saved:{environmentId:'env',draft:{...recipe.defaults,recipeId:'ltx23',models}},catalog:{recipes:[r]},fetchOverride:async url=>offline&&url.endsWith('/catalog')?new Response(JSON.stringify({error:{message:'ComfyUI is offline'}}),{status:409}):null});
  assert.ok(f.root.querySelector('[data-cv-audio]').textContent.includes('checked when ComfyUI connects'));assert.equal(f.root.querySelector('[data-cv-audio]').textContent.includes('This preset generates silent video'),false);
  offline=false;f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);f.input('generateAudio',true);assert.ok(f.root.querySelector('[data-cv-audio]').textContent.includes(r.audioSupport.reason));assert.ok(f.root.querySelector('[data-cv-audio] [data-cv-action=hub]'));assert.equal(f.root.querySelector('[data-cv-field=generateAudio]').disabled,false);assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
});
