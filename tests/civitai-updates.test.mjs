import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createCivitaiUpdatesService } from '../backend/civitai-updates.mjs';
import { updateRichText, updateLink, updateMedia } from '../backend/civitai-updates-text.mjs';

const publishedAt='2026-09-01T10:00:00.000Z';
const article=(id,extra={})=>({id,title:'Official article '+id,publishedAt,updatedAt:publishedAt,tags:[{name:'announcement'}],user:{username:'JustMaier'},content:'<h2>Details</h2><p>Reusable archive '+id+'</p>',...extra});
const change=(id,extra={})=>({id,title:'Release '+id,effectiveAt:publishedAt,updatedAt:publishedAt,content:'<p>Shipped a real improvement.</p>',type:'feature',tags:['generation'],sticky:false,disabled:false,...extra});
const json=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
const page=(items,nextCursor)=>({result:{data:{json:{items,...(nextCursor===undefined?{}:{nextCursor})},meta:{values:{}}}}});
async function setup(t,handler,options={}) {
  const optionsFixture=options;const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-updates-test-')),calls=[];
  let service=await createCivitaiUpdatesService({...options,dataDir,fetchImpl:async(url,options)=>{calls.push({url,options});const parsed=new URL(url);return parsed.pathname==='/api/v1/articles'&&parsed.searchParams.get('username')==='CivitaiOfficial'?(optionsFixture.officialHandler||(()=>json({items:[]})))(parsed,options):handler(parsed,options);}});
  t.after(async()=>{await service.close();await fs.rm(dataDir,{recursive:true,force:true});});
  return {dataDir,calls,call:async(route='',method='GET',body={},query={})=>(await service.handle({method,path:'/api/civitai/updates'+route,body,query:new URLSearchParams(query)}))?.data,raw:args=>service.handle(args),async restart(){await service.close();service=await createCivitaiUpdatesService({dataDir,fetchImpl:async(url,options)=>{calls.push({url,options});const parsed=new URL(url);return parsed.pathname==='/api/v1/articles'&&parsed.searchParams.get('username')==='CivitaiOfficial'?(optionsFixture.officialHandler||(()=>json({items:[]})))(parsed,options):handler(parsed,options);}});}};
}
async function archived(ctx){for(let n=0;n<200;n++){const snapshot=await ctx.call();if(!snapshot.sources.some(s=>s.archivePending))return snapshot;await new Promise(resolve=>setTimeout(resolve,5));}throw new Error('Archive did not settle.');}

test('legacy sources retain anonymous provider routes, archived bodies and search across restart',async t=>{
  const ctx=await setup(t,(url,options)=>{
    assert.equal(options.headers.Authorization,undefined);assert.equal(options.redirect,'error');
    if(url.pathname==='/api/trpc/changelog.getInfinite'){assert.equal(options.headers.Referer,'https://civitai.com/changelog');assert.deepEqual(JSON.parse(url.searchParams.get('input')),{json:{limit:30,sortDir:'desc'}});return json(page([change(3)]));}
    if(url.pathname==='/api/v1/articles'){assert.equal(url.searchParams.get('username'),'JustMaier');assert.equal(url.searchParams.get('sort'),'Newest');return json({items:[article(1),article(2,{tags:[{name:'community'}]})],metadata:{}});}
    if(url.pathname==='/api/v1/articles/1')return json(article(1));
    if(url.pathname==='/api/v1/articles/2')return json(article(2,{tags:[{name:'community'}]}));
    assert.fail(url.href);
  });
  assert.equal((await ctx.call()).items.length,0);assert.equal(ctx.calls.length,0);
  await ctx.call('/refresh','POST');const snapshot=await archived(ctx);
  assert.deepEqual(snapshot.counts,{changelog:1,announcement:1,justmaier:1,civitaiofficial:0});assert.ok(snapshot.items.every(i=>!Object.hasOwn(i,'bodyHtml')));assert.equal(snapshot.sources.find(s=>s.id==='articles').archived,2);
  const detail=await ctx.call('/announcement/1');assert.match(detail.item.bodyHtml,/<h2>Details<\/h2>/);assert.equal(detail.cached,true);
  const calls=ctx.calls.length;await ctx.call('/refresh','POST');assert.equal(ctx.calls.length,calls,'recent refresh uses five-minute cache');
  await ctx.restart();const results=await ctx.call('','GET',{}, {q:'reusable archive 2',source:'justmaier'});assert.deepEqual(results.items.map(i=>i.id),[2]);assert.equal(ctx.calls.length,calls,'restart GET never needs the provider');
});

test('CivitaiOfficial articles include tagged notices and untagged articles, archive sanitized bodies and remain readable offline',async t=>{
  let offline=false,wrongAuthor=false;
  const official=id=>article(id,{user:{username:wrongAuthor?'CivitaiOfficialLookalike':'CivitaiOfficial'},tags:id===21?[{name:'announcement'}]:[],content:'<p>Official source '+id+'</p><script>bad()</script>'});
  const ctx=await setup(t,url=>{
    if(url.pathname.includes('changelog'))return json(page([change(3)]));
    if(url.pathname==='/api/v1/articles')return json({items:[article(1),article(2,{tags:[]})]});
    const id=Number(url.pathname.split('/').at(-1));return offline?new Response('offline',{status:503}):json(id>=21?official(id):article(id,{tags:id===2?[]:[{name:'announcement'}]}));
  },{officialHandler:url=>{assert.equal(url.searchParams.get('sort'),'Newest');return offline?new Response('offline',{status:503}):json({items:[official(21),official(22)]});}});
  await ctx.call('/refresh','POST');const all=await archived(ctx);
  assert.deepEqual(all.counts,{changelog:1,announcement:1,justmaier:1,civitaiofficial:2});
  assert.equal(all.sources.find(feed=>feed.id==='articles').archived,4);
  const officialList=await ctx.call('','GET',{}, {source:'civitaiofficial'});
  assert.deepEqual(officialList.items.map(item=>item.id),[22,21]);assert.ok(officialList.items.every(item=>item.author==='CivitaiOfficial'));
  assert.equal((await ctx.call('','GET',{}, {source:'civitaiofficial',tag:'announcement'})).items[0].id,21);
  const body=await ctx.call('/civitaiofficial/21');assert.match(body.item.bodyHtml,/Official source 21/);assert.doesNotMatch(body.item.bodyHtml,/<script|bad\(\)/);
  wrongAuthor=true;await ctx.call('/refresh','POST',{source:'civitaiofficial',force:true});
  assert.match((await ctx.call()).sources.find(feed=>feed.id==='articles').error,/author/);assert.equal((await ctx.call()).items.length,5);
  offline=true;const saved=await ctx.call('/civitaiofficial/21/refresh','POST');assert.equal(saved.cached,true);assert.ok(saved.warning);
  await ctx.restart();assert.match((await ctx.call('/civitaiofficial/21')).item.body,/Official source 21/);
  await assert.rejects(ctx.call('/announcement/21'),{statusCode:404});
  assert.ok(ctx.calls.every(call=>call.options.headers.Authorization===undefined));
});

test('an older JustMaier-only feed is refreshed once even inside its TTL, without a catalog GET fetching remotely',async t=>{
  const ctx=await setup(t,url=>url.pathname==='/api/v1/articles'?json({items:[]}):json(page([])));
  const db=new DatabaseSync(path.join(ctx.dataDir,'civitai-updates.sqlite3'));
  try{const current=new Date().toISOString();db.prepare('INSERT OR REPLACE INTO feeds VALUES(?,?)').run('articles',JSON.stringify({id:'articles',observedAt:current,attemptedAt:current,error:'',nextCursor:null}));}finally{db.close();}
  assert.equal((await ctx.call()).sources.find(feed=>feed.id==='articles').stale,true);assert.equal(ctx.calls.length,0);
  await ctx.call('/refresh','POST',{source:'articles'});assert.deepEqual(ctx.calls.map(call=>new URL(call.url).searchParams.get('username')).sort(),['CivitaiOfficial','JustMaier']);
  const calls=ctx.calls.length;await ctx.call('/refresh','POST',{source:'articles'});assert.equal(ctx.calls.length,calls);
  assert.equal((await ctx.call()).sources.find(feed=>feed.id==='articles').stale,false);
});

test('a provider page for CivitaiOfficial cannot silently return another allowed account',async t=>{
  const ctx=await setup(t,url=>url.pathname==='/api/v1/articles'?json({items:[article(1)]}):json(page([])),{officialHandler:()=>json({items:[article(2)]})});
  await ctx.call('/refresh','POST',{source:'articles'});const result=await ctx.call();
  assert.equal(result.items.length,0);assert.match(result.sources.find(feed=>feed.id==='articles').error,/author/);
});

test('source failures are independent and cached bodies survive provider errors and invalid identities',async t=>{
  let mode='good';const ctx=await setup(t,url=>{
    if(url.pathname.includes('changelog'))return mode==='good'?json(page([change(10)])):new Response('down',{status:503});
    if(url.pathname==='/api/v1/articles')return json({items:[article(1,{title:mode==='good'?'First':'New title',updatedAt:mode==='good'?publishedAt:'2026-09-02T10:00:00Z'})]});
    return mode==='good'?json(article(1)):json(article(2));
  });
  await ctx.call('/refresh','POST');await archived(ctx);mode='changed';await ctx.call('/refresh','POST',{force:true});const latest=await archived(ctx);
  assert.equal(latest.sources.find(s=>s.id==='changelog').status,'cached');assert.equal(latest.sources.find(s=>s.id==='articles').status,'ready');assert.equal(latest.items.find(i=>i.id===1).title,'New title');
  const fallback=await ctx.call('/announcement/1/refresh','POST');assert.match(fallback.item.body,/Reusable archive 1/);assert.match(fallback.warning,/did not match/);assert.equal(fallback.cached,true);
  await ctx.restart();assert.match((await ctx.call('/changelog/10')).item.body,/real improvement/);
  await assert.rejects(ctx.call('/justmaier/1'),{statusCode:404});
});

test('native pagination advances by non-sticky rows; malformed page keeps the last entire archive',async t=>{
  let bad=false;const offsets=[];const ctx=await setup(t,url=>{
    if(url.pathname==='/api/v1/articles')return json({items:[]});
    const input=JSON.parse(url.searchParams.get('input')).json,cursor=input.cursor||0;offsets.push(cursor);
    if(bad)return json(page([change(999)],99));
    return cursor===0?json(page([change(100,{sticky:true}),change(1),change(2)],2)):json(page([change(3)]));
  });
  await ctx.call('/refresh','POST',{source:'changelog'});assert.deepEqual(offsets,[0,2]);assert.equal((await ctx.call()).items[0].id,100);
  bad=true;await ctx.call('/refresh','POST',{source:'changelog',force:true});const cached=await ctx.call();assert.equal(cached.items.length,4);assert.ok(!cached.items.some(i=>i.id===999));assert.match(cached.sources[0].error,/cursor/);
});

test('wrong author, duplicate identities and unavailable changelog entries cannot replace a valid catalog',async t=>{
  let variant='good';const ctx=await setup(t,url=>{
    if(url.pathname.includes('changelog'))return json(page([change(1,{disabled:variant==='disabled'})]));
    if(url.pathname==='/api/v1/articles')return json({items:variant==='author'?[article(1,{user:{username:'Other'}})]:variant==='duplicate'?[article(1),article(1)]:[article(1)]});
    return json(article(1));
  });
  await ctx.call('/refresh','POST');await archived(ctx);
  for(variant of ['author','duplicate','disabled']){await ctx.call('/refresh','POST',{force:true});await archived(ctx);assert.equal((await ctx.call()).items.length,2);}
  const snapshot=await ctx.call();assert.match(snapshot.sources[0].error,/visibility/);
});

test('rich body sanitizer preserves headings, lists and text without active markup or unsafe destinations',()=>{
  const result=updateRichText('<h2 id="bad" onclick="evil()">Changes &amp; fixes</h2><ul><li><strong>Fast</strong></li></ul><script>steal()</script><style>bad</style><svg><a>SVG</a></svg><a href="javascript:evil()">unsafe</a><a href="https://civitai.com/articles/1" onclick="evil()">source</a><img src="https://evil.test/pixel" onerror="evil()"><img src="https://image.civitai.com/safe" alt="A &quot;view&quot;">',{mediaUrl:()=>'/api/civitai/updates/media/safe'});
  assert.match(result.html,/<h2>Changes &amp; fixes<\/h2>/);assert.match(result.html,/<ul><li><strong>Fast/);assert.match(result.html,/rel="noopener noreferrer"/);assert.match(result.html,/src="\/api\/civitai\/updates\/media\/safe"/);
  assert.doesNotMatch(result.html,/onclick|onerror|javascript|<svg|<script|evil|<style|https:\/\/evil/);assert.match(result.text,/Changes & fixes/);
  assert.equal(updateLink('data:text/html,a'),null);assert.equal(updateLink('https://u:p@civitai.com'),null);assert.equal(updateMedia('https://image.civitai.com.evil.test/a'),null);assert.equal(updateRichText('x'.repeat(200000)).truncated,true);
  for(const raw of ['<img src=x onerror=alert(1)>','<a href="&#106;avascript:alert(1)">x</a>','<scr<script>ipt>evil</script>','<iframe srcdoc="<script>bad</script>">','<math><mtext><img src=x onerror=alert(1)>'])assert.doesNotMatch(updateRichText(raw).html,/<(?:script|iframe|math|svg)|\son[a-z]+=|href="javascript/i);
});

test('only registered raster media is fetched, allowed redirects are anonymous, and cached bytes survive restart',async t=>{
  let offline=false;const png=Buffer.from('89504e470d0a1a0a','hex');const ctx=await setup(t,(url,options)=>{
    assert.equal(options.headers.Authorization,undefined);
    if(offline)throw new Error('offline');
    if(url.hostname==='image.civitai.com')return new Response(null,{status:301,headers:{location:'https://blobs-b2.civitai.com/file/blobs-managed-public/fixture'}});
    if(url.hostname==='blobs-b2.civitai.com')return new Response(png);
    if(url.pathname.includes('changelog'))return json(page([]));
    if(url.pathname==='/api/v1/articles')return json({items:[article(1,{coverImage:{url:'https://image.civitai.com/cover'}})]});
    return json(article(1,{coverImage:{url:'https://image.civitai.com/cover'},content:'<p>Body</p><img src="https://image.civitai.com/cover">'}));
  });
  await ctx.call('/refresh','POST');const snapshot=await archived(ctx),route=snapshot.items[0].previewUrl;
  const first=await ctx.raw({method:'GET',path:route});assert.equal(first.file.mime,'image/png');assert.deepEqual(await first.file.handle.readFile(),png);await first.file.handle.close();
  await ctx.restart();offline=true;const cached=await ctx.raw({method:'GET',path:route});assert.deepEqual(await cached.file.handle.readFile(),png);await cached.file.handle.close();
  await assert.rejects(ctx.raw({method:'GET',path:'/api/civitai/updates/media/'+'a'.repeat(64)}),{statusCode:404});
});

test('unexpected redirects and HTML pretending to be an image are rejected',async t=>{
  let mode='redirect';const ctx=await setup(t,url=>{
    if(url.hostname==='image.civitai.com')return mode==='redirect'?new Response(null,{status:302,headers:{location:'https://example.invalid/secret'}}):new Response('<svg onload="bad()"></svg>');
    if(url.pathname==='/api/v1/articles')return json({items:[article(1,{coverImage:{url:'https://image.civitai.com/cover'}})]});
    if(url.pathname.includes('changelog'))return json(page([]));return json(article(1,{coverImage:{url:'https://image.civitai.com/cover'}}));
  });
  await ctx.call('/refresh','POST');const route=(await archived(ctx)).items[0].previewUrl;
  await assert.rejects(ctx.raw({method:'GET',path:route}),/outside the supported/);assert.ok(!ctx.calls.some(c=>c.url.includes('example.invalid')));
  mode='html';await assert.rejects(ctx.raw({method:'GET',path:route}),/supported update image/);
});

test('article tag reclassification retains the saved body while newer content is unavailable',async t=>{
  let changed=false;const ctx=await setup(t,url=>{
    if(url.pathname.includes('changelog'))return json(page([]));
    if(url.pathname==='/api/v1/articles')return json({items:[article(1,changed?{title:'Reclassified article',tags:[{name:'community'}],updatedAt:'2026-09-02T10:00:00Z'}:{})]});
    return changed?new Response('offline',{status:503}):json(article(1));
  });
  await ctx.call('/refresh','POST');await archived(ctx);changed=true;
  await ctx.call('/refresh','POST',{force:true});await archived(ctx);
  const saved=await ctx.call('/justmaier/1');
  assert.equal(saved.item.title,'Reclassified article');assert.match(saved.item.body,/Reusable archive 1/);assert.ok(saved.warning);
  assert.notEqual(saved.item.updatedAt,saved.item.bodyUpdatedAt);await assert.rejects(ctx.call('/announcement/1'),{statusCode:404});
});

test('stale provider body cannot roll back the catalog revision or claim to be fresh',async t=>{
  let newer=false;const ctx=await setup(t,url=>{
    if(url.pathname.includes('changelog'))return json(page([]));
    if(url.pathname==='/api/v1/articles')return json({items:[article(1,newer?{title:'New catalog title',updatedAt:'2026-09-02T10:00:00Z'}:{})]});
    return json(article(1));
  });
  await ctx.call('/refresh','POST');await archived(ctx);newer=true;await ctx.call('/refresh','POST',{force:true});await archived(ctx);
  const detail=await ctx.call('/announcement/1');
  assert.match(detail.warning,/latest catalog revision/);assert.equal(detail.item.title,'New catalog title');
  assert.equal(detail.item.updatedAt,'2026-09-02T10:00:00.000Z');assert.equal(detail.item.bodyUpdatedAt,publishedAt);
  assert.equal((await ctx.call()).items[0].bodyStale,true);
});

test('late detail response cannot overwrite a catalog refreshed while the body was loading',async t=>{
  let updated=false,hold=false,release;const pending=new Promise(resolve=>release=resolve);
  const ctx=await setup(t,async url=>{
    if(url.pathname.includes('changelog'))return json(page([]));
    if(url.pathname==='/api/v1/articles')return json({items:[article(1,updated?{title:'Latest catalog',updatedAt:'2026-09-03T10:00:00Z'}:{})]});
    if(hold)await pending;return json(article(1));
  });
  await ctx.call('/refresh','POST');await archived(ctx);hold=true;
  const loading=ctx.call('/announcement/1/refresh','POST');updated=true;
  await ctx.call('/refresh','POST',{source:'articles',force:true});release();await loading;await archived(ctx);
  const result=await ctx.call();assert.equal(result.items[0].title,'Latest catalog');assert.equal(result.items[0].bodyStale,true);
});

test('content ratings project saved article images without losing the canonical archive',async t=>{
  let prefs={configured:false,mask:0,revision:0};
  const fixture=article(41,{coverImage:{url:'https://image.civitai.com/fixture/cover.jpg',nsfwLevel:4},content:'<p>Readable text</p><img src="https://image.civitai.com/fixture/inline.jpg">'});
  const ctx=await setup(t,url=>url.pathname==='/api/v1/articles'?json({items:[fixture]}):json(fixture),{getContentRatings:()=>prefs});
  await ctx.call('/refresh','POST',{source:'articles'});await archived(ctx);
  let result=await ctx.call('/announcement/41');assert.equal(result.item.previewUrl,null);assert.doesNotMatch(result.item.bodyHtml,/<img/);assert.match(result.item.bodyHtml,/Readable text/);assert.equal(result.item.mediaHidden,true);
  const calls=ctx.calls.length;
  prefs={configured:true,mask:4,revision:1};result=await ctx.call('/announcement/41');assert.ok(result.item.previewUrl);assert.doesNotMatch(result.item.bodyHtml,/<img/);
  prefs={configured:true,mask:31,revision:2};result=await ctx.call('/announcement/41');assert.match(result.item.bodyHtml,/<img/);assert.ok(result.item.previewUrl);assert.equal(result.item.mediaHidden,false);
  prefs={configured:true,mask:1,revision:3};result=await ctx.call('/announcement/41');assert.equal(result.item.previewUrl,null);assert.doesNotMatch(result.item.bodyHtml,/<img/);assert.equal(ctx.calls.length,calls);
});

test('a known Blocked cover repeated in article HTML stays hidden even in All ratings',async t=>{
  const url='https://image.civitai.com/fixture/blocked.jpg';
  const fixture=article(42,{coverImage:{url,browsingLevel:32},content:`<p>Text</p><img src="${url}"><img src="https://image.civitai.com/fixture/unclassified.jpg">`});
  const ctx=await setup(t,request=>request.pathname==='/api/v1/articles'?json({items:[fixture]}):json(fixture),{getContentRatings:()=>({configured:true,mask:31,revision:1})});
  await ctx.call('/refresh','POST',{source:'articles'});await archived(ctx);
  const result=await ctx.call('/announcement/42');assert.equal(result.item.previewUrl,null);assert.equal([...result.item.bodyHtml.matchAll(/<img/g)].length,1);assert.equal(result.item.mediaHidden,true);
});
