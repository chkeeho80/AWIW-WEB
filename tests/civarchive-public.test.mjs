import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCivArchiveHashPage,fetchCivArchiveHashPage,archiveThumbnailURL,CIVARCHIVE_PAGE_BYTES} from '../backend/civarchive-public.mjs';
import {archiveData,archiveHTML,archiveResponse,ARCHIVE_HASH,CURRENT_HASH,ARCHIVE_IMAGE} from './fixtures/civarchive-page.mjs';

test('public hash page keeps the historical exact file separate from same-name current-version files',()=>{
 const result=parseCivArchiveHashPage(archiveHTML(archiveData()),ARCHIVE_HASH,{checkedAt:'2026-09-27T00:00:00Z'});
 assert.equal(result.metadata.fileId,2886181);assert.equal(result.metadata.versionId,3006848);assert.equal(result.metadata.name,'Archived brush model');assert.equal(result.evidence.sha256,ARCHIVE_HASH);assert.equal(result.archival.otherVersionFiles[0].fileId,3135403);assert.equal(result.archival.otherVersionFiles[0].sha256,CURRENT_HASH);assert.equal(result.metadata.images[0].url,ARCHIVE_IMAGE);
 assert.deepEqual(result.mirrors,['https://huggingface.co/archive/mirror/blob/main/same_name.safetensors']);assert.doesNotMatch(JSON.stringify(result.mirrors),/wrong/);
});
test('page route, query identity, props identity, model/version/file identity and full SHA are all required',()=>{
 for(const mutate of [d=>d.page='/models/[id]',d=>d.query.id=CURRENT_HASH,d=>d.props.pageProps.id=CURRENT_HASH,d=>d.props.pageProps.models[0].version.model_id=5,d=>d.props.pageProps.models[0].version.files[0].model_version_id=7,d=>d.props.pageProps.models[0].version.files[0].sha256=ARCHIVE_HASH.slice(0,10),d=>delete d.props.pageProps.models[0].version.files]){
  const data=archiveData();mutate(data);assert.throws(()=>parseCivArchiveHashPage(archiveHTML(data),ARCHIVE_HASH));
 }
 const mismatched=archiveData();mismatched.props.pageProps.files=[{sha256:ARCHIVE_HASH,filename:'same_name.safetensors'}];mismatched.props.pageProps.models[0].version.files.shift();assert.throws(()=>parseCivArchiveHashPage(archiveHTML(mismatched),ARCHIVE_HASH),{sourceStatus:'not-found'});
});
test('malformed, duplicate, oversized or changed embedded metadata is rejected without interpreting page scripts',()=>{
 for(const html of ['<html>challenge</html>','<script id="__NEXT_DATA__">invalid</script>',archiveHTML(archiveData())+archiveHTML(archiveData()),' '.repeat(CIVARCHIVE_PAGE_BYTES+1)])assert.throws(()=>parseCivArchiveHashPage(html,ARCHIVE_HASH));
 const data=archiveData();data.props.pageProps.models[0].name='<script>throw new Error()</script>Safe name';assert.equal(parseCivArchiveHashPage(archiveHTML(data),ARCHIVE_HASH).metadata.name,'Safe name');
});
test('only bounded public /sha256 HTML GET requests are made and no private API or redirected destination is called',async()=>{
 const calls=[];const result=await fetchCivArchiveHashPage(ARCHIVE_HASH,{fetchImpl:async(url,options)=>{calls.push({url,options});return archiveResponse(archiveData());}});assert.equal(result.metadata.fileId,2886181);assert.equal(calls.length,1);assert.equal(calls[0].url,'https://civarchive.com/sha256/'+ARCHIVE_HASH);assert.equal(calls[0].options.redirect,'error');assert.equal(calls[0].options.headers.Authorization,undefined);
 await assert.rejects(fetchCivArchiveHashPage(ARCHIVE_HASH,{fetchImpl:async()=>{const response=archiveResponse(archiveData());Object.defineProperty(response,'url',{value:'https://civarchive.com/api/private'});return response;}}),{checkKind:'identity-mismatch'});
 await assert.rejects(fetchCivArchiveHashPage(ARCHIVE_HASH,{fetchImpl:async()=>new Response('{}',{headers:{'content-type':'application/json'}})}),{checkKind:'page-format'});
});
test('404 is not deletion, rate limits are explicit, transport errors hide raw secrets and streaming limits are enforced',async()=>{
 await assert.rejects(fetchCivArchiveHashPage(ARCHIVE_HASH,{fetchImpl:async()=>new Response('',{status:404})}),error=>error.sourceStatus==='not-found'&&/does not establish deletion/.test(error.message));
 await assert.rejects(fetchCivArchiveHashPage(ARCHIVE_HASH,{fetchImpl:async()=>new Response('',{status:429})}),{checkKind:'rate-limit'});
 await assert.rejects(fetchCivArchiveHashPage(ARCHIVE_HASH,{fetchImpl:async()=>{throw new Error('token:secret');}}),error=>!error.message.includes('secret')&&error.checkKind==='network');
 await assert.rejects(fetchCivArchiveHashPage(ARCHIVE_HASH,{fetchImpl:async()=>new Response(new Uint8Array(CIVARCHIVE_PAGE_BYTES+1),{headers:{'content-type':'text/html'}})}),{checkKind:'size-limit'});
});
test('archive thumbnail and mirror references cannot broaden the trusted transport boundary',()=>{
 for(const value of ['https://localhost/a.webp','https://c.genur.art/private/file.webp',ARCHIVE_IMAGE+'?redirect=https://evil.test','http://c.genur.art/52695c72-8b6d-454b-ab15-f9d14067ebe3_small.webp','https://a:b@c.genur.art/52695c72-8b6d-454b-ab15-f9d14067ebe3_small.webp'])assert.equal(archiveThumbnailURL(value),null);
 const data=archiveData();data.props.pageProps.models[0].version.files[0].mirrors.push(...['https://huggingface.co.evil.test/a/b/resolve/main/x','https://huggingface.co/a/b/resolve/main/%2e%2e','https://huggingface.co/api/private/resolve/main/x','https://user:pass@huggingface.co/a/b/resolve/main/x'].map(url=>({url})));assert.equal(parseCivArchiveHashPage(archiveHTML(data),ARCHIVE_HASH).mirrors.length,1);
});
