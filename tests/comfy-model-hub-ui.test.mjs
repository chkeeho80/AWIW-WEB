import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createComfyModelHub} from '../src/comfy-model-hub.js';
import {setLocale} from '../src/i18n.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const flush=async()=>{for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));};
const sha='a'.repeat(64),revision='b'.repeat(40);
const variant=(id,patch={})=>({id,label:id.toUpperCase(),filename:id+'.safetensors',repo:'Comfy-Org/Example',sourceUrl:'https://huggingface.co/Comfy-Org/Example/blob/main/'+id+'.safetensors',sizeBytes:1024**3,status:'missing',remoteStatus:'ready',installedPaths:[],destinationId:'local',destinations:[{id:'local',path:'C:\\ComfyUI\\models\\diffusion_models'},{id:'external',path:'D:\\Models\\diffusion_models'}],...patch});
const bundle=(id='krea2',patch={})=>({id,name:'Krea 2',family:'Krea',role:'generation',summary:'Official model bundle',sources:[{label:'Comfy-Org',url:'https://huggingface.co/Comfy-Org/Example'}],dependencies:[],components:[{id:'model',label:'Diffusion model',role:'diffusion_models',required:true,defaultVariantId:'bf16',variants:[variant('bf16'),variant('fp8',{presetCompatible:false})]},{id:'vae',label:'VAE',role:'vae',required:true,defaultVariantId:'vae',variants:[variant('vae',{status:'present',installedPaths:['D:\\Models\\vae.safetensors']})]}],...patch});
const catalog=(patch={})=>({environment:{id:'one',name:'Stopped ComfyUI'},bundles:[bundle(),bundle('qwen-image-2.1',{name:'Qwen Image 2.1',family:'Qwen'})],jobs:[],...patch});
const job=(patch={})=>({id:'job_one',environmentId:'one',bundleId:'krea2',title:'Krea 2',status:'running',bytes:25,totalBytes:100,currentFile:'bf16.safetensors',files:[],retryable:false,...patch});
function reviewed(body,patch={}){return {reviewId:'review-one',expiresAt:new Date(Date.now()+60000).toISOString(),environmentId:body.environmentId,bundleId:body.bundleId,files:body.files.map(file=>({...file,filename:file.variantId+'.safetensors',destination:'D:\\Models\\'+file.variantId+'.safetensors',sizeBytes:1024**3,sha256:sha,revision,repo:'Comfy-Org/Example',sourceUrl:'https://huggingface.co/Comfy-Org/Example',status:file.componentId==='vae'?'existing':'download'})),downloadSize:1024**3,...patch};}
function fixture(t,{data=catalog(),handler,locale='en',chooseFolder}={}){
  const dom=new JSDOM('<main></main>',{url:'http://localhost:4173/#comfy/model-hub',pretendToBeVisual:true}),keys=['window','document','AbortController','CustomEvent','localStorage','setInterval','clearInterval'];
  const saved=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of ['window','document','AbortController','CustomEvent','localStorage'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true,writable:true});
  const timers=new Set();globalThis.setInterval=callback=>{timers.add(callback);return callback;};globalThis.clearInterval=callback=>timers.delete(callback);
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
  const host=dom.window.document.querySelector('main'),calls=[],toasts=[];
  const api=async(path,body)=>{calls.push({path,body});const result=await handler?.(path,body);if(result!==undefined)return result;if(path.startsWith('/model-hub?'))return structuredClone(data);if(path==='/model-hub/review')return reviewed(body);if(path==='/model-hub/downloads')return {job:job()};if(path==='/model-hub/jobs')return {jobs:data.jobs};assert.fail('Unexpected API: '+path);};
  const controller=createComfyModelHub({api,esc,toast:message=>toasts.push(message),chooseFolder});setLocale(locale);controller.mount(host,{environmentId:'one'});
  t.after(()=>{controller.unmount();dom.window.close();setLocale('en');for(const[key,value]of Object.entries(saved)){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}});
  return{host,controller,calls,toasts,timers,dom,click(action){const button=host.querySelector(`[data-model-hub="${action}"]`);assert.ok(button,action);button.click();},change(selector,value){const input=host.querySelector(selector);assert.ok(input,selector);if(input.type==='checkbox')input.checked=value;else input.value=value;input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));},async poll(){for(const timer of timers)timer();await flush();}};
}

test('catalog is local-only; filename discovery is not advertised as SHA verification and stopped ComfyUI needs no runtime call',async t=>{
  const f=fixture(t);await flush();assert.equal(f.calls.length,1);assert.equal(f.calls[0].path,'/model-hub?environmentId=one');
  assert.match(f.host.textContent,/File found · identity check pending/);assert.match(f.host.textContent,/filename · use “Check existing files” to compare SHA256/);assert.doesNotMatch(f.host.textContent,/SHA256 verified/);
  assert.match(f.host.textContent,/D:\\Models\\vae.safetensors/);assert.equal(f.host.querySelector('[data-model-hub="review"]').disabled,false);
  assert.equal(f.calls.some(call=>call.path.includes('runtime')||call.path.includes('review')),false);
});
test('variant and destination selection reviews exact IDs; only final confirmation starts one job',async t=>{
  let finish;const f=fixture(t,{handler:(path)=>path==='/model-hub/downloads'?new Promise(resolve=>{finish=resolve;}):undefined});await flush();
  f.change('[data-hub-variant="model"]','fp8');assert.match(f.host.textContent,/Choose this variant manually/);f.change('[data-hub-destination="model"]','external');f.click('review');await flush();
  const call=f.calls.find(call=>call.path==='/model-hub/review');assert.deepEqual(call.body,{environmentId:'one',bundleId:'krea2',files:[{componentId:'model',variantId:'fp8',destinationId:'external'},{componentId:'vae',variantId:'vae',destinationId:'local'}]});
  assert.ok(f.host.querySelector('dialog[open]'));assert.match(f.host.querySelector('dialog').textContent,/D:\\Models\\fp8.safetensors/);assert.match(f.host.querySelector('dialog').textContent,new RegExp(sha));assert.equal(f.calls.some(c=>c.path==='/model-hub/downloads'),false);
  f.click('start');f.click('start');assert.equal(f.calls.filter(c=>c.path==='/model-hub/downloads').length,1);assert.deepEqual(f.calls.at(-1).body,{reviewId:'review-one'});finish({job:job()});await flush();assert.equal(f.host.querySelector('dialog'),null);assert.equal(f.host.querySelector('progress').value,25);assert.equal(f.toasts.length,1);
});
test('cancel closes a reviewed download without writing files and returns focus',async t=>{
  const f=fixture(t);await flush();f.click('review');await flush();f.click('close-review');assert.equal(f.host.querySelector('dialog'),null);assert.equal(f.calls.filter(c=>c.body).length,1);assert.equal(document.activeElement.dataset.modelHub,'review');
});
test('all existing verified files show a clear completed check and never offer a download',async t=>{
  const f=fixture(t,{handler:(path,body)=>path==='/model-hub/review'?reviewed(body,{downloadSize:0,files:reviewed(body).files.map(file=>({...file,status:'existing'}))}):undefined});await flush();f.click('review');await flush();assert.match(f.host.querySelector('dialog').textContent,/Nothing needs downloading/);assert.equal(f.host.querySelector('[data-model-hub="start"]').disabled,true);f.click('start');assert.equal(f.calls.some(c=>c.path==='/model-hub/downloads'),false);
});
test('refresh and job polling do not replace or detach an open review',async t=>{
  const f=fixture(t);await flush();f.click('review');await flush();const dialog=f.host.querySelector('dialog');await f.controller.refresh();await f.poll();assert.equal(f.host.querySelector('dialog'),dialog);assert.ok(dialog.isConnected);assert.equal(f.calls.length,2);
});
for(const [label,patch]of [['environment',{environmentId:'two'}],['bundle',{bundleId:'other'}],['expired',{expiresAt:'2000-01-01T00:00:00Z'}],['unverified',{files:[{componentId:'model',variantId:'bf16',destination:'D:\\bad',status:'download',sha256:'bad',revision,sizeBytes:3}]}]])test(`invalid ${label} review is rejected without a download`,async t=>{
  const f=fixture(t,{handler:(path,body)=>path==='/model-hub/review'?reviewed(body,patch):undefined});await flush();f.click('review');await flush();assert.equal(f.host.querySelector('dialog'),null);assert.match(f.host.querySelector('[role="alert"]').textContent,/could not be verified/);assert.equal(f.calls.some(c=>c.path==='/model-hub/downloads'),false);
});
test('gated source review shows its source link, never a fabricated download or success',async t=>{
  const f=fixture(t,{handler:(path)=>{if(path==='/model-hub/review')throw Object.assign(new Error('License agreement required'),{code:'hf-gated',sourceUrl:'https://huggingface.co/author/model'});}});await flush();f.click('review');await flush();assert.match(f.host.querySelector('[role="alert"]').textContent,/License agreement required/);assert.equal(f.host.querySelector('[role="alert"] a').href,'https://huggingface.co/author/model');assert.equal(f.host.querySelector('dialog'),null);assert.equal(f.toasts.length,0);
});
test('untrusted source markup is escaped and javascript links are omitted',async t=>{
  const data=catalog();data.bundles[0].name='<img src=x onerror=alert(1)>';data.bundles[0].sources=[{label:'Bad',url:'javascript:alert(1)'}];data.bundles[0].components[0].variants[0].sourceUrl='javascript:alert(1)';const f=fixture(t,{data});await flush();assert.equal(f.host.querySelector('img'),null);assert.match(f.host.textContent,/<img src=x/);assert.equal(f.host.querySelector('a[href^="javascript:"]'),null);
});
test('destination absence blocks review; partial/unknown inventory cannot claim all files are installed',async t=>{
  const data=catalog();data.bundles[0].components[0].variants[0]={...variant('bf16'),status:'unknown',destinations:[]};const f=fixture(t,{data});await flush();assert.equal(f.host.querySelector('[data-model-hub="review"]').disabled,true);assert.match(f.host.textContent,/No compatible model folder/);assert.equal(f.host.querySelector('.mh-detail-heading .mh-badge').dataset.status,'unknown');
});
test('environment switch discards a late review and resets the previous environment selections',async t=>{
  let finish;const f=fixture(t,{handler:(path,body)=>path==='/model-hub/review'?new Promise(resolve=>{finish=()=>resolve(reviewed(body));}):undefined});await flush();f.change('[data-hub-variant="model"]','fp8');f.click('review');await flush();f.controller.mount(f.host,{environmentId:'two'});finish();await flush();assert.equal(f.host.querySelector('dialog'),null);assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'bf16');assert.equal(f.calls.some(c=>c.path==='/model-hub/downloads'),false);assert.equal(f.timers.size,1);
});
test('specific bundle is selected on arrival; search preserves typing focus and can be cleared',async t=>{
  const f=fixture(t);f.controller.selectBundle('qwen-image-2.1');await flush();assert.equal(f.host.querySelector('.mh-detail-heading h2').textContent,'Qwen Image 2.1');let search=f.host.querySelector('[data-hub-search]');search.focus();search.value='Krea';search.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));assert.equal(f.host.querySelectorAll('.mh-bundles>button').length,1);assert.equal(document.activeElement.dataset.hubSearch,'');f.controller.selectBundle('krea2');assert.equal(f.host.querySelectorAll('.mh-bundles>button').length,2);
});
test('only jobs in the selected installation needing action are inline; cancel and retry use the real job IDs',async t=>{
  const data=catalog({jobs:[job(),job({id:'job_failed',status:'failed',retryable:true,error:'Connection lost'}),job({id:'job_complete',status:'complete'}),job({id:'job_other',environmentId:'two'})]});const f=fixture(t,{data,handler:(path)=>path.endsWith('/cancel')?{job:job({status:'canceling'})}:path.endsWith('/retry')?{job:job({id:'job_retry',status:'queued'})}:undefined});await flush();assert.equal(f.host.querySelectorAll('.mh-jobs article').length,2);f.click('cancel-job');await flush();assert.ok(f.calls.some(call=>call.path==='/model-hub/jobs/job_one/cancel'));assert.equal(f.host.querySelector('[data-model-hub="cancel-job"]').disabled,true);assert.match(f.host.textContent,/Canceling/);f.click('retry-job');await flush();assert.ok(f.calls.some(call=>call.path==='/model-hub/jobs/job_failed/retry'));assert.match(f.host.querySelector('.mh-jobs a').href,/#tasks/);
});
test('finishing a job refreshes local inventory; completed history remains in Activity',async t=>{
  const data=catalog({jobs:[job()]});const f=fixture(t,{data,handler:path=>path==='/model-hub/jobs'?{jobs:[job({status:'complete'})]}:undefined});await flush();await f.poll();assert.equal(f.calls.filter(call=>call.path.startsWith('/model-hub?')).length,2);assert.ok(f.host.querySelector('a[href^="#activity/"]'));
});
test('Korean review explains selected files and requires explicit download confirmation',async t=>{
  const f=fixture(t,{locale:'ko'});await flush();assert.match(f.host.textContent,/선택한 파일 검토/);f.click('review');await flush();assert.match(f.host.querySelector('dialog').textContent,/누락 파일만 다운로드/);assert.equal(f.calls.some(c=>c.path==='/model-hub/downloads'),false);
});

test('searched locations disclose current Launcher and extra model paths without changing them',async t=>{
  const data=catalog({inventory:{configSource:'running',presetName:'MyComfyUI',folders:[{role:'vae',label:'ComfyUI · vae',path:'C:\\ComfyUI\\models\\vae'},{role:'vae',label:'Extra · models.yaml',path:'D:\\models\\vae'}],manualFolders:[{path:'E:\\archive'}],extraConfigFiles:['C:\\ComfyUI\\models.yaml'],warnings:['An inaccessible folder was skipped.']}});
  const f=fixture(t,{data});await flush();const locations=f.host.querySelector('[data-hub-locations]');assert.ok(locations);assert.match(locations.textContent,/Current launch settings · MyComfyUI/);assert.match(locations.textContent,/D:\\models\\vae/);assert.match(locations.textContent,/E:\\archive/);assert.match(locations.textContent,/does not change ComfyUI/);assert.match(locations.textContent,/inaccessible folder/);assert.equal(f.calls.some(call=>call.body),false);
});

test('conflicting VAE remains visibly located with exact size comparison and never says missing',async t=>{
  const data=catalog();data.bundles[0].components[1].variants[0]=variant('vae',{status:'conflict',sizeBytes:336211292,sha256:sha,installedPaths:['D:\\models\\vae\\flux2-vae.safetensors'],matches:[{path:'D:\\models\\vae\\flux2-vae.safetensors',match:'mismatch',configured:true,sizeBytes:336213556,sha256:'c'.repeat(64)}]});
  const f=fixture(t,{data});await flush();const vae=f.host.querySelector('[data-hub-include="vae"]').closest('article');assert.match(vae.textContent,/D:\\models\\vae\\flux2-vae.safetensors/);assert.match(vae.textContent,/Different file found/);assert.match(vae.textContent,/336,213,556 bytes/);assert.match(vae.textContent,/336,211,292 bytes/);assert.match(vae.textContent,new RegExp(sha));assert.doesNotMatch(vae.textContent,/Missing/);
});

test('checking only selected variants preserves choices and displays renamed exact matches',async t=>{
  const data=catalog();let checked;
  const f=fixture(t,{data,handler:(path,body)=>{if(path!=='/model-hub/inventory/check')return;checked=body;const result=structuredClone(data.bundles[0]);result.components[0].variants[1]={...result.components[0].variants[1],status:'verified',matches:[{path:'D:\\models\\diffusion_models\\renamed_model.safetensors',match:'sha256',configured:true,sizeBytes:1024**3,sha256:sha}]};return{bundle:result,inventory:{folders:[]}};}});await flush();
  f.change('[data-hub-variant="model"]','fp8');f.change('[data-hub-destination="model"]','external');f.change('[data-hub-include="vae"]',false);f.click('check-existing');await flush();
  assert.deepEqual(checked,{environmentId:'one',bundleId:'krea2',files:[{componentId:'model',variantId:'fp8'}]});assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'fp8');assert.equal(f.host.querySelector('[data-hub-include="vae"]').checked,false);assert.match(f.host.textContent,/Same SHA256 · available to ComfyUI/);assert.match(f.host.textContent,/renamed_model.safetensors/);assert.match(f.host.textContent,/Different filename · select this local filename/);assert.match(f.host.textContent,/File check complete/);assert.equal(f.calls.some(call=>call.path==='/model-hub/review'||call.path==='/model-hub/downloads'),false);
});

test('Browse supplies native-picker path for discovery only; exact files outside Comfy paths block downloads',async t=>{
  let options,checked;
  const f=fixture(t,{chooseFolder:async value=>{options=value;return 'E:\\owned-models';},handler:(path,body)=>{if(path!=='/model-hub/inventory/check')return;checked=body;const result=bundle();result.components[0].variants[0]={...result.components[0].variants[0],status:'outside-paths',matches:[{path:'E:\\owned-models\\bf16.safetensors',match:'sha256',configured:false,sizeBytes:1024**3,sha256:sha,source:'manual'}]};return{bundle:result,inventory:{folders:[],manualFolders:[{path:'E:\\owned-models'}]}};}});await flush();f.click('browse-existing');await flush();
  assert.ok(options.signal);assert.equal(options.title,'Choose a folder containing your models');assert.equal(checked.folderPath,'E:\\owned-models');assert.match(f.host.textContent,/Same SHA256 · outside ComfyUI paths/);assert.match(f.host.textContent,/You already have the exact file/);assert.equal(f.host.querySelector('[data-model-hub="review"]').disabled,true);assert.ok(f.host.querySelector('.mh-outside-help a[href="#comfy/launcher"]'));f.click('review');assert.equal(f.calls.some(call=>call.path==='/model-hub/review'),false);assert.equal(f.host.querySelector('.mh-detail-heading .mh-badge').dataset.status,'outside-paths');
});

test('canceling folder selection does not scan or modify anything and re-enables controls',async t=>{
  const f=fixture(t,{chooseFolder:async()=>null});await flush();f.click('browse-existing');await flush();assert.equal(f.calls.length,1);assert.equal(f.host.querySelector('[data-model-hub="browse-existing"]').disabled,false);assert.equal(f.host.querySelector('.mh-discovery-note'),null);
});

test('late folder and hash checks cannot update another environment',async t=>{
  let resolveFolder;const f=fixture(t,{chooseFolder:()=>new Promise(resolve=>{resolveFolder=resolve;})});await flush();f.click('browse-existing');await flush();f.controller.mount(f.host,{environmentId:'two'});resolveFolder('E:\\late');await flush();assert.equal(f.calls.some(call=>call.path==='/model-hub/inventory/check'),false);assert.equal(f.host.querySelector('.mh-discovery-note'),null);
});

test('untrusted local paths are escaped and a wrong-bundle check cannot replace selection',async t=>{
  const data=catalog({inventory:{folders:[{role:'vae',path:'D:\\<img src=x onerror=alert(1)>'}]}});const f=fixture(t,{data,handler:path=>path==='/model-hub/inventory/check'?{bundle:bundle('other')}:undefined});await flush();assert.equal(f.host.querySelector('img'),null);f.click('check-existing');await flush();assert.match(f.host.querySelector('[role="alert"]').textContent,/could not be verified/);assert.equal(f.host.querySelector('.mh-detail-heading h2').textContent,'Krea 2');
});

test('unhashed renamed candidates are offered a check without claiming they are missing or installed',async t=>{
  const data=catalog();data.bundles[0].components[0].variants[0]=variant('bf16',{status:'missing',candidateCount:2});const f=fixture(t,{data});await flush();const item=f.host.querySelector('[data-hub-include="model"]').closest('article');assert.match(item.textContent,/Possible files · check needed/);assert.match(item.textContent,/2 files have a matching size but a different name/);assert.doesNotMatch(item.textContent,/SHA256 verified|Missing/);assert.equal(f.calls.length,1);
});

test('review discovering an outside-path exact file offers Launcher and does not offer download',async t=>{
  const f=fixture(t,{handler:path=>{if(path==='/model-hub/review')throw Object.assign(new Error('An identical model already exists outside the configured ComfyUI model paths.'),{code:'existing-outside-model-paths'});}});await flush();f.click('review');await flush();assert.ok(f.host.querySelector('[role="alert"] a[href="#comfy/launcher"]'));assert.equal(f.host.querySelector('dialog'),null);assert.equal(f.calls.some(call=>call.path==='/model-hub/downloads'),false);
});
