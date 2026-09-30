import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setImmediate as tick} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createPrompts} from '../src/prompts.js';
import {setLocale} from '../src/i18n.js';
import {createPromptsService,normalizePromptsState} from '../backend/prompts.mjs';
import {createDraft,draftHasContent,draftOutput,draftAiInput,draftNeedsRemix,draftSourceSignature,openImportedDraft,openReferenceDraft,activateRetainedDraft,addDraftMaterial,toggleDraftMaterial,finalizeDraft,finalIsStale,normalizeDraftSubjectReplacement,SUBJECT_REPLACEMENT_LIMIT} from '../src/prompts-core.js';
import {combineReferenceSources} from '../src/prompt-reference-core.js';

const original='A red cassette rests on a wooden desk. Its two tape reels are visible through the clear shell. Soft window light falls from the left. No people.';
const imageReference=()=>combineReferenceSources([{id:'reference_00000000-0000-4000-8000-000000000001',name:'cassette.png',prompt:original}]);
const imageDraft=()=>openReferenceDraft({draft:createDraft(),retainedDrafts:[]},imageReference()).draft;
const material=(category,text)=>({sourceType:category,sourceId:category+'-test',name:category,text,enabled:true,authoring_format:'natural'});

test('subject-only replacement sends a separate intent and full source without changing image provenance',()=>{
  const draft=imageDraft(),before=structuredClone(draft);
  draft.subjectReplacement='  A small friendly robot  ';
  const input=draftAiInput(draft);
  assert.equal(draftNeedsRemix(draft),true);
  assert.equal(input.positive,original);assert.equal(input.composition.basePrompt,original);
  assert.equal(input.composition.subjectReplacement,'A small friendly robot');
  assert.equal(input.composition.style,null);assert.deepEqual(input.composition.overrides,[]);
  assert.equal(draft.subjectReplacement,'  A small friendly robot  ');
  assert.deepEqual(draft.variants,before.variants);assert.deepEqual(draft.reference,before.reference);assert.deepEqual(draft.sourceSnapshot,before.sourceSnapshot);
  assert.equal(draftOutput(draft).positive,original);
});

test('replacement changes invalidate results while blank intent preserves legacy signatures and material-only remix',()=>{
  const draft=imageDraft(),originalSignature=draftSourceSignature(draft);
  draft.subjectReplacement=' \n ';assert.equal(draftSourceSignature(draft),originalSignature);assert.equal(draftNeedsRemix(draft),false);assert.equal(draftAiInput(draft).composition,undefined);
  draft.subjectReplacement='robot';const robotSignature=draftSourceSignature(draft);assert.notEqual(robotSignature,originalSignature);
  finalizeDraft(draft,{text:'A friendly robot rests on a wooden desk in soft window light. No people.'});assert.equal(finalIsStale(draft),false);
  draft.subjectReplacement='  robot\n';assert.equal(draftSourceSignature(draft),robotSignature);assert.equal(finalIsStale(draft),false);
  draft.subjectReplacement='a red bird';assert.equal(finalIsStale(draft),true);
  draft.subjectReplacement='';assert.equal(draftSourceSignature(draft),originalSignature);assert.equal(finalIsStale(draft),true);assert.equal(draftNeedsRemix(draft),false);
  addDraftMaterial(draft,material('lighting','Soft even studio light.'));
  assert.equal(draftNeedsRemix(draft),true);assert.ok(!draftAiInput(draft).composition.subjectReplacement);
  assert.deepEqual(draftAiInput(draft).composition.overrides.map(v=>v.category),['lighting']);
  draft.subjectReplacement='robot';toggleDraftMaterial(draft,draft.materials[0].id,false);
  assert.equal(draftNeedsRemix(draft),true);assert.equal(draftAiInput(draft).composition.subjectReplacement,'robot');assert.deepEqual(draftAiInput(draft).composition.overrides,[]);
});

test('replacement normalization rejects malformed or oversized intent without truncating editable text',()=>{
  assert.equal(SUBJECT_REPLACEMENT_LIMIT,2000);assert.equal(createDraft().subjectReplacement,'');
  const exact=' '+ '로봇'.repeat(999)+' ';assert.equal(exact.length,2000);
  assert.equal(normalizeDraftSubjectReplacement(exact),exact);
  for(const invalid of [17,{},['robot'],'robot\0bird','a'.repeat(2001)])assert.throws(()=>normalizeDraftSubjectReplacement(invalid));
  const legacy=normalizePromptsState({draft:{positive:original,subjectReplacement:'  a robot  '}});
  assert.equal(legacy.draft.subjectReplacement,'  a robot  ');assert.equal(draftOutput(legacy.draft).positive,original);
  assert.equal(normalizePromptsState({draft:{positive:original}}).draft.subjectReplacement,'');
});

test('a target-only working draft is retained and new source imports start without the previous replacement',()=>{
  const previous=createDraft({subjectReplacement:'A silver robot'});assert.equal(draftHasContent(previous),true);
  assert.equal(draftHasContent(createDraft({subjectReplacement:' \n '})),false);
  const next=openImportedDraft({draft:previous,retainedDrafts:[]},{positive:'An independent lighthouse source.',source:'New AI candidate'});
  assert.equal(next.draft.subjectReplacement,'');assert.equal(next.retainedDrafts[0].draft.subjectReplacement,'A silver robot');
  const restored=activateRetainedDraft(next,next.retainedDrafts[0].id);assert.equal(restored.draft.subjectReplacement,'A silver robot');assert.equal(draftOutput(restored.draft).positive,'');
});

test('target, source and final survive SQLite reopen, Saved, retained drafts and portable export/import',async t=>{
  const directories=[],services=[];
  const fresh=async()=>{const dataDir=await mkdtemp(path.join(os.tmpdir(),'awiw-subject-remix-'));directories.push(dataDir);const service=await createPromptsService({dataDir});services.push(service);return{dataDir,service};};
  t.after(async()=>{for(const service of services)service.close();for(const directory of directories){assert.equal(path.dirname(path.resolve(directory)),path.resolve(os.tmpdir()));await rm(directory,{recursive:true,force:true});}});
  let {dataDir,service}=await fresh();
  const call=async(s,method,route,body)=>(await s.handle({method,path:'/api/prompts/'+route,body})).data;
  const state=await call(service,'GET','state');state.state.draft=imageDraft();state.state.draft.subjectReplacement='  조그만 은색 로봇\n';
  finalizeDraft(state.state.draft,{text:'A small silver robot rests on a wooden desk. Soft window light falls from the left. No people.'});
  const working=structuredClone(state.state.draft);
  state.state.saved=[{...structuredClone(working),id:'saved-subject',savedId:'saved-subject',savedView:'draft',tags:[],favorite:false,updated_at:new Date().toISOString()}];
  state.state.retainedDrafts=[{id:'retained-subject',draft:createDraft({positive:'Another source.',subjectReplacement:'A blue bird'})}];
  await call(service,'PUT','state',state);service.close();services.splice(services.indexOf(service),1);
  service=await createPromptsService({dataDir});services.push(service);
  const reloaded=await call(service,'GET','state'),exported=await call(service,'GET','export');
  assert.deepEqual(reloaded.state.draft,working);assert.equal(finalIsStale(reloaded.state.draft),false);
  assert.equal(exported.state.saved[0].subjectReplacement,working.subjectReplacement);assert.equal(exported.state.retainedDrafts[0].draft.subjectReplacement,'A blue bird');
  const target=await fresh(),imported=await call(target.service,'POST','import',{document:exported});
  assert.deepEqual(imported.state.draft,working);assert.equal(imported.state.saved[0].subjectReplacement,working.subjectReplacement);
  assert.equal(imported.state.retainedDrafts[0].draft.subjectReplacement,'A blue bird');assert.equal(draftOutput(imported.state.draft).positive,original);assert.equal(finalIsStale(imported.state.draft),false);
});

const settle=async()=>{for(let n=0;n<10;n++)await tick();};
async function until(predicate){for(let n=0;n<200;n++){if(predicate())return;await tick();}assert.ok(predicate(),'Expected prompt state to settle');}
async function uiFixture(t){
  const dataDir=await mkdtemp(path.join(os.tmpdir(),'awiw-subject-ui-')),service=await createPromptsService({dataDir});
  const call=async(method,route,body)=>(await service.handle({method,path:'/api/prompts/'+route,body})).data;
  const initial=await call('GET','state');initial.state.draft=imageDraft();await call('PUT','state',initial);
  const dom=new JSDOM('<main></main>',{url:'http://localhost/#composer/prompt',pretendToBeVisual:true});
  const globals=['window','document','navigator','AbortController','CustomEvent','localStorage','fetch'],descriptors=new Map(globals.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of globals.filter(key=>key!=='fetch'))Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const calls=[],runs=[],clipboard=[],notices=[];
  Object.defineProperty(dom.window.navigator,'clipboard',{configurable:true,value:{async writeText(value){clipboard.push(value);}}});
  globalThis.fetch=async(url,options={})=>{
    const route=String(url).slice('/api/prompts/'.length),method=options.method||'GET',body=options.body?JSON.parse(options.body):undefined;calls.push({route,method,body});
    if(route==='ai/status')return Response.json({runtime:{ready:true,status:'ready',models:[]},activeRun:null});
    if(route==='ai/runs'&&method==='GET')return Response.json({runs});
    if(route==='ai/runs'&&method==='POST'){
      const positive=body.composition?.subjectReplacement?'A small robot rests on a wooden desk. Soft window light falls from the left. No people.':original;
      const run={id:'subject-run-'+(runs.length+1),kind:body.kind,status:'complete',phase:'complete',createdAt:new Date().toISOString(),input:body,candidates:[{id:'result-one',label:'Refined prompt',status:'ready',positive,negative:'',validation:{valid:true,issues:[]}}]};runs.unshift(run);return Response.json({run});
    }
    if(route.startsWith('ai/runs/'))return Response.json({run:runs.find(item=>item.id===route.slice('ai/runs/'.length))});
    assert.ok(!route.startsWith('ai/'),'Unexpected AI route '+route);return Response.json(await call(method,route,body));
  };
  setLocale('en');const host=document.querySelector('main'),escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ui=createPrompts({icon:()=>'',escapeHtml:escape,toast:value=>notices.push(value),navigate(){}});ui.mount(host,'prompt');
  const current=()=>JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')).state;
  await until(()=>host.querySelector('[data-p-subject-replacement]'));await settle();
  t.after(async()=>{ui.unmount();await until(()=>!JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')||'{}').dirty);setLocale('en');dom.window.close();for(const[key,descriptor]of descriptors)descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key];service.close();assert.equal(path.dirname(path.resolve(dataDir)),path.resolve(os.tmpdir()));await rm(dataDir,{recursive:true,force:true});});
  return{dom,host,ui,current,calls,runs,clipboard,notices,call,
    async openLeaf(leaf){ui.unmount();host.innerHTML=ui.render(leaf);ui.mount(host,leaf);await settle();},
    async edit(selector,value){const field=host.querySelector(selector);assert.ok(field,selector);field.focus();field.value=value;field.setSelectionRange?.(Math.min(5,value.length),Math.min(5,value.length));field.dispatchEvent(new dom.window.Event('input',{bubbles:true}));await settle();return field;},
    async click(action,value,ai=false){const key=ai?'pAiAction':'pAction',valueKey=ai?'pAiValue':'pValue',selector=ai?'[data-p-ai-action]':'[data-p-action]';const button=[...host.querySelectorAll(selector)].find(node=>node.dataset[key]===action&&(value===undefined||node.dataset[valueKey]===value));assert.ok(button,action);assert.equal(button.disabled,false,action+' must be available');button.click();await settle();},
  };
}

test('Draft and AI edit share the exact target; saving and reopening preserve it while copying only the source',async t=>{
  const f=await uiFixture(t),before=structuredClone(f.current().draft),raw='  a robot </textarea><img data-injected="subject" src=x> & bright eyes  ';
  const field=await f.edit('[data-p-subject-replacement]',raw);
  assert.equal(document.activeElement,field,'Typing must not replace the focused Draft input');assert.equal(field.maxLength,SUBJECT_REPLACEMENT_LIMIT);assert.equal(f.current().draft.subjectReplacement,raw);assert.equal(f.host.querySelector('[data-injected]'),null);
  await f.click('finalize');assert.equal(f.calls.some(c=>c.route==='ai/runs'&&c.method==='POST'),false);
  assert.equal(f.host.querySelector('[data-p-ai-field="subjectReplacement"]').value,raw);assert.equal(f.host.querySelector('[data-injected]'),null,'Repainting the modal must keep literal markup as textarea text');
  const modalField=await f.edit('[data-p-ai-field="subjectReplacement"]','  A compact silver robot  ');
  assert.equal(document.activeElement,modalField,'Typing must not replace the focused AI edit input');assert.equal(f.current().draft.subjectReplacement,'  A compact silver robot  ');
  await f.click('dismiss',undefined,true);assert.equal(f.host.querySelector('[data-p-subject-replacement]').value,'  A compact silver robot  ');
  assert.deepEqual(f.current().draft.variants,before.variants);assert.deepEqual(f.current().draft.reference,before.reference);assert.deepEqual(f.current().draft.sourceSnapshot,before.sourceSnapshot);
  await f.click('copy-current');assert.equal(f.clipboard.at(-1),original);
  await f.click('save-current');const savedId=f.current().draft.savedId;assert.equal((await f.call('GET','state')).state.saved.find(item=>item.id===savedId).subjectReplacement,'  A compact silver robot  ');
  f.ui.openFromAsset({positive:'An unrelated lighthouse source.',source:'New source'});await settle();assert.equal(f.current().draft.subjectReplacement,'');
  await f.openLeaf('saved');await f.click('saved-copy',savedId);assert.equal(f.clipboard.at(-1),original);
  await f.click('saved-open',savedId);assert.equal(f.host.querySelector('[data-p-subject-replacement]').value,'  A compact silver robot  ');assert.equal(draftOutput(f.current().draft).positive,original);
});

test('subject-only remix creates a separate result and rejects a result after the requested subject changes',async t=>{
  const f=await uiFixture(t);await f.edit('[data-p-subject-replacement]','a small robot');const before=structuredClone(f.current().draft);
  await f.click('finalize');assert.equal(f.host.querySelector('[data-p-ai-action="edit-operation"][data-p-ai-value="remix"]').getAttribute('aria-pressed'),'true');await f.click('refine',undefined,true);
  const input=f.calls.find(c=>c.route==='ai/runs'&&c.method==='POST').body;
  assert.equal(input.operation,'remix');assert.equal(input.composition.subjectReplacement,'a small robot');assert.equal(input.composition.basePrompt,original);assert.deepEqual(input.composition.overrides,[]);assert.equal(input.composition.style,null);assert.equal(f.current().draft.final,null);
  await f.click('apply','result-one',true);assert.equal(finalIsStale(f.current().draft),false);assert.equal(f.current().draft.final.text,f.runs[0].candidates[0].positive);assert.deepEqual(f.current().draft.variants,before.variants);assert.equal(f.current().draft.subjectReplacement,'a small robot');
  const applied=structuredClone(f.current().draft.final);await f.click('compose-view','edit');await f.edit('[data-p-subject-replacement]','a blue bird');assert.equal(finalIsStale(f.current().draft),true);
  await f.click('show-results',undefined,true);await f.click('apply','result-one',true);assert.deepEqual(f.current().draft.final,applied);assert.equal(f.current().draft.subjectReplacement,'a blue bird');
  const error=f.host.querySelector('[data-p-ai-dialog="candidates"] [data-p-ai-modal-error]');assert.equal(error.hidden,false);assert.match(error.textContent,/changed|different/i);
});

test('clearing the shared target restores ordinary cleanup without making material-only remix depend on a target',async t=>{
  const f=await uiFixture(t);await f.edit('[data-p-subject-replacement]','robot');await f.click('finalize');await f.click('clear-subject-replacement',undefined,true);
  assert.equal(f.current().draft.subjectReplacement,'');assert.equal(f.host.querySelector('[data-p-ai-field="subjectReplacement"]').value,'');
  await f.click('refine',undefined,true);let request=f.calls.filter(c=>c.route==='ai/runs'&&c.method==='POST').at(-1).body;
  assert.equal(request.operation,'cleanup');assert.equal(request.composition,undefined);await f.click('dismiss',undefined,true);
  await f.click('material','lighting');await f.click('material-toggle','lighting:lighting_side');assert.equal(f.current().draft.subjectReplacement,'');
  await f.click('finalize');await f.click('refine',undefined,true);request=f.calls.filter(c=>c.route==='ai/runs'&&c.method==='POST').at(-1).body;
  assert.equal(request.operation,'remix');assert.ok(!request.composition.subjectReplacement);assert.deepEqual(request.composition.overrides.map(item=>item.category),['lighting']);assert.equal(request.composition.basePrompt,original);
});

test('random materials and history restoration preserve the independent subject replacement and original image source',async t=>{
  const f=await uiFixture(t),target='  A small blue robot  ';await f.edit('[data-p-subject-replacement]',target);
  const source=structuredClone(f.current().draft);await f.click('randomize');
  let state=f.current();assert.ok(state.draft.materials.length);assert.equal(state.draft.subjectReplacement,target);assert.equal(draftOutput(state.draft).positive,original);
  const first=structuredClone(state.randomizer.history.at(-1));await f.click('randomize');await f.click('random-history');await f.click('random-restore',first.id);
  state=f.current();assert.deepEqual(state.draft.materials,first.materials);assert.equal(state.draft.subjectReplacement,target);assert.deepEqual(state.draft.variants,source.variants);assert.deepEqual(state.draft.reference,source.reference);assert.deepEqual(state.draft.sourceSnapshot,source.sourceSnapshot);
  assert.equal(f.host.querySelector('[data-p-subject-replacement]').value,target);assert.equal(draftAiInput(state.draft).composition.subjectReplacement,'A small blue robot');
});
