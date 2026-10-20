import test from 'node:test';
import { setLocale } from '../src/i18n.js';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { completedVideoDurationMs, createVideoComposer, restoreVideoDraft, safeVideoMediaUrl, videoFrameCount } from '../src/composer-video.js';
import { compileVideoWorkflow, inspectVideoCatalog } from '../backend/comfy-video-workflow.mjs';
import { h3FixtureSchemas } from './helpers/comfy-video-h3-fixture.mjs';

const models = { primary: 'LTX/ltx-2.3-dev.safetensors', secondary: '', textEncoder: 'gemma.safetensors', projection: 'projection.safetensors', vae: 'ltx-vae.safetensors' };
const recipe = { id: 'ltx23', name: 'LTX 2.3', available: true, modes: ['text', 'image'], models: { primary: [models.primary, 'unrelated-image.safetensors'], secondary: [], textEncoders: [models.textEncoder], projections: [models.projection], vaes: [models.vae] }, suggestedModels: [models.primary], defaults: { width: 640, height: 384, frames: 49, fps: 24, steps: 20, cfg: 3, models }, limits: { width: { min: 256, max: 1280, step: 32 }, height: { min: 256, max: 1280, step: 32 }, frames: { min: 9, max: 241, step: 8, offset: 1 }, fps: { min: 8, max: 60 }, steps: { min: 2, max: 60 }, cfg: { min: 1, max: 10 } } };
const h3Models={primary:'h3_base.safetensors',secondary:'',textEncoder:'gemma3_h3.safetensors',projection:'',vae:'h3_video_vae.safetensors',audioVae:'h3_audio_vae.safetensors'};
const h3Recipe={id:'minimax-h3',family:'h3',name:'MiniMax H3 · Base',available:true,modes:['text','image'],supportsLastFrame:true,supportsCfg:false,supportsNegativePrompt:false,models:{primary:[h3Models.primary],secondary:[],textEncoders:[h3Models.textEncoder],projections:[],vaes:[h3Models.vae],audioVaes:[h3Models.audioVae]},defaults:{width:1344,height:768,frames:124,fps:24,steps:20,cfg:1,models:h3Models,generateAudio:false},limits:{width:{min:256,max:1344,step:32},height:{min:256,max:1344,step:32},maxPixels:1344*768,frames:{min:124,max:362,step:17,offset:5},fps:{min:24,max:24},steps:{min:1,max:100},cfg:{min:1,max:1}},audioSupport:{available:true},modelFiles:{primary:{name:h3Models.primary,url:'https://huggingface.co/Comfy-Org/H3/resolve/main/'+h3Models.primary},textEncoder:{name:h3Models.textEncoder,url:'https://huggingface.co/Comfy-Org/H3/resolve/main/'+h3Models.textEncoder},vae:{name:h3Models.vae,url:'https://huggingface.co/Comfy-Org/H3/resolve/main/'+h3Models.vae},audioVae:{name:h3Models.audioVae,url:'https://huggingface.co/Comfy-Org/H3/resolve/main/'+h3Models.audioVae}},documentation:'https://docs.comfy.org/tutorials/video/h3',license:{url:'https://huggingface.co/MiniMaxAI/H3/blob/main/LICENSE',requestUrl:'https://www.minimaxi.com/h3/application'}};
const imageSource=id=>({id,name:id+'.png',width:1024,height:768,url:'/api/comfy/environments/env/video/sources/'+id+'/file'});
async function until(check) { for (let i = 0; i < 180; i++) { if (check()) return; await pause(10); } assert.fail('Video UI did not settle'); }
async function fixture(t, { saved, offline = false, catalog = {}, fetchOverride, storageAvailable = true, initialImage, initialProjects = [], pollMs = 100000,allowBlocked=false,waitForNotice=false,empty=false,beforeMount,folderPicker,extraStorage={} } = {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost:4173' }), original = {};
  for (const key of ['document', 'window', 'AbortController', 'DOMException', 'FileReader']) { original[key] = Object.getOwnPropertyDescriptor(globalThis, key); Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] }); }
  const store = new Map([...(saved ? [['awiw.composer.video.v1', JSON.stringify(saved)]] : []),...Object.entries(extraStorage).map(([key,value])=>[key,JSON.stringify(value)])]), calls = [], navigation = [], workflows = [],toasts=[],feedback=[];
  let mediaRevision=1;let jobs = [], environments = [{ id: 'env', name: 'My Comfy', root: 'C:/Comfy' }],projects=structuredClone(initialProjects);
  const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
  const sourceInfo=source=>source.kind==='asset'?{duration:4,width:640,height:360,fps:24,filename:'import.mp4',mimeType:'video/mp4',revision:'v'+mediaRevision,url:'/api/comfy/environments/env/video/project-sources/asset/'+source.assetId+'/file?revision=v'+mediaRevision}:(()=>{const job=jobs.find(item=>item.promptId===source.promptId),file=job?.files?.[source.fileIndex||0];return {...file,duration:file?.duration||file?.durationSeconds||4,width:file?.width||job?.settings?.width||640,height:file?.height||job?.settings?.height||384,fps:job?.settings?.fps||24};})();
  const fetcher = async (url, options = {}) => {
    calls.push({ url, body: options.body ? JSON.parse(options.body) : undefined, signal: options.signal });
    const overridden = await fetchOverride?.(url, options); if (overridden) return overridden;
    if(url==='/api/comfy/model-notices/minimax-h3')return json({id:'minimax-h3',version:'2026-10-05-v1',licenseUrl:'https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE',requestUrl:'https://platform.minimax.io/h3-license',acknowledged:true,acknowledgedAt:'2026-10-05T00:00:00.000Z'});
    if (url.endsWith('/environments')) return json({ items: environments });
    if (url.endsWith('/catalog')) return offline ? json({ error: { message: 'ComfyUI is offline' } }, 409) : json({ recipes: [recipe], options: { memoryModes: [{ id: 'balanced' }, { id: 'conservative' }] }, recommendation: { memoryMode: 'balanced', gpuName: 'Test GPU', vramBytes: 24 * 1024 ** 3, ramBytes: 64 * 1024 ** 3, message: 'Begin with a short clip.' }, ...catalog });
    if(url==='/api/comfy/video/projects')return json({items:projects.filter(item=>!item.deletedAt).map(item=>({...item,environmentRegistered:true}))});
    if(/\/projects(?:\?[^#]*)?$/.test(url)){
      const env=decodeURIComponent(url.match(/\/environments\/([^/]+)/)[1]);if(!options.body)return json({items:projects.filter(item=>item.environmentId===env&&(url.includes('includeDeleted=true')||!item.deletedAt))});const body=JSON.parse(options.body),project={id:'project-'+(projects.length+1),environmentId:env,name:body.name||'Video project '+(projects.length+1),autoReleaseMemory:body.autoReleaseMemory!==false,revision:1,saveKind:body.saveKind||'auto',savedAt:new Date().toISOString(),deletedAt:null,scenes:[{id:'scene-first-'+(projects.length+1),name:'Scene 1',settings:body.draft,random:body.random!==false,continuation:null,selectedCandidateId:'',trimStart:0,trimEnd:null,candidates:[]}],clips:[],timeline:[],clipNames:[],hiddenJobIds:[],run:null,exports:[]};projects.push(project);return json(project,201);
    }
    const projectMatch=/\/projects\/(project-\d+)(?:\/(save|delete|restore|generate|stop|export|takes\/remove))?$/.exec(url);
    if(projectMatch){const project=projects.find(item=>item.id===projectMatch[1]);assert.ok(project);const body=options.body?JSON.parse(options.body):{};
      if(project.deletedAt&&!['delete','restore'].includes(projectMatch[2]))return json({error:{message:'Restore this deleted work first',code:'video_project_deleted'}},409);
      if(['delete','restore'].includes(projectMatch[2])){if(body.revision!==project.revision)return json({error:{message:'Project revision conflict'}},409);if(['running','stopping'].includes(project.run?.status))return json({error:{message:'Work is busy'}},409);project.deletedAt=projectMatch[2]==='delete'?new Date().toISOString():null;project.revision++;return json(project);}
      if(projectMatch[2]==='save'&&body.revision===project.revision){const inputs=rows=>JSON.stringify(rows.map(row=>({id:row.id,settings:row.settings,random:row.random,continuation:row.continuation})));if(body.saveKind==='manual'||inputs(project.scenes)!==inputs(body.scenes)){project.saveKind=body.saveKind||'auto';project.savedAt=new Date().toISOString();}}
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
  const client = createVideoComposer({ fetcher, storage: storageAvailable ? { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) } : null, pollMs, folderPicker, toast:(message,options)=>{toasts.push(message);feedback.push({message,...options});},navigate: (...args) => navigation.push(args), openWorkflow: value => workflows.push(value) });
  const root = dom.window.document.querySelector('#root'); if(initialImage)client.openImage(initialImage);beforeMount?.({dom,root,client});client.mount(root);
  t.after(() => { client.unmount(); dom.window.close(); for (const key of Object.keys(original)) { if (original[key]) Object.defineProperty(globalThis, key, original[key]); else delete globalThis[key]; } });
  const input = (key, value) => { const field = root.querySelector(`[data-cv-field="${key}"]`); assert.ok(field, key); if (field.type === 'checkbox') field.checked = value; else field.value = value; field.dispatchEvent(new dom.window.Event(field.tagName === 'SELECT' || field.type === 'checkbox' ? 'change' : 'input', { bubbles: true })); };
  const click = (action, value) => { if(action==='scene'){const field=root.querySelector('[data-cv-generation]');field.value=value;field.dispatchEvent(new dom.window.Event('change',{bubbles:true}));return;}const control = [...root.querySelectorAll(`[data-cv-action="${action}"]`)].find(item => value === undefined || item.dataset.value === value); assert.ok(control, action); control.click(); };
  await until(() => waitForNotice?root.querySelector('.cv-model-notice[open]'):root.querySelector('[data-cv-action=refresh]')&&!root.querySelector('[data-cv-action=refresh]').disabled&&(allowBlocked||!root.querySelector('[data-cv-license-blocked]:not([hidden])')||root.querySelector('.cv-model-notice[open]')));
  if(!empty&&!waitForNotice&&root.querySelector('[data-cv-empty-workspace]:not([hidden])')&&root.querySelector('[data-cv-action=choose-video-model]')){root.querySelector('[data-cv-action=choose-video-model]').click();await until(()=>root.querySelector('[data-cv-field=recipeId]')&&!root.querySelector('[data-cv-action=refresh]').disabled);}
  return { client, root, dom, calls, store, navigation, workflows,toasts,feedback, input, click, jobs: () => jobs,project:()=>projects[0],projects:()=>projects,setJobs: value => { jobs = value; }, setEnvironments: value => { environments = value; },setMediaRevision:value=>{mediaRevision=value;} };
}

const noticePath='/api/comfy/model-notices/minimax-h3';
const noticeReceipt=(acknowledged=false,version='2026-10-05-v1')=>({id:'minimax-h3',version,licenseUrl:'https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE',requestUrl:'https://platform.minimax.io/h3-license',acknowledged,acknowledgedAt:acknowledged?'2026-10-05T00:00:00.000Z':null});
const storedProject=(draft,id='project-1')=>({id,environmentId:'env',name:'Saved video work',revision:3,autoReleaseMemory:true,scenes:[{id:'scene-'+id,name:'Scene 1',settings:structuredClone(draft),random:true,continuation:null,selectedCandidateId:'',trimStart:0,trimEnd:null,candidates:[]}],clips:[],timeline:[],clipNames:[],hiddenJobIds:[],audioTrack:null,run:null,exports:[]});
const projectStorage=project=>({environmentId:'env',draft:project.scenes[0].settings,projectRefs:{env:{id:project.id,sceneId:project.scenes[0].id}},openedProjectIds:{env:[project.id]}});
const noticeButton=(f,name)=>f.root.querySelector(`[data-cvmn-${name}]`);
const draftOf=f=>JSON.parse(f.store.get('awiw.composer.video.v1')).draft;
const executionBinding=(environmentId,identity)=>({adapterId:'comfy',registryId:'registry',environmentId,identity});

test('explicit save and generation commit the restored legacy settings without a prior background rewrite', async t => {
  for (const intent of ['save', 'generate']) await t.test(intent, async t => {
    const legacy = { ...recipe.defaults, recipeId: recipe.id, mode: 'text', prompt: 'The tree moves gently in the wind.' };
    const project = storedProject(legacy);
    const f = await fixture(t, { saved: projectStorage(project), initialProjects: [project] });
    await pause(750);
    assert.equal(f.calls.filter(call => call.url.endsWith('/save')).length, 0);
    assert.equal(f.project().scenes[0].settings.decodingProfileId, undefined);
    if (intent === 'save') {
      f.click('save-project');
      await until(() => f.project().saveKind === 'manual' && !f.root.querySelector('[data-cv-action=save-project]').disabled);
    } else {
      f.root.querySelector('button[type=submit]').click();
      await until(() => f.jobs().some(job => job.status === 'queued'));
      assert.equal(f.jobs()[0].settings.decodingProfileId, 'standard');
      assert.equal(f.jobs()[0].settings.models.videoDecoder, '');
    }
    assert.equal(f.calls.filter(call => call.url.endsWith('/save')).length, 1);
    assert.equal(f.project().scenes[0].settings.decodingProfileId, 'standard');
  });
});

const guidanceHardware={fingerprint:'test-hardware',gpuName:'Execution GPU',deviceType:'cuda',vramBytes:12*1024**3,vramFreeBytes:0,ramBytes:32*1024**3,ramFreeBytes:8*1024**3};
const guidanceCatalog=(environmentId='env',overrides={})=>({version:1,environmentId,checkedAt:'2026-10-16T12:00:00.000Z',hardware:guidanceHardware,observations:[],...overrides});
const nativeLtxRecipe=()=>({...structuredClone(recipe),family:'ltx23',durationLimits:{scope:'technical-node-range'},
  limits:{...structuredClone(recipe.limits),frames:{min:1,max:16377,step:8,offset:1},framesWithAudio:{min:1,max:993,step:8,offset:1},fpsWithAudio:{min:8,max:30}},
  defaults:{...structuredClone(recipe.defaults),generateAudio:false,models:{...models,audioVae:'audio-vae.safetensors'}},
  models:{...structuredClone(recipe.models),audioVaes:['audio-vae.safetensors']},audioSupport:{available:true}});

test('native single-video duration uses the node range and audio toggles preserve a long request instead of shortening it',async t=>{
  const f=await fixture(t,{catalog:{recipes:[nativeLtxRecipe()],durationGuidance:guidanceCatalog()}});f.input('prompt','A gentle camera movement');f.input('duration',60);
  const duration=()=>f.root.querySelector('[data-cv-field=duration]'),frames=()=>f.root.querySelector('[data-cv-field=frames]');
  assert.equal(duration().value,'60');assert.equal(Number(duration().max),16377/24);assert.equal(Number(frames().max),16377);
  assert.equal(draftOf(f).frames,1441);assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  assert.equal(f.root.querySelector('[data-cv-duration-guidance]').dataset.status,'unverified');
  assert.match(f.root.querySelector('[data-cv-duration-guidance]').textContent,/goes beyond the official model-family guidance/);
  assert.doesNotMatch(f.root.querySelector('[data-cv-duration-range]').textContent,/682|Supported maximum|recommended length of/);
  f.root.querySelector('[data-cv-detail=duration-guidance]').open=true;
  f.input('generateAudio',true);
  assert.equal(duration().value,'60');assert.equal(draftOf(f).frames,1441);assert.equal(Number(duration().max),993/24);assert.equal(Number(frames().max),993);
  assert.equal(f.root.querySelector('[data-cv-field=fps]').max,'30');assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  assert.match(f.root.querySelector('[data-cv-duration-guidance]').textContent,/generated-audio input limit of 41\.38 s \(993 frames\)/);
  assert.equal(f.root.querySelector('[data-cv-detail=duration-guidance]').open,true);
  f.input('generateAudio',false);
  assert.equal(duration().value,'60');assert.equal(draftOf(f).frames,1441);assert.equal(Number(duration().max),16377/24);assert.equal(f.root.querySelector('[data-cv-field=fps]').max,'60');
  assert.equal(f.root.querySelector('button[type=submit]').disabled,false);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('audio FPS bounds constrain generation without changing the authored FPS or frame count',async t=>{
  const f=await fixture(t,{catalog:{recipes:[nativeLtxRecipe()],durationGuidance:guidanceCatalog()}});f.input('prompt','Continuous motion');f.input('duration',5);f.input('fps',60);
  const authored=draftOf(f);assert.equal(authored.fps,60);assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  f.input('generateAudio',true);
  assert.equal(draftOf(f).fps,60);assert.equal(draftOf(f).frames,authored.frames);assert.equal(f.root.querySelector('[data-cv-field=fps]').max,'30');
  assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  f.input('fps',24);assert.equal(draftOf(f).fps,24);assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  assert.equal(Number(f.root.querySelector('[data-cv-field=duration]').max),993/24);
});

test('unavailable schema bounds disable duration controls rather than presenting a fabricated 241-frame range',async t=>{
  const unavailable=nativeLtxRecipe();unavailable.available=false;unavailable.reason='Missing native duration schema';unavailable.limits.frames=null;unavailable.limits.framesWithAudio=null;unavailable.durationNote='Unavailable node input bounds';
  const draft=restoreVideoDraft({...unavailable.defaults,recipeId:'ltx23',prompt:'Keep my draft'}),project=storedProject(draft);
  const f=await fixture(t,{saved:projectStorage(project),initialProjects:[project],catalog:{recipes:[unavailable],durationGuidance:guidanceCatalog()},allowBlocked:true});
  for(const key of ['duration','frames']){const field=f.root.querySelector(`[data-cv-field=${key}]`);assert.equal(field.disabled,true);assert.equal(field.max,'');}
  assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.equal(draftOf(f).prompt,'Keep my draft');
  assert.match(f.root.querySelector('[data-cv-duration-range]').textContent,/bounds are unavailable/);assert.doesNotMatch(f.root.querySelector('[data-cv-duration-guidance]').textContent,/241 frames|NaN|undefined/);
});

test('video length guidance reads the execution catalog, updates with settings and never applies advice automatically',async t=>{
  const f=await fixture(t,{catalog:{durationGuidance:guidanceCatalog()}}),before=draftOf(f);
  const slot=()=>f.root.querySelector('[data-cv-duration-guidance]');
  assert.match(slot().textContent,/Execution GPU.*12 GiB VRAM.*32 GiB RAM/);
  assert.doesNotMatch(slot().textContent,/Suggested start|estimate/);
  assert.equal(slot().querySelector('[data-cv-action=guidance-apply-start]'),null);
  assert.equal(draftOf(f).memoryMode,before.memoryMode);assert.equal(draftOf(f).frames,before.frames);
  slot().querySelector('details').open=true;f.input('width',1280);
  assert.equal(slot().querySelector('details').open,true);assert.doesNotMatch(slot().textContent,/Suggested start|estimate/);
  assert.equal(draftOf(f).frames,before.frames);assert.equal(draftOf(f).memoryMode,before.memoryMode);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('an unsupported long request keeps its authored frames and cannot generate a shorter replacement',async t=>{
  const f=await fixture(t,{catalog:{durationGuidance:guidanceCatalog()}});f.input('prompt','Gentle movement');f.input('duration',60);
  assert.equal(f.root.querySelector('[data-cv-field=duration]').value,'60');assert.equal(draftOf(f).frames,1441);
  assert.match(f.root.querySelector('[data-cv-frame-label]').textContent,/Requested: 1441 frames.*60\.04/);
  assert.match(f.root.querySelector('[data-cv-duration-guidance]').textContent,/Requested 60 s/);
  assert.doesNotMatch(f.root.querySelector('[data-cv-duration-adjustment]').textContent,/→/);
  assert.match(f.root.querySelector('[data-cv-duration-adjustment]').textContent,/not been shortened/);
  assert.equal(f.root.querySelector('[data-cv-duration-guidance]').dataset.status,'outside-preset');assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-cv-field=duration]').value,'60');assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  f.input('duration','');assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  f.input('duration',3);assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
});

test('long authored duration survives save and remount and FPS changes never clamp it to the old cap',async t=>{
  const f=await fixture(t,{catalog:{durationGuidance:guidanceCatalog()}});f.input('duration',60);f.input('fps',30);
  assert.equal(draftOf(f).frames,1801);assert.equal(draftOf(f).fps,30);
  f.click('save-project');await until(()=>!f.root.querySelector('[data-cv-action=save-project]').disabled);
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-cv-field=duration]')&&!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(draftOf(f).frames,1801);assert.equal(f.root.querySelector('[data-cv-field=duration]').value,'60.03');
  assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('hardware-only refresh preserves the form, focus, draft and open guidance while ignoring changed ownership',async t=>{
  let refreshed=false;const f=await fixture(t,{catalog:{durationGuidance:guidanceCatalog()},fetchOverride:async url=>{
    if(url.endsWith('/video/guidance')){refreshed=true;return Response.json(guidanceCatalog('env',{hardware:{...guidanceHardware,gpuName:'Updated execution GPU'}}));}
  }});
  const duration=f.root.querySelector('[data-cv-field=duration]'),before=draftOf(f),catalogReads=f.calls.filter(call=>call.url.endsWith('/video/catalog')).length;
  const details=f.root.querySelector('[data-cv-detail=duration-guidance]');details.open=true;duration.focus();
  f.click('guidance-refresh');await until(()=>refreshed&&f.root.querySelector('[data-cv-duration-guidance]').textContent.includes('Updated execution GPU'));
  assert.equal(f.root.querySelector('[data-cv-field=duration]'),duration);assert.equal(f.root.querySelector('[data-cv-detail=duration-guidance]').open,true);
  assert.deepEqual(draftOf(f),before);assert.equal(f.calls.filter(call=>call.url.endsWith('/video/catalog')).length,catalogReads);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('guidance follows the actual execution environment without taking hardware from the saved project owner',async t=>{
  const f=await fixture(t,{catalog:{durationGuidance:guidanceCatalog()},fetchOverride:async url=>url==='/api/comfy/environments/running/video/catalog'?Response.json({recipes:[recipe],durationGuidance:guidanceCatalog('running',{hardware:{...guidanceHardware,gpuName:'Remote Comfy GPU'}})}):null});
  const projectId=f.project().id;
  f.setEnvironments([{id:'env',name:'Saved owner',defaultForNewWork:true,runtimeState:'offline'},{id:'running',name:'Running Comfy',currentForNewWork:true,runtimeState:'ready',executionBinding:executionBinding('running','remote')}]);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled&&f.root.querySelector('[data-cv-duration-guidance]')?.textContent.includes('Remote Comfy GPU'));
  assert.match(f.root.querySelector('[data-cv-duration-guidance]').textContent,/Running Comfy/);assert.equal(f.project().id,projectId);assert.equal(f.project().environmentId,'env');
});

test('a late hardware refresh cannot replace guidance after unmount and leaves the next mount refreshable',async t=>{
  let respond;const f=await fixture(t,{catalog:{durationGuidance:guidanceCatalog()},fetchOverride:async url=>{
    if(url.endsWith('/video/guidance'))return new Promise(resolve=>{respond=resolve;});
  }});
  f.click('guidance-refresh');await until(()=>respond);
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-cv-action=refresh]')&&!f.root.querySelector('[data-cv-action=refresh]').disabled);
  respond(Response.json(guidanceCatalog('env',{hardware:{...guidanceHardware,gpuName:'Stale hardware response'}})));await pause(20);
  assert.doesNotMatch(f.root.querySelector('[data-cv-duration-guidance]').textContent,/Stale hardware response/);
  assert.equal(f.root.querySelector('[data-cv-action=guidance-refresh]').disabled,false);
});

test('Video generation refreshes the current installation without restoring the project historical binding',async t=>{
  const oldBinding=executionBinding('env','old-install'),latestBinding=executionBinding('env','replacement-install'),project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'Keep this movement'}));project.executionBinding=oldBinding;
  const f=await fixture(t,{initialProjects:[project],saved:{...projectStorage(project),executionBinding:oldBinding}});f.setEnvironments([{id:'env',defaultForNewWork:true,executionBinding:latestBinding}]);
  f.root.querySelector('button[type=submit]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  const request=f.calls.find(call=>call.url.endsWith('/generate'));assert.deepEqual(request.body.executionBinding,latestBinding);assert.equal(request.body.executionEnvironmentId,'env');assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep this movement');assert.equal(f.projects().length,1);
});

test('Video keeps its authored project and starting image while generating through another selected environment',async t=>{
  const oldBinding=executionBinding('env','old-install'),latestBinding=executionBinding('new','new-install'),project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',mode:'image',sourceId:'source-1',prompt:'Keep the starting scene'}));project.executionBinding=oldBinding;
  const f=await fixture(t,{initialProjects:[project],saved:{...projectStorage(project),executionBinding:oldBinding}});f.setEnvironments([{id:'env',defaultForNewWork:true,currentForNewWork:false,runtimeState:'offline',executionBinding:oldBinding},{id:'new',defaultForNewWork:false,currentForNewWork:true,runtimeState:'ready',executionBinding:latestBinding}]);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled&&JSON.parse(f.store.get('awiw.composer.video.v1')).generationEnvironmentId==='new');
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).environmentId,'env');assert.equal(draftOf(f).sourceId,'source-1');assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep the starting scene');assert.equal(f.projects().length,1);assert.ok(f.calls.some(call=>call.url==='/api/comfy/environments/new/video/catalog'));
  f.root.querySelector('button[type=submit]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));const request=f.calls.find(call=>call.url.endsWith('/generate'));assert.equal(request.url,'/api/comfy/environments/env/video/projects/project-1/generate');assert.equal(request.body.executionEnvironmentId,'new');assert.deepEqual(request.body.executionBinding,latestBinding);assert.equal(f.project().scenes[0].settings.sourceId,'source-1');
});

test('Video notices an externally started runtime without clearing its saved scene',async t=>{
  let online=false;const project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'Keep my motion'})),f=await fixture(t,{initialProjects:[project],saved:projectStorage(project),pollMs:25,fetchOverride:async url=>url.endsWith('/catalog')?(online?Response.json({recipes:[recipe]}):Response.json({error:{message:'Runtime offline'}},{status:409})):undefined});
  Object.defineProperty(f.dom.window.document,'hidden',{configurable:true,value:false});assert.equal(f.root.querySelector('button[type=submit]').disabled,true);online=true;await until(()=>f.root.querySelector('button[type=submit]').disabled===false);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep my motion');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Video native AI uses the running engine while preserving its old project and starting image owner',async t=>{
  const binding=executionBinding('running','current-installation'),project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',mode:'image',sourceId:'source-1',prompt:'Keep the old source and prompt'}));
  const plans=['action','camera','atmosphere'].map((approachId,index)=>({id:'native-plan-'+index,approachId,title:'Plan '+index,summary:'Distinct concept '+index,motion:'Subject motion '+index,camera:'Camera direction '+index,beats:['start','middle','end'].map(phase=>({phase,description:phase+' flow '+index})),prompt:'An English video prompt '+index}));
  const native={id:'comfy-te-current',name:'Running text encoder',provider:'comfy',environmentId:'running',installed:true,available:true,compatibility:'unverified',vision:{installed:true,available:true}};
  const f=await fixture(t,{initialProjects:[project],saved:projectStorage(project),fetchOverride:async(url,options)=>{
    if(url.startsWith('/api/video/ideas/status'))return Response.json({runtime:{ready:false,models:[native]},textModelId:native.id,imageModelId:native.id,textReady:false,imageReady:false,runs:[],activeRun:null});
    if(url==='/api/video/ideas/runs')return Response.json({run:{id:'native-ai-plan',status:'complete',input:JSON.parse(options.body),candidates:plans}});
  }});
  f.setEnvironments([{id:'env',defaultForNewWork:true,currentForNewWork:false,runtimeState:'offline'},{id:'running',defaultForNewWork:false,currentForNewWork:true,runtimeState:'ready',executionBinding:binding}]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled&&JSON.parse(f.store.get('awiw.composer.video.v1')).generationEnvironmentId==='running');
  const panel=f.root.querySelector('[data-cvai-panel]');panel.open=true;panel.dispatchEvent(new f.dom.window.Event('toggle'));await until(()=>!f.root.querySelector('[data-cvi-action=generate]').disabled);
  assert.ok(f.calls.some(call=>call.url==='/api/video/ideas/status?environmentId=running'));
  f.root.querySelector('[data-cvi-action=generate]').click();await until(()=>f.root.querySelectorAll('[data-cvi-action=apply]').length===3);
  const input=f.calls.find(call=>call.url==='/api/video/ideas/runs').body;assert.equal(input.environmentId,'env');assert.equal(input.executionEnvironmentId,'running');assert.equal(input.sourceId,'source-1');assert.deepEqual(input.executionBinding,binding);assert.equal(f.projects().length,1);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep the old source and prompt');
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).environmentId,'env');assert.ok(f.calls.some(call=>call.url==='/api/comfy/environments/env/video/sources'));
});

test('Video background availability paints retain opened project tabs, native close icons and selected focus',async t=>{
  let offline=false;
  const first=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'First saved motion'}),'project-1'),second=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'Second saved motion'}),'project-2');
  const f=await fixture(t,{initialProjects:[first,second],saved:{...projectStorage(first),openedProjectIds:{env:[first.id,second.id]}},pollMs:40,fetchOverride:async url=>{
    if(!offline||!url.endsWith('/video/catalog'))return null;await pause(5);return Response.json({error:{message:'Runtime offline'}},{status:409});
  }});
  Object.defineProperty(f.dom.window.document,'hidden',{configurable:true,value:false});
  f.input('prompt','First motion still being authored');
  offline=true;f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
  const tabs=f.root.querySelector('.composer-work-tabs'),rows=[...tabs.children],tab=tabs.querySelector('[aria-selected=true]'),close=tab.parentElement.querySelector('[data-cv-action=close-project]'),icon=close.querySelector('img'),changes=[];
  const observer=new f.dom.window.MutationObserver(records=>changes.push(...records));observer.observe(tabs,{subtree:true,childList:true});t.after(()=>observer.disconnect());close.focus();tabs.scrollLeft=49;
  const checks=f.calls.filter(call=>call.url.endsWith('/video/catalog')).length;await until(()=>f.calls.filter(call=>call.url.endsWith('/video/catalog')).length>=checks+3);await pause(15);
  rows.forEach((row,index)=>assert.equal(tabs.children[index],row));assert.equal(close.querySelector('img'),icon);assert.equal(document.activeElement,close);assert.equal(tabs.scrollLeft,49);assert.equal(tab.getAttribute('aria-selected'),'true');assert.equal(changes.length,0,'Offline status paints keep opened project controls connected');assert.equal(draftOf(f).prompt,'First motion still being authored');
  const next=tabs.querySelector(`[data-cv-action=select-project][data-value="${second.id}"]`);next.click();await until(()=>next.getAttribute('aria-selected')==='true');
  rows.forEach((row,index)=>assert.equal(tabs.children[index],row));assert.equal(tab.getAttribute('aria-selected'),'false');assert.equal(draftOf(f).prompt,'Second saved motion');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Video retains the cached execution while its environment history is temporarily unavailable',async t=>{
  let failure=0;const f=await fixture(t,{fetchOverride:async url=>url==='/api/comfy/environments/env/video/jobs'&&failure?(failure===1?Response.json({error:{message:'History unavailable'}},{status:503}):Response.json({items:[],error:'Connection unavailable'})):undefined}),job={promptId:'active-video',environmentId:'env',status:'running',createdAt:new Date().toISOString(),files:[],stage:{id:'sampling'},progress:{node:{value:3,max:8}}};
  f.setJobs([job]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled&&f.root.querySelector('[data-cv-action=stop]')?.dataset.value===job.promptId);
  for(failure=1;failure<=2;failure++){f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cv-action=stop]')?.dataset.value,job.promptId);assert.ok(f.root.querySelector('[data-composer-progress]:not([hidden])'));}
  failure=0;f.setJobs([{...job,status:'complete'}]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cv-action=stop]:not([hidden])'),null);
});

const chooserWan={...recipe,id:'wan22',family:'wan',name:'Wan 2.2',defaults:{...recipe.defaults,width:768,height:432,frames:81,steps:12,cfg:5}};
const chooserCatalog={recipes:[chooserWan,recipe,h3Recipe]};
const emptyChooser=f=>f.root.querySelector('[data-cv-empty-workspace]:not([hidden])');

test('a fresh video workspace offers three compact model choices without creating work or checking H3 notice',async t=>{
  const f=await fixture(t,{catalog:chooserCatalog,empty:true});assert.ok(emptyChooser(f));assert.ok(emptyChooser(f).textContent.includes('Which model will you use for your video?'));assert.equal(f.root.querySelectorAll('[data-cv-action=choose-video-model]').length,3);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]'),null);assert.equal(f.root.querySelector('[data-cv-license-blocked]').hidden,true);assert.equal(f.root.querySelector('[data-composer-execution]').hidden,true);assert.equal(f.projects().length,0);
  f.click('new-project');f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.ok(emptyChooser(f));assert.equal(f.projects().length,0);assert.equal(f.calls.some(call=>call.url===noticePath),false);assert.equal(f.calls.some(call=>call.url.endsWith('/projects')&&call.body),false);
});

test('a fresh H3-only catalog still requires explicit model selection before checking the notice or creating work',async t=>{
  const f=await fixture(t,{catalog:{recipes:[h3Recipe]},empty:true});assert.equal(f.root.querySelectorAll('[data-cv-action=choose-video-model]').length,1);assert.equal(f.root.querySelector('.cv-model-notice'),null);assert.equal(f.projects().length,0);assert.equal(f.calls.some(call=>call.url===noticePath),false);
});

for(const selected of [chooserWan,recipe])test(`empty video model selection creates only ${selected.id} catalog defaults and preserves closed work`,async t=>{
  const project=storedProject(restoreVideoDraft({...h3Recipe.defaults,recipeId:'minimax-h3',mode:'image',sourceId:'first-image',lastSourceId:'end-image',prompt:'Preserve this closed H3 work'})),before=structuredClone(project);
  const f=await fixture(t,{catalog:chooserCatalog,initialProjects:[project],saved:{...projectStorage(project),openedProjectIds:{env:[]}},empty:true});assert.equal(draftOf(f).prompt,'Preserve this closed H3 work');assert.ok(emptyChooser(f));f.click('choose-video-model',selected.id);
  await until(()=>f.projects().length===2&&f.root.querySelector('[data-cv-field=recipeId]')?.value===selected.id&&!f.root.querySelector('[data-cv-action=new-project]').disabled);
  const draft=draftOf(f);assert.equal(draft.prompt,'');assert.equal(draft.sourceId,'');assert.equal(draft.lastSourceId,'');assert.equal(draft.mode,'text');for(const key of ['width','height','frames','fps','steps','cfg'])assert.equal(draft[key],selected.defaults[key]);
  assert.equal(f.projects()[1].scenes[0].settings.recipeId,selected.id);assert.deepEqual(f.project(),before);assert.equal(f.calls.some(call=>call.url===noticePath),false);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.click('close-project',f.projects()[1].id);await until(()=>emptyChooser(f)&&!f.root.querySelector('[data-cv-action=new-project]').disabled);assert.equal(f.root.querySelector('[data-cv-license-blocked]').hidden,true);assert.deepEqual(f.project(),before);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);f.client.unmount();f.client.mount(f.root);await until(()=>emptyChooser(f)&&!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.projects().length,2);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.video.v1')).openedProjectIds.env,[]);assert.equal(f.calls.filter(call=>call.url.endsWith('/projects')&&call.body).length,1);assert.deepEqual(f.project(),before);
});

test('closing every approved H3 tab and remounting keeps the chooser; H3 selection reuses the installation receipt',async t=>{
  const project=storedProject(restoreVideoDraft({...h3Recipe.defaults,recipeId:'minimax-h3',prompt:'Saved H3 movement'})),before=structuredClone(project);
  const f=await fixture(t,{catalog:chooserCatalog,initialProjects:[project],saved:projectStorage(project),empty:true});assert.equal(f.root.querySelector('[data-cv-field=recipeId]').value,'minimax-h3');const checks=f.calls.filter(call=>call.url===noticePath).length;
  f.click('close-project',project.id);await until(()=>emptyChooser(f)&&!f.root.querySelector('[data-cv-action=new-project]').disabled);assert.equal(f.root.querySelector('[data-cv-license-blocked]').hidden,true);assert.equal(f.root.querySelector('[data-cv-field=recipeId]'),null);assert.equal(draftOf(f).prompt,'Saved H3 movement');
  f.client.unmount();f.client.mount(f.root);await until(()=>emptyChooser(f)&&!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.calls.filter(call=>call.url===noticePath).length,checks);assert.deepEqual(f.project(),before);assert.equal(f.projects().length,1);
  f.click('choose-video-model','minimax-h3');await until(()=>f.projects().length===2&&f.root.querySelector('[data-cv-field=recipeId]')?.value==='minimax-h3');assert.equal(f.root.querySelector('.cv-model-notice[open]'),null);assert.equal(f.calls.filter(call=>call.url===noticePath&&call.body).length,0);assert.equal(f.projects()[1].scenes[0].settings.prompt,'');assert.deepEqual(f.project(),before);
});

test('an approved empty H3 selection carries its fresh installation receipt into the created work without a blocked flash',async t=>{
  let reads=0;const f=await fixture(t,{catalog:chooserCatalog,empty:true,fetchOverride:async url=>{if(url!==noticePath)return null;reads++;if(reads>1)await pause(120);return Response.json(noticeReceipt(true));}});
  f.click('choose-video-model','minimax-h3');await until(()=>f.projects().length===1&&!f.root.querySelector('[data-cv-action=new-project]').disabled);
  assert.equal(reads,1);assert.equal(f.root.querySelector('[data-cv-license-blocked]').hidden,true);assert.equal(f.root.querySelector('.cv-model-notice[open]'),null);assert.equal(f.root.querySelector('[data-cv-field=recipeId]').value,'minimax-h3');assert.equal(f.calls.filter(call=>call.url.endsWith('/projects')&&call.body).length,1);
});

test('canceling H3 selection from an empty workspace creates no work and leaves every model choice available',async t=>{
  const f=await fixture(t,{catalog:chooserCatalog,empty:true,fetchOverride:async url=>url===noticePath?Response.json(noticeReceipt()):null});const before=draftOf(f);f.click('choose-video-model','minimax-h3');await until(()=>noticeButton(f,'confirm'));
  assert.ok(emptyChooser(f));assert.equal(f.root.querySelector('[data-cv-field=prompt]'),null);noticeButton(f,'cancel').click();await until(()=>!f.root.querySelector('[data-cv-action=choose-video-model]').disabled);assert.equal(f.projects().length,0);assert.deepEqual(draftOf(f),before);assert.equal(f.calls.some(call=>call.url.endsWith('/projects')&&call.body),false);assert.equal(f.calls.some(call=>call.url===noticePath&&call.body),false);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('.cv-model-notice').open,false);f.click('choose-video-model','ltx23');await until(()=>f.projects().length===1&&f.root.querySelector('[data-cv-field=recipeId]')?.value==='ltx23');assert.equal(draftOf(f).recipeId,'ltx23');
});

test('confirming an empty workspace H3 selection creates one fresh work only after the receipt is saved',async t=>{
  let acknowledged=false;const f=await fixture(t,{catalog:chooserCatalog,empty:true,fetchOverride:async(url,options)=>{if(url!==noticePath)return null;if(options.body)acknowledged=true;return Response.json(noticeReceipt(acknowledged));}});
  f.click('choose-video-model','minimax-h3');await until(()=>noticeButton(f,'confirm'));assert.equal(f.projects().length,0);noticeButton(f,'confirm').click();await until(()=>f.projects().length===1&&f.root.querySelector('[data-cv-field=recipeId]')?.value==='minimax-h3');
  const noticeAt=f.calls.findIndex(call=>call.url===noticePath&&call.body),createAt=f.calls.findIndex(call=>call.url.endsWith('/projects')&&call.body);assert.ok(noticeAt>=0&&createAt>noticeAt);assert.equal(f.calls.filter(call=>call.url.endsWith('/projects')&&call.body).length,1);assert.equal(f.calls.filter(call=>call.url===noticePath&&call.body).length,1);assert.equal(draftOf(f).frames,h3Recipe.defaults.frames);assert.equal(f.root.querySelector('[data-cv-license-blocked]').hidden,true);
});

test('empty chooser can reopen a closed saved work without creating or rewriting another project',async t=>{
  const project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'The saved movement'})),before=structuredClone(project),f=await fixture(t,{catalog:chooserCatalog,initialProjects:[project],saved:{...projectStorage(project),openedProjectIds:{env:[]}},empty:true});
  assert.equal(f.root.querySelector('[data-cv-action=rename-project]'),null);assert.equal(f.root.querySelector('[data-cv-action=duplicate-project]'),null);assert.equal(f.root.querySelector('[data-cv-action=open-settings]'),null);
  enableDialogs(f);f.click('open-projects');f.click('select-project',project.id);await until(()=>f.root.querySelector('[data-cv-field=prompt]')?.value==='The saved movement');
  assert.ok(f.root.querySelector('[data-cv-action=rename-project]'));assert.ok(f.root.querySelector('[data-cv-action=duplicate-project]'));assert.ok(f.root.querySelector('[data-cv-action=open-settings]'));
  assert.equal(emptyChooser(f),null);assert.deepEqual(f.project(),before);assert.equal(f.calls.some(call=>call.url.endsWith('/projects')&&call.body),false);assert.equal(f.calls.some(call=>call.url.endsWith('/save')),false);
});

test('H3 license manual selection holds the previous draft, supports keyboard cancel and never acknowledges implicitly',async t=>{
  const f=await fixture(t,{catalog:{recipes:[recipe,h3Recipe]},fetchOverride:async url=>url===noticePath?Response.json(noticeReceipt()):null});
  f.input('mode','image');f.input('prompt','Keep this authored scene');f.input('seed',456);const before=draftOf(f);assert.equal(f.root.querySelector('[data-cv-action=choose-image-asset]').disabled,false);f.input('recipeId','minimax-h3');await until(()=>noticeButton(f,'confirm'));
  assert.deepEqual(draftOf(f),before);assert.equal(f.root.querySelector('[data-cv-field=recipeId]').value,'ltx23');
  const dialog=f.root.querySelector('.cv-model-notice');assert.equal(dialog.open,true);assert.equal(dialog.getAttribute('aria-labelledby'),'cv-model-notice-title');
  assert.equal(f.dom.window.document.activeElement,noticeButton(f,'cancel'));
  noticeButton(f,'confirm').focus();const tab=new f.dom.window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});noticeButton(f,'confirm').dispatchEvent(tab);assert.equal(tab.defaultPrevented,true);assert.equal(f.dom.window.document.activeElement,dialog.querySelector('[data-cvmn-license]'));
  dialog.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await until(()=>!dialog.open);
  await until(()=>!f.root.querySelector('[data-cv-action=choose-image-asset]').disabled);assert.equal(f.root.querySelector('[data-cv-action=choose-image]').disabled,false);assert.deepEqual(draftOf(f),before);assert.equal(f.calls.some(call=>call.url===noticePath&&call.body),false);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(dialog.open,false);
});

test('H3 license confirmation posts only the server version and unlocks settings after a valid installation receipt',async t=>{
  let acknowledged=false;const f=await fixture(t,{catalog:{recipes:[recipe,h3Recipe]},fetchOverride:async(url,options)=>{if(url!==noticePath)return null;if(options.body)acknowledged=true;return Response.json(noticeReceipt(acknowledged,'new-server-version'));}});
  f.input('prompt','Preserve the idea through model selection');f.input('recipeId','minimax-h3');await until(()=>noticeButton(f,'confirm'));
  assert.equal(f.calls.filter(call=>call.url===noticePath&&call.body).length,0);noticeButton(f,'confirm').click();await until(()=>f.root.querySelector('[data-cv-field=recipeId]')?.value==='minimax-h3');
  assert.deepEqual(f.calls.find(call=>call.url===noticePath&&call.body).body,{version:'new-server-version',acknowledged:true});
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Preserve the idea through model selection');assert.equal(f.root.querySelector('[data-cv-field=fps]').value,'24');assert.equal(f.root.querySelector('.cv-model-notice').open,false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('restored unconfirmed H3 closes the entire work, preserves saved settings and does not reopen on polling or refresh after cancel',async t=>{
  const draft=restoreVideoDraft({...h3Recipe.defaults,recipeId:'minimax-h3',prompt:'Saved H3 movement'}),project=storedProject(draft);
  const take={promptId:'h3-take',name:'Saved H3 take',status:'complete',settings:draft,files:[{filename:'h3.mp4',url:'/api/comfy/environments/env/output?promptId=h3-take&index=0',duration:5}]};project.scenes[0].candidates=[take];project.scenes[0].selectedCandidateId=take.promptId;project.timeline=[{id:'clip-h3',name:'H3 clip',source:{kind:'job',promptId:take.promptId,fileIndex:0},trimStart:0,trimEnd:5}];
  const original=structuredClone(project),f=await fixture(t,{catalog:{recipes:[recipe,h3Recipe]},initialProjects:[project],saved:{...projectStorage(project),modelNotices:{'minimax-h3':noticeReceipt(true)},h3NoticeAcknowledged:true},pollMs:80,fetchOverride:async url=>url===noticePath?Response.json(noticeReceipt()):null});
  assert.equal(f.root.querySelector('[data-cv-field=prompt]'),null);assert.equal(f.root.querySelector('[data-cv-ai-assistant]'),null);assert.equal(f.root.querySelector('[data-cv-result]').children.length,0);assert.equal(f.root.querySelector('[data-cv-timeline]').children.length,0);assert.equal(f.root.querySelector('.cv-editing-grid').hidden,true);assert.equal(f.root.querySelector('[data-composer-execution]').hidden,true);
  noticeButton(f,'cancel').click();const requests=f.calls.filter(call=>call.url===noticePath).length;await pause(180);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);await pause(800);
  assert.equal(f.root.querySelector('.cv-model-notice').open,false);assert.equal(f.calls.filter(call=>call.url===noticePath).length,requests);assert.equal(f.calls.some(call=>call.url.endsWith('/save')),false);assert.deepEqual(f.project(),original);
  assert.equal(f.root.querySelector('[data-cv-license-blocked]').hidden,false);assert.ok(f.root.querySelector('.composer-work-tab-button'));assert.equal(f.root.querySelector('[data-cv-action=other-model-work]').disabled,false);
  f.click('other-model-work');await until(()=>f.projects().length===2&&f.root.querySelector('[data-cv-field=recipeId]')?.value==='ltx23');assert.deepEqual(f.project(),original);
});

test('H3 notice verification fails closed, retries and keeps a failed confirmation from applying the model',async t=>{
  let getFailed=true,postFailed=true;const f=await fixture(t,{catalog:{recipes:[recipe,h3Recipe]},fetchOverride:async(url,options)=>{if(url!==noticePath)return null;if(!options.body&&getFailed)return Response.json({error:{message:'Offline'}},{status:503});if(options.body&&postFailed)return Response.json(noticeReceipt(false),{status:503});return Response.json(noticeReceipt(Boolean(options.body)));}});
  f.input('recipeId','minimax-h3');await until(()=>noticeButton(f,'retry')&&!noticeButton(f,'retry').hidden);assert.equal(noticeButton(f,'confirm').disabled,true);assert.equal(draftOf(f).recipeId,'ltx23');
  getFailed=false;noticeButton(f,'retry').click();await until(()=>!noticeButton(f,'confirm').disabled);noticeButton(f,'confirm').click();await until(()=>noticeButton(f,'retry')&&!noticeButton(f,'retry').hidden);assert.equal(draftOf(f).recipeId,'ltx23');assert.equal(f.root.querySelector('.cv-model-notice').open,true);
  postFailed=false;noticeButton(f,'retry').click();await until(()=>!noticeButton(f,'confirm').disabled);noticeButton(f,'confirm').click();await until(()=>draftOf(f).recipeId==='minimax-h3');
  assert.equal(f.calls.filter(call=>call.url===noticePath&&call.body).length,2);
});

test('pending H3 installation check hides saved inputs and ignores a response after unmount',async t=>{
  let release;const project=storedProject(restoreVideoDraft({...h3Recipe.defaults,recipeId:'minimax-h3',prompt:'Closed saved work'}));
  const f=await fixture(t,{catalog:{recipes:[h3Recipe]},initialProjects:[project],saved:projectStorage(project),allowBlocked:true,fetchOverride:async url=>url===noticePath?new Promise(resolve=>{release=resolve;}):null});
  await until(()=>release);assert.equal(f.root.querySelector('[data-cv-field=prompt]'),null);assert.equal(f.root.querySelector('[data-composer-execution]').hidden,true);assert.equal(f.calls.some(call=>call.url===noticePath&&call.body),false);
  f.client.unmount();release(Response.json(noticeReceipt(true)));await pause(30);assert.equal(f.root.querySelector('[data-cv-field=prompt]'),null);assert.equal(f.calls.some(call=>call.url.endsWith('/save')),false);
});

test('a changed installation notice version closes an approved H3 work again and uses the new version for confirmation',async t=>{
  let updated=false;const f=await fixture(t,{catalog:{recipes:[h3Recipe,recipe]},fetchOverride:async(url,options)=>url===noticePath?Response.json(noticeReceipt(!updated||Boolean(options.body),updated?'v2':'v1')):null});
  assert.equal(draftOf(f).recipeId,'minimax-h3');assert.equal(f.root.querySelector('.cv-model-notice'),null);updated=true;f.click('refresh');await until(()=>noticeButton(f,'confirm'));
  assert.equal(f.root.querySelector('[data-cv-field=prompt]'),null);assert.equal(f.root.querySelector('[data-cv-result]').children.length,0);noticeButton(f,'confirm').click();await until(()=>f.root.querySelector('[data-cv-field=prompt]'));assert.equal(f.calls.find(call=>call.url===noticePath&&call.body).body.version,'v2');
});

test('H3 reuse is gated before replacing an authored LTX draft',async t=>{
  const f=await fixture(t,{catalog:{recipes:[recipe,h3Recipe]},fetchOverride:async url=>url===noticePath?Response.json(noticeReceipt()):null});
  const take={...timelineJob('reuse-h3'),settings:{...h3Recipe.defaults,recipeId:'minimax-h3',prompt:'Old H3 prompt'}};f.setJobs([take]);f.click('refresh');await until(()=>f.root.querySelector('[data-bin-job=reuse-h3]'));f.click('select-job',take.promptId);await until(()=>f.root.querySelector('[data-cv-action=reuse]'));f.input('prompt','My LTX authored prompt');const before=draftOf(f);
  f.click('reuse');await until(()=>noticeButton(f,'confirm'));assert.deepEqual(draftOf(f),before);noticeButton(f,'cancel').click();await pause(30);assert.deepEqual(draftOf(f),before);
});

test('H3 gallery handoff cancellation preserves the old project without creating an image work',async t=>{
  let requestAck=true;const f=await fixture(t,{catalog:{recipes:[h3Recipe,recipe]},fetchOverride:async(url,options)=>url===noticePath?Response.json(noticeReceipt(requestAck)):url.endsWith('/sources')?Response.json(imageSource(JSON.parse(options.body).assetId||JSON.parse(options.body).sourceId)):null});
  f.input('prompt','Previous H3 shot');await settleSaved(f);const before=structuredClone(f.project()),created=f.calls.filter(call=>call.url.endsWith('/projects')&&call.body).length;requestAck=false;f.client.openImage({assetId:'new-image'});await until(()=>noticeButton(f,'confirm'));
  assert.equal(f.root.querySelector('[data-cv-field=prompt]'),null);noticeButton(f,'cancel').click();await until(()=>f.root.querySelector('[data-cv-action=review-model-notice]')&&!f.root.querySelector('[data-cv-action=review-model-notice]').disabled);
  assert.equal(f.projects().length,1);assert.equal(f.calls.filter(call=>call.url.endsWith('/projects')&&call.body).length,created);assert.deepEqual(f.project(),before);
});

test('batch admission checks H3 scenes even when the active scene uses LTX and cancel sends no generation request',async t=>{
  const project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'LTX first shot'}));project.scenes.push({...structuredClone(project.scenes[0]),id:'scene-h3',name:'H3 second shot',settings:restoreVideoDraft({...h3Recipe.defaults,recipeId:'minimax-h3',prompt:'H3 second shot'})});
  const f=await fixture(t,{catalog:{recipes:[recipe,h3Recipe]},initialProjects:[project],saved:projectStorage(project),fetchOverride:async url=>url===noticePath?Response.json(noticeReceipt()):null});
  assert.equal(draftOf(f).recipeId,'ltx23');f.click('generate-pending');await until(()=>noticeButton(f,'confirm'));noticeButton(f,'cancel').click();await pause(30);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);assert.equal(draftOf(f).recipeId,'ltx23');assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'LTX first shot');
});

test('a notice network failure after a batch scene change releases admission without replacing the newer scene',async t=>{
  let reject;const project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'First LTX shot'}));
  project.scenes.push({...structuredClone(project.scenes[0]),id:'scene-newer',name:'Newer LTX scene',settings:restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'Newer LTX shot'})},{...structuredClone(project.scenes[0]),id:'scene-h3',name:'H3 scene',settings:restoreVideoDraft({...h3Recipe.defaults,recipeId:'minimax-h3',prompt:'H3 shot'})});
  const f=await fixture(t,{catalog:{recipes:[recipe,h3Recipe]},initialProjects:[project],saved:projectStorage(project),fetchOverride:async url=>url===noticePath?new Promise((resolve,fail)=>{reject=fail;}):null});
  f.click('generate-pending');await until(()=>reject);f.click('scene','scene-newer');await until(()=>f.root.querySelector('[data-cv-field=prompt]')?.value==='Newer LTX shot');reject(new Error('Connection failed'));
  await until(()=>!f.root.querySelector('.cv-fields').disabled);assert.equal(draftOf(f).prompt,'Newer LTX shot');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);assert.equal(f.root.querySelector('.cv-model-notice[open]'),null);
});

test('a stale H3 model receipt after changing works cannot replace the new work or leave its fields locked',async t=>{
  let release;const f=await fixture(t,{catalog:{recipes:[recipe,h3Recipe]},fetchOverride:async url=>url===noticePath?new Promise(resolve=>{release=resolve;}):null});
  f.input('prompt','Keep the original work');f.input('recipeId','minimax-h3');await until(()=>release);f.click('new-project');await until(()=>f.projects().length===2);release(Response.json(noticeReceipt(true)));await until(()=>!f.root.querySelector('.cv-fields').disabled);
  assert.equal(draftOf(f).recipeId,'ltx23');assert.equal(draftOf(f).prompt,'');assert.equal(f.projects()[0].scenes[0].settings.prompt,'Keep the original work');assert.equal(f.calls.some(call=>call.url===noticePath&&call.body),false);
});

test('a confirmation response after switching works cannot activate H3 in the new work',async t=>{
  let release;const f=await fixture(t,{catalog:{recipes:[recipe,h3Recipe]},fetchOverride:async(url,options)=>url===noticePath?(options.body?new Promise(resolve=>{release=resolve;}):Response.json(noticeReceipt())):null});
  f.input('prompt','Keep this LTX draft');f.input('recipeId','minimax-h3');await until(()=>noticeButton(f,'confirm'));noticeButton(f,'confirm').click();await until(()=>release);f.click('new-project');await until(()=>f.projects().length===2);release(Response.json(noticeReceipt(true)));await until(()=>!f.root.querySelector('.cv-fields').disabled);
  assert.equal(draftOf(f).recipeId,'ltx23');assert.equal(f.projects()[0].scenes[0].settings.recipeId,'ltx23');assert.equal(f.projects()[0].scenes[0].settings.prompt,'Keep this LTX draft');assert.equal(f.calls.filter(call=>call.url===noticePath&&call.body).length,1);
});

test('leaving a canceled saved H3 work restores both image actions in an existing LTX tab and after remount',async t=>{
  const h3=storedProject(restoreVideoDraft({...h3Recipe.defaults,recipeId:'minimax-h3',mode:'image',prompt:'Preserve the saved H3 work'})),ltxDraft=restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',mode:'image',prompt:''});delete ltxDraft.lastSourceId;
  const ltx=storedProject(ltxDraft,'project-2'),originalH3=structuredClone(h3),originalLTX=structuredClone(ltx);
  const f=await fixture(t,{catalog:{recipes:[recipe,h3Recipe]},initialProjects:[h3,ltx],saved:{...projectStorage(h3),openedProjectIds:{env:[h3.id,ltx.id]}},fetchOverride:async url=>url===noticePath?Response.json(noticeReceipt()):null});enableDialogs(f);noticeButton(f,'cancel').click();f.click('select-project',ltx.id);
  await until(()=>f.root.querySelector('[data-cv-field=recipeId]')?.value==='ltx23'&&!f.root.querySelector('[data-cv-action=choose-image-asset]').disabled);assert.equal(f.root.querySelector('[data-cv-action=choose-image]').disabled,false);
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-cv-action=choose-image-asset]')&&!f.root.querySelector('[data-cv-action=choose-image-asset]').disabled);assert.equal(f.root.querySelector('[data-cv-action=choose-image]').disabled,false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/save')),false);assert.deepEqual(f.projects()[0],originalH3);assert.deepEqual(f.projects()[1],originalLTX);assert.equal(f.root.querySelector('.cv-model-notice[open]'),null);
});

test('opening and polling an older video project without ending-frame settings never schedules a save',async t=>{
  const draft=restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',mode:'text',prompt:''});delete draft.lastSourceId;
  const project={id:'project-1',environmentId:'env',name:'Untitled video',revision:3,autoReleaseMemory:true,scenes:[{id:'scene-first-1',name:'Scene 1',settings:draft,random:true,continuation:null,selectedCandidateId:'',trimStart:0,trimEnd:null,candidates:[]}],clips:[],timeline:[],clipNames:[],hiddenJobIds:[],audioTrack:null,run:null,exports:[]};
  const f=await fixture(t,{initialProjects:[project],saved:{environmentId:'env',draft,projectRefs:{env:{id:project.id,sceneId:project.scenes[0].id}},openedProjectIds:{env:[project.id]}}});
  await pause(850);assert.equal(f.calls.filter(call=>call.url.endsWith('/save')).length,0);assert.equal(f.project().revision,3);assert.deepEqual(f.project().scenes[0].settings,draft);
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.lastSourceId,'','Local defaults retain the optional field.');
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);await pause(850);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/save')).length,0);assert.equal(f.project().revision,3);assert.deepEqual(f.project().scenes[0].settings,draft);
});

test('choosing and removing an ending frame from a pre-existing H3 project both save the real change',async t=>{
  const draft=restoreVideoDraft({...h3Recipe.defaults,recipeId:'minimax-h3',mode:'image',sourceId:'first-image',prompt:'Move from the first frame.'});delete draft.lastSourceId;
  const project={id:'project-1',environmentId:'env',name:'Existing H3 work',revision:3,autoReleaseMemory:true,scenes:[{id:'scene-first-1',name:'Scene 1',settings:draft,random:true,continuation:null,selectedCandidateId:'',trimStart:0,trimEnd:null,candidates:[]}],clips:[],timeline:[],clipNames:[],hiddenJobIds:[],audioTrack:null,run:null,exports:[]};
  const f=await fixture(t,{catalog:{recipes:[h3Recipe]},initialProjects:[project],saved:{environmentId:'env',draft,projectRefs:{env:{id:project.id,sceneId:project.scenes[0].id}},openedProjectIds:{env:[project.id]}},fetchOverride:async(url,options)=>url.endsWith('/sources')?Response.json(imageSource(JSON.parse(options.body).sourceId||'end-image')):null});
  const field=f.root.querySelector('[data-cv-upload=last]');Object.defineProperty(field,'files',{value:[new f.dom.window.File(['image'],'ending.png',{type:'image/png'})]});field.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  await until(()=>f.root.querySelector('[data-cv-action=remove-last-image]')&&!f.root.querySelector('[data-cv-action=remove-last-image]').disabled);await settleSaved(f);
  assert.equal(f.project().revision,4);assert.equal(f.project().scenes[0].settings.lastSourceId,'end-image');f.click('remove-last-image');await settleSaved(f);
  assert.equal(f.project().revision,5);assert.equal(f.project().scenes[0].settings.lastSourceId,'');assert.equal(f.calls.filter(call=>call.url.endsWith('/save')).length,2);
});

test('H3 Base missing models expose compact official setup links without offering a runnable preset',async t=>{
  const unavailable={...h3Recipe,available:false,reason:'Install H3 model files.',models:{primary:[],secondary:[],textEncoders:[],projections:[],vaes:[],audioVaes:[]}};
  const f=await fixture(t,{catalog:{recipes:[unavailable]}});
  assert.equal(f.root.querySelector('[data-cv-field=recipeId]').value,'minimax-h3');
  assert.equal(f.root.querySelector('[data-cv-field=cfg]'),null);assert.equal(f.root.querySelector('[data-cv-field=negativePrompt]'),null);
  assert.equal(f.root.querySelector('[data-cv-field=fps]').readOnly,true);
  assert.equal(f.root.querySelector('[data-cv-field=fps]').value,'24');
  assert.equal(f.root.querySelector('[data-cv-field="models.projection"]'),null);
  const links=[...f.root.querySelectorAll('.cv-model-downloads a')];assert.equal(links.length,6);
  assert.ok(links.every(link=>link.href.startsWith('https:')&&link.rel.includes('noopener')));
  assert.equal(links.at(-1).textContent,'Individual-use application');
  f.input('prompt','A paper boat floats down the stream.');assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

for(const mode of ['text','image'])test(`H3 ${mode} UI payload compiles with native fixture schemas including optional frame identity`,async t=>{
  const schemas=h3FixtureSchemas(),catalog=inspectVideoCatalog({schemas}),item=catalog.recipes.find(row=>row.id==='minimax-h3'),compiled=[];
  let f;f=await fixture(t,{catalog,saved:{environmentId:'env',draft:{...item.defaults,recipeId:item.id,mode,sourceId:mode==='image'?'first-image':'',lastSourceId:mode==='image'?'end-image':'',prompt:'A paper boat drifts from the first frame to the ending frame.',negativePrompt:''}},fetchOverride:async(url,options)=>{
    if(url.endsWith('/sources'))return Response.json(imageSource(JSON.parse(options.body).sourceId));
    if(url.endsWith('/generate')){const body=JSON.parse(options.body),settings=f.project().scenes.find(row=>row.id===body.sceneIds[0]).settings;compiled.push(compileVideoWorkflow({settings,schemas,...(mode==='image'?{sourceImage:'awiw_video_inputs/first.png',lastSourceImage:'awiw_video_inputs/last.png'}:{})}));}return null;
  }});
  assert.equal(f.root.querySelector('button[type=submit]').disabled,false);f.root.querySelector('button[type=submit]').click();await until(()=>f.jobs().length===1);
  assert.equal(compiled.length,1);const graph=compiled[0].prompt,native=Object.values(graph).find(row=>row.class_type==='MiniMaxH3ImageToVideo');assert.ok(native);
  assert.equal(native.inputs.length,124);assert.equal(native.inputs.width,1344);assert.equal(Object.hasOwn(native.inputs,'first_frame'),mode==='image');assert.equal(Object.hasOwn(native.inputs,'last_frame'),mode==='image');
  assert.ok(Object.values(graph).some(row=>row.class_type==='BasicGuider'));assert.ok(Object.values(graph).some(row=>row.class_type==='VAEDecodeAudio'));
  if(mode==='text')assert.equal(f.jobs()[0].settings.lastSourceId,'');
});

test('H3 preserves requested duration on its frame grid while keeping execution bounds, fixed FPS and resolution area',async t=>{
  const f=await fixture(t,{catalog:{recipes:[h3Recipe]}});f.input('prompt','The camera follows a rolling ball.');
  const draft=()=>JSON.parse(f.store.get('awiw.composer.video.v1')).draft;
  assert.equal(draft().steps,20);assert.equal(draft().cfg,1);
  f.input('duration',5.8);assert.equal(draft().frames,141);
  f.input('duration',100);assert.equal(draft().frames,2402);assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  f.input('duration',2);assert.equal(draft().frames,56);assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  f.input('fps',30);assert.equal(draft().fps,24);assert.equal(f.root.querySelector('[data-cv-field=fps]').value,'24');
  f.input('frames',200);const frames=f.root.querySelector('[data-cv-field=frames]');frames.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  assert.equal(draft().frames,192);assert.equal(frames.value,'192');assert.equal(frames.validity.stepMismatch,false);
  f.input('height',1024);assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  assert.ok(f.root.querySelector('[data-cv-generation-reason]').textContent.includes('pixels total'));
  f.input('height',768);assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  f.input('generateAudio',true);assert.ok(f.root.querySelector('[data-cv-field="models.audioVae"]'));
  assert.ok(!f.root.querySelector('.cv-audio-description').textContent.includes('LTX'));
});

test('H3 first and optional ending uploads stay distinct through saving, duplicate setup and mocked generation',async t=>{
  const f=await fixture(t,{catalog:{recipes:[h3Recipe]},fetchOverride:async(url,options)=>url.endsWith('/sources')?Response.json(imageSource(JSON.parse(options.body).name?.startsWith('ending')?'end-image':'first-image')):null});
  f.input('mode','image');f.input('prompt','The flower opens into the final frame.');
  const upload=async(role,name)=>{const field=f.root.querySelector(`[data-cv-upload="${role}"]`);Object.defineProperty(field,'files',{value:[new f.dom.window.File(['image'],name,{type:'image/png'})]});field.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await until(()=>f.root.querySelector(`[data-cv-action="remove-${role==='last'?'last-':''}image"]`)&&!f.root.querySelector('[data-cv-action=choose-image]').disabled);};
  await upload('first','starting.png');await upload('last','ending.png');
  let draft=JSON.parse(f.store.get('awiw.composer.video.v1')).draft;
  assert.equal(draft.sourceId,'first-image');assert.equal(draft.lastSourceId,'end-image');assert.equal(draft.prompt,'The flower opens into the final frame.');
  assert.equal(f.root.querySelectorAll('img[data-cv-source-key]').length,2);
  assert.ok(!f.store.get('awiw.composer.video.v1').includes('base64'));
  await settleSaved(f);assert.equal(f.project().scenes[0].settings.lastSourceId,'end-image');
  f.click('duplicate-scene');await settleSaved(f);
  assert.equal(f.project().scenes[1].settings.sourceId,'first-image');assert.equal(f.project().scenes[1].settings.lastSourceId,'end-image');
  f.root.querySelector('button[type=submit]').click();await until(()=>f.jobs().length===1);
  assert.equal(f.jobs()[0].settings.recipeId,'minimax-h3');assert.equal(f.jobs()[0].settings.lastSourceId,'end-image');assert.equal(f.jobs()[0].settings.sourceId,'first-image');
});

test('H3 ending frame uses the asset picker role and clearing mode or recipe removes its stale reference',async t=>{
  const f=await fixture(t,{catalog:{recipes:[h3Recipe,recipe]},saved:{environmentId:'env',draft:{...h3Recipe.defaults,recipeId:'minimax-h3',mode:'image',sourceId:'first-image',prompt:'Keep my authored movement.'}},fetchOverride:async(url,options)=>url.startsWith('/api/gallery/images?')?Response.json({items:[startingImageAsset('ending-asset')],total:1}):url.endsWith('/sources')?Response.json(imageSource(JSON.parse(options.body).assetId?'end-image':JSON.parse(options.body).sourceId)):null});
  enableDialogs(f);f.click('choose-last-image-asset');await until(()=>f.root.querySelector('[data-ies-choose=ending-asset]'));
  assert.equal(f.root.querySelector('[data-ies-choose=ending-asset]').textContent,'Use as ending frame');f.root.querySelector('[data-ies-choose=ending-asset]').click();
  await until(()=>JSON.parse(f.store.get('awiw.composer.video.v1')).draft.lastSourceId==='end-image'&&!f.root.querySelector('.ies-dialog'));
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.sourceId,'first-image');assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep my authored movement.');
  f.input('mode','text');assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.lastSourceId,'');assert.equal(f.root.querySelector('[data-cv-action=choose-last-image]'),null);
  f.input('mode','image');f.click('choose-last-image-asset');await until(()=>f.root.querySelector('[data-ies-choose=ending-asset]'));f.root.querySelector('[data-ies-choose=ending-asset]').click();
  await until(()=>JSON.parse(f.store.get('awiw.composer.video.v1')).draft.lastSourceId==='end-image'&&!f.root.querySelector('.ies-dialog'));
  f.input('recipeId','ltx23');assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.lastSourceId,'');assert.equal(f.root.querySelector('[data-cv-action=choose-last-image]'),null);
});

test('H3 rehydrates both saved images and a delayed ending import cannot overwrite another setup',async t=>{
  let release;
  const f=await fixture(t,{catalog:{recipes:[h3Recipe]},saved:{environmentId:'env',draft:{...h3Recipe.defaults,recipeId:'minimax-h3',mode:'image',sourceId:'first-image',lastSourceId:'end-image',prompt:'First movement.'}},fetchOverride:async(url,options)=>{
    if(url.startsWith('/api/gallery/images?'))return Response.json({items:[startingImageAsset('late-ending')],total:1});
    if(url.endsWith('/sources')){const body=JSON.parse(options.body);if(body.assetId)return await new Promise(resolve=>{release=()=>resolve(Response.json(imageSource('late-image')));});return Response.json(imageSource(body.sourceId));}return null;
  }});
  assert.equal(f.root.querySelector('[data-cv-source-role=first] img').getAttribute('src'),imageSource('first-image').url);assert.equal(f.root.querySelector('[data-cv-source-role=last] img').getAttribute('src'),imageSource('end-image').url);
  enableDialogs(f);f.click('duplicate-scene');await settleSaved(f);const [first,second]=f.project().scenes.map(row=>row.id);f.click('choose-last-image-asset');await until(()=>f.root.querySelector('[data-ies-choose=late-ending]'));f.root.querySelector('[data-ies-choose=late-ending]').click();await until(()=>release);
  f.click('scene',first);release();await until(()=>f.root.querySelector('[data-cv-source-role=last] img[data-cv-source-key]')&&!f.root.querySelector('[data-cv-action=choose-last-image]').disabled);
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.lastSourceId,'end-image');assert.equal(f.project().scenes.find(row=>row.id===second).settings.lastSourceId,'end-image');
  assert.equal(f.root.querySelector('[data-cv-source-role=last] img').getAttribute('src'),imageSource('end-image').url);
});

test('manual video saves announce confirmed success and background saves remain quiet',async t=>{
  let hold=true,release;
  const f=await fixture(t,{fetchOverride:async url=>{if(hold&&url.endsWith('/save')){hold=false;await new Promise(resolve=>{release=resolve;});}return null;}});
  f.input('prompt','Save this video idea');f.click('save-project');await until(()=>release);
  assert.deepEqual(f.feedback,[]);release();await until(()=>f.feedback.length===1);
  assert.deepEqual(f.feedback,[{message:'Project saved',kind:'success'}]);assert.equal(f.project().scenes[0].settings.prompt,'Save this video idea');
  f.input('prompt','An automatically saved update');await until(()=>f.project().scenes[0].settings.prompt==='An automatically saved update');
  assert.equal(f.feedback.length,1);
});

test('manual video save failures show error feedback and successful retry confirms persistence',async t=>{
  let fail=true;
  const f=await fixture(t,{fetchOverride:async url=>fail&&url.endsWith('/save')?new Response(JSON.stringify({error:{message:'Project disk unavailable'}}),{status:500}):null});
  f.input('prompt','Keep this unsaved video');f.click('save-project');await until(()=>f.feedback.length===1);
  assert.deepEqual(f.feedback,[{message:'Project disk unavailable',kind:'error'}]);assert.equal(f.root.querySelector('[data-cv-storage]').dataset.state,'error');
  fail=false;f.click('retry-save');await until(()=>f.feedback.length===2);
  assert.deepEqual(f.feedback[1],{message:'Project saved',kind:'success'});assert.equal(f.project().scenes[0].settings.prompt,'Keep this unsaved video');
});

test('a video save finishing after navigation never announces a stale result',async t=>{
  let release;
  const f=await fixture(t,{fetchOverride:async url=>{if(url.endsWith('/save'))await new Promise(resolve=>{release=resolve;});return null;}});
  f.input('prompt','A save before leaving Video');f.click('save-project');await until(()=>release);f.client.unmount();release();await pause(40);
  assert.deepEqual(f.feedback,[]);
});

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
  assert.equal(f.root.querySelector('[data-cv-action=refresh] img').getAttribute('src'),'/public/icons/refresh-cw.svg');
  f.input('prompt', 'A paper bird unfolds and flies.'); f.input('random', false); f.input('seed', 123); f.input('duration', 3);
  f.root.querySelector('button[type=submit]').click(); await until(() => f.jobs().length===1&&f.root.querySelector('[data-cv-action=stop]')?.dataset.value===f.jobs()[0].promptId);
  const settings = f.jobs()[0].settings;
  assert.equal(settings.seed, 123); assert.equal(settings.frames, 73); assert.equal(settings.models.primary, models.primary); assert.equal(settings.sourceId, '');
  f.click('stop-project'); await until(() => f.root.textContent.includes('Canceled'));
  assert.deepEqual(f.calls.find(item => item.url.endsWith('/stop')).body, {});
  f.input('prompt', 'Next draft'); const prompt = f.root.querySelector('[data-cv-field=prompt]');
  assert.equal(f.root.querySelector('[data-cv-field=prompt]'), prompt); assert.equal(prompt.value, 'Next draft');
  assert.equal(f.root.querySelector('[data-cv-action=reuse] img').getAttribute('src'),'/public/icons/copy-check.svg');
  f.click('reuse'); await until(() => f.root.querySelector('[data-cv-field=prompt]').value === 'A paper bird unfolds and flies.'); assert.equal(f.root.querySelector('[data-cv-field=random]').checked, false);
  f.click('workflow'); assert.equal(f.workflows[0].format, 'comfy-ui'); assert.equal(f.workflows[0].environmentId, 'env');
  assert.ok(!f.root.querySelector('.cv-editing-grid').contains(f.root.querySelector('button[type=submit]')));
});

test('an automatically selected result follows the current scene take when a later generation is published', async t => {
  const f=await fixture(t),older=timelineJob('older-result'),latest={...timelineJob('latest-result'),status:'queued',files:[]};
  const scene=f.project().scenes[0];scene.candidates=[older];scene.selectedCandidateId=older.promptId;f.setJobs([older]);
  f.click('refresh');await until(()=>f.root.querySelector('.cv-stage video')?.getAttribute('src')===older.files[0].url);
  f.project().scenes[0].candidates.push(latest);f.project().scenes[0].selectedCandidateId=latest.promptId;f.setJobs([latest,older]);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(f.root.querySelector('.cv-stage video'),null);
  latest.status='complete';latest.files=timelineJob('latest-result').files;f.setJobs([latest,older]);
  f.click('refresh');await until(()=>f.root.querySelector('.cv-stage video')?.getAttribute('src')===latest.files[0].url);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'');
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('starting a new generation releases a previous explicit preview but a failed submission preserves it', async t => {
  let fail=true;
  const f=await fixture(t,{fetchOverride:async url=>fail&&url.endsWith('/projects/project-1/generate')?Response.json({error:{message:'Generation admission failed'}},{status:409}):null}),older=timelineJob('pinned-old-result');
  const scene=f.project().scenes[0];scene.candidates=[older];scene.selectedCandidateId=older.promptId;f.setJobs([older]);f.click('refresh');await until(()=>f.root.querySelector('.cv-stage video'));
  f.click('candidate',older.promptId);f.input('prompt','Create a new paper boat scene.');
  f.root.querySelector('button[type=submit]').click();await until(()=>f.root.textContent.includes('Generation admission failed'));
  assert.equal(f.root.querySelector('.cv-stage video').getAttribute('src'),older.files[0].url);
  fail=false;f.root.querySelector('button[type=submit]').click();await until(()=>f.jobs()[0]?.promptId==='video-1');
  await until(()=>!f.root.querySelector('.cv-stage video'));
  const latest={...f.jobs()[0],status:'complete',files:timelineJob('video-1').files};f.setJobs([latest,older]);f.project().run.status='complete';
  f.click('refresh');await until(()=>f.root.querySelector('.cv-stage video')?.getAttribute('src')===latest.files[0].url);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Create a new paper boat scene.');
});

test('an explicit preview chosen during generation remains stable when a newer take finishes', async t => {
  const f=await fixture(t),older=timelineJob('reviewing-old-result'),latest=timelineJob('background-new-result');
  const scene=f.project().scenes[0];scene.candidates=[older];scene.selectedCandidateId=older.promptId;f.setJobs([older]);f.click('refresh');await until(()=>f.root.querySelector('.cv-stage video'));
  f.click('candidate',older.promptId);const player=f.root.querySelector('.cv-stage video');
  f.project().scenes[0].candidates.push(latest);f.project().scenes[0].selectedCandidateId=latest.promptId;f.setJobs([latest,older]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.getAttribute('src'),older.files[0].url);
});

test('an explicit preview reselected while generation admission is pending remains attached after acceptance', async t => {
  let release,entered=false;
  const gate=new Promise(resolve=>{release=resolve;});
  const f=await fixture(t,{fetchOverride:async url=>{if(url.endsWith('/projects/project-1/generate')){entered=true;await gate;}return null;}}),older=timelineJob('review-during-admission');
  const scene=f.project().scenes[0];scene.candidates=[older];scene.selectedCandidateId=older.promptId;f.setJobs([older]);
  f.click('refresh');await until(()=>f.root.querySelector('.cv-stage video'));f.click('view-assemble');f.click('candidate',older.promptId);f.click('view-generate');
  f.input('prompt','A new paper boat scene.');f.root.querySelector('button[type=submit]').click();await until(()=>entered);
  f.click('view-assemble');assert.equal(f.root.querySelector('.cv-media-bin').hidden,false);f.click('candidate',older.promptId);const player=f.root.querySelector('.cv-stage video');
  release();await until(()=>f.jobs()[0]?.promptId==='video-1'&&!f.root.querySelector('[data-cv-action=stop-project]').hidden);
  assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.getAttribute('src'),older.files[0].url);
  const latest={...f.jobs()[0],status:'complete',files:timelineJob('video-1').files};f.setJobs([latest,older]);f.project().run.status='complete';
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.getAttribute('src'),older.files[0].url);
});

test('custom model suggestions are never silently selected and missing selections remain visible', async t => {
  const custom = { ...recipe, setupRequired: true, defaults: { ...recipe.defaults, models: { ...models, primary: '' } } };
  const f = await fixture(t, { catalog: { recipes: [custom] } });
  const primary = f.root.querySelector('[data-cv-field="models.primary"]');
  assert.equal(primary.value, ''); assert.equal(primary.closest('details').open, true); assert.equal(f.root.querySelector('button[type=submit]').disabled, true);
  assert.equal(primary.querySelectorAll('optgroup').length, 2);
  assert.ok(f.root.querySelector('[data-cv-field=recipeId] optgroup').label.includes('Choose model files'));
  f.input('models.primary', models.primary); assert.equal(f.root.querySelector('button[type=submit]').disabled, true);
  assert.match(f.root.querySelector('[data-cv-generation-reason]').textContent,/Describe what should happen/);
  f.input('prompt','A kite rises above the trees.');assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  assert.equal(f.calls.filter(item => item.url.endsWith('/generate')).length, 0);
});

test('offline Video keeps its independent prompt draft and offers one Launcher action in the execution dock', async t => {
  const f = await fixture(t, { offline: true, saved: { environmentId: 'env', draft: { prompt: 'Keep this video draft', recipeId: 'ltx23' } } });
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value, 'Keep this video draft'); assert.equal(f.root.querySelector('button[type=submit]').disabled, true);
  assert.equal(f.root.querySelectorAll('[data-cv-action=launcher]').length, 1);
  const launcher = f.root.querySelector('[data-cv-action=launcher]'); assert.equal(launcher.hidden, false); assert.ok(launcher.closest('.creation-dock'));
  assert.equal(f.root.querySelector('[data-cv-action=start]'), null); assert.equal(f.root.querySelector('.cv-toolbar'), null); assert.equal(f.root.querySelector('[data-cv-environment]'), null);
  f.click('launcher'); assert.deepEqual(f.navigation.at(-1), ['comfy', 'launcher']);
  assert.equal(f.calls.filter(item => item.url.endsWith('/runtime/start')).length, 0);
  assert.equal(f.calls.filter(item => item.url.endsWith('/generate')).length, 0); assert.equal(f.store.has('awiw.composer.image.v1'), false);
});

test('I2V rehydrates a persistent source and gallery handoff never starts generation', async t => {
  const f = await fixture(t, { saved: { environmentId: 'env', draft: { ...recipe.defaults, recipeId: 'ltx23', mode: 'image', sourceId: 'existing-source', prompt: 'A breeze' } } });
  assert.deepEqual(f.calls.find(item => item.url.endsWith('/sources')).body, { sourceId: 'existing-source' });
  assert.ok(f.root.querySelector('img[data-cv-source-key]')); assert.equal(f.root.querySelector('button[type=submit]').disabled, false);
  const reference=f.root.querySelector('.cv-reference-preview img'),stage=reference.closest('.cv-stage');assert.equal(stage.style.getPropertyValue('--cv-media-ratio'),String(1024/768));assert.equal(stage.contains(f.root.querySelector('.cv-reference-caption')),false);
  Object.defineProperties(reference,{naturalWidth:{value:768},naturalHeight:{value:1024}});reference.dispatchEvent(new f.dom.window.Event('load'));assert.equal(stage.style.getPropertyValue('--cv-media-ratio'),'0.75');
  const sourceFrame=f.root.querySelector('.cv-source-media'),workspace=f.root.querySelector('.cv-workspace');
  assert.equal(sourceFrame.style.getPropertyValue('--cv-source-ratio'),'0.75');assert.equal(sourceFrame.dataset.cvOrientation,'portrait');
  assert.equal(workspace.dataset.previewOrientation,'portrait');assert.equal(workspace.style.getPropertyValue('--cv-preview-ratio'),'0.75');
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('.cv-reference-preview img'),reference);assert.equal(stage.style.getPropertyValue('--cv-media-ratio'),'0.75');assert.equal(f.root.querySelector('[data-cv-field=width]').value,'640');assert.equal(f.root.querySelector('[data-cv-field=height]').value,'384');
  f.click('remove-image'); assert.equal(f.root.querySelector('button[type=submit]').disabled, true);
  assert.equal(f.client.openImage({ assetId: 'image-local', environmentId: 'env' }), true);
  await until(() => f.root.querySelector('img[data-cv-source-key]'));
  assert.deepEqual(f.calls.filter(item => item.url.endsWith('/sources')).at(-1).body, { assetId: 'image-local' });
  assert.deepEqual(f.navigation.at(-1), ['composer', 'video']);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value, '');
  assert.equal(f.project().scenes[0].settings.prompt, 'A breeze');
  assert.equal(f.projects().length, 2);
  assert.equal(f.calls.filter(item => item.url.endsWith('/generate')).length, 0);
});

test('Create video saves the old work before creating a clean image draft in a new tab', async t => {
  const f=await fixture(t,{saved:{environmentId:'env',draft:{...recipe.defaults,recipeId:'ltx23',mode:'image',sourceId:'old-source',prompt:'Previous image: a man at a computer.'}},fetchOverride:async(url,options)=>{
    if(url.endsWith('/sources')){const body=JSON.parse(options.body);return Response.json({id:body.assetId?'new-source':'old-source',name:body.assetId?'New landscape.webp':'Old portrait.png',width:1024,height:1536,url:'/api/comfy/environments/env/video/sources/'+(body.assetId?'new-source':'old-source')+'/file'});}return null;
  }});
  const old=f.project();old.scenes[0].candidates=[timelineJob('old-take')];old.scenes[0].selectedCandidateId='old-take';
  f.input('prompt','Unsaved old scene: the man types at his computer.');
  assert.equal(f.client.openImage({assetId:'landscape',name:'New landscape.webp'}),true);
  await until(()=>f.projects().length===2&&!f.root.querySelector('[data-cv-action=refresh]').disabled);
  const created=f.projects()[1],scene=created.scenes[0];
  assert.equal(old.scenes[0].settings.prompt,'Unsaved old scene: the man types at his computer.');assert.equal(old.scenes[0].settings.sourceId,'old-source');assert.equal(old.scenes[0].candidates[0].promptId,'old-take');
  assert.equal(created.name,'New landscape');assert.equal(scene.settings.prompt,'');assert.equal(scene.settings.negativePrompt,'');assert.equal(scene.settings.sourceId,'new-source');assert.equal(scene.settings.mode,'image');assert.deepEqual(scene.candidates,[]);assert.deepEqual(created.timeline,[]);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'');assert.equal(f.root.querySelector('img[data-cv-source-key]').getAttribute('src'),'/api/comfy/environments/env/video/sources/new-source/file');
  const saveAt=f.calls.findIndex(call=>call.url.endsWith('/projects/project-1/save')),sourceAt=f.calls.findIndex(call=>call.body?.assetId==='landscape'),createAt=f.calls.findIndex(call=>call.url.endsWith('/projects')&&call.body?.draft?.sourceId==='new-source');
  assert.ok(saveAt>=0&&sourceAt>saveAt&&createAt>sourceAt);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
  assert.equal(f.root.querySelectorAll('.composer-work-tab').length,2);
});

test('Create video verifies the new image before creating a work and a failure preserves the old source and prompt',async t=>{
  const f=await fixture(t,{saved:{environmentId:'env',draft:{...recipe.defaults,recipeId:'ltx23',mode:'image',sourceId:'old-source',prompt:'Keep the previous scene.'}},fetchOverride:async(url,options)=>url.endsWith('/sources')&&JSON.parse(options.body).assetId?Response.json({error:{message:'Selected image is unavailable.'}},{status:409}):null});
  const sourceUrl=f.root.querySelector('img[data-cv-source-key]').getAttribute('src');
  f.client.openImage({assetId:'unavailable'});await until(()=>f.toasts.includes('Selected image is unavailable.'));
  assert.equal(f.projects().length,1);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep the previous scene.');assert.equal(f.root.querySelector('img[data-cv-source-key]').getAttribute('src'),sourceUrl);assert.equal(f.project().scenes[0].settings.sourceId,'old-source');
});

test('Create video never abandons an old draft when its save fails',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/save')?Response.json({error:{message:'Old draft save failed.'}},{status:500}):null});
  f.input('prompt','Keep this unsaved text.');f.client.openImage({assetId:'new-image'});await until(()=>f.toasts.includes('Old draft save failed.'));
  assert.equal(f.projects().length,1);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep this unsaved text.');assert.equal(f.calls.some(call=>call.body?.assetId==='new-image'),false);
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).recovery['env:project-1'].scenes[0].settings.prompt,'Keep this unsaved text.');
});

test('Create video project creation failures retain the previous draft after image verification',async t=>{
  const f=await fixture(t,{fetchOverride:async(url,options)=>url.endsWith('/projects')&&options.body&&JSON.parse(options.body).draft.sourceId?Response.json({error:{message:'Could not save the new work.'}},{status:500}):null});
  f.input('prompt','Previous work is preserved.');f.client.openImage({assetId:'new-image'});await until(()=>f.toasts.includes('Could not save the new work.'));
  assert.equal(f.projects().length,1);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Previous work is preserved.');assert.equal(f.project().scenes[0].settings.sourceId,'');assert.equal(f.root.querySelector('img[data-cv-source-key]'),null);
});

test('Create video on first entry opens one image work without an extra empty project',async t=>{
  const f=await fixture(t,{initialImage:{assetId:'first-image'}});
  await until(()=>f.root.querySelector('img[data-cv-source-key]'));
  assert.equal(f.projects().length,1);assert.equal(f.projects()[0].scenes[0].settings.sourceId,'source-1');assert.equal(f.projects()[0].scenes[0].settings.prompt,'');assert.equal(f.calls.filter(call=>call.url.endsWith('/projects')&&call.body).length,1);
});

for(const remount of [false,true])test(`Create video with every previous tab closed opens the exact image in a fresh work (${remount?'route remount':'already mounted'})`,async t=>{
  const project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',mode:'image',sourceId:'old-image',lastSourceId:'old-end',prompt:'Keep the closed scene',negativePrompt:'Old negative'})),before=structuredClone(project);
  const f=await fixture(t,{catalog:chooserCatalog,initialProjects:[project],saved:{...projectStorage(project),openedProjectIds:{env:[]}},empty:true,fetchOverride:async(url,options)=>{
    if(url.endsWith('/sources')&&JSON.parse(options.body).assetId==='new-landscape')return Response.json(imageSource('exact-landscape'));
    return null;
  }});
  assert.ok(emptyChooser(f));if(remount)f.client.unmount();
  assert.equal(f.client.openImage({assetId:'new-landscape',name:'New landscape.png'}),true);if(remount)f.client.mount(f.root);
  await until(()=>f.projects().length===2&&f.root.querySelector('img[data-cv-source-key]'));
  assert.equal(emptyChooser(f),null);assert.deepEqual(f.project(),before);
  const draft=draftOf(f);assert.equal(draft.sourceId,'exact-landscape');assert.equal(draft.lastSourceId,'');assert.equal(draft.prompt,'');assert.equal(draft.negativePrompt,'');assert.equal(draft.mode,'image');
  assert.deepEqual(f.projects()[1].scenes[0].candidates,[]);assert.deepEqual(f.projects()[1].timeline,[]);assert.equal(f.root.querySelectorAll('.composer-work-tab').length,1);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/projects')&&call.body).length,1);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Create video from zero tabs uses catalog settings rather than the closed draft settings',async t=>{
  const project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',mode:'image',width:1280,height:1024,steps:59,cfg:8,seed:222,loras:[{name:'previous-lora.safetensors',strengthModel:0.7}],sourceId:'old-image',prompt:'Keep the closed scene'})),before=structuredClone(project);
  const f=await fixture(t,{initialProjects:[project],saved:{...projectStorage(project),openedProjectIds:{env:[]}},empty:true});
  f.client.openImage({assetId:'fresh-source'});await until(()=>f.projects().length===2&&f.root.querySelector('img[data-cv-source-key]'));
  const draft=draftOf(f);for(const key of ['width','height','steps','cfg'])assert.equal(draft[key],recipe.defaults[key]);assert.equal(draft.seed,0);assert.deepEqual(draft.loras,[]);assert.deepEqual(f.project(),before);
});

test('Create video keeps its incoming image when the workspace remounts during source verification',async t=>{
  let held=true,release;const f=await fixture(t,{empty:true,fetchOverride:async(url,options)=>{
    if(url.endsWith('/sources')&&JSON.parse(options.body).assetId==='remounted-image'){if(held){held=false;await new Promise(resolve=>{release=resolve;});}return Response.json(imageSource('remounted-source'));}
    return null;
  }});
  f.client.openImage({assetId:'remounted-image'});await until(()=>release);f.client.unmount();f.client.mount(f.root);release();
  await until(()=>f.projects().length===1&&f.root.querySelector('img[data-cv-source-key]'));
  assert.equal(draftOf(f).sourceId,'remounted-source');assert.equal(emptyChooser(f),null);assert.equal(f.root.querySelectorAll('.composer-work-tab').length,1);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

for(const body of [{sourceId:'uploaded-exact-image'},{promptId:'generated-image-job',fileIndex:2}])test(`zero-tab video handoff imports the exact ${body.sourceId?'uploaded source':'generated output'} identity`,async t=>{
  const f=await fixture(t,{empty:true});f.client.unmount();assert.equal(f.client.openImage({...body,environmentId:'env'}),true);f.client.mount(f.root);
  await until(()=>f.projects().length===1&&f.root.querySelector('img[data-cv-source-key]'));
  assert.deepEqual(f.calls.filter(call=>call.url.endsWith('/sources')).map(call=>call.body),[body]);assert.equal(draftOf(f).sourceId,'source-1');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('zero-tab H3 image handoff waits for approval and carries that receipt into the new work',async t=>{
  let acknowledged=false,reads=0;const f=await fixture(t,{catalog:{recipes:[h3Recipe]},empty:true,fetchOverride:async(url,options)=>{
    if(url!==noticePath)return null;if(options.body)acknowledged=true;else reads++;return Response.json(noticeReceipt(acknowledged));
  }});
  f.client.openImage({assetId:'new-h3-image'});await until(()=>noticeButton(f,'confirm'));
  assert.ok(emptyChooser(f));assert.equal(f.projects().length,0);assert.equal(f.calls.some(call=>call.url.endsWith('/projects')&&call.body),false);noticeButton(f,'confirm').click();
  await until(()=>f.projects().length===1&&f.root.querySelector('[data-cv-field=recipeId]')?.value==='minimax-h3'&&!f.root.querySelector('[data-cv-action=new-project]').disabled);
  assert.equal(reads,1);assert.equal(draftOf(f).sourceId,'source-1');assert.equal(draftOf(f).mode,'image');assert.equal(f.root.querySelector('[data-cv-license-blocked]').hidden,true);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Create video disables AI and video admission until the new image work is ready',async t=>{
  let release;
  const f=await fixture(t,{fetchOverride:async(url,options)=>{
    if(url.split('?')[0]==='/api/video/ideas/status')return Response.json({runtime:{ready:true,models:[{id:'qwen3-8b',name:'Qwen3 8B',installed:true},{id:'gemma4-e4b',name:'Gemma 4 E4B',installed:true,vision:{installed:true}}]},textModelId:'qwen3-8b',imageModelId:'gemma4-e4b',imageReady:true,textReady:true,runs:[]});
    if(url.endsWith('/sources')&&JSON.parse(options.body).assetId)await new Promise(resolve=>{release=resolve;});return null;
  }});
  f.input('prompt','The old scene.');const panel=f.root.querySelector('[data-cvai-panel]');panel.open=true;panel.dispatchEvent(new f.dom.window.Event('toggle',{bubbles:true}));await until(()=>!f.root.querySelector('[data-cvi-action=generate]').disabled);
  f.client.openImage({assetId:'new-image'});await until(()=>release);
  assert.equal(f.root.querySelector('[data-cvi-action=generate]').disabled,true);assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.equal(f.client.openImage({assetId:'another-image'}),false);
  release();await until(()=>f.projects().length===2&&!f.root.querySelector('[data-cvi-action=generate]').disabled);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'');
});

test('cross-environment Create video keeps old work and rejects a delayed old environment history response',async t=>{
  let hold=false,release,selected='env';const oldJob=timelineJob('old-environment-video');
  const f=await fixture(t,{pollMs:30,fetchOverride:async(url,options)=>{
    if(url==='/api/comfy/environments')return Response.json({items:[{id:'env',name:'Old Comfy',defaultForNewWork:selected==='env'},{id:'other',name:'New Comfy',defaultForNewWork:selected==='other'}]});
    if(url==='/api/comfy/environments/env/video/jobs'&&hold){hold=false;await new Promise(resolve=>{release=resolve;});return Response.json({items:[oldJob]});}
    if(url==='/api/comfy/environments/other/video/jobs')return Response.json({items:[]});
    if(url==='/api/comfy/environments/other/video/sources')return Response.json({id:'other-image',name:'Other image.png',width:1024,height:1536,url:'/api/comfy/environments/other/video/sources/other-image/file'});
    return null;
  }});
  Object.defineProperty(f.dom.window.document,'hidden',{configurable:true,value:false});
  f.input('prompt','Preserve the old environment scene.');f.input('fps',30);hold=true;await until(()=>release);
  selected='other';f.click('refresh');await until(()=>JSON.parse(f.store.get('awiw.composer.video.v1')).generationEnvironmentId==='other');f.client.openImage({assetId:'new-image',environmentId:'other'});
  await until(()=>JSON.parse(f.store.get('awiw.composer.video.v1')).environmentId==='other');
  release();await pause(120);
  const saved=JSON.parse(f.store.get('awiw.composer.video.v1'));
  assert.equal(saved.environmentId,'other');assert.equal(saved.draft.prompt,'');assert.equal(saved.draft.fps,24);assert.equal(saved.draft.sourceId,'other-image');
  assert.equal(f.root.querySelector('[data-cv-bin]').textContent.includes('old-environment-video'),false);
  assert.equal(f.project().environmentId,'env');assert.equal(f.project().scenes[0].settings.prompt,'Preserve the old environment scene.');assert.equal(f.projects()[1].environmentId,'other');
});

test('starting image upload is environment-scoped and only the opaque source id is persisted', async t => {
  const f = await fixture(t); f.input('prompt', 'The leaves sway'); f.input('mode', 'image');
  const input = f.root.querySelector('[data-cv-upload]'), file = new f.dom.window.File(['image bytes'], 'reference.png', { type: 'image/png' });
  Object.defineProperty(input, 'files', { value: [file] }); input.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  await until(() => f.root.querySelector('img[data-cv-source-key]'));
  const call = f.calls.find(item => item.url.endsWith('/sources'));
  assert.equal(call.url, '/api/comfy/environments/env/video/sources'); assert.equal(call.body.name, 'reference.png'); assert.match(call.body.dataUrl, /^data:image\/png;base64,/);
  const saved = f.store.get('awiw.composer.video.v1'); assert.ok(!saved.includes('base64')); assert.equal(JSON.parse(saved).draft.sourceId, 'source-1');
  f.input('random', false); f.root.querySelector('button[type=submit]').click(); await until(() => f.calls.some(item => item.url.endsWith('/generate')));
  assert.equal(f.jobs()[0].settings.sourceId, 'source-1');
});

const startingImageAsset = (id, extra = {}) => ({ id, file: id + '.png', mediaType: 'image', availability: 'available', format: 'png', width: 1024, height: 768, ...extra });

test('Starting image can search image assets and imports only the chosen identity without replacing the prompt or generating', async t => {
  const f = await fixture(t, { fetchOverride: async (url, options) => {
    if (url.startsWith('/api/gallery/images?')) {
      const query = new URL(url, 'http://local').searchParams.get('q');
      return Response.json({ items: query ? [startingImageAsset('moon')] : [startingImageAsset('portrait'), startingImageAsset('missing', { availability: 'missing' }), startingImageAsset('video', { mediaType: 'video', format: 'mp4' }), startingImageAsset('animated', { format: 'gif' })], total: query ? 1 : 4 });
    }
    if (url.endsWith('/sources') && options.body) assert.equal(options.method, 'POST');
    return null;
  } });
  enableDialogs(f); f.input('prompt', 'The moon rises behind the mountain.'); f.input('mode', 'image');
  assert.equal(f.calls.some(call => call.url.startsWith('/api/gallery/images?')), false);
  const opener = f.root.querySelector('[data-cv-action=choose-image-asset]'); assert.ok(opener.closest('.cv-source')); opener.click();
  await until(() => f.root.querySelector('[data-ies-choose=portrait]'));
  const modal = f.root.querySelector('.ies-dialog'); assert.equal(modal.open, true);
  assert.equal(modal.querySelector('[data-ies-file]'), null); assert.equal(modal.querySelectorAll('[data-ies-choose]').length, 1);
  assert.equal(modal.querySelector('[data-ies-choose]').textContent, 'Use as starting image');
  const params = new URL(f.calls.find(call => call.url.startsWith('/api/gallery/images?')).url, 'http://local').searchParams;
  assert.equal(params.get('mediaType'), 'image'); assert.equal(params.get('limit'), '24'); assert.equal(params.get('offset'), '0');
  const search = modal.querySelector('[data-ies-search]'); search.value = 'moon'; search.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  await until(() => f.root.querySelector('[data-ies-choose=moon]')); f.root.querySelector('[data-ies-choose=moon]').click();
  await until(() => !f.root.querySelector('.ies-dialog') && f.root.querySelector('img[data-cv-source-key]'));
  assert.deepEqual(f.calls.find(call => call.url.endsWith('/sources')).body, { assetId: 'moon' });
  assert.equal(f.root.querySelector('img[data-cv-source-key]').getAttribute('src'), '/api/comfy/environments/env/video/sources/source-1/file');
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.sourceId, 'source-1');
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value, 'The moon rises behind the mountain.');
  assert.equal(f.calls.filter(call => call.url.endsWith('/generate')).length, 0);
});

test('a failed Starting image asset replacement preserves the current source and prompt and allows retry in the chooser', async t => {
  let attempts = 0;
  const f = await fixture(t, { saved: { environmentId: 'env', draft: { ...recipe.defaults, recipeId: 'ltx23', mode: 'image', sourceId: 'source-1', prompt: 'Keep the camera moving slowly.' } }, fetchOverride: async (url, options) => {
    if (url.startsWith('/api/gallery/images?')) return Response.json({ items: [startingImageAsset('replacement')], total: 1 });
    if (url.endsWith('/sources') && JSON.parse(options.body).assetId) {
      return ++attempts === 1 ? Response.json({ error: { message: 'Original image is unavailable.' } }, { status: 409 }) : Response.json({ id: 'source-2', name: 'replacement.png', width: 1024, height: 768, url: '/api/comfy/environments/env/video/sources/source-2/file' });
    }
    return null;
  } });
  enableDialogs(f); const originalUrl = f.root.querySelector('img[data-cv-source-key]').getAttribute('src');
  f.click('choose-image-asset'); await until(() => f.root.querySelector('[data-ies-choose=replacement]'));
  f.root.querySelector('[data-ies-choose=replacement]').click();
  await until(() => f.root.querySelector('[data-ies-asset-error]')?.hidden === false && !f.root.querySelector('[data-ies-choose=replacement]').disabled);
  assert.equal(f.root.querySelector('.ies-dialog').open, true);
  assert.equal(f.root.querySelector('img[data-cv-source-key]').getAttribute('src'), originalUrl);
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.sourceId, 'source-1');
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value, 'Keep the camera moving slowly.');
  f.root.querySelector('[data-ies-choose=replacement]').click();
  await until(() => !f.root.querySelector('.ies-dialog') && JSON.parse(f.store.get('awiw.composer.video.v1')).draft.sourceId === 'source-2');
  assert.equal(attempts, 2); assert.equal(f.root.querySelector('[data-cv-field=prompt]').value, 'Keep the camera moving slowly.');
  assert.equal(f.calls.filter(call => call.url.endsWith('/generate')).length, 0);
});

test('an asset chooser opened for another scene cannot import its image into the newly selected scene', async t => {
  const f = await fixture(t, { fetchOverride: async url => url.startsWith('/api/gallery/images?') ? Response.json({ items: [startingImageAsset('old-scene-image')], total: 1 }) : null });
  enableDialogs(f); f.input('prompt', 'First scene motion.'); f.input('mode', 'image'); f.click('duplicate-scene'); f.input('prompt', 'Second scene motion.');
  await settleSaved(f); const [first, second] = f.project().scenes.map(item => item.id);
  f.click('scene', first); await until(() => f.root.querySelector('[data-cv-field=prompt]').value === 'First scene motion.');
  f.click('choose-image-asset'); await until(() => f.root.querySelector('[data-ies-choose=old-scene-image]'));
  f.click('scene', second); await until(() => f.root.querySelector('[data-cv-field=prompt]').value === 'Second scene motion.');
  f.root.querySelector('[data-ies-choose=old-scene-image]').click();
  await until(() => f.root.querySelector('[data-ies-asset-error]')?.hidden === false);
  assert.match(f.root.querySelector('[data-ies-asset-error]').textContent, /setup changed/i);
  assert.equal(f.calls.filter(call => call.url.endsWith('/sources')).length, 0);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value, 'Second scene motion.');
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.sourceId, '');
  assert.equal(f.calls.filter(call => call.url.endsWith('/generate')).length, 0);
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

test('a removed Video environment retains its work and uses the current registration while ignoring stale result replies', async t => {
  let hold = false, release;
  const f = await fixture(t, { fetchOverride: async url => hold && url.endsWith('/jobs') ? new Promise(resolve => { release = resolve; }) : null });
  f.input('prompt', 'Keep across environments'); hold = true; f.click('refresh'); await until(() => release);
  f.client.unmount(); hold = false; f.setEnvironments([{ id: 'new-env', name: 'New Comfy', root: 'C:/Other' }]); f.client.mount(f.root);
  await until(() => JSON.parse(f.store.get('awiw.composer.video.v1')).generationEnvironmentId==='new-env' && !f.root.querySelector('[data-cv-action=refresh]').disabled);
  release(new Response(JSON.stringify({ items: [{ promptId: 'stale', status: 'complete', files: [{ filename: 'stale.mp4', url: '/api/comfy/stale' }] }] })));
  await pause(30); assert.equal(f.root.querySelector('video'), null);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep across environments');assert.equal(draftOf(f).prompt,'Keep across environments');assert.equal(f.calls.some(call=>call.url.includes('/environments/new-env/video/projects')&&call.body),false);
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).environmentId, 'env');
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
  const f = await fixture(t); f.input('prompt', 'Keep my motion'); f.input('memoryMode', 'conservative');
  f.input('width', 768); f.input('height', 512); f.input('duration', 8); f.input('fps', 30);
  const before = draftOf(f); f.click('recommend');
  assert.equal(f.root.querySelector('[data-cv-field=memoryMode]').value, 'balanced'); assert.equal(f.root.querySelector('[data-cv-field=prompt]').value, 'Keep my motion');
  for (const name of ['width', 'height', 'frames', 'fps', 'steps', 'cfg']) assert.equal(draftOf(f)[name], before[name], name + ' was not recommended');
  assert.ok(f.root.textContent.includes('Test GPU')); assert.ok(f.root.textContent.includes('24.0 GB VRAM')); assert.ok(f.root.textContent.includes('64 GB RAM'));
  assert.equal(f.calls.filter(item => item.url.endsWith('/generate')).length, 0);
});

test('a partial hardware recommendation changes only its explicit settings', async t => {
  const f = await fixture(t, { catalog: { recommendation: { memoryMode: 'conservative', settings: { steps: 12 } } } });
  f.input('width', 768); f.input('height', 512); f.input('duration', 8);
  const before = draftOf(f); f.click('recommend');
  assert.equal(draftOf(f).steps, 12); assert.equal(draftOf(f).memoryMode, 'conservative');
  for (const name of ['width', 'height', 'frames', 'fps', 'cfg']) assert.equal(draftOf(f)[name], before[name]);
});

test('an explicit recipe recommendation does not silently replace the authored size or duration with its recipe defaults',async t=>{
  const alternative={...structuredClone(recipe),id:'ltx23-alternative',family:'ltx23',defaults:{...structuredClone(recipe.defaults),width:512,height:256,frames:97,fps:16}};
  const f=await fixture(t,{catalog:{recipes:[recipe,alternative],recommendation:{recipeId:alternative.id,settings:{steps:12}}}});
  f.input('width',768);f.input('height',512);f.input('duration',8);f.input('fps',30);const before=draftOf(f);f.click('recommend');
  await until(()=>draftOf(f).recipeId===alternative.id&&draftOf(f).steps===12);
  for(const name of ['width','height','frames','fps'])assert.equal(draftOf(f)[name],before[name]);
});

for (const mode of ['image', 'reference']) test('cross-owner result reuse restores ' + mode + ' inputs under the result owner into a new work', async t => {
  const settings = restoreVideoDraft({ ...recipe.defaults, recipeId: recipe.id, samplingProfileId: 'recorded-four-step-profile', steps: 4, mode, prompt: 'Original result prompt', sourceId: mode === 'image' ? 'worker-first' : '', lastSourceId: mode === 'image' ? 'worker-last' : '', ...(mode === 'reference' ? { referenceSourceIds: ['worker-b', 'worker-a'], refImageSize: 'max', guideSourceId: 'worker-guide' } : {}) });
  const project = storedProject({ ...settings, samplingProfileId: 'base', steps: 20, mode: 'text', prompt: 'Keep my current edit', sourceId: '', lastSourceId: '', referenceSourceIds: [], guideSourceId: '' });
  const job = { environmentId: 'worker', promptId: 'worker-job', name: 'Completed take', origin: 'composer-video', status: 'complete', settings, files: [{ filename: 'take.mp4', url: '/api/comfy/environments/worker/output?promptId=worker-job&index=0' }] };
  project.scenes[0].candidates = [job]; project.scenes[0].selectedCandidateId = job.promptId;
  const f = await fixture(t, { initialProjects: [project], saved: projectStorage(project), fetchOverride: async (url, options) => {
    if (url.endsWith('/environments')) return Response.json({ items: [{ id: 'env', name: 'Original' }, { id: 'worker', name: 'Worker' }] });
    if (url.endsWith('/video/sources')) { const { sourceId } = JSON.parse(options.body); return Response.json({ ...imageSource(sourceId), url: '/api/comfy/environments/worker/video/sources/' + sourceId + '/file' }); }
    return null;
  } });
  const details=f.root.querySelector('.cv-result-settings');assert.match(details.textContent,/recorded-four-step-profile/);
  const rows=Object.fromEntries([...details.querySelectorAll('dt')].map(dt=>[dt.textContent,dt.nextElementSibling.textContent]));assert.equal(rows.Steps,'4');
  if(mode==='reference'){assert.equal(rows['Reference images'],'Picture 1: worker-b · Picture 2: worker-a');assert.equal(rows['Starting frame'],'worker-guide');}
  f.input('prompt', 'Keep my latest edit'); f.click('reuse');
  await until(() => f.projects().length === 2 && draftOf(f).prompt === settings.prompt);
  assert.equal(f.projects()[0].scenes[0].settings.prompt, 'Keep my latest edit');
  const reused = f.projects()[1]; assert.equal(reused.environmentId, 'worker'); assert.deepEqual(reused.scenes[0].settings, settings);
  const restores = f.calls.filter(call => call.url.endsWith('/video/sources'));
  assert.ok(restores.length > 0); assert.ok(restores.every(call => call.url.includes('/environments/worker/')));
  assert.deepEqual(restores.map(call => call.body.sourceId), mode === 'image' ? ['worker-first', 'worker-last'] : ['worker-b', 'worker-a', 'worker-guide']);
  assert.ok(f.toasts.some(message => /New video/.test(message))); assert.deepEqual(job.settings, settings);
  assert.equal(f.calls.some(call => call.url.endsWith('/generate')), false);
});

test('cross-owner source restoration failure preserves the original work and its latest edit', async t => {
  const settings = restoreVideoDraft({ ...recipe.defaults, recipeId: recipe.id, mode: 'image', prompt: 'Old result', sourceId: 'worker-missing' });
  const project = storedProject({ ...settings, mode: 'text', sourceId: '', prompt: 'Current work' });
  project.scenes[0].candidates = [{ environmentId: 'worker', promptId: 'worker-job', status: 'complete', settings, files: [{ filename: 'take.mp4', url: '/api/comfy/environments/worker/output?promptId=worker-job&index=0' }] }];
  project.scenes[0].selectedCandidateId = 'worker-job';
  const f = await fixture(t, { initialProjects: [project], saved: projectStorage(project), fetchOverride: async url => {
    if (url.endsWith('/environments')) return Response.json({ items: [{ id: 'env', name: 'Original' }, { id: 'worker', name: 'Worker' }] });
    if (url.endsWith('/video/sources')) return Response.json({ error: { message: 'Original source is missing' } }, { status: 404 });
    return null;
  } });
  f.input('prompt', 'Latest work stays here'); f.click('reuse');
  await until(() => f.toasts.includes('Original source is missing'));
  assert.equal(f.projects().length, 1); assert.equal(draftOf(f).prompt, 'Latest work stays here');
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).environmentId, 'env');
  assert.equal(f.project().scenes[0].settings.prompt, 'Latest work stays here');
});

for(const status of ['complete','failed'])test('the result shows automatic Assets registration '+status+' separately from its saved native video',async t=>{
  const settings=restoreVideoDraft({...recipe.defaults,recipeId:recipe.id,prompt:'Saved result'}),project=storedProject(settings);
  project.scenes[0].candidates=[{environmentId:'env',promptId:'saved-job',status:'complete',settings,files:[{filename:'saved.mp4',subfolder:'AWIW/Video',url:'/api/comfy/environments/env/output?promptId=saved-job&index=0'}],assetRegistrations:{0:status==='complete'?{status,assetId:'saved-asset',path:'C:/Comfy/output/AWIW/Video/saved.mp4'}:{status,error:'Library write failed'}}}];
  project.scenes[0].selectedCandidateId='saved-job';
  const f=await fixture(t,{initialProjects:[project],saved:projectStorage(project)}),box=f.root.querySelector('[data-cv-result-save]');
  assert.ok(f.root.querySelector('video'));assert.equal(f.project().scenes[0].candidates[0].status,'complete');
  if(status==='complete'){assert.equal(box.querySelector('code').textContent,'C:/Comfy/output/AWIW/Video/saved.mp4');assert.equal(box.querySelector('[role=alert]'),null);}
  else{assert.match(box.textContent,/video is saved.*Assets registration failed/);assert.match(box.textContent,/Library write failed/);assert.equal(box.querySelector('[data-cv-action=open-result-asset]').textContent,'Retry Assets registration');}
  assert.equal(f.calls.some(call=>call.url.endsWith('/asset')||call.url.endsWith('/generate')),false);
});

test('Video model preparation keeps its execution owner, exact bundle and return destination',async t=>{
  const f=await fixture(t);f.input('prompt','Preserve this draft');const before=draftOf(f);f.click('hub');
  const [section,target]=f.navigation.at(-1);assert.equal(section,'comfy');const params=new URLSearchParams(target.split('?')[1]);
  assert.equal(target.split('?')[0],'model-hub');assert.equal(params.get('environmentId'),'env');assert.equal(params.get('bundle'),'ltx23');assert.equal(params.get('returnTo'),'composer/video');
  assert.deepEqual(draftOf(f),before);
});

test('legacy native prompt recovery prepares only its text encoder under the saved helper owner',async t=>{
  const project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:recipe.id,mode:'image',sourceId:'source-1',prompt:'Keep current video editing'}));
  const contextKey=JSON.stringify(['env',project.id,project.scenes[0].id,'image','source-1',false]),snapshot={prompt:'Keep current video editing',intent:'',model:'missing-gemma.safetensors',sourceName:'Starting image',durationSeconds:2,includeAudio:false};
  const assistance={records:{[contextKey]:{...snapshot,snapshot,seed:0,maxLength:512}},run:{environmentId:'env',promptId:'legacy-helper',status:'running',contextKey,snapshot}};
  const workerBinding=executionBinding('worker','worker-installation');
  const f=await fixture(t,{initialProjects:[project],saved:projectStorage(project),extraStorage:{'awiw.composer.video.prompt-assist.v1':assistance},fetchOverride:async url=>{
    if(url.endsWith('/environments'))return Response.json({items:[{id:'env',name:'Original owner',defaultForNewWork:true},{id:'worker',name:'Execution worker',currentForNewWork:true,runtimeState:'ready',executionBinding:workerBinding}]});
    if(url.endsWith('/video/prompt-assist/catalog'))return Response.json({ready:false,models:[],reason:'Install the legacy text encoder'});
    if(url.endsWith('/video/prompt-assist/jobs/legacy-helper'))return Response.json({promptId:'legacy-helper',status:'running'});
    return null;
  }});
  const panel=f.root.querySelector('[data-cvai-panel]');panel.open=true;panel.dispatchEvent(new f.dom.window.Event('toggle'));
  await until(()=>f.root.querySelector('[data-cvp-action=models]')?.hidden===false);
  const before=draftOf(f);f.root.querySelector('[data-cvp-action=models]').click();
  const [section,target]=f.navigation.at(-1),params=new URLSearchParams(target.split('?')[1]);assert.equal(section,'comfy');
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).generationEnvironmentId,'worker');
  assert.equal(params.get('environmentId'),'env');assert.equal(params.get('bundle'),'ltx23');assert.equal(params.get('components'),'textEncoder');assert.equal(params.get('returnTo'),'composer/video');
  assert.deepEqual(draftOf(f),before);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('an installed acceleration configuration requires an explicit new-work action and leaves Base available',async t=>{
  const profile={id:'ready-4step',name:'Installed H3 four-step',steps:4,fixedSteps:true,available:true,loraRequired:true,loraPattern:'^ready-turbo\\.safetensors$',matchingLoras:['H3/ready-turbo.safetensors'],supportedModelBasename:h3Models.primary};
  const r={...structuredClone(h3Recipe),samplingProfiles:[{id:'base',name:'Base',available:true,steps:20},profile]};
  const f=await fixture(t,{empty:true,catalog:{recipes:[r]}});
  assert.equal(f.projects().length,0);assert.ok(f.root.querySelector('[data-cv-action=choose-video-model][data-value=minimax-h3]'));
  assert.ok(f.root.querySelector('[data-cv-action=start-video-configuration]'));assert.equal(f.calls.some(call=>call.url.endsWith('/video/projects')&&call.body),false);
  f.click('start-video-configuration','minimax-h3/ready-4step');await until(()=>f.projects().length===1&&draftOf(f).samplingProfileId==='ready-4step');
  assert.equal(draftOf(f).steps,4);assert.deepEqual(draftOf(f).loras,[{name:'H3/ready-turbo.safetensors',strengthModel:1,strengthClip:0,phase:'both'}]);
  assert.equal(f.root.querySelector('[data-cv-action=start-video-configuration]'),null);assert.equal(r.defaults.steps,20);
  f.input('steps',4);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(f.projects().length,1);assert.equal(draftOf(f).samplingProfileId,'ready-4step');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

for(const reference of [false,true])test('missing '+(reference?'Ref':'FL')+' acceleration prepares its exact bundle instead of the Base bundle',async t=>{
  const id=reference?'minimax-h3-ref2va':'minimax-h3',profile={id:'missing-4step',name:'Missing accelerator',steps:4,available:false,loraRequired:true,loraPattern:'^missing.safetensors$',matchingLoras:[]};
  const r={...structuredClone(h3Recipe),id,modes:reference?['reference']:['text','image'],samplingProfiles:[{id:'base',name:'Base',available:true,steps:20},profile]};
  const draft=restoreVideoDraft({...r.defaults,recipeId:id,mode:reference?'reference':'text'}),project=storedProject(draft);
  const f=await fixture(t,{initialProjects:[project],saved:projectStorage(project),catalog:{recipes:[r]}});const before=draftOf(f);f.click('sampling-hub');
  const [section,target]=f.navigation.at(-1),params=new URLSearchParams(target.split('?')[1]);assert.equal(section,'comfy');
  assert.equal(params.get('environmentId'),'env');assert.equal(params.get('bundle'),reference?'minimax-h3-ref2va':'minimax-h3-fl2va-turbo');assert.equal(params.get('returnTo'),'composer/video');
  if(reference)assert.equal(params.get('components'),'turbo');assert.deepEqual(draftOf(f),before);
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
  assert.equal(f.root.querySelector('.cv-fields').disabled,false);assert.equal(f.root.querySelector('[data-cv-project-name]').disabled,false);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Original scene');assert.equal(f.project().name,'Untitled video');
});

test('late source responses cannot attach an image to a different selected scene',async t=>{
  let release;const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/sources')?new Promise(resolve=>{release=resolve;}):null});
  f.input('prompt','First scene');f.click('add-scene');const ids=[...f.root.querySelectorAll('[data-cv-generation] option')].map(item=>item.value);f.input('prompt','Second scene');
  f.input('mode','image');const input=f.root.querySelector('[data-cv-upload]'),file=new f.dom.window.File(['image bytes'],'Second scene.png',{type:'image/png'});
  Object.defineProperty(input,'files',{value:[file]});input.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await until(()=>release);f.click('scene',ids[0]);await until(()=>f.root.querySelector('[data-cv-field=prompt]').value==='First scene');
  release(new Response(JSON.stringify({id:'late-source',name:'Late.png',width:640,height:384,url:'/api/comfy/environments/env/video/sources/late-source/file'})));await until(()=>f.toasts.some(item=>item.includes('scene changed')));
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.sourceId,'');assert.equal(f.root.querySelector('img[data-cv-source-key]'),null);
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

test('late playback rejections cannot stop a newer clip, restarted sequence or remounted workspace',async t=>{
  const f=await fixture(t),pending=[];
  f.dom.window.HTMLMediaElement.prototype.play=function(){return new Promise((resolve,reject)=>pending.push({video:this,resolve,reject}));};
  f.dom.window.HTMLMediaElement.prototype.pause=function(){};
  const jobs=['late-play-one','late-play-two'].map(id=>({promptId:id,name:id,status:'complete',settings:{...recipe.defaults,recipeId:'ltx23'},files:[{filename:id+'.mp4',url:'/api/comfy/environments/env/output?promptId='+id+'&index=0',duration:4}]}));
  f.setJobs(jobs);f.project().timeline=jobs.map((job,index)=>({id:'late-play-'+index,name:job.name,source:{kind:'job',promptId:job.promptId,fileIndex:0},sourceInfo:job.files[0],trimStart:0,trimEnd:2}));
  f.click('refresh');await until(()=>f.root.querySelectorAll('.cv-clip').length===2&&!f.root.querySelector('[data-cv-action=refresh]').disabled);
  f.click('play-sequence');const old=f.root.querySelector('.cv-stage video');old.currentTime=2;old.dispatchEvent(new f.dom.window.Event('timeupdate'));
  assert.equal(f.root.querySelector('.cv-clip.is-selected').dataset.clipId,'late-play-1');
  pending[0].reject(new Error('An old clip could not start'));await pause(0);
  assert.equal(f.root.querySelector('[data-cv-action=play-sequence]').textContent,'Pause sequence');assert.deepEqual(f.toasts,[]);
  f.click('play-sequence');f.click('play-sequence');const firstRestart=pending.at(-1);
  f.click('play-sequence');f.click('play-sequence');assert.equal(pending.at(-1).video,firstRestart.video);
  firstRestart.reject(new f.dom.window.DOMException('An earlier request was interrupted','AbortError'));await pause(0);
  assert.equal(f.root.querySelector('[data-cv-action=play-sequence]').textContent,'Pause sequence');
  const beforeUnmount=pending.at(-1);f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
  f.click('play-sequence');beforeUnmount.reject(new Error('An earlier workspace closed'));await pause(0);
  assert.equal(f.root.querySelector('[data-cv-action=play-sequence]').textContent,'Pause sequence');assert.deepEqual(f.toasts,[]);
  pending.at(-1).reject(new Error('The current video cannot play'));await until(()=>f.root.querySelector('[data-cv-action=play-sequence]').textContent==='Play sequence');
  assert.deepEqual(f.toasts,['The current video cannot play']);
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

test('duration remains primary when FPS changes and memory controls live in generation settings',async t=>{
  const f=await fixture(t),duration=f.root.querySelector('[data-cv-field=duration]'),fps=f.root.querySelector('[data-cv-field=fps]');
  assert.equal(duration.closest('details'),null);assert.equal(fps.closest('details'),null);assert.equal(duration.closest('.cv-timing-row'),fps.closest('.cv-timing-row'));
  f.input('duration',3);assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.frames,73);assert.equal(duration.value,'3');
  f.input('fps',16);assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).draft.frames,49);assert.equal(f.root.querySelector('[data-cv-field=frames]').closest('details').open,false);
  assert.equal(f.root.querySelector('[data-cv-field=duration]'),duration);assert.equal(f.root.querySelector('[data-cv-field=fps]'),fps);assert.equal(duration.value,'3.06');assert.equal(f.root.querySelector('[data-cv-field=frames]').value,'49');assert.match(f.root.querySelector('[data-cv-frame-label]').textContent,/49 frames.*3\.06 seconds/);
  assert.equal(f.root.querySelectorAll('[data-cv-field=memoryMode]').length,1);assert.ok(f.root.querySelector('.cv-settings-drawer').contains(f.root.querySelector('[data-cv-field=memoryMode]')));assert.equal(f.root.querySelector('.cv-toolbar'),null);assert.ok(f.root.textContent.includes('keeps your requested duration'));
  enableDialogs(f);f.click('open-settings');
  f.input('prompt','Keep the motion while adjusting memory');const auto=f.root.querySelector('[data-cv-auto-release]');assert.equal(auto.checked,true);auto.checked=false;auto.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  await until(()=>f.project().autoReleaseMemory===false);assert.equal(f.project().scenes[0].settings.prompt,'Keep the motion while adjusting memory');f.click('release-memory');await until(()=>f.toasts.some(item=>item.includes('Requested model unloading')));
  assert.deepEqual(f.calls.find(item=>item.url.endsWith('/memory/release')).body,{});assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep the motion while adjusting memory');
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cv-auto-release]').checked,false);
});

test('visible video dimensions and labelled orientation buttons stay in sync after swaps, manual edits and form rebuilds',async t=>{
  const f=await fixture(t);f.input('prompt','Keep this motion while changing its framing.');
  const fields=()=>Object.fromEntries(['width','height','duration','fps'].map(key=>[key,f.root.querySelector(`[data-cv-field=${key}]`)]));
  const pressed=()=>Object.fromEntries([...f.root.querySelectorAll('[data-cv-action=shape]')].map(button=>[button.dataset.value,button.getAttribute('aria-pressed')]));
  const dimensions=()=>[Number(fields().width.value),Number(fields().height.value)];
  const originalDraft=JSON.parse(f.store.get('awiw.composer.video.v1')).draft;
  for(const [key,field] of Object.entries(fields())) {
    assert.ok(field.closest('.cv-generation-timing'),key);assert.equal(field.closest('details'),null,key);assert.equal(field.closest('[hidden]'),null,key);assert.equal(field.closest('.cv-settings-drawer'),null,key);
  }
  assert.equal(fields().width.closest('.cv-timing-row'),fields().height.closest('.cv-timing-row'));
  const orientation=f.root.querySelector('.cv-orientation');assert.equal(orientation.getAttribute('role'),'group');assert.equal(orientation.getAttribute('aria-label'),'Orientation');
  assert.deepEqual([...orientation.querySelectorAll('button')].map(button=>button.textContent),['Landscape','Portrait']);
  assert.deepEqual(dimensions(),[640,384]);assert.deepEqual(pressed(),{landscape:'true',portrait:'false'});
  const emptyStage=f.root.querySelector('.cv-stage:has(.cv-empty)');assert.equal(emptyStage.dataset.cvOrientation,'landscape');
  f.click('shape','portrait');assert.deepEqual(dimensions(),[384,640]);assert.deepEqual(pressed(),{landscape:'false',portrait:'true'});
  assert.equal(f.root.querySelector('.cv-stage'),emptyStage);assert.equal(emptyStage.dataset.cvOrientation,'portrait');assert.equal(emptyStage.style.getPropertyValue('--cv-media-ratio'),String(384/640));
  f.click('shape','landscape');assert.deepEqual(dimensions(),[640,384]);assert.deepEqual(pressed(),{landscape:'true',portrait:'false'});
  const width=fields().width,height=fields().height;
  f.input('width',320);assert.deepEqual(pressed(),{landscape:'false',portrait:'true'});
  f.input('height',288);assert.deepEqual(pressed(),{landscape:'true',portrait:'false'});
  f.input('width',288);assert.deepEqual(dimensions(),[288,288]);assert.deepEqual(pressed(),{landscape:'false',portrait:'false'});
  assert.equal(emptyStage.dataset.cvOrientation,'square');assert.equal(emptyStage.style.getPropertyValue('--cv-media-ratio'),'1');
  assert.equal(fields().width,width);assert.equal(fields().height,height);
  f.click('shape','portrait');assert.deepEqual(dimensions(),[288,288]);assert.deepEqual(pressed(),{landscape:'false',portrait:'false'});
  f.input('mode','image');assert.deepEqual(dimensions(),[288,288]);assert.deepEqual(pressed(),{landscape:'false',portrait:'false'});
  const draft=JSON.parse(f.store.get('awiw.composer.video.v1')).draft;
  assert.equal(draft.prompt,originalDraft.prompt);assert.equal(draft.frames,originalDraft.frames);assert.equal(draft.fps,originalDraft.fps);assert.deepEqual(draft.models,originalDraft.models);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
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
  const loraSection=f.root.querySelector('.cv-loras'),drawer=f.root.querySelector('.cv-settings-drawer');
  assert.equal(loraSection.parentElement,f.root.querySelector('.video-materials-column'));assert.equal(loraSection.closest('fieldset'),f.root.querySelector('.cv-fields'));assert.equal(drawer.contains(loraSection),false);assert.equal(f.root.querySelector('[data-cv-detail=loras]'),null);assert.equal(f.root.querySelectorAll('[data-cv-action=add-lora]').length,1);assert.equal(loraSection.querySelector('[data-cv-summary=loras]').textContent,'0');assert.equal(drawer.open,false);
  f.input('prompt','Slow waves');f.click('add-lora');await until(()=>f.root.querySelector('[data-clp-action=add-asset]'));f.root.querySelector('[data-clp-action=add-asset]').click();await until(()=>f.root.querySelector('.cv-lora-thumb img'));
  assert.equal(f.root.querySelector('.cv-lora-name strong').textContent,'Ocean motion');assert.equal(f.root.querySelector('.cv-lora-thumb img').getAttribute('src'),'/api/models/video-lora/preview?v=preview-v1');assert.equal(f.root.querySelector('[data-cv-field="loras.0.strengthModel"]'),null);
  f.root.querySelector('[data-clp-action=close]').click();f.input('loras.0.weight',.6);f.click('lora-advanced');f.input('loras.0.strengthClip',.25);f.input('loras.0.phase','high');
  assert.equal(f.root.querySelector('[data-cv-field="loras.0.strengthModel"]').getAttribute('aria-label'),'Model weight');assert.equal(f.root.querySelector('[data-cv-field="loras.0.strengthClip"]').getAttribute('aria-label'),'Text weight');
  assert.equal(f.root.querySelector('[data-cv-action=lora-advanced]').getAttribute('aria-label'),'Advanced settings for motion.safetensors');assert.equal(f.root.querySelector('[data-cv-action=lora-advanced]').getAttribute('aria-expanded'),'true');assert.ok(f.root.querySelector('.cv-loras').textContent.includes('Text weight is shared across both stages.'));assert.equal(f.root.querySelector('.cv-loras').closest('dialog'),null);
  await until(()=>f.project().scenes[0].settings.loras?.[0]?.phase==='high');assert.deepEqual(f.project().scenes[0].settings.loras,[{name:'motion.safetensors',strengthModel:.6,strengthClip:.25,phase:'high'}]);assert.equal(f.project().scenes[0].settings.prompt,'Slow waves');
  f.click('duplicate-scene');f.input('loras.0.strengthModel',.8);const first=f.root.querySelector('[data-cv-generation] option').value;f.click('scene',first);await until(()=>f.root.querySelector('[data-cv-field="loras.0.strengthModel"]').value==='0.6');assert.equal(f.calls.filter(item=>item.url.endsWith('/generate')).length,0);
});

test('inline video LoRA triggers hydrate saved selections, add only missing words, and stay in the explicit generation payload',async t=>{
  const asset={id:'saved-motion',file:'motion.safetensors',fileRevision:'motion-r1',availability:'available',displayName:'Ocean motion',metadataSummary:{triggerWords:['ocean motion','smooth waves']}};
  const videoRecipe={...recipe,loraSupport:{available:true,clip:true,phases:['both','high','low']}};
  const draft=restoreVideoDraft({...recipe.defaults,recipeId:recipe.id,prompt:'Slow waves',loras:[{name:asset.file,strengthModel:.6,strengthClip:.25,phase:'high'}]}),project=storedProject(draft);
  const f=await fixture(t,{catalog:{recipes:[videoRecipe]},saved:projectStorage(project),initialProjects:[project],fetchOverride:async url=>{
    if(url.startsWith('/api/models?'))return Response.json({items:[asset],total:1});
    if(url.endsWith('/lora-transfer'))return Response.json({verified:true,environmentId:'env',modelId:asset.id,fileRevision:asset.fileRevision,lora:{name:asset.file}});return null;
  }});
  enableDialogs(f);await until(()=>f.root.querySelectorAll('.cv-trigger').length===2);
  assert.equal(f.root.querySelector('[data-cv-field="loras.0.strengthClip"]').value,'0.25');assert.equal(f.root.querySelector('[data-cv-field="loras.0.phase"]').value,'high');f.click('lora-advanced','0');
  const field=f.root.querySelector('[data-cv-field="loras.0.weight"]');assert.equal(field.value,'0.6');assert.equal(field.required,true);assert.equal(field.hasAttribute('placeholder'),false);assert.match(f.root.querySelector('.cv-lora-mixed').textContent,/0.6.*0.25/);assert.deepEqual(draftOf(f).loras,[{name:asset.file,strengthModel:.6,strengthClip:.25,phase:'high'}]);
  assert.equal(f.root.querySelector('.cv-settings-drawer').open,false);assert.equal(f.root.querySelectorAll('.cv-loras').length,1);assert.equal(f.root.querySelector('.cv-loras').closest('dialog'),null);
  f.input('prompt','x'.repeat(16000));f.click('lora-trigger','0:0');await until(()=>f.root.textContent.includes('at most 16000'));assert.equal(draftOf(f).prompt.length,16000);assert.equal(draftOf(f).prompt.includes('ocean motion'),false);
  f.input('prompt','Slow waves, ocean motion');assert.equal(f.root.querySelector('[data-cv-action=lora-trigger][data-value="0:0"]').disabled,true);
  f.click('lora-trigger','0:1');assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Slow waves, ocean motion, smooth waves');assert.equal(f.root.querySelector('[data-cv-action=lora-trigger][data-value="0:1"]').disabled,true);
  f.input('loras.0.weight',.45);assert.equal(field.required,true);assert.equal(field.hasAttribute('placeholder'),false);assert.equal(f.root.querySelector('.cv-lora-mixed'),null);assert.deepEqual(draftOf(f).loras,[{name:asset.file,strengthModel:.45,strengthClip:.45,phase:'high'}]);
  f.click('lora-advanced');assert.equal(f.root.querySelector('[data-cv-field="loras.0.phase"]').value,'high');f.input('loras.0.strengthClip',.2);f.input('loras.0.phase','low');await settleSaved(f);
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled&&f.root.querySelectorAll('.cv-trigger').length===2);
  assert.equal(f.root.querySelector('.cv-settings-drawer').open,false);assert.equal(f.root.querySelector('[data-cv-field="loras.0.strengthClip"]').value,'0.2');assert.equal(f.root.querySelector('[data-cv-field="loras.0.phase"]').value,'low');assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
  f.root.querySelector('button[type=submit]').click();await until(()=>f.jobs().length===1);
  assert.equal(f.jobs()[0].settings.prompt,'Slow waves, ocean motion, smooth waves');assert.deepEqual(f.jobs()[0].settings.loras,[{name:asset.file,strengthModel:.45,strengthClip:.2,phase:'low'}]);
  assert.equal(f.root.querySelector('[data-cv-action=remove-lora]').closest('fieldset').disabled,true);const before=structuredClone(draftOf(f));f.click('lora-trigger','0:1');assert.deepEqual(draftOf(f),before);
  f.click('stop-project');await until(()=>!f.root.querySelector('[data-cv-action=add-lora]').matches(':disabled'));f.click('remove-lora','0');assert.equal(f.root.querySelectorAll('.cv-lora').length,0);assert.equal(f.root.querySelector('[data-cv-summary=loras]').textContent,'0');assert.equal(f.root.querySelector('[data-cv-action=lora-advanced]'),null);assert.equal(f.root.querySelector('[data-cv-action=add-lora]').disabled,false);assert.equal(f.dom.window.document.activeElement,f.root.querySelector('[data-cv-action=add-lora]'));
});

test('video LoRA expert panels belong to each scene and filename, including migration of the old global view',async t=>{
  const rows=['one.safetensors','two.safetensors'].map(name=>({name,strengthModel:.8,strengthClip:.3,phase:'high'}));
  const videoRecipe={...recipe,loraSupport:{available:true,clip:true,phases:['both','high','low']}};
  const draft=restoreVideoDraft({...recipe.defaults,recipeId:recipe.id,prompt:'Keep this scene',loras:rows}),project=storedProject(draft);
  const f=await fixture(t,{catalog:{recipes:[videoRecipe]},saved:{...projectStorage(project),loraAdvanced:true},initialProjects:[project],fetchOverride:async url=>url.startsWith('/api/models?')?Response.json({items:[],total:0}):null});
  assert.equal(f.root.querySelector('[data-cv-action=lora-advanced][data-value="0"]').getAttribute('aria-expanded'),'true');assert.equal(f.root.querySelector('[data-cv-action=lora-advanced][data-value="1"]').getAttribute('aria-expanded'),'true');
  f.root.querySelector('.cv-lora-list').scrollTop=89;f.click('lora-advanced','0');assert.equal(f.root.querySelector('.cv-lora-list').scrollTop,89);assert.equal(f.root.querySelector('[data-cv-field="loras.0.strengthClip"]'),null);assert.equal(f.root.querySelector('[data-cv-field="loras.1.strengthClip"]').value,'0.3');
  f.click('remove-lora','0');assert.equal(f.root.querySelector('[data-cv-lora-name]').dataset.cvLoraName,'two.safetensors');assert.equal(f.root.querySelector('[data-cv-field="loras.0.strengthClip"]').value,'0.3');assert.equal(f.root.querySelector('[data-cv-field="loras.0.phase"]').value,'high');assert.equal(f.dom.window.document.activeElement,f.root.querySelector('[data-cv-action=remove-lora]'));
  const firstScene=f.root.querySelector('[data-cv-generation]').value;f.click('duplicate-scene');assert.equal(f.root.querySelector('[data-cv-action=lora-advanced]').getAttribute('aria-expanded'),'true');f.click('lora-advanced','0');assert.equal(f.root.querySelector('[data-cv-field="loras.0.strengthClip"]'),null);
  f.click('scene',firstScene);await until(()=>f.root.querySelector('[data-cv-field="loras.0.strengthClip"]'));assert.equal(f.root.querySelector('[data-cv-action=lora-advanced]').getAttribute('aria-expanded'),'true');await settleSaved(f);
  const saved=JSON.parse(f.store.get('awiw.composer.video.v1'));assert.equal(saved.loraAdvanced,false);assert.ok(Object.keys(saved.loraDetails).length>=2);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('inline video LoRA only exposes supported expert controls and preserves model-only weights',async t=>{
  const videoRecipe={...recipe,loraSupport:{available:true,clip:false,phases:['both']}};
  const draft=restoreVideoDraft({...recipe.defaults,recipeId:recipe.id,prompt:'A boat moves',loras:[{name:'model-only.safetensors',strengthModel:.7,strengthClip:0,phase:'both'}]}),project=storedProject(draft);
  const f=await fixture(t,{catalog:{recipes:[videoRecipe]},saved:projectStorage(project),initialProjects:[project],fetchOverride:async url=>url.startsWith('/api/models?')?Response.json({items:[],total:0}):null});
  assert.equal(f.root.querySelector('[data-cv-action=lora-advanced]'),null);assert.equal(f.root.querySelector('[data-cv-field="loras.0.phase"]'),null);assert.equal(f.root.querySelector('[data-cv-field="loras.0.strengthClip"]'),null);
  const weight=f.root.querySelector('[data-cv-field="loras.0.weight"]');assert.equal(weight.min,'-10');assert.equal(weight.max,'10');assert.equal(weight.value,'0.7');f.input('loras.0.weight',-.25);await settleSaved(f);
  assert.deepEqual(f.project().scenes[0].settings.loras,[{name:'model-only.safetensors',strengthModel:-.25,strengthClip:0,phase:'both'}]);assert.equal(f.root.querySelector('.cv-loras').closest('dialog'),null);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('video draft restoration defers omitted LoRA text weights until loader capability is known and preserves explicit values',()=>{
  const value={recipeId:recipe.id,loras:[{name:'model-only.safetensors',strengthModel:.7,phase:'both'}]};
  assert.equal(Object.hasOwn(restoreVideoDraft(value).loras[0],'strengthClip'),false);
  assert.equal(restoreVideoDraft(value,{loraSupport:{clip:false}}).loras[0].strengthClip,0);
  assert.equal(restoreVideoDraft(value,{loraSupport:{clip:true}}).loras[0].strengthClip,.7);
  assert.equal(restoreVideoDraft({...value,loras:[{...value.loras[0],strengthClip:.2}]},{loraSupport:{clip:false}}).loras[0].strengthClip,.2);
});

for(const source of ['project','legacy draft'])test(`restored ${source} with omitted LoRA text weight generates through the native model-only loader`,async t=>{
  const schemas=h3FixtureSchemas();delete schemas.LoraLoader;
  const catalog=inspectVideoCatalog({schemas}),profile=catalog.recipes.find(item=>item.id==='ltx23'),name=schemas.LoraLoaderModelOnly.input.required.lora_name[0][0],compiled=[];
  assert.equal(profile.loraSupport.clip,false);
  const draft={...profile.defaults,recipeId:profile.id,prompt:'A boat floats down the stream.',loras:[{name,strengthModel:.7,phase:'both'}]},project=storedProject(draft);
  let f;f=await fixture(t,{catalog,saved:source==='project'?projectStorage(project):{environmentId:'env',draft},initialProjects:source==='project'?[project]:[],fetchOverride:async(url,options)=>{
    if(url.startsWith('/api/models?'))return Response.json({items:[],total:0});
    if(url.endsWith('/generate')){const body=JSON.parse(options.body),settings=f.project().scenes.find(item=>item.id===body.sceneIds[0]).settings;compiled.push(compileVideoWorkflow({settings,schemas}));}
    return null;
  }});
  assert.deepEqual(draftOf(f).loras,[{name,strengthModel:.7,strengthClip:0,phase:'both'}]);assert.equal(f.root.querySelector('[data-cv-action=lora-advanced]'),null);assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  f.root.querySelector('button[type=submit]').click();await until(()=>f.jobs().length===1);
  assert.equal(compiled.length,1);const loader=Object.values(compiled[0].prompt).find(item=>item.class_type==='LoraLoaderModelOnly');assert.equal(loader.inputs.strength_model,.7);assert.equal(Object.hasOwn(loader.inputs,'strength_clip'),false);assert.equal(f.jobs()[0].settings.loras[0].strengthClip,0);
});

test('inline video LoRA shows the scene limit and allows removal when the loader becomes unavailable',async t=>{
  const rows=Array.from({length:16},(_,index)=>({name:'motion-'+index+'.safetensors',strengthModel:1,strengthClip:0,phase:'both'}));
  const videoRecipe={...recipe,loraSupport:{available:true,clip:false,phases:['both']}};
  const draft=restoreVideoDraft({...recipe.defaults,recipeId:recipe.id,prompt:'Preserved motion',loras:rows}),project=storedProject(draft);
  const f=await fixture(t,{catalog:{recipes:[videoRecipe]},saved:projectStorage(project),initialProjects:[project],fetchOverride:async url=>url.startsWith('/api/models?')?Response.json({items:[],total:0}):null});
  assert.equal(f.root.querySelector('[data-cv-action=add-lora]').disabled,true);assert.equal(f.root.querySelector('[data-cv-summary=loras]').textContent,'16');f.click('remove-lora','0');assert.equal(f.root.querySelector('[data-cv-action=add-lora]').disabled,false);assert.equal(f.root.querySelectorAll('.cv-lora').length,15);
  videoRecipe.loraSupport.available=false;videoRecipe.loraSupport.reason='LoRA loader is missing';f.click('refresh');await until(()=>f.root.querySelector('.cv-loras .cv-error')?.textContent==='LoRA loader is missing');
  assert.equal(f.root.querySelector('[data-cv-action=add-lora]').disabled,true);assert.equal(f.root.querySelector('[data-cv-action=remove-lora]').disabled,false);f.click('remove-lora','0');assert.equal(draftOf(f).loras.length,14);assert.equal(draftOf(f).prompt,'Preserved motion');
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
  const f=await fixture(t),job={promptId:'loading-model',status:'running',createdAt:new Date().toISOString(),stage:{id:'loading'},progress:{node:{id:'1',label:'LTX model',value:null,max:null}},files:[]};f.setJobs([job]);f.click('refresh');await until(()=>f.root.querySelector('[data-composer-progress]:not([hidden])'));assert.ok(f.root.querySelector('[data-cv-execution-title]').textContent.includes('Loading models'));assert.equal(f.root.querySelector('progress').hasAttribute('value'),false);
  f.setJobs([{...job,stage:{id:'preparing-sampling'}}]);f.click('refresh');await until(()=>f.root.textContent.includes('model weights may still be transferring'));
  const completed={...job,status:'complete',settings:recipe.defaults,stage:{id:'complete'},delivery:{status:'failed',error:{message:'Requested container unavailable'}},files:[{role:'preview',filename:'saved.mp4',url:'/api/comfy/environments/env/output?promptId=loading-model&index=0'}]};f.setJobs([completed]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);f.click('select-job',completed.promptId);await until(()=>f.root.querySelector('.cv-stage video'));assert.ok(f.root.textContent.includes('video was generated and its MP4 is saved'));assert.ok(f.root.textContent.includes('Requested container unavailable'));assert.equal(f.root.querySelector('[data-cv-result] a[download]').getAttribute('href'),completed.files[0].url);
  const player=f.root.querySelector('.cv-stage video');f.setJobs([{...completed,delivery:{status:'complete',warning:'The converted video is available here, but the save folder could not be reached.'}}]);f.click('refresh');await until(()=>f.root.textContent.includes('save folder could not be reached'));assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(f.root.textContent.includes('Requested container unavailable'),false);
});

test('shared video workbar owns New Open tabs and modes; bottom Save remains serialized',async t=>{
  let release,hold=true;const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/save')&&hold?new Promise(resolve=>{release=()=>resolve(null);}):null});
  const status=f.root.querySelector('[data-cv-storage]'),save=f.root.querySelector('[data-cv-action=save-project]'),dock=f.root.querySelector('.creation-dock'),topbar=f.root.querySelector('[data-composer-workbar="video"]');
  assert.equal(save.disabled,false);assert.ok(dock.contains(save));assert.ok(dock.contains(status));assert.ok(topbar.querySelector('.composer-workbar-actions [data-cv-action=new-project]'));assert.ok(topbar.querySelector('.composer-workbar-actions [data-cv-action=open-projects]'));
  assert.equal(save.getAttribute('aria-label'),'Save work');assert.ok(save.querySelector('img'));assert.equal(save.textContent,'');
  assert.equal(status,save);assert.match(save.title,/Save work.*Project saved/);assert.equal(dock.querySelector('.cv-project-save-status'),null);
  assert.equal(f.root.querySelector('[data-cv-projects-panel]'),null);assert.equal(f.root.querySelector('[data-cv-resize-projects]'),null);assert.equal(topbar.querySelectorAll('.composer-work-tab-button').length,1);
  const mode=topbar.querySelector('[data-cv-action=view-generate]');assert.ok(mode.classList.contains('composer-work-mode'));assert.equal(mode.getAttribute('aria-pressed'),'true');assert.equal(mode.getAttribute('role'),null);assert.ok(f.root.querySelector('.cv-work-open-dialog').contains(f.root.querySelector('[data-cv-project-list]')));
  assert.equal(mode.textContent.trim(),'Create video');assert.equal(topbar.querySelector('[data-cv-action=view-assemble]').textContent.trim(),'Arrange clips');
  for(const [action,glyph] of [['rename-project','pencil'],['duplicate-project','copy'],['open-settings','sliders-horizontal']]){const control=topbar.querySelector(`[data-cv-action="${action}"]`);assert.ok(control.classList.contains('composer-control-bare'));assert.equal(control.textContent,'');assert.equal(control.style.getPropertyValue('--composer-control-icon'),`url('/public/icons/${glyph}.svg')`);assert.equal(control.querySelector('img').getAttribute('src'),`/public/icons/${glyph}.svg`);assert.equal(control.title,control.getAttribute('aria-label'));}
  f.click('view-assemble');assert.equal(f.root.querySelector('[data-cv-action=save-project]'),save);assert.equal(f.root.querySelector('[data-cv-action=view-assemble]').getAttribute('aria-pressed'),'true');f.click('view-generate');
  f.input('prompt','First manual edit');assert.equal(save.disabled,false);assert.equal(status.dataset.state,'dirty');f.click('save-project');await until(()=>release);assert.equal(save.disabled,true);assert.equal(status.dataset.state,'saving');
  f.input('prompt','Edit during save');hold=false;release();await until(()=>f.project().scenes[0].settings.prompt==='Edit during save'&&status.dataset.state==='saved');assert.equal(save.disabled,false);const saves=f.calls.filter(item=>item.url.endsWith('/save'));assert.equal(saves.length,2);assert.deepEqual(saves.map(item=>item.body.saveKind),['manual','auto']);assert.equal(saves[0].body.scenes[0].settings.prompt,'First manual edit');assert.equal(saves[1].body.scenes[0].settings.prompt,'Edit during save');assert.equal(f.project().saveKind,'auto');
});

test('new authoring stays automatic after a delayed manual save and a failed follow-up save while metadata changes preserve manual saving',async t=>{
  let releaseManual,releaseAuto,saves=0;
  const f=await fixture(t,{fetchOverride:async url=>{
    if(!url.endsWith('/save'))return null;
    if(++saves===1)return new Promise(resolve=>{releaseManual=()=>resolve(null);});
    if(saves===2)return new Promise(resolve=>{releaseAuto=()=>resolve(Response.json({error:{message:'Autosave disk unavailable'}},{status:503}));});
    return null;
  }});enableDialogs(f);
  f.input('prompt','The deliberately saved movement');f.click('save-project');await until(()=>releaseManual);
  f.input('prompt','New movement typed while saving');releaseManual();await until(()=>releaseAuto);
  assert.equal(f.project().saveKind,'manual');assert.equal(f.project().scenes[0].settings.prompt,'The deliberately saved movement');
  f.click('open-projects');await until(()=>f.calls.some(call=>call.url==='/api/comfy/video/projects'));await until(()=>f.root.querySelector('[data-cv-projects-empty]').textContent!=='Loading projects…');
  assert.equal(f.root.querySelector('[data-saved-work=project-1] [data-save-kind]').dataset.saveKind,'auto');
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-saved-work=project-1] [data-save-kind]').dataset.saveKind,'auto');
  releaseAuto();await until(()=>f.root.textContent.includes('Autosave disk unavailable'));
  assert.equal(f.root.querySelector('[data-saved-work=project-1] [data-save-kind]').dataset.saveKind,'auto');
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'New movement typed while saving');
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).recovery['env:project-1'].scenes[0].settings.prompt,'New movement typed while saving');
  assert.deepEqual(f.calls.filter(call=>call.url.endsWith('/save')).map(call=>call.body.saveKind),['manual','auto']);
  f.click('close-projects');f.click('save-project');await until(()=>f.project().scenes[0].settings.prompt==='New movement typed while saving'&&f.project().saveKind==='manual'&&!f.root.querySelector('[data-cv-action=save-project]').disabled);
  const title=f.root.querySelector('[data-cv-project-name]');title.value='Only the work title changes';title.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.equal(f.root.querySelector('[data-saved-work=project-1] [data-save-kind]').dataset.saveKind,'manual');
  await until(()=>f.project().name==='Only the work title changes');assert.equal(f.project().saveKind,'manual');
});

test('save warnings stay in the work notice and icon tooltip while the footer contains no saved text',async t=>{
  const f=await fixture(t,{storageAvailable:false}),dock=f.root.querySelector('.creation-dock'),save=dock.querySelector('[data-cv-action=save-project]');
  assert.equal(save.textContent,'');assert.equal(save.getAttribute('aria-label'),'Save work');assert.equal(save.dataset.state,'error');assert.match(save.title,/browser could not save the draft/);assert.match(f.root.querySelector('[data-cv-notice] [role=alert]').textContent,/browser could not save the draft/);assert.ok(save.querySelector('img'));assert.equal(dock.textContent.includes('Project saved'),false);
});

test('Projects list supports keyboard focus and selection while preserving internal environment resolution',async t=>{
  const f=await fixture(t);const single=f.root.querySelector('[data-cv-project]');assert.equal(single.hidden,true);assert.ok(single.nextElementSibling.matches('[data-cv-saved-controls]'));assert.ok(single.nextElementSibling.nextElementSibling.matches('[data-cv-project-list]'));assert.equal(f.root.querySelectorAll('[data-cv-project-row]').length,1);
  f.input('prompt','Saved in the first project');f.click('new-project');await until(()=>f.projects().length===2&&f.root.querySelector('[data-cv-project]').value==='project-2');
  const rows=[...f.root.querySelectorAll('[data-cv-project-row]')],current=rows.find(row=>row.dataset.cvProjectRow==='project-2'),first=rows.find(row=>row.dataset.cvProjectRow==='project-1');current.focus();current.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}));assert.equal(f.dom.window.document.activeElement,first);assert.equal(current.getAttribute('aria-pressed'),'true');assert.equal(single.value,'project-2');first.click();await until(()=>f.root.querySelector('[data-cv-field=prompt]').value==='Saved in the first project');assert.equal(single.value,'project-1');assert.equal(first.getAttribute('aria-pressed'),'true');assert.equal(f.root.querySelector('[data-cv-project-row="project-1"]'),first);
  const title=f.root.querySelector('[data-cv-project-name]');title.value='Renamed first project';title.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));current.click();await until(()=>single.value==='project-2'&&!current.disabled);assert.equal(f.project().name,'Renamed first project');assert.equal(first.querySelector('strong').textContent,'Renamed first project');assert.equal(f.root.querySelector('[data-cv-project-row="project-1"]'),first);first.click();await until(()=>single.value==='project-1'&&!first.disabled);assert.equal(title.value,'Renamed first project');
  f.setEnvironments([{id:'env',name:'My Comfy',root:'C:/Comfy'},{id:'other',name:'Other Comfy',root:'D:/Comfy'}]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-cv-environment]'),null);assert.equal(f.root.querySelector('.cv-environment'),null);assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).environmentId,'env');
  assert.equal(f.calls.filter(item=>item.url==='/api/comfy/environments/other/video/catalog').length,0);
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
  const workspace=f.root.querySelector('.cv-workspace');assert.equal(workspace.dataset.previewOrientation,'portrait');assert.equal(workspace.style.getPropertyValue('--cv-preview-ratio'),'0.5');
  const tools=f.root.querySelector('.cv-result-tools');for(const control of tools.querySelectorAll('.composer-icon-button')){assert.ok(control.getAttribute('aria-label'));assert.ok(control.querySelector('img').getAttribute('src').startsWith('/public/icons/'));}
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
  const f=await fixture(t,{offline:true,saved:{environmentId:'env',draft:{...recipe.defaults,recipeId:'ltx23',prompt:'Keep this setting'}}});f.client.unmount();assert.equal(f.client.receiveVideo({assetId:'asset-local',name:'Imported boat',videoUrl:'https://untrusted/ignore.mp4'}),true);f.client.mount(f.root);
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
  let hold=false,release;const f=await fixture(t,{fetchOverride:async(url,options)=>{if(hold&&url.endsWith('/projects/project-1')&&!options.body)return new Promise(resolve=>{release=resolve;});}});f.input('prompt','First project');f.click('new-project');await until(()=>f.projects().length===2&&!f.root.querySelector('[data-cv-action=new-project]').disabled);f.input('prompt','Second project');f.click('save-project');await until(()=>f.root.querySelector('[data-cv-action=save-project]').getAttribute('aria-busy')!=='true');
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
  assert.equal(f.root.querySelector('[data-cv-action=rename-clip] img').getAttribute('src'),'/public/icons/pencil.svg');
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

test('Video Open distinguishes same-title saved records by their own compact model and scene summary without fetching media',async t=>{
  const first=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'A harbor at dawn'}),'project-1');
  const second=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'A forest lantern on the trail'}),'project-2');
  first.name=second.name='Same title';
  const summaries=[first,second].map(project=>({id:project.id,name:project.name,environmentId:project.environmentId,environmentRegistered:true,revision:project.revision,saveKind:'manual',workSummary:{recipeId:'ltx23',prompt:project.scenes[0].settings.prompt,width:640,height:384,frames:49,fps:24},exports:[]}));
  const f=await fixture(t,{initialProjects:[first,second],saved:projectStorage(first),fetchOverride:async url=>url==='/api/comfy/video/projects'?Response.json({items:summaries}):null});enableDialogs(f);
  const before=f.calls.length;f.click('open-projects');await until(()=>f.root.querySelector('[data-saved-work=project-2] .composer-saved-work-excerpt'));
  const dialog=f.root.querySelector('.cv-work-open-dialog');
  assert.match(dialog.querySelector('[data-saved-work=project-1] .composer-saved-work-excerpt').textContent,/harbor at dawn/);
  assert.match(dialog.querySelector('[data-saved-work=project-2] .composer-saved-work-excerpt').textContent,/forest lantern/);
  assert.match(dialog.querySelector('[data-saved-work=project-2] .composer-saved-work-description').textContent,/LTX 2.3.*640 × 384/);
  const search=dialog.querySelector('[data-cv-work-query]');search.value='forest lantern';search.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.equal(dialog.querySelectorAll('[data-saved-work]').length,1);assert.ok(dialog.querySelector('[data-saved-work=project-2]'));
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'A harbor at dawn');assert.equal(f.project().scenes[0].settings.prompt,'A harbor at dawn');
  assert.equal(f.calls.slice(before).some(call=>/\/video\/(?:sources|jobs)\//.test(call.url)||/\/video\/projects\/project-2$/.test(call.url)),false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Video saved work picker shares geometry, reports confirmed save kinds and filters whole rows without losing search focus',async t=>{
  const f=await fixture(t);enableDialogs(f);f.click('save-project');await until(()=>f.project().saveKind==='manual'&&!f.root.querySelector('[data-cv-action=save-project]').disabled);
  f.click('open-projects');await until(()=>f.calls.some(call=>call.url==='/api/comfy/video/projects'));await until(()=>f.root.querySelector('[data-cv-projects-empty]').textContent!=='Loading projects…');
  const dialog=f.root.querySelector('.cv-work-open-dialog');assert.ok(dialog.classList.contains('composer-saved-work-dialog'));assert.ok(dialog.querySelector('.composer-saved-work-body > header'));assert.equal(dialog.querySelector('[data-cv-action=close-projects]').textContent,'');
  assert.equal(dialog.querySelector('[data-save-kind=manual]').textContent,'Saved manually');const input=dialog.querySelector('[data-cv-work-query]');input.focus();input.value='No matching video work';input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.equal(f.dom.window.document.activeElement,input);assert.equal(dialog.querySelectorAll('[data-saved-work]').length,0);assert.equal(dialog.querySelectorAll('[data-cv-action=delete-project]').length,0);assert.equal(dialog.querySelector('.composer-saved-work-empty').hidden,false);assert.equal(dialog.querySelector('.composer-saved-work-empty').textContent,'No works match your search.');
  input.value='';input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));f.click('close-projects');f.input('prompt','Autosaved later motion');await until(()=>f.project().scenes[0].settings.prompt==='Autosaved later motion'&&f.project().saveKind==='auto');
  f.click('open-projects');await until(()=>dialog.querySelector('[data-save-kind=auto]'));assert.equal(dialog.querySelector('[data-save-kind=auto]').textContent,'Autosaved');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Video removes a saved work from the picker while preserving its records and omitting deferred deleted-work controls',async t=>{
  const project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'Preserve this video work'}));project.saveKind='manual';project.savedAt='2026-10-04T00:00:00.000Z';const take=timelineJob('preserved-saved-take');project.scenes[0].candidates=[take];project.scenes[0].selectedCandidateId=take.promptId;project.exports=[{id:'kept-export',status:'complete',url:'/api/comfy/environments/env/video/project-exports/kept-export/file'}];const before=structuredClone(project);
  const f=await fixture(t,{initialProjects:[project],saved:projectStorage(project)});enableDialogs(f);f.click('open-projects');await until(()=>f.root.querySelector('[data-cv-action=delete-project]'));const deletion=f.root.querySelector('[data-cv-action=delete-project]');deletion.focus();deletion.click();await until(()=>emptyChooser(f)&&f.project().deletedAt);
  assert.equal(f.root.querySelectorAll('.composer-work-tab-button').length,0);assert.equal(f.root.querySelectorAll('[data-cv-project-row]').length,0);assert.equal(f.dom.window.document.activeElement.dataset.cvWorkQuery,'');for(const key of ['scenes','exports'])assert.deepEqual(f.project()[key],before[key]);assert.equal(f.project().saveKind,'manual');
  assert.equal(f.root.querySelector('[data-cv-action=toggle-deleted-projects]'),null);assert.equal(f.root.querySelector('[data-cv-action=restore-project]'),null);assert.doesNotMatch(f.root.querySelector('.cv-work-open-dialog').textContent,/Deleted works|Restore work/);
  f.click('close-projects');f.click('open-projects');await until(()=>f.calls.filter(call=>call.url==='/api/comfy/video/projects').length===2);assert.equal(f.root.querySelectorAll('[data-cv-project-row]').length,0);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/delete')).length,1);assert.equal(f.calls.filter(call=>call.url.endsWith('/restore')).length,0);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url.includes('/jobs/')&&call.body),false);
});

test('Video deletion flushes the current draft and leaves another open work active; failed or busy deletes preserve tabs',async t=>{
  let failDelete=true;const f=await fixture(t,{fetchOverride:async url=>failDelete&&url.endsWith('/delete')?Response.json({error:{message:'Saved work changed in another view'}},{status:409}):null});enableDialogs(f);f.input('prompt','First kept work');f.click('new-project');await until(()=>f.projects().length===2&&!f.root.querySelector('[data-cv-action=new-project]').disabled);f.input('prompt','Second kept work');f.click('open-projects');await until(()=>f.root.querySelector('[data-cv-action=delete-project][data-value=project-2]'));
  await until(()=>!f.root.querySelector('[data-cv-action=delete-project][data-value=project-2]').disabled);f.click('delete-project','project-2');await until(()=>f.toasts.some(message=>message.includes('Saved work changed')));assert.equal(f.root.querySelectorAll('.composer-work-tab-button').length,2);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Second kept work');assert.equal(f.projects()[1].deletedAt,null);
  failDelete=false;f.click('delete-project','project-2');await until(()=>f.projects()[1].deletedAt&&f.root.querySelector('[data-cv-field=prompt]')?.value==='First kept work');assert.equal(f.projects()[1].scenes[0].settings.prompt,'Second kept work');assert.equal(f.root.querySelectorAll('.composer-work-tab-button').length,1);
  const first=f.project();first.run={id:'busy-run',status:'running',sceneIds:first.scenes.map(scene=>scene.id),currentSceneId:first.scenes[0].id};f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);const button=f.root.querySelector('[data-cv-action=delete-project][data-value=project-1]');assert.equal(button.disabled,true);const deletions=f.calls.filter(call=>call.url.endsWith('/delete')).length;button.click();assert.equal(f.calls.filter(call=>call.url.endsWith('/delete')).length,deletions);assert.equal(first.deletedAt,null);first.run.status='complete';
});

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


const upscaleCatalog=()=>({ready:true,engines:[{id:'seedvr2',name:'SeedVR2',ready:true,missingNodes:[],models:['seedvr2.safetensors'],vaes:['seedvr2_vae.safetensors'],defaults:{model:'seedvr2.safetensors',vae:'seedvr2_vae.safetensors'},limits:{maxSide:2048,maxPixels:2097152,windowFrames:9,scales:[2]}}]});
const upscaleCatalogResponse=url=>url.endsWith('/video/upscale/catalog')?new Response(JSON.stringify(upscaleCatalog())):null;

test('AI upscale uses the running engine while keeping the saved video project and source owner',async t=>{
  const oldBinding=executionBinding('env','original'),latestBinding=executionBinding('running','current'),project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'Keep the saved project'}));
  const f=await fixture(t,{initialProjects:[project],saved:{...projectStorage(project),executionBinding:oldBinding},fetchOverride:async url=>upscaleCatalogResponse(url)});enableDialogs(f);
  await f.client.receiveVideo({assetId:'preserved-video',name:'Preserved video'});
  f.setEnvironments([{id:'env',defaultForNewWork:true,currentForNewWork:false,runtimeState:'offline',executionBinding:oldBinding},{id:'running',defaultForNewWork:false,currentForNewWork:true,runtimeState:'ready',executionBinding:latestBinding}]);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled&&JSON.parse(f.store.get('awiw.composer.video.v1')).generationEnvironmentId==='running');
  f.click('upscale-clip');await until(()=>!f.root.querySelector('[data-vu-action=submit]').disabled);
  assert.ok(f.calls.some(call=>call.url==='/api/comfy/environments/running/video/upscale/catalog'));assert.equal(f.projects().length,1);
  f.root.querySelector('[data-vu-action=submit]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/export')));
  const submitted=f.calls.find(call=>call.url.endsWith('/export'));assert.equal(submitted.url,'/api/comfy/environments/env/video/projects/project-1/export');assert.equal(submitted.body.executionEnvironmentId,'running');assert.deepEqual(submitted.body.executionBinding,latestBinding);assert.deepEqual(submitted.body.source,{kind:'asset',assetId:'preserved-video'});
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).environmentId,'env');assert.equal(f.project().scenes[0].settings.prompt,'Keep the saved project');
});

test('AI upscale imports the reviewed asset clip with its pinned revision without adding it to the timeline',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>upscaleCatalogResponse(url)});enableDialogs(f);
  await f.client.receiveVideo({assetId:'downloaded-video',name:'Downloaded video'});f.click('upscale-clip');
  await until(()=>!f.root.querySelector('[data-vu-action=submit]').disabled);
  assert.equal(f.root.querySelector('[data-vu-target=clip]').checked,true);assert.match(f.root.querySelector('[data-vu-dimensions]').textContent,/640 × 360 → 1280 × 720/);
  assert.equal(f.calls.filter(item=>item.url.endsWith('/export')).length,0);
  f.root.querySelector('[data-vu-action=submit]').click();await until(()=>f.calls.some(item=>item.url.endsWith('/export')));
  const body=f.calls.find(item=>item.url.endsWith('/export')).body;
  assert.deepEqual(body,{revision:body.revision,target:'clip',format:'mp4',upscale:{engine:'seedvr2',model:'seedvr2.safetensors',vae:'seedvr2_vae.safetensors',scale:2},executionEnvironmentId:'env',source:{kind:'asset',assetId:'downloaded-video'},sourceRevision:'v1',trimStart:0,trimEnd:null});
  await until(()=>!f.root.querySelector('.cv-upscale-dialog'));
  assert.equal(f.project().timeline.length,0);assert.ok(f.root.querySelector('[data-cv-exports]').textContent.includes('AI upscale'));
});

test('AI upscale sequence and preview actions keep their distinct targets and use the saved project revision',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>upscaleCatalogResponse(url)});enableDialogs(f);const take=timelineJob('upscale-take');f.setJobs([take]);
  f.project().timeline=[{id:'upscale-timeline',name:'Trimmed take',source:{kind:'job',promptId:take.promptId,fileIndex:0},sourceInfo:{...take.files[0],width:640,height:384,fps:24},trimStart:.5,trimEnd:2}];
  f.click('refresh');await until(()=>f.root.querySelector('[data-cv-action=upscale-sequence]')&&!f.root.querySelector('[data-cv-action=upscale-sequence]').disabled);
  f.click('upscale-sequence');await until(()=>!f.root.querySelector('[data-vu-action=submit]').disabled);
  assert.equal(f.root.querySelector('[data-vu-target=sequence]').checked,true);f.root.querySelector('[data-vu-action=submit]').click();
  await until(()=>f.project().exports.length===1);const sequence=f.calls.find(item=>item.url.endsWith('/export')).body;
  assert.equal(sequence.target,'sequence');assert.equal(sequence.source,undefined);assert.equal(sequence.revision,f.project().exports[0].revision);
  f.click('timeline-clip','upscale-timeline');f.click('upscale-clip');await until(()=>!f.root.querySelector('[data-vu-action=submit]').disabled);
  assert.equal(f.root.querySelector('[data-vu-target=clip]').checked,true);f.root.querySelector('[data-vu-action=submit]').click();await until(()=>f.project().exports.length===2);
  const clip=f.calls.filter(item=>item.url.endsWith('/export')).at(-1).body;assert.deepEqual(clip.source,{kind:'job',promptId:take.promptId,fileIndex:0});assert.equal(clip.trimStart,.5);assert.equal(clip.trimEnd,2);
});

test('AI upscale rejects a preview changed after review and failed export submissions can be retried',async t=>{
  let failOnce=true;
  const f=await fixture(t,{fetchOverride:async url=>{if(url.endsWith('/export')&&failOnce){failOnce=false;return new Response(JSON.stringify({error:{message:'Upscale queue is busy.'}}),{status:409});}return upscaleCatalogResponse(url);}});enableDialogs(f);
  await f.client.receiveVideo({assetId:'original-preview',name:'Original'});f.click('upscale-clip');await until(()=>!f.root.querySelector('[data-vu-action=submit]').disabled);
  f.root.querySelector('[data-vu-action=submit]').click();await until(()=>f.root.querySelector('.cv-upscale-dialog').textContent.includes('Upscale queue is busy.'));
  f.root.querySelector('[data-vu-action=submit]').click();await until(()=>f.project().exports.length===1&&!f.root.querySelector('.cv-upscale-dialog')&&!f.root.querySelector('[data-cv-action=upscale-clip]').disabled);
  f.click('upscale-clip');await until(()=>!f.root.querySelector('[data-vu-action=submit]').disabled);
  await f.client.receiveVideo({assetId:'another-preview',name:'Another'});f.root.querySelector('[data-vu-action=submit]').click();
  await until(()=>f.root.querySelector('.cv-upscale-dialog').textContent.includes('reviewed video or project changed'));
  assert.equal(f.calls.filter(item=>item.url.endsWith('/export')).length,2);assert.equal(f.project().exports.length,1);
});

test('AI export progress and cancellation stay scoped to the recorded export and polling preserves cancel control',async t=>{
  let f;
  f=await fixture(t,{fetchOverride:async url=>{if(url.endsWith('/exports/native-export/cancel')){const item=f.project().exports.find(item=>item.id==='native-export');item.status='canceled';f.project().revision++;return new Response(JSON.stringify(f.project()));}return null;}});
  f.project().exports=[{id:'native-export',status:'exporting',upscale:{engine:'seedvr2'},progress:{stage:'upscaling',clipIndex:0,frames:36,completedFrames:9}}];
  f.click('refresh');await until(()=>f.root.querySelector('[data-cv-action=cancel-export]'));
  const control=f.root.querySelector('[data-cv-action=cancel-export]');assert.match(f.root.querySelector('[data-cv-exports]').textContent,/AI upscaling frames/);assert.equal(f.root.querySelector('[data-cv-exports] progress').value,9);
  f.project().exports[0].progress.completedFrames=18;f.click('refresh');await until(()=>f.root.querySelector('[data-cv-exports] progress').value===18);
  assert.equal(f.root.querySelector('[data-cv-action=cancel-export]'),control);f.click('cancel-export','native-export');
  await until(()=>f.root.querySelector('[data-cv-action=cancel-export]')===null);
  assert.deepEqual(f.calls.find(item=>item.url.endsWith('/exports/native-export/cancel')).body,{});assert.equal(f.project().exports[0].status,'canceled');
});

test('Generate explains missing files and pending generation stays disabled until a setup has its prompt and models',async t=>{
  const custom={...recipe,defaults:{...recipe.defaults,models:{...models,primary:''}}};const f=await fixture(t,{catalog:{recipes:[custom]}});
  assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.match(f.root.querySelector('[data-cv-generation-reason]').textContent,/Choose compatible files for Diffusion model/);
  assert.equal(f.root.querySelector('[data-cv-action=generate-pending]').disabled,true);
  f.input('models.primary',models.primary);assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.match(f.root.querySelector('[data-cv-generation-reason]').textContent,/Describe what should happen/);
  assert.equal(f.root.querySelector('[data-cv-action=generate-pending]').disabled,true);assert.match(f.root.querySelector('[data-cv-pending-reason]').textContent,/Add a prompt/);
  f.input('prompt','A paper boat moves across the water.');assert.equal(f.root.querySelector('button[type=submit]').disabled,false);assert.equal(f.root.querySelector('[data-cv-action=generate-pending]').disabled,false);
  assert.equal(f.calls.filter(item=>item.url.endsWith('/generate')).length,0);
});

test('pending generation submits other ready setups when the current setup has missing models',async t=>{
  const f=await fixture(t);f.input('prompt','The first ready shot.');
  const readyId=f.project().scenes[0].id;f.click('add-scene');f.input('prompt','The next unfinished shot.');f.input('models.primary','');
  assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  assert.equal(f.root.querySelector('[data-cv-action=generate-pending]').disabled,false);
  assert.equal(f.root.querySelector('[data-cv-pending-reason]').hidden,true);
  f.click('generate-pending');await until(()=>f.project().run?.status==='running');
  assert.deepEqual(f.calls.find(item=>item.url.endsWith('/generate')).body.sceneIds,[readyId]);
  assert.equal(f.project().scenes[1].settings.models.primary,'');
});

const workspaceView=f=>f.root.querySelector('.cv-workspace').dataset.view;
const settleSaved=async f=>{
  const save=f.root.querySelector('[data-cv-action=save-project]');if(!save.disabled)save.click();
  await until(()=>f.root.querySelector('[data-cv-storage]').dataset.state==='saved');
};

test('generation and assembly are presentation choices that preserve the draft and never save a project on their own',async t=>{
  const f=await fixture(t);assert.equal(workspaceView(f),'generate');
  const dock=f.root.querySelector('.creation-dock'),sequenceActions=f.root.querySelector('[data-cv-sequence-actions]'),exportButton=sequenceActions.querySelector('[data-cv-action=export]'),upscaleButton=sequenceActions.querySelector('[data-cv-action=upscale-sequence]');assert.ok(dock.contains(sequenceActions));assert.equal(sequenceActions.closest('.cv-project-bar'),null);assert.equal(sequenceActions.hidden,true);assert.equal(exportButton.disabled,true);assert.equal(upscaleButton.disabled,true);
  f.input('prompt','A paper boat turns slowly.');f.input('negativePrompt','Blurred water.');f.input('duration',7);f.input('mode','image');
  assert.equal(f.client.openImage({assetId:'boat-image'}),true);await until(()=>f.root.querySelector('[data-cv-source] img'));
  await settleSaved(f);const before=structuredClone(f.project()),draft=JSON.parse(f.store.get('awiw.composer.video.v1')).draft;
  const saves=f.calls.filter(call=>call.url.endsWith('/save')).length,source=f.root.querySelector('[data-cv-source] img').getAttribute('src');
  f.click('view-assemble');assert.equal(workspaceView(f),'assemble');assert.equal(f.root.querySelector('.cv-form').hidden,true);assert.equal(f.root.querySelector('.cv-media-bin').hidden,false);assert.equal(f.root.querySelector('.cv-timeline').hidden,false);assert.equal(f.root.querySelector('[data-cv-edit-inspector]').hidden,false);
  assert.equal(sequenceActions.hidden,false);assert.equal(f.root.querySelector('.cv-submit').hidden,true);assert.notEqual(dock.querySelector('[data-cv-execution-title]').textContent,'Ready to generate');
  f.click('view-generate');assert.equal(workspaceView(f),'generate');assert.equal(f.root.querySelector('.cv-form').hidden,false);assert.equal(f.root.querySelector('.cv-media-bin').hidden,true);assert.equal(f.root.querySelector('.cv-timeline').hidden,true);
  assert.equal(sequenceActions.hidden,true);assert.equal(f.root.querySelector('.cv-submit').hidden,false);assert.equal(f.root.querySelector('[data-cv-action=export]'),exportButton);assert.equal(f.root.querySelector('[data-cv-action=upscale-sequence]'),upscaleButton);
  await pause(750);assert.deepEqual(f.project(),before);assert.equal(f.calls.filter(call=>call.url.endsWith('/save')).length,saves);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.video.v1')).draft,draft);assert.equal(f.root.querySelector('[data-cv-source] img').getAttribute('src'),source);
});

test('assembly selection and independent trims survive mode switches without replacing a generation draft',async t=>{
  const f=await fixture(t),job=timelineJob('mode-trim');f.input('prompt','My next generated clip.');await showHistory(f,job);
  f.click('import-candidate');assert.equal(workspaceView(f),'assemble');const first=f.root.querySelector('.cv-clip.is-selected').dataset.clipId;
  editClipTrim(f,'trimStart',.5);editClipTrim(f,'trimEnd',2);f.click('duplicate-clip');const second=f.root.querySelector('.cv-clip.is-selected').dataset.clipId;
  editClipTrim(f,'trimStart',1);editClipTrim(f,'trimEnd',3);await settleSaved(f);const before=structuredClone(f.project().timeline);
  const player=f.root.querySelector('.cv-stage video');player.currentTime=1.3;
  f.click('view-generate');assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'My next generated clip.');
  f.click('view-assemble');assert.equal(f.root.querySelector('.cv-clip.is-selected').dataset.clipId,second);assert.equal(f.root.querySelector('[data-cv-trim=trimStart]').value,'1');assert.equal(f.root.querySelector('[data-cv-trim=trimEnd]').value,'3');
  assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.currentTime,1.3);assert.deepEqual(f.project().timeline,before);
  f.click('view-generate');f.click('timeline-clip',first);assert.equal(workspaceView(f),'assemble');assert.equal(f.root.querySelector('[data-cv-trim=trimStart]').value,'0.5');assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'My next generated clip.');
});

test('mode changes and background refresh preserve the same preview player and thumbnail playback state',async t=>{
  const f=await fixture(t),job=timelineJob('mode-playback');await showHistory(f,job);f.click('import-candidate');await settleSaved(f);
  const player=f.root.querySelector('.cv-stage video'),thumb=f.root.querySelector('[data-cv-timeline] video');player.currentTime=1.75;player.volume=.4;thumb.currentTime=.02;
  f.click('view-generate');f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
  f.click('view-assemble');assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.currentTime,1.75);assert.equal(player.volume,.4);assert.equal(f.root.querySelector('[data-cv-timeline] video'),thumb);assert.equal(thumb.currentTime,.02);
});

test('view preferences restore per project while a new project always starts with generation',async t=>{
  const f=await fixture(t),job=timelineJob('mode-project');await showHistory(f,job);f.click('import-candidate');await settleSaved(f);
  const firstId=f.project().id;assert.equal(workspaceView(f),'assemble');f.click('view-generate');assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).viewRefs['env:'+firstId],'generate');
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(workspaceView(f),'generate');assert.equal(f.root.querySelectorAll('.cv-clip').length,1);
  f.click('view-assemble');f.click('new-project');await until(()=>f.projects().length===2&&!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(workspaceView(f),'generate');assert.equal(f.root.querySelectorAll('.cv-clip').length,0);
  const select=f.root.querySelector('[data-cv-project]');select.value=firstId;select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await until(()=>f.root.querySelector('[data-cv-project]').value===firstId&&f.root.querySelectorAll('.cv-clip').length===1);assert.equal(workspaceView(f),'assemble');
});

test('new generation, continuation and reuse open generation without clearing the existing edit',async t=>{
  const f=await fixture(t),job=timelineJob('mode-actions');await showHistory(f,job);f.click('import-candidate');await settleSaved(f);
  f.click('continue-scene');assert.equal(workspaceView(f),'generate');assert.equal(f.root.querySelectorAll('.cv-clip').length,1);assert.equal(f.root.querySelector('[data-cv-field=mode]').value,'image');
  f.click('view-assemble');f.click('add-scene');assert.equal(workspaceView(f),'generate');assert.equal(f.root.querySelectorAll('.cv-clip').length,1);
  f.click('view-assemble');f.click('reuse');await until(()=>workspaceView(f)==='generate');assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,job.settings.prompt);assert.equal(f.root.querySelectorAll('.cv-clip').length,1);
});

test('hidden invalid advanced controls reveal their generation section instead of silently blocking submission',async t=>{
  const f=await fixture(t);enableDialogs(f);f.input('prompt','A paper boat moves.');const steps=f.root.querySelector('[data-cv-field=steps]'),section=steps.closest('details');assert.ok(section);
  section.open=false;f.input('steps',Number(steps.max)+1);f.click('view-assemble');
  f.root.querySelector('#cv-form').reportValidity();assert.equal(workspaceView(f),'generate');assert.equal(steps.closest('details').open,true);assert.equal(f.root.querySelector('.cv-form').hidden,false);assert.equal(f.root.querySelector('.cv-settings-drawer').open,true);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('basic source prompt and duration precede manual model files while keyed detail choices survive form rebuilds',async t=>{
  const f=await fixture(t);f.input('mode','image');const form=f.root.querySelector('.cv-form'),source=form.querySelector('[data-cv-source]'),prompt=form.querySelector('[data-cv-field=prompt]'),duration=form.querySelector('[data-cv-field=duration]'),files=form.querySelector('[data-cv-field="models.primary"]');
  const before=(first,second)=>Boolean(first.compareDocumentPosition(second)&f.dom.window.Node.DOCUMENT_POSITION_FOLLOWING);assert.equal(before(source,files),true);assert.equal(before(prompt,files),true);assert.equal(before(duration,files),true);
  const sampling=form.querySelector('[data-cv-field=steps]').closest('details'),output=form.querySelector('[data-cv-field="output.format"]').closest('details');assert.ok(sampling.dataset.cvDetail);assert.ok(output.dataset.cvDetail);sampling.open=true;output.open=false;
  sampling.dispatchEvent(new f.dom.window.Event('toggle'));output.dispatchEvent(new f.dom.window.Event('toggle'));f.input('mode','text');assert.equal(f.root.querySelector('[data-cv-field=steps]').closest('details').open,true);assert.equal(f.root.querySelector('[data-cv-field="output.format"]').closest('details').open,false);
  f.root.querySelector('[data-cv-field=steps]').closest('details').open=false;f.root.querySelector('[data-cv-field=steps]').closest('details').dispatchEvent(new f.dom.window.Event('toggle'));f.input('mode','image');assert.equal(f.root.querySelector('[data-cv-field=steps]').closest('details').open,false);
});

test('mode switching during autosave keeps newer draft edits and the serialized revision boundary',async t=>{
  let hold=true,release;
  const f=await fixture(t,{fetchOverride:async(url)=>{if(url.endsWith('/save')&&hold){hold=false;await new Promise(resolve=>{release=resolve;});}return null;}});
  f.input('prompt','First draft being saved.');await until(()=>release);f.click('view-assemble');f.click('view-generate');f.input('prompt','Newer draft after switching modes.');
  const input=f.root.querySelector('[data-cv-field=prompt]');input.focus();input.setSelectionRange(3,8);release();
  await until(()=>f.project().scenes[0].settings.prompt==='Newer draft after switching modes.');assert.equal(workspaceView(f),'generate');assert.equal(f.root.querySelector('[data-cv-field=prompt]'),input);assert.equal(f.dom.window.document.activeElement,input);assert.equal(input.selectionStart,3);assert.equal(input.selectionEnd,8);
  const saves=f.calls.filter(call=>call.url.endsWith('/save'));assert.equal(saves.length,2);assert.equal(saves[1].body.revision,2);assert.equal(saves[1].body.scenes[0].settings.prompt,'Newer draft after switching modes.');
});

test('detail preferences belong to their generation setup rather than leaking into another setup or project',async t=>{
  const f=await fixture(t),firstScene=f.project().scenes[0].id;const details=()=>f.root.querySelector('[data-cv-field=steps]').closest('details');
  details().open=true;details().dispatchEvent(new f.dom.window.Event('toggle'));f.click('add-scene');assert.equal(details().open,false);
  f.click('scene',firstScene);await until(()=>f.root.querySelector('[data-cv-generation]').value===firstScene);assert.equal(details().open,true);
  f.click('new-project');await until(()=>f.projects().length===2);assert.equal(details().open,false);
  const select=f.root.querySelector('[data-cv-project]');select.value=f.project().id;select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await until(()=>f.root.querySelector('[data-cv-project]').value===f.project().id&&f.root.querySelector('[data-cv-generation]').value===firstScene);assert.equal(details().open,true);
});

test('submitting pins its generation setup while save is pending and restores setup inspection during execution',async t=>{
  let hold=false,release;
  const f=await fixture(t,{fetchOverride:async url=>{if(hold&&url.endsWith('/save')){hold=false;await new Promise(resolve=>{release=resolve;});}return null;}});
  f.input('prompt','First setup motion.');f.click('add-scene');f.input('prompt','Second setup motion.');await settleSaved(f);
  const [first,second]=f.project().scenes.map(item=>item.id);f.click('scene',first);await until(()=>f.root.querySelector('[data-cv-field=prompt]').value==='First setup motion.');
  hold=true;f.input('prompt','First setup motion, updated before generation.');f.root.querySelector('button[type=submit]').click();await until(()=>release);
  assert.equal(f.root.querySelector('[data-cv-generation]').disabled,true);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
  f.click('scene',second);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'First setup motion, updated before generation.');assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).projectRefs.env.sceneId,first);
  release();await until(()=>f.project().run?.status==='running'&&!f.root.querySelector('[data-cv-generation]').disabled);
  const submission=f.calls.find(call=>call.url.endsWith('/generate'));assert.deepEqual(submission.body.sceneIds,[first]);assert.equal(f.jobs()[0].settings.prompt,'First setup motion, updated before generation.');assert.equal(f.project().scenes[1].settings.prompt,'Second setup motion.');
  f.click('scene',second);await until(()=>f.root.querySelector('[data-cv-field=prompt]').value==='Second setup motion.');assert.equal(f.root.querySelector('.cv-fields').disabled,true);assert.equal(f.root.querySelector('[data-cv-action=add-scene]').disabled,true);
});

test('batch generation stays in setup management while its running stop action remains accessible in both workspaces',async t=>{
  const f=await fixture(t);f.input('prompt','First setup motion.');f.click('add-scene');f.input('prompt','Second setup motion.');
  const pending=f.root.querySelector('[data-cv-action=generate-pending]'),hint=f.root.querySelector('[data-cv-pending-reason]'),management=pending.closest('details');
  assert.ok(management,'Batch generation belongs to the collapsible setup management section');assert.equal(management.open,false);assert.ok(f.root.querySelector('#cv-form').contains(management));assert.ok(management.contains(hint));assert.equal(pending.closest('.cv-project-bar'),null);assert.equal(pending.disabled,false);
  management.open=true;management.dispatchEvent(new f.dom.window.Event('toggle'));assert.equal(pending.closest('[hidden]'),null);f.click('generate-pending');
  await until(()=>f.project().run?.status==='running'&&!f.root.querySelector('[data-cv-generation]').disabled);
  const stop=f.root.querySelector('[data-cv-action=stop-project]');const visible=()=>{assert.equal(stop.hidden,false);assert.equal(stop.disabled,false);assert.equal(stop.closest('[hidden]'),null);assert.equal(stop.closest('details'),null);assert.equal(stop.closest('[data-cv-sequence-actions]'),null);};
  assert.equal(workspaceView(f),'generate');visible();f.click('view-assemble');assert.equal(workspaceView(f),'assemble');assert.equal(f.root.querySelector('[data-cv-action=stop-project]'),stop);visible();
  f.click('view-generate');visible();f.click('stop-project');await until(()=>f.project().run?.status==='interrupted');assert.equal(stop.hidden,true);
});

test('video settings open as a labeled dialog and model file shortcuts reveal their exact section',async t=>{
  const f=await fixture(t);enableDialogs(f);f.input('prompt','A fox walks through snow.');
  const drawer=f.root.querySelector('.cv-settings-drawer'),opener=f.root.querySelector('[data-cv-action=open-settings]');
  assert.ok(drawer);assert.equal(drawer.open,false);assert.equal(opener.getAttribute('aria-haspopup'),'dialog');
  assert.equal(opener.textContent,'');assert.equal(opener.getAttribute('aria-label'),'All settings');assert.equal(opener.title,'All settings');assert.ok(opener.closest('.composer-workbench-toolbar'));assert.equal(opener.querySelector('img').getAttribute('src'),'/public/icons/sliders-horizontal.svg');
  const divider=f.root.querySelector('[data-cv-input-divider]'),toggle=f.root.querySelector('[data-cv-action=toggle-input]');
  assert.ok(toggle.classList.contains('composer-region-collapse'));assert.equal(toggle.parentElement,f.root.querySelector('.cv-input-heading'));assert.equal(divider.closest('#cv-input-column'),null);
  assert.equal(divider.querySelector('[data-cv-resize-input]').getAttribute('aria-controls'),'cv-input-column');
  assert.ok(f.root.querySelector('#'+drawer.getAttribute('aria-labelledby')).textContent.trim());
  const before=JSON.parse(f.store.get('awiw.composer.video.v1')).draft;
  f.click('open-settings');assert.equal(drawer.open,true);f.click('close-settings');assert.equal(drawer.open,false);
  const models=f.root.querySelector('[data-cv-detail=models]');models.open=false;f.click('model-files');
  assert.equal(drawer.open,true);assert.equal(models.open,true);assert.ok(drawer.contains(f.root.querySelector('[data-cv-field="models.primary"]')));
  f.click('close-settings');assert.equal(drawer.open,false);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.video.v1')).draft,before);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('collapsing video inputs preserves focused draft and result media, restores inputs for invalid fields, and remains separate from the saved recipe',async t=>{
  const f=await fixture(t);enableDialogs(f);f.input('prompt','Keep this motion while reviewing the result.');await settleSaved(f);
  const take=timelineJob('collapse-preview');f.setJobs([take]);f.click('refresh');await until(()=>f.root.querySelector('[data-cv-action=select-job]'));f.click('select-job',take.promptId);await until(()=>f.root.querySelector('.cv-stage video'));
  const prepareLayout=()=>{
    const grid=f.root.querySelector('.cv-editing-grid'),panel=f.root.querySelector('#cv-input-column');
    grid.getBoundingClientRect=()=>({width:1600});panel.getBoundingClientRect=()=>({width:panel.dataset.collapsed==='true'?20:parseFloat(grid.style.getPropertyValue('--cv-input-width'))||700});
    f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  };
  f.dom.window.innerWidth=1800;prepareLayout();
  const player=f.root.querySelector('.cv-stage video'),prompt=f.root.querySelector('[data-cv-field=prompt]'),inputColumn=f.root.querySelector('#cv-input-column'),toggle=f.root.querySelector('[data-cv-action=toggle-input]'),rail=inputColumn.querySelector('.composer-region-rail');
  const draft=JSON.parse(f.store.get('awiw.composer.video.v1')).draft;player.currentTime=.8;prompt.focus();prompt.setSelectionRange(5,10);
  const divider=f.root.querySelector('[data-cv-input-divider]'),resizer=divider.querySelector('[data-cv-resize-input]');
  assert.equal(resizer.getAttribute('aria-disabled'),'false');assert.equal(resizer.getAttribute('aria-valuenow'),'700');
  f.click('toggle-input');assert.equal(inputColumn.hidden,false);assert.equal(inputColumn.dataset.collapsed,'true');assert.equal(inputColumn.querySelector('.cv-input-heading').hidden,true);assert.equal(rail.hidden,false);assert.equal(rail.querySelector('span').textContent,'Video inputs');assert.equal(rail.getAttribute('aria-label'),'Show video inputs');assert.equal(rail.getAttribute('aria-controls'),'cv-form');assert.equal(rail.getAttribute('aria-expanded'),'false');assert.equal(divider.hidden,false);assert.equal(resizer.getAttribute('aria-disabled'),'true');assert.equal(resizer.getAttribute('aria-valuenow'),'20');assert.equal(f.root.querySelector('#cv-form').hidden,true);assert.equal(toggle.getAttribute('aria-pressed'),'true');assert.equal(toggle.getAttribute('aria-expanded'),'false');assert.equal(toggle.dataset.composerTooltip,'Show video inputs');assert.equal(f.dom.window.document.activeElement,rail);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]'),prompt);assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.currentTime,.8);
  let saved=JSON.parse(f.store.get('awiw.composer.video.v1'));assert.equal(saved.inputCollapsed,true);assert.deepEqual(saved.draft,draft);assert.equal(saved.draft.inputCollapsed,undefined);
  f.click('show-input');assert.equal(rail.hidden,true);assert.equal(inputColumn.dataset.collapsed,'false');assert.equal(f.root.querySelector('#cv-form').hidden,false);assert.equal(f.dom.window.document.activeElement,prompt);assert.equal(prompt.selectionStart,5);assert.equal(prompt.selectionEnd,10);assert.equal(f.root.querySelector('.cv-stage video'),player);f.click('toggle-input');
  f.dom.window.innerWidth=900;f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));assert.equal(inputColumn.hidden,false);assert.equal(f.root.querySelector('#cv-form').hidden,false);assert.equal(resizer.getAttribute('aria-disabled'),'true');assert.equal(f.root.querySelector('.cv-stage video'),player);
  f.dom.window.innerWidth=1200;f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));assert.equal(inputColumn.hidden,false);assert.equal(inputColumn.dataset.collapsed,'true');assert.equal(rail.hidden,false);assert.equal(f.root.querySelector('.cv-stage video'),player);
  f.click('view-assemble');assert.equal(inputColumn.hidden,false);assert.equal(toggle.hidden,true);assert.equal(f.root.querySelector('[data-cv-action=open-settings]').hidden,true);f.click('view-generate');assert.equal(f.root.querySelector('#cv-form').hidden,true);assert.equal(f.root.querySelector('[data-cv-action=open-settings]').hidden,false);assert.equal(f.root.querySelector('.cv-stage video'),player);
  const seed=f.root.querySelector('[data-cv-field=seed]');seed.dispatchEvent(new f.dom.window.Event('invalid',{cancelable:true}));assert.equal(f.root.querySelector('#cv-form').hidden,false);assert.equal(f.root.querySelector('.cv-settings-drawer').open,true);assert.equal(toggle.getAttribute('aria-pressed'),'false');
  f.click('close-settings');f.click('toggle-input');f.click('open-settings');assert.equal(f.root.querySelector('#cv-form').hidden,false);assert.equal(resizer.getAttribute('aria-disabled'),'false');assert.equal(f.root.querySelector('.cv-settings-drawer').open,true);f.click('close-settings');f.click('toggle-input');f.client.unmount();f.client.mount(f.root);prepareLayout();await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelector('#cv-input-column').hidden,false);assert.equal(f.root.querySelector('#cv-input-column').dataset.collapsed,'true');assert.equal(f.root.querySelector('[data-cv-input-rail]').hidden,false);assert.equal(f.root.querySelector('#cv-form').hidden,true);assert.equal(f.root.querySelector('[data-cv-resize-input]').getAttribute('aria-disabled'),'true');
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,draft.prompt);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('resizing the video input boundary preserves playback and draft, saves width separately, and stops after unmount',async t=>{
  const f=await fixture(t);f.input('prompt','Keep the same motion while widening the inputs.');await settleSaved(f);
  const take=timelineJob('resize-preview');f.setJobs([take]);f.click('refresh');await until(()=>f.root.querySelector('[data-cv-action=select-job]'));f.click('select-job',take.promptId);await until(()=>f.root.querySelector('.cv-stage video'));
  const grid=f.root.querySelector('.cv-editing-grid'),panel=f.root.querySelector('#cv-input-column'),resizer=f.root.querySelector('[data-cv-resize-input]'),player=f.root.querySelector('.cv-stage video'),prompt=f.root.querySelector('[data-cv-field=prompt]');
  let available=1600;grid.getBoundingClientRect=()=>({width:available});panel.getBoundingClientRect=()=>({width:parseFloat(grid.style.getPropertyValue('--cv-input-width'))||700});
  f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));player.currentTime=1.25;
  const draft=JSON.parse(f.store.get('awiw.composer.video.v1')).draft,stage=player.closest('.cv-stage'),ratio=stage.style.getPropertyValue('--cv-media-ratio'),storageKey='awiw.composer.video.studio.regions.v1.--cv-input-width';
  assert.equal(resizer.getAttribute('role'),'separator');assert.equal(resizer.getAttribute('aria-label'),'Resize video inputs');assert.equal(resizer.getAttribute('aria-disabled'),'false');
  resizer.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
  assert.equal(grid.style.getPropertyValue('--cv-input-width'),'716px');assert.equal(f.dom.window.localStorage.getItem(storageKey),'716');
  const pointer=(type,x)=>{const event=new f.dom.window.MouseEvent(type,{button:0,clientX:x,bubbles:true,cancelable:true});Object.defineProperty(event,'pointerId',{value:1});resizer.dispatchEvent(event);};
  pointer('pointerdown',716);pointer('pointermove',760);pointer('pointerup',760);
  assert.equal(grid.style.getPropertyValue('--cv-input-width'),'760px');assert.equal(f.dom.window.localStorage.getItem(storageKey),'760');assert.equal(grid.classList.contains('composer-regions-resizing'),false);
  assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.currentTime,1.25);assert.equal(stage.style.getPropertyValue('--cv-media-ratio'),ratio);assert.equal(f.root.querySelector('[data-cv-field=prompt]'),prompt);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.video.v1')).draft,draft);
  available=1100;f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));assert.equal(grid.style.getPropertyValue('--cv-input-width'),'760px');assert.equal(Number(resizer.getAttribute('aria-valuemax')),770);assert.ok(panel.getBoundingClientRect().width+12+280<=available);assert.equal(f.root.querySelector('.cv-stage video'),player);
  f.dom.window.innerWidth=900;f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));assert.equal(resizer.getAttribute('aria-disabled'),'true');resizer.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));assert.equal(grid.style.getPropertyValue('--cv-input-width'),'760px');available=1600;
  f.dom.window.innerWidth=1200;f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));resizer.dispatchEvent(new f.dom.window.MouseEvent('dblclick',{bubbles:true}));assert.equal(grid.style.getPropertyValue('--cv-input-width'),'');assert.equal(f.dom.window.localStorage.getItem(storageKey),null);assert.equal(f.root.querySelector('.cv-stage video'),player);
  resizer.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));f.client.unmount();resizer.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));pointer('pointerdown',716);pointer('pointermove',800);assert.equal(grid.style.getPropertyValue('--cv-input-width'),'716px');assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('closing video tabs keeps complete saved projects and Open restores closed work after remount',async t=>{
  const f=await fixture(t);enableDialogs(f);f.input('prompt','Keep every setup and timeline.');f.click('add-scene');await settleSaved(f);
  await f.client.receiveVideo({id:'kept-project-asset',name:'Boat'});f.click('import-candidate');await settleSaved(f);const original=structuredClone(f.project());
  f.click('new-project');await until(()=>f.projects().length===2&&!f.root.querySelector('[data-cv-action=new-project]').disabled);f.input('prompt','Separate second project');await settleSaved(f);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.video.v1')).openedProjectIds.env,['project-1','project-2']);
  f.click('close-project','project-1');assert.equal(f.root.querySelector('.composer-work-tab-button[data-value="project-1"]'),null);assert.deepEqual(f.project(),original);assert.equal(f.projects().length,2);
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelectorAll('.composer-work-tab-button').length,1);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Separate second project');
  f.click('open-projects');assert.equal(f.root.querySelector('.cv-work-open-dialog').open,true);f.click('select-project','project-1');await until(()=>f.root.querySelector('[data-cv-project]').value==='project-1'&&!f.root.querySelector('[data-cv-action=new-project]').disabled);
  assert.equal(f.root.querySelector('.cv-work-open-dialog').open,false);assert.deepEqual(f.project().scenes,original.scenes);assert.deepEqual(f.project().timeline,original.timeline);assert.deepEqual(f.project().clips,original.clips);assert.equal(f.root.querySelectorAll('.composer-work-tab-button').length,2);
  f.click('rename-project');const name=f.root.querySelector('[data-cv-project-name]');name.value='Reopened video';name.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));f.click('confirm-project-name');await until(()=>f.project().name==='Reopened video'&&!f.root.querySelector('.cv-work-name-dialog').open);
  f.click('close-project','project-1');await until(()=>f.root.querySelector('[data-cv-project]').value==='project-2'&&!f.root.querySelector('[data-cv-action=new-project]').disabled);f.click('close-project','project-2');await until(()=>f.root.querySelectorAll('.composer-work-tab-button').length===0&&!f.root.querySelector('[data-cv-action=new-project]').disabled);
  assert.equal(f.projects().length,2);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.video.v1')).openedProjectIds.env,[]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);assert.equal(f.root.querySelectorAll('.composer-work-tab-button').length,0);
  f.click('open-projects');f.click('select-project','project-1');await until(()=>f.root.querySelector('.composer-work-tab-button[aria-selected=true]')?.dataset.value==='project-1');assert.deepEqual(f.project().timeline,original.timeline);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('Duplicate work flushes edits, uses the protected project API and opens an independent complete project',async t=>{
  let f;f=await fixture(t,{fetchOverride:async(url,options)=>{
    if(!url.endsWith('/duplicate'))return null;
    const body=JSON.parse(options.body),source=f.projects().find(item=>url.includes('/projects/'+item.id+'/'));assert.equal(body.revision,source.revision);
    const copy=structuredClone(source);copy.id='project-'+(f.projects().length+1);copy.name=body.name;copy.revision=1;copy.run=null;copy.exports=[];
    const ids=new Map(copy.scenes.map(item=>[item.id,'copy-'+item.id]));for(const item of copy.scenes){item.id=ids.get(item.id);if(item.continuation?.sceneId)item.continuation.sceneId=ids.get(item.continuation.sceneId);}
    for(const item of [...copy.clips,...copy.timeline])item.id='copy-'+item.id;f.projects().push(copy);return Response.json(copy,{status:201});
  }});
  f.input('prompt','Original scene before duplication');f.click('add-scene');await f.client.receiveVideo({id:'copy-source',name:'Shared video source'});f.click('import-candidate');await settleSaved(f);const before=structuredClone(f.project());
  f.input('prompt','Pending edit is saved first');f.click('duplicate-project');await until(()=>f.projects().length===2&&f.root.querySelector('.composer-work-tab-button[aria-selected=true]')?.dataset.value==='project-2'&&!f.root.querySelector('[data-cv-action=new-project]').disabled);
  const copy=f.projects()[1];assert.equal(copy.name,before.name+' copy');assert.equal(copy.scenes.length,2);assert.equal(copy.timeline.length,1);assert.deepEqual(copy.timeline[0].source,before.timeline[0].source);assert.deepEqual(copy.clips[0].sourceInfo,before.clips[0].sourceInfo);assert.equal(f.project().scenes[1].settings.prompt,'Pending edit is saved first');
  const source=structuredClone(f.project());f.input('prompt','Independent copy edit');await settleSaved(f);assert.deepEqual(f.project(),source);assert.equal(copy.scenes[0].settings.prompt,'Independent copy edit');assert.equal(f.root.querySelectorAll('.composer-work-tab-button').length,2);
  assert.equal(f.calls.filter(item=>item.url.endsWith('/duplicate')).length,1);assert.equal(f.calls.filter(item=>item.url.endsWith('/generate')).length,0);
});

test('Video studio ignores the old narrow layout width and preserves deliberate new studio resizing',async t=>{
  const f=await fixture(t);f.input('prompt','A portrait framed in morning light.');await settleSaved(f);
  f.client.unmount();f.dom.window.localStorage.setItem('awiw.composer.video.regions.v1.--cv-input-width','371');f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
  const take={...timelineJob('portrait-project-layout'),settings:{...recipe.defaults,width:384,height:640}};take.files[0]={...take.files[0],width:384,height:640};f.setJobs([take]);f.click('refresh');await until(()=>f.root.querySelector('[data-cv-action=select-job]'));f.click('select-job',take.promptId);await until(()=>f.root.querySelector('.cv-stage video'));
  const grid=f.root.querySelector('.cv-editing-grid'),inputs=f.root.querySelector('#cv-input-column'),player=f.root.querySelector('.cv-stage video'),stage=player.closest('.cv-stage'),prompt=f.root.querySelector('[data-cv-field=prompt]'),draft=JSON.parse(f.store.get('awiw.composer.video.v1')).draft;player.currentTime=.75;
  const applyStudioGeometry=()=>{const currentGrid=f.root.querySelector('.cv-editing-grid'),currentInputs=f.root.querySelector('#cv-input-column');currentGrid.getBoundingClientRect=()=>({width:1560});currentInputs.getBoundingClientRect=()=>({width:parseFloat(currentGrid.style.getPropertyValue('--cv-input-width'))||1110});f.dom.window.innerWidth=1920;f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));return currentGrid;};
  applyStudioGeometry();
  const resizer=f.root.querySelector('[data-cv-resize-input]'),studioKey='awiw.composer.video.studio.regions.v1.--cv-input-width';
  assert.equal(grid.style.getPropertyValue('--cv-input-width'),'1092px');assert.equal(resizer.getAttribute('aria-valuemin'),'460');assert.equal(resizer.getAttribute('aria-valuemax'),'1092');assert.equal(f.dom.window.localStorage.getItem('awiw.composer.video.regions.v1.--cv-input-width'),'371');assert.equal(f.dom.window.localStorage.getItem(studioKey),null);assert.equal(f.root.querySelector('[data-cv-projects-panel]'),null);assert.ok(inputs.getBoundingClientRect().width+12+280<=1560);assert.equal(Number(stage.style.getPropertyValue('--cv-media-ratio')),384/640);assert.equal(f.root.querySelector('.cv-stage video'),player);assert.equal(player.currentTime,.75);assert.equal(f.root.querySelector('[data-cv-field=prompt]'),prompt);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.video.v1')).draft,draft);
  resizer.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));assert.equal(grid.style.getPropertyValue('--cv-input-width'),'1076px');assert.equal(f.dom.window.localStorage.getItem(studioKey),'1076');
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);const restoredGrid=applyStudioGeometry();assert.equal(restoredGrid.style.getPropertyValue('--cv-input-width'),'1076px');assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,draft.prompt);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('a delayed saved video restore measures the revealed generation track instead of the hidden chooser or clip-bin track',async t=>{
  const project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:recipe.id,prompt:'A restored moving portrait.'}));
  let releaseRestore,restoreRequested=false,mounted;
  const restoreGate=new Promise(resolve=>{releaseRestore=resolve;});
  t.after(()=>releaseRestore());
  const ready=fixture(t,{saved:projectStorage(project),initialProjects:[project],fetchOverride:async(url,options)=>{if(url.endsWith('/projects/project-1')&&!options.body){restoreRequested=true;await restoreGate;return Response.json(project);}return null;},beforeMount:({dom,root})=>{
    mounted={dom,root};dom.window.innerWidth=1920;
    dom.window.localStorage.setItem('awiw.composer.video.regions.v1.--cv-input-width','371');
    dom.window.HTMLElement.prototype.getBoundingClientRect=function(){
      const grid=this.matches('.cv-editing-grid')?this:this.closest('.cv-editing-grid'),workspace=grid?.closest('.cv-workspace');
      const hidden=!grid||grid.hidden||workspace?.dataset.emptyWorkspace==='true'||workspace?.dataset.modelNoticeBlocked==='true';
      // JSDOM has no layout engine: these widths model the real browser's
      // hidden chooser, transient visible bin, and approved generation tracks.
      const width=this.matches('.cv-editing-grid')?(hidden?0:1560):this.matches('#cv-input-column')?(hidden?0:parseFloat(grid.style.getPropertyValue('--cv-input-width'))||(workspace.querySelector('.cv-media-bin').hidden?1110:428)):0;
      return {width,height:0,x:0,y:0,left:0,top:0,right:width,bottom:0};
    };
  }});
  await until(()=>restoreRequested);const grid=mounted.root.querySelector('.cv-editing-grid');
  assert.equal(grid.hidden,true);assert.equal(grid.style.getPropertyValue('--cv-input-width'),'');
  releaseRestore();const f=await ready;await until(()=>!grid.hidden&&f.root.querySelector('[data-cv-field=prompt]'));
  assert.equal(grid.style.getPropertyValue('--cv-input-width'),'1092px');assert.equal(f.root.querySelector('[data-cv-resize-input]').getAttribute('aria-valuenow'),'1092');assert.equal(f.root.querySelector('.cv-media-bin').hidden,true);assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,project.scenes[0].settings.prompt);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('video Open reads shared saved works even without an execution environment and preserves a local draft',async t=>{
  const f=await fixture(t,{saved:{draft:{prompt:'Keep this local video idea.'}},fetchOverride:async url=>url.endsWith('/environments')?new Response(JSON.stringify({items:[]})):null});enableDialogs(f);
  f.click('open-projects');const dialog=f.root.querySelector('.cv-work-open-dialog');assert.equal(dialog.open,true);await until(()=>dialog.querySelector('[data-cv-projects-empty]').textContent!=='Loading projects…');assert.equal(dialog.querySelectorAll('[data-cv-project-row]').length,0);assert.equal(dialog.querySelector('[data-cv-projects-empty]').hidden,false);assert.equal(dialog.querySelector('[data-cv-projects-empty]').textContent,'No saved projects yet.');
  assert.equal(f.root.querySelector('[data-cv-storage]').textContent,'');assert.match(f.root.querySelector('[data-cv-action=save-project]').title,/Draft kept on this PC/);assert.equal(f.root.querySelector('[data-cv-project-name]').disabled,true);assert.equal(f.root.querySelector('[data-cv-action=new-project]').disabled,true);assert.equal(f.root.querySelector('[data-cv-action=save-project]').disabled,true);assert.equal(f.root.querySelector('[data-cv-field=prompt]'),null);assert.ok(emptyChooser(f));assert.equal(draftOf(f).prompt,'Keep this local video idea.');assert.deepEqual(f.calls.filter(call=>call.url.endsWith('/projects')).map(call=>({url:call.url,body:call.body})),[{url:'/api/comfy/video/projects',body:undefined}]);
});

test('an open settings drawer and edited draft survive source mode and audio form rebuilds',async t=>{
  const f=await fixture(t,{catalog:{recipes:[audioRecipe()]}});enableDialogs(f);f.input('prompt','Leaves rustle around a tiny cabin.');f.click('open-settings');
  f.input('negativePrompt','Distorted leaves.');f.input('steps',24);f.input('output.folder','Cabin tests');
  const sampling=f.root.querySelector('[data-cv-detail=sampling]');sampling.open=true;sampling.dispatchEvent(new f.dom.window.Event('toggle'));
  f.input('mode','image');assert.equal(f.root.querySelector('.cv-settings-drawer').open,true);
  assert.equal(f.root.querySelector('[data-cv-field=steps]').value,'24');assert.equal(f.root.querySelector('[data-cv-detail=sampling]').open,true);
  f.input('generateAudio',false);assert.equal(f.root.querySelector('.cv-settings-drawer').open,true);assert.equal(f.root.querySelector('[data-cv-field="models.audioVae"]'),null);
  f.input('mode','text');assert.equal(f.root.querySelector('.cv-settings-drawer').open,true);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Leaves rustle around a tiny cabin.');
  assert.equal(f.root.querySelector('[data-cv-field=negativePrompt]').value,'Distorted leaves.');
  assert.equal(f.root.querySelector('[data-cv-field="output.folder"]').value,'Cabin tests');
  const draft=JSON.parse(f.store.get('awiw.composer.video.v1')).draft;
  assert.equal(draft.steps,24);assert.equal(draft.generateAudio,false);assert.equal(draft.mode,'text');
  f.click('close-settings');assert.equal(f.root.querySelector('.cv-settings-drawer').open,false);
});

test('the compact settings summary reflects dimensions timing sampling and format edits without losing draft input',async t=>{
  const f=await fixture(t);enableDialogs(f);f.input('prompt','Cloud shadows pass over the hillside.');f.click('open-settings');
  f.input('width',768);f.input('height',448);f.input('fps',16);f.input('steps',24);f.input('output.format','webm');
  const summary=f.root.querySelector('[data-cv-config-summary]').textContent;
  assert.match(summary,/768\s*×\s*448/);assert.match(summary,/16 fps/);assert.match(summary,/24/);assert.match(summary,/WEBM/);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Cloud shadows pass over the hillside.');
  f.click('close-settings');assert.equal(f.root.querySelector('[data-cv-config-summary]').textContent,summary);
});

test('the creation dock keeps submission and current project stop controls attached across polling and workspace changes',async t=>{
  const f=await fixture(t);f.input('prompt','A paper airplane crosses the studio.');
  const dock=f.root.querySelector('.creation-dock'),submit=f.root.querySelector('button[type=submit]');
  assert.ok(dock);assert.ok(dock.contains(submit));assert.ok(dock.contains(f.root.querySelector('.cv-submit')));
  assert.equal(dock.closest('.cv-inspector'),null);assert.equal(dock.closest('.cv-results'),null);
  assert.ok(dock.querySelector('[data-cv-execution-title]'));assert.ok(dock.querySelector('[data-cv-execution-detail]'));
  submit.click();await until(()=>f.project().run?.status==='running'&&f.root.querySelector('[data-cv-action=stop]'));
  const stop=f.root.querySelector('[data-cv-action=stop]'),projectStop=f.root.querySelector('[data-cv-action=stop-project]');
  const queued=f.jobs()[0],running={...queued,status:'running',stage:{id:'sampling'},progress:{node:{label:'Observed sampler',value:2,max:20}}};
  f.setJobs([running]);f.click('refresh');await until(()=>dock.querySelector('[data-composer-progress] progress')?.value===2);
  assert.equal(f.root.querySelector('.creation-dock'),dock);assert.equal(f.root.querySelector('button[type=submit]'),submit);
  assert.equal(f.root.querySelector('[data-cv-action=stop]'),stop);assert.equal(f.root.querySelector('[data-cv-action=stop-project]'),projectStop);
  assert.ok(dock.contains(f.root.querySelector('[data-composer-progress]')));assert.ok(dock.contains(stop));
  f.setJobs([{...running,progress:{node:{label:'Observed sampler',value:11,max:20}}}]);f.click('refresh');await until(()=>dock.querySelector('[data-composer-progress] progress')?.value===11);
  assert.equal(f.root.querySelector('[data-cv-action=stop]'),stop);assert.equal(f.root.querySelector('[data-cv-action=stop-project]'),projectStop);
  f.click('view-assemble');assert.equal(f.root.querySelector('.creation-dock'),dock);assert.equal(f.root.querySelector('[data-cv-action=stop]'),stop);
  f.click('view-generate');assert.equal(f.root.querySelector('button[type=submit]'),submit);assert.equal(f.root.querySelector('[data-cv-action=stop-project]'),projectStop);
});

test('unrelated video jobs are labeled as environment activity while the current project stays ready',async t=>{
  const f=await fixture(t);f.input('prompt','My independent next video.');
  const external={promptId:'another-project-job',name:'Another project video',status:'running',createdAt:new Date().toISOString(),stage:{id:'loading'},progress:{node:{label:'External model loader',value:null,max:null}},files:[]};
  f.setJobs([external]);f.click('refresh');await until(()=>f.root.querySelector('[data-composer-progress]:not([hidden])'));
  const dock=f.root.querySelector('.creation-dock');assert.match(dock.textContent,/Environment activity/);
  assert.equal(f.project().run,null);assert.equal(f.project().scenes[0].candidates.length,0);
  assert.equal(dock.querySelector('button[type=submit]').disabled,false);
  assert.equal(dock.querySelector('[data-composer-progress] progress').hasAttribute('value'),false);
});

test('a blank or whitespace video prompt keeps the dock blocked with an actionable reason until a prompt is entered',async t=>{
  const f=await fixture(t),dock=f.root.querySelector('.creation-dock'),submit=dock.querySelector('button[type=submit]');
  const blocked=()=>{
    assert.equal(dock.dataset.state,'blocked');assert.equal(submit.disabled,true);
    assert.match(dock.querySelector('[data-cv-execution-detail]').textContent,/Describe what should happen/);
    assert.match(dock.querySelector('[data-cv-generation-reason]').textContent,/Describe what should happen/);
    assert.equal(dock.querySelector('[data-cv-generation-reason]').hidden,false);
  };
  blocked();f.input('prompt',' \n\t ');blocked();
  f.input('prompt','Morning light moves across a quiet room.');
  assert.equal(dock.dataset.state,'ready');assert.equal(submit.disabled,false);
  assert.equal(dock.querySelector('[data-cv-execution-title]').textContent,'Ready to generate');
  assert.equal(dock.querySelector('[data-cv-generation-reason]').hidden,true);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('a previous completed video keeps its result title while the dock explains missing model files in the current draft',async t=>{
  const f=await fixture(t);f.input('prompt','Next shot after the completed video.');await settleSaved(f);
  const own={...timelineJob('previous-run-result'),runId:'finished-run',startedAt:'2026-10-03T01:00:00Z',finishedAt:'2026-10-03T01:00:40Z'};
  const current=f.project().scenes[0];current.candidates=[own];current.selectedCandidateId=own.promptId;
  f.project().run={id:own.runId,status:'complete',sceneIds:[current.id],currentPromptId:own.promptId,startedAt:own.startedAt,finishedAt:own.finishedAt};
  f.setJobs([own]);f.click('refresh');await until(()=>f.root.querySelector('.creation-dock').dataset.state==='complete'&&!f.root.querySelector('[data-cv-action=refresh]').disabled);
  const dock=f.root.querySelector('.creation-dock'),title=dock.querySelector('[data-cv-execution-title]'),submit=dock.querySelector('button[type=submit]');
  assert.equal(title.textContent,'Video complete');assert.equal(submit.disabled,false);assert.equal(dock.querySelector('[data-cv-elapsed]').hidden,false);assert.match(dock.querySelector('[data-cv-elapsed]').textContent,/0:40/);
  f.input('models.primary','');
  assert.equal(title.textContent,'Prepare your video');assert.equal(dock.dataset.state,'blocked');assert.equal(submit.disabled,true);assert.equal(dock.querySelector('[data-cv-elapsed]').hidden,true);assert.ok(dock.querySelector('[data-cv-generation-reason]').classList.contains('sr-only'));assert.equal(submit.getAttribute('aria-describedby'),dock.querySelector('[data-cv-generation-reason]').id);
  assert.match(dock.querySelector('[data-cv-execution-detail]').textContent,/Choose compatible files for Diffusion model/);
  assert.match(dock.querySelector('[data-cv-generation-reason]').textContent,/Choose compatible files for Diffusion model/);
  assert.equal(dock.querySelector('[data-cv-generation-reason]').hidden,false);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Next shot after the completed video.');
  f.input('models.primary',models.primary);assert.equal(submit.disabled,false);assert.equal(title.textContent,'Video complete');assert.equal(dock.dataset.state,'complete');assert.equal(dock.querySelector('[data-cv-elapsed]').hidden,false);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('environment job cancellation remains visibly pending until its targeted response confirms completion',async t=>{
  let release;const f=await fixture(t,{fetchOverride:async url=>{if(url.endsWith('/cancel'))await new Promise(resolve=>{release=resolve;});return null;}});
  f.input('prompt','My next independent shot.');
  const external={promptId:'cancel-environment-job',status:'running',createdAt:new Date().toISOString(),stage:{id:'sampling'},progress:{node:{value:4,max:20}},files:[]};
  f.setJobs([external]);f.click('refresh');await until(()=>f.root.querySelector('[data-cv-action=stop]')?.dataset.value===external.promptId);
  const dock=f.root.querySelector('.creation-dock'),stop=dock.querySelector('[data-cv-action=stop]');f.click('stop',external.promptId);await until(()=>release);
  assert.match(dock.querySelector('[data-cv-execution-title]').textContent,/Environment activity.*Canceling/);
  assert.equal(dock.querySelector('[data-composer-progress]').hidden,false);assert.equal(stop.disabled,true);
  assert.equal(f.jobs()[0].status,'running');assert.equal(f.project().run,null);
  release();await until(()=>f.jobs()[0].status==='canceled'&&dock.querySelector('[data-composer-progress]').hidden);
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/cancel')).body,{promptId:external.promptId});
  assert.equal(dock.querySelector('[data-cv-execution-title]').textContent,'Ready to generate');
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('a delayed project stop accepts one request and remains canceling through stopping until terminal confirmation',async t=>{
  let f,release;f=await fixture(t,{fetchOverride:async url=>{
    if(!/\/projects\/[^/]+\/stop$/.test(url))return null;
    await new Promise(resolve=>{release=resolve;});
    f.project().run.status='stopping';f.project().revision++;
    return new Response(JSON.stringify(f.project()));
  }});
  f.input('prompt','A lantern drifts above the river.');f.root.querySelector('button[type=submit]').click();
  await until(()=>f.project().run?.status==='running'&&!f.root.querySelector('[data-cv-action=refresh]').disabled);
  const dock=f.root.querySelector('.creation-dock'),projectStop=dock.querySelector('[data-cv-action=stop-project]'),jobStop=dock.querySelector('[data-cv-action=stop]');
  assert.equal(projectStop.disabled,false);f.click('stop-project');
  // Deliver a queued second click and the alternate job control even though
  // their buttons have already been disabled by the first request.
  projectStop.dispatchEvent(new f.dom.window.MouseEvent('click',{bubbles:true}));
  jobStop.dispatchEvent(new f.dom.window.MouseEvent('click',{bubbles:true}));
  await until(()=>release);
  const requests=()=>f.calls.filter(call=>/\/projects\/[^/]+\/stop$/.test(call.url));
  assert.equal(requests().length,1);assert.deepEqual(requests()[0].body,{});
  assert.equal(f.project().run.status,'running');assert.equal(projectStop.disabled,true);assert.equal(jobStop.disabled,true);
  assert.match(dock.querySelector('[data-cv-execution-title]').textContent,/Canceling/);assert.equal(dock.querySelector('[data-composer-progress]').hidden,false);
  release();await until(()=>/stopping/i.test(f.root.querySelector('[data-cv-run-state]').textContent));
  assert.equal(f.project().run.status,'stopping');assert.equal(projectStop.disabled,true);assert.equal(projectStop.hidden,false);
  assert.equal(dock.dataset.state,'canceling');assert.equal(dock.querySelector('[data-cv-action=stop-project]'),projectStop);
  projectStop.dispatchEvent(new f.dom.window.MouseEvent('click',{bubbles:true}));assert.equal(requests().length,1);
  f.project().run.status='canceled';f.project().revision++;f.setJobs(f.jobs().map(job=>({...job,status:'canceled'})));
  f.click('refresh');await until(()=>dock.dataset.state==='canceled'&&!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(projectStop.hidden,true);assert.equal(dock.querySelector('[data-composer-progress]').hidden,true);assert.equal(dock.querySelector('button[type=submit]').disabled,false);
  assert.equal(requests().length,1);assert.equal(f.calls.filter(call=>call.url.endsWith('/cancel')).length,0);
});


test('Video renders Korean audio, LoRA and memory recommendation hints with exact native names', async t => {
  setLocale('ko');
  let changed=false;
  const audio={available:false,reason:'Update ComfyUI for audio generation: LTXVAudioVAEDecode.',reasonCode:'videoAudioNodes',reasonValues:{nodes:['LTXVAudioVAEDecode']}};
  const lora={available:false,reason:'Update ComfyUI to use its native LoRA loader.',reasonCode:'videoLora'};
  const recommendation={memoryMode:'balanced',message:'Begin with a short 640 × 384 clip. More frames and larger dimensions need more memory. Model loading may also use substantial system RAM; fitting in memory is not guaranteed.',messageCode:'videoRecommendation'};
  const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/video/catalog')&&changed?Response.json({recipes:[{...recipe,audioSupport:audio,loraSupport:lora}],options:{memoryModes:['balanced']},recommendation}):null});
  f.input('prompt','Keep this exact scene');changed=true;t.after(()=>setLocale('en'));f.click('refresh');
  await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled&&f.root.textContent.includes('LTXVAudioVAEDecode'));
  assert.match(f.root.querySelector('[data-cv-audio]').textContent,/업데이트.*LTXVAudioVAEDecode/);
  assert.match(f.root.querySelector('.cv-loras').textContent,/LoRA 로더.*업데이트/);
  assert.match(f.root.querySelector('.cv-recommendation').textContent,/640 × 384.*메모리/);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep this exact scene');
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});


test('Korean video creation sends and retains localized default names across creation and recovery without renaming saved work', async t => {
  setLocale('ko');t.after(()=>setLocale('en'));
  const creationCalls=f=>f.calls.filter(call=>call.url.endsWith('/video/projects')&&call.body);
  await t.test('model selection and New preserve an existing user name', async t => {
    const existing={...storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'Preserve my saved scene'})),name:'Untitled video'};
    const before=structuredClone(existing);
    const f=await fixture(t,{empty:true,initialProjects:[existing],saved:{...projectStorage(existing),openedProjectIds:{env:[]}}});
    f.click('choose-video-model','ltx23');await until(()=>f.projects().length===2&&!f.root.querySelector('[data-cv-action=new-project]').disabled);
    assert.equal(creationCalls(f)[0].body.name,'제목 없는 영상');
    assert.equal(f.projects()[1].name,'제목 없는 영상');
    assert.match(f.root.querySelector('[data-cv-workbar]').textContent,/제목 없는 영상/);
    f.click('new-project');await until(()=>f.projects().length===3&&!f.root.querySelector('[data-cv-action=new-project]').disabled);
    assert.equal(creationCalls(f)[1].body.name,'제목 없는 영상');
    assert.equal(f.projects()[2].name,'제목 없는 영상');
    assert.deepEqual(f.projects()[0],before,'Saved names and scenes must not be rewritten when the language is Korean.');
    assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  });
  await t.test('recovering a local draft creates a localized server project', async t => {
    const draft=restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'Keep this recovered draft'});
    const f=await fixture(t,{saved:{environmentId:'env',draft}});
    assert.equal(creationCalls(f).length,1);
    assert.equal(creationCalls(f)[0].body.name,'제목 없는 영상');
    assert.equal(creationCalls(f)[0].body.draft.prompt,'Keep this recovered draft');
    assert.equal(f.project().name,'제목 없는 영상');
    assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Keep this recovered draft');
  });
  await t.test('an unnamed image entry uses the localized fallback and a named image keeps its source title', async t => {
    let sourceName='';
    const f=await fixture(t,{initialImage:{assetId:'unnamed-image'},fetchOverride:async url=>url.endsWith('/video/sources')?Response.json({id:'source-1',name:sourceName,width:1024,height:768,url:'/api/comfy/environments/env/video/sources/source-1/file'}):null});
    await until(()=>f.root.querySelector('img[data-cv-source-key]'));
    assert.equal(creationCalls(f).length,1);
    assert.equal(creationCalls(f)[0].body.name,'제목 없는 영상');
    assert.equal(creationCalls(f)[0].body.draft.sourceId,'source-1');
    assert.equal(f.project().name,'제목 없는 영상');
    sourceName='사용자가 붙인 이름.png';f.client.openImage({assetId:'named-image'});
    await until(()=>f.projects().length===2&&!f.root.querySelector('[data-cv-action=new-project]').disabled);
    assert.equal(creationCalls(f)[1].body.name,'사용자가 붙인 이름');
    assert.equal(f.projects()[1].name,'사용자가 붙인 이름');
    assert.equal(f.projects()[0].name,'제목 없는 영상');
  });
});


test('Video panel header collapse uses the common control without putting buttons in the resize gap',async t=>{
  const f=await fixture(t);f.dom.window.innerWidth=1800;f.input('prompt','Keep the motion description');await settleSaved(f);
  const panel=f.root.querySelector('#cv-input-column'),header=panel.querySelector('.panel-header-toggle'),rail=panel.querySelector('.composer-region-rail'),gap=f.root.querySelector('[data-cv-input-divider]'),prompt=f.root.querySelector('[data-cv-field=prompt]'),before=JSON.parse(f.store.get('awiw.composer.video.v1')).draft;
  assert.ok(header.closest('.composer-panel-header'));assert.ok(gap.classList.contains('panel-resize-gap'));assert.equal(gap.querySelectorAll('button').length,0);assert.equal(gap.querySelector('[role=separator]').getAttribute('aria-controls'),'cv-input-column');header.focus();header.click();assert.equal(document.activeElement,rail);assert.equal(panel.dataset.collapsed,'true');rail.click();assert.equal(document.activeElement,header);assert.equal(panel.dataset.collapsed,'false');assert.equal(f.root.querySelector('[data-cv-field=prompt]'),prompt);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.video.v1')).draft,before);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('custom H3 duration keeps its actual frame count and fixed FPS without arbitrary short medium or long buttons',async t=>{
  const f=await fixture(t,{catalog:{recipes:[h3Recipe]}});
  assert.equal(f.root.querySelector('[data-cv-action=duration-preset]'),null);
  assert.equal(f.root.querySelector('[data-cv-duration-options]'),null);
  for(const frames of [124,243,362]){
    f.input('duration',frames/24);
    assert.equal(draftOf(f).frames,frames);assert.equal(draftOf(f).fps,24);
    assert.equal(Number(f.root.querySelector('[data-cv-field=duration]').value),frames/24);
    assert.match(f.root.querySelector('[data-cv-frame-label]').textContent,new RegExp(String(frames)));
    assert.equal(f.root.querySelector('[data-cv-duration-adjustment]').hidden,true);
  }
  f.input('duration',10);
  assert.equal(draftOf(f).frames,243);assert.equal(draftOf(f).fps,24);
  const adjustment=f.root.querySelector('[data-cv-duration-adjustment]');
  assert.equal(adjustment.hidden,false);assert.match(adjustment.textContent,/Requested 10 s.*10\.13 s.*243 frames/);
  assert.match(f.root.querySelector('[data-cv-duration-range]').textContent,/5\.17.*15\.08.*24 fps/);
  f.input('fps',30);assert.equal(draftOf(f).fps,24);assert.equal(f.root.querySelector('[data-cv-field=fps]').value,'24');
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('opening a completed result in Assets uses its file index and owner without replacing or restarting playback',async t=>{
  let assetRequest,release;
  const take={...timelineJob('owned-result'),environmentId:'original-env',files:[
    {role:'download',filename:'result.avi',url:'/api/comfy/environments/original-env/video/converted/result.avi'},
    {role:'preview',filename:'result.mp4',subfolder:'AWIW/Video',url:'/api/comfy/environments/original-env/output?promptId=owned-result&index=1'},
  ]};
  const project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'Keep my next generation'}));
  project.scenes[0].candidates=[take];project.scenes[0].selectedCandidateId=take.promptId;
  const f=await fixture(t,{initialProjects:[project],saved:projectStorage(project),fetchOverride:async(url,options)=>{
    if(url==='/api/comfy/environments/original-env/video/jobs/owned-result')return Response.json(take);
    if(url==='/api/comfy/environments/original-env/video/jobs/owned-result/asset'){
      assetRequest={url,method:options.method,body:JSON.parse(options.body)};
      return new Promise(resolve=>{release=resolve;});
    }
    return null;
  }});
  await until(()=>f.root.querySelector('[data-cv-action=open-result-asset]'));
  const video=f.root.querySelector('.cv-stage video');video.currentTime=1.75;video.muted=true;video.volume=.35;video.playbackRate=.8;
  Object.defineProperty(video,'paused',{configurable:true,value:true});
  f.click('open-result-asset');await until(()=>release);
  assert.deepEqual(assetRequest,{url:'/api/comfy/environments/original-env/video/jobs/owned-result/asset',method:'POST',body:{fileIndex:1}});
  assert.equal(f.root.querySelector('[data-cv-action=open-result-asset]').disabled,true);
  assert.equal(f.root.querySelector('.cv-stage video'),video);
  release(Response.json({assetId:'asset-owned-result',path:'C:/Comfy/output/AWIW/Video/result.mp4'}));
  await until(()=>f.navigation.some(args=>args[0]==='assets'));
  assert.deepEqual(f.navigation.at(-1),['assets','videos?asset=asset-owned-result']);
  assert.equal(f.root.querySelector('.cv-stage video'),video);assert.equal(video.currentTime,1.75);
  assert.equal(video.paused,true);assert.equal(video.muted,true);assert.equal(video.volume,.35);assert.equal(video.playbackRate,.8);
  assert.match(f.root.querySelector('[data-cv-result-save]').textContent,/C:\/Comfy\/output\/AWIW\/Video\/result\.mp4/);
  assert.equal(f.project().timeline.length,0);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('an unavailable saved result reports the asset error beside that result and preserves its player',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/video/jobs/unavailable-result/asset')?Response.json({error:{message:'The output file moved.'}},{status:404}):null});
  await showHistory(f,timelineJob('unavailable-result'));
  const video=f.root.querySelector('.cv-stage video');video.currentTime=2;
  f.click('open-result-asset');await until(()=>f.root.querySelector('[data-cv-result-save] [role=alert]'));
  assert.equal(f.root.querySelector('[data-cv-result-save] [role=alert]').textContent,'The output file moved.');
  assert.equal(f.root.querySelector('[data-cv-result-error]').textContent,'');assert.equal(f.root.querySelector('.cv-stage video'),video);
  assert.equal(video.currentTime,2);assert.equal(f.root.querySelector('[data-cv-action=open-result-asset]').disabled,false);
  assert.equal(f.navigation.some(args=>args[0]==='assets'),false);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('reusing asset settings saves dirty work before creating an independent generation with the original seed and source owner',async t=>{
  let holdSave=false,release;
  const draft=restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'Original work'}),project=storedProject(draft),take=timelineJob('preserved-timeline');
  project.scenes[0].candidates=[take];project.scenes[0].selectedCandidateId=take.promptId;
  project.timeline=[{id:'keep-clip',name:'Keep my arrangement',source:{kind:'job',promptId:take.promptId,fileIndex:0},sourceInfo:{...take.files[0],duration:4},trimStart:.5,trimEnd:3}];
  const f=await fixture(t,{initialProjects:[project],saved:projectStorage(project),fetchOverride:async(url,options)=>{
    if(holdSave&&url.endsWith('/projects/project-1/save')){holdSave=false;await new Promise(resolve=>{release=resolve;});}
    if(url==='/api/comfy/environments/env/video/sources'&&JSON.parse(options.body).sourceId==='original-frame')return Response.json(imageSource('restored-frame'));
    return null;
  }});
  const originalTimeline=structuredClone(f.project().timeline),originalCandidates=structuredClone(f.project().scenes[0].candidates);
  f.input('prompt','An unsaved change that must survive reuse');holdSave=true;
  const settings=restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',mode:'image',sourceId:'original-frame',prompt:'Reused scene motion',negativePrompt:'No blur',seed:987654,frames:161,output:{folder:'Reusable',format:'mp4',embedWorkflow:true}}),before=structuredClone(settings);
  const pending=f.client.openSettings({environmentId:'env',name:'Reusable scene.mp4',settings});
  await until(()=>release);assert.equal(f.projects().length,1,'Create waits for the previous dirty project save.');
  assert.equal(f.calls.some(call=>call.url.endsWith('/video/sources')&&call.body?.sourceId==='original-frame'),false);
  release();assert.equal(await pending,true);
  const created=f.projects()[1],createCall=f.calls.findLast(call=>call.url.endsWith('/video/projects')&&call.body);
  assert.equal(f.projects().length,2);assert.equal(created.name,'Reusable scene · New video');assert.equal(created.scenes[0].random,false);
  assert.equal(created.scenes[0].settings.seed,987654);assert.equal(created.scenes[0].settings.sourceId,'restored-frame');
  assert.equal(created.scenes[0].settings.prompt,'Reused scene motion');assert.equal(created.timeline.length,0);assert.equal(workspaceView(f),'generate');
  assert.equal(f.project().scenes[0].settings.prompt,'An unsaved change that must survive reuse');
  assert.deepEqual(f.project().timeline,originalTimeline);assert.deepEqual(f.project().scenes[0].candidates,originalCandidates);
  const saveAt=f.calls.findIndex(call=>call.url.endsWith('/projects/project-1/save'));
  assert.ok(saveAt>=0&&saveAt<f.calls.indexOf(createCall));
  assert.deepEqual(f.calls.filter(call=>call.url.endsWith('/video/sources')).map(call=>[call.url,call.body]),[['/api/comfy/environments/env/video/sources',{sourceId:'original-frame'}]]);
  assert.equal(draftOf(f).sourceId,'restored-frame');assert.equal(draftOf(f).seed,987654);
  assert.equal(f.root.querySelector('[data-cv-source] img').getAttribute('src'),imageSource('restored-frame').url);
  assert.deepEqual(settings,before);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('failed source restoration during asset settings reuse leaves the previous work and arrangement active',async t=>{
  const project=storedProject(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23',prompt:'Work to preserve'})),take=timelineJob('keep-on-reuse-failure');
  project.scenes[0].candidates=[take];project.scenes[0].selectedCandidateId=take.promptId;
  project.timeline=[{id:'keep-clip',name:'Keep the original clip',source:{kind:'job',promptId:take.promptId,fileIndex:0},sourceInfo:{...take.files[0],duration:4},trimStart:1,trimEnd:3}];
  const f=await fixture(t,{initialProjects:[project],saved:projectStorage(project),fetchOverride:async url=>url.endsWith('/video/sources')?Response.json({error:{message:'Original starting image is unavailable.'}},{status:404}):null});
  const timeline=structuredClone(f.project().timeline),candidates=structuredClone(f.project().scenes[0].candidates),view=workspaceView(f);
  f.input('prompt','Keep this unsaved edit too');
  assert.equal(await f.client.openSettings({environmentId:'env',name:'Unavailable result',settings:{...recipe.defaults,recipeId:'ltx23',mode:'image',sourceId:'missing-frame',prompt:'Must not replace old work',seed:123}}),false);
  assert.equal(f.projects().length,1);assert.equal(draftOf(f).prompt,'Keep this unsaved edit too');assert.equal(f.project().scenes[0].settings.prompt,'Keep this unsaved edit too');
  assert.deepEqual(f.project().timeline,timeline);assert.deepEqual(f.project().scenes[0].candidates,candidates);assert.equal(workspaceView(f),view);
  assert.equal(JSON.parse(f.store.get('awiw.composer.video.v1')).projectRefs.env.id,project.id);
  assert.equal(f.calls.some(call=>call.url.endsWith('/video/projects')&&call.body),false);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  assert.ok(f.feedback.some(item=>item.message==='Original starting image is unavailable.'&&item.kind==='error'));
});

test('the video output picker accepts only subfolders of the current Comfy output root',async t=>{
  const selected=['C:\\Comfy\\output\\AWIW\\Videos','C:\\Comfy\\output-other\\Escape','C:\\Comfy\\output'],choices=[];
  const f=await fixture(t,{catalog:{options:{output:{root:'C:/Comfy/output',browseable:true}}},folderPicker:{choose:async options=>{choices.push(options);return selected.shift();},cancel(){}}});
  assert.equal(f.root.querySelector('[data-cv-field="output.folder"]').closest('details'),null,'Save location remains visible beside the main generation controls.');
  f.click('browse-output');await until(()=>draftOf(f).output.folder==='AWIW/Videos');
  assert.equal(choices[0].initialPath,'C:/Comfy/output');assert.equal(f.root.querySelector('[data-cv-field="output.folder"]').value,'AWIW/Videos');
  f.click('browse-output');await until(()=>f.toasts.some(message=>/Choose a folder inside ComfyUI output/.test(message)));
  assert.equal(draftOf(f).output.folder,'AWIW/Videos');
  f.click('browse-output');await until(()=>f.toasts.some(message=>/Choose a subfolder inside ComfyUI output/.test(message)));
  assert.equal(draftOf(f).output.folder,'AWIW/Videos');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

const fl2vaProfileFile='H3/Installed/minimax_h3_fl2va_8step_v1.0.safetensors';
const fl2vaProfile4='lightx2v-fl2va-v1-4step',fl2vaProfile8='lightx2v-fl2va-v1-8step';
const profiledH3Recipe=()=>({...structuredClone(h3Recipe),
  defaults:{...structuredClone(h3Recipe.defaults),samplingProfileId:'base'},
  models:{...structuredClone(h3Recipe.models),primary:[h3Models.primary,'H3/hybrid-turbo.safetensors']},
  samplingProfiles:[{id:'base',name:'Base · custom steps',steps:20,available:true,loraRequired:false,matchingLoras:[]},
    ...[[fl2vaProfile4,4],[fl2vaProfile8,8]].map(([id,steps])=>({id,name:`FL2VA test profile · ${steps} steps`,steps,fixedSteps:true,available:true,sampler:'euler',scheduler:'simple',videoShift:12,audioShift:3,
      loraRequired:true,loraPattern:'^minimax_h3_fl2va_8step_v1\\.0\\.safetensors$',matchingLoras:[fl2vaProfileFile],supportedModelBasename:h3Models.primary}))]});
const profileStyles=()=>[{name:'Styles/soft-light.safetensors',strengthModel:.7,strengthClip:.2,phase:'both'},{name:'turbo/styles/grain.safetensors',strengthModel:-.4,strengthClip:0,phase:'both'}];
const profileAccelerator=(changes={})=>({name:fl2vaProfileFile,strengthModel:1,strengthClip:0,phase:'both',...changes});

test('H3 sampling profiles apply catalog steps and only their owned LoRA on explicit selection',async t=>{
  const catalogRecipe=profiledH3Recipe(),styles=profileStyles();
  const draft=restoreVideoDraft({...catalogRecipe.defaults,recipeId:'minimax-h3',prompt:'Keep the scene.',steps:27,loras:[styles[0],profileAccelerator({strengthModel:.5,strengthClip:1,phase:'high'}),styles[1]]});
  const project=storedProject(draft),f=await fixture(t,{saved:projectStorage(project),initialProjects:[project],catalog:{recipes:[catalogRecipe],options:{loras:[...styles.map(row=>row.name),fl2vaProfileFile]}}});
  assert.equal(draftOf(f).steps,27);assert.deepEqual(draftOf(f).loras,draft.loras,'Opening does not repair weights or insert/remove LoRAs.');
  const model=draftOf(f).models.primary;
  f.input('samplingProfileId',fl2vaProfile4);
  assert.equal(draftOf(f).samplingProfileId,fl2vaProfile4);assert.equal(draftOf(f).steps,4);assert.deepEqual(draftOf(f).loras,[profileAccelerator(),...styles]);
  assert.equal(draftOf(f).models.primary,model);assert.equal(draftOf(f).prompt,'Keep the scene.');
  let steps=f.root.querySelector('[data-cv-field=steps]');assert.equal(steps.readOnly,true);assert.equal(steps.min,'4');assert.equal(steps.max,'4');
  f.input('steps',9);assert.equal(draftOf(f).steps,4);assert.equal(steps.value,'4');
  f.input('samplingProfileId',fl2vaProfile8);assert.equal(draftOf(f).steps,8);assert.deepEqual(draftOf(f).loras,[profileAccelerator(),...styles]);
  f.input('samplingProfileId','base');assert.equal(draftOf(f).steps,20);assert.deepEqual(draftOf(f).loras,styles);assert.equal(f.root.querySelector('[data-cv-field=steps]').readOnly,false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('H3 sampling profile identity survives draft restore, save, polling, remount and asset settings reuse without automatic repair',async t=>{
  const catalogRecipe=profiledH3Recipe(),draft=restoreVideoDraft({...catalogRecipe.defaults,recipeId:'minimax-h3',samplingProfileId:fl2vaProfile4,steps:4,prompt:'A saved FL2VA scene.',seed:333,loras:[profileAccelerator(),...profileStyles()]}),project=storedProject(draft);
  assert.equal(restoreVideoDraft(draft).samplingProfileId,fl2vaProfile4);assert.equal(Object.hasOwn(restoreVideoDraft({...recipe.defaults,recipeId:'ltx23'}),'samplingProfileId'),false);
  assert.equal(Object.hasOwn(restoreVideoDraft({...draft,samplingProfileId:42}),'samplingProfileId'),false);
  const f=await fixture(t,{saved:projectStorage(project),initialProjects:[project],catalog:{recipes:[catalogRecipe]}});
  const before=structuredClone(f.project().scenes[0].settings),saveCount=f.calls.filter(call=>call.url.endsWith('/save')).length;
  assert.equal(f.root.querySelector('[data-cv-field=samplingProfileId]').value,fl2vaProfile4);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.deepEqual(f.project().scenes[0].settings,before);assert.equal(f.calls.filter(call=>call.url.endsWith('/save')).length,saveCount);
  f.input('prompt','A retained edit.');f.click('save-project');await until(()=>!f.root.querySelector('[data-cv-action=save-project]').disabled);
  assert.equal(f.project().scenes[0].settings.samplingProfileId,fl2vaProfile4);
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-cv-field=samplingProfileId]')&&!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(draftOf(f).samplingProfileId,fl2vaProfile4);assert.equal(draftOf(f).steps,4);assert.deepEqual(draftOf(f).loras,draft.loras);
  const handoff=structuredClone(draft);assert.equal(await f.client.openSettings({environmentId:'env',name:'Saved H3.mp4',settings:handoff}),true);
  assert.equal(draftOf(f).samplingProfileId,fl2vaProfile4);assert.equal(draftOf(f).steps,4);assert.equal(draftOf(f).seed,333);assert.deepEqual(draftOf(f).loras,handoff.loras);assert.deepEqual(handoff,draft);
  const created=f.calls.findLast(call=>call.url.endsWith('/video/projects')&&call.body);assert.equal(created.body.draft.samplingProfileId,fl2vaProfile4);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('H3 unavailable and incompatible sampling profiles explain the block without selecting a different model',async t=>{
  const catalogRecipe=profiledH3Recipe();catalogRecipe.samplingProfiles[2].available=false;catalogRecipe.samplingProfiles[2].reason='Install the matching FL2VA accelerator.';
  const f=await fixture(t,{catalog:{recipes:[catalogRecipe]}});f.input('prompt','Keep the chosen model.');
  let selector=f.root.querySelector('[data-cv-field=samplingProfileId]');assert.equal(selector.querySelector(`option[value="${fl2vaProfile8}"]`).disabled,true);
  const before=structuredClone(draftOf(f));f.input('samplingProfileId',fl2vaProfile8);assert.deepEqual(draftOf(f),before);
  f.input('models.primary','H3/hybrid-turbo.safetensors');f.input('samplingProfileId',fl2vaProfile4);
  assert.equal(draftOf(f).models.primary,'H3/hybrid-turbo.safetensors');assert.equal(draftOf(f).samplingProfileId,fl2vaProfile4);
  assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.match(f.root.querySelector('[data-cv-sampling-reason]').textContent,/requires h3_base\.safetensors/);
  f.input('models.primary',h3Models.primary);assert.equal(f.root.querySelector('[data-cv-sampling-reason]').hidden,true);assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('H3 saved profile mismatches require explicit repair without changing styles on opening',async t=>{
  const catalogRecipe=profiledH3Recipe(),styles=profileStyles(),draft=restoreVideoDraft({...catalogRecipe.defaults,recipeId:'minimax-h3',samplingProfileId:fl2vaProfile4,steps:20,prompt:'Repair explicitly.',loras:styles}),project=storedProject(draft);
  const f=await fixture(t,{saved:projectStorage(project),initialProjects:[project],catalog:{recipes:[catalogRecipe]}});
  assert.equal(draftOf(f).steps,20);assert.deepEqual(draftOf(f).loras,styles);assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  assert.equal(f.root.querySelector('[data-cv-action=apply-sampling-profile]').hidden,false);
  f.click('apply-sampling-profile');assert.equal(draftOf(f).steps,4);assert.deepEqual(draftOf(f).loras,[profileAccelerator(),...styles]);assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  assert.equal(f.root.querySelector('[data-cv-action=apply-sampling-profile]').hidden,true);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('H3 sampling profile style overflow leaves the complete draft intact',async t=>{
  const catalogRecipe=profiledH3Recipe();
  const full=Array.from({length:16},(_,index)=>({name:`Styles/style-${index}.safetensors`,strengthModel:.4,strengthClip:0,phase:'both'}));
  const draft=restoreVideoDraft({...catalogRecipe.defaults,recipeId:'minimax-h3',samplingProfileId:'base',steps:20,prompt:'Sixteen styles',loras:full}),project=storedProject(draft);
  const f=await fixture(t,{saved:projectStorage(project),initialProjects:[project],catalog:{recipes:[catalogRecipe]}});
  const before=structuredClone(draftOf(f));f.input('samplingProfileId',fl2vaProfile4);assert.deepEqual(draftOf(f),before);assert.ok(f.toasts.some(message=>/at most 15 style LoRAs/.test(message)));
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('H3 sampling profile selection reaches the saved project and mocked generation settings',async t=>{
  const catalogRecipe=profiledH3Recipe(),f=await fixture(t,{catalog:{recipes:[catalogRecipe]}});
  f.input('prompt','A controlled single scene.');f.input('samplingProfileId',fl2vaProfile8);
  f.root.querySelector('button[type=submit]').click();await until(()=>f.jobs().some(job=>job.status==='queued'));
  const settings=f.jobs()[0].settings;assert.equal(settings.samplingProfileId,fl2vaProfile8);assert.equal(settings.steps,8);assert.deepEqual(settings.loras,[profileAccelerator()]);
  assert.equal(f.project().scenes[0].settings.samplingProfileId,fl2vaProfile8);assert.equal(f.project().scenes[0].settings.steps,8);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
});

test('H3 saved sampling profiles stay unchanged when the current catalog cannot run them',async t=>{
  for(const unavailable of [true,false])await t.test(unavailable?'installed profile missing required setup':'unknown saved profile',async t=>{
    const catalogRecipe=profiledH3Recipe(),id=unavailable?fl2vaProfile4:'earlier-installation-profile';
    if(unavailable){catalogRecipe.samplingProfiles[1].available=false;catalogRecipe.samplingProfiles[1].reason='Install the matching FL2VA accelerator.';}
    const draft=restoreVideoDraft({...catalogRecipe.defaults,recipeId:'minimax-h3',samplingProfileId:id,steps:4,prompt:'Do not rewrite my saved profile.',loras:[profileAccelerator()]}),project=storedProject(draft);
    const f=await fixture(t,{saved:projectStorage(project),initialProjects:[project],catalog:{recipes:[catalogRecipe]}}),before=structuredClone(draftOf(f));
    assert.equal(f.root.querySelector('[data-cv-field=samplingProfileId]').value,id);assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
    assert.equal(f.root.querySelector('[data-cv-sampling-reason]').hidden,false);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
    assert.deepEqual(draftOf(f),before);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  });
});

const lightDecoderFile='LightVAE\\lightvae-lite-h3-decoder-int8-convrot.safetensors';
const lightDecodingId='lightvae-lite-int8';
function decodingH3Recipe({installed=true}={}){
  const item=structuredClone(h3Recipe);
  item.defaults.decodingProfileId='standard';item.defaults.models.videoDecoder=installed?lightDecoderFile:'';
  item.models.videoDecoders=installed?[lightDecoderFile]:[];
  item.decodingProfiles=[{id:'standard',name:'Standard VAE',available:true},{id:lightDecodingId,name:'LightVAE · fast decoding',available:installed}];
  return item;
}

test('H3 defaults to standard and deliberate fast decoding selection reaches saved generation settings',async t=>{
  const item=decodingH3Recipe(),f=await fixture(t,{catalog:{recipes:[item]}});
  assert.equal(f.root.querySelector('[data-cv-field=decodingProfileId]').value,'standard');
  assert.equal(draftOf(f).decodingProfileId,'standard');
  f.input('prompt','A chef calmly slices a cucumber.');f.input('steps',7);
  const before=structuredClone(draftOf(f));f.input('decodingProfileId',lightDecodingId);
  assert.equal(draftOf(f).decodingProfileId,lightDecodingId);assert.equal(draftOf(f).models.videoDecoder,lightDecoderFile);
  assert.equal(draftOf(f).models.vae,before.models.vae);assert.equal(draftOf(f).steps,7);assert.equal(draftOf(f).generateAudio,before.generateAudio);
  assert.equal(f.root.querySelector('[data-cv-field="models.videoDecoder"]').value,lightDecoderFile);
  assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  f.root.querySelector('button[type=submit]').click();await until(()=>f.jobs().some(job=>job.status==='queued'));
  assert.equal(f.jobs()[0].settings.decodingProfileId,lightDecodingId);assert.equal(f.jobs()[0].settings.models.videoDecoder,lightDecoderFile);
  assert.equal(f.project().scenes[0].settings.decodingProfileId,lightDecodingId);
  assert.equal(f.project().scenes[0].settings.models.vae,h3Models.vae);
});

test('missing H3 fast decoder exposes its exact model-hub component and standard remains usable',async t=>{
  const item=decodingH3Recipe({installed:false}),f=await fixture(t,{catalog:{recipes:[item]}});
  f.input('prompt','Keep the original scene.');
  const option=f.root.querySelector(`[data-cv-field=decodingProfileId] option[value="${lightDecodingId}"]`);assert.equal(option.disabled,false);
  f.input('decodingProfileId',lightDecodingId);
  assert.equal(draftOf(f).decodingProfileId,lightDecodingId);assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  assert.match(f.root.querySelector('[data-cv-decoding]').textContent,/LightVAE|decoder/i);
  f.click('decoding-hub');const [area,target]=f.navigation.at(-1);assert.equal(area,'comfy');
  const url=new URL('http://localhost/#'+target),query=new URLSearchParams(url.hash.split('?')[1]);
  assert.match(target,/model-hub/);assert.equal(query.get('bundle'),'minimax-h3');assert.equal(query.get('components'),'videoDecoder');
  f.input('decodingProfileId','standard');assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  assert.equal(draftOf(f).models.vae,h3Models.vae);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('H3 exact decoding choice survives save, shared Open, remount and asset-settings reuse',async t=>{
  const item=decodingH3Recipe(),draft=restoreVideoDraft({...item.defaults,recipeId:item.id,decodingProfileId:lightDecodingId,prompt:'A saved fast-decoded scene.',seed:90210});
  const project=storedProject(draft),f=await fixture(t,{saved:projectStorage(project),initialProjects:[project],catalog:{recipes:[item]}});enableDialogs(f);
  assert.equal(f.root.querySelector('[data-cv-field=decodingProfileId]').value,lightDecodingId);
  f.input('prompt','A saved edit with the same decoder.');f.click('save-project');
  await until(()=>f.calls.some(call=>call.url.endsWith('/save')&&call.body?.saveKind==='manual')&&!f.root.querySelector('[data-cv-action=save-project]').disabled);
  const saved=f.calls.findLast(call=>call.url.endsWith('/save')).body.scenes[0].settings;
  assert.equal(saved.decodingProfileId,lightDecodingId);assert.equal(saved.models.videoDecoder,lightDecoderFile);
  f.click('close-project','project-1');await until(()=>!f.root.querySelector('.composer-work-tab-button[aria-selected=true]'));
  f.click('open-projects');await until(()=>f.root.querySelector('[data-cv-action=select-project]'));f.click('select-project','project-1');
  await until(()=>f.root.querySelector('[data-cv-field=decodingProfileId]')&&!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(draftOf(f).decodingProfileId,lightDecodingId);assert.equal(draftOf(f).models.videoDecoder,lightDecoderFile);
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-cv-field=decodingProfileId]')&&!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(draftOf(f).models.videoDecoder,lightDecoderFile);
  const handoff=structuredClone(draft);assert.equal(await f.client.openSettings({environmentId:'env',name:'Fast H3 result.mp4',settings:handoff}),true);
  const created=f.calls.findLast(call=>call.url.endsWith('/video/projects')&&call.body);
  assert.equal(created.body.draft.decodingProfileId,lightDecodingId);assert.equal(created.body.draft.models.videoDecoder,lightDecoderFile);
  assert.equal(draftOf(f).decodingProfileId,lightDecodingId);assert.equal(draftOf(f).seed,90210);assert.deepEqual(handoff,draft);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('missing or unknown saved H3 decoding choices are preserved until explicit standard selection',async t=>{
  for(const unknown of [false,true])await t.test(unknown?'unknown saved option':'missing exact saved decoder',async t=>{
    const item=decodingH3Recipe(),id=unknown?'future-decoder':lightDecodingId,savedDecoder='Missing\\lightvae-lite-h3-decoder-int8-convrot.safetensors';
    const draft=restoreVideoDraft({...item.defaults,recipeId:item.id,decodingProfileId:id,models:{...item.defaults.models,videoDecoder:savedDecoder},prompt:'Preserve this authored scene.'});
    const project=storedProject(draft),f=await fixture(t,{saved:projectStorage(project),initialProjects:[project],catalog:{recipes:[item]}});
    assert.equal(f.root.querySelector('[data-cv-field=decodingProfileId]').value,id);assert.equal(draftOf(f).models.videoDecoder,savedDecoder);
    assert.equal(f.root.querySelector('button[type=submit]').disabled,true);f.click('refresh');await until(()=>!f.root.querySelector('[data-cv-action=refresh]').disabled);
    assert.equal(draftOf(f).decodingProfileId,id);assert.equal(draftOf(f).models.videoDecoder,savedDecoder);
    f.input('decodingProfileId','standard');assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
    assert.equal(draftOf(f).models.videoDecoder,savedDecoder);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  });
});

test('changing H3 to another video model clears the fast decoder mode and never submits it to that model',async t=>{
  const item=decodingH3Recipe(),f=await fixture(t,{catalog:{recipes:[item,recipe]}});
  f.input('prompt','Keep this motion.');f.input('decodingProfileId',lightDecodingId);
  f.input('recipeId','ltx23');await until(()=>draftOf(f).recipeId==='ltx23'&&!f.root.querySelector('[data-cv-action=refresh]').disabled);
  assert.equal(draftOf(f).decodingProfileId,'standard');assert.equal(draftOf(f).models.videoDecoder,'');
  assert.equal(f.root.querySelector('[data-cv-field=decodingProfileId]'),null);
  f.root.querySelector('button[type=submit]').click();await until(()=>f.jobs().some(job=>job.status==='queued'));
  assert.equal(f.jobs()[0].settings.recipeId,'ltx23');assert.equal(f.jobs()[0].settings.models.videoDecoder,'');
  assert.equal(f.jobs()[0].settings.decodingProfileId,'standard');
});

test('H3 input mode revisits retain the active fast option and exact decoder instead of an earlier standard choice',async t=>{
  const item=decodingH3Recipe(),ref=decodingH3Recipe(),chosen='Custom\\lightvae-lite-h3-decoder-int8-convrot.safetensors';
  item.models.videoDecoders.push(chosen);ref.models.videoDecoders.push(chosen);
  Object.assign(ref,{id:'minimax-h3-ref2va',conditioning:'reference',modes:['reference'],supportsLastFrame:false,supportsReferenceImages:true,maxReferenceImages:9});
  Object.assign(ref.defaults,{recipeId:ref.id,mode:'reference',referenceSourceIds:[],refImageSize:'match'});
  const f=await fixture(t,{catalog:{recipes:[item,ref]}});f.input('prompt','Keep the same decoding choice across input modes.');
  f.input('mode','reference');await until(()=>draftOf(f).recipeId===ref.id&&!f.root.querySelector('.cv-fields').disabled);
  assert.equal(draftOf(f).decodingProfileId,'standard');
  f.input('mode','text');await until(()=>draftOf(f).recipeId===item.id&&!f.root.querySelector('.cv-fields').disabled);
  f.input('decodingProfileId',lightDecodingId);f.input('models.videoDecoder',chosen);
  f.input('mode','reference');await until(()=>draftOf(f).recipeId===ref.id&&!f.root.querySelector('.cv-fields').disabled);
  assert.equal(draftOf(f).decodingProfileId,lightDecodingId);assert.equal(draftOf(f).models.videoDecoder,chosen);
  assert.equal(f.root.querySelector('[data-cv-field=decodingProfileId]').value,lightDecodingId);
  f.input('mode','text');await until(()=>draftOf(f).recipeId===item.id&&!f.root.querySelector('.cv-fields').disabled);
  assert.equal(draftOf(f).decodingProfileId,lightDecodingId);assert.equal(draftOf(f).models.videoDecoder,chosen);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});
