import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { request as httpRequest } from 'node:http';
import { createApp } from '../server.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

async function fixture(t, runtime = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-runtime-http-'));
  const app = await createApp({ dataDir, civitaiOptions:{fetchImpl:()=>{throw new Error('This test stays offline.');}},
    appRuntime:{managed:true,instanceId:'http-test',getActiveTasks:()=>[],getComfyImpact:()=>({}),...runtime} });
  await listenForFetch(app.server);
  t.after(async()=>{await app.close();assert.ok(resolve(dataDir).startsWith(resolve(tmpdir())+sep));await rm(dataDir,{recursive:true,force:true});});
  return {app,url:`http://127.0.0.1:${app.server.address().port}`};
}
const post = body => ({method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)});

test('server controls retain loopback origin and mutation-header protection',async t=>{
  let calls=0;const {url}=await fixture(t,{requestAction:()=>{calls++;}});
  const status=await fetch(url+'/api/app/runtime');assert.equal(status.status,200);assert.equal((await status.json()).canRestart,true);
  const missingHeader=post({});delete missingHeader.headers['X-AWIW-Request'];
  assert.equal((await fetch(url+'/api/app/runtime/stop',missingHeader)).status,403);
  assert.equal((await fetch(url+'/api/app/runtime/restart',{...post({}),headers:{...post({}).headers,Origin:'https://other.example'}})).status,403);
  const otherHost=await new Promise((resolve,reject)=>{const request=httpRequest(url+'/api/app/runtime',{headers:{Host:'other.example'}},response=>{response.resume();resolve(response.statusCode);});request.on('error',reject);request.end();});
  assert.equal(otherHost,403);
  assert.equal((await fetch(url+'/api/app/runtime/stop',post({force:true}))).status,400);
  assert.equal(calls,0);assert.equal((await fetch(url+'/api/health')).status,200);
});

test('a mutation still receiving its body blocks restart before a job exists',async t=>{
  let calls=0;const {url}=await fixture(t,{requestAction:()=>{calls++;}});
  const completed=new Promise((resolve,reject)=>{
    const request=httpRequest(url+'/api/settings/general',{method:'PUT',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'}},response=>{response.resume();resolve(response.statusCode);});
    request.on('error',reject);t.after(()=>request.destroy());request.write('{"waiting":');
    t.pendingRequest=request;
  });
  let snapshot;
  for(let attempt=0;attempt<20;attempt++){
    snapshot=await(await fetch(url+'/api/app/runtime')).json();if(snapshot.activeTaskCount)break;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.equal(snapshot.activeTaskCount,1);
  assert.equal((await fetch(url+'/api/app/runtime/restart',post({}))).status,409);assert.equal(calls,0);
  t.pendingRequest.end('}');assert.equal(await completed,400);
  assert.equal((await(await fetch(url+'/api/app/runtime')).json()).activeTaskCount,0);
});

test('busy controls reject without scheduling shutdown and preserve the working server',async t=>{
  let calls=0;const {url}=await fixture(t,{requestAction:()=>{calls++;},getActiveTasks:()=>[{id:'generation',kind:'execution',status:'running',titleEn:'Video generation'}]});
  const result=await fetch(url+'/api/app/runtime/restart',post({}));assert.equal(result.status,409);assert.equal((await result.json()).error.code,'runtime_busy');
  assert.equal(calls,0);assert.equal((await(await fetch(url+'/api/app/runtime')).json()).state,'running');assert.equal((await fetch(url+'/api/health')).status,200);
});

test('restart acknowledgement finishes before graceful shutdown drains its own HTTP request',async t=>{
  let app,finish;const finished=new Promise(resolve=>{finish=resolve;});
  const f=await fixture(t,{requestAction:async action=>{assert.equal(action,'restart');await app.close();finish();}});app=f.app;
  const result=await fetch(f.url+'/api/app/runtime/restart',post({}));assert.equal(result.status,202);assert.equal((await result.json()).accepted,true);
  let deadline;await Promise.race([finished,new Promise((_,reject)=>{deadline=setTimeout(()=>reject(new Error('Self-draining shutdown did not finish.')),2000);})]).finally(()=>clearTimeout(deadline));
  assert.equal(app.server.listening,false);
});
