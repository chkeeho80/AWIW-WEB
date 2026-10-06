import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {createApp} from '../server.mjs';

test('one HTTP preference scopes Search and Curate, invalidates jobs and preserves local version examples',async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-ratings-http-')),calls=[];
  const images=[1,2,4,8,16,32].map((rating,index)=>({id:index+1,browsingLevel:rating,nsfwLevel:rating,type:'image',url:`https://image.civitai.com/fixture/${index}.jpg`,username:'fixture',createdAt:'2026-09-24T01:00:00Z',meta:{prompt:'Synthetic sample'}}));
  const version={id:11,modelId:10,name:'Fixture v1',files:[],images};
  const model={id:10,name:'Fixture model',type:'LORA',creator:{username:'fixture'},modelVersions:[version]};
  const app=await createApp({dataDir,civitaiOptions:{fetchImpl:async raw=>{const url=new URL(raw);calls.push(url);return Response.json(url.pathname==='/api/v1/models'?{items:[model],metadata:{}}:url.pathname==='/api/v1/model-versions/11'?version:url.pathname==='/api/v1/images'?{items:images,metadata:{}}:{});}}});
  await listenForFetch(app.server);
  t.after(async()=>{await app.close();const target=resolve(dataDir);assert.ok(target.startsWith(resolve(tmpdir())+sep)&&target.split(sep).at(-1).startsWith('awiw-ratings-http-'));await rm(target,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+app.server.address().port+'/api/civitai/';
  async function request(path,body,guard=true){const response=await fetch(base+path,{...(body?{method:'POST',headers:{'Content-Type':'application/json',...(guard?{'X-AWIW-Request':'1'}:{})},body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()};}
  assert.equal((await request('content-ratings')).data.configured,false);
  assert.equal((await request('search?q=fixture')).status,428);
  assert.equal((await request('curate/query',{rules:{creators:['fixture']}})).status,428);
  assert.equal(calls.length,0);
  assert.equal((await request('content-ratings',{levels:['PG']},false)).status,403);
  assert.equal((await request('content-ratings',{levels:['PG','PG13']})).data.mask,3);
  const search=await request('search?q=fixture&nsfw=true');assert.equal(search.status,200);assert.deepEqual(search.data.items[0].versions[0].images.map(i=>i.id),[1,2]);assert.equal(calls.at(-1).searchParams.get('nsfw'),'true');
  const allLocal=await request('versions/11?cached=1');assert.equal(allLocal.data.images.length,6);
  const started=await request('curate/query',{rules:{creators:['fixture']},background:true});assert.equal(started.status,200);
  const endpoint='curate/queries/'+started.data.jobId;
  let job;for(let n=0;n<100;n++){job=await request(endpoint);if(job.data.status!=='running')break;await new Promise(done=>setTimeout(done,10));}
  assert.equal(job.data.status,'done');assert.deepEqual(job.data.result.items.map(i=>i.id).sort(),[1,2]);assert.equal(calls.find(url=>url.pathname==='/api/v1/images').searchParams.get('browsingLevel'),'3');
  assert.equal((await request('content-ratings',{levels:['PG13','PG']})).data.revision,1);assert.equal((await request(endpoint)).status,200,'Saving the same selection must keep current cursors/jobs alive.');
  const next=await request('content-ratings',{levels:['R']});assert.equal(next.data.mask,4);assert.equal((await request(endpoint)).status,404);
  const changed=await request('curate/query',{rules:{creators:['fixture']}});assert.equal(changed.status,200);assert.deepEqual(changed.data.items.map(i=>i.id),[3]);assert.equal(calls.at(-1).searchParams.get('browsingLevel'),'4');
  const cached=await request('versions/11?cached=1&scope=civitai');assert.deepEqual(cached.data.images.map(i=>i.id),[3]);assert.equal((await request('versions/11?cached=1')).data.images.length,6);
  assert.equal((await request('content-ratings',{levels:[]})).status,400);assert.equal((await request('content-ratings')).data.mask,4);
});
