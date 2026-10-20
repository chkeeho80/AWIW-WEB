import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { createActivityService } from '../backend/activity.mjs';
import { activityId } from '../backend/activity-store.mjs';

async function fixture(t) {
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-active-work-'));
  const service=await createActivityService({dataDir,pollMs:3600000,clock:()=>Date.parse('2026-10-20T10:00:00Z')});
  t.after(async()=>{await service.close();const child=relative(tmpdir(),dataDir);assert.ok(child&&!child.startsWith('..')&&!isAbsolute(child));await rm(dataDir,{recursive:true,force:true});});
  return service;
}
const job=(id,extra={})=>({id,environmentId:'environment',kind:'execution',name:'Video generation',status:'running',submittedAt:'2026-10-20T09:59:00Z',...extra});

test('global active work counts the whole owner projection before applying its small limit',async t=>{
  const service=await fixture(t);
  for(let i=0;i<80;i++)service.capture({kind:'comfy-runtime',data:{id:'session-'+i,state:'running',name:'Ready engine'}});
  for(let i=0;i<30;i++)service.capture({kind:'comfy-model-download',data:{id:'paused-'+i,status:'paused',bundleTitle:'Paused download'}});
  service.capture({kind:'comfy-job',data:job('video')});
  service.capture({kind:'voice',data:{id:'voice',kind:'tts',status:'running',phase:'loading',createdAt:'2026-10-20T09:59:10Z'}});
  service.capture({kind:'comfy-model-download',data:{id:'waiting',status:'queued',bundleTitle:'Download',completedBytes:0,totalBytes:100}});
  service.capture({kind:'comfy-runtime',data:{id:'starting',state:'starting',name:'Starting engine'}});
  const snapshot=await service.operations.listActiveWork({limit:2});
  assert.equal(snapshot.total,4);assert.equal(snapshot.items.length,2);assert.equal(snapshot.remaining,2);
  assert.ok(snapshot.items.every(item=>item.status==='running'));
  assert.ok(snapshot.items.every(item=>item.action!=='launch'||item.phase==='starting'));
  assert.deepEqual(snapshot.availability,{status:'ready',failedSources:[]});
  assert.equal(snapshot.observedAt,'2026-10-20T10:00:00.000Z');
  assert.equal((await service.operations.listTasks({status:'active',limit:500})).total,114);
});

test('real node progress stays stage-scoped and unknown or disconnected stages stay indeterminate',async t=>{
  const service=await fixture(t);
  service.capture({kind:'comfy-job',data:job('sampling',{stage:{id:'sampling'},progress:{status:'running',percent:72,node:{id:'4',label:'Sample video',value:3,max:20}}})});
  service.capture({kind:'comfy-job',data:job('decoding',{stage:{id:'decoding'},progress:{status:'running',percent:95,node:{id:'5',label:'Decode',value:null,max:null}}})});
  service.capture({kind:'comfy-job',data:job('disconnected',{stage:{id:'running'},progress:{status:'disconnected',percent:50,node:{value:10,max:20}}})});
  const items=(await service.operations.listActiveWork()).items;
  const sampling=items.find(item=>item.phase==='sampling');
  assert.deepEqual(sampling.progress,{completed:3,total:20,unit:'steps',scope:'node',label:'Sample video'});
  assert.equal(items.find(item=>item.phase==='decoding').progress,null);
  const disconnected=items.find(item=>item.observationStatus==='disconnected');
  assert.equal(disconnected.progress,null);
  assert.doesNotMatch(JSON.stringify(items),/"percent"/);
});

test('work snapshot refreshes the existing source and reports observation failures without treating them as idle',async t=>{
  const service=await fixture(t);let data=job('live'),unavailable=false;
  service.connect({'comfy-job':()=>{if(unavailable)throw new Error('Private /path to a token=secret');return[data];}});
  let snapshot=await service.operations.listActiveWork();assert.equal(snapshot.total,1);
  unavailable=true;
  const original=console.error;console.error=()=>{};
  try{snapshot=await service.operations.listActiveWork();}finally{console.error=original;}
  assert.equal(snapshot.total,1);assert.deepEqual(snapshot.availability,{status:'partial',failedSources:['comfy-job']});
  assert.doesNotMatch(JSON.stringify(snapshot),/secret|Private|\/path/);
  unavailable=false;data=job('live',{status:'complete',finishedAt:'2026-10-20T10:00:00Z'});
  snapshot=await service.operations.listActiveWork();assert.equal(snapshot.total,0);assert.deepEqual(snapshot.items,[]);
  assert.equal(snapshot.availability.status,'ready');
  assert.equal((await service.operations.listActivity({view:'history'})).items[0].status,'complete');
});

test('submitting and unconfirmed native requests remain visible instead of becoming completed work',async t=>{
  const service=await fixture(t);
  service.capture({kind:'comfy-job',data:job('submitting',{status:'submitting',stage:{id:'queued'}})});
  service.capture({kind:'comfy-job',data:job('unknown',{status:'unknown'})});
  const items=(await service.operations.listActiveWork()).items;
  assert.equal(items.length,2);
  assert.equal(items.find(item=>item.phase==='submitting').status,'queued');
  assert.equal(items.find(item=>item.phase==='checking').status,'running');
});

test('video exports do not turn project scene counts into invented encoding progress',async t=>{
  const service=await fixture(t);
  const data={id:'export',projectId:'project',environmentId:'environment',name:'Mux soundtrack',status:'exporting',completed:3,total:3};
  service.capture({kind:'video-project-export',data});
  let item=(await service.operations.listActiveWork()).items[0];
  assert.equal(item.progress,null);
  service.capture({kind:'video-project-export',data:{...data,progress:{stage:'upscaling',completedFrames:24,frameCount:120}}});
  item=(await service.operations.listActiveWork()).items[0];
  assert.equal(item.phase,'upscaling');assert.deepEqual(item.progress,{completed:24,total:120,unit:'frames'});
});

test('MCP image admission keeps one task as its provisional ID becomes the native prompt ID',async t=>{
  const service=await fixture(t),requestId='59b925c6-16cf-48ed-9f4a-695a7419b015';
  const provisional=job('mcp-image-'+requestId,{requestId,mcpImageRequest:true,status:'submitting'});
  const receipt=service.capture({kind:'comfy-job',data:provisional});
  let snapshot=await service.operations.listActiveWork();assert.equal(snapshot.total,1);assert.equal(snapshot.items[0].phase,'submitting');
  const native=job('1ccafc14-3050-4513-861c-ce3b4d014e31',{requestId,mcpImageRequest:true,promptId:'1ccafc14-3050-4513-861c-ce3b4d014e31',stage:{id:'sampling'},progress:{node:{value:2,max:4,label:'Sample'}}});
  service.capture({kind:'comfy-job',data:native});
  snapshot=await service.operations.listActiveWork();assert.equal(snapshot.total,1);assert.equal(snapshot.items[0].phase,'sampling');
  assert.notEqual(snapshot.items[0].id,receipt.id);
  assert.equal(service.store.read(receipt.id).id,snapshot.items[0].id,'Old deep link resolves to the same admitted native operation.');
  assert.equal((await service.operations.listTasks({status:'active'})).total,1);
  const linked=await service.operations.listTasks({id:receipt.id});
  assert.equal(linked.total,1);assert.equal(linked.items[0].id,snapshot.items[0].id);assert.equal(linked.resolvedActivityId,snapshot.items[0].id);
  service.capture({kind:'comfy-job',data:provisional});
  assert.equal((await service.operations.listActiveWork()).items[0].phase,'sampling','A delayed admission observation cannot resurrect the provisional state.');
  service.capture({kind:'comfy-job',data:{...native,status:'complete',finishedAt:'2026-10-20T10:00:00Z'}});
  assert.equal((await service.operations.listActiveWork()).total,0);
  const history=await service.operations.listActivity({view:'history'});
  assert.equal(history.total,1);assert.equal(history.items[0].status,'complete');assert.equal(history.items[0].dismissedAt,null);
  assert.equal(service.store.read(receipt.id).status,'complete');
});

test('existing duplicate admission receipts reconcile from authoritative completed owner data without deleting history',async t=>{
  const service=await fixture(t),requestId='11111111-2222-4333-8444-555555555555';
  const initial=service.capture({kind:'comfy-job',data:job('mcp-image-advanced-'+requestId,{status:'submitting',requestId,mcpImageRequest:true,mcpImageAdvanced:true})});
  const legacyId=activityId('comfy-job:mcp-image-advanced-'+requestId);
  service.store.record({...service.store.read(initial.id),id:legacyId});
  const current=job('native-completed',{requestId,promptId:'native-completed',mcpImageRequest:true,mcpImageAdvanced:true,status:'complete'});
  const canonical=service.capture({kind:'comfy-job',data:{...current,mcpImageRequest:false}});
  assert.equal((await service.operations.listActivity({view:'history'})).total,3,'This models retained legacy and scoped submitting receipts plus the native record.');
  service.capture({kind:'comfy-job',data:current});
  assert.equal((await service.operations.listActiveWork()).total,0);
  assert.equal((await service.operations.listActivity({view:'history'})).total,1);
  assert.equal(service.store.read(initial.id).id,canonical.id);
  assert.equal(service.store.has(initial.id),true,'The original receipt remains stored as an identity alias.');
  assert.equal(service.store.read(legacyId).id,canonical.id);assert.equal(service.store.has(legacyId),true);
});

test('MCP music and video reservations without native execution kind still remain one working admission',async t=>{
  const service=await fixture(t);
  for(const kind of ['video','music']){
    const requestId='request-'+kind;
    const initial={id:'mcp-'+kind+'-'+requestId,environmentId:'environment',requestId,mcpComposerRequest:true,mcpComposerKind:kind,status:'submitting',name:'MCP '+kind};
    const receipt=service.capture({kind:'comfy-job',data:initial});
    assert.equal(service.store.read(receipt.id).status,'queued');
    assert.equal(service.store.read(receipt.id).action,'execution');
    service.capture({kind:'comfy-job',data:{...initial,id:'prompt-'+kind,promptId:'prompt-'+kind,kind:'execution',status:'running'}});
  }
  assert.equal((await service.operations.listActiveWork()).total,2);
  assert.equal((await service.operations.listActivity({view:'history'})).total,2);
});

test('the same MCP request UUID in different execution environments keeps two independent admissions',async t=>{
  const service=await fixture(t),requestId='shared-request-uuid';
  const receipts=[];
  for(const environmentId of ['one','two'])receipts.push(service.capture({kind:'comfy-job',data:job('mcp-image-'+requestId,{requestId,environmentId,mcpImageRequest:true,status:'submitting'})}));
  assert.notEqual(receipts[0].id,receipts[1].id);assert.equal((await service.operations.listActiveWork()).total,2);
  service.capture({kind:'comfy-job',data:job('native-one',{requestId,environmentId:'one',promptId:'native-one',mcpImageRequest:true,status:'complete'})});
  assert.equal((await service.operations.listActiveWork()).total,1);
  assert.equal(service.store.read(receipts[0].id).status,'complete');assert.equal(service.store.read(receipts[1].id).status,'queued');
  service.capture({kind:'comfy-job',data:job('native-two',{requestId,environmentId:'two',promptId:'native-two',mcpImageRequest:true,status:'complete'})});
  assert.equal((await service.operations.listActiveWork()).total,0);assert.equal((await service.operations.listActivity({view:'history'})).total,2);
});

test('work HTTP shares owner validation, returns no mutable controls or hidden detail, and rejects unrelated filters',async t=>{
  const service=await fixture(t);
  service.capture({kind:'comfy-job',data:job('private',{output:'token=private',prompt:{secret:'workflow'},settings:{text:'Private prompt'}})});
  const request={path:'/api/activity/work',query:new URLSearchParams('limit=1')};
  const get=await service.handle({...request,method:'GET'});
  assert.deepEqual(await service.handle({...request,method:'HEAD'}),get);
  const item=get.data.items[0];
  assert.equal(item.action,'execution');assert.ok(item.id);assert.ok(item.route);
  for(const key of ['detail','controls','prompt','settings','output','log'])assert.equal(item[key],undefined);
  for(const query of ['limit=0','limit=21','limit=1.5','limit=true','status=all','view=history'])await assert.rejects(service.handle({method:'GET',path:request.path,query:new URLSearchParams(query)}),{statusCode:400});
});
