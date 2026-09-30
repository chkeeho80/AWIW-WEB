import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import {createAssetProvenanceService} from '../backend/asset-provenance.mjs';
import {archiveData,archiveResponse,ARCHIVE_HASH,CURRENT_HASH,ARCHIVE_IMAGE} from './fixtures/civarchive-page.mjs';
const COMMIT='c'.repeat(40),TIME='2026-09-27T02:00:00.000Z';
const image=await sharp({create:{width:4,height:6,channels:3,background:'#e55'}}).png().toBuffer();
async function fixture(t){
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-archive-service-')),calls=[],model={id:'model',hash:ARCHIVE_HASH,hashStatus:'ready',availability:'available',file:'same_name.safetensors',metadataSummary:{notes:'local note'},metadata:{untouched:'user metadata'}};
 const state={archiveStatus:200,archiveData:archiveData(),hfHash:ARCHIVE_HASH,mediaEnabled:true,providerError:null,beforeArchive:null};
 const library={getModel:id=>id==='model'?structuredClone(model):null,async hashModel(){},async waitForHash(){},findModelsBySha256:()=>[{id:'model',file:model.file}]};
 const civitai={settings:()=>({mediaEnabled:state.mediaEnabled}),client:{async resolve(identity){calls.push({provider:'civitai',identity});if(identity.kind==='hash')throw Object.assign(new Error('The hash is not currently public.'),{statusCode:404});return{versions:[{id:3006848,modelId:2612900,files:[{id:3135403,name:'same_name.safetensors',hashes:{SHA256:CURRENT_HASH}}]}]};}},decorate:m=>m};
 const fetchImpl=async(url,options)=>{
  calls.push({url,options});if(url.startsWith('https://civarchive.com/')){await state.beforeArchive?.();if(state.providerError)throw state.providerError;return state.archiveStatus===200?archiveResponse(state.archiveData):new Response('',{status:state.archiveStatus});}
  if(url.startsWith('https://huggingface.co/api/models/'))return Response.json({sha:COMMIT,id:'archive/mirror',author:'archive',siblings:[{rfilename:'same_name.safetensors',lfs:{sha256:state.hfHash,size:125952}}]});
  if(url.includes('/raw/'))return new Response('Mirror repository description.');
  if(url===ARCHIVE_IMAGE)return new Response(image,{headers:{'content-type':'image/png'}});
  throw new Error('Unexpected transport '+url);
 };
 let service=await createAssetProvenanceService({dataDir:directory,library,civitai,fetchImpl,clock:()=>Date.parse(TIME)});
 t.after(async()=>{await service.close();const relative=path.relative(path.resolve(os.tmpdir()),directory);assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(directory).startsWith('awiw-archive-service-'));await fs.rm(directory,{recursive:true,force:true});});
 return{get service(){return service;},model,state,calls,directory,async restart(){await service.close();service=await createAssetProvenanceService({dataDir:directory,library,civitai,fetchImpl,clock:()=>Date.parse(TIME)});}};
}
test('explicit sync recovers the historical file, records current-file mismatch and verifies an HF mirror without declaring it official',async t=>{
 const f=await fixture(t);const before=structuredClone(f.model);assert.equal(f.service.read('model').sources.length,0);assert.equal(f.calls.length,0);
 const data=await f.service.sync('model'),archive=data.sources.find(source=>source.provider==='civarchive'),mirror=data.sources.find(source=>source.provider==='huggingface');
 assert.equal(archive.verified,true);assert.equal(archive.role,'archive');assert.equal(archive.metadata.fileId,2886181);assert.equal(archive.currentFileMismatch,true);assert.equal(archive.currentFileEvidence.files[0].fileId,3135403);assert.equal(archive.archival.fileUpdatedAt,'2026-08-21T00:30:42.110Z');assert.equal(archive.archivedAt,TIME);assert.equal(archive.originalUrl,'https://civitai.com/models/2612900?modelVersionId=3006848');
 assert.equal(archive.metadataScope,'shared-model-version-listing');assert.equal(data.relatedReferences.length,1);assert.equal(data.relatedReferences[0].sha256,CURRENT_HASH);assert.equal(data.relatedReferences[0].localSha256,ARCHIVE_HASH);assert.equal(data.relatedReferences[0].primaryEligible,false);assert.equal(data.relatedReferences[0].metadataSynced,false);assert.equal(data.relatedReferences[0].fileId,3135403);assert.equal(data.sources.some(source=>source.verified&&source.sha256===CURRENT_HASH),false);
 assert.equal(mirror.verified,true);assert.equal(mirror.role,'mirror');assert.equal(mirror.official,false);assert.equal(mirror.officialBasis,null);assert.equal(mirror.discoveredFrom,archive.id);assert.equal(mirror.metadata.files[0].sha256,ARCHIVE_HASH);assert.equal(data.asset.primarySourceId,archive.id);assert.deepEqual(f.model,before);
 assert.ok(f.calls.some(call=>call.url==='https://civarchive.com/sha256/'+ARCHIVE_HASH));assert.ok(f.calls.some(call=>call.url==='https://huggingface.co/api/models/archive/mirror/revision/main?blobs=true'));assert.ok(!f.calls.some(call=>call.url?.includes('/api/download/')||call.url?.includes('/resolve/')||call.url?.includes('civarchive.com/api')));
 const decorated=f.service.decorate(f.model);assert.equal(decorated.displayName,'Archived brush model');assert.equal(decorated.metadataSummary.version,'LCM');assert.equal(decorated.metadataSummary.notes,'local note');assert.equal(decorated.remotePreviewSource,'civarchive');assert.match(decorated.remotePreview,/^\/api\/asset-provenance\/media\/[a-f0-9]{40}$/);assert.deepEqual(decorated.metadata,before.metadata);
});
test('archive cache survives parser, access, rate, 404 and network failures without claiming deletion or losing manual primary',async t=>{
 const f=await fixture(t),initial=await f.service.sync('model'),source=initial.sources.find(s=>s.provider==='civarchive');f.service.primary('model',{sourceId:source.id});
 for(const [status,expected] of [[429,'error'],[403,'auth-required'],[404,'not-found'],[500,'error']]){f.state.archiveStatus=status;const current=await f.service.sync('model',{sourceId:source.id}),saved=current.sources.find(s=>s.id===source.id);assert.equal(saved.status,expected);assert.equal(saved.verified,true);assert.equal(saved.metadata.fileId,2886181);assert.equal(saved.deletionConfirmed,false);assert.equal(current.asset.primarySourceId,source.id);}
 f.state.archiveStatus=200;f.state.archiveData={wrong:'shape'};const malformed=await f.service.sync('model',{sourceId:source.id});assert.equal(malformed.sources.find(s=>s.id===source.id).checkKind,'identity-mismatch');
 f.state.providerError=new Error('secret token URL');const failed=await f.service.sync('model',{sourceId:source.id});assert.doesNotMatch(failed.sources.find(s=>s.id===source.id).error,/secret|token/);assert.equal(failed.asset.primarySourceId,source.id);
 const requests=f.calls.length;await f.restart();assert.equal(f.service.read('model').sources.find(s=>s.id===source.id).metadata.fileId,2886181);assert.equal(f.calls.length,requests);
});
test('HF mirror whose current revision has a same-name but different hash stays unverified',async t=>{
 const f=await fixture(t);f.state.hfHash=CURRENT_HASH;const data=await f.service.sync('model'),archive=data.sources.find(s=>s.provider==='civarchive'),mirror=data.sources.find(s=>s.provider==='huggingface');assert.equal(archive.verified,true);assert.equal(mirror.verified,false);assert.equal(mirror.status,'not-found');assert.equal(mirror.primaryEligible,false);assert.equal(data.asset.primarySourceId,archive.id);
 const reference=data.relatedReferences.find(r=>r.provider==='huggingface');assert.equal(reference.sha256,CURRENT_HASH);assert.equal(reference.metadataSynced,false);assert.equal(mirror.metadata.name,undefined);
});
test('manual representative selection survives discovery and hidden archive/mirror sources do not reappear',async t=>{
 const f=await fixture(t),initial=await f.service.sync('model'),archive=initial.sources.find(s=>s.provider==='civarchive'),mirror=initial.sources.find(s=>s.provider==='huggingface');f.service.primary('model',{sourceId:mirror.id});assert.equal((await f.service.sync('model')).asset.primarySourceId,mirror.id);
 f.service.remove('model',mirror.id);const refreshed=await f.service.sync('model');assert.equal(refreshed.sources.some(s=>s.provider==='huggingface'),false);f.service.remove('model',archive.id);const removed=await f.service.sync('model');assert.equal(removed.sources.some(s=>s.provider==='civarchive'),false);
});
test('archive evidence is never bound to a changed local file identity',async t=>{
 const f=await fixture(t);f.state.beforeArchive=()=>{f.model.hash=CURRENT_HASH;};await assert.rejects(f.service.sync('model'),{statusCode:409});assert.equal(f.service.read('model').sources.length,0);
});
test('registered archive thumbnails use a bounded local proxy/cache, honor preview preferences and survive restart',async t=>{
 const f=await fixture(t);await f.service.sync('model');const decorated=f.service.decorate(f.model),route=decorated.remotePreview;assert.equal(f.calls.filter(c=>c.url===ARCHIVE_IMAGE).length,0);
 const first=await f.service.handle({method:'GET',path:route});assert.equal(first.file.mime,'image/webp');assert.equal((await first.file.handle.stat()).size>0,true);await first.file.handle.close();assert.equal(f.calls.filter(c=>c.url===ARCHIVE_IMAGE).length,1);
 const second=await f.service.handle({method:'GET',path:route});await second.file.handle.close();assert.equal(f.calls.filter(c=>c.url===ARCHIVE_IMAGE).length,1);
 await f.restart();const restored=await f.service.handle({method:'HEAD',path:route});await restored.file.handle.close();assert.equal(f.calls.filter(c=>c.url===ARCHIVE_IMAGE).length,1);
 f.state.mediaEnabled=false;assert.equal(f.service.decorate(f.model).remotePreview,undefined);assert.equal(f.service.read('model').sources.find(s=>s.provider==='civarchive').metadata.images[0].previewUrl,null);await assert.rejects(f.service.handle({method:'GET',path:route}),{statusCode:403});
 f.state.mediaEnabled=true;await assert.rejects(f.service.handle({method:'GET',path:'/api/asset-provenance/media/'+'0'.repeat(40)}),{statusCode:404});
});
