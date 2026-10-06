import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rename,rm} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {tmpdir} from 'node:os';
import sharp from 'sharp';
import {createApp} from '../server.mjs';

test('A fresh install has no user paths; cached thumbnail HTTP validation does not reopen originals',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'awiw-background-api-')),folder=join(dir,'Arbitrary collection 이름'),dataDir=join(dir,'state');await mkdir(folder);
  const app=await createApp({dataDir});await listenForFetch(app.server);const base='http://127.0.0.1:'+app.server.address().port;
  t.after(async()=>{await app.close();assert.ok(resolve(dir).startsWith(resolve(tmpdir())+sep));await rm(dir,{recursive:true,force:true});});
  const call=async(path,method='GET',body)=>{const response=await fetch(base+path,{method,headers:method==='GET'?{}:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:method==='GET'?undefined:JSON.stringify(body||{})});assert.ok(response.ok,await response.clone().text());return response.json();};
  assert.deepEqual((await call('/api/model-sources')).items,[]);assert.deepEqual((await call('/api/gallery/sources')).items,[]);assert.deepEqual((await call('/api/assets/progress')).items,[]);
  const image=await sharp({create:{width:8,height:12,channels:3,background:'#678977'}}).png().toBuffer();await writeFile(join(folder,'first.png'),image);
  const source=await call('/api/gallery/sources','POST',{path:folder});
  await app.gallery.waitForScans();const listing=await call('/api/gallery/images');assert.equal(listing.total,1);const item=listing.items[0];
  const first=await fetch(base+item.thumbnailUrl);assert.equal(first.status,200);assert.equal(first.headers.get('cache-control'),'private, no-cache');const etag=first.headers.get('etag');assert.ok(etag);const bytes=Buffer.from(await first.arrayBuffer());assert.ok(bytes.length>0);
  await rename(join(folder,'first.png'),join(folder,'first.saved'));
  const cached=await fetch(base+item.thumbnailUrl,{headers:{'If-None-Match':etag}});assert.equal(cached.status,304);assert.equal((await cached.arrayBuffer()).byteLength,0);
  const original=await fetch(base+item.previewUrl);assert.ok([403,404,409].includes(original.status));await original.arrayBuffer();
  const progress=(await call('/api/assets/progress')).items;assert.ok(progress.some(p=>p.sourceId===source.id&&p.kind==='gallery'&&p.path===folder));
  await call('/api/gallery/sources/'+source.id,'DELETE');assert.equal((await fetch(base+item.thumbnailUrl,{headers:{'If-None-Match':etag}})).status,404);
});
