import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {setImmediate as tick} from 'node:timers/promises';
import {createPromptReferences,prepareReferenceAsset} from '../src/prompt-reference.js';
import {combineReferenceSources,REFERENCE_FIELDS,REFERENCE_PROMPT_LIMIT} from '../src/prompt-reference-core.js';
import {setLocale} from '../src/i18n.js';
const source=n=>({id:`reference_00000000-0000-4000-8000-00000000000${n}`,name:`image${n}.jpg`,prompt:`Complete image ${n} description, with its subject, setting and composition.`});
const legacySource=n=>({id:source(n).id,name:source(n).name,fields:Object.fromEntries(REFERENCE_FIELDS.map(k=>[k,k+n]))});
const settle=async()=>{for(let i=0;i<5;i++)await tick();};
const latest={id:'analysis-old',mode:'source',status:'complete',total:2,completed:2,prompt:'Two subjects share one coherent scene, with the complete visual treatment from both images.',sources:[source(1),source(2)]};
async function setup(t,{saved=null,apiOverride=null,prepareFile=undefined,apply=undefined,status={},pollMs=1200}={}){
  const dom=new JSDOM('<button id="start">Open</button>',{url:'http://localhost/'}),old=Object.getOwnPropertyDescriptor(globalThis,'document');Object.defineProperty(globalThis,'document',{configurable:true,value:dom.window.document});
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};setLocale('en');
  const applied=[],calls=[],toasts=[],data={ready:true,runtime:{},active:null,latest:structuredClone(latest),...status};
  const component=createPromptReferences({pollMs,prepareFile,getReference:()=>saved,applyReference:r=>{applied.push(r);return apply?apply(r):true;},toast:value=>toasts.push(value),api:async(route,body)=>{calls.push({route,body});return apiOverride?apiOverride(route,body):structuredClone(data);}});
  document.querySelector('#start').focus();await component.open();
  const click=async action=>{document.querySelector(`[data-ref-action="${action}"]`).click();await settle();};
  const edit=value=>{const field=document.querySelector('[data-ref-prompt]');field.value=value;field.dispatchEvent(new dom.window.Event('input',{bubbles:true}));};
  const files=values=>{const input=document.querySelector('[data-ref-files]');Object.defineProperty(input,'files',{value:values});input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));};
  t.after(()=>{component.close();dom.window.close();old?Object.defineProperty(globalThis,'document',old):delete globalThis.document;});return{component,applied,calls,toasts,data,click,edit,files,dom};
}

test('restored multi-image analysis is one editable source, with originals retained until explicit import',async t=>{
  const f=await setup(t);await f.click('restore');
  assert.equal(f.applied.length,0);assert.equal(document.querySelector('[data-ref-prompt]').value,latest.prompt);
  assert.equal(document.querySelector('[data-ref-prompt]').maxLength,REFERENCE_PROMPT_LIMIT);
  assert.equal(document.querySelector('input[type="checkbox"]'),null);assert.equal(document.querySelectorAll('textarea').length,1);
  assert.deepEqual([...document.querySelectorAll('[data-ref-source-details] h3')].map(n=>n.textContent),['image1.jpg','image2.jpg']);
  f.edit('A complete rewritten scene with a red bird.');await f.click('apply');
  assert.equal(f.applied[0].mode,'source');assert.equal(f.applied[0].prompt,'A complete rewritten scene with a red bird.');assert.deepEqual(f.applied[0].sources,latest.sources);
  assert.equal(document.querySelector('dialog'),null);assert.equal(document.activeElement.id,'start');assert.equal(f.toasts.length,1);
});

test('legacy restored analysis converts all original descriptions into a complete editable source',async t=>{
  const old={...latest,mode:undefined,prompt:undefined,sources:[legacySource(1),legacySource(2)]};
  const f=await setup(t,{status:{latest:old}});await f.click('restore');
  const prompt=document.querySelector('[data-ref-prompt]').value;assert.match(prompt,/subject1/);assert.match(prompt,/subject2/);assert.match(prompt,/camera2/);assert.match(prompt,/environment2/);
  await f.click('apply');assert.equal(f.applied[0].mode,'source');assert.equal(f.applied[0].sources[1].fields,undefined);assert.match(f.applied[0].sources[1].prompt,/lighting2/);
});

test('opening an old saved reference preserves edited enabled content and imports it as source mode',async t=>{
  const fields={...legacySource(1).fields,subject:'An edited silver bird'},saved={sources:[legacySource(1)],fields,enabled:{camera:false}};
  const f=await setup(t,{saved,status:{latest:null}});assert.match(document.querySelector('[data-ref-prompt]').value,/edited silver bird/);assert.doesNotMatch(document.querySelector('[data-ref-prompt]').value,/camera1/);
  await f.click('apply');assert.equal(f.applied[0].mode,'source');assert.match(f.applied[0].sources[0].prompt,/camera1/);
});

test('legacy references with every field disabled remain reviewable without silently restoring excluded text',async t=>{
  const saved={sources:[legacySource(1)],fields:legacySource(1).fields,enabled:Object.fromEntries(REFERENCE_FIELDS.map(k=>[k,false]))};
  const f=await setup(t,{saved,status:{latest:null}});assert.equal(document.querySelector('[data-ref-prompt]').value,'');assert.equal(document.querySelector('[data-ref-action="apply"]').disabled,true);assert.match(document.querySelector('[data-ref-source-details]').textContent,/subject1/);assert.equal(document.querySelector('[role="alert"]').hidden,true);
  f.edit('A newly written complete source.');await f.click('apply');assert.equal(f.applied[0].prompt,'A newly written complete source.');
});

test('closing edits leaves the saved source intact and a matching analysis can restore its original prompt',async t=>{
  const saved=combineReferenceSources(latest.sources,'Previously edited source.');
  const f=await setup(t,{saved});f.edit('Unsaved edit.');await f.click('close');assert.equal(f.applied.length,0);
  await f.component.open();assert.equal(document.querySelector('[data-ref-prompt]').value,'Previously edited source.');
  assert.equal(document.querySelector('[data-ref-action="reset-prompt"]').textContent,'Restore analyzed prompt');await f.click('reset-prompt');assert.equal(document.querySelector('[data-ref-prompt]').value,latest.prompt);assert.equal(saved.prompt,'Previously edited source.');
});

test('a rejected import keeps the modal and edited source, with no success toast',async t=>{
  let allowed=false;const f=await setup(t,{saved:combineReferenceSources([source(1)]),apply:()=>allowed});
  f.edit('Keep this complete edited source.');await f.click('apply');
  assert.ok(document.querySelector('dialog[open]'));assert.equal(document.querySelector('[data-ref-prompt]').value,'Keep this complete edited source.');assert.match(document.querySelector('[role="alert"]').textContent,/could not be opened/);assert.equal(f.toasts.length,0);assert.equal(document.querySelector('[data-ref-action="apply"]').disabled,false);
  allowed=true;await f.click('apply');assert.equal(document.querySelector('dialog'),null);assert.equal(f.toasts.length,1);
});

test('empty edits cannot import, and detaching references sends null rather than an empty source',async t=>{
  const f=await setup(t,{saved:combineReferenceSources([source(1)])});f.edit('  ');assert.equal(document.querySelector('[data-ref-action="apply"]').disabled,true);
  await f.click('apply');assert.equal(f.applied.length,0);assert.match(document.querySelector('[data-ref-action="clear"]').title,/Keep the draft text/);
  await f.click('clear');assert.deepEqual(f.applied,[null]);assert.equal(document.querySelector('dialog'),null);
});

test('failed multi-image synthesis exposes originals without importing a concatenation as a completed source',async t=>{
  const partial={...latest,status:'partial',prompt:'',error:'Combined source failed. Analyze fewer images.',failures:[]};
  const f=await setup(t,{status:{latest:partial}});await f.click('restore');
  assert.equal(document.querySelector('[data-ref-prompt]').value,'');assert.equal(document.querySelector('[data-ref-action="apply"]').disabled,true);
  assert.equal(document.querySelector('[data-ref-source-details]').open,true);assert.equal(document.querySelectorAll('[data-ref-source-details] article').length,2);assert.match(document.querySelector('[role="alert"]').textContent,/Analyze fewer/);
  f.edit('A manually completed scene based on both originals.');await f.click('apply');assert.equal(f.applied[0].sources.length,2);
});

test('partial image success keeps the complete usable prompt and reports the failed image',async t=>{
  const partial={...latest,status:'partial',completed:1,prompt:source(1).prompt,sources:[source(1)],failures:[{name:'broken.jpg',error:'Image could not be decoded.'}]};
  const f=await setup(t,{status:{latest:partial}});await f.click('restore');assert.equal(document.querySelector('[data-ref-prompt]').value,source(1).prompt);assert.match(document.querySelector('dialog').textContent,/broken.jpg: Image could not be decoded/);await f.click('apply');assert.equal(f.applied[0].sources.length,1);
});

test('late status from a closed dialog cannot overwrite a reopened dialog',async t=>{
  let resolveOld,reads=0;const deferred=new Promise(r=>resolveOld=r);const f=await setup(t);f.component.close();
  const c=createPromptReferences({api:()=>++reads===1?deferred:Promise.resolve({ready:true,runtime:{},latest:null})});t.after(()=>c.close());const pending=c.open();c.close();await c.open();resolveOld({ready:false,runtime:{},latest:null});await pending;
  assert.ok(document.querySelector('[data-ref-action="analyze"]'));assert.equal(document.querySelector('[data-ref-action="prepare"]'),null);
});

test('file preparation rejects overlapping selection and keeps the editor locked without losing its text',async t=>{
  let finish,preparations=0;const pending=new Promise(r=>finish=r);
  const f=await setup(t,{saved:combineReferenceSources([source(1)]),prepareFile:async()=>{preparations++;await pending;return{name:'added.jpg',data:'data:image/jpeg;base64,AA=='};}});
  f.files([{name:'added.jpg'}]);assert.equal(document.querySelector('[data-ref-prompt]').disabled,true);assert.equal(document.querySelector('[data-ref-files]').disabled,true);
  f.files([{name:'duplicate.jpg'}]);assert.equal(preparations,1);f.edit('racing edit');finish();await settle();assert.equal(document.querySelector('[data-ref-prompt]').disabled,false);assert.equal(document.querySelector('[data-ref-prompt]').value,source(1).prompt);
});

test('at most six images are submitted and terminal analysis is shown without waiting for polling',async t=>{
  const f=await setup(t,{prepareFile:async file=>({name:file.name,data:'data:image/jpeg;base64,AA=='}),apiOverride:async(route)=>route==='analyze'?latest:{ready:true,runtime:{},latest:null}});
  f.files(Array.from({length:7},(_,i)=>({name:i+'.jpg'})));await settle();assert.match(document.querySelector('[role="alert"]').textContent,/at most six/);assert.equal(document.querySelector('[data-ref-action="analyze"]').disabled,true);
  f.files([{name:'one.jpg'},{name:'two.jpg'}]);await settle();await f.click('analyze');assert.equal(f.calls.find(c=>c.route==='analyze').body.images.length,2);assert.equal(document.querySelector('[data-ref-prompt]').value,latest.prompt);
});

test('registered image loader reads the original file endpoint and preserves name and actual bytes for normal preparation',async()=>{
 const calls=[],prepared=[],controller=new AbortController();
 const result=await prepareReferenceAsset({assetId:'image_123',name:'한글 원본.png',previewUrl:'https://untrusted/preview.jpg'},{signal:controller.signal,fetcher:async(url,options)=>{calls.push({url,options});return new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'image/png'}});},prepareFile:async file=>{prepared.push(file);return{name:file.name,data:'prepared original pixels'};}});
 assert.equal(calls[0].url,'/api/gallery/images/image_123/file');assert.equal(calls[0].options.signal,controller.signal);assert.equal(prepared[0].type,'image/png');assert.equal(prepared[0].name,'한글 원본.png');assert.deepEqual([...new Uint8Array(await prepared[0].arrayBuffer())],[1,2,3]);assert.equal(result.data,'prepared original pixels');
 await assert.rejects(prepareReferenceAsset({assetId:'gone'},{fetcher:async()=>Response.json({error:{message:'The original image was moved.'}},{status:404})}),/original image was moved/);
 await assert.rejects(prepareReferenceAsset({assetId:'large'},{fetcher:async()=>new Response('',{headers:{'Content-Length':String(41*1024*1024)}})}),/40 MiB/);
});

test('asset handoff prepares one original without auto inference or changing the current source, and carries its origin only on explicit apply',async t=>{
 const f=await setup(t,{saved:combineReferenceSources([source(2)]),status:{latest:null}}),loads=[],contexts=[];f.component.close();
 const c=createPromptReferences({getReference:()=>combineReferenceSources([source(2)]),prepareAsset:async(asset)=>{loads.push(asset);return{name:asset.name,data:'data:image/jpeg;base64,AA=='};},api:async(route,body)=>{f.calls.push({route,body});return route==='analyze'?{...latest,total:1,completed:1,prompt:source(1).prompt,sources:[source(1)]}:{ready:true,runtime:{},latest:null};},applyReference:(value,context)=>{f.applied.push(value);contexts.push(context);}});t.after(()=>c.close());
 await c.open({asset:{assetId:'image_original',name:'original.png'}});
 assert.deepEqual(loads,[{assetId:'image_original',name:'original.png'}]);assert.match(document.querySelector('.prompt-reference-thumbs').textContent,/original.png/);assert.equal(document.querySelector('[data-ref-prompt]'),null);assert.equal(f.applied.length,0);assert.equal(f.calls.some(call=>call.route==='analyze'),false);
 await f.click('analyze');assert.equal(f.applied.length,0);assert.equal(document.querySelector('[data-ref-prompt]').value,source(1).prompt);assert.equal(f.calls.at(-1).body.images[0].data,'data:image/jpeg;base64,AA==');assert.equal(document.querySelector('[data-ref-action="clear"]'),null,'Incoming analysis cannot detach the existing authoring work');
 await f.click('apply');assert.deepEqual(contexts,[{sourceReference:{type:'gallery',id:'image_original'}}]);assert.equal(f.applied[0].prompt,source(1).prompt);
});

test('late or failed original loading cannot replace a reopened modal and another active analysis never becomes the selected image result',async t=>{
 const f=await setup(t);f.component.close();let resolveOld,abortSignal;
 const pending=new Promise(resolve=>resolveOld=resolve),c=createPromptReferences({prepareAsset:async(asset,{signal})=>{abortSignal=signal;return pending;},api:async()=>({ready:true,runtime:{},latest:null}),applyReference:()=>assert.fail('No implicit apply')});t.after(()=>c.close());
 const first=c.open({asset:{assetId:'old',name:'old.png'}});c.close();assert.equal(abortSignal.aborted,true);await c.open();resolveOld({name:'old.png',data:'data:image/jpeg;base64,AA=='});await first;assert.equal(document.querySelectorAll('.prompt-reference-thumbs figure').length,0);
 c.close();const other={...latest,id:'analysis-other',status:'running'},d=createPromptReferences({prepareAsset:async asset=>({name:asset.name,data:'data:image/jpeg;base64,AA=='}),api:async()=>({ready:true,runtime:{},active:other,latest}),applyReference:()=>assert.fail('No implicit apply')});t.after(()=>d.close());await d.open({asset:{assetId:'own',name:'own.png'}});
 assert.equal(document.querySelector('[data-ref-action="analyze"]').disabled,true);assert.match(document.querySelector('dialog').textContent,/Another image analysis/);assert.equal(document.querySelector('[data-ref-prompt]'),null);assert.match(document.querySelector('.prompt-reference-thumbs').textContent,/own.png/);
});
