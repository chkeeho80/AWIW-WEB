import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createMusicComposer, musicWritingBrief, restoreMusicDraft, safeMusicMediaUrl } from '../src/composer-music.js';
import { musicStyles, randomMusicMaterials, randomMusicStyle, musicThemeIdeas, musicThemeIdeaValues, buildMusicStyle } from '../src/music-writing-materials.js';
import { setLocale } from '../src/i18n.js';
import { musicSettingsFromGraph } from '../backend/gallery-audio.mjs';
import { musicGenerationSettings } from '../src/music-engine-drafts.js';

const json = (value, status = 200) => new Response(JSON.stringify(value), {status});
const catalog = {ready:true, models:['yue2.safetensors'], missingNodes:[], defaults:{checkpoint:'yue2.safetensors'}, formats:['flac','mp3'], limits:{maxDuration:{min:.04,max:900}, steps:{min:1,max:10000}, seed:{min:0,max:Number.MAX_SAFE_INTEGER}}};
const multiCatalog = { ...catalog, recipes:[{...catalog,id:'yue2',name:'YuE 2'},{id:'ace-step-1.5',name:'ACE-Step 1.5',ready:true,models:['ace-turbo.safetensors','ace-other.safetensors'],missingNodes:[],formats:['flac','wav','mp3'],supportsInstrumental:true,defaults:{checkpoint:'ace-turbo.safetensors',steps:8,bpm:120,keyscale:'C major',timesignature:'4',language:'en'},limits:{maxDuration:{min:1,max:600},steps:{min:1,max:10000},seed:{min:0,max:Number.MAX_SAFE_INTEGER},bpm:{min:10,max:300}},choices:{keyscale:['C major','D minor'],timesignature:['4','3'],language:['en','ko','unknown']}}]};
const durationLyrics = `[Verse]\n${Array(12).fill('오늘의 작은 기억을 품고 내일의 길로 걸어가').join('\n')}\n[Chorus]\n${Array(12).fill('빛나는 그 순간을 함께 기억하며 다시 노래해').join('\n')}`;
async function until(check) { for (let i=0;i<150;i++) { if (check()) return; await pause(10); } assert.fail('Music UI did not settle'); }
async function fixture(t, {saved, savedRegions, offline = false, fetchOverride, storageAvailable = true, pollMs = 100000, empty = false, workStore, openMusicVideo} = {}) {
  const dom = new JSDOM('<div id="root"></div>', {url:'http://localhost:4173',pretendToBeVisual:true}), original = {};
  for (const key of ['document','window','AbortController','DOMException','CustomEvent']) { original[key] = Object.getOwnPropertyDescriptor(globalThis,key); Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]}); }
  // Existing authoring tests start with a legacy work; empty fixtures exercise deliberate entry.
  const initial=saved || (!empty ? {draft:restoreMusicDraft(),durationAuto:true} : null);
  const store = new Map(initial ? [['awiw.composer.music.v1',JSON.stringify(initial)]] : []), calls = [], moves = [], workflows = [], toasts = [], notifications = [];
  if(savedRegions)store.set('awiw.composer.music.regions.v1',JSON.stringify(savedRegions));
  let jobs = [], environments = [{id:'env',name:'Test Comfy'}], currentCatalog = structuredClone(catalog);
  const fetcher = async (url, options = {}) => {
    calls.push({url,body:options.body ? JSON.parse(options.body) : undefined});
    if (fetchOverride) { const value = await fetchOverride(url,options); if (value) return value; }
    if (url === '/api/music/ai/status') return json({runtime:{ready:false},runs:[],activeRun:null});
    if (url.endsWith('/environments')) return json({items:environments});
    if (url.endsWith('/catalog')) return offline ? json({error:{message:'ComfyUI is not running.'}},409) : json(currentCatalog);
    if (url.endsWith('/jobs')) return json({items:jobs.map(({graph,...item})=>item)});
    if (url.includes('/jobs/')) return json(jobs.find(job=>url.endsWith('/'+job.promptId)));
    if (url.endsWith('/generate')) { const {settings} = JSON.parse(options.body), job = {promptId:'music1',name:'YuE 2',status:'queued',settings,graph:{nodes:[{id:1,type:'YuE2'}],links:[]},files:[],createdAt:new Date().toISOString()}; jobs = [job,...jobs]; return json({job,prompt_id:job.promptId},202); }
    if (url.endsWith('/cancel')) { jobs.find(job=>job.promptId===JSON.parse(options.body).promptId).status='canceled'; return json({requested:true}); }
    if (url.endsWith('/runtime/start')) return json({runtime:{state:'starting'}},202);
    if (url.endsWith('/memory/release')) return json({requested:true});
    throw new Error('Unexpected Music request '+url);
  };
  const client = createMusicComposer({fetcher, storage:storageAvailable ? {getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)} : null, workStore, openMusicVideo, navigate:(...args)=>moves.push(args), openWorkflow:value=>workflows.push(value),toast:(value,options)=>{toasts.push(value);notifications.push({message:value,...options});},pollMs});
  const root = dom.window.document.querySelector('#root'); client.mount(root);
  t.after(()=>{client.unmount();dom.window.close();for(const key of Object.keys(original))if(original[key])Object.defineProperty(globalThis,key,original[key]);else delete globalThis[key];setLocale('en');});
  const input = (key,value,material=false) => { const field=root.querySelector(`[data-cm-${material?'material':'field'}="${key}"]`);assert.ok(field,key);if(field.type==='checkbox')field.checked=value;else field.value=value;field.dispatchEvent(new dom.window.Event(field.tagName==='SELECT'||field.type==='checkbox'?'change':'input',{bubbles:true})); };
  const click = (action,value) => { const control=[...root.querySelectorAll(`[data-cm-action="${action}"]${action==='toggle-region'?'.composer-region-collapse':''}`)].find(item=>value===undefined||item.dataset.value===String(value));assert.ok(control,action);control.click(); };
  const sound = (key,value) => { const field=root.querySelector(`[data-cm-sound="${key}"]`);assert.ok(field,key);field.value=value;field.dispatchEvent(new dom.window.Event('change',{bubbles:true})); };
  const engine = value => { const field=root.querySelector('[data-cm-recipe]');field.value=value;field.dispatchEvent(new dom.window.Event('change',{bubbles:true})); };
  await until(()=>!root.querySelector('[data-composer-workbar] [data-work-action=new]').disabled);
  if(!empty && root.querySelector('.cm-scroll').hidden)root.querySelector('[data-composer-start=music] [data-work-action=new]').click();
  if(!empty)await until(()=>!root.querySelector('[data-cm-action=refresh]').disabled && root.querySelector('.cm-scroll').hidden===false);
  return {client,dom,root,store,fetcher,calls,moves,workflows,toasts,notifications,input,click,sound,engine,setJobs:value=>{jobs=value;},setEnvironments:value=>{environments=value;},setCatalog:value=>{currentCatalog=value;},get jobs(){return jobs;}};
}

const musicWorks=f=>JSON.parse(f.store.get('awiw.composer.works.music.v1')).state;
const repaintCatalog=()=>{const value=structuredClone(multiCatalog);value.recipes[1].repaint={supported:true,ready:true,extend:true};return value;};
const repaintSource={id:'source1',assetId:'image_original',revision:'revision-original',name:'Original song.flac',duration:40,url:'/api/comfy/environments/env/music/sources/source1/file'};

test('Music Repaint chooses an existing audio asset, sends a pinned interval, and restores it without generating again',async t=>{
  const f=await fixture(t,{saved:{draft:{recipeId:'ace-step-1.5',checkpoint:'ace-turbo.safetensors',style:'Keep the original melody and solo vocal, 96 BPM',lyrics:'[Chorus]\n다시 아침으로 가',maxDuration:40},durationAuto:false},fetchOverride:async(url,options)=>{
    if(url.startsWith('/api/gallery/images?'))return json({items:[{id:'image_original',mediaType:'audio',availability:'available',name:'Original song.flac'},{id:'missing',mediaType:'audio',availability:'missing'}]});
    if(url.endsWith('/music/sources')){assert.equal(JSON.parse(options.body).assetId,'image_original');return json(repaintSource);}
  }});
  await enableEngines(f,repaintCatalog());supportWorkDialogs(f);f.input('taskType','repaint');
  assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);
  assert.equal(f.root.querySelector('[data-cm-duration-auto]').disabled,true);
  f.click('pick-source');await until(()=>f.root.querySelector('[data-cm-action=use-source]'));assert.equal(f.root.querySelectorAll('[data-cm-action=use-source]').length,1);f.click('use-source','image_original');
  await until(()=>f.root.querySelector('[data-cm-repaint-source] audio')&&!f.root.querySelector('[data-cm-generate]').disabled);
  assert.equal(f.root.querySelector('[data-cm-field=repaintingStart]').valueAsNumber,32);assert.equal(f.root.querySelector('[data-cm-field=repaintingEnd]').valueAsNumber,40);
  assert.equal(f.root.querySelector('[data-cm-field=maxDuration]').valueAsNumber,40);
  f.input('maxDuration',48);f.input('repaintingEnd',48);f.input('lyrics','[Chorus]\n다시 아침으로 가\n[Outro]');
  for(const start of [48,47,0]){f.input('repaintingStart',start);assert.equal(f.root.querySelector('[data-cm-generate]').disabled,start!==0);}
  f.input('maxDuration',140);f.input('repaintingEnd',140);assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);f.input('maxDuration',48);f.input('repaintingEnd',48);f.input('repaintingStart',32);assert.equal(f.root.querySelector('[data-cm-generate]').disabled,false);
  const sourcePlayer=f.root.querySelector('[data-cm-repaint-source] audio');f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cm-repaint-source] audio'),sourcePlayer,'a source refresh retains the player when its identity is unchanged');
  f.root.querySelector('[data-cm-generate]').click();await until(()=>f.jobs.length===1);
  const request=f.calls.find(call=>call.url.endsWith('/generate'));assert.equal(request.body.settings.taskType,'repaint');assert.equal(request.body.settings.sourceAssetId,'image_original');assert.equal(request.body.settings.sourceRevision,'revision-original');assert.equal(request.body.settings.repaintingStart,32);assert.equal(request.body.settings.repaintingEnd,48);assert.equal(request.body.settings.maxDuration,48);
  f.jobs[0].status='complete';f.click('refresh');await until(()=>!f.root.querySelector('[data-work-action=close]').disabled);
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled&&f.root.querySelector('[data-cm-repaint-source] audio'));
  assert.equal(f.root.querySelector('[data-cm-field=taskType]').value,'repaint');assert.equal(f.root.querySelector('[data-cm-field=repaintingEnd]').valueAsNumber,48);assert.equal(f.root.querySelector('[data-cm-field=maxDuration]').valueAsNumber,48);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
  assert.equal(musicWorks(f).items.find(item=>item.id===musicWorks(f).activeId).snapshot.draft.sourceRevision,'revision-original');
});

test('Music Repaint never reports ready for missing source files, changed revisions, or absent edit capability',async t=>{
  let failed=true,revision='revision-original';
  const f=await fixture(t,{saved:{draft:{recipeId:'ace-step-1.5',checkpoint:'ace-turbo.safetensors',style:'Keep this melody',lyrics:'[Outro]',taskType:'repaint',sourceAssetId:'image_original',sourceRevision:'revision-original',repaintingStart:32,repaintingEnd:40,maxDuration:40},durationAuto:false},fetchOverride:async url=>url.endsWith('/music/sources')?(failed?json({error:{message:'Original file is missing'}},404):json({...repaintSource,revision})):undefined});
  await enableEngines(f,repaintCatalog());assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);assert.match(f.root.querySelector('[data-cm-source-error]').textContent,/missing/);
  failed=false;revision='changed';f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled&&/changed/.test(f.root.querySelector('[data-cm-source-error]').textContent));assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).draft.sourceRevision,'revision-original');
  revision='revision-original';f.click('refresh');await until(()=>f.root.querySelector('[data-cm-generate]').disabled===false);
  const unavailable=repaintCatalog();unavailable.recipes[1].repaint.ready=false;unavailable.recipes[1].repaint.reason='Repaint components missing';await enableEngines(f,unavailable);assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);assert.match(f.root.querySelector('[data-cm-repaint-error]').textContent,/components missing/);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Music Repaint asset settings reopen their pinned source and range while new generation sends no editing fields',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/music/sources')?json(repaintSource):undefined});await enableEngines(f,repaintCatalog());
  const settings={recipeId:'ace-step-1.5',checkpoint:'ace-turbo.safetensors',style:'Keep melody, 96 BPM',lyrics:'[Outro]',taskType:'repaint',sourceAssetId:'image_original',sourceRevision:'revision-original',repaintingStart:34,repaintingEnd:46,maxDuration:46};
  assert.equal(f.client.openAsset({settings,environmentId:'env'}),true);await until(()=>f.root.querySelector('[data-cm-repaint-source] audio')&&!f.root.querySelector('[data-cm-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-cm-field=repaintingStart]').valueAsNumber,34);assert.equal(f.root.querySelector('[data-cm-field=repaintingEnd]').valueAsNumber,46);assert.equal(f.root.querySelector('[data-cm-field=maxDuration]').valueAsNumber,46);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.input('taskType','text2music');const draft=JSON.parse(f.store.get('awiw.composer.music.v1')).draft,request=musicGenerationSettings(draft);for(const key of ['taskType','sourceAssetId','sourceRevision','repaintingStart','repaintingEnd'])assert.equal(Object.hasOwn(request,key),false);assert.equal(f.root.querySelector('[data-cm-field=repaintingStart]').disabled,true);
});

test('Music Repaint keeps an exact measured fractional duration instead of rounding an uneditable source length',async t=>{
  const source={...repaintSource,duration:40.032};
  const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/music/sources')?json(source):undefined}),catalog=repaintCatalog();catalog.recipes[1].repaint.extend=false;await enableEngines(f,catalog);
  f.client.openAsset({settings:{recipeId:'ace-step-1.5',checkpoint:'ace-turbo.safetensors',style:'Keep this melody',lyrics:'[Outro]',taskType:'repaint',sourceAssetId:source.assetId,sourceRevision:source.revision,repaintingStart:32,repaintingEnd:source.duration,maxDuration:source.duration},environmentId:'env'});
  await until(()=>f.root.querySelector('[data-cm-repaint-source] audio')&&!f.root.querySelector('[data-cm-generate]').disabled);
  const duration=f.root.querySelector('[data-cm-field=maxDuration]'),end=f.root.querySelector('[data-cm-field=repaintingEnd]');assert.equal(duration.valueAsNumber,40.032);assert.equal(end.valueAsNumber,40.032);assert.equal(duration.step,'any');assert.equal(duration.readOnly,true);assert.equal(end.validity.stepMismatch,false);assert.equal(f.root.querySelector('form').checkValidity(),true);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});
const executionBinding=(environmentId,identity)=>({adapterId:'comfy',registryId:'registry',environmentId,identity});

test('Music reuses a draft with the current installation and keeps earlier results on their original environment',async t=>{
  const oldBinding=executionBinding('old','old-install'),newBinding=executionBinding('new','new-install');let oldJobs=[],newJobs=[];
  const f=await fixture(t,{saved:{environmentId:'old',executionBinding:oldBinding,draft:{checkpoint:'yue2.safetensors',style:'Keep the arrangement',lyrics:'[Verse]\nKeep my words'}},fetchOverride:async(url,options)=>{
    if(url.endsWith('/music/jobs'))return json({items:url.includes('/old/')?oldJobs:newJobs});
    if(url.endsWith('/music/generate')){const environmentId=url.includes('/old/')?'old':'new',job={promptId:environmentId+'-song',name:'Saved song',status:'complete',settings:JSON.parse(options.body).settings,files:[{filename:'song.flac',url:`/api/comfy/environments/${environmentId}/output?promptId=${environmentId}-song&index=0`}],graph:{nodes:[],links:[]}};(environmentId==='old'?oldJobs:newJobs).push(job);return json({job},202);}
    if(url.includes('/music/jobs/'))return json([...oldJobs,...newJobs].find(job=>url.endsWith('/'+job.promptId)));
  }});
  f.setEnvironments([{id:'old',defaultForNewWork:true,executionBinding:oldBinding}]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);
  f.root.querySelector('[data-cm-generate]').click();await until(()=>f.root.querySelector('audio')&&musicWorks(f).items[0].snapshot.jobIds.includes('old-song'));
  f.setEnvironments([{id:'old',defaultForNewWork:true,currentForNewWork:false,runtimeState:'offline',executionBinding:oldBinding},{id:'new',defaultForNewWork:false,currentForNewWork:true,runtimeState:'ready',executionBinding:newBinding}]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled&&JSON.parse(f.store.get('awiw.composer.music.v1')).environmentId==='new');
  assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nKeep my words');assert.equal(f.root.querySelector('audio').getAttribute('src'),oldJobs[0].files[0].url);
  f.click('workflow');assert.equal(f.workflows.at(-1).environmentId,'old');
  f.root.querySelector('[data-cm-generate]').click();await until(()=>newJobs.length===1);const request=f.calls.find(call=>call.url==='/api/comfy/environments/new/music/generate');assert.deepEqual(request.body.executionBinding,newBinding);
  await until(()=>musicWorks(f).items[0].snapshot.jobIds.includes('new-song'));assert.deepEqual(musicWorks(f).items[0].snapshot.jobEnvironments,{'old-song':'old','new-song':'new'});
});

test('Music notices a runtime becoming ready without requiring a manual refresh',async t=>{
  let online=false;const f=await fixture(t,{pollMs:25,fetchOverride:async url=>url.endsWith('/catalog')?(online?json(catalog):json({error:{message:'Runtime offline'}},409)):undefined});
  assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);online=true;f.input('style','Soft piano');f.input('lyrics','[Verse]\nKeep this song');await until(()=>f.root.querySelector('[data-cm-generate]').disabled===false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Music retains active job ownership when its environment history is temporarily unavailable',async t=>{
  let failure=0;const f=await fixture(t,{saved:{draft:{checkpoint:'yue2.safetensors',style:'Keep the song',lyrics:'[Verse]\nKeep my words'}},fetchOverride:async url=>url==='/api/comfy/environments/env/music/jobs'&&failure?(failure===1?json({error:{message:'History unavailable'}},503):json({items:[],error:'Connection unavailable'})):undefined});
  f.root.querySelector('[data-cm-generate]').click();await until(()=>f.jobs.length===1&&f.root.querySelector('[data-work-action=close]').disabled);
  f.setEnvironments([{id:'env',defaultForNewWork:false},{id:'new',defaultForNewWork:true}]);
  for(failure=1;failure<=2;failure++){f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).environmentId,'env');assert.equal(f.root.querySelector('[data-work-action=close]').disabled,true);assert.ok(f.root.querySelector('[data-cm-action=select][data-value=music1]'));}
  failure=0;f.jobs[0].status='complete';f.click('refresh');await until(()=>!f.root.querySelector('[data-work-action=close]').disabled);f.click('refresh');await until(()=>JSON.parse(f.store.get('awiw.composer.music.v1')).environmentId==='new');
});
async function musicWorkAction(f,action,id){const control=[...f.root.querySelectorAll(`[data-work-action="${action}"]`)].find(node=>id===undefined||node.dataset.workId===id);assert.ok(control,action);assert.equal(control.disabled,false,action);control.click();await pause(0);await until(()=>!f.root.querySelector('[data-work-action=new]').disabled);}
function supportWorkDialogs(f){const prototype=f.dom.window.HTMLDialogElement.prototype;prototype.showModal=function(){this.setAttribute('open','');};prototype.close=function(){this.removeAttribute('open');};}

test('Music starts empty, stays empty after closing and remounting, and deliberately reopens the preserved work',async t=>{
  const f=await fixture(t,{empty:true});supportWorkDialogs(f);
  assert.equal(f.root.querySelector('[data-cm-start]').hidden,false);assert.equal(f.root.querySelector('[data-composer-start=music] strong').textContent,'Create a song');
  assert.equal(f.root.querySelector('.cm-scroll').hidden,true);assert.equal(f.root.querySelector('[data-composer-execution]').hidden,true);assert.deepEqual(musicWorks(f).openIds,[]);
  assert.equal(f.root.querySelector('[data-cm-start] [data-work-action=save]'),null);
  assert.equal(f.store.has('awiw.composer.music.v1'),false);assert.equal(f.calls.length,0);
  f.root.querySelector('[data-composer-start=music] [data-work-action=new]').click();await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled && f.root.querySelector('[data-cm-start]').hidden===true);
  const first=musicWorks(f).activeId;f.input('style','Quiet piano');f.input('lyrics','[Verse]\nKeep this closed song');f.input('theme','A stored station',true);
  const draft=f.store.get('awiw.composer.music.v1'),snapshot=structuredClone(musicWorks(f).items[0].snapshot);
  await musicWorkAction(f,'close',first);assert.equal(f.root.querySelector('[data-cm-start]').hidden,false);assert.equal(f.root.querySelector('.cm-scroll').hidden,true);assert.equal(f.root.querySelector('[data-composer-execution]').hidden,true);
  f.input('lyrics','Hidden input must be ignored');f.root.querySelector('#cm-form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));await pause(0);
  assert.equal(f.store.get('awiw.composer.music.v1'),draft);assert.deepEqual(musicWorks(f).items[0].snapshot,snapshot);
  f.client.unmount();const reopened=createMusicComposer({fetcher:f.fetcher,storage:{getItem:key=>f.store.get(key),setItem:(key,value)=>f.store.set(key,value)},pollMs:100000});t.after(()=>reopened.unmount());reopened.mount(f.root);await until(()=>!f.root.querySelector('[data-composer-workbar] [data-work-action=new]').disabled);
  assert.deepEqual(musicWorks(f).openIds,[]);assert.equal(musicWorks(f).activeId,'');assert.equal(f.root.querySelector('[data-cm-start]').hidden,false);assert.equal(f.store.get('awiw.composer.music.v1'),draft);
  f.root.querySelector('[data-composer-start=music] [data-work-action=open]').click();await musicWorkAction(f,'choose',first);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,snapshot.draft.lyrics);assert.equal(f.root.querySelector('.cm-scroll').hidden,false);assert.equal(f.root.querySelector('[data-composer-execution]').hidden,false);
  await musicWorkAction(f,'close',first);await musicWorkAction(f,'new');assert.equal(musicWorks(f).items.length,2);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'');assert.deepEqual(musicWorks(f).items.find(item=>item.id===first).snapshot,snapshot);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Music empty asset handoff creates exactly one work and active generation refuses a second handoff',async t=>{
  const f=await fixture(t,{empty:true}),settings={checkpoint:'yue2.safetensors',style:'A saved piano song',lyrics:'[Verse]\nThe original words',maxDuration:77,seed:15,format:'mp3'},input=structuredClone(settings);
  f.client.unmount();assert.equal(f.client.openAsset({settings,environmentId:'env'}),true);assert.deepEqual(musicWorks(f).openIds,[]);assert.deepEqual(f.moves.at(-1),['composer','music']);f.client.mount(f.root);await until(()=>musicWorks(f).openIds.length===1 && !f.root.querySelector('[data-cm-action=refresh]').disabled);
  assert.equal(musicWorks(f).items.length,1);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,settings.lyrics);assert.equal(f.root.querySelector('[data-cm-duration-auto]').checked,false);assert.deepEqual(settings,input);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.root.querySelector('[data-cm-generate]').click();await until(()=>f.jobs.length===1 && f.root.querySelector('[data-composer-workbar] [data-work-action=close]')?.disabled===true);
  const before=f.store.get('awiw.composer.music.v1');assert.equal(f.client.openAsset({settings:{...settings,lyrics:'Replacement'}}),false);assert.equal(f.store.get('awiw.composer.music.v1'),before);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,settings.lyrics);assert.equal(musicWorks(f).items.length,1);
});

test('Music closing the last work ignores delayed authoring status and detached candidate actions',async t=>{
  let delay=false,release;
  const f=await fixture(t,{fetchOverride:async url=>{if(url==='/api/music/ai/status' && delay)return new Promise(resolve=>{release=resolve;});}});supportWorkDialogs(f);f.input('style','Preserve the song');f.input('lyrics','[Verse]\nMy exact lyric');
  delay=true;f.root.querySelector('[data-cm-ai-action=refresh]').click();await until(()=>release);
  const first=musicWorks(f).activeId;await musicWorkAction(f,'close',first);const before=f.store.get('awiw.composer.music.v1'),snapshot=structuredClone(musicWorks(f).items[0].snapshot);
  release(json({runtime:{ready:true},runs:[{id:'stale',status:'complete',input:{style:'Replacement',lyrics:'Replacement'},candidates:[{id:'stale1',status:'ready',style:'Replacement',lyrics:'Replacement'}]}],activeRun:null}));await pause(30);
  const control=f.root.ownerDocument.createElement('button');control.dataset.cmAiAction='apply';control.dataset.value='stale1';f.root.querySelector('[data-cm-ai]').append(control);control.click();
  assert.equal(f.store.get('awiw.composer.music.v1'),before);assert.deepEqual(musicWorks(f).items[0].snapshot,snapshot);assert.equal(f.root.querySelector('[data-cm-start]').hidden,false);assert.deepEqual(musicWorks(f).openIds,[]);
});

test('Music retains an empty asset handoff while closed-work save conflict recovery is pending',async t=>{
  let remote={revision:0,state:{items:[],openIds:[],activeId:''}},conflict=false,recovering=false,release;
  const workStore={load:async()=>recovering?new Promise(resolve=>{release=resolve;}):structuredClone(remote),save:async(kind,value)=>{if(conflict){conflict=false;recovering=true;remote.revision++;throw Object.assign(new Error('Changed elsewhere'),{status:409});}remote={revision:value.revision+1,state:structuredClone(value.state)};return structuredClone(remote);}};
  const f=await fixture(t,{empty:true,workStore});await musicWorkAction(f,'new');f.input('style','A closed original');f.input('lyrics','[Verse]\nKeep the original');
  f.root.querySelector('[data-work-action=save]').click();await until(()=>remote.state.items.find(item=>item.id===musicWorks(f).activeId)?.saveKind==='manual' && f.root.querySelector('[data-work-action=save]').dataset.phase==='saved');const first=musicWorks(f).activeId,snapshot=structuredClone(musicWorks(f).items[0].snapshot);
  conflict=true;f.root.querySelector(`[data-work-action=close][data-work-id="${first}"]`).click();await until(()=>release);
  assert.equal(f.client.openAsset({settings:{checkpoint:'yue2.safetensors',style:'Incoming song',lyrics:'[Verse]\nKeep the incoming words',maxDuration:55}}),true);assert.equal(musicWorks(f).activeId,'');assert.equal(musicWorks(f).items.length,1);
  recovering=false;release(structuredClone(remote));await until(()=>musicWorks(f).items.length===2 && f.root.querySelector('[data-cm-field=lyrics]').value==='[Verse]\nKeep the incoming words' && !f.root.querySelector('[data-composer-workbar] [data-work-action=new]').disabled);
  assert.deepEqual(musicWorks(f).items.find(item=>item.id===first).snapshot,snapshot);assert.equal(musicWorks(f).openIds.length,1);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Music empty start exposes failed save recovery while retaining the closed draft',async t=>{
  let failing=true,remote={revision:0,state:{items:[],openIds:[],activeId:''}};
  const workStore={load:async()=>structuredClone(remote),save:async(kind,value)=>{if(failing)throw new Error('Saved work is unavailable');remote={revision:value.revision+1,state:structuredClone(value.state)};return structuredClone(remote);}};
  const f=await fixture(t,{saved:{draft:{style:'Preserved sound',lyrics:'[Verse]\nPreserved words'}},workStore});supportWorkDialogs(f);const first=musicWorks(f).activeId;await musicWorkAction(f,'close',first);const before=f.store.get('awiw.composer.music.v1');
  const status=f.root.querySelector('[data-cm-start] [data-work-save-status]');assert.equal(status.hidden,false);assert.equal(f.root.querySelector('[data-cm-start] [data-work-action=save]'),null);status.click();const dialog=f.root.querySelector('[data-work-recovery]');assert.equal(dialog.open,true);assert.match(dialog.textContent,/Saved work is unavailable/);
  failing=false;dialog.querySelector('[data-work-action=retry]').click();await until(()=>f.root.querySelector('[data-cm-start] [data-work-save-status]').hidden);assert.deepEqual(remote.state.openIds,[]);assert.equal(remote.state.items[0].snapshot.draft.lyrics,'[Verse]\nPreserved words');assert.equal(f.store.get('awiw.composer.music.v1'),before);
});

test('Music named works migrate the legacy draft, isolate complete authoring settings, and recover closed work after a fresh controller',async t=>{
  const f=await fixture(t,{saved:{draft:{checkpoint:'yue2.safetensors',style:'Soft piano',lyrics:'[Verse]\nThe original song',steps:24,maxDuration:170,format:'mp3'},materials:{theme:'Keep the station',language:'ko',locks:{theme:true}},durationAuto:false}});supportWorkDialogs(f);await enableEngines(f);
  f.engine('ace-step-1.5');f.input('steps',12);f.input('bpm',87);f.input('maxDuration',46);f.sound('vocalist','female');
  const original=JSON.parse(f.store.get('awiw.composer.music.v1')),first=musicWorks(f).activeId;
  assert.ok(f.root.querySelector('[data-work-action=save]').closest('[data-composer-execution]'));
  await musicWorkAction(f,'rename');const name=f.root.querySelector('[data-work-name]');name.value='Night train song';name.closest('form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));await until(()=>musicWorks(f).items[0].title==='Night train song');
  await musicWorkAction(f,'new');const second=musicWorks(f).activeId;
  assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'');assert.equal(f.root.querySelector('[data-cm-material=theme]').value,'');assert.equal(f.root.querySelector('[data-cm-field=style]').value,'');assert.equal(f.root.querySelector('[data-cm-recipe]').value,'ace-step-1.5');assert.equal(f.root.querySelector('[data-cm-field=steps]').valueAsNumber,12);
  f.input('lyrics','[Verse]\nA separate song');f.input('style','Brass pop');f.input('theme','Another scene',true);
  await musicWorkAction(f,'activate',first);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.music.v1')).draft,original.draft);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.music.v1')).engineDrafts,original.engineDrafts);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.music.v1')).materials,original.materials);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.music.v1')).sound,original.sound);
  await musicWorkAction(f,'duplicate');const duplicate=musicWorks(f).activeId;assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,original.draft.lyrics);f.input('lyrics','Duplicate lyrics');
  await musicWorkAction(f,'close',first);assert.ok(!musicWorks(f).openIds.includes(first));assert.ok(musicWorks(f).items.some(item=>item.id===first));
  f.client.unmount();const reopened=createMusicComposer({fetcher:f.fetcher,storage:{getItem:key=>f.store.get(key),setItem:(key,value)=>f.store.set(key,value)},pollMs:100000});t.after(()=>reopened.unmount());reopened.mount(f.root);await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(musicWorks(f).activeId,duplicate);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'Duplicate lyrics');await musicWorkAction(f,'open');assert.ok(f.root.querySelector(`[data-work-action=choose][data-work-id="${first}"]`));await musicWorkAction(f,'choose',first);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,original.draft.lyrics);assert.equal(f.root.querySelector('[aria-selected=true]').textContent,'Night train song');
  await musicWorkAction(f,'activate',second);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nA separate song');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Music work changes wait for generation and completed outputs belong only to their originating work',async t=>{
  const f=await fixture(t,{saved:{draft:{checkpoint:'yue2.safetensors',style:'Soft piano',lyrics:'[Verse]\nThe first song'}}}),first=musicWorks(f).activeId;
  await musicWorkAction(f,'duplicate');const second=musicWorks(f).activeId;f.root.querySelector('[data-cm-generate]').click();await until(()=>f.jobs.length===1);
  assert.equal(f.root.querySelector('[data-work-action=new]').disabled,true);assert.equal(f.root.querySelector(`[data-work-action=activate][data-work-id="${first}"]`).disabled,true);
  const finished={...f.jobs[0],status:'complete',files:[{filename:'song.flac',mimeType:'audio/flac',url:'/api/comfy/environments/env/output?promptId=music1&index=0'}]};f.setJobs([finished]);f.click('refresh');await until(()=>!f.root.querySelector('[data-work-action=new]').disabled&&f.root.querySelector('audio'));
  const resultActions=f.root.querySelector('[data-cm-result-actions]');assert.ok(resultActions.querySelector('a[href*="promptId=music1"]'));for(const action of ['show-asset','reuse','workflow'])assert.ok(resultActions.querySelector(`[data-cm-action=${action}]`));
  await musicWorkAction(f,'activate',first);assert.equal(f.root.querySelector('[data-cm-preview] audio'),null);assert.equal(f.root.querySelector('[data-cm-action=select]'),null);
  assert.equal(resultActions.childElementCount,0,'an empty work cannot retain another work’s download, asset, reuse or graph controls');
  await musicWorkAction(f,'activate',second);assert.ok(f.root.querySelector('[data-cm-preview] audio'));const snapshot=musicWorks(f).items.find(item=>item.id===second).snapshot;assert.deepEqual(snapshot.jobIds,['music1']);assert.equal(snapshot.selectedJobId,'music1');assert.equal(Object.hasOwn(snapshot,'selected'),false);assert.equal(JSON.stringify(snapshot).includes('song.flac'),false);
  assert.ok(resultActions.querySelector('a[href*="promptId=music1"]'),'returning to the owned recording restores its controls');
  await musicWorkAction(f,'duplicate');assert.equal(f.root.querySelector('[data-cm-preview] audio'),null);assert.deepEqual(musicWorks(f).items.find(item=>item.id===musicWorks(f).activeId).snapshot.jobIds,[]);
  assert.equal(resultActions.childElementCount,0,'a duplicate with no result starts without stale actions');
});

async function enableEngines(f, value = multiCatalog) { f.setCatalog(structuredClone(value));f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled); }

test('Music region resizing and folding preserve lyrics, playback and draft records while mobile keeps fields available',async t=>{
  const f=await fixture(t,{saved:{draft:{checkpoint:'yue2.safetensors',style:'Gentle piano',lyrics:'[Verse]\nExact written lyrics'}},savedRegions:{ideaCollapsed:true,listenCollapsed:true}}),columns=f.root.querySelector('.cm-columns');
  assert.equal(columns.dataset.cmIdeaCollapsed,'true');assert.equal(columns.dataset.cmListenCollapsed,'true');
  const rails=[...columns.querySelectorAll('.composer-region-rail')];assert.deepEqual(rails.map(rail=>rail.querySelector('span').textContent),['Setup','Listen']);assert.deepEqual(rails.map(rail=>rail.querySelector('img').getAttribute('src')),['/public/icons/chevron-right.svg','/public/icons/chevron-left.svg']);assert.equal(f.root.querySelector('.cm-step'),null,'headings have no numbered step badges');
  for(const region of ['idea','listen']){const rail=columns.querySelector(`.composer-region-rail[data-cm-region-toggle="${region}"]`);rail.focus();rail.click();assert.equal(f.root.ownerDocument.activeElement,columns.querySelector(`.composer-region-collapse[data-cm-region-toggle="${region}"]`),'opening a named rail keeps focus on a visible control');}
  const finished={promptId:'regions',status:'complete',name:'Keep playback',settings:{checkpoint:'yue2.safetensors',style:'Gentle piano',lyrics:'[Verse]\nExact written lyrics'},files:[{filename:'regions.flac',url:'/api/comfy/environments/env/output?promptId=regions&index=0'}]};
  f.setJobs([finished]);f.click('refresh');await until(()=>f.root.querySelector('audio'));
  const lyrics=f.root.querySelector('[data-cm-field=lyrics]'),style=f.root.querySelector('[data-cm-field=style]'),player=f.root.querySelector('audio'),before=f.store.get('awiw.composer.music.v1'),idea=f.root.querySelector('.cm-author'),listen=f.root.querySelector('.cm-side');
  player.currentTime=12;lyrics.focus();lyrics.setSelectionRange(3,9);lyrics.scrollTop=28;
  columns.getBoundingClientRect=()=>({width:1600});
  idea.getBoundingClientRect=()=>({width:columns.dataset.cmIdeaCollapsed==='true'&&f.dom.window.innerWidth>=1000?20:parseFloat(columns.style.getPropertyValue('--cm-idea-width'))||420});
  listen.getBoundingClientRect=()=>({width:columns.dataset.cmListenCollapsed==='true'&&f.dom.window.innerWidth>=1000?20:parseFloat(columns.style.getPropertyValue('--cm-listen-width'))||330});
  const resize=region=>columns.querySelector(`[data-cm-region-resize="${region}"]`),key=(region,key)=>resize(region).dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key,bubbles:true}));
  f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));key('listen','ArrowLeft');assert.equal(columns.style.getPropertyValue('--cm-listen-width'),'346px','right divider uses the opposite drag direction');key('idea','End');assert.equal(columns.style.getPropertyValue('--cm-idea-width'),'930px','outer panels leave 300px plus both 12px dividers for lyrics');
  columns.style.setProperty('--composer-divider-width','18px');f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));key('idea','End');assert.equal(columns.style.getPropertyValue('--cm-idea-width'),'918px','resize limits follow the runtime CSS divider width');
  for(const region of ['idea','listen']){f.click('toggle-region',region);assert.equal(resize(region).getAttribute('aria-disabled'),'true');for(const control of columns.querySelectorAll(`[data-cm-region-toggle="${region}"]`)){assert.equal(control.getAttribute('aria-expanded'),'false');assert.equal(control.dataset.composerTooltip,control.getAttribute('aria-label'));assert.equal(control.querySelector('img').getAttribute('src'),`/public/icons/chevron-${region==='idea'?'right':'left'}.svg`);}}
  assert.equal(f.root.querySelector('[data-cm-field=lyrics]'),lyrics);assert.equal(f.root.querySelector('[data-cm-field=style]'),style);assert.equal(f.root.querySelector('audio'),player);assert.equal(player.currentTime,12);assert.equal(lyrics.selectionStart,3);assert.equal(lyrics.selectionEnd,9);assert.equal(lyrics.scrollTop,28);assert.equal(f.root.ownerDocument.activeElement,lyrics);assert.equal(f.store.get('awiw.composer.music.v1'),before);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.music.regions.v1')),{ideaCollapsed:true,listenCollapsed:true});
  Object.defineProperty(f.dom.window,'innerWidth',{configurable:true,value:900});f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));for(const panel of [idea,listen]){assert.equal(panel.hasAttribute('hidden'),false);assert.equal(panel.hasAttribute('inert'),false);assert.equal(panel.hasAttribute('aria-hidden'),false);}
  Object.defineProperty(f.dom.window,'innerWidth',{configurable:true,value:1600});for(const region of ['idea','listen'])f.click('toggle-region',region);
  f.input('style','');f.click('toggle-region','idea');f.click('show-required');assert.equal(columns.dataset.cmIdeaCollapsed,'false','a required field action reopens setup');assert.equal(f.root.ownerDocument.activeElement,style);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('music engine switches keep shared writing and separate model, sampling and manual length drafts across remount',async t=>{
  const f=await fixture(t,{saved:{draft:{checkpoint:'yue2.safetensors',style:'Gentle piano, 90 BPM',lyrics:'[Verse]\nKeep this hand-written verse',steps:24,maxDuration:175,planning:'melody',format:'mp3'},materials:{language:'ko'}}});
  await enableEngines(f);
  const lyrics=f.root.querySelector('[data-cm-field=lyrics]'),style=f.root.querySelector('[data-cm-field=style]');
  f.engine('ace-step-1.5');
  assert.equal(f.root.querySelector('[data-cm-field=lyrics]'),lyrics);assert.equal(f.root.querySelector('[data-cm-field=style]'),style);
  assert.equal(lyrics.value,'[Verse]\nKeep this hand-written verse');assert.equal(style.value,'Gentle piano, 90 BPM');
  assert.equal(f.root.querySelector('[data-cm-field=steps]').valueAsNumber,8);assert.equal(f.root.querySelector('[data-cm-field=checkpoint]').value,'ace-turbo.safetensors');
  assert.equal(f.root.querySelector('[data-cm-field=bpm]').valueAsNumber,90);assert.equal(f.root.querySelector('[data-cm-field=language]').value,'ko');
  assert.equal(f.root.querySelector('[data-cm-field=planning]').disabled,true);assert.match(f.root.querySelector('[data-cm-field=maxDuration]').previousElementSibling.textContent,/Target duration/);
  f.input('checkpoint','ace-other.safetensors');f.input('steps',12);f.input('maxDuration',45);f.input('bpm',74);f.engine('yue2');
  assert.equal(f.root.querySelector('[data-cm-field=checkpoint]').value,'yue2.safetensors');assert.equal(f.root.querySelector('[data-cm-field=steps]').valueAsNumber,24);assert.equal(f.root.querySelector('[data-cm-field=maxDuration]').valueAsNumber,175);assert.equal(f.root.querySelector('[data-cm-field=planning]').value,'melody');
  assert.equal(f.root.querySelector('[data-cm-field=bpm]').disabled,true);assert.equal(f.root.querySelector('[data-cm-field=planning]').disabled,false);
  f.engine('ace-step-1.5');assert.equal(f.root.querySelector('[data-cm-field=bpm]').valueAsNumber,74);assert.equal(f.root.querySelector('[data-cm-field=maxDuration]').valueAsNumber,45);
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-cm-recipe]').value,'ace-step-1.5');assert.equal(f.root.querySelector('[data-cm-field=checkpoint]').value,'ace-other.safetensors');assert.equal(f.root.querySelector('[data-cm-field=steps]').valueAsNumber,12);assert.equal(f.root.querySelector('[data-cm-field=bpm]').valueAsNumber,74);
  f.engine('yue2');assert.equal(f.root.querySelector('[data-cm-field=maxDuration]').valueAsNumber,175);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,lyrics.value);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('an unavailable YuE2 does not block selecting ready ACE or submitting instrumental settings without YuE planning',async t=>{
  const f=await fixture(t),value=structuredClone(multiCatalog);value.ready=false;value.recipes[0].ready=false;value.recipes[0].reason='YuE2 checkpoint missing';
  await enableEngines(f,value);f.input('style','Instrumental piano and strings, 92 BPM');
  assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);assert.match(f.root.querySelector('[data-cm-connection]').textContent,/YuE2 checkpoint missing/);
  f.engine('ace-step-1.5');assert.equal(f.root.querySelector('[data-cm-generate]').disabled,false);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').required,false);assert.match(f.root.querySelector('[data-cm-lyrics-help]').textContent,/instrumental/);
  f.input('keyscale','D minor');f.input('timesignature','3');f.input('language','ko');f.input('maxDuration',20);f.input('random',false);f.input('seed',89);
  f.root.querySelector('[data-cm-generate]').click();await until(()=>f.jobs.length===1&&!f.root.querySelector('[data-cm-action=refresh]').disabled);
  const settings=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;
  assert.equal(settings.recipeId,'ace-step-1.5');assert.equal(settings.steps,8);assert.equal(settings.bpm,92);assert.equal(settings.lyrics,'');assert.equal(settings.planning,undefined);assert.equal(settings.durationAuto,undefined);assert.equal(settings.keyscale,'D minor');assert.equal(settings.timesignature,'3');assert.equal(settings.language,'ko');
  f.engine('yue2');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').required,true);assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);
});

test('ACE tempo follows musical style until a manual BPM is chosen and the submitted style agrees with that setting',async t=>{
  const f=await fixture(t);await enableEngines(f);f.input('style','Piano ballad, 72 BPM');f.input('lyrics',durationLyrics);f.engine('ace-step-1.5');
  assert.equal(f.root.querySelector('[data-cm-field=bpm]').valueAsNumber,72);assert.match(f.root.querySelector('[data-cm-duration-estimate]').textContent,/72 BPM/);
  f.input('bpm',144);f.input('style','Dream pop, 90 BPM');assert.equal(f.root.querySelector('[data-cm-field=bpm]').valueAsNumber,144);
  assert.match(f.root.querySelector('[data-cm-style-preview]').textContent,/144 BPM/);assert.doesNotMatch(f.root.querySelector('[data-cm-style-preview]').textContent,/90 BPM/);assert.match(f.root.querySelector('[data-cm-engine-help]').textContent,/manual setting takes priority/);
  f.input('maxDuration',240);f.root.querySelector('[data-cm-generate]').click();await until(()=>f.jobs.length===1);
  const settings=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;assert.equal(settings.bpm,144);assert.match(settings.style,/144 BPM/);assert.equal(f.root.querySelector('[data-cm-field=style]').value,'Dream pop, 90 BPM');
  const auto=f.root.querySelector('[data-cm-tempo-auto]');auto.checked=true;auto.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));assert.equal(f.root.querySelector('[data-cm-field=bpm]').valueAsNumber,90);assert.match(f.root.querySelector('[data-cm-style-preview]').textContent,/90 BPM/);
});

test('ACE singing language follows writing materials including mixed lyrics while explicit language survives later edits',async t=>{
  const f=await fixture(t);await enableEngines(f);f.input('language','mixed',true);f.engine('ace-step-1.5');
  assert.equal(f.root.querySelector('[data-cm-field=language]').value,'unknown');f.input('language','ko');f.input('language','en',true);assert.equal(f.root.querySelector('[data-cm-field=language]').value,'ko');
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cm-field=language]').value,'ko');assert.equal(f.root.querySelector('[data-cm-language-auto]').checked,false);
  const auto=f.root.querySelector('[data-cm-language-auto]');auto.checked=true;auto.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));assert.equal(f.root.querySelector('[data-cm-field=language]').value,'en');
});

test('recording and asset settings restore their actual engine without changing recorded provenance or generating',async t=>{
  const f=await fixture(t);await enableEngines(f);f.input('style','My YuE style');f.input('lyrics','[Verse]\nYuE draft');f.input('steps',28);
  const settings={recipeId:'ace-step-1.5',checkpoint:'ace-turbo.safetensors',style:'Dream pop, 110 BPM',lyrics:'[Verse]\nA stored ACE song',maxDuration:44,seed:82,steps:8,format:'wav',folder:'songs',bpm:73,keyscale:'D minor',timesignature:'3',language:'ko'};
  const source=structuredClone(settings);f.setJobs([{promptId:'ace-record',name:'ACE song',status:'complete',settings,graph:{nodes:[],links:[]},files:[]}]);f.click('refresh');await until(()=>f.root.querySelector('[data-cm-action=reuse]'));
  assert.equal(f.root.querySelector('[data-cm-recipe]').value,'yue2');assert.match(f.root.querySelector('[data-cm-result-status]').textContent,/ACE-Step 1.5/);f.click('reuse');
  assert.equal(f.root.querySelector('[data-cm-recipe]').value,'ace-step-1.5');assert.equal(f.root.querySelector('[data-cm-field=bpm]').valueAsNumber,73);assert.equal(f.root.querySelector('[data-cm-field=language]').value,'ko');assert.equal(f.root.querySelector('[data-cm-field=maxDuration]').valueAsNumber,44);assert.deepEqual(settings,source);
  f.engine('yue2');assert.equal(f.root.querySelector('[data-cm-field=steps]').valueAsNumber,28);f.engine('ace-step-1.5');
  f.client.openAsset({settings:{checkpoint:'yue2.safetensors',style:'Legacy song',lyrics:'[Verse]\nOld saved words',maxDuration:70}});
  assert.equal(f.root.querySelector('[data-cm-recipe]').value,'yue2');assert.equal(f.root.querySelector('[data-cm-field=steps]').valueAsNumber,32);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nOld saved words');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

for(const empty of [false,true])test(`ACE audio asset reuse preserves the archived engine and settings in ${empty?'an empty':'an existing'} work`,async t=>{
 const f=await fixture(t,{empty});f.setCatalog(multiCatalog);
 if(!empty){f.click('refresh');await until(()=>f.root.querySelector('[data-cm-recipe]'));}
 const source={recipeId:'ace-step-1.5',checkpoint:'ace-other.safetensors',style:'Dream pop, 73 BPM',lyrics:'[Verse]\nA stored ACE song',maxDuration:44,seed:82,steps:8,format:'wav',folder:'songs',bpm:73,keyscale:'D minor',timesignature:'3',language:'ko'};
 const before=structuredClone(source),workflow={extra:{awiw_composer:{version:1,kind:'music',recipeId:source.recipeId,settings:source}}};
 assert.equal(f.client.openAsset({settings:musicSettingsFromGraph(null,workflow),sourceReference:{type:'gallery',id:'ace-audio-asset'}}),true);
 await until(()=>f.root.querySelector('[data-cm-recipe]')?.value==='ace-step-1.5'&&!f.root.querySelector('[data-cm-action=refresh]').disabled);
 const draft=JSON.parse(f.store.get('awiw.composer.music.v1')).draft;
 for(const [key,value]of Object.entries(source))assert.deepEqual(draft[key],value,key);
 assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false,'Opening an asset must not create audio.');
 f.root.querySelector('[data-cm-generate]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
 assert.deepEqual(f.calls.find(call=>call.url.endsWith('/generate')).body.settings,source);
 assert.deepEqual(source,before);
});

test('Music draft restoration accepts known fields and never accepts unsafe media URLs',()=>{
  const restored=restoreMusicDraft({lyrics:'[Verse]\nHello',planning:'invalid',format:'exe',seed:-1,extra:42,maxDuration:60});
  assert.equal(restored.lyrics,'[Verse]\nHello');assert.equal(restored.planning,'full');assert.equal(restored.format,'flac');assert.equal(restored.seed,0);assert.equal(restored.extra,undefined);
  assert.equal(safeMusicMediaUrl('javascript:alert(1)'), '');assert.equal(safeMusicMediaUrl('//elsewhere/audio.mp3'),'');assert.equal(safeMusicMediaUrl('/api/comfy/a\\b.mp3'),'');assert.equal(safeMusicMediaUrl('/api/comfy/environments/env/output?file=one.flac'),'/api/comfy/environments/env/output?file=one.flac');
});

test('Music persists writing offline and offers one Launcher action in the execution dock without starting a runtime',async t=>{
  const f=await fixture(t,{offline:true});f.input('style','A soft piano ballad');f.input('lyrics','[Verse]\nThe last train home');
  assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);assert.equal(f.root.querySelector('[data-cm-action=start]'),null);assert.equal(f.root.querySelector('[data-cm-context]'),null);assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'disconnected');
  const launchers=f.root.querySelectorAll('[data-cm-action=launcher]');assert.equal(launchers.length,1);assert.equal(launchers[0].hidden,false);assert.ok(launchers[0].closest('[data-composer-execution]'));f.click('launcher');assert.deepEqual(f.moves.at(-1),['comfy','launcher']);
  assert.equal(f.calls.some(call=>call.url.endsWith('/runtime/start') || call.url.endsWith('/generate')),false);
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-cm-field=lyrics]').value.includes('last train'));
  assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).draft.style,'A soft piano ballad');
});

test('Music sends only generation settings and keeps immutable settings and workspace graph',async t=>{
  const f=await fixture(t);assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);assert.equal(f.root.querySelector('[data-cm-field=checkpoint]').hidden,true);f.input('style','Dream pop');assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);f.input('lyrics','[Verse]\nA place to begin');f.input('maxDuration',75);f.input('random',false);f.input('seed',42);f.input('format','mp3');f.input('theme','Not sent to Comfy',true);
  assert.equal(f.root.querySelector('[data-cm-action=refresh] img').getAttribute('src'),'/public/icons/refresh-cw.svg');
  f.root.querySelector('[data-cm-generate]').click();await until(()=>f.jobs.length===1&&f.root.textContent.includes('Queued'));
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;assert.equal(body.settings.seed,42);assert.equal(body.settings.maxDuration,75);assert.equal(body.settings.format,'mp3');assert.equal(body.settings.theme,undefined);assert.equal(body.settings.lyrics,'[Verse]\nA place to begin');
  assert.equal(f.root.querySelector('[data-cm-action=reuse] img').getAttribute('src'),'/public/icons/copy-check.svg');
  f.input('lyrics','Next draft');f.click('reuse');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nA place to begin');assert.equal(f.root.querySelector('[data-cm-field=random]').checked,false);
  f.click('workflow');assert.equal(f.workflows[0].format,'comfy-ui');assert.equal(f.workflows[0].environmentId,'env');assert.equal(f.workflows[0].workflow.nodes[0].type,'YuE2');
});

test('Music execution dock remains stable through measured, indeterminate and completed progress without replacing writing',async t=>{
  const f=await fixture(t),dock=f.root.querySelector('[data-composer-execution]'),generate=f.root.querySelector('[data-cm-generate]'),gauge=dock.querySelector('progress'),lyrics=f.root.querySelector('[data-cm-field=lyrics]');
  f.input('style','A gentle ballad');f.input('lyrics','[Verse]\nKeep the original line');lyrics.focus();lyrics.setSelectionRange(8,12);
  const job={promptId:'dock',status:'running',startedAt:new Date(Date.now()-12000).toISOString(),stage:{id:'sampling'},progress:{node:{value:2,max:8}},files:[]};
  f.setJobs([job]);f.click('refresh');await until(()=>gauge.getAttribute('value')==='2');assert.equal(gauge.max,8);assert.equal(dock.dataset.active,'true');assert.equal(dock.querySelector('[data-composer-elapsed]').hidden,false);assert.equal(dock.querySelector('[data-cm-action=stop]').hidden,false);
  f.setJobs([{...job,stage:{id:'saving'},progress:{}}]);f.click('refresh');await until(()=>!gauge.hasAttribute('value') && !f.root.querySelector('[data-cm-action=refresh]').disabled);assert.equal(dock.querySelector('[data-composer-progress]').hidden,false);assert.equal(gauge.hasAttribute('max'),false);
  f.setJobs([{...job,status:'complete',finishedAt:new Date().toISOString(),progress:{node:{value:8,max:8}}}]);f.click('refresh');await until(()=>dock.dataset.state==='ready');assert.match(f.root.querySelector('[data-cm-result-status]').textContent,/Completed/);assert.equal(dock.querySelector('[data-composer-progress]').hidden,true);assert.equal(gauge.hasAttribute('value'),false);assert.equal(dock.querySelector('[data-composer-elapsed]').hidden,true);assert.equal(dock.querySelector('[data-cm-action=stop]').hidden,true);
  assert.equal(f.root.querySelector('[data-composer-execution]'),dock);assert.equal(f.root.querySelector('[data-cm-generate]'),generate);assert.equal(dock.querySelector('progress'),gauge);assert.equal(f.root.querySelector('[data-cm-field=lyrics]'),lyrics);assert.equal(lyrics.selectionStart,8);assert.equal(lyrics.selectionEnd,12);assert.equal(f.root.ownerDocument.activeElement,lyrics);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Music shows one keyboard-actionable next requirement on the left and keeps prior playback separate from current readiness',async t=>{
  let offline=false;
  const f=await fixture(t,{fetchOverride:async url=>offline&&url.endsWith('/catalog')?json({error:{message:'ComfyUI is offline'}},409):null});f.input('style','A gentle ballad');f.input('lyrics','[Verse]\nA complete new song');
  f.setJobs([{promptId:'previous-song',status:'complete',startedAt:new Date(Date.now()-40000).toISOString(),finishedAt:new Date(Date.now()-20000).toISOString(),settings:{checkpoint:'yue2.safetensors',style:'Old recording',lyrics:'Old words'},files:[{filename:'old.flac',url:'/api/comfy/environments/env/output?promptId=previous-song&index=0'}]}]);f.click('refresh');await until(()=>f.root.querySelector('audio')&&!f.root.querySelector('[data-cm-action=refresh]').disabled);
  const dock=f.root.querySelector('[data-composer-execution]'),title=dock.querySelector('[data-composer-title]'),actions=dock.querySelector('.composer-execution-actions'),player=f.root.querySelector('audio');player.currentTime=7;
  assert.equal(title.textContent,'Ready');assert.equal(title.getAttribute('role'),'status');assert.equal(title.hasAttribute('data-cm-action'),false);assert.equal(dock.querySelector('[data-composer-elapsed]').hidden,true);
  f.input('style','');assert.equal(title.textContent,'Choose or write a musical style');assert.equal(title.getAttribute('role'),'button');assert.equal(title.tabIndex,0);assert.equal(title.closest('.creation-dock-status')!==null,true);assert.equal(actions.querySelector('[data-cm-action=show-required]'),null);assert.equal(dock.dataset.state,'blocked');
  assert.equal(dock.querySelector('[data-composer-elapsed]').hidden,true);assert.match(f.root.querySelector('[data-cm-result-status]').textContent,/Completed/);assert.equal(f.root.querySelector('audio'),player);
  f.click('toggle-region','idea');title.focus();const enter=new f.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});title.dispatchEvent(enter);assert.equal(enter.defaultPrevented,true);assert.equal(f.root.querySelector('.cm-columns').dataset.cmIdeaCollapsed,'false');assert.equal(f.root.ownerDocument.activeElement,f.root.querySelector('[data-cm-field=style]'));
  f.input('style','Warm piano');f.input('lyrics','');assert.match(title.textContent,/Write lyrics/);title.focus();const space=new f.dom.window.KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true});title.dispatchEvent(space);assert.equal(space.defaultPrevented,true);assert.equal(f.root.ownerDocument.activeElement,f.root.querySelector('[data-cm-field=lyrics]'));
  f.input('lyrics','[Verse]\nThe next song');assert.equal(title.textContent,'Ready');assert.equal(title.getAttribute('role'),'status');assert.equal(title.hasAttribute('tabindex'),false);assert.equal(title.hasAttribute('data-cm-action'),false);assert.equal(f.root.querySelector('audio'),player);assert.equal(player.currentTime,7);
  offline=true;f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);assert.equal(dock.dataset.state,'disconnected');assert.equal(title.getAttribute('role'),'status');assert.equal(title.hasAttribute('data-cm-action'),false);assert.equal(title.hasAttribute('tabindex'),false);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('new drafts recommend a ceiling from current lyrics and tempo, then submit that actual value',async t=>{
  const f=await fixture(t),auto=f.root.querySelector('[data-cm-duration-auto]'),duration=f.root.querySelector('[data-cm-field=maxDuration]');
  assert.equal(auto.checked,true);assert.match(f.root.querySelector('[data-cm-duration-estimate]').textContent,/write lyrics/);
  f.input('style','Pop rock, 128 BPM');f.input('lyrics',durationLyrics);const fast=duration.valueAsNumber;
  assert.ok(fast>120);assert.match(f.root.querySelector('[data-cm-duration-estimate]').textContent,/24 sung lines and 128 BPM/);
  f.input('style','Piano ballad, 72 BPM');assert.ok(duration.valueAsNumber>fast);const suggested=duration.valueAsNumber;
  assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).draft.maxDuration,suggested);
  f.root.querySelector('[data-cm-generate]').click();await until(()=>f.jobs.length===1&&f.root.querySelector('[data-cm-action=reuse]'));
  const settings=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;
  assert.equal(settings.maxDuration,suggested);assert.equal(settings.durationAuto,undefined);
  f.click('reuse');assert.equal(auto.checked,false);assert.equal(duration.valueAsNumber,suggested);
});

test('legacy manual ceilings persist, give a short-length hint and opt into automatic updates explicitly',async t=>{
  const f=await fixture(t,{saved:{draft:{style:'Pop, 128 BPM',lyrics:durationLyrics,maxDuration:120}}}),duration=f.root.querySelector('[data-cm-field=maxDuration]');
  assert.equal(f.root.querySelector('[data-cm-duration-auto]').checked,false);assert.equal(duration.valueAsNumber,120);
  assert.match(f.root.querySelector('[data-cm-duration-warning]').textContent,/Lyrics may stop partway/);
  const recommend=f.root.querySelector('[data-cm-action=duration-recommend]'),label=recommend.firstChild;
  duration.focus();label.dispatchEvent(new f.dom.window.MouseEvent('mousedown',{bubbles:true}));duration.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));duration.blur();
  assert.equal(f.root.querySelector('[data-cm-action=duration-recommend]'),recommend);assert.equal(recommend.firstChild,label);
  recommend.click();assert.equal(f.root.querySelector('[data-cm-duration-auto]').checked,true);assert.ok(duration.valueAsNumber>120);
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-cm-duration-auto]').checked,true);assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).durationAuto,true);
});

test('editing the ceiling switches to manual and subsequent lyrics or polls preserve the number and focus',async t=>{
  const f=await fixture(t);f.input('style','Pop, 100 BPM');f.input('lyrics',durationLyrics);f.input('maxDuration',155);
  const duration=f.root.querySelector('[data-cm-field=maxDuration]');assert.equal(f.root.querySelector('[data-cm-duration-auto]').checked,false);
  f.input('lyrics',durationLyrics+'\n'+durationLyrics);assert.equal(duration.valueAsNumber,155);
  duration.focus();f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);
  assert.equal(f.root.ownerDocument.activeElement,duration);assert.equal(duration.valueAsNumber,155);
  assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).durationAuto,false);
});

test('automatic duration caps at the loaded environment limit and makes the limitation visible',async t=>{
  const f=await fixture(t);f.input('style','Pop, 100 BPM');f.input('lyrics',durationLyrics);
  f.setCatalog({...catalog,limits:{...catalog.limits,maxDuration:{min:.04,max:75}}});f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-cm-field=maxDuration]').valueAsNumber,75);
  assert.match(f.root.querySelector('[data-cm-duration-warning]').textContent,/capped at 1:15/);
  assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).draft.maxDuration,75);
});

test('asset recipe handoff preserves its original ceiling instead of recalculating automatically',async t=>{
  const f=await fixture(t);f.input('style','Pop, 100 BPM');f.input('lyrics',durationLyrics);
  f.client.openAsset({settings:{style:'Ballad, 72 BPM',lyrics:durationLyrics,maxDuration:120}});
  assert.equal(f.root.querySelector('[data-cm-field=maxDuration]').valueAsNumber,120);assert.equal(f.root.querySelector('[data-cm-duration-auto]').checked,false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('typing and blur/change preserve the Generate pointer target and submit on its first click',async t=>{
  const f=await fixture(t),generate=f.root.querySelector('[data-cm-generate]'),label=generate.firstChild,release=f.root.querySelector('[data-cm-action=release]'),releaseLabel=release.firstChild;
  f.input('style','Gentle piano');f.input('lyrics','[Verse]\nThe last train home');f.input('maxDuration',20);
  assert.equal(generate.disabled,false);assert.equal(generate.firstChild,label,'Typing must keep the existing Generate label attached');assert.equal(release.firstChild,releaseLabel);
  const duration=f.root.querySelector('[data-cm-field=maxDuration]');duration.focus();
  label.dispatchEvent(new f.dom.window.MouseEvent('mousedown',{bubbles:true}));
  duration.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));duration.blur();
  assert.equal(f.root.querySelector('[data-cm-generate]'),generate);assert.equal(generate.firstChild,label,'A change on blur must not remove the pointer target before click');assert.equal(label.isConnected,true);
  label.dispatchEvent(new f.dom.window.MouseEvent('mouseup',{bubbles:true}));generate.click();
  await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.maxDuration,20);
});

test('refresh keeps typing, cursor, scroll and the playing audio element alive',async t=>{
  const f=await fixture(t),finished={promptId:'finished',status:'complete',name:'First song',settings:{...restoreMusicDraft(),style:'Old',lyrics:'Old lyric'},graph:{nodes:[],links:[]},files:[{filename:'first.flac',url:'/api/comfy/environments/env/output?promptId=finished&index=0'}]};
  f.setJobs([finished]);f.click('refresh');await until(()=>f.root.querySelector('audio')&&f.root.querySelector('[data-cm-action=workflow]'));
  const audio=f.root.querySelector('audio'),lyrics=f.root.querySelector('[data-cm-field=lyrics]');audio.currentTime=12;f.input('lyrics','The next song is still being written');lyrics.focus();lyrics.setSelectionRange(4,8);lyrics.scrollTop=55;f.root.querySelector('.cm-scroll').scrollTop=130;
  f.setJobs([finished,{promptId:'working',status:'running',stage:{id:'planning'},progress:{node:{value:2,max:10}},files:[]}]);f.click('refresh');await until(()=>f.root.querySelector('progress')?.value===2);
  assert.equal(f.root.querySelector('audio'),audio);assert.equal(audio.currentTime,12);assert.equal(f.root.querySelector('[data-cm-field=lyrics]'),lyrics);assert.equal(lyrics.selectionStart,4);assert.equal(lyrics.selectionEnd,8);assert.equal(lyrics.scrollTop,55);assert.equal(f.root.querySelector('.cm-scroll').scrollTop,130);assert.equal(f.root.ownerDocument.activeElement,lyrics);
  assert.match(f.root.querySelector('[data-cm-active]').textContent,/Planning the music/);assert.equal(f.root.querySelector('[data-cm-action=stop]').dataset.value,'working');
});

test('retains a missing checkpoint and unavailable format while allowing editing',async t=>{
  const f=await fixture(t,{saved:{draft:{checkpoint:'missing.safetensors',format:'wav',lyrics:'Keep these words'}}});
  assert.equal(f.root.querySelector('[data-cm-field=checkpoint]').value,'missing.safetensors');assert.match(f.root.querySelector('[data-cm-field=checkpoint]').textContent,/Unavailable/);assert.equal(f.root.querySelector('[data-cm-field=format]').value,'wav');assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);
  f.input('lyrics','Still editable');f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'Still editable');assert.equal(f.root.querySelector('[data-cm-field=checkpoint]').value,'missing.safetensors');
});

test('Music preserves writing and playback while using the currently registered environment',async t=>{
  const f=await fixture(t);assert.equal(f.root.querySelector('[data-cm-environment]'),null);f.input('lyrics','My draft');f.setEnvironments([{id:'env',name:'Test Comfy'},{id:'second',name:'Second'}]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-cm-environment]'),null);f.setJobs([{promptId:'first',status:'complete',files:[{filename:'first.mp3',url:'/api/comfy/environments/env/output?index=0'}]}]);f.click('refresh');await until(()=>f.root.querySelector('audio'));
  f.setJobs([]);f.setEnvironments([{id:'second',name:'Second'}]);f.click('refresh');await until(()=>JSON.parse(f.store.get('awiw.composer.music.v1')).environmentId==='second'&&!f.root.querySelector('[data-cm-action=refresh]').disabled);
  assert.ok(f.root.querySelector('audio'));assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'My draft');assert.equal(f.calls.some(call=>call.url.includes('/second/music/catalog')),true);assert.equal(f.calls.some(call=>call.url.includes('/env/music/jobs')),true);
});

test('writing tools insert official section tags and copy a brief without fabricating lyrics or calling generation',async t=>{
  const f=await fixture(t);f.input('lyrics','Existing verse');const field=f.root.querySelector('[data-cm-field=lyrics]');field.setSelectionRange(field.value.length,field.value.length);f.click('section','Chorus');assert.equal(field.value,'Existing verse\n\n[Chorus]\n');
  let copied='';Object.defineProperty(f.dom.window.navigator,'clipboard',{configurable:true,value:{writeText:async value=>{copied=value;}}});f.input('theme','Finding a way home',true);f.input('mood','hopeful',true);f.input('language','ko',true);f.click('brief');await until(()=>copied);
  assert.match(copied,/Finding a way home/);assert.match(copied,/Hopeful/);assert.match(copied,/Korean/);assert.equal(field.value,'Existing verse\n\n[Chorus]\n');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  setLocale('ko');assert.match(musicWritingBrief({theme:'집으로',mood:'hopeful'}),/희망/);
});

test('Music brief copy waits for the clipboard write before showing success',async t=>{
  const f=await fixture(t);f.input('theme','Finding a way home',true);
  let resolve,copied;
  Object.defineProperty(f.dom.window.navigator,'clipboard',{configurable:true,value:{writeText:value=>{copied=value;return new Promise(done=>{resolve=done;});}}});
  const count=f.notifications.length;f.click('brief');await until(()=>copied);
  assert.equal(f.notifications.length,count);resolve();await until(()=>f.notifications.length>count);
  assert.equal(f.notifications.at(-1).kind,'success');assert.match(copied,/Finding a way home/);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Music brief clipboard failure retains selected text for manual copy and reports only an error',async t=>{
  const f=await fixture(t);f.input('theme','Finding a way home',true);
  Object.defineProperty(f.dom.window.navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('Clipboard permission denied');}}});
  const count=f.notifications.length;f.click('brief');await until(()=>f.notifications.length>count);
  const brief=f.root.querySelector('[data-cm-brief]');
  assert.equal(f.notifications.at(-1).kind,'error');assert.equal(f.dom.window.document.activeElement,brief);
  assert.equal(brief.selectionStart,0);assert.equal(brief.selectionEnd,brief.value.length);assert.match(brief.value,/Finding a way home/);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('cancels only the active Music job and releases models through shared queue-aware endpoint',async t=>{
  const f=await fixture(t);f.setJobs([{promptId:'waiting',status:'queued',files:[]},{promptId:'working',status:'running',progress:{stage:'sampling',node:{value:3,max:8}},files:[]}]);f.click('refresh');await until(()=>f.root.querySelector('progress')?.value===3);
  assert.equal(f.root.querySelector('[data-cm-action=release]').disabled,true);f.click('stop');await until(()=>f.calls.some(call=>call.url.endsWith('/cancel')));assert.deepEqual(f.calls.find(call=>call.url.endsWith('/cancel')).body,{promptId:'working'});
  f.setJobs([]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=release]').disabled);f.click('release');await until(()=>f.calls.some(call=>call.url.endsWith('/memory/release')));assert.deepEqual(f.calls.find(call=>call.url.endsWith('/memory/release')).body,{});
});

test('uncertain submission blocks duplicate generation until submitted jobs are explicitly checked',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>{if(url.endsWith('/generate'))throw new TypeError('connection reset');}});f.input('style','Pop');f.input('lyrics','[Verse]\nHello');f.root.querySelector('[data-cm-generate]').click();await until(()=>!f.root.querySelector('[data-cm-action=reconnect]').hidden);
  assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);assert.match(f.root.querySelector('[data-cm-error]').textContent,/could not be confirmed/);assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'disconnected');assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
  assert.equal(f.root.querySelector('[data-work-action=new]').disabled,true);assert.equal(musicWorks(f).items[0].snapshot.generationUncertain,true);
  f.click('reconnect');await until(()=>!f.root.querySelector('[data-cm-generate]').disabled);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
  assert.equal(musicWorks(f).items[0].snapshot.generationUncertain,false);
});

test('storage failure and history errors remain visible without losing draft',async t=>{
  const f=await fixture(t,{storageAvailable:false,fetchOverride:async url=>url.endsWith('/jobs')?json({items:[],error:'Connection interrupted'}):null});f.input('lyrics','Keep me');assert.match(f.root.querySelector('[data-cm-storage]').textContent,/Could not save/);assert.match(f.root.querySelector('[data-cm-history-error]').textContent,/Connection interrupted/);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'Keep me');
});

test('musical style presets and random materials preserve authored lyrics, theme, hook and language',async t=>{
  const f=await fixture(t);f.input('lyrics','[Verse]\nKeep these words');f.input('theme','My own journey',true);f.input('keyphrase','My own hook',true);f.input('language','mixed',true);
  const preset=f.root.querySelector('[data-cm-style-preset]');preset.value='jazz';preset.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  assert.equal(f.root.querySelector('[data-cm-field=style]').value,musicStyles.find(style=>style.id==='jazz').text);
  f.click('random-materials');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nKeep these words');assert.equal(f.root.querySelector('[data-cm-material=theme]').value,'My own journey');assert.equal(f.root.querySelector('[data-cm-material=keyphrase]').value,'My own hook');assert.equal(f.root.querySelector('[data-cm-material=language]').value,'mixed');assert.ok(f.root.querySelector('[data-cm-material=mood]').value);
  f.click('random-style');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nKeep these words');assert.equal(buildMusicStyle(JSON.parse(f.store.get('awiw.composer.music.v1')).sound),f.root.querySelector('[data-cm-field=style]').value);
  f.input('style','My custom sound');assert.equal(preset.value,'');assert.match(preset.parentElement.textContent,/Custom \/ editable style/);
  const randomNotes=randomMusicMaterials({},()=>.5,'ko');assert.equal(randomNotes.language,'ko');assert.ok(randomNotes.theme);assert.ok(randomNotes.keyphrase);assert.equal(randomMusicStyle(()=>1).id,'country');
});

async function writingFixture(t,options={}) {
  let current=null,runs=[];const bodies=[],status={runtime:{ready:true},runs:[],activeRun:null};
  const f=await fixture(t,{...options,fetchOverride:async(url,request)=>{
    if(url==='/api/music/ai/status')return json({...status,runs,activeRun:['queued','running'].includes(current?.status)?current:null});
    if(url==='/api/music/ai/runs'){
      const input=JSON.parse(request.body);bodies.push(input);current={id:'write'+bodies.length,kind:input.kind,status:'queued',input,candidates:[],createdAt:new Date().toISOString()};runs=[current,...runs];return json(current,202);
    }
    if(url.startsWith('/api/music/ai/runs/')&&url.endsWith('/cancel')){current={...current,status:'canceled'};runs=runs.map(run=>run.id===current.id?current:run);return json(current);}
    if(url.startsWith('/api/music/ai/runs/'))return json(runs.find(run=>url.endsWith(run.id)));
    return options.fetchOverride?.(url,request);
  }});
  const aiClick=(action,id)=>{const button=[...f.root.querySelectorAll(`[data-cm-ai-action="${action}"]`)].find(node=>id===undefined||node.dataset.value===id);assert.ok(button,action);button.click();};
  const finish=()=>{current={...current,status:'complete',completedStages:current.kind==='refine'?1:3,totalStages:current.kind==='refine'?1:3,candidates:Array.from({length:current.kind==='refine'?1:3},(_,i)=>({id:'candidate'+i,title:'Original song '+(i+1),style:'Gentle piano, warm voice',lyrics:'[Verse]\nA fresh morning '+i+'\n\n[Chorus]\nCarry us home',...(current.kind==='ideas'?{materials:{theme:'Fresh seaside '+i,keyphrase:'New hook '+i,mood:'hopeful',viewpoint:'first',progression:'journey',repetition:'hook',language:'en'}}:{}),approachId:['scene','story','metaphor'][i],summary:'An original seaside story',status:'ready'}))};runs=runs.map(run=>run.id===current.id?current:run);};
  await until(()=>f.root.textContent.includes('No ComfyUI connection is needed for writing.'));
  return {...f,aiClick,bodies,finish,setStatus:value=>Object.assign(status,value)};
}

test('AI candidate requests are independent of ComfyUI and never silently replace a draft; explicit apply is reversible',async t=>{
  const f=await writingFixture(t,{offline:true,pollMs:25});f.input('style','Original style');f.input('lyrics','[Verse]\nMy manual words');f.input('theme','The seaside',true);
  f.aiClick('draft');await until(()=>f.bodies.length===1);assert.equal(f.bodies[0].materials.theme,'The seaside');assert.equal(f.bodies[0].lyrics,'[Verse]\nMy manual words');f.finish();await until(()=>f.root.querySelectorAll('[data-cm-ai-action=apply]').length===3);
  assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nMy manual words');assert.equal(f.calls.some(call=>call.url.endsWith('/music/generate')),false);
  f.aiClick('apply','candidate1');assert.match(f.root.querySelector('[data-cm-field=lyrics]').value,/fresh morning 1/);assert.equal(f.root.querySelector('[data-cm-field=style]').value,'Gentle piano, warm voice');assert.equal(f.root.querySelector('[data-cm-ai-action=undo]').disabled,false);
  f.aiClick('undo');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nMy manual words');assert.equal(f.root.querySelector('[data-cm-field=style]').value,'Original style');assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).draft.lyrics,'[Verse]\nMy manual words');
});

test('AI lyric apply and undo refresh automatic duration without changing manual duration choices',async t=>{
  const f=await writingFixture(t,{pollMs:25});f.input('style','Pop, 100 BPM');f.input('lyrics',durationLyrics);f.input('theme','Coming home',true);
  const duration=f.root.querySelector('[data-cm-field=maxDuration]'),original=duration.valueAsNumber;assert.ok(original>120);
  f.aiClick('draft');await until(()=>f.bodies.length===1);f.finish();await until(()=>f.root.querySelector('[data-cm-ai-action=apply]'));
  f.aiClick('apply','candidate0');assert.ok(duration.valueAsNumber<original);f.aiClick('undo');assert.equal(duration.valueAsNumber,original);
  f.input('maxDuration',165);f.aiClick('apply','candidate0');assert.equal(duration.valueAsNumber,165);
  f.aiClick('undo');assert.equal(duration.valueAsNumber,165);assert.equal(f.root.querySelector('[data-cm-duration-auto]').checked,false);
});

test('AI refuses to overwrite changed writing without an explicit second apply and supports lyrics-only apply',async t=>{
  const f=await writingFixture(t,{pollMs:25});f.input('style','My guitar arrangement');f.input('theme','Coming home',true);f.aiClick('draft');await until(()=>f.bodies.length===1);f.finish();await until(()=>f.root.querySelector('[data-cm-ai-action=apply-lyrics]'));
  f.input('lyrics','I kept writing while the AI worked');f.aiClick('apply-lyrics','candidate0');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'I kept writing while the AI worked');assert.ok(f.root.querySelector('[data-cm-ai-action=confirm]'));
  f.aiClick('keep');assert.equal(f.root.querySelector('[data-cm-ai-action=confirm]'),null);f.aiClick('apply-lyrics','candidate0');f.aiClick('confirm','candidate0');assert.match(f.root.querySelector('[data-cm-field=lyrics]').value,/fresh morning/);assert.equal(f.root.querySelector('[data-cm-field=style]').value,'My guitar arrangement');
  f.input('lyrics','A later manual edit');assert.equal(f.root.querySelector('[data-cm-ai-action=undo]').disabled,true);assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).draft.lyrics,'A later manual edit');
});

test('refinement captures editable lyrics, style and direction while polling preserves focused text and audio',async t=>{
  const f=await writingFixture(t,{pollMs:25});f.setJobs([{promptId:'song',status:'complete',files:[{filename:'song.mp3',url:'/api/comfy/environments/env/output?index=0'}]}]);f.click('refresh');await until(()=>f.root.querySelector('audio'));
  f.input('style','Folk');f.input('lyrics','[Verse]\nMy first draft');const direction=f.root.querySelector('[data-cm-ai-direction]');direction.value='Keep the hook; shorten the verse';direction.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));f.aiClick('refine');await until(()=>f.bodies.length===1);
  assert.equal(f.bodies[0].kind,'refine');assert.equal(f.bodies[0].direction,direction.value);assert.equal(f.bodies[0].style,'Folk');assert.equal(f.bodies[0].lyrics,'[Verse]\nMy first draft');
  const lyrics=f.root.querySelector('[data-cm-field=lyrics]'),audio=f.root.querySelector('audio');audio.currentTime=7;lyrics.focus();lyrics.setSelectionRange(3,5);lyrics.scrollTop=15;f.finish();await until(()=>f.root.querySelector('[data-cm-ai-action=apply]'));
  assert.equal(f.root.querySelector('[data-cm-field=lyrics]'),lyrics);assert.equal(f.root.ownerDocument.activeElement,lyrics);assert.equal(lyrics.selectionStart,3);assert.equal(lyrics.selectionEnd,5);assert.equal(lyrics.scrollTop,15);assert.equal(f.root.querySelector('audio'),audio);assert.equal(audio.currentTime,7);
});

test('local AI cancellation leaves manual writing intact and unprepared setup opens the common settings without navigation',async t=>{
  const f=await writingFixture(t,{pollMs:25});f.input('style','Pop');f.input('lyrics','Manual lyrics');f.aiClick('draft');await until(()=>f.root.querySelector('[data-cm-ai-action=cancel]'));f.aiClick('cancel','write1');await until(()=>f.calls.some(call=>call.url.endsWith('/write1/cancel')));assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'Manual lyrics');
  f.setStatus({runtime:{ready:false}});await until(()=>f.root.querySelector('[data-cm-ai-action=setup]')?.disabled===false);assert.equal(f.root.querySelector('[data-cm-ai-action=draft]').disabled,true);const moves=structuredClone(f.moves);f.aiClick('setup');await until(()=>f.dom.window.document.querySelector('[data-composer-ai-setup] [data-p-ai-dialog=settings]'));assert.deepEqual(f.moves,moves);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'Manual lyrics');
  f.click('random-materials');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'Manual lyrics');
});

test('audio asset handoff restores only known generation fields without immediately generating',async t=>{
  const f=await fixture(t);f.input('theme','Keep my writing notes',true);assert.equal(f.client.openAsset({settings:{style:'Saved sound',lyrics:'[Verse]\nSaved lyric',seed:123,checkpoint:'yue2.safetensors',format:'mp3',injected:'ignored'}}),true);
  assert.deepEqual(f.moves.at(-1),['composer','music']);assert.equal(f.root.querySelector('[data-cm-field=seed]').value,'123');assert.equal(f.root.querySelector('[data-cm-field=random]').checked,false);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nSaved lyric');assert.equal(f.root.querySelector('[data-cm-material=theme]').value,'Keep my writing notes');assert.equal(f.calls.some(call=>call.url.endsWith('/music/generate')),false);f.click('library');assert.deepEqual(f.moves.at(-1),['assets','music']);
});

test('oversized AI inputs retain a visible actionable error across status polling and never truncate the manual draft',async t=>{
  const f=await writingFixture(t,{pollMs:25});f.input('style','Folk');f.input('lyrics','x'.repeat(17000));f.aiClick('refine');assert.match(f.root.querySelector('[data-cm-ai-error]').textContent,/16,000/);await pause(75);
  assert.match(f.root.querySelector('[data-cm-ai-error]').textContent,/16,000/);assert.equal(f.bodies.length,0);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value.length,17000);assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).draft.lyrics.length,17000);
});

test('easy song combinations use visible examples, change on reroll and never create audio',async t=>{
  const f=await fixture(t),examples=f.root.querySelector('[data-cm-theme-idea]');
  assert.equal(examples.options.length,musicThemeIdeas.length+1);assert.match(f.root.textContent,/Examples are written presets/);
  const chooseExample=id=>{examples.value=id;examples.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));};
  chooseExample(musicThemeIdeas[0].id);const pair=musicThemeIdeaValues(musicThemeIdeas[0].id,'en');
  assert.equal(f.root.querySelector('[data-cm-material=theme]').value,pair.theme);assert.equal(f.root.querySelector('[data-cm-material=keyphrase]').value,pair.keyphrase);
  f.input('lyrics','[Verse]\nMy existing song');f.click('random-song');const first=f.root.querySelector('[data-cm-material=theme]').value;
  f.click('random-song');assert.notEqual(f.root.querySelector('[data-cm-material=theme]').value,first);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nMy existing song');
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);assert.ok(f.root.querySelector('[data-cm-field=style]').value);
});

test('manual story locks are visible, prevent unrelated hooks and can be unlocked for new paired examples',async t=>{
  const f=await fixture(t);f.input('theme','My lighthouse on Mars',true);
  const keep=f.root.querySelector('[data-cm-lock=theme]');assert.equal(keep.checked,true);f.click('random-materials');
  assert.equal(f.root.querySelector('[data-cm-material=theme]').value,'My lighthouse on Mars');assert.equal(f.root.querySelector('[data-cm-material=keyphrase]').value,'');
  keep.checked=false;keep.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));f.click('random-materials');
  assert.notEqual(f.root.querySelector('[data-cm-material=theme]').value,'My lighthouse on Mars');assert.ok(f.root.querySelector('[data-cm-material=keyphrase]').value);
  const saved=JSON.parse(f.store.get('awiw.composer.music.v1'));assert.equal(saved.materials.locks.theme,false);assert.ok(saved.materials.themeIdea);
});

test('guided sound selections replace actual generation style and persist sound locks',async t=>{
  const f=await fixture(t);const preset=f.root.querySelector('[data-cm-style-preset]');preset.value='jazz';preset.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  const change=(key,value)=>{const field=f.root.querySelector(`[data-cm-sound=${key}]`);field.value=value;field.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));};
  change('vocalist','female');change('instruments','piano');change('tempo','slow');f.input('lyrics','[Verse]\nAn evening song');
  const style=f.root.querySelector('[data-cm-field=style]').value;assert.match(style,/female .*lead voice/);assert.match(style,/72 BPM/);assert.doesNotMatch(style,/96 BPM/);
  assert.equal((style.match(/BPM/g)||[]).length,1);f.root.querySelector('[data-cm-generate]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.style,style);const saved=JSON.parse(f.store.get('awiw.composer.music.v1'));assert.equal(saved.sound.locks.vocalist,true);assert.equal(saved.sound.locks.tempo,true);
});

test('custom styles allow independent vocalist and character choices and send their visible effective style',async t=>{
  const f=await fixture(t),original='Dream pop, female airy vocals with spacious guitars and soft piano, 88 BPM';
  f.input('style',original);f.input('lyrics','[Verse]\nAn evening by the sea');
  assert.equal(f.root.querySelector('[data-cm-sound=vocalist]').disabled,false);assert.equal(f.root.querySelector('[data-cm-sound=vocals]').disabled,false);
  assert.equal(f.root.querySelector('[data-cm-sound=instruments]').disabled,true);
  f.sound('vocalist','male');f.sound('vocals','warm');
  const effective=f.root.querySelector('[data-cm-style-preview]').textContent;
  assert.match(effective,/male lead vocals/);assert.match(effective,/warm intimate/);assert.doesNotMatch(effective,/female|airy/);
  for(const text of ['Dream pop','spacious guitars','soft piano','88 BPM'])assert.ok(effective.includes(text),text);
  assert.equal(f.root.querySelector('[data-cm-field=style]').value,original,'The base editor stays editable while the effective request is shown separately');
  f.root.querySelector('[data-cm-generate]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.style,effective);
  const saved=JSON.parse(f.store.get('awiw.composer.music.v1'));assert.equal(saved.sound.vocalist,'male');assert.equal(saved.sound.vocals,'warm');assert.equal(saved.sound.locks.vocalist,true);assert.equal(saved.sound.locks.vocals,true);
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-cm-style-preview]').textContent,effective);assert.equal(f.root.querySelector('[data-cm-field=style]').value,original);
});

test('pinned vocals survive AI style apply, undo and shuffle, while unpinned choices accept the candidate',async t=>{
  const f=await writingFixture(t,{pollMs:25});f.input('style','Dream pop, 88 BPM');f.input('lyrics','[Verse]\nMy original lyric');f.sound('vocalist','female');f.sound('vocals','powerful');
  const before=JSON.parse(f.store.get('awiw.composer.music.v1'));f.aiClick('draft');await until(()=>f.bodies.length===1);assert.match(f.bodies[0].style,/female lead vocals/);
  f.finish();await until(()=>f.root.querySelectorAll('[data-cm-ai-action=apply]').length===3);f.aiClick('apply','candidate0');
  assert.match(f.root.querySelector('[data-cm-style-preview]').textContent,/female lead vocals/);assert.match(f.root.querySelector('[data-cm-style-preview]').textContent,/powerful expressive/);assert.doesNotMatch(f.root.querySelector('[data-cm-style-preview]').textContent,/warm voice/);
  assert.equal(f.root.querySelector('[data-cm-field=style]').value,'Gentle piano, warm voice');assert.match(f.root.querySelector('[data-cm-field=lyrics]').value,/fresh morning 0/);
  f.aiClick('undo');const restored=JSON.parse(f.store.get('awiw.composer.music.v1'));assert.deepEqual(restored.sound,before.sound);assert.equal(restored.draft.style,before.draft.style);assert.equal(restored.draft.lyrics,before.draft.lyrics);
  f.click('random-style');assert.equal(f.root.querySelector('[data-cm-sound=vocalist]').value,'female');assert.equal(f.root.querySelector('[data-cm-sound=vocals]').value,'powerful');
  for(const key of ['vocalist','vocals']){const lock=f.root.querySelector(`[data-cm-sound-lock=${key}]`);lock.checked=false;lock.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));}
  f.aiClick('apply','candidate0');f.aiClick('confirm','candidate0');assert.equal(f.root.querySelector('[data-cm-sound=vocalist]').value,'preset');assert.equal(f.root.querySelector('[data-cm-sound=vocals]').value,'preset');assert.equal(f.root.querySelector('[data-cm-style-preview]').textContent,'Gentle piano, warm voice');
});

test('manual style editing keeps pinned voice settings without replacing the focused editor or its caret',async t=>{
  const f=await fixture(t);f.input('style','Pop, soft piano, 90 BPM');f.sound('vocalist','mixedDuet');f.sound('vocals','airy');
  const editor=f.root.querySelector('[data-cm-field=style]');editor.focus();editor.value='Pop, soft piano and strings, 90 BPM';editor.setSelectionRange(8,8);editor.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.equal(f.root.querySelector('[data-cm-field=style]'),editor);assert.equal(f.root.ownerDocument.activeElement,editor);assert.equal(editor.selectionStart,8);assert.equal(editor.value,'Pop, soft piano and strings, 90 BPM');
  const effective=f.root.querySelector('[data-cm-style-preview]').textContent;assert.match(effective,/male and female vocal duet/);assert.match(effective,/airy gentle/);assert.match(effective,/piano and strings/);assert.equal((effective.match(/Vocal direction:/g)||[]).length,1);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);assert.equal(editor.selectionStart,8);assert.equal(f.root.querySelector('[data-cm-style-preview]').textContent,effective);
});

test('legacy gender locks migrate, recipes reset active overrides, and voice alone cannot start a song',async t=>{
  const f=await fixture(t,{saved:{draft:{style:'Jazz with female lead vocals',lyrics:'[Verse]\nKeep my words'},sound:{preset:'jazz',vocals:'female',locks:{vocals:true}}}});
  assert.equal(f.root.querySelector('[data-cm-sound=vocalist]').value,'female');assert.equal(f.root.querySelector('[data-cm-sound-lock=vocalist]').checked,true);assert.equal(f.root.querySelector('[data-cm-sound=vocals]').value,'preset');
  f.client.openAsset({settings:{style:'Gentle piano, male lead vocals',lyrics:'[Verse]\nOld recipe',maxDuration:125}});
  assert.equal(f.root.querySelector('[data-cm-style-preview]').textContent,'Gentle piano, male lead vocals');assert.equal(f.root.querySelector('[data-cm-sound=vocalist]').value,'preset');assert.equal(f.root.querySelector('[data-cm-sound-lock=vocalist]').checked,false);
  f.input('style','');f.sound('vocalist','female');assert.equal(f.root.querySelector('[data-cm-style-preview]').textContent,'');assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);
});

test('raw style edits still protect against replacing a changed draft when pinned vocals compile identically',async t=>{
  const f=await writingFixture(t,{pollMs:25});f.input('style','Pop, male vocals, 90 BPM');f.input('lyrics','[Verse]\nMy own lyric');f.sound('vocalist','female');
  f.aiClick('draft');await until(()=>f.bodies.length===1);const effective=f.root.querySelector('[data-cm-style-preview]').textContent;
  f.input('style','Pop, female vocals, 90 BPM');assert.equal(f.root.querySelector('[data-cm-style-preview]').textContent,effective);
  f.finish();await until(()=>f.root.querySelectorAll('[data-cm-ai-action=apply]').length===3);f.aiClick('apply','candidate0');
  assert.ok(f.root.querySelector('[data-cm-ai-action=confirm]'));assert.equal(f.root.querySelector('[data-cm-field=style]').value,'Pop, female vocals, 90 BPM');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nMy own lyric');
});

test('vocal overlays beyond the style limit are explained and retained across remount without truncation',async t=>{
  const f=await fixture(t);f.input('style','x'.repeat(10000));f.input('lyrics','[Verse]\nKeep my words');f.sound('vocalist','female');
  const effective=f.root.querySelector('[data-cm-style-preview]').textContent;assert.ok(effective.length>10000);assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);assert.match(f.root.querySelector('[data-cm-style-error]').textContent,/exceeds 10,000/);
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cm-style-preview]').textContent,effective);assert.equal(f.root.querySelector('[data-cm-field=style]').value.length,10000);
  f.input('style','Pop, soft piano, 90 BPM');assert.equal(f.root.querySelector('[data-cm-style-error]').textContent,'');assert.equal(f.root.querySelector('[data-cm-generate]').disabled,false);
});

test('legacy manual sound restores verbatim and full sound lock stops easy shuffling',async t=>{
  const f=await fixture(t,{saved:{draft:{style:'My unusual 7/8 arrangement',lyrics:'[Verse]\nKeep me'},materials:{theme:'My own story',keyphrase:'My line',language:'ko'}}});
  assert.equal(f.root.querySelector('[data-cm-field=style]').value,'My unusual 7/8 arrangement');assert.equal(f.root.querySelector('[data-cm-lock=theme]').checked,false);
  const keep=f.root.querySelector('[data-cm-style-lock]');keep.checked=true;keep.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));f.click('random-song');
  assert.equal(f.root.querySelector('[data-cm-field=style]').value,'My unusual 7/8 arrangement');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nKeep me');assert.equal(f.root.querySelector('[data-cm-action=random-style]').disabled,true);
  assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).styleLocked,true);
});

test('legacy saved materials without locks can shuffle to a new topic without erasing manual lyrics',async t=>{
  const lyrics='[Verse]\nThe old train takes me home\n[Chorus]\nKeep this manually written hook';
  const f=await fixture(t,{saved:{draft:{style:'My sound',lyrics},materials:{theme:'The old last train topic',keyphrase:'My old train hook',language:'en'}}});
  for(const key of ['theme','keyphrase','language'])assert.equal(f.root.querySelector(`[data-cm-lock=${key}]`).checked,false);
  f.click('random-song');assert.notEqual(f.root.querySelector('[data-cm-material=theme]').value,'The old last train topic');assert.notEqual(f.root.querySelector('[data-cm-material=keyphrase]').value,'My old train hook');
  assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,lyrics);assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).draft.lyrics,lyrics);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('explicit stored material locks remain fixed when restoring and shuffling',async t=>{
  const f=await fixture(t,{saved:{draft:{style:'My sound',lyrics:'[Verse]\nKeep this draft'},materials:{theme:'My fixed story',keyphrase:'My fixed hook',language:'ko',locks:{theme:true,keyphrase:true,language:true,mood:false}}}});
  for(const key of ['theme','keyphrase','language'])assert.equal(f.root.querySelector(`[data-cm-lock=${key}]`).checked,true);
  f.click('random-song');assert.equal(f.root.querySelector('[data-cm-material=theme]').value,'My fixed story');assert.equal(f.root.querySelector('[data-cm-material=keyphrase]').value,'My fixed hook');assert.equal(f.root.querySelector('[data-cm-material=language]').value,'ko');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nKeep this draft');
});

test('new lyric requests capture shuffled materials and preserve the old draft snapshot for safe application',async t=>{
  const lyrics='[Verse]\nOld train story\n[Chorus]\nOld train hook';
  const f=await writingFixture(t,{pollMs:25,saved:{draft:{style:'Old sound',lyrics},materials:{theme:'Old train story',keyphrase:'Old train hook',language:'en'}}});
  assert.match(f.root.textContent,/new lyric drafts use your current materials and sound/);
  f.click('random-song');const theme=f.root.querySelector('[data-cm-material=theme]').value;assert.notEqual(theme,'Old train story');
  f.aiClick('draft');await until(()=>f.bodies.length===1);assert.equal(f.bodies[0].materials.theme,theme);assert.equal(f.bodies[0].materials.locks.theme,false);assert.equal(f.bodies[0].lyrics,lyrics,'The full source snapshot is still retained for changed-draft checks');
  f.finish();await until(()=>f.root.querySelector('[data-cm-ai-action=apply-lyrics]'));assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,lyrics);
  f.aiClick('apply-lyrics','candidate0');assert.equal(f.root.querySelector('[data-cm-ai-action=confirm]'),null,'An unchanged draft applies without a false stale-source warning');assert.match(f.root.querySelector('[data-cm-field=lyrics]').value,/fresh morning 0/);
  f.aiClick('undo');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,lyrics);assert.equal(f.root.querySelector('[data-cm-material=theme]').value,theme);
  f.aiClick('draft');await until(()=>f.bodies.length===2);f.input('lyrics','[Verse]\nManual writing done while AI was working');f.finish();await until(()=>f.root.querySelector('[data-cm-ai-action=apply-lyrics]')?.disabled===false);
  f.aiClick('apply-lyrics','candidate1');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nManual writing done while AI was working');assert.ok(f.root.querySelector('[data-cm-ai-action=confirm]'));
});

test('choosing the example placeholder does not erase custom material',async t=>{
  const f=await fixture(t);f.input('theme','Do not erase this',true);const examples=f.root.querySelector('[data-cm-theme-idea]');examples.value='';examples.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  assert.equal(f.root.querySelector('[data-cm-material=theme]').value,'Do not erase this');
});

test('applying an AI idea fills Lyrics and unlocked materials, preserves pinned sound, and undo restores the manual draft',async t=>{
  const f=await writingFixture(t,{pollMs:25});f.input('style','Keep this hand-written arrangement');f.input('lyrics','[Verse]\nMy hand-written verse');f.input('theme','My own seaside',true);
  const keepSound=f.root.querySelector('[data-cm-style-lock]');keepSound.checked=true;keepSound.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  const before=JSON.parse(f.store.get('awiw.composer.music.v1'));f.aiClick('ideas');await until(()=>f.bodies.length===1);f.finish();await until(()=>f.root.querySelectorAll('[data-cm-ai-action=apply-idea]').length===3);
  assert.equal(f.bodies[0].kind,'ideas');assert.equal(f.bodies[0].styleLocked,true);assert.equal(f.bodies[0].materials.locks.theme,true);
  assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nMy hand-written verse','Previewing ideas must preserve the manual draft');
  f.aiClick('apply-idea','candidate1');assert.equal(f.root.querySelector('[data-cm-material=theme]').value,'My own seaside');assert.equal(f.root.querySelector('[data-cm-material=keyphrase]').value,'New hook 1');assert.equal(f.root.querySelector('[data-cm-material=mood]').value,'hopeful');
  assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nA fresh morning 1\n\n[Chorus]\nCarry us home');assert.equal(f.root.querySelector('[data-cm-field=style]').value,'Keep this hand-written arrangement');assert.equal(f.root.querySelector('[data-cm-ai-action=undo]').disabled,false);assert.equal(f.bodies.length,1,'Using a complete idea does not generate more AI requests');
  f.aiClick('undo');const after=JSON.parse(f.store.get('awiw.composer.music.v1'));assert.deepEqual(after.materials,before.materials);assert.deepEqual(after.sound,before.sound);assert.equal(after.draft.lyrics,before.draft.lyrics);assert.equal(after.draft.style,before.draft.style);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('music starts with the essential writing and model controls exposed while manual options remain available in closed sections',async t=>{
  const f=await fixture(t);
  for(const name of ['writing','sound','lyrics','generation']) {
    const details=f.root.querySelector(`[data-cm-details="${name}"]`);
    assert.ok(details,name);assert.equal(details.open,false,name);
  }
  const aiDetails=f.root.querySelector('[data-cm-ai-details]');assert.equal(aiDetails.open,false);
  for(const selector of ['[data-cm-material=theme]','[data-cm-material=language]','[data-cm-material=keyphrase]','[data-cm-style-preset]','[data-cm-sound=vocalist]','[data-cm-field=lyrics]','[data-cm-recipe]','[data-cm-field=checkpoint]','[data-cm-duration-auto]','[data-cm-field=maxDuration]']) {
    const control=f.root.querySelector(selector);assert.ok(control,selector);assert.equal(control.closest('details'),null,selector);
  }
  assert.match(f.root.querySelector('[data-cm-checkpoint-name]').textContent,/yue2\.safetensors/);
  const style=f.root.querySelector('[data-cm-field=style]');assert.equal(style.closest('[data-cm-details]'),null);assert.equal(style.closest('[data-cm-manual-style]').hidden,false);assert.equal(style.closest('details').open,true);
  const manualSections={mood:'writing',planning:'generation',steps:'generation',format:'generation',folder:'generation'};
  for(const [key,name] of Object.entries(manualSections)) {
    const control=f.root.querySelector(`[data-cm-${['keyphrase','mood'].includes(key)?'material':'field'}="${key}"]`);
    assert.equal(control.closest('[data-cm-details]').dataset.cmDetails,name,key);assert.equal(control.disabled,false,key);
  }
  assert.equal(f.root.querySelector('[data-cm-ai-direction]').closest('details'),aiDetails);
  for(const action of ['ideas','draft','refine','undo'])assert.equal(f.root.querySelector(`[data-cm-ai-action="${action}"]`).closest('details'),null,action);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('folding manual options preserves pinned writing, AI apply and undo, and the actual advanced generation settings',async t=>{
  const f=await writingFixture(t,{pollMs:25});
  const preset=f.root.querySelector('[data-cm-style-preset]');preset.value='jazz';preset.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  f.input('lyrics','[Verse]\nMy original folded draft');f.input('theme','My fixed theme',true);f.sound('vocalist','female');f.sound('vocals','warm');
  f.input('steps',17);f.input('random',false);f.input('seed',23);f.input('format','mp3');f.input('folder','songs/folded');f.input('maxDuration',75);
  const details=[...f.root.querySelectorAll('[data-cm-details]')];for(const node of details){node.open=true;node.open=false;}
  const before=JSON.parse(f.store.get('awiw.composer.music.v1'));f.aiClick('draft');await until(()=>f.bodies.length===1);f.finish();await until(()=>f.root.querySelector('[data-cm-ai-action=apply]'));
  f.aiClick('apply','candidate0');assert.match(f.root.querySelector('[data-cm-field=lyrics]').value,/fresh morning 0/);
  assert.equal(f.root.querySelector('[data-cm-material=theme]').value,'My fixed theme');assert.match(f.root.querySelector('[data-cm-style-preview]').textContent,/female lead vocals/);
  for(const node of details)assert.equal(node.open,false,node.dataset.cmDetails);
  f.aiClick('undo');const after=JSON.parse(f.store.get('awiw.composer.music.v1'));assert.deepEqual(after.sound,before.sound);assert.deepEqual(after.materials,before.materials);assert.equal(after.draft.lyrics,before.draft.lyrics);
  f.root.querySelector('[data-cm-generate]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  const settings=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;
  assert.equal(settings.steps,17);assert.equal(settings.seed,23);assert.equal(settings.format,'mp3');assert.equal(settings.folder,'songs/folded');assert.equal(settings.maxDuration,75);assert.equal(settings.lyrics,before.draft.lyrics);assert.equal(settings.style,before.draft.style);
});

test('invalid sampling and folder settings reveal the closed generation section and prevent submission',async t=>{
  const f=await fixture(t);f.input('style','Gentle pop, 100 BPM');f.input('lyrics','[Verse]\nA complete manual draft');
  const advanced=f.root.querySelector('[data-cm-details=generation]');f.input('steps',0);advanced.open=false;
  assert.equal(f.root.querySelector('[data-cm-generate]').disabled,false);f.root.querySelector('[data-cm-generate]').click();assert.equal(advanced.open,true);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.input('steps',32);f.input('folder','../outside');advanced.open=false;f.root.querySelector('[data-cm-generate]').click();assert.equal(advanced.open,true);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  assert.match(f.root.querySelector('[data-cm-field=folder]').validationMessage,/relative subfolder/);
});

test('required-field guidance opens an unavailable format and focuses missing lyrics without erasing the draft',async t=>{
  const f=await fixture(t,{saved:{draft:{style:'My saved sound',lyrics:'[Verse]\nMy saved words',format:'wav',maxDuration:70}}});
  const advanced=f.root.querySelector('[data-cm-details=generation]'),format=f.root.querySelector('[data-cm-field=format]');
  assert.equal(advanced.open,false);assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);assert.match(f.root.querySelector('[data-cm-requirement]').textContent,/format/i);
  f.click('show-required');assert.equal(advanced.open,true);assert.equal(f.root.ownerDocument.activeElement,format);assert.equal(format.value,'wav');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nMy saved words');
  f.input('format','flac');f.input('lyrics','');advanced.open=false;assert.match(f.root.querySelector('[data-cm-requirement]').textContent,/lyrics/i);
  f.click('show-required');assert.equal(f.root.ownerDocument.activeElement,f.root.querySelector('[data-cm-field=lyrics]'));assert.equal(advanced.open,false);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('ACE recommends a short target for short lyrics while YuE keeps a ceiling and manual duration survives folding and engine changes',async t=>{
  const f=await fixture(t);await enableEngines(f);f.input('style','Pop, 120 BPM');f.input('lyrics','[Verse]\nStay with me');
  const duration=f.root.querySelector('[data-cm-field=maxDuration]'),auto=f.root.querySelector('[data-cm-duration-auto]'),ceiling=duration.valueAsNumber;
  assert.ok(ceiling>=120);f.engine('ace-step-1.5');const target=duration.valueAsNumber;assert.ok(target>0&&target<120);assert.ok(target<ceiling);assert.equal(auto.checked,true);
  assert.equal(f.root.querySelector('[data-cm-duration-warning]').textContent,'','The recommended ACE target must not warn that its own lyrics will be rushed');
  f.input('maxDuration',44);const advanced=f.root.querySelector('[data-cm-details=generation]');advanced.open=true;advanced.open=false;f.input('lyrics','[Verse]\nStay with me\nA little longer');assert.equal(duration.valueAsNumber,44);assert.equal(auto.checked,false);
  f.engine('yue2');assert.equal(duration.valueAsNumber,ceiling);assert.equal(auto.checked,true);f.engine('ace-step-1.5');assert.equal(duration.valueAsNumber,44);assert.equal(auto.checked,false);
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cm-field=maxDuration]').valueAsNumber,44);assert.equal(f.root.querySelector('[data-cm-duration-auto]').checked,false);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('custom style opens its editor once and later folding and refresh preserve the choice, focused lyrics and playing audio',async t=>{
  const f=await fixture(t);const preset=f.root.querySelector('[data-cm-style-preset]');preset.value='jazz';preset.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  f.input('lyrics','[Verse]\nKeep the current lyric');f.setJobs([{promptId:'folded-song',status:'complete',files:[{filename:'folded.mp3',url:'/api/comfy/environments/env/output?index=0'}]}]);f.click('refresh');await until(()=>f.root.querySelector('audio'));
  const audio=f.root.querySelector('audio');audio.currentTime=7;
  preset.value='';preset.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  const sound=f.root.querySelector('[data-cm-details=sound]'),editor=f.root.querySelector('[data-cm-style-details]');assert.equal(sound.open,false);assert.equal(editor.open,true);assert.equal(editor.hidden,false);assert.equal(f.root.ownerDocument.activeElement,f.root.querySelector('[data-cm-field=style]'));
  f.input('style','A hand-written arrangement, 90 BPM');sound.open=false;editor.open=false;
  const lyrics=f.root.querySelector('[data-cm-field=lyrics]');lyrics.focus();lyrics.setSelectionRange(10,13);lyrics.scrollTop=15;
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);
  assert.equal(sound.open,false);assert.equal(editor.open,false);assert.equal(f.root.querySelector('[data-cm-field=style]').value,'A hand-written arrangement, 90 BPM');assert.equal(f.root.ownerDocument.activeElement,lyrics);assert.equal(lyrics.selectionStart,10);assert.equal(lyrics.selectionEnd,13);assert.equal(lyrics.scrollTop,15);assert.equal(f.root.querySelector('audio'),audio);assert.equal(audio.currentTime,7);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('invalid output folders stay blocked after style, sound, shuffle and AI draft changes while retaining the authored folder',async t=>{
  const f=await writingFixture(t,{pollMs:25});f.input('style','Gentle pop, 100 BPM');f.input('lyrics','[Verse]\nKeep these manual words');f.input('folder','../outside');
  const advanced=f.root.querySelector('[data-cm-details=generation]'),folder=f.root.querySelector('[data-cm-field=folder]');
  const blocked=()=>{
    advanced.open=false;assert.equal(folder.value,'../outside');assert.match(folder.validationMessage,/relative subfolder/);assert.equal(f.root.querySelector('[data-cm-generate]').disabled,false);
    f.root.querySelector('[data-cm-generate]').click();assert.equal(advanced.open,true);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).draft.folder,'../outside');
  };
  blocked();f.input('style','A new manual arrangement, 90 BPM');blocked();f.sound('vocalist','female');blocked();f.click('random-style');blocked();
  f.aiClick('draft');await until(()=>f.bodies.length===1);f.finish();await until(()=>f.root.querySelector('[data-cm-ai-action=apply]'));f.aiClick('apply','candidate0');assert.match(f.root.querySelector('[data-cm-field=lyrics]').value,/fresh morning 0/);blocked();
});

test('restored legacy invalid output folders are validated before first generation and stay blocked through catalog refresh',async t=>{
  const f=await fixture(t,{saved:{draft:{style:'Legacy sound, 90 BPM',lyrics:'[Verse]\nKeep the legacy draft',folder:'../outside',maxDuration:70}}});
  const advanced=f.root.querySelector('[data-cm-details=generation]'),folder=f.root.querySelector('[data-cm-field=folder]');
  assert.equal(advanced.open,false);assert.equal(folder.value,'../outside');assert.match(folder.validationMessage,/relative subfolder/);f.root.querySelector('[data-cm-generate]').click();assert.equal(advanced.open,true);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  advanced.open=false;f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);assert.equal(advanced.open,false);assert.match(folder.validationMessage,/relative subfolder/);f.root.querySelector('[data-cm-generate]').click();assert.equal(advanced.open,true);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nKeep the legacy draft');
});


test('Music renders Korean setup reasons while keeping the user lyrics and exact node identifiers', async t => {
  const f=await fixture(t);f.input('lyrics','Keep my original lyrics');
  f.setCatalog({...catalog,ready:false,reason:'Update ComfyUI for compatible native Music nodes: YuE2GenerateMusic.',reasonCode:'musicNodes',reasonValues:{nodes:['YuE2GenerateMusic']}});
  setLocale('ko');f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=refresh]').disabled);
  assert.match(f.root.querySelector('[data-composer-detail]').textContent,/음악 노드.*YuE2GenerateMusic/);
  assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'Keep my original lyrics');
  assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});


test('Music renders structured prepare errors from the current API without losing the lyric draft', async t => {
  const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/music/generate')?json({error:{message:'Update ComfyUI for compatible native Music nodes: YuE2GenerateMusic.',code:'music_setup_required',messageCode:'musicNodes',messageValues:{nodes:['YuE2GenerateMusic']}}},400):null});
  f.input('style','A quiet acoustic song');f.input('lyrics','Keep these exact lyrics');setLocale('ko');
  f.root.querySelector('[data-cm-generate]').click();await until(()=>f.root.querySelector('[data-composer-detail]').textContent.includes('YuE2GenerateMusic'));
  assert.match(f.root.querySelector('[data-composer-detail]').textContent,/음악 노드.*업데이트.*YuE2GenerateMusic/);
  assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'Keep these exact lyrics');
  assert.equal(f.jobs.length,0);
});


test('music panel header toggles retain named rail focus, inputs and independent resize gaps',async t=>{
  const f=await fixture(t),columns=f.root.querySelector('.cm-columns'),setup=f.root.querySelector('.cm-author'),field=f.root.querySelector('[data-cm-material=theme]'),before=f.store.get('awiw.composer.music.v1');
  const header=setup.querySelector('.panel-header-toggle'),rail=setup.querySelector('.composer-region-rail');assert.ok(header.closest('.composer-panel-header'));
  for(const gap of columns.querySelectorAll('.composer-region-divider')){assert.ok(gap.classList.contains('panel-resize-gap'));assert.equal(gap.querySelectorAll('button').length,0);assert.equal(gap.querySelector('[role=separator]').getAttribute('aria-orientation'),'vertical');}
  field.setSelectionRange(0,0);field.scrollTop=27;header.focus();header.click();assert.equal(document.activeElement,rail);assert.equal(columns.dataset.cmIdeaCollapsed,'true');
  rail.click();assert.equal(document.activeElement,header);assert.equal(columns.dataset.cmIdeaCollapsed,'false');assert.equal(f.root.querySelector('[data-cm-material=theme]'),field);assert.equal(field.scrollTop,27);assert.equal(f.store.get('awiw.composer.music.v1'),before);
  const listen=f.root.querySelector('.cm-side'),listenHeader=listen.querySelector('.panel-header-toggle'),listenRail=listen.querySelector('.composer-region-rail');assert.ok(listenHeader.closest('.composer-panel-header'));listenHeader.focus();listenHeader.click();assert.equal(document.activeElement,listenRail);listenRail.click();assert.equal(document.activeElement,listenHeader);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Music exposes immutable recording lyrics and opens the owned saved audio asset without changing edited writing',async t=>{
  const original={recipeId:'ace-step-1.5',checkpoint:'ace-turbo.safetensors',style:'Warm Korean pop, 90 BPM',lyrics:'[Verse]\n처음의 가사',maxDuration:12,seed:538217,steps:8,bpm:90,keyscale:'C major',timesignature:'4',language:'ko',format:'flac'},handoffs=[];
  const job={promptId:'old-song',environmentId:'old',status:'complete',settings:structuredClone(original),files:[{filename:'song.flac',url:'/api/comfy/environments/old/output?promptId=old-song&index=0'}]};
  const f=await fixture(t,{saved:{environmentId:'env',draft:{...original,style:'Edited style',lyrics:'Edited lyrics'},jobIds:['old-song'],jobEnvironments:{'old-song':'old'},selectedJobId:'old-song'},openMusicVideo:data=>handoffs.push(data),fetchOverride:async(url,options)=>{
    if(url==='/api/comfy/environments/old/music/jobs')return json({items:[job]});
    if(url==='/api/comfy/environments/env/music/jobs')return json({items:[]});
    if(url==='/api/comfy/environments/old/music/jobs/old-song')return json(job);
    if(url==='/api/comfy/environments/old/music/jobs/old-song/asset'){assert.deepEqual(JSON.parse(options.body),{fileIndex:0});return json({assetId:'audio-original'});}
  }});
  await until(()=>f.root.querySelector('[data-cm-action=show-asset]'));
  assert.match(f.root.querySelector('[data-cm-record-settings-body]').textContent,/처음의 가사/);
  assert.doesNotMatch(f.root.querySelector('[data-cm-record-settings-body]').textContent,/Edited lyrics/);
  f.input('lyrics','Keep this later edit');f.click('show-asset');await until(()=>f.moves.length===1);
  assert.deepEqual(f.moves[0],['assets','music?asset=audio-original']);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'Keep this later edit');
  f.click('music-video');await until(()=>handoffs.length===1);assert.deepEqual(handoffs[0],{assetId:'audio-original',environmentId:'old',promptId:'old-song',fileIndex:0,settings:original});
  assert.deepEqual(job.settings,original);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Music missing-model handoff names its selected engine and real environment and returns to Music',async t=>{
  const f=await fixture(t,{saved:{environmentId:'env',draft:{recipeId:'ace-step-1.5',checkpoint:'missing.safetensors',style:'Keep my style',lyrics:'Keep my lyrics'}}});
  f.click('hub');const [category,target]=f.moves.at(-1),query=new URLSearchParams(target.split('?')[1]);
  assert.equal(category,'comfy');assert.equal(target.split('?')[0],'model-hub');assert.equal(query.get('environmentId'),'env');assert.equal(query.get('bundle'),'ace-step-1.5');assert.equal(query.get('returnTo'),'composer/music');
  assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'Keep my lyrics');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});
