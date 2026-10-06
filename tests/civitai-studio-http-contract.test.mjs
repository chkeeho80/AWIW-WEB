import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,open,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,dirname,basename } from 'node:path';
import { createCivitaiStudioService } from '../backend/civitai-studio.mjs';
import { createStudioHttpHandler } from '../backend/civitai-studio-http.mjs';

const ROOT='/api/civitai/studio';
const draftId='studio_route',assetId='attachment_route';
const draftBody={draftId:'ignored-body-draft',revision:3,title:'Local title'};
const routeCases=[
 ['listDrafts','GET','/drafts',{},{}],
 ['createDraft','POST','/drafts',{kind:'article'},{kind:'article'},201],
 ['getDraft','GET','/drafts/'+draftId,draftBody,{...draftBody,draftId}],
 ['saveDraft','POST','/drafts/'+draftId,draftBody,{...draftBody,draftId}],
 ['removeDraft','DELETE','/drafts/'+draftId,draftBody,{...draftBody,draftId}],
 ['addDraftImages','POST','/drafts/'+draftId+'/images',draftBody,{...draftBody,draftId}],
 ['setArticleCover','POST','/drafts/'+draftId+'/cover',draftBody,{...draftBody,draftId}],
 ['addDraftAttachment','POST','/drafts/'+draftId+'/attachments',draftBody,{...draftBody,draftId},201],
 ['duplicateDraft','POST','/drafts/'+draftId+'/duplicate',draftBody,{...draftBody,draftId},201],
 ['exportDraft','GET','/drafts/'+draftId+'/export',draftBody,{...draftBody,draftId}],
 ['importDraft','POST','/import',{document:{title:'Imported'}},{document:{title:'Imported'}},201],
 ['reviewDraft','POST','/drafts/'+draftId+'/review',draftBody,{...draftBody,draftId}],
 ['submitDraft','POST','/drafts/'+draftId+'/submit',draftBody,{...draftBody,draftId}],
 ['recoverDraft','POST','/drafts/'+draftId+'/recover',draftBody,{...draftBody,draftId}],
 ['openAttachment','GET','/assets/'+assetId,{assetId:'ignored-body-asset'},{assetId}],
 ['removeAttachment','DELETE','/assets/'+assetId,{assetId:'ignored-body-asset'},{assetId}],
 ['listCategories','GET','/categories',{},{}],
 ['refreshCategories','POST','/categories',{ignored:true},{}],
 ['listTemplates','GET','/templates',{},{}],
 ['saveTemplate','POST','/templates',{name:'Outline'},{name:'Outline'},201],
 ['listResources','GET','/resources',{q:'ignored body'},{source:'mine',q:'coast',cursor:'next'},200,{source:'mine',q:'coast',cursor:'next'}],
 ['getResourceProfile','GET','/resource-profile',{},{}],
 ['saveResourceProfile','POST','/resource-profile',{username:'Creator'},{username:'Creator'}],
 ['readResourcePreviews','GET','/resource-previews',{ids:'ignored body'},{ids:'11,12'},200,{ids:'11,12'}],
 ['selectResource','POST','/resources/11/selected',{versionId:999},{versionId:'11'}],
 ['setResourceFavorite','POST','/resources/11/favorite',{versionId:999,favorite:true},{versionId:'11',favorite:true}],
];
const operationNames=routeCases.map(([name])=>name).sort();

async function fixture(t){
 const directory=await mkdtemp(join(tmpdir(),'awiw-studio-http-contract-')),calls=[];
 const files=Object.fromEntries(['image_one','image_two'].map(id=>[id,join(directory,id+'.png')]));
 await Promise.all(Object.entries(files).map(([id,file])=>writeFile(file,'fixture pixels '+id)));
 const version={id:11,modelId:10,modelName:'Coast model',name:'Version one',type:'LORA',baseModel:'SDXL',images:[]};
 const civitai={getCachedVersion:id=>Number(id)===11?version:null,contentRatings:()=>({configured:true,mask:1}),settings:()=>({mediaEnabled:true}),handle:async request=>{calls.push({kind:'search',request});return {data:{versions:[version],nextCursor:null}};}};
 const client={request:async(path,options)=>{calls.push({kind:'provider',path,options});assert.ok(path.startsWith('/api/trpc/tag.getAll'),'No fixture may submit or upload remotely');return {result:{data:{json:{items:[{id:9,name:'Tutorial'}]}}}};}};
 const gallery={detail:async id=>{assert.ok(files[id]);return {id,file:id+'.png',mediaType:'image',width:64,height:64,size:20,metadata:{positive:'A quiet coast',negative:'',parameters:[],references:[]}};},handle:async request=>{const id=request.path.split('/')[4];assert.ok(files[id]);return {file:{handle:await open(files[id]),mime:'image/png'}};}};
 const service=await createCivitaiStudioService({dataDir:join(directory,'data'),client,civitai,galleryProvider:()=>gallery,tokenProvider:()=>'',fetchImpl:()=>{throw new Error('Fixture storage upload is forbidden');}});
 t.after(async()=>{await service.close();assert.equal(dirname(directory),tmpdir());assert.ok(basename(directory).startsWith('awiw-studio-http-contract-'));await rm(directory,{recursive:true,force:true});});
 const http=(method,suffix,body={},query={})=>service.handle({method,path:ROOT+suffix,body,query:new URLSearchParams(query)});
 return {service,ops:service.operations,http,calls};
}

test('Studio HTTP adapts all 26 named operations with route ownership, query inputs and cancellation options',async()=>{
 const calls=[],signal=new AbortController().signal;
 const operations=Object.fromEntries(operationNames.map(name=>[name,async(input,options)=>{calls.push({name,input,options});return {action:name,accepted:input};}]));
 const handle=createStudioHttpHandler(operations);
 for(const [name,method,path,body,input,status=200,query={}] of routeCases){
  const result=await handle({method,path:ROOT+path,body:structuredClone(body),query:new URLSearchParams(query),signal});
  assert.deepEqual(calls.at(-1),{name,input,options:{signal}},name+' must use its shared operation and route identity');
  const receipt={action:name,accepted:input};
  assert.deepEqual(result,name==='openAttachment'?{file:receipt}:{status,data:receipt},name+' receipt');
 }
 assert.equal(calls.length,26);assert.deepEqual([...new Set(calls.map(call=>call.name))].sort(),operationNames);
});

test('every Studio readable route gives HEAD the same operation contract as GET',async()=>{
 const operations=Object.fromEntries(operationNames.map(name=>[name,async input=>({action:name,accepted:input})]));
 const handle=createStudioHttpHandler(operations);
 for(const [,method,path,body,, ,query={}] of routeCases.filter(([,method])=>method==='GET')){
  const input={path:ROOT+path,body,query:new URLSearchParams(query)};
  assert.deepEqual(await handle({method:'HEAD',...input}),await handle({method,...input}),path);
 }
});

test('Studio route adapters reject unsupported methods and do not claim adjacent namespaces',async()=>{
 let calls=0;
 const operations=Object.fromEntries(operationNames.map(name=>[name,async()=>{calls++;return {};}]));
 const handle=createStudioHttpHandler(operations);
 for(const [method,path] of [['PUT','/drafts'],['GET','/drafts/'+draftId+'/submit'],['DELETE','/categories'],['HEAD','/import'],['POST','/assets/'+assetId],['GET','/resources/11/favorite'],['PATCH','/templates'],['GET','/missing']])await assert.rejects(handle({method,path:ROOT+path}),{statusCode:405},method+' '+path);
 for(const path of ['/api/civitai/studios/drafts','/api/civitai/curate','/api/assets'])assert.equal(await handle({method:'GET',path}),null);
 assert.equal(calls,0);
});

test('actual Studio HTTP and direct draft operations share durable records, route identity and exports',async t=>{
 const f=await fixture(t);assert.ok(Object.isFrozen(f.ops));assert.deepEqual(Object.keys(f.ops).sort(),operationNames);
 const first=await f.ops.createDraft({kind:'article',title:'First',content:'Original body'}),second=(await f.http('POST','/drafts',{kind:'article',title:'Second',content:'Second body'})).data;
 const saved=(await f.http('POST','/drafts/'+first.id,{draftId:second.id,revision:first.revision,title:'Updated first'})).data;
 assert.equal(saved.id,first.id);assert.equal((await f.ops.getDraft({draftId:second.id})).title,'Second');
 assert.deepEqual((await f.http('GET','/drafts/'+first.id)).data,await f.ops.getDraft({draftId:first.id}));
 assert.deepEqual((await f.http('HEAD','/drafts')).data,await f.ops.listDrafts());
 const exported=await f.ops.exportDraft({draftId:first.id});assert.deepEqual((await f.http('HEAD','/drafts/'+first.id+'/export')).data,exported);
 const imported=(await f.http('POST','/import',{document:exported})).data;assert.notEqual(imported.id,first.id);assert.equal(imported.title,'Updated first');
 const duplicate=await f.ops.duplicateDraft({draftId:first.id});assert.notEqual(duplicate.id,first.id);assert.equal(duplicate.content,'Original body');
 const review=(await f.http('POST','/drafts/'+first.id+'/review',{draftId:second.id})).data;assert.equal(review.title,'Updated first');assert.equal(review.publish,false);assert.equal(review.revision,saved.revision);
 assert.deepEqual((await f.http('DELETE','/drafts/'+duplicate.id,{draftId:second.id})).data,{removed:true});await assert.rejects(f.ops.getDraft({draftId:duplicate.id}),{statusCode:404});
 assert.equal((await f.ops.getDraft({draftId:second.id})).title,'Second');assert.equal(f.calls.length,0);
});

test('actual Studio image, cover and attachment operations respect HTTP ownership and file HEAD parity',async t=>{
 const f=await fixture(t);let first=await f.ops.createDraft({kind:'article',title:'First article',content:'Body'}),second=await f.ops.createDraft({kind:'article',title:'Other article',content:'Other body'});
 first=(await f.http('POST','/drafts/'+first.id+'/images',{draftId:second.id,revision:first.revision,imageIds:['image_one']})).data;
 first=await f.ops.setArticleCover({draftId:first.id,revision:first.revision,imageId:'image_two'});
 assert.deepEqual(first.images.map(image=>image.galleryId),['image_one','image_two']);assert.equal((await f.ops.getDraft({draftId:second.id})).images.length,0);
 first=(await f.http('POST','/drafts/'+first.id+'/attachments',{draftId:second.id,revision:first.revision,name:'first.txt',base64:Buffer.from('first file').toString('base64')})).data;
 second=await f.ops.addDraftAttachment({draftId:second.id,revision:second.revision,name:'second.txt',base64:Buffer.from('second file').toString('base64')});
 const [firstAsset]=first.attachments,[secondAsset]=second.attachments;
 for(const method of ['GET','HEAD']){
  const result=await f.http(method,'/assets/'+firstAsset.id,{assetId:secondAsset.id});try{assert.equal((await result.file.handle.readFile()).toString(),'first file');assert.equal(result.file.mime,'text/plain');}finally{await result.file.handle.close();}
 }
 first=(await f.http('DELETE','/assets/'+firstAsset.id,{assetId:secondAsset.id})).data;assert.equal(first.attachments.length,0);assert.equal((await f.ops.getDraft({draftId:second.id})).attachments[0].id,secondAsset.id);
 assert.equal(f.calls.length,0);
});

test('actual Studio category and template HTTP receipts match direct local operations',async t=>{
 const f=await fixture(t);assert.deepEqual((await f.http('HEAD','/categories')).data,await f.ops.listCategories());
 const refreshed=await f.ops.refreshCategories();assert.deepEqual(refreshed,{items:[{id:9,name:'tutorial'}]});assert.deepEqual((await f.http('GET','/categories')).data,refreshed);
 assert.deepEqual((await f.http('HEAD','/templates')).data,await f.ops.listTemplates());
 const template=(await f.http('POST','/templates',{name:'Fixture outline',content:'# My outline'})).data;
 assert.ok((await f.ops.listTemplates()).items.some(item=>item.id===template.id&&item.content==='# My outline'));
 const direct=await f.ops.saveTemplate({name:'Direct outline',content:'# Direct outline'});assert.ok((await f.http('GET','/templates')).data.items.some(item=>item.id===direct.id));
 assert.equal(f.calls.filter(call=>call.kind==='provider').length,1);
});

test('actual Studio resource HTTP receipts use stored profile, route version and query-owned filters',async t=>{
 const f=await fixture(t);const profile=await f.ops.saveResourceProfile({username:'@Creator'});assert.equal(profile.username,'Creator');
 assert.deepEqual((await f.http('GET','/resources',{source:'ignored'},{source:'all',q:'coast'})).data,await f.ops.listResources({source:'all',q:'coast'}));
 const selected=(await f.http('POST','/resources/11/selected',{versionId:99})).data;assert.equal(selected.id,11);
 const favorite=await f.ops.setResourceFavorite({versionId:11,favorite:true});assert.equal(favorite.favorite,true);
 assert.deepEqual((await f.http('HEAD','/resources',{}, {source:'favorites'})).data,await f.ops.listResources({source:'favorites'}));
 assert.deepEqual((await f.http('HEAD','/resource-previews',{ids:'wrong'},{ids:'11,99'})).data,await f.ops.readResourcePreviews({ids:[11,99]}));
 assert.equal((await f.http('POST','/resources/11/favorite',{versionId:99,favorite:false})).data.favorite,false);
 const saved=(await f.http('POST','/resource-profile',{username:'NewCreator'})).data;assert.equal(saved.username,'NewCreator');assert.equal((await f.ops.listResources({source:'recent'})).username,'NewCreator');
 assert.ok(!f.calls.some(call=>call.kind==='provider'));
});
