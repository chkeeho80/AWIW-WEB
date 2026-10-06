import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createComfyModelHub} from '../src/comfy-model-hub.js';
import {setLocale} from '../src/i18n.js';
import {describeHubBundle} from '../backend/comfy-model-hub-status.mjs';
import {modelHubDefaultVariant} from '../src/comfy-model-hub-status.js';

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
  const response=value=>({...value,...(Array.isArray(value?.bundles)?{bundles:value.bundles.map(describeHubBundle)}:{}),...(value?.bundle?{bundle:describeHubBundle(value.bundle)}:{})});
  const api=async(path,body)=>{calls.push({path,body});const result=await handler?.(path,body);if(result!==undefined)return response(result);if(path.startsWith('/model-hub?'))return response(structuredClone(data));if(path==='/model-hub/review')return reviewed(body);if(path==='/model-hub/downloads')return {job:job()};if(path==='/model-hub/jobs')return {jobs:data.jobs};assert.fail('Unexpected API: '+path);};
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
  const data=catalog();data.bundles[0].components[0].variants[0]={...variant('bf16'),status:'unknown',destinations:[]};const f=fixture(t,{data});await flush();assert.equal(f.host.querySelector('[data-model-hub="review"]').disabled,true);assert.match(f.host.textContent,/No compatible model folder/);assert.equal(f.host.querySelector('.mh-detail-heading .mh-badge').dataset.status,'partial');assert.match(f.host.querySelector('.mh-detail-heading .mh-badge').textContent,/need checking/);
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
  const data=catalog();data.bundles[0].components[0].variants[0]=variant('bf16',{status:'candidates',candidateCount:2});const f=fixture(t,{data});await flush();const item=f.host.querySelector('[data-hub-include="model"]').closest('article');assert.match(item.textContent,/Possible files · check needed/);assert.match(item.textContent,/Found 2 possible local files/);assert.doesNotMatch(item.textContent,/SHA256 verified|Missing/);assert.equal(f.calls.length,1);
});

test('review discovering an outside-path exact file offers Launcher and does not offer download',async t=>{
  const f=fixture(t,{handler:path=>{if(path==='/model-hub/review')throw Object.assign(new Error('An identical model already exists outside the configured ComfyUI model paths.'),{code:'existing-outside-model-paths'});}});await flush();f.click('review');await flush();assert.ok(f.host.querySelector('[role="alert"] a[href="#comfy/launcher"]'));assert.equal(f.host.querySelector('dialog'),null);assert.equal(f.calls.some(call=>call.path==='/model-hub/downloads'),false);
});

test('verified compatible alternatives are selected automatically and count as available without the default files',async t=>{
  const data=catalog();
  data.bundles[0].components[0].variants[1]=variant('fp8',{status:'verified',presetCompatible:true,installedPaths:['D:\\Models\\fp8.safetensors']});
  data.bundles[0].components[1].variants[0].status='verified';
  const f=fixture(t,{data});await flush();
  assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'fp8');
  assert.equal(f.host.querySelector('.mh-detail-heading .mh-badge').dataset.status,'verified');
  assert.match(f.host.querySelector('.mh-detail-heading .mh-badge').textContent,/Published files verified/);
  assert.match(f.host.querySelector('.mh-selection-note').textContent,/existing verified variant/);
  assert.match(f.host.querySelector('[data-hub-variant="model"]').textContent,/BF16 · Selected file not found/);
  f.click('review');await flush();
  assert.equal(f.calls.find(call=>call.path==='/model-hub/review').body.files[0].variantId,'fp8');
});

test('refresh keeps a deliberate missing variant choice while bundle availability still acknowledges an existing alternative',async t=>{
  const data=catalog();data.bundles[0].components[0].variants[1]=variant('fp8',{status:'verified',presetCompatible:true});data.bundles[0].components[1].variants[0].status='verified';
  const f=fixture(t,{data});await flush();f.change('[data-hub-variant="model"]','bf16');await f.controller.refresh();
  assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'bf16');
  const card=f.host.querySelector('[data-hub-include="model"]').closest('article');
  assert.equal(card.querySelector('.mh-badge').dataset.status,'missing');
  assert.equal(f.host.querySelector('.mh-detail-heading .mh-badge').dataset.status,'verified');
  const use=card.querySelector('[data-hub-existing-variant]');assert.equal(use.dataset.value,'fp8');use.click();
  assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'fp8');
});

test('refresh preserves an automatic existing choice while it remains verified even when the default becomes available',async t=>{
  const data=catalog();data.bundles[0].components[0].variants[1]=variant('fp8',{status:'verified',presetCompatible:true});
  const f=fixture(t,{data});await flush();assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'fp8');
  data.bundles[0].components[0].variants[0].status='verified';await f.controller.refresh();
  assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'fp8');
});

test('a missing automatic default adopts a newly verified compatible alternative after an inventory refresh',async t=>{
  const data=catalog(),f=fixture(t,{data});await flush();assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'bf16');
  data.bundles[0].components[0].variants[1]=variant('fp8',{status:'verified',presetCompatible:true});await f.controller.refresh();
  assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'fp8');
});

test('a deliberately selected verified variant stays selected if the file disappears and another variant is verified',async t=>{
  const data=catalog();data.bundles[0].components[0].variants[0].status='verified';
  const f=fixture(t,{data});await flush();f.change('[data-hub-variant="model"]','bf16');
  data.bundles[0].components[0].variants[0].status='missing';data.bundles[0].components[0].variants[1]=variant('fp8',{status:'verified',presetCompatible:true});await f.controller.refresh();
  assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'bf16');
  assert.equal(f.host.querySelector('[data-hub-include="model"]').closest('article').querySelector('.mh-badge').dataset.status,'missing');
});

test('an automatic choice awaiting re-verification is kept until another verified alternative exists',async t=>{
  const data=catalog();data.bundles[0].components[0].variants[1]=variant('fp8',{status:'verified',presetCompatible:true});
  const f=fixture(t,{data});await flush();data.bundles[0].components[0].variants[1].status='present';await f.controller.refresh();
  assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'fp8');
  data.bundles[0].components[0].variants[0].status='verified';await f.controller.refresh();
  assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'bf16');
});

test('verified unsupported-preset alternative is visible and can be selected explicitly without being substituted automatically',async t=>{
  const data=catalog();data.bundles[0].components[0].variants[1]=variant('fp8',{status:'verified',presetCompatible:false});data.bundles[0].components[1].variants[0].status='verified';
  const f=fixture(t,{data});await flush();
  assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'bf16');
  assert.equal(f.host.querySelector('.mh-detail-heading .mh-badge').dataset.status,'verified');
  f.host.querySelector('[data-hub-existing-variant="model"]').click();
  assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'fp8');
  assert.match(f.host.querySelector('.mh-variant-note').textContent,/not enabled in the automatic preset/);
  assert.doesNotMatch(f.host.querySelector('.mh-variant-note').textContent,/expects the default|uses the recommended default/);
});

test('filename-only alternatives and stale preferred IDs cannot be substituted for a missing published file',async t=>{
  const data=catalog();data.bundles[0].components[0].preferredVariantId='fp8';data.bundles[0].components[0].variants[1]=variant('fp8',{status:'present',presetCompatible:true});
  assert.equal(modelHubDefaultVariant(data.bundles[0].components[0]).id,'bf16');
  const f=fixture(t,{data});await flush();assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'bf16');
  assert.equal(f.host.querySelector('[data-hub-existing-variant="model"]'),null);
  assert.equal(f.host.querySelector('.mh-detail-heading .mh-badge').dataset.status,'present');
  assert.match(f.host.querySelector('.mh-detail-heading .mh-badge').textContent,/check needed/);
});

test('an unverified renamed candidate remains check-needed at both component and bundle levels',async t=>{
  const data=catalog();data.bundles[0].components[0].variants[0]=variant('bf16',{status:'candidates',candidateCount:2});data.bundles[0].components[1].variants[0].status='candidates';
  const f=fixture(t,{data});await flush();assert.equal(f.host.querySelector('.mh-detail-heading .mh-badge').dataset.status,'candidates');
  assert.match(f.host.querySelector('.mh-detail-heading .mh-badge').textContent,/Possible files · check needed/);
  assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'bf16');
});

test('separate bundle absence refers to listed published files without claiming the model family is missing',async t=>{
  const available=bundle('split',{family:'Example'}),absent=bundle('all-in-one',{name:'Example · all-in-one',family:'Example'});
  for(const component of available.components)for(const item of component.variants)item.status='verified';
  for(const component of absent.components)for(const item of component.variants)item.status='missing';
  const f=fixture(t,{data:catalog({bundles:[available,absent]})});await flush();f.controller.selectBundle('all-in-one');
  assert.match(f.host.querySelector('.mh-detail-heading .mh-badge').textContent,/Listed files not found/);
  assert.match(f.host.querySelector('.mh-availability-help').textContent,/custom models and other bundles are checked separately/);
  assert.equal(f.host.querySelector('[data-value="split"] .mh-badge').dataset.status,'verified');
});

test('download source failure is explained separately from a verified local file and safely escapes source diagnostics',async t=>{
  const data=catalog();data.bundles[0].components[0].variants[0]=variant('bf16',{status:'verified',remoteStatus:'unavailable',remoteReason:'<img src=x onerror=alert(1)> Connection unavailable'});data.bundles[0].components[1].variants[0].status='verified';
  const f=fixture(t,{data});await flush();const card=f.host.querySelector('[data-hub-include="model"]').closest('article');
  assert.equal(f.host.querySelector('.mh-detail-heading .mh-badge').dataset.status,'verified');
  assert.match(card.querySelector('.mh-source-status summary').textContent,/Source check unavailable/);
  assert.equal(card.querySelector('.mh-source-status').open,false);
  assert.match(card.querySelector('.mh-source-status').textContent,/existing local file is available/);
  assert.match(card.textContent,/<img src=x/);assert.equal(card.querySelector('img'),null);
});

test('filename matches outside Comfy paths explicitly require both identity checking and folder configuration',async t=>{
  const data=catalog();data.bundles[0].components[0].variants[0]=variant('bf16',{status:'candidates',candidateCount:1,matches:[{path:'E:\\Archive\\bf16.safetensors',match:'filename',configured:false}]});
  const f=fixture(t,{data});await flush();const card=f.host.querySelector('[data-hub-include="model"]').closest('article');
  assert.match(card.textContent,/Filename match · outside ComfyUI paths · identity check needed/);
  assert.doesNotMatch(card.textContent,/Same SHA256 · available to ComfyUI/);
});

test('Korean bundle status describes one required published variant without hiding manual settings',async t=>{
  const data=catalog();data.bundles[0].components[0].variants[1]=variant('fp8',{status:'verified',presetCompatible:true});data.bundles[0].components[1].variants[0].status='verified';
  const f=fixture(t,{data,locale:'ko'});await flush();
  assert.match(f.host.querySelector('.mh-detail-heading .mh-badge').textContent,/배포 구성 파일 확인됨/);
  assert.match(f.host.querySelector('.mh-availability-help').textContent,/필수 구성마다 파일 종류 하나만/);
  assert.equal(f.host.querySelector('[data-hub-variant="model"]').value,'fp8');
});

test('selecting a model near the bottom preserves the model list vertical scroll position',async t=>{
  const data=catalog({bundles:Array.from({length:12},(_,index)=>bundle('model-'+index,{name:'Model '+index}))});
  const f=fixture(t,{data});await flush();const list=f.host.querySelector('.mh-bundles');list.scrollTop=540;
  list.querySelector('[data-value="model-11"]').click();
  const next=f.host.querySelector('.mh-bundles');assert.notEqual(next,list);assert.equal(next.scrollTop,540);
  assert.equal(next.querySelector('[data-value="model-11"]').getAttribute('aria-pressed'),'true');
  assert.equal(f.host.querySelector('.mh-detail-heading h2').textContent,'Model 11');
});

test('model refresh and variant changes preserve vertical and narrow-screen horizontal list scroll',async t=>{
  const data=catalog({bundles:Array.from({length:12},(_,index)=>bundle('model-'+index,{name:'Model '+index}))});
  const f=fixture(t,{data});await flush();f.controller.selectBundle('model-10');
  let list=f.host.querySelector('.mh-bundles');list.scrollTop=430;list.scrollLeft=720;
  await f.controller.refresh();list=f.host.querySelector('.mh-bundles');assert.equal(list.scrollTop,430);assert.equal(list.scrollLeft,720);
  f.change('[data-hub-variant="model"]','fp8');list=f.host.querySelector('.mh-bundles');assert.equal(list.scrollTop,430);assert.equal(list.scrollLeft,720);
  f.controller.selectBundle('model-11');list=f.host.querySelector('.mh-bundles');assert.equal(list.scrollTop,430);assert.equal(list.scrollLeft,720);
});

test('mounting another environment starts a fresh model list rather than copying the previous environment scroll',async t=>{
  const f=fixture(t);await flush();const list=f.host.querySelector('.mh-bundles');list.scrollTop=350;list.scrollLeft=580;
  f.controller.mount(f.host,{environmentId:'two'});await flush();
  assert.equal(f.host.querySelector('.mh-bundles').scrollTop,0);assert.equal(f.host.querySelector('.mh-bundles').scrollLeft,0);
});

test('file selection keeps detail reading position while switching bundles starts at the new files',async t=>{
  const f=fixture(t);await flush();
  f.host.querySelector('.mh-detail-body').scrollTop=260;
  f.change('[data-hub-variant="model"]','fp8');
  assert.equal(f.host.querySelector('.mh-detail-body').scrollTop,260);
  await f.controller.refresh();
  assert.equal(f.host.querySelector('.mh-detail-body').scrollTop,260);
  f.controller.selectBundle('qwen-image-2.1');
  assert.equal(f.host.querySelector('.mh-detail-body').scrollTop,0);
  assert.equal(f.host.querySelector('.mh-detail-heading h2').textContent,'Qwen Image 2.1');
});

test('download jobs localize engine, saved ranges and resume actions without displaying private transfer metadata',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const data=catalog({jobs:[
      job({transfer:{engine:'aria2',resumed:true,executable:'private-executable',version:'private-version',providerUrl:'private-provider-url'}}),
      job({id:'job_resume',status:'canceled',retryable:true,resumeAvailable:true,transfer:{engine:'aria2'}}),
      job({id:'job_restart',status:'failed',retryable:true,resumeAvailable:false,transfer:{engine:'builtin'}}),
      job({id:'job_unknown',status:'failed',retryable:true,transfer:{engine:'<img src=x onerror=alert(1)>',resumed:'yes'}}),
    ]});
    const f=fixture(t,{data,locale,handler:path=>path.endsWith('/retry')?{job:job({id:'job_new',transfer:{engine:'aria2',resumed:true}})}:undefined});await flush();
    const jobs=f.host.querySelector('.mh-jobs');assert.equal(jobs.querySelectorAll('article').length,4);
    assert.match(jobs.textContent,locale==='ko'?/기본 다운로더/:/Built-in downloader/);
    assert.match(jobs.textContent,locale==='ko'?/저장된 부분 이어받는 중/:/Resuming saved data/);
    assert.match(jobs.textContent,locale==='ko'?/이어받기 가능/:/Resume available/);
    assert.match(jobs.textContent,locale==='ko'?/미완료 파일은 처음부터 다시 받아요/:/Retry restarts incomplete files/);
    const resume=jobs.querySelector('[data-model-hub="retry-job"][data-value="job_resume"]');
    assert.equal(resume.textContent,locale==='ko'?'이어받기':'Resume download');
    assert.equal(jobs.querySelector('img'),null);assert.doesNotMatch(jobs.textContent,/private-executable|private-version|private-provider-url|<img/);
    resume.click();await flush();assert.ok(f.calls.some(call=>call.path==='/model-hub/jobs/job_resume/retry'));
  });
});
