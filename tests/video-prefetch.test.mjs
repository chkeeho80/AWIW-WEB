import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as pause} from 'node:timers/promises';
import {createVideoPrefetch} from '../backend/video-prefetch.mjs';

async function until(read,predicate){for(let i=0;i<1000;i++){const value=read();if(predicate(value))return value;await pause(3);}assert.fail('Video queue did not reach the expected state.');}
async function fixture(t,{prepare,retryBaseMs=30,maxAttempts=3}={}){
  const dir=await mkdtemp(join(tmpdir(),'awiw-idle-video-')),db=new DatabaseSync(join(dir,'queue.sqlite3')),calls=[],items=[{id:'a',sourceId:'source'},{id:'b',sourceId:'source'}];
  let foreground=false,allowed=true,worker,concurrency=0,peak=0,enumerations=0;
  const open=()=>createVideoPrefetch({db,idleMs:15,pollMs:3,retryBaseMs,maxAttempts,listCandidates:()=>{enumerations++;return items;},isBusy:()=>foreground,canRun:()=>allowed,
    async prepare(id,{signal}){calls.push(id);peak=Math.max(peak,++concurrency);try{if(prepare)return await prepare(id,{signal});await pause(20,undefined,{signal});}finally{concurrency--;}}
  });worker=open();
  t.after(async()=>{await worker.close();db.close();await rm(dir,{recursive:true,force:true});});
  return{calls,items,db,get worker(){return worker;},get peak(){return peak;},get enumerations(){return enumerations;},set foreground(value){foreground=value;worker.wake({changed:false,busy:value});},set allowed(value){allowed=value;},async reopen(){await worker.close();worker=open();}};
}

test('idle queue runs one cover at a time and re-enumerates only after catalog changes',async t=>{
  const f=await fixture(t);await f.worker.waitForIdle();assert.deepEqual(f.calls,['a','b']);assert.equal(f.peak,1);
  const count=f.enumerations;await pause(35);assert.equal(f.enumerations,count,'Polling must not parse every cached model match again.');
  f.items.push({id:'c',sourceId:'source'});f.worker.wake();await f.worker.waitForIdle({ignoreIdle:true});assert.deepEqual(f.calls,['a','b','c']);
});

test('foreground interruption is pending, spends no retry budget, and resumes sequentially',async t=>{
  const f=await fixture(t,{prepare:async(_id,{signal})=>pause(100,undefined,{signal})});
  await until(()=>f.worker.getStatus().status,s=>s==='running');f.foreground=true;
  await until(()=>f.worker.getStatus().status,s=>s!=='running');assert.equal(f.worker.list()[0].attempts,0);assert.equal(f.worker.getStatus().failed,0);
  await pause(30);assert.equal(f.calls.length,1);f.foreground=false;await f.worker.waitForIdle();assert.deepEqual(f.calls,['a','a','b']);assert.equal(f.peak,1);
});

test('retry budget and backoff survive restart; unavailable videos cannot create a retry loop',async t=>{
  const f=await fixture(t,{retryBaseMs:50,maxAttempts:2,prepare:async()=>{throw Object.assign(Error('Preview unavailable'),{statusCode:503});}});f.items.splice(1);
  await f.worker.waitForIdle({ignoreIdle:true});assert.equal(f.calls.length,1);assert.equal(f.worker.list()[0].attempts,1);
  const retryAt=f.worker.list()[0].retryAt;await f.reopen();await f.worker.waitForIdle({ignoreIdle:true});assert.equal(f.calls.length,1);assert.equal(f.worker.list()[0].retryAt,retryAt);
  await until(()=>f.worker.getStatus().failed,n=>n===1);assert.equal(f.calls.length,2);await f.reopen();await pause(90);assert.equal(f.calls.length,2);assert.match(f.worker.list()[0].error,/unavailable/);
});

test('429 applies provider cooldown to subsequent videos and survives restart',async t=>{
  let limited=true;const f=await fixture(t,{prepare:async id=>{if(id==='a'&&limited){limited=false;throw Object.assign(Error('Rate limited'),{statusCode:429,retryAfterMs:120});}}});
  await f.worker.waitForIdle({ignoreIdle:true});assert.deepEqual(f.calls,['a']);await f.reopen();await pause(40);assert.deepEqual(f.calls,['a']);
  await until(()=>f.worker.getStatus().completed,n=>n===2);assert.deepEqual(f.calls,['a','b','a']);
});

test('paused sources wait and removal aborts without keeping orphaned queue work',async t=>{
  const f=await fixture(t,{prepare:async(_id,{signal})=>pause(100,undefined,{signal})});f.allowed=false;
  await pause(40);assert.equal(f.calls.length,0);f.allowed=true;
  await until(()=>f.worker.getStatus().status,s=>s==='running');f.items.splice(0);f.worker.wake({busy:true});
  await until(()=>f.worker.getStatus().status,s=>s!=='running');await f.worker.waitForIdle({ignoreIdle:true});assert.deepEqual(f.worker.list(),[]);
});
