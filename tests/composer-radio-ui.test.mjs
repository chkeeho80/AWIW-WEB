import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createRadioComposer, restoreRadioDraft, safeRadioMediaUrl } from '../src/composer-radio.js';
import { setLocale } from '../src/i18n.js';

const json=(value,status=200)=>new Response(JSON.stringify(value),{status});
const baseCatalog={voicePreviewSupported:true,ready:true,models:['Qwen3-TTS-12Hz-1.7B-CustomVoice'],speakers:[{id:'sohee',label:'Sohee'},{id:'ryan',label:'Ryan'},{id:'aiden',label:'Aiden'}],languages:['Korean','English'],formats:['flac','mp3'],defaults:{model:'Qwen3-TTS-12Hz-1.7B-CustomVoice'},backgroundSupported:true,outputLocation:{root:'D:\\Output'}};
const draft=()=>({model:'Qwen3-TTS-12Hz-1.7B-CustomVoice',language:'English',cast:[{id:'narrator',name:'Narrator',speaker:'ryan',instruct:'Calmly'},{id:'guest',name:'Guest',speaker:'aiden',instruct:'With surprise'}],lines:[{id:'line1',castId:'narrator',text:'The last train has gone.',pause:.4},{id:'line2',castId:'guest',text:'Then why are the lights still on?',pause:.8}],seed:13,format:'flac',folder:'',background:null});
async function until(predicate){for(let i=0;i<150;i++){if(predicate())return;await pause(10);}assert.fail('Radio UI did not settle');}
async function fixture(t,{saved,savedRegions,offline=false,aiReady=true,storageAvailable=true,pollMs=100000,fetchOverride,empty=false,workStore}={}){
  setLocale('en');
  const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost:4173',pretendToBeVisual:true}),original={};
  for(const key of ['document','window','AbortController','DOMException','CustomEvent']){original[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  // Existing authoring tests start with a legacy work; empty fixtures exercise deliberate entry.
  const initial=saved || (!empty ? {draft:restoreRadioDraft()} : null);
  const store=new Map(initial ? [['awiw.composer.radio.v1',JSON.stringify(initial)]] : []),calls=[],moves=[],workflows=[],toasts=[];
  if(savedRegions)store.set('awiw.composer.radio.regions.v1',JSON.stringify(savedRegions));
  let jobs=[],catalog=structuredClone(baseCatalog),environments=[{id:'env',name:'My Comfy'}],aiRun=null,audio=[];
  const fetcher=async(url,options={})=>{
    const body=options.body ? JSON.parse(options.body) : undefined;calls.push({url,body});
    if(fetchOverride){const response=await fetchOverride(url,options);if(response)return response;}
    if(url==='/api/radio/ai/status')return json({assistantVersion:2,kinds:['ideas','script','polish','performance'],runtime:{ready:aiReady},runs:aiRun ? [aiRun] : []});
    if(url==='/api/radio/ai/runs' && body){aiRun={id:'ai1',status:'running'};return json(aiRun,202);}
    if(url==='/api/radio/ai/runs/ai1/cancel'){aiRun={...aiRun,status:'canceled'};return json(aiRun);}
    if(url.startsWith('/api/radio/ai/runs/'))return json(aiRun);
    if(url.startsWith('/api/gallery/images?'))return json({items:audio});
    if(url.startsWith('/api/gallery/images/')){const id=decodeURIComponent(url.split('/').at(-1)),asset=audio.find(item=>item.id===id);return asset ? json({...asset,availability:asset.availability || 'available'}) : json({error:{message:'Background audio unavailable'}},404);}
    if(url==='/api/comfy/environments')return json({items:environments});
    if(url.endsWith('/catalog'))return offline ? json({error:{message:'ComfyUI is offline.'}},409) : json(catalog);
    if(url.endsWith('/jobs'))return json({items:jobs.map(({graph,...rest})=>rest)});
    if(url.includes('/jobs/'))return json(jobs.find(job=>url.endsWith('/'+job.promptId)));
    if(url.endsWith('/generate')){const job={promptId:'radio1',status:'queued',name:body.name,settings:body.settings,graph:{nodes:[{id:1,type:'AWIWRadioSpeech'}],links:[]},files:[]};jobs=[job,...jobs];return json({job,prompt_id:job.promptId},202);}
    if(url.endsWith('/cancel')){jobs.find(job=>job.promptId===body.promptId).status='canceled';return json({requested:true});}
    if(url.endsWith('/runtime/start'))return json({runtime:{state:'starting'}},202);
    if(url.endsWith('/memory/release'))return json({requested:true});
    throw new Error('Unexpected Radio request '+url);
  };
  const root=dom.window.document.querySelector('#root'),client=createRadioComposer({fetcher,storage:storageAvailable ? {getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)} : null,workStore,navigate:(...args)=>moves.push(args),openWorkflow:value=>workflows.push(value),toast:value=>toasts.push(value),pollMs});
  client.mount(root);
  t.after(()=>{client.unmount();dom.window.close();for(const key of Object.keys(original))if(original[key])Object.defineProperty(globalThis,key,original[key]);else delete globalThis[key];setLocale('en');});
  const input=(selector,value)=>{const field=root.querySelector(selector);assert.ok(field,selector);if(field.type==='checkbox')field.checked=value;else field.value=value;field.dispatchEvent(new dom.window.Event(field.tagName==='SELECT' || field.type==='checkbox' ? 'change' : 'input',{bubbles:true}));return field;};
  const click=(action,value)=>{const control=[...root.querySelectorAll(`[data-cr-action="${action}"]${action==='toggle-region'?'.composer-region-collapse':''}`)].find(item=>value===undefined || item.dataset.value===value);assert.ok(control,action);control.click();};
  await until(()=>!root.querySelector('[data-composer-workbar] [data-work-action=new]').disabled);
  if(!empty && root.querySelector('.cr-scroll').hidden)root.querySelector('[data-composer-start=radio] [data-work-action=new]').click();
  if(!empty)await until(()=>!root.querySelector('[data-cr-action=refresh]').disabled && !root.textContent.includes('Checking local writing') && root.querySelector('.cr-scroll').hidden===false);
  return {client,root,dom,store,fetcher,calls,moves,workflows,toasts,input,click,setJobs:value=>{jobs=value;},setRun:value=>{aiRun=value;},setAudio:value=>{audio=value;},setCatalog:value=>{catalog=value;},setEnvironments:value=>{environments=value;},get jobs(){return jobs;}};
}

const radioWorks=f=>JSON.parse(f.store.get('awiw.composer.works.radio.v1')).state;
const executionBinding=(environmentId,identity)=>({adapterId:'comfy',registryId:'registry',environmentId,identity});

test('Experimental Radio displays the development hold before a work is opened without creating or changing work',async t=>{
  const f=await fixture(t,{empty:true}),heading=f.root.querySelector('.cr-studio-heading');
  assert.match(heading.textContent,/Experimental.*development on hold/);
  assert.match(heading.textContent,/Saved work, voice previews and manual editing remain available/);
  assert.equal(heading.closest('.cr-scroll'),null);
  assert.equal(f.root.querySelector('.cr-scroll').hidden,true);
  assert.equal(f.calls.length,0);
  assert.equal(f.store.has('awiw.composer.radio.v1'),false);
});

test('voice audition snapshots one cast voice without changing the episode draft, selected result, history or Assets',async t=>{
  const original=draft();original.background={assetId:'bg',volumeDb:-18,loop:true};original.folder='MyEpisode';
  const episode={promptId:'episode',origin:'composer-radio',status:'complete',outputsFinalized:true,name:'Full episode',settings:draft(),files:[{filename:'episode.flac',type:'output',url:'/api/comfy/environments/env/output?promptId=episode&index=0'}]};
  let preview={promptId:'voice',origin:'composer-radio-preview',purpose:'voice-preview',status:'queued',files:[]};
  const f=await fixture(t,{saved:{draft:original,environmentId:'env',jobIds:['episode'],selectedJobId:'episode'},pollMs:20,fetchOverride:async(url,options)=>{
    if(url.endsWith('/radio/voice-previews')&&options.body)return json({job:preview},202);
    if(url.endsWith('/radio/voice-previews/voice'))return json(preview);
    if(url.endsWith('/radio/jobs'))return json({items:[episode]});
    if(url.endsWith('/radio/jobs/episode'))return json(episode);
  }});
  await until(()=>f.root.querySelector('[data-cr-preview] audio'));
  f.input('[data-cr-voice-text]','A short audition, without changing our dialogue.');f.click('voice-preview','guest');
  await until(()=>f.calls.some(call=>call.url.endsWith('/radio/voice-previews')&&call.body));
  const input=f.calls.find(call=>call.url.endsWith('/radio/voice-previews')&&call.body).body;
  assert.deepEqual(input.character,original.cast[1]);assert.equal(input.model,original.model);assert.equal(input.language,original.language);assert.equal(input.seed,original.seed);assert.equal(input.text,'A short audition, without changing our dialogue.');
  assert.equal(Object.hasOwn(input,'background'),false);assert.equal(Object.hasOwn(input,'folder'),false);
  assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);assert.match(f.root.querySelector('[data-cr-generate-reason]').textContent,/Voice preview in progress/);
  let saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.deepEqual(saved.draft,original);assert.deepEqual(saved.jobIds,['episode']);assert.equal(saved.selectedJobId,'episode');
  assert.match(f.root.querySelector('[data-cr-preview] audio').getAttribute('src'),/promptId=episode/);
  preview={...preview,status:'complete',outputsFinalized:true,files:[{filename:'voice.flac',type:'temp',url:'/api/comfy/environments/env/output?promptId=voice&index=0'}]};
  await until(()=>f.root.querySelector('[data-cr-voice-audio] audio'));
  const audio=f.root.querySelector('[data-cr-voice-audio] audio');assert.equal(audio.autoplay,false);assert.equal(audio.hasAttribute('autoplay'),false);
  assert.match(f.root.querySelector('[data-cr-voice-status]').textContent,/Guest.*aiden.*Complete/);assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);
  f.input('[data-cr-cast-field=speaker][data-id=guest]','sohee');
  assert.match(f.root.querySelector('[data-cr-voice-status]').textContent,/Guest.*aiden/,'result keeps the actual auditioned voice rather than adopting later settings');
  assert.match(f.root.querySelector('[data-cr-voice-status]').textContent,/Preview from previous settings/);
  f.input('[data-cr-cast-field=speaker][data-id=guest]','aiden');
  f.input('[data-cr-cast-field=instruct][data-id=guest]','Whispering');
  assert.match(f.root.querySelector('[data-cr-voice-status]').textContent,/Preview from previous settings/);
  f.input('[data-cr-cast-field=instruct][data-id=guest]',original.cast[1].instruct);
  assert.doesNotMatch(f.root.querySelector('[data-cr-voice-status]').textContent,/Preview from previous settings/);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url.endsWith('/asset')),false);
  saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.deepEqual(saved.draft.lines,original.lines);assert.deepEqual(saved.jobIds,['episode']);
});

test('voice auditions remain available before writing an episode and cancel only their own job',async t=>{
  const initial={...draft(),lines:[]};let preview={promptId:'voice',status:'running',progress:{node:{value:1,max:3}},files:[]};
  const f=await fixture(t,{saved:{draft:initial},pollMs:20,fetchOverride:async(url,options)=>{
    if(url.endsWith('/radio/voice-previews')&&options.body)return json({job:preview},202);
    if(url.endsWith('/radio/voice-previews/voice'))return json(preview);
    if(url.endsWith('/cancel')){assert.deepEqual(JSON.parse(options.body),{promptId:'voice'});preview={...preview,status:'canceled'};return json({requested:true});}
  }});
  assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);assert.equal(f.root.querySelector('[data-cr-action=voice-preview]').disabled,false);
  f.click('voice-preview','narrator');await until(()=>!f.root.querySelector('[data-cr-action=voice-stop]').hidden);
  await until(()=>f.root.querySelector('[data-cr-voice-status]').textContent.includes('33%'));
  f.click('voice-stop');await until(()=>f.root.querySelector('[data-cr-voice-status]').textContent.includes('Canceled'));
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,initial);assert.equal(f.root.querySelector('[data-cr-voice-audio] audio'),null);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/cancel')).length,1);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('voice audition failure and missing setup remain local, and completed preview receipts are cleared for duplicate and new works',async t=>{
  const initial=draft();const f=await fixture(t,{saved:{draft:initial},fetchOverride:async(url,options)=>url.endsWith('/radio/voice-previews')&&options.body?json({error:{message:'Speech worker unavailable'}},409):undefined});
  f.click('voice-preview','narrator');await until(()=>f.root.querySelector('[data-cr-voice-status]').textContent==='Speech worker unavailable');
  assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);assert.equal(f.root.querySelector('[data-cr-voice-audio] audio'),null);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,initial);
  f.setCatalog({...baseCatalog,ready:false,models:[],reason:'Set up the speech model first.',reasonCode:'radioModel'});f.click('refresh');await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-cr-action=voice-preview]').disabled,true);assert.equal(f.calls.filter(call=>call.url.endsWith('/radio/voice-previews')&&call.body).length,1);
});

test('saved audition receipt recovers after remount and cannot become another work or an episode result',async t=>{
  const input={requestId:'old-preview',environmentId:'env',promptId:'voice',characterName:'Original voice',speaker:'ryan'};
  const preview={promptId:'voice',previewRequestId:'old-preview',status:'complete',outputsFinalized:true,files:[{filename:'voice.flac',type:'temp',url:'/api/comfy/environments/env/output?promptId=voice&index=0'}]};
  const f=await fixture(t,{saved:{draft:draft(),voicePreview:{text:'Saved audition sentence.',receipt:input}},fetchOverride:async url=>url.endsWith('/radio/voice-previews/voice')?json(preview):undefined});
  await until(()=>f.root.querySelector('[data-cr-voice-audio] audio'));assert.match(f.root.querySelector('[data-cr-voice-status]').textContent,/Original voice.*ryan/);assert.equal(f.root.querySelector('[data-cr-preview] audio'),null);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).jobIds,[]);
  f.root.querySelector('[data-work-action=duplicate]').click();await until(()=>JSON.parse(f.store.get('awiw.composer.radio.v1')).voicePreview.receipt===null);
  assert.equal(f.root.querySelector('[data-cr-voice-audio] audio'),null);assert.equal(f.root.querySelector('[data-cr-voice-text]').value,'Saved audition sentence.');
  f.root.querySelector('[data-work-action=new]').click();await until(()=>f.root.querySelector('[data-cr-line-field=text]')===null);assert.equal(JSON.parse(f.store.get('awiw.composer.radio.v1')).voicePreview.receipt,null);assert.equal(f.root.querySelector('[data-cr-voice-audio] audio'),null);
});

test('unknown audition admission recovers by the same request after an explicit check, without silently retrying or locking the work forever',async t=>{
  let accepted=false,firstInput;
  const preview={promptId:'voice',status:'queued',files:[]};
  const f=await fixture(t,{saved:{draft:draft()},pollMs:20,fetchOverride:async(url,options)=>{
    if(url.endsWith('/radio/voice-previews')&&options.body){const input=JSON.parse(options.body);if(!firstInput){firstInput=input;throw new TypeError('Network request failed');}assert.deepEqual(input,firstInput,'manual recovery must reuse the exact admitted request, not current edits');accepted=true;return json({job:preview},202);}
    if(url.endsWith('/radio/voice-previews'))return json({items:[]});
    if(url.endsWith('/radio/voice-previews/voice'))return json(preview);
  }});
  const work=radioWorks(f).currentWorkId;
  f.click('voice-preview','guest');await until(()=>!f.root.querySelector('[data-cr-action=voice-reconnect]').hidden);
  f.input('[data-cr-voice-text]','A later edit must not change the recovered request.');
  f.root.querySelector('[data-work-action=new]').click();await pause(30);assert.equal(radioWorks(f).currentWorkId,work);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/radio/voice-previews')&&call.body).length,1,'automatic polling only reads');
  f.click('voice-reconnect');await until(()=>accepted);await until(()=>!f.root.querySelector('[data-cr-action=voice-stop]').hidden);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/radio/voice-previews')&&call.body).length,2);assert.equal(JSON.parse(f.store.get('awiw.composer.radio.v1')).voicePreview.receipt.requestId,firstInput.requestId);
});

test('a lost audition response recovers its existing request without submitting twice',async t=>{
  let accepted;
  const f=await fixture(t,{saved:{draft:draft()},pollMs:20,fetchOverride:async(url,options)=>{
    if(url.endsWith('/radio/voice-previews')&&options.body){const input=JSON.parse(options.body);accepted={promptId:'voice',previewRequestId:input.requestId,status:'complete',outputsFinalized:true,files:[{filename:'voice.flac',type:'temp',url:'/api/comfy/environments/env/output?promptId=voice&index=0'}]};throw new TypeError('Response lost');}
    if(url.endsWith('/radio/voice-previews'))return json({items:accepted?[accepted]:[]});
    if(url.endsWith('/radio/voice-previews/voice'))return json(accepted);
  }});
  f.click('voice-preview','narrator');await until(()=>f.root.querySelector('[data-cr-voice-audio] audio'));
  assert.equal(f.calls.filter(call=>call.url.endsWith('/radio/voice-previews')&&call.body).length,1);assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).jobIds,[]);
});

test('late audition acknowledgements cannot attach audio or mutate the authoring after unmount',async t=>{
  let release;const initial=draft(),f=await fixture(t,{saved:{draft:initial},fetchOverride:async(url,options)=>{
    if(url.endsWith('/radio/voice-previews')&&options.body)return new Promise(resolve=>{release=()=>resolve(json({job:{promptId:'late-voice',status:'complete',files:[{filename:'voice.flac',type:'temp',url:'/api/comfy/environments/env/output?promptId=late-voice&index=0'}]}},202));});
  }});
  f.click('voice-preview','guest');await until(()=>release);const before=JSON.parse(f.store.get('awiw.composer.radio.v1'));
  f.client.unmount();release();await pause(20);
  const after=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.deepEqual(after.draft,initial);assert.deepEqual(after.jobIds,before.jobIds);assert.equal(after.selectedJobId,before.selectedJobId);assert.equal(after.voicePreview.receipt.promptId,undefined);assert.equal(f.root.querySelector('[data-cr-voice-audio] audio'),null);
});

test('Radio setup opens the exact TTS bundle for its environment while keeping the authored episode',async t=>{
  const f=await fixture(t,{saved:{environmentId:'env',draft:draft()}});
  const authored=f.root.querySelector('[data-cr-line-field=text][data-id=line1]').value;
  f.click('hub');
  assert.deepEqual(f.moves.at(-1),['comfy','model-hub?environmentId=env&bundle=qwen3-tts-custom-voice&returnTo=director%2Fradio']);
  assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line1]').value,authored);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Radio shared AI setup preserves Korean dialogue and cast, stays on this work and rechecks readiness on close',async t=>{
  const settings=draft();settings.language='Korean';settings.cast[0].name='해설';settings.cast[1].name='여행자';settings.lines[0].text='마지막 기차가 떠났어요.';settings.lines[1].text='그런데 왜 불이 아직 켜져 있죠?';
  let ready=false;
  const f=await fixture(t,{saved:{environmentId:'env',draft:settings},aiReady:false,fetchOverride:async url=>{
    if(url==='/api/radio/ai/status')return json({assistantVersion:2,kinds:['ideas','script','polish','performance'],runtime:{ready},runs:[]});
    if(url==='/api/prompts/ai/status')return json({runtime:{ready:false,status:'not-prepared',supported:true,models:[]},runs:[],activeRun:null});
  }});
  f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  f.dom.window.HTMLDialogElement.prototype.close=function(){if(this.open){this.open=false;this.dispatchEvent(new f.dom.window.Event('close'));}};
  const line=f.root.querySelector('[data-cr-line-field=text][data-id=line1]'),cast=[...f.root.querySelectorAll('[data-cr-cast-field]')].map(field=>[field.dataset.id,field.dataset.crCastField,field.value]);
  const before=JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,checks=f.calls.filter(call=>call.url==='/api/radio/ai/status').length,moves=f.moves.length;
  f.click('ai-setup');await until(()=>f.dom.window.document.querySelector('[data-composer-ai-setup] [data-p-ai-dialog=settings]')?.open);
  assert.equal(f.moves.length,moves);assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line1]'),line);assert.equal(line.value,'마지막 기차가 떠났어요.');
  assert.deepEqual([...f.root.querySelectorAll('[data-cr-cast-field]')].map(field=>[field.dataset.id,field.dataset.crCastField,field.value]),cast);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,before);
  assert.equal(f.calls.some(call=>call.body!==undefined),false);
  ready=true;f.dom.window.document.querySelector('[data-composer-ai-setup] [data-p-ai-action=close-dialog]').click();
  await until(()=>f.calls.filter(call=>call.url==='/api/radio/ai/status').length>checks&&!f.root.querySelector('[data-cr-action=ai-ideas]').disabled);
  assert.equal(f.dom.window.document.querySelector('[data-composer-ai-setup]'),null);assert.equal(f.moves.length,moves);assert.equal(line.value,'마지막 기차가 떠났어요.');assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,before);
});

test('Radio opens the completed audio in Assets using its original job owner while retaining later script edits and playback',async t=>{
  const settings=draft(),receipt={assetId:'radio-asset',path:'D:\\OldOutput\\AWIW\\Radio\\episode.flac',environmentId:'old',promptId:'episode',fileIndex:0};
  const job={promptId:'episode',status:'complete',outputsFinalized:true,name:'Original episode',settings:structuredClone(settings),graph:{nodes:[],links:[]},files:[{filename:'episode.flac',subfolder:'AWIW/Radio',type:'output',url:'/api/comfy/environments/old/output?promptId=episode&index=0'}]};
  let release;
  const f=await fixture(t,{saved:{environmentId:'new',draft:settings,jobIds:['episode'],selectedJobId:'episode',jobEnvironments:{episode:'old'}},fetchOverride:async(url)=>{
    if(url==='/api/comfy/environments')return json({items:[{id:'old',currentForNewWork:false,runtimeState:'offline'},{id:'new',currentForNewWork:true,runtimeState:'ready'}]});
    if(url.endsWith('/radio/jobs'))return json({items:url.includes('/old/')?[job]:[]});
    if(url==='/api/comfy/environments/old/radio/jobs/episode/asset')return new Promise(resolve=>{release=()=>resolve(json(receipt));});
    if(url==='/api/comfy/environments/old/radio/jobs/episode')return json(job);
  }});
  await until(()=>f.root.querySelector('[data-cr-action=show-asset]'));
  const player=f.root.querySelector('audio');f.input('[data-cr-line-field=text][data-id=line1]','A later unsaved script edit.');
  assert.match(f.root.querySelector('[data-cr-result-location]').textContent,/AWIW\/Radio\/episode.flac/);
  f.click('show-asset');await until(()=>release);assert.equal(f.root.querySelector('[data-cr-action=show-asset]').disabled,true);
  f.click('show-asset');assert.equal(f.calls.filter(call=>call.url.endsWith('/asset')).length,1);
  release();await until(()=>f.moves.some(([category,route])=>category==='assets'&&route==='music?asset=radio-asset'));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/asset')).body,{fileIndex:0});
  assert.equal(f.root.querySelector('audio'),player);assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line1]').value,'A later unsaved script edit.');
  assert.match(f.root.querySelector('[data-cr-result-location]').textContent,/OldOutput/);assert.deepEqual(job.settings,settings);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Radio asset-link failure leaves its saved audio playable and can be retried without generating again',async t=>{
  const job={promptId:'episode',status:'complete',name:'Saved episode',settings:draft(),graph:{nodes:[],links:[]},assetRegistrations:{0:{status:'failed',error:'Catalog temporarily unavailable'}},files:[{filename:'episode.flac',url:'/api/comfy/environments/env/output?promptId=episode&index=0'}]};
  let attempts=0;
  const f=await fixture(t,{saved:{environmentId:'env',draft:draft(),jobIds:['episode'],selectedJobId:'episode'},fetchOverride:async(url)=>{
    if(url.endsWith('/radio/jobs'))return json({items:[job]});
    if(url.endsWith('/radio/jobs/episode/asset'))return ++attempts===1?json({error:{message:'Output folder is offline'}},409):json({assetId:'retried',path:'D:\\Output\\episode.flac'});
    if(url.endsWith('/radio/jobs/episode'))return json(job);
  }});
  await until(()=>f.root.querySelector('[data-cr-action=show-asset]'));const player=f.root.querySelector('audio');
  assert.match(f.root.querySelector('[data-cr-result-error]').textContent,/audio is saved.*Catalog temporarily unavailable/i);
  f.click('show-asset');await until(()=>f.root.querySelector('[data-cr-action=show-asset]').disabled===false&&attempts===1);
  assert.match(f.root.querySelector('[data-cr-result-error]').textContent,/audio is saved.*Output folder is offline/i);assert.equal(f.root.querySelector('audio'),player);
  assert.equal(f.moves.length,0);f.click('show-asset');await until(()=>f.moves.some(([category,route])=>category==='assets'&&route==='music?asset=retried'));
  assert.equal(attempts,2);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);assert.equal(f.root.querySelector('[data-cr-result-error]').hidden,true);
});

test('a delayed Radio asset receipt cannot navigate away after another completed episode is selected',async t=>{
  const jobs=['first','second'].map(promptId=>({promptId,status:'complete',settings:draft(),graph:{nodes:[],links:[]},files:[{filename:promptId+'.flac',url:`/api/comfy/environments/env/output?promptId=${promptId}&index=0`}]}));let release;
  const f=await fixture(t,{saved:{environmentId:'env',draft:draft(),jobIds:['first','second'],selectedJobId:'first'},fetchOverride:async(url)=>{
    if(url.endsWith('/radio/jobs'))return json({items:jobs});
    if(url.endsWith('/radio/jobs/first/asset'))return new Promise(resolve=>{release=()=>resolve(json({assetId:'first-asset',path:'D:\\Output\\first.flac'}));});
    if(url.includes('/radio/jobs/'))return json(jobs.find(job=>url.endsWith('/'+job.promptId)));
  }});
  await until(()=>f.root.querySelector('[data-cr-action=show-asset]'));f.click('show-asset');await until(()=>release);
  f.click('select','second');await until(()=>f.root.querySelector('audio')?.getAttribute('src')===jobs[1].files[0].url);
  release();await until(()=>f.root.querySelector('[data-cr-action=show-asset]').disabled===false);
  assert.equal(f.moves.length,0);assert.equal(f.root.querySelector('audio').getAttribute('src'),jobs[1].files[0].url);
  assert.equal(f.root.querySelector('[data-cr-result-error]').hidden,true);
});

test('Radio uses the selected installation for new generation while earlier episodes retain their own result routes',async t=>{
  const oldBinding=executionBinding('old','old-install'),newBinding=executionBinding('new','new-install');let oldJobs=[],newJobs=[];
  const f=await fixture(t,{saved:{environmentId:'old',executionBinding:oldBinding,draft:draft()},fetchOverride:async(url,options)=>{
    if(url.endsWith('/radio/jobs'))return json({items:url.includes('/old/')?oldJobs:newJobs});
    if(url.endsWith('/radio/generate')){const environmentId=url.includes('/old/')?'old':'new',job={promptId:environmentId+'-episode',name:'Saved episode',status:'complete',settings:JSON.parse(options.body).settings,files:[{filename:'episode.flac',url:`/api/comfy/environments/${environmentId}/output?promptId=${environmentId}-episode&index=0`}],graph:{nodes:[],links:[]}};(environmentId==='old'?oldJobs:newJobs).push(job);return json({job},202);}
    if(url.includes('/radio/jobs/'))return json([...oldJobs,...newJobs].find(job=>url.endsWith('/'+job.promptId)));
  }});
  f.setEnvironments([{id:'old',defaultForNewWork:true,executionBinding:oldBinding}]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled);
  f.root.querySelector('[data-cr-generate]').click();await until(()=>f.root.querySelector('audio')&&radioWorks(f).items[0].snapshot.jobIds.includes('old-episode'));
  f.setEnvironments([{id:'old',defaultForNewWork:true,currentForNewWork:false,runtimeState:'offline',executionBinding:oldBinding},{id:'new',defaultForNewWork:false,currentForNewWork:true,runtimeState:'ready',executionBinding:newBinding}]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled&&JSON.parse(f.store.get('awiw.composer.radio.v1')).environmentId==='new');
  assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line1]').value,draft().lines[0].text);assert.equal(f.root.querySelector('audio').getAttribute('src'),oldJobs[0].files[0].url);
  f.click('workflow');assert.equal(f.workflows.at(-1).environmentId,'old');f.root.querySelector('[data-cr-generate]').click();await until(()=>newJobs.length===1);
  const request=f.calls.find(call=>call.url==='/api/comfy/environments/new/radio/generate');assert.deepEqual(request.body.executionBinding,newBinding);await until(()=>radioWorks(f).items[0].snapshot.jobIds.includes('new-episode'));assert.deepEqual(radioWorks(f).items[0].snapshot.jobEnvironments,{'old-episode':'old','new-episode':'new'});
});

test('Radio discovers an externally started runtime while preserving the dialogue draft',async t=>{
  let online=false;const f=await fixture(t,{saved:{draft:draft()},pollMs:25,fetchOverride:async url=>url.endsWith('/catalog')?(online?json(baseCatalog):json({error:{message:'Runtime offline'}},409)):undefined});
  assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);online=true;await until(()=>f.root.querySelector('[data-cr-generate]').disabled===false);assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line1]').value,draft().lines[0].text);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Radio retains active job ownership when its environment history is temporarily unavailable',async t=>{
  let failure=0;const f=await fixture(t,{saved:{draft:draft()},fetchOverride:async url=>url==='/api/comfy/environments/env/radio/jobs'&&failure?(failure===1?json({error:{message:'History unavailable'}},503):json({items:[],error:'Connection unavailable'})):undefined});
  f.root.querySelector('[data-cr-generate]').click();await until(()=>f.jobs.length===1&&f.root.querySelector('[data-work-action=close]').disabled);
  f.setEnvironments([{id:'env',defaultForNewWork:false},{id:'new',defaultForNewWork:true}]);
  for(failure=1;failure<=2;failure++){f.click('refresh');await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled);assert.equal(JSON.parse(f.store.get('awiw.composer.radio.v1')).environmentId,'env');assert.equal(f.root.querySelector('[data-work-action=close]').disabled,true);assert.ok(f.root.querySelector('[data-cr-action=select][data-value=radio1]'));}
  failure=0;f.jobs[0].status='complete';f.click('refresh');await until(()=>!f.root.querySelector('[data-work-action=close]').disabled);f.click('refresh');await until(()=>JSON.parse(f.store.get('awiw.composer.radio.v1')).environmentId==='new');
});
async function radioWorkAction(f,action,id){const control=[...f.root.querySelectorAll(`[data-work-action="${action}"]`)].find(node=>id===undefined||node.dataset.workId===id);assert.ok(control,action);assert.equal(control.disabled,false,action);control.click();await pause(0);await until(()=>!f.root.querySelector('[data-work-action=new]').disabled);}
function supportRadioWorkDialogs(f){const prototype=f.dom.window.HTMLDialogElement.prototype;prototype.showModal=function(){this.setAttribute('open','');};prototype.close=function(){this.removeAttribute('open');};}

test('Radio starts empty, retains closed drafts across remount, and restores inputs only after deliberate open or new',async t=>{
  const f=await fixture(t,{empty:true});supportRadioWorkDialogs(f);
  assert.equal(f.root.querySelector('[data-cr-start]').hidden,false);assert.equal(f.root.querySelector('[data-composer-start=radio] strong').textContent,'Create a radio drama');assert.equal(f.root.querySelector('.cr-scroll').hidden,true);assert.equal(f.root.querySelector('[data-composer-execution]').hidden,true);assert.deepEqual(radioWorks(f).openIds,[]);assert.equal(f.calls.length,0);assert.equal(f.store.has('awiw.composer.radio.v1'),false);
  assert.equal(f.root.querySelector('[data-cr-start] [data-work-action=save]'),null);
  f.root.querySelector('[data-composer-start=radio] [data-work-action=new]').click();await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled && f.root.querySelector('[data-cr-start]').hidden);
  const first=radioWorks(f).activeId;f.input('[data-cr-author=title]','A closed episode');f.input('[data-cr-author=premise]','Preserve the station');f.click('add-line');f.input('[data-cr-line-field=text]','Keep this exact dialogue.');
  const before=f.store.get('awiw.composer.radio.v1'),snapshot=structuredClone(radioWorks(f).items[0].snapshot);await radioWorkAction(f,'close',first);
  f.input('[data-cr-author=title]','Hidden input');f.click('add-line');f.root.querySelector('[data-cr-generate]').click();await pause(0);assert.equal(f.store.get('awiw.composer.radio.v1'),before);assert.deepEqual(radioWorks(f).items[0].snapshot,snapshot);assert.equal(f.root.querySelector('.cr-scroll').hidden,true);assert.equal(f.root.querySelector('[data-composer-execution]').hidden,true);
  f.client.unmount();const reopened=createRadioComposer({fetcher:f.fetcher,storage:{getItem:key=>f.store.get(key),setItem:(key,value)=>f.store.set(key,value)},pollMs:100000});t.after(()=>reopened.unmount());reopened.mount(f.root);await until(()=>!f.root.querySelector('[data-composer-workbar] [data-work-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-cr-start]').hidden,false);assert.deepEqual(radioWorks(f).openIds,[]);assert.equal(radioWorks(f).activeId,'');assert.equal(f.store.get('awiw.composer.radio.v1'),before);
  f.root.querySelector('[data-composer-start=radio] [data-work-action=open]').click();await radioWorkAction(f,'choose',first);assert.equal(f.root.querySelector('[data-cr-author=title]').value,snapshot.title);assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,snapshot.draft.lines[0].text);assert.equal(f.root.querySelector('.cr-scroll').hidden,false);assert.equal(f.root.querySelector('[data-composer-execution]').hidden,false);
  await radioWorkAction(f,'close',first);await radioWorkAction(f,'new');assert.equal(radioWorks(f).items.length,2);assert.equal(f.root.querySelector('[data-cr-author=title]').value,'');assert.equal(f.root.querySelectorAll('[data-cr-line]').length,0);assert.deepEqual(radioWorks(f).items.find(item=>item.id===first).snapshot,snapshot);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Radio empty asset handoff creates a work and active generation protects its originating script',async t=>{
  const f=await fixture(t,{empty:true}),settings=draft(),copy=structuredClone(settings);f.client.unmount();assert.equal(f.client.openAsset({settings,title:'From Assets',environmentId:'env'}),true);assert.deepEqual(radioWorks(f).openIds,[]);assert.deepEqual(f.moves.at(-1),['director','radio']);f.client.mount(f.root);await until(()=>radioWorks(f).openIds.length===1 && !f.root.querySelector('[data-cr-action=refresh]').disabled);
  assert.equal(radioWorks(f).items.length,1);assert.equal(f.root.querySelector('[data-cr-author=title]').value,'From Assets');assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line1]').value,settings.lines[0].text);assert.deepEqual(settings,copy);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.root.querySelector('[data-cr-generate]').click();await until(()=>f.jobs.length===1);const before=f.store.get('awiw.composer.radio.v1');assert.equal(f.client.openAsset({settings:{...settings,lines:[]},title:'Replacement'}),false);assert.equal(f.store.get('awiw.composer.radio.v1'),before);assert.equal(f.root.querySelector('[data-cr-author=title]').value,'From Assets');assert.equal(radioWorks(f).items.length,1);
});

test('Radio closing the last work ignores delayed writing status and hidden suggestion actions',async t=>{
  let delay=false,release;
  const f=await fixture(t,{saved:{draft:draft(),title:'Exact episode',premise:'Exact premise'},fetchOverride:async url=>{if(url==='/api/radio/ai/status' && delay)return new Promise(resolve=>{release=resolve;});}});
  delay=true;f.click('ai-refresh');await until(()=>release);const first=radioWorks(f).activeId;await radioWorkAction(f,'close',first);const before=f.store.get('awiw.composer.radio.v1'),snapshot=structuredClone(radioWorks(f).items[0].snapshot);
  release(json({assistantVersion:2,runtime:{ready:true,models:[{id:'stale_writer',name:'Stale writer',installed:true}]},runs:[{id:'stale',status:'complete',kind:'ideas',candidates:[{id:'stale1',premise:'Replacement',cast:draft().cast}]}]}));await pause(30);
  const control=f.root.ownerDocument.createElement('button');control.dataset.crAction='ai-use';control.dataset.value='stale1';f.root.querySelector('[data-cr-ai]').append(control);control.click();
  assert.equal(f.store.get('awiw.composer.radio.v1'),before);assert.deepEqual(radioWorks(f).items[0].snapshot,snapshot);assert.equal(f.root.querySelector('[data-cr-start]').hidden,false);assert.deepEqual(radioWorks(f).openIds,[]);
});

test('Radio retains an empty asset handoff until closed-work conflict recovery finishes',async t=>{
  let remote={revision:0,state:{items:[],openIds:[],activeId:''}},conflict=false,recovering=false,release;
  const workStore={load:async()=>recovering?new Promise(resolve=>{release=resolve;}):structuredClone(remote),save:async(kind,value)=>{if(conflict){conflict=false;recovering=true;remote.revision++;throw Object.assign(new Error('Changed elsewhere'),{status:409});}remote={revision:value.revision+1,state:structuredClone(value.state)};return structuredClone(remote);}};
  const f=await fixture(t,{empty:true,workStore});await radioWorkAction(f,'new');f.input('[data-cr-author=title]','Closed original');f.click('add-line');f.input('[data-cr-line-field=text]','Keep the old dialogue.');
  f.root.querySelector('[data-work-action=save]').click();await until(()=>remote.state.items.find(item=>item.id===radioWorks(f).activeId)?.saveKind==='manual' && f.root.querySelector('[data-work-action=save]').dataset.phase==='saved');const first=radioWorks(f).activeId,snapshot=structuredClone(radioWorks(f).items[0].snapshot);
  conflict=true;f.root.querySelector(`[data-work-action=close][data-work-id="${first}"]`).click();await until(()=>release);
  assert.equal(f.client.openAsset({settings:draft(),title:'Incoming episode'}),true);assert.equal(radioWorks(f).activeId,'');assert.equal(radioWorks(f).items.length,1);
  recovering=false;release(structuredClone(remote));await until(()=>radioWorks(f).items.length===2 && f.root.querySelector('[data-cr-author=title]').value==='Incoming episode' && !f.root.querySelector('[data-composer-workbar] [data-work-action=new]').disabled);
  assert.deepEqual(radioWorks(f).items.find(item=>item.id===first).snapshot,snapshot);assert.equal(radioWorks(f).openIds.length,1);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Radio empty start keeps save failure details and retries without reopening the closed script',async t=>{
  let failing=true,remote={revision:0,state:{items:[],openIds:[],activeId:''}};
  const workStore={load:async()=>structuredClone(remote),save:async(kind,value)=>{if(failing)throw new Error('Saved script is unavailable');remote={revision:value.revision+1,state:structuredClone(value.state)};return structuredClone(remote);}};
  const f=await fixture(t,{saved:{draft:draft(),title:'Preserved episode'},workStore});supportRadioWorkDialogs(f);const first=radioWorks(f).activeId;await radioWorkAction(f,'close',first);const before=f.store.get('awiw.composer.radio.v1');
  const status=f.root.querySelector('[data-cr-start] [data-work-save-status]');assert.equal(status.hidden,false);assert.equal(f.root.querySelector('[data-cr-start] [data-work-action=save]'),null);status.click();const dialog=f.root.querySelector('[data-work-recovery]');assert.equal(dialog.open,true);assert.match(dialog.textContent,/Saved script is unavailable/);
  failing=false;dialog.querySelector('[data-work-action=retry]').click();await until(()=>f.root.querySelector('[data-cr-start] [data-work-save-status]').hidden);assert.deepEqual(remote.state.openIds,[]);assert.equal(remote.state.items[0].snapshot.title,'Preserved episode');assert.equal(f.store.get('awiw.composer.radio.v1'),before);
});

test('Radio named works preserve script metadata, background references and AI settings through duplicate, close, reopen and fresh recovery',async t=>{
  const initial={...draft(),background:{assetId:'rain',volumeDb:-27,loop:false},cast:draft().cast.map(character=>({...character,role:character.id==='narrator'?'narrator':'character'})),lines:draft().lines.map(line=>({...line,note:'The platform is empty.',instruct:'Speak gently.'}))};
  const f=await fixture(t,{saved:{draft:initial,title:'The last train',premise:'A guest waits',targetSeconds:120,backgroundName:'Rain track',polishInstruction:'Keep the suspense',performanceInstruction:'Quiet voices',aiModelId:'writer'}});supportRadioWorkDialogs(f);const first=radioWorks(f).activeId;
  assert.ok(f.root.querySelector('[data-work-action=save]').closest('[data-composer-execution]'));
  await radioWorkAction(f,'rename');const name=f.root.querySelector('[data-work-name]');name.value='Episode at the station';name.closest('form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));await until(()=>radioWorks(f).items[0].title==='Episode at the station');
  const original=JSON.parse(f.store.get('awiw.composer.radio.v1'));await radioWorkAction(f,'new');const second=radioWorks(f).activeId;assert.equal(f.root.querySelector('[data-cr-author=title]').value,'');assert.equal(f.root.querySelector('[data-cr-author=premise]').value,'');assert.equal(f.root.querySelectorAll('[data-cr-line]').length,0);assert.equal(f.root.querySelectorAll('[data-cr-character]').length,1);assert.equal(f.root.querySelector('[data-cr-background-field=volumeDb]'),null);assert.equal(f.root.querySelector('[data-cr-field=model]').value,initial.model);
  f.input('[data-cr-author=title]','A different episode');f.click('add-line');f.input('[data-cr-line-field=text]','Another voice.');
  await radioWorkAction(f,'activate',first);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,initial);assert.equal(f.root.querySelector('[data-cr-author=premise]').value,original.premise);assert.equal(f.root.querySelector('[data-cr-ai-input=polishInstruction]').value,'Keep the suspense');assert.equal(f.root.querySelector('[data-cr-ai-input=performanceInstruction]').value,'Quiet voices');assert.equal(f.root.querySelector('[data-cr-background-field=volumeDb]').valueAsNumber,-27);
  await radioWorkAction(f,'duplicate');const duplicate=radioWorks(f).activeId;assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,initial);f.input('[data-cr-line-field=text][data-id=line1]','The duplicated line.');await radioWorkAction(f,'close',first);assert.ok(radioWorks(f).items.some(item=>item.id===first));assert.ok(!radioWorks(f).openIds.includes(first));
  f.client.unmount();const reopened=createRadioComposer({fetcher:f.fetcher,storage:{getItem:key=>f.store.get(key),setItem:(key,value)=>f.store.set(key,value)},pollMs:100000});t.after(()=>reopened.unmount());reopened.mount(f.root);await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(radioWorks(f).activeId,duplicate);assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line1]').value,'The duplicated line.');await radioWorkAction(f,'open');await radioWorkAction(f,'choose',first);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,initial);assert.equal(f.root.querySelector('[aria-selected=true]').textContent,'Episode at the station');await radioWorkAction(f,'activate',second);assert.equal(f.root.querySelector('[data-cr-author=title]').value,'A different episode');assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'Another voice.');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Radio generation and AI previews stay with their work and busy requests block work changes',async t=>{
  const f=await fixture(t,{saved:{draft:draft(),title:'First episode',premise:'The station mystery'},pollMs:20}),first=radioWorks(f).activeId;
  await radioWorkAction(f,'duplicate');const second=radioWorks(f).activeId;f.click('ai-write');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));assert.equal(f.root.querySelector('[data-work-action=new]').disabled,true);
  await finishAi(f,'script',scriptCandidates());await until(()=>!f.root.querySelector('[data-work-action=new]').disabled);assert.ok(f.root.querySelector('[data-cr-candidate]'));await radioWorkAction(f,'activate',first);assert.equal(f.root.querySelector('[data-cr-candidate]'),null);await radioWorkAction(f,'activate',second);assert.ok(f.root.querySelector('[data-cr-candidate]'));
  f.root.querySelector('[data-cr-generate]').click();await until(()=>f.jobs.length===1);assert.equal(f.root.querySelector('[data-work-action=new]').disabled,true);f.setJobs([{...f.jobs[0],status:'complete',files:[{filename:'episode.flac',url:'/api/comfy/environments/env/output?promptId=radio1&index=0'}]}]);await until(()=>!f.root.querySelector('[data-work-action=new]').disabled&&f.root.querySelector('[data-cr-preview] audio'));
  await radioWorkAction(f,'activate',first);assert.equal(f.root.querySelector('[data-cr-preview] audio'),null);assert.equal(f.root.querySelector('[data-cr-action=select]'),null);await radioWorkAction(f,'activate',second);assert.ok(f.root.querySelector('[data-cr-preview] audio'));const snapshot=radioWorks(f).items.find(item=>item.id===second).snapshot;assert.deepEqual(snapshot.jobIds,['radio1']);assert.equal(snapshot.aiRequest.id,'ai1');assert.equal(JSON.stringify(snapshot).includes('episode.flac'),false);
  await radioWorkAction(f,'duplicate');const copied=radioWorks(f).items.find(item=>item.id===radioWorks(f).activeId).snapshot;assert.deepEqual(copied.jobIds,[]);assert.equal(copied.aiRequest.id,'');assert.equal(f.root.querySelector('[data-cr-preview] audio'),null);assert.equal(f.root.querySelector('[data-cr-candidate]'),null);
});

test('Radio draft sanitizes fields, preserves IDs and rejects external audio URLs',()=>{
  const value=restoreRadioDraft({...draft(),seed:-1,format:'exe',extra:42,cast:[{id:'same',name:'One',speaker:'ryan'},{id:'same',name:'Two'}],lines:[{id:'x',castId:'same',text:'Hello',pause:99}]});
  assert.equal(value.seed,0);assert.equal(value.format,'flac');assert.equal(value.extra,undefined);assert.notEqual(value.cast[0].id,value.cast[1].id);assert.equal(value.lines[0].pause,.4);
  assert.equal(safeRadioMediaUrl('javascript:alert(1)'), '');assert.equal(safeRadioMediaUrl('//host/audio.mp3'),'');assert.equal(safeRadioMediaUrl('/api/comfy/../../secret'),'');assert.equal(safeRadioMediaUrl('/api/comfy/a\\b'), '');assert.equal(safeRadioMediaUrl('/api/gallery/images/a/file',true),'/api/gallery/images/a/file');
});

test('Radio region resizing and folding preserve dialogue, voice and playback with independent preferences',async t=>{
  const f=await fixture(t,{saved:{draft:draft()},savedRegions:{ideaCollapsed:true,listenCollapsed:true}}),columns=f.root.querySelector('.cr-columns');
  assert.equal(columns.dataset.crIdeaCollapsed,'true');assert.equal(columns.dataset.crListenCollapsed,'true');const rails=[...columns.querySelectorAll('.composer-region-rail')];assert.deepEqual(rails.map(rail=>rail.querySelector('span').textContent),['Setup','Listen']);assert.deepEqual(rails.map(rail=>rail.querySelector('img').getAttribute('src')),['/public/icons/chevron-right.svg','/public/icons/chevron-left.svg']);
  for(const region of ['idea','listen']){const rail=columns.querySelector(`.composer-region-rail[data-cr-region-toggle="${region}"]`);rail.focus();rail.click();assert.equal(f.root.ownerDocument.activeElement,columns.querySelector(`.composer-region-collapse[data-cr-region-toggle="${region}"]`),'opening a named rail keeps focus on a visible control');}
  const finished={promptId:'regions',status:'complete',name:'Keep radio playback',settings:draft(),files:[{filename:'regions.flac',url:'/api/comfy/environments/env/output?promptId=regions&index=0'}]};f.setJobs([finished]);f.click('refresh');await until(()=>f.root.querySelector('audio'));
  const line=f.root.querySelector('[data-cr-line-field=text]'),voice=f.root.querySelector('[data-cr-cast-field=speaker]'),player=f.root.querySelector('audio'),before=f.store.get('awiw.composer.radio.v1'),idea=f.root.querySelector('.cr-preparation'),listen=f.root.querySelector('.cr-side');
  player.currentTime=18;line.focus();line.setSelectionRange(4,10);line.scrollTop=20;
  columns.getBoundingClientRect=()=>({width:1600});idea.getBoundingClientRect=()=>({width:columns.dataset.crIdeaCollapsed==='true'&&f.dom.window.innerWidth>=1000?20:parseFloat(columns.style.getPropertyValue('--cr-idea-width'))||420});listen.getBoundingClientRect=()=>({width:columns.dataset.crListenCollapsed==='true'&&f.dom.window.innerWidth>=1000?20:parseFloat(columns.style.getPropertyValue('--cr-listen-width'))||330});
  const resize=region=>columns.querySelector(`[data-cr-region-resize="${region}"]`),key=(region,key)=>resize(region).dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key,bubbles:true}));f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));key('listen','ArrowLeft');assert.equal(columns.style.getPropertyValue('--cr-listen-width'),'346px');key('idea','End');assert.equal(columns.style.getPropertyValue('--cr-idea-width'),'930px');
  columns.style.setProperty('--composer-divider-width','18px');f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));key('idea','End');assert.equal(columns.style.getPropertyValue('--cr-idea-width'),'918px');
  for(const region of ['idea','listen']){f.click('toggle-region',region);assert.equal(resize(region).getAttribute('aria-disabled'),'true');for(const control of columns.querySelectorAll(`[data-cr-region-toggle="${region}"]`)){assert.equal(control.getAttribute('aria-expanded'),'false');assert.equal(control.dataset.composerTooltip,control.getAttribute('aria-label'));assert.equal(control.querySelector('img').getAttribute('src'),`/public/icons/chevron-${region==='idea'?'right':'left'}.svg`);}}
  assert.equal(f.root.querySelector('[data-cr-line-field=text]'),line);assert.equal(f.root.querySelector('[data-cr-cast-field=speaker]'),voice);assert.equal(f.root.querySelector('audio'),player);assert.equal(player.currentTime,18);assert.equal(line.selectionStart,4);assert.equal(line.selectionEnd,10);assert.equal(line.scrollTop,20);assert.equal(f.root.ownerDocument.activeElement,line);assert.equal(f.store.get('awiw.composer.radio.v1'),before);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.regions.v1')),{ideaCollapsed:true,listenCollapsed:true});
  Object.defineProperty(f.dom.window,'innerWidth',{configurable:true,value:900});f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));for(const panel of [idea,listen]){assert.equal(panel.hasAttribute('hidden'),false);assert.equal(panel.hasAttribute('inert'),false);assert.equal(panel.hasAttribute('aria-hidden'),false);}
  Object.defineProperty(f.dom.window,'innerWidth',{configurable:true,value:1600});for(const region of ['idea','listen'])f.click('toggle-region',region);
  f.input('[data-cr-field=model]','');f.click('toggle-region','listen');f.click('show-required');assert.equal(columns.dataset.crListenCollapsed,'false','required output choices reopen the listening region');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Offline Radio authoring stays functional and persists stable cast, dialogue and pauses',async t=>{
  const f=await fixture(t,{offline:true,aiReady:false});assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);
  assert.equal(f.root.querySelector('[data-cr-context]'),null);assert.equal(f.root.querySelector('[data-cr-environment]'),null);assert.equal(f.root.querySelector('[data-cr-action=start]'),null);assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'disconnected');
  const launchers=f.root.querySelectorAll('[data-cr-action=launcher]');assert.equal(launchers.length,1);assert.equal(launchers[0].hidden,false);assert.ok(launchers[0].closest('[data-composer-execution]'));f.click('launcher');assert.deepEqual(f.moves.at(-1),['comfy','launcher']);assert.equal(f.calls.some(call=>call.url.endsWith('/runtime/start')),false);
  f.input('[data-cr-author=title]','The midnight station');f.input('[data-cr-author=premise]','A traveler hears a strange announcement');f.click('add-cast');f.click('add-line');const line=f.root.querySelector('[data-cr-line]'),lineId=line.dataset.crLine;
  f.input('[data-cr-line-field=text]','Is anyone here?');f.input('[data-cr-line-field=pause]',.9);
  const stored=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.equal(stored.draft.lines[0].id,lineId);assert.equal(stored.draft.lines[0].pause,.9);assert.equal(stored.draft.cast.length,2);
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-cr-line-field=text]').value==='Is anyone here?');assert.equal(f.root.querySelector('[data-cr-line]').dataset.crLine,lineId);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Written plot examples change the brief without fabricating dialogue or calling AI',async t=>{
  const f=await fixture(t);f.input('[data-cr-example]','Radio');assert.match(f.root.querySelector('[data-cr-author=premise]').value,/tomorrow/);assert.equal(f.root.querySelectorAll('[data-cr-line]').length,0);assert.equal(f.calls.some(call=>call.url==='/api/radio/ai/runs'),false);
  assert.match(f.root.textContent,/Sohee is a native Korean voice/);assert.match(f.root.textContent,/Korean with an accent/);
  setLocale('ko');f.client.unmount();f.client.mount(f.root);assert.match(f.root.textContent,/한국어가 모국어인 목소리/);assert.match(f.root.textContent,/외국어 억양이 생길 수/);
});

test('Dialogue reorder changes generation order, and in-use cast cannot be removed',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}});assert.equal(f.root.querySelector('[data-cr-action=remove-cast][data-value=narrator]').disabled,true);
  f.click('line-up','line2');assert.equal(f.root.querySelector('[data-cr-line]').dataset.crLine,'line2');f.input('[data-cr-line-field=castId][data-id=line2]','narrator');assert.equal(f.root.querySelector('[data-cr-action=remove-cast][data-value=guest]').disabled,false);f.click('remove-cast','guest');assert.equal(f.root.querySelectorAll('[data-cr-character]').length,1);
  f.root.querySelector('[data-cr-generate]').click();await until(()=>f.jobs.length===1);assert.deepEqual(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.lines.map(line=>line.id),['line2','line1']);
});

test('Generate sends immutable speech settings and title, excluding writing target and idea',async t=>{
  const f=await fixture(t,{saved:{draft:draft(),title:'The last train',premise:'Not speech',targetSeconds:45}});f.root.querySelector('[data-cr-generate]').click();await until(()=>f.jobs.length===1 && f.root.querySelector('[data-cr-action=workflow]'));
  for(const action of ['refresh','ai-refresh'])assert.equal(f.root.querySelector(`[data-cr-action="${action}"] img`).getAttribute('src'),'/public/icons/refresh-cw.svg');
  assert.equal(f.root.querySelector('[data-cr-action=reuse] img').getAttribute('src'),'/public/icons/copy-check.svg');
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;assert.equal(body.name,'The last train');assert.deepEqual(body.settings,draft());assert.equal(body.settings.targetSeconds,undefined);assert.equal(body.settings.premise,undefined);
  f.input('[data-cr-line-field=text][data-id=line1]','New draft');assert.equal(f.jobs[0].settings.lines[0].text,'The last train has gone.');f.click('reuse');assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line1]').value,'The last train has gone.');f.click('workflow');assert.equal(f.workflows[0].environmentId,'env');assert.equal(f.workflows[0].format,'comfy-ui');
});

test('Radio execution dock remains stable through measured, indeterminate and completed progress without replacing dialogue',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}}),dock=f.root.querySelector('[data-composer-execution]'),generate=f.root.querySelector('[data-cr-generate]'),gauge=dock.querySelector('progress'),line=f.root.querySelector('[data-cr-line-field=text]');line.focus();line.setSelectionRange(4,9);
  const job={promptId:'dock',status:'running',startedAt:new Date(Date.now()-12000).toISOString(),progress:{elapsedSeconds:12,node:{value:1,max:2}},files:[]};
  f.setJobs([job]);f.click('refresh');await until(()=>gauge.getAttribute('value')==='1');assert.equal(gauge.max,2);assert.equal(dock.dataset.active,'true');assert.equal(dock.querySelector('[data-composer-elapsed]').textContent,'0:12');assert.equal(dock.querySelector('[data-cr-action=stop]').hidden,false);
  f.setJobs([{...job,progress:{elapsedSeconds:14}}]);f.click('refresh');await until(()=>!gauge.hasAttribute('value') && !f.root.querySelector('[data-cr-action=refresh]').disabled);assert.equal(dock.querySelector('[data-composer-progress]').hidden,false);assert.equal(gauge.hasAttribute('max'),false);
  f.setJobs([{...job,status:'complete',finishedAt:new Date().toISOString(),progress:{node:{value:2,max:2}}}]);f.click('refresh');await until(()=>dock.dataset.state==='ready');assert.match(f.root.querySelector('[data-cr-history]').textContent,/Completed/);assert.equal(dock.querySelector('[data-composer-progress]').hidden,true);assert.equal(gauge.hasAttribute('value'),false);assert.equal(dock.querySelector('[data-composer-elapsed]').hidden,true);assert.equal(dock.querySelector('[data-cr-action=stop]').hidden,true);
  assert.equal(f.root.querySelector('[data-composer-execution]'),dock);assert.equal(f.root.querySelector('[data-cr-generate]'),generate);assert.equal(dock.querySelector('progress'),gauge);assert.equal(f.root.querySelector('[data-cr-line-field=text]'),line);assert.equal(line.selectionStart,4);assert.equal(line.selectionEnd,9);assert.equal(f.root.ownerDocument.activeElement,line);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Refresh preserves manual typing, caret, scroll and an existing audio player',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}}),finished={promptId:'done',status:'complete',name:'A story',settings:draft(),graph:{nodes:[],links:[]},files:[{filename:'story.flac',url:'/api/comfy/environments/env/output?promptId=done&index=0'}]};
  f.setJobs([finished]);f.click('refresh');await until(()=>f.root.querySelector('audio') && f.root.querySelector('[data-cr-action=workflow]'));const player=f.root.querySelector('audio'),line=f.root.querySelector('[data-cr-line-field=text]');player.currentTime=15;line.focus();line.setSelectionRange(3,8);line.scrollTop=24;f.root.querySelector('.cr-scroll').scrollTop=140;
  f.setJobs([finished,{promptId:'active',status:'running',progress:{node:{value:2,max:8}},files:[]}]);f.click('refresh');await until(()=>f.root.querySelector('progress')?.value===2);
  assert.equal(f.root.querySelector('audio'),player);assert.equal(player.currentTime,15);assert.equal(f.root.querySelector('[data-cr-line-field=text]'),line);assert.equal(line.selectionStart,3);assert.equal(line.selectionEnd,8);assert.equal(line.scrollTop,24);assert.equal(f.root.querySelector('.cr-scroll').scrollTop,140);assert.equal(f.root.ownerDocument.activeElement,line);
});

test('AI suggestion never applies automatically and preserves cast voice when explicitly used',async t=>{
  const f=await fixture(t,{saved:{draft:draft(),premise:'A traveler finds a letter'},pollMs:20});f.click('ai-write');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));
  const request=f.calls.find(call=>call.url==='/api/radio/ai/runs').body;assert.deepEqual(request.cast,draft().cast);assert.equal(request.kind,'script');assert.deepEqual(request.currentLines,[]);
  f.setRun({id:'ai1',status:'complete',candidate:{title:'A letter',cast:[{id:'narrator',name:'Narrator'},{id:'guest',name:'Guest'}],lines:[{id:'aiLine',castId:'guest',text:'This letter is for tomorrow.',pause:.5}]}});await until(()=>f.root.querySelector('[data-cr-action=ai-use]'));
  assert.equal(f.root.querySelectorAll('[data-cr-line]').length,2);f.click('ai-use');assert.equal(f.root.querySelectorAll('[data-cr-line]').length,1);assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'This letter is for tomorrow.');assert.equal(f.root.querySelector('[data-cr-cast-field=speaker][data-id=guest]').value,'aiden');assert.equal(f.root.querySelector('[data-cr-cast-field=instruct][data-id=guest]').value,'With surprise');
  f.click('undo');assert.equal(f.root.querySelectorAll('[data-cr-line]').length,2);assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line1]').value,'The last train has gone.');
});

test('AI stale-source guard requires an explicit replace after the user edits dialogue',async t=>{
  const f=await fixture(t,{saved:{draft:draft(),premise:'A mystery'},pollMs:20});f.click('ai-write');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));f.input('[data-cr-line-field=text][data-id=line1]','Keep my new line.');
  f.setRun({id:'ai1',status:'complete',candidate:{title:'Another story',cast:[{id:'narrator',name:'Narrator'}],lines:[{id:'newLine',castId:'narrator',text:'An AI line.',pause:.4}]}});await until(()=>f.root.querySelector('[data-cr-action=ai-use]'));f.click('ai-use');assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'Keep my new line.');assert.ok(f.root.querySelector('[data-cr-action=ai-replace]'));f.click('ai-keep');assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'Keep my new line.');f.click('ai-use');f.click('ai-replace');assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'An AI line.');
});

test('Audio asset attachment saves only the asset reference, mix level and loop option',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}});f.setAudio([{id:'song1',mediaType:'audio',name:'Rain theme',audioUrl:'/api/gallery/images/song1/file'}]);f.click('background-open');await until(()=>f.root.querySelector('[data-cr-action=background-use]'));f.click('background-use','song1');f.input('[data-cr-background-field=volumeDb]',-24);f.input('[data-cr-background-field=loop]',false);
  f.root.querySelector('[data-cr-generate]').click();await until(()=>f.jobs.length===1);assert.deepEqual(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.background,{assetId:'song1',volumeDb:-24,loop:false});assert.equal(JSON.parse(f.store.get('awiw.composer.radio.v1')).backgroundName,'Rain theme');assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.background.url,undefined);
});

test('Radio retains unavailable model choices and dialogue while following the current registered environment',async t=>{
  const f=await fixture(t,{saved:{draft:{...draft(),model:'missing'}}});assert.equal(f.root.querySelector('[data-cr-field=model]').value,'missing');assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);assert.equal(f.root.querySelector('[data-cr-environment]'),null);
  f.setEnvironments([{id:'env',name:'One'},{id:'second',name:'Two'}]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cr-environment]'),null);f.setEnvironments([{id:'second',name:'Two'}]);f.click('refresh');await until(()=>JSON.parse(f.store.get('awiw.composer.radio.v1')).environmentId==='second'&&!f.root.querySelector('[data-cr-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'The last train has gone.');assert.equal(f.calls.some(call=>call.url.includes('/second/radio/catalog')),true);
});

test('Shared cancellation targets one Radio job and memory release is disabled during generation',async t=>{
  const f=await fixture(t);f.setJobs([{promptId:'work',status:'running',files:[]}]);f.click('refresh');await until(()=>f.root.querySelector('[data-cr-action=stop]').dataset.value==='work');assert.equal(f.root.querySelector('[data-cr-action=release]').disabled,true);f.click('stop','work');await until(()=>f.calls.some(call=>call.url.endsWith('/cancel')));assert.deepEqual(f.calls.find(call=>call.url.endsWith('/cancel')).body,{promptId:'work'});
  f.setJobs([]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cr-action=release]').disabled);f.click('release');await until(()=>f.calls.some(call=>call.url.endsWith('/memory/release')));assert.deepEqual(f.calls.find(call=>call.url.endsWith('/memory/release')).body,{});
});

test('Storage failure is visible while manual editing still works',async t=>{
  const f=await fixture(t,{storageAvailable:false});assert.match(f.root.querySelector('[data-cr-storage]').textContent,/Could not save/);f.click('add-line');f.input('[data-cr-line-field=text]','Still writing');assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'Still writing');
});

test('Network uncertainty blocks duplicate submit until job history reconnects',async t=>{
  let dropped=true;const f=await fixture(t,{saved:{draft:draft()},fetchOverride:async url=>{if(url.endsWith('/generate') && dropped){dropped=false;throw new Error('Connection lost');}}});f.root.querySelector('[data-cr-generate]').click();await until(()=>!f.root.querySelector('[data-cr-action=reconnect]').hidden);assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);assert.match(f.root.textContent,/already have started/);assert.equal(f.root.querySelector('[data-work-action=new]').disabled,true);assert.equal(radioWorks(f).items[0].snapshot.generationUncertain,true);f.click('reconnect');await until(()=>!f.root.querySelector('[data-cr-generate]').disabled);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);assert.equal(radioWorks(f).items[0].snapshot.generationUncertain,false);
});

test('An unconfirmed Radio AI submission blocks work changes and explicit status recovery resumes only its matching request',async t=>{
  let run=null;const f=await fixture(t,{saved:{draft:draft(),title:'The station',premise:'A traveler waits'},fetchOverride:async(url,options)=>{
    if(url==='/api/radio/ai/status')return json({assistantVersion:2,runtime:{ready:true},runs:run?[run]:[]});
    if(url==='/api/radio/ai/runs'){const body=JSON.parse(options.body);run={id:'recovered',kind:body.kind,status:'complete',input:body,candidates:scriptCandidates()};throw new TypeError('The AI response was lost');}
    if(url==='/api/radio/ai/runs/recovered')return json(run);
  }});
  f.click('ai-write');await until(()=>radioWorks(f).items[0].snapshot.aiUncertain===true);assert.equal(f.root.querySelector('[data-work-action=new]').disabled,true);assert.equal(f.root.querySelector('[data-cr-candidate]'),null);
  f.input('[data-cr-author=premise]','My later edit');f.click('ai-refresh');await until(()=>!f.root.querySelector('[data-work-action=new]').disabled);assert.equal(radioWorks(f).items[0].snapshot.aiRequest.id,'recovered');assert.equal(radioWorks(f).items[0].snapshot.aiUncertain,false);assert.ok(f.root.querySelector('[data-cr-candidate]'));assert.equal(f.root.querySelector('[data-cr-author=premise]').value,'My later edit');assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,draft());
});

test('Radio limits match speech and AI contracts and overlong drafts stay editable',async t=>{
  const f=await fixture(t,{saved:{draft:{...draft(),lines:Array.from({length:13},(_,index)=>({id:'line'+index,castId:'narrator',text:'a'.repeat(1000),pause:.4}))},targetSeconds:15}});
  assert.equal(f.root.querySelector('[data-cr-author=targetSeconds]').min,'15');assert.equal(f.root.querySelector('[data-cr-author=targetSeconds]').max,'300');assert.equal(f.root.querySelector('[data-cr-line-field=text]').maxLength,1000);assert.equal(f.root.querySelector('[data-cr-line-field=pause]').max,'5');assert.equal(f.root.querySelector('[data-cr-cast-field=instruct]').maxLength,500);assert.equal(f.root.querySelector('[data-cr-cast-field=name]').maxLength,60);
  assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);assert.match(f.root.querySelector('[data-cr-script-error]').textContent,/12,000/);f.click('remove-line','line12');assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);f.input('[data-cr-cast-field=name][data-id=guest]','narrator');assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);
});

test('Fractional pauses from saved drafts remain valid and generate without quantization while bounds still apply',async t=>{
  const initial={...draft(),lines:draft().lines.map((line,index)=>({...line,pause:index===0 ? .35 : .85}))},f=await fixture(t,{saved:{draft:initial}});
  const first=f.root.querySelector('[data-cr-line-field=pause][data-id=line1]'),second=f.root.querySelector('[data-cr-line-field=pause][data-id=line2]'),generate=f.root.querySelector('[data-cr-generate]');
  assert.equal(first.value,'0.35');assert.equal(second.value,'0.85');assert.equal(first.validity.valid,true);assert.equal(second.validity.valid,true);assert.equal(generate.disabled,false);
  f.input('[data-cr-line-field=pause][data-id=line1]',-1);assert.equal(first.validity.valid,false);assert.equal(generate.disabled,true);
  f.input('[data-cr-line-field=pause][data-id=line1]',.35);assert.equal(first.validity.valid,true);assert.equal(generate.disabled,false);
  f.input('[data-cr-line-field=pause][data-id=line2]',5.01);assert.equal(second.validity.valid,false);assert.equal(generate.disabled,true);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.input('[data-cr-line-field=pause][data-id=line2]',.85);assert.equal(second.validity.valid,true);assert.equal(generate.disabled,false);
  generate.click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/generate')).body.settings,initial);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,initial);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
});

test('Background capability checks block invalid generation while preserving audio across refresh',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}});f.setAudio([{id:'song1',mediaType:'audio',name:'Rain',audioUrl:'/api/gallery/images/song1/file'}]);f.click('background-open');await until(()=>f.root.querySelector('[data-cr-action=background-use]'));f.click('background-use','song1');const audio=f.root.querySelector('[data-cr-background] audio');audio.currentTime=12;
  f.setCatalog({...baseCatalog,backgroundSupported:false});f.click('refresh');await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cr-background] audio'),audio);assert.equal(audio.currentTime,12);assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);assert.match(f.root.querySelector('[data-cr-background-warning]').textContent,/mixing is not ready/);f.click('background-remove');assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);
});

test('Gallery episode reopen after leaving the route restores its title and script without a previous background preview',async t=>{
  const f=await fixture(t,{saved:{draft:draft(),title:'Old episode'}});f.setAudio([{id:'oldBackground',mediaType:'audio',name:'Previous rain soundtrack',audioUrl:'/api/gallery/images/oldBackground/file'}]);f.click('background-open');await until(()=>f.root.querySelector('[data-cr-action=background-use]'));f.click('background-use','oldBackground');assert.ok(f.root.querySelector('[data-cr-background] audio'));
  f.client.unmount();const settings={...draft(),lines:[{id:'galleryLine',castId:'guest',text:'A new episode starts here.',pause:.2}],background:{assetId:'newBackground',volumeDb:-24,loop:false}};f.client.openAsset({settings,title:'From Gallery',sourceReference:{type:'gallery',id:'radio_asset'}});assert.deepEqual(f.moves.at(-1),['director','radio']);
  f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cr-author=title]').value,'From Gallery');assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'A new episode starts here.');assert.equal(f.root.querySelector('[data-cr-background] strong').textContent,'newBackground');assert.equal(f.root.querySelector('[data-cr-background] audio'),null);assert.doesNotMatch(f.root.querySelector('[data-cr-background]').textContent,/Previous rain/);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,settings);
  const generate=f.root.querySelector('[data-cr-generate]'),dock=f.root.querySelector('[data-composer-execution]'),scroll=f.root.querySelector('.cr-scroll');assert.equal(generate.closest('[data-composer-execution]'),dock);assert.equal(scroll.contains(dock),false,'Generation actions stay outside the scrolling authoring surface');assert.ok(scroll.contains(f.root.querySelector('[data-cr-author=title]')));assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Archived background name is shown safely before the current Gallery label and preview resolve, preserving mix changes',async t=>{
  let release;const pending=new Promise(resolve=>release=resolve),settings={...draft(),background:{assetId:'music1',filename:'Archived <title>.flac',volumeDb:-24,loop:false}};
  const f=await fixture(t,{saved:{draft:settings},fetchOverride:async url=>url==='/api/gallery/images/music1' ? pending : undefined});
  assert.equal(f.root.querySelector('[data-cr-background] strong').textContent,'Archived <title>.flac');assert.equal(f.root.querySelector('[data-cr-background] title'),null);f.input('[data-cr-background-field=volumeDb]',-30);f.input('[data-cr-background-field=loop]',true);
  release(json({id:'music1',mediaType:'audio',availability:'available',file:'Current.flac',metadata:{audio:{title:'Current soundtrack'}},audioUrl:'/api/gallery/images/music1/file'}));await until(()=>f.root.querySelector('[data-cr-background] audio'));
  assert.equal(f.root.querySelector('[data-cr-background] strong').textContent,'Current soundtrack');assert.equal(f.root.querySelector('[data-cr-background] audio').getAttribute('src'),'/api/gallery/images/music1/file');assert.equal(f.root.querySelector('[data-cr-background-field=volumeDb]').value,'-30');assert.equal(f.root.querySelector('[data-cr-background-field=loop]').checked,true);assert.equal(f.root.querySelector('[data-cr-background-warning]').textContent,'');
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft.background,{assetId:'music1',volumeDb:-30,loop:true});
});

test('Late background details cannot replace a newly opened episode, restore removed audio, or mutate an unmounted draft',async t=>{
  const requests=new Map();const f=await fixture(t,{saved:{draft:draft()},fetchOverride:async url=>{if(!url.startsWith('/api/gallery/images/'))return;return new Promise(resolve=>requests.set(url,{resolve}));}});
  const open=assetId=>f.client.openAsset({settings:{...draft(),background:{assetId,filename:'Archived '+assetId+'.flac',volumeDb:-21,loop:false}},title:assetId});
  const answer=assetId=>requests.get('/api/gallery/images/'+assetId).resolve(json({id:assetId,mediaType:'audio',availability:'available',name:'Current '+assetId,audioUrl:'/api/gallery/images/'+assetId+'/file'}));
  open('first');await until(()=>requests.has('/api/gallery/images/first'));open('second');await until(()=>requests.has('/api/gallery/images/second'));answer('second');await until(()=>f.root.querySelector('[data-cr-background] strong').textContent==='Current second');answer('first');await pause(20);assert.equal(f.root.querySelector('[data-cr-background] strong').textContent,'Current second');assert.equal(f.root.querySelector('[data-cr-background] audio').getAttribute('src'),'/api/gallery/images/second/file');
  open('removed');await until(()=>requests.has('/api/gallery/images/removed'));f.click('background-remove');answer('removed');await pause(20);assert.equal(f.root.querySelector('[data-cr-background] audio'),null);assert.equal(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft.background,null);
  open('departed');await until(()=>requests.has('/api/gallery/images/departed'));f.client.unmount();answer('departed');await pause(20);assert.equal(JSON.parse(f.store.get('awiw.composer.radio.v1')).backgroundName,'Archived departed.flac');
});

test('Background refresh errors and unsafe preview URLs are nonfatal and do not invent playable media',async t=>{
  const f=await fixture(t,{saved:{draft:draft()},fetchOverride:async url=>url==='/api/gallery/images/unsafe' ? json({id:'unsafe',mediaType:'audio',availability:'available',name:'Unsafe preview',audioUrl:'https://external.test/audio.flac'}) : undefined});
  f.client.openAsset({settings:{...draft(),background:{assetId:'unavailable',filename:'Saved soundtrack.flac',volumeDb:-18,loop:true}}});await until(()=>f.root.querySelector('[data-cr-background-warning]')?.textContent.includes('Could not refresh'));
  assert.equal(f.root.querySelector('[data-cr-background] strong').textContent,'Saved soundtrack.flac');assert.equal(f.root.querySelector('[data-cr-background] audio'),null);f.input('[data-cr-line-field=text]','Still editing with missing background.');assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'Still editing with missing background.');
  f.client.openAsset({settings:{...draft(),background:{assetId:'unsafe',filename:'Archived safe name',volumeDb:-18,loop:true}}});await until(()=>f.root.querySelector('[data-cr-background] strong').textContent==='Unsafe preview');assert.equal(f.root.querySelector('[data-cr-background] audio'),null);assert.match(f.root.querySelector('[data-cr-background-warning]').textContent,/Could not refresh/);assert.equal(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft.background.assetId,'unsafe');
});

test('Reusing a generated episode resolves its archived background without changing saved volume or loop',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}}),settings={...draft(),background:{assetId:'reusedBgm',filename:'Original background.flac',volumeDb:-27,loop:false}};
  f.setAudio([{id:'reusedBgm',mediaType:'audio',file:'Latest filename.flac',audio:{title:'Current background title'},audioUrl:'/api/gallery/images/reusedBgm/file'}]);f.setJobs([{promptId:'finished',status:'complete',name:'Reusable episode',settings,files:[{filename:'episode.flac',url:'/api/comfy/environments/env/output?promptId=finished&index=0'}]}]);f.click('refresh');await until(()=>f.root.querySelector('[data-cr-action=reuse]'));f.click('reuse');
  assert.equal(f.root.querySelector('[data-cr-background] strong').textContent,'Original background.flac');await until(()=>f.root.querySelector('[data-cr-background] audio'));assert.equal(f.root.querySelector('[data-cr-background] strong').textContent,'Current background title');assert.equal(f.root.querySelector('[data-cr-background] audio').getAttribute('src'),'/api/gallery/images/reusedBgm/file');assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft.background,{assetId:'reusedBgm',volumeDb:-27,loop:false});assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

const storyCandidates=()=>Array.from({length:3},(_,index)=>({id:'story'+index,label:['A mystery','A reunion','A comedy'][index],summary:'Different approach '+index,title:'Story '+index,premise:'A distinct plot '+index,cast:[{id:'proposed'+index,name:'Visitor '+index,speaker:'aiden',instruct:'Speak with curiosity.'}]}));
const scriptCandidates=()=>Array.from({length:3},(_,index)=>({id:'script'+index,label:['Mystery','Heartwarming','Playful'][index],summary:'Different treatment '+index,title:'Script '+index,cast:draft().cast,lines:[{id:'new'+index,castId:'guest',text:'Dialogue from candidate '+index,pause:.5}]}));
async function finishAi(f,kind,candidates,status='complete'){f.setRun({id:'ai1',kind,status,candidates,candidate:candidates[0],completedStages:candidates.length,totalStages:['ideas','script'].includes(kind) ? 3 : 1});await until(()=>f.root.querySelector('[data-cr-candidate]'));}

test('New Radio helpers wait for server capabilities while manual generation and legacy results remain usable',async t=>{
  const settings=draft(),legacy={id:'ai1',status:'complete',candidate:scriptCandidates()[0]},source=JSON.stringify({title:'Old title',premise:'Old premise',targetSeconds:90,language:settings.language,cast:settings.cast,lines:settings.lines});
  const f=await fixture(t,{saved:{draft:settings,title:'Old title',premise:'Old premise',aiRequest:{id:'ai1',source}},fetchOverride:async url=>url==='/api/radio/ai/status' ? json({runtime:{ready:true},runs:[legacy]}) : url==='/api/radio/ai/runs/ai1' ? json(legacy) : undefined});
  for(const name of ['ai-ideas','ai-write','ai-polish','ai-polish-line','ai-performance'])assert.equal(f.root.querySelector(`[data-cr-action=${name}]`).disabled,true,name);
  assert.match(f.root.textContent,/updated AWIW server/);assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);f.click('ai-use');assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'Dialogue from candidate 0');assert.equal(f.calls.some(call=>call.url==='/api/radio/ai/runs'),false);
});

test('Story candidate selection previews proposed cast and confirms dialogue replacement, with complete authoring undo',async t=>{
  const initial={...draft(),folder:'OldFolder',background:{assetId:'bg',volumeDb:-24,loop:false}},f=await fixture(t,{saved:{draft:initial,title:'Keep title',premise:'Keep plot'},pollMs:20});
  f.click('ai-ideas');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));await finishAi(f,'ideas',storyCandidates());
  assert.equal(f.root.querySelectorAll('[data-cr-candidate]').length,3);assert.match(f.root.querySelector('[data-cr-candidate=story1]').textContent,/Visitor 1/);assert.match(f.root.querySelector('[data-cr-candidate=story1]').textContent,/current dialogue is cleared/);
  f.click('ai-use','story1');assert.equal(f.root.querySelector('[data-cr-author=title]').value,'Keep title');assert.equal(f.root.querySelectorAll('[data-cr-line]').length,2);f.click('ai-replace','story1');
  let saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.equal(saved.title,'Story 1');assert.equal(saved.premise,'A distinct plot 1');assert.equal(saved.draft.cast[0].name,'Visitor 1');assert.equal(saved.draft.cast[0].speaker,'aiden');assert.deepEqual(saved.draft.lines,[]);assert.equal(saved.draft.folder,'OldFolder');assert.deepEqual(saved.draft.background,initial.background);
  f.input('[data-cr-field=folder]','NewFolder');f.input('[data-cr-background-field=volumeDb]',-30);f.click('undo');saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.equal(saved.title,'Keep title');assert.equal(saved.premise,'Keep plot');assert.deepEqual(saved.draft.cast,initial.cast);assert.deepEqual(saved.draft.lines,initial.lines);assert.equal(saved.draft.folder,'NewFolder');assert.equal(saved.draft.background.volumeDb,-30);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Story ideas accept an empty plot seed and a second apply requires confirmation for the latest draft',async t=>{
  const f=await fixture(t,{pollMs:20});f.click('ai-ideas');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));const body=f.calls.find(call=>call.url==='/api/radio/ai/runs').body;assert.equal(body.kind,'ideas');assert.equal(body.premise,'');await finishAi(f,'ideas',storyCandidates());
  f.click('ai-use','story0');assert.equal(f.root.querySelector('[data-cr-author=title]').value,'Story 0');f.click('ai-use','story2');assert.equal(f.root.querySelector('[data-cr-author=title]').value,'Story 0');assert.ok(f.root.querySelector('[data-cr-action=ai-replace][data-value=story2]'));f.click('ai-replace','story2');assert.equal(f.root.querySelector('[data-cr-author=title]').value,'Story 2');
});

test('Three script candidates apply the selected dialogue with existing voices, direction and music unchanged',async t=>{
  const initial={...draft(),background:{assetId:'bg',volumeDb:-26,loop:true}},f=await fixture(t,{saved:{draft:initial,premise:'Use this fresh plot'},pollMs:20});f.input('[data-cr-author=premise]','A new lighthouse plot');f.click('ai-write');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));
  assert.equal(f.calls.find(call=>call.url==='/api/radio/ai/runs').body.premise,'A new lighthouse plot');await finishAi(f,'script',scriptCandidates());assert.equal(f.root.querySelectorAll('[data-cr-candidate]').length,3);
  f.click('ai-use','script2');assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,initial.lines[0].text);f.click('ai-replace','script2');const saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.equal(saved.draft.lines[0].text,'Dialogue from candidate 2');assert.equal(saved.title,'Script 2');assert.deepEqual(saved.draft.cast,initial.cast);assert.deepEqual(saved.draft.background,initial.background);assert.equal(f.calls.filter(call=>call.url==='/api/radio/ai/runs').length,1);
});

test('Selected-line polish snapshots current text, preserves other dialogue and pauses, and previews changed instructions safely',async t=>{
  const f=await fixture(t,{saved:{draft:draft()},pollMs:20});f.input('[data-cr-line-field=text][data-id=line2]','My current reply.');f.input('[data-cr-ai-input=polishInstruction]','Keep it natural.');f.click('ai-polish-line','line2');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));
  const body=f.calls.find(call=>call.url==='/api/radio/ai/runs').body;assert.equal(body.kind,'polish');assert.equal(body.instruction,'Keep it natural.');assert.deepEqual(body.currentLines,[{id:'line2',castId:'guest',text:'My current reply.',pause:.8}]);
  f.input('[data-cr-ai-input=polishInstruction]','Make it more suspenseful.');await finishAi(f,'polish',[{id:'polished',label:'Natural dialogue',summary:'Shorter reply',cast:draft().cast,lines:[{id:'line2',castId:'guest',text:'A polished reply.',pause:5}]}]);
  assert.match(f.root.querySelector('[data-cr-line-ai=line2]').textContent,/changed after this request/);f.click('ai-use','polished');assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line2]').value,'My current reply.');f.click('ai-replace','polished');
  const saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.equal(saved.draft.lines[0].text,draft().lines[0].text);assert.equal(saved.draft.lines[1].text,'A polished reply.');assert.equal(saved.draft.lines[1].pause,.8);assert.deepEqual(saved.draft.cast,draft().cast);f.click('undo');assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line2]').value,'My current reply.');
});

test('Polish cannot invent or remap a line after the draft changes',async t=>{
  const f=await fixture(t,{saved:{draft:draft()},pollMs:20});f.click('ai-polish-line','line1');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));await finishAi(f,'polish',[{id:'wrong',label:'Changed',cast:draft().cast,lines:[{id:'line2',castId:'guest',text:'Replace the wrong line.',pause:.1}]}]);f.click('ai-use','wrong');assert.match(f.root.textContent,/selected lines no longer match/);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,draft());
});

test('Performance helper changes only directions and pauses, preserves voices and dialogue, and supports undo',async t=>{
  const initial={...draft(),folder:'Episode',background:{assetId:'bg',volumeDb:-24,loop:false}},f=await fixture(t,{saved:{draft:initial},pollMs:20});f.input('[data-cr-ai-input=performanceInstruction]','Quiet suspense.');f.click('ai-performance');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));assert.equal(f.calls.find(call=>call.url==='/api/radio/ai/runs').body.instruction,'Quiet suspense.');
  await finishAi(f,'performance',[{id:'acting',label:'Subtle tension',summary:'Pauses for suspense',cast:[{...initial.cast[0],speaker:'vivian',instruct:'Speak quietly with hesitation.'},{...initial.cast[1],speaker:'sohee',instruct:'Answer warmly.'}],pauses:[{lineId:'line1',pause:1.2},{lineId:'line2',pause:.3}]}]);assert.match(f.root.querySelector('[data-cr-performance-ai]').textContent,/Calmly → Speak quietly/);assert.equal(f.root.querySelector('[data-cr-cast-field=instruct][data-id=narrator]').value,'Calmly');f.click('ai-use','acting');
  let saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.equal(saved.draft.cast[0].speaker,'ryan');assert.equal(saved.draft.cast[1].speaker,'aiden');assert.equal(saved.draft.cast[0].instruct,'Speak quietly with hesitation.');assert.deepEqual(saved.draft.lines.map(line=>line.text),initial.lines.map(line=>line.text));assert.deepEqual(saved.draft.lines.map(line=>line.pause),[1.2,.3]);assert.deepEqual(saved.draft.background,initial.background);f.click('undo');saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.deepEqual(saved.draft,initial);
});

test('Validated partial suggestions remain usable after later stages fail or are canceled',async t=>{
  const f=await fixture(t,{pollMs:20});f.click('ai-ideas');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));await finishAi(f,'ideas',storyCandidates().slice(0,2),'failed');assert.equal(f.root.querySelectorAll('[data-cr-candidate]').length,2);assert.match(f.root.textContent,/request stopped before all suggestions/);f.click('ai-use','story1');assert.equal(f.root.querySelector('[data-cr-author=title]').value,'Story 1');
});

test('New AI requests discard old previews and do not reuse earlier plots or apply late results to unmounted drafts',async t=>{
  let answer;const f=await fixture(t,{saved:{draft:draft(),premise:'Current plot'},fetchOverride:async(url,options)=>url==='/api/radio/ai/runs' && options.body ? new Promise(resolve=>answer=resolve) : undefined});
  f.click('ai-write');await until(()=>answer);f.client.unmount();answer(json({id:'ai1',kind:'script',status:'complete',candidates:scriptCandidates()}));await pause(20);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,draft());assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});


test('Typing a helper direction and submitting the authoring form cannot start audio generation',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}});f.input('[data-cr-ai-input=performanceInstruction]','A warm conversation.');f.root.querySelector('form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));await pause(20);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);
});


test('Performance before-and-after preview keeps the request baseline after applying or undoing its directions and pauses',async t=>{
  const initial=draft(),f=await fixture(t,{saved:{draft:initial},pollMs:20});f.click('ai-performance');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));const input=f.calls.find(call=>call.url==='/api/radio/ai/runs').body;
  const candidate={id:'stablePerformance',label:'Warm dialogue',cast:initial.cast.map(character=>({...character,instruct:'Speak warmly.'})),pauses:[{lineId:'line1',pause:1.3},{lineId:'line2',pause:.6}]};
  f.setRun({id:'ai1',kind:'performance',status:'complete',input,candidates:[candidate],candidate});await until(()=>f.root.querySelector('[data-cr-candidate=stablePerformance]'));
  const before=f.root.querySelector('.cr-ai-changes').textContent;assert.match(before,/Calmly → Speak warmly/);assert.match(before,/0\.4 → 1\.3 seconds/);f.click('ai-use','stablePerformance');
  assert.equal(f.root.querySelector('.cr-ai-changes').textContent,before);assert.match(f.root.querySelector('[data-cr-performance-ai]').textContent,/Applied to your draft/);assert.equal(f.root.querySelector('[data-cr-cast-field=instruct][data-id=narrator]').value,'Speak warmly.');assert.equal(f.root.querySelector('[data-cr-line-field=pause][data-id=line1]').value,'1.3');
  f.click('undo');assert.equal(f.root.querySelector('.cr-ai-changes').textContent,before);assert.equal(f.root.querySelector('[data-cr-cast-field=instruct][data-id=narrator]').value,'Calmly');f.input('[data-cr-cast-field=instruct][data-id=narrator]','My manual acting change.');f.input('[data-cr-line-field=pause][data-id=line1]',2);assert.equal(f.root.querySelector('.cr-ai-changes').textContent,before);
});


const writers=[{id:'qwen_writer',name:'Qwen writer',installed:true},{id:'gemma_writer',name:'Gemma writer',installed:true},{id:'not_installed',name:'Unavailable writer',installed:false}];
const writerStatus=()=>json({assistantVersion:2,runtime:{ready:true,models:writers,selectedModelIds:['qwen_writer','gemma_writer'],defaultModelIds:['gemma_writer','qwen_writer']},runs:[]});

test('Radio-only writing AI choice follows the global default initially and sends the exact selected writer with the latest plot',async t=>{
  const f=await fixture(t,{saved:{draft:draft(),premise:'First plot'},pollMs:20,fetchOverride:async url=>url==='/api/radio/ai/status' ? writerStatus() : undefined});
  const select=f.root.querySelector('[data-cr-ai-model]');assert.ok(select);assert.equal(select.value,'qwen_writer');assert.deepEqual([...select.options].map(option=>option.value),['qwen_writer','gemma_writer']);
  f.input('[data-cr-ai-model]','gemma_writer');f.input('[data-cr-author=premise]','My latest plot');assert.equal(JSON.parse(f.store.get('awiw.composer.radio.v1')).aiModelId,'gemma_writer');f.click('ai-write');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));
  const input=f.calls.find(call=>call.url==='/api/radio/ai/runs').body;assert.equal(input.modelId,'gemma_writer');assert.equal(input.premise,'My latest plot');assert.equal(f.root.querySelector('[data-cr-ai-model]').disabled,true);
  const candidates=scriptCandidates();f.setRun({id:'ai1',kind:'script',status:'complete',input,candidates,candidate:candidates[0]});await until(()=>f.root.querySelector('[data-cr-written-by=gemma_writer]'));
  assert.match(f.root.querySelector('[data-cr-written-by=gemma_writer]').textContent,/Gemma writer/);f.input('[data-cr-ai-model]','qwen_writer');assert.match(f.root.querySelector('[data-cr-written-by=gemma_writer]').textContent,/Gemma writer/);
  f.click('ai-ideas');await until(()=>f.calls.filter(call=>call.url==='/api/radio/ai/runs').length===2);assert.equal(f.calls.filter(call=>call.url==='/api/radio/ai/runs')[1].body.modelId,'qwen_writer');assert.equal(f.root.querySelector('[data-cr-written-by]'),null,'Previous writer results are not reused by a fresh request');assert.equal(f.calls.some(call=>call.url.includes('preferences')),false);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,draft());
});

test('Saved Radio writer survives status refresh and remount without changing global preferences or authoring',async t=>{
  const f=await fixture(t,{saved:{draft:draft(),title:'Keep title',premise:'Keep plot',aiModelId:'gemma_writer'},fetchOverride:async url=>url==='/api/radio/ai/status' ? writerStatus() : undefined});
  assert.equal(f.root.querySelector('[data-cr-ai-model]').value,'gemma_writer');f.click('ai-refresh');await until(()=>!f.root.querySelector('[data-cr-action=ai-refresh]').disabled);assert.equal(f.root.querySelector('[data-cr-ai-model]').value,'gemma_writer');f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-cr-ai-model]')?.value==='gemma_writer');assert.equal(f.root.querySelector('[data-cr-author=title]').value,'Keep title');assert.equal(f.root.querySelector('[data-cr-author=premise]').value,'Keep plot');assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,draft());assert.equal(f.calls.some(call=>call.url.includes('preferences')),false);
});

test('One installed writer is shown as a name rather than a dropdown, and a removed saved writer falls back safely',async t=>{
  const f=await fixture(t,{saved:{draft:draft(),aiModelId:'old_writer'},fetchOverride:async url=>url==='/api/radio/ai/status' ? json({assistantVersion:2,runtime:{ready:true,models:[writers[1],writers[2]],selectedModelIds:['qwen_writer'],defaultModelIds:['gemma_writer']},runs:[]}) : undefined});
  assert.equal(f.root.querySelector('select[data-cr-ai-model]'),null);assert.equal(f.root.querySelector('[data-cr-ai-model-name]').textContent,'Gemma writer');assert.equal(JSON.parse(f.store.get('awiw.composer.radio.v1')).aiModelId,'gemma_writer');f.click('ai-ideas');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));assert.equal(f.calls.find(call=>call.url==='/api/radio/ai/runs').body.modelId,'gemma_writer');assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,draft());
});

test('Selecting a story leads to local dialogue suggestions using its exact cast, then enables explicit drama generation',async t=>{
  const f=await fixture(t,{pollMs:20}),stories=storyCandidates(),story=stories[2];
  f.click('ai-ideas');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));await finishAi(f,'ideas',stories);f.click('ai-use',story.id);
  let saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.equal(saved.title,story.title);assert.equal(saved.premise,story.premise);assert.deepEqual(saved.draft.cast,story.cast);assert.deepEqual(saved.draft.lines,[]);
  assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);assert.match(f.root.querySelector('[data-cr-generate-reason]').textContent,/dialogue/i);assert.ok(f.root.querySelector('[data-cr-action=show-dialogue]'));
  const dialogue=f.root.querySelector('[data-cr-dialogue]'),localWriter=dialogue.querySelector('[data-cr-script-ai] [data-cr-action=ai-write]');assert.ok(localWriter,'Dialogue exposes the next writing step');assert.equal(localWriter.disabled,false);assert.equal(f.root.querySelector('[data-cr-ai] [data-cr-action=ai-write]'),null);assert.match(dialogue.querySelector('[data-cr-script-ai]').textContent,/Story 2/);f.click('show-dialogue');assert.equal(f.dom.window.document.activeElement,dialogue.querySelector('[data-cr-dialogue-heading]'));
  localWriter.click();await until(()=>f.calls.filter(call=>call.url==='/api/radio/ai/runs').length===2);const input=f.calls.filter(call=>call.url==='/api/radio/ai/runs')[1].body;
  assert.equal(input.kind,'script');assert.equal(input.title,story.title);assert.equal(input.premise,story.premise);assert.deepEqual(input.cast,story.cast);assert.deepEqual(input.currentLines,[]);
  const scripts=Array.from({length:3},(_,index)=>({id:'selectedScript'+index,label:'Treatment '+index,summary:'Story dialogue '+index,title:story.title,cast:story.cast,lines:[{id:'selectedLine'+index,castId:story.cast[0].id,text:'The selected story becomes dialogue '+index+'.',pause:.5}]}));
  await finishAi(f,'script',scripts);assert.equal(dialogue.querySelectorAll('[data-cr-script-ai] [data-cr-candidate]').length,3);assert.equal(f.root.querySelector('[data-cr-ai] [data-cr-candidate]'),null);
  f.click('ai-use','selectedScript2');saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.deepEqual(saved.draft.lines,scripts[2].lines);assert.deepEqual(saved.draft.cast,story.cast);assert.equal(saved.premise,story.premise);assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);assert.match(f.root.querySelector('[data-cr-generate-reason]').textContent,/Ready.*1 dialogue/i);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false,'Selecting and applying AI suggestions cannot start TTS');f.root.querySelector('[data-cr-generate]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));assert.deepEqual(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.lines,scripts[2].lines);
});

test('Offline Writing AI leaves manual dialogue creation and speech generation available',async t=>{
  const initial={...draft(),lines:[]},f=await fixture(t,{saved:{draft:initial,premise:'A manually written story'},aiReady:false});
  assert.equal(f.root.querySelector('[data-cr-script-ai] [data-cr-action=ai-write]').disabled,true);assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);assert.match(f.root.querySelector('[data-cr-generate-reason]').textContent,/dialogue/i);
  f.click('add-line');f.input('[data-cr-line-field=text]','This dialogue was written without an AI.');assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);assert.match(f.root.querySelector('[data-cr-generate-reason]').textContent,/Ready.*1 dialogue/i);assert.equal(f.root.querySelector('[data-cr-script-ai] [data-cr-action=ai-write]').disabled,true);
  f.root.querySelector('[data-cr-generate]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));const settings=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;assert.equal(settings.lines[0].text,'This dialogue was written without an AI.');assert.deepEqual(settings.cast,initial.cast);assert.equal(f.calls.some(call=>call.url==='/api/radio/ai/runs'),false);
});

test('Generation readiness explains incomplete dialogue, cast, voice, model and pause edits, then shows ready when corrected',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}}),generate=f.root.querySelector('[data-cr-generate]'),reason=()=>f.root.querySelector('[data-cr-generate-reason]').textContent;
  assert.equal(generate.disabled,false);assert.match(reason(),/Ready.*2 dialogue/i);
  f.input('[data-cr-line-field=text][data-id=line2]','   ');assert.equal(generate.disabled,true);assert.match(reason(),/dialogue|line/i);f.input('[data-cr-line-field=text][data-id=line2]','Then why are the lights still on?');assert.equal(generate.disabled,false);assert.match(reason(),/Ready.*2 dialogue/i);
  f.input('[data-cr-cast-field=name][data-id=guest]','Narrator');assert.equal(generate.disabled,true);assert.match(reason(),/character|cast|name/i);f.input('[data-cr-cast-field=name][data-id=guest]','Guest');assert.equal(generate.disabled,false);assert.match(reason(),/Ready.*2 dialogue/i);
  f.input('[data-cr-field=model]','');assert.equal(generate.disabled,true);assert.match(reason(),/model/i);f.input('[data-cr-field=model]',draft().model);assert.equal(generate.disabled,false);assert.match(reason(),/Ready.*2 dialogue/i);
  f.input('[data-cr-cast-field=speaker][data-id=guest]','');assert.equal(generate.disabled,true);assert.match(reason(),/voice/i);f.input('[data-cr-cast-field=speaker][data-id=guest]','aiden');assert.equal(generate.disabled,false);assert.match(reason(),/Ready.*2 dialogue/i);
  f.input('[data-cr-line-field=pause][data-id=line2]',6);assert.equal(generate.disabled,true);assert.match(reason(),/pause/i);f.input('[data-cr-line-field=pause][data-id=line2]',.8);assert.equal(generate.disabled,false);assert.match(reason(),/Ready.*2 dialogue/i);assert.equal(f.calls.some(call=>call.url.endsWith('/generate') || call.url==='/api/radio/ai/runs'),false);
});

test('Radio status follows the next authoring step with keyboard focus while completed playback and its elapsed time stay separate',async t=>{
  let offline=false;
  const f=await fixture(t,{saved:{draft:draft()},fetchOverride:async url=>offline&&url.endsWith('/catalog')?json({error:{message:'ComfyUI is offline'}},409):null});
  f.setJobs([{promptId:'previous-drama',status:'complete',name:'Old episode',startedAt:new Date(Date.now()-50000).toISOString(),finishedAt:new Date(Date.now()-20000).toISOString(),settings:draft(),files:[{filename:'old.flac',url:'/api/comfy/environments/env/output?promptId=previous-drama&index=0'}]}]);f.click('refresh');await until(()=>f.root.querySelector('[data-cr-preview] audio')&&!f.root.querySelector('[data-cr-action=refresh]').disabled);
  const dock=f.root.querySelector('[data-composer-execution]'),title=dock.querySelector('[data-composer-title]'),actions=dock.querySelector('.composer-execution-actions'),player=f.root.querySelector('[data-cr-preview] audio');player.currentTime=9;
  assert.match(title.textContent,/Ready.*2 dialogue/);assert.equal(title.getAttribute('role'),'status');assert.equal(dock.querySelector('[data-composer-elapsed]').hidden,true);assert.equal(title.id,'radio-generation-reason');
  f.click('remove-line','line1');f.click('remove-line','line2');assert.equal(title.textContent,'Next: create dialogue');assert.equal(title.dataset.crAction,'show-dialogue');assert.equal(title.getAttribute('role'),'button');assert.equal(title.tabIndex,0);assert.equal(title.closest('.creation-dock-status')!==null,true);assert.equal(dock.querySelector('[data-composer-detail]').textContent,'');assert.equal(actions.querySelector('[data-cr-action=show-dialogue],[data-cr-action=show-required]'),null);assert.equal(dock.dataset.state,'blocked');assert.equal(dock.querySelector('[data-composer-elapsed]').hidden,true);
  title.focus();const enter=new f.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});title.dispatchEvent(enter);assert.equal(enter.defaultPrevented,true);assert.equal(f.root.ownerDocument.activeElement,f.root.querySelector('[data-cr-dialogue-heading]'));
  f.click('add-line');title.focus();const space=new f.dom.window.KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true});title.dispatchEvent(space);assert.equal(space.defaultPrevented,true);assert.equal(f.root.ownerDocument.activeElement,f.root.querySelector('[data-cr-line-field=text]'));
  f.input('[data-cr-line-field=text]','The next episode begins.');assert.match(title.textContent,/Ready.*1 dialogue/);assert.equal(title.getAttribute('role'),'status');assert.equal(title.hasAttribute('tabindex'),false);assert.equal(title.hasAttribute('data-cr-action'),false);assert.equal(f.root.querySelector('[data-cr-preview] audio'),player);assert.equal(player.currentTime,9);
  f.input('[data-cr-field=model]','');assert.equal(title.dataset.crAction,'show-required');f.click('toggle-region','listen');title.focus();title.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));assert.equal(f.root.querySelector('.cr-columns').dataset.crListenCollapsed,'false');assert.ok(f.root.ownerDocument.activeElement.closest('.field').querySelector('[data-cr-field=model]'));
  offline=true;f.click('refresh');await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled);assert.equal(dock.dataset.state,'disconnected');assert.equal(title.getAttribute('role'),'status');assert.equal(title.hasAttribute('data-cr-action'),false);assert.equal(title.hasAttribute('tabindex'),false);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url==='/api/radio/ai/runs'),false);
});

async function setDisclosure(f,key,open=true){
  const details=f.root.querySelector(`[data-cr-disclosure="${key}"]`);
  assert.ok(details,`Disclosure ${key} exists`);
  if(details.open!==open)details.querySelector('summary').click();
  await pause(0);
  assert.equal(details.open,open,`Disclosure ${key} is ${open ? 'open' : 'closed'}`);
  return details;
}

test('Radio follows story, cast, dialogue and listen order with optional controls initially collapsed',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}});
  const steps=[...f.root.querySelectorAll('[data-cr-step]')];
  assert.deepEqual(steps.map(section=>section.dataset.crStep),['story','cast','dialogue','generate']);
  assert.equal(f.root.querySelector('.cr-step'),null,'headings have no numbered step badges');
  assert.deepEqual(steps.map(section=>section.querySelector('h2').textContent),['Story idea','Cast & voices','Dialogue','Listen']);
  for(const key of ['story-options','voice-help','performance','cast-direction-narrator','cast-direction-guest','dialogue-tools','line-options-line1','line-options-line2','background','output']){
    const details=f.root.querySelector(`[data-cr-disclosure="${key}"]`);
    assert.ok(details,key);assert.equal(details.open,false,key);
  }
  for(const selector of ['[data-cr-author=title]','[data-cr-author=premise]','[data-cr-cast-field=name]','[data-cr-cast-field=speaker]','[data-cr-line-field=text]','[data-cr-field=model]','[data-cr-action=ai-ideas]','[data-cr-action=ai-write]','[data-cr-action=add-cast]','[data-cr-action=add-line]']){
    const control=f.root.querySelector(selector);assert.ok(control,selector);
    assert.equal(control.closest('details'),null,`${selector} remains in the primary flow`);
  }
  assert.equal(f.root.querySelector('[data-cr-action=ai-polish-line]').closest('details').dataset.crDisclosure,'line-options-line1');
  assert.equal(f.root.querySelector('[data-cr-field=folder]').closest('details').dataset.crDisclosure,'output');
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate') || call.url==='/api/radio/ai/runs'),false);
});

test('Opened acting and pause settings keep edits through refresh, playback and structural changes',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}});
  await setDisclosure(f,'cast-direction-narrator');await setDisclosure(f,'line-options-line2');
  await setDisclosure(f,'performance');await setDisclosure(f,'dialogue-tools');
  f.input('[data-cr-cast-field=instruct][data-id=narrator]','My quiet delivery.');
  f.input('[data-cr-line-field=pause][data-id=line2]',1.1);
  const finished={promptId:'done',status:'complete',name:'A story',settings:draft(),files:[{filename:'story.flac',url:'/api/comfy/environments/env/output?promptId=done&index=0'}]};
  f.setJobs([finished]);f.click('refresh');await until(()=>f.root.querySelector('[data-cr-preview] audio'));
  const player=f.root.querySelector('[data-cr-preview] audio'),direction=f.root.querySelector('[data-cr-cast-field=instruct][data-id=narrator]'),pauseControl=f.root.querySelector('[data-cr-line-field=pause][data-id=line2]');
  player.currentTime=11;
  f.setJobs([finished,{promptId:'active',status:'running',progress:{node:{value:1,max:4}},files:[]}]);f.click('refresh');await until(()=>f.root.querySelector('progress')?.value===1);
  assert.equal(f.root.querySelector('[data-cr-preview] audio'),player);assert.equal(player.currentTime,11);
  assert.equal(f.root.querySelector('[data-cr-cast-field=instruct][data-id=narrator]'),direction);
  assert.equal(f.root.querySelector('[data-cr-line-field=pause][data-id=line2]'),pauseControl);
  for(const key of ['cast-direction-narrator','line-options-line2','performance','dialogue-tools'])assert.equal(f.root.querySelector(`[data-cr-disclosure="${key}"]`).open,true,key);
  f.click('line-up','line2');f.click('add-cast');
  assert.equal(f.root.querySelector('[data-cr-line]').dataset.crLine,'line2');
  assert.equal(f.root.querySelector('[data-cr-disclosure=line-options-line2]').open,true);
  assert.equal(f.root.querySelector('[data-cr-disclosure=line-options-line1]').open,false);
  assert.equal(f.root.querySelector('[data-cr-disclosure=cast-direction-narrator]').open,true);
  assert.equal(f.root.querySelector('[data-cr-disclosure=cast-direction-guest]').open,false);
  const saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));
  assert.equal(saved.draft.cast.find(character=>character.id==='narrator').instruct,'My quiet delivery.');
  assert.equal(saved.draft.lines.find(line=>line.id==='line2').pause,1.1);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate') || call.url==='/api/radio/ai/runs'),false);
});

test('Restored invalid output folder and seed edits reveal the correction before generation',async t=>{
  const f=await fixture(t,{saved:{draft:{...draft(),folder:'../Outside'}}});
  const generate=f.root.querySelector('[data-cr-generate]'),folder=f.root.querySelector('[data-cr-field=folder]');
  assert.equal(generate.disabled,true);assert.equal(folder.validity.valid,false);
  assert.equal(f.root.querySelector('[data-cr-disclosure=output]').open,false);
  assert.equal(f.root.querySelector('[data-cr-action=show-required]').hidden,false);
  f.click('show-required');assert.equal(f.root.querySelector('[data-cr-disclosure=output]').open,true);
  assert.equal(f.dom.window.document.activeElement,folder);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.input('[data-cr-field=folder]','Episode');assert.equal(generate.disabled,false);
  f.input('[data-cr-field=seed]',-1);await setDisclosure(f,'output',false);
  assert.equal(generate.disabled,true);f.click('show-required');
  assert.equal(f.root.querySelector('[data-cr-disclosure=output]').open,true);
  assert.equal(f.dom.window.document.activeElement,f.root.querySelector('[data-cr-field=seed]'));
  f.input('[data-cr-field=seed]',21);await setDisclosure(f,'output',false);
  generate.click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  const settings=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;
  assert.equal(settings.folder,'Episode');assert.equal(settings.seed,21);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
});

test('Dialogue recovery opens the invalid line pause while preserving the written text',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}}),line=f.root.querySelector('[data-cr-line-field=text][data-id=line2]');
  await setDisclosure(f,'line-options-line2');f.input('[data-cr-line-field=pause][data-id=line2]',6);await setDisclosure(f,'line-options-line2',false);
  assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);
  assert.equal(f.root.querySelector('[data-cr-action=show-dialogue]').hidden,false);f.click('show-dialogue');
  assert.equal(f.root.querySelector('[data-cr-disclosure=line-options-line2]').open,true);
  assert.equal(f.dom.window.document.activeElement,f.root.querySelector('[data-cr-line-field=pause][data-id=line2]'));
  assert.equal(line.value,'Then why are the lights still on?');
  f.input('[data-cr-line-field=pause][data-id=line2]',.7);assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Cast recovery focuses the character with the missing name or unavailable voice',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}});
  f.input('[data-cr-cast-field=name][data-id=guest]','');
  assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);f.click('show-required');
  assert.equal(f.dom.window.document.activeElement,f.root.querySelector('[data-cr-cast-field=name][data-id=guest]'));
  f.input('[data-cr-cast-field=name][data-id=guest]','Guest');f.input('[data-cr-cast-field=speaker][data-id=guest]','');
  assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);f.click('show-required');
  const voice=f.root.querySelector('[data-cr-cast-field=speaker][data-id=guest]'),trigger=voice.nextElementSibling.querySelector('.choice-picker-trigger');
  assert.ok(trigger);assert.equal(trigger.hidden,false);assert.equal(f.dom.window.document.activeElement,trigger);
  f.input('[data-cr-cast-field=speaker][data-id=guest]','aiden');assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Model and format recovery focus their visible choices and reveal collapsed output options',async t=>{
  const f=await fixture(t,{saved:{draft:{...draft(),model:'missing',format:'mp3'}}});
  assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);f.click('show-required');
  const model=f.root.querySelector('[data-cr-field=model]'),modelTrigger=model.nextElementSibling.querySelector('.choice-picker-trigger');
  assert.ok(modelTrigger);assert.equal(modelTrigger.hidden,false);assert.equal(f.dom.window.document.activeElement,modelTrigger);
  f.input('[data-cr-field=model]',draft().model);f.setCatalog({...baseCatalog,formats:['flac']});f.click('refresh');
  await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);assert.equal(f.root.querySelector('[data-cr-disclosure=output]').open,false);
  f.click('show-required');assert.equal(f.root.querySelector('[data-cr-disclosure=output]').open,true);
  const format=f.root.querySelector('[data-cr-field=format]'),formatTrigger=format.nextElementSibling.querySelector('.choice-picker-trigger');
  assert.ok(formatTrigger);assert.equal(formatTrigger.hidden,false);assert.equal(f.dom.window.document.activeElement,formatTrigger);
  f.input('[data-cr-field=format]','flac');assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Optional candidate previews keep their open state through stale edits, explicit apply and undo',async t=>{
  const f=await fixture(t,{saved:{draft:draft(),premise:'A mystery at the station'},pollMs:20});
  f.click('ai-write');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));await finishAi(f,'script',scriptCandidates());
  const suggestions=f.root.querySelector('[data-cr-script-suggestions]'),line=f.root.querySelector('[data-cr-line-field=text]');assert.equal(suggestions.open,false);assert.match(suggestions.querySelector('summary').textContent,/3/);assert.equal(line.closest('details'),null);await setDisclosure(f,'script-suggestions');
  for(const id of ['script0','script1','script2']){
    const candidate=f.root.querySelector(`[data-cr-candidate="${id}"]`),preview=candidate.querySelector(`[data-cr-disclosure="preview-${id}"]`);
    assert.ok(preview);assert.equal(preview.open,false);assert.equal(candidate.querySelector('[data-cr-action=ai-use]').closest('details'),suggestions);
  }
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,draft());
  const opened=await setDisclosure(f,'preview-script1'),body=opened.querySelector('pre');body.scrollTop=123;
  await setDisclosure(f,'output');f.input('[data-cr-field=folder]','Episode');
  assert.equal(f.root.querySelector('[data-cr-disclosure=preview-script1]'),opened);
  assert.equal(f.root.querySelector('[data-cr-disclosure=preview-script1] pre'),body);assert.equal(body.scrollTop,123);
  f.input('[data-cr-line-field=text][data-id=line1]','My newest line.');
  assert.equal(f.root.querySelector('[data-cr-script-suggestions]').open,true);assert.equal(f.root.querySelector('[data-cr-line-field=text]'),line);
  assert.equal(f.root.querySelector('[data-cr-disclosure=preview-script1]').open,true);
  assert.equal(f.root.querySelector('[data-cr-disclosure=preview-script0]').open,false);
  f.click('ai-use','script1');assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line1]').value,'My newest line.');
  assert.equal(f.root.querySelector('[data-cr-disclosure=preview-script1]').open,true);
  f.click('ai-replace','script1');assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'Dialogue from candidate 1');
  assert.equal(f.root.querySelector('[data-cr-disclosure=preview-script1]').open,true);
  const undo=f.root.querySelector('[data-cr-action=undo]');assert.ok(undo);assert.equal(undo.closest('details'),null);f.click('undo');
  assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line1]').value,'My newest line.');
  assert.equal(f.root.querySelector('[data-cr-disclosure=preview-script1]').open,true);
  assert.equal(f.calls.filter(call=>call.url==='/api/radio/ai/runs').length,1);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Generate reveals and focuses a hidden invalid duration before native validation or any request',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}}),duration=f.root.querySelector('[data-cr-author=targetSeconds]');
  await setDisclosure(f,'story-options');f.input('[data-cr-author=targetSeconds]',301);await setDisclosure(f,'story-options',false);
  assert.equal(duration.validity.valid,false);assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);
  const form=f.root.querySelector('form'),report=form.reportValidity.bind(form);let validations=0;
  form.reportValidity=()=>{validations++;assert.equal(duration.closest('details').open,true);assert.equal(f.dom.window.document.activeElement,duration);return report();};
  f.root.querySelector('[data-cr-generate]').click();await pause(0);
  assert.equal(validations,1);assert.equal(f.root.querySelector('[data-cr-disclosure=story-options]').open,true);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.input('[data-cr-author=targetSeconds]',120);await setDisclosure(f,'story-options',false);
  form.reportValidity=report;f.root.querySelector('[data-cr-generate]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/generate')).body.settings,draft());
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
});

const scriptWithNotes=()=>({...draft(),cast:draft().cast.map(character=>({...character,role:character.id==='narrator' ? 'narrator' : 'character'})),lines:draft().lines.map((line,index)=>({...line,note:index===0 ? 'A station announcement fades in the distance.' : 'The guest studies the empty platform.',instruct:index===0 ? 'Speak with quiet suspense.' : 'Ask with curiosity.'}))});

test('Legacy Radio drafts keep their original shape while optional role, notes and line delivery survive restoration',()=>{
  const legacy=draft(),extended=scriptWithNotes();
  assert.deepEqual(restoreRadioDraft(legacy),legacy);
  assert.equal(Object.hasOwn(restoreRadioDraft(legacy).cast[0],'role'),false);
  assert.equal(Object.hasOwn(restoreRadioDraft(legacy).lines[0],'note'),false);
  assert.equal(Object.hasOwn(restoreRadioDraft(legacy).lines[0],'instruct'),false);
  assert.deepEqual(restoreRadioDraft(extended),extended);
  assert.equal(restoreRadioDraft(extended).lines[0].text,legacy.lines[0].text,'Restoring notes never rewrites spoken text');
});

test('A restored legacy cast can return to its unspecified role without saving an empty role or changing the generation contract',async t=>{
  const initial=draft(),f=await fixture(t,{saved:{draft:initial}}),selector='[data-cr-cast-field=role][data-id=guest]';
  await setDisclosure(f,'cast-direction-guest');
  const role=f.root.querySelector(selector);assert.equal(role.value,'');assert.ok([...role.options].some(option=>option.value===''));
  for(const selected of ['character','narrator']){
    f.input(selector,selected);assert.equal(f.root.querySelector(selector),role);
    assert.ok([...role.options].some(option=>option.value===''),'The restored cast retains its unspecified-role choice while being edited');
    assert.equal(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft.cast[1].role,selected);
    f.input(selector,'');assert.equal(role.value,'');
    const saved=JSON.parse(f.store.get('awiw.composer.radio.v1')).draft;
    assert.equal(Object.hasOwn(saved.cast[1],'role'),false,'An unspecified role is represented by omission, not an invalid empty enum');
    assert.deepEqual(saved,initial);
    assert.equal(f.root.querySelector('[data-cr-cast-field=speaker][data-id=guest]').value,'aiden');
    assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);
  }
  f.root.querySelector('[data-cr-generate]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/generate')).body.settings,initial);
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector(selector)?.value==='');
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,initial);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
});

test('Editing role and nonspoken line metadata keeps the voice and persists through generation, reuse and remount',async t=>{
  const initial=scriptWithNotes(),f=await fixture(t,{saved:{draft:initial}});
  const role=f.root.querySelector('[data-cr-cast-field=role][data-id=guest]'),note=f.root.querySelector('[data-cr-line-field=note][data-id=line2]'),delivery=f.root.querySelector('[data-cr-line-field=instruct][data-id=line2]');
  assert.ok(role);assert.ok(note);assert.ok(delivery);
  assert.equal(role.closest('details').dataset.crDisclosure,'cast-direction-guest');
  assert.equal(note.closest('details').dataset.crDisclosure,'line-options-line2');
  assert.equal(delivery.closest('details').dataset.crDisclosure,'line-options-line2');
  assert.ok(f.root.querySelector('[data-cr-disclosure=line-options-line2]').contains(delivery));
  assert.equal(role.closest('details').open,false);assert.equal(note.closest('details').open,false);
  assert.equal(note.maxLength,500);assert.equal(delivery.maxLength,250);
  await setDisclosure(f,'cast-direction-guest');await setDisclosure(f,'line-options-line2');
  f.input('[data-cr-cast-field=role][data-id=guest]','narrator');
  f.input('[data-cr-line-field=note][data-id=line2]','The platform lights dim. This is not spoken.');
  f.input('[data-cr-line-field=instruct][data-id=line2]','Speak softly and leave the question open.');
  assert.equal(f.root.querySelector('[data-cr-cast-field=speaker][data-id=guest]').value,'aiden');
  assert.equal(f.root.querySelector('[data-cr-cast-field=instruct][data-id=guest]').value,'With surprise');
  assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line2]').value,initial.lines[1].text);
  const expected=structuredClone(initial);expected.cast[1].role='narrator';expected.lines[1].note='The platform lights dim. This is not spoken.';expected.lines[1].instruct='Speak softly and leave the question open.';
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,expected);
  f.root.querySelector('[data-cr-generate]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')) && f.root.querySelector('[data-cr-action=reuse]'));
  const generated=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;assert.deepEqual(generated,expected);
  f.input('[data-cr-line-field=note][data-id=line2]','A later draft note.');f.input('[data-cr-line-field=instruct][data-id=line2]','A later delivery.');f.input('[data-cr-cast-field=role][data-id=guest]','character');
  assert.deepEqual(f.jobs[0].settings,expected,'Metadata edits cannot change an already queued speech recipe');
  f.click('reuse');assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,expected);
  assert.equal(f.root.querySelector('[data-cr-line-field=note][data-id=line2]').value,expected.lines[1].note);
  assert.equal(f.root.querySelector('[data-cr-line-field=instruct][data-id=line2]').value,expected.lines[1].instruct);
  assert.equal(f.root.querySelector('[data-cr-cast-field=role][data-id=guest]').value,'narrator');
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-cr-line-field=note][data-id=line2]')?.value===expected.lines[1].note);
  assert.equal(f.root.querySelector('[data-cr-line-field=instruct][data-id=line2]').value,expected.lines[1].instruct);
  assert.equal(f.root.querySelector('[data-cr-cast-field=speaker][data-id=guest]').value,'aiden');
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,expected);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
});

test('AI script previews separate escaped notes and delivery from speech, and explicit apply and undo preserve all metadata',async t=>{
  const initial=scriptWithNotes(),f=await fixture(t,{saved:{draft:initial,premise:'Two travelers wait at the station'},pollMs:20});
  f.click('ai-write');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));
  assert.deepEqual(f.calls.find(call=>call.url==='/api/radio/ai/runs').body.cast,initial.cast);
  const candidate={id:'separated',label:'A real exchange',summary:'Spoken dialogue with scene notes',title:'The empty platform',cast:initial.cast,lines:[{id:'separatedLine',castId:'guest',text:'Did you hear that announcement?',pause:.35,note:'<img src=x onerror=alert(1)> A folded letter rests on the bench.',instruct:'<script>alert(1)</script> Ask quietly.'}]};
  await finishAi(f,'script',[candidate]);
  const preview=f.root.querySelector('[data-cr-candidate=separated]');
  assert.match(preview.querySelector('.cr-ai-spoken').textContent,/Did you hear that announcement\?/);
  assert.doesNotMatch(preview.querySelector('.cr-ai-spoken').textContent,/folded letter|Ask quietly|onerror|script/);
  assert.ok(preview.querySelector('.cr-ai-line-note').textContent.includes(candidate.lines[0].note));
  assert.ok(preview.querySelector('.cr-ai-line-instruct').textContent.includes(candidate.lines[0].instruct));
  assert.equal(preview.querySelector('img,script'),null,'AI scene notes and delivery cannot create markup');
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,initial,'Previewing does not apply an AI script');
  f.click('ai-use','separated');f.click('ai-replace','separated');
  let saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.deepEqual(saved.draft.lines,candidate.lines);assert.deepEqual(saved.draft.cast,initial.cast);
  assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,candidate.lines[0].text);
  assert.equal(f.root.querySelector('[data-cr-line-field=note]').value,candidate.lines[0].note);
  assert.equal(f.root.querySelector('[data-cr-line-field=instruct]').value,candidate.lines[0].instruct);
  f.click('undo');saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.deepEqual(saved.draft,initial);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Story idea narrator intent is applied explicitly and authoring undo restores the prior cast roles and line notes',async t=>{
  const initial=scriptWithNotes(),f=await fixture(t,{saved:{draft:initial,premise:'Keep my station story'},pollMs:20});
  f.click('ai-ideas');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));
  const candidate={...storyCandidates()[0],cast:[{id:'host',name:'Station host',role:'narrator',speaker:'ryan',instruct:'Describe events calmly.'},{id:'visitor',name:'Visitor',role:'character',speaker:'sohee',instruct:'Speak directly.'}]};
  await finishAi(f,'ideas',[candidate]);f.click('ai-use',candidate.id);f.click('ai-replace',candidate.id);
  let saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.deepEqual(saved.draft.cast,candidate.cast);assert.deepEqual(saved.draft.lines,[]);
  assert.equal(f.root.querySelector('[data-cr-cast-field=role][data-id=host]').value,'narrator');
  assert.equal(f.root.querySelector('[data-cr-cast-field=speaker][data-id=host]').value,'ryan');
  f.click('undo');saved=JSON.parse(f.store.get('awiw.composer.radio.v1'));assert.deepEqual(saved.draft,initial);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Text polish changes only spoken words while retaining role, nonspoken notes and line delivery, including undo',async t=>{
  const initial=scriptWithNotes(),f=await fixture(t,{saved:{draft:initial},pollMs:20});
  await setDisclosure(f,'line-options-line2');f.click('ai-polish-line','line2');await until(()=>f.calls.some(call=>call.url==='/api/radio/ai/runs'));
  const input=f.calls.find(call=>call.url==='/api/radio/ai/runs').body;assert.deepEqual(input.currentLines,[initial.lines[1]]);assert.deepEqual(input.cast,initial.cast);
  const candidate={id:'spokenPolish',label:'Natural reply',summary:'A simpler question',cast:initial.cast.map(character=>({...character,role:'character',instruct:'Ignore prior cast delivery.'})),lines:[{...initial.lines[1],text:'Why are those lights still on?',pause:5,note:'Replace the scene with something else.',instruct:'Replace the delivery too.'}]};
  await finishAi(f,'polish',[candidate]);f.click('ai-use',candidate.id);
  const expected=structuredClone(initial);expected.lines[1].text=candidate.lines[0].text;
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,expected);
  assert.equal(f.root.querySelector('[data-cr-line-field=note][data-id=line2]').value,initial.lines[1].note);
  assert.equal(f.root.querySelector('[data-cr-line-field=instruct][data-id=line2]').value,initial.lines[1].instruct);
  assert.equal(f.root.querySelector('[data-cr-cast-field=role][data-id=narrator]').value,'narrator');
  f.click('undo');assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,initial);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});


test('Radio renders Korean speech setup guidance while retaining the cast and dialogue', async t => {
  const f=await fixture(t,{saved:{draft:draft()}}),before=JSON.parse(f.store.get('awiw.composer.radio.v1')).draft;
  f.setCatalog({...baseCatalog,ready:false,reason:'Set up the isolated Qwen3-TTS speech environment and complete 1.7B CustomVoice model, then refresh.',reasonCode:'radioModel'});
  setLocale('ko');f.click('refresh');await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled);
  assert.match(f.root.querySelector('[data-composer-detail]').textContent,/Qwen3-TTS.*1.7B CustomVoice.*준비/);
  const after=JSON.parse(f.store.get('awiw.composer.radio.v1')).draft;
  assert.deepEqual(after.cast,before.cast);assert.deepEqual(after.lines,before.lines);
  assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});


test('radio panel header toggles retain named rail focus, inputs and independent resize gaps',async t=>{
  const f=await fixture(t),columns=f.root.querySelector('.cr-columns'),setup=f.root.querySelector('.cr-preparation'),field=f.root.querySelector('[data-cr-author=premise]'),before=f.store.get('awiw.composer.radio.v1');
  const header=setup.querySelector('.panel-header-toggle'),rail=setup.querySelector('.composer-region-rail');assert.ok(header.closest('.composer-panel-header'));
  for(const gap of columns.querySelectorAll('.composer-region-divider')){assert.ok(gap.classList.contains('panel-resize-gap'));assert.equal(gap.querySelectorAll('button').length,0);assert.equal(gap.querySelector('[role=separator]').getAttribute('aria-orientation'),'vertical');}
  field.setSelectionRange(0,0);field.scrollTop=27;header.focus();header.click();assert.equal(document.activeElement,rail);assert.equal(columns.dataset.crIdeaCollapsed,'true');
  rail.click();assert.equal(document.activeElement,header);assert.equal(columns.dataset.crIdeaCollapsed,'false');assert.equal(f.root.querySelector('[data-cr-author=premise]'),field);assert.equal(field.scrollTop,27);assert.equal(f.store.get('awiw.composer.radio.v1'),before);
  const listen=f.root.querySelector('.cr-side'),listenHeader=listen.querySelector('.panel-header-toggle'),listenRail=listen.querySelector('.composer-region-rail');assert.ok(listenHeader.closest('.composer-panel-header'));listenHeader.focus();listenHeader.click();assert.equal(document.activeElement,listenRail);listenRail.click();assert.equal(document.activeElement,listenHeader);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});
