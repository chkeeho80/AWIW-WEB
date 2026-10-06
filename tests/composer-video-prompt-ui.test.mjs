import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createVideoPromptAssistant, restoreVideoPromptAssistance } from '../src/composer-video-prompt.js';
import { createVideoComposer } from '../src/composer-video.js';

const storageKey='awiw.composer.video.prompt-assist.v1';
const model='gemma-3-12b-it-fp8.safetensors';
const identity=value=>JSON.stringify([value.environmentId,value.projectId,value.sceneId,value.mode,value.sourceId||'',Boolean(value.continuation)]);
async function until(check){for(let index=0;index<200;index++){if(check())return;await pause(5);}assert.fail('Prompt assistant UI did not settle');}
async function fixture(t,{catalog={},fetchOverride,saved,jobStatus='complete',reentrantApply=false,embedded=false}={}){
  const dom=new JSDOM('<main><textarea data-cv-field="prompt"></textarea><div data-cv-prompt-assist></div></main>',{url:'http://localhost'}),original={};
  for(const key of ['document','AbortController']){original[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  const root=dom.window.document.querySelector('main'),context={environmentId:'env',projectId:'project',sceneId:'scene',mode:'image',sourceId:'source-1',sourceName:'Starting image one.png',sourceReady:true,prompt:'Original scene prompt',continuation:false,disabled:false};
  root.querySelector('[data-cv-field=prompt]').value=context.prompt;
  const calls=[],applications=[],busyChanges=[],store=new Map(saved?[[storageKey,JSON.stringify(saved)]]:[]),jobs=new Map();let next=0,modelsOpened=0;
  const json=(value,status=200)=>new Response(JSON.stringify(value),{status});
  const fetcher=async(url,options={})=>{
    const call={url,body:options.body?JSON.parse(options.body):undefined,signal:options.signal};calls.push(call);
    const overridden=await fetchOverride?.(call,{jobs,json});if(overridden)return overridden;
    if(url.endsWith('/catalog'))return json({ready:true,models:[model],defaults:{model,seed:0,maxLength:512},limits:{maxLength:{min:64,max:2048},seed:{min:0,max:Number.MAX_SAFE_INTEGER}},...catalog});
    if(url.endsWith('/generate')){const promptId='assist-'+(++next);jobs.set(promptId,{promptId,status:jobStatus,settings:call.body.settings,suggestion:'The subject turns to face the camera as the camera slowly moves forward.'});return json({prompt_id:promptId,job:{promptId,status:'queued'}},202);}
    if(url.endsWith('/cancel')){const promptId=url.split('/').at(-2),job={...jobs.get(promptId),status:'canceled'};jobs.set(promptId,job);return json({requested:true,job});}
    if(url.includes('/jobs/'))return json(jobs.get(url.split('/').at(-1)));
    throw new Error('Unexpected assistant request: '+url);
  };
  const assistant=createVideoPromptAssistant({embedded,fetcher,storage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)},getContext:()=>context,applyPrompt:text=>{applications.push(text);context.prompt=text;root.querySelector('[data-cv-field=prompt]').value=text;if(reentrantApply)assistant.sync();return true;},onBusyChange:()=>busyChanges.push(assistant.busy()),openModels:()=>modelsOpened++,pollMs:10});
  assistant.mount(root);
  t.after(()=>{assistant.unmount();dom.window.close();for(const key of Object.keys(original)){if(original[key])Object.defineProperty(globalThis,key,original[key]);else delete globalThis[key];}});
  const button=name=>root.querySelector(`[data-cvp-action="${name}"]`);
  const click=name=>{assert.ok(button(name),name);button(name).click();};
  const input=(key,value)=>{const field=root.querySelector(`[data-cvp-field="${key}"]`);field.value=value;field.dispatchEvent(new dom.window.Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));};
  const guide=value=>{const field=root.querySelector('[data-cvp-use-prompt]');field.checked=value;field.dispatchEvent(new dom.window.Event('change',{bubbles:true}));};
  const open=async()=>{const panel=root.querySelector('[data-cvp-panel]');if(embedded)assistant.setVisible(true);else{panel.open=true;panel.dispatchEvent(new dom.window.Event('toggle'));}await until(()=>calls.some(call=>call.url.endsWith('/catalog'))&&!button('refresh').disabled);};
  return {assistant,root,dom,context,calls,applications,busyChanges,store,jobs,button,click,input,guide,open,modelsOpened:()=>modelsOpened};
}

test('assistant stays collapsed without requests until opened and reports an independent Gemma model',async t=>{
  const f=await fixture(t);assert.equal(f.root.querySelector('[data-cvp-panel]').open,false);assert.equal(f.calls.length,0);await f.open();
  assert.equal(f.calls.length,1);assert.ok(f.root.querySelector('[data-cvp-model]').textContent.includes('Gemma'));assert.ok(f.root.querySelector('[data-cvp-model]').textContent.includes(model));assert.equal(f.root.querySelector('[data-cvp-field=model]'),null);assert.equal(f.button('generate').disabled,false);assert.equal(f.root.querySelector('.cv-prompt-assist-advanced').open,false);
});

test('embedded motion visibility keeps drafts, provenance and model catalog through switches',async t=>{
  const f=await fixture(t,{embedded:true}),panel=f.root.querySelector('[data-cvp-panel]');
  assert.equal(panel.tagName,'DIV');assert.equal(panel.querySelector(':scope > summary'),null);assert.equal(panel.hidden,true);assert.equal(f.calls.length,0);
  f.click('refresh');assert.equal(f.calls.length,0);await f.open();f.input('intent','Keep my motion draft');const intent=f.root.querySelector('[data-cvp-field=intent]');
  f.click('generate');await until(()=>!f.assistant.busy());const advanced=f.root.querySelector('.cv-prompt-assist-advanced');advanced.open=true;advanced.dispatchEvent(new f.dom.window.Event('toggle'));
  assert.equal(f.root.querySelector('[data-cvp-source]').hidden,true);assert.equal(f.root.querySelector('[data-cvp-result-source]').hidden,false);assert.ok(f.root.querySelector('[data-cvp-result-source]').textContent.includes('Starting image one.png'));
  f.assistant.setVisible(false);assert.equal(panel.hidden,true);f.button('apply').disabled=false;f.click('apply');f.click('refresh');f.click('models');f.input('intent','Stale motion edit');f.guide(true);
  f.assistant.setVisible(true);f.assistant.setVisible(false);f.assistant.setVisible(true);
  assert.equal(f.root.querySelector('[data-cvp-panel]'),panel);assert.equal(f.root.querySelector('[data-cvp-field=intent]'),intent);assert.equal(intent.value,'Keep my motion draft');assert.equal(f.root.querySelector('.cv-prompt-assist-advanced'),advanced);assert.equal(advanced.open,true);
  assert.equal(f.root.querySelector('[data-cvp-use-prompt]').checked,false);assert.equal(f.applications.length,0);assert.equal(f.modelsOpened(),0);assert.equal(f.calls.filter(call=>call.url.endsWith('/catalog')).length,1);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
});

test('an embedded motion job finishes while hidden and retains its original image result',async t=>{
  let release;const f=await fixture(t,{embedded:true,fetchOverride:async(call,{json})=>call.url.includes('/jobs/')?await new Promise(resolve=>{release=()=>resolve(json({status:'complete',settings:{sourceId:'source-1'},suggestion:'Motion for the original image.'}));}):undefined});
  await f.open();f.input('intent','Original image draft');f.click('generate');await until(()=>release);f.assistant.setVisible(false);f.context.sourceId='source-2';f.context.sourceName='Another image.png';f.assistant.sync();release();await until(()=>!f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvp-panel]').hidden,true);assert.equal(f.root.querySelector('[data-cvp-result]').hidden,true);assert.equal(f.calls.filter(call=>call.url.endsWith('/catalog')).length,1);assert.equal(f.applications.length,0);
  f.context.sourceId='source-1';f.context.sourceName='Starting image one.png';f.assistant.sync();f.assistant.setVisible(true);
  assert.equal(f.root.querySelector('[data-cvp-field=intent]').value,'Original image draft');assert.equal(f.root.querySelector('[data-cvp-suggestion]').value,'Motion for the original image.');assert.equal(f.calls.filter(call=>call.url.endsWith('/catalog')).length,1);
});

test('an inactive embedded motion surface can explicitly cancel its active native job',async t=>{
  const f=await fixture(t,{embedded:true,jobStatus:'running'});await f.open();f.click('generate');await until(()=>f.calls.some(call=>call.url.includes('/jobs/')));f.assistant.setVisible(false);f.click('cancel');await until(()=>!f.assistant.busy());
  assert.equal(f.calls.find(call=>call.url.endsWith('/cancel')).url,'/api/comfy/environments/env/video/prompt-assist/jobs/assist-1/cancel');assert.equal(f.applications.length,0);
});

test('audio changes while motion is pending and subsequent context changes revoke overwrite confirmation',async t=>{
  let release;const f=await fixture(t,{fetchOverride:async(call,{json})=>call.url.includes('/jobs/')?await new Promise(resolve=>{release=()=>resolve(json({status:'complete',suggestion:'The subject walks slowly as birds chirp.'}));}):undefined});
  f.context.durationSeconds=5;f.context.includeAudio=false;await f.open();f.click('generate');await until(()=>release);f.context.includeAudio=true;f.assistant.sync();release();await until(()=>!f.assistant.busy());
  assert.equal(f.button('apply').disabled,true);assert.equal(f.root.querySelector('[data-cvp-confirm-label]').hidden,false);
  const confirm=()=>{const field=f.root.querySelector('[data-cvp-confirm]');field.checked=true;field.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));};
  confirm();assert.equal(f.button('apply').disabled,false);f.context.durationSeconds=8;f.assistant.sync();assert.equal(f.button('apply').disabled,true);
  confirm();f.context.includeAudio=false;f.assistant.sync();assert.equal(f.button('apply').disabled,true);confirm();f.click('apply');assert.equal(f.context.prompt,'The subject walks slowly as birds chirp.');
});

test('motion requests use the current clip duration and audio choice and later changes need review',async t=>{
  const f=await fixture(t);f.context.durationSeconds=241/24;f.context.includeAudio=false;await f.open();f.click('generate');await until(()=>!f.assistant.busy());
  const request=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;
  assert.equal(request.durationSeconds,241/24);assert.equal(request.includeAudio,false);assert.equal(request.prompt,'');assert.equal(request.sourceId,'source-1');
  assert.equal(f.button('apply').disabled,false);
  f.context.durationSeconds=5;f.assistant.sync();assert.equal(f.button('apply').disabled,true);assert.equal(f.root.querySelector('[data-cvp-confirm-label]').hidden,false);
  f.context.durationSeconds=241/24;f.context.includeAudio=true;f.assistant.sync();assert.equal(f.button('apply').disabled,true);
  f.context.includeAudio=false;f.assistant.sync();assert.equal(f.button('apply').disabled,false);
  const saved=JSON.parse(f.store.get(storageKey));const restored=restoreVideoPromptAssistance(saved),row=Object.values(restored.records)[0];
  assert.equal(row.snapshot.durationSeconds,241/24);assert.equal(row.snapshot.includeAudio,false);
});

test('prompt response preserves focused input and never applies text or generates video until an explicit apply',async t=>{
  const f=await fixture(t);await f.open();f.guide(true);f.input('intent','주인공이 돌아보고 카메라가 다가가요');
  const prompt=f.root.querySelector('[data-cv-field=prompt]');prompt.focus();prompt.setSelectionRange(2,7);f.click('generate');await until(()=>!f.root.querySelector('[data-cvp-result]').hidden);
  assert.equal(f.root.querySelector('[data-cv-field=prompt]'),prompt);assert.equal(document.activeElement,prompt);assert.equal(prompt.selectionStart,2);assert.equal(prompt.selectionEnd,7);assert.equal(prompt.value,'Original scene prompt');assert.deepEqual(f.applications,[]);
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;assert.deepEqual(body,{settings:{model,intent:'주인공이 돌아보고 카메라가 다가가요',prompt:'Original scene prompt',sourceId:'source-1',seed:0,maxLength:512}});assert.ok(f.calls.every(call=>call.url.includes('/prompt-assist/')));assert.equal(f.root.querySelector('[data-cvp-suggestion]').readOnly,true);
  f.click('apply');assert.equal(prompt.value,f.root.querySelector('[data-cvp-suggestion]').value);assert.equal(f.applications.length,1);assert.equal(f.button('undo').hidden,false);f.click('undo');assert.equal(prompt.value,'Original scene prompt');assert.equal(f.applications.length,2);assert.equal(f.button('undo').hidden,true);
});

test('editing while the request runs requires explicit replacement confirmation and invalidates undo after subsequent edits',async t=>{
  let release;const f=await fixture(t,{fetchOverride:async(call,{json})=>{if(call.url.includes('/jobs/'))return await new Promise(resolve=>{release=()=>resolve(json({status:'complete',suggestion:'Suggested text.'}));});}});await f.open();f.click('generate');await until(()=>release);
  f.context.prompt='My revised prompt';f.root.querySelector('[data-cv-field=prompt]').value=f.context.prompt;f.assistant.sync();release();await until(()=>!f.root.querySelector('[data-cvp-result]').hidden);
  assert.equal(f.context.prompt,'My revised prompt');assert.equal(f.button('apply').disabled,true);assert.equal(f.root.querySelector('[data-cvp-confirm-label]').hidden,false);
  const confirm=f.root.querySelector('[data-cvp-confirm]');confirm.checked=true;confirm.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));assert.equal(f.button('apply').disabled,false);f.click('apply');assert.equal(f.context.prompt,'Suggested text.');
  f.context.prompt='Manual edit after applying';f.assistant.sync();assert.equal(f.button('undo').hidden,true);f.click('undo');assert.equal(f.context.prompt,'Manual edit after applying');
});

test('an applied suggestion has visible feedback and repeated Apply preserves the original undo through host sync',async t=>{
  const f=await fixture(t,{reentrantApply:true});await f.open();f.click('generate');await until(()=>!f.assistant.busy());f.click('apply');
  assert.equal(f.root.querySelector('[data-cvp-applied]').hidden,false);assert.equal(f.button('apply').disabled,true);assert.equal(f.root.querySelector('[data-cvp-changed]').hidden,true);
  f.button('apply').dispatchEvent(new f.dom.window.MouseEvent('click',{bubbles:true}));assert.equal(f.applications.length,1);
  f.click('undo');assert.equal(f.context.prompt,'Original scene prompt');assert.equal(f.root.querySelector('[data-cvp-applied]').hidden,true);assert.equal(f.button('apply').disabled,false);
});

test('changing the image excludes its previous applied assistant description without clearing the scene draft',async t=>{
  const f=await fixture(t,{reentrantApply:true,fetchOverride:(call,{jobs,json})=>call.url.endsWith('/jobs/assist-2')?json({...jobs.get('assist-2'),suggestion:'The new image has a different subject moving gently.'}):undefined});await f.open();f.click('generate');await until(()=>!f.assistant.busy());f.click('apply');const previous=f.context.prompt;
  assert.ok(f.root.querySelector('[data-cvp-result-source]').textContent.includes('Starting image one.png'));
  f.context.sourceId='source-2';f.context.sourceName='Starting image two.png';f.assistant.sync();
  assert.equal(f.context.prompt,previous);assert.equal(f.root.querySelector('[data-cvp-result]').hidden,true);assert.equal(f.root.querySelector('[data-cvp-use-prompt]').checked,false);assert.equal(f.root.querySelector('[data-cvp-source-changed]').hidden,false);assert.ok(f.root.querySelector('[data-cvp-source]').textContent.includes('Starting image two.png'));
  f.input('intent','Slow movement in the new image');f.click('generate');await until(()=>!f.assistant.busy());
  const requests=f.calls.filter(call=>call.url.endsWith('/generate'));assert.equal(requests[1].body.settings.sourceId,'source-2');assert.equal(requests[1].body.settings.prompt,'');assert.equal(requests[1].body.settings.intent,'Slow movement in the new image');assert.equal(f.context.prompt,previous);assert.equal(f.root.querySelector('[data-cvp-changed]').hidden,true);assert.ok(f.root.querySelector('[data-cvp-result-source]').textContent.includes('Starting image two.png'));
  f.click('apply');assert.equal(f.context.prompt,'The new image has a different subject moving gently.');assert.equal(f.root.querySelector('[data-cvp-changed]').hidden,true);f.click('undo');assert.equal(f.context.prompt,previous);
});

test('image changes warn about retained manual text and keep guidance off until the user includes it',async t=>{
  const f=await fixture(t);await f.open();f.context.sourceId='source-2';f.assistant.sync();const guidance=f.root.querySelector('[data-cvp-use-prompt]');
  assert.equal(guidance.checked,false);assert.equal(f.root.querySelector('[data-cvp-source-changed]').hidden,false);f.click('generate');await until(()=>!f.assistant.busy());assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.prompt,'');
  f.guide(true);f.click('generate');await until(()=>!f.assistant.busy());assert.equal(f.calls.filter(call=>call.url.endsWith('/generate'))[1].body.settings.prompt,'Original scene prompt');assert.equal(f.context.prompt,'Original scene prompt');
});

test('an image request starts from the selected image and motion even when an old scene description has unknown provenance',async t=>{
  const f=await fixture(t);await f.open();f.input('intent','A slow camera push');assert.equal(f.root.querySelector('[data-cvp-use-prompt]').checked,false);f.click('generate');await until(()=>!f.assistant.busy());
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.prompt,'');assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.sourceId,'source-1');assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.intent,'A slow camera push');assert.equal(f.context.prompt,'Original scene prompt');
  f.guide(true);f.click('generate');await until(()=>!f.assistant.busy());assert.equal(f.calls.filter(call=>call.url.endsWith('/generate'))[1].body.settings.prompt,'Original scene prompt');
  f.context.sourceId='source-2';f.assistant.sync();assert.equal(f.root.querySelector('[data-cvp-use-prompt]').checked,false);f.context.sourceId='source-1';f.assistant.sync();assert.equal(f.root.querySelector('[data-cvp-use-prompt]').checked,true);assert.equal(restoreVideoPromptAssistance(JSON.parse(f.store.get(storageKey))).records[identity(f.context)].usePrompt,true);
});

test('a stale rendered action cannot apply or send the preceding image context',async t=>{
  const f=await fixture(t);await f.open();f.click('generate');await until(()=>!f.assistant.busy());f.context.sourceId='source-2';f.click('apply');
  assert.equal(f.applications.length,0);assert.equal(f.context.prompt,'Original scene prompt');assert.equal(f.root.querySelector('[data-cvp-result]').hidden,true);
  f.context.sourceId='source-3';f.click('generate');assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);f.click('generate');await until(()=>!f.assistant.busy());assert.equal(f.calls.filter(call=>call.url.endsWith('/generate'))[1].body.settings.sourceId,'source-3');
});

test('a late response for the previous image stays with its original image in the same scene',async t=>{
  let release;const f=await fixture(t,{fetchOverride:async(call,{json})=>call.url.includes('/jobs/')?await new Promise(resolve=>{release=()=>resolve(json({status:'complete',settings:{sourceId:'source-1'},suggestion:'Original image motion.'}));}):undefined});await f.open();f.click('generate');await until(()=>release);
  f.context.sourceId='source-2';f.context.sourceName='New image.png';f.assistant.sync();release();await until(()=>!f.assistant.busy());assert.equal(f.root.querySelector('[data-cvp-result]').hidden,true);assert.equal(f.context.prompt,'Original scene prompt');assert.equal(f.applications.length,0);
  f.context.sourceId='source-1';f.context.sourceName='Starting image one.png';f.assistant.sync();assert.equal(f.root.querySelector('[data-cvp-suggestion]').value,'Original image motion.');assert.ok(f.root.querySelector('[data-cvp-result-source]').textContent.includes('Starting image one.png'));
});

test('legacy assistant drafts default scene guidance off without discarding cached prompts or suggestions',async t=>{
  const context={environmentId:'env',projectId:'project',sceneId:'scene',mode:'image',sourceId:'source-1',continuation:false},key=identity(context),f=await fixture(t,{saved:{records:{[key]:{model,intent:'My motion',suggestion:'An earlier suggestion.',snapshot:{prompt:'Original scene prompt',intent:'My motion',model}}}}});await f.open();
  assert.equal(f.root.querySelector('[data-cvp-use-prompt]').checked,false);assert.equal(f.root.querySelector('[data-cvp-suggestion]').value,'An earlier suggestion.');assert.equal(f.context.prompt,'Original scene prompt');f.click('generate');await until(()=>!f.assistant.busy());assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.prompt,'');assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.intent,'My motion');
});

test('a response from another source is rejected instead of becoming an applicable suggestion',async t=>{
  const f=await fixture(t,{fetchOverride:(call,{json})=>call.url.includes('/jobs/')?json({status:'complete',settings:{sourceId:'another-source'},suggestion:'Description of another image.'}):undefined});await f.open();f.click('generate');await until(()=>!f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvp-result]').hidden,true);assert.ok(f.root.querySelector('[data-cvp-error]').textContent.includes('different starting image'));assert.equal(f.context.prompt,'Original scene prompt');assert.equal(JSON.parse(f.store.get(storageKey)).run,null);
});

test('motion changes require re-confirmation and numeric options use the assistant limits',async t=>{
  const f=await fixture(t);await f.open();f.input('seed',23);f.input('maxLength',768);f.click('generate');await until(()=>!f.root.querySelector('[data-cvp-result]').hidden);
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.maxLength,768);assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.seed,23);f.input('intent','A changed motion');assert.equal(f.button('apply').disabled,true);
});

test('invalid assistant options block suggestion requests without belonging to the video form',async t=>{
  const f=await fixture(t);await f.open();f.input('maxLength',10);assert.equal(f.button('generate').disabled,true);assert.equal(f.root.querySelector('[data-cvp-field=maxLength]').form,null);f.click('generate');assert.ok(!f.calls.some(call=>call.url.endsWith('/generate')));f.input('maxLength',512);assert.equal(f.button('generate').disabled,false);
});

test('scene and source changes keep native work running and isolate its result to the original context',async t=>{
  let release;const f=await fixture(t,{fetchOverride:async(call,{json})=>{if(call.url.includes('/jobs/'))return await new Promise(resolve=>{release=()=>resolve(json({status:'complete',suggestion:'Scene one image prompt.'}));});}});await f.open();f.input('intent','Scene one');f.click('generate');await until(()=>release);
  f.context.sceneId='scene-two';f.context.prompt='Scene two prompt';f.assistant.sync();assert.ok(f.root.querySelector('[data-cvp-progress]').textContent.includes('another scene'));assert.equal(f.button('cancel').hidden,false);release();await until(()=>!f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvp-result]').hidden,true);assert.equal(f.context.prompt,'Scene two prompt');assert.ok(!f.calls.some(call=>call.url.endsWith('/cancel')));
  f.context.sceneId='scene';f.context.prompt='Original scene prompt';f.assistant.sync();assert.equal(f.root.querySelector('[data-cvp-suggestion]').value,'Scene one image prompt.');assert.equal(f.button('apply').disabled,false);
  f.context.sourceId='source-2';f.assistant.sync();assert.equal(f.root.querySelector('[data-cvp-result]').hidden,true);assert.equal(f.root.querySelector('[data-cvp-field=intent]').value,'');
  f.context.sourceId='source-1';f.assistant.sync();assert.equal(f.root.querySelector('[data-cvp-field=intent]').value,'Scene one');assert.equal(f.root.querySelector('[data-cvp-suggestion]').value,'Scene one image prompt.');
});

test('explicit cancel targets the original environment job after a context change',async t=>{
  const f=await fixture(t,{jobStatus:'running'});await f.open();f.click('generate');await until(()=>f.calls.some(call=>call.url.includes('/jobs/')));f.context.environmentId='different-env';f.context.sceneId='different-scene';f.assistant.sync();f.click('cancel');await until(()=>!f.assistant.busy());
  assert.equal(f.calls.find(call=>call.url.endsWith('/cancel')).url,'/api/comfy/environments/env/video/prompt-assist/jobs/assist-1/cancel');assert.ok(f.calls.every(call=>!call.url.includes('/video/generate')));
});

test('unavailable, text mode, missing image and continuation leave the manual prompt writable',async t=>{
  const f=await fixture(t,{catalog:{ready:false,reason:'Missing LTX prompt nodes',models:[]}});await f.open();assert.equal(f.button('generate').disabled,true);assert.equal(f.button('models').hidden,false);f.click('models');assert.equal(f.modelsOpened(),1);assert.ok(f.root.querySelector('[data-cvp-readiness]').textContent.includes('Missing LTX'));
  const prompt=f.root.querySelector('[data-cv-field=prompt]');assert.equal(prompt.disabled,false);assert.equal(prompt.readOnly,false);
  f.context.mode='text';f.assistant.sync();assert.ok(f.root.querySelector('[data-cvp-readiness]').textContent.includes('image to video'));f.context.mode='image';f.context.sourceId='';f.assistant.sync();assert.ok(f.root.querySelector('[data-cvp-readiness]').textContent.includes('starting image'));f.context.continuation=true;f.assistant.sync();assert.ok(f.root.querySelector('[data-cvp-readiness]').textContent.includes('continued scene'));assert.ok(!f.calls.some(call=>call.url.endsWith('/generate')));
});

test('multiple assistant models are explicitly selectable and no video model is sent',async t=>{
  const second='gemma-3-12b-it.safetensors',f=await fixture(t,{catalog:{models:[model,second]}});await f.open();assert.ok(f.root.querySelector('[data-cvp-field=model]'));f.input('model',second);f.click('generate');await until(()=>!f.assistant.busy());assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.model,second);
});

test('a retired cached assistant model recovers to the only installed assistant model while preserving its text result',async t=>{
  const initial={environmentId:'env',projectId:'project',sceneId:'scene',mode:'image',sourceId:'source-1',continuation:false},key=identity(initial),f=await fixture(t,{saved:{records:{[key]:{intent:'Kept motion',model:'retired-gemma.safetensors',suggestion:'Previously reviewed suggestion.',snapshot:{prompt:'Original scene prompt',intent:'Kept motion',model:'retired-gemma.safetensors'}}}}});await f.open();assert.equal(f.root.querySelector('[data-cvp-field=model]'),null);assert.equal(f.button('generate').disabled,false);assert.equal(f.root.querySelector('[data-cvp-suggestion]').value,'Previously reviewed suggestion.');assert.equal(f.root.querySelector('[data-cvp-field=intent]').value,'Kept motion');assert.ok(f.root.querySelector('[data-cvp-model]').textContent.includes(model));
});

test('empty successful output reports an error while retaining a manual prompt',async t=>{
  const f=await fixture(t,{fetchOverride:(call,{json})=>call.url.includes('/jobs/')?json({status:'complete',suggestion:''}):undefined});await f.open();f.click('generate');await until(()=>!f.assistant.busy());assert.equal(f.root.querySelector('[data-cvp-result]').hidden,true);assert.ok(f.root.querySelector('[data-cvp-error]').textContent.includes('without a text suggestion'));assert.equal(f.context.prompt,'Original scene prompt');
});

test('completion before history publication and a transient failure retain the job until its text is finalized',async t=>{
  let reads=0,release;const f=await fixture(t,{fetchOverride:async(call,{json})=>{
    if(!call.url.includes('/jobs/'))return;
    reads++;if(reads===1)return json({status:'complete',suggestionPending:true,outputsFinalized:false,connectionError:'History is still publishing'});
    if(reads===2)return json({error:{message:'Temporary history 502'}},502);
    return await new Promise(resolve=>{release=()=>resolve(json({status:'complete',suggestionPending:false,outputsFinalized:true,suggestion:'Finalized English prompt.'}));});
  }});await f.open();f.click('generate');await until(()=>release);
  assert.equal(f.assistant.busy(),true);assert.equal(f.button('generate').disabled,true);assert.equal(f.root.querySelector('[data-cvp-result]').hidden,true);assert.ok(f.root.querySelector('[data-cvp-progress]').textContent.includes('Waiting for its prompt text'));assert.ok(f.root.querySelector('[data-cvp-progress]').textContent.includes('History is still publishing'));assert.ok(f.root.querySelector('[data-cvp-error]').textContent.includes('Temporary history 502'));assert.equal(JSON.parse(f.store.get(storageKey)).run.status,'finishing');assert.equal(restoreVideoPromptAssistance(JSON.parse(f.store.get(storageKey))).run.status,'finishing');assert.equal(f.context.prompt,'Original scene prompt');
  f.context.prompt='Edited while text was publishing';f.assistant.sync();release();await until(()=>!f.assistant.busy());
  assert.equal(f.root.querySelector('[data-cvp-suggestion]').value,'Finalized English prompt.');assert.equal(f.context.prompt,'Edited while text was publishing');assert.equal(f.button('apply').disabled,true);assert.equal(f.root.querySelector('[data-cvp-error]').hidden,true);assert.equal(JSON.parse(f.store.get(storageKey)).run,null);assert.ok(!f.calls.some(call=>call.url.endsWith('/cancel')));
});

test('finalized empty output ends polling and reports the server output error without replacing text',async t=>{
  const f=await fixture(t,{fetchOverride:(call,{json})=>call.url.includes('/jobs/')?json({status:'complete',suggestionPending:false,outputsFinalized:true,error:{message:'No text in the finalized native output'}}):undefined});await f.open();f.click('generate');await until(()=>!f.assistant.busy());const reads=f.calls.filter(call=>call.url.includes('/jobs/')).length;await pause(30);assert.equal(f.calls.filter(call=>call.url.includes('/jobs/')).length,reads);assert.equal(f.root.querySelector('[data-cvp-result]').hidden,true);assert.ok(f.root.querySelector('[data-cvp-error]').textContent.includes('No text in the finalized native output'));assert.equal(f.context.prompt,'Original scene prompt');
});

test('oversized response text is rejected without silently truncating or replacing the prompt',async t=>{
  const f=await fixture(t,{fetchOverride:(call,{json})=>call.url.includes('/jobs/')?json({status:'complete',suggestion:'x'.repeat(16001)}):undefined});await f.open();f.click('generate');await until(()=>!f.assistant.busy());assert.equal(f.root.querySelector('[data-cvp-result]').hidden,true);assert.ok(f.root.querySelector('[data-cvp-error]').textContent.includes('exceeds the scene prompt limit'));assert.equal(f.context.prompt,'Original scene prompt');
});

test('assistant drafts and results restore independently with a bounded 50-context cache',async t=>{
  const f=await fixture(t);await f.open();f.input('intent','Persistent motion');f.click('generate');await until(()=>!f.assistant.busy());assert.ok(f.store.has(storageKey));assert.ok(!f.store.has('awiw.composer.video.v1'));const restored=restoreVideoPromptAssistance(JSON.parse(f.store.get(storageKey)));assert.equal(restored.records[identity(f.context)].intent,'Persistent motion');
  for(let index=0;index<60;index++){f.context.sceneId='extra-'+index;f.assistant.sync();}const persisted=JSON.parse(f.store.get(storageKey));assert.equal(Object.keys(persisted.records).length,50);assert.ok(persisted.records[identity(f.context)]);assert.equal(restoreVideoPromptAssistance({records:{'bad key':{intent:'discard'}}}).records['bad key'],undefined);
});

test('Video integration recovers an existing native job, applies and undoes through project autosave, and cannot start another native request',async t=>{
  const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost'}),original={};for(const key of ['document','window','AbortController','DOMException','FileReader']){original[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  const draft={recipeId:'ltx23',mode:'image',prompt:'My current scene.',sourceId:'source-1',width:640,height:384,frames:49,fps:24,steps:20,cfg:3,seed:0,generateAudio:false,models:{primary:'ltx-video.safetensors',secondary:'',textEncoder:model,projection:'projection.safetensors',vae:'vae.safetensors',audioVae:'audio-vae.safetensors'},output:{folder:'',embedWorkflow:true,format:'mp4'}},recipe={id:'ltx23',name:'LTX',available:true,modes:['text','image'],audio:true,audioSupport:{available:true},models:{primary:['ltx-video.safetensors'],textEncoders:[model],projections:['projection.safetensors'],vaes:['vae.safetensors'],audioVaes:['audio-vae.safetensors']},defaults:draft};
  const contextKey=identity({environmentId:'env',projectId:'project',sceneId:'scene',mode:'image',sourceId:'source-1'}),snapshot={prompt:draft.prompt,intent:'Keep this previous motion request.',model,sourceName:'Existing image',usePrompt:false,durationSeconds:49/24,includeAudio:false};
  const nativeState={records:{[contextKey]:{...snapshot,snapshot,seed:0,maxLength:512}},run:{environmentId:'env',promptId:'prompt-assist-1',contextKey,status:'running',snapshot}};
  let project,releaseMotion;const calls=[],store=new Map([['awiw.composer.video.v1',JSON.stringify({environmentId:'env',draft})],[storageKey,JSON.stringify(nativeState)]]),json=value=>new Response(JSON.stringify(value));
  const fetcher=async(url,options={})=>{const body=options.body?JSON.parse(options.body):undefined;calls.push({url,body,method:options.method||'GET'});
    if(url.split('?')[0].endsWith('/video/ideas/status'))return json({runtime:{ready:true,models:[{id:'qwen3-8b',name:'Qwen3 8B',installed:true},{id:'gemma4-e4b',name:'Gemma 4 E4B',installed:true,vision:{installed:true}}]},textModelId:'qwen3-8b',imageModelId:'gemma4-e4b',textReady:true,imageReady:true,activeRun:null,runs:[]});
    if(url.includes('/prompt-assist/catalog'))return json({ready:true,models:[model],defaults:{model,seed:0,maxLength:512},limits:{maxLength:{min:64,max:2048},seed:{min:0,max:Number.MAX_SAFE_INTEGER}}});
    if(url.includes('/prompt-assist/generate'))assert.fail('Recovery must not start a new native motion request');
    if(url.includes('/prompt-assist/jobs/'))return await new Promise(resolve=>{releaseMotion=()=>resolve(json({promptId:'prompt-assist-1',status:'complete',settings:{sourceId:'source-1'},suggestion:'The subject slowly turns toward the camera.'}));});
    if(url.endsWith('/environments'))return json({items:[{id:'env',name:'ComfyUI'}]});if(url.endsWith('/catalog'))return json({recipes:[recipe],options:{}});
    if(url.endsWith('/projects')){if(!body)return json({items:project?[project]:[]});project={id:'project',name:'Project',revision:1,scenes:[{id:'scene',name:'Scene',settings:body.draft,random:true,candidates:[]}],timeline:[],clips:[],clipNames:[],hiddenJobIds:[],exports:[]};return json(project);}
    if(url.endsWith('/projects/project/save')){project={...project,...body,revision:project.revision+1,scenes:body.scenes.map(scene=>({...scene,candidates:[]}))};return json(project);}
    if(url.endsWith('/projects/project'))return json(project);if(url.endsWith('/jobs'))return json({items:[]});
    if(url.endsWith('/sources'))return json({id:'source-1',name:'Existing image',url:'/api/comfy/environments/env/video/sources/source-1/file',width:640,height:384});if(url.endsWith('/storage'))return json({models:[]});throw new Error('Unexpected integrated request '+url);};
  const client=createVideoComposer({fetcher,storage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)},pollMs:10}),root=dom.window.document.querySelector('#root');client.mount(root);t.after(()=>{client.unmount();dom.window.close();for(const key of Object.keys(original)){if(original[key])Object.defineProperty(globalThis,key,original[key]);else delete globalThis[key];}});
  await until(()=>!root.querySelector('[data-cv-action=refresh]').disabled&&root.querySelector('img[data-cv-source-key]')&&releaseMotion);const prompt=root.querySelector('[data-cv-field=prompt]'),source=root.querySelector('img[data-cv-source-key]').src;prompt.focus();prompt.setSelectionRange(1,4);
  const panel=root.querySelector('[data-cvai-panel]');panel.open=true;panel.dispatchEvent(new dom.window.Event('toggle'));await until(()=>!root.querySelector('[data-cvi-action=refresh]').disabled);
  assert.equal(root.querySelector('[data-cvai-mode]'),null);assert.ok(root.querySelector('[data-cvai-recovery-title]'));assert.equal(root.querySelector('button[type=submit]').disabled,true);assert.equal(root.querySelector('[data-cvi-action=generate]').disabled,true);
  releaseMotion();await until(()=>!root.querySelector('[data-cvp-result]').hidden&&!root.querySelector('[data-cvp-action=apply]').disabled);
  assert.equal(root.querySelector('[data-cv-field=prompt]'),prompt);assert.equal(document.activeElement,prompt);assert.equal(prompt.selectionStart,1);assert.equal(root.querySelector('img[data-cv-source-key]').src,source);assert.ok(!calls.some(call=>call.url.endsWith('/projects/project/generate')));assert.ok(!calls.some(call=>call.url.endsWith('/prepare')));assert.equal(project.timeline.length,0);
  root.querySelector('[data-cvp-action=apply]').click();assert.equal(prompt.value,'The subject slowly turns toward the camera.');assert.equal(root.querySelector('[data-cvp-changed]').hidden,true);assert.equal(JSON.parse(store.get('awiw.composer.video.v1')).draft.prompt,prompt.value);await until(()=>calls.some(call=>call.url.endsWith('/save')&&call.body.scenes[0].settings.prompt===prompt.value));
  root.querySelector('[data-cvp-action=undo]').click();assert.equal(prompt.value,'My current scene.');assert.equal(JSON.parse(store.get('awiw.composer.video.v1')).draft.sourceId,'source-1');assert.equal(project.timeline.length,0);
  const intent=root.querySelector('[data-cvp-field=intent]'),suggestion=root.querySelector('[data-cvp-suggestion]'),idea=root.querySelector('[data-cvi-idea]'),catalogReads=calls.filter(call=>call.url.endsWith('/prompt-assist/catalog')).length;
  assert.equal(intent.value,'Keep this previous motion request.');idea.value='Keep this planning draft through timing edits';idea.dispatchEvent(new dom.window.Event('input',{bubbles:true}));idea.focus();idea.setSelectionRange(2,9);
  root.querySelector('[data-cv-action=shape][data-value=portrait]').click();
  assert.equal(root.querySelector('[data-cvai-panel]'),panel);assert.equal(panel.open,true);assert.equal(root.querySelector('[data-cvai-mode]'),null);assert.equal(root.querySelector('[data-cvi-idea]'),idea);assert.equal(idea.value,'Keep this planning draft through timing edits');assert.equal(document.activeElement,idea);assert.equal(idea.selectionStart,2);assert.equal(idea.selectionEnd,9);
  assert.equal(root.querySelector('[data-cvp-field=intent]'),intent);assert.equal(root.querySelector('[data-cvp-suggestion]'),suggestion);assert.equal(suggestion.value,'The subject slowly turns toward the camera.');assert.equal(calls.filter(call=>call.url.endsWith('/prompt-assist/catalog')).length,catalogReads);assert.equal(root.querySelector('[data-cv-field=width]').value,'384');assert.equal(root.querySelector('[data-cv-field=height]').value,'640');
  const duration=root.querySelector('[data-cv-field=duration]');duration.value='1.04';duration.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.equal(root.querySelector('[data-cvp-confirm-label]').hidden,false);assert.equal(root.querySelector('[data-cvp-action=apply]').disabled,true);assert.equal(root.querySelector('[data-cvp-suggestion]'),suggestion);assert.equal(root.querySelector('[data-cvi-idea]'),idea);
  const audio=root.querySelector('[data-cv-field=generateAudio]');assert.equal(audio.disabled,false);assert.equal(audio.checked,false);audio.checked=true;audio.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  assert.ok(root.querySelector('[data-cvai-context]').textContent.includes('Audio on'));assert.equal(root.querySelector('[data-cvai-panel]'),panel);assert.equal(root.querySelector('[data-cvp-field=intent]'),intent);assert.equal(root.querySelector('[data-cvp-action=apply]').disabled,true);
  const nativeGenerate=root.querySelector('[data-cvp-action=generate]'),nativePosts=calls.filter(call=>call.method==='POST'&&call.url.includes('/prompt-assist/')).length;nativeGenerate.disabled=false;nativeGenerate.click();await pause(20);
  assert.equal(calls.filter(call=>call.method==='POST'&&call.url.includes('/prompt-assist/')).length,nativePosts);assert.ok(!calls.some(call=>call.url.endsWith('/prompt-assist/generate')));assert.equal(JSON.parse(store.get(storageKey)).records[contextKey].snapshot.includeAudio,false);
  const currentDuration=root.querySelector('[data-cv-field=duration]');currentDuration.value='2.04';currentDuration.dispatchEvent(new dom.window.Event('input',{bubbles:true}));assert.equal(root.querySelector('[data-cvp-action=apply]').disabled,true);
  const updatedAudio=root.querySelector('[data-cv-field=generateAudio]');updatedAudio.checked=false;updatedAudio.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  assert.ok(root.querySelector('[data-cvai-context]').textContent.includes('Silent video'));assert.equal(root.querySelector('[data-cvp-changed]').hidden,true);assert.equal(root.querySelector('[data-cvp-action=apply]').disabled,false);assert.equal(root.querySelector('[data-cvp-suggestion]'),suggestion);assert.equal(root.querySelector('[data-cvp-field=intent]'),intent);assert.equal(root.querySelector('[data-cv-field=prompt]').value,'My current scene.');
});
