import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createMusicComposer, musicWritingBrief, restoreMusicDraft, safeMusicMediaUrl } from '../src/composer-music.js';
import { musicStyles, randomMusicMaterials, randomMusicStyle, musicThemeIdeas, musicThemeIdeaValues, buildMusicStyle } from '../src/music-writing-materials.js';
import { setLocale } from '../src/i18n.js';

const json = (value, status = 200) => new Response(JSON.stringify(value), {status});
const catalog = {ready:true, models:['yue2.safetensors'], missingNodes:[], defaults:{checkpoint:'yue2.safetensors'}, formats:['flac','mp3'], limits:{maxDuration:{min:.04,max:900}, steps:{min:1,max:10000}, seed:{min:0,max:Number.MAX_SAFE_INTEGER}}};
const durationLyrics = `[Verse]\n${Array(12).fill('오늘의 작은 기억을 품고 내일의 길로 걸어가').join('\n')}\n[Chorus]\n${Array(12).fill('빛나는 그 순간을 함께 기억하며 다시 노래해').join('\n')}`;
async function until(check) { for (let i=0;i<150;i++) { if (check()) return; await pause(10); } assert.fail('Music UI did not settle'); }
async function fixture(t, {saved, offline = false, fetchOverride, storageAvailable = true, pollMs = 100000} = {}) {
  const dom = new JSDOM('<div id="root"></div>', {url:'http://localhost:4173',pretendToBeVisual:true}), original = {};
  for (const key of ['document','window','AbortController','DOMException','CustomEvent']) { original[key] = Object.getOwnPropertyDescriptor(globalThis,key); Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]}); }
  const store = new Map(saved ? [['awiw.composer.music.v1',JSON.stringify(saved)]] : []), calls = [], moves = [], workflows = [], toasts = [];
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
  const client = createMusicComposer({fetcher, storage:storageAvailable ? {getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)} : null, navigate:(...args)=>moves.push(args), openWorkflow:value=>workflows.push(value),toast:value=>toasts.push(value),pollMs});
  const root = dom.window.document.querySelector('#root'); client.mount(root);
  t.after(()=>{client.unmount();dom.window.close();for(const key of Object.keys(original))if(original[key])Object.defineProperty(globalThis,key,original[key]);else delete globalThis[key];setLocale('en');});
  const input = (key,value,material=false) => { const field=root.querySelector(`[data-cm-${material?'material':'field'}="${key}"]`);assert.ok(field,key);if(field.type==='checkbox')field.checked=value;else field.value=value;field.dispatchEvent(new dom.window.Event(field.tagName==='SELECT'||field.type==='checkbox'?'change':'input',{bubbles:true})); };
  const click = (action,value) => { const control=[...root.querySelectorAll(`[data-cm-action="${action}"]`)].find(item=>value===undefined||item.dataset.value===String(value));assert.ok(control,action);control.click(); };
  const sound = (key,value) => { const field=root.querySelector(`[data-cm-sound="${key}"]`);assert.ok(field,key);field.value=value;field.dispatchEvent(new dom.window.Event('change',{bubbles:true})); };
  await until(()=>!root.querySelector('[data-cm-action=refresh]').disabled);
  return {client,dom,root,store,calls,moves,workflows,toasts,input,click,sound,setJobs:value=>{jobs=value;},setEnvironments:value=>{environments=value;},setCatalog:value=>{currentCatalog=value;},get jobs(){return jobs;}};
}

test('Music draft restoration accepts known fields and never accepts unsafe media URLs',()=>{
  const restored=restoreMusicDraft({lyrics:'[Verse]\nHello',planning:'invalid',format:'exe',seed:-1,extra:42,maxDuration:60});
  assert.equal(restored.lyrics,'[Verse]\nHello');assert.equal(restored.planning,'full');assert.equal(restored.format,'flac');assert.equal(restored.seed,0);assert.equal(restored.extra,undefined);
  assert.equal(safeMusicMediaUrl('javascript:alert(1)'), '');assert.equal(safeMusicMediaUrl('//elsewhere/audio.mp3'),'');assert.equal(safeMusicMediaUrl('/api/comfy/a\\b.mp3'),'');assert.equal(safeMusicMediaUrl('/api/comfy/environments/env/output?file=one.flac'),'/api/comfy/environments/env/output?file=one.flac');
});

test('Music persists writing offline and starts the saved runtime without generating',async t=>{
  const f=await fixture(t,{offline:true});f.input('style','A soft piano ballad');f.input('lyrics','[Verse]\nThe last train home');
  assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);f.click('start');await until(()=>f.calls.some(call=>call.url.endsWith('/runtime/start')));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/runtime/start')).body,{});assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-cm-field=lyrics]').value.includes('last train'));
  assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).draft.style,'A soft piano ballad');
});

test('Music sends only generation settings and keeps immutable settings and workspace graph',async t=>{
  const f=await fixture(t);assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);assert.equal(f.root.querySelector('[data-cm-field=checkpoint]').hidden,true);f.input('style','Dream pop');assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);f.input('lyrics','[Verse]\nA place to begin');f.input('maxDuration',75);f.input('random',false);f.input('seed',42);f.input('format','mp3');f.input('theme','Not sent to Comfy',true);
  f.root.querySelector('[data-cm-generate]').click();await until(()=>f.jobs.length===1&&f.root.textContent.includes('Queued'));
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;assert.equal(body.settings.seed,42);assert.equal(body.settings.maxDuration,75);assert.equal(body.settings.format,'mp3');assert.equal(body.settings.theme,undefined);assert.equal(body.settings.lyrics,'[Verse]\nA place to begin');
  f.input('lyrics','Next draft');f.click('reuse');assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'[Verse]\nA place to begin');assert.equal(f.root.querySelector('[data-cm-field=random]').checked,false);
  f.click('workflow');assert.equal(f.workflows[0].format,'comfy-ui');assert.equal(f.workflows[0].environmentId,'env');assert.equal(f.workflows[0].workflow.nodes[0].type,'YuE2');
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

test('single environment has no selector; multiple environments use enhanced picker and isolate history',async t=>{
  const f=await fixture(t);assert.equal(f.root.querySelector('[data-cm-environment]'),null);f.input('lyrics','My draft');f.setEnvironments([{id:'env',name:'Test Comfy'},{id:'second',name:'Second'}]);f.click('refresh');await until(()=>f.root.querySelector('[data-cm-environment]'));
  assert.ok(f.root.querySelector('.choice-picker-trigger'));f.setJobs([{promptId:'first',status:'complete',files:[{filename:'first.mp3',url:'/api/comfy/environments/env/output?index=0'}]}]);f.click('refresh');await until(()=>f.root.querySelector('audio'));
  f.setJobs([]);const field=f.root.querySelector('[data-cm-environment]');field.value='second';field.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await until(()=>f.calls.some(call=>call.url.includes('/second/music/jobs')));
  assert.equal(f.root.querySelector('audio'),null);assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'My draft');assert.equal(JSON.parse(f.store.get('awiw.composer.music.v1')).environmentId,'second');
});

test('writing tools insert official section tags and copy a brief without fabricating lyrics or calling generation',async t=>{
  const f=await fixture(t);f.input('lyrics','Existing verse');const field=f.root.querySelector('[data-cm-field=lyrics]');field.setSelectionRange(field.value.length,field.value.length);f.click('section','Chorus');assert.equal(field.value,'Existing verse\n\n[Chorus]\n');
  let copied='';Object.defineProperty(f.dom.window.navigator,'clipboard',{configurable:true,value:{writeText:async value=>{copied=value;}}});f.input('theme','Finding a way home',true);f.input('mood','hopeful',true);f.input('language','ko',true);f.click('brief');await until(()=>copied);
  assert.match(copied,/Finding a way home/);assert.match(copied,/Hopeful/);assert.match(copied,/Korean/);assert.equal(field.value,'Existing verse\n\n[Chorus]\n');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  setLocale('ko');assert.match(musicWritingBrief({theme:'집으로',mood:'hopeful'}),/희망/);
});

test('cancels only the active Music job and releases models through shared queue-aware endpoint',async t=>{
  const f=await fixture(t);f.setJobs([{promptId:'waiting',status:'queued',files:[]},{promptId:'working',status:'running',progress:{stage:'sampling',node:{value:3,max:8}},files:[]}]);f.click('refresh');await until(()=>f.root.querySelector('progress')?.value===3);
  assert.equal(f.root.querySelector('[data-cm-action=release]').disabled,true);f.click('stop');await until(()=>f.calls.some(call=>call.url.endsWith('/cancel')));assert.deepEqual(f.calls.find(call=>call.url.endsWith('/cancel')).body,{promptId:'working'});
  f.setJobs([]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cm-action=release]').disabled);f.click('release');await until(()=>f.calls.some(call=>call.url.endsWith('/memory/release')));assert.deepEqual(f.calls.find(call=>call.url.endsWith('/memory/release')).body,{});
});

test('uncertain submission blocks duplicate generation until submitted jobs are explicitly checked',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>{if(url.endsWith('/generate'))throw new TypeError('connection reset');}});f.input('style','Pop');f.input('lyrics','[Verse]\nHello');f.root.querySelector('[data-cm-generate]').click();await until(()=>f.root.querySelector('[data-cm-action=reconnect]'));
  assert.equal(f.root.querySelector('[data-cm-generate]').disabled,true);assert.match(f.root.querySelector('[data-cm-error]').textContent,/could not be confirmed/);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
  f.click('reconnect');await until(()=>!f.root.querySelector('[data-cm-generate]').disabled);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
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

test('local AI cancellation leaves manual writing intact and unprepared setup has a truthful navigation action',async t=>{
  const f=await writingFixture(t,{pollMs:25});f.input('style','Pop');f.input('lyrics','Manual lyrics');f.aiClick('draft');await until(()=>f.root.querySelector('[data-cm-ai-action=cancel]'));f.aiClick('cancel','write1');await until(()=>f.calls.some(call=>call.url.endsWith('/write1/cancel')));assert.equal(f.root.querySelector('[data-cm-field=lyrics]').value,'Manual lyrics');
  f.setStatus({runtime:{ready:false}});await until(()=>f.root.querySelector('[data-cm-ai-action=setup]'));assert.equal(f.root.querySelector('[data-cm-ai-action=draft]').disabled,true);f.aiClick('setup');assert.deepEqual(f.moves.at(-1),['composer','prompt']);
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
