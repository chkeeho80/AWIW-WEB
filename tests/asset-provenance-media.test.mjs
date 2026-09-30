import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import {setTimeout as delay} from 'node:timers/promises';
import {createProvenanceMedia} from '../backend/asset-provenance-media.mjs';
import {ARCHIVE_IMAGE} from './fixtures/civarchive-page.mjs';
const png=await sharp({create:{width:3,height:4,channels:3,background:'#abc'}}).png().toBuffer();
async function fixture(t,fetchImpl){const root=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-provenance-media-')),media=await createProvenanceMedia({dataDir:root,fetchImpl});media.register('verified',[{url:ARCHIVE_IMAGE}]);t.after(async()=>{await media.close();const relative=path.relative(path.resolve(os.tmpdir()),root);assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(root).startsWith('awiw-provenance-media-'));await fs.rm(root,{recursive:true,force:true});});return{root,media,id:media.url(ARCHIVE_IMAGE).split('/').at(-1)};}
test('unregistered URLs and redirects are never followed by the source thumbnail proxy',async t=>{
 const calls=[],f=await fixture(t,async(url,options)=>{calls.push({url,options});return new Response('',{status:302,headers:{Location:'http://127.0.0.1/private'}});});assert.equal(f.media.url('https://evil.test/file.png'),null);await assert.rejects(f.media.open('0'.repeat(40)),{statusCode:404});assert.equal(calls.length,0);await assert.rejects(f.media.open(f.id),{statusCode:502});assert.equal(calls.length,1);assert.equal(calls[0].url,ARCHIVE_IMAGE);assert.equal(calls[0].options.redirect,'error');assert.equal(calls[0].options.headers.Authorization,undefined);assert.deepEqual(await fs.readdir(path.join(f.root,'provenance-media')),[]);
});
test('thumbnail size, actual image bytes and declared MIME are verified before any cache publication',async t=>{
 let response=()=>new Response('<svg></svg>',{headers:{'content-type':'image/svg+xml'}});const f=await fixture(t,async()=>response());
 for(const factory of [response,()=>new Response(png,{headers:{'content-type':'image/jpeg'}}),()=>new Response(new Uint8Array(8*1024*1024+1),{headers:{'content-type':'image/png'}}),()=>new Response(png,{headers:{'content-type':'image/png','content-length':String(9*1024*1024)}})]){response=factory;await assert.rejects(f.media.open(f.id),{statusCode:502});assert.deepEqual(await fs.readdir(path.join(f.root,'provenance-media')),[]);}
});
test('parallel requests share one transfer and unregistering a source prevents later access to its cache',async t=>{
 let requests=0;const f=await fixture(t,async()=>{requests++;await delay(15);return new Response(png,{headers:{'content-type':'image/png'}});});const files=await Promise.all([f.media.open(f.id),f.media.open(f.id),f.media.open(f.id)]);for(const file of files)await file.handle.close();assert.equal(requests,1);f.media.unregister('verified');await assert.rejects(f.media.open(f.id),{statusCode:404});assert.equal(requests,1);
});
test('distinct source thumbnail transfers stay within the concurrency bound',async t=>{
 let running=0,max=0;const f=await fixture(t,async()=>{running++;max=Math.max(max,running);await delay(10);running--;return new Response(png,{headers:{'content-type':'image/png'}});});const images=Array.from({length:9},(_,index)=>({url:`https://c.genur.art/52695c72-8b6d-454b-ab15-${String(index).padStart(12,'0')}_small.webp`}));f.media.register('verified',images);const files=await Promise.all(images.map(image=>f.media.open(f.media.url(image.url).split('/').at(-1))));for(const file of files)await file.handle.close();assert.equal(max,3);
});
test('a cache path junction cannot redirect writes outside the dedicated cache directory',async t=>{
 const f=await fixture(t,async()=>new Response(png,{headers:{'content-type':'image/png'}})),cache=path.join(f.root,'provenance-media'),other=path.join(f.root,'unrelated');await fs.mkdir(other);await fs.rmdir(cache);await fs.symlink(other,cache,process.platform==='win32'?'junction':'dir');await assert.rejects(f.media.open(f.id),{statusCode:403});assert.deepEqual(await fs.readdir(other),[]);
});
