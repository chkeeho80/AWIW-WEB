import { DatabaseSync } from 'node:sqlite';
import { promises as fs,constants } from 'node:fs';
import path from 'node:path';
import { randomUUID,randomBytes,createHash,timingSafeEqual } from 'node:crypto';
import { renderStudioMarkdown,studioMarkdownImageIds,STUDIO_TEMPLATES } from '../src/studio-markdown.js';
import { createStudioResourceLibrary } from './studio-resource-library.mjs';

const MiB=1024*1024,UUID=/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const RATINGS={PG:1,PG13:2,R:4,X:8,XXX:16};
const ATTACHMENT_MIME={'.pdf':'application/pdf','.zip':'application/zip','.json':'application/json','.yaml':'application/x-yaml','.yml':'application/x-yaml','.txt':'text/plain','.md':'text/markdown','.py':'text/x-python-script'};
const BUCKETS=new Set(['civitai-modelfiles','civitai-prod','civitai-prod-settled','civitai-delivery-worker-prod','civitai-delivery-worker-prod-2023-05-01','civitai-delivery-worker-prod-2023-10-01']);
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const json=(value,fallback={})=>{try{return JSON.parse(value);}catch{return fallback;}};
const clone=value=>JSON.parse(JSON.stringify(value));
const imageLimit=draft=>draft.kind==='article'?100:20;
function selectedGalleryIds(value,draft){if(!Array.isArray(value)||value.length>1000)throw fail(400,'Choose a bounded list of Gallery images.');const ids=[...new Set(value.map(gid=>text(gid,180,'Gallery ID')))];if(ids.some(gid=>!gid)||ids.length>imageLimit(draft))throw fail(400,`This ${draft.kind==='article'?'article':'image post'} can contain up to ${imageLimit(draft)} distinct Gallery images.`);return ids;}
const includedResources=image=>(image.resources||[]).filter(resource=>resource.included!==false);
function resourceSnapshot(detail){
 const resources=new Map(),references=detail.metadata?.references||[];
 const add=value=>{const versionId=Number(value.versionId);if(!Number.isSafeInteger(versionId)||versionId<1)return;const previous=resources.get(versionId);resources.set(versionId,{...previous,versionId,type:value.type||previous?.type||'',weight:previous?.weight??null,included:true,name:value.name||previous?.name||'',versionName:value.versionName||previous?.versionName||''});};
 for(const reference of references)add({versionId:reference.versionId,type:reference.kind,name:reference.name});
 for(const relation of detail.relations||[]){const remote=relation.remote;if(remote&&['exact','resource'].includes(remote.confidence))add({versionId:remote.versionId,type:remote.type||relation.reference?.kind,name:remote.name,versionName:remote.version});else{const candidates=(relation.candidates||[]).filter(candidate=>['exact','resource'].includes(candidate.confidence)&&candidate.provider?.versionId),versions=new Set(candidates.map(candidate=>candidate.provider.versionId));if(versions.size===1)add({versionId:candidates[0].provider.versionId,type:relation.reference?.kind,name:candidates[0].name});}}
 return [...resources.values()].slice(0,20);
}
const stamp=()=>new Date().toISOString();
const hash=value=>createHash('sha256').update(value).digest('hex');
const text=(v,max,field)=>{if(typeof v!=='string'||v.length>max||v.includes('\0'))throw fail(400,`${field} is invalid or too long.`);return v;};
const id=(value,optional=true)=>{if(optional&&(value===null||value===undefined||value===''))return null;const n=Number(value);if(!Number.isSafeInteger(n)||n<1)throw fail(400,'A Civitai ID must be a positive integer.');return n;};
function tags(value,max){if(!Array.isArray(value)||value.length>max)throw fail(400,`Use at most ${max} tags.`);return[...new Set(value.map(v=>text(v,128,'Tag').trim().toLowerCase()).filter(Boolean))];}
function parsedTrpc(raw){if(raw?.error)throw fail(502,'Civitai rejected the draft request.');if(!raw?.result||!Object.hasOwn(raw.result,'data'))throw fail(502,'Civitai returned an invalid draft response.');const value=raw.result.data;return value&&Object.hasOwn(value,'json')?value.json:value;}
function categoryItems(data){
 const items=Array.isArray(data)?data:data?.items;
 if(!Array.isArray(items))throw fail(502,'Civitai returned an invalid article category list. Try refreshing again.');
 if(!items.length)throw fail(502,'Civitai returned no article categories. Try refreshing again.');
 if(items.some(c=>!Number.isSafeInteger(c?.id)||c.id<1||typeof c.name!=='string'||c.name.length>100||c.name.includes('\0')||!c.name.trim()))throw fail(502,'Civitai returned an invalid article category list. Try refreshing again.');
 return items.slice(0,100).map(c=>({id:c.id,name:c.name.trim().toLowerCase()}));
}
export function validateStudioUploadUrl(value,{attachment=false}={}){
 if(typeof value!=='string'||value.length>8192||/[\s\\]/.test(value))throw fail(502,'Civitai returned an invalid upload address.');let u;try{u=new URL(value);}catch{throw fail(502,'Civitai returned an invalid upload address.');}
 const r2=/^(?:[a-z0-9-]+\.)?[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(u.hostname);
 const trusted=r2||!attachment&&(['upload.image.civitai.com','image.civitai.com','upload.civitai.com'].includes(u.hostname)||/^[a-z0-9.-]+\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(u.hostname)||/^s3\.[a-z0-9-]+\.backblazeb2\.com$/.test(u.hostname));
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!trusted)throw fail(502,'The upload host is not an approved Civitai storage host.');return u;
}
function attachmentLocation(value,signed=false){const u=validateStudioUploadUrl(value,{attachment:true});if(!!u.search!==signed)throw fail(502,'Invalid attachment storage signature.');const parts=decodeURIComponent(u.pathname).split('/').filter(Boolean),hostBucket=u.hostname.match(/^([a-z0-9-]+)\.[a-f0-9]{32}\.r2\./)?.[1],bucket=hostBucket||parts.shift();if(!BUCKETS.has(bucket)||parts.length!==3||parts[0]!=='default'||!/^\d+$/.test(parts[1])||!ATTACHMENT_MIME[path.extname(parts[2]).toLowerCase()]||parts[2].includes('\\'))throw fail(502,'Invalid attachment storage location.');return{bucket,key:parts.join('/'),location:u.origin+u.pathname};}
function safeMetadata(value,depth=0,budget={remaining:8192}){
 if(depth>16||--budget.remaining<0)return undefined;
 if(value===null||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return value;
 if(typeof value==='string')return /^(?:[a-z]:[\\/]|file:|\\\\)/i.test(value)||/\bbearer\s+[\w.-]{12,}/i.test(value)?undefined:value.slice(0,65536);
 if(Array.isArray(value))return value.slice(0,512).map(v=>safeMetadata(v,depth+1,budget)).filter(v=>v!==undefined);
 if(value&&typeof value==='object'){const out={};for(const[k,v]of Object.entries(value).slice(0,256)){if(/^(?:api.?key|password|token|secret|authorization|cookie|credentials|access.?token|refresh.?token)$/i.test(k))continue;const clean=safeMetadata(v,depth+1,budget);if(clean!==undefined)out[k]=clean;}return out;}
 return undefined;
}
function metaForImage(image){
 const base=safeMetadata(image.meta)||{};
 const prune=(value,depth=0)=>{if(depth>16||!value||typeof value!=='object')return;for(const key of Object.keys(value)){const folded=key.toLowerCase().replace(/[^a-z0-9]/g,'');if(['resources','modelresources','generationresources','unmatchedresources','model','modelhash','hashes','lorahashes','tihashes','civitairesources'].includes(folded))delete value[key];else if(!['workflow','prompt'].includes(folded))prune(value[key],depth+1);}};
 prune(base);base.prompt=image.positive;base.negativePrompt=image.negative;
 if(includedResources(image).length)base.civitaiResources=includedResources(image).map(r=>({modelVersionId:r.versionId,...(r.type?{type:r.type}:{}),...(r.weight!==null?{weight:r.weight}:{})}));
 return base;
}

export async function createCivitaiStudioService({dataDir,client,civitai,tokenProvider=()=>'',galleryProvider=()=>null,fetchImpl=fetch,onActivity=()=>{}}={}){
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(event);}catch{ /* Logging cannot block the operation. */ }};
 await fs.mkdir(dataDir,{recursive:true});const mediaDir=path.join(dataDir,'studio-attachments');await fs.mkdir(mediaDir,{recursive:true});
 const db=new DatabaseSync(path.join(dataDir,'studio.sqlite3'));db.exec(`PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS drafts(id TEXT PRIMARY KEY,kind TEXT NOT NULL,title TEXT NOT NULL,payload TEXT NOT NULL,revision INTEGER NOT NULL,updated TEXT NOT NULL,state TEXT NOT NULL,error TEXT NOT NULL DEFAULT '');
 CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY,draft_id TEXT NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,name TEXT NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,digest TEXT NOT NULL,filename TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS reviews(nonce TEXT PRIMARY KEY,draft_id TEXT NOT NULL,revision INTEGER NOT NULL,expires INTEGER NOT NULL,fingerprint TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS templates(id TEXT PRIMARY KEY,name TEXT NOT NULL,content TEXT NOT NULL);
 UPDATE drafts SET state='uncertain',error='A draft operation was interrupted. Check the recorded remote identity before retrying.' WHERE state='creating';
 UPDATE drafts SET state='partial',error='An upload was interrupted. Review the draft before resuming.' WHERE state='uploading';`);
 const running=new Map(),locks=new Set();let closed=false;
 const resourceLibrary=createStudioResourceLibrary({db,civitai,tokenProvider,draftResources:()=>db.prepare('SELECT payload FROM drafts ORDER BY updated DESC').all().flatMap(row=>(json(row.payload).images||[]).flatMap(image=>image.resources||[]))});
 const assetDto=r=>({id:r.id,name:r.name,mime:r.mime,size:r.size,digest:r.digest});
 function load(draftId){const row=db.prepare('SELECT * FROM drafts WHERE id=?').get(draftId);if(!row)throw fail(404,'The Studio draft was not found.');return{...json(row.payload),id:row.id,kind:row.kind,title:row.title,revision:row.revision,updatedAt:row.updated,state:row.state,error:row.error};}
 function save(draft,{bump=false}={}){if(closed)return;draft.updatedAt=stamp();if(bump)draft.revision++;db.prepare('INSERT INTO drafts VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,payload=excluded.payload,revision=excluded.revision,updated=excluded.updated,state=excluded.state,error=excluded.error').run(draft.id,draft.kind,draft.title,JSON.stringify(draft),draft.revision,draft.updatedAt,draft.state,draft.error||'');if(bump)db.prepare('DELETE FROM reviews WHERE draft_id=?').run(draft.id);if(['uploading','creating','partial','submitted','uncertain'].includes(draft.state))onActivity({kind:'studio',data:activityDraft(draft)});}
 function activityDraft(d){const{id,kind,title,state,error,createdAt,updatedAt,submissionId,submissionStartedAt,remote}=d;return{id,kind,title,state,error,createdAt,updatedAt,submissionId,submissionStartedAt,remote};}
 function publicDraft(draft){return{...draft,attachments:db.prepare('SELECT * FROM assets WHERE draft_id=? ORDER BY rowid').all(draft.id).map(assetDto),previewHtml:draft.kind==='article'?renderStudioMarkdown(draft.content,{imageUrl:imageId=>draft.images.some(i=>i.galleryId===imageId)?`/api/gallery/images/${encodeURIComponent(imageId)}/file`:null}):''};}
 function editable(draft){if(running.has(draft.id)||['uploading','creating','uncertain','partial'].includes(draft.state))throw fail(409,'This draft has a pending remote operation. Resolve or resume it before editing.');if(draft.kind==='images'&&draft.remote?.id)throw fail(409,'This image post already exists remotely. Duplicate it to prepare a separate local draft.');}
 async function snapshot(galleryId){const gallery=galleryProvider();if(!gallery)throw fail(503,'Gallery is unavailable.');const detail=await gallery.detail(text(galleryId,180,'Gallery ID'));if(detail.mediaType==='video')throw fail(400,'This Studio draft accepts images. Video publishing is not supported yet.');const meta=detail.metadata||{},raw={};for(const[k,v]of Object.entries(detail.originalMetadata?.raw||{})){let parsed;try{parsed=JSON.parse(v);}catch{continue;}if(['metadata','civitai','meta'].includes(k.toLowerCase())&&parsed&&typeof parsed==='object'&&!Array.isArray(parsed))Object.assign(raw,safeMetadata(parsed));}
  for(const p of meta.parameters||[])raw[{'Steps':'steps','Seed':'seed','CFG':'cfgScale','Sampler':'sampler','Scheduler':'scheduler','Denoise':'denoise','Clip skip':'clipSkip','Size':'Size'}[p.label]||p.label]=p.value;
  const references=meta.references||[],resources=resourceSnapshot(detail);
  return{galleryId:detail.id,name:detail.file,width:detail.width,height:detail.height,size:detail.size,modified:detail.modified,positive:meta.positive||'',negative:meta.negative||'',hideMeta:false,meta:raw,resources,references:safeMetadata(references),upload:null,hideApplied:false,resourcesApplied:[]};
 }
 async function create(body={}){if(db.prepare('SELECT COUNT(*) AS n FROM drafts').get().n>=128)throw fail(400,'The local Studio draft limit is 128.');const draft={id:'studio_'+randomUUID(),kind:body.kind==='article'?'article':'images',title:typeof body.title==='string'?body.title.slice(0,100):'',detail:'',content:'',tags:[],rating:'PG',category:null,coverId:'',modelVersionId:null,images:[],remote:null,uploads:{},state:'local',revision:1,error:'',createdAt:stamp()};
  if(body.content!==undefined)draft.content=text(body.content,MiB,'Article body');
  if(body.template){const template=STUDIO_TEMPLATES.find(t=>t.id===body.template)||db.prepare('SELECT * FROM templates WHERE id=?').get(body.template);if(template)draft.content=template.content;}
  if(body.imageIds!==undefined){for(const imageId of selectedGalleryIds(body.imageIds,draft))draft.images.push(await snapshot(imageId));}save(draft);return publicDraft(draft);
 }
 function normalizePatch(draft,body){
  if(body.revision!==draft.revision)throw fail(409,'This draft changed. Reload before saving.');editable(draft);
  if(body.title!==undefined)draft.title=text(body.title,draft.kind==='article'?100:200,'Title');
  if(body.detail!==undefined)draft.detail=text(body.detail,32768,'Post description');
  if(body.content!==undefined)draft.content=text(body.content,MiB,'Article body');
  if(body.tags!==undefined)draft.tags=tags(body.tags,draft.kind==='article'?100:5);
  if(body.rating!==undefined){if(!RATINGS[body.rating])throw fail(400,'Choose a supported article rating.');draft.rating=body.rating;}
  if(body.modelVersionId!==undefined)draft.modelVersionId=id(body.modelVersionId);
  if(body.coverId!==undefined){if(body.coverId&&!draft.images.some(i=>i.galleryId===body.coverId))throw fail(400,'The cover must be an image attached to this draft.');draft.coverId=body.coverId;}
  if(body.category!==undefined){const categories=json(db.prepare("SELECT value FROM settings WHERE key='categories'").get()?.value,[]),unchanged=!!draft.category&&body.category?.id===draft.category.id&&body.category?.name===draft.category.name;if(body.category!==null&&!unchanged&&!categories.some(c=>c.id===body.category.id&&c.name===body.category.name))throw fail(400,'Choose a category from the refreshed Civitai list.');draft.category=body.category;}
  if(body.images!==undefined){if(!Array.isArray(body.images)||body.images.length>imageLimit(draft)||new Set(body.images.map(i=>i.galleryId)).size!==body.images.length)throw fail(400,'Image ordering is invalid.');draft.images=body.images.map(value=>{const image=draft.images.find(i=>i.galleryId===value.galleryId);if(!image)throw fail(400,'Add Gallery images before editing them.');const out={...image};for(const k of ['positive','negative'])if(value[k]!==undefined)out[k]=text(value[k],32768,'Prompt');if(value.hideMeta!==undefined){if(typeof value.hideMeta!=='boolean')throw fail(400,'Metadata visibility must be true or false.');out.hideMeta=value.hideMeta;}
    if(value.meta!==undefined){if(!value.meta||typeof value.meta!=='object'||Array.isArray(value.meta)||JSON.stringify(value.meta).length>256*1024)throw fail(400,'Generation metadata must be a bounded JSON object.');out.meta=safeMetadata(value.meta);}
    if(value.resources!==undefined){if(!Array.isArray(value.resources)||value.resources.length>20)throw fail(400,'An image can include at most 20 resources.');out.resources=value.resources.map(r=>{const weight=r.weight===undefined||r.weight===null?null:Number(r.weight);if(weight!==null&&(!Number.isFinite(weight)||Math.abs(weight)>100))throw fail(400,'Resource weight is invalid.');if(r.included!==undefined&&typeof r.included!=='boolean')throw fail(400,'Resource inclusion must be true or false.');return{versionId:id(r.versionId,false),type:typeof r.type==='string'?r.type.slice(0,64):'',weight,included:r.included!==false,name:typeof r.name==='string'?text(r.name,512,'Model name'):'',versionName:typeof r.versionName==='string'?text(r.versionName,512,'Version name'):''};});if(new Set(out.resources.map(r=>r.versionId)).size!==out.resources.length)throw fail(400,'This model version is already included in the image resources.');}
    return out;});if(draft.coverId&&!draft.images.some(i=>i.galleryId===draft.coverId))draft.coverId='';}
  draft.state='local';draft.error='';return draft;
 }
 async function setArticleCover(draft,body){
  editable(draft);if(draft.kind!=='article')throw fail(400,'Cover selection belongs to article drafts.');if(body.revision!==draft.revision)throw fail(409,'Reload the draft before changing the cover.');
  const imageId=text(body.imageId,180,'Cover image ID');if(imageId===draft.coverId)return publicDraft(draft);
  const bodyIds=new Set(studioMarkdownImageIds(draft.content)),previousCover=draft.coverId;
  // Only remove a snapshot that this dedicated cover action introduced. Legacy
  // staged images and images referenced in the article remain available.
  const images=draft.images.filter(image=>!(image.galleryId===previousCover&&draft.coverOnlyImageId===previousCover&&!bodyIds.has(previousCover)));
  const isNew=!!imageId&&!images.some(image=>image.galleryId===imageId);
  if(isNew&&images.length>=imageLimit(draft))throw fail(400,`An article can contain up to ${imageLimit(draft)} distinct Gallery images including its cover.`);
  if(isNew)images.push(await snapshot(imageId));
  draft.images=images;draft.coverId=imageId;draft.coverOnlyImageId=isNew?imageId:'';draft.state='local';draft.error='';save(draft,{bump:true});return publicDraft(draft);
 }
 async function readGallery(image){const gallery=galleryProvider();if(!gallery)throw fail(503,'Gallery is unavailable.');const result=await gallery.handle({method:'GET',path:`/api/gallery/images/${encodeURIComponent(image.galleryId)}/file`});const file=result.file;
  try{const stat=await file.handle.stat();if(!stat.size||stat.size>50*MiB)throw fail(400,'Studio images must be between 1 byte and 50 MiB.');const bytes=Buffer.alloc(stat.size);const read=await file.handle.read(bytes,0,bytes.length,0);const after=await file.handle.stat();if(read.bytesRead!==bytes.length||after.size!==stat.size||after.mtimeMs!==stat.mtimeMs||after.ctimeMs!==stat.ctimeMs)throw fail(409,'The Gallery image changed while reading.');return{bytes,mime:file.mime,digest:hash(bytes)};}finally{await file.handle.close();}
 }
 async function readAttachment(asset){if(!/^attachment_[\da-f-]+$/.test(asset.id)||asset.filename!==asset.id)throw fail(403,'Invalid staged attachment identity.');const full=path.join(mediaDir,asset.filename),before=await fs.lstat(full);if(before.isSymbolicLink()||!before.isFile()||before.size!==asset.size)throw fail(409,'The staged attachment changed.');const handle=await fs.open(full,constants.O_RDONLY|(constants.O_NOFOLLOW||0));try{const bytes=await handle.readFile();if(bytes.length!==asset.size||hash(bytes)!==asset.digest)throw fail(409,'The staged attachment changed.');return bytes;}finally{await handle.close();}}
 function imagesNeeded(draft){if(draft.kind==='images')return draft.images;const ids=new Set(studioMarkdownImageIds(draft.content));if(draft.coverId)ids.add(draft.coverId);if([...ids].some(gid=>!draft.images.some(i=>i.galleryId===gid)))throw fail(400,'The article refers to an image that is not attached.');return draft.images.filter(i=>ids.has(i.galleryId));}
 async function fingerprints(draft){const values=[];for(const image of imagesNeeded(draft)){const file=await readGallery(image);values.push([image.galleryId,file.digest]);}for(const attachment of db.prepare('SELECT * FROM assets WHERE draft_id=? ORDER BY id').all(draft.id)){await readAttachment(attachment);values.push([attachment.id,attachment.digest]);}return{values,digest:hash(JSON.stringify(values))};}
 function validateReady(draft){if(draft.state==='uncertain')throw fail(409,'The previous create result is uncertain. Record and verify the remote draft ID before retrying.');if(draft.kind==='images'&&!draft.images.length)throw fail(400,'Add at least one Gallery image.');if(draft.kind==='article'&&(!draft.title.trim()||!draft.content.trim()))throw fail(400,'An article needs a title and body.');if(draft.kind==='images'&&draft.state==='submitted')throw fail(409,'This post has already been created.');}
 async function review(draft){validateReady(draft);if(running.has(draft.id))throw fail(409,'The draft is busy.');const fingerprint=await fingerprints(draft),nonce=randomBytes(24).toString('hex');db.prepare('DELETE FROM reviews WHERE draft_id=?').run(draft.id);db.prepare('INSERT INTO reviews VALUES(?,?,?,?,?)').run(nonce,draft.id,draft.revision,Date.now()+10*60*1000,fingerprint.digest);return{nonce,revision:draft.revision,expiresAt:new Date(Date.now()+10*60*1000).toISOString(),kind:draft.kind,title:draft.title,destination:'Civitai unpublished draft',publish:false,images:imagesNeeded(draft).map(i=>({galleryId:i.galleryId,name:i.name,size:i.size,positive:i.positive,negative:i.negative,hideMeta:i.hideMeta,resources:includedResources(i),meta:metaForImage(i)})),attachments:db.prepare('SELECT * FROM assets WHERE draft_id=?').all(draft.id).map(assetDto),content:draft.content,tags:draft.tags,existingRemote:draft.remote};}
 async function trpc(procedure,payload){return parsedTrpc(await client.request('/api/trpc/'+procedure,{method:'POST',body:{json:payload}}));}
 async function put(url,bytes,mime){const response=await fetchImpl(url.href,{method:'PUT',body:bytes,headers:{'Content-Type':mime,'Content-Length':String(bytes.length)},redirect:'error',signal:AbortSignal.timeout(120000)});await response.body?.cancel();if(!response.ok)throw fail(502,'Civitai storage rejected the upload.');return response.headers;}
 async function uploadImage(draft,image,expectedDigest){const file=await readGallery(image);if(file.digest!==expectedDigest)throw fail(409,'The selected image changed after review.');if(image.upload?.digest===file.digest&&UUID.test(image.upload.uuid))return;
  const presign=await client.request('/api/v1/image-upload',{method:'POST',body:{}});if(!UUID.test(presign.id||''))throw fail(502,'Civitai returned an invalid image upload identity.');const upload=validateStudioUploadUrl(presign.uploadURL);await put(upload,file.bytes,file.mime);image.upload={uuid:presign.id.toLowerCase(),digest:file.digest,uploadedAt:stamp()};save(draft);
 }
 async function finishAttachment(draft,asset,checkpoint){
  const complete=await client.request('/api/upload/complete',{method:'POST',body:{...checkpoint.session,parts:checkpoint.parts}});
  if(complete!==null&&(typeof complete!=='string'||attachmentLocation(complete).location!==checkpoint.location))throw fail(502,'Civitai did not confirm attachment completion.');
  const result={name:asset.name,url:checkpoint.location,sizeKB:asset.size/1024};draft.uploads[asset.id]={digest:asset.digest,result};save(draft);return result;
 }
 async function uploadAttachment(draft,asset){const existing=draft.uploads[asset.id];if(existing?.digest===asset.digest&&existing.result)return existing.result;if(existing?.digest===asset.digest&&existing.completing)return finishAttachment(draft,asset,existing);const bytes=await readAttachment(asset);const raw=await client.request('/api/upload',{method:'POST',body:{filename:encodeURIComponent(asset.name),type:'default',size:bytes.length,mimeType:asset.mime}});if(!BUCKETS.has(raw.bucket)||raw.backend!=='default'||typeof raw.key!=='string'||typeof raw.uploadId!=='string')throw fail(502,'Civitai returned an invalid attachment session.');const chunk=raw.chunkSize||25*MiB,count=Math.ceil(bytes.length/chunk);if(!Number.isInteger(chunk)||chunk<5*MiB||chunk>30*MiB||!Array.isArray(raw.urls)||raw.urls.length!==count)throw fail(502,'Invalid attachment upload parts.');const parts=[];let location='';
  for(let n=0;n<count;n++){const entry=raw.urls[n];if(entry.partNumber!==n+1)throw fail(502,'Invalid attachment part order.');const info=attachmentLocation(entry.url,true),url=validateStudioUploadUrl(entry.url,{attachment:true});if(info.bucket!==raw.bucket||info.key!==raw.key||url.searchParams.get('uploadId')!==raw.uploadId||url.searchParams.get('partNumber')!==String(n+1)||url.searchParams.get('X-Amz-Algorithm')!=='AWS4-HMAC-SHA256'||!/^\w{64}$/.test(url.searchParams.get('X-Amz-Signature')||''))throw fail(502,'Attachment storage identity does not match its session.');if(location&&location!==info.location)throw fail(502,'Attachment part locations disagree.');location=info.location;const headers=await put(url,bytes.subarray(n*chunk,(n+1)*chunk),'application/octet-stream'),etag=headers.get('etag');if(!etag||etag.length>256||/[\r\n]/.test(etag))throw fail(502,'Storage did not confirm the attachment part.');parts.push({ETag:etag,PartNumber:n+1});}
  draft.uploads[asset.id]={digest:asset.digest,completing:true,session:{bucket:raw.bucket,key:raw.key,uploadId:raw.uploadId,backend:'default',type:'default'},parts,location};save(draft);
  return finishAttachment(draft,asset,draft.uploads[asset.id]);
 }
 function postPayload(draft){return{title:draft.title,detail:draft.detail,tags:draft.tags,publish:false,...(draft.modelVersionId?{modelVersionId:draft.modelVersionId}:{}),images:draft.images.map((image,index)=>({url:image.upload.uuid,index,type:'image',...(image.width?{width:image.width}:{}),...(image.height?{height:image.height}:{}),meta:metaForImage(image)}))};}
 function articlePayload(draft,attachments){const cover=draft.images.find(i=>i.galleryId===draft.coverId);return{...(draft.remote?.id?{id:draft.remote.id}:{}),title:draft.title,content:renderStudioMarkdown(draft.content,{imageUrl:imageId=>{const image=draft.images.find(i=>i.galleryId===imageId);return image?.upload?.uuid?`https://image.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/${image.upload.uuid}/original=true/${encodeURIComponent(image.name)}`:null;}}),coverImage:cover?{url:cover.upload.uuid,width:cover.width||1024,height:cover.height||576,hash:null,name:cover.name,meta:null,type:'image'}:null,tags:[...draft.tags.filter(t=>t!==draft.category?.name).map(name=>({name})),...(draft.category?[draft.category]:[])],userNsfwLevel:RATINGS[draft.rating],status:'Draft',attachments};}
 async function submit(draft,body){
  validateReady(draft);if(running.has(draft.id))throw fail(409,'The draft is already being submitted.');const reviewRow=db.prepare('SELECT * FROM reviews WHERE nonce=? AND draft_id=?').get(String(body.nonce||''),draft.id);if(!reviewRow||reviewRow.revision!==draft.revision||body.revision!==draft.revision||reviewRow.expires<Date.now())throw fail(409,'Review this exact draft again before submitting.');const token=await tokenProvider();if(!token)throw fail(401,'Configure a Civitai API key before submitting a draft.');const fingerprint=await fingerprints(draft);if(fingerprint.digest!==reviewRow.fingerprint)throw fail(409,'The selected files changed after review. Review again.');db.prepare('DELETE FROM reviews WHERE draft_id=?').run(draft.id);
  draft.submissionId=randomUUID();draft.submissionStartedAt=stamp();
  const work=(async()=>{draft.error='';draft.state='uploading';save(draft);try{
    for(const image of imagesNeeded(draft))await uploadImage(draft,image,new Map(fingerprint.values).get(image.galleryId));
    const attachments=[];for(const asset of db.prepare('SELECT * FROM assets WHERE draft_id=? ORDER BY rowid').all(draft.id))attachments.push(await uploadAttachment(draft,asset));
    if(!draft.remote?.id||draft.kind==='article'){
      draft.state='creating';save(draft);const raw=await trpc(draft.kind==='article'?'article.upsert':'post.createWithImages',draft.kind==='article'?articlePayload(draft,attachments):postPayload(draft));
      if(draft.kind==='article'){const remoteId=id(typeof raw==='number'?raw:raw?.id,false);if(raw?.status&&raw.status!=='Draft'||draft.remote?.id&&draft.remote.id!==remoteId)throw fail(502,'Civitai returned an unexpected article state.');draft.remote={id:remoteId,url:`https://civitai.com/articles/${remoteId}`,status:'Draft'};}
      else{const remoteId=id(raw?.id,false);if(raw.publishedAt!=null||raw.published===true||!Array.isArray(raw.imageIds)||raw.imageIds.length!==draft.images.length||new Set(raw.imageIds).size!==raw.imageIds.length)throw fail(502,'Civitai did not confirm the exact unpublished image post.');draft.remote={id:remoteId,imageIds:raw.imageIds.map(v=>id(v,false)),url:`https://civitai.com/posts/${remoteId}`,published:false};}
      draft.state='partial';save(draft);
    }
    if(draft.kind==='images')for(let index=0;index<draft.images.length;index++){const image=draft.images[index],remoteId=draft.remote.imageIds[index];if(image.hideMeta&&!image.hideApplied){await trpc('post.updateImage',{id:remoteId,hideMeta:true});image.hideApplied=true;save(draft);}for(const resource of includedResources(image))if(!image.resourcesApplied.includes(resource.versionId)){const result=await trpc('post.addResourceToImage',{id:[remoteId],modelVersionId:resource.versionId});if(!Array.isArray(result))throw fail(502,'Civitai did not confirm the image resource.');image.resourcesApplied.push(resource.versionId);save(draft);}}
    draft.state='submitted';draft.error='';save(draft);return publicDraft(draft);
   }catch(e){draft.state=draft.state==='creating'?'uncertain':'partial';draft.error=e.message||'The draft operation failed.';save(draft);throw Object.assign(fail(e.statusCode||502,draft.error),{draft:publicDraft(draft)});}finally{running.delete(draft.id);}
  })();running.set(draft.id,work);return work;
 }
 async function dispatch({method,path:route,query={},body={}}){if(!/^\/api\/civitai\/studio(?:\/|$)/.test(route))return null;if(closed)throw fail(503,'Studio is closed.');body=body||{};
  const resources=await resourceLibrary.handle({method,path:route,query,body});if(resources)return resources;
  if(route==='/api/civitai/studio/drafts'){
   if(method==='GET')return{data:{items:db.prepare('SELECT id FROM drafts ORDER BY updated DESC').all().map(r=>{const d=load(r.id);return{id:d.id,kind:d.kind,title:d.title,revision:d.revision,state:d.state,error:d.error,updatedAt:d.updatedAt,imageCount:d.images.length,remote:d.remote};})}};
   if(method==='POST')return{status:201,data:await create(body)};
  }
  let match=route.match(/^\/api\/civitai\/studio\/drafts\/([^/]+)(\/images|\/cover|\/attachments|\/review|\/submit|\/duplicate|\/recover|\/export)?$/);
  if(match){let d=load(match[1]);const action=match[2]||'';
   if(method==='GET'&&!action)return{data:publicDraft(d)};
   if(method==='POST'&&!action){d=normalizePatch(d,body);save(d,{bump:true});return{data:publicDraft(d)};}
   if(method==='DELETE'&&!action){if(running.has(d.id)||['uncertain','partial'].includes(d.state))throw fail(409,'Resolve the pending remote operation before removing its local record.');db.prepare('DELETE FROM drafts WHERE id=?').run(d.id);db.prepare('DELETE FROM reviews WHERE draft_id=?').run(d.id);return{data:{removed:true}};}
   if(method==='POST'&&action==='/images'){editable(d);if(body.revision!==d.revision)throw fail(409,'Reload the draft before adding images.');const ids=selectedGalleryIds(body.imageIds,d),added=ids.filter(gid=>!d.images.some(i=>i.galleryId===gid));if(!ids.length||added.length+d.images.length>imageLimit(d))throw fail(400,`This ${d.kind==='article'?'article':'image post'} can contain up to ${imageLimit(d)} distinct Gallery images.`);for(const gid of added)d.images.push(await snapshot(gid));save(d,{bump:true});return{data:publicDraft(d)};}
   if(method==='POST'&&action==='/cover')return{data:await setArticleCover(d,body)};
   if(method==='POST'&&action==='/attachments'){editable(d);if(d.kind!=='article')throw fail(400,'Attachments belong to article drafts.');if(body.revision!==d.revision)throw fail(409,'Reload the draft before adding an attachment.');if(db.prepare('SELECT COUNT(*) AS n FROM assets WHERE draft_id=?').get(d.id).n>=10)throw fail(400,'An article can contain at most 10 attachments.');const name=text(body.name,255,'Attachment filename');if(path.basename(name)!==name||name.includes('\\')||!ATTACHMENT_MIME[path.extname(name).toLowerCase()])throw fail(400,'Choose a PDF, ZIP, JSON, YAML, TXT, Markdown or Python attachment.');if(typeof body.base64!=='string'||body.base64.length>40*MiB||!/^[A-Za-z0-9+/]*={0,2}$/.test(body.base64))throw fail(400,'The attachment encoding is invalid.');const bytes=Buffer.from(body.base64,'base64');if(!bytes.length||bytes.length>30*MiB||bytes.toString('base64')!==body.base64)throw fail(400,'Attachments must be between 1 byte and 30 MiB.');const aid='attachment_'+randomUUID(),digest=hash(bytes);await fs.writeFile(path.join(mediaDir,aid),bytes,{flag:'wx'});db.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').run(aid,d.id,name,ATTACHMENT_MIME[path.extname(name).toLowerCase()],bytes.length,digest,aid);save(d,{bump:true});return{status:201,data:publicDraft(d)};}
   if(method==='POST'&&action==='/review')return{data:await review(d)};
   if(method==='POST'&&action==='/submit')return{data:await submit(d,body)};
   if(method==='POST'&&action==='/duplicate'){const fresh=await create({kind:d.kind,title:d.title});const next=load(fresh.id);Object.assign(next,{title:d.title,detail:d.detail,content:d.content,tags:d.tags,rating:d.rating,category:d.category,coverId:d.coverId,modelVersionId:d.modelVersionId,images:d.images.map(i=>({...i,upload:null,hideApplied:false,resourcesApplied:[]}))});for(const asset of db.prepare('SELECT * FROM assets WHERE draft_id=?').all(d.id)){const bytes=await readAttachment(asset),aid='attachment_'+randomUUID();await fs.writeFile(path.join(mediaDir,aid),bytes,{flag:'wx'});db.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').run(aid,next.id,asset.name,asset.mime,asset.size,asset.digest,aid);}save(next);return{status:201,data:publicDraft(next)};}
   if(method==='GET'&&action==='/export')return{data:{format:'awiw-web-studio-v1',kind:d.kind,title:d.title,detail:d.detail,content:d.content,tags:d.tags,rating:d.rating,images:d.images.map(({galleryId,name,positive,negative,hideMeta,meta,resources})=>({galleryId,name,positive,negative,hideMeta,meta,resources})),coverId:d.coverId,category:d.category,modelVersionId:d.modelVersionId}};
   if(method==='POST'&&action==='/recover'){if(d.state!=='uncertain')throw fail(409,'This draft does not need identity recovery.');const remoteId=id(body.remoteId,false);const raw=parsedTrpc(await client.request(`/api/trpc/${d.kind==='article'?'article.getById':'post.get'}?input=`+encodeURIComponent(JSON.stringify({json:{id:remoteId}}))));if(raw?.id!==remoteId||d.kind==='article'&&raw.status!=='Draft'||d.kind==='images'&&raw.publishedAt!=null)throw fail(409,'The returned object is not the expected unpublished draft.');if(raw.title!==d.title)throw fail(409,'The remote draft title differs from this local draft.');if(d.kind==='images'){const remoteImages=Array.isArray(raw.images)?raw.images:[];if(remoteImages.length!==d.images.length||remoteImages.some((image,n)=>image.url!==d.images[n].upload?.uuid))throw fail(409,'The remote images do not match the recorded uploads.');d.remote={id:remoteId,imageIds:remoteImages.map(i=>id(i.id,false)),url:`https://civitai.com/posts/${remoteId}`,published:false};}else d.remote={id:remoteId,url:`https://civitai.com/articles/${remoteId}`,status:'Draft'};d.state='partial';d.error='';save(d);return{data:publicDraft(d)};}
  }
  match=route.match(/^\/api\/civitai\/studio\/assets\/([^/]+)$/);
  if(match){const asset=db.prepare('SELECT * FROM assets WHERE id=?').get(match[1]);if(!asset)throw fail(404,'The staged attachment was not found.');if(method==='DELETE'){const d=load(asset.draft_id);editable(d);db.prepare('DELETE FROM assets WHERE id=?').run(asset.id);save(d,{bump:true});return{data:publicDraft(d)};}if(method==='GET'){await readAttachment(asset);return{file:{handle:await fs.open(path.join(mediaDir,asset.filename),'r'),mime:asset.mime,size:asset.size}};}}
  if(route==='/api/civitai/studio/categories'){
   if(method==='GET')return{data:{items:json(db.prepare("SELECT value FROM settings WHERE key='categories'").get()?.value,[])}};
   if(method==='POST'){const data=parsedTrpc(await client.request('/api/trpc/tag.getAll?input='+encodeURIComponent(JSON.stringify({json:{categories:true,entityType:['Article'],unlisted:false,limit:100}}))));const items=categoryItems(data);db.prepare("INSERT OR REPLACE INTO settings VALUES('categories',?)").run(JSON.stringify(items));return{data:{items}};}
  }
  if(route==='/api/civitai/studio/templates'){
   if(method==='GET')return{data:{items:[...STUDIO_TEMPLATES,...db.prepare('SELECT * FROM templates ORDER BY name').all()]}};
   if(method==='POST'){const template={id:'template_'+randomUUID(),name:text(body.name,100,'Template name').trim(),content:text(body.content,MiB,'Template body')};if(!template.name)throw fail(400,'Enter a template name.');db.prepare('INSERT INTO templates VALUES(?,?,?)').run(template.id,template.name,template.content);return{status:201,data:template};}
  }
  if(route==='/api/civitai/studio/import'&&method==='POST'){const value=body.document;if(value?.format!=='awiw-web-studio-v1')throw fail(400,'Choose an AWIW WEB Studio export.');const created=await create({kind:value.kind,title:value.title,content:value.content||'',imageIds:(value.images||[]).map(i=>i.galleryId)});const d=load(created.id);normalizePatch(d,{...value,revision:d.revision,category:null});save(d,{bump:true});return{status:201,data:publicDraft(d)};}
  throw fail(405,'This Studio action is not supported.');
 }
 async function handle(request){
  const draftId=request.path.match(/^\/api\/civitai\/studio\/drafts\/([^/]+)/)?.[1];
  const assetId=request.path.match(/^\/api\/civitai\/studio\/assets\/([^/]+)/)?.[1];
  const lockId=draftId||(assetId?db.prepare('SELECT draft_id FROM assets WHERE id=?').get(assetId)?.draft_id:null);
  if(!lockId||!['POST','DELETE'].includes(request.method))return dispatch(request);
  if(locks.has(lockId))throw fail(409,'Another operation is using this draft. Wait for it to finish.');locks.add(lockId);
  try{return await dispatch(request);}finally{locks.delete(lockId);}
 }
 return{activityDrafts:()=>db.prepare('SELECT id FROM drafts WHERE state IN (?,?,?,?,?)').all('uploading','creating','partial','submitted','uncertain').map(r=>activityDraft(load(r.id))),handle,async close(){await Promise.allSettled([...running.values()]);closed=true;db.close();}};
}
