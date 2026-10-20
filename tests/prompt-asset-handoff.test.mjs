import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as pause} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createPromptsService} from '../backend/prompts.mjs';
import {createPrompts} from '../src/prompts.js';
import {createDraft,addDraftMaterial,finalizeDraft} from '../src/prompts-core.js';
import {setLocale} from '../src/i18n.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function until(predicate){for(let i=0;i<250;i++){if(predicate())return;await pause(5);}assert.ok(predicate(),'Image reference handoff did not settle.');}
async function fixture(t,{cold=false,missing=false}={}){
 const dataDir=await mkdtemp(path.join(os.tmpdir(),'awiw-image-reference-handoff-')),service=await createPromptsService({dataDir});
 const call=async(method,route,body)=>(await service.handle({method,path:'/api/prompts/'+route,body})).data;
 const initial=await call('GET','state');initial.state.draft=createDraft({title:'Kept work',positive:'My original prompt.',negative:'My existing negative.'});addDraftMaterial(initial.state.draft,{sourceType:'lighting',sourceId:'mine',name:'Chosen light',text:'My selected light.',enabled:true,authoring_format:'natural'});finalizeDraft(initial.state.draft,{text:'My manually edited Final.'});await call('PUT','state',initial);const before=structuredClone(initial.state.draft);
 const dom=new JSDOM('<main></main>',{url:'http://localhost/#composer/prompt',pretendToBeVisual:true}),keys=['window','document','localStorage','AbortController','CustomEvent','fetch','createImageBitmap'],descriptors=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const key of keys.filter(key=>!['fetch','createImageBitmap'].includes(key)))Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
 dom.window.matchMedia=()=>({matches:true,addEventListener(){}});dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
 dom.window.HTMLCanvasElement.prototype.getContext=()=>({fillRect(){},drawImage(){}});dom.window.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/jpeg;base64,cGl4ZWxz';
 const prepared=[],calls=[];globalThis.createImageBitmap=async file=>{prepared.push({name:file.name,type:file.type,bytes:[...new Uint8Array(await file.arrayBuffer())]});return{width:800,height:600,close(){}};};
 const result={id:'analysis_00000000-0000-4000-8000-000000000001',status:'complete',mode:'source',prompt:'A newly analyzed full scene.',total:1,completed:1,sources:[{id:'reference_00000000-0000-4000-8000-000000000001',name:'original.png',prompt:'A newly analyzed full scene.'}]};
 globalThis.fetch=async(url,options={})=>{const method=options.method||'GET',body=options.body?JSON.parse(options.body):undefined;calls.push({url,method,body});
  if(url==='/api/gallery/images/image_original/file')return missing?Response.json({error:{message:'The original image was moved.'}},{status:404}):new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'image/png'}});
  const route=String(url).slice('/api/prompts/'.length);
  if(route==='references/status')return Response.json({ready:true,runtime:{},active:null,latest:null});
  if(route==='references/analyze')return Response.json(result);
  if(route==='ai/status')return Response.json({runtime:{ready:false,models:[]},activeRun:null});
  if(route==='ai/runs'&&method==='GET')return Response.json({runs:[]});
  return Response.json(await call(method,route,body));
 };
 setLocale('en');const host=document.querySelector('main');let client;const routes=[];
 const mount=()=>{host.innerHTML=client.render('prompt');client.mount(host,'prompt');};
 client=createPrompts({icon:()=>'',escapeHtml:escape,toast(){},navigate:(...args)=>{routes.push(args);client.unmount();mount();}});
 const current=()=>JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')||'{}').state;
 if(!cold){mount();await until(()=>host.querySelector('[data-p-source="positive"]'));}
 t.after(async()=>{client.unmount();await until(()=>!JSON.parse(localStorage.getItem('awiw.prompts.recovery.v1')||'{}').dirty);setLocale('en');dom.window.close();for(const[key,descriptor]of descriptors)descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key];service.close();assert.equal(path.dirname(path.resolve(dataDir)),path.resolve(os.tmpdir()));await rm(dataDir,{recursive:true,force:true});});
 return{client,host,current,before,calls,prepared,routes};
}

for(const cold of [false,true])test(`Gallery image handoff ${cold?'before Prompt initialization':'with an existing Prompt work'} waits for its mounted route and preserves authoring until explicit use`,async t=>{
 const f=await fixture(t,{cold});assert.equal(f.client.openReferenceImage({assetId:'image_original',name:'original.png'}),true);
 await until(()=>document.querySelector('.prompt-reference-thumbs img'));
 assert.deepEqual(f.routes,[['composer','prompt']]);assert.deepEqual(f.prepared,[{name:'original.png',type:'image/png',bytes:[1,2,3]}]);assert.deepEqual(f.current().draft,f.before);assert.equal(f.current().retainedDrafts.length,0);assert.equal(f.calls.some(call=>call.url==='/api/prompts/references/analyze'),false);
 const analyze=document.querySelector('[data-ref-action="analyze"]');assert.equal(analyze.disabled,false);analyze.click();await until(()=>document.querySelector('[data-ref-prompt]'));
 assert.deepEqual(f.current().draft,f.before);assert.equal(f.calls.filter(call=>call.url==='/api/prompts/references/analyze').length,1);
 document.querySelector('[data-ref-action="apply"]').click();await until(()=>f.current().draft.sourceSnapshot?.reference?.id==='image_original');
 assert.deepEqual(f.current().retainedDrafts[0].draft,f.before);assert.equal(f.current().draft.sourceSnapshot.positive,'A newly analyzed full scene.');assert.equal(f.current().saved.length,0);assert.equal(f.current().draft.reference.sources[0].name,'original.png');
});

test('an unavailable original reports its real error and closing the handoff leaves all prompt work untouched',async t=>{
 const f=await fixture(t,{missing:true});f.client.openReferenceImage({assetId:'image_original',name:'original.png'});
 await until(()=>document.querySelector('.prompt-reference-dialog [role="alert"]')?.textContent.includes('original image was moved'));
 assert.deepEqual(f.current().draft,f.before);assert.equal(document.querySelector('[data-ref-action="analyze"]').disabled,true);assert.equal(f.calls.some(call=>call.url==='/api/prompts/references/analyze'),false);
 document.querySelector('[data-ref-action="close"]').click();assert.equal(document.querySelector('.prompt-reference-dialog'),null);assert.deepEqual(f.current().draft,f.before);assert.equal(f.current().retainedDrafts.length,0);
});
