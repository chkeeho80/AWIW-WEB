import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createComfyManager, filterComfyPackages, comfyNodeFileState } from '../src/comfy-manager.js';
import { setLocale } from '../src/i18n.js';

class Element {
  listeners=new Map();dataset={};disabled=false;checked=false;isConnected=true;writes=0;textContent='';markup='';parts=new Map();checkboxes=[];details=[];logs=[];open=false;scrollTop=0;
  set innerHTML(value){
    this.markup=value;this.writes++;this.parts=new Map();this.checkboxes=[];this.details=[];this.logs=[];
    for(const match of value.matchAll(/<details\b([^>]*)>/g)){
      const key=match[1].match(/data-cm-detail="([^"]+)"/)?.[1];if(!key)continue;
      const detail=new Element();detail.dataset.cmDetail=key;detail.open=/\sopen(?:\s|$)/.test(match[1]);this.details.push(detail);
    }
    for(const match of value.matchAll(/<pre\b([^>]*)>/g)){
      const key=match[1].match(/data-cm-log="([^"]+)"/)?.[1];if(!key)continue;
      const log=new Element();log.dataset.cmLog=key;this.logs.push(log);
    }
    if(value.includes('<dialog'))this.parts.set('dialog',new Element());
    for(const attr of ['data-cm-operation','data-cm-readiness','data-cm-review-jobs','data-cm-install-destination','data-cm-install-name'])if(value.includes(attr))this.parts.set('['+attr+']',new Element());
    if(value.includes('cm-jobs-host'))this.parts.set('.cm-jobs-host',new Element());
    for(const match of value.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)){
      if(match[1].includes('data-cm-install-submit')){const button=new Element();button.disabled=/\sdisabled(?:\s|$)/.test(match[1]);this.parts.set('[data-cm-install-submit]',button);}
      const action=match[1].match(/data-cm="([^"]+)"/)?.[1];if(!action)continue;
      const button=new Element();button.dataset={cm:action,value:match[1].match(/data-value="([^"]*)"/)?.[1]||''};button.disabled=/\sdisabled(?:\s|$)/.test(match[1]);button.textContent=match[2];this.parts.set(`[data-cm="${action}"]`,button);
    }
    for(const match of value.matchAll(/<input\b([^>]*)>/g)){
      const id=match[1].match(/data-cm-target="([^"]+)"/)?.[1];if(!id)continue;
      const checkbox=new Element();checkbox.dataset={cmTarget:id};checkbox.disabled=/\sdisabled(?:\s|$)/.test(match[1]);checkbox.checked=/\schecked(?:\s|$)/.test(match[1]);this.checkboxes.push(checkbox);
    }
  }
  get innerHTML(){return this.markup;}
  querySelector(selector){return this.parts.get(selector)||null;}
  querySelectorAll(selector){return selector==='[data-cm-target]'?this.checkboxes:selector==='[data-cm-detail]'?this.details:selector==='[data-cm-log]'?this.logs:[];}
  addEventListener(type,callback,{signal}={}){const callbacks=this.listeners.get(type)||new Set();callbacks.add(callback);this.listeners.set(type,callbacks);signal?.addEventListener('abort',()=>callbacks.delete(callback),{once:true});}
  fire(type,target){for(const callback of this.listeners.get(type)||[])callback({target,preventDefault(){}});}
  click(action,{force=false}={}){const target=this.querySelector(`[data-cm="${action}"]`);assert.ok(target,action+' exists');if(force)target.disabled=false;this.fire('click',target);}
  closest(selector){return selector==='[data-cm]'?this:null;}
  matches(selector){return selector==='[data-cm-target]'&&Object.hasOwn(this.dataset,'cmTarget');}
  showModal(){this.open=true;}close(){this.open=false;}
}
const running=()=>({runtime:{state:'running',owned:true,pid:10},blocker:{kind:'runtime',code:'runtime_running',message:'Stop ComfyUI before applying.'},canReview:true,canApply:false});
const stopped=()=>({runtime:{state:'stopped',owned:false,pid:null},blocker:null,canReview:true,canApply:true});
const stoppable=()=>({...running(),canStopForUpdate:true});
const node=(id,extra={})=>({id,name:id,path:'/fixture/'+id,head:'a'.repeat(40),git:true,disabled:false,sourceKind:'git',dependencies:[],capabilities:{canUpdate:true,canDisable:true,canRemove:true},...extra});
const row=(id,availability='available',extra={})=>({id,name:id,installed:'abc123',latest:'def456',availability,state:availability,canReview:availability==='available',reasonCode:availability==='available'?'update_available':'up_to_date',...extra});
const inventory=()=>({root:'/fixture',core:{version:'0.1.0',head:'a'.repeat(40)},nodes:[node('Node A'),node('Node B'),node('Current node'),node('Local node')],jobs:[],check:{checkedAt:'2026-09-24T00:00:00Z',rows:[row('core','available',{installed:'0.1.0',latest:'0.2.0',state:'excluded',canReview:false,reasonCode:'local_changes',trackedChanges:[' M main.py'],untrackedChanges:['?? personal.bat']}),row('Current node','current'),row('Node B'),row('Local node','unknown',{state:'excluded',canReview:false,reasonCode:'not_git'}),row('Node A')]}});
async function settle(){for(let i=0;i<10;i++)await tick();}
function fixture(t,{leaf='updates',chooseFolder,folderPicker,respond={}}={}){
  const original={document:globalThis.document,setInterval:globalThis.setInterval,clearInterval:globalThis.clearInterval,FormData:globalThis.FormData};
  const f={host:new Element(),calls:[],timers:[],operation:running(),data:inventory(),routes:[],toasts:[],respond};
  globalThis.document={hidden:false,activeElement:null,documentElement:{lang:'en'},querySelector:()=>({})};
  globalThis.FormData=class extends original.FormData { constructor(form){if(form?.testBody){super();for(const [key,value] of Object.entries(form.testBody))this.append(key,value);}else super(form);} };
  globalThis.setInterval=fn=>{f.timers.push(fn);return f.timers.length;};globalThis.clearInterval=()=>{};setLocale('en');
  f.ui=createComfyManager({chooseFolder,folderPicker,navigate:(...route)=>f.routes.push(route),toast:message=>f.toasts.push(message),api:async(path,body)=>{
    f.calls.push({path,body});const action=path.split('?')[0].split('/').at(-1);
    if(f.respond[action])return await f.respond[action](path,body);
    if(action==='management')return structuredClone({...f.data,operation:f.operation});
    if(action==='jobs')return structuredClone({jobs:f.data.jobs,operation:f.operation});
    if(action==='update-check')return structuredClone(f.data.check);
    if(action==='review'){
      if(f.reviewError)throw new Error(f.reviewError);
      if(f.reviewWait)return await f.reviewWait;
      return {id:'plan-1',kind:body.kind,description:'Update selected packages',root:'/fixture',targets:(body.names||['ComfyUI']).map(name=>({name,head:'a'.repeat(40),commit:'b'.repeat(40),changed:['node.py'],...f.targetVersions})),commands:[['git','merge','--ff-only','reviewed-commit']],warnings:[],operation:structuredClone(f.operation),canApply:f.operation.canApply};
    }
    if(action==='apply'){if(f.applyJob)f.data.jobs.push(structuredClone(f.applyJob));return f.applyJob||{status:'queued'};}
    if(action==='cancel-job'){const job=f.data.jobs.find(job=>job.id===body.jobId);if(job)job.status='canceled';return {requested:true};}
    if(path.includes('/registry'))return await f.registryApi(path,body);
    throw new Error('Unexpected '+path);
  }});
  f.ui.mount(f.host,{environmentId:'fixture',leaf});
  f.submit=(kind,body)=>{const form={dataset:{cmForm:kind},testBody:body,closest:selector=>selector==='[data-cm-form]'?form:null};f.host.fire('submit',form);};
  t.after(()=>{f.ui.unmount();setLocale('en');Object.assign(globalThis,original);});return f;
}

test('Updates groups actionable nodes first, explains an excluded core update, and has no empty shared header',async t=>{
  const f=fixture(t);await settle();const html=f.host.innerHTML;
  assert.doesNotMatch(html,/class="cm-header"/);assert.equal((html.match(/data-cm="refresh"/g)||[]).length,1);
  assert.match(html,/Installed version[\s\S]*0\.1\.0[\s\S]*Latest stable[\s\S]*0\.2\.0/);
  assert.match(html,/Untracked local files/);assert.match(html,/personal\.bat/);assert.match(html,/Modified tracked source files/);assert.match(html,/main\.py/);
  assert.equal(f.host.querySelector('[data-cm="core-update"]').disabled,true);
  assert.match(html,/Available node updates \(2\)/);assert.ok(html.indexOf('Node B')<html.indexOf('Current node'));
  assert.match(html,/<details class="cm-update-group"[^>]*><summary>Other installed nodes \(1\)/);
  assert.match(html,/<details class="cm-update-group"[^>]*><summary>Up to date or newer \(1\)/);
  assert.match(html,/<details class="cm-update-advanced"[^>]*><summary>Advanced update options/);
  assert.equal(f.host.querySelectorAll('[data-cm-target]').length,2);
});

test('available Core updates explain distinct Git failures in both locales without enabling an unsafe review', async t => {
  const f = fixture(t); await settle();
  for (const [reasonCode, en, ko] of [
    ['git_metadata_invalid', 'Git checkout metadata is incomplete', 'Git 체크아웃 정보가 불완전'],
    ['git_unavailable', 'Git could not be found', 'Git 실행 파일을 찾지 못했어요'],
    ['git_inspection_failed', 'could not inspect this Git checkout', 'Git 체크아웃을 확인하지 못했어요'],
  ]) {
    f.data.check.rows = [row('core', 'available', { state: 'excluded', canReview: false, reasonCode,
      gitInspection: { state: 'failed', operation: 'metadata', detail: 'The Git refs directory is missing. <unsafe>' } })];
    setLocale('en'); f.host.click('refresh'); await settle();
    assert.match(f.host.innerHTML, new RegExp(en)); assert.match(f.host.innerHTML, /refs directory is missing\. &lt;unsafe&gt;/);
    assert.equal(f.host.querySelector('[data-cm="core-update"]').disabled, true);
    setLocale('ko'); f.host.click('refresh'); await settle(); assert.match(f.host.innerHTML, new RegExp(ko));
    assert.equal(f.host.querySelector('[data-cm="core-update"]').disabled, true);
  }
  assert.ok(!f.calls.some(call => call.path.endsWith('/review') || call.path.endsWith('/apply')));
});

test('local blockers display a separate remote check failure without confusing the review state', async t => {
  const f = fixture(t); await settle();
  f.data.check.rows = [row('core', 'unknown', { state: 'excluded', canReview: false, reasonCode: 'git_metadata_invalid',
    gitInspection: { state: 'invalid', operation: 'metadata', detail: 'The refs directory is missing.' },
    remoteCheck: { status: 'failed', reasonCode: 'check_failed', message: 'Remote lookup denied. <unsafe>' } })];
  f.host.click('refresh'); await settle();
  assert.match(f.host.innerHTML, /metadata is incomplete/); assert.match(f.host.innerHTML, /remote update check also failed/);
  assert.match(f.host.innerHTML, /Remote lookup denied\. &lt;unsafe&gt;/); assert.equal(f.host.querySelector('[data-cm="core-update"]').disabled, true);
  setLocale('ko'); f.host.click('refresh'); await settle(); assert.match(f.host.innerHTML, /원격 업데이트 확인도 실패했어요/);
  f.data.check.rows[0] = { ...f.data.check.rows[0], state: 'failed', reasonCode: 'check_failed',
    gitInspection: { state: 'verified' }, message: 'Remote lookup denied.' };
  f.host.click('refresh'); await settle();
  assert.match(f.host.innerHTML, /업데이트 확인을 완료하지 못했어요/); assert.match(f.host.innerHTML, /Remote lookup denied/);
  assert.doesNotMatch(f.host.innerHTML, /Git 체크아웃 정보가 불완전/);
});

test('node update and review labels show real versions with secondary short revisions, including same-version changes',async t=>{
  const f=fixture(t);await settle();
  f.targetVersions={installedVersion:'1.5.2',latestVersion:'1.5.2',installedRevision:'a'.repeat(40),latestRevision:'b'.repeat(40)};
  f.data.check.rows=[row('Node A','available',{...f.targetVersions})];
  f.host.click('refresh');await settle();
  const html=f.host.innerHTML;
  assert.match(html,/1\.5\.2<\/span> <span class="cm-version-revision"[^>]*>\(aaaaaaaa\)/);
  assert.match(html,/aria-label="Update to"/);assert.match(html,/\(bbbbbbbb\)/);
  assert.match(html,/New changes are available under the same version number/);
  f.host.click('select-updates');f.host.click('batch-update');await settle();
  const review=f.host.innerHTML.slice(f.host.innerHTML.indexOf('<dialog'));
  assert.match(review,/1\.5\.2<\/span> <span class="cm-version-revision"[^>]*>\(aaaaaaaa\)/);
  assert.match(review,/\(bbbbbbbb\)/);
  f.host.click('close-review');
  f.data.check.rows=[row('Node A','current',{...f.targetVersions,latestRevision:f.targetVersions.installedRevision})];
  f.host.click('refresh');await settle();
  assert.doesNotMatch(f.host.innerHTML,/cm-version-arrow|New changes are available/);
});

test('versionless nodes use localized honest labels and escape package version metadata',async t=>{
  const f=fixture(t);await settle();
  f.data.check.rows=[row('Node A','available',{installedVersion:null,latestVersion:null,installedRevision:'a'.repeat(40),latestRevision:'b'.repeat(40)}),row('Node B','available',{installedVersion:'1.0.0<img src=x>',latestVersion:'1.1.0'})];
  f.host.click('refresh');await settle();
  assert.match(f.host.innerHTML,/Version not provided/);assert.match(f.host.innerHTML,/\(aaaaaaaa\)/);
  assert.match(f.host.innerHTML,/1\.0\.0&lt;img src=x&gt;/);assert.doesNotMatch(f.host.innerHTML,/<img src=x>/);
  setLocale('ko');f.host.click('refresh');await settle();
  assert.match(f.host.innerHTML,/버전 정보 없음/);assert.match(f.host.innerHTML,/aria-label="업데이트 대상"/);
});

test('installed-node versions appear before a remote check and remain consistent in the custom-node list',async t=>{
  const f=fixture(t);await settle();f.data.check=null;
  f.data.nodes=[node('Node A',{version:'1.7.9'})];
  f.host.click('refresh');await settle();
  assert.match(f.host.innerHTML,/1\.7\.9<\/span> <span class="cm-version-revision"[^>]*>\(aaaaaaaa\)/);
  assert.match(f.host.innerHTML,/cm-status-updateNotChecked[^>]*>Not checked/);
  assert.doesNotMatch(f.host.innerHTML,/Version unknown/);
  f.ui.mount(f.host,{environmentId:'fixture',leaf:'custom-nodes'});await settle();
  assert.match(f.host.innerHTML,/1\.7\.9<\/span> <span class="cm-version-revision"[^>]*>\(aaaaaaaa\)/);
});

test('running ComfyUI permits preview of two chosen nodes but prevents Apply until fresh readiness permits it',async t=>{
  const f=fixture(t);await settle();f.host.click('select-updates');
  assert.equal(f.host.querySelector('[data-cm="batch-update"]').textContent,'Update selected (2)');
  f.host.click('batch-update');await settle();const review=f.calls.find(call=>call.path.endsWith('/review'));
  assert.equal(review.body.kind,'nodes-update');assert.deepEqual(review.body.names,['Node B','Node A']);
  assert.match(f.host.innerHTML,/Update targets \(2\)/);assert.match(f.host.innerHTML,/stop ComfyUI in Launcher/);
  assert.doesNotMatch(f.host.innerHTML,/class="cm-error"/);assert.equal(f.host.querySelector('[data-cm="apply"]').disabled,true);
  f.host.click('apply',{force:true});await settle();assert.ok(!f.calls.some(call=>call.path.endsWith('/apply')));
  const dialog=f.host.querySelector('dialog'),apply=f.host.querySelector('[data-cm="apply"]'),writes=f.host.writes;document.activeElement=apply;
  const notice=f.host.querySelector('[data-cm-readiness]'),noticeWrites=notice.writes;await f.timers[0]();assert.equal(notice.writes,noticeWrites,'unchanged readiness does not rewrite its buttons');
  f.operation=stopped();await f.timers[0]();await settle();
  assert.equal(f.host.querySelector('dialog'),dialog);assert.equal(f.host.writes,writes);assert.equal(document.activeElement,apply);assert.equal(apply.disabled,false);
  f.host.click('apply');await settle();assert.equal(f.calls.find(call=>call.path.endsWith('/apply')).body.planId,'plan-1');
});

test('an available core update is visibly reviewable while runtime is running, and Launcher navigation uses both route arguments',async t=>{
  const f=fixture(t);f.data.check.rows[0]=row('core','available',{installed:'0.1.0',latest:'0.2.0'});await settle();
  // Reload after changing this fixture's source inventory.
  f.host.click('refresh');await settle();assert.equal(f.host.querySelector('[data-cm="core-update"]').disabled,false);
  f.host.click('core-update');await settle();assert.equal(f.calls.find(call=>call.path.endsWith('/review')).body.kind,'core-update');
  f.host.click('go-launcher');assert.deepEqual(f.routes,[['comfy','launcher']]);
});

test('stopped Comfy with only additional local files can review and apply without a misleading local-file blocker',async t=>{
  const f=fixture(t);await settle();f.operation=stopped();
  f.data.check.rows[0]=row('core','available',{installed:'0.1.0',latest:'0.2.0',trackedChanges:[],untrackedChanges:['?? personal.bat','?? styles/']});
  f.host.click('refresh');await settle();
  assert.equal(f.host.querySelector('[data-cm="core-update"]').disabled,false);
  assert.match(f.host.innerHTML,/Additional local files stay in place/);
  assert.match(f.host.innerHTML,/Local files to preserve \(2\)/);
  assert.doesNotMatch(f.host.innerHTML,/automatic source updates are paused|stop ComfyUI in Launcher|Modified tracked source files/);
  f.host.click('core-update');await settle();
  assert.equal(f.calls.find(call=>call.path.endsWith('/review')).body.kind,'core-update');
  assert.equal(f.host.querySelector('[data-cm="apply"]').disabled,false);
  f.host.click('close-review');setLocale('ko');f.host.click('refresh');await settle();
  assert.match(f.host.innerHTML,/추가한 로컬 파일은 그대로 보존/);
  assert.match(f.host.innerHTML,/보존할 로컬 파일 \(2\)/);
  assert.doesNotMatch(f.host.innerHTML,/comfyManager\./);
});

test('an idle owned Comfy session offers one server-guarded stop-and-update action and clearly stays stopped afterwards',async t=>{
  const f=fixture(t);await settle();f.operation=stoppable();f.host.click('refresh');await settle();f.host.click('select-updates');f.host.click('batch-update');await settle();
  const apply=f.host.querySelector('[data-cm="apply"]');assert.equal(apply.disabled,false);assert.equal(apply.textContent,'Stop ComfyUI & update');
  assert.match(f.host.innerHTML,/ComfyUI stays stopped afterwards/);assert.match(f.host.innerHTML,/start it in Launcher when needed/);
  f.applyJob={id:'stop-update',kind:'nodes-update',name:'Selected updates',status:'running',stage:'stopping-runtime',startedAt:new Date().toISOString(),output:'Stopping the owned ComfyUI session'};
  f.host.click('apply');await settle();
  assert.deepEqual(f.calls.find(call=>call.path.endsWith('/apply')).body,{planId:'plan-1',stopRuntime:true});
  assert.equal(f.calls.filter(call=>call.path.endsWith('/apply')).length,1);assert.equal(f.calls.some(call=>/\/runtime\/(stop|start|restart)/.test(call.path)),false,'the UI delegates the atomic guarded operation, never stops or restarts ComfyUI itself');
  assert.match(f.host.innerHTML,/Stopping ComfyUI before the update/);assert.match(f.host.innerHTML,/<progress/);
});

test('fresh readiness changes the same review action between stop-and-update, generation blocked and normal Apply',async t=>{
  const f=fixture(t);await settle();f.host.click('select-updates');f.host.click('batch-update');await settle();const dialog=f.host.querySelector('dialog');
  assert.equal(f.host.querySelector('[data-cm="apply"]').disabled,true);
  f.operation=stoppable();await f.timers[0]();assert.equal(f.host.querySelector('dialog'),dialog);assert.equal(f.host.querySelector('[data-cm="apply"]').textContent,'Stop ComfyUI & update');assert.equal(f.host.querySelector('[data-cm="apply"]').disabled,false);
  setLocale('ko');f.operation={...running(),canStopForUpdate:false,blocker:{kind:'runtime',code:'generation_busy',message:'Generation is busy.'}};await f.timers[0]();
  assert.equal(f.host.querySelector('dialog'),dialog);assert.equal(f.host.querySelector('[data-cm="apply"]').disabled,true);assert.match(f.host.querySelector('[data-cm-readiness]').innerHTML,/생성이 진행·대기 중이거나 준비 중/);
  f.host.click('apply',{force:true});await settle();assert.equal(f.calls.some(call=>call.path.endsWith('/apply')),false);
  f.operation=stoppable();await f.timers[0]();assert.equal(f.host.querySelector('[data-cm="apply"]').textContent,'ComfyUI 중지 후 업데이트');assert.equal(f.host.querySelector('[data-cm="apply"]').disabled,false);
  f.operation=stopped();await f.timers[0]();assert.equal(f.host.querySelector('[data-cm="apply"]').textContent,'검토한 변경 적용');assert.equal(f.host.querySelector('[data-cm="apply"]').disabled,false);assert.match(f.host.querySelector('[data-cm-readiness]').innerHTML,/검토한 변경을 적용할 수 있는 상태/);
});

test('an externally running Comfy never receives a stop-and-update control',async t=>{
  const f=fixture(t);await settle();f.operation={...running(),runtime:{state:'running',owned:false,pid:null},canStopForUpdate:false};f.host.click('refresh');await settle();f.host.click('select-updates');f.host.click('batch-update');await settle();
  assert.equal(f.host.querySelector('[data-cm="apply"]').disabled,true);assert.equal(f.host.querySelector('[data-cm="apply"]').textContent,'Apply reviewed changes');assert.match(f.host.innerHTML,/ComfyUI is running outside AWIW/);
  f.host.click('apply',{force:true});await settle();assert.equal(f.calls.some(call=>call.path.endsWith('/apply')||/\/runtime\/(stop|start|restart)/.test(call.path)),false);
});

test('stop-for-update admission never enables an unrelated package action',async t=>{
  const f=fixture(t,{leaf:'custom-nodes'});await settle();f.operation=stoppable();f.host.click('refresh');await settle();f.host.click('disable');await settle();
  assert.equal(f.calls.find(call=>call.path.endsWith('/review')).body.kind,'node-disable');assert.equal(f.host.querySelector('[data-cm="apply"]').disabled,true);assert.equal(f.host.querySelector('[data-cm="apply"]').textContent,'Apply reviewed changes');
  f.host.click('apply',{force:true});await settle();assert.equal(f.calls.some(call=>call.path.endsWith('/apply')),false);
});

test('a server refusal after stop-and-update leaves the reviewed plan visible without any client-side stop or retry',async t=>{
  const f=fixture(t);await settle();f.operation=stoppable();f.host.click('refresh');await settle();f.host.click('select-updates');f.host.click('batch-update');await settle();
  f.respond.apply=async()=>{throw new Error('A generation started before the update could be admitted.');};f.host.click('apply');await settle();
  assert.ok(f.host.querySelector('dialog'));assert.match(f.host.innerHTML,/A generation started before the update could be admitted/);assert.equal(f.calls.filter(call=>call.path.endsWith('/apply')).length,1);assert.equal(f.calls.some(call=>/\/runtime\/(stop|start|restart)/.test(call.path)),false);
});

test('selection updates preserve checkbox focus and never include blocked or current nodes',async t=>{
  const f=fixture(t);await settle();const checkbox=f.host.checkboxes[0],writes=f.host.writes;document.activeElement=checkbox;
  checkbox.checked=true;f.host.fire('change',checkbox);
  assert.equal(f.host.writes,writes);assert.equal(document.activeElement,checkbox);assert.equal(f.host.querySelector('[data-cm="batch-update"]').textContent,'Update selected (1)');
  f.host.click('clear-updates');assert.equal(checkbox.checked,false);assert.equal(f.host.querySelector('[data-cm="batch-update"]').disabled,true);
  f.host.click('select-updates');f.operation={...running(),blocker:{kind:'management',code:'management_busy'},canReview:false};await f.timers[0]();
  assert.equal(f.host.querySelector('[data-cm="batch-update"]').disabled,true);assert.ok(f.host.checkboxes.every(item=>item.disabled));
});

test('preparing a review has a distinct progress message and genuine failures stay actionable',async t=>{
  const f=fixture(t);await settle();let resolve;f.reviewWait=new Promise(done=>{resolve=done;});f.host.click('select-updates');f.host.click('batch-update');await settle();
  assert.match(f.host.innerHTML,/Preparing the update review and recovery plan/);assert.doesNotMatch(f.host.innerHTML,/>Checking…<\/button>/);
  resolve({id:'plan-1',description:'Ready',warnings:[],commands:[],operation:running()});await settle();
  f.host.click('close-review');f.reviewWait=null;f.reviewError='A selected package changed after the check';f.host.click('batch-update');await settle();
  assert.match(f.host.innerHTML,/role="alert">A selected package changed after the check/);
});

const deferred=()=>{let resolve,reject;const promise=new Promise((done,fail)=>{resolve=done;reject=fail;});return {promise,resolve,reject};};

test('initial Updates inventory failure keeps Refresh available and retries on the same screen',async t=>{
  const f=fixture(t,{respond:{management:async()=>{throw new Error('Inventory temporarily unavailable');}}});await settle();
  assert.match(f.host.innerHTML,/role="alert">Inventory temporarily unavailable/);
  assert.equal(f.host.querySelector('[data-cm="refresh"]').disabled,false);
  assert.doesNotMatch(f.host.innerHTML,/role="status"/,'a failed read is not presented as still loading');
  delete f.respond.management;f.host.click('refresh');await settle();
  assert.match(f.host.innerHTML,/Available node updates \(2\)/);
  assert.doesNotMatch(f.host.innerHTML,/Inventory temporarily unavailable/);
  assert.equal(f.calls.filter(call=>call.path.includes('/management?')).length,2);
});

test('inventory and status polling request compact completed records without changing action routes',async t=>{
  const f=fixture(t);await settle();await f.timers[0]();
  assert.ok(f.calls.some(call=>call.path==='/environments/fixture/management?includeCompletedOutput=0'));
  assert.ok(f.calls.some(call=>call.path==='/environments/fixture/jobs?includeCompletedOutput=0'));
  f.host.click('select-updates');f.host.click('batch-update');await settle();
  assert.ok(f.calls.some(call=>call.path==='/environments/fixture/review'));
});

test('Apply exposes its admitted job immediately and defers inventory until the live update finishes',async t=>{
  const f=fixture(t);await settle();f.operation=stopped();f.host.click('refresh');await settle();
  f.host.click('select-updates');f.host.click('batch-update');await settle();
  f.applyJob={id:'live-update',kind:'nodes-update',name:'Selected node updates',status:'running',stage:'backing-up-environment',startedAt:new Date(Date.now()-65400).toISOString(),output:'Copying recovery files'};
  f.operation={...stopped(),canApply:false,canReview:false,blocker:{kind:'management'}};
  const inventories=()=>f.calls.filter(call=>call.path.includes('/management?')).length,before=inventories();
  f.host.click('apply');await settle();
  assert.equal(inventories(),before,'job admission must not start a slow full inventory');
  assert.match(f.host.innerHTML,/Creating a Python recovery copy/);assert.match(f.host.innerHTML,/Elapsed 1:0[56]/);
  assert.match(f.host.innerHTML,/<progress aria-label="Update in progress"><\/progress>/);assert.doesNotMatch(f.host.innerHTML,/<progress[^>]*\bvalue=/);
  assert.ok(f.host.innerHTML.indexOf('cm-current-operation')<f.host.innerHTML.indexOf('cm-updates-content'),'live progress precedes the inventory');
  assert.match(f.host.innerHTML,/<details class="cm-job-log"[^>]* open>/);assert.match(f.host.innerHTML,/Copying recovery files/);
  f.data.jobs[0].stage='updating-2-of-4';f.data.jobs[0].output+='\npip install selected dependencies';await f.timers[0]();
  assert.equal(inventories(),before);assert.match(f.host.querySelector('.cm-jobs-host').cmJobsMarkup,/Updating package 2 of 4/);assert.match(f.host.querySelector('.cm-jobs-host').cmJobsMarkup,/pip install selected dependencies/);
  f.data.jobs[0].status='complete';f.operation=stopped();await f.timers[0]();await settle();
  assert.equal(inventories(),before+1);assert.match(f.host.innerHTML,/Operation result/);assert.doesNotMatch(f.host.innerHTML,/<progress|cm-job-log/);
  assert.equal(f.calls.filter(call=>call.path.endsWith('/apply')).length,1);
});

test('a pending Apply keeps the review dialog while live jobs and command output continue polling inside it',async t=>{
  const f=fixture(t);await settle();f.operation=stopped();f.host.click('refresh');await settle();f.host.click('select-updates');f.host.click('batch-update');await settle();
  const pending=deferred();f.respond.apply=()=>pending.promise;f.host.click('apply');await settle();
  const dialog=f.host.querySelector('dialog');assert.equal(dialog.open,true);assert.match(f.host.innerHTML,/Starting the reviewed operation/);
  f.data.jobs=[{id:'pending-admission',kind:'nodes-update',name:'Review update',status:'running',stage:'checking-dependencies-before',startedAt:new Date(Date.now()-2000).toISOString(),output:'pip check <package>'}];
  f.operation={...stopped(),canApply:false,canReview:false,blocker:{kind:'management'}};
  const before=f.calls.filter(call=>call.path.includes('/jobs?')).length;await f.timers[0]();await settle();
  assert.equal(f.calls.filter(call=>call.path.includes('/jobs?')).length,before+1);assert.equal(f.host.querySelector('dialog'),dialog);
  const progress=f.host.querySelector('[data-cm-review-jobs]').cmJobsMarkup;
  assert.match(progress,/Checking dependencies before changes/);assert.match(progress,/pip check &lt;package&gt;/);assert.match(progress,/<progress/);assert.match(progress,/<details class="cm-job-log"[^>]* open>/);
  pending.resolve(structuredClone(f.data.jobs[0]));await settle();
  assert.equal(f.host.querySelector('dialog'),null);assert.match(f.host.innerHTML,/Review update/);assert.equal(f.calls.filter(call=>call.path.endsWith('/apply')).length,1);
});

test('reopening Updates restores active server progress before any slow installation inventory',async t=>{
  const f=fixture(t);await settle();
  f.data.jobs=[{id:'resume-live',kind:'core-update',name:'Existing core update',status:'running',stage:'checking-dependencies-after',startedAt:new Date(Date.now()-125400).toISOString(),output:'Verifying installed packages'}];
  f.operation={...stopped(),canApply:false,canReview:false,blocker:{kind:'management'}};
  const before=f.calls.length;f.ui.mount(f.host,{environmentId:'fixture',leaf:'updates'});await settle();
  assert.match(f.host.innerHTML,/Existing core update/);assert.match(f.host.innerHTML,/Comparing dependencies after changes/);assert.match(f.host.innerHTML,/Elapsed 2:0[56]/);assert.match(f.host.innerHTML,/Verifying installed packages/);
  assert.equal(f.calls.slice(before).filter(call=>call.path.includes('/management?')).length,0);assert.equal(f.calls.slice(before).some(call=>call.body),false);
  setLocale('ko');f.data.jobs[0].stage='updating-1-of-2';await f.timers.at(-1)();
  assert.match(f.host.querySelector('.cm-jobs-host').cmJobsMarkup,/패키지 업데이트 중 · 1\/2/);assert.match(f.host.querySelector('.cm-jobs-host').cmJobsMarkup,/경과 2:/);assert.doesNotMatch(f.host.querySelector('.cm-jobs-host').cmJobsMarkup,/comfyManager\./);
});

test('a failed live progress read retains the last stage and log, then clears its reconnect notice on recovery',async t=>{
  const f=fixture(t);await settle();
  await showJobs(f,[{id:'connection-live',kind:'core-update',name:'Current update',status:'running',stage:'updating-1-of-1',output:'Last confirmed command output'}]);
  f.respond.jobs=async()=>{throw new Error('Connection temporarily unavailable');};await f.timers[0]();
  let progress=f.host.querySelector('.cm-jobs-host').cmJobsMarkup;
  assert.match(progress,/Could not refresh update progress/);assert.match(progress,/Updating package 1 of 1/);assert.match(progress,/Last confirmed command output/);assert.match(progress,/<progress/);
  assert.equal(f.toasts.length,0,'background reconnection does not produce repeated toast errors');
  setLocale('ko');await f.timers[0]();progress=f.host.querySelector('.cm-jobs-host').cmJobsMarkup;assert.match(progress,/진행 상태를 가져오지 못해 다시 연결 중/);
  delete f.respond.jobs;f.data.jobs[0].stage='checking-dependencies-after';f.data.jobs[0].output+='\nFresh confirmed output';await f.timers[0]();
  progress=f.host.querySelector('.cm-jobs-host').cmJobsMarkup;assert.doesNotMatch(progress,/cm-job-connection|다시 연결 중/);assert.match(progress,/변경 후 의존성 비교 중/);assert.match(progress,/Fresh confirmed output/);
});

test('a late failed progress read from the previous environment cannot mark the newly opened update as disconnected',async t=>{
  const f=fixture(t);await settle();await showJobs(f,[{id:'old-live',kind:'nodes-update',name:'Old environment update',status:'running',stage:'updating-1-of-2',output:'Old output'}]);
  const pending=deferred();f.respond.jobs=()=>pending.promise;const oldPoll=f.timers[0]();
  delete f.respond.jobs;f.data.jobs=[{id:'new-live',kind:'core-update',name:'New environment update',status:'running',stage:'checking-dependencies-before',output:'New environment output'}];
  f.ui.mount(f.host,{environmentId:'new-environment',leaf:'updates'});await settle();
  pending.reject(new Error('Old environment disconnected'));await oldPoll;await settle();
  assert.match(f.host.innerHTML,/New environment update/);assert.match(f.host.innerHTML,/New environment output/);assert.doesNotMatch(f.host.innerHTML,/cm-job-connection|Reconnecting|Old environment update/);
  assert.doesNotMatch(f.host.querySelector('.cm-jobs-host').cmJobsMarkup,/cm-job-connection|Reconnecting/);
});

test('an older status poll cannot replace newer Refresh and Review readiness',async t=>{
  const f=fixture(t);await settle();const pending=deferred();f.respond.jobs=()=>pending.promise;
  const poll=f.timers[0]();f.operation=stopped();f.host.click('refresh');await settle();
  f.host.click('select-updates');f.host.click('batch-update');await settle();
  const dialog=f.host.querySelector('dialog');assert.equal(f.host.querySelector('[data-cm="apply"]').disabled,false);
  pending.resolve({jobs:[],operation:running()});await poll;await settle();
  assert.equal(f.host.querySelector('dialog'),dialog);
  assert.equal(f.host.querySelector('[data-cm="apply"]').disabled,false);
  assert.doesNotMatch(f.host.querySelector('[data-cm-readiness]').innerHTML,/stop ComfyUI/);
});

test('an older status poll cannot regress an applied operation or unlock its busy environment',async t=>{
  const f=fixture(t);await settle();f.operation=stopped();f.host.click('refresh');await settle();
  f.host.click('select-updates');f.host.click('batch-update');await settle();
  const pending=deferred();f.respond.jobs=()=>pending.promise;const poll=f.timers[0]();
  f.applyJob={id:'new-operation',kind:'nodes-update',name:'New operation',status:'running',canCancel:true,output:'new output'};
  f.operation={...stopped(),canApply:false,canReview:false,blocker:{kind:'management'}};
  f.host.click('apply');await settle();
  assert.match(f.host.innerHTML,/New operation/);assert.equal(f.host.querySelector('[data-cm="select-updates"]').disabled,true);
  pending.resolve({jobs:[],operation:stopped()});await poll;await settle();
  assert.equal(f.host.querySelector('[data-cm="select-updates"]').disabled,true);
  assert.match(f.host.querySelector('.cm-jobs-host').cmJobsMarkup,/New operation/);
  assert.equal(f.calls.filter(call=>call.path.endsWith('/apply')).length,1);
});

test('an older status poll cannot undo cancellation confirmed by an explicit action',async t=>{
  const f=fixture(t);await settle();
  f.data.jobs=[{id:'cancel-me',kind:'nodes-update',name:'Current update',status:'running',canCancel:true,output:'running output'}];
  f.host.click('refresh');await settle();const old=structuredClone(f.data.jobs),pending=deferred();let reads=0;
  f.respond.jobs=()=>++reads===1?pending.promise:structuredClone({jobs:f.data.jobs,operation:stopped()});
  const poll=f.timers[0]();f.host.click('cancel-job');await settle();
  assert.match(f.host.innerHTML,/Canceled/);assert.equal(f.host.querySelector('[data-cm="cancel-job"]'),null);
  pending.resolve({jobs:old,operation:running()});await poll;await settle();
  assert.match(f.host.querySelector('.cm-jobs-host').cmJobsMarkup,/Canceled/);
  assert.doesNotMatch(f.host.querySelector('.cm-jobs-host').cmJobsMarkup,/data-cm="cancel-job"|running output/);
});

test('a failed completion inventory refresh retries despite an unchanged terminal job status',async t=>{
  const f=fixture(t);await settle();
  f.data.jobs=[{id:'completed-operation',kind:'nodes-update',name:'Finished update',status:'running',output:''}];
  f.host.click('refresh');await settle();
  f.data.jobs[0].status='complete';f.respond.management=async()=>{throw new Error('Temporary inventory failure');};
  await f.timers[0]();await settle();
  assert.match(f.host.querySelector('.cm-jobs-host').cmJobsMarkup,/Complete/,'the result remains visible even if inventory fails');
  const requests=f.calls.filter(call=>call.path.includes('/management?')).length;
  f.data.check.rows=f.data.check.rows.map(row=>({...row,state:'current',availability:'current',canReview:false}));
  delete f.respond.management;await f.timers[0]();await settle();
  assert.equal(f.calls.filter(call=>call.path.includes('/management?')).length,requests+1);
  assert.equal(f.host.querySelector('[data-cm="select-updates"]').disabled,true);
  assert.match(f.host.innerHTML,/Available node updates \(0\)/);
  await f.timers[0]();assert.equal(f.calls.filter(call=>call.path.includes('/management?')).length,requests+1,'successful inventory clears the pending retry');
});

test('a delayed completion inventory read cannot replace a newer explicit Refresh',async t=>{
  const f=fixture(t);await settle();
  f.data.jobs=[{id:'finished',kind:'nodes-update',name:'Finished update',status:'running',output:''}];
  f.host.click('refresh');await settle();f.data.jobs[0].status='complete';
  const old=structuredClone({...f.data,operation:running()}),pending=deferred();f.respond.management=()=>pending.promise;
  const poll=f.timers[0]();await settle();
  f.data.check.rows=f.data.check.rows.map(row=>({...row,state:'current',availability:'current',canReview:false}));
  f.operation=stopped();delete f.respond.management;f.host.click('refresh');await settle();
  assert.match(f.host.innerHTML,/Available node updates \(0\)/);
  pending.resolve(old);await poll;await settle();
  assert.match(f.host.innerHTML,/Available node updates \(0\)/);
  assert.doesNotMatch(f.host.innerHTML,/stop ComfyUI in Launcher/);
});

test('a pending completion refresh is deferred while review is open and resumes after closing it',async t=>{
  const f=fixture(t);await settle();f.host.click('select-updates');f.host.click('batch-update');await settle();
  f.data.jobs=[{id:'elsewhere',kind:'node-disable',name:'Other completed action',status:'complete',output:''}];
  const before=f.calls.filter(call=>call.path.includes('/management?')).length;
  await f.timers[0]();await settle();assert.ok(f.host.querySelector('dialog'));
  assert.equal(f.calls.filter(call=>call.path.includes('/management?')).length,before);
  f.host.click('close-review');await f.timers[0]();await settle();
  assert.equal(f.calls.filter(call=>call.path.includes('/management?')).length,before+1);
});

test('old environment polling and inventory retries cannot change the newly mounted environment',async t=>{
  const f=fixture(t);await settle();const pending=deferred();f.respond.jobs=()=>pending.promise;const poll=f.timers[0]();
  f.data.check.rows=[];f.operation=stopped();delete f.respond.jobs;f.ui.mount(f.host,{environmentId:'new-environment',leaf:'updates'});await settle();
  const before=f.calls.length;
  pending.resolve({jobs:[{id:'old-job',kind:'nodes-update',name:'Wrong environment',status:'complete'}],operation:running()});await poll;await settle();
  assert.equal(f.calls.length,before,'an old completion must not queue a new environment inventory load');
  assert.doesNotMatch(f.host.innerHTML,/Wrong environment|stop ComfyUI in Launcher/);
  assert.match(f.host.innerHTML,/Available node updates \(0\)/);
});

test('Korean local-file and runtime guidance is complete and Custom Nodes retains its existing controls',async t=>{
  const f=fixture(t);await settle();setLocale('ko');f.host.click('refresh');await settle();
  assert.match(f.host.innerHTML,/설치 정보 새로고침/);assert.match(f.host.innerHTML,/Git에서 추적하지 않는 로컬 파일/);assert.match(f.host.innerHTML,/런처에서 ComfyUI를 중지/);assert.doesNotMatch(f.host.innerHTML,/comfyManager\./);
  f.ui.mount(f.host,{environmentId:'fixture',leaf:'custom-nodes'});await settle();
  assert.match(f.host.innerHTML,/class="cm-header"/);assert.match(f.host.innerHTML,/data-cm="mode"/);assert.match(f.host.innerHTML,/data-cm-search/);assert.match(f.host.innerHTML,/data-cm="disable"/);
});

const operationJob=(extra={})=>({id:'job-1',kind:'core-update',name:'Update ComfyUI',status:'complete',recovery:'retained',backup:'/fixture/recovery',output:'python -m pip check\nraw output',...extra});
const dependencyCheck=(extra={})=>({status:'passed',phase:'after',before:[],after:[],unchanged:[],introduced:[],resolved:[],...extra});
async function showJobs(f,jobs){f.data.jobs=jobs;f.host.click('refresh');await settle();return f.host.innerHTML;}
async function showResult(f,jobs){
  await showJobs(f,jobs.map(job=>({...job,status:'running'})));
  return showJobs(f,jobs);
}

test('a current successful operation retains dependency warnings while full output moves to Activity in both languages',async t=>{
  const f=fixture(t);await settle();
  const job=operationJob({dependencyCheck:dependencyCheck({status:'warning',before:['sam3 requires numpy<2'],after:['sam3 requires numpy<2'],unchanged:['sam3 requires numpy<2'],resolved:['older package conflict']})});
  let html=await showResult(f,[job]);
  assert.match(html,/Completed with existing warnings/);assert.match(html,/Unchanged existing conflicts \(1\)/);assert.match(html,/Resolved during this attempt \(1\)/);
  assert.match(html,/Workflow execution has not been tested/);assert.doesNotMatch(html,/Operation failed|Failure reason/);
  assert.match(html,/Full output and earlier results are available in Activity history/);
  assert.doesNotMatch(html,/cm-job-log|raw output/);
  setLocale('ko');html=await showJobs(f,[job]);
  assert.match(html,/완료 · 기존 경고 있음/);assert.match(html,/변경 없이 남아 있는 기존 충돌 \(1\)/);assert.match(html,/이번 시도에서 해결된 충돌 \(1\)/);
  assert.match(html,/전체 출력과 이전 결과는 활동 기록/);assert.doesNotMatch(html,/comfyManager\./);
});

test('new conflicts and restored state explain the actual failed operation with safely escaped records',async t=>{
  const f=fixture(t);await settle();
  const job=operationJob({status:'failed',recovery:'restored',stage:'restoring',errorCode:'dependency_conflicts',error:'Duplicate dependency error',dependencyCheck:dependencyCheck({status:'failed',introduced:['new-package requires <img src=x onerror=alert(1)>'],unchanged:['existing conflict']}),output:'<script>unsafe()</script>'});
  let html=await showResult(f,[job]);
  assert.match(html,/Operation failed/);assert.match(html,/New or changed conflicts \(1\)/);assert.match(html,/Restored the previous source and Python environment/);
  assert.doesNotMatch(html,/Duplicate dependency error|Stage: restoring|Stage: Restoring|<img|<script>/);
  assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/);assert.doesNotMatch(html,/unsafe\(\)/);
  assert.match(html,/<details class="cm-dependency-items" data-cm-detail="job-1:introduced" open>/);
  setLocale('ko');html=await showJobs(f,[job]);
  assert.match(html,/작업 실패/);assert.match(html,/새로 생기거나 달라진 충돌 \(1\)/);assert.match(html,/이전 상태로 복원했어요/);assert.doesNotMatch(html,/comfyManager\./);
});

test('incomplete verification does not claim successful comparison and recovery failures remain visible',async t=>{
  const f=fixture(t);await settle();
  const job=operationJob({status:'failed',recovery:'blocked',errorCode:'dependency_check_unverified',error:'Recovery needs attention: restore denied',dependencyCheck:dependencyCheck({status:'unverified',error:'Python timed out'})});
  let html=await showResult(f,[job]);
  assert.match(html,/Dependency verification incomplete/);assert.match(html,/Python timed out/);assert.match(html,/restore denied/);assert.match(html,/Recovery needs attention/);assert.doesNotMatch(html,/Dependency check passed/);
  setLocale('ko');html=await showJobs(f,[job]);assert.match(html,/의존성 검증을 완료하지 못했어요/);assert.match(html,/복구에 확인이 필요/);assert.doesNotMatch(html,/comfyManager\./);
});

test('baseline-only results never claim unchanged conflicts or a passed final comparison when installation fails',async t=>{
  const f=fixture(t);await settle();
  for(const baselineStatus of ['passed','warning']){
    const html=await showResult(f,[operationJob({status:'failed',error:'Package installation failed: wheel unavailable',recovery:'restored',dependencyCheck:dependencyCheck({phase:'before',status:baselineStatus,before:baselineStatus==='warning'?['sam3 requires numpy<2']:[]})})]);
    assert.match(html,/Dependency baseline recorded/);assert.match(html,/comparison with the updated environment has not completed/);assert.match(html,/wheel unavailable/);
    assert.doesNotMatch(html,/No new dependency conflicts|are unchanged|Unchanged existing conflicts|Dependency check passed/);
    if(baselineStatus==='warning')assert.match(html,/Conflicts recorded before changes \(1\)/);
  }
  let html=await showJobs(f,[operationJob({status:'failed',recovery:'not-needed',errorCode:'dependency_check_unverified',dependencyCheck:dependencyCheck({phase:'before',status:'unverified',error:'No module named pip'})})]);
  assert.match(html,/No package or source changes were applied/);assert.match(html,/installation and source updates did not proceed/);assert.doesNotMatch(html,/Restored the previous/);
  setLocale('ko');html=await showJobs(f,f.data.jobs);assert.match(html,/환경을 복구할 필요가 없었어요/);assert.doesNotMatch(html,/comfyManager\./);
});

test('a current legacy failure retains its error without fabricating a previous dependency state or duplicating saved output',async t=>{
  const f=fixture(t);await settle();
  const job=operationJob({status:'failed',recovery:'restored',error:'Command exited with code 1',output:'sam3 requires numpy<2'});
  let html=await showResult(f,[job]);
  assert.match(html,/Command exited with code 1/);assert.match(html,/no dependency comparison record/);assert.match(html,/cannot tell us whether a conflict existed before/);assert.doesNotMatch(html,/Existing dependency conflicts remain|New or changed dependency conflicts|cm-dependency-result/);
  assert.doesNotMatch(html,/sam3 requires numpy/);assert.match(html,/Its output is available in Activity history/);
  setLocale('ko');html=await showJobs(f,[job]);assert.match(html,/이 작업에는 의존성 비교 기록이 없어요/);assert.match(html,/실패 원인/);assert.doesNotMatch(html,/comfyManager\./);
});

test('job stages are localized and polling keeps expanded command logs and their scroll position',async t=>{
  const f=fixture(t);await settle();
  const job=operationJob({status:'running',stage:'updating-2-of-4',recovery:'preparing',dependencyCheck:dependencyCheck({phase:'before'})});
  let html=await showJobs(f,[job]);assert.match(html,/Updating package 2 of 4/);assert.match(html,/Preparing recovery files/);
  const container=f.host.querySelector('.cm-jobs-host');container.details=f.host.details;container.logs=f.host.logs;
  container.details.find(item=>item.dataset.cmDetail==='job-1:log').open=true;container.logs[0].scrollTop=95;
  const writes=container.writes;await f.timers[0]();assert.equal(container.writes,writes,'unchanged polling keeps the existing log DOM');
  f.data.jobs[0].output+='\nnext command';await f.timers[0]();
  assert.equal(container.details.find(item=>item.dataset.cmDetail==='job-1:log').open,true);assert.equal(container.logs[0].scrollTop,95);
  setLocale('ko');html=await showJobs(f,[{...job,stage:'checking-dependencies-after'}]);assert.match(html,/변경 후 의존성 비교 중/);assert.doesNotMatch(html,/comfyManager\./);
});

test('past failures stay in Activity, current failure is dismissible, and another environment does not inherit it',async t=>{
  const f=fixture(t);await settle();
  await showJobs(f,[operationJob({status:'failed',error:'Install failed'})]);
  assert.doesNotMatch(f.host.innerHTML,/Install failed|cm-current-operation|cm-history/);
  await showResult(f,[operationJob({status:'failed',error:'Install failed'})]);
  assert.match(f.host.innerHTML,/Install failed|Operation result/);
  f.host.click('close-result');await f.timers[0]();await settle();
  assert.doesNotMatch(f.host.innerHTML,/Install failed|cm-current-operation/);
  await showResult(f,[operationJob({status:'failed',error:'Install failed'})]);
  f.ui.mount(f.host,{environmentId:'other',leaf:'updates'});await settle();
  assert.doesNotMatch(f.host.innerHTML,/Install failed|cm-current-operation/);
  assert.match(f.host.innerHTML,/href="#activity\/all\?domain=comfy&amp;scope=comfy-updates"/);
});

test('interrupted dependency checks display incomplete verification and unconfirmed recovery rather than active progress',async t=>{
  const f=fixture(t);await settle();
  const job=operationJob({status:'interrupted',stage:'checking-dependencies-after',recovery:'preparing',dependencyCheck:dependencyCheck({status:'checking',before:['old conflict']})});
  let html=await showResult(f,[job]);
  assert.match(html,/Dependency verification incomplete/);assert.match(html,/Conflicts recorded before changes \(1\)/);assert.match(html,/before its recovery status was confirmed/);
  assert.doesNotMatch(html,/Comparing dependencies after changes|Preparing recovery files|No new dependency conflicts|are unchanged/);
  setLocale('ko');html=await showJobs(f,[job]);assert.match(html,/의존성 검증을 완료하지 못했어요/);assert.match(html,/복구 상태를 확인하기 전에 작업이 끝났어요/);assert.doesNotMatch(html,/comfyManager\./);
});

test('additional local files do not become source-change warnings or enter Needs review',()=>{
  const filesOnly=node('Cache only',{dirty:true,trackedDirty:false,trackedChanges:[],untrackedChanges:['?? __pycache__/','?? build/']});
  const modified=node('Edited',{dirty:true,trackedDirty:true,trackedChanges:[' M node.py'],untrackedChanges:[]});
  const unknown=node('Legacy',{dirty:true});
  const conflict=node('Duplicate',{conflict:true});
  assert.equal(comfyNodeFileState(filesOnly).modified,false);assert.equal(comfyNodeFileState(filesOnly).unclassified,false);
  assert.deepEqual(filterComfyPackages([filesOnly,modified,unknown,conflict], '', 'reviewStatus').map(item=>item.id),['Edited','Legacy','Duplicate']);
  assert.equal(comfyNodeFileState({dirty:true,changes:['?? personal.txt']}).unclassified,false);
  assert.equal(comfyNodeFileState({dirty:true,changes:['?? personal.txt'],changesTruncated:true}).unclassified,true);
});

test('installed nodes explain enabled status and distinguish modified sources from additional files in both languages',async t=>{
  const f=fixture(t,{leaf:'custom-nodes'});await settle();
  f.data.nodes=[node('Cache only',{dirty:true,trackedDirty:false,trackedChanges:[],untrackedChanges:['?? __pycache__/','?? build/']})];
  f.host.click('refresh');await settle();
  let html=f.host.innerHTML;
  assert.match(html,/Additional local files/);assert.match(html,/Additional files only/);assert.match(html,/does not confirm that the node loaded successfully/);
  assert.doesNotMatch(html,/cm-node-flag-warning|>!<|Modified source files/);
  assert.match(html,/Local files to preserve \(2\)/);assert.match(html,/Their presence alone does not indicate a broken node/);
  f.data.nodes=[node('Edited',{dirty:true,trackedDirty:true,trackedChanges:[' M node.py'],untrackedChanges:['?? personal.txt']})];
  f.host.click('refresh');await settle();html=f.host.innerHTML;
  assert.match(html,/cm-node-flag-warning[^>]*>Modified source files/);assert.match(html,/not a load-error diagnosis/);assert.match(html,/Modified tracked source files/);
  setLocale('ko');f.host.click('refresh');await settle();html=f.host.innerHTML;
  assert.match(html,/소스 파일 변경/);assert.match(html,/정상 로드됐다는 뜻은 아니에요/);assert.doesNotMatch(html,/comfyManager\./);
});

test('feature screens link to their Activity scope instead of duplicating terminal operations or output',async t=>{
  const f=fixture(t,{leaf:'custom-nodes'});await settle();
  const all=[operationJob({id:'core',name:'Core update log',output:'CORE OUTPUT'}),operationJob({id:'batch',kind:'nodes-update',name:'Batch update log',status:'failed',output:'BATCH OUTPUT'}),operationJob({id:'install',kind:'node-registry-install',name:'Installed node',output:'INSTALL OUTPUT'}),operationJob({id:'disable',kind:'node-disable',name:'Disabled node'}),operationJob({id:'other',kind:'future-operation',name:'Unknown action'}),operationJob({id:'console',kind:'console',name:'Console output'})];
  all.push(operationJob({id:'diagnostic',kind:'diagnostic',name:'Legacy diagnostic'}),operationJob({id:'legacy-install',kind:'install',name:'Legacy install'}));
  let html=await showJobs(f,all);
  assert.match(html,/href="#activity\/all\?domain=comfy&amp;scope=comfy-nodes"/);
  assert.doesNotMatch(html,/cm-history|cm-job-log|CORE OUTPUT|BATCH OUTPUT|INSTALL OUTPUT|Legacy diagnostic|Legacy install|Unknown action|Core update log|Batch update log|Console output/);
  f.ui.mount(f.host,{environmentId:'fixture',leaf:'updates'});await settle();html=f.host.innerHTML;
  assert.match(html,/href="#activity\/all\?domain=comfy&amp;scope=comfy-updates"/);
  assert.doesNotMatch(html,/cm-history|cm-job-log|CORE OUTPUT|BATCH OUTPUT|INSTALL OUTPUT|Unknown action|Node management history/);
  f.ui.mount(f.host,{environmentId:'fixture',leaf:'custom-nodes'});await settle();html=await showJobs(f,all.slice(0,2));
  assert.doesNotMatch(html,/cm-history|cm-job-log|CORE OUTPUT|BATCH OUTPUT/);
  setLocale('ko');f.host.click('refresh');await settle();assert.match(f.host.innerHTML,/>활동 기록<\/a>/);assert.doesNotMatch(f.host.innerHTML,/comfyManager\./);
});

test('removed packages retain a reviewed recovery action without exposing a terminal job history',async t=>{
  const f=fixture(t,{leaf:'custom-nodes'});await settle();
  let html=await showJobs(f,[operationJob({id:'removal',kind:'node-remove',name:'Recoverable node',backup:'/fixture/backup/node',output:'REMOVAL LOG'}),operationJob({id:'old-removal',kind:'node-remove',name:'Already restored',backup:'/fixture/backup/old'}),operationJob({id:'restoration',kind:'node-restore',name:'Already restored',target:'/fixture/backup/old'})]);
  assert.match(html,/Recoverable packages \(1\)/);assert.match(html,/Recoverable node/);
  assert.doesNotMatch(html,/Already restored|REMOVAL LOG|cm-history|cm-job-log/);
  f.host.click('restore');await settle();
  assert.deepEqual(f.calls.find(call=>call.path.endsWith('/review')).body,{kind:'node-restore',jobId:'removal',runInstallScript:false});
  assert.ok(!f.calls.some(call=>call.path.endsWith('/apply')),'restoration still requires review and explicit apply');
});

test('an operation that finishes before the first poll still shows its immediate result after Apply',async t=>{
  const f=fixture(t);await settle();f.operation=stopped();f.host.click('refresh');await settle();
  f.applyJob=operationJob({id:'fast-operation',kind:'nodes-update',status:'failed',error:'Fast install failure',output:'PAST RAW OUTPUT'});
  f.host.click('select-updates');f.host.click('batch-update');await settle();f.host.click('apply');await settle();
  assert.match(f.host.innerHTML,/Fast install failure/);assert.match(f.host.innerHTML,/Operation result/);assert.doesNotMatch(f.host.innerHTML,/PAST RAW OUTPUT|cm-job-log/);
  f.host.click('close-result');f.host.click('refresh');await settle();
  assert.doesNotMatch(f.host.innerHTML,/Fast install failure|cm-current-operation/);
});

test('live output and cancellation remain available but only the latest observed result stays on the feature screen',async t=>{
  const f=fixture(t);await settle();
  const older=operationJob({id:'older',name:'Previous attempt',status:'complete'});
  await showResult(f,[older]);
  const running=operationJob({id:'live',name:'Current attempt',status:'running',canCancel:true,output:'LIVE COMMAND OUTPUT'});
  await showJobs(f,[older,running]);
  assert.match(f.host.innerHTML,/Current attempt/);assert.match(f.host.innerHTML,/LIVE COMMAND OUTPUT/);
  assert.doesNotMatch(f.host.innerHTML,/Previous attempt/);
  f.host.click('cancel-job');await settle();
  assert.deepEqual(f.calls.find(call=>call.path.endsWith('/cancel-job')).body,{jobId:'live'});
  f.host.click('refresh');await settle();
  assert.match(f.host.innerHTML,/Current attempt/);assert.match(f.host.innerHTML,/Canceled/);
  assert.doesNotMatch(f.host.innerHTML,/Previous attempt|LIVE COMMAND OUTPUT|cm-job-log/);
  f.host.click('close-result');f.host.click('refresh');await settle();
  assert.doesNotMatch(f.host.innerHTML,/Current attempt|Previous attempt|cm-current-operation/);
});

test('an active update links to Updates instead of duplicating its log in Custom Nodes',async t=>{
  const f=fixture(t,{leaf:'custom-nodes'});await settle();
  await showJobs(f,[operationJob({kind:'git-update',status:'running',output:'PRIVATE UPDATE LOG'})]);
  assert.match(f.host.innerHTML,/An update is in progress/);assert.doesNotMatch(f.host.innerHTML,/PRIVATE UPDATE LOG|cm-job-log|cm-history/);
  f.host.click('go-updates');assert.deepEqual(f.routes,[['comfy','updates']]);
  f.data.jobs[0].status='complete';await f.timers[0]();await settle();
  assert.doesNotMatch(f.host.innerHTML,/An update is in progress|PRIVATE UPDATE LOG|cm-history/);
});

test('applying a node update from Custom Nodes opens its progress in Updates',async t=>{
  const f=fixture(t,{leaf:'custom-nodes'});await settle();f.operation=stopped();f.host.click('refresh');await settle();
  f.host.click('update');await settle();f.host.click('apply');await settle();
  assert.deepEqual(f.routes,[['comfy','updates']]);
});

const publishedNode={id:'example-deck',name:'Example Deck',description:'Published example package',publisher:{id:'publisher-one',name:'Publisher One'},repository:'https://github.com/publisher-one/ExampleDeck'};
const publishedVersion={version:'1.0.0',status:'NodeVersionStatusActive',dependencies:[]};
async function openRegistryPackage(t){
  const f=fixture(t,{leaf:'custom-nodes'});await settle();f.host.click('mode');
  f.registryApi=async path=>path.endsWith('/registry')?{nodes:[publishedNode]}:path.endsWith('/versions')?{node:publishedNode,versions:[publishedVersion]}:{version:publishedVersion,includedNodes:[]};
  f.submit('search',{query:'Example'});await settle();f.host.click('registry-detail');await settle();
  assert.match(f.host.innerHTML,/data-cm="registry-install"/);return f;
}

test('new Registry search immediately clears old selected package and reports a genuine empty result',async t=>{
  const f=await openRegistryPackage(t);let finish;
  f.registryApi=()=>new Promise(resolve=>{finish=resolve;});
  f.submit('search',{query:'missing-publisher'});
  assert.match(f.host.innerHTML,/Searching Comfy Registry for “missing-publisher”/);
  assert.doesNotMatch(f.host.innerHTML,/Example Deck|publisher-one|data-cm="registry-install"|name="version"/);
  finish({nodes:[]});await settle();
  assert.match(f.host.innerHTML,/No published Registry packages found for “missing-publisher”/);
  assert.match(f.host.innerHTML,/GitHub repository may exist without a Registry listing/);
  assert.doesNotMatch(f.host.innerHTML,/Example Deck|data-cm="registry-install"|data-cm="registry-detail"/);
});

test('failed Registry search cannot retain a previous install target and a successful retry shows publisher identity',async t=>{
  const f=await openRegistryPackage(t);
  f.registryApi=async()=>{throw new Error('Registry unavailable');};f.submit('search',{query:'missing'});await settle();
  assert.match(f.host.innerHTML,/Registry unavailable/);assert.match(f.host.innerHTML,/Could not complete the Registry search for “missing”/);
  assert.doesNotMatch(f.host.innerHTML,/Example Deck|data-cm="registry-install"/);
  f.registryApi=async()=>({nodes:[{...publishedNode,publisher:{name:'Publisher <script>',id:'author'},repository:'https://github.com/author/UniqueRepository'}]});
  setLocale('ko');f.submit('search',{query:'UniqueRepository'});await settle();
  assert.match(f.host.innerHTML,/레지스트리 검색 결과 1개/);assert.match(f.host.innerHTML,/Publisher &lt;script&gt; \(author\)/);
  assert.match(f.host.innerHTML,/github.com\/author\/UniqueRepository/);assert.doesNotMatch(f.host.innerHTML,/Registry unavailable|<script>|comfyManager\./);
});

test('changing the selected Registry package clears its old version even when the new detail request fails',async t=>{
  const f=await openRegistryPackage(t);let reject;
  f.registryApi=()=>new Promise((resolve,fail)=>{reject=fail;});
  const target=f.host.querySelector('[data-cm="registry-detail"]');target.dataset.value='other-node';f.host.fire('click',target);
  assert.doesNotMatch(f.host.innerHTML,/cm-registry-detail|data-cm="registry-install"/);
  reject(new Error('Package unavailable'));await settle();
  assert.match(f.host.innerHTML,/Package unavailable/);assert.doesNotMatch(f.host.innerHTML,/cm-registry-detail|data-cm="registry-install"/);
});

test('Registry request from a previous mounted environment cannot overwrite a newer search',async t=>{
  const f=fixture(t,{leaf:'custom-nodes'});await settle();f.host.click('mode');let finish;
  f.registryApi=()=>new Promise(resolve=>{finish=resolve;});f.submit('search',{query:'old-search'});
  f.ui.mount(f.host,{environmentId:'second',leaf:'custom-nodes'});await settle();f.host.click('mode');
  f.registryApi=async()=>({nodes:[]});f.submit('search',{query:'new-search'});await settle();
  finish({nodes:[publishedNode]});await settle();
  assert.match(f.host.innerHTML,/No published Registry packages found for “new-search”/);
  assert.doesNotMatch(f.host.innerHTML,/old-search|Example Deck|data-cm="registry-install"/);
});

async function openSource(t,source='git',options={}) {
  const f=fixture(t,{leaf:'custom-nodes',...options});await settle();f.host.click('mode');
  const target=f.host.querySelector('[data-cm="source"]');target.dataset.value=source;f.host.fire('click',target);
  f.input=(key,value)=>f.host.fire('input',{dataset:{cmInstallField:key},value,matches:()=>false});
  return f;
}

test('Git URL previews the detected destination without replacing the input and reviews without a mandatory name',async t=>{
  const f=await openSource(t);const writes=f.host.writes;
  assert.match(f.host.innerHTML,/<details class="cm-install-advanced" data-cm-install-advanced\s*>/);
  assert.doesNotMatch(f.host.innerHTML,/<input name="name"[^>]*required/);
  assert.equal(f.host.querySelector('[data-cm-install-submit]').disabled,true);
  f.input('source','https://github.com/example/MyNode.git');
  assert.equal(f.host.writes,writes,'typing leaves the source input and caret intact');
  assert.match(f.host.querySelector('[data-cm-install-destination]').innerHTML,/\/fixture\/custom_nodes\/MyNode/);
  assert.equal(f.host.querySelector('[data-cm-install-submit]').disabled,false);
  f.submit('node-git-install',{repository:'https://github.com/example/MyNode.git',name:''});await settle();
  const call=f.calls.find(call=>call.path.endsWith('/review'));
  assert.equal(call.body.repository,'https://github.com/example/MyNode.git');
  assert.equal(Object.hasOwn(call.body,'name'),false);
});

test('disabled-name collision blocks a review, and a deliberate override can select a free destination',async t=>{
  const f=await openSource(t);f.data.nodes.push(node('MyNode.disabled',{path:'/fixture/custom_nodes/MyNode.disabled'}));
  f.host.click('refresh');await settle();f.input('source','https://github.com/example/MyNode');
  assert.equal(f.host.querySelector('[data-cm-install-submit]').disabled,true);
  f.submit('node-git-install',{repository:'https://github.com/example/MyNode',name:''});await settle();
  assert.equal(f.calls.filter(call=>call.path.endsWith('/review')).length,0);
  f.input('name','MyNode-dev');assert.equal(f.host.querySelector('[data-cm-install-submit]').disabled,false);
  f.reviewError='Repository unavailable';f.submit('node-git-install',{repository:'https://github.com/example/MyNode',name:'MyNode-dev'});await settle();
  assert.match(f.host.innerHTML,/value="https:\/\/github.com\/example\/MyNode"/);
  assert.match(f.host.innerHTML,/value="MyNode-dev"/);
});

test('local Browse keeps the old path on cancel and infers the chosen source folder name',async t=>{
  const requests=[];let selected=null;
  const f=await openSource(t,'local',{chooseFolder:async options=>{requests.push(options);return selected;}});
  f.input('source','/saved/MyNode');f.host.click('browse-source');await settle();
  assert.equal(requests[0].initialPath,'/saved/MyNode');assert.equal(requests[0].signal.aborted,false);
  assert.match(f.host.innerHTML,/value="\/saved\/MyNode"/);
  selected='/development/Another Node';f.host.click('browse-source');await settle();
  assert.match(f.host.innerHTML,/\/fixture\/custom_nodes\/Another Node/);
  f.submit('node-local-install',{source:selected,name:''});await settle();
  const call=f.calls.find(call=>call.path.endsWith('/review'));assert.equal(call.body.source,selected);assert.equal(Object.hasOwn(call.body,'name'),false);
});

test('changing the registered environment aborts the picker and ignores its late result',async t=>{
  let finish,signal;
  const f=await openSource(t,'local',{chooseFolder:options=>{signal=options.signal;return new Promise(resolve=>{finish=resolve;});}});
  f.host.click('browse-source');await settle();
  f.data.root='/SecondComfy';f.ui.mount(f.host,{environmentId:'second',leaf:'custom-nodes'});await settle();
  assert.equal(signal.aborted,true);f.host.click('mode');finish('/old/Node');await settle();
  assert.doesNotMatch(f.host.innerHTML,/\/old\/Node/);assert.match(f.host.innerHTML,/\/SecondComfy\/custom_nodes/);
  f.input('source','/new/Node');assert.match(f.host.querySelector('[data-cm-install-destination]').innerHTML,/\/SecondComfy\/custom_nodes\/Node/);
});
