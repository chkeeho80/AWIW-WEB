import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,writeFile,open,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createCivitaiStudioService} from '../backend/civitai-studio.mjs';
import {createCivitaiClient} from '../backend/civitai-client.mjs';

const uuids=['11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222'];
const r2='https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com';
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
const trpc=value=>({result:{data:{json:value}}});
async function fixture(t){
 const dir=await mkdtemp(path.join(tmpdir(),'awiw-studio-remote-')),dataDir=path.join(dir,'data'),files={image_one:path.join(dir,'one.png'),image_two:path.join(dir,'two.png')};
 for(const file of Object.values(files))await writeFile(file,'fixture pixels');
 const state={key:'fixture-key',accountId:7,calls:[],puts:[],reads:0,intercept:null,readHook:null,uploadIndex:0,createdPost:null,createdArticle:null};
 const provider=async(url,options)=>{
  const parsed=new URL(url),route=parsed.pathname;
  if(parsed.hostname!=='civitai.com'){state.puts.push({url,...options});assert.equal(options.headers?.Authorization,undefined);return new Response(null,{status:200,headers:{etag:'"fixture"'}});}
  const body=options.body?JSON.parse(options.body):undefined,record={...options,route,query:parsed.searchParams,body};state.calls.push(record);
  if(state.intercept){const value=await state.intercept(record);if(value!==undefined)return value;}
  let value;
  if(route==='/api/trpc/user.getSelfStatus')value=trpc({id:state.accountId});
  else if(route==='/api/v1/image-upload'){const index=state.uploadIndex++;value={id:uuids[index],uploadURL:r2+'/civitai-prod/images/'+index+'?X-Amz-Signature='+('a'.repeat(64))};}
  else if(route==='/api/trpc/post.createWithImages'){state.createdPost={id:41,title:body.json.title,detail:body.json.detail,modelVersionId:body.json.modelVersionId??null,publishedAt:null,user:{id:state.accountId},images:body.json.images.map((image,index)=>({id:101+index,index,type:'image',url:image.url,resourceHelper:[]}))};value=trpc({id:41,publishedAt:null,imageIds:state.createdPost.images.map(image=>image.id)});}
  else if(route==='/api/trpc/post.updateImage')value=trpc(null);
  else if(route==='/api/trpc/post.addResourceToImage')value=trpc([{id:11}]);
  else if(route==='/api/trpc/post.getEdit')value=trpc(state.createdPost);
  else if(route==='/api/trpc/article.upsert'){state.createdArticle={...body.json,id:body.json.id||71,publishedAt:null,userId:state.accountId};value=trpc({id:state.createdArticle.id,status:'Draft',publishedAt:null});}
  else if(route==='/api/trpc/article.getById')value=trpc(state.createdArticle);
  else if(route==='/api/upload'){const name=decodeURIComponent(body.filename);value={bucket:'civitai-prod',key:'default/123/'+name,uploadId:'upload_123',backend:'default',chunkSize:5*1024*1024,urls:[{partNumber:1,url:r2+'/civitai-prod/default/123/'+encodeURIComponent(name)+'?uploadId=upload_123&partNumber=1&X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature='+('a'.repeat(64))}]};}
  else if(route==='/api/upload/complete')value=r2+'/civitai-prod/'+body.key;
  else throw new Error('Unexpected fixture provider route '+route);
  return Response.json(value);
 };
 const gallery={detail:async galleryId=>({id:galleryId,file:galleryId+'.png',width:640,height:480,size:14,modified:'2026-10-02',mediaType:'image',metadata:{positive:'Fixture positive',negative:'Fixture negative',parameters:[{label:'Seed',value:42}],references:[]},originalMetadata:{raw:{metadata:JSON.stringify({sampler:'Euler',privatePath:'C:\private\model'})}}}),handle:async()=>{state.reads++;if(state.readHook)await state.readHook();return{file:{handle:await open(files.image_one),mime:'image/png'}};}};
 const options={dataDir,tokenProvider:()=>state.key,galleryProvider:()=>gallery,fetchImpl:provider,client:createCivitaiClient({tokenProvider:()=>state.key,fetchImpl:provider})};
 let service=await createCivitaiStudioService(options);const db=new DatabaseSync(path.join(dataDir,'studio.sqlite3'));
 const server=http.createServer(async(req,res)=>{const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort();});try{let raw='';for await(const chunk of req)raw+=chunk;const url=new URL(req.url,'http://127.0.0.1'),result=await service.handle({method:req.method,path:url.pathname,query:url.searchParams,body:raw?JSON.parse(raw):{},signal:controller.signal});if(res.destroyed)return;res.writeHead(result?.status||200,{'Content-Type':'application/json'});res.end(JSON.stringify(result?.data));}catch(error){if(res.destroyed)return;res.writeHead(error.statusCode||500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:error.message}}));}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const send=(suffix,body,query='view=summary',method=body===undefined?'GET':'POST')=>new Promise((resolve,reject)=>{const serialized=body===undefined?undefined:JSON.stringify(body),req=http.request({host:'127.0.0.1',port:server.address().port,path:'/api/civitai/studio'+suffix+(query?'?'+query:''),method,headers:{'Content-Type':'application/json',...(serialized===undefined?{}:{'Content-Length':Buffer.byteLength(serialized)})}},res=>{let raw='';res.setEncoding('utf8');res.on('data',chunk=>raw+=chunk);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(raw)}));});req.on('error',reject);req.end(serialized);});
 const create=async(kind='images')=>service.operations.createDraft({kind,title:'Fixture draft',...(kind==='article'?{content:'# Fixture\n\nBody'}:{}),imageIds:['image_one']});
 const review=async draft=>{const result=await send('/drafts/'+draft.id+'/review',{revision:draft.revision});assert.equal(result.status,200);return result.body.review;};
 const input=receipt=>({revision:receipt.revision,nonce:receipt.nonce,payloadDigest:receipt.payloadDigest});
 const mutate=(draftId,work)=>{const row=db.prepare('SELECT * FROM drafts WHERE id=?').get(draftId),payload=JSON.parse(row.payload);work(payload);db.prepare('UPDATE drafts SET payload=?,state=?,error=? WHERE id=?').run(JSON.stringify(payload),payload.state,payload.error||'',draftId);};
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await service.close();db.close();const relative=path.relative(path.resolve(tmpdir()),path.resolve(dir));assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(dir).startsWith('awiw-studio-remote-'));await rm(dir,{recursive:true,force:true});});
 return{dir,files,dataDir,db,state,server,send,create,review,input,mutate,client:options.client,service:()=>service,reopen:async()=>{await service.close();service=await createCivitaiStudioService(options);}};
}

test('submission reads stay local and review exposes exact byte headers without private payloads or account binding',async t=>{
 const f=await fixture(t),draft=await f.create();await writeFile(f.files.image_one,'Changed before review pixels');
 const status=await f.send('/drafts/'+draft.id+'/submission');assert.equal(status.status,200);assert.equal(status.body.nextAction,'review');assert.equal(f.state.reads,0);assert.equal(f.state.calls.length,0);
 const reviewed=await f.send('/drafts/'+draft.id+'/review',{revision:draft.revision});assert.equal(reviewed.status,200);assert.equal(reviewed.body.images[0].size,Buffer.byteLength('Changed before review pixels'));assert.equal(reviewed.body.review.credentialBound,true);assert.equal(f.state.calls.length,0);assert.equal(f.state.puts.length,0);
 for(const key of ['content','positive','negative','privatePath','credentialHash','accountId','previewHtml','upload'])assert.ok(!JSON.stringify(reviewed.body).includes('"'+key+'"'));
 f.state.key='';assert.equal((await f.send('/drafts/'+draft.id+'/review',{revision:draft.revision})).status,401);assert.equal(f.state.calls.length,0);
});

test('remote summary rejects unsupported, duplicate and stale inputs before fingerprints or provider writes',async t=>{
 const f=await fixture(t),draft=await f.create();
 for(const [route,body,query,expected]of [['/review',{},undefined,400],['/review',{revision:1,key:'private'},undefined,400],['/review',{revision:1},'view=summary&view=summary',400],['/review',{revision:1},'view=summary&publish=true',400],['/review',{revision:2},undefined,409],['/submit',{revision:1,nonce:'f'.repeat(48),payloadDigest:'F'.repeat(64)},undefined,400],['/submit',{revision:1,nonce:'f'.repeat(48)+'\n',payloadDigest:'f'.repeat(64)},undefined,400],['/submit',{revision:1,nonce:'f'.repeat(48),payloadDigest:'f'.repeat(64)+'\n'},undefined,400],['/recover',{revision:1,remoteId:0},undefined,400]])assert.equal((await f.send('/drafts/'+draft.id+route,body,query)).status,expected);
 assert.equal((await f.send('/drafts/'+draft.id+'/submission',undefined,'view=summary&limit=1')).status,400);assert.equal(f.state.reads,0);assert.equal(f.state.calls.length,0);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM reviews').get().n,0);
});

test('accepted receipt atomically checkpoints, concurrent replay reads busy status, and durable replay never creates twice',async t=>{
 const f=await fixture(t),draft=await f.create(),receipt=await f.review(draft),entered=deferred(),release=deferred();
 f.state.intercept=async record=>{if(record.route==='/api/trpc/post.createWithImages'){entered.resolve();await release.promise;}};
 const started=f.send('/drafts/'+draft.id+'/submit',f.input(receipt));await entered.promise;
 const persisted=JSON.parse(f.db.prepare('SELECT payload FROM drafts WHERE id=?').get(draft.id).payload);assert.equal(persisted.state,'creating');assert.equal(persisted.submissionReview.nonce,receipt.nonce);assert.equal(persisted.submissionReview.accountId,7);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM reviews').get().n,0);
 const replay=await f.send('/drafts/'+draft.id+'/submit',f.input(receipt));assert.equal(replay.status,200);assert.equal(replay.body.busy,true);assert.equal(replay.body.nextAction,'wait');assert.equal(f.state.calls.filter(call=>call.route==='/api/trpc/post.createWithImages').length,1);
 release.resolve();assert.equal((await started).body.state,'submitted');assert.ok(!Object.hasOwn(await f.service().operations.getDraft({draftId:draft.id}),'submissionReview'));await f.reopen();const before=f.state.calls.length,again=await f.send('/drafts/'+draft.id+'/submit',f.input(receipt));assert.equal(again.status,200);assert.equal(again.body.state,'submitted');assert.equal(f.state.calls.length,before);assert.equal(again.body.remote.pageUrl,'https://civitai.com/posts/41');assert.ok(!JSON.stringify(again.body).includes('fixture-key'));
});

test('review hash and credential changes reject admission without consuming receipt or uploading',async t=>{
 const f=await fixture(t),draft=await f.create(),receipt=await f.review(draft);f.state.key='changed-key';
 assert.equal((await f.send('/drafts/'+draft.id+'/submit',f.input(receipt))).status,409);assert.equal(f.state.calls.length,0);f.state.key='fixture-key';await writeFile(f.files.image_one,'Changed after review');
 assert.equal((await f.send('/drafts/'+draft.id+'/submit',f.input(receipt))).status,409);assert.equal(f.state.puts.length,0);assert.equal(f.state.calls.filter(call=>call.route!== '/api/trpc/user.getSelfStatus').length,0);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM reviews').get().n,1);
});

test('failed atomic admission rolls back nonce consumption and checkpoint before any upload',async t=>{
 const f=await fixture(t),draft=await f.create(),receipt=await f.review(draft);
 f.db.exec("CREATE TRIGGER reject_submission BEFORE UPDATE ON drafts WHEN NEW.state='uploading' BEGIN SELECT RAISE(ABORT,'fixture private write failure'); END");
 const rejected=await f.send('/drafts/'+draft.id+'/submit',f.input(receipt));assert.equal(rejected.status,502);assert.ok(!JSON.stringify(rejected.body).includes('private'));assert.equal(f.db.prepare('SELECT COUNT(*) n FROM reviews WHERE nonce=?').get(receipt.nonce).n,1);assert.equal(f.state.puts.length,0);assert.equal(f.state.uploadIndex,0);
 const unchanged=await f.send('/drafts/'+draft.id+'/submission');assert.equal(unchanged.body.state,'local');assert.equal(unchanged.body.submissionId,null);
 f.db.exec('DROP TRIGGER reject_submission');assert.equal((await f.send('/drafts/'+draft.id+'/submit',f.input(receipt))).body.state,'submitted');
});

test('review expiry is checked after awaited account/file reads and aborted pre-admission retains local state',async t=>{
 const f=await fixture(t),draft=await f.create(),receipt=await f.review(draft),entered=deferred(),release=deferred();f.state.readHook=async()=>{entered.resolve();await release.promise;};
 const started=f.send('/drafts/'+draft.id+'/submit',f.input(receipt));await entered.promise;const originalNow=Date.now;Date.now=()=>originalNow()+10*60*1000+1000;release.resolve();
 try{assert.equal((await started).status,409);}finally{Date.now=originalNow;}
 assert.equal(f.state.puts.length,0);assert.equal((await f.send('/drafts/'+draft.id+'/submission')).body.state,'local');
 f.state.readHook=null;const second=await f.create(),secondReceipt=await f.review(second);f.db.prepare('UPDATE reviews SET expires=? WHERE nonce=?').run(Date.now()-1,secondReceipt.nonce);assert.equal((await f.send('/drafts/'+second.id+'/submit',f.input(secondReceipt))).status,409);
 const controller=new AbortController();controller.abort();await assert.rejects(f.service().operations.submitDraft({draftId:second.id,view:'summary',...f.input(secondReceipt)},{signal:controller.signal}),{statusCode:499});
 assert.equal((await f.send('/drafts/'+second.id+'/submission')).body.state,'local');
});

test('partial metadata failure preserves exact file/content baseline and resumes confirmed work without duplicate upload/create',async t=>{
 const f=await fixture(t);let draft=await f.create();draft=await f.service().operations.saveDraft({draftId:draft.id,revision:draft.revision,imageUpdate:{galleryId:'image_one',hideMeta:true}});const receipt=await f.review(draft);
 f.state.intercept=async record=>{if(record.route==='/api/trpc/post.updateImage')return Response.json({private:'secret'},{status:503});};assert.equal((await f.send('/drafts/'+draft.id+'/submit',f.input(receipt))).status,503);
 const partial=await f.send('/drafts/'+draft.id+'/submission');assert.equal(partial.body.nextAction,'review_and_resume');assert.equal(partial.body.progress.imagesUploaded,1);assert.equal(partial.body.progress.imagesMetadataComplete,0);
 await writeFile(f.files.image_one,'Changed bytes');assert.equal((await f.send('/drafts/'+draft.id+'/review',{revision:draft.revision})).status,409);await writeFile(f.files.image_one,'fixture pixels');f.state.intercept=null;
 const next=await f.review(draft);assert.equal(next.payloadDigest,receipt.payloadDigest);assert.equal((await f.send('/drafts/'+draft.id+'/submit',f.input(next))).body.state,'submitted');assert.equal(f.state.uploadIndex,1);assert.equal(f.state.puts.length,1);assert.equal(f.state.calls.filter(call=>call.route==='/api/trpc/post.createWithImages').length,1);
});

test('credential switch after admission blocks the next provider request without transferring the new key or losing uploaded checkpoints',async t=>{
 const f=await fixture(t),draft=await f.create(),receipt=await f.review(draft);f.state.intercept=async record=>{if(record.route==='/api/v1/image-upload')f.state.key='another-key';};
 const submitted=await f.send('/drafts/'+draft.id+'/submit',f.input(receipt));assert.equal(submitted.status,409);assert.equal(f.state.calls.filter(call=>call.route==='/api/trpc/post.createWithImages').length,0);assert.ok(f.state.calls.every(call=>call.headers.Authorization==='Bearer fixture-key'));
 assert.equal((await f.send('/drafts/'+draft.id+'/submission')).body.state,'uncertain');assert.equal((await f.service().operations.getDraft({draftId:draft.id})).images[0].upload.uuid,uuids[0]);
});

test('legacy checkpoints require Studio inspection and same accepted receipt cannot replay an edited revision',async t=>{
 const f=await fixture(t),draft=await f.create();f.mutate(draft.id,payload=>{payload.images[0].upload={uuid:uuids[0],digest:'a'.repeat(64)};payload.state='partial';});assert.equal((await f.send('/drafts/'+draft.id+'/submission')).body.nextAction,'inspect_in_studio');assert.equal((await f.send('/drafts/'+draft.id+'/review',{revision:draft.revision})).status,409);assert.equal(f.state.calls.length,0);
 const article=await f.create('article'),receipt=await f.review(article);assert.equal((await f.send('/drafts/'+article.id+'/submit',f.input(receipt))).status,200);const updated=await f.service().operations.saveDraft({draftId:article.id,revision:article.revision,content:'Edited local article'});assert.equal((await f.send('/drafts/'+article.id+'/submit',f.input(receipt))).status,409);assert.equal(updated.revision,2);
});

test('uncertain image recovery verifies protected owner, explicit unpublished state, ordering and exact UUIDs',async t=>{
 const f=await fixture(t),draft=await f.create(),receipt=await f.review(draft);f.state.intercept=async record=>{if(record.route==='/api/trpc/post.createWithImages')throw new Error('lost create response https://private.invalid/?key=secret');};const failed=await f.send('/drafts/'+draft.id+'/submit',f.input(receipt));assert.equal(failed.status,503);assert.ok(!JSON.stringify(failed.body).includes('private'));assert.equal((await f.send('/drafts/'+draft.id+'/submission')).body.nextAction,'recover_identity');
 f.state.intercept=null;f.state.createdPost={id:41,title:draft.title,detail:draft.detail,modelVersionId:null,publishedAt:null,user:{id:8},images:[{id:101,index:0,url:uuids[0]}]};const recover=()=>f.send('/drafts/'+draft.id+'/recover',{revision:draft.revision,remoteId:41});assert.equal((await recover()).status,409);
 f.state.createdPost.user.id=7;delete f.state.createdPost.publishedAt;assert.equal((await recover()).status,409);f.state.createdPost.publishedAt=null;f.state.createdPost.detail='Different body';assert.equal((await recover()).status,409);f.state.createdPost.detail=draft.detail;f.state.createdPost.modelVersionId=88;assert.equal((await recover()).status,409);f.state.createdPost.modelVersionId=null;f.state.createdPost.images[0].index=1;assert.equal((await recover()).status,409);f.state.createdPost.images[0].index=0;f.state.createdPost.images[0].url=uuids[1];assert.equal((await recover()).status,409);f.state.createdPost.images[0].url=uuids[0];
 assert.equal((await recover()).body.state,'partial');assert.equal(f.state.calls.filter(call=>call.route==='/api/trpc/post.createWithImages').length,1);assert.ok(f.state.calls.some(call=>call.route==='/api/trpc/post.getEdit'));assert.ok(!f.state.calls.some(call=>call.route==='/api/trpc/post.get'));
});

test('article recovery fails closed on same title and confirms exact rendered body, cover and attachment receipts',async t=>{
 const f=await fixture(t);let draft=await f.create('article');draft=await f.service().operations.setArticleCover({draftId:draft.id,revision:draft.revision,imageId:'image_one'});draft=await f.service().operations.addDraftAttachment({draftId:draft.id,revision:draft.revision,name:'notes.txt',base64:Buffer.from('fixture notes').toString('base64')});const receipt=await f.review(draft);
 f.state.intercept=async record=>{if(record.route==='/api/trpc/article.upsert'){f.state.createdArticle={...record.body.json,id:71,publishedAt:null,userId:7};throw new Error('lost article response');}};assert.equal((await f.send('/drafts/'+draft.id+'/submit',f.input(receipt))).status,503);f.state.intercept=null;
 const original=structuredClone(f.state.createdArticle),recover=()=>f.send('/drafts/'+draft.id+'/recover',{revision:draft.revision,remoteId:71});
 f.state.createdArticle={id:71,title:draft.title,status:'Draft',publishedAt:null,userId:7};assert.equal((await recover()).status,409);f.state.createdArticle=structuredClone(original);f.state.createdArticle.content+=' changed';assert.equal((await recover()).status,409);f.state.createdArticle=structuredClone(original);f.state.createdArticle.coverImage.url=uuids[1];assert.equal((await recover()).status,409);f.state.createdArticle=structuredClone(original);f.state.createdArticle.attachments[0].sizeKB++;assert.equal((await recover()).status,409);f.state.createdArticle=structuredClone(original);
 assert.equal((await recover()).body.state,'partial');assert.equal((await f.send('/drafts/'+draft.id+'/recover',{revision:draft.revision,remoteId:72})).status,409);
 const next=await f.review(draft);assert.equal((await f.send('/drafts/'+draft.id+'/submit',f.input(next))).body.state,'submitted');assert.equal(f.state.uploadIndex,1);assert.equal(f.state.calls.filter(call=>call.route==='/api/upload').length,1);assert.equal(f.state.calls.filter(call=>call.route==='/api/trpc/article.upsert').length,2);
});

test('HTTP disconnect after admission leaves owner work running, while service shutdown checkpoints a late confirmed identity',async t=>{
 const f=await fixture(t),draft=await f.create(),receipt=await f.review(draft),entered=deferred(),release=deferred();f.state.intercept=async record=>{if(record.route==='/api/trpc/post.createWithImages'){entered.resolve();await release.promise;}};
 const serialized=JSON.stringify(f.input(receipt)),req=http.request({host:'127.0.0.1',port:f.server.address().port,path:'/api/civitai/studio/drafts/'+draft.id+'/submit?view=summary',method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(serialized)}});req.on('error',()=>{});req.end(serialized);await entered.promise;req.destroy();await turn();assert.equal((await f.send('/drafts/'+draft.id+'/submission')).body.busy,true);release.resolve();
 for(let index=0;index<100;index++){if((await f.send('/drafts/'+draft.id+'/submission')).body.state==='submitted')break;await turn();}assert.equal((await f.send('/drafts/'+draft.id+'/submission')).body.state,'submitted');assert.equal(f.state.calls.filter(call=>call.route==='/api/trpc/post.createWithImages').length,1);
 const second=await f.create(),next=await f.review(second),lateEntered=deferred(),lateRelease=deferred(),request=f.client.request;f.state.intercept=null;
 // A provider adapter can finish decoding a confirmed result just as shutdown
 // starts. The owner must retain that result even if the next step is cancelled.
 f.client.request=async(route,options)=>{if(route==='/api/trpc/post.createWithImages'){lateEntered.resolve();await lateRelease.promise;return trpc({id:41,imageIds:[101],publishedAt:null});}return request(route,options);};
 const submitting=f.service().operations.submitDraft({draftId:second.id,view:'summary',...f.input(next)});await lateEntered.promise;const closing=f.service().close();lateRelease.resolve();await assert.rejects(submitting,{statusCode:499});await closing;await f.reopen();const recovered=await f.send('/drafts/'+second.id+'/submission');assert.equal(recovered.body.remote.id,41);assert.equal(recovered.body.state,'partial');assert.equal(recovered.body.nextAction,'review_and_resume');
});
