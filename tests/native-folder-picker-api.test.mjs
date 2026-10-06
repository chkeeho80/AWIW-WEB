import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createApp} from '../server.mjs';

async function fixture(t,pick) {
  const dir=await mkdtemp(join(tmpdir(),'awiw-folder-picker-api-'));
  let closed=false;
  const app=await createApp({dataDir:dir,nativeFolderPicker:{pick,close:async()=>{closed=true;}}});
  await listenForFetch(app.server);
  const url='http://127.0.0.1:'+app.server.address().port+'/api/directories/pick';
  t.after(async()=>{await app.close();assert.equal(closed,true);assert.ok(resolve(dir).startsWith(resolve(tmpdir())+sep));await rm(dir,{recursive:true,force:true});});
  return {url,headers:{'Content-Type':'application/json','X-AWIW-Request':'1'}};
}
test('native selection requires a marked local POST and never opens for foreign requests',async t=>{
  const calls=[];
  const f=await fixture(t,async options=>{calls.push(options);return {supported:true,cancelled:false,path:'C:/Chosen'};});
  assert.equal((await fetch(f.url)).status,405);
  assert.equal((await fetch(f.url,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,403);
  assert.equal((await fetch(f.url,{method:'POST',headers:{...f.headers,Origin:'https://unrelated.example'},body:'{}'})).status,403);
  assert.equal((await fetch(f.url,{method:'POST',headers:f.headers,body:'{"initialPath":42}'})).status,400);
  assert.equal(calls.length,0);
  const result=await fetch(f.url,{method:'POST',headers:f.headers,body:JSON.stringify({initialPath:'C:/Initial'})});
  assert.equal(result.status,200);assert.deepEqual(await result.json(),{supported:true,cancelled:false,path:'C:/Chosen'});
  assert.equal(calls.length,1);assert.equal(calls[0].initialPath,'C:/Initial');
});
test('closing the browser request cancels only its pending system folder dialog',async t=>{
  let signal,opened;
  const started=new Promise(resolve=>{opened=resolve;});
  const f=await fixture(t,options=>new Promise(done=>{signal=options.signal;opened();signal.addEventListener('abort',()=>done({supported:true,cancelled:true}),{once:true});}));
  const controller=new AbortController();
  const request=fetch(f.url,{method:'POST',headers:f.headers,body:'{}',signal:controller.signal});
  await started;controller.abort();await assert.rejects(request,{name:'AbortError'});
  for(let i=0;i<30&&!signal.aborted;i++)await delay(10);
  assert.equal(signal.aborted,true);
});
