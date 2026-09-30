import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import { createPromptsService } from '../backend/prompts.mjs';
import { createPrompts } from '../src/prompts.js';
import { createDraft, insertMaterial, switchFormat, draftOutput } from '../src/prompts-core.js';

const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function until(read,accept){for(let i=0;i<250;i++){const value=await read();if(accept(value))return value;await pause(10);}assert.fail('Prompt interaction did not settle.');}

test('actual Prompt actions keep off text, replace the chosen channel, edit Saved safely and retain source drafts',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'awiw-prompt-interaction-')),service=await createPromptsService({dataDir:dir});
  const call=async(method,route,body)=>(await service.handle({method,path:'/api/prompts/'+route,body})).data;
  const initial=await call('GET','state');initial.state.draft=createDraft({title:'Original work',positive:'Scene.',negative:'Noise.'});
  initial.state.draft.variants.natural.positive=insertMaterial(initial.state.draft.variants.natural.positive,'Off lighting.',{sourceType:'styles',sourceId:'light',name:'Lighting'});initial.state.draft.variants.natural.positive.units[1].enabled=false;
  switchFormat(initial.state.draft,'tags');switchFormat(initial.state.draft,'natural');const tagsVariant=structuredClone(initial.state.draft.variants.tags);
  initial.state.library=[{id:'negative',title:'Negative phrase',text:'No letters.',authoring_format:'natural'},{id:'tags-only',title:'Tags only',text:'a, b',authoring_format:'tags'}];
  initial.state.saved=[{id:'saved',...structuredClone(initial.state.draft)}];await call('PUT','state',initial);
  const descriptors=new Map(['fetch','localStorage','document','window'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)])),stored=new Map(),handlers=new Map(),notices=[],references=[];
  const modal={showModal(){},addEventListener(){}},root={isConnected:true,innerHTML:'',contains(){return true;},querySelectorAll(){return [];},querySelector(selector){return selector==='[data-p-dialog]'&&this.innerHTML.includes('data-p-dialog')?modal:null;},addEventListener(name,handler,options){
    let eventHandlers=handlers.get(name)?.listeners;
    if(!eventHandlers){eventHandlers=new Set();const dispatch=event=>Promise.all([...eventHandlers].map(fn=>fn(event)));dispatch.listeners=eventHandlers;handlers.set(name,dispatch);}
    eventHandlers.add(handler);options?.signal?.addEventListener('abort',()=>eventHandlers.delete(handler),{once:true});
  }};
  let client;
  try{
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value)}});
    Object.defineProperty(globalThis,'document',{configurable:true,value:{activeElement:null}});
    Object.defineProperty(globalThis,'window',{configurable:true,value:{addEventListener(){}}});
    globalThis.fetch=async(url,options={})=>{assert.ok(String(url).startsWith('/api/prompts/'));const method=options.method||'GET';if(method!=='GET')assert.equal(options.headers['X-AWIW-Request'],'1');try{return new Response(JSON.stringify(await call(method,String(url).slice('/api/prompts/'.length),options.body?JSON.parse(options.body):undefined)),{status:200});}catch(error){return new Response(JSON.stringify({error:{message:error.message}}),{status:error.statusCode||500});}};
    client=createPrompts({icon:()=>'',escapeHtml:escape,toast:message=>notices.push(message),navigate(){},openSource:reference=>references.push(reference)});client.mount(root,'prompt');
    await until(()=>root.innerHTML,html=>html.includes('data-p-source="positive"'));
    const current=()=>JSON.parse(stored.get('awiw.prompts.recovery.v1')).state;
    const click=async(action,value='')=>{const control={dataset:{pAction:action,pValue:value}};handlers.get('click')({target:{closest:selector=>selector==='[data-p-action]'?control:null}});await pause(0);};
    const input=(dataset,value)=>handlers.get('input')({target:{dataset,value}});
    const change=async(dataset,value)=>{await handlers.get('change')({target:{dataset,value,type:'select-one',matches:()=>false}});};
    assert.match(root.innerHTML,/<textarea[^>]*data-p-source="positive"[^>]*>Scene\.<\/textarea>/);
    assert.doesNotMatch(root.innerHTML,/class="p-unit /,'blocks are an alternate view, not repeated below the text editor');
    await click('edit-view','blocks');assert.match(root.innerHTML,/Off lighting\./);assert.doesNotMatch(root.innerHTML,/data-p-source="positive"/);
    await click('edit-view','text');assert.match(root.innerHTML,/data-p-source="positive"/);
    await click('compose-view','output');assert.match(root.innerHTML,/data-compose-view="output"/);assert.equal(draftOutput(current().draft).positive,'Scene.');
    await click('compose-view','edit');await click('toggle-materials');assert.match(root.innerHTML,/data-materials="closed"/);await click('toggle-materials');
    input({pSource:'positive'},'Edited scene.');let state=current();assert.equal(draftOutput(state.draft).positive,'Edited scene.');assert.equal(state.draft.variants.natural.positive.units.at(-1).enabled,false);assert.equal(state.draft.variants.natural.positive.units.at(-1).provenance.insertedText,'Off lighting.');
    await click('go','library');await click('preview','library:negative');await change({pField:'target'},'negative');await click('replace-item','library:negative');assert.match(root.innerHTML,/Replace Negative\?/);await click('confirm');
    state=current();assert.equal(draftOutput(state.draft).positive,'Edited scene.');assert.equal(draftOutput(state.draft).negative,'No letters.');assert.deepEqual(state.draft.variants.tags,tagsVariant);assert.equal(state.draft.title,'Original work');assert.equal(state.draft.variants.natural.negative.units[0].provenance.sourceId,'negative');
    await click('go','library');await click('preview','library:tags-only');assert.match(root.innerHTML,/data-p-action="replace-item"[^>]*disabled/);await click('cancel');
    await click('go','saved');await click('edit','saved:saved');input({pEdit:'content'},'Saved scene edited.');await click('editor-save');
    await until(()=>call('GET','state'),record=>draftOutput(record.state.saved[0]).positive==='Saved scene edited.');state=current();assert.equal(state.saved[0].variants.natural.positive.units.at(-1).text,'Off lighting.');assert.equal(state.saved[0].variants.natural.positive.units.at(-1).enabled,false);
    const imported={positive:'Exact image source',negative:'Exact image negative',source:'fixture.png',sourceReference:{type:'gallery',id:'fixture-id'}};client.openFromAsset(imported);state=current();assert.equal(state.retainedDrafts.length,1);assert.equal(state.saved.length,1,'handoff must not add implicit Saved records');assert.match(root.innerHTML,/Original source text/);const originalId=state.retainedDrafts[0].id;
    input({pSource:'positive'},'Edited image source');await click('open-source');assert.deepEqual(references,[imported.sourceReference]);await click('activate-draft',originalId);assert.equal(draftOutput(current().draft).positive,'Edited scene.');
    client.openFromAsset(imported);assert.equal(draftOutput(current().draft).positive,'Edited image source');assert.equal(current().draft.sourceSnapshot.positive,'Exact image source');assert.equal(current().retainedDrafts.length,1);
    await until(()=>call('GET','state'),record=>record.state.draft.sourceSnapshot?.positive==='Exact image source'&&draftOutput(record.state.draft).positive==='Edited image source');assert.equal(notices.length,1,'only Saved confirmation toast is expected');
  }finally{client?.unmount();for(const[key,descriptor]of descriptors)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];service.close();await rm(dir,{recursive:true,force:true});}
});
