import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { createComfyRuntime, defaultComfyLaunchOptions, inspectComfyCapabilities, parseComfyArguments, validateComfyLaunchOptions } from '../backend/comfy-runtime.mjs';
const allFlags=['--listen','--port','--cpu','--normalvram','--highvram','--disable-dynamic-vram','--lowvram','--novram','--gpu-only','--enable-manager','--disable-manager-ui','--enable-manager-legacy-ui','--use-sage-attention','--use-flash-attention','--use-pytorch-cross-attention','--use-split-cross-attention','--use-quad-cross-attention','--use-ck-attention','--disable-smart-memory','--output-directory','--models-directory','--extra-model-paths-config','--preview-method','--reserve-vram'];
async function fixture(t,{script='console.log("fixture stdout"); console.error("fixture stderr");setInterval(()=>{},1000);',caps=allFlags,options={}}={}){
 const temp=await mkdtemp(join(tmpdir(),'awiw-runtime-')),root=join(temp,'ComfyUI'),dir=join(temp,'awiw');await mkdir(join(root,'comfy'),{recursive:true});await writeFile(join(root,'main.py'),script);await writeFile(join(root,'comfy','cli_args.py'),caps.map(flag=>`parser.add_argument("${flag}", help="fixture")`).join('\n'));
 const listener=createServer();await new Promise(done=>listener.listen(0,'127.0.0.1',done));const port=listener.address().port;await new Promise(done=>listener.close(done));
 const env={id:'fixture-env',name:'Fixture',root,python:process.execPath,url:`http://127.0.0.1:${port}/`};
 const service=await createComfyRuntime({dir,getEnv:id=>id===env.id?env:null,probeIntervalMs:40,startupTimeoutMs:150,...options});
 const call=(action,body,method=body?'POST':'GET',query=new URLSearchParams())=>service.handle({method,path:`/api/comfy/environments/${env.id}/${action}`,body,query}).then(result=>result?.data??result);
 t.after(async()=>{await service.close();await rm(temp,{recursive:true,force:true});});return{temp,root,dir,env,service,call,port};
}
async function until(task,predicate){for(let i=0;i<200;i++){const value=await task();if(predicate(value))return value;await new Promise(done=>setTimeout(done,20));}throw new Error('Fixture timed out');}

test('installed literal option catalog drives availability and structured validation',async t=>{
 const f=await fixture(t,{caps:['--cpu','--lowvram','--preview-method']});const caps=await inspectComfyCapabilities(f.env);
 assert.equal(caps.known,true);assert.equal(caps.memory.find(row=>row.id==='cpu').available,true);assert.equal(caps.memory.find(row=>row.id==='conserve_vram').available,false);
 const plan=await validateComfyLaunchOptions(f.env,{memory:'cpu',advancedArguments:'--preview-method "latent2rgb"'});assert.deepEqual(plan.args,['--cpu','--preview-method','latent2rgb']);assert.ok(plan.command.includes('--listen'));
 await assert.rejects(validateComfyLaunchOptions(f.env,{memory:'conserve_vram'}),/disable-dynamic-vram/);await assert.rejects(validateComfyLaunchOptions(f.env,{advancedArguments:'--port 9999'}),/dedicated control/);await assert.rejects(validateComfyLaunchOptions(f.env,{memory:'cpu',attention:'sage'}),/CPU mode/);
 assert.deepEqual(parseComfyArguments('--path "C:\\models with spaces"'),['--path','C:\\models with spaces']);assert.throws(()=>parseComfyArguments('--cpu && bad'),/shell commands/);assert.throws(()=>parseComfyArguments('--cpu\nexit'),/single line/);
});
test('missing catalog allows defaults but never pretends optional arguments are supported',async t=>{
 const f=await fixture(t,{caps:[]});assert.equal((await f.call('launch-options')).capabilities.known,false);const plan=await f.call('launch-options/preview',{config:defaultComfyLaunchOptions()});assert.ok(plan.warnings.length);await assert.rejects(f.call('launch-options/preview',{config:{advancedArguments:'--unknown'}}),/does not declare/);
});
test('presets remember the last selection across restart instead of reselecting the default',async t=>{
 const f=await fixture(t);let options=await f.call('launch-options/presets',{action:'save',name:'CPU work',config:{memory:'cpu'}});const id=options.selectedPresetId;assert.equal(options.config.memory,'cpu');
 options=await f.call('launch-options/presets',{action:'save',id,name:'Renamed',config:{memory:'high_vram'}});assert.equal(options.presets.find(p=>p.id===id).name,'Renamed');
 await f.call('launch-options/presets',{action:'default',id});await f.call('launch-options/presets',{action:'select',id:'default'});await f.service.close();
 const restarted=await createComfyRuntime({dir:f.dir,getEnv:()=>f.env});
 const call=(body)=>restarted.handle({method:body?'POST':'GET',path:`/api/comfy/environments/${f.env.id}/launch-options${body?'/presets':''}`,body}).then(result=>result.data);
 try {
  const restored=await call();assert.equal(restored.selectedPresetId,'default');assert.equal(restored.defaultPresetId,id);assert.equal(restored.config.memory,'automatic');
  await assert.rejects(call({action:'delete',id:'default'}),/built-in/);
  await call({action:'select',id});options=await call({action:'delete',id});assert.equal(options.defaultPresetId,'default');assert.equal(options.selectedPresetId,'default');
 } finally {await restarted.close();}
});
test('each environment restores its own selection and missing selections fall back to a valid default',async t=>{
 const f=await fixture(t);const options=await f.call('launch-options/presets',{action:'save',name:'Saved CPU',config:{memory:'cpu'}});const id=options.selectedPresetId;
 await f.service.close();
 const file=join(f.dir,'runtime.json'),saved=JSON.parse(await readFile(file,'utf8')),base=saved.environments[f.env.id];
 saved.environments.other={...structuredClone(base),defaultPresetId:id,selectedPresetId:'default'};
 saved.environments.missing={...structuredClone(base),defaultPresetId:id,selectedPresetId:'deleted'};
 saved.environments.legacy={...structuredClone(base),defaultPresetId:id};delete saved.environments.legacy.selectedPresetId;
 saved.environments.invalid={...structuredClone(base),defaultPresetId:'deleted',selectedPresetId:'deleted'};
 await writeFile(file,JSON.stringify(saved));
 const restarted=await createComfyRuntime({dir:f.dir,getEnv:envId=>({...f.env,id:envId})});
 try {
  for (const [envId,selectedPresetId,memory] of [[f.env.id,id,'cpu'],['other','default','automatic'],['missing',id,'cpu'],['legacy',id,'cpu'],['invalid','default','automatic']]) {
   const restored=(await restarted.handle({method:'GET',path:`/api/comfy/environments/${envId}/launch-options`})).data;
   assert.equal(restored.selectedPresetId,selectedPresetId,envId);assert.equal(restored.config.memory,memory,envId);
  }
  const persisted=JSON.parse(await readFile(file,'utf8')).environments;
  assert.equal(persisted[f.env.id].selectedPresetId,id);assert.equal(persisted.other.selectedPresetId,'default');assert.equal(persisted.missing.selectedPresetId,id);assert.equal(persisted.invalid.defaultPresetId,'default');
 } finally {await restarted.close();}
});
test('an explicit launch remembers its preset without saving one-time options and invalid launches do not change selection',async t=>{
 const f=await fixture(t);const options=await f.call('launch-options/presets',{action:'save',name:'CPU work',config:{memory:'cpu'}}),id=options.selectedPresetId;
 await f.call('launch-options/presets',{action:'select',id:'default'});
 await assert.rejects(f.call('runtime/start',{presetId:id,config:{advancedArguments:'--unknown'}}),/does not declare/);
 assert.equal((await f.call('launch-options')).selectedPresetId,'default');
 const started=await f.call('runtime/start',{presetId:id,config:{memory:'high_vram'}});
 assert.equal(started.runtime.presetId,id);assert.equal(started.runtime.config.memory,'high_vram');
 assert.equal(f.service.modelHubConfig(f.env.id).memory,'high_vram','Model Hub follows active one-time launch settings');
 assert.deepEqual(f.service.modelHubContext(f.env.id),{configSource:'running',presetName:'CPU work'});
 const hubConfig=f.service.modelHubConfig(f.env.id);hubConfig.memory='cpu';assert.equal(f.service.modelHubConfig(f.env.id).memory,'high_vram','Model Hub receives a copy');
 await until(()=>f.call('runtime'),s=>s.logs.entries.some(row=>row.text.includes('fixture stdout')));
 await f.call('runtime/stop',{});await f.service.close();
 const restarted=await createComfyRuntime({dir:f.dir,getEnv:()=>f.env});
 try {
  const restored=(await restarted.handle({method:'GET',path:`/api/comfy/environments/${f.env.id}/launch-options`})).data;
  assert.equal(restored.selectedPresetId,id);assert.equal(restored.defaultPresetId,'default');assert.equal(restored.config.memory,'cpu');
  assert.equal(restarted.modelHubConfig(f.env.id).memory,'cpu','when stopped, Model Hub follows the remembered preset');
  assert.deepEqual(restarted.modelHubContext(f.env.id),{configSource:'preset',presetName:'CPU work'});
 } finally {await restarted.close();}
});
test('path overrides and generated YAML stay in AWIW storage and preserve original models',async t=>{
 const f=await fixture(t),models=join(f.temp,'models'),output=join(f.temp,'outputs');await mkdir(join(models,'loras'),{recursive:true});await mkdir(join(models,'checkpoints'));await mkdir(output);await writeFile(join(models,'loras','model.safetensors'),'untouched');
 const yaml=await f.call('launch-options/model-paths',{folder:models});assert.ok(yaml.path.startsWith(f.dir));assert.deepEqual(yaml.categories.sort(),['checkpoints','loras']);const text=await readFile(yaml.path,'utf8');assert.match(text,/base_path/);
 assert.equal(yaml.folder,models);assert.equal(yaml.managed,true);assert.deepEqual(yaml.folders,[models]);
 const plan=await f.call('launch-options/preview',{config:{outputDirectory:output,modelsDirectory:models,extraModelPathsConfigs:[yaml.path]}});assert.ok(plan.args.includes('--extra-model-paths-config'));assert.equal(await readFile(join(models,'loras','model.safetensors'),'utf8'),'untouched');
 const options=await f.call('launch-options/presets',{action:'save',name:'Additional models',config:{extraModelPathsConfigs:[yaml.path]}});assert.equal(options.config.modelsDirectory,'');assert.equal(options.modelPaths.defaultModelsDirectory,join(f.root,'models'));assert.equal(options.modelPaths.configs[0].folder,models);assert.equal(options.modelPaths.configs[0].managed,true);
 await assert.rejects(f.call('launch-options/preview',{config:{outputDirectory:'relative'}}),/full folder/);
});
test('literal script import previews settings without executing scripts or changing registered address',async t=>{
 const f=await fixture(t),script=join(f.root,'run.bat');await writeFile(script,'@echo off\npython main.py --cpu --port 9999 --preview-method auto\npause\n');const plan=await f.call('launch-options/import-script',{path:script});assert.equal(plan.config.memory,'cpu');assert.ok(plan.command.includes(String(f.port)));assert.ok(!plan.command.includes('9999'));assert.equal((await f.call('runtime')).history.length,0);
 await writeFile(script,'python main.py --cpu && evil\n');await assert.rejects(f.call('launch-options/import-script',{path:script}),/Variables|chaining/);
 await writeFile(script,'python main.py --cpu --highvram\n');await assert.rejects(f.call('launch-options/import-script',{path:script}),/conflicting memory/);
});
test('stdout/stderr persist during execution and split Unicode is decoded intact; slow startup is distinct from ready',async t=>{
 const script='const bytes=Buffer.from("한글 출력\\n");process.stdout.write(bytes.subarray(0,2));setTimeout(()=>process.stdout.write(bytes.subarray(2)),20);console.error("fixture warning");setInterval(()=>{},1000);';
 const f=await fixture(t,{script});const started=await f.call('runtime/start',{});assert.equal(started.runtime.owned,true);assert.equal(started.runtime.state,'starting');
 const active=await until(()=>f.call('runtime'),s=>s.runtime.state==='starting-slow'&&s.logs.entries.some(row=>row.text.includes('한글 출력')));assert.ok(active.logs.entries.some(row=>row.stream==='stderr'));assert.match(await readFile(active.logs.path,'utf8'),/한글 출력/);assert.equal(active.runtime.readyAt,'');
 await f.call('runtime/stop',{});const stopped=await f.call('runtime');assert.equal(stopped.runtime.state,'stopped');assert.equal(stopped.runtime.owned,false);assert.ok(stopped.logs.entries.length);
 const downloaded=await f.call('runtime/log-file',undefined,'GET',new URLSearchParams({runId:started.runtime.id}));assert.match(await downloaded.file.handle.readFile('utf8'),/fixture warning/);await downloaded.file.handle.close();
});
test('Comfy subprocess uses explicit UTF-8 even when its parent requests a Windows code page',async t=>{
 const previous=Object.fromEntries(['PYTHONIOENCODING','PYTHONUTF8'].map(key=>[key,process.env[key]]));
 t.after(()=>{for(const [key,value] of Object.entries(previous))if(value===undefined)delete process.env[key];else process.env[key]=value;});
 process.env.PYTHONIOENCODING='cp949';process.env.PYTHONUTF8='0';
 const script='console.log(JSON.stringify({io:process.env.PYTHONIOENCODING,utf8:process.env.PYTHONUTF8,unbuffered:process.env.PYTHONUNBUFFERED}));';
 const f=await fixture(t,{script});await f.call('runtime/start',{});
 const finished=await until(()=>f.call('runtime'),s=>s.runtime.state==='failed'&&!s.runtime.owned);
 const output=finished.logs.entries.filter(row=>row.stream==='stdout').map(row=>row.text).join('');
 assert.deepEqual(JSON.parse(output),{io:'utf-8',utf8:'1',unbuffered:'1'});
 assert.equal(process.env.PYTHONIOENCODING,'cp949');assert.equal(process.env.PYTHONUTF8,'0');
});
test('one-byte UTF-8 output preserves Korean, symbols, emoji and ANSI on both streams and after reopening saved logs',async t=>{
 const expected={stdout:'[JoyCaption] ℹ️ 모델 정보를 확인해요. ✅\n\u001b[32m준비 완료 🚀\u001b[0m\n',stderr:'[Warning] ⚠️ 경고: 파일을 확인하세요. ❌\n'};
 const script=`const values=${JSON.stringify(expected)};const streams=Object.entries(values).map(([stream,text])=>({stream,bytes:Buffer.from(text),index:0}));const timer=setInterval(()=>{for(const item of streams)if(item.index<item.bytes.length)process[item.stream].write(item.bytes.subarray(item.index,++item.index));if(streams.every(item=>item.index===item.bytes.length))clearInterval(timer);},3);`;
 const f=await fixture(t,{script});await f.call('runtime/start',{});
 const finished=await until(()=>f.call('runtime'),s=>s.runtime.state==='failed'&&!s.runtime.owned);
 for(const [stream,text] of Object.entries(expected))assert.equal(finished.logs.entries.filter(row=>row.stream===stream).map(row=>row.text).join(''),text);
 const persisted=await readFile(join(f.dir,'runtime-logs',finished.runtime.id+'.jsonl'),'utf8');
 const persistedEntries=persisted.trim().split('\n').map(line=>JSON.parse(line));
 for(const [stream,text] of Object.entries(expected))assert.equal(persistedEntries.filter(row=>row.stream===stream).map(row=>row.text).join(''),text);
 assert.ok(!persisted.includes('\ufffd'));
 const originalLog=await readFile(finished.logs.path,'utf8');assert.ok(!originalLog.includes('\ufffd'));
 await f.service.close();
 const reopened=await createComfyRuntime({dir:f.dir,getEnv:()=>f.env});
 try{
  const restored=(await reopened.handle({method:'GET',path:`/api/comfy/environments/${f.env.id}/runtime`})).data;
  for(const [stream,text] of Object.entries(expected))assert.equal(restored.logs.entries.filter(row=>row.stream===stream).map(row=>row.text).join(''),text);
  assert.equal(await readFile(finished.logs.path,'utf8'),originalLog);
  assert.equal(await readFile(join(f.dir,'runtime-logs',finished.runtime.id+'.jsonl'),'utf8'),persisted);
 }finally{await reopened.close();}
});
test('HTTP readiness, restart, historical output and exit failures are reported separately',async t=>{
 const script='const http=require("node:http"); const port=Number(process.argv[process.argv.indexOf("--port")+1]); console.log("starting fixture"); setTimeout(()=>http.createServer((q,s)=>{s.setHeader("Content-Type","application/json");s.end(JSON.stringify({system:{},devices:[]}));}).listen(port,"127.0.0.1"),120);';
 const f=await fixture(t,{script});await f.call('runtime/start',{});const ready=await until(()=>f.call('runtime'),s=>s.runtime.state==='running');assert.ok(ready.runtime.readyAt);const first=ready.runtime.id;
 await assert.rejects(f.call('runtime/start',{}),/already managed/);await f.call('runtime/restart',{config:{memory:'cpu'}});const second=await until(()=>f.call('runtime'),s=>s.runtime.state==='running');assert.notEqual(second.runtime.id,first);assert.equal(second.runtime.config.memory,'cpu');assert.equal(second.history.length,2);
 const old=await f.call('runtime/logs',{runId:first});assert.ok(old.entries.some(row=>row.text.includes('ComfyUI stopped')));await f.call('runtime/stop',{});
 await writeFile(join(f.root,'main.py'),'console.error("IMPORT FAILURE");process.exit(7);');await f.call('runtime/start',{});const failed=await until(()=>f.call('runtime'),s=>s.runtime.state==='failed');assert.equal(failed.runtime.exitCode,7);assert.match(failed.runtime.error,/code 7/);assert.ok(failed.logs.entries.some(row=>row.text.includes('IMPORT FAILURE')));
});
test('external listeners and busy environments cannot be taken over or restarted',async t=>{
 const f=await fixture(t);await assert.rejects(f.call('runtime/stop',{}),/does not own/);await assert.rejects(f.call('runtime/restart',{}),/started by AWIW/);
 const server=createServer();await new Promise(done=>server.listen(f.port,'127.0.0.1',done));t.after(()=>new Promise(done=>server.close(done)));await assert.rejects(f.call('runtime/start',{}),/already in use/);
 const busy=await createComfyRuntime({dir:join(f.temp,'busy'),getEnv:()=>f.env,isEnvironmentBusy:()=>true});t.after(()=>busy.close());await assert.rejects(busy.handle({method:'POST',path:`/api/comfy/environments/${f.env.id}/runtime/start`,body:{}}),/environment action/);
});
test('saved sessions survive service restart with readable logs and interrupted state',async t=>{
 const f=await fixture(t);await f.call('runtime/start',{});await until(()=>f.call('runtime'),s=>s.logs.entries.some(row=>row.text.includes('fixture stdout')));await f.call('runtime/stop',{});const saved=JSON.parse(await readFile(join(f.dir,'runtime.json'),'utf8'));saved.runs[0].state='running';await writeFile(join(f.dir,'runtime.json'),JSON.stringify(saved));
 const reopened=await createComfyRuntime({dir:f.dir,getEnv:()=>f.env});t.after(()=>reopened.close());const status=(await reopened.handle({method:'GET',path:`/api/comfy/environments/${f.env.id}/runtime`})).data;assert.equal(status.runtime.state,'interrupted');assert.equal(status.runtime.owned,false);assert.ok(status.logs.entries.some(row=>row.text.includes('fixture stdout')));
});
