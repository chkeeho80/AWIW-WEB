import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createComfySetup } from '../src/comfy-setup.js';
import { setLocale } from '../src/i18n.js';

const settle=async()=>{for(let i=0;i<8;i++)await tick();};
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
const stepIds=['tools','source','python','dependencies','nodes','accelerators','verify','register','start'];
const running=(extra={})=>({id:'job-1',name:'AWIW ComfyUI',status:'running',stage:'dependencies',target:'C:/app/runtimes/comfyui',root:'C:/app/runtimes/comfyui/ComfyUI',python:'C:/app/runtimes/comfyui/ComfyUI/venv/Scripts/python.exe',profile:'nvidia-cu130',port:8189,output:'Installing packages...',createdAt:'2026-10-06T01:00:00.000Z',steps:stepIds.map((id,index)=>({id,status:index<3?'complete':index===3?'running':'pending'})),...extra});
const info=(jobs=[])=>({supported:true,defaults:{target:'C:/app/runtimes/native',name:'AWIW ComfyUI',port:8189,profile:'nvidia-cu130'},profiles:[{id:'nvidia-cu130',label:'NVIDIA · CUDA 13.0'},{id:'nvidia-cu128',label:'NVIDIA · CUDA 12.8'},{id:'cpu',label:'CPU'}],jobs});
class Clock {
  now=1000;next=1;tasks=new Map();
  set=(callback,delay)=>{const id=this.next++;this.tasks.set(id,{callback,at:this.now+delay});return id;};
  clear=id=>this.tasks.delete(id);
  async advance(ms){this.now+=ms;const due=[...this.tasks.entries()].filter(([,task])=>task.at<=this.now);for(const [id,task] of due){if(!this.tasks.has(id))continue;this.tasks.delete(id);task.callback();}await settle();}
}
class Host {
  handlers=new Map();innerHTML='';register={disabled:true};warning={hidden:true};install={disabled:true};review={disabled:true};reviewWarning={hidden:true};
  addEventListener(type,handler,{signal}={}){const list=this.handlers.get(type)||new Set();list.add(handler);this.handlers.set(type,list);signal?.addEventListener('abort',()=>list.delete(handler),{once:true});}
  fire(type,target,extra={}){for(const handler of this.handlers.get(type)||[])handler({target,preventDefault(){},...extra});}
  click(action,value=''){const target={disabled:false,dataset:{csetupAction:action,value},closest:()=>target};this.fire('click',target);}
  input(field,value){this.fire('input',{dataset:{csetupField:field},value});}
  change(field,value){this.fire('change',{dataset:{csetupField:field},value});}
  querySelector(selector){return {'[data-csetup-action="register"]':this.register,'[data-csetup-analysis-warning]':this.warning,'[data-csetup-action="managed-start"]':this.install,'[data-csetup-action="managed-review"]':this.review,'[data-csetup-review-warning]':this.reviewWarning}[selector] || null;}
}
function fixture(t,{jobs=[]}={}){
  setLocale('en');const f={clock:new Clock(),host:new Host(),controller:new AbortController(),calls:[],installed:[],registered:[],picks:[],renders:0,info:info(jobs),job:running(),routeHandler:null,pickResult:null};
  f.ui=createComfySetup({api:async(route,body)=>{
    f.calls.push({route,body});if(f.routeHandler){const custom=await f.routeHandler(route,body);if(custom!==undefined)return custom;}
    if(route==='/setup/managed')return f.info;
    if(route==='/setup/managed/review'){const form=body.resumeJobId?f.info.jobs.find(job=>job.id===body.resumeJobId):body;return {reviewId:'review-1',...form,root:form.target+'/ComfyUI',python:form.target+'/ComfyUI/venv/Scripts/python.exe',comfyVersion:'v0.3.0',steps:stepIds.map(id=>({id,label:id})),expiresAt:f.clock.now+600000,...(body.resumeJobId?{resumeJobId:body.resumeJobId}:{})};}
    if(route==='/setup/managed/start')return f.job;
    if(route.endsWith('/cancel'))return f.job;
    if(route==='/setup/managed/jobs/job-1')return f.job;
    throw new Error('Unexpected route: '+route);
  },onInstalled:async id=>{f.installed.push(id);return true;},onRegister:async value=>f.registered.push(value),onChange:()=>{f.renders++;f.host.innerHTML=f.ui.render();},chooseFolder:async options=>{f.picks.push(options);return f.pickResult;},folderPicker:{cancel(){}},pollIntervalMs:1500,setTimeoutImpl:f.clock.set,clearTimeoutImpl:f.clock.clear,now:()=>f.clock.now});
  f.ui.bind(f.host,f.controller.signal);f.host.innerHTML=f.ui.render();t.after(()=>{f.controller.abort();setLocale('en');});return f;
}
const open=async f=>{f.host.click('mode','managed');await settle();};
const review=async f=>{await open(f);f.host.click('managed-review');await settle();};
const start=async f=>{await review(f);f.host.click('managed-start');await settle();};
const html=f=>new JSDOM(f.ui.render()).window.document;

test('managed installer opens explicitly and review downloads nothing until one install action',async t=>{
  const f=fixture(t);assert.equal(f.calls.length,0);assert.match(f.ui.render(),/Install with AWIW/);assert.match(f.ui.render(),/I already have ComfyUI/);assert.match(f.ui.render(),/Manual installation guide/);
  await open(f);assert.deepEqual(f.calls,[{route:'/setup/managed',body:undefined}]);assert.match(f.ui.render(),/value="C:\/app\/runtimes\/native"/);
  f.host.click('managed-review');await settle();assert.deepEqual(f.calls.at(-1),{route:'/setup/managed/review',body:{target:'C:/app/runtimes/native',name:'AWIW ComfyUI',port:8189,profile:'nvidia-cu130'}});
  const doc=html(f);assert.equal(doc.querySelectorAll('[data-csetup-action="managed-start"]').length,1);assert.equal(doc.querySelector('[data-csetup-action="managed-start"]').disabled,false);
  assert.match(f.ui.render(),/Official ComfyUI source from GitHub/);assert.match(f.ui.render(),/isolated Python environment, PyTorch/);assert.match(f.ui.render(),/AWIW nodes included with this app/);assert.match(f.ui.render(),/No generation models are downloaded/);assert.equal(f.calls.filter(call=>call.route.endsWith('/start')).length,0);
  f.host.click('managed-start');await settle();assert.deepEqual(f.calls.at(-1),{route:'/setup/managed/start',body:{reviewId:'review-1'}});assert.equal(f.registered.length,0);assert.match(f.ui.render(),/Installing runtime packages/);
});

test('launcher opens managed progress immediately and rebind does not duplicate inspection or install',async t=>{
  const f=fixture(t,{jobs:[running()]});f.controller.abort();f.ui.showManaged();
  assert.equal(f.calls.length,1);assert.match(f.ui.render(),/Loading installation options/);assert.doesNotMatch(f.ui.render(),/could not be loaded/);
  const controller=new AbortController();t.after(()=>controller.abort());f.ui.bind(f.host,controller.signal);await settle();
  assert.deepEqual(f.calls,[{route:'/setup/managed',body:undefined}]);assert.match(f.ui.render(),/Installing runtime packages/);
  assert.equal(f.calls.some(call=>call.route.includes('prepare-default')||call.route.endsWith('/start')),false);
});

test('already mounted launcher setup loads the selected installed environment without remounting',async t=>{
  const installed=running({id:'installed-job',status:'complete',environmentId:'selected-env',stage:'start',software:{comfyTag:'v0.39.0'},steps:stepIds.map(id=>({id,status:'complete'}))});
  const other=running({id:'other-job',status:'complete',environmentId:'other-env',name:'Other installation'});
  const f=fixture(t,{jobs:[other,installed]});await f.ui.showManaged({environmentId:'selected-env'});
  assert.deepEqual(f.calls,[{route:'/setup/managed',body:undefined}]);const doc=html(f);
  assert.equal(doc.querySelector('[data-csetup-job]').dataset.csetupJob,'installed-job');
  assert.equal(doc.querySelector('[data-csetup-job] .status-pill').textContent,'Complete');
  assert.match(doc.querySelector('.comfy-managed-summary').textContent,/v0\.39\.0/);
  assert.match(doc.querySelector('.comfy-managed-summary').textContent,/venv\/Scripts\/python\.exe/);
  assert.match(doc.querySelector('.comfy-managed-summary').textContent,/NVIDIA · CUDA 13\.0/);
  assert.match(doc.querySelector('.comfy-managed-summary').textContent,/8189/);
  assert.equal(doc.querySelector('progress'),null);assert.equal(doc.querySelector('[data-csetup-field="managedTarget"]'),null);
  assert.equal(doc.querySelector('[data-csetup-action="mode"][data-value="choice"]'),null);
  for(const key of ['managed-details','managed-log','managed-history'])assert.equal(doc.querySelector(`[data-csetup-open="${key}"]`).open,false);
  assert.deepEqual([...doc.querySelector('.comfy-managed-details').children].map(item=>item.dataset.csetupOpen),['managed-details','managed-log','managed-history']);
  assert.ok(doc.querySelector('.comfy-managed-actions [data-csetup-action="managed-open"]'));
  assert.equal(f.calls.some(call=>call.route.includes('prepare-default')||call.route.endsWith('/start')),false);assert.deepEqual(f.installed,[]);
});

test('loading and retry states reflect a real setup read failure and refresh recovers',async t=>{
  const f=fixture(t),pending=deferred();f.routeHandler=route=>route==='/setup/managed'?pending.promise:undefined;
  const opening=f.ui.showManaged();assert.match(f.ui.render(),/Loading installation options/);assert.doesNotMatch(f.ui.render(),/could not be loaded/);
  pending.resolve(info());await opening;assert.match(f.ui.render(),/Installation folder/);assert.doesNotMatch(f.ui.render(),/could not be loaded/);
  f.routeHandler=()=>{throw new Error('Inspection endpoint unavailable');};await f.ui.showManaged();
  assert.match(f.ui.render(),/Inspection endpoint unavailable/);assert.match(f.ui.render(),/could not be loaded/);
  assert.ok(html(f).querySelector('[data-csetup-action="managed-load"]'));
  f.routeHandler=null;f.host.click('managed-load');await settle();assert.match(f.ui.render(),/Installation folder/);assert.doesNotMatch(f.ui.render(),/could not be loaded/);
});

test('visible managed output location is shown separately from the installation log',async t=>{
  const f=fixture(t,{jobs:[running({status:'complete',environmentId:'native-env',outputDirectory:'C:/app/output/comfy'})]});
  await f.ui.showManaged({environmentId:'native-env'});const doc=html(f);
  assert.match(doc.querySelector('.comfy-managed-summary').textContent,/C:\/app\/output\/comfy/);
  assert.equal(doc.querySelector('.comfy-managed-log').textContent,'Installing packages...');
});

test('setup without an environment keeps its navigation and server-selected built-in job can be inspected',async t=>{
  const installed=running({id:'builtin-job',status:'complete',environmentId:'builtin-env'}),other=running({id:'other-job',status:'complete',environmentId:'other-env'});
  const f=fixture(t,{jobs:[other,installed]});f.info.builtin={status:'complete',jobId:'builtin-job',environmentId:'builtin-env'};
  await f.ui.showManaged({returnToEnvironment:true});assert.equal(html(f).querySelector('[data-csetup-job]').dataset.csetupJob,'builtin-job');
  f.ui.reset();await f.ui.showManaged();assert.ok(html(f).querySelector('[data-csetup-action="mode"][data-value="choice"]'));
  f.host.click('mode','choice');await settle();assert.match(f.ui.render(),/I already have ComfyUI/);
});

test('completed installation provenance and log disclosures stay closed until explicitly expanded',async t=>{
  const installed=running({status:'complete',environmentId:'installed-env',software:{comfyTag:'v0.39.0'},release:{selection:'latest-stable'},compatibility:{status:'ready'}});
  const f=fixture(t,{jobs:[installed]});await open(f);let doc=html(f);
  assert.equal(doc.querySelector('[data-csetup-open="managed-details"]').open,false);assert.equal(doc.querySelector('[data-csetup-open="managed-log"]').open,false);
  f.host.fire('toggle',{dataset:{csetupOpen:'managed-details'},open:true});f.host.click('managed-refresh');await settle();doc=html(f);
  assert.equal(doc.querySelector('[data-csetup-open="managed-details"]').open,true);assert.equal(doc.querySelector('[data-csetup-open="managed-log"]').open,false);
  assert.match(doc.querySelector('[data-csetup-open="managed-details"]').textContent,/API and node schemas checked/);
});

test('another installation requires an explicit new target and cannot review the installed folder by accident',async t=>{
  const f=fixture(t,{jobs:[running({status:'complete',environmentId:'built-in',name:'AWIW built-in ComfyUI'})]});f.info.defaults.name='AWIW built-in ComfyUI';await open(f);
  const before=f.calls.length;f.host.click('managed-new');await settle();let doc=html(f);
  assert.equal(doc.querySelector('[data-csetup-field="managedTarget"]').value,'');
  assert.equal(doc.querySelector('[data-csetup-field="managedTarget"]').placeholder,'Full folder path');
  assert.equal(doc.querySelector('[data-csetup-field="managedName"]').value,'AWIW ComfyUI');
  assert.equal(doc.querySelector('[data-csetup-action="managed-review"]').disabled,true);assert.equal(f.calls.length,before);
  f.host.click('managed-review');await settle();assert.equal(f.calls.length,before);assert.match(f.ui.render(),/Enter a new installation folder/);
  f.host.input('managedTarget','D:/new-comfy');assert.equal(f.host.review.disabled,false);
  for(const [field,invalid,valid] of [['managedName','','AWIW ComfyUI'],['managedPort','80','8190'],['managedProfile','unknown','nvidia-cu130']]){
    f.host.input(field,invalid);assert.equal(f.host.review.disabled,true);f.host.input(field,valid);assert.equal(f.host.review.disabled,false);
  }
  f.host.click('managed-review');await settle();assert.deepEqual(f.calls.at(-1),{route:'/setup/managed/review',body:{target:'D:/new-comfy',name:'AWIW ComfyUI',port:8190,profile:'nvidia-cu130'}});
  assert.equal(f.calls.filter(call=>call.route.endsWith('/start')||call.route.includes('prepare-default')).length,0);
});

test('built-in preparation is offered first, external limitations are visible, and preparation starts only on its action',async t=>{
  const f=fixture(t);f.info={...info(),builtin:{status:'not-prepared',required:true},policy:{builtinRequired:true}};
  const choices=html(f).querySelectorAll('.comfy-setup-choice');
  assert.equal(choices[0].dataset.value,'managed');assert.match(f.ui.render(),/External installations are optional/);
  await open(f);assert.equal(f.calls.some(call=>call.route.includes('prepare-default')),false);
  assert.equal(html(f).querySelector('[data-csetup-action="managed-default"]').disabled,false);
  f.routeHandler=route=>route==='/setup/managed/prepare-default'?running():undefined;
  f.host.click('managed-default');await settle();
  assert.deepEqual(f.calls.at(-1),{route:'/setup/managed/prepare-default',body:{}});
  assert.match(f.ui.render(),/Installing runtime packages/);
  f.host.click('mode','existing');await settle();assert.match(f.ui.render(),/Registration does not update or modify this installation/);
});

test('selected release and fallback reason are shown as inert provenance without claiming real generation was tested',async t=>{
  const f=fixture(t,{jobs:[running({status:'complete',environmentId:'built-in',software:{comfyTag:'v0.38.0'},release:{selection:'bundled-fallback',reason:'<script>candidate incompatible</script>'},compatibility:{status:'ready',scope:'api-and-node-schemas',generationValidated:false}})]});
  await open(f);const doc=html(f);
  assert.match(doc.body.textContent,/AWIW pinned fallback release/);assert.match(doc.body.textContent,/v0\.38\.0/);
  assert.match(doc.body.textContent,/Models and actual generation are checked separately/);assert.equal(doc.querySelectorAll('script').length,0);
});

test('managed target picker chooses parent and appends a new folder without installing',async t=>{
  const f=fixture(t);await open(f);f.pickResult='D:\\Creative Tools\\';f.host.click('browse','managedTarget');await settle();
  assert.equal(f.picks[0].title,'Choose the parent folder');assert.match(f.ui.render(),/value="D:\\Creative Tools\\native"/);assert.match(f.ui.render(),/Use a new folder/);assert.equal(f.calls.length,1);
  f.host.click('managed-review');await settle();assert.equal(f.calls.at(-1).body.target,'D:\\Creative Tools\\native');
});

test('form changes invalidate reviewed consent and expired reviews cannot start',async t=>{
  const f=fixture(t);await review(f);f.host.input('managedPort','8190');assert.equal(f.host.install.disabled,true);assert.equal(f.host.reviewWarning.hidden,false);
  f.host.click('managed-start');await settle();assert.equal(f.calls.filter(call=>call.route.endsWith('/start')).length,0);assert.match(f.ui.render(),/settings changed or this review expired/);
  f.host.click('managed-review');await settle();await f.clock.advance(600001);assert.equal(f.host.install.disabled,true);
  f.host.click('managed-start');await settle();assert.equal(f.calls.filter(call=>call.route.endsWith('/start')).length,0);
});

test('managed local fields are checked before any review request; CPU explanation makes no speed promise',async t=>{
  const f=fixture(t);await open(f);for(const [field,value,message] of [['managedTarget','','new installation folder'],['managedName','','display name'],['managedPort','80','1024 to 65535'],['managedProfile','unknown','available runtimes']]){
    f.host.input(field,value);f.host.click('managed-review');await settle();assert.match(f.ui.render(),new RegExp(message));assert.equal(f.calls.length,1);
    f.host.input(field,{managedTarget:'C:/new',managedName:'AWIW',managedPort:'8189',managedProfile:'nvidia-cu130'}[field]);
  }
  f.host.change('managedProfile','cpu');assert.match(f.ui.render(),/not a performance recommendation/);f.host.click('managed-review');await settle();assert.equal(f.calls.at(-1).body.profile,'cpu');
});

test('saved running jobs resume polling on open and completion uses onInstalled once without registering again',async t=>{
  const f=fixture(t,{jobs:[running()]});await open(f);assert.match(f.ui.render(),/Installation continues/);assert.equal(f.clock.tasks.size,1);
  f.job=running({status:'complete',stage:'start',environmentId:'installed-env',steps:stepIds.map(id=>({id,status:'complete'}))});await f.clock.advance(1500);
  assert.deepEqual(f.installed,['installed-env']);assert.equal(f.registered.length,0);assert.match(f.ui.render(),/ComfyUI has been registered/);assert.equal(f.clock.tasks.size,0);
  f.host.click('managed-open','job-1');await settle();assert.deepEqual(f.installed,['installed-env']);
});

test('navigation stops local polling without canceling installation and rebind restores saved job state',async t=>{
  const f=fixture(t);await start(f);const count=f.calls.length;f.controller.abort();assert.equal(f.clock.tasks.size,0);await f.clock.advance(1500);assert.equal(f.calls.length,count);assert.ok(!f.calls.some(call=>call.route.endsWith('/cancel')));
  f.info=info([running()]);f.controller=new AbortController();f.ui.bind(f.host,f.controller.signal);await settle();assert.equal(f.calls.at(-1).route,'/setup/managed');assert.equal(f.clock.tasks.size,1);
  await f.clock.advance(1500);assert.equal(f.calls.at(-1).route,'/setup/managed/jobs/job-1');
});

test('switching to manual mode does not cancel server job or poll while hidden',async t=>{
  const f=fixture(t,{jobs:[running()]});await open(f);f.host.click('mode','guide');await settle();assert.equal(f.clock.tasks.size,0);assert.match(f.ui.render(),/Official portable guide/);assert.ok(!f.calls.some(call=>call.route.endsWith('/cancel')));
});

test('late poll cannot repaint or notify after navigation/reset',async t=>{
  const f=fixture(t,{jobs:[running()]});await open(f);const pending=deferred();f.routeHandler=(route)=>route.includes('/jobs/')?pending.promise:undefined;await f.clock.advance(1500);const before=f.renders;
  f.controller.abort();pending.resolve(running({status:'complete',environmentId:'stale-env'}));await settle();assert.equal(f.renders,before);assert.equal(f.installed.length,0);assert.equal(f.clock.tasks.size,0);
  f.ui.reset();assert.match(f.ui.render(),/I already have ComfyUI/);assert.doesNotMatch(f.ui.render(),/stale-env/);
});

test('late review or start replies cannot change a reset setup or install a stale environment',async t=>{
  for(const route of ['/setup/managed/review','/setup/managed/start']){
    const f=fixture(t);await open(f);if(route.endsWith('/start')){f.host.click('managed-review');await settle();}
    const pending=deferred();f.routeHandler=path=>path===route?pending.promise:undefined;f.host.click(route.endsWith('/start')?'managed-start':'managed-review');await settle();f.ui.reset();
    pending.resolve(route.endsWith('/start')?running({status:'complete',environmentId:'stale-env'}):{reviewId:'stale-review',expiresAt:999999});await settle();assert.doesNotMatch(f.ui.render(),/stale-env|stale-review|What will be installed/);assert.equal(f.installed.length,0);
  }
});

test('cancel remains observable until server terminal state and cannot interrupt finalization',async t=>{
  const f=fixture(t,{jobs:[running()]});await open(f);f.host.click('managed-cancel');await settle();assert.deepEqual(f.calls.at(-1),{route:'/setup/managed/jobs/job-1/cancel',body:{}});assert.equal(f.clock.tasks.size,1);
  f.job=running({status:'canceled'});await f.clock.advance(1500);assert.match(f.ui.render(),/Review and resume/);assert.equal(f.clock.tasks.size,0);
  f.info=info([running({stage:'register'})]);f.host.click('managed-refresh');await settle();assert.equal(html(f).querySelector('[data-csetup-action="managed-cancel"]').disabled,true);
  const before=f.calls.length;f.host.click('managed-cancel');await settle();assert.equal(f.calls.length,before);assert.match(f.ui.render(),/Cancellation is no longer available/);
});

test('failed installation resume reviews original ownership only; no folder/profile overrides sent',async t=>{
  const saved=running({status:'interrupted',profile:'cpu',target:'D:/saved/install',port:8200});const f=fixture(t,{jobs:[saved]});await open(f);f.host.click('managed-resume','job-1');await settle();
  assert.deepEqual(f.calls.at(-1),{route:'/setup/managed/review',body:{resumeJobId:'job-1'}});assert.match(f.ui.render(),/D:\/saved\/install/);assert.match(f.ui.render(),/Resume installation/);assert.equal(html(f).querySelectorAll('[data-csetup-field="managedTarget"]').length,0);
  f.host.click('managed-start');await settle();assert.deepEqual(f.calls.at(-1),{route:'/setup/managed/start',body:{reviewId:'review-1'}});
});

test('a superseded poll cannot undo explicit cancellation or restart polling for a terminal job',async t=>{
  const f=fixture(t,{jobs:[running()]});await open(f);const pending=deferred();f.routeHandler=route=>route==='/setup/managed/jobs/job-1'?pending.promise:route.endsWith('/cancel')?running({status:'canceled'}):undefined;
  await f.clock.advance(1500);f.host.click('managed-cancel');await settle();assert.equal(html(f).querySelector('[data-csetup-job] .status-pill').textContent,'Canceled');
  pending.resolve(running());await settle();assert.equal(html(f).querySelector('[data-csetup-job] .status-pill').textContent,'Canceled');assert.equal(f.clock.tasks.size,0);
});

test('saved terminal jobs can be reopened explicitly; newest saved job is shown and history can select others',async t=>{
  const first=running({id:'old-job',status:'failed',target:'C:/old'}),last=running({status:'complete',environmentId:'saved-env',target:'D:/new'});const f=fixture(t,{jobs:[last,first]});await open(f);
  assert.equal(html(f).querySelector('[data-csetup-job]').dataset.csetupJob,'job-1');assert.deepEqual(f.installed,[]);f.host.click('managed-open','job-1');await settle();assert.deepEqual(f.installed,['saved-env']);
  f.routeHandler=route=>route==='/setup/managed/jobs/old-job'?first:undefined;f.host.click('managed-job','old-job');await settle();assert.equal(html(f).querySelector('[data-csetup-job]').dataset.csetupJob,'old-job');assert.match(f.ui.render(),/Review and resume/);
});

test('backend newest-first history selects the newest active job and preserves the rendered order',async t=>{
  const jobs=[running({id:'new-complete',status:'complete',target:'C:/new-complete',createdAt:'2026-10-06T04:00:00.000Z'}),
    running({target:'C:/new-active',createdAt:'2026-10-06T03:00:00.000Z'}),
    running({id:'older-active',target:'C:/older-active',createdAt:'2026-10-06T02:00:00.000Z'}),
    running({id:'old-failed',status:'failed',target:'C:/old-failed',createdAt:'2026-10-06T01:00:00.000Z'})];
  const originalIds=jobs.map(job=>job.id),f=fixture(t,{jobs});await open(f);
  const doc=html(f);
  assert.equal(doc.querySelector('[data-csetup-job]').dataset.csetupJob,'job-1');
  assert.deepEqual([...doc.querySelectorAll('.comfy-managed-history-item')].map(item=>item.dataset.value),originalIds);
  assert.deepEqual(f.info.jobs.map(job=>job.id),originalIds);
  await f.clock.advance(1500);
  assert.equal(f.calls.at(-1).route,'/setup/managed/jobs/job-1');
});

test('the newest recoverable saved job is shown with resume while older history remains newest-first',async t=>{
  const jobs=[running({id:'recent-interrupted',status:'interrupted',target:'D:/recent',createdAt:'2026-10-06T03:00:00.000Z'}),
    running({id:'older-failed',status:'failed',target:'C:/older',createdAt:'2026-10-06T02:00:00.000Z'}),
    running({id:'old-complete',status:'complete',environmentId:'old-env',createdAt:'2026-10-06T01:00:00.000Z'})];
  const f=fixture(t,{jobs});await open(f);
  const doc=html(f);
  assert.equal(doc.querySelector('[data-csetup-job]').dataset.csetupJob,'recent-interrupted');
  assert.equal(doc.querySelector('[data-csetup-job] [data-csetup-action="managed-resume"]').dataset.value,'recent-interrupted');
  assert.deepEqual([...doc.querySelectorAll('.comfy-managed-history-item')].map(item=>item.dataset.value),jobs.map(job=>job.id));
  assert.equal(f.clock.tasks.size,0);
  f.host.click('managed-resume','recent-interrupted');await settle();
  assert.deepEqual(f.calls.at(-1),{route:'/setup/managed/review',body:{resumeJobId:'recent-interrupted'}});
});

test('unsupported systems and status errors retain manual/existing connection choices',async t=>{
  const f=fixture(t);f.info={...info(),supported:false,reason:'Only Windows x64.'};await open(f);assert.match(f.ui.render(),/Only Windows x64/);assert.match(f.ui.render(),/I already have ComfyUI/);assert.equal(html(f).querySelector('[data-csetup-action="managed-review"]'),null);
  f.host.click('managed-review');await settle();assert.equal(f.calls.length,1);
  const g=fixture(t);g.routeHandler=()=>{throw new Error('Connection unavailable');};await open(g);assert.match(g.ui.render(),/Connection unavailable/);assert.match(g.ui.render(),/Refresh status/);g.routeHandler=null;g.host.click('managed-load');await settle();assert.match(g.ui.render(),/Installation folder/);
});

test('poll errors retry with backoff and never claim the installation failed',async t=>{
  const f=fixture(t,{jobs:[running()]});await open(f);f.routeHandler=route=>{if(route.includes('/jobs/'))throw new Error('temporary offline');};await f.clock.advance(1500);assert.match(f.ui.render(),/may still be running/);assert.match(f.ui.render(),/temporary offline/);assert.equal(html(f).querySelector('[data-csetup-job] .status-pill').textContent,'Installing');
  const before=f.calls.length;await f.clock.advance(4999);assert.equal(f.calls.length,before);f.routeHandler=null;await f.clock.advance(1);assert.equal(f.calls.length,before+1);assert.doesNotMatch(f.ui.render(),/temporary offline/);
});

test('expanded logs survive polling and all server-provided strings are inert text',async t=>{
  const f=fixture(t,{jobs:[running({output:'<img src=x onerror=alert(1)>',error:'<script>bad()</script>'})]});await open(f);f.host.fire('toggle',{dataset:{csetupOpen:'managed-log'},open:true});f.job=running({output:'<svg onload=alert(1)>',name:'<b>unsafe</b>'});await f.clock.advance(1500);
  const doc=html(f);assert.equal(doc.querySelector('[data-csetup-open="managed-log"]').open,true);assert.equal(doc.querySelector('.comfy-managed-log').textContent,'<svg onload=alert(1)>');assert.equal(doc.querySelectorAll('svg,img,script').length,0);assert.match(f.ui.render(),/&lt;b&gt;unsafe&lt;\/b&gt;/);
});

test('Korean managed installation includes consent, no-model scope and localized stage labels',async t=>{
  const f=fixture(t);setLocale('ko');await review(f);assert.match(f.ui.render(),/설치할 내용/);assert.match(f.ui.render(),/생성 모델은 다운로드하지 않습니다/);assert.match(f.ui.render(),/AWIW에 이 환경을 등록합니다/);f.host.click('managed-start');await settle();assert.match(f.ui.render(),/실행 패키지 설치/);assert.doesNotMatch(f.ui.render(),/comfySetup\./);
});

test('supplemental acceleration polls without reopening a completed core installation and stops when verified',async t=>{
  const saved=running({status:'complete',environmentId:'builtin-env',accelerators:{status:'queued',version:'2.2.0'}});
  const f=fixture(t,{jobs:[saved]});f.info.builtin={status:'complete',jobId:'job-1',environmentId:'builtin-env',accelerators:saved.accelerators};
  await f.ui.showManaged({environmentId:'builtin-env'});let doc=html(f);
  assert.equal(doc.querySelector('[data-csetup-job] .status-pill').textContent,'Complete');
  assert.equal(doc.querySelector('[data-csetup-accelerator]').dataset.csetupAccelerator,'queued');
  assert.match(doc.querySelector('[data-csetup-accelerator]').textContent,/2\.2\.0/);assert.equal(f.clock.tasks.size,1);
  assert.equal(doc.querySelector('[data-csetup-action="managed-cancel"]'),null);
  assert.equal(doc.querySelector('[data-csetup-action="managed-new"]').disabled,true);
  f.job={...saved,accelerators:{status:'running',version:'2.2.0'}};await f.clock.advance(1500);
  assert.equal(html(f).querySelector('[data-csetup-accelerator]').dataset.csetupAccelerator,'running');assert.deepEqual(f.installed,[]);
  f.job={...saved,accelerators:{status:'ready',version:'2.2.0',checkedAt:'2026-10-07T01:00:00Z'}};await f.clock.advance(1500);doc=html(f);
  assert.match(doc.querySelector('[data-csetup-accelerator]').textContent,/Includes 2\+\+ kernels/);
  assert.equal(doc.querySelector('[data-csetup-action="managed-new"]').disabled,false);
  assert.equal(f.clock.tasks.size,0);assert.deepEqual(f.installed,[]);
});

test('failed built-in acceleration offers a scoped retry and renders errors as inert expandable details',async t=>{
  const saved=running({status:'complete',environmentId:'builtin-env',accelerators:{status:'failed',error:{message:'<script>package failed</script>'}}});
  const f=fixture(t,{jobs:[saved]});f.info.builtin={status:'complete',jobId:'job-1',environmentId:'builtin-env'};
  await open(f);let doc=html(f);
  assert.match(doc.querySelector('[data-csetup-accelerator]').textContent,/Core ComfyUI is still installed/);
  assert.equal(doc.querySelector('[data-csetup-open="managed-accelerator-error"]').open,false);
  assert.equal(doc.querySelectorAll('script').length,0);assert.equal(doc.querySelector('[data-csetup-accelerator] [role="alert"]'),null);
  assert.ok(doc.querySelector('[data-csetup-action="managed-accelerator-retry"]'));assert.equal(f.clock.tasks.size,0);
  f.routeHandler=route=>route==='/setup/managed/prepare-default'?{job:{...saved,accelerators:{status:'queued'}}}:undefined;
  f.host.click('managed-accelerator-retry');await settle();
  assert.deepEqual(f.calls.at(-1),{route:'/setup/managed/prepare-default',body:{retryAccelerators:true}});
  assert.equal(html(f).querySelector('[data-csetup-accelerator]').dataset.csetupAccelerator,'queued');assert.equal(f.clock.tasks.size,1);
  assert.deepEqual(f.installed,[]);assert.equal(f.calls.some(call=>call.route.endsWith('/review')||call.route.endsWith('/start')),false);
});

test('unsupported and deferred acceleration keep core complete without polling forever or exposing retry for another install',async t=>{
  const saved=running({status:'complete',environmentId:'other-env',accelerators:{status:'unsupported',reason:'cpu-only'}}),f=fixture(t,{jobs:[saved]});
  await open(f);let doc=html(f);
  assert.equal(doc.querySelector('[data-csetup-job] .status-pill').textContent,'Complete');
  assert.match(doc.querySelector('[data-csetup-accelerator]').textContent,/standard attention/);
  assert.equal(doc.querySelector('[data-csetup-action="managed-accelerator-retry"]'),null);assert.equal(f.clock.tasks.size,0);
  for(const status of ['deferred','failed','interrupted']){
    f.info=info([{...saved,accelerators:{status}}]);f.host.click('managed-refresh');await settle();doc=html(f);
    assert.equal(doc.querySelector('[data-csetup-accelerator]').dataset.csetupAccelerator,status);
    assert.equal(doc.querySelector('[data-csetup-action="managed-accelerator-retry"]'),null);assert.equal(f.clock.tasks.size,0);
  }
  f.host.click('managed-accelerator-retry');await settle();assert.equal(f.calls.some(call=>call.route.includes('prepare-default')),false);
});

test('built-in accelerator metadata and new install stage have complete Korean labels',async t=>{
  const saved=running({status:'complete',environmentId:'builtin-env'}),f=fixture(t,{jobs:[saved]});
  f.info.builtin={status:'complete',jobId:'job-1',environmentId:'builtin-env',accelerators:{status:'ready',version:'2.2.0'}};
  setLocale('ko');await open(f);assert.match(f.ui.render(),/2\+\+ 커널을 포함/);assert.match(f.ui.render(),/SageAttention 2 준비/);assert.doesNotMatch(f.ui.render(),/comfySetup\./);
  for(const status of ['queued','running','unsupported','failed','interrupted','deferred']){
    f.info.builtin.accelerators={status,error:'검사 기록'};f.host.click('managed-refresh');await settle();
    assert.doesNotMatch(f.ui.render(),/comfySetup\./);assert.match(f.ui.render(),/SageAttention 2/);
  }
});
