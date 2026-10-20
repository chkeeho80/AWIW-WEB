import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createComfyLauncher, cleanComfyOutput, classifyComfyOutput, formatComfyLogLines, formatComfyLogEntries } from '../src/comfy-launcher.js';
import { setLocale } from '../src/i18n.js';
const defaults=()=>({memory:'automatic',manager:'disabled',attention:'automatic',disableSmartMemory:false,outputDirectory:'',modelsDirectory:'',extraModelPathsConfigs:[],advancedArguments:''});
const options=()=>({config:defaults(),presets:[{id:'default',name:'ComfyUI defaults',builtin:true,config:defaults()},{id:'saved',name:'My preset',config:{...defaults(),memory:'cpu'}}],selectedPresetId:'default',defaultPresetId:'default',modelPaths:{defaultModelsDirectory:'C:/ComfyUI/models',automaticConfigs:[],configs:[]},capabilities:{known:true,flags:['--cpu','--disable-smart-memory'],memory:[{id:'automatic',available:true},{id:'cpu',available:true},{id:'high_vram',available:false}],manager:[{id:'disabled',available:true}],attention:[{id:'automatic',available:true},{id:'sage',available:false}]}});
const snapshot=()=>({runtime:{state:'stopped',owned:false},history:[],logs:{entries:[],runId:'',path:''}});
class Host {
 handlers=new Map();innerHTML='';isConnected=false;parts=new Map();
 addEventListener(type,handler,{signal}={}){const handlers=this.handlers.get(type)||new Set();handlers.add(handler);this.handlers.set(type,handlers);signal?.addEventListener('abort',()=>handlers.delete(handler),{once:true});}
 fire(type,target){for(const handler of this.handlers.get(type)||[])handler({target,preventDefault(){}});}
 click(action,value=''){const target={dataset:{clAction:action,value},disabled:false,closest:()=>target};this.fire('click',target);}
 input(key,value){this.fire('input',{dataset:{clField:key},value});}
 change(dataset,value,checked){this.fire('change',{dataset,value,checked});}
 querySelector(selector){return this.parts.get(selector)||null;}
}
async function settle(){for(let i=0;i<12;i++)await tick();}
function fixture(t){setLocale('en');const f={host:new Host(),env:{id:'env'},calls:[],options:options(),snapshot:snapshot(),confirmResult:true,confirmations:[],copied:[],notifications:[],changes:[],folderRequests:[],selectedFolder:null,environmentMarkup:''};
 f.ui=createComfyLauncher({getEnvironment:()=>f.env,renderEnvironment:()=>f.environmentMarkup,confirm:message=>{f.confirmations.push(message);return f.confirmResult;},clipboard:async value=>{if(f.clipboardHandler)return f.clipboardHandler(value);f.copied.push(value);},toast:(message,options)=>f.notifications.push({message,...options}),onChange:value=>f.changes.push(value),chooseFolder:async options=>{f.folderRequests.push(options);return f.selectedFolder;},api:async(path,body)=>{f.calls.push({path,body});if(f.handler){const result=await f.handler(path,body);if(result!==undefined)return result;}if(f.error)throw new Error(f.error);if(path.includes('launch-options/preview'))return{config:structuredClone(body.config),command:['python','main.py','--cpu'],warnings:[]};if(path.includes('launch-options/presets')){const id=body.id||'new';f.options={...f.options,selectedPresetId:id,config:body.config||f.options.presets.find(row=>row.id===id)?.config||defaults()};return structuredClone(f.options);}if(path.endsWith('launch-options/model-paths'))return{path:'C:/awiw/config.yaml',categories:['loras'],completeRootMapping:true};if(path.endsWith('launch-options/import-script'))return{config:{...defaults(),memory:'cpu'},command:['python','main.py','--cpu'],warnings:['Literal options only']};if(path.endsWith('launch-options'))return structuredClone(f.options);if(path.endsWith('runtime/start')||path.endsWith('runtime/restart')){f.snapshot={...f.snapshot,runtime:{state:'starting',owned:true,id:'run-1'}};return structuredClone(f.snapshot);}if(path.endsWith('runtime/stop')){f.snapshot={...f.snapshot,runtime:{state:'stopped',owned:false,id:'run-1'}};return structuredClone(f.snapshot);}return structuredClone(f.snapshot);}});
 f.ui.mount(f.host);t.after(()=>{f.ui.unmount();setLocale('en');});return f;
}
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
const logSnapshot=(runId,text,state='stopped')=>({runtime:{state,owned:state!=='stopped'},history:['run-a','run-b'].map(id=>({id,startedAt:'2026-09-24T00:00:00Z',state:'stopped'})),logs:{runId,path:'C:/awiw/'+runId+'.log',entries:[{seq:1,at:'2026-09-24T00:00:00Z',stream:'stdout',text}]}});

function managedSage(f, status='unverified') {
 const capabilities=f.options.capabilities;
 capabilities.dependencyCheck='sage-managed-receipt';capabilities.flags.push('--use-sage-attention');
 Object.assign(capabilities.attention.find(item=>item.id==='sage'),{available:status==='ready',flagSupported:true,dependencyReady:status==='ready'});
 capabilities.accelerators={sage:{status,version:status==='ready'?'2.2.0+cu130torch2.11':null,validation:status==='ready'?{scope:'gpu-kernel-and-sdpa-reference',cases:8,generationValidated:false}:null}};
 f.ui.unmount();f.ui.mount(f.host);
}

test('built-in Sage distinguishes package/GPU setup from an unsupported CLI option in English and Korean',async t=>{
 const f=fixture(t);managedSage(f);await settle();
 let html=f.ui.render(),option=html.match(/<option value="sage"[^>]*>[\s\S]*?<\/option>/)?.[0];
 assert.match(option,/disabled/);assert.match(option,/SageAttention 2 · Installation \/ GPU check required/);
 assert.doesNotMatch(option,/Not declared/);assert.match(html,/data-cl-sage-status>SageAttention 2 needs installation and GPU verification/);
 assert.match(html,/SageAttention is checked against its installed packages and GPU verification/);
 setLocale('ko');html=f.ui.render();option=html.match(/<option value="sage"[^>]*>[\s\S]*?<\/option>/)?.[0];
 assert.match(option,/설치 \/ GPU 확인 필요/);assert.doesNotMatch(option,/이 설치 버전에서 지원되지 않음/);
 assert.match(html,/이 내장 환경에서 SageAttention 2 설치와 GPU 동작 확인이 필요해요/);
});

test('verified Sage shows its actual version and GPU check without claiming a model generation test',async t=>{
 const f=fixture(t);managedSage(f,'ready');await settle();
 let html=f.ui.render(),option=html.match(/<option value="sage"[^>]*>[\s\S]*?<\/option>/)?.[0];
 assert.doesNotMatch(option,/disabled|check required/);assert.match(html,/SageAttention 2\.2\.0\+cu130torch2\.11 · GPU kernel check passed/);
 setLocale('ko');html=f.ui.render();assert.match(html,/SageAttention 2\.2\.0\+cu130torch2\.11 · GPU 커널 검증 완료/);
 assert.doesNotMatch(html.match(/data-cl-sage-status>([^<]*)<\/p>/)?.[1]||'',/generation.*passed|생성.*검증 완료/);
});

test('Sage setup progress and failure remain distinct while explaining that standard attention can run',async t=>{
 for(const [status,english,korean] of [
  ['running',/being installed and checked on your GPU/,/설치하고 GPU 동작을 확인하고 있어요/],
  ['failed',/installation or GPU verification did not pass/,/설치 또는 GPU 검증이 완료되지 않았어요/],
  ['unsupported',/unavailable for this runtime or GPU/,/이 실행 환경 또는 GPU에서는/],
 ])await t.test(status,async t=>{
  const f=fixture(t);managedSage(f,status);await settle();assert.match(f.ui.render(),english);assert.match(f.ui.render(),status==='running'?/Standard attention will be available when setup finishes/:/standard attention remains available/i);
  setLocale('ko');assert.match(f.ui.render(),korean);assert.match(f.ui.render(),status==='running'?/설치가 끝나면 기본 어텐션으로 실행할 수 있어요/:/기본 어텐션으로 실행할 수 있어요/);
 });
});

test('external Sage missing flags retain the existing unsupported-option description',async t=>{
 const f=fixture(t);await settle();
 assert.match(f.ui.render(),/<option value="sage"[^>]*disabled>Sage Attention · Not declared by this installation<\/option>/);
 assert.doesNotMatch(f.ui.render(),/data-cl-sage-status|Installation \/ GPU check required/);
});

test('a late Sage capability read cannot affect a remounted or newly selected environment',async t=>{
 const f=fixture(t);managedSage(f);await settle();const stale=deferred();
 f.handler=path=>path==='/environments/env/launch-options'?stale.promise:undefined;
 const pending=f.ui.refresh();await settle();f.ui.unmount();f.env={id:'other'};f.options=options();f.ui.mount(f.host);await settle();
 const before=f.ui.render();const old=structuredClone(options());old.capabilities={...old.capabilities,dependencyCheck:'sage-managed-receipt',accelerators:{sage:{status:'ready',version:'STALE_SAGE_VERSION'}},attention:[{id:'automatic',available:true},{id:'sage',available:true,flagSupported:true,dependencyReady:true}]};
 stale.resolve(old);await pending;await settle();assert.equal(f.ui.render(),before);assert.doesNotMatch(f.ui.render(),/STALE_SAGE_VERSION|GPU kernel check passed/);
 assert.equal(f.calls.filter(call=>call.path==='/environments/other/launch-options').length,1);
});

test('manual capability refresh joining a poll still rereads options without discarding draft fields',async t=>{
 const f=fixture(t);await settle();const old=deferred();let held=false;
 f.host.input('presetName','My unsaved preset');f.host.input('advancedArguments','--reserve-vram 2');
 f.handler=path=>{if(path.endsWith('/runtime')&&!held){held=true;return old.promise;}};
 const before=f.calls.filter(call=>call.path.endsWith('/launch-options')).length,pending=f.ui.refresh();await settle();f.host.click('refresh');await settle();
 old.resolve(snapshot());await pending;await settle();
 assert.equal(f.calls.filter(call=>call.path.endsWith('/launch-options')).length,before+1);
 assert.match(f.ui.render(),/value="My unsaved preset"/);assert.match(f.ui.render(),/value="--reserve-vram 2"/);
});

test('launcher preset save confirms only after persistence and keeps rejected changes editable',async t=>{
 const f=fixture(t);await settle();f.host.input('presetName','Kept preset');f.host.change({clField:'memory'},'cpu');
 const pending=deferred();f.handler=path=>path.endsWith('/launch-options/presets')?pending.promise:undefined;
 f.host.click('save-as');await settle();assert.deepEqual(f.notifications,[]);
 pending.resolve({...structuredClone(f.options),config:{...defaults(),memory:'cpu'}});await settle();
 assert.deepEqual(f.notifications,[{message:'Preset saved',kind:'success'}]);
 f.notifications.length=0;f.host.input('presetName','Unsent preset');f.handler=path=>{if(path.endsWith('/launch-options/presets'))throw new Error('Preset storage unavailable');};
 f.host.click('save-as');await settle();assert.deepEqual(f.notifications,[{message:'Preset storage unavailable',kind:'error'}]);
 assert.match(f.ui.render(),/role="alert">Preset storage unavailable/);assert.match(f.ui.render(),/value="Unsent preset"/);
});

test('launcher preset remove and default confirmations describe the completed action',async t=>{
 const f=fixture(t);await settle();f.host.change({clPreset:''},'saved');await settle();assert.deepEqual(f.notifications,[]);
 f.host.click('set-default');await settle();assert.deepEqual(f.notifications,[{message:'Default preset set.',kind:'success'}]);
 f.notifications.length=0;f.host.click('delete');await settle();assert.deepEqual(f.notifications,[{message:'Preset removed.',kind:'success'}]);
 setLocale('ko');f.notifications.length=0;f.host.click('set-default');await settle();assert.deepEqual(f.notifications,[{message:'기본 프리셋을 설정했습니다.',kind:'success'}]);
 f.notifications.length=0;f.host.click('delete');await settle();assert.deepEqual(f.notifications,[{message:'프리셋을 제거했습니다.',kind:'success'}]);
});

test('a late preset save cannot notify or replace the newly mounted environment settings',async t=>{
 const f=fixture(t);await settle();const pending=deferred();
 f.handler=path=>path==='/environments/env/launch-options/presets'?pending.promise:undefined;
 f.host.click('save-as');await settle();f.ui.unmount();f.env={id:'other'};f.ui.mount(f.host);await settle();
 pending.resolve({...structuredClone(f.options),config:{...defaults(),memory:'cpu'},selectedPresetId:'saved'});await settle();
 assert.deepEqual(f.notifications,[]);assert.match(f.ui.render(),/value="automatic" selected/);assert.doesNotMatch(f.ui.render(),/value="cpu" selected/);
});

test('launcher log copy waits for clipboard confirmation and keeps rejection visible without a success toast',async t=>{
 const f=fixture(t);await settle();f.snapshot=logSnapshot('run-a','Fixture log');await f.ui.refresh();
 const pending=deferred();f.clipboardHandler=()=>pending.promise;const count=f.calls.length;
 f.host.click('copy');await settle();assert.deepEqual(f.notifications,[]);
 pending.resolve();await settle();assert.equal(f.notifications.at(-1).kind,'success');assert.equal(f.calls.length,count);
 f.notifications.length=0;f.clipboardHandler=async()=>{throw new Error('Clipboard permission denied');};f.host.click('copy');await settle();
 assert.deepEqual(f.notifications,[{message:'Clipboard permission denied',kind:'error'}]);assert.match(f.ui.render(),/role="alert">Clipboard permission denied/);
 assert.match(f.ui.render(),/Fixture log/);assert.equal(f.calls.length,count);
});

test('history choices made during a pending poll fetch only the latest run and keep display, copy and download together',async t=>{
 const f=fixture(t);await settle();
 const old=deferred(),latest=deferred();let held=false;
 f.handler=path=>{if(path.endsWith('/runtime')&&!held){held=true;return old.promise;}if(path.endsWith('?runId=run-b'))return latest.promise;};
 const current=f.ui.refresh();await settle();
 f.host.change({clHistory:''},'run-a');f.host.change({clHistory:''},'run-b');await settle();
 old.resolve(logSnapshot('current-run','STALE_CURRENT_OUTPUT'));await settle();
 assert.ok(f.calls.some(call=>call.path.endsWith('?runId=run-b')));
 assert.ok(!f.calls.some(call=>call.path.endsWith('?runId=run-a')),'The intermediate selection must not issue a lookup.');
 assert.doesNotMatch(f.ui.render(),/STALE_CURRENT_OUTPUT/,'The late current-run response must never be displayed under the new choice.');
 latest.resolve(logSnapshot('run-b','LATEST_HISTORY_OUTPUT'));await current;await settle();
 const html=f.ui.render();assert.match(html,/value="run-b" selected/);assert.match(html,/LATEST_HISTORY_OUTPUT/);assert.doesNotMatch(html,/STALE_CURRENT_OUTPUT/);
 assert.match(html,/runtime\/log-file\?runId=run-b/);
 f.host.click('copy');await settle();assert.match(f.copied.at(-1),/LATEST_HISTORY_OUTPUT/);assert.doesNotMatch(f.copied.at(-1),/STALE_CURRENT_OUTPUT/);
});

test('failure of a superseded poll cannot surface an error or discard the selected history request',async t=>{
 const f=fixture(t);await settle();const old=deferred();let held=false;
 f.handler=path=>{if(path.endsWith('/runtime')&&!held){held=true;return old.promise;}if(path.endsWith('?runId=run-b'))return logSnapshot('run-b','RECOVERED_HISTORY_OUTPUT');};
 const current=f.ui.refresh();await settle();f.host.change({clHistory:''},'run-b');await settle();
 old.reject(new Error('STALE_POLL_FAILURE'));await current;await settle();
 assert.match(f.ui.render(),/RECOVERED_HISTORY_OUTPUT/);assert.doesNotMatch(f.ui.render(),/STALE_POLL_FAILURE/);
 assert.equal(f.calls.filter(call=>call.path.endsWith('?runId=run-b')).length,1);
});

test('history selection still fetches its logs while a launch preview is pending',async t=>{
 const f=fixture(t);await settle();const preview=deferred();
 f.handler=path=>{if(path.endsWith('/launch-options/preview'))return preview.promise;if(path.endsWith('?runId=run-b'))return logSnapshot('run-b','HISTORY_DURING_PREVIEW');};
 f.host.click('preview');await settle();f.host.change({clHistory:''},'run-b');await settle();
 assert.equal(f.calls.filter(call=>call.path.endsWith('?runId=run-b')).length,1,'History lookup must not be dropped by the unrelated busy action.');
 assert.match(f.ui.render(),/HISTORY_DURING_PREVIEW/);
 preview.resolve({config:structuredClone(f.options.config),command:['python','main.py'],warnings:[]});await settle();
 assert.match(f.ui.render(),/value="run-b" selected/);assert.match(f.ui.render(),/HISTORY_DURING_PREVIEW/);
 assert.ok(!f.calls.some(call=>/\/runtime\/(start|restart)$/.test(call.path)));
});

test('a refresh joining a recovery poll still loads settings after the initial request fails',async t=>{
 const f=fixture(t);f.handler=path=>{if(path.endsWith('/launch-options'))throw new Error('INITIAL_OPTIONS_FAILURE');};await settle();
 assert.match(f.ui.render(),/INITIAL_OPTIONS_FAILURE/);const recovery=deferred();
 f.handler=path=>path.endsWith('/runtime')?recovery.promise:undefined;
 const current=f.ui.refresh();await settle();f.host.click('refresh');await settle();
 recovery.resolve(logSnapshot('current-run','RECOVERED_CURRENT_OUTPUT'));await current;await settle();
 assert.equal(f.calls.filter(call=>call.path.endsWith('/launch-options')).length,2,'The recovery poll must fetch the previously unavailable options.');
 assert.match(f.ui.render(),/data-cl-preset/);assert.match(f.ui.render(),/RECOVERED_CURRENT_OUTPUT/);assert.doesNotMatch(f.ui.render(),/INITIAL_OPTIONS_FAILURE/);
});

for(const [action,previous,next]of [['start','stopped','starting'],['stop','running','stopped']])test(`a deferred poll cannot overwrite an accepted ${action} result`,async t=>{
 const f=fixture(t);await settle();f.snapshot=logSnapshot('current-run','BEFORE_ACTION',previous);await f.ui.refresh();
 const old=deferred();let held=false;
 f.handler=path=>{if(path.endsWith('/runtime')&&!held){held=true;return old.promise;}if(path.endsWith('/runtime/'+action)){f.snapshot=logSnapshot('action-run','ACCEPTED_ACTION_OUTPUT',next);return structuredClone(f.snapshot);}};
 const current=f.ui.refresh();await settle();f.host.click(action);await settle();
 const accepted=f.changes.length-1;assert.equal(f.changes[accepted].runtime.state,next);
 old.resolve(logSnapshot('current-run','STALE_ACTION_POLL',previous));await current;await settle();
 assert.match(f.ui.render(),/ACCEPTED_ACTION_OUTPUT/);assert.doesNotMatch(f.ui.render(),/STALE_ACTION_POLL/);
 assert.ok(f.changes.slice(accepted).every(change=>change.runtime.state===next),'An old poll must not reverse the accepted runtime state.');
});

test('a previous environment poll cannot render late data or release a remounted environment refresh',async t=>{
 const f=fixture(t);await settle();const old=deferred(),other=deferred();let held=false;
 f.handler=path=>{if(path==='/environments/env/runtime'&&!held){held=true;return old.promise;}if(path==='/environments/other/runtime')return other.promise;};
 const current=f.ui.refresh();await settle();f.ui.unmount();f.env={id:'other'};f.ui.mount(f.host);
 const next=f.ui.refresh();await settle();old.resolve(logSnapshot('old-env','OLD_ENVIRONMENT_OUTPUT','running'));await current;await settle();
 assert.equal(f.ui.refresh(),next,'The old request must leave the new in-flight refresh owned by its mount.');
 assert.doesNotMatch(f.ui.render(),/OLD_ENVIRONMENT_OUTPUT/);
 other.resolve(logSnapshot('other-env','OTHER_ENVIRONMENT_OUTPUT'));await next;await settle();
 assert.match(f.ui.render(),/OTHER_ENVIRONMENT_OUTPUT/);assert.doesNotMatch(f.ui.render(),/OLD_ENVIRONMENT_OUTPUT/);
 assert.equal(f.calls.filter(call=>call.path==='/environments/other/launch-options').length,1);
 assert.ok(f.changes.every(change=>change.runtime.state!=='running'),'The old environment cannot emit a late state change.');
});

test('a delayed launch result cannot change a newly mounted environment',async t=>{
 const f=fixture(t);await settle();const old=deferred();
 f.handler=path=>path==='/environments/env/runtime/start'?old.promise:undefined;
 f.host.click('start');await settle();f.ui.unmount();f.env={id:'other'};f.snapshot=logSnapshot('other-env','OTHER_ENVIRONMENT_OUTPUT');f.ui.mount(f.host);await settle();
 const changes=f.changes.length;old.resolve(logSnapshot('old-env','OLD_LAUNCH_OUTPUT','starting'));await settle();
 assert.equal(f.changes.length,changes,'A late launch response cannot notify the remounted environment.');
 assert.match(f.ui.render(),/OTHER_ENVIRONMENT_OUTPUT/);assert.doesNotMatch(f.ui.render(),/OLD_LAUNCH_OUTPUT/);
});

test('initial launcher exposes options beside live output with only paths and advanced controls collapsed',async t=>{const f=fixture(t);await settle();const html=f.ui.render();assert.match(html,/Live process output/);assert.doesNotMatch(html,/cl-options" hidden/);assert.match(html,/cl-controls-scroll/);assert.match(html,/cl-log-content/);assert.match(html,/data-cl-preset/);assert.match(html,/<option value="high_vram"\s+disabled/);assert.equal(f.calls.filter(c=>c.body).length,0);});
test('old presets gain an installation-default preview control without becoming dirty or being saved',async t=>{
 const f=fixture(t);await settle();
 assert.match(f.ui.render(),/data-cl-field="previewMethod"/);
 assert.match(f.ui.render(),/<option value="default" selected/);
 assert.doesNotMatch(f.ui.render(),/Unsaved changes/);
 assert.equal(f.calls.filter(call=>call.body).length,0);
 f.host.change({clPreset:''},'saved');await settle();
 assert.doesNotMatch(f.ui.render(),/Unsaved changes/);
 assert.equal(f.confirmations.length,0,'New option defaults must not prompt to discard unchanged old presets.');
});
test('generation preview choice is validated and launched by one click without overwriting the saved preset',async t=>{
 const f=fixture(t);await settle();
 f.options.capabilities.previewMethod=['default','none','auto','latent2rgb','taesd'].map(id=>({id,available:true}));
 await f.ui.refresh({initial:true});
 f.host.input('previewMethod','taesd');
 assert.match(f.ui.render(),/matching the model/);
 assert.match(f.ui.render(),/final image VAE is unchanged/);
 f.host.click('start');await settle();
 assert.equal(f.calls.findLast(call=>call.path.endsWith('/launch-options/preview')).body.config.previewMethod,'taesd');
 assert.equal(f.calls.at(-1).body.config.previewMethod,'taesd');
 assert.ok(!f.calls.some(call=>call.path.endsWith('/presets')));
});
test('memory and preview guidance responds to draft changes without replacing the form',async t=>{
 const f=fixture(t);await settle();
 f.options.capabilities.flags.push('--vram-headroom','--disable-dynamic-vram');
 await f.ui.refresh({initial:true});
 const help={innerHTML:''};f.host.parts.set('[data-cl-option-help]',help);
 assert.match(f.ui.render(),/manage VRAM dynamically/);
 assert.match(f.ui.render(),/--vram-headroom N/);
 const form=f.host.innerHTML;
 f.host.input('memory','conserve_vram');
 assert.equal(f.host.innerHTML,form);
 assert.match(help.innerHTML,/Dynamic VRAM is disabled/);
 f.host.input('advancedArguments','--preview-method=auto');
 assert.match(help.innerHTML,/already set in Additional arguments/);
 f.host.click('start');await settle();
 assert.equal(f.calls.at(-1).body.config.previewMethod,'default');
 assert.equal(f.calls.at(-1).body.config.advancedArguments,'--preview-method=auto');
});
test('one start or restart click validates and launches current options without overwriting a preset',async t=>{
 const f=fixture(t);await settle();f.host.input('memory','cpu');
 for(const action of ['start','restart']){
  const before=f.calls.length;f.host.click(action);await settle();
  assert.deepEqual(f.calls.slice(before).map(call=>call.path),['/environments/env/launch-options/preview','/environments/env/runtime/'+action]);
  assert.equal(f.calls.at(-1).body.config.memory,'cpu');assert.equal(f.calls.at(-1).body.presetId,'default');
  assert.doesNotMatch(f.ui.render(),/data-cl-action="confirm-launch"|class="cl-review"/);
 }
 assert.ok(!f.calls.some(call=>call.path.endsWith('/presets')));assert.equal(f.confirmations.length,0);
 assert.match(f.ui.render(),/title="Starting · waiting for ComfyUI" role="status">Starting…<\/span>/);
});
test('Check start command only previews and editing an option invalidates that command',async t=>{
 const f=fixture(t);await settle();f.host.click('preview');await settle();
 assert.match(f.ui.render(),/class="cl-review"/);assert.match(f.ui.render(),/python main.py --cpu/);
 assert.match(f.ui.render(),/aria-label="Start command"/);assert.match(f.ui.render(),/data-cl-action="cancel-preview"[^>]*>Close<\/button>/);
 setLocale('ko');assert.match(f.ui.render(),/aria-label="실행 명령"/);assert.match(f.ui.render(),/data-cl-action="cancel-preview"[^>]*>닫기<\/button>/);setLocale('en');
 assert.doesNotMatch(f.ui.render(),/data-cl-action="confirm-launch"/);
 f.host.input('advancedArguments','--preview-method auto');assert.doesNotMatch(f.ui.render(),/class="cl-review"/);
 f.host.click('preview');await settle();assert.equal(f.calls.at(-1).body.config.advancedArguments,'--preview-method auto');
 assert.ok(!f.calls.some(call=>/\/runtime\/(start|restart|stop)$/.test(call.path)));
 f.host.click('cancel-preview');await settle();assert.doesNotMatch(f.ui.render(),/class="cl-review"/);
});
test('launch captures the clicked draft, uses validated options and ignores duplicate clicks until runtime acceptance',async t=>{
 const f=fixture(t);await settle();const validation=deferred(),started=deferred();
 f.handler=path=>path.endsWith('/launch-options/preview')?validation.promise:path.endsWith('/runtime/start')?started.promise:undefined;
 f.host.input('outputDirectory',' C:/Output ');f.host.input('memory','cpu');f.host.click('start');await settle();
 f.host.click('start');f.host.click('restart');await settle();
 assert.equal(f.calls.filter(call=>call.path.endsWith('/launch-options/preview')).length,1);
 assert.ok(!f.calls.some(call=>/\/runtime\/(start|restart)$/.test(call.path)));
 const captured=f.calls.at(-1).body.config;f.host.input('memory','automatic');
 assert.equal(captured.memory,'cpu','Pending validation cannot be changed by editing the live draft.');
 const config={...captured,outputDirectory:'C:/Output'};validation.resolve({config,command:['python','main.py'],warnings:[]});await settle();
 const launch=f.calls.find(call=>call.path.endsWith('/runtime/start'));
 assert.deepEqual(launch.body,{config,presetId:'default'},'Launch must use the validated config from this click.');
 f.host.click('start');f.host.click('restart');await settle();
 assert.equal(f.calls.filter(call=>/\/runtime\/(start|restart)$/.test(call.path)).length,1);
 started.resolve(logSnapshot('new-run','STARTED_ONCE','starting'));await settle();
 assert.match(f.ui.render(),/STARTED_ONCE/);assert.match(f.ui.render(),/<option value="automatic" selected/);
 assert.ok(!f.calls.some(call=>call.path.endsWith('/presets')));
});
for(const action of ['start','restart'])test(`${action} validation failure never mutates the runtime and allows a corrected retry`,async t=>{
 const f=fixture(t);await settle();if(action==='restart'){f.snapshot=logSnapshot('running-run','EXISTING_OUTPUT','running');await f.ui.refresh();}
 f.handler=path=>{if(path.endsWith('/launch-options/preview'))throw new Error('Unsupported launch argument');};
 f.host.click(action);await settle();
 assert.match(f.ui.render(),/role="alert">Unsupported launch argument/);
 assert.ok(!f.calls.some(call=>/\/runtime\/(start|restart|stop)$/.test(call.path)));
 if(action==='restart')assert.match(f.ui.render(),/EXISTING_OUTPUT/);
 f.handler=null;f.host.input('advancedArguments','');f.host.click(action);await settle();
 assert.equal(f.calls.filter(call=>call.path.endsWith('/runtime/'+action)).length,1);
 assert.doesNotMatch(f.ui.render(),/Unsupported launch argument/);
});
test('a late validation result cannot launch either the previous or newly mounted environment',async t=>{
 const f=fixture(t);await settle();const validation=deferred();
 f.handler=path=>path==='/environments/env/launch-options/preview'?validation.promise:undefined;
 f.host.click('start');await settle();f.ui.unmount();f.env={id:'other'};
 f.snapshot=logSnapshot('other-run','OTHER_OUTPUT');f.ui.mount(f.host);await settle();const changes=f.changes.length;
 validation.resolve({config:defaults(),command:['python','main.py'],warnings:[]});await settle();
 assert.ok(!f.calls.some(call=>/\/runtime\/(start|restart)$/.test(call.path)));
 assert.equal(f.changes.length,changes);assert.match(f.ui.render(),/OTHER_OUTPUT/);
 assert.doesNotMatch(f.ui.render(),/class="cl-review"/);
});
test('a selected-environment change during validation cancels launch before the next mount',async t=>{
 const f=fixture(t);await settle();const validation=deferred();
 f.handler=path=>path.endsWith('/launch-options/preview')?validation.promise:undefined;
 f.host.click('start');await settle();f.env={id:'other'};
 validation.resolve({config:defaults(),command:['python','main.py'],warnings:[]});await settle();
 assert.ok(!f.calls.some(call=>/\/runtime\/(start|restart)$/.test(call.path)));
});
test('late preview validation cannot restore an outdated command after the draft changes',async t=>{
 const f=fixture(t);await settle();const validation=deferred();
 f.handler=path=>path.endsWith('/launch-options/preview')?validation.promise:undefined;
 f.host.click('preview');await settle();f.host.input('memory','cpu');
 validation.resolve({config:defaults(),command:['OLD_COMMAND'],warnings:[]});await settle();
 assert.doesNotMatch(f.ui.render(),/OLD_COMMAND|class="cl-review"/);
 assert.ok(!f.calls.some(call=>/\/runtime\/(start|restart)$/.test(call.path)));
});
test('environment status refresh preserves both registration and migration disclosures by identity without replacing launch drafts',async t=>{
 const f=fixture(t);await settle();f.environmentMarkup='<strong>CONNECTION_READY</strong>';
 const disclosure=(key,open=false)=>({dataset:{comfyDisclosure:key},open});
 let rows=[disclosure('registration',true),disclosure('migration',true)],environmentMarkup='OLD_CONNECTION';
 const slot={get innerHTML(){return environmentMarkup;},set innerHTML(value){environmentMarkup=value;rows=[disclosure('migration'),disclosure('registration')];},querySelectorAll:selector=>selector==='.comfy-registration'?rows:[]};
 f.host.parts.set('[data-cl-environment]',slot);f.host.input('advancedArguments','--preview-method auto');
 const markup=f.host.innerHTML,calls=f.calls.length;f.ui.refreshEnvironment();
 assert.equal(slot.innerHTML,f.environmentMarkup);assert.ok(rows.every(row=>row.open));
 rows.find(row=>row.dataset.comfyDisclosure==='registration').open=false;f.ui.refreshEnvironment();
 assert.equal(rows.find(row=>row.dataset.comfyDisclosure==='registration').open,false);assert.equal(rows.find(row=>row.dataset.comfyDisclosure==='migration').open,true);
 assert.equal(f.host.innerHTML,markup);assert.equal(f.calls.length,calls);
 assert.match(f.ui.render(),/CONNECTION_READY/);assert.match(f.ui.render(),/value="--preview-method auto"/);
 f.ui.unmount();assert.doesNotThrow(()=>f.ui.refreshEnvironment());
});
test('environment registration remains visible before loading or without a selected installation',async t=>{
 const f=fixture(t);f.environmentMarkup='<strong>REGISTER_INSTALLATION</strong>';
 assert.match(f.ui.render(),/REGISTER_INSTALLATION/);assert.match(f.ui.render(),/Reading launch settings/);
 await settle();f.ui.unmount();f.env=null;const before=f.calls.length;f.ui.mount(f.host);await settle();
 assert.match(f.ui.render(),/REGISTER_INSTALLATION/);assert.match(f.ui.render(),/Select a registered ComfyUI environment/);
 assert.equal(f.calls.length,before);
});
test('switching presets protects unsaved edits and new preset writes are deliberate',async t=>{const f=fixture(t);await settle();f.host.input('memory','cpu');f.confirmResult=false;const before=f.calls.length;f.host.change({clPreset:''},'saved');await settle();assert.equal(f.calls.length,before);assert.equal(f.confirmations.length,1);f.confirmResult=true;f.host.change({clPreset:''},'saved');await settle();assert.equal(f.calls.at(-1).body.action,'select');f.host.input('presetName','Copy');f.host.click('save-as');await settle();assert.equal(f.calls.at(-1).body.action,'save');assert.equal(f.calls.at(-1).body.name,'Copy');assert.equal(f.calls.at(-1).body.id,undefined);});
test('reopening the launcher restores the remembered preset and describes default as fallback',async t=>{
 const f=fixture(t);await settle();f.host.change({clPreset:''},'saved');await settle();
 f.ui.unmount();f.ui.mount(f.host);await settle();
 assert.match(f.ui.render(),/<option value="saved" selected>/);assert.match(f.ui.render(),/<option value="cpu" selected/);
 assert.match(f.ui.render(),/Your last selected preset is remembered/);assert.doesNotMatch(f.ui.render(),/default preset is selected when AWIW starts/);
 setLocale('ko');assert.match(f.ui.render(),/마지막으로 선택한 프리셋을 기억/);
 f.host.click('start');await settle();
 assert.equal(f.calls.findLast(call=>call.path.endsWith('/runtime/start')).body.presetId,'saved');
});
test('polling updates only live sections, preserves current editing and filters stdout/stderr',async t=>{const f=fixture(t);await settle();f.host.input('presetName','Editing name');const markup=f.host.innerHTML;const logs={innerHTML:'',scrollTop:0,scrollHeight:80},status={innerHTML:''};f.host.parts.set('[data-cl-log-content]',logs);f.host.parts.set('[data-cl-status]',status);f.snapshot={runtime:{state:'running',owned:true,pid:12},history:[],logs:{runId:'session',path:'C:/awiw/runtime.log',entries:[{seq:1,at:'2026-09-24T00:00:00Z',stream:'stdout',text:'normal <output>'},{seq:2,at:'2026-09-24T00:00:01Z',stream:'stderr',text:'ImportError: missing package'}]}};await f.ui.refresh();assert.equal(f.host.innerHTML,markup,'poll does not recreate the form');assert.match(logs.innerHTML,/normal &lt;output&gt;/);assert.match(status.innerHTML,/Ready/);f.host.change({clStream:''},'stderr');assert.doesNotMatch(logs.innerHTML,/normal/);assert.match(logs.innerHTML,/ImportError/);f.host.click('copy');await settle();assert.match(f.copied[0],/ImportError/);assert.doesNotMatch(f.copied[0],/normal/);assert.match(f.ui.render(),/value="Editing name"/);});
test('session selection retains saved output access alongside an Activity history link and actionable launch failures',async t=>{const f=fixture(t);await settle();assert.match(f.ui.render(),/href="#activity\/all\?domain=comfy&amp;scope=comfy-runtime"/);f.host.change({clHistory:''},'old-run');await settle();assert.match(f.calls.at(-1).path,/runtime\?runId=old-run/);f.error='Port is already in use';f.host.click('start');await settle();assert.match(f.ui.render(),/role="alert">Port is already in use/);assert.match(f.ui.render(),/Live process output/);});
test('folder configuration and script import never launch or silently persist a preset',async t=>{const f=fixture(t);await settle();f.selectedFolder='C:/models';f.host.click('add-model-folder');await settle();assert.match(f.ui.render(),/C:\/models/);assert.ok(f.calls.some(call=>call.path.endsWith('/model-paths')&&call.body.folder==='C:/models'));f.host.input('scriptPath','C:/ComfyUI/run.bat');f.host.click('import-script');await settle();assert.match(f.ui.render(),/Review the imported options/);assert.doesNotMatch(f.ui.render(),/Start with these options/);assert.ok(!f.calls.some(c=>c.path.endsWith('/runtime/start')||c.path.endsWith('/presets')));});
test('Korean labels and teardown keep independent environments isolated',async t=>{const f=fixture(t);await settle();setLocale('ko');assert.match(f.ui.render(),/실시간 실행 출력/);assert.match(f.ui.render(),/실행 프리셋/);const previous=f.calls.length;f.ui.unmount();f.host.click('start');await settle();assert.equal(f.calls.length,previous);f.env={id:'other'};f.ui.mount(f.host);await settle();assert.ok(f.calls.at(-1).path.startsWith('/environments/other/'));});

test('model locations separate default replacement from folder-based additions and hide YAML editing',async t=>{
 const f=fixture(t);await settle();const html=f.ui.render();
 assert.match(html,/Installation model folder/);assert.match(html,/C:\/ComfyUI\/models/);
 assert.match(html,/This replaces the installation model folder; it does not add another location/);
 assert.match(html,/Additional model folders/);assert.match(html,/data-cl-action="add-model-folder"/);
 assert.match(html,/<details class="cl-path-advanced" data-cl-details="yaml" >/);
 assert.doesNotMatch(html,/Existing models root folder|Create path configuration/);
 f.host.input('modelsDirectory','D:/models');f.selectedFolder='E:/shared/models';f.host.click('add-model-folder');await settle();
 assert.equal(f.folderRequests.length,1);assert.equal(f.calls.findLast(row=>row.path.endsWith('/model-paths')).body.folder,'E:/shared/models');
 f.host.click('preview');await settle();const draft=f.calls.at(-1).body.config;
 assert.equal(draft.modelsDirectory,'D:/models');assert.deepEqual(draft.extraModelPathsConfigs,['C:/awiw/config.yaml']);
 assert.ok(!f.calls.some(row=>row.path.endsWith('/presets')||row.path.endsWith('/runtime/start')));
 setLocale('ko');assert.match(f.ui.render(),/추가 모델 폴더/);assert.match(f.ui.render(),/설치 기본 모델 폴더를 대체/);
});

test('convert to additional preserves existing Comfy YAML without generating a duplicate',async t=>{
 const f=fixture(t);await settle();
 f.options.config.modelsDirectory='D:\\models';
 f.options.modelPaths.automaticConfigs=[{path:'C:/ComfyUI/extra_model_paths.yaml',folder:'D:/models/',folders:['D:/models/'],categories:['diffusion_models'],exists:true,readable:true,completeRootMapping:true}];
 await f.ui.refresh({initial:true});f.host.click('convert-model-override');await settle();
 assert.match(f.ui.render(),/ComfyUI already loads these paths/);
 assert.ok(!f.calls.some(row=>row.path.endsWith('/model-paths')));
 f.host.click('preview');await settle();
 assert.equal(f.calls.at(-1).body.config.modelsDirectory,'');assert.deepEqual(f.calls.at(-1).body.config.extraModelPathsConfigs,[]);
 assert.match(f.ui.render(),/installation default is restored/);
});

test('failed conversion retains the replacement folder and canceling the picker changes nothing',async t=>{
 const f=fixture(t);await settle();f.host.input('modelsDirectory','D:/models');
 f.error='No model subfolders found';f.host.click('convert-model-override');await settle();
 assert.match(f.ui.render(),/value="D:\/models"/);assert.match(f.ui.render(),/No model subfolders found/);
 f.error='';const before=f.calls.length;f.selectedFolder=null;f.host.click('add-model-folder');await settle();assert.equal(f.calls.length,before);
});

test('partial external YAML cannot stand in for a complete replacement folder during conversion',async t=>{
 const f=fixture(t);await settle();f.options.config.modelsDirectory='D:/models';
 f.options.modelPaths.automaticConfigs=[{path:'C:/ComfyUI/extra_model_paths.yaml',folders:['D:/models'],categories:['loras'],exists:true,completeRootMapping:false}];
 await f.ui.refresh({initial:true});f.host.click('convert-model-override');await settle();
 assert.equal(f.calls.filter(row=>row.path.endsWith('/model-paths')).length,1);
 f.host.click('preview');await settle();
 assert.equal(f.calls.at(-1).body.config.modelsDirectory,'');
 assert.deepEqual(f.calls.at(-1).body.config.extraModelPathsConfigs,['C:/awiw/config.yaml']);
});

test('a failed folder addition keeps its error visible and leaves launch paths unchanged',async t=>{
 const f=fixture(t);await settle();f.selectedFolder='D:/empty';f.error='No model subfolders found';
 f.host.click('add-model-folder');await settle();
 assert.match(f.ui.render(),/role="alert">No model subfolders found/);
 f.error='';f.host.click('preview');await settle();
 assert.deepEqual(f.calls.at(-1).body.config.extraModelPathsConfigs,[]);
});

test('unlink removes only the selected launch reference and adding the same folder twice is idempotent',async t=>{
 const f=fixture(t);await settle();f.selectedFolder='D:/models';
 f.host.click('add-model-folder');await settle();f.host.click('add-model-folder');await settle();
 assert.equal(f.calls.filter(row=>row.path.endsWith('/model-paths')).length,1);
 f.host.click('remove-model-folder','C:/awiw/config.yaml');await settle();
 assert.match(f.ui.render(),/Model files and the configuration file were not deleted/);
 f.host.click('preview');await settle();assert.deepEqual(f.calls.at(-1).body.config.extraModelPathsConfigs,[]);
 assert.ok(!f.calls.some(row=>row.path.endsWith('/presets')||row.path.endsWith('/runtime/start')));
});
test('initial status waits for data and state transitions notify the parent only once',async t=>{const f=fixture(t);assert.match(f.ui.render(),/title="Reading launch settings…" role="status">Loading…<\/span>/);assert.doesNotMatch(f.ui.render(),/role="status">Stopped<\/span>/);await settle();assert.equal(f.changes.length,1);assert.equal(f.changes[0].runtime.state,'stopped');await f.ui.refresh();assert.equal(f.changes.length,1);f.snapshot.runtime={state:'running',owned:true};await f.ui.refresh();assert.equal(f.changes.length,2);assert.equal(f.changes[1].runtime.state,'running');await f.ui.refresh();assert.equal(f.changes.length,2);});
test('ANSI styles are safely preserved on screen and removed from copied output without changing the saved stream',async t=>{const f=fixture(t);await settle();const raw='\u001b[32m[INFO]\u001b[0m 모델 준비\n\u001b]0;terminal title\u0007ready';f.snapshot.logs={runId:'ansi',entries:[{seq:1,at:'2026-09-24T00:00:00Z',stream:'stderr',text:raw}]};await f.ui.refresh();const html=f.ui.render();assert.match(html,/cl-ansi-green">\[INFO\]<\/span> 모델 준비/);assert.doesNotMatch(html,/\u001b|\[32m|terminal title/);f.host.click('copy');await settle();assert.match(f.copied[0],/\[INFO\] 모델 준비/);assert.doesNotMatch(f.copied[0],/\u001b|terminal title/);assert.equal(f.snapshot.logs.entries[0].text,raw);assert.equal(cleanComfyOutput('\u009b31merror\u009b0m'),'error');});

test('severity uses individual messages, not stderr or negative error counters',()=>{
 for(const text of ['0 failed, no errors','No errors found','Loaded model on cuda:0','ℹ️ No custom models found'])assert.notEqual(classifyComfyOutput(text,'stderr'),'error',text);
 assert.equal(classifyComfyOutput('Loaded model on cuda:0','stderr'),'');
 assert.equal(classifyComfyOutput('ℹ️ No custom models found','stderr'),'info');
 assert.equal(classifyComfyOutput('[JoyCaption] ℹ️ No custom models found','stderr'),'info');
 assert.equal(classifyComfyOutput('[WARNING] Legacy extension detected'),'warning');
 assert.equal(classifyComfyOutput('[WARNING] Could not load optional module, falling back'),'warning');
 assert.equal(classifyComfyOutput('[INFO] Failed to connect initially; retrying'),'info');
 assert.equal(classifyComfyOutput('FutureWarning: deprecated signature'),'warning');
 assert.equal(classifyComfyOutput('Traceback (most recent call last):'),'error');
 assert.equal(classifyComfyOutput('ModuleNotFoundError: missing module'),'error');
 assert.equal(classifyComfyOutput('[DONE] Security scan'),'success');
 assert.equal(classifyComfyOutput('To see the GUI go to: http://127.0.0.1:8188'),'success');
 assert.equal(classifyComfyOutput('[DEBUG] loading tensor'),'debug');
});

test('multiline chunks retain per-line severity and split ANSI/labels reassemble without cross-stream color leakage',()=>{
 const entries=[
  {seq:1,at:'a',stream:'stderr',text:'\u001b[3'},
  {seq:2,at:'b',stream:'stderr',text:'3m[WARN'},
  {seq:3,at:'c',stream:'stderr',text:'ING] 오래된 노드\u001b[0m\n[INFO] 준비\n'},
  {seq:4,at:'d',stream:'stdout',text:'normal\n'},
  {seq:5,at:'e',stream:'stderr',text:'[DONE] ready\n'}
 ];
 const lines=formatComfyLogEntries(entries);
 assert.deepEqual(lines.map(row=>row.text),['[WARNING] 오래된 노드','[INFO] 준비','normal','[DONE] ready']);
 assert.deepEqual(lines.map(row=>row.level),['warning','info','','success']);
 assert.match(lines[0].html,/cl-ansi-yellow/);
 assert.doesNotMatch(lines[1].html+lines[2].html,/cl-ansi-/);
 assert.equal(formatComfyLogEntries(entries.slice(0,1))[0].html,'','incomplete terminal command is never printed');
 assert.equal(lines[2].at,'d');
 assert.equal(lines[3].at,'e');
});

test('styled output escapes markup, discards terminal commands and keeps Unicode readable',()=>{
 const raw='\u001b[1;31m<img src=x onerror=alert(1)>\u001b[0m\n\u001b]8;;javascript:alert(1)\u0007링크 ℹ️\u001b]8;;\u0007\u0000\u0008\u001b[2J';
 const lines=formatComfyLogLines(raw);
 assert.match(lines[0].html,/class="cl-ansi-red cl-ansi-bold"/);
 assert.match(lines[0].html,/&lt;img src=x onerror=alert\(1\)&gt;/);
 assert.equal(lines[1].text,'링크 ℹ️');
 assert.doesNotMatch(lines.map(row=>row.html).join(''),/<img|javascript:|\u001b|\u0000|\u0008/);
 assert.equal(formatComfyLogLines('\u001b[38;2;31;1;0mRGB\u001b[0m')[0].html,'RGB','RGB parameters cannot become red/bold/reset commands');
});

test('interleaved streams retain separate partial ANSI and line buffers with first-chunk chronology',()=>{
 const lines=formatComfyLogEntries([
  {seq:1,at:'first',stream:'stdout',text:'\u001b[3'},
  {seq:2,at:'middle',stream:'stderr',text:'[INFO] middle\n'},
  {seq:3,at:'last',stream:'stdout',text:'2m[INFO] 한글\u001b[0m\n'},
  {seq:4,at:'event',stream:'system',text:'stopped'},
  {seq:5,at:'event2',stream:'system',text:'saved'}
 ]);
 assert.deepEqual(lines.map(row=>row.text),['[INFO] 한글','[INFO] middle','stopped','saved']);
 assert.deepEqual(lines.map(row=>row.at),['first','middle','event','event2']);
 assert.match(lines[0].html,/cl-ansi-green/);assert.doesNotMatch(lines[1].html,/cl-ansi-green/);
 assert.doesNotMatch(lines.map(row=>row.html).join(''),/\u001b|\[32m|2m\[/);
});

test('colored messages preserve original text without added badges and copy only matching lines',async t=>{
 const f=fixture(t);await settle();
 f.snapshot.logs={runId:'levels',entries:[{seq:1,at:'2026-09-24T00:00:00Z',stream:'stderr',text:'[INFO] 준비\n[WARNING] old node\nModuleNotFoundError: missing\nnormal progress\n'}]};
 await f.ui.refresh();const html=f.ui.render();
 assert.match(html,/cl-level-info/);assert.match(html,/cl-level-warning/);assert.match(html,/cl-level-error/);
 assert.doesNotMatch(html,/cl-log-level/);
 assert.match(html,/cl-log-message">ModuleNotFoundError/);
 f.host.fire('input',{dataset:{clLogFilter:''},value:'old node'});f.host.click('copy');await settle();
 assert.match(f.copied[0],/\[WARNING\] old node/);assert.doesNotMatch(f.copied[0],/준비|missing|normal progress/);
 setLocale('ko');f.host.fire('input',{dataset:{clLogFilter:''},value:''});assert.doesNotMatch(f.ui.render(),/cl-log-level/);assert.match(f.ui.render(),/cl-log-message">ModuleNotFoundError/);
});


test('Browse applies only the chosen folder to the draft and preserves the path on cancel',async t=>{
 const f=fixture(t);await settle();f.env.root='C:/Fixture/ComfyUI';
 f.selectedFolder='C:/Chosen output';f.host.click('browse','outputDirectory');await settle();
 assert.equal(f.folderRequests[0].initialPath,'C:/Fixture/ComfyUI/output');
 assert.match(f.ui.render(),/value="C:\/Chosen output"/);
 f.selectedFolder=null;f.host.click('browse','outputDirectory');await settle();
 assert.equal(f.folderRequests[1].initialPath,'C:/Chosen output');
 assert.match(f.ui.render(),/value="C:\/Chosen output"/);
 assert.ok(!f.calls.some(c=>c.path.endsWith('/presets')||c.path.endsWith('/runtime/start')));
});
test('leaving the launcher aborts an open folder request and ignores its later answer',async t=>{
 const f=fixture(t);await settle();let complete;
 f.selectedFolder=new Promise(resolve=>{complete=resolve;});
 f.host.click('browse','modelsDirectory');await settle();
 const signal=f.folderRequests[0].signal;f.ui.unmount();assert.equal(signal.aborted,true);
 complete('C:/Late');await settle();f.env={id:'new'};f.ui.mount(f.host);await settle();
 assert.doesNotMatch(f.ui.render(),/C:\/Late/);
});
