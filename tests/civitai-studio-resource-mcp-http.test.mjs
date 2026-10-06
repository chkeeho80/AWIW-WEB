import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createCivitaiService} from '../backend/civitai.mjs';
import {createCivitaiStudioService} from '../backend/civitai-studio.mjs';
import {normalizeVersion} from '../backend/civitai-client.mjs';
import {createStudioResourceMcpHttpHandler} from '../backend/civitai-studio-resource-mcp-http.mjs';

const turn=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
const version=(id=11)=>({id,modelId:id+1000,name:'Version '+id,baseModel:'SDXL',files:[],images:[{id:id*10,url:'https://image.civitai.com/fixture/'+id+'-pg.png',browsingLevel:1},{id:id*10+1,url:'https://image.civitai.com/fixture/'+id+'-xxx.png',browsingLevel:16}]});
const model=(id=11)=>({id:id+1000,name:'Model '+id,type:'LORA',creator:{username:'MyCreator'},modelVersions:[version(id)]});
async function fixture(t){
 const dataDir=await mkdtemp(path.join(tmpdir(),'awiw-studio-resource-http-')),state={calls:[],models:[model()],cursor:'provider-next',key:'',tokenCalls:0,tokenHook:null,providerHook:null};
 const options={dataDir,library:{listSources:()=>[],listModels:()=>({items:[],total:0}),getModel:()=>null},fetchImpl:async(url,request)=>{const parsed=new URL(url),record={url:parsed,...request};state.calls.push(record);if(state.providerHook){const result=await state.providerHook(record);if(result!==undefined)return result;}
  if(parsed.pathname==='/api/v1/models')return Response.json({items:state.models,metadata:{nextCursor:state.cursor}});
  const versionId=Number(parsed.pathname.match(/^\/api\/v1\/model-versions\/([1-9][0-9]*)$/)?.[1]),modelId=Number(parsed.pathname.match(/^\/api\/v1\/models\/([1-9][0-9]*)$/)?.[1]);
  if(versionId)return Response.json(state.models.flatMap(item=>item.modelVersions).find(item=>item.id===versionId));if(modelId)return Response.json(state.models.find(item=>item.id===modelId));throw new Error('Unexpected fixture provider request '+parsed.pathname);
 }};
 let civitai=await createCivitaiService(options);
 const studioOptions=()=>({dataDir,civitai,client:civitai.client,tokenProvider:async()=>{state.tokenCalls++;if(state.tokenHook)await state.tokenHook();return state.key;},galleryProvider:()=>({detail:async galleryId=>({id:galleryId,file:'fixture.png',mediaType:'image',width:64,height:64,size:2,metadata:{positive:'',negative:'',parameters:[],references:[{versionId:11,kind:'LoRA',name:'Fixture model'}]}})})});
 let studio=await createCivitaiStudioService(studioOptions());const db=new DatabaseSync(path.join(dataDir,'studio.sqlite3'));
 const server=http.createServer(async(req,res)=>{const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort();});try{let raw='';for await(const chunk of req)raw+=chunk;const url=new URL(req.url,'http://127.0.0.1'),result=await studio.handle({method:req.method,path:url.pathname,query:url.searchParams,body:raw?JSON.parse(raw):{},signal:controller.signal});if(res.destroyed)return;res.writeHead(result?.status||200,{'Content-Type':'application/json','Connection':'close'});res.end(JSON.stringify(result?.data));}catch(error){if(res.destroyed)return;res.writeHead(error.statusCode||500,{'Content-Type':'application/json','Connection':'close'});res.end(JSON.stringify({error:{message:error.message}}));}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const send=(suffix,{body,query='view=summary',method=body===undefined?'GET':'POST'}={})=>new Promise((resolve,reject)=>{const bytes=body===undefined?undefined:JSON.stringify(body),req=http.request({host:'127.0.0.1',port:server.address().port,path:'/api/civitai/studio'+suffix+(query?'?'+query:''),method,headers:{'Content-Type':'application/json',...(bytes===undefined?{}:{'Content-Length':Buffer.byteLength(bytes)})}},res=>{let raw='';res.setEncoding('utf8');res.on('data',chunk=>raw+=chunk);res.on('end',()=>resolve({status:res.statusCode,body:raw?JSON.parse(raw):null,bytes:Buffer.byteLength(raw)}));});req.on('error',reject);req.end(bytes);});
 const snapshot=()=>({settings:db.prepare('SELECT * FROM settings ORDER BY key').all().map(row=>({...row})),resources:db.prepare('SELECT * FROM studio_resources ORDER BY version_id').all().map(row=>({...row}))});
 const ratings=async levels=>(await civitai.handle({method:'POST',path:'/api/civitai/content-ratings',body:{levels},query:new URLSearchParams()})).data;
 const cache=(id=11)=>civitai.storeVersion(normalizeVersion(version(id),model(id)));
 t.after(async()=>{state.tokenHook=null;state.providerHook=null;server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await studio.close();await civitai.close();db.close();const relative=path.relative(path.resolve(tmpdir()),path.resolve(dataDir));assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(dataDir).startsWith('awiw-studio-resource-http-'));await rm(dataDir,{recursive:true,force:true});});
 return{dataDir,state,db,server,send,snapshot,ratings,cache,studio:()=>studio,civitai:()=>civitai,reopen:async()=>{await studio.close();await civitai.close();civitai=await createCivitaiService(options);studio=await createCivitaiStudioService(studioOptions());}};
}

test('summary local reads never seed history or mutate settings while raw UI still seeds once',async t=>{
 const f=await fixture(t);f.cache();await f.studio().operations.createDraft({kind:'images',imageIds:['image_one']});const before=f.snapshot();
 for(const suffix of ['/resource-profile','/resource-previews','/resources']){
  const result=await f.send(suffix);assert.equal(result.status,200);if(suffix==='/resources'){assert.equal(result.body.source,'recent');assert.deepEqual(result.body.items,[]);assert.equal(result.body.contentRatingsRevision,null);}
 }
 for(const source of ['recent','favorites'])assert.deepEqual((await f.send('/resources',{query:'view=summary&source='+source})).body.items,[]);
 assert.deepEqual(f.snapshot(),before);assert.equal(f.state.calls.length,0);assert.equal((await f.send('/resource-profile')).body.accountVerified,false);
 const raw=await f.send('/resources',{query:'source=recent'});assert.equal(raw.status,200);assert.deepEqual(raw.body.items.map(item=>item.id),[11]);assert.ok(Object.hasOwn(raw.body.items[0],'thumbnailUrl'));assert.ok(!Object.hasOwn(raw.body.items[0],'previewAvailable'));assert.equal(f.db.prepare("SELECT COUNT(*) n FROM settings WHERE key='studioResourceHistorySeeded'").get().n,1);
 const seeded=f.snapshot(),read=await f.send('/resources');assert.equal(read.body.items[0].id,11);assert.deepEqual(f.snapshot(),seeded);
 assert.deepEqual((await f.send('/resource-profile',{query:''})).body,{username:'',hasApiKey:false});assert.equal(Object.keys(f.studio().operations).length,26);
});

test('profile, recent and favorite mutations use only existing exact cached IDs and survive reopen',async t=>{
 const f=await fixture(t);f.cache();f.state.key='fixture-private-key';
 const saved=await f.send('/resource-profile',{body:{username:'  @MyCreator  '}});assert.equal(saved.status,200);assert.deepEqual(saved.body,{username:'MyCreator',hasApiKey:true,accountVerified:false});
 const recent=await f.send('/resources/11/selected',{body:{}});assert.equal(recent.status,200);assert.equal(recent.body.resource.id,11);assert.equal(recent.body.resource.favorite,false);
 const favorite=await f.send('/resources/11/favorite',{body:{favorite:true}});assert.equal(favorite.body.resource.favorite,true);assert.equal((await f.send('/resources/999/favorite',{body:{favorite:true}})).status,404);assert.equal(f.state.calls.length,0);
 await f.reopen();assert.equal((await f.send('/resource-profile')).body.username,'MyCreator');assert.deepEqual((await f.send('/resources',{query:'view=summary&source=favorites'})).body.items.map(item=>item.id),[11]);assert.deepEqual((await f.send('/resources')).body.items.map(item=>item.id),[11]);
 assert.equal((await f.send('/resources/11/favorite',{body:{favorite:false}})).body.resource.favorite,false);assert.deepEqual((await f.send('/resources',{query:'view=summary&source=favorites'})).body.items,[]);assert.equal((await f.send('/resources')).body.items.length,1);
 assert.deepEqual((await f.send('/resource-profile',{body:{username:'@ '}})).body,{username:'',hasApiKey:true,accountVerified:false});assert.ok(!JSON.stringify(f.snapshot()).includes('fixture-private-key'));assert.equal(f.state.calls.length,0);
});

test('provider all and Mine preserve every flattened version and cursor with current content-rating policy',async t=>{
 const f=await fixture(t);assert.equal((await f.send('/resources',{query:'view=summary&source=all'})).status,428);assert.equal(f.state.calls.length,0);const prefs=await f.ratings(['PG']);
 f.state.models=[{...model(),modelVersions:[version(11),{...version(12),modelId:1011}]}];const all=await f.send('/resources',{query:'view=summary&source=all&q=coast&cursor=exact-cursor'});assert.equal(all.status,200);assert.deepEqual(all.body.items.map(item=>item.id),[11,12]);assert.equal(all.body.nextCursor,'provider-next');assert.equal(all.body.contentRatingsRevision,prefs.revision);assert.equal(all.body.accountVerified,false);assert.ok(all.body.items.every(item=>item.previewAvailable));
 const request=f.state.calls.at(-1).url;assert.equal(request.searchParams.get('query'),'coast');assert.equal(request.searchParams.get('cursor'),'exact-cursor');assert.equal(request.searchParams.get('limit'),'20');assert.equal(request.searchParams.get('nsfw'),'false');
 const before=f.state.calls.length;assert.deepEqual((await f.send('/resources',{query:'view=summary&source=mine'})).body.items,[]);assert.equal(f.state.calls.length,before);await f.send('/resource-profile',{body:{username:'mycreator'}});
 f.state.models.push({...model(22),creator:{username:'SomeoneElse'}});assert.deepEqual((await f.send('/resources',{query:'view=summary&source=mine&q=version%3A22'})).body.items,[]);assert.deepEqual((await f.send('/resources',{query:'view=summary&source=mine&q=version%3A11'})).body.items.map(item=>item.id),[11]);
 await f.send('/resources',{query:'view=summary&source=mine&q=portrait'});assert.equal(f.state.calls.at(-1).url.searchParams.get('username'),'mycreator');assert.equal(f.state.calls.at(-1).url.searchParams.get('mine'),null);
 await f.ratings(['R']);const filtered=await f.send('/resources',{query:'view=summary&source=all'});assert.ok(filtered.body.items.every(item=>!item.previewAvailable));assert.notEqual(filtered.body.contentRatingsRevision,prefs.revision);
});

test('preview reads preserve exact requested IDs including missing cache and honor changed media/rating settings without network',async t=>{
 const f=await fixture(t);await f.ratings(['PG']);f.cache();const before=f.state.calls.length;
 assert.deepEqual((await f.send('/resource-previews',{query:'view=summary&ids=11,999'})).body,{items:[{id:11,previewAvailable:true},{id:999,previewAvailable:false}]});assert.deepEqual((await f.send('/resource-previews')).body,{items:[]});
 await f.ratings(['R']);assert.equal((await f.send('/resource-previews',{query:'view=summary&ids=11'})).body.items[0].previewAvailable,false);await f.ratings(['PG']);await f.civitai().handle({method:'POST',path:'/api/civitai/settings',query:new URLSearchParams(),body:{mediaEnabled:false}});assert.equal((await f.send('/resource-previews',{query:'view=summary&ids=11'})).body.items[0].previewAvailable,false);assert.equal(f.state.calls.length,before);assert.equal(f.civitai().getCachedVersion(11).images.length,2);
});

test('summary strict fields, text and canonical IDs reject before local mutations or provider work',async t=>{
 const f=await fixture(t),before=f.snapshot();const invalidQueries=['view=summary&view=summary','view=raw','view=summary&source=unknown','view=summary&source=recent&cursor=provider','view=summary&source=recent&cursor=local%3A01','view=summary&source=all&cursor=local%3A1','view=summary&source=all&q=%C2%85','view=summary&source=all&q=%E2%80%8B','view=summary&source=all&q='+('a'.repeat(513)),'view=summary&limit=24'];
 for(const query of invalidQueries)assert.equal((await f.send('/resources',{query})).status,400,query.slice(0,80));
 for(const ids of ['0','01','1,1','1,','true','9007199254740992','1%0A',Array.from({length:51},(_,index)=>index+1).join(',')])assert.equal((await f.send('/resource-previews',{query:'view=summary&ids='+ids})).status,400);
 for(const body of [{},{username:'Creator',token:'private'},{username:true},{username:'bad\u0000'},{username:'bad\u0085'},{username:'bad\u200b'},{username:'bad\ud800'},{username:'@ fixture'},{username:'https://civitai.com/user/Creator'}])assert.equal((await f.send('/resource-profile',{body})).status,400);
 for(const id of ['0','01','true','9007199254740992'])assert.equal((await f.send('/resources/'+id+'/selected',{body:{}})).status,400);
 assert.equal((await f.send('/resources/11/selected',{body:{versionId:11}})).status,400);assert.equal((await f.send('/resources/11/favorite',{body:{favorite:'true'}})).status,400);assert.equal((await f.send('/resources/11/favorite',{body:{favorite:true,snapshot:{}}})).status,400);assert.equal((await f.send('/resource-profile',{body:{username:'ignored'},method:'GET'})).status,400);assert.equal((await f.send('/resources/11/favorite')).status,405);
 assert.deepEqual(f.snapshot(),before);assert.equal(f.state.calls.length,0);assert.equal(f.state.tokenCalls,0);
});

test('maximum200-version source page fits512000 bytes and oversized pages fail without silently advancing cursor',async t=>{
 const f=await fixture(t);await f.ratings(['PG']);const hostile='🙂"'.repeat(200),types='型'.repeat(100),bases='基'.repeat(180);
 f.state.models=Array.from({length:20},(_,index)=>({id:index+1000,name:hostile,type:types,creator:{username:'MyCreator'},modelVersions:Array.from({length:10},(_,offset)=>({...version(index*10+offset+1),modelId:index+1000,name:hostile,baseModel:bases}))}));
 const full=await f.send('/resources',{query:'view=summary&source=all'});assert.equal(full.status,200);assert.equal(full.body.items.length,200);assert.equal(new Set(full.body.items.map(item=>item.id)).size,200);assert.ok(full.bytes<=512000,full.bytes);assert.equal(full.body.nextCursor,'provider-next');assert.ok(full.body.items.every(item=>item.textTruncated));
 f.state.models[0].modelVersions.push({...version(201),modelId:1000});const rejected=await f.send('/resources',{query:'view=summary&source=all'});assert.equal(rejected.status,502);assert.ok(!Object.hasOwn(rejected.body,'nextCursor'));
 const canonical=normalizeVersion(version(501),model(501));canonical.modelName='Bad\u0000label\u200b\ud800';canonical.name='"'.repeat(512);canonical.type='Type\u0085label';f.civitai().storeVersion(canonical);const selected=await f.send('/resources/501/selected',{body:{}});assert.equal(selected.status,200);assert.equal(selected.body.resource.modelName,'Bad label �');assert.equal(selected.body.resource.type,'Type label');assert.equal(selected.body.resource.textTruncated,true);assert.ok(selected.body.resource.name.length<512);
 for(const key of ['thumbnailUrl','images','files','digest','downloadUrl','meta','content','error'])assert.ok(!Object.hasOwn(full.body.items[0],key));
});

test('local recent pages keep all100 IDs and snapshots remain usable after independent catalog cache removal',async t=>{
 const f=await fixture(t);await f.ratings(['PG']);for(let id=1;id<=101;id++){f.cache(id);assert.equal((await f.send('/resources/'+id+'/selected',{body:{}})).status,200);if(id===1)await f.send('/resources/1/favorite',{body:{favorite:true}});}
 const before=f.snapshot(),ids=[];let cursor='';do{const page=await f.send('/resources',{query:'view=summary&source=recent&cursor='+encodeURIComponent(cursor)});assert.equal(page.status,200);assert.ok(page.body.items.length<=24);ids.push(...page.body.items.map(item=>item.id));cursor=page.body.nextCursor||'';}while(cursor);
 assert.equal(ids.length,100);assert.equal(new Set(ids).size,100);assert.ok(!ids.includes(1));assert.deepEqual(f.snapshot(),before);assert.deepEqual((await f.send('/resources',{query:'view=summary&source=favorites'})).body.items.map(item=>item.id),[1]);
 const catalog=new DatabaseSync(path.join(f.dataDir,'civitai.sqlite3'));catalog.exec('DELETE FROM versions');catalog.close();await f.reopen();const saved=await f.send('/resources',{query:'view=summary&source=favorites'});assert.equal(saved.body.items[0].id,1);assert.equal(saved.body.items[0].previewAvailable,false);assert.equal((await f.send('/resources/1/selected',{body:{}})).body.resource.id,1);assert.equal(f.state.calls.length,0);
});

test('summary preserves opaque cursors and rejects malformed or duplicate full pages before legacy deduplication',async t=>{
 const f=await fixture(t);await f.ratings(['PG']);f.state.cursor=' opaque provider +/= cursor ';
 const result=await f.send('/resources',{query:'view=summary&source=all&cursor='+encodeURIComponent(f.state.cursor)});assert.equal(result.status,200);assert.equal(result.body.nextCursor,f.state.cursor);assert.equal(f.state.calls.at(-1).url.searchParams.get('cursor'),f.state.cursor);
 await f.send('/resources',{query:'source=all&cursor='+encodeURIComponent(f.state.cursor)});assert.equal(f.state.calls.at(-1).url.searchParams.get('cursor'),f.state.cursor.trim(),'Raw UI cursor normalization is unchanged.');
 const cached=f.civitai().getCachedVersion(11),handle=f.civitai().handle;
 const duplicate=Array.from({length:199},(_,index)=>({...cached,id:index+1}));duplicate.push({...cached,id:1});
 for(const data of [{}, {items:null}, {versions:{}}, {items:[{}]}, {versions:[cached],nextCursor:false}, {versions:duplicate}, {versions:[...Array.from({length:200},(_,index)=>({...cached,id:index+1})),{...cached,id:1}]}]){
  f.civitai().handle=async()=>({data});const page=await f.send('/resources',{query:'view=summary&source=all'});assert.equal(page.status,502);assert.ok(!Object.hasOwn(page.body,'nextCursor'));
 }
 f.civitai().handle=handle;
});

test('summary-written sanitation flags survive cache removal and raw edits, and profile receipts pin the requested filter',async t=>{
 const f=await fixture(t),cached=normalizeVersion(version(11),model());cached.modelName='Before\u0000After';f.civitai().storeVersion(cached);
 assert.equal((await f.send('/resources/11/selected',{body:{}})).body.resource.textTruncated,true);
 const catalog=new DatabaseSync(path.join(f.dataDir,'civitai.sqlite3'));catalog.exec('DELETE FROM versions');catalog.close();await f.reopen();assert.equal((await f.send('/resources')).body.items[0].textTruncated,true);
 await f.send('/resources/11/favorite',{query:'',body:{favorite:true}});assert.equal((await f.send('/resources')).body.items[0].textTruncated,true);
 let calls=0;const adapter=createStudioResourceMcpHttpHandler({saveResourceProfile:async()=>{calls++;return{username:'Other valid creator',hasApiKey:false};}});
 const request={method:'POST',path:'/api/civitai/studio/resource-profile',query:new URLSearchParams({view:'summary'}),body:{username:' @Requested '}};await assert.rejects(adapter(request),{statusCode:502});assert.equal(calls,1);
 await assert.rejects(adapter({...request,body:{username:'@ fixture'}}),{statusCode:400});assert.equal(calls,1);
 await assert.rejects(createStudioResourceMcpHttpHandler({setResourceFavorite:async()=>{throw new Error('Owner must not be reached');}})({method:'POST',path:'/api/civitai/studio/resources/12\n/favorite',query:new URLSearchParams({view:'summary'}),body:{favorite:true}}),{statusCode:400});
});

test('sanitized provider statuses and failed local transactions preserve recoverable source state',async t=>{
 const f=await fixture(t);await f.ratings(['PG']);f.cache();const before=f.snapshot();
 f.db.exec("CREATE TRIGGER reject_favorite BEFORE INSERT ON studio_resources BEGIN SELECT RAISE(ABORT,'C:\\private\\model?key=secret'); END");const rejected=await f.send('/resources/11/favorite',{body:{favorite:true}});assert.equal(rejected.status,502);assert.ok(!JSON.stringify(rejected.body).includes('private'));assert.deepEqual(f.snapshot(),before);f.db.exec('DROP TRIGGER reject_favorite');
 for(const status of [401,403,429,503,504]){f.state.providerHook=async()=>Response.json({error:'C:\\private\\model?key=secret'},{status});const result=await f.send('/resources',{query:'view=summary&source=all'});assert.equal(result.status,status);assert.ok(!JSON.stringify(result.body).includes('private'));}
 f.state.providerHook=null;assert.equal((await f.send('/resources/11/favorite',{body:{favorite:true}})).status,200);
});

test('caller cancellation settles promptly but Studio close drains underlying token work before closing its database',async t=>{
 const f=await fixture(t),started=deferred(),release=deferred();f.state.tokenHook=async()=>{started.resolve();await release.promise;};
 const controller=new AbortController(),pending=f.studio().operations.saveResourceProfile({username:'Never published'},{signal:controller.signal});await started.promise;controller.abort();await assert.rejects(pending,{statusCode:499});const closing=f.studio().close();let closed=false;closing.then(()=>{closed=true;});await turn();assert.equal(closed,false);assert.deepEqual(f.snapshot().settings,[]);release.resolve();await closing;f.state.tokenHook=null;await f.reopen();assert.deepEqual((await f.send('/resource-profile')).body,{username:'',hasApiKey:false,accountVerified:false});
});

test('HTTP disconnect and shutdown drain an ignored-abort provider page without publishing local history',async t=>{
 const f=await fixture(t);await f.ratings(['PG']);const entered=deferred(),release=deferred();f.state.providerHook=async()=>{entered.resolve();await release.promise;};const before=f.snapshot();
 const req=http.request({host:'127.0.0.1',port:f.server.address().port,path:'/api/civitai/studio/resources?view=summary&source=all'});req.on('error',()=>{});req.end();await entered.promise;req.destroy();await turn();const closing=f.studio().close();let closed=false;closing.then(()=>{closed=true;});await turn();assert.equal(closed,false);release.resolve();await closing;assert.deepEqual(f.snapshot(),before);f.state.providerHook=null;await f.reopen();assert.deepEqual((await f.send('/resources')).body.items,[]);
});
