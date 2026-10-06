import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createComfySetup } from '../src/comfy-setup.js';
import { setLocale } from '../src/i18n.js';

async function settle() { for(let i=0;i<8;i++)await tick(); }
function deferred() { let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve}; }
class Host {
  handlers=new Map();innerHTML='';register={disabled:true};warning={hidden:true};
  addEventListener(type,handler,{signal}={}) { const handlers=this.handlers.get(type)||new Set();handlers.add(handler);this.handlers.set(type,handlers);signal?.addEventListener('abort',()=>handlers.delete(handler),{once:true}); }
  fire(type,target,extra={}) {for(const handler of this.handlers.get(type)||[])handler({target,preventDefault(){},...extra});}
  click(action,value='') {const target={disabled:false,dataset:{csetupAction:action,value},closest:()=>target};this.fire('click',target);}
  input(field,value) {this.fire('input',{dataset:{csetupField:field},value});}
  querySelector(selector) {return selector==='[data-csetup-action="register"]'?this.register:selector==='[data-csetup-analysis-warning]'?this.warning:null;}
}
const inspection=(root='C:/fixture/ComfyUI',extra={})=>({selectedPath:root,root,installationType:'venv',version:'0.3.0',python:{path:root+'/.venv/Scripts/python.exe',source:'.venv',exists:true,candidates:[]},paths:{models:root+'/models',input:root+'/input',output:root+'/output',user:root+'/user',customNodes:root+'/custom_nodes',extraModelConfigs:[{path:root+'/extra_model_paths.yaml',resolved:false}]},customNodes:{total:2,disabled:1,packages:[{name:'node-one',disabled:false},{name:'node-two.disabled',disabled:true}]},launch:{host:'127.0.0.1',port:8188,flags:[],scripts:[]},issues:[],...extra});
const system=(extra={})=>({platform:'win32',arch:'x64',osName:'Windows',cpu:{name:'Fixture CPU',cores:12},memory:{totalBytes:32*1024**3},gpus:[{name:'Fixture GPU',vendor:'nvidia',vramBytes:12*1024**3,driverVersion:'123.4'}],storage:{path:'C:/fixture',totalBytes:1000*1024**3,freeBytes:250*1024**3},issues:[],recommendation:{method:'portable',accelerator:'nvidia',reason:'windows-gpu',guideUrl:'https://docs.comfy.org/installation/comfyui_portable_windows'},...extra});
function fixture(t) {
  setLocale('en');const f={host:new Host(),controller:new AbortController(),calls:[],picks:[],pickerCancels:0,pickResult:null,saved:[],renders:0,inspect:inspection(),system:system(),saveResult:true};
  f.ui=createComfySetup({icon:name=>`<i>${name}</i>`,api:async(route,body)=>{f.calls.push({route,body});if(f.error)throw new Error(f.error);return route==='/setup/inspect'?f.inspect:route==='/setup/system'?f.system:assert.fail('Unexpected route '+route);},chooseFolder:async options=>{f.picks.push(options);if(f.pickError)throw new Error(f.pickError);return f.pickResult;},folderPicker:{cancel:()=>f.pickerCancels++},onRegister:async value=>{f.saved.push(value);if(f.saveError)throw new Error(f.saveError);return f.saveResult;},onChange:()=>{f.renders++;f.host.innerHTML=f.ui.render();}});
  f.ui.bind(f.host,f.controller.signal);f.host.innerHTML=f.ui.render();
  t.after(()=>{f.controller.abort();setLocale('en');});return f;
}
async function analyze(f,path='C:/fixture/ComfyUI') {f.host.click('mode','existing');f.host.input('path',path);f.host.click('inspect');await settle();}

test('첫 화면에는 두 가지 선택만 있고 진입·안내 열기로 폴더나 시스템을 자동 검색하지 않는다',async t=>{
  const f=fixture(t);await settle();
  assert.match(f.ui.render(),/I already have ComfyUI/);assert.match(f.ui.render(),/Install with AWIW/);assert.match(f.ui.render(),/Manual installation guide/);
  assert.deepEqual(f.calls,[]);assert.deepEqual(f.picks,[]);assert.doesNotMatch(f.ui.render(),/name="url"|data-csetup-field="path"/);
  f.host.click('mode','guide');await settle();
  assert.deepEqual(f.calls,[]);assert.match(f.ui.render(),/Check hardware/);assert.match(f.ui.render(),/official portable guide/i);assert.match(f.ui.render(),/official manual guide/i);
  assert.doesNotMatch(f.ui.render(),/<form|installReview|CUDA \d|value="C:\\/);
});

test('폴더 분석 결과를 먼저 보여주고 등록 버튼에서만 로컬 연결을 저장한다',async t=>{
  const f=fixture(t);await analyze(f);
  assert.deepEqual(f.calls,[{route:'/setup/inspect',body:{path:'C:/fixture/ComfyUI'}}]);assert.equal(f.saved.length,0);
  assert.match(f.ui.render(),/Installation found/);assert.match(f.ui.render(),/0\.3\.0/);assert.match(f.ui.render(),/2 custom-node packages · 1 disabled/);
  assert.match(f.ui.render(),/<details data-csetup-open="details">/);assert.match(f.ui.render(),/Their model paths have not been imported/);
  const count=f.renders;f.host.input('name','My Comfy');f.host.input('port','8191');assert.equal(f.renders,count);
  f.host.click('register');await settle();
  assert.equal(f.saved.length,1);assert.equal(f.saved[0].name,'My Comfy');assert.equal(f.saved[0].root,'C:/fixture/ComfyUI');assert.equal(f.saved[0].url,'http://127.0.0.1:8191');assert.equal(f.saved[0].python,'C:/fixture/ComfyUI/.venv/Scripts/python.exe');
  assert.equal(f.saved[0].setup.paths.extraModelConfigs[0].resolved,false);assert.ok(!f.calls.some(call=>/install|review|apply/.test(call.route)));
});

test('다른 폴더로 바꾸면 이전 Python을 전달하지 않으며 새 분석 전에는 등록하지 않는다',async t=>{
  const f=fixture(t);await analyze(f);
  f.host.input('path','D:/other/ComfyUI');assert.equal(f.host.register.disabled,true);assert.equal(f.host.warning.hidden,false);
  f.host.click('register');await settle();assert.equal(f.saved.length,0);assert.match(f.ui.render(),/Analyze the selected folder/);
  f.inspect=inspection('D:/other/ComfyUI');f.host.click('inspect');await settle();
  assert.deepEqual(f.calls.at(-1).body,{path:'D:/other/ComfyUI'});
  f.host.click('register');await settle();assert.equal(f.saved[0].python,'D:/other/ComfyUI/.venv/Scripts/python.exe');
});

test('Python을 못 찾으면 수정 경로 재분석을 요구하고 포트도 검증한다',async t=>{
  const f=fixture(t);f.inspect=inspection(undefined,{python:{path:'',source:'',exists:false,candidates:[]},version:'',issues:[{code:'python-not-found',message:'Raw issue.'}]});await analyze(f);
  assert.match(f.ui.render(),/<details data-csetup-open="advanced" open>/);assert.match(f.ui.render(),/Python was not found/);assert.match(f.ui.render(),/Not detected/);
  f.host.click('register');await settle();assert.equal(f.saved.length,0);
  f.host.input('python','C:/runtime/python.exe');f.host.click('register');await settle();assert.equal(f.saved.length,0);
  f.inspect=inspection(undefined,{python:{path:'C:/runtime/python.exe',exists:true,candidates:[]}});f.host.click('inspect');await settle();
  assert.equal(f.calls.at(-1).body.python,'C:/runtime/python.exe');
  f.host.input('port','70000');f.host.click('register');await settle();assert.equal(f.saved.length,0);assert.match(f.ui.render(),/1 to 65535/);
  f.host.input('port','8188');f.host.click('register');await settle();assert.equal(f.saved.length,1);
});

test('기존 환경 수정은 값을 유지하되 확인 없이 저장하지 않고 폴더가 바뀌면 Python 선택을 다시 한다',async t=>{
  const f=fixture(t);f.ui.setEditing({id:'saved-1',name:'Existing environment',root:'C:/fixture/ComfyUI',python:'C:/custom/python.exe',url:'http://127.0.0.1:9000'});
  assert.equal(f.calls.length,0);assert.match(f.ui.render(),/Edit registration/);f.host.click('register');await settle();assert.equal(f.saved.length,0);
  f.inspect=inspection(undefined,{python:{path:'C:/custom/python.exe',exists:true,candidates:[]}});f.host.click('inspect');await settle();assert.equal(f.calls.at(-1).body.python,'C:/custom/python.exe');
  f.host.click('register');await settle();assert.equal(f.saved[0].id,'saved-1');assert.equal(f.saved[0].url,'http://127.0.0.1:9000');
  f.ui.setEditing({id:'saved-1',root:'C:/fixture/ComfyUI',python:'C:/custom/python.exe',url:'http://127.0.0.1:9000'});f.host.input('path','D:/another');f.inspect=inspection('D:/another');f.host.click('inspect');await settle();assert.deepEqual(f.calls.at(-1).body,{path:'D:/another'});
});

test('기존 등록 수정에서는 바깥 뒤로가기만 쓰고 새 등록에는 연결 방법 선택을 유지한다',async t=>{
  const f=fixture(t);f.ui.setEditing({id:'saved-1',name:'Existing environment',root:'C:/fixture/ComfyUI',python:'C:/custom/python.exe',url:'http://127.0.0.1:9000'});
  assert.doesNotMatch(f.ui.render(),/data-csetup-action="mode" data-value="choice"/);assert.deepEqual(f.calls,[]);
  f.ui.reset();f.host.click('mode','existing');await settle();
  assert.match(f.ui.render(),/data-csetup-action="mode" data-value="choice"/);assert.match(f.ui.render(),/Back to setup choices/);
  assert.deepEqual(f.calls,[]);assert.deepEqual(f.saved,[]);
});

test('내장 환경 수정은 외부 환경 지원 안내를 숨기고 외부 수정과 새 등록에는 유지한다',async t=>{
  const f=fixture(t),environment={id:'saved-1',name:'AWIW built-in',root:'C:/app/ComfyUI',python:'C:/app/ComfyUI/venv/Scripts/python.exe',url:'http://127.0.0.1:8189'};
  f.ui.setEditing({...environment,ownership:'internal'});assert.doesNotMatch(f.ui.render(),/Existing ComfyUI versions and nodes/);
  assert.match(f.ui.render(),/value="C:\/app\/ComfyUI"/);
  f.ui.setEditing({...environment,ownership:'external'});assert.match(f.ui.render(),/Existing ComfyUI versions and nodes/);
  f.ui.reset();f.host.click('mode','existing');await settle();assert.match(f.ui.render(),/Existing ComfyUI versions and nodes/);
  assert.deepEqual(f.calls,[]);assert.deepEqual(f.saved,[]);
});

test('공통 시스템 폴더 선택기를 사용하고 선택 후 분석과 등록은 명시적으로 시작한다',async t=>{
  const f=fixture(t);f.pickResult='C:/ComfyUI';f.host.click('mode','existing');f.host.input('path','D:/typed');f.host.click('browse','path');await settle();
  assert.equal(f.picks[0].initialPath,'D:/typed');assert.ok(f.picks[0].signal instanceof AbortSignal);assert.equal(f.picks[0].signal.aborted,false);
  assert.match(f.ui.render(),/data-csetup-field="path" value="C:\/ComfyUI"/);assert.doesNotMatch(f.ui.render(),/comfy-setup-browser/);assert.deepEqual(f.calls,[]);
  assert.equal(f.saved.length,0);assert.doesNotMatch(f.ui.render(),/browse-path|browse-go|use-folder|Open folder/);
  f.host.click('inspect');await settle();assert.equal(f.calls[0].body.path,'C:/ComfyUI');
});

test('하드웨어 버튼만 시스템 API를 호출하며 확인되지 않은 메모리를 0으로 표시하지 않는다',async t=>{
  const f=fixture(t);f.system=system({gpus:[{name:'Unknown GPU',vendor:'unknown',vramBytes:null,driverVersion:null}],storage:null,recommendation:{method:'review',reason:'unknown-gpu',guideUrl:'javascript:alert(1)'},issues:[{code:'gpu-memory-unavailable',message:'Raw issue.'}]});
  f.host.click('mode','guide');f.host.input('diskPath','D:/chosen');f.host.click('system');await settle();
  assert.deepEqual(f.calls,[{route:'/setup/system',body:{path:'D:/chosen'}}]);const html=f.ui.render();
  assert.match(html,/32 GiB/);assert.match(html,/Dedicated memory<\/dt><dd>Not detected/);assert.match(html,/Disk space<\/dt><dd>Not detected/);assert.doesNotMatch(html,/0 GiB|javascript:|Create a Python environment/);
  assert.match(html,/Review the official system requirements/);assert.match(html,/exact operating system and graphics device/);assert.match(html,/<details data-csetup-open="hardware">/);
  f.host.click('installed');await settle();assert.match(f.ui.render(),/Register an existing installation/);assert.equal(f.saved.length,0);assert.equal(f.calls.length,1);
});

test('안내는 포터블과 수동 절차를 구분하고 GPU 의존성의 공식 절로 연결한다',async t=>{
  const f=fixture(t);f.host.click('mode','guide');f.host.click('system');await settle();
  assert.match(f.ui.render(),/extract the entire package/);assert.match(f.ui.render(),/bundled Python together/);
  const recommendation=f.ui.render().split('<details data-csetup-open="hardware">')[0];assert.match(recommendation,/Detected hardware: NVIDIA · Fixture GPU/);assert.match(recommendation,/Check the exact GPU and driver requirements/);assert.doesNotMatch(recommendation,/supported GPU family/);
  f.system=system({recommendation:{method:'manual',reason:'linux'}});f.host.click('system');await settle();
  assert.match(f.ui.render(),/Create a Python environment/);assert.match(f.ui.render(),/manual_install#create-a-virtual-environment/);assert.match(f.ui.render(),/manual_install#install-gpu-and-comfyui-dependencies/);assert.doesNotMatch(f.ui.render(),/extract the entire package/);
});

test('알려진 진단 코드는 한글로 표시하고 외부 값은 HTML로 실행되지 않는다',async t=>{
  const f=fixture(t);setLocale('ko');f.system=system({cpu:{name:'<img src=x onerror=alert(1)>',cores:2},issues:[{code:'gpu-scan-incomplete',message:'Raw GPU message'},{code:'gpu-unknown',message:'Raw unknown'},{code:'gpu-memory-unavailable',message:'Raw memory'},{code:'new-code',message:'<script>unsafe</script>'}]});
  f.host.click('mode','guide');f.host.click('system');await settle();const html=f.ui.render();
  assert.match(html,/일부 GPU 정보를 읽지 못했습니다/);assert.match(html,/GPU가 없다는 뜻은 아닙니다/);assert.match(html,/전용 메모리를 확인하지 못했습니다/);assert.match(html,/&lt;img/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/Raw GPU|Raw unknown|Raw memory|<script>|<img/);
  f.inspect=inspection(undefined,{issues:[{code:'external-paths-not-resolved',message:'Raw external'},{code:'launch-settings-not-imported',message:'Raw launch'},{code:'multiple-python-environments',message:'Raw python'}]});await analyze(f);
  assert.match(f.ui.render(),/외부 모델·커스텀 노드 경로는 해석하지 않았으며/);assert.match(f.ui.render(),/실행 스크립트는 텍스트로만 읽었습니다/);assert.match(f.ui.render(),/Python 환경을 여러 개 발견했습니다/);
});

test('초기화나 화면 종료 후 늦은 분석 결과를 표시하지 않고 실패 후에는 재시도할 수 있다',async t=>{
  const f=fixture(t),late=deferred();f.inspect=late.promise;f.host.click('mode','existing');f.host.input('path','C:/fixture/ComfyUI');f.host.click('inspect');await settle();
  assert.match(f.ui.render(),/Reading installation information/);f.ui.reset();late.resolve(inspection());await settle();assert.match(f.ui.render(),/I already have ComfyUI/);assert.doesNotMatch(f.ui.render(),/Installation found/);
  f.error='Folder cannot be read.';await analyze(f);assert.match(f.ui.render(),/Folder cannot be read/);assert.equal(f.saved.length,0);
  f.error='';f.inspect=inspection();f.host.click('inspect');await settle();assert.match(f.ui.render(),/Installation found/);
  f.saveError='Registration failed.';f.host.click('register');await settle();assert.match(f.ui.render(),/Registration failed/);assert.match(f.ui.render(),/Installation found/);
  const systemLate=deferred();f.system=systemLate.promise;f.host.click('mode','guide');f.host.click('system');await settle();const count=f.renders;f.controller.abort();systemLate.resolve(system());await settle();assert.equal(f.renders,count);
});

test('폴더 선택 취소는 입력 경로를 유지하고 초기화와 화면 종료는 선택 요청을 취소한다',async t=>{
  const f=fixture(t);f.host.click('mode','existing');f.host.input('path','C:/typed');f.host.click('browse','path');await settle();
  assert.match(f.ui.render(),/data-csetup-field="path" value="C:\/typed"/);assert.equal(f.calls.length,0);assert.equal(f.saved.length,0);
  const late=deferred();f.pickResult=late.promise;f.host.click('browse','path');await settle();const beforeReset=f.pickerCancels;
  f.ui.reset();assert.equal(f.picks.at(-1).signal.aborted,true);assert.equal(f.pickerCancels,beforeReset+1);late.resolve('C:/late');await settle();
  assert.match(f.ui.render(),/I already have ComfyUI/);assert.doesNotMatch(f.ui.render(),/C:\/late/);
  const leaving=deferred();f.pickResult=leaving.promise;f.host.click('mode','existing');f.host.input('path','D:/keep');f.host.click('browse','path');await settle();const count=f.renders;
  f.controller.abort();assert.equal(f.picks.at(-1).signal.aborted,true);leaving.resolve('D:/ignored');await settle();
  assert.equal(f.renders,count);assert.doesNotMatch(f.ui.render(),/D:\/ignored/);assert.match(f.ui.render(),/D:\/keep/);
});

test('안내의 디스크 경로 선택도 같은 선택기를 사용하고 선택 오류 후 재시도할 수 있다',async t=>{
  const f=fixture(t);f.host.click('mode','guide');f.host.input('diskPath','D:/before');f.pickResult='E:/chosen';f.host.click('browse','diskPath');await settle();
  assert.equal(f.picks[0].initialPath,'D:/before');assert.match(f.ui.render(),/data-csetup-field="diskPath" value="E:\/chosen"/);assert.deepEqual(f.calls,[]);
  f.host.click('system');await settle();assert.deepEqual(f.calls.at(-1),{route:'/setup/system',body:{path:'E:/chosen'}});
  f.pickError='Selection failed.';f.host.click('browse','diskPath');await settle();assert.match(f.ui.render(),/Selection failed/);assert.match(f.ui.render(),/E:\/chosen/);
  f.pickError='';f.pickResult='F:/retry';f.host.click('browse','diskPath');await settle();assert.match(f.ui.render(),/F:\/retry/);assert.doesNotMatch(f.ui.render(),/Selection failed/);
});

test('선택기로 다른 설치 폴더를 고르면 기존 분석은 오래된 상태가 되고 바로 등록되지 않는다',async t=>{
  const f=fixture(t);await analyze(f);f.pickResult='D:/different';f.host.click('browse','path');await settle();
  assert.equal(f.host.register.disabled,true);assert.equal(f.host.warning.hidden,false);
  f.host.click('register');await settle();assert.equal(f.saved.length,0);assert.match(f.ui.render(),/Analyze the selected folder/);
  f.inspect=inspection('D:/different');f.host.click('inspect');await settle();assert.deepEqual(f.calls.at(-1).body,{path:'D:/different'});
});
