import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createRadioComposer, restoreRadioDraft, safeRadioMediaUrl } from '../src/composer-radio.js';
import { setLocale } from '../src/i18n.js';

const json=(value,status=200)=>new Response(JSON.stringify(value),{status});
const baseCatalog={ready:true,models:['Qwen3-TTS-12Hz-1.7B-CustomVoice'],speakers:[{id:'sohee',label:'Sohee'},{id:'ryan',label:'Ryan'},{id:'aiden',label:'Aiden'}],languages:['Korean','English'],formats:['flac','mp3'],defaults:{model:'Qwen3-TTS-12Hz-1.7B-CustomVoice'},backgroundSupported:true,outputLocation:{root:'D:\\Output'}};
const draft=()=>({model:'Qwen3-TTS-12Hz-1.7B-CustomVoice',language:'English',cast:[{id:'narrator',name:'Narrator',speaker:'ryan',instruct:'Calmly'},{id:'guest',name:'Guest',speaker:'aiden',instruct:'With surprise'}],lines:[{id:'line1',castId:'narrator',text:'The last train has gone.',pause:.4},{id:'line2',castId:'guest',text:'Then why are the lights still on?',pause:.8}],seed:13,format:'flac',folder:'',background:null});
async function until(predicate){for(let i=0;i<150;i++){if(predicate())return;await pause(10);}assert.fail('Radio UI did not settle');}
async function fixture(t,{saved,offline=false,aiReady=true,storageAvailable=true,pollMs=100000,fetchOverride}={}){
  setLocale('en');
  const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost:4173',pretendToBeVisual:true}),original={};
  for(const key of ['document','window','AbortController','DOMException','CustomEvent']){original[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  const store=new Map(saved ? [['awiw.composer.radio.v1',JSON.stringify(saved)]] : []),calls=[],moves=[],workflows=[],toasts=[];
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
  const root=dom.window.document.querySelector('#root'),client=createRadioComposer({fetcher,storage:storageAvailable ? {getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)} : null,navigate:(...args)=>moves.push(args),openWorkflow:value=>workflows.push(value),toast:value=>toasts.push(value),pollMs});
  client.mount(root);
  t.after(()=>{client.unmount();dom.window.close();for(const key of Object.keys(original))if(original[key])Object.defineProperty(globalThis,key,original[key]);else delete globalThis[key];setLocale('en');});
  const input=(selector,value)=>{const field=root.querySelector(selector);assert.ok(field,selector);if(field.type==='checkbox')field.checked=value;else field.value=value;field.dispatchEvent(new dom.window.Event(field.tagName==='SELECT' || field.type==='checkbox' ? 'change' : 'input',{bubbles:true}));return field;};
  const click=(action,value)=>{const control=[...root.querySelectorAll(`[data-cr-action="${action}"]`)].find(item=>value===undefined || item.dataset.value===value);assert.ok(control,action);control.click();};
  await until(()=>!root.querySelector('[data-cr-action=refresh]').disabled && !root.textContent.includes('Checking local writing'));
  return {client,root,dom,store,calls,moves,workflows,toasts,input,click,setJobs:value=>{jobs=value;},setRun:value=>{aiRun=value;},setAudio:value=>{audio=value;},setCatalog:value=>{catalog=value;},setEnvironments:value=>{environments=value;},get jobs(){return jobs;}};
}

test('Radio draft sanitizes fields, preserves IDs and rejects external audio URLs',()=>{
  const value=restoreRadioDraft({...draft(),seed:-1,format:'exe',extra:42,cast:[{id:'same',name:'One',speaker:'ryan'},{id:'same',name:'Two'}],lines:[{id:'x',castId:'same',text:'Hello',pause:99}]});
  assert.equal(value.seed,0);assert.equal(value.format,'flac');assert.equal(value.extra,undefined);assert.notEqual(value.cast[0].id,value.cast[1].id);assert.equal(value.lines[0].pause,.4);
  assert.equal(safeRadioMediaUrl('javascript:alert(1)'), '');assert.equal(safeRadioMediaUrl('//host/audio.mp3'),'');assert.equal(safeRadioMediaUrl('/api/comfy/../../secret'),'');assert.equal(safeRadioMediaUrl('/api/comfy/a\\b'), '');assert.equal(safeRadioMediaUrl('/api/gallery/images/a/file',true),'/api/gallery/images/a/file');
});

test('Offline Radio authoring stays functional and persists stable cast, dialogue and pauses',async t=>{
  const f=await fixture(t,{offline:true,aiReady:false});assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);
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
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;assert.equal(body.name,'The last train');assert.deepEqual(body.settings,draft());assert.equal(body.settings.targetSeconds,undefined);assert.equal(body.settings.premise,undefined);
  f.input('[data-cr-line-field=text][data-id=line1]','New draft');assert.equal(f.jobs[0].settings.lines[0].text,'The last train has gone.');f.click('reuse');assert.equal(f.root.querySelector('[data-cr-line-field=text][data-id=line1]').value,'The last train has gone.');f.click('workflow');assert.equal(f.workflows[0].environmentId,'env');assert.equal(f.workflows[0].format,'comfy-ui');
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

test('Unavailable model choice stays visible and writing survives environment changes',async t=>{
  const f=await fixture(t,{saved:{draft:{...draft(),model:'missing'}}});assert.equal(f.root.querySelector('[data-cr-field=model]').value,'missing');assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);assert.equal(f.root.querySelector('[data-cr-environment]'),null);
  f.setEnvironments([{id:'env',name:'One'},{id:'second',name:'Two'}]);f.click('refresh');await until(()=>f.root.querySelector('[data-cr-environment]'));f.input('[data-cr-environment]','second');await until(()=>f.calls.some(call=>call.url.includes('/second/radio/jobs')));assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'The last train has gone.');assert.equal(JSON.parse(f.store.get('awiw.composer.radio.v1')).environmentId,'second');
});

test('Shared cancellation targets one Radio job and memory release is disabled during generation',async t=>{
  const f=await fixture(t);f.setJobs([{promptId:'work',status:'running',files:[]}]);f.click('refresh');await until(()=>f.root.querySelector('[data-cr-action=stop]'));assert.equal(f.root.querySelector('[data-cr-action=release]').disabled,true);f.click('stop','work');await until(()=>f.calls.some(call=>call.url.endsWith('/cancel')));assert.deepEqual(f.calls.find(call=>call.url.endsWith('/cancel')).body,{promptId:'work'});
  f.setJobs([]);f.click('refresh');await until(()=>!f.root.querySelector('[data-cr-action=release]').disabled);f.click('release');await until(()=>f.calls.some(call=>call.url.endsWith('/memory/release')));assert.deepEqual(f.calls.find(call=>call.url.endsWith('/memory/release')).body,{});
});

test('Storage failure is visible while manual editing still works',async t=>{
  const f=await fixture(t,{storageAvailable:false});assert.match(f.root.querySelector('[data-cr-storage]').textContent,/Could not save/);f.click('add-line');f.input('[data-cr-line-field=text]','Still writing');assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'Still writing');
});

test('Network uncertainty blocks duplicate submit until job history reconnects',async t=>{
  let dropped=true;const f=await fixture(t,{saved:{draft:draft()},fetchOverride:async url=>{if(url.endsWith('/generate') && dropped){dropped=false;throw new Error('Connection lost');}}});f.root.querySelector('[data-cr-generate]').click();await until(()=>f.root.querySelector('[data-cr-action=reconnect]'));assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);assert.match(f.root.textContent,/already have started/);f.click('reconnect');await until(()=>!f.root.querySelector('[data-cr-generate]').disabled);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
});

test('Radio limits match speech and AI contracts and overlong drafts stay editable',async t=>{
  const f=await fixture(t,{saved:{draft:{...draft(),lines:Array.from({length:13},(_,index)=>({id:'line'+index,castId:'narrator',text:'a'.repeat(1000),pause:.4}))},targetSeconds:15}});
  assert.equal(f.root.querySelector('[data-cr-author=targetSeconds]').min,'15');assert.equal(f.root.querySelector('[data-cr-author=targetSeconds]').max,'300');assert.equal(f.root.querySelector('[data-cr-line-field=text]').maxLength,1000);assert.equal(f.root.querySelector('[data-cr-line-field=pause]').max,'5');assert.equal(f.root.querySelector('[data-cr-cast-field=instruct]').maxLength,500);assert.equal(f.root.querySelector('[data-cr-cast-field=name]').maxLength,60);
  assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);assert.match(f.root.querySelector('[data-cr-script-error]').textContent,/12,000/);f.click('remove-line','line12');assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);f.input('[data-cr-cast-field=name][data-id=guest]','narrator');assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);
});

test('Background capability checks block invalid generation while preserving audio across refresh',async t=>{
  const f=await fixture(t,{saved:{draft:draft()}});f.setAudio([{id:'song1',mediaType:'audio',name:'Rain',audioUrl:'/api/gallery/images/song1/file'}]);f.click('background-open');await until(()=>f.root.querySelector('[data-cr-action=background-use]'));f.click('background-use','song1');const audio=f.root.querySelector('[data-cr-background] audio');audio.currentTime=12;
  f.setCatalog({...baseCatalog,backgroundSupported:false});f.click('refresh');await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cr-background] audio'),audio);assert.equal(audio.currentTime,12);assert.equal(f.root.querySelector('[data-cr-generate]').disabled,true);assert.match(f.root.querySelector('[data-cr-background-warning]').textContent,/mixing is not ready/);f.click('background-remove');assert.equal(f.root.querySelector('[data-cr-generate]').disabled,false);
});

test('Gallery episode reopen after leaving the route restores its title and script without a previous background preview',async t=>{
  const f=await fixture(t,{saved:{draft:draft(),title:'Old episode'}});f.setAudio([{id:'oldBackground',mediaType:'audio',name:'Previous rain soundtrack',audioUrl:'/api/gallery/images/oldBackground/file'}]);f.click('background-open');await until(()=>f.root.querySelector('[data-cr-action=background-use]'));f.click('background-use','oldBackground');assert.ok(f.root.querySelector('[data-cr-background] audio'));
  f.client.unmount();const settings={...draft(),lines:[{id:'galleryLine',castId:'guest',text:'A new episode starts here.',pause:.2}],background:{assetId:'newBackground',volumeDb:-24,loop:false}};f.client.openAsset({settings,title:'From Gallery',sourceReference:{type:'gallery',id:'radio_asset'}});assert.deepEqual(f.moves.at(-1),['composer','radio']);
  f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cr-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cr-author=title]').value,'From Gallery');assert.equal(f.root.querySelector('[data-cr-line-field=text]').value,'A new episode starts here.');assert.equal(f.root.querySelector('[data-cr-background] strong').textContent,'newBackground');assert.equal(f.root.querySelector('[data-cr-background] audio'),null);assert.doesNotMatch(f.root.querySelector('[data-cr-background]').textContent,/Previous rain/);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.radio.v1')).draft,settings);
  const generate=f.root.querySelector('[data-cr-generate]'),toolbar=f.root.querySelector('.cr-toolbar'),scroll=f.root.querySelector('.cr-scroll');assert.equal(generate.closest('.cr-toolbar'),toolbar);assert.equal(scroll.contains(toolbar),false,'Generation actions stay outside the scrolling authoring surface');assert.ok(scroll.contains(f.root.querySelector('[data-cr-author=title]')));assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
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
