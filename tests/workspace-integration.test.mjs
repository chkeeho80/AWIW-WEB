import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import { createApp } from '../server.mjs';
import { createDraft, draftOutput } from '../src/prompts-core.js';
import { createPrompts } from '../src/prompts.js';
import { createCivitaiUpdates } from '../src/civitai-updates.js';
import { JSDOM } from 'jsdom';

async function until(read, accepts,diagnostic=()=> '') {const end=Date.now()+10000;while(Date.now()<end){const value=await read();if(accepts(value))return value;await pause(20);}assert.fail('Workspace operation timed out. '+diagnostic());}
async function setup(t) {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-workspaces-http-')),dataDir=path.join(dir,'data'),models=path.join(dir,'models'),images=path.join(dir,'images');await fs.mkdir(models);await fs.mkdir(images);
  let app,url;async function start(){app=await createApp({dataDir});await listenForFetch(app.server);url='http://127.0.0.1:'+app.server.address().port;}
  await start();
  t.after(async()=>{await app.close();const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(dir));assert.ok(relative&&!path.isAbsolute(relative)&&!relative.startsWith('..')&&path.basename(dir).startsWith('awiw-workspaces-http-'));await fs.rm(dir,{recursive:true,force:true});});
  const request=async(route,{method='GET',body,mark=true,headers={}}={})=>{const response=await fetch(url+route,{method,headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(method!=='GET'&&mark?{'X-AWIW-Request':'1'}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()};};
  return {dir,models,images,get url(){return url;},request,async restart(){await app.close();await start();}};
}
async function modelFixture(ctx) {
  const header=Buffer.from(JSON.stringify({__metadata__:{'modelspec.architecture':'stable-diffusion-xl-v1-base'},weight:{dtype:'F16',shape:[1],data_offsets:[0,2]}})),length=Buffer.alloc(8);length.writeBigUInt64LE(BigInt(header.length));const bytes=Buffer.concat([length,header,Buffer.from([1,2])]);await fs.writeFile(path.join(ctx.models,'Original.safetensors'),bytes);
  const registered=await ctx.request('/api/model-sources',{method:'POST',body:{path:ctx.models}});assert.equal(registered.status,201);const sourceId=registered.data.id;assert.equal((await ctx.request(`/api/model-sources/${sourceId}/scan`,{method:'POST',body:{}})).status,202);
  await until(()=>ctx.request('/api/model-sources'),result=>result.data.items.find(s=>s.id===sourceId)?.status==='ready');
  return {bytes,sourceId,model:(await ctx.request('/api/models')).data.items[0]};
}

test('all workspace mutations enforce the same marked same-origin JSON boundary before dispatch',async t=>{
  const ctx=await setup(t);
  for(const [route,method,body] of [
    ['/api/prompts/state','PUT',{revision:0,state:{}}],
    ['/api/gallery/images/no-such-image/annotation','POST',{positive:'not applied'}],
    ['/api/model-actions/review','POST',{action:'rename',modelId:'missing',newName:'New'}],
    ['/api/model-actions/apply','POST',{reviewId:'missing',nonce:'missing'}],
    ['/api/civitai/studio/drafts','POST',{kind:'article',title:'Not created'}],
    ['/api/civitai/updates/refresh','POST',{source:'all'}],
    ['/api/comfy/environments','POST',{name:'Not created',url:'http://127.0.0.1:8188'}],
  ]) {
    assert.equal((await ctx.request(route,{method,body,mark:false})).status,403,route+' unmarked');
    assert.equal((await ctx.request(route,{method,body,headers:{Origin:'https://example.invalid'}})).status,403,route+' foreign origin');
  }
  const malformed=await fetch(ctx.url+'/api/prompts/state',{method:'PUT',headers:{'Content-Type':'text/plain','X-AWIW-Request':'1'},body:'{}'});assert.equal(malformed.status,415);await malformed.arrayBuffer();
  assert.equal((await ctx.request('/api/prompts/state')).data.revision,0);assert.equal((await ctx.request('/api/civitai/studio/drafts')).data.items.length,0);assert.equal((await ctx.request('/api/comfy/environments')).data.items.length,0);
});

test('Updates browser auto-refresh reaches the dedicated HTTP route with request marker and no provider credentials',async t=>{
  const originalFetch=globalThis.fetch,NativeAbortController=globalThis.AbortController,NativeAbortSignal=globalThis.AbortSignal,calls=[];let base='';
  globalThis.fetch=async(input,options={})=>{
    const url=new URL(input,base||'http://127.0.0.1');
    if(url.hostname==='civitai.com'){
      assert.equal(options.headers.Authorization,undefined);
      return new Response(JSON.stringify(url.pathname.includes('changelog')?{result:{data:{json:{items:[{id:17,title:'Verified native changelog',content:'<p>In-app article</p>',effectiveAt:'2026-09-01T00:00:00Z',updatedAt:'2026-09-01T00:00:00Z',type:'feature',tags:['generation'],disabled:false,sticky:false}]},meta:{}}}}:{items:[],metadata:{}}),{headers:{'Content-Type':'application/json'}});
    }
    calls.push({route:url.pathname,options});
    // JSDOM events require its own AbortSignal, while Node fetch requires Node's.
    // Forward cancellation across this test-only realm boundary without altering
    // the actual client request method, body, route, or security headers.
    if(options.signal&&!(options.signal instanceof NativeAbortSignal)){
      const controller=new NativeAbortController(),abort=()=>controller.abort(options.signal.reason);
      if(options.signal.aborted)abort();else options.signal.addEventListener('abort',abort,{once:true});
      try{return await originalFetch(url,{...options,signal:controller.signal});}finally{options.signal.removeEventListener('abort',abort);}
    }
    return originalFetch(url,options);
  };
  t.after(()=>{globalThis.fetch=originalFetch;});
  const ctx=await setup(t);base=ctx.url;
  const dom=new JSDOM('<!doctype html><body><main id="updates"></main></body>',{url:ctx.url}),descriptors=new Map(['document','window','AbortController','FormData'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  let client;
  try {
    for(const key of descriptors.keys())Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='window'?dom.window:dom.window[key]});
    const host=dom.window.document.getElementById('updates');client=createCivitaiUpdates();host.innerHTML=client.render();client.mount(host);
    const card=await until(()=>host.querySelector('.cu-item[data-value="changelog:17"]'),value=>Boolean(value),()=>host.textContent);assert.equal(card.querySelector('strong').textContent,'Verified native changelog');
    const refresh=calls.find(c=>c.route==='/api/civitai/updates/refresh');assert.ok(refresh);assert.equal(refresh.options.headers['X-AWIW-Request'],'1');
    card.click();await until(()=>host.querySelector('.cu-prose')?.textContent,value=>value==='In-app article');assert.equal(host.querySelector('.cu-reader').hidden,false);assert.equal(host.querySelector('.cu-item[data-value="changelog:17"]').getAttribute('aria-pressed'),'true');
    assert.ok(calls.some(call=>call.route==='/api/civitai/updates/changelog/17'),'The actual article click reaches the saved-body HTTP route.');
    client.unmount();await ctx.restart();assert.equal((await ctx.request('/api/civitai/updates')).data.items[0].id,17);
  } finally {client?.unmount();dom.window.close();for(const [key,descriptor] of descriptors)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
});

test('Prompt PUT accepts real-sized text, rejects stale revision, and persists through full app restart',async t=>{
  const ctx=await setup(t),before=await ctx.request('/api/prompts/state');assert.equal(before.status,200);
  before.data.state.draft=createDraft({title:'HTTP prompt',positive:'A scene. '.repeat(2200),negative:'blur',authoring_format:'natural'});
  const updated=await ctx.request('/api/prompts/state',{method:'PUT',body:before.data,headers:{Origin:ctx.url}});assert.equal(updated.status,200,JSON.stringify(updated.data));assert.equal(updated.data.revision,1);
  assert.equal((await ctx.request('/api/prompts/state',{method:'PUT',body:before.data})).status,409);
  await ctx.restart();const restored=await ctx.request('/api/prompts/state');assert.equal(draftOutput(restored.data.state.draft).positive,'A scene. '.repeat(2200));assert.equal(restored.data.state.draft.title,'HTTP prompt');
});

test('Gallery annotation routes save local overrides, retain original bytes and remain private',async t=>{
  const ctx=await setup(t),png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'),file=path.join(ctx.images,'sample.png');await fs.writeFile(file,png);
  const source=await ctx.request('/api/gallery/sources',{method:'POST',body:{path:ctx.images}});assert.equal(source.status,201,JSON.stringify(source.data));
  await until(()=>ctx.request('/api/gallery/sources'),result=>result.data.items.find(s=>s.id===source.data.id)?.status==='ready');const image=(await ctx.request('/api/gallery/images')).data.items[0];assert.ok(image.id);
  const route=`/api/gallery/images/${image.id}/annotation`,body={positive:'Edited locally',negative:'blur',notes:'A note'};
  assert.equal((await ctx.request(route,{method:'POST',body,mark:false})).status,403);
  const updated=await ctx.request(route,{method:'POST',body});assert.equal(updated.status,200,JSON.stringify(updated.data));assert.equal(updated.data.metadata.positive,'Edited locally');assert.equal(updated.data.annotation.notes,'A note');assert.deepEqual(await fs.readFile(file),png);
  await ctx.restart();assert.equal((await ctx.request(`/api/gallery/images/${image.id}`)).data.annotation.positive,'Edited locally');
  assert.equal((await fetch(ctx.url+'/backend/gallery.mjs')).status,404);
});

test('HTTP file-action review, nonce-protected apply and restoration use real library hooks',async t=>{
  const ctx=await setup(t),{model,bytes}=await modelFixture(ctx),request={action:'rename',modelId:model.id,newName:'Renamed'};
  assert.equal((await ctx.request('/api/model-actions/review',{method:'POST',body:request,mark:false})).status,403);
  const reviewed=await ctx.request('/api/model-actions/review',{method:'POST',body:request});assert.equal(reviewed.status,200,JSON.stringify(reviewed.data));const review=reviewed.data.review;assert.equal(review.files[0].to,path.join(ctx.models,'Renamed.safetensors'));assert.deepEqual(await fs.readFile(path.join(ctx.models,'Original.safetensors')),bytes);
  const command={reviewId:review.id,nonce:review.nonce};assert.equal((await ctx.request('/api/model-actions/apply',{method:'POST',body:command,mark:false})).status,403);assert.equal((await ctx.request('/api/model-actions/apply',{method:'POST',body:{...command,nonce:'wrong'}})).status,403);
  const applied=await ctx.request('/api/model-actions/apply',{method:'POST',body:command});assert.equal(applied.status,200,JSON.stringify(applied.data));assert.equal(applied.data.operation.status,'committed');assert.equal((await ctx.request('/api/models/'+model.id)).data.file,'Renamed.safetensors');assert.deepEqual(await fs.readFile(path.join(ctx.models,'Renamed.safetensors')),bytes);
  const restore=await ctx.request('/api/model-actions/restore/review',{method:'POST',body:{operationId:review.id}});assert.equal(restore.status,200);assert.equal((await ctx.request('/api/model-actions/apply',{method:'POST',body:{reviewId:restore.data.review.id,nonce:restore.data.review.nonce}})).status,200);assert.deepEqual(await fs.readFile(path.join(ctx.models,'Original.safetensors')),bytes);
});

test('Studio authoring and Comfy environment updates persist locally without contacting a provider',async t=>{
  const ctx=await setup(t),content='# Local draft\n\n'+'Description. '.repeat(1000);
  const created=await ctx.request('/api/civitai/studio/drafts',{method:'POST',body:{kind:'article',title:'Local article',content}});assert.equal(created.status,201,JSON.stringify(created.data));assert.ok(created.data.id);assert.equal(created.data.remote,null);
  const edit=await ctx.request('/api/civitai/studio/drafts/'+created.data.id,{method:'POST',body:{revision:created.data.revision,title:'Edited locally'}});assert.equal(edit.status,200,JSON.stringify(edit.data));
  const environment=await ctx.request('/api/comfy/environments',{method:'POST',body:{name:'Local engine',url:'http://127.0.0.1:8188',token:'fixture-secret'}});assert.equal(environment.status,201,JSON.stringify(environment.data));assert.equal(environment.data.token,undefined);
  const envUpdate=await ctx.request('/api/comfy/environments',{method:'POST',body:{id:environment.data.id,name:'Renamed engine',url:'http://127.0.0.1:8288'}});assert.equal(envUpdate.status,200,JSON.stringify(envUpdate.data));assert.equal(envUpdate.data.id,environment.data.id);assert.equal(envUpdate.data.token,undefined);
  await ctx.restart();const draft=await ctx.request('/api/civitai/studio/drafts/'+created.data.id);assert.equal(draft.data.title,'Edited locally');assert.equal(draft.data.content,content);assert.equal(draft.data.remote,null);const environments=(await ctx.request('/api/comfy/environments')).data.items;assert.equal(environments.length,1);assert.equal(environments[0].name,'Renamed engine');assert.equal(environments[0].url,'http://127.0.0.1:8288/');
});

test('the actual Prompt client autosave wrapper sends the required marker to the real server',async t=>{
  const ctx=await setup(t),originalFetch=globalThis.fetch,descriptors=new Map(['document','window','localStorage','fetch'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)])),storage=new Map(),handlers=new Map(),requests=[];
  const root={isConnected:true,innerHTML:'',contains:value=>Boolean(value),querySelector:()=>null,querySelectorAll:()=>[],addEventListener(name,handler,options){
    let eventHandlers=handlers.get(name)?.listeners;
    if(!eventHandlers){eventHandlers=new Set();const dispatch=event=>Promise.all([...eventHandlers].map(fn=>fn(event)));dispatch.listeners=eventHandlers;handlers.set(name,dispatch);}
    eventHandlers.add(handler);options?.signal?.addEventListener('abort',()=>eventHandlers.delete(handler),{once:true});
  }};
  let client;
  try {
    Object.defineProperty(globalThis,'document',{configurable:true,value:{activeElement:null}});Object.defineProperty(globalThis,'window',{configurable:true,value:{addEventListener(){}}});Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)}});
    Object.defineProperty(globalThis,'fetch',{configurable:true,value:async(url,options)=>{const response=await originalFetch(typeof url==='string'&&url.startsWith('/')?ctx.url+url:url,options);if(options?.method==='PUT')requests.push({headers:options.headers,status:response.status});return response;}});
    const notices=[];client=createPrompts({icon:()=>'',escapeHtml:value=>String(value),toast:value=>notices.push(value),navigate(){}});root.innerHTML=client.render();client.mount(root,'prompt');
    await until(()=>root.innerHTML,html=>html.includes('data-composer-start="prompt"'));
    assert.equal(root.innerHTML.includes('data-p-source="positive"'),false);
    assert.equal(requests.length,0,'Opening an empty Composer must not create or save an implicit work.');
    // Start a work through the production delegated click handler before typing.
    const newWorkControl={dataset:{pAction:'new',pValue:''}};
    await handlers.get('click')({target:{closest:selector=>selector==='[data-p-action]'?newWorkControl:null}});
    await until(()=>root.innerHTML,html=>html.includes('data-p-source="positive"'));
    handlers.get('input')({target:{dataset:{pSource:'positive'},value:'Written through the real client'}});
    await until(()=>ctx.request('/api/prompts/state'),result=>draftOutput(result.data.state.draft).positive==='Written through the real client');
    await until(()=>requests,values=>values.length>0);assert.equal(requests.at(-1).headers['X-AWIW-Request'],'1');assert.equal(requests.at(-1).status,200);assert.equal(notices.length,0);
  } finally {client?.unmount();for(const [key,descriptor] of descriptors)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
});
