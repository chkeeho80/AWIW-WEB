import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createPrompts} from '../src/prompts.js';
import {createPromptsService} from '../backend/prompts.mjs';
import {createDraft,finalizeDraft} from '../src/prompts-core.js';

const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function until(read){for(let i=0;i<300;i++){const value=read();if(value)return value;await pause(5);}assert.fail('Composer start did not settle');}
async function fixture(t,{draft,state,reference=false,intercept}={}){
  const dataDir=await mkdtemp(path.join(os.tmpdir(),'awiw-composer-start-'));
  const service=await createPromptsService({dataDir});
  const call=async(method,route,body)=>(await service.handle({method,path:'/api/prompts/'+route,body})).data;
  if(draft||state){const initial=await call('GET','state');initial.state={...initial.state,...state,...(draft?{draft}:{})};await call('PUT','state',initial);}
  const dom=new JSDOM('<main></main>',{url:'http://localhost/#composer/prompt',pretendToBeVisual:true});
  const descriptors=new Map(['window','document','navigator','localStorage','AbortController','CustomEvent','fetch'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of descriptors.keys())if(key!=='fetch')Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
  dom.window.matchMedia=()=>({matches:true,addEventListener(){}});
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const calls=[],notices=[],voiceHandoffs=[];
  globalThis.fetch=async(url,options={})=>{
    const route=String(url).slice('/api/prompts/'.length),method=options.method||'GET',body=options.body?JSON.parse(options.body):undefined;calls.push({route,method,body});
    const intercepted=await intercept?.({route,method,body,call});if(intercepted)return intercepted;
    if(route==='ai/status')return Response.json({runtime:{ready:false,models:[]},activeRun:null});
    if(route==='ai/runs')return Response.json({runs:[]});
    if(reference&&route==='references/status')return Response.json({ready:true,latest:null});
    try{return Response.json(await call(method,route,body));}catch(error){return Response.json({error:{message:error.message}},{status:error.statusCode||500});}
  };
  const host=document.querySelector('main');let client;
  const mount=()=>{client=createPrompts({icon:()=>'',escapeHtml:escape,toast:value=>notices.push(value),navigate(){},openVoice:payload=>{voiceHandoffs.push(payload);return true;}});client.mount(host,'prompt');};
  mount();await until(()=>host.querySelector('[data-composer-workbar]'));
  const flush=async()=>{client.unmount();await until(()=>!JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')||'{}').dirty);};
  t.after(async()=>{await flush();dom.window.close();for(const[key,descriptor]of descriptors)descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key];service.close();assert.equal(path.dirname(path.resolve(dataDir)),path.resolve(os.tmpdir()));await rm(dataDir,{recursive:true,force:true});});
  return {host,dom,calls,notices,voiceHandoffs,call,get client(){return client;},async remount(){await flush();mount();await until(()=>host.querySelector('[data-composer-workbar]'));},
    async click(action,value){const control=[...host.querySelectorAll('[data-p-action]')].find(node=>node.dataset.pAction===action&&(value===undefined||node.dataset.pValue===value));assert.ok(control,action);control.click();await pause(10);},
    tabs:()=>[...host.querySelectorAll('[role=tab][data-p-action=activate-draft]')],snapshot:()=>JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')).state};
}

test('fresh Prompt start creates no work, authoring inputs or AI request until the user starts writing',async t=>{
  const f=await fixture(t);assert.ok(f.host.querySelector('[data-composer-start=prompt]'));assert.equal(f.tabs().length,0);assert.equal(f.host.querySelector('[data-p-source]'),null);assert.equal(f.host.querySelector('[data-p-execution]'),null);
  assert.equal(f.calls.filter(c=>c.method!=='GET').length,0);assert.equal(f.calls.filter(c=>c.route.startsWith('ai/')).length,0);
  await f.click('new');assert.equal(f.tabs().length,1);assert.ok(f.host.querySelector('[data-p-source]'));assert.equal(f.host.querySelector('[data-composer-start]'),null);
});

test('Prompt draft and Final keep image prompt authoring actions without speech navigation',async t=>{
  const draft=createDraft({title:'Two versions',positive:'Draft words to read.',negative:'Never read exclusions.'});finalizeDraft(draft,{text:'Confirmed Final words to read.'});
  const f=await fixture(t,{draft}),before=structuredClone(f.snapshot().draft);
  assert.equal(f.host.querySelector('[data-p-action=voice-current]'),null);
  await f.click('compose-view','output');const final=f.host.querySelector('[data-p-final]');final.value='Final words corrected by the user.';final.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.equal(f.host.querySelector('[data-p-action=voice-current]'),null);assert.equal(f.voiceHandoffs.length,0);
  assert.equal(f.snapshot().draft.final.text,'Final words corrected by the user.');assert.deepEqual(f.snapshot().draft.variants,before.variants);assert.equal(f.tabs().length,1);
  assert.ok(f.host.querySelector('[data-p-action=save-current]'));assert.ok(f.host.querySelector('[data-p-action=copy-current]'));
});

test('ordinary saved Prompt assets retain their contents without offering speech navigation',async t=>{
  const saved={id:'ordinary-prompt',...createDraft({title:'Ordinary saved text',positive:'Original saved draft.',negative:'Do not read this.'}),tags:[]};finalizeDraft(saved,{text:'Saved final spoken words.'});saved.savedView='final';
  const f=await fixture(t,{draft:createDraft({title:'Keep current work',positive:'Do not overwrite my current draft.'}),state:{saved:[saved]}}),before=structuredClone(f.snapshot().draft);
  f.host.innerHTML=f.client.render('saved');f.client.mount(f.host,'saved');await until(()=>f.host.querySelector('[data-p-action=saved-open]'));
  assert.equal(f.host.querySelector('[data-p-action=saved-voice]'),null);assert.equal(f.voiceHandoffs.length,0);
  assert.deepEqual(f.snapshot().draft,before);assert.equal(f.snapshot().saved[0].final.text,'Saved final spoken words.');assert.equal(f.snapshot().saved[0].tags.length,0);assert.equal(f.calls.some(call=>call.route==='ai/runs'&&call.method==='POST'),false);
});

test('reopening the same asset handoff activates the edited Prompt work without overwriting it or its previous work',async t=>{
  const f=await fixture(t,{draft:createDraft({title:'Original Prompt',positive:'Keep the existing composition.'})});
  const handoff={positive:'A scene description imported from an image asset.',negative:'',source:'Image asset · image77',title:'A new scene',authoring_format:'natural',sourceReference:{type:'gallery',id:'image77'}};
  f.client.openFromAsset(handoff);await until(()=>f.host.querySelector('[data-p-source=positive]')?.value===handoff.positive);
  const input=f.host.querySelector('[data-p-source=positive]');input.value='Further edited inside Prompt.';input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.client.openFromAsset(handoff);await until(()=>f.host.querySelector('[data-p-source=positive]')?.value==='Further edited inside Prompt.');
  assert.equal(f.tabs().length,2);assert.equal(f.snapshot().retainedDrafts.length,1);assert.equal(f.snapshot().retainedDrafts[0].draft.title,'Original Prompt');assert.equal(f.snapshot().draft.sourceSnapshot.positive,handoff.positive);assert.deepEqual(f.snapshot().draft.sourceSnapshot.reference,handoff.sourceReference);
});

test('last Prompt tab close preserves complete draft and Final, and remains empty after remount',async t=>{
  const draft=createDraft({title:'Retain this work',positive:'Exact boat movement.',negative:'Legacy exclusions.'});finalizeDraft(draft,{text:'Edited Final kept intact.'});
  const f=await fixture(t,{draft}),before=structuredClone(f.snapshot()),id=f.tabs()[0].dataset.pValue;
  await f.click('close-draft',id);assert.equal(f.tabs().length,0);assert.ok(f.host.querySelector('[data-composer-start=prompt]'));assert.deepEqual(f.snapshot(),before);
  await f.remount();assert.equal(f.tabs().length,0);assert.deepEqual(f.snapshot(),before);assert.equal(f.calls.filter(c=>c.method==='PUT').length,0);
  await f.click('open-work');assert.ok(f.host.querySelector(`[data-p-action=activate-draft][data-p-value="${id}"]`));await f.click('activate-draft',id);
  assert.equal(f.tabs().length,1);assert.deepEqual(f.snapshot().draft,before.draft);
});

test('new Prompt after closing a work retains it and closing both produces a stable empty workspace',async t=>{
  const f=await fixture(t,{draft:createDraft({title:'First work',positive:'Keep first source.'})}),before=structuredClone(f.snapshot().draft),first=f.tabs()[0].dataset.pValue;
  await f.click('close-draft',first);await f.click('new');const second=f.tabs()[0].dataset.pValue;
  assert.notEqual(second,first);assert.deepEqual(f.snapshot().retainedDrafts.find(row=>row.id===first).draft,before);
  await f.click('close-draft',second);await f.remount();assert.equal(f.tabs().length,0);assert.ok(f.host.querySelector('[data-composer-start=prompt]'));await f.click('open-work');await f.click('activate-draft',first);assert.deepEqual(f.snapshot().draft,before);
});

test('a Prompt asset handoff from empty creates one work and preserves the closed source',async t=>{
  const f=await fixture(t,{draft:createDraft({title:'Original source',positive:'Keep my first source.'})}),before=structuredClone(f.snapshot().draft);
  await f.click('close-draft',f.tabs()[0].dataset.pValue);f.client.openFromAsset({positive:'Imported new source.',title:'Imported scene',source:'asset-42'});await until(()=>f.tabs().length===1);
  assert.equal(f.host.querySelector('[data-p-source]').value,'Imported new source.');assert.equal(f.snapshot().retainedDrafts.length,1);assert.deepEqual(f.snapshot().retainedDrafts[0].draft,before);
});

test('Prompt image analysis opens from start without creating a work before source application',async t=>{
  const f=await fixture(t,{reference:true});await f.click('analyze-reference');await until(()=>document.querySelector('.prompt-reference-dialog'));
  assert.equal(f.tabs().length,0);assert.ok(f.host.querySelector('[data-composer-start=prompt]'));assert.equal(f.calls.filter(c=>c.method!=='GET').length,0);
  document.querySelector('[data-ref-action=close]')?.click();
});

const record=(type,id,changes={})=>({type,id,saveKind:'auto',updated_at:null,deleted_at:null,restored_at:null,...changes});
const row=(f,type,id)=>f.host.querySelector(`[data-saved-work="${type}:${id}"]`);
function input(f,selector,value){const field=f.host.querySelector(selector);assert.ok(field,selector);field.value=value;field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));}

test('Prompt picker uses one common list and legacy auto badges, while successful explicit Save becomes manual until authoring changes',async t=>{
  const draft=createDraft({title:'Current work',positive:'Source kept.'});finalizeDraft(draft,{text:'Original Final.'});
  const f=await fixture(t,{draft,state:{retainedDrafts:[{id:'closed',draft:createDraft({title:'Closed work',positive:'Closed source.'})}],saved:[{id:'legacy',...createDraft({title:'Legacy saved',positive:'Asset body.'})}]}}),id=f.tabs()[0].dataset.pValue;
  await f.click('open-work');const dialog=f.host.querySelector('.composer-saved-work-dialog');assert.ok(dialog.classList.contains('composer-work-dialog'));assert.equal(dialog.querySelectorAll('.composer-work-dialog-list').length,1);assert.equal(dialog.querySelector('h3'),null);assert.equal(dialog.querySelectorAll('[data-save-kind=auto]').length,3);assert.equal(dialog.querySelector('[data-p-work-query]').getAttribute('aria-label'),'Search works');input(f,'[data-p-work-query]','no matching fixture');assert.equal(f.host.querySelectorAll('.composer-saved-work-row').length,0);assert.equal(f.host.querySelector('.composer-saved-work-empty').textContent,'No works match your search.');input(f,'[data-p-work-query]','');
  await f.click('cancel');await f.click('save-current');await until(()=>f.snapshot().workMetadata.rows.find(row=>row.type==='draft'&&row.id===id)?.saveKind==='manual');
  const savedId=f.snapshot().draft.savedId,body=structuredClone(f.snapshot().draft);await f.click('open-work');assert.ok(row(f,'draft',id).querySelector('[data-save-kind=manual]'));assert.ok(row(f,'saved',savedId).querySelector('[data-save-kind=manual]'));await f.click('cancel');
  await f.click('rename-work');input(f,'[data-p-work-name]','Renamed work');await f.click('confirm-work-name');assert.equal(f.snapshot().workMetadata.rows.find(row=>row.type==='draft'&&row.id===id).saveKind,'manual');assert.equal(f.snapshot().draft.title,'Renamed work');
  await f.click('compose-view','output');input(f,'[data-p-final]','Edited Final.');assert.equal(f.snapshot().workMetadata.rows.find(row=>row.type==='draft'&&row.id===id).saveKind,'auto');assert.equal(f.snapshot().workMetadata.rows.find(row=>row.type==='saved'&&row.id===savedId).saveKind,'manual');assert.equal(f.snapshot().draft.final.text,'Edited Final.');assert.deepEqual(f.snapshot().draft.variants,body.variants);
});

test('Prompt Open identifies same-title records by their own draft or confirmed Final and searches without changing any body',async t=>{
  const current=createDraft({title:'Same title',positive:'Current orchard in daylight.'});
  const closed=createDraft({title:'Same title',positive:'Forest lantern on a quiet trail.',authoring_format:'tags'});
  const saved=createDraft({title:'Same title',positive:'Old harbor draft source.'});finalizeDraft(saved,{text:'Confirmed coral reef at sunset.'});saved.savedView='final';
  const f=await fixture(t,{draft:current,state:{retainedDrafts:[{id:'closed',draft:closed}],saved:[{id:'asset',...saved}]}}),before=structuredClone(f.snapshot());
  await f.click('open-work');
  assert.match(row(f,'draft','closed').querySelector('.composer-saved-work-excerpt').textContent,/Forest lantern/);
  assert.match(row(f,'saved','asset').querySelector('.composer-saved-work-excerpt').textContent,/Confirmed coral reef/);
  assert.doesNotMatch(row(f,'saved','asset').textContent,/Old harbor draft|Current orchard/);
  input(f,'[data-p-work-query]','coral reef');assert.equal(f.host.querySelectorAll('[data-saved-work]').length,1);assert.ok(row(f,'saved','asset'));
  input(f,'[data-p-work-query]','Forest lantern');assert.equal(f.host.querySelectorAll('[data-saved-work]').length,1);assert.ok(row(f,'draft','closed'));
  assert.deepEqual(f.snapshot().draft,before.draft);assert.deepEqual(f.snapshot().saved,before.saved);assert.deepEqual(f.snapshot().retainedDrafts,before.retainedDrafts);
  assert.equal(f.calls.some(call=>call.method==='POST'&&call.route.startsWith('ai/')),false);
});

test('deleting current and closed Prompt work preserves exact bodies across remount without exposing deleted work management',async t=>{
  const draft=createDraft({title:'Delete current',source:'asset-source',positive:'Original source.'});draft.sourceSnapshot={source:'asset-source',positive:'Exact imported text.',negative:'Exact exclusions.',reference:{type:'gallery',id:'asset-source'}};finalizeDraft(draft,{text:'Personally edited Final.'});
  const closed=createDraft({title:'Delete retained',positive:'Retained source.'}),f=await fixture(t,{draft,state:{retainedDrafts:[{id:'retained',draft:closed}]}}),id=f.tabs()[0].dataset.pValue;
  await f.click('close-draft','retained');await f.click('open-work');await f.click('delete-work','draft:retained');await f.click('delete-work','draft:'+id);assert.equal(f.tabs().length,0);assert.ok(f.host.querySelector('[data-composer-start=prompt]'));assert.deepEqual(f.snapshot().archivedDrafts.find(row=>row.id===id).draft,draft);assert.deepEqual(f.snapshot().archivedDrafts.find(row=>row.id==='retained').draft,closed);
  const archived=structuredClone(f.snapshot().archivedDrafts),metadata=structuredClone(f.snapshot().workMetadata);
  await f.remount();assert.equal(f.tabs().length,0);await f.click('open-work');assert.equal(row(f,'draft',id),null);assert.equal(row(f,'draft','retained'),null);assert.equal(f.host.querySelector('[data-p-action=toggle-deleted-work]'),null);assert.equal(f.host.querySelector('[data-p-action=restore-work]'),null);assert.equal(f.host.querySelector('[data-deleted=true]'),null);
  assert.equal(f.host.querySelector('.composer-saved-work-empty').textContent,'No saved works yet.');input(f,'[data-p-work-query]','Delete');assert.equal(f.host.querySelectorAll('[data-saved-work]').length,0);assert.deepEqual(f.snapshot().archivedDrafts,archived);assert.deepEqual(f.snapshot().workMetadata,metadata);
});

test('Prompt asset soft delete only hides its picker row, and a linked explicit Save creates a separate asset',async t=>{
  const draft=createDraft({title:'Linked asset',positive:'Saved source.',savedId:'asset'});finalizeDraft(draft,{text:'Asset Final.'});
  const f=await fixture(t,{draft,state:{saved:[{id:'asset',...structuredClone(draft)}]}}),original=structuredClone(f.snapshot().saved[0]);
  await f.click('open-work');await f.click('delete-work','saved:asset');assert.equal(row(f,'saved','asset'),null);assert.deepEqual(f.snapshot().saved[0],original);await f.click('cancel');await f.click('save-current');await until(()=>f.snapshot().saved.length===2&&f.snapshot().workMetadata.rows.some(row=>row.type==='saved'&&row.saveKind==='manual'));
  assert.notEqual(f.snapshot().draft.savedId,'asset');assert.deepEqual(f.snapshot().saved.find(row=>row.id==='asset'),original);assert.ok(f.snapshot().workMetadata.rows.find(row=>row.id==='asset').deleted_at);
  await f.click('open-work');assert.equal(row(f,'saved','asset'),null);assert.equal(f.host.querySelector('[data-p-action=toggle-deleted-work]'),null);assert.equal(f.host.querySelector('[data-p-action=restore-work]'),null);assert.ok(row(f,'saved',f.snapshot().draft.savedId));assert.deepEqual(f.snapshot().saved.find(row=>row.id==='asset'),original);
});

test('deleting a Prompt work frees the active draft limit while its hidden archive is preserved',async t=>{
  const f=await fixture(t,{draft:createDraft({title:'At the limit',positive:'Important original.'}),state:{retainedDrafts:Array.from({length:127},(_,n)=>({id:'held'+n,draft:createDraft({title:'Held '+n,positive:'Held source '+n})}))}}),id='held0',draft=structuredClone(f.snapshot().retainedDrafts[0].draft);
  await f.click('open-work');await f.click('delete-work','draft:'+id);await f.click('cancel');await f.click('new');assert.equal(f.snapshot().retainedDrafts.length,127);assert.equal(f.snapshot().archivedDrafts.length,1);
  await f.click('open-work');assert.equal(row(f,'draft',id),null);assert.equal(f.host.querySelector('[data-p-action=toggle-deleted-work]'),null);assert.equal(f.host.querySelector('[data-p-action=restore-work]'),null);assert.deepEqual(f.snapshot().archivedDrafts.find(row=>row.id===id).draft,draft);
  await f.click('delete-work','draft:held1');assert.deepEqual(f.snapshot().archivedDrafts.map(row=>row.id),[id,'held1']);assert.deepEqual(f.snapshot().archivedDrafts.find(row=>row.id===id).draft,draft);
});

test('a delayed explicit Save cannot mark a newly edited Prompt snapshot manual or revive a deleted work',async t=>{
  let release,delay=true;
  const f=await fixture(t,{draft:createDraft({title:'Delayed Save',positive:'Original source.'}),intercept:async({route,method,body,call})=>{
    if(delay&&route==='state'&&method==='PUT'){delay=false;await new Promise(resolve=>release=resolve);return Response.json(await call(method,route,body));}
  }}),id=f.tabs()[0].dataset.pValue;
  await f.click('save-current');await until(()=>release);input(f,'[data-p-source=positive]','Newer source.');await f.click('open-work');await f.click('delete-work','draft:'+id);const archived=structuredClone(f.snapshot().archivedDrafts[0]);release();await until(()=>!f.snapshot().workMetadata.rows.find(row=>row.type==='draft'&&row.id===id)?.saveKind||f.snapshot().workMetadata.rows.find(row=>row.type==='draft'&&row.id===id)?.saveKind==='auto');await pause(40);
  assert.equal(f.tabs().length,0);assert.deepEqual(f.snapshot().archivedDrafts[0],archived);assert.equal(f.snapshot().workMetadata.rows.find(row=>row.type==='draft'&&row.id===id).saveKind,'auto');assert.ok(f.snapshot().workMetadata.rows.find(row=>row.type==='draft'&&row.id===id).deleted_at);await f.remount();assert.equal(f.tabs().length,0);assert.deepEqual(f.snapshot().archivedDrafts[0],archived);
});

test('Prompt deletion is guarded during active AI and archived work remains unavailable in Open',async t=>{
  const run={id:'busy-run',status:'running',phase:'drafting',input:{},createdAt:'2026-10-05T00:00:00.000Z'},f=await fixture(t,{draft:createDraft({positive:'Active source.'}),state:{archivedDrafts:[{id:'archived',draft:createDraft({positive:'Archived source.'})}],workMetadata:{currentId:'work',rows:[record('draft','archived',{deleted_at:'2026-10-05T00:00:00.000Z'})]}},intercept:async({route})=>{
    if(route==='ai/status')return Response.json({runtime:{ready:true,models:[]},activeRun:run});
    if(route==='ai/runs/busy-run')return Response.json({run});
  }});
  await until(()=>f.host.querySelector('[data-p-execution]')?.dataset.state==='running');const before=structuredClone(f.snapshot());await f.click('open-work');const remove=f.host.querySelector('[data-p-action=delete-work]');assert.ok(remove.disabled);remove.disabled=false;remove.click();await pause(10);assert.deepEqual(f.snapshot(),before);
  assert.equal(row(f,'draft','archived'),null);assert.equal(f.host.querySelector('[data-p-action=toggle-deleted-work]'),null);assert.equal(f.host.querySelector('[data-p-action=restore-work]'),null);assert.deepEqual(f.snapshot(),before);assert.equal(f.calls.filter(call=>call.method!=='GET').length,0);
});

test('a failed explicit Prompt Save keeps auto badges and preserves local recovery until a successful Save',async t=>{
  let fail=true;
  const f=await fixture(t,{draft:createDraft({title:'Failed Save',positive:'Preserve source.'}),intercept:async({route,method})=>fail&&route==='state'&&method==='PUT'?Response.json({error:{message:'Fixture disk unavailable'}},{status:503}):undefined}),id=f.tabs()[0].dataset.pValue;
  await f.click('save-current');assert.equal(f.snapshot().workMetadata.rows.find(row=>row.id===id)?.saveKind??'auto','auto');assert.equal((await f.call('GET','state')).state.saved.length,0);assert.ok(f.host.querySelector('[data-p-action=save-details]'));assert.equal(JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')).dirty,true);
  fail=false;await f.click('save-current');await until(()=>f.snapshot().workMetadata.rows.find(row=>row.id===id)?.saveKind==='manual');assert.equal((await f.call('GET','state')).state.saved.length,1);assert.equal(f.snapshot().draft.variants.natural.positive.units[0].text,'Preserve source.');
});

test('existing Assets Delete carries an explicit permanent intent through failed persistence and retry without deleting the working draft',async t=>{
  let fail=true;
  const draft=createDraft({title:'Keep working draft',positive:'Working source.',savedId:'asset'}),f=await fixture(t,{draft,state:{saved:[{id:'asset',...structuredClone(draft)}],workMetadata:{currentId:'work',rows:[record('saved','asset',{deleted_at:'2026-10-05T00:00:00.000Z'})]}},intercept:async({route,method})=>fail&&route==='state'&&method==='PUT'?Response.json({error:{message:'Fixture write unavailable'}},{status:503}):undefined});
  f.client.unmount();f.host.innerHTML=f.client.render('saved');f.client.mount(f.host,'saved');await f.click('delete','saved:asset');await f.click('confirm');await until(()=>f.calls.some(call=>call.method==='PUT'));assert.deepEqual(JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')).permanentSavedDeletes,['asset']);assert.equal((await f.call('GET','state')).state.saved.length,1);
  fail=false;await f.click('retry');await until(()=>JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')).permanentSavedDeletes.length===0);const stored=await f.call('GET','state');assert.equal(stored.state.saved.length,0);assert.equal(stored.state.workMetadata.rows.some(row=>row.type==='saved'&&row.id==='asset'),false);assert.deepEqual(stored.state.draft,draft);assert.ok(f.calls.filter(call=>call.method==='PUT').every(call=>call.body.permanentSavedDeletes.includes('asset')));
});

test('an Assets permanent deletion keeps its explicit intent through CAS recovery and removes only the chosen asset',async t=>{
  let conflict=true;
  const draft=createDraft({title:'Keep this source',positive:'Original source.',savedId:'asset'}),f=await fixture(t,{draft,state:{saved:[{id:'asset',...structuredClone(draft)},{id:'other',...createDraft({title:'Other asset',positive:'Other source.'})}],workMetadata:{currentId:'work',rows:[record('saved','asset',{deleted_at:'2026-10-05T00:00:00.000Z'})]}},intercept:async({route,method,call})=>{
    if(conflict&&route==='state'&&method==='PUT'){conflict=false;const concurrent=await call('GET','state');concurrent.state.library.push({id:'concurrent',title:'Other browser',text:'Preserve concurrent text.',authoring_format:'natural'});await call('PUT','state',concurrent);return Response.json({error:{message:'Fixture CAS conflict'}},{status:409});}
  }});
  f.client.unmount();f.host.innerHTML=f.client.render('saved');f.client.mount(f.host,'saved');await f.click('delete','saved:asset');await f.click('confirm');await until(()=>f.host.querySelector('[data-p-action=merge-current]'));assert.deepEqual(JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')).permanentSavedDeletes,['asset']);await f.click('merge-current');await until(()=>!JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')).dirty);
  const stored=await f.call('GET','state');assert.deepEqual(stored.state.saved.map(row=>row.id),['other']);assert.deepEqual(stored.state.draft,draft);assert.equal(stored.state.library[0].id,'concurrent');assert.deepEqual(JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')).permanentSavedDeletes,[]);
});
