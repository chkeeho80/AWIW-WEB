import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createCivitaiStudioService } from '../backend/civitai-studio.mjs';
import { createCivitaiService } from '../backend/civitai.mjs';
import { normalizeVersion } from '../backend/civitai-client.mjs';

const rawVersion=(id=11)=>({id,modelId:id+1000,name:'Version '+id,baseModel:'SDXL',files:[],images:[{id:id*10,url:`https://image.civitai.com/studio/${id}-mature.jpg`,browsingLevel:16},{id:id*10+1,url:`https://image.civitai.com/studio/${id}-pg.jpg`,browsingLevel:1}]});
const rawModel=(id=11)=>({id:id+1000,name:'Model '+id,type:'LORA',creator:{username:'MyCreator'},modelVersions:[rawVersion(id)]});
async function fixture(t){
 const dataDir=await mkdtemp(join(tmpdir(),'awiw-studio-resources-')),calls=[],remote={models:[rawModel()]};
 const options={dataDir,library:{listSources:()=>[],listModels:()=>({items:[],total:0}),getModel:()=>null},fetchImpl:async url=>{const parsed=new URL(url);calls.push(parsed);if(parsed.pathname==='/api/v1/models')return Response.json({items:remote.models,metadata:{nextCursor:'provider-cursor'}});const versionId=Number(parsed.pathname.match(/^\/api\/v1\/model-versions\/(\d+)$/)?.[1]),modelId=Number(parsed.pathname.match(/^\/api\/v1\/models\/(\d+)$/)?.[1]);if(versionId)return Response.json(remote.models.flatMap(model=>model.modelVersions).find(version=>version.id===versionId));if(modelId)return Response.json(remote.models.find(model=>model.id===modelId));throw new Error('Unexpected provider request '+parsed.pathname);}};
 let civitai=await createCivitaiService(options),studio=await createCivitaiStudioService({dataDir,client:civitai.client,civitai,tokenProvider:()=>''});
 t.after(async()=>{await studio.close();await civitai.close();await rm(dataDir,{recursive:true,force:true});});
 const call=async(path,{method='GET',body,query}={})=>(await studio.handle({method,path:'/api/civitai/studio'+path,body,query:new URLSearchParams(query)})).data;
 return {dataDir,calls,remote,call,get civitai(){return civitai;},async select(levels){return (await civitai.handle({method:'POST',path:'/api/civitai/content-ratings',body:{levels},query:new URLSearchParams()})).data;},async reopen(){await studio.close();await civitai.close();civitai=await createCivitaiService(options);studio=await createCivitaiStudioService({dataDir,client:civitai.client,civitai,tokenProvider:()=>''});}};
}

test('resource picker browses without a search term and uses safe cached preview proxies',async t=>{
 const f=await fixture(t);await f.select(['PG']);const result=await f.call('/resources');
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].pathname,'/api/v1/models');assert.equal(f.calls[0].searchParams.get('query'),null);assert.equal(f.calls[0].searchParams.get('sort'),'Newest');
 assert.equal(result.items.length,1);assert.equal(result.items[0].modelName,'Model 11');assert.equal(result.items[0].name,'Version 11');assert.equal(result.items[0].favorite,false);assert.match(result.items[0].thumbnailUrl,/^\/api\/civitai\/media\/[a-f0-9]{64}$/);assert.equal(result.nextCursor,'provider-cursor');assert.equal(result.username,'');assert.equal(result.hasApiKey,false);
 await f.call('/resources',{query:{q:'cloud style',cursor:'next-query-page'}});assert.equal(f.calls.at(-1).searchParams.get('query'),'cloud style');assert.equal(f.calls.at(-1).searchParams.get('cursor'),'next-query-page');
});

test('Mine uses an explicitly stored public username and never invents account identity',async t=>{
 const f=await fixture(t);await f.select(['PG']);assert.deepEqual(await f.call('/resources',{query:{source:'mine'}}),{username:'',hasApiKey:false,items:[],nextCursor:null});assert.equal(f.calls.length,0);
 await f.call('/resource-profile',{method:'POST',body:{username:'@MyCreator'}});await f.call('/resources',{query:{source:'mine',q:'portrait'}});assert.equal(f.calls.at(-1).searchParams.get('username'),'MyCreator');assert.equal(f.calls.at(-1).searchParams.get('favorites'),null);assert.equal(f.calls.at(-1).searchParams.get('mine'),null);
 await f.reopen();assert.equal((await f.call('/resources',{query:{source:'mine'}})).username,'MyCreator');
 await assert.rejects(f.call('/resource-profile',{method:'POST',body:{username:'https://civitai.com/user/MyCreator'}}),error=>error.statusCode===400);
 await f.call('/resource-profile',{method:'POST',body:{username:''}});assert.equal((await f.call('/resources',{query:{source:'mine'}})).username,'');
});

test('recent selections and local favorites survive a restart without storing supplied snapshots or URLs',async t=>{
 const f=await fixture(t);await f.select(['PG']);await f.call('/resources');
 await f.call('/resources/11/selected',{method:'POST',body:{version:{id:99,modelName:'Injected',thumbnailUrl:'https://evil.example/image'},thumbnailUrl:'file:///private'}});
 await f.call('/resources/11/favorite',{method:'POST',body:{favorite:true}});await f.reopen();const before=f.calls.length;
 const favorites=await f.call('/resources',{query:{source:'favorites'}}),recent=await f.call('/resources',{query:{source:'recent'}});assert.deepEqual(favorites.items.map(v=>v.id),[11]);assert.equal(favorites.items[0].favorite,true);assert.deepEqual(recent.items.map(v=>v.id),[11]);assert.equal(f.calls.length,before);
 const db=new DatabaseSync(join(f.dataDir,'studio.sqlite3'),{readOnly:true});try{const stored=db.prepare('SELECT snapshot FROM studio_resources WHERE version_id=11').get().snapshot;assert.ok(!stored.includes('thumbnailUrl'));assert.ok(!stored.includes('http'));assert.ok(!stored.includes('Injected'));assert.ok(!stored.includes('private'));}finally{db.close();}
 await f.call('/resources/11/favorite',{method:'POST',body:{favorite:false}});assert.equal((await f.call('/resources',{query:{source:'favorites'}})).items.length,0);assert.equal((await f.call('/resources',{query:{source:'recent'}})).items.length,1);
 await assert.rejects(f.call('/resources/99/selected',{method:'POST',body:{version:rawVersion(99)}}),error=>error.statusCode===404);
});

test('an exact model identity search cannot escape the Mine creator filter',async t=>{
 const f=await fixture(t);await f.select(['PG']);f.remote.models.push({...rawModel(22),creator:{username:'SomeoneElse'}});await f.call('/resource-profile',{method:'POST',body:{username:'mycreator'}});
 assert.deepEqual((await f.call('/resources',{query:{source:'mine',q:'version:22'}})).items,[]);assert.deepEqual((await f.call('/resources',{query:{source:'mine',q:'version:11'}})).items.map(item=>item.id),[11]);
});

test('saved recent and favorite identities remain selectable when the separate catalog cache is gone',async t=>{
 const f=await fixture(t);await f.select(['PG']);await f.call('/resources');await f.call('/resources/11/selected',{method:'POST',body:{}});
 const db=new DatabaseSync(join(f.dataDir,'civitai.sqlite3'));try{db.exec('DELETE FROM versions');}finally{db.close();}
 await f.reopen();const before=f.calls.length;
 const selected=await f.call('/resources/11/selected',{method:'POST',body:{thumbnailUrl:'https://untrusted.example/image'}});assert.equal(selected.id,11);assert.equal(selected.modelName,'Model 11');assert.equal(selected.thumbnailUrl,null);
 const favorite=await f.call('/resources/11/favorite',{method:'POST',body:{favorite:true}});assert.equal(favorite.favorite,true);assert.equal(favorite.thumbnailUrl,null);
 assert.deepEqual((await f.call('/resources',{query:{source:'favorites'}})).items.map(item=>item.id),[11]);assert.equal(f.calls.length,before);
});

test('cached preview hydration respects changed ratings and media settings with no provider fanout',async t=>{
 const f=await fixture(t);await f.select(['PG']);await f.call('/resources');const before=f.calls.length;
 const safe=await f.call('/resource-previews',{query:{ids:'11,999,11'}});assert.equal(safe.items.length,2);assert.match(safe.items[0].thumbnailUrl,/^\/api\/civitai\/media\//);assert.equal(safe.items[1].thumbnailUrl,null);
 await f.select(['XXX']);const mature=await f.call('/resource-previews',{query:{ids:'11'}});assert.notEqual(mature.items[0].thumbnailUrl,safe.items[0].thumbnailUrl);
 await f.select(['R']);assert.equal((await f.call('/resource-previews',{query:{ids:'11'}})).items[0].thumbnailUrl,null);
 await f.select(['PG']);await f.civitai.handle({method:'POST',path:'/api/civitai/settings',body:{mediaEnabled:false},query:new URLSearchParams()});assert.equal((await f.call('/resource-previews',{query:{ids:'11'}})).items[0].thumbnailUrl,null);
 assert.equal(f.calls.length,before);assert.equal(f.civitai.getCachedVersion(11).images.length,2,'The canonical local asset catalog must not be filtered destructively.');
});

test('unconfigured browsing ratings gate discovery but missing previews stay local placeholders',async t=>{
 const f=await fixture(t);await assert.rejects(f.call('/resources'),error=>error.statusCode===428);assert.equal(f.calls.length,0);
 f.civitai.storeVersion(normalizeVersion(rawVersion(),rawModel()));assert.deepEqual((await f.call('/resource-previews',{query:{ids:'11'}})).items,[{id:11,thumbnailUrl:null}]);assert.equal(f.calls.length,0);
});

test('recent history is bounded and paginated without deleting older favorites',async t=>{
 const f=await fixture(t);await f.select(['PG']);
 for(let id=1;id<=105;id++){f.civitai.storeVersion(normalizeVersion(rawVersion(id),rawModel(id)));await f.call(`/resources/${id}/selected`,{method:'POST',body:{}});if(id===1)await f.call('/resources/1/favorite',{method:'POST',body:{favorite:true}});}
 const ids=[];let cursor='';do{const result=await f.call('/resources',{query:{source:'recent',cursor}});assert.ok(result.items.length<=24);ids.push(...result.items.map(item=>item.id));cursor=result.nextCursor;}while(cursor);
 assert.equal(ids.length,100);assert.equal(new Set(ids).size,100);assert.ok(!ids.includes(1));assert.deepEqual((await f.call('/resources',{query:{source:'favorites'}})).items.map(item=>item.id),[1]);assert.equal(f.calls.length,0);
});

test('resource endpoints reject malformed and excessive inputs before provider work',async t=>{
 const f=await fixture(t);
 for(const query of [{source:'unknown'},{q:'x'.repeat(513)},{cursor:'x'.repeat(2049)},{source:'recent',cursor:'provider-cursor'}])await assert.rejects(f.call('/resources',{query}),error=>error.statusCode===400);
 for(const ids of ['0','abc','1,2,','9007199254740992',Array.from({length:51},(_,i)=>i+1).join(',')])await assert.rejects(f.call('/resource-previews',{query:{ids}}),error=>error.statusCode===400);
 for(const username of [null,{},'x'.repeat(101),'a\nsecret'])await assert.rejects(f.call('/resource-profile',{method:'POST',body:{username}}),error=>error.statusCode===400);
 await assert.rejects(f.call('/resources/11/favorite',{method:'POST',body:{favorite:'yes'}}),error=>error.statusCode===400);assert.equal(f.calls.length,0);
});
