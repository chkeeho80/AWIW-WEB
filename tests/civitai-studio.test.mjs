import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,open,rm,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCivitaiStudioService,validateStudioUploadUrl } from '../backend/civitai-studio.mjs';
import { renderStudioMarkdown } from '../src/studio-markdown.js';

const UUIDS=['11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333333'];
const r2='https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com';
const trpc=value=>({result:{data:{json:value}}});
async function setup(t,options={}){
 const dir=await mkdtemp(join(tmpdir(),'awiw-studio-'));const files={image_one:join(dir,'one.png'),image_two:join(dir,'two.png')};await writeFile(files.image_one,Buffer.from('fake image pixels 1'));await writeFile(files.image_two,Buffer.from('fake image pixels 2'));
 for(let index=0;index<(options.extraImages||0);index++){const gid='image_extra_'+index;files[gid]=join(dir,gid+'.png');await writeFile(files[gid],Buffer.from('test image '+index));}
 const calls=[],puts=[];let uploadIndex=0,postCount=0;let imageCount=0;
 const client={request:async(route,request={})=>{calls.push({route,...request});if(options.intercept){const result=await options.intercept(route,request);if(result!==undefined)return result;}
  if(route==='/api/v1/image-upload')return{id:UUIDS[uploadIndex++],uploadURL:r2+'/civitai-prod/images/'+uploadIndex+'?X-Amz-Signature='+('a'.repeat(64))};
  if(route==='/api/trpc/post.createWithImages'){postCount++;imageCount=request.body.json.images.length;return trpc({id:41,imageIds:Array.from({length:imageCount},(_,i)=>100+i),publishedAt:null});}
  if(route.startsWith('/api/trpc/post.getEdit?')){const body=calls.findLast(call=>call.route==='/api/trpc/post.createWithImages').body.json;return trpc({id:41,publishedAt:null,images:body.images.map((image,index)=>({id:100+index,index,type:'image',url:image.url,resourceHelper:[]}))});}
  if(route==='/api/trpc/post.updateImage')return trpc(null);
  if(route==='/api/trpc/post.addResourceToImage')return trpc([{id:1}]);
  if(route==='/api/trpc/article.upsert')return trpc({id:request.body.json.id||71,status:'Draft'});
  if(route.startsWith('/api/trpc/tag.getAll'))return trpc({items:[{id:9,name:'Tutorial'}]});
  if(route==='/api/upload'){const name=decodeURIComponent(request.body.filename);return{bucket:'civitai-prod',key:'default/123/'+name,uploadId:'upload_123',backend:'default',chunkSize:5*1024*1024,urls:[{partNumber:1,url:r2+'/civitai-prod/default/123/'+encodeURIComponent(name)+'?uploadId=upload_123&partNumber=1&X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature='+('a'.repeat(64))}]};}
  if(route==='/api/upload/complete')return r2+'/civitai-prod/'+request.body.key;
  throw new Error('Unexpected provider request '+route);
 }};
 const gallery={detail:async gid=>{assert.ok(files[gid]);return{id:gid,file:gid+'.png',width:640,height:480,size:19,modified:'2026-01-01',metadata:{positive:gid+' prompt',negative:'blur',parameters:[{label:'Seed',value:'123'}],references:[{kind:'lora',name:'style',versionId:'88',air:'urn:air:sdxl:lora:civitai:77@88'}]},originalMetadata:{raw:{metadata:JSON.stringify({apiKey:'secret-key',prompt:'original',sampler:'Euler'})}},...(options.galleryDetail||{})};},handle:async req=>{const gid=req.path.split('/')[4];assert.ok(files[gid]);return{file:{handle:await open(files[gid]),mime:'image/png'}};}};
 const fetchImpl=async(url,request)=>{puts.push({url,...request});if(options.putError)throw new Error('storage offline');return new Response(null,{status:200,headers:{etag:'"part123"'}});};
 const service=await createCivitaiStudioService({dataDir:join(dir,'data'),client,tokenProvider:()=>options.noToken?'':'test-secret-token',galleryProvider:()=>gallery,fetchImpl});
 t.after(async()=>{await service.close();await rm(dir,{recursive:true,force:true});});
 const call=async(method,path,body)=>{const result=await service.handle({method,path:'/api/civitai/studio'+path,body});return result?.data;};
 return{service,call,calls,puts,files,dir,postCount:()=>postCount};
}
async function imageDraft(x){return x.call('POST','/drafts',{kind:'images',title:'Local sample',imageIds:['image_one','image_two']});}
async function submit(x,draft){const review=await x.call('POST','/drafts/'+draft.id+'/review',{});return x.call('POST','/drafts/'+draft.id+'/submit',{nonce:review.nonce,revision:review.revision});}

test('article categories use a cached read and refresh from the public Article category query',async t=>{
 const x=await setup(t,{noToken:true});assert.deepEqual(await x.call('GET','/categories'),{items:[]});assert.equal(x.calls.length,0);
 const categories=await x.call('POST','/categories',{});assert.deepEqual(categories,{items:[{id:9,name:'tutorial'}]});
 const request=x.calls[0],url=new URL(request.route,'https://civitai.com');assert.equal(request.method||'GET','GET');assert.equal(url.pathname,'/api/trpc/tag.getAll');
 assert.deepEqual(JSON.parse(url.searchParams.get('input')),{json:{categories:true,entityType:['Article'],unlisted:false,limit:100}});
 assert.deepEqual(await x.call('GET','/categories'),categories);assert.equal(x.calls.length,1);assert.equal(x.puts.length,0);
});

test('empty, malformed and failed category refreshes preserve the previous usable cache',async t=>{
 let response;const x=await setup(t,{intercept:async route=>{if(route.startsWith('/api/trpc/tag.getAll')&&response!==undefined){if(response instanceof Error)throw response;return trpc(response);}}});
 const categories=await x.call('POST','/categories',{});
 for(response of [null,{},[],{items:[]},{items:null},{items:'invalid'},{items:[null]},{items:[{id:0,name:'tutorial'}]},{items:[{id:9,name:' '}]},{items:[{id:9,name:'bad\0name'}]}]){
  await assert.rejects(x.call('POST','/categories',{}),e=>e.statusCode===502&&e.message.includes('article categor'));
  assert.deepEqual(await x.call('GET','/categories'),categories);
 }
 response=new Error('category service unavailable');await assert.rejects(x.call('POST','/categories',{}),/category service unavailable/);assert.deepEqual(await x.call('GET','/categories'),categories);
 response={items:[{id:12,name:' Workflow '}]};assert.deepEqual(await x.call('POST','/categories',{}),{items:[{id:12,name:'workflow'}]});assert.deepEqual(await x.call('GET','/categories'),{items:[{id:12,name:'workflow'}]});
});

test('a saved article category survives unrelated edits after refresh removes it, but new unknown categories are rejected',async t=>{
 let refreshed=false;const x=await setup(t,{intercept:async route=>{if(refreshed&&route.startsWith('/api/trpc/tag.getAll'))return trpc({items:[{id:12,name:'Workflow'}]});}});
 await x.call('POST','/categories',{});let draft=await x.call('POST','/drafts',{kind:'article',title:'Existing guide'});
 await assert.rejects(x.call('POST','/drafts/'+draft.id,{revision:draft.revision,category:{}}),e=>e.statusCode===400);
 draft=await x.call('POST','/drafts/'+draft.id,{revision:draft.revision,category:{id:9,name:'tutorial'}});
 refreshed=true;await x.call('POST','/categories',{});
 draft=await x.call('POST','/drafts/'+draft.id,{revision:draft.revision,content:'New body text',category:draft.category});assert.equal(draft.content,'New body text');assert.deepEqual(draft.category,{id:9,name:'tutorial'});
 for(const category of [{id:99,name:'unknown'},{id:9,name:'renamed tutorial'}])await assert.rejects(x.call('POST','/drafts/'+draft.id,{revision:draft.revision,content:'Unsaved text',category}),e=>e.statusCode===400);
 const stored=await x.call('GET','/drafts/'+draft.id);assert.equal(stored.content,'New body text');assert.equal(stored.revision,draft.revision);assert.deepEqual(stored.category,draft.category);
 draft=await x.call('POST','/drafts/'+draft.id,{revision:draft.revision,category:{id:12,name:'workflow'}});assert.deepEqual(draft.category,{id:12,name:'workflow'});
});

test('local image authoring preserves order and originals and makes no provider calls before exact review',async t=>{
 const x=await setup(t),d=await imageDraft(x);assert.equal(x.calls.length,0);assert.equal(d.images[0].positive,'image_one prompt');assert.equal(d.images[0].meta.apiKey,undefined);
 const saved=await x.call('POST','/drafts/'+d.id,{revision:d.revision,title:'Edited',images:[{...d.images[1],positive:'new prompt',hideMeta:true,resources:[]},d.images[0]],tags:['test']});assert.equal(saved.images[0].galleryId,'image_two');assert.equal(saved.images[0].positive,'new prompt');assert.equal(x.calls.length,0);
 const review=await x.call('POST','/drafts/'+d.id+'/review',{});assert.equal(review.publish,false);assert.equal(review.images[0].galleryId,'image_two');assert.equal(x.calls.length,0);assert.equal((await readFile(x.files.image_one)).toString(),'fake image pixels 1');
});
test('review nonce is revision-scoped and changed selected bytes invalidate submission',async t=>{
 const x=await setup(t),d=await imageDraft(x),review=await x.call('POST','/drafts/'+d.id+'/review',{});
 const saved=await x.call('POST','/drafts/'+d.id,{revision:d.revision,title:'changed'});await assert.rejects(x.call('POST','/drafts/'+d.id+'/submit',{nonce:review.nonce,revision:d.revision}),e=>e.statusCode===409);assert.equal(x.calls.length,0);
 const newer=await x.call('POST','/drafts/'+d.id+'/review',{});await writeFile(x.files.image_one,'modified original');await assert.rejects(x.call('POST','/drafts/'+d.id+'/submit',{nonce:newer.nonce,revision:saved.revision}),e=>e.statusCode===409);assert.equal(x.calls.length,0);
});
test('ordered provider post payload is explicitly unpublished and credentials never reach signed storage',async t=>{
 const x=await setup(t);let d=await imageDraft(x);d=await x.call('POST','/drafts/'+d.id,{revision:d.revision,images:[{...d.images[1],hideMeta:true,resources:[]},d.images[0]],detail:'Description',tags:['sample'],modelVersionId:99});const result=await submit(x,d);
 assert.equal(result.state,'submitted');assert.equal(result.remote.id,41);assert.equal(x.postCount(),1);assert.equal(x.puts.length,2);for(const put of x.puts){assert.equal(put.method,'PUT');assert.equal(put.headers.Authorization,undefined);assert.equal(put.headers.authorization,undefined);assert.equal(put.redirect,'error');}
 const post=x.calls.find(c=>c.route==='/api/trpc/post.createWithImages').body.json;assert.equal(post.publish,false);assert.equal(post.modelVersionId,99);assert.deepEqual(post.images.map(i=>[i.index,i.url]),[[0,UUIDS[0]],[1,UUIDS[1]]]);assert.equal(post.images[0].meta.prompt,'image_two prompt');assert.equal(post.images[0].meta.apiKey,undefined);assert.deepEqual(post.images[1].meta.civitaiResources,[{modelVersionId:88,type:'lora'}]);assert.ok(x.calls.some(c=>c.route==='/api/trpc/post.updateImage'&&c.body.json.id===100&&c.body.json.hideMeta===true));
 await assert.rejects(submit(x,result),e=>e.statusCode===409);assert.equal(x.postCount(),1);
});
test('confirmed post identity survives a metadata failure and explicit resume never creates it twice',async t=>{
 let failed=false;const x=await setup(t,{intercept:async(route)=>{if(route==='/api/trpc/post.updateImage'&&!failed){failed=true;throw new Error('visibility offline');}}});let d=await imageDraft(x);d=await x.call('POST','/drafts/'+d.id,{revision:d.revision,images:[{...d.images[0],hideMeta:true},d.images[1]]});await assert.rejects(submit(x,d),/visibility offline/);const partial=await x.call('GET','/drafts/'+d.id);assert.equal(partial.state,'partial');assert.equal(partial.remote.id,41);const done=await submit(x,partial);assert.equal(done.state,'submitted');assert.equal(x.postCount(),1);assert.equal(x.puts.length,2);
});
test('uncertain create is checkpointed and cannot automatically create another remote post',async t=>{
 let attempts=0;const x=await setup(t,{intercept:async route=>{if(route==='/api/trpc/post.createWithImages'){attempts++;throw new Error('connection lost after sending');}}});const d=await imageDraft(x);await assert.rejects(submit(x,d));const uncertain=await x.call('GET','/drafts/'+d.id);assert.equal(uncertain.state,'uncertain');assert.equal(attempts,1);await assert.rejects(submit(x,uncertain),e=>e.statusCode===409);await assert.rejects(x.call('POST','/drafts/'+d.id,{revision:d.revision,title:'another'}),e=>e.statusCode===409);assert.equal(attempts,1);
});
test('article category, cover and body image payloads use Draft status and escaped HTML; update retains ID',async t=>{
 const x=await setup(t);await x.call('POST','/categories',{});let d=await x.call('POST','/drafts',{kind:'article',title:'Article',imageIds:['image_one','image_two']});d=await x.call('POST','/drafts/'+d.id,{revision:d.revision,content:'# Guide\n\n<script>alert(1)</script>\n\n![Body](gallery:image_two)',coverId:'image_one',rating:'PG13',category:{id:9,name:'tutorial'},tags:['workflow']});const result=await submit(x,d),payload=x.calls.find(c=>c.route==='/api/trpc/article.upsert').body.json;
 assert.equal(payload.status,'Draft');assert.equal(payload.userNsfwLevel,2);assert.deepEqual(payload.tags,[{name:'workflow'},{id:9,name:'tutorial'}]);assert.equal(payload.coverImage.url,UUIDS[0]);assert.ok(payload.content.includes('&lt;script&gt;'));assert.ok(!payload.content.includes('<script>'));assert.ok(payload.content.includes(UUIDS[1]));assert.equal(payload.id,undefined);
 const updated=await x.call('POST','/drafts/'+d.id,{revision:result.revision,title:'Article edited'});await submit(x,updated);assert.equal(x.calls.filter(c=>c.route==='/api/trpc/article.upsert').at(-1).body.json.id,71);assert.equal(x.puts.length,2);
});
test('selected local article attachment uses bounded multipart session then durable attachment object',async t=>{
 const x=await setup(t);let d=await x.call('POST','/drafts',{kind:'article',title:'Attached guide',content:'# Test'});d=await x.call('POST','/drafts/'+d.id+'/attachments',{revision:d.revision,name:'workflow.json',base64:Buffer.from('{"nodes":[]}').toString('base64')});assert.equal(d.attachments.length,1);assert.equal(x.calls.length,0);const result=await submit(x,d);assert.equal(result.state,'submitted');const up=x.calls.find(c=>c.route==='/api/upload');assert.equal(up.body.size,12);assert.equal(up.body.type,'default');const payload=x.calls.find(c=>c.route==='/api/trpc/article.upsert').body.json;assert.equal(payload.attachments[0].name,'workflow.json');assert.equal(payload.attachments[0].url,r2+'/civitai-prod/default/123/workflow.json');assert.ok(x.puts.every(p=>!p.headers.Authorization));
});
test('attachment completion resumes the same uploaded session after uncertain response',async t=>{
 let completions=0;const x=await setup(t,{intercept:async route=>{if(route==='/api/upload/complete'&&++completions===1)throw new Error('completion timed out');}});let d=await x.call('POST','/drafts',{kind:'article',title:'Guide',content:'Content'});d=await x.call('POST','/drafts/'+d.id+'/attachments',{revision:d.revision,name:'notes.txt',base64:Buffer.from('notes').toString('base64')});await assert.rejects(submit(x,d));d=await x.call('GET','/drafts/'+d.id);assert.equal(d.state,'partial');await submit(x,d);assert.equal(x.calls.filter(c=>c.route==='/api/upload').length,1);assert.equal(x.puts.length,1);assert.equal(completions,2);
});
test('malformed attachment paths, spoofed storage hosts and unsigned remote submission are rejected',async t=>{
 const x=await setup(t,{noToken:true}),d=await x.call('POST','/drafts',{kind:'article',title:'Test',content:'Text'});await assert.rejects(x.call('POST','/drafts/'+d.id+'/attachments',{revision:d.revision,name:'../secret.json',base64:'e30='}),e=>e.statusCode===400);await assert.rejects(submit(x,d),e=>e.statusCode===401);assert.equal(x.calls.length,0);
 for(const url of ['http://image.civitai.com/upload','https://127.0.0.1/upload','https://upload.civitai.com.evil.example/a','https://user:pass@upload.civitai.com/a','https://example.com/a','https://upload.civitai.com:444/a'])assert.throws(()=>validateStudioUploadUrl(url));assert.equal(validateStudioUploadUrl(r2+'/a?sig=1').hostname,new URL(r2).hostname);
});
test('safe Markdown renders supported structure and cannot inject HTML or arbitrary image endpoints',()=>{
 const html=renderStudioMarkdown('# Hello\n\n**bold** and `code`\n\n<img src=x onerror=alert(1)>\n\n[bad](javascript:alert(1))\n\n![bad](https://evil.example/a)\n\n![OK](gallery:image_one)',{imageUrl:id=>id==='image_one'?'/api/gallery/images/image_one/file':null});assert.ok(html.includes('<h1>Hello</h1>'));assert.ok(html.includes('<strong>bold</strong>'));assert.ok(!html.includes('<img src=x'));assert.ok(!html.includes('href="javascript:'));assert.equal((html.match(/<img /g)||[]).length,1);assert.ok(html.includes('/api/gallery/images/image_one/file'));
});

test('article review and upload select the rendered local images including escaped alt and titles, never code examples',async t=>{
 const x=await setup(t),content='## Example\n\n![A \\[bracket\\]](gallery:image_two "Title")\n\n![Repeated][photo]\n\n[photo]: gallery:image_two\n\n```md\n![Attached but unused](gallery:image_one)\n![Unavailable example](gallery:not_attached)\n```\n\n`![Inline example](gallery:not_attached)`\n\n\\![Literal](gallery:not_attached)\n\nLine one\\\nLine two';
 const d=await x.call('POST','/drafts',{kind:'article',title:'Editor images',imageIds:['image_one','image_two'],content});
 assert.equal(d.content,content);assert.equal((d.previewHtml.match(/<img /g)||[]).length,2);
 assert.ok(d.previewHtml.includes('alt="A [bracket]" title="Title"'));assert.ok(!d.previewHtml.includes('src="/api/gallery/images/image_one/file"'));
 const review=await x.call('POST','/drafts/'+d.id+'/review',{});assert.deepEqual(review.images.map(i=>i.galleryId),['image_two']);assert.equal(x.calls.length,0);
 await x.call('POST','/drafts/'+d.id+'/submit',{nonce:review.nonce,revision:d.revision});
 assert.equal(x.puts.length,1);const payload=x.calls.find(c=>c.route==='/api/trpc/article.upsert').body.json;
 assert.equal((payload.content.match(/<img /g)||[]).length,2);assert.equal((payload.content.match(new RegExp(UUIDS[0],'g'))||[]).length,2);
 assert.ok(payload.content.includes('<br />\nLine two'));assert.ok(payload.content.includes('![Unavailable example](gallery:not_attached)'));
});

test('article review rejects unattached images expressed with escaped alt text or reference syntax',async t=>{
 const x=await setup(t);
 for(const content of ['![a \\[b\\]](gallery:not_attached "Caption")','![photo][missing]\n\n[missing]: gallery:not_attached']){
  const d=await x.call('POST','/drafts',{kind:'article',title:'Missing image',content});
  await assert.rejects(x.call('POST','/drafts/'+d.id+'/review',{}),e=>e.statusCode===400&&e.message.includes('not attached'));
 }
 assert.equal(x.calls.length,0);assert.equal(x.puts.length,0);
});

test('dedicated article cover selection replaces only cover-only staging and never edits the body',async t=>{
 const x=await setup(t);let d=await x.call('POST','/drafts',{kind:'article',title:'Cover selection',content:'Body text'});
 for(let index=0;index<24;index++){
  const imageId=index%2?'image_two':'image_one';d=await x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision,imageId});
  assert.equal(d.coverId,imageId);assert.deepEqual(d.images.map(i=>i.galleryId),[imageId]);assert.equal(d.content,'Body text');
 }
 const unchanged=await x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision,imageId:d.coverId});assert.equal(unchanged.revision,d.revision);
 d=await x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision,imageId:''});assert.equal(d.coverId,'');assert.deepEqual(d.images,[]);assert.equal(d.content,'Body text');
 assert.equal(x.calls.length,0);assert.equal(x.puts.length,0);assert.equal((await readFile(x.files.image_one)).toString(),'fake image pixels 1');
});

test('cover replacement keeps resized body references and all unrelated legacy staged images',async t=>{
 const x=await setup(t,{extraImages:1});let d=await x.call('POST','/drafts',{kind:'article',title:'Preserve staging',imageIds:['image_extra_0'],content:'Intro'});
 d=await x.call('POST','/drafts/'+d.id,{revision:d.revision,images:d.images.map(image=>({...image,positive:'Prepared legacy metadata'}))});
 d=await x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision,imageId:'image_one'});
 const content='![Body](gallery:image_one#width=480)';d=await x.call('POST','/drafts/'+d.id,{revision:d.revision,content});
 d=await x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision,imageId:'image_two'});
 assert.deepEqual(d.images.map(i=>i.galleryId),['image_extra_0','image_one','image_two']);assert.equal(d.images[0].positive,'Prepared legacy metadata');assert.equal(d.content,content);
 d=await x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision,imageId:''});assert.deepEqual(d.images.map(i=>i.galleryId),['image_extra_0','image_one']);
 d=await x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision,imageId:'image_extra_0'});
 d=await x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision,imageId:'image_two'});
 assert.equal(d.images.find(i=>i.galleryId==='image_extra_0').positive,'Prepared legacy metadata');assert.equal(x.calls.length,0);
});

test('cover changes validate revision, article type and image identity without partial local changes',async t=>{
 const x=await setup(t),post=await imageDraft(x);await assert.rejects(x.call('POST','/drafts/'+post.id+'/cover',{revision:post.revision,imageId:'image_one'}),e=>e.statusCode===400);
 let d=await x.call('POST','/drafts',{kind:'article',title:'Cover checks'});d=await x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision,imageId:'image_one'});
 await assert.rejects(x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision-1,imageId:'image_two'}),e=>e.statusCode===409);
 await assert.rejects(x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision,imageId:null}),e=>e.statusCode===400);
 await assert.rejects(x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision,imageId:'not_in_gallery'}));
 const saved=await x.call('GET','/drafts/'+d.id);assert.equal(saved.revision,d.revision);assert.equal(saved.coverId,'image_one');assert.deepEqual(saved.images.map(i=>i.galleryId),['image_one']);assert.equal(x.calls.length,0);
});

test('article staging allows 100 distinct images while repeated selections never consume additional capacity',async t=>{
 const x=await setup(t,{extraImages:101}),ids=Array.from({length:100},(_,index)=>'image_extra_'+index);let d=await x.call('POST','/drafts',{kind:'article',title:'Many images',content:'Text',imageIds:ids});
 assert.equal(d.images.length,100);
 d=await x.call('POST','/drafts/'+d.id+'/images',{revision:d.revision,imageIds:[ids[0],ids[0],ids[99]]});assert.equal(d.images.length,100);
 d=await x.call('POST','/drafts/'+d.id,{revision:d.revision,images:d.images,title:'Still editable'});assert.equal(d.title,'Still editable');
 await assert.rejects(x.call('POST','/drafts/'+d.id+'/images',{revision:d.revision,imageIds:['image_extra_100']}),e=>e.statusCode===400&&e.message.includes('100'));
 await assert.rejects(x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision,imageId:'image_extra_100'}),e=>e.statusCode===400&&e.message.includes('100'));
 const saved=await x.call('GET','/drafts/'+d.id);assert.equal(saved.revision,d.revision);assert.equal(saved.images.length,100);
 const postIds=ids.slice(0,20);let post=await x.call('POST','/drafts',{kind:'images',imageIds:postIds});post=await x.call('POST','/drafts/'+post.id+'/images',{revision:post.revision,imageIds:[postIds[0],postIds[0]]});assert.equal(post.images.length,20);
 await assert.rejects(x.call('POST','/drafts/'+post.id+'/images',{revision:post.revision,imageIds:[ids[20]]}),e=>e.statusCode===400&&e.message.includes('20'));
 assert.equal(x.calls.length,0);
});

test('resized article body images preserve width attributes in preview and provider HTML while cover stays separate',async t=>{
 const x=await setup(t);let d=await x.call('POST','/drafts',{kind:'article',title:'Resized image',content:'![Small](gallery:image_one#width=240)\n\n![Large](gallery:image_one#width=480)',imageIds:['image_one']});
 d=await x.call('POST','/drafts/'+d.id+'/cover',{revision:d.revision,imageId:'image_two'});
 assert.ok(d.previewHtml.includes('width="240"'));assert.ok(d.previewHtml.includes('width="480"'));assert.ok(!d.previewHtml.includes('src="/api/gallery/images/image_two/file"'));
 await submit(x,d);const payload=x.calls.find(c=>c.route==='/api/trpc/article.upsert').body.json;
 assert.ok(payload.content.includes('width="240"'));assert.ok(payload.content.includes('width="480"'));assert.equal((payload.content.match(/<img /g)||[]).length,2);assert.equal(payload.coverImage.url,UUIDS[1]);assert.equal(x.puts.length,2);assert.ok(!payload.content.includes('gallery:'));
});

test('Studio snapshots known Gallery resource relationships without another provider search',async t=>{
 const x=await setup(t,{galleryDetail:{relations:[
  {reference:{kind:'lora'},remote:{versionId:88,name:'Resolved style',version:'v2',type:'LORA',confidence:'resource'}},
  {reference:{kind:'checkpoint'},candidates:[{name:'Local checkpoint',confidence:'exact',provider:{versionId:99}}]},
  {reference:{kind:'lora'},candidates:[{name:'Ambiguous',confidence:'candidate',provider:{versionId:100}}]},
  {reference:{kind:'lora'},candidates:[{name:'One',confidence:'resource',provider:{versionId:101}},{name:'Two',confidence:'resource',provider:{versionId:102}}]}
 ]}}),draft=await imageDraft(x);
 assert.deepEqual(draft.images[0].resources.map(r=>[r.versionId,r.name,r.versionName]),[[88,'Resolved style','v2'],[99,'Local checkpoint','']]);assert.equal(x.calls.length,0);
});

test('excluded resources stay editable locally but never enter review or provider payloads',async t=>{
 const x=await setup(t);let draft=await imageDraft(x);draft=await x.call('POST','/drafts/'+draft.id,{revision:draft.revision,images:draft.images.map(image=>({...image,resources:[{...image.resources[0],name:'My style',versionName:'v1',included:false}]}))});
 assert.equal(draft.images[0].resources[0].name,'My style');assert.equal(draft.images[0].resources[0].included,false);
 const review=await x.call('POST','/drafts/'+draft.id+'/review',{});assert.deepEqual(review.images[0].resources,[]);assert.equal(review.images[0].meta.civitaiResources,undefined);
 await x.call('POST','/drafts/'+draft.id+'/submit',{nonce:review.nonce,revision:review.revision});
 assert.ok(!x.calls.some(call=>call.route==='/api/trpc/post.addResourceToImage'));assert.ok(x.calls.find(call=>call.route==='/api/trpc/post.createWithImages').body.json.images.every(image=>!image.meta.civitaiResources));
});

test('duplicate resource IDs and invalid inclusion values are rejected without losing saved edits',async t=>{
 const x=await setup(t),draft=await imageDraft(x),image=draft.images[0];
 for(const resources of [[image.resources[0],image.resources[0]],[{...image.resources[0],included:'false'}]])await assert.rejects(x.call('POST','/drafts/'+draft.id,{revision:draft.revision,images:[{...image,resources}]}),e=>e.statusCode===400);
 const stored=await x.call('GET','/drafts/'+draft.id);assert.equal(stored.revision,draft.revision);assert.equal(stored.images.length,2);assert.equal(stored.images[0].resources.length,1);
});
