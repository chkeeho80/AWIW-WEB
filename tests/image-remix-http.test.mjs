import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve, dirname, basename} from 'node:path';
import sharp from 'sharp';
import {createApp} from '../server.mjs';
import {listenForFetch} from './helpers/fetch-safe-listener.mjs';
import {workspaceRoute} from '../src/activity-view.js';

const prefix='/api/image/remix';
const keep=['subject','composition','style'];
const change=['background','lighting','color','mood'];
const analysis=()=>({prompt:'A small red robot is centered in a close-up watercolor illustration on an oak desk with warm light, muted colors and a peaceful mood.',
  traits:{subject:'A small red robot',composition:'centered in a close-up',background:'on an oak desk',lighting:'warm light',color:'muted colors',style:'watercolor illustration',mood:'a peaceful mood'}});
const candidates=()=>({candidates:[
  {title:'Neon city',summary:'The robot stands in a vivid rainy city.',keep,change,positivePrompt:'A small red robot is centered in a close-up watercolor illustration in a rainy neon city, illuminated by cool cyan signs and hot pink reflections with an energetic mood.'},
  {title:'Snow forest',summary:'The robot discovers a quiet winter forest.',keep,change,positivePrompt:'A small red robot is centered in a close-up watercolor illustration in a snowy forest, lit by pale blue dawn with icy colors and a contemplative mood.'},
  {title:'Sunlit gallery',summary:'The robot poses in an airy gallery.',keep,change,positivePrompt:'A small red robot is centered in a close-up watercolor illustration in a sunlit white gallery, illuminated by golden afternoon light with pastel colors and an optimistic mood.'},
]});
async function fixture(t,{hold,generate}={}){
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-image-remix-http-')),calls=[];
  let app,closed=0;
  const runtime={async status(){return{ready:true,selectedModelIds:['writer','vision'],runtime:{installed:true},models:[
    {id:'writer',name:'Fixture writer',installed:true},{id:'vision',name:'Fixture vision',installed:true,vision:{installed:true}}]};},
    async generate(args){calls.push(args);if(hold)await hold(args);return generate?generate(args):args.schema.properties.candidates?candidates():analysis();},
    async close(){closed++;}};
  app=await createApp({dataDir,promptAiOptions:{runtime},civitaiOptions:{fetchImpl:async()=>{throw Error('No external traffic in image remix tests');}},
    serviceFactories:{imageRemix:async options=>{const {createImageRemixService}=await import('../backend/image-remix.mjs');return createImageRemixService({...options,textEncoderRuntime:{async status(){return{ready:false,models:[]};}}});}}});
  await listenForFetch(app.server);const base='http://127.0.0.1:'+app.server.address().port;
  t.after(async()=>{try{await app.close();assert.equal(closed,1);}finally{const target=resolve(dataDir);assert.equal(dirname(target),resolve(tmpdir()));assert.ok(basename(target).startsWith('awiw-image-remix-http-'));await rm(target,{recursive:true,force:true});}});
  async function request(path,{method='GET',body,marked=true}={}){const response=await fetch(base+path,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json',...(marked?{'X-AWIW-Request':'1'}:{})},body:JSON.stringify(body)})});return{status:response.status,data:await response.json()};}
  const env=(await app.comfy.handle({method:'POST',path:'/api/comfy/environments',body:{name:'Image remix fixture',url:'http://127.0.0.1:9'}})).data;
  const png=await sharp({create:{width:24,height:24,channels:3,background:'#ab3544'}}).png().toBuffer();
  const source=(await request(`/api/comfy/environments/${env.id}/video/sources`,{method:'POST',body:{name:'Neutral robot source.png',dataUrl:'data:image/png;base64,'+png.toString('base64')}})).data;
  async function finished(id){for(let i=0;i<200;i++){const response=await request(prefix+'/runs/'+id);assert.equal(response.status,200);const run=response.data.run;if(!['running','queued'].includes(run.status))return run;await new Promise(done=>setTimeout(done,10));}throw Error('Image remix fixture did not finish');}
  async function analyzed(){const response=await request(prefix+'/analyze',{method:'POST',body:{environmentId:env.id,sourceId:source.id,modelId:'vision'}});assert.equal(response.status,202);const run=await finished(response.data.run.id);assert.equal(run.status,'complete');return run;}
  return{app,calls,env,source,request,finished,analyzed};
}
test('Image remix HTTP keeps a server-owned source analysis and exposes three explicit rerender prompts',async t=>{
  const f=await fixture(t),status=await f.request(prefix+'/status?environmentId='+f.env.id);
  assert.equal(status.status,200);assert.equal(status.data.analysisModelId,'vision');assert.equal(status.data.remixModelId,'writer');
  const original=await f.analyzed(),response=await f.request(prefix+'/runs',{method:'POST',body:{environmentId:f.env.id,sourceId:f.source.id,analysisId:original.id,modelId:'writer',keep,change,idea:'Offer three different settings',locale:'en'}});
  assert.equal(response.status,202);const run=await f.finished(response.data.run.id);
  assert.equal(run.status,'complete');assert.equal(run.candidates.length,3);assert.equal(run.analysis.prompt,original.analysis.prompt);
  assert.equal(run.input.modelId,'writer');assert.equal(f.calls[0].modelId,'vision');assert.equal(f.calls[1].modelId,'writer');
  assert.equal((await f.request(prefix+'/runs/'+original.id)).data.run.analysis.prompt,original.analysis.prompt);
  const proof=await f.app.imageRemix.resolveProvenance(f.env.id,{runId:run.id,candidateId:run.candidates[0].id},run.candidates[0].positivePrompt+' More contrast.');
  assert.equal(proof.promptEdited,true);assert.equal(proof.sourcePrompt,original.analysis.prompt);assert.equal(proof.runId,run.id);
  assert.equal(proof.candidate.positivePrompt,run.candidates[0].positivePrompt);assert.doesNotMatch(JSON.stringify(proof),/"buffer"|"path"/);
});
test('Image remix HTTP rejects unmarked requests and source-analysis mismatches before inference',async t=>{
  const f=await fixture(t),original=await f.analyzed();
  assert.equal((await f.request(prefix+'/runs',{method:'POST',marked:false,body:{}})).status,403);
  const response=await f.request(prefix+'/runs',{method:'POST',body:{environmentId:f.env.id,sourceId:'source-not-current',analysisId:original.id,modelId:'writer',keep,change,idea:'Different background'}});
  assert.ok(response.status>=400);assert.equal(f.calls.length,1);
  assert.equal((await f.request(prefix+'/runs/'+original.id)).data.run.analysis.prompt,original.analysis.prompt);
});
test('Image remix activity and runtime guard retain the cancel owner while analysis is running',async t=>{
  let release;const gate=new Promise(done=>{release=done;});t.after(()=>release());
  const f=await fixture(t,{hold:args=>args.schema.properties.candidates?undefined:gate});
  const response=await f.request(prefix+'/analyze',{method:'POST',body:{environmentId:f.env.id,sourceId:f.source.id,modelId:'vision'}});
  assert.equal(response.status,202);const id=response.data.run.id;
  const runtime=await f.request('/api/app/runtime');assert.equal(runtime.status,200);assert.ok(runtime.data.activeTaskCount>0);
  const tasks=await f.request('/api/activity?view=tasks');assert.equal(tasks.status,200);const row=tasks.data.items.find(row=>row.action==='image-remix');
  assert.ok(row);const item=(await f.request('/api/activity/'+row.id)).data;
  assert.equal(item.route,'#composer/image');assert.equal(workspaceRoute(item),'#composer/image');assert.equal(item.controls[0].url,prefix+'/runs/'+id+'/cancel');
  const canceled=await f.request('/api/activity/'+item.id+'/control',{method:'POST',body:{action:'cancel'}});assert.equal(canceled.status,200);release();
  assert.equal((await f.finished(id)).status,'canceled');
});

test('Native image remix activity opens the image composer rather than the workflow workspace',async t=>{
  const f=await fixture(t),now=new Date().toISOString();
  f.app.activity.capture({kind:'comfy-job',data:{id:'native-remix-route-proof',kind:'execution',origin:'composer-image-remix',status:'complete',name:'Image AI remix',environmentId:f.env.id,environmentName:'Image remix fixture',createdAt:now,submittedAt:now,finishedAt:now}});
  const history=await f.request('/api/activity');assert.equal(history.status,200);
  const row=history.data.items.find(item=>item.target==='Image AI remix');assert.ok(row);
  const item=(await f.request('/api/activity/'+row.id)).data;
  assert.equal(item.route,'#composer/image');assert.equal(workspaceRoute(item),'#composer/image');
});
