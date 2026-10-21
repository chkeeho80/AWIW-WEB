import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, stat, rename, rmdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { createComfyRuntime, defaultComfyLaunchOptions, inspectComfyCapabilities, parseComfyArguments, validateComfyLaunchOptions } from '../backend/comfy-runtime.mjs';
import { captureOwnedRuntimeRestarts, compactRuntimeRestarts, restoreOwnedRuntimeRestarts } from '../backend/app-supervisor.mjs';
const allFlags=['--listen','--port','--cpu','--normalvram','--highvram','--disable-dynamic-vram','--lowvram','--novram','--gpu-only','--enable-manager','--disable-manager-ui','--enable-manager-legacy-ui','--use-sage-attention','--use-flash-attention','--use-pytorch-cross-attention','--use-split-cross-attention','--use-quad-cross-attention','--use-ck-attention','--disable-smart-memory','--output-directory','--models-directory','--extra-model-paths-config','--preview-method','--reserve-vram'];
async function fixture(t,{script='console.log("fixture stdout"); console.error("fixture stderr");setInterval(()=>{},1000);',caps=allFlags,options={}}={}){
 const temp=await mkdtemp(join(tmpdir(),'awiw-runtime-')),root=join(temp,'ComfyUI'),dir=join(temp,'awiw');await mkdir(join(root,'comfy'),{recursive:true});await writeFile(join(root,'main.py'),script);await writeFile(join(root,'comfy','cli_args.py'),caps.map(flag=>`parser.add_argument("${flag}", help="fixture")`).join('\n'));
 const listener=createServer();await listenForFetch(listener);const port=listener.address().port;await new Promise(done=>listener.close(done));
 const env={id:'fixture-env',name:'Fixture',root,python:process.execPath,url:`http://127.0.0.1:${port}/`};
 const service=await createComfyRuntime({dir,appRoot:temp,getEnv:id=>id===env.id?env:null,probeIntervalMs:40,startupTimeoutMs:150,...options});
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
test('generation preview is explicit while legacy preview arguments keep their original launch behavior',async t=>{
 const f=await fixture(t);
 const legacy={memory:'automatic',advancedArguments:'--preview-method auto'};
 const original=structuredClone(legacy),plan=await validateComfyLaunchOptions(f.env,legacy);
 assert.deepEqual(legacy,original,'Reading an old configuration must not change it.');
 assert.equal(plan.config.previewMethod,'default');
 assert.deepEqual(plan.args,['--preview-method','auto']);
 assert.deepEqual((await validateComfyLaunchOptions(f.env,{})).args,[],'A new configuration must retain the installation defaults.');
 for(const method of ['none','auto','latent2rgb','taesd']){
  const explicit=await validateComfyLaunchOptions(f.env,{previewMethod:method});
  assert.deepEqual(explicit.args,['--preview-method',method]);
 }
 await assert.rejects(validateComfyLaunchOptions(f.env,{previewMethod:'unknown'}),/Unknown previewMethod/);
 for(const advancedArguments of ['--preview-method auto','--preview-method=auto'])
  await assert.rejects(validateComfyLaunchOptions(f.env,{previewMethod:'auto',advancedArguments}),/already set in Additional arguments/);
});
test('an installation without preview support offers only the unchanged installation default',async t=>{
 const f=await fixture(t,{caps:['--cpu']});
 const capabilities=await inspectComfyCapabilities(f.env);
 assert.deepEqual(capabilities.previewMethod.filter(item=>item.available).map(item=>item.id),['default']);
 assert.deepEqual((await validateComfyLaunchOptions(f.env,{memory:'cpu'})).args,['--cpu']);
 await assert.rejects(validateComfyLaunchOptions(f.env,{previewMethod:'auto'}),/does not declare.*preview-method/);
});
test('0.38-style CLI retains automatic VRAM policy and rejects obsolete normal-VRAM selection',async t=>{
 const f=await fixture(t,{caps:[...allFlags.filter(flag=>flag!=='--normalvram'),'--vram-headroom','--enable-dynamic-vram','--fast-disk']});
 const capabilities=await inspectComfyCapabilities(f.env);
 assert.equal(capabilities.memory.find(item=>item.id==='normal_vram').available,false);
 const automatic=await validateComfyLaunchOptions(f.env,{memory:'automatic',attention:'sage',manager:'enabled'});
 assert.deepEqual(automatic.args,['--enable-manager','--use-sage-attention']);
 assert.deepEqual((await validateComfyLaunchOptions(f.env,{memory:'conserve_vram'})).args,['--disable-dynamic-vram','--lowvram']);
 assert.deepEqual((await validateComfyLaunchOptions(f.env,{advancedArguments:'--vram-headroom 3'})).args,['--vram-headroom','3']);
 await assert.rejects(validateComfyLaunchOptions(f.env,{memory:'normal_vram'}),/does not declare.*normalvram/);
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

test('managed app restart preserves the actual temporary launch config through private IPC without rewriting its saved preset',async t=>{
 const f=await fixture(t,{caps:[...allFlags,'--vram-headroom']});
 const presetOptions=await f.call('launch-options/presets',{action:'save',name:'Saved defaults',config:{memory:'cpu',attention:'pytorch'}});
 const presetId=presetOptions.selectedPresetId,presetBefore=structuredClone(presetOptions.presets.find(item=>item.id===presetId));
 const output=join(f.temp,'output'),models=join(f.temp,'models'),yaml=join(f.temp,'paths.yaml');
 await mkdir(output);await mkdir(models);await writeFile(yaml,'models: {}\n');
 const started=await f.call('runtime/start',{presetId,config:{...defaultComfyLaunchOptions(),memory:'cpu',attention:'pytorch',manager:'enabled',
  previewMethod:'auto',disableSmartMemory:true,outputDirectory:output,modelsDirectory:models,extraModelPathsConfigs:[yaml],advancedArguments:'--vram-headroom 2'}});
 const receipt=await captureOwnedRuntimeRestarts({listEnvironments:async()=>[f.env],runtime:f.service.operations});
 assert.deepEqual(receipt,[{environmentId:f.env.id,presetId,config:started.runtime.config}]);
 assert.equal(receipt[0].config.advancedArguments,'--vram-headroom 2');
 await f.service.close();
 const replacement=await createComfyRuntime({dir:f.dir,appRoot:f.temp,getEnv:id=>id===f.env.id?f.env:null,probeIntervalMs:40,startupTimeoutMs:150});
 try{
  const failures=[];
  // Child -> supervisor -> replacement child is a JSON-only private channel.
  const bootstrap=compactRuntimeRestarts(JSON.parse(JSON.stringify(compactRuntimeRestarts(receipt))));
  await restoreOwnedRuntimeRestarts({runtime:replacement.operations},bootstrap,detail=>failures.push(detail));
  assert.deepEqual(failures,[]);
  const restored=await replacement.operations.readRuntime({environmentId:f.env.id});
  assert.notEqual(restored.runtime.id,started.runtime.id);
  assert.equal(restored.runtime.owned,true);
  assert.deepEqual(restored.runtime.config,started.runtime.config,'Every actual launch option is retained, including custom model/output paths.');
  assert.ok(restored.runtime.command.includes('--vram-headroom'));
  assert.equal(restored.runtime.command[restored.runtime.command.indexOf('--vram-headroom')+1],'2');
  assert.ok(restored.history.some(run=>run.id===started.runtime.id&&run.state==='stopped'),'Prior launch provenance remains saved.');
  const saved=await replacement.operations.readLaunchOptions({environmentId:f.env.id});
  assert.deepEqual(saved.presets.find(item=>item.id===presetId),presetBefore);
  assert.equal(saved.config.advancedArguments,'','The selected saved preset keeps its original options.');
  const summary=await replacement.operations.readRuntime({environmentId:f.env.id,view:'summary'});
  assert.equal(summary.runtime.config,undefined);assert.equal(summary.runtime.command,undefined);
  await assert.rejects(replacement.operations.startRuntime({environmentId:f.env.id,presetId,config:started.runtime.config,view:'summary'}),/supported summary Launcher request fields/);
 }finally{await replacement.close();}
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
 let receivedFirst;const firstChunk=new Promise(resolve=>{receivedFirst=resolve;}),chunks=[];
 const script='const fs=require("node:fs"),bytes=Buffer.from("한글 출력\\n");process.stdout.write(bytes.subarray(0,2));console.error("fixture warning");const gate=setInterval(()=>{if(fs.existsSync("release-unicode")){clearInterval(gate);process.stdout.write(bytes.subarray(2));}},5);setInterval(()=>{},1000);';
 const f=await fixture(t,{script,options:{spawnProcess(...args){
  const child=spawn(...args),pipe=child.stdout,forward=new PassThrough();child.stdout=forward;
  pipe.on('data',bytes=>{chunks.push(Buffer.from(bytes));forward.write(bytes);if(chunks.length===1)receivedFirst();});
  pipe.on('end',()=>forward.end());return child;
 }}});
 const started=await f.call('runtime/start',{});assert.equal(started.runtime.owned,true);assert.equal(started.runtime.state,'starting');
 await firstChunk;
 assert.deepEqual(chunks,[Buffer.from('한글 출력\n').subarray(0,2)],'The second child write is held until the first incomplete UTF-8 sequence really crosses the pipe.');
 const partial=await f.call('runtime');
 assert.equal(partial.logs.entries.filter(row=>row.stream==='stdout').map(row=>row.text).join(''),'','An incomplete UTF-8 character must not leak as replacement text.');
 await writeFile(join(f.root,'release-unicode'),'continue');
 const active=await until(()=>f.call('runtime'),s=>s.runtime.state==='starting-slow'&&s.logs.entries.some(row=>row.text.includes('한글 출력')));
 assert.ok(active.logs.entries.some(row=>row.stream==='stderr'));assert.equal(active.runtime.readyAt,'');
 assert.deepEqual(Buffer.concat(chunks),Buffer.from('한글 출력\n'));
 // Live tail entries precede asynchronous persistence. The public download
 // operation joins pending writes; reading logs.path directly has no such barrier.
 const live=await f.call('runtime/log-file',undefined,'GET',new URLSearchParams({runId:started.runtime.id}));
 try{assert.match(await live.file.handle.readFile('utf8'),/한글 출력/);}finally{await live.file.handle.close();}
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

test('failed runtime state writes do not prevent releasing an owned process and later saves recover', async t => {
 const f = await fixture(t);
 const started = await f.call('runtime/start', {});
 const file = join(f.dir, 'runtime.json'), backup = file + '.before-failure';
 await rename(file, backup); await mkdir(file);
 try {
  await assert.rejects(f.call('runtime/stop', {}));
  assert.equal(f.service.isActive(f.env.id), false, 'Disk failure must not retain process ownership.');
  assert.throws(() => process.kill(started.runtime.pid, 0), 'The owned fixture child must actually exit.');
 } finally { await rmdir(file); await rename(backup, file); }
 await f.call('launch-options/presets', { action: 'select', id: 'default' });
 const saved = JSON.parse(await readFile(file, 'utf8'));
 assert.equal(saved.runs.at(-1).state, 'stopped', 'A later successful save records the released process.');
});

test('a state write failure before spawn leaves no phantom active runtime and permits a later launch', async t => {
 const f = await fixture(t);
 const file = join(f.dir, 'runtime.json'), backup = file + '.before-failure';
 await rename(file, backup); await mkdir(file);
 try {
  await assert.rejects(f.call('runtime/start', {}));
  assert.equal(f.service.isActive(f.env.id), false);
 } finally { await rmdir(file); await rename(backup, file); }
 const started = await f.call('runtime/start', {});
 assert.equal(started.runtime.owned, true);
 await f.call('runtime/stop', {});
});

test('a state write failure after spawn waits for the owned child exit before rejecting launch', async t => {
 let writes = 0, capturedPid;
 const f = await fixture(t, { options: { stateStoreFs: {
  writeFile: async (file, data, options) => {
   const saved = JSON.parse(data);
   if (saved.runs.at(-1)?.pid) capturedPid = saved.runs.at(-1).pid;
   await writeFile(file, data, options);
  },
  rename: async (from, to) => {
   if (++writes === 3) throw Object.assign(new Error('Fixture disk full after spawn'), { code: 'ENOSPC' });
   await rename(from, to);
  },
 } } });
 await assert.rejects(f.call('runtime/start', {}), /disk full after spawn/);
 assert.ok(capturedPid, 'The failure must occur after a real child was spawned.');
 assert.throws(() => process.kill(capturedPid, 0), 'Launch rejection must wait for confirmed child exit.');
 assert.equal(f.service.isActive(f.env.id), false);
 const saved = JSON.parse(await readFile(join(f.dir, 'runtime.json'), 'utf8'));
 assert.equal(saved.runs.at(-1).state, 'stopped');
 assert.equal(saved.runs.at(-1).pid, undefined);
});

test('an error from an existing child does not release ownership before its actual close event', async t => {
 let child;
 const messages = [];
 const f = await fixture(t, { options: {
  spawnProcess(...args) { child = spawn(...args); return child; },
  log(environmentId, kind, message) { messages.push({ kind, message }); },
 } });
 await f.call('runtime/start', {});
 child.emit('error', new Error('Fixture kill request refused'));
 assert.equal(f.service.isActive(f.env.id), true, 'A process error must not imply process exit.');
 assert.equal((await f.call('runtime')).runtime.owned, true);
 assert.ok(messages.some(entry => entry.kind === 'comfy-runtime-process-error' && entry.message.includes('kill request refused')));
 await f.call('runtime/stop', {});
 assert.equal(f.service.isActive(f.env.id), false);
 assert.throws(() => process.kill(child.pid, 0));
});

test('closing Launcher drains an accepted launch before collecting and releasing owned processes', async t => {
 let enter, release, child;
 const entered = new Promise(resolve => { enter = resolve; });
 const released = new Promise(resolve => { release = resolve; });
 const f = await fixture(t, { options: {
  spawnProcess(...args) { child = spawn(...args); return child; },
  stateStoreFs: { rename, async writeFile(file, data, options) {
   const saved = JSON.parse(data);
   if (saved.runs.at(-1)?.state === 'starting' && !saved.runs.at(-1).pid) { enter(); await released; }
   await writeFile(file, data, options);
  } },
 } });
 const launch = f.call('runtime/start', {});
 await entered;
 let closed = false;
 const closing = f.service.close().then(() => { closed = true; });
 assert.equal(f.service.close(), f.service.close(), 'Repeated close calls share one cleanup.');
 await assert.rejects(f.call('runtime/start', {}), error => error.statusCode === 503);
 await Promise.resolve(); assert.equal(closed, false, 'The accepted launch must settle before shutdown ends.');
 release();
 await Promise.all([launch, closing]);
 assert.ok(child?.pid, 'The accepted launch must really reach spawn before shutdown drains it.');
 assert.throws(() => process.kill(child.pid, 0));
 assert.equal(f.service.isActive(f.env.id), false);
 const saved = JSON.parse(await readFile(join(f.dir, 'runtime.json'), 'utf8'));
 assert.equal(saved.runs.at(-1).state, 'stopped');
});

test('imported model YAML extends only the selected preset and preserves other launch options and default selection', async t => {
 const f=await fixture(t), models=join(f.temp,'original','loras'), customYaml=join(f.temp,'custom.yaml');
 await mkdir(models,{recursive:true});await writeFile(join(models,'tiny.gguf'),'original');await writeFile(customYaml,'custom:\n  loras: "original/loras"\n');
 const saved=await f.call('launch-options/presets',{action:'save',name:'Current settings',config:{memory:'cpu',attention:'pytorch',extraModelPathsConfigs:[customYaml],advancedArguments:'--reserve-vram 2'}});
 const id=saved.selectedPresetId;await f.call('launch-options/presets',{action:'default',id});
 const other=await f.call('launch-options/presets',{action:'save',name:'Other settings',config:{memory:'high_vram'}});
 const otherId=other.selectedPresetId,originalOther=structuredClone(other.presets.find(row=>row.id===otherId));
 await f.call('launch-options/presets',{action:'select',id});
 const request={environmentId:f.env.id,sources:[{id:'source',path:models,category:'loras'}]};
 const result=await f.service.operations.configureImportedModelPaths(request);
 assert.equal(result.restartRequired,false);assert.equal(result.automaticRestart,false);assert.equal(result.presetId,id);
 const options=await f.call('launch-options');assert.equal(options.selectedPresetId,id);assert.equal(options.defaultPresetId,id);
 assert.equal(options.config.memory,'cpu');assert.equal(options.config.attention,'pytorch');assert.equal(options.config.advancedArguments,'--reserve-vram 2');
 assert.deepEqual(options.config.extraModelPathsConfigs,[customYaml,result.configPath]);assert.deepEqual(options.presets.find(row=>row.id===otherId),originalOther);
 const second=await f.service.operations.configureImportedModelPaths(request);assert.equal(second.configPath,result.configPath);assert.equal(second.changed,false);
 assert.equal(await readFile(join(models,'tiny.gguf'),'utf8'),'original');assert.equal(await readFile(customYaml,'utf8'),'custom:\n  loras: "original/loras"\n');
});

test('built-in preset model imports survive reopen without creating or selecting a different preset', async t => {
 const f=await fixture(t), path=join(f.temp,'source','diffusion_models');await mkdir(path,{recursive:true});
 const result=await f.service.operations.configureImportedModelPaths({environmentId:f.env.id,sources:[{path,category:'diffusion_models'}]});
 assert.equal(result.presetId,'default');await f.service.close();
 const reopened=await createComfyRuntime({dir:f.dir,getEnv:()=>f.env});
 try{const options=await reopened.operations.readLaunchOptions({environmentId:f.env.id});
 assert.equal(options.selectedPresetId,'default');assert.equal(options.defaultPresetId,'default');assert.equal(options.presets.length,1);
 assert.deepEqual(options.config.extraModelPathsConfigs,[result.configPath]);}
 finally{await reopened.close();}
});

test('model imports keep an owned process alive; an explicit restart applies new paths while preserving one-time settings', async t => {
 const f=await fixture(t), path=join(f.temp,'source','loras');await mkdir(path,{recursive:true});
 const before=await f.call('runtime/start',{config:{memory:'cpu',advancedArguments:'--reserve-vram 3'}}), pid=before.runtime.pid;
 const result=await f.service.operations.configureImportedModelPaths({environmentId:f.env.id,sources:[{path,category:'loras'}]});
 assert.equal(result.restartRequired,true);assert.equal(result.automaticRestart,false);
 const during=await f.call('runtime');assert.equal(during.runtime.pid,pid);assert.equal(during.runtime.id,before.runtime.id);assert.equal(during.runtime.stopRequested,undefined);
 assert.deepEqual(during.runtime.config.extraModelPathsConfigs,[]);
 const after=await f.call('runtime/restart',{config:{memory:'cpu',advancedArguments:'--reserve-vram 3'}});
 assert.notEqual(after.runtime.id,before.runtime.id);assert.equal(after.runtime.config.memory,'cpu');assert.equal(after.runtime.config.advancedArguments,'--reserve-vram 3');
 assert.deepEqual(after.runtime.config.extraModelPathsConfigs,[result.configPath]);assert.ok(after.runtime.command.includes(result.configPath));
});

test('model connection reports a manual restart for an external listener without claiming process ownership', async t => {
 const f=await fixture(t), path=join(f.temp,'source','loras');await mkdir(path,{recursive:true});
 const listener=createServer();await new Promise(done=>listener.listen(f.port,'127.0.0.1',done));t.after(()=>new Promise(done=>listener.close(done)));
 const result=await f.service.operations.configureImportedModelPaths({environmentId:f.env.id,sources:[{path,category:'loras'}]});
 assert.equal(result.restartRequired,true);assert.equal(result.automaticRestart,false);assert.equal((await f.call('runtime')).runtime.owned,false);
 await assert.rejects(f.call('runtime/restart',{}),/started by AWIW/);
});

test('managed runtime outputs live in visible AWIW output while explicit destinations and external installations retain their settings', async t => {
 const f=await fixture(t);f.env.setup={managed:true,origin:'awiw',installationId:'owned'};
 const expected=join(f.temp,'output','comfy');const options=await f.call('launch-options');
 assert.equal(options.config.outputDirectory,expected);assert.equal((await stat(expected)).isDirectory(),true);
 const runtime=await f.call('runtime/start',{config:{memory:'cpu'}});assert.equal(runtime.runtime.config.outputDirectory,expected);assert.ok(runtime.runtime.command.includes(expected));
 await assert.rejects(stat(join(f.root,'output')),error=>error.code==='ENOENT');await f.call('runtime/stop',{});
 const explicit=join(f.temp,'user-output');await mkdir(explicit);
 const other=await f.call('runtime/start',{config:{memory:'cpu',outputDirectory:explicit}});assert.equal(other.runtime.config.outputDirectory,explicit);await f.call('runtime/stop',{});
 delete f.env.setup;assert.equal((await f.call('launch-options')).config.outputDirectory,'');
});

test('managed output ignores metadata paths while unrelated files and explicit presets stay unchanged', async t => {
 const f=await fixture(t),visible=join(f.temp,'output','comfy'),unrelated=join(f.temp,'unrelated-assets');
 await mkdir(unrelated,{recursive:true});await writeFile(join(unrelated,'preserved.txt'),'Existing output must stay');
 f.env.setup={managed:true,origin:'awiw',installationId:'new-owned',outputDirectory:join(f.temp,'untrusted-metadata-output')};
 assert.equal((await f.call('launch-options')).config.outputDirectory,visible);assert.equal((await stat(visible)).isDirectory(),true);
 assert.equal(await readFile(join(unrelated,'preserved.txt'),'utf8'),'Existing output must stay');
 const explicit=join(f.temp,'chosen-output');await mkdir(explicit);
 const saved=await f.call('launch-options/presets',{action:'save',name:'Chosen output',config:{outputDirectory:explicit}});
 assert.equal(saved.config.outputDirectory,explicit);assert.equal((await f.call('launch-options')).config.outputDirectory,explicit);
 assert.equal(await readFile(join(unrelated,'preserved.txt'),'utf8'),'Existing output must stay');
 await assert.rejects(stat(f.env.setup.outputDirectory),error=>error.code==='ENOENT');
});

test('new managed output refuses a redirected app output ancestor without touching its destination', async t => {
 const f=await fixture(t),destination=join(f.temp,'unrelated-output');await mkdir(destination);
 await writeFile(join(destination,'preserved.txt'),'Keep unrelated files');
 await symlink(destination,join(f.temp,'output'),process.platform==='win32'?'junction':'dir');
 f.env.setup={managed:true,origin:'awiw',installationId:'new-owned'};
 await assert.rejects(f.call('launch-options'),/linked or redirected/);
 assert.equal(await readFile(join(destination,'preserved.txt'),'utf8'),'Keep unrelated files');
 await assert.rejects(stat(join(destination,'comfy')),error=>error.code==='ENOENT');
});

test('environment replacement during model config persistence rolls back stale launch preferences', async t => {
 let f,changed=false;f=await fixture(t,{options:{stateStoreFs:{rename,async writeFile(file,data,options){
  await writeFile(file,data,options);if(!changed&&JSON.parse(data).environments['fixture-env']?.builtinModelPathsConfigs?.length){changed=true;f.env.python+='-replacement';}
 }}}});
 const path=join(f.temp,'source','loras');await mkdir(path,{recursive:true});
 await assert.rejects(f.service.operations.configureImportedModelPaths({environmentId:f.env.id,sources:[{path,category:'loras'}]}),/settings changed/);
 const persisted=JSON.parse(await readFile(join(f.dir,'runtime.json'),'utf8'));
 assert.equal(persisted.environments['fixture-env']?.builtinModelPathsConfigs,undefined);assert.equal(f.service.isActive(f.env.id),false);
});
