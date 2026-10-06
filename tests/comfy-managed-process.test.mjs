import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const windows=process.platform==='win32';
const wrapper=fileURLToPath(new URL('../resources/comfy-managed-process.ps1',import.meta.url));
const powershell=join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');

async function fixture(t){
  const parent=resolve(tmpdir()),temp=await mkdtemp(join(parent,'awiw-managed-process-')),cwd=join(temp,'working folder 한글');await mkdir(cwd);
  const processes=[];
  t.after(async()=>{
    for(const child of processes)if(child.exitCode===null&&child.signalCode===null){child.stdin?.destroy();child.kill();await child.done.catch(()=>{});}
    const contained=relative(parent,resolve(temp));assert.ok(contained&&!contained.startsWith('..')&&!isAbsolute(contained),'Cleanup must stay in its owned temporary directory.');
    await rm(temp,{recursive:true,force:true});
  });
  async function script(name,source){const path=join(cwd,name);await writeFile(path,source);return path;}
  function run(request,rawPayload){
    const payload=rawPayload || Buffer.from(JSON.stringify(request),'utf8').toString('base64');
    const child=spawn(powershell,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',wrapper,'-Payload',payload],{cwd,windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']});
    child.output='';child.errors='';child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');child.stdout.on('data',data=>child.output+=data);child.stderr.on('data',data=>child.errors+=data);
    child.done=new Promise((done,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>done({code,signal,stdout:child.output,stderr:child.errors}));});processes.push(child);return child;
  }
  async function waitOutput(child,text){for(let i=0;i<250;i++){if(child.output.includes(text))return;if(child.exitCode!==null||child.signalCode!==null)throw new Error('Wrapper ended before '+text+': '+child.errors);await delay(20);}throw new Error('Wrapper did not stream '+text+': '+child.errors);}
  async function absent(path){await assert.rejects(stat(path),error=>error.code==='ENOENT');}
  return {temp,cwd,script,run,waitOutput,absent};
}

test('Windows supervisor streams UTF-8 output and passes exact CRT arguments without shell interpretation',{skip:!windows,timeout:15000},async t=>{
  const f=await fixture(t),args=['','plain','two words','tabs\there','한글 café 😀','embedded"quote','backslash\\"quote','C:\\path with spaces\\','\\\\','trailing\\\\','a\\\\\\"b','$(echo injected); & | > < ^ %PATH% !','line one\nline two'];
  const file=await f.script('arguments fixture.mjs',`process.stdout.write(JSON.stringify({argv:process.argv.slice(2),cwd:process.cwd()})+'\\n');process.stderr.write('stderr 한글 😀\\n');`);
  const child=f.run({executable:process.execPath,args:[file,...args],cwd:f.cwd}),result=await child.done;
  assert.equal(result.code,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout.trim()),{argv:args,cwd:f.cwd});assert.equal(result.stderr,'stderr 한글 😀\n');
});

test('Windows supervisor exposes stdout before process completion and returns the child exit code',{skip:!windows,timeout:15000},async t=>{
  const f=await fixture(t),file=await f.script('stream.mjs',`process.stdout.write('READY');setTimeout(()=>{process.stderr.write('LAST ERROR\\n');process.exit(37);},600);`);
  const child=f.run({executable:process.execPath,args:[file],cwd:f.cwd});await f.waitOutput(child,'READY');assert.equal(child.exitCode,null,'Output must be live, before child exit.');
  child.stdin.write('Parent is still here\n');const result=await child.done;assert.equal(result.code,37,result.stderr);assert.equal(result.stdout,'READY');assert.equal(result.stderr,'LAST ERROR\n');
});

test('closing the parent stdin pipe terminates the installer child and its detached descendant before markers are written',{skip:!windows,timeout:15000},async t=>{
  const f=await fixture(t),directMarker=join(f.cwd,'direct-marker.txt'),descendantMarker=join(f.cwd,'descendant-marker.txt');
  const descendant=await f.script('descendant.mjs',`import {writeFileSync} from 'node:fs';setTimeout(()=>writeFileSync(process.argv[2],'orphan'),2200);setInterval(()=>{},1000);`);
  const direct=await f.script('direct.mjs',`import {spawn} from 'node:child_process';import {writeFileSync} from 'node:fs';spawn(process.execPath,[process.argv[2],process.argv[3]],{detached:true,stdio:'ignore',windowsHide:true});process.stdout.write('READY\\n');setTimeout(()=>writeFileSync(process.argv[4],'orphan'),2200);setInterval(()=>{},1000);`);
  const child=f.run({executable:process.execPath,args:[direct,descendant,descendantMarker,directMarker],cwd:f.cwd});await f.waitOutput(child,'READY');child.stdin.end();const result=await child.done;
  // Windows may report exit code 0 for KILL_ON_JOB_CLOSE termination. The
  // contract preserves that actual code; termination is proved by the wrapper
  // finishing and both delayed writes remaining absent.
  assert.equal(typeof result.code,'number');await delay(2500);await f.absent(directMarker);await f.absent(descendantMarker);
});

test('abrupt wrapper termination closes the sole Job Object handle and kills the owned descendant',{skip:!windows,timeout:15000},async t=>{
  const f=await fixture(t),marker=join(f.cwd,'crash-marker.txt');
  const descendant=await f.script('crash descendant.mjs',`import {writeFileSync} from 'node:fs';setTimeout(()=>writeFileSync(process.argv[2],'orphan'),2200);setInterval(()=>{},1000);`);
  const direct=await f.script('crash parent.mjs',`import {spawn} from 'node:child_process';spawn(process.execPath,[process.argv[2],process.argv[3]],{detached:true,stdio:'ignore',windowsHide:true});process.stdout.write('READY\\n');setInterval(()=>{},1000);`);
  const child=f.run({executable:process.execPath,args:[direct,descendant,marker],cwd:f.cwd});await f.waitOutput(child,'READY');child.kill();await child.done;await delay(2500);await f.absent(marker);
});

test('normal command completion also removes detached descendants and isolated child stdin is closed',{skip:!windows,timeout:15000},async t=>{
  const f=await fixture(t),marker=join(f.cwd,'complete-marker.txt');
  const descendant=await f.script('complete descendant.mjs',`import {writeFileSync} from 'node:fs';setTimeout(()=>writeFileSync(process.argv[2],'orphan'),2200);setInterval(()=>{},1000);`);
  const direct=await f.script('complete parent.mjs',`import {spawn} from 'node:child_process';spawn(process.execPath,[process.argv[2],process.argv[3]],{detached:true,stdio:'ignore',windowsHide:true});process.stdin.resume();process.stdin.on('end',()=>{process.stdout.write('CHILD STDIN CLOSED\\n');process.exit(0);});`);
  const child=f.run({executable:process.execPath,args:[direct,descendant,marker],cwd:f.cwd});const result=await child.done;assert.equal(result.code,0,result.stderr);assert.equal(result.stdout,'CHILD STDIN CLOSED\n');await delay(2500);await f.absent(marker);
});

test('invalid payloads and missing executables fail without creating a child',{skip:!windows,timeout:15000},async t=>{
  const f=await fixture(t);for(const request of [{executable:process.execPath,args:'not an array',cwd:f.cwd},{executable:process.execPath,args:[7],cwd:f.cwd},{executable:process.execPath,args:['nul\0value'],cwd:f.cwd},{executable:join(f.cwd,'missing.exe'),args:[],cwd:f.cwd}]){
    const result=await f.run(request).done;assert.equal(result.code,125);assert.match(result.stderr,/AWIW installer process:/);assert.equal(result.stdout,'');
  }
  const malformed=await f.run(null,'not-base64!').done;assert.equal(malformed.code,125);assert.match(malformed.stderr,/AWIW installer process:/);
});
