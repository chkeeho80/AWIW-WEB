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
function fixture(t){setLocale('en');const f={host:new Host(),env:{id:'env'},calls:[],options:options(),snapshot:snapshot(),confirmResult:true,confirmations:[],copied:[],changes:[],folderRequests:[],selectedFolder:null};
 f.ui=createComfyLauncher({getEnvironment:()=>f.env,confirm:message=>{f.confirmations.push(message);return f.confirmResult;},clipboard:async value=>f.copied.push(value),onChange:value=>f.changes.push(value),chooseFolder:async options=>{f.folderRequests.push(options);return f.selectedFolder;},api:async(path,body)=>{f.calls.push({path,body});if(f.error)throw new Error(f.error);if(path.includes('launch-options/preview'))return{config:structuredClone(body.config),command:['python','main.py','--cpu'],warnings:[]};if(path.includes('launch-options/presets')){const id=body.id||'new';f.options={...f.options,selectedPresetId:id,config:body.config||f.options.presets.find(row=>row.id===id)?.config||defaults()};return structuredClone(f.options);}if(path.endsWith('launch-options/model-paths'))return{path:'C:/awiw/config.yaml',categories:['loras'],completeRootMapping:true};if(path.endsWith('launch-options/import-script'))return{config:{...defaults(),memory:'cpu'},command:['python','main.py','--cpu'],warnings:['Literal options only']};if(path.endsWith('launch-options'))return structuredClone(f.options);if(path.endsWith('runtime/start')||path.endsWith('runtime/restart')){f.snapshot={...f.snapshot,runtime:{state:'starting',owned:true,id:'run-1'}};return structuredClone(f.snapshot);}if(path.endsWith('runtime/stop')){f.snapshot={...f.snapshot,runtime:{state:'stopped',owned:false,id:'run-1'}};return structuredClone(f.snapshot);}return structuredClone(f.snapshot);}});
 f.ui.mount(f.host);t.after(()=>{f.ui.unmount();setLocale('en');});return f;
}
test('initial launcher exposes options beside live output with only paths and advanced controls collapsed',async t=>{const f=fixture(t);await settle();const html=f.ui.render();assert.match(html,/Live process output/);assert.doesNotMatch(html,/cl-options" hidden/);assert.match(html,/cl-controls-scroll/);assert.match(html,/cl-log-content/);assert.match(html,/data-cl-preset/);assert.match(html,/<option value="high_vram"\s+disabled/);assert.equal(f.calls.filter(c=>c.body).length,0);});
test('start and restart require an explicit command preview and use current options without implicit preset overwrite',async t=>{const f=fixture(t);await settle();f.host.input('memory','cpu');f.host.click('review-start');await settle();assert.equal(f.calls.at(-1).path,'/environments/env/launch-options/preview');assert.equal(f.calls.at(-1).body.config.memory,'cpu');assert.match(f.ui.render(),/Start with these options/);assert.ok(!f.calls.some(c=>c.path.endsWith('/runtime/start')));f.host.click('confirm-launch');await settle();assert.equal(f.calls.at(-1).path,'/environments/env/runtime/start');assert.equal(f.calls.at(-1).body.config.memory,'cpu');assert.ok(!f.calls.some(c=>c.path.endsWith('/presets')));assert.match(f.ui.render(),/Waiting|waiting for ComfyUI/);f.host.click('review-restart');await settle();assert.match(f.ui.render(),/Restart with these options/);f.host.click('confirm-launch');await settle();assert.equal(f.calls.at(-1).path,'/environments/env/runtime/restart');});
test('editing an option invalidates an already reviewed command',async t=>{const f=fixture(t);await settle();f.host.click('review-start');await settle();assert.match(f.ui.render(),/Start with these options/);f.host.input('advancedArguments','--preview-method auto');assert.doesNotMatch(f.ui.render(),/Start with these options/);f.host.click('confirm-launch');await settle();assert.ok(!f.calls.some(c=>c.path.endsWith('/runtime/start')));});
test('switching presets protects unsaved edits and new preset writes are deliberate',async t=>{const f=fixture(t);await settle();f.host.input('memory','cpu');f.confirmResult=false;const before=f.calls.length;f.host.change({clPreset:''},'saved');await settle();assert.equal(f.calls.length,before);assert.equal(f.confirmations.length,1);f.confirmResult=true;f.host.change({clPreset:''},'saved');await settle();assert.equal(f.calls.at(-1).body.action,'select');f.host.input('presetName','Copy');f.host.click('save-as');await settle();assert.equal(f.calls.at(-1).body.action,'save');assert.equal(f.calls.at(-1).body.name,'Copy');assert.equal(f.calls.at(-1).body.id,undefined);});
test('reopening the launcher restores the remembered preset and describes default as fallback',async t=>{
 const f=fixture(t);await settle();f.host.change({clPreset:''},'saved');await settle();
 f.ui.unmount();f.ui.mount(f.host);await settle();
 assert.match(f.ui.render(),/<option value="saved" selected>/);assert.match(f.ui.render(),/<option value="cpu" selected/);
 assert.match(f.ui.render(),/Your last selected preset is remembered/);assert.doesNotMatch(f.ui.render(),/default preset is selected when AWIW starts/);
 setLocale('ko');assert.match(f.ui.render(),/마지막으로 선택한 프리셋을 기억/);
 f.host.click('review-start');await settle();f.host.click('confirm-launch');await settle();
 assert.equal(f.calls.findLast(call=>call.path.endsWith('/runtime/start')).body.presetId,'saved');
});
test('polling updates only live sections, preserves current editing and filters stdout/stderr',async t=>{const f=fixture(t);await settle();f.host.input('presetName','Editing name');const markup=f.host.innerHTML;const logs={innerHTML:'',scrollTop:0,scrollHeight:80},status={innerHTML:''};f.host.parts.set('[data-cl-log-content]',logs);f.host.parts.set('[data-cl-status]',status);f.snapshot={runtime:{state:'running',owned:true,pid:12},history:[],logs:{runId:'session',path:'C:/awiw/runtime.log',entries:[{seq:1,at:'2026-09-24T00:00:00Z',stream:'stdout',text:'normal <output>'},{seq:2,at:'2026-09-24T00:00:01Z',stream:'stderr',text:'ImportError: missing package'}]}};await f.ui.refresh();assert.equal(f.host.innerHTML,markup,'poll does not recreate the form');assert.match(logs.innerHTML,/normal &lt;output&gt;/);assert.match(status.innerHTML,/Ready/);f.host.change({clStream:''},'stderr');assert.doesNotMatch(logs.innerHTML,/normal/);assert.match(logs.innerHTML,/ImportError/);f.host.click('copy');await settle();assert.match(f.copied[0],/ImportError/);assert.doesNotMatch(f.copied[0],/normal/);assert.match(f.ui.render(),/value="Editing name"/);});
test('session selection retains saved output access alongside an Activity history link and actionable launch failures',async t=>{const f=fixture(t);await settle();assert.match(f.ui.render(),/href="#activity\/all\?domain=comfy&amp;scope=comfy-runtime"/);f.host.change({clHistory:''},'old-run');await settle();assert.match(f.calls.at(-1).path,/runtime\?runId=old-run/);f.error='Port is already in use';f.host.click('review-start');await settle();assert.match(f.ui.render(),/role="alert">Port is already in use/);assert.match(f.ui.render(),/Live process output/);});
test('folder configuration and script import never launch or silently persist a preset',async t=>{const f=fixture(t);await settle();f.selectedFolder='C:/models';f.host.click('add-model-folder');await settle();assert.match(f.ui.render(),/C:\/models/);assert.ok(f.calls.some(call=>call.path.endsWith('/model-paths')&&call.body.folder==='C:/models'));f.host.input('scriptPath','C:/ComfyUI/run.bat');f.host.click('import-script');await settle();assert.match(f.ui.render(),/Review the imported options/);assert.doesNotMatch(f.ui.render(),/Start with these options/);assert.ok(!f.calls.some(c=>c.path.endsWith('/runtime/start')||c.path.endsWith('/presets')));});
test('Korean labels and teardown keep independent environments isolated',async t=>{const f=fixture(t);await settle();setLocale('ko');assert.match(f.ui.render(),/실시간 실행 출력/);assert.match(f.ui.render(),/실행 프리셋/);const previous=f.calls.length;f.ui.unmount();f.host.click('review-start');await settle();assert.equal(f.calls.length,previous);f.env={id:'other'};f.ui.mount(f.host);await settle();assert.ok(f.calls.at(-1).path.startsWith('/environments/other/'));});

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
test('initial status waits for data and state transitions notify the parent only once',async t=>{const f=fixture(t);assert.match(f.ui.render(),/Reading launch settings/);assert.doesNotMatch(f.ui.render(),/class="status-pill ">Stopped/);await settle();assert.equal(f.changes.length,1);assert.equal(f.changes[0].runtime.state,'stopped');await f.ui.refresh();assert.equal(f.changes.length,1);f.snapshot.runtime={state:'running',owned:true};await f.ui.refresh();assert.equal(f.changes.length,2);assert.equal(f.changes[1].runtime.state,'running');await f.ui.refresh();assert.equal(f.changes.length,2);});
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
