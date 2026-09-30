import { DatabaseSync } from 'node:sqlite';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { readBounded, fail, allowedMedia } from './civitai-client.mjs';
import { decodeUpdateText, updateRichText, updateMedia } from './civitai-updates-text.mjs';
import { mediaAllowed, normalizeMediaRating } from './civitai-content-ratings.mjs';

const PREFIX='/api/civitai/updates',SOURCES=['changelog','announcement','justmaier'],TTL=300000;
const parse=(raw,fallback=null)=>{try{return JSON.parse(raw);}catch{return fallback;}};
const now=()=>new Date().toISOString();
const clean=(raw,limit=512)=>decodeUpdateText(typeof raw==='string'?raw:'').trim().slice(0,limit);
const timestamp=raw=>typeof raw==='string'&&Number.isFinite(Date.parse(raw))?new Date(raw).toISOString():'';
const validId=n=>Number.isInteger(n)&&n>0&&n<=2147483647;
const bucket=source=>source==='changelog'?'changelog':'articles';
function providerError(message){return fail(502,'Civitai Updates: '+message);}
function tagNames(tags,articles) {
  if(!Array.isArray(tags)||tags.length>100)throw providerError('invalid tags.');
  if(tags.some(t=>typeof (articles?t?.name:t)!=='string'))throw providerError('invalid tag.');
  return [...new Set(tags.map(t=>clean(articles?t.name:t,128)).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
}
export async function createCivitaiUpdatesService({dataDir,fetchImpl=fetch,getContentRatings}={}) {
  await fs.mkdir(dataDir,{recursive:true});
  const mediaDir=path.join(dataDir,'civitai-updates-media');await fs.mkdir(mediaDir,{recursive:true});
  const db=new DatabaseSync(path.join(dataDir,'civitai-updates.sqlite3'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS feeds(id TEXT PRIMARY KEY,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS items(key TEXT PRIMARY KEY,bucket TEXT NOT NULL,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY,url TEXT NOT NULL,mime TEXT);
  `);
  const controller=new AbortController(),running=new Map(),details=new Map(),mediaTasks=new Map();
  let closing=false,archiveTask=null,archivePending=0,archiveErrors=0;
  const readFeed=id=>parse(db.prepare('SELECT data FROM feeds WHERE id=?').get(id)?.data,{id,observedAt:'',attemptedAt:'',error:'',nextCursor:null});
  const saveFeed=feed=>db.prepare('INSERT INTO feeds VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(feed.id,JSON.stringify(feed));
  const itemKey=(source,id)=>bucket(source)+':'+id;
  const readItem=(source,id)=>parse(db.prepare('SELECT data FROM items WHERE key=?').get(itemKey(source,id))?.data);
  const saveItem=item=>db.prepare('INSERT INTO items VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data').run(itemKey(item.source,item.id),bucket(item.source),JSON.stringify(item));
  const allItems=()=>db.prepare('SELECT data FROM items').all().map(row=>parse(row.data)).filter(Boolean).sort((a,b)=>Number(b.sticky)-Number(a.sticky)||b.publishedAt.localeCompare(a.publishedAt)||b.id-a.id);
  function registerMedia(url){const safe=updateMedia(url);if(!safe)return null;const id=createHash('sha256').update(safe).digest('hex');db.prepare('INSERT OR IGNORE INTO media(id,url) VALUES(?,?)').run(id,safe);return PREFIX+'/media/'+id;}
  function cover(raw) {
    if(!raw||typeof raw!=='object')return null;
    const direct=updateMedia(raw.url);if(direct)return registerMedia(direct);
    if(typeof raw.url==='string'&&/^[a-z\d-]{20,80}$/i.test(raw.url)&&typeof raw.name==='string')return registerMedia('https://image.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/'+encodeURIComponent(raw.url)+'/width=640/'+encodeURIComponent(raw.name));
    return null;
  }
  function normalize(raw,source,{body=false}={}) {
    if(!raw||typeof raw!=='object'||!validId(raw.id)||!clean(raw.title))throw providerError('invalid item identity or title.');
    const articles=source!=='changelog',tags=tagNames(raw.tags,articles);
    if(articles&&clean(raw.user?.username).toLowerCase()!=='justmaier')throw providerError('article author did not match JustMaier.');
    if(!articles&&(raw.disabled!==false||typeof raw.sticky!=='boolean'))throw providerError('invalid changelog visibility.');
    const publishedAt=timestamp(articles?raw.publishedAt:raw.effectiveAt),updatedAt=timestamp(raw.updatedAt);
    if(!publishedAt||!updatedAt)throw providerError('invalid publication date.');
    const hasBody=(!articles||body)&&typeof raw.content==='string';
    if(body&&!hasBody)throw providerError('article body is missing.');
    const rich=hasBody?updateRichText(raw.content,{mediaUrl:registerMedia}):{html:'',text:'',truncated:false};
    return {id:raw.id,source:articles?(tags.some(t=>['announcement','civitai'].includes(t.toLowerCase()))?'announcement':'justmaier'):'changelog',title:clean(raw.title),author:articles?'JustMaier':'Civitai',publishedAt,updatedAt,type:articles?'article':clean(raw.type,64),tags,sticky:!articles&&raw.sticky,previewUrl:articles?cover(raw.coverImage||raw.cover):null,previewRating:normalizeMediaRating(raw.coverImage||raw.cover),pagePath:articles?'/articles/'+raw.id:'/changelog?id='+raw.id,body:rich.text,bodyHtml:rich.html,bodyTruncated:rich.truncated,bodyCached:hasBody,bodyUpdatedAt:hasBody?updatedAt:'',bodyFetchedAt:hasBody?now():''};
  }
  async function request(route,referer=false) {
    if(closing)throw fail(503,'The Updates service is stopping.');
    let response;try{response=await fetchImpl('https://civitai.com'+route,{headers:{Accept:'application/json','User-Agent':'AWIW-WEB/0.3',...(referer?{Referer:'https://civitai.com/changelog'}:{})},redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])});}catch{throw fail(503,'Civitai could not be reached. Saved updates remain available.');}
    if(!response.ok){await response.body?.cancel();throw fail(response.status===429?429:502,response.status===429?'Civitai is rate limiting requests. Try again later.':'Civitai returned HTTP '+response.status+'. Saved updates remain available.');}
    const bytes=await readBounded(response,8*1024*1024);let value;try{value=JSON.parse(bytes.toString('utf8'));}catch{throw providerError('the provider returned an unreadable response.');}
    return value;
  }
  function project(item){
    if(!getContentRatings)return item;
    const prefs=getContentRatings(),mask=prefs?.configured?prefs.mask:0;
    const previewHidden=!!item.previewUrl&&!mediaAllowed({contentRating:item.previewRating},mask);
    // Article HTML carries no per-image rating evidence. Keep the archived
    // body intact, but only include its unclassified images in the All view.
    let hiddenInline=0;
    const bodyHtml=item.bodyHtml?.replace(/<img\b[^>]*>/gi,tag=>{
      const source=tag.match(/\bsrc="([^"]+)"/i)?.[1];
      const allowed=source&&source===item.previewUrl?mediaAllowed({contentRating:item.previewRating},mask):mask===31;
      if(allowed)return tag;hiddenInline++;return '';
    });
    return {...item,previewUrl:previewHidden?null:item.previewUrl,bodyHtml,mediaHidden:previewHidden||hiddenInline>0,contentRatingsRevision:prefs?.revision||0};
  }
  function brief(item){const {body,bodyHtml,...rest}=project(item);return {...rest,bodyStale:item.bodyCached&&item.bodyUpdatedAt!==item.updatedAt};}
  function snapshot(query=new URLSearchParams()) {
    const source=query.get('source')||'all';if(!['all',...SOURCES].includes(source))throw fail(400,'Invalid Updates source.');
    const q=String(query.get('q')||'').slice(0,512).toLowerCase(),terms=q.split(/\s+/).filter(Boolean),type=query.get('type')||'',tag=query.get('tag')||'';
    const all=allItems(),sources=['changelog','articles'].map(id=>{const feed=readFeed(id),count=all.filter(i=>bucket(i.source)===id).length;return {...feed,status:running.has(id)?'refreshing':feed.error?count?'cached':'error':feed.observedAt?'ready':'empty',stale:!feed.observedAt||Date.now()-Date.parse(feed.observedAt)>TTL,count,...(id==='articles'?{archivePending,archiveErrors,archived:all.filter(i=>bucket(i.source)==='articles'&&i.bodyCached&&!brief(i).bodyStale).length}:{})};});
    const subset=all.filter(i=>source==='all'||source===i.source);
    return {items:subset.filter(i=>(!type||type===i.type)&&(!tag||i.tags.includes(tag))&&terms.every(term=>[i.title,i.body,i.author,...i.tags].join('\n').toLowerCase().includes(term))).map(brief),counts:Object.fromEntries(SOURCES.map(s=>[s,all.filter(i=>i.source===s).length])),sources,facets:{types:[...new Set(subset.map(i=>i.type))].sort(),tags:[...new Set(subset.flatMap(i=>i.tags))].sort()},observedAt:sources.map(s=>s.observedAt).sort().at(-1)||''};
  }
  async function fetchFeed(id) {
    if(id==='articles'){
      const page=await request('/api/v1/articles?'+new URLSearchParams({limit:'30',username:'JustMaier',sort:'Newest'}));
      if(!Array.isArray(page.items)||page.items.length>30)throw providerError('invalid articles page.');
      const items=page.items.map(raw=>normalize(raw,'articles'));
      if(new Set(items.map(i=>i.id)).size!==items.length)throw providerError('duplicate article identities.');
      return {items,nextCursor:typeof page.metadata?.nextCursor==='string'?page.metadata.nextCursor.slice(0,100):null};
    }
    const items=[];let cursor=0,nextCursor=null;
    for(let count=0;count<4;count++){
      const input={json:{limit:30,sortDir:'desc',...(cursor?{cursor}:{})}};
      const raw=await request('/api/trpc/changelog.getInfinite?input='+encodeURIComponent(JSON.stringify(input)),true),page=raw?.result?.data?.json;
      if(!Array.isArray(page?.items)||page.items.length>150)throw providerError('invalid changelog page.');
      const next=page.items.map(raw=>normalize(raw,'changelog')),stickies=next.filter(i=>i.sticky).length;
      if(stickies>120||(cursor&&stickies)||next.length-stickies>30)throw providerError('invalid changelog page size.');
      if(new Set([...items,...next].map(i=>i.id)).size!==items.length+next.length)throw providerError('duplicate changelog identities.');
      items.push(...next);nextCursor=page.nextCursor??null;
      if(nextCursor===null)break;
      if(!Number.isInteger(nextCursor)||nextCursor!==cursor+next.length-stickies||nextCursor<=cursor||nextCursor>1000000)throw providerError('invalid changelog cursor.');
      cursor=nextCursor;
    }
    return {items:items.slice(0,120),nextCursor};
  }
  async function refreshFeed(id,force=false) {
    if(running.has(id))return running.get(id);
    const feed=readFeed(id);if(!force&&!feed.error&&feed.observedAt&&Date.now()-Date.parse(feed.observedAt)<TTL)return;
    const promise=(async()=>{saveFeed({...feed,attemptedAt:now()});try{
      const result=await fetchFeed(id);db.exec('BEGIN');try{
        for(const item of result.items){const old=readItem(item.source,item.id);saveItem(old&&old.bodyCached&&!item.bodyCached?{...item,body:old.body,bodyHtml:old.bodyHtml,bodyTruncated:old.bodyTruncated,bodyCached:true,bodyUpdatedAt:old.bodyUpdatedAt,bodyFetchedAt:old.bodyFetchedAt}:item);}
        const retained=allItems().filter(i=>bucket(i.source)===id);for(const item of retained.slice(120))db.prepare('DELETE FROM items WHERE key=?').run(itemKey(item.source,item.id));
        saveFeed({...feed,observedAt:now(),attemptedAt:now(),error:'',nextCursor:result.nextCursor});db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
    }catch(error){saveFeed({...readFeed(id),attemptedAt:now(),error:clean(error.message,512)});}finally{running.delete(id);}})();
    running.set(id,promise);return promise;
  }
  async function detail(source,id,force=false) {
    if(!SOURCES.includes(source)||!validId(id))throw fail(400,'Invalid Updates identity.');
    const current=readItem(source,id);if(!current||current.source!==source)throw fail(404,'This update is not in the saved catalog.');
    if(source==='changelog'||(!force&&current.bodyCached&&current.bodyUpdatedAt===current.updatedAt))return {item:current,cached:true,warning:''};
    const key=itemKey(source,id);if(details.has(key))return details.get(key);
    const promise=(async()=>{try{
      const item=normalize(await request('/api/v1/articles/'+id),source,{body:true});
      const latest=readItem(source,id);
      if(item.id!==id||item.source!==source)throw providerError('the article detail did not match its request.');
      // A delayed article response must not undo newer catalog metadata or
      // mark an older body as current. The catalog owns the revision contract.
      if(!latest||latest.source!==source)throw fail(409,'The update changed in the catalog. Select it again.');
      if(item.updatedAt!==latest.updatedAt)throw providerError('the article body does not match the latest catalog revision. Refresh the feeds to check again.');
      saveItem({...latest,body:item.body,bodyHtml:item.bodyHtml,bodyTruncated:item.bodyTruncated,bodyCached:true,bodyUpdatedAt:item.updatedAt,bodyFetchedAt:item.bodyFetchedAt});
      return {item:readItem(source,id),cached:false,warning:''};
    }catch(error){const fallback=readItem(source,id);if(fallback?.source===source&&fallback.bodyCached)return {item:fallback,cached:true,warning:clean(error.message,512)};throw error;}finally{details.delete(key);}})();
    details.set(key,promise);return promise;
  }
  function archiveArticles() {
    if(archiveTask||closing)return;
    const pending=allItems().filter(i=>bucket(i.source)==='articles'&&(!i.bodyCached||i.bodyUpdatedAt!==i.updatedAt));
    if(!pending.length)return;archivePending=pending.length;archiveErrors=0;
    archiveTask=(async()=>{for(const item of pending){if(closing)break;try{const result=await detail(item.source,item.id);if(result.warning)archiveErrors++;}catch(error){archiveErrors++;if([429,503].includes(error.statusCode))break;}finally{archivePending--;}}})().finally(()=>{archivePending=0;archiveTask=null;});
  }
  async function refresh(body={}) {
    const source=body.source||'all';if(!['all','changelog','articles',...SOURCES].includes(source))throw fail(400,'Invalid Updates source.');
    const ids=source==='all'?['changelog','articles']:[bucket(source)];
    await Promise.all(ids.map(id=>refreshFeed(id,body.force===true)));if(ids.includes('articles')&&!readFeed('articles').error)archiveArticles();return snapshot();
  }
  async function downloadMedia(id) {
    const row=db.prepare('SELECT * FROM media WHERE id=?').get(id);if(!row)throw fail(404,'The update image is not registered.');
    if(row.mime){try{await fs.access(path.join(mediaDir,id));return row.mime;}catch{}}
    let url=row.url,response;
    for(let redirects=0;redirects<5;redirects++){
      if(!allowedMedia(url))throw fail(502,'The update image redirected outside the supported public image hosts.');
      response=await fetchImpl(url,{headers:{Accept:'image/*'},redirect:'manual',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])});
      if([301,302,303,307,308].includes(response.status)){const target=response.headers.get('location');await response.body?.cancel();try{url=new URL(target,url).href;}catch{throw fail(502,'The update image redirect is invalid.');}continue;}break;
    }
    if(!response.ok){await response.body?.cancel();throw fail(502,'The update image is unavailable.');}
    const bytes=await readBounded(response,16*1024*1024),mime=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'image/png':bytes[0]===255&&bytes[1]===216?'image/jpeg':bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'image/webp':/^GIF8[79]a$/.test(bytes.toString('ascii',0,6))?'image/gif':bytes.toString('ascii',4,12)==='ftypavif'?'image/avif':null;
    if(!mime)throw fail(502,'The provider did not return a supported update image.');
    const temporary=path.join(mediaDir,id+'.'+randomUUID()+'.tmp');try{await fs.writeFile(temporary,bytes,{flag:'wx'});await fs.rename(temporary,path.join(mediaDir,id));db.prepare('UPDATE media SET mime=? WHERE id=?').run(mime,id);}finally{await fs.rm(temporary,{force:true});}return mime;
  }
  async function handle({method,path:route,query=new URLSearchParams(),body={}}) {
    if(route!==PREFIX&&!route.startsWith(PREFIX+'/'))return null;
    if(closing)throw fail(503,'The Updates service is stopping.');
    if(method==='GET'&&route===PREFIX)return {data:snapshot(query)};
    if(method==='POST'&&route===PREFIX+'/refresh')return {data:await refresh(body)};
    const media=/^\/api\/civitai\/updates\/media\/([a-f\d]{64})$/.exec(route);
    if(method==='GET'&&media){const id=media[1];if(!mediaTasks.has(id))mediaTasks.set(id,downloadMedia(id).finally(()=>mediaTasks.delete(id)));const mime=await mediaTasks.get(id);return {file:{handle:await fs.open(path.join(mediaDir,id),'r'),mime}};}
    const selected=/^\/api\/civitai\/updates\/(changelog|announcement|justmaier)\/(\d+)(\/refresh)?$/.exec(route);
    if(selected&&((method==='GET'&&!selected[3])||(method==='POST'&&selected[3]))){const result=await detail(selected[1],Number(selected[2]),!!selected[3]);return {data:{...result,item:project(result.item)}};}
    throw fail(404,'The Updates action does not exist.');
  }
  return {handle,async close(){closing=true;controller.abort();await Promise.allSettled([...running.values(),...details.values(),...mediaTasks.values(),...(archiveTask?[archiveTask]:[])]);db.close();}};
}
