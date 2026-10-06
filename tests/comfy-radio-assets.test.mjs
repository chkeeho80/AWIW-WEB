import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { createRadioAudioAssets } from '../backend/comfy-radio-assets.mjs';

const signature = info => [info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].map(String).join(':');
const key = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const failure = code => error => error.statusCode === code;

async function fixture(t,{audio={},asset={},size,wrapHandle}={}) {
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-radio-assets-'));
  t.after(async()=>{
    const target=path.resolve(directory),parent=path.resolve(os.tmpdir()),relative=path.relative(parent,target);
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative) && path.basename(target).startsWith('awiw-radio-assets-'));
    await fs.rm(target,{recursive:true,force:true});
  });
  const root=path.join(directory,'ComfyUI'),input=path.join(root,'input'),sourceRoot=path.join(directory,'Assets'),sourcePath=path.join(sourceRoot,'Radio Theme.flac');
  await fs.mkdir(input,{recursive:true});await fs.mkdir(sourceRoot);const bytes=Buffer.from('fLaC registered background fixture\0bytes');await fs.writeFile(sourcePath,bytes);
  if(size!==undefined){const handle=await fs.open(sourcePath,'r+');try{await handle.truncate(size);}finally{await handle.close();}}
  const record={id:'audio_1',availability:'available',path:sourcePath,root:sourceRoot,rootIdentity:'registered-root-dev-ino',name:'Radio Theme.flac',signature:signature(await fs.lstat(sourcePath,{bigint:true})),...asset};
  const calls=[],opened=[],closed=[],metadata={duration:12,sampleRate:24000,channels:1,...audio};let recordCalls=0;
  const gallery={
    async getDeletionAsset(assetId){calls.push({method:'asset',assetId});recordCalls++;return {...record};},
    async handle(request){calls.push(request);if(request.path.endsWith('/file')){const handle=await fs.open(sourcePath,'r');opened.push(handle);const tracked={stat:options=>handle.stat(options),read:(...args)=>handle.read(...args),async close(){closed.push(handle);await handle.close();}};return {file:{handle:wrapHandle?wrapHandle(tracked):tracked,mime:'audio/flac'}};}return {data:{metadata:{audio:metadata}}};},
  };
  const service=createRadioAudioAssets({gallery}),environment={url:'http://127.0.0.1:8188',root},connection={system:{system:{os:process.platform,argv:[path.join(root,'main.py'),'--port','8188']}}};
  return {directory,root,input,sourceRoot,sourcePath,bytes,record,metadata,calls,opened,closed,gallery,environment,connection,service,get recordCalls(){return recordCalls;},stage:()=>service.stage('audio_1',environment,connection),privateFiles:async(inputRoot=input)=>fs.readdir(path.join(inputRoot,'awiw_radio')).catch(error=>{if(error.code==='ENOENT')return [];throw error;})};
}

async function junction(t,target,link) {
  try {await fs.symlink(target,link,process.platform==='win32'?'junction':'dir');return true;}
  catch(error){if(['EPERM','EACCES','ENOSYS'].includes(error.code)){t.skip('The OS does not allow linked-directory fixtures.');return false;}throw error;}
}

test('Registered background bytes are copied into a private revision path and return only a native input reference',async t=>{
  const f=await fixture(t),value=await f.stage(),revision=createHash('sha256').update(JSON.stringify([f.record.id,key(f.sourcePath),f.record.signature])).digest('hex');
  assert.deepEqual(value,{file:`awiw_radio/${revision}.flac`,revision,filename:'Radio Theme.flac'});assert.equal(path.isAbsolute(value.file),false);assert.doesNotMatch(value.file,/https?:|file:|\.\./);assert.deepEqual(Object.keys(value),['file','revision','filename']);
  assert.deepEqual(await fs.readFile(path.join(f.input,value.file)),f.bytes);assert.deepEqual(await fs.readFile(f.sourcePath),f.bytes);assert.deepEqual(await f.privateFiles(),[revision+'.flac']);assert.equal(f.opened.length,2);assert.equal(f.closed.length,2);
  assert.ok(f.calls.filter(call=>call.method==='GET').every(call=>/^\/api\/gallery\/images\/audio_1(?:\/file)?$/.test(call.path)));
});

test('Client paths and URLs cannot be used as background identities',async t=>{
  const f=await fixture(t);for(const value of ['../audio_1',f.sourcePath,'https://example.test/audio.flac','file:///audio.flac','audio_1?path=other',''])await assert.rejects(f.service.stage(value,f.environment,f.connection),failure(400));
  assert.equal(f.recordCalls,0);assert.equal(f.opened.length,0);assert.deepEqual(await f.privateFiles(),[]);
});

test('Unavailable, outside-root and non-audio registered records are rejected before opening a file',async t=>{
  for(const change of [{availability:'missing'},{id:'somebody_else'},{root:'relative-root'},{path:'relative.flac'},{path:path.join(os.tmpdir(),'unregistered.flac')},{path:path.join(os.tmpdir(),'bad.png')}]){
    const f=await fixture(t,{asset:change});await assert.rejects(f.stage(),failure(409));assert.equal(f.opened.length,0);assert.deepEqual(await f.privateFiles(),[]);
  }
});

test('Background records moved or revised after resolution cannot be staged',async t=>{
  for(const property of ['signature','path','rootIdentity','availability']){
    const f=await fixture(t),original=f.gallery.getDeletionAsset;
    f.gallery.getDeletionAsset=async id=>{const record=await original(id);if(f.recordCalls>=2)record[property]=property==='path'?path.join(f.sourceRoot,'Moved.flac'):property==='availability'?'missing':'changed';return record;};
    await assert.rejects(f.stage(),failure(409));assert.equal(f.opened.length,0);assert.deepEqual(await f.privateFiles(),[]);
  }
});

test('A changed on-disk source is rejected against its indexed identity before copying',async t=>{
  const f=await fixture(t);await fs.writeFile(f.sourcePath,'Changed bytes after indexing');await assert.rejects(f.stage(),failure(409));assert.equal(f.opened.length,0);assert.deepEqual(await f.privateFiles(),[]);
});

test('The guarded Gallery handle must match both indexed dev/ino and audio MIME',async t=>{
  for(const kind of ['identity','mime']){
    const f=await fixture(t),other=path.join(f.sourceRoot,'Different.flac');await fs.writeFile(other,f.bytes);
    const original=f.gallery.handle;f.gallery.handle=async request=>{if(!request.path.endsWith('/file'))return original(request);f.calls.push(request);const handle=await fs.open(kind==='identity'?other:f.sourcePath,'r');f.opened.push(handle);return {file:{handle:{stat:options=>handle.stat(options),async close(){f.closed.push(handle);await handle.close();}},mime:kind==='mime'?'audio/mpeg':'audio/flac'}};};
    await assert.rejects(f.stage(),failure(409));assert.equal(f.opened.length,1);assert.equal(f.closed.length,1);assert.deepEqual(await f.privateFiles(),[]);
  }
});

test('Unknown, overlong or oversized decoded audio is rejected before requesting its file',async t=>{
  for(const audio of [{duration:undefined},{duration:null},{duration:0},{duration:600.01},{duration:600,sampleRate:48000,channels:3},{sampleRate:undefined},{channels:1.5}]){
    const f=await fixture(t,{audio});await assert.rejects(f.stage(),failure(413));assert.equal(f.opened.length,0);assert.equal(f.calls.some(call=>call.path?.endsWith('/file')),false);assert.deepEqual(await f.privateFiles(),[]);
  }
});

test('Compressed files above 128 MiB are rejected before the guarded file is opened',async t=>{
  const f=await fixture(t,{size:128*1024*1024+1});await assert.rejects(f.stage(),failure(413));assert.equal(f.opened.length,0);assert.deepEqual(await f.privateFiles(),[]);
});

test('Remote, cross-OS and unverified Comfy folders cannot receive background copies',async t=>{
  const f=await fixture(t),connections=[{environment:{...f.environment,url:'http://192.0.2.50:8188'},connection:f.connection},{environment:f.environment,connection:{system:{system:{...f.connection.system.system,os:'other-platform'}}}},{environment:{...f.environment,root:'relative'},connection:f.connection},{environment:f.environment,connection:{system:{system:{...f.connection.system.system,argv:[path.join(f.directory,'other','main.py')]}}}}];
  for(const value of connections)await assert.rejects(f.service.stage('audio_1',value.environment,value.connection),failure(409));assert.equal(f.recordCalls,0);assert.deepEqual(await f.privateFiles(),[]);
});

test('Explicit safe live input directories are supported but relative, missing and custom base paths are rejected',async t=>{
  const f=await fixture(t),custom=path.join(f.directory,'LiveInput');await fs.mkdir(custom);f.connection.system.system.argv.push('--input-directory',custom);
  const value=await f.stage();assert.deepEqual(await fs.readFile(path.join(custom,value.file)),f.bytes);assert.deepEqual(await f.privateFiles(),[]);
  f.connection.system.system.argv=[path.join(f.root,'main.py'),'--input-directory=relative'];await assert.rejects(f.stage(),failure(409));
  f.connection.system.system.argv=[path.join(f.root,'main.py'),'--input-directory'];await assert.rejects(f.stage(),failure(409));
  for(const flag of ['--base-directory','--base-directory='+f.directory]){f.connection.system.system.argv=[path.join(f.root,'main.py'),flag,f.directory];await assert.rejects(f.stage(),failure(409));}
});

test('Linked input directories and linked private cache folders are rejected',async t=>{
  for(const privateFolder of [false,true]){
    const f=await fixture(t),target=path.join(f.directory,'redirected');await fs.mkdir(target);
    const link=privateFolder?path.join(f.input,'awiw_radio'):f.input;if(!privateFolder)await fs.rmdir(f.input);
    if(!await junction(t,target,link))return;await assert.rejects(f.stage(),failure(403));assert.deepEqual(await fs.readdir(target),[]);assert.equal(f.opened.length,0);
  }
});

test('Linked registered source paths cannot bypass the indexed file identity',async t=>{
  const f=await fixture(t),alias=path.join(f.sourceRoot,'Alias');if(!await junction(t,f.sourceRoot,alias))return;
  f.record.path=path.join(alias,path.basename(f.sourcePath));await assert.rejects(f.stage(),failure(409));assert.equal(f.opened.length,0);assert.deepEqual(await f.privateFiles(),[]);
});

test('Copy failure closes the source and removes its partial private file',async t=>{
  const f=await fixture(t,{wrapHandle:handle=>({...handle,read:async()=>({bytesRead:0})})});await assert.rejects(f.stage(),failure(409));assert.equal(f.opened.length,1);assert.equal(f.closed.length,1);assert.deepEqual(await f.privateFiles(),[]);assert.deepEqual(await fs.readFile(f.sourcePath),f.bytes);
});

test('A source revision change during final recheck removes the temporary copy',async t=>{
  const f=await fixture(t),original=f.gallery.getDeletionAsset;f.gallery.getDeletionAsset=async id=>{const record=await original(id);if(f.recordCalls>=3)record.signature='new-source-version';return record;};
  await assert.rejects(f.stage(),failure(409));assert.equal(f.opened.length,1);assert.equal(f.closed.length,1);assert.deepEqual(await f.privateFiles(),[]);
});

test('A non-file cached destination is rejected without leaving copy debris',async t=>{
  const f=await fixture(t),revision=createHash('sha256').update(JSON.stringify([f.record.id,key(f.sourcePath),f.record.signature])).digest('hex');await fs.mkdir(path.join(f.input,'awiw_radio',revision+'.flac'),{recursive:true});
  await assert.rejects(f.stage(),failure(403));assert.deepEqual(await f.privateFiles(),[revision+'.flac']);assert.equal(f.closed.length,f.opened.length);assert.ok((await fs.stat(path.join(f.input,'awiw_radio',revision+'.flac'))).isDirectory());
});

test('An installation replacement prevents creation of the native audio input cache',async t=>{
  const f=await fixture(t);
  await assert.rejects(f.service.stage('audio_1',f.environment,f.connection,{beforeMutation:async()=>{
    await Promise.resolve();throw Object.assign(new Error('The installation changed.'),{statusCode:409,code:'execution_binding_changed'});
  }}),error=>error.code==='execution_binding_changed');
  assert.deepEqual(await fs.readdir(f.input),[]);assert.equal(f.opened.length,0);assert.deepEqual(await fs.readFile(f.sourcePath),f.bytes);
});

test('Replacement during the final Gallery recheck discards the staged copy before publication',async t=>{
  const f=await fixture(t),original=f.gallery.getDeletionAsset;let replaced=false;
  f.gallery.getDeletionAsset=async id=>{const record=await original(id);if(f.recordCalls>=3){await Promise.resolve();replaced=true;}return record;};
  await assert.rejects(f.service.stage('audio_1',f.environment,f.connection,{beforeMutation:async()=>{
    if(replaced)throw Object.assign(new Error('The installation changed.'),{statusCode:409,code:'execution_binding_changed'});
  }}),error=>error.code==='execution_binding_changed');
  assert.equal(f.closed.length,f.opened.length);assert.deepEqual(await f.privateFiles(),[]);assert.deepEqual(await fs.readFile(f.sourcePath),f.bytes);
});
