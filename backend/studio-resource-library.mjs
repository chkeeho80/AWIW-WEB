import { filterVersionForBrowsing } from './civitai-content-ratings.mjs';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const SOURCES=new Set(['all','recent','favorites','mine']);
const RECENT_LIMIT=100,FAVORITE_LIMIT=1000,PAGE_SIZE=24;
const PREFIX='/api/civitai/studio';
const json=value=>{try{return JSON.parse(value);}catch{return null;}};
const validId=value=>{if(!/^[1-9]\d*$/.test(String(value))||!Number.isSafeInteger(Number(value)))throw fail(400,'Choose a valid model version.');return Number(value);};
const bounded=(value,max,label)=>{if(typeof value!=='string'||value.length>max||/[\u0000-\u001f\u007f]/.test(value))throw fail(400,`${label} is invalid or too long.`);return value.trim();};
const safeText=(value,max=512)=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,max):'';
const proxyURL=value=>typeof value==='string'&&/^\/api\/civitai\/media\/[a-f0-9]{64}$/.test(value)?value:null;

export function createStudioResourceLibrary({db,civitai,tokenProvider=()=>'',draftResources=()=>[]}={}){
 db.exec(`CREATE TABLE IF NOT EXISTS studio_resources(version_id INTEGER PRIMARY KEY,snapshot TEXT NOT NULL,selected_at INTEGER NOT NULL DEFAULT 0,favorite INTEGER NOT NULL DEFAULT 0,favorited_at INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS studio_resources_recent ON studio_resources(selected_at DESC);
 CREATE INDEX IF NOT EXISTS studio_resources_favorites ON studio_resources(favorite,favorited_at DESC);`);
 const row=id=>db.prepare('SELECT * FROM studio_resources WHERE version_id=?').get(id);
 const setting=key=>json(db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value);
 const setSetting=(key,value)=>db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,JSON.stringify(value));
 const profile=()=>({username:setting('studioResourceUsername')||'',hasApiKey:Boolean(tokenProvider())});
 const cached=id=>civitai?.getCachedVersion?.(id)||null;
 const snapshot=version=>({id:validId(version.id),modelId:validId(version.modelId),modelName:safeText(version.modelName),name:safeText(version.name),type:safeText(version.type,100),baseModel:safeText(version.baseModel,200)});
 function thumbnail(version){
  const prefs=civitai?.contentRatings?.();if(!version||!prefs?.configured||civitai?.settings?.().mediaEnabled===false)return null;
  const visible=filterVersionForBrowsing(version,prefs).images;
  for(const image of visible){const url=proxyURL(image.posterUrl)||proxyURL(image.previewUrl);if(url)return url;}
  return null;
 }
 function item(version,{favorite}={}){return {...snapshot(version),thumbnailUrl:thumbnail(version),favorite:favorite===undefined?Boolean(row(version.id)?.favorite):Boolean(favorite)};}
 function trimRecent(){
  db.prepare('UPDATE studio_resources SET selected_at=0 WHERE selected_at>0 AND version_id NOT IN (SELECT version_id FROM studio_resources WHERE selected_at>0 ORDER BY selected_at DESC,version_id DESC LIMIT ?)').run(RECENT_LIMIT);
  db.exec('DELETE FROM studio_resources WHERE selected_at=0 AND favorite=0');
 }
 function remember(version,{selected=false,favorite}={}){
  const clean=snapshot(version),previous=row(clean.id),now=Date.now();
  if(favorite===true&&!previous?.favorite&&db.prepare('SELECT COUNT(*) AS n FROM studio_resources WHERE favorite=1').get().n>=FAVORITE_LIMIT)throw fail(400,'Remove a saved Studio favorite before adding more than 1000.');
  db.prepare('INSERT INTO studio_resources(version_id,snapshot,selected_at,favorite,favorited_at) VALUES(?,?,?,?,?) ON CONFLICT(version_id) DO UPDATE SET snapshot=excluded.snapshot,selected_at=excluded.selected_at,favorite=excluded.favorite,favorited_at=excluded.favorited_at').run(clean.id,JSON.stringify(clean),selected?now:previous?.selected_at||0,favorite===undefined?previous?.favorite||0:Number(favorite),favorite===true?now:previous?.favorited_at||0);
  trimRecent();return item(version);
 }
 function seedRecent(){
  if(setting('studioResourceHistorySeeded'))return;
  const seen=new Set();for(const reference of draftResources()){
   const id=Number(reference.versionId);if(!Number.isSafeInteger(id)||id<1||seen.has(id))continue;seen.add(id);
   const version=cached(id);if(version){const clean=snapshot(version);db.prepare('INSERT OR IGNORE INTO studio_resources(version_id,snapshot,selected_at) VALUES(?,?,?)').run(id,JSON.stringify(clean),Math.max(1,Date.now()-seen.size));}
   if(seen.size>=RECENT_LIMIT)break;
  }
  trimRecent();setSetting('studioResourceHistorySeeded',true);
 }
 async function list(query){
  const source=query.get('source')||'all';if(!SOURCES.has(source))throw fail(400,'Choose a supported resource library.');
  const q=bounded(query.get('q')||'',512,'Model search'),cursor=bounded(query.get('cursor')||'',2048,'Resource cursor'),info=profile();
  if(source==='recent'||source==='favorites'){
   seedRecent();if(cursor&&!/^local:\d{1,6}$/.test(cursor))throw fail(400,'The saved resource cursor is invalid.');
   const offset=cursor?Number(cursor.slice(6)):0,needle=q.normalize('NFKC').toLowerCase();
   const rows=db.prepare(source==='favorites'?'SELECT * FROM studio_resources WHERE favorite=1 ORDER BY favorited_at DESC,version_id DESC':'SELECT * FROM studio_resources WHERE selected_at>0 ORDER BY selected_at DESC,version_id DESC').all();
   const versions=rows.flatMap(entry=>{const version=cached(entry.version_id)||json(entry.snapshot);return version?[{version,favorite:entry.favorite}]:[];}).filter(({version})=>!needle||[version.modelName,version.name,version.type,version.baseModel].some(text=>String(text||'').normalize('NFKC').toLowerCase().includes(needle)));
   return {...info,items:versions.slice(offset,offset+PAGE_SIZE).map(({version,favorite})=>item(version,{favorite})),nextCursor:offset+PAGE_SIZE<versions.length?'local:'+(offset+PAGE_SIZE):null};
  }
  if(source==='mine'&&!info.username)return {...info,items:[],nextCursor:null};
  if(!civitai?.handle)throw fail(503,'Civitai model search is unavailable.');
  const params=new URLSearchParams({q,limit:'20',sort:'Newest'});if(cursor)params.set('cursor',cursor);if(source==='mine')params.set('username',info.username);
  const response=await civitai.handle({method:'GET',path:'/api/civitai/search',query:params});
  const result=response?.data||{},resolved=result.versions||(result.items||[]).flatMap(model=>model.versions||[]),seen=new Set();
  // Exact URL/AIR searches resolve an identity rather than running a catalog
  // query, so keep the explicit creator filter when that path bypasses it.
  const versions=source==='mine'&&result.versions?resolved.filter(version=>String(version.creator||'').normalize('NFKC').toLowerCase()===info.username.normalize('NFKC').toLowerCase()):resolved;
  return {...info,items:versions.filter(version=>!seen.has(version.id)&&seen.add(version.id)).map(version=>item(version)),nextCursor:result.nextCursor||null};
 }
 async function handle({method,path,query=new URLSearchParams(),body={}}){
  if(path===PREFIX+'/resources'&&method==='GET')return {data:await list(query instanceof URLSearchParams?query:new URLSearchParams(query))};
  if(path===PREFIX+'/resource-profile'&&method==='POST'){
   const username=bounded(body.username,100,'Civitai username').replace(/^@/,'');if(username&&!/^[\p{L}\p{N}_. -]+$/u.test(username))throw fail(400,'Enter a Civitai username, not a profile URL.');
   setSetting('studioResourceUsername',username);return {data:profile()};
  }
  if(path===PREFIX+'/resource-previews'&&method==='GET'){
   const params=query instanceof URLSearchParams?query:new URLSearchParams(query),raw=params.get('ids')||'';if(raw.length>1200)throw fail(400,'Request at most 50 resource previews.');
   const ids=raw?[...new Set(raw.split(',').map(validId))]:[];if(ids.length>50)throw fail(400,'Request at most 50 resource previews.');
   return {data:{items:ids.map(id=>({id,thumbnailUrl:thumbnail(cached(id))}))}};
  }
  const match=path.match(/^\/api\/civitai\/studio\/resources\/([1-9]\d*)\/(selected|favorite)$/);
  if(match&&method==='POST'){
   const id=validId(match[1]);if(match[2]==='favorite'&&typeof body.favorite!=='boolean')throw fail(400,'Favorite must be true or false.');
   const version=cached(id)||json(row(id)?.snapshot);
   if(!version)throw fail(404,'This model version is not cached. Find it in the model picker first.');
   return {data:remember(version,match[2]==='selected'?{selected:true}:{favorite:body.favorite})};
  }
  return null;
 }
 return {handle};
}
