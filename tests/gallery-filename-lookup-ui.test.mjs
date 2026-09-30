import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createGalleryFilenameLookup} from '../src/gallery-filename-lookup.js';

const detail=(status='idle',id='image_1',revision='refs-1')=>({id,modelLinksRevision:revision,relations:[{filenameLookup:{status}}]});
function fixture(t,request){
 const oldSet=globalThis.setTimeout,oldClear=globalThis.clearTimeout,timers=new Map(),calls=[],updates=[],errors=[];let seq=0,current=detail();
 globalThis.setTimeout=(fn,ms)=>{timers.set(++seq,{fn,ms});return seq;};globalThis.clearTimeout=id=>timers.delete(id);
 const control=createGalleryFilenameLookup({request:async(...args)=>{calls.push(args);return request(...args);},getDetail:()=>current,onDetail:value=>{updates.push(value);current=value;},onError:error=>errors.push(error)});
 t.after(()=>{control.stop();globalThis.setTimeout=oldSet;globalThis.clearTimeout=oldClear;});
 return{control,calls,updates,errors,timers,setDetail:value=>{current=value;},async poll(){const [id,timer]=[...timers][0];assert.equal(timer.ms,1500);timers.delete(id);await timer.fn();await tick();}};
}

test('visible-image lookup queues once, polls quietly, and stops on a match',async t=>{
 const f=fixture(t,async(path,method)=>detail(method==='POST'?'queued':'matched'));
 f.control.start();f.control.start();await tick();
 assert.deepEqual(f.calls,[['/api/gallery/images/image_1/model-lookup','POST',{force:false}]]);
 assert.equal(f.updates[0].relations[0].filenameLookup.status,'queued');await f.poll();
 assert.deepEqual(f.calls[1],['/api/gallery/images/image_1','GET',undefined]);
 assert.equal(f.updates[1].relations[0].filenameLookup.status,'matched');assert.equal(f.timers.size,0);
 f.control.start();await tick();assert.equal(f.calls.length,2);
});

test('cached results and terminal misses do not request again; explicit retry is available',async t=>{
 const f=fixture(t,async()=>detail('not-found'));
 for(const status of ['matched','not-found','ambiguous','incomplete','error','unsupported']){f.setDetail(detail(status));f.control.start();}
 assert.equal(f.calls.length,0);f.control.start({force:true});await tick();
 assert.deepEqual(f.calls[0],['/api/gallery/images/image_1/model-lookup','POST',{force:true}]);assert.equal(f.timers.size,0);
});

test('reopened shared running job reads status without a duplicate POST',async t=>{
 const f=fixture(t,async()=>detail('matched'));f.setDetail(detail('searching'));f.control.start();await tick();
 assert.deepEqual(f.calls,[['/api/gallery/images/image_1','GET',undefined]]);
});

test('close, image switch, and a manual-link revision discard late lookup responses',async t=>{
 let release;const f=fixture(t,()=>new Promise(resolve=>{release=resolve;}));
 for(const change of [()=>f.control.stop(),()=>f.setDetail(detail('idle','image_2')),()=>f.setDetail(detail('idle','image_1','new-choice'))]){
  f.setDetail(detail());f.control.start();change();release(detail('matched'));await tick();assert.equal(f.updates.length,0);assert.equal(f.timers.size,0);f.control.stop();
 }
});

test('changed server revision does not overwrite current metadata or keep polling',async t=>{
 const f=fixture(t,async()=>detail('matched','image_1','changed-server'));f.control.start();await tick();
 assert.equal(f.updates.length,0);assert.equal(f.timers.size,0);
});

test('transport failure is reported without a polling loop and can be retried',async t=>{
 let fail=true;const f=fixture(t,async()=>{if(fail)throw new Error('offline');return detail('matched');});
 f.control.start();await tick();assert.equal(f.errors[0].message,'offline');assert.equal(f.timers.size,0);
 fail=false;f.control.start({force:true});await tick();assert.equal(f.updates.length,1);
});
