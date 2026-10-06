import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, lstat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { prepareComfyLoraTransfer } from '../backend/comfy-lora-transfer.mjs';
import { createComfyService } from '../backend/comfy.mjs';

const signature = stat => [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(':');
async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-lora-transfer-')), root = join(directory, 'models'), file = join(root, '한글 portrait.safetensors');
  await mkdir(root); await writeFile(file, 'fixture weight bytes');
  const info = await lstat(file, { bigint: true });
  const model = {id:'lora-1',sourceId:'source-1',group:'loras',path:file,availability:'available',fileRevision:'revision-1',triggerWords:[' portrait ','portrait','details']};
  const snapshot = {model,signature:signature(info)}, library = {getFileActionModel:id => {assert.equal(id,model.id);return snapshot;},listSources:()=>[{id:model.sourceId,path:root}]};
  const environment = {id:'env-1',url:'http://127.0.0.1:8188/',root:directory};
  const resolved = {name:'한글 portrait.safetensors',path:file,size_bytes:Number(info.size),modified_ns:String(info.mtimeNs)};
  const calls = [];
  const request = async (...args) => {calls.push(args);return resolved;};
  const prepare = (body={modelId:model.id}, extra={}) => prepareComfyLoraTransfer({environment,library,request,body,...extra});
  const cleanup=[];
  t.after(async()=>{for(const close of cleanup)await close();assert.ok(resolve(directory).startsWith(resolve(tmpdir())+sep));await rm(directory,{recursive:true,force:true});});
  return {directory,root,file,model,snapshot,library,environment,resolved,calls,prepare,cleanup};
}

test('LoRA transfer verifies the server-owned file and returns only canonical name and bounded triggers',async t=>{
  const f=await fixture(t),before=await readFile(f.file);
  const result=await f.prepare({modelId:f.model.id,path:'C:\\untrusted\\different.safetensors'});
  assert.deepEqual(result,{environmentId:'env-1',modelId:'lora-1',fileRevision:'revision-1',nodeType:'Anythingwhatiwant_LoRAStudio',verified:true,lora:{name:f.resolved.name,strengthModel:1,strengthClip:1,trainedWords:['portrait','details']}});
  assert.deepEqual(f.calls[0].slice(1),['anythingwhatiwant/lora-assets/resolve',{method:'POST',body:{path:f.file}}]);
  assert.deepEqual(await readFile(f.file),before);
  assert.equal('path' in result,false);
});

test('same filename and size from another path cannot satisfy exact-file verification',async t=>{
  const f=await fixture(t); f.resolved.path=join(f.directory,f.resolved.name);
  await writeFile(f.resolved.path,await readFile(f.file));
  await assert.rejects(f.prepare(),error=>error.statusCode===409&&/same LoRA file/.test(error.message));
});

test('stale indexed files and file revisions fail before any Comfy request',async t=>{
  const f=await fixture(t);
  await assert.rejects(f.prepare({modelId:f.model.id,fileRevision:'old'}),error=>error.statusCode===409);
  await writeFile(f.file,'changed file bytes');
  await assert.rejects(f.prepare(),error=>error.statusCode===409&&/since it was indexed/.test(error.message));
  assert.equal(f.calls.length,0);
});

test('a file changing during native resolution is rejected by a second stat',async t=>{
  const f=await fixture(t);
  await assert.rejects(f.prepare(undefined,{request:async()=>{await writeFile(f.file,'changed during request');return f.resolved;}}),error=>error.statusCode===409);
});

test('missing endpoint, shadowed files, and invalid native identity remain explicit conflicts',async t=>{
  const f=await fixture(t);
  for(const upstreamStatus of [404,409]) await assert.rejects(f.prepare(undefined,{request:async()=>{throw Object.assign(new Error('upstream'),{upstreamStatus});}}),error=>error.statusCode===409);
  for(const override of [{name:'../escape.safetensors'},{name:'/absolute.safetensors'},{size_bytes:f.resolved.size_bytes+1},{modified_ns:'0'}]) await assert.rejects(f.prepare(undefined,{request:async()=>({...f.resolved,...override})}),error=>error.statusCode===409);
});

test('non-LoRA, missing, outside-source and remote assets cannot be prepared',async t=>{
  const f=await fixture(t);
  await assert.rejects(f.prepare(undefined,{environment:{...f.environment,url:'http://192.168.0.10:8188/'}}),error=>error.statusCode===409);
  f.model.group='checkpoints';await assert.rejects(f.prepare(),error=>error.statusCode===400);
  f.model.group='loras';f.model.availability='missing';await assert.rejects(f.prepare(),error=>error.statusCode===409);
  f.model.availability='available';f.model.path=join(f.directory,'outside.safetensors');await assert.rejects(f.prepare(),error=>error.statusCode===409);
  assert.equal(f.calls.length,0);
});

test('Comfy service route uses its injected library and configured authenticated connection',async t=>{
  const f=await fixture(t),requests=[];
  const server=createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;requests.push({method:req.method,path:req.url,authorization:req.headers.authorization,body:JSON.parse(raw)});res.setHeader('Content-Type','application/json');res.end(JSON.stringify(f.resolved));});
  await listenForFetch(server);
  const service=await createComfyService({dataDir:join(f.directory,'data'),library:f.library});
  f.cleanup.push(async()=>{try{await service.close();}finally{server.closeAllConnections();await new Promise(done=>server.close(done));}});
  const environment=(await service.handle({method:'POST',path:'/api/comfy/environments',body:{name:'fixture',url:`http://127.0.0.1:${server.address().port}/`,root:f.directory,token:'fixture-token'}})).data;
  const result=await service.handle({method:'POST',path:`/api/comfy/environments/${environment.id}/lora-transfer`,body:{modelId:f.model.id}});
  assert.equal(result.data.environmentId,environment.id);assert.equal(result.data.lora.name,f.resolved.name);
  assert.deepEqual(requests,[{method:'POST',path:'/anythingwhatiwant/lora-assets/resolve',authorization:'Bearer fixture-token',body:{path:f.file}}]);
});
