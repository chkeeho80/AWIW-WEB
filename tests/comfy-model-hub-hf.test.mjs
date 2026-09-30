import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectHubSource,openHubDownload,validateHubSource} from '../backend/comfy-model-hub-hf.mjs';
import {tinyHubCatalog,hubFixtureRevision} from './fixtures/model-hub.mjs';
const spec=tinyHubCatalog().catalog.bundles[0].components[0].variants[0];
const info={id:spec.repo,sha:hubFixtureRevision,gated:false,siblings:[{rfilename:spec.path,lfs:{sha256:spec.sha256,size:spec.sizeBytes}}]};
test('metadata requests use the curated immutable revision and require full LFS SHA256 and exact bytes',async()=>{
  const urls=[];const result=await inspectHubSource(spec,{fetchImpl:async(url,options)=>{urls.push(url);assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,undefined);return new Response(JSON.stringify(info));}});
  assert.equal(result.sha256,spec.sha256);assert.ok(urls[0].endsWith('/revision/'+hubFixtureRevision+'?blobs=true'));
  for(const value of [{...info,sha:'2'.repeat(40)},{...info,id:'Other/fixture'},{...info,siblings:[{rfilename:spec.path,lfs:{sha256:'abc',size:3}}]},{...info,siblings:[{rfilename:spec.path,lfs:{sha256:spec.sha256,size:spec.sizeBytes+1}}]}])await assert.rejects(inspectHubSource(spec,{fetchImpl:async()=>new Response(JSON.stringify(value))}));
});
test('gated metadata may verify an already-owned file but never silently authorizes a download',async()=>{
  const fetchImpl=async()=>new Response(JSON.stringify({...info,gated:'auto'}));await assert.rejects(inspectHubSource(spec,{fetchImpl}),{code:'hf-gated'});assert.equal((await inspectHubSource(spec,{fetchImpl,allowGatedMetadata:true})).remoteStatus,'gated');
});
test('HTTP access and deleted sources keep an official action URL and refuse invalid source strings',async()=>{
  for(const status of [401,403,404,429])await assert.rejects(inspectHubSource(spec,{fetchImpl:async()=>new Response('',{status})}),error=>error.sourceUrl.startsWith('https://huggingface.co/')&&error.statusCode>=400);
  for(const patch of [{repo:'https://evil.test/model'},{path:'../weights'},{path:'models\\weights'},{revision:'main?redirect=evil'}])assert.throws(()=>validateHubSource({...spec,...patch}));
});
test('downloads follow only HTTPS Hugging Face CDN redirects and never send credentials',async()=>{
  const calls=[];const response=await openHubDownload(spec,{fetchImpl:async(url,options)=>{calls.push(url);assert.equal(options.headers.Authorization,undefined);return calls.length===1?new Response(null,{status:302,headers:{Location:'https://cas-bridge.xethub.hf.co/xet/fixture?signature=example'}}):new Response(Buffer.alloc(spec.sizeBytes),{headers:{'Content-Length':String(spec.sizeBytes)}});}});assert.equal(response.status,200);assert.equal(calls.length,2);await response.body.cancel();
  for(const location of ['http://huggingface.co/file','https://evil.test/file','https://huggingface.co.evil.test/file','https://user:password@huggingface.co/file','https://huggingface.co:8443/file'])await assert.rejects(openHubDownload(spec,{fetchImpl:async()=>new Response(null,{status:302,headers:{Location:location}})}),{code:'hf-redirect'});
});
test('inconsistent length, encoded responses, unauthorized transfers and endless redirects are rejected before writing',async()=>{
  for(const response of [new Response('bad',{headers:{'Content-Length':'3'}}),new Response('bad',{headers:{'Content-Encoding':'gzip'}}),new Response('',{status:403}),new Response('partial',{status:206})])await assert.rejects(openHubDownload(spec,{fetchImpl:async()=>response}));
  let attempts=0;await assert.rejects(openHubDownload(spec,{fetchImpl:async()=>{attempts++;return new Response(null,{status:302,headers:{Location:'https://huggingface.co/same'}});}}),{code:'hf-redirect'});assert.equal(attempts,6);
});
