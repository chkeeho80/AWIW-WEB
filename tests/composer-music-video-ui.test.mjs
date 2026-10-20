import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createMusicVideoComposer, safeMusicVideoUrl } from '../src/composer-music-video.js';
import { setLocale } from '../src/i18n.js';

const json=(value,status=200)=>new Response(JSON.stringify(value),{status});
const clone=structuredClone;
const source={assetId:'song',name:'Original recording',duration:12.34,revision:'a'.repeat(64),url:'/api/gallery/images/song/file',lyrics:'[Verse]\nThe original words',style:'Warm acoustic pop',settings:{recipeId:'ace-step-1.5',seed:151,bpm:90}};
const basic={recipeId:'minimax-h3',mode:'text',width:640,height:384,fps:24,frames:145,steps:20,cfg:1,seed:0,memoryMode:'balanced',models:{primary:'h3.safetensors',textEncoder:'text.safetensors',vae:'vae.safetensors'},loras:[],generateAudio:false,samplingProfileId:'base',sourceId:'',lastSourceId:'',output:{format:'mp4',folder:'AWIW/MusicVideo'}};
const h3={id:'minimax-h3',family:'h3',name:'MiniMax H3',available:true,modes:['text','image'],defaults:basic,models:{primary:['h3.safetensors'],textEncoders:['text.safetensors'],vaes:['vae.safetensors']},limits:{frames:{min:9,max:361,step:4,offset:1},fps:{min:24,max:24}},samplingProfiles:[{id:'base',name:'Original 20 steps',steps:20,available:true},{id:'fast',name:'4-step v1.2',steps:4,fixedSteps:true,available:true,loraRequired:true,loraPattern:'light4',matchingLoras:['light4.safetensors']}]};
const catalog={recipes:[h3,{...clone(h3),id:'wan22',family:'wan22',name:'Wan',modes:['image'],defaults:{...clone(basic),recipeId:'wan22',mode:'image',models:{...basic.models,secondary:'low.safetensors'}},models:{...clone(h3.models),secondary:['low.safetensors']}}]};
const plan={id:'plan',scenes:[{id:'scene-a',index:0,title:'Opening',prompt:'A kite rises from a grassy hill.',start:0,end:6.17,duration:6.17,frames:149},{id:'scene-b',index:1,title:'Flight',prompt:'The kite sails toward the open sky.',start:6.17,end:12.34,duration:6.17,frames:149}]};
const sampleWork=(id='work')=>({id,revision:1,name:'Music video',source:clone(source),environmentId:'env',executionBinding:{environmentId:'env',identity:'install'},concept:'',settings:clone(basic),plan:null,planStale:false,execution:{status:'draft',scenes:[],exports:[]},updatedAt:'2026-10-17T01:00:00.000Z'});
async function until(check) {for(let i=0;i<180;i++){if(check())return;await pause(10);}assert.fail('Music video UI did not settle');}
async function fixture(t,{works=[],remembered,fetchOverride,pollMs=100000}={}) {
  const dom=new JSDOM('<div id="root"></div>',{url:'http://127.0.0.1:4173',pretendToBeVisual:true}),original={};
  for(const name of ['window','document','AbortController','DOMException','CustomEvent']){original[name]=Object.getOwnPropertyDescriptor(globalThis,name);Object.defineProperty(globalThis,name,{configurable:true,value:dom.window[name]});}
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
  const records=new Map(works.map(work=>[work.id,clone(work)])),store=new Map(remembered?[['awiw.composer.music-video.v1',JSON.stringify(remembered)]]:[]),calls=[],moves=[],toasts=[];
  let nextId=0;
  const fetcher=async(url,options={})=>{
    const body=options.body?JSON.parse(options.body):undefined;calls.push({url,body,method:options.method||'GET'});
    if(fetchOverride){const response=await fetchOverride(url,body,{records,calls,options});if(response)return response;}
    if(url==='/api/comfy/environments')return json({items:[{id:'env',name:'Installed Comfy',currentForNewWork:true,executionBinding:{environmentId:'env',identity:'install'}},{id:'other',name:'Other Comfy',executionBinding:{environmentId:'other',identity:'other-install'}}]});
    if(url.endsWith('/video/catalog'))return json(catalog);
    if(url==='/api/music-video/status')return json({ready:true,textModelId:'writer',models:[{id:'writer',name:'Local writer',installed:true},{id:'comfy-te',provider:'comfy',name:'Native encoder',installed:true}]});
    if(url.startsWith('/api/gallery/images?'))return json({items:[{id:'song',file:'Original recording.flac',mediaType:'audio',availability:'available',duration:12.34}],total:1});
    if(url.startsWith('/api/music-video/sources/'))return json({...clone(source),assetId:url.split('/').at(-1)});
    if(url==='/api/music-video/works'&&!body)return json({items:[...records.values()].map(value=>clone(value))});
    if(url==='/api/music-video/works'&&body){const value={...sampleWork('new-'+(++nextId)),name:body.name,source:{...clone(source),assetId:body.assetId},environmentId:body.environmentId,executionBinding:body.executionBinding,settings:body.settings,presentation:body.presentation};records.set(value.id,value);return json(value,201);}
    const match=url.match(/^\/api\/music-video\/works\/([^/]+)(?:\/(plan|produce|generate|stop|save))?$/);if(match){const work=records.get(match[1]);if(!work)return json({error:{message:'Missing work'}},404);if(!body)return json(work);
      if(match[2]==='stop'){work.execution.status='canceled';work.revision++;return json(work);}
      if(body.revision!==work.revision)return json({error:{message:'Changed in another view'}},409);
      if(match[2]==='plan'){work.revision+=2;work.previewPlan=clone(plan);return json({revision:work.revision,plan});}
      if(match[2]==='produce'){if(!work.plan||work.planStale){work.plan=clone(plan);work.planStale=false;}work.execution={...work.execution,status:'running',scenes:work.plan.scenes.map(row=>({...row,status:'queued',takes:[]}))};work.revision++;return json(work,202);}
      if(match[2]==='generate'){work.execution={...work.execution,status:'running',scenes:work.plan.scenes.map(row=>({...row,status:'queued',takes:[]}))};work.revision++;return json(work,202);}
      if(match[2]==='save'){work.execution.status='assembling';work.revision++;return json(work,202);}
      if(body.plan){work.plan=clone(body.plan);work.previewPlan=null;work.planStale=false;}else{if(body.concept!==undefined){if(work.plan&&work.concept!==body.concept)work.planStale=true;work.concept=body.concept;}if(body.presentation){if(work.plan&&JSON.stringify(work.presentation)!==JSON.stringify(body.presentation))work.planStale=true;work.presentation=body.presentation;}if(body.settings){if(work.plan&&JSON.stringify(work.settings)!==JSON.stringify(body.settings))work.planStale=true;work.settings=body.settings;}if(body.name!==undefined)work.name=body.name;if(body.scenes){assert.ok(work.plan);for(const row of body.scenes)Object.assign(work.plan.scenes.find(scene=>scene.id===row.id),row);}}
      work.revision++;return json(work);
    }
    throw new Error('Unexpected request '+url);
  };
  const root=dom.window.document.querySelector('#root'),client=createMusicVideoComposer({fetcher,storage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)},navigate:(...values)=>moves.push(values),toast:value=>toasts.push(value),pollMs});
  await client.mount(root);
  t.after(async()=>{try{await client.flush();}catch{}client.unmount();dom.window.close();for(const [name,descriptor]of Object.entries(original))if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];setLocale('en');});
  const click=async(action,value)=>{const node=[...root.querySelectorAll(`[data-cmv-action="${action}"]`)].find(node=>value===undefined||node.dataset.value===value);assert.ok(node,action);assert.equal(node.disabled,false,action);node.click();await pause(0);};
  const input=(selector,value,event='input')=>{const field=root.querySelector(selector);assert.ok(field,selector);field.value=value;field.dispatchEvent(new dom.window.Event(event,{bubbles:true}));return field;};
  return {client,root,dom,records,store,calls,moves,toasts,click,input,fetcher};
}
const current=f=>f.records.get(JSON.parse(f.store.get('awiw.composer.music-video.v1')).activeId);
async function choose(f,id='song'){f.client.openAsset({assetId:id});await f.client.mount(f.root);await until(()=>f.root.querySelector('[data-cmv-source] strong')&&!f.root.querySelector('[data-cmv-action=plan]').disabled);}

test('a music video starts deliberately from a real song and retains its recorded lyrics and style',async t=>{
  const f=await fixture(t);assert.equal(f.root.querySelector('.cmv-scroll').hidden,true);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  const heading=f.root.querySelector('.cmv-studio-heading');assert.equal(heading.closest('[hidden]'),null);assert.match(heading.textContent,/EXPERIMENTAL.*DEVELOPMENT ON HOLD/);assert.match(heading.textContent,/Saved works and media remain available/);
  await f.click('music');assert.deepEqual(f.moves.at(-1),['composer','music']);
  await choose(f);assert.equal(current(f).source.duration,12.34);assert.equal(current(f).settings.steps,4);assert.equal(current(f).settings.samplingProfileId,'fast');assert.equal(current(f).settings.loras[0].name,'light4.safetensors');
  assert.match(f.root.querySelector('[data-cmv-source]').textContent,/The original words/);assert.match(f.root.querySelector('[data-cmv-source]').textContent,/Warm acoustic pop/);assert.equal(f.root.querySelector('[data-cmv-source] textarea'),null);assert.equal(f.root.querySelector('audio').autoplay,false);assert.deepEqual(f.moves.at(-1),['director','music-video']);
  assert.equal(f.root.querySelector('.cmv-studio-heading').closest('[hidden]'),null);
});

test('Korean experimental status keeps existing saved work accessible without changing it',async t=>{
  setLocale('ko');const work=sampleWork();const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});
  assert.match(f.root.querySelector('.cmv-studio-heading').textContent,/실험적 기능 · 개발 보류/);assert.match(f.root.querySelector('.cmv-studio-heading').textContent,/저장된 작업과 미디어는 계속 열 수 있습니다/);
  assert.equal(f.root.querySelector('.cmv-scroll').hidden,false);assert.equal(f.root.querySelector('[data-cmv-action=generate]').disabled,false);assert.equal(f.calls.some(call=>call.body),false);assert.deepEqual(current(f).source,work.source);
});

test('Experimental music video AI settings open the shared setup without navigating or starting production',async t=>{
  const work=sampleWork(),f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'},fetchOverride:async url=>url==='/api/prompts/ai/status'?json({runtime:{ready:true,status:'ready',models:[]},runs:[],activeRun:null}):null});
  const concept=f.root.querySelector('[data-cmv-concept]');concept.value='Preserve unsaved text';
  const before=clone(current(f)),moves=f.moves.length;
  await f.click('ai-setup');await until(()=>f.dom.window.document.querySelector('[data-composer-ai-setup] [data-p-ai-dialog=settings]'));
  assert.equal(f.moves.length,moves);assert.equal(f.root.querySelector('[data-cmv-concept]'),concept);assert.equal(concept.value,'Preserve unsaved text');assert.deepEqual(current(f),before);
  assert.equal(f.calls.some(call=>call.method==='POST'),false);assert.match(f.root.querySelector('.cmv-studio-heading').textContent,/EXPERIMENTAL.*DEVELOPMENT ON HOLD/);
  f.client.unmount();assert.equal(f.dom.window.document.querySelector('[data-composer-ai-setup]'),null);
});

test('scene suggestion is a preview with an explicit apply step and uses the returned revision',async t=>{
  const f=await fixture(t);await choose(f);const workId=current(f).id;f.input('[data-cmv-ai-model]','writer','change');await f.click('plan');await until(()=>!f.root.querySelector('[data-cmv-plan-preview]').hidden);
  assert.equal(f.records.get(workId).plan,null);assert.equal(f.root.querySelector('[data-cmv-action=generate]').disabled,false);assert.equal(f.calls.find(call=>call.url.endsWith('/plan')).body.modelId,'writer');assert.equal(f.calls.find(call=>call.url.endsWith('/plan')).body.preview,true);
  assert.equal(f.root.querySelector('[data-cmv-ai-model] option[value=comfy-te]'),null);assert.equal(f.root.querySelectorAll('[data-cmv-plan-preview] .cmv-scene').length,2);
  await f.click('apply-plan');await until(()=>f.records.get(workId).plan!==null);assert.deepEqual(f.records.get(workId).plan.scenes,plan.scenes);assert.equal(f.root.querySelector('[data-cmv-action=generate]').disabled,false);assert.equal(f.calls.findLast(call=>call.url==='/api/music-video/works/'+workId&&call.body).body.revision,3);
});

test('one create action starts whole-song production without a manual suggestion or apply step',async t=>{
  const f=await fixture(t);await choose(f);const workId=current(f).id;
  assert.equal(f.root.querySelector('[data-cmv-action=generate]').disabled,false);
  assert.equal(f.root.querySelector('[data-cmv-action=generate]').textContent,'Create music video');
  f.input('[data-cmv-ai-model]','writer','change');
  await f.click('generate');await until(()=>current(f).execution.status==='running');
  const call=f.calls.find(call=>call.url.endsWith('/produce'));
  assert.equal(call.body.modelId,'writer');assert.equal(call.body.revision,1);
  assert.equal(f.calls.some(call=>call.url.endsWith('/plan')||call.url.endsWith('/generate')),false);
  assert.equal(f.calls.some(call=>call.url==='/api/music-video/works/'+workId&&call.body?.plan),false);
  assert.equal(current(f).source.lyrics,source.lyrics);assert.equal(current(f).source.style,source.style);
  assert.deepEqual(current(f).source.settings,source.settings);
});

test('performer and video choices default automatically for old work without changing the source song',async t=>{
  const f=await fixture(t,{works:[sampleWork()],remembered:{openIds:['work'],activeId:'work'}});
  for(const key of ['mode','act','gender'])assert.equal(f.root.querySelector('[data-cmv-presentation='+key+']').value,'auto');
  assert.equal(f.root.querySelector('[data-cmv-member-count]').hidden,true);
  assert.equal(f.root.querySelector('[data-cmv-action=generate]').disabled,false);
  assert.equal(f.calls.some(call=>call.body),false);assert.deepEqual(current(f).source,source);
});

test('one-click production saves a selected five-member male group and performance treatment first',async t=>{
  const f=await fixture(t);await choose(f);
  f.input('[data-cmv-presentation=mode]','performance','change');f.input('[data-cmv-presentation=act]','group','change');f.input('[data-cmv-presentation=gender]','male','change');f.input('[data-cmv-presentation=memberCount]','5');
  assert.equal(f.root.querySelector('[data-cmv-member-count]').hidden,false);
  await f.click('generate');await until(()=>current(f).execution.status==='running');
  const save=f.calls.findLast(call=>call.url==='/api/music-video/works/'+current(f).id&&call.body),produce=f.calls.find(call=>call.url.endsWith('/produce'));
  assert.deepEqual(save.body.presentation,{mode:'performance',act:'group',gender:'male',memberCount:5});assert.ok(f.calls.indexOf(save)<f.calls.indexOf(produce));
  assert.deepEqual(current(f).presentation,save.body.presentation);assert.deepEqual(current(f).source,source);
  for(const node of f.root.querySelectorAll('[data-cmv-presentation]'))assert.equal(node.disabled,true);
});

test('singer-free imagery and solo hide irrelevant counts while retaining the previous group choices',async t=>{
  const f=await fixture(t);await choose(f);f.input('[data-cmv-presentation=act]','group','change');f.input('[data-cmv-presentation=gender]','mixed','change');f.input('[data-cmv-presentation=memberCount]','6');
  f.input('[data-cmv-presentation=act]','solo','change');assert.equal(f.root.querySelector('[data-cmv-member-count]').hidden,true);assert.equal(f.root.querySelector('[data-cmv-solo-count]').hidden,false);assert.match(f.root.querySelector('[data-cmv-solo-count]').textContent,/1 performer/);
  f.input('[data-cmv-presentation=mode]','imagery','change');assert.equal(f.root.querySelector('[data-cmv-performer-options]').hidden,true);await f.client.flush();
  assert.deepEqual(current(f).presentation,{mode:'imagery',act:'solo',gender:'mixed',memberCount:6});
  f.input('[data-cmv-presentation=mode]','mixed','change');f.input('[data-cmv-presentation=act]','group','change');assert.equal(f.root.querySelector('[data-cmv-performer-options]').hidden,false);assert.equal(f.root.querySelector('[data-cmv-presentation=memberCount]').value,'6');assert.equal(f.root.querySelector('[data-cmv-presentation=gender]').value,'mixed');
});

test('changing the presentation invalidates an older optional AI suggestion and is persisted before a new plan',async t=>{
  const f=await fixture(t);await choose(f);await f.click('plan');await until(()=>!f.root.querySelector('[data-cmv-plan-preview]').hidden);
  f.input('[data-cmv-presentation=mode]','imagery','change');assert.equal(f.root.querySelector('[data-cmv-action=apply-plan]').disabled,true);await f.click('generate');await until(()=>current(f).execution.status==='running');
  assert.equal(f.calls.some(call=>call.body?.plan),false);assert.equal(current(f).presentation.mode,'imagery');assert.equal(f.calls.find(call=>call.url.endsWith('/produce')).body.revision,4);
});

test('presentation edits survive interrupted local saving and are restored with the same work revision',async t=>{
  const work=sampleWork(),presentation={mode:'mixed',act:'group',gender:'female',memberCount:3},recovery={workId:'work',revision:1,name:work.name,concept:'A bright stage',presentation,settings:clone(basic),scenes:[]};
  const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work',recovery}});assert.equal(f.root.querySelector('[data-cmv-presentation=mode]').value,'mixed');assert.equal(f.root.querySelector('[data-cmv-presentation=memberCount]').value,'3');
  await f.client.flush();assert.deepEqual(current(f).presentation,presentation);assert.equal(JSON.parse(f.store.get('awiw.composer.music-video.v1')).recovery,undefined);
});

test('in-flight saves preserve a newer performer choice rather than replacing it with the earlier response',async t=>{
  let release,entered;const inside=new Promise(resolve=>{entered=resolve;});let first=true;
  const f=await fixture(t,{fetchOverride:async(url,body)=>{if(body&&url.includes('/works/new-')&&first){first=false;entered();await new Promise(resolve=>{release=resolve;});}}});await choose(f);
  f.input('[data-cmv-presentation=act]','group','change');const saving=f.client.flush();await inside;f.input('[data-cmv-presentation=gender]','female','change');f.input('[data-cmv-presentation=memberCount]','7');release();await saving;
  assert.deepEqual(current(f).presentation,{mode:'auto',act:'group',gender:'female',memberCount:7});assert.equal(f.root.querySelector('[data-cmv-presentation=memberCount]').value,'7');
});

test('invalid visible group size blocks production while hidden group size does not block solo or imagery',async t=>{
  const f=await fixture(t);await choose(f);f.input('[data-cmv-presentation=act]','group','change');f.root.querySelector('[data-cmv-presentation=memberCount]').focus();f.input('[data-cmv-presentation=memberCount]','21');assert.equal(f.root.querySelector('[data-cmv-action=generate]').disabled,true);assert.equal(f.calls.some(call=>call.url.endsWith('/produce')),false);
  f.input('[data-cmv-presentation=act]','solo','change');assert.equal(f.root.querySelector('[data-cmv-action=generate]').disabled,false);f.input('[data-cmv-presentation=mode]','imagery','change');assert.equal(f.root.querySelector('[data-cmv-action=generate]').disabled,false);await f.client.flush();assert.equal(current(f).presentation.memberCount,4);
});

test('one create action uses the visible fresh optional suggestion before producing',async t=>{
  const f=await fixture(t);await choose(f);await f.click('plan');await until(()=>!f.root.querySelector('[data-cmv-plan-preview]').hidden);
  await f.click('generate');await until(()=>current(f).execution.status==='running');
  const apply=f.calls.find(call=>call.body?.plan),produce=f.calls.find(call=>call.url.endsWith('/produce'));
  assert.deepEqual(apply.body.plan,plan);assert.equal(apply.body.revision,3);assert.equal(produce.body.revision,4);
  assert.ok(f.calls.indexOf(apply)<f.calls.indexOf(produce));
  assert.equal(f.root.querySelector('[data-cmv-plan-preview]').hidden,true);
});

test('create saves current inputs and never applies a stale optional scene suggestion',async t=>{
  const f=await fixture(t);await choose(f);await f.click('plan');await until(()=>!f.root.querySelector('[data-cmv-plan-preview]').hidden);
  f.input('[data-cmv-concept]','Follow the new direction');await f.click('generate');await until(()=>current(f).execution.status==='running');
  assert.equal(current(f).concept,'Follow the new direction');
  assert.equal(f.calls.some(call=>call.body?.plan),false);
  const save=f.calls.findLast(call=>call.url==='/api/music-video/works/'+current(f).id&&call.body),produce=f.calls.find(call=>call.url.endsWith('/produce'));
  assert.equal(save.body.concept,'Follow the new direction');assert.equal(produce.body.revision,4);
  assert.ok(f.calls.indexOf(save)<f.calls.indexOf(produce));
});

test('create can refresh an outdated plan without requiring the user to suggest and apply again',async t=>{
  const work=sampleWork();work.plan=clone(plan);work.planStale=true;
  const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});
  assert.equal(f.root.querySelector('[data-cmv-action=generate]').disabled,false);
  await f.click('generate');await until(()=>current(f).execution.status==='running');
  assert.equal(current(f).planStale,false);assert.ok(f.calls.some(call=>call.url.endsWith('/produce')));
  assert.equal(f.calls.some(call=>call.url.endsWith('/plan')),false);
});

test('asynchronous one-click planning keeps polling and exposes its own stop action before video generation',async t=>{
  const f=await fixture(t,{pollMs:15,fetchOverride:async(url,body,{records})=>{
    if(url.endsWith('/produce')){const work=records.get(url.split('/').at(-2));work.execution.status='planning';work.execution.progress={phase:'writing-scenes'};work.revision++;return json(work,202);}
  }});await choose(f);await f.click('generate');await until(()=>f.root.querySelector('[data-composer-title]').textContent==='Writing scenes…');
  const count=f.calls.filter(call=>call.url==='/api/music-video/works/'+current(f).id&&!call.body).length;
  await until(()=>f.calls.filter(call=>call.url==='/api/music-video/works/'+current(f).id&&!call.body).length>count);
  assert.equal(f.root.querySelector('[data-cmv-action=stop]').hidden,false);
  assert.equal(f.root.querySelector('[data-cmv-action=stop]').textContent,'Stop planning');
  assert.equal(f.root.querySelector('[data-cmv-action=generate]').disabled,true);
  assert.match(f.root.querySelector('[data-composer-detail]').textContent,/recorded lyrics and style/);
  assert.equal(f.root.querySelector('[data-composer-progress] progress').hasAttribute('value'),false);
  await f.click('stop');await until(()=>current(f).execution.status==='canceled');
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('changing direction after a suggestion preserves the draft and blocks applying stale AI output',async t=>{
  const f=await fixture(t);await choose(f);await f.click('plan');await until(()=>!f.root.querySelector('[data-cmv-plan-preview]').hidden);f.input('[data-cmv-concept]','Keep my new direction');assert.equal(f.root.querySelector('[data-cmv-action=apply-plan]').disabled,true);assert.match(f.root.querySelector('[data-cmv-plan-preview]').textContent,/changed/);await f.client.flush();assert.equal(current(f).concept,'Keep my new direction');assert.equal(current(f).plan,null);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('whole-song generation carries original audio through auto-save and exposes the saved asset',async t=>{
  const work=sampleWork();work.plan=clone(plan);let reads=0;
  const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'},pollMs:15,fetchOverride:async(url,body,{records})=>{
    if(url==='/api/music-video/works/work'&&!body&&records.get('work').execution.status==='running'&&++reads>1){const value=records.get('work');value.execution={status:'saved',progress:{completed:2,total:2},scenes:plan.scenes.map((row,index)=>({...row,status:'complete',url:`/api/comfy/environments/env/output?promptId=take${index}&index=0`,selectedCandidateId:'take'+index,takes:[{promptId:'take'+index,status:'complete',files:[{filename:'clip.mp4',url:`/api/comfy/environments/env/output?promptId=take${index}&index=0`}]}]})),exports:[{id:'final',name:'Whole song',duration:12.34,url:'/api/comfy/environments/env/video/project-exports/final/file',status:'complete',assetId:'saved-mv',saveStatus:'saved'}]};value.revision++;}
  }});
  await f.click('generate');await until(()=>f.root.querySelector('[data-cmv-action=select-export]'));assert.ok(f.calls.find(call=>call.url.endsWith('/produce')));assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);assert.equal(current(f).source.duration,12.34);await f.click('select-export','final');assert.equal(f.root.querySelector('video').getAttribute('src'),'/api/comfy/environments/env/video/project-exports/final/file');assert.equal(f.root.querySelector('video').hasAttribute('muted'),false);assert.equal(f.root.querySelector('video').autoplay,false);await f.click('video-asset','saved-mv');assert.deepEqual(f.moves.at(-1),['assets','videos?asset=saved-mv']);
});

test('individual scene regeneration uses the same work and does not automatically replace the complete film',async t=>{
  const work=sampleWork();work.plan=clone(plan);const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});await f.click('regenerate','scene-b');const call=f.calls.find(call=>call.url.endsWith('/generate'));assert.deepEqual(call.body.sceneIds,['scene-b']);assert.equal(call.body.autoSave,false);assert.equal(current(f).source.assetId,'song');
});

test('save failure leaves authored direction visible and prevents generation with unsaved edits',async t=>{
  const work=sampleWork();work.plan=clone(plan);const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'},fetchOverride:async(url,body)=>url==='/api/music-video/works/work'&&body?json({error:{message:'Disk temporarily unavailable'}},503):null});f.input('[data-cmv-concept]','Do not lose this direction');await assert.rejects(f.client.flush(),/Disk temporarily unavailable/);assert.equal(f.root.querySelector('[data-cmv-concept]').value,'Do not lose this direction');assert.match(f.root.querySelector('[data-cmv-save-status]').textContent,/still in this page/);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('editing while save is in flight is serialized and does not overwrite the latest text',async t=>{
  let release,entered;const inside=new Promise(resolve=>{entered=resolve;});let first=true;
  const f=await fixture(t,{fetchOverride:async(url,body)=>{if(body&&url.includes('/works/new-')&&first){first=false;entered();await new Promise(resolve=>{release=resolve;});}}});await choose(f);f.input('[data-cmv-concept]','First version');const saving=f.client.flush();await inside;f.input('[data-cmv-concept]','Latest version');release();await saving;assert.equal(current(f).concept,'Latest version');assert.equal(f.root.querySelector('[data-cmv-concept]').value,'Latest version');assert.equal(f.root.querySelector('[data-cmv-action=plan]').disabled,false);
});

test('cross-browser revision conflict keeps local edits and never retries by overwriting remote work',async t=>{
  const work=sampleWork();const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});f.input('[data-cmv-concept]','Local unsaved idea');f.records.get('work').concept='Other browser idea';f.records.get('work').revision++;await assert.rejects(f.client.flush(),/Changed in another view/);assert.equal(f.root.querySelector('[data-cmv-concept]').value,'Local unsaved idea');assert.equal(f.records.get('work').concept,'Other browser idea');await assert.rejects(f.client.flush(),/preserved/);assert.equal(f.calls.filter(call=>call.url==='/api/music-video/works/work'&&call.body).length,1);
});

test('opening another saved work flushes current edits and closing a tab never deletes outputs or work',async t=>{
  const first=sampleWork('first'),second=sampleWork('second');second.name='Another saved music video';const f=await fixture(t,{works:[first,second],remembered:{openIds:['first'],activeId:'first'}});f.input('[data-cmv-concept]','Keep first work');f.client.openWork({workId:'second'});assert.deepEqual(f.moves.at(-1),['director','music-video']);await f.client.mount(f.root);assert.equal(f.records.get('first').concept,'Keep first work');assert.equal(f.root.querySelector('[data-composer-workbar] [role=tab][aria-selected=true]').textContent,'Another saved music video');await f.click('close-work','second');assert.equal(f.records.has('second'),true);assert.equal(f.calls.some(call=>/delete|trash/.test(call.url)),false);assert.equal(current(f).id,'first');
});

test('Open saved work lists only active music videos without exposing deleted-work management',async t=>{
  const active=sampleWork('active'),deleted={...sampleWork('deleted'),name:'Archived music video',deletedAt:'2026-10-01T00:00:00.000Z'},f=await fixture(t,{works:[active,deleted],remembered:{openIds:['active','deleted'],activeId:'active'}});
  assert.equal(f.root.querySelector('[data-composer-workbar] [data-value=deleted]'),null);
  await f.click('open');await until(()=>f.root.querySelector('.composer-saved-work-dialog')?.open);
  const dialog=f.root.querySelector('.composer-saved-work-dialog');assert.ok(dialog.querySelector('[data-cmv-action=choose-work][data-value=active]'));assert.equal(dialog.querySelector('[data-cmv-action=choose-work][data-value=deleted]'),null);assert.doesNotMatch(dialog.textContent,/Deleted works|Restore work|Archived music video/);
  assert.equal(f.records.get('deleted').deletedAt,deleted.deletedAt);assert.equal(f.calls.some(call=>call.body||/restore|delete|trash/.test(call.url)),false);
});

test('new work can use a different registered environment without reassigning an old work',async t=>{
  const work=sampleWork();const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});assert.equal(f.root.querySelector('[data-cmv-environment]'),null);await f.click('new');await until(()=>f.root.querySelector('[data-cmv-action=choose-song]'));f.input('[data-cmv-new-environment]','other','change');await f.click('choose-song','song');await until(()=>current(f).id!=='work');assert.equal(current(f).environmentId,'other');assert.equal(f.records.get('work').environmentId,'env');assert.equal(f.records.get('work').source.assetId,'song');
});

test('I2V selection requires an actual source, and missing model handoff names the current environment',async t=>{
  const f=await fixture(t);await choose(f);f.input('[data-cmv-recipe]','wan22','change');assert.equal(f.root.querySelector('[data-cmv-action=plan]').disabled,true);assert.ok(f.root.querySelector('[data-cmv-action=image]'));await f.click('hub');assert.equal(f.moves.at(-1)[0],'comfy');assert.match(f.moves.at(-1)[1],/environmentId=env/);assert.match(f.moves.at(-1)[1],/bundle=wan22/);assert.equal(new URLSearchParams(f.moves.at(-1)[1].split('?')[1]).get('returnTo'),'director/music-video');await f.client.flush();assert.equal(current(f).settings.mode,'image');assert.equal(current(f).settings.sourceId,'');
});

test('scene edits preserve song timing and important author text rather than regenerating the plan',async t=>{
  const work=sampleWork();work.plan=clone(plan);const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});f.input('[data-cmv-scene-prompt=scene-b]','A close shot of the kite folding softly to the grass.');await f.client.flush();assert.equal(current(f).plan.scenes[1].prompt,'A close shot of the kite folding softly to the grass.');assert.equal(current(f).plan.scenes[1].start,6.17);assert.equal(current(f).plan.scenes[1].end,12.34);assert.equal(f.calls.some(call=>call.url.endsWith('/plan')),false);
});

test('stale clips cannot be assembled as if they matched the edited scene settings',async t=>{
  const work=sampleWork();work.plan=clone(plan);work.execution={status:'partial',scenes:plan.scenes.map(row=>({...row,status:'stale',url:'/api/comfy/environments/env/output?promptId=old&index=0'})),exports:[]};const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});assert.equal(f.root.querySelector('[data-cmv-action=save-film]').disabled,true);assert.match(f.root.querySelector('[data-composer-detail]').textContent,/0 \/ 2/);
});

test('completed source song handoff preserves existing edited work before creating another',async t=>{
  const work=sampleWork();const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});f.input('[data-cmv-concept]','An existing music video idea');await choose(f,'second-song');assert.equal(f.records.get('work').concept,'An existing music video idea');assert.equal(current(f).source.assetId,'second-song');assert.equal(f.records.size,2);
});

test('media URL checks reject external and control-character URLs',()=>{
  assert.equal(safeMusicVideoUrl('https://example.com/movie.mp4'),'');assert.equal(safeMusicVideoUrl('//example.com/movie.mp4'),'');assert.equal(safeMusicVideoUrl('/api/comfy/\\bad'),'');assert.equal(safeMusicVideoUrl('/api/gallery/images/song/file'),'/api/gallery/images/song/file');
});

test('preflight-normalized scene settings remain the plan fingerprint through a rename and apply',async t=>{
  const f=await fixture(t,{fetchOverride:async(url,body,{records})=>{
    if(url.endsWith('/plan')){const work=records.get(url.split('/').at(-2));work.settings={...work.settings,negativePrompt:'',lastSourceId:'',output:{...work.settings.output,embedWorkflow:true}};work.previewPlan=clone(plan);work.revision+=2;return json({revision:work.revision,settings:work.settings,plan});}
  }});await choose(f);await f.click('plan');await until(()=>!f.root.querySelector('[data-cmv-plan-preview]').hidden);await f.click('rename');const dialog=f.root.querySelector('dialog[open]');dialog.querySelector('input').value='A renamed video';dialog.querySelector('form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));await until(()=>current(f).name==='A renamed video');assert.equal(f.root.querySelector('[data-cmv-action=apply-plan]').disabled,false);assert.equal(f.calls.findLast(call=>call.url.includes('/works/new-')&&call.body?.name).body.settings.output.embedWorkflow,true);await f.click('apply-plan');assert.ok(current(f).plan);
});

test('a failed plan refreshes its revision before later edits rather than manufacturing a save conflict',async t=>{
  const f=await fixture(t,{fetchOverride:async(url,body,{records})=>{if(url.endsWith('/plan')){records.get(url.split('/').at(-2)).revision+=2;return json({error:{message:'Writer is unavailable'}},422);}}});await choose(f);await f.click('plan');await until(()=>f.root.querySelector('[data-cmv-error]').textContent==='Writer is unavailable');f.input('[data-cmv-concept]','Keep writing while AI is offline');await f.client.flush();assert.equal(current(f).concept,'Keep writing while AI is offline');assert.equal(f.root.querySelector('[data-cmv-save-status]').textContent,'Work saved');
});

test('a fixed acceleration profile keeps its required steps and does not expose an ignored seed input',async t=>{
  const f=await fixture(t);await choose(f);assert.equal(f.root.querySelector('[data-cmv-setting=steps]').readOnly,true);assert.equal(f.root.querySelector('[data-cmv-setting=seed]'),null);assert.match(f.root.textContent,/Each generated scene uses a fresh seed/);
});

test('an unavailable acceleration profile does not look ready merely because base model files exist',async t=>{
  const work=sampleWork();work.settings={...basic,samplingProfileId:'fast',steps:4,loras:[]};const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});assert.equal(f.root.querySelector('[data-cmv-action=plan]').disabled,true);assert.match(f.root.querySelector('[data-cmv-settings]').textContent,/not available/);assert.equal(f.calls.some(call=>call.url.endsWith('/plan')),false);
});

test('same-revision unsaved edits recover after a reload and clear their recovery copy only after saving',async t=>{
  const work=sampleWork();work.plan=clone(plan);const recovered=clone(work.settings);recovered.width=768;
  const recovery={workId:'work',revision:1,name:'Recovered work',concept:'My unsaved direction',settings:recovered,scenes:plan.scenes.map(row=>({id:row.id,title:row.title,prompt:row.id==='scene-b'?'My unsaved closing scene':row.prompt}))};
  const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work',recovery}});assert.equal(f.root.querySelector('[data-cmv-concept]').value,'My unsaved direction');assert.equal(f.root.querySelector('[data-cmv-scene-prompt=scene-b]').value,'My unsaved closing scene');assert.equal(f.root.querySelector('[data-cmv-setting=width]').value,'768');assert.ok(JSON.parse(f.store.get('awiw.composer.music-video.v1')).recovery);await f.client.flush();assert.equal(current(f).concept,'My unsaved direction');assert.equal(current(f).plan.scenes[1].prompt,'My unsaved closing scene');assert.equal(current(f).source.lyrics,source.lyrics);assert.equal(JSON.parse(f.store.get('awiw.composer.music-video.v1')).recovery,undefined);
});

test('a recovered edit with a newer server revision stays visible locally and never overwrites the server',async t=>{
  const work=sampleWork();work.revision=2;work.concept='The other browser edit';const recovery={workId:'work',revision:1,name:work.name,concept:'My recovery',settings:clone(basic),scenes:[]};const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work',recovery}});assert.equal(f.root.querySelector('[data-cmv-concept]').value,'My recovery');assert.match(f.root.querySelector('[data-cmv-error]').textContent,/preserved/);await assert.rejects(f.client.flush(),/preserved/);assert.equal(current(f).concept,'The other browser edit');assert.equal(f.calls.some(call=>call.body&&call.url==='/api/music-video/works/work'),false);const stored=JSON.parse(f.store.get('awiw.composer.music-video.v1')).recovery;assert.equal(stored.revision,1);assert.equal(stored.concept,'My recovery');
});

test('failed edits are cached before the failed write so a page reload cannot silently discard them',async t=>{
  const f=await fixture(t,{works:[sampleWork()],remembered:{openIds:['work'],activeId:'work'},fetchOverride:async(url,body)=>url==='/api/music-video/works/work'&&body?json({error:{message:'Disk failure'}},503):null});f.input('[data-cmv-concept]','Preserve through reload');await assert.rejects(f.client.flush(),/Disk failure/);const recovery=JSON.parse(f.store.get('awiw.composer.music-video.v1')).recovery;assert.equal(recovery.concept,'Preserve through reload');assert.equal(recovery.revision,1);assert.equal(current(f).concept,'');
});

test('planning has distinct progress and can be stopped without starting any video job',async t=>{
  let release;
  const f=await fixture(t,{fetchOverride:async(url,body,{records})=>{
    if(url.endsWith('/plan')){const work=records.get(url.split('/').at(-2));work.revision++;return await new Promise(resolve=>{release=()=>resolve(json({error:{message:'Planning stopped'}},499));});}
    if(url.endsWith('/stop')){const work=records.get(url.split('/').at(-2));work.execution.status='canceled';work.revision++;release();return json(work);}
  }});await choose(f);await f.click('plan');assert.equal(f.root.querySelector('[data-composer-title]').textContent,'Writing scenes…');assert.equal(f.root.querySelector('[data-cmv-action=generate]').textContent,'Writing scenes…');assert.equal(f.root.querySelector('[data-composer-progress] progress').getAttribute('aria-label'),'Writing scenes…');assert.equal(f.root.querySelector('[data-cmv-action=stop]').textContent,'Stop planning');await f.click('stop');await until(()=>f.root.querySelector('[data-cmv-action=plan]').disabled===false);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);assert.equal(f.root.querySelector('[data-cmv-error]').hidden,true);
});

test('applying scenes does not present itself as video generation',async t=>{
  let release,entered;const inside=new Promise(resolve=>{entered=resolve;});const f=await fixture(t,{fetchOverride:async(url,body)=>{if(url.includes('/works/new-')&&body?.plan){entered();await new Promise(resolve=>{release=resolve;});}}});await choose(f);await f.click('plan');await f.click('apply-plan');await inside;assert.equal(f.root.querySelector('[data-composer-title]').textContent,'Applying scenes…');assert.equal(f.root.querySelector('[data-cmv-action=stop]').hidden,true);assert.equal(f.root.querySelector('[data-composer-progress]').hidden,true);release();await until(()=>f.root.querySelector('[data-cmv-action=generate]').disabled===false);
});

test('native node progress is visible within the current scene instead of remaining at zero until the clip ends',async t=>{
  const work=sampleWork();work.plan=clone(plan);work.execution={status:'running',progress:{currentSceneId:'scene-a',completed:0,total:2},scenes:plan.scenes.map(row=>({...row,status:row.id==='scene-a'?'running':'queued',takes:[],progress:row.id==='scene-a'?{percent:71.4,completed:10,total:14,node:{label:'Generate video and audio',value:2,max:4,percent:50}}:null})),exports:[]};const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});const gauge=f.root.querySelector('[data-composer-progress] progress');assert.equal(gauge.value,.5);assert.equal(gauge.max,2);assert.match(f.root.querySelector('[data-composer-detail]').textContent,/Generate video and audio · 2 \/ 4/);assert.equal(f.root.querySelector('[data-composer-measurement]').textContent,'25%');
});

test('native overall percentage is used when the active node has no measured sampling steps',async t=>{
  const work=sampleWork();work.plan=clone(plan);work.execution={status:'running',progress:{currentSceneId:'scene-a'},scenes:[{...plan.scenes[0],status:'running',progress:{percent:71.4,completed:10,total:14,node:{label:'Decode video',value:null,max:null,percent:null}}}],exports:[]};const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});assert.ok(Math.abs(f.root.querySelector('[data-composer-progress] progress').value-.714)<1e-9);assert.match(f.root.querySelector('[data-composer-detail]').textContent,/Decode video/);
});

test('a focused scene preview button cannot freeze later polling status or regeneration readiness',async t=>{
  const work=sampleWork();work.plan=clone(plan);work.execution={status:'running',scenes:plan.scenes.map(row=>({...row,status:row.id==='scene-a'?'complete':'running',takes:[]})),exports:[]};
  const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'},pollMs:15});
  const preview=f.root.querySelector('[data-cmv-action=select-scene][data-value=scene-a]');preview.focus();preview.click();
  assert.equal(f.dom.window.document.activeElement,preview);
  const record=current(f);record.execution={status:'saved',scenes:plan.scenes.map(row=>({...row,status:'complete',url:'/api/comfy/environments/env/output?promptId='+row.id+'&index=0'})),exports:[]};record.revision++;
  await until(()=>f.root.querySelector('[data-composer-title]').textContent==='Music video saved');
  assert.equal(f.root.querySelector('[data-cmv-scene=scene-b] small').textContent,'Completed');
  assert.equal(f.root.querySelector('[data-cmv-action=regenerate][data-value=scene-b]').disabled,false);
});

test('preserving a focused scene prompt never freezes its runtime status or regenerate button',async t=>{
  const work=sampleWork();work.plan=clone(plan);const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});
  const field=f.root.querySelector('[data-cmv-scene-prompt=scene-a]');field.closest('details').open=true;field.focus();
  f.input('[data-cmv-scene-prompt=scene-a]','Keep the authored prompt while status changes.');
  await f.click('generate');await until(()=>current(f).execution.status==='running');
  assert.equal(f.root.querySelector('[data-cmv-scene-prompt=scene-a]'),field);
  assert.equal(field.value,'Keep the authored prompt while status changes.');
  assert.equal(f.root.querySelector('[data-cmv-scene=scene-a] small').textContent,'Queued');
  assert.equal(f.root.querySelector('[data-cmv-action=regenerate][data-value=scene-a]').disabled,true);
});

test('the first regenerate click survives leaving an edited prompt and saves before starting that scene',async t=>{
  const work=sampleWork();work.plan=clone(plan);const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});
  const field=f.root.querySelector('[data-cmv-scene-prompt=scene-b]');field.closest('details').open=true;field.focus();f.input('[data-cmv-scene-prompt=scene-b]','The newly authored closing scene.');
  const regenerate=f.root.querySelector('[data-cmv-action=regenerate][data-value=scene-b]');regenerate.dispatchEvent(new f.dom.window.Event('pointerdown',{bubbles:true}));regenerate.focus();
  // Browser focus changes before pointerup/click. The queued blur paint must
  // not remove the button that owns the still-in-progress pointer gesture.
  await pause(10);assert.equal(f.root.querySelector('[data-cmv-action=regenerate][data-value=scene-b]'),regenerate);
  regenerate.dispatchEvent(new f.dom.window.Event('pointerup',{bubbles:true}));regenerate.click();
  await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  const saved=f.calls.find(call=>call.url==='/api/music-video/works/work'&&call.body),generated=f.calls.find(call=>call.url.endsWith('/generate'));
  assert.equal(saved.body.scenes.find(row=>row.id==='scene-b').prompt,'The newly authored closing scene.');
  assert.ok(f.calls.indexOf(saved)<f.calls.indexOf(generated));assert.equal(generated.body.revision,2);assert.deepEqual(generated.body.sceneIds,['scene-b']);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
});

test('video fields follow native recipe ranges and fixed values instead of generic hardcoded limits',async t=>{
  const native=clone(catalog);native.recipes[0].limits={...native.recipes[0].limits,width:{min:256,max:1344,step:32},height:{min:256,max:1344,step:32},steps:{min:2,max:60},cfg:{min:1,max:1},maxPixels:1344*768};const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/video/catalog')?json(native):null});await choose(f);const width=f.root.querySelector('[data-cmv-setting=width]'),height=f.root.querySelector('[data-cmv-setting=height]'),fps=f.root.querySelector('[data-cmv-setting=fps]'),cfg=f.root.querySelector('[data-cmv-setting=cfg]');assert.equal(width.min,'256');assert.equal(width.max,'1344');assert.equal(width.step,'32');assert.equal(height.step,'32');assert.equal(fps.min,'24');assert.equal(fps.max,'24');assert.equal(fps.readOnly,true);assert.equal(cfg.readOnly,true);f.input('[data-cmv-setting=width]','100');assert.equal(f.root.querySelector('[data-cmv-action=plan]').disabled,true);assert.match(f.root.querySelector('[data-composer-detail]').textContent,/Review the marked/);f.input('[data-cmv-setting=width]','1344');f.input('[data-cmv-setting=height]','1344');assert.equal(f.root.querySelector('[data-cmv-action=plan]').disabled,true);f.input('[data-cmv-setting=height]','768');assert.equal(f.root.querySelector('[data-cmv-action=plan]').disabled,false);
});

test('the selected complete film shows only its actual receipt save path and distinguishes scene output settings',async t=>{
  const work=sampleWork();work.settings.output.folder='Scenes/only';work.execution.exports=[{id:'saved',name:'Complete music video',status:'complete',url:'/api/comfy/environments/env/video/project-exports/saved/file',outputPath:'D:\\Output\\comfy\\Music Videos\\Whole song.mp4',assetId:'saved-mv'}];const f=await fixture(t,{works:[work],remembered:{openIds:['work'],activeId:'work'}});const location=f.root.querySelector('[data-cmv-save-location]'),path=location.querySelector('input');assert.equal(location.hidden,false);assert.equal(path.readOnly,true);assert.equal(path.value,'D:\\Output\\comfy\\Music Videos\\Whole song.mp4');assert.equal(path.title,path.value);assert.equal(location.querySelector('span').textContent,'Save location');assert.equal(f.root.querySelector('[data-cmv-setting=outputFolder]').closest('label').querySelector('span').textContent,'Scene output subfolder');assert.equal(f.root.querySelector('[data-cmv-setting=outputFolder]').value,'Scenes/only');
});

test('successfully opening a saved work clears an earlier action error while a new opening failure is still reported',async t=>{
  const f=await fixture(t,{works:[sampleWork('first'),sampleWork('second')],remembered:{openIds:['first'],activeId:'first'},fetchOverride:async url=>url.endsWith('/plan')?json({error:{message:'An earlier request failed'}},409):null});await f.click('plan');await until(()=>f.root.querySelector('[data-cmv-error]').textContent==='An earlier request failed');f.client.openWork('second');await f.client.mount(f.root);assert.equal(f.root.querySelector('[data-cmv-error]').hidden,true);assert.equal(f.root.querySelector('[data-cmv-error]').textContent,'');assert.equal(current(f).id,'second');f.client.openWork('missing');await f.client.mount(f.root);assert.equal(f.root.querySelector('[data-cmv-error]').hidden,false);assert.equal(f.root.querySelector('[data-cmv-error]').textContent,'Missing work');
});
