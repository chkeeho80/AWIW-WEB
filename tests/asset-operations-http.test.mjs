import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {createApp} from '../server.mjs';
import sharp from 'sharp';
import {archiveData,archiveResponse,ARCHIVE_IMAGE} from './fixtures/civarchive-page.mjs';
async function fixture(t,{provenanceFetch}={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-asset-http-')),from=path.join(root,'from'),to=path.join(root,'to');await fs.mkdir(from);await fs.mkdir(to);await fs.mkdir(path.join(to,'empty'));await fs.writeFile(path.join(from,'sample.ckpt'),'model fixture');
 const external=[];const originalFetch=globalThis.fetch;globalThis.fetch=async url=>{external.push(String(url));throw new Error('External network forbidden in fixtures.');};let app;
 t.after(async()=>{try{await app?.close();}finally{globalThis.fetch=originalFetch;const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(root));assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(root).startsWith('awiw-asset-http-'));await fs.rm(root,{recursive:true,force:true});}});
 app=await createApp({dataDir:path.join(root,'data'),civitaiOptions:{fetchImpl:globalThis.fetch},provenanceOptions:{fetchImpl:provenanceFetch||globalThis.fetch}});await listenForFetch(app.server);const base='http://127.0.0.1:'+app.server.address().port;
 const source=await app.library.addSource(from),destination=await app.library.addSource(to);for(const s of [source,destination]){await app.modelActions.handle({method:'PUT',path:'/api/model-actions/watch',body:{sourceId:s.id,enabled:false}});await app.library.scanSource(s.id);for(let i=0;i<500&&app.library.listSources().find(x=>x.id===s.id).status==='scanning';i++)await delay(5);}
 const item=app.library.listModels().items[0];const request=async(route,body,guard=true,method=body===undefined?'GET':'POST')=>{const r=await originalFetch(base+route,{method,headers:{...(method!=='GET'?{'Content-Type':'application/json',...(guard?{'X-AWIW-Request':'1'}:{})}:{})},...(method!=='GET'?{body:JSON.stringify(body)}:{})});return{status:r.status,data:await r.json()};};return{app,request,raw:(route,options)=>originalFetch(base+route,options),root,source,destination,item,external};
}
test('new move routes protect review/apply and preserve identity through real HTTP requests',async t=>{
 const f=await fixture(t),body={items:[{kind:'model',assetId:f.item.id}],destination:{sourceId:f.destination.id,relativePath:'empty'}};assert.equal((await f.request('/api/asset-moves/review',body,false)).status,403);
 const destinations=await f.request('/api/asset-moves/destinations?kind=model&sourceId='+f.destination.id);assert.equal(destinations.status,200);assert.equal(destinations.data.folders[0].name,'empty');
 const review=(await f.request('/api/asset-moves/review',body)).data.review;const applied=await f.request('/api/asset-moves/apply',{reviewId:review.id,nonce:review.nonce});assert.equal(applied.status,200);assert.equal(applied.data.operation.status,'completed');assert.equal(applied.data.assets[0].id,f.item.id);assert.equal(f.external.length,0);
});
test('provenance HTTP reads do not call providers; explicit archive checks retain an honest error when transport fails',async t=>{
 const f=await fixture(t),route='/api/asset-provenance/models/'+f.item.id;const initial=await f.request(route);assert.equal(initial.status,200);assert.equal(initial.data.asset.hashRequired,true);assert.equal(f.external.length,0);
 await f.app.library.hashModel(f.item.id,{profile:'sha256'});await f.app.library.waitForHash(f.item.id);const hash=f.app.library.getModel(f.item.id).hash,body={url:'https://civarchive.com/sha256/'+hash};assert.equal((await f.request(route+'/sources',body,false)).status,403);const added=await f.request(route+'/sources',body);assert.equal(added.status,200);assert.equal(added.data.sources[0].verified,false);assert.equal(added.data.sources[0].primaryEligible,false);assert.equal(added.data.sources[0].status,'error');assert.deepEqual(f.external,['https://civarchive.com/sha256/'+hash]);assert.equal((await f.request(route+'/primary',{sourceId:added.data.sources[0].id})).status,409);
});

test('archive thumbnail HTTP GET streams complete decodable bytes for both freshly prepared and cached handles',async t=>{
 const png=await sharp({create:{width:8,height:12,channels:3,background:'#eca'}}).png().toBuffer();let imageRequests=0;
 const f=await fixture(t,{provenanceFetch:async url=>{
  if(url===ARCHIVE_IMAGE){imageRequests++;return new Response(png,{headers:{'content-type':'image/png'}});}
  assert.match(url,/^https:\/\/civarchive\.com\/sha256\/[a-f0-9]{64}$/);const data=archiveData(url.split('/').at(-1));data.props.pageProps.models[0].version.files[0].mirrors=[];return archiveResponse(data);
 }});
 await f.app.library.hashModel(f.item.id,{profile:'sha256'});await f.app.library.waitForHash(f.item.id);const hash=f.app.library.getModel(f.item.id).hash;
 const linked=await f.request('/api/asset-provenance/models/'+f.item.id+'/sources',{url:'https://civarchive.com/sha256/'+hash});assert.equal(linked.status,200);const url=linked.data.sources[0].metadata.images[0].previewUrl;assert.ok(url);
 let expected,etag;
 for(let request=0;request<2;request++){
  const response=await f.raw(url,{signal:AbortSignal.timeout(3000)});assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/webp');const body=Buffer.from(await response.arrayBuffer());assert.equal(body.length,Number(response.headers.get('content-length')));assert.ok(body.length>0);const metadata=await sharp(body).metadata();assert.equal(metadata.format,'webp');assert.equal(metadata.width,8);assert.equal(metadata.height,12);
  if(expected)assert.deepEqual(body,expected);else expected=body;etag=response.headers.get('etag');
 }
 assert.equal(imageRequests,1);const head=await f.raw(url,{method:'HEAD'});assert.equal(head.status,200);assert.equal(Number(head.headers.get('content-length')),expected.length);assert.equal((await head.arrayBuffer()).byteLength,0);
 const unchanged=await f.raw(url,{headers:{'If-None-Match':etag}});assert.equal(unchanged.status,304);assert.equal((await unchanged.arrayBuffer()).byteLength,0);assert.equal(imageRequests,1);
});
