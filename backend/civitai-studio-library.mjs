import { DatabaseSync } from 'node:sqlite';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { renderStudioMarkdown, studioMarkdownImageIds, STUDIO_TEMPLATES } from '../shared/studio-markdown.js';
import { MiB, RATINGS, ATTACHMENT_MIME, VIDEO_MIME, VIDEO_LIMITS, fail, json, stamp, hash, text, id, tags, imageLimit, selectedGalleryIds, resourceSnapshot, safeMetadata } from './civitai-studio-validation.mjs';
import { studioImageEditingPatch } from './civitai-studio-image-editing.mjs';
import { validateStudioPortableDocument, studioPortableExport } from './civitai-studio-portable.mjs';
import { studioEditingFields } from './civitai-studio-editing-input.mjs';
import { studioReferenceSnapshot } from './civitai-studio-reference-evidence.mjs';
// A person's own drafts (one row each in the Studio database): roomy, refused with a message when full (it was 128).
const DRAFT_LIMIT = 10000;

// SQLite commits publish complete local edits. File preparation is finished
// before the transaction, so a failed import or copy leaves no partial draft.
export async function createStudioDraftLibrary({dataDir,galleryProvider,isBusy=()=>false,onActivity=()=>{}}) {
 await fs.mkdir(dataDir,{recursive:true});
 const mediaDir=path.join(dataDir,'studio-attachments');await fs.mkdir(mediaDir,{recursive:true});
 const db=new DatabaseSync(path.join(dataDir,'studio.sqlite3'));
try{db.exec(`PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS drafts(id TEXT PRIMARY KEY,kind TEXT NOT NULL,title TEXT NOT NULL,payload TEXT NOT NULL,revision INTEGER NOT NULL,updated TEXT NOT NULL,state TEXT NOT NULL,error TEXT NOT NULL DEFAULT '');
 CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY,draft_id TEXT NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,name TEXT NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,digest TEXT NOT NULL,filename TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS reviews(nonce TEXT PRIMARY KEY,draft_id TEXT NOT NULL,revision INTEGER NOT NULL,expires INTEGER NOT NULL,fingerprint TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS templates(id TEXT PRIMARY KEY,name TEXT NOT NULL,content TEXT NOT NULL);
 UPDATE drafts SET state='uncertain',error='A draft operation was interrupted. Check the recorded remote identity before retrying.' WHERE state='creating';
 UPDATE drafts SET state='partial',error='An upload was interrupted. Review the draft before resuming.' WHERE state='uploading';`);}catch(error){db.close();throw error;}
 let closed=false,sequence=0,transactionDepth=0,events=[];
 const assetDto=row=>({id:row.id,name:row.name,mime:row.mime,size:row.size,digest:row.digest});
 function transaction(work){
  if(closed)throw fail(503,'Studio is closed.');
  const checkpoint='studio_edit_'+(++sequence),parentEvents=events;events=[];
  db.exec('SAVEPOINT '+checkpoint);
  transactionDepth++;
  try{
   const result=work();db.exec('RELEASE '+checkpoint);
   const committed=events;events=parentEvents;
   if(--transactionDepth)events.push(...committed);
   else for(const event of committed){try{Promise.resolve(onActivity(event)).catch(()=>{});}catch{/* Observers cannot undo a committed edit. */}}
   return result;
  }catch(error){db.exec('ROLLBACK TO '+checkpoint);db.exec('RELEASE '+checkpoint);events=parentEvents;transactionDepth--;throw error;}
 }
 function load(draftId){
  text(draftId,180,'Studio draft ID');
  const row=db.prepare('SELECT * FROM drafts WHERE id=?').get(draftId);
  if(!row)throw fail(404,'The Studio draft was not found.');
  const kept=json(row.payload);
  // A draft made before a person could choose: what already went up went as the file it was, workflow and all; what has not goes the usual way.
  if(kept.sendJpg===undefined){const went=Boolean(kept.remote?.id||kept.images?.some(image=>image.upload));kept.sendJpg=!went;kept.sendWorkflow=went;}
  return {...kept,id:row.id,kind:row.kind,title:row.title,revision:row.revision,updatedAt:row.updated,state:row.state,error:row.error};
 }
 function activityDraft(draft){const {id,kind,title,state,error,createdAt,updatedAt,submissionId,submissionStartedAt,remote}=draft;const videos=(draft.images||[]).filter(image=>image.mediaType==='video').length;return {id,kind,title,state,error,createdAt,updatedAt,submissionId,submissionStartedAt,remote,videos,pictures:(draft.images||[]).length-videos};}
 function save(draft,{bump=false}={}){
  return transaction(()=>{
   if(bump&&(!Number.isSafeInteger(draft.revision)||draft.revision>=Number.MAX_SAFE_INTEGER))throw fail(409,'This draft revision cannot be incremented. Duplicate it before editing.');
   if(!db.prepare('SELECT 1 FROM drafts WHERE id=?').get(draft.id)&&db.prepare('SELECT COUNT(*) AS n FROM drafts').get().n>=DRAFT_LIMIT)throw fail(400,`The local Studio keeps at most ${DRAFT_LIMIT} drafts. Delete some before adding more.`);
   const next={...draft,revision:draft.revision+(bump?1:0),updatedAt:stamp()};
   db.prepare('INSERT INTO drafts VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,payload=excluded.payload,revision=excluded.revision,updated=excluded.updated,state=excluded.state,error=excluded.error').run(next.id,next.kind,next.title,JSON.stringify(next),next.revision,next.updatedAt,next.state,next.error||'');
   if(bump)db.prepare('DELETE FROM reviews WHERE draft_id=?').run(next.id);
   Object.assign(draft,next);
   if(['uploading','creating','partial','submitted','uncertain'].includes(draft.state))events.push({kind:'studio',data:activityDraft(draft)});
  });
 }
 function publicDraft(draft,{preview=true}={}){const {submissionReview,...visible}=draft;return {...visible,attachments:db.prepare('SELECT * FROM assets WHERE draft_id=? ORDER BY rowid').all(draft.id).map(assetDto),...(preview?{previewHtml:draft.kind==='article'?renderStudioMarkdown(draft.content,{imageUrl:imageId=>draft.images.some(image=>image.galleryId===imageId)?`/api/gallery/images/${encodeURIComponent(imageId)}/file`:null}):''}:{})};}
 function editable(draft){
  if(isBusy(draft.id)||['uploading','creating','uncertain','partial'].includes(draft.state))throw fail(409,'This draft has a pending remote operation. Resolve or resume it before editing.');
  if(draft.kind==='images'&&draft.remote?.id)throw fail(409,'This image post already exists remotely. Duplicate it to prepare a separate local draft.');
 }
 async function snapshot(galleryId,kind='images'){const gallery=galleryProvider();if(!gallery)throw fail(503,'Gallery is unavailable.');const detail=await gallery.detail(text(galleryId,180,'Gallery ID'));const video=detail.mediaType==='video';
  if(video){if(kind!=='images')throw fail(400,'An article takes pictures only. Videos go into an image post.');const mime=VIDEO_MIME[String(detail.format||'').toLowerCase()];
   if(!mime)throw fail(400,'Civitai takes mp4 or webm videos.');if(!(detail.width>0&&detail.height>0))throw fail(400,'The video size is not known yet. Let the library finish reading it.');
   if(detail.width>VIDEO_LIMITS.side||detail.height>VIDEO_LIMITS.side)throw fail(400,`Civitai takes videos up to ${VIDEO_LIMITS.side} pixels on either side.`);
   if(Number(detail.duration)>VIDEO_LIMITS.seconds)throw fail(400,'Civitai takes videos up to 15 minutes long.');if(!(detail.size>0)||detail.size>VIDEO_LIMITS.bytes)throw fail(400,'Civitai takes videos up to 2047 MiB.');}
  else if(detail.mediaType&&detail.mediaType!=='image')throw fail(400,'This Studio draft accepts Gallery images and videos only.');const meta=detail.metadata||{},raw={};for(const[k,v]of Object.entries(detail.originalMetadata?.raw||{})){let parsed;try{parsed=JSON.parse(v);}catch{continue;}if(['metadata','civitai','meta'].includes(k.toLowerCase())&&parsed&&typeof parsed==='object'&&!Array.isArray(parsed))Object.assign(raw,safeMetadata(parsed));}
  const fields={'Steps':'steps','Seed':'seed','CFG':'cfgScale','Sampler':'sampler','Scheduler':'scheduler','Denoise':'denoise','Clip skip':'clipSkip','Size':'Size'};
  for(const parameter of meta.parameters||[]){if(typeof parameter.label!=='string'||parameter.label==='__proto__')continue;raw[Object.hasOwn(fields,parameter.label)?fields[parameter.label]:parameter.label]=parameter.value;}
  // What made it stays as it was written, but its size is the size of this file: a picture made larger afterwards is not the size it was first made at.
  if(detail.width>0&&detail.height>0){if('Size' in raw)raw.Size=`${detail.width}x${detail.height}`;for(const side of ['width','height'])if(side in raw)raw[side]=detail[side];}
  const references=studioReferenceSnapshot(detail).references,resources=resourceSnapshot(detail);
  return{galleryId:detail.id,name:detail.file,width:detail.width,height:detail.height,size:detail.size,modified:detail.modified,...(video?{mediaType:'video',mime:VIDEO_MIME[String(detail.format).toLowerCase()],duration:Math.round(Number(detail.duration||0)*1000)/1000,audio:detail.hasAudio===true}:{}),positive:meta.positive||'',negative:meta.negative||'',hideMeta:false,meta:raw,resources,references:safeMetadata(references),upload:null,hideApplied:false,resourcesApplied:[]};
 }
 // How pictures go up, as last chosen: a JPG without its workflow until something else is chosen. An article only ever shows the picture.
 const lastChoice=()=>({sendJpg:true,sendWorkflow:false,...json(db.prepare("SELECT value FROM settings WHERE key='sending'").get()?.value,{})});
 const sendChoice=kind=>{const last=lastChoice();return kind==='article'?{...last,sendWorkflow:false}:last;};
 async function stage(body={}){if(db.prepare('SELECT COUNT(*) AS n FROM drafts').get().n>=DRAFT_LIMIT)throw fail(400,`The local Studio keeps at most ${DRAFT_LIMIT} drafts. Delete some before adding more.`);const draft={id:'studio_'+randomUUID(),kind:body.kind==='article'?'article':'images',title:body.title===undefined?'':text(body.title,body.kind==='article'?100:200,'Title'),detail:'',content:'',tags:[],rating:'PG',category:null,coverId:'',modelVersionId:null,images:[],...sendChoice(body.kind),remote:null,uploads:{},state:'local',revision:1,error:'',createdAt:stamp()};
  if(body.content!==undefined)draft.content=text(body.content,MiB,'Article body');
  if(body.template){text(body.template,180,'Template ID');const template=STUDIO_TEMPLATES.find(t=>t.id===body.template)||db.prepare('SELECT * FROM templates WHERE id=?').get(body.template);if(template)draft.content=template.content;}
  if(body.imageIds!==undefined){for(const imageId of selectedGalleryIds(body.imageIds,draft))draft.images.push(await snapshot(imageId,draft.kind));}return draft;
 } function normalizePatch(draft,body){
  if(body.revision!==draft.revision)throw fail(409,'This draft changed. Reload before saving.');editable(draft);
  if(body.title!==undefined)draft.title=text(body.title,draft.kind==='article'?100:200,'Title');
  if(body.detail!==undefined)draft.detail=text(body.detail,32768,'Post description');
  if(body.content!==undefined)draft.content=text(body.content,MiB,'Article body');
  if(body.tags!==undefined)draft.tags=tags(body.tags,draft.kind==='article'?100:5);
  if(body.rating!==undefined){if(typeof body.rating!=='string'||!Object.hasOwn(RATINGS,body.rating))throw fail(400,'Choose a supported article rating.');draft.rating=body.rating;}
  if(body.modelVersionId!==undefined)draft.modelVersionId=id(body.modelVersionId);
  for(const key of ['sendJpg','sendWorkflow'])if(body[key]!==undefined){if(typeof body[key]!=='boolean')throw fail(400,'How pictures are sent must be true or false.');draft[key]=body[key];}
  if(body.coverId!==undefined){if(body.coverId&&!draft.images.some(i=>i.galleryId===body.coverId))throw fail(400,'The cover must be an image attached to this draft.');draft.coverId=body.coverId;}
  if(body.category!==undefined){const categories=json(db.prepare("SELECT value FROM settings WHERE key='categories'").get()?.value,[]),unchanged=!!draft.category&&body.category?.id===draft.category.id&&body.category?.name===draft.category.name;if(body.category!==null&&!unchanged&&!categories.some(c=>c.id===body.category.id&&c.name===body.category.name))throw fail(400,'Choose a category from the refreshed Civitai list.');draft.category=body.category;}
  if(body.images!==undefined){if(!Array.isArray(body.images)||body.images.some(image=>!image||typeof image!=='object'||Array.isArray(image))||body.images.length>imageLimit(draft)||new Set(body.images.map(i=>i.galleryId)).size!==body.images.length)throw fail(400,'Image ordering is invalid.');draft.images=body.images.map(value=>{const image=draft.images.find(i=>i.galleryId===value.galleryId);if(!image)throw fail(400,'Add Gallery images before editing them.');const out={...image};for(const k of ['positive','negative'])if(value[k]!==undefined)out[k]=text(value[k],32768,'Prompt');if(value.hideMeta!==undefined){if(typeof value.hideMeta!=='boolean')throw fail(400,'Metadata visibility must be true or false.');out.hideMeta=value.hideMeta;}
    if(value.meta!==undefined){let size;try{size=JSON.stringify(value.meta)?.length;}catch{throw fail(400,'Generation metadata must be a bounded JSON object.');}if(!value.meta||typeof value.meta!=='object'||Array.isArray(value.meta)||size>256*1024)throw fail(400,'Generation metadata must be a bounded JSON object.');out.meta=safeMetadata(value.meta);}
    if(value.resources!==undefined){if(!Array.isArray(value.resources)||value.resources.some(resource=>!resource||typeof resource!=='object'||Array.isArray(resource))||value.resources.length>20)throw fail(400,'An image can include at most 20 resources.');out.resources=value.resources.map(r=>{const weight=r.weight===undefined||r.weight===null?null:Number(r.weight);if(weight!==null&&(!Number.isFinite(weight)||Math.abs(weight)>100))throw fail(400,'Resource weight is invalid.');if(r.included!==undefined&&typeof r.included!=='boolean')throw fail(400,'Resource inclusion must be true or false.');return{versionId:id(r.versionId,false),type:typeof r.type==='string'?r.type.slice(0,64):'',weight,included:r.included!==false,name:typeof r.name==='string'?text(r.name,512,'Model name'):'',versionName:typeof r.versionName==='string'?text(r.versionName,512,'Version name'):''};});if(new Set(out.resources.map(r=>r.versionId)).size!==out.resources.length)throw fail(400,'This model version is already included in the image resources.');}
    return out;});if(draft.coverId&&!draft.images.some(i=>i.galleryId===draft.coverId))draft.coverId='';}
  draft.state='local';draft.error='';return draft;
 } async function setArticleCover(draft,body){
  editable(draft);if(draft.kind!=='article')throw fail(400,'Cover selection belongs to article drafts.');if(body.revision!==draft.revision)throw fail(409,'Reload the draft before changing the cover.');
  const imageId=text(body.imageId,180,'Cover image ID');if(imageId===draft.coverId)return publicDraft(draft);
  const bodyIds=new Set(studioMarkdownImageIds(draft.content)),previousCover=draft.coverId;
  // Only remove a snapshot that this dedicated cover action introduced. Legacy
  // staged images and images referenced in the article remain available.
  const images=draft.images.filter(image=>!(image.galleryId===previousCover&&draft.coverOnlyImageId===previousCover&&!bodyIds.has(previousCover)));
  const isNew=!!imageId&&!images.some(image=>image.galleryId===imageId);
  if(isNew&&images.length>=imageLimit(draft))throw fail(400,`An article can contain up to ${imageLimit(draft)} distinct Gallery images including its cover.`);
  if(isNew)images.push(await snapshot(imageId,'article'));
  draft.images=images;draft.coverId=imageId;draft.coverOnlyImageId=isNew?imageId:'';draft.state='local';draft.error='';save(draft,{bump:true});return publicDraft(draft);
 }
 async function create(body={}){const draft=await stage(body);save(draft);return publicDraft(draft);}
 function update(draft, body) {
  if (body.revision !== draft.revision) throw fail(409, 'This draft changed. Reload before saving.');
  editable(draft);
  const before = { sendJpg: draft.sendJpg, sendWorkflow: draft.sendWorkflow };
  normalizePatch(draft, studioImageEditingPatch(draft, body));
  const chosen = ['sendJpg', 'sendWorkflow'].filter(key => draft[key] !== before[key]);
  if (draft.coverOnlyImageId && !draft.images.some(image => image.galleryId === draft.coverOnlyImageId)) {
   draft.coverOnlyImageId = '';
  }
  transaction(() => {
   save(draft, { bump: true });
   if (chosen.length) db.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('sending', JSON.stringify({ ...lastChoice(), ...Object.fromEntries(chosen.map(key => [key, draft[key]])) }));
  });
  return publicDraft(draft);
 }
 function updateImage(draft,body){
  if(body.revision!==draft.revision)throw fail(409,'This draft changed. Reload before saving.');
  const patch=body.imageUpdate;
  if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(key=>!['galleryId','positive','negative','hideMeta','resources'].includes(key)))throw fail(400,'Use supported fields for one attached image.');
  const galleryId=text(patch.galleryId,180,'Gallery ID');
  if(!draft.images.some(image=>image.galleryId===galleryId))throw fail(404,'The Gallery image is not attached to this draft.');
  // Build the complete ordering under the draft lock. Unedited snapshots keep
  // their generation metadata, remote checkpoints and other owner fields.
  return update(draft,{revision:body.revision,images:draft.images.map(image=>image.galleryId===galleryId?patch:{galleryId:image.galleryId})});
 }
 async function addImages(draft,body){
  editable(draft);if(body.revision!==draft.revision)throw fail(409,'Reload the draft before adding images.');
  const ids=selectedGalleryIds(body.imageIds,draft),added=ids.filter(gid=>!draft.images.some(image=>image.galleryId===gid));
  if(!ids.length||added.length+draft.images.length>imageLimit(draft))throw fail(400,`This ${draft.kind==='article'?'article':'image post'} can contain up to ${imageLimit(draft)} distinct Gallery images.`);
  for(const gid of added)draft.images.push(await snapshot(gid,draft.kind));save(draft,{bump:true});return publicDraft(draft);
 }
 const removeFiles=async files=>{await Promise.allSettled(files.filter(filename=>/^attachment_[\da-f-]+$/.test(filename)).map(filename=>fs.unlink(path.join(mediaDir,filename))));};
 async function stageFile(filename,bytes){
  const handle=await fs.open(path.join(mediaDir,filename),'wx');
  try{await handle.writeFile(bytes);await handle.close();}
  catch(error){await handle.close().catch(()=>{});await removeFiles([filename]);throw error;}
 }
 async function addAttachment(draft,body){
  editable(draft);if(draft.kind!=='article')throw fail(400,'Attachments belong to article drafts.');
  if(body.revision!==draft.revision)throw fail(409,'Reload the draft before adding an attachment.');
  const name=text(body.name,255,'Attachment filename'),extension=path.extname(name).toLowerCase();
  if(path.basename(name)!==name||name.includes('\\')||!ATTACHMENT_MIME[extension])throw fail(400,'Choose a PDF, ZIP, JSON, YAML, TXT, Markdown or Python attachment.');
  if(typeof body.base64!=='string'||body.base64.length>40*MiB||!/^[A-Za-z0-9+/]*={0,2}$/.test(body.base64))throw fail(400,'The attachment encoding is invalid.');
  const bytes=Buffer.from(body.base64,'base64');if(!bytes.length||bytes.length>30*MiB||bytes.toString('base64')!==body.base64)throw fail(400,'Attachments must be between 1 byte and 30 MiB.');
  const aid='attachment_'+randomUUID();
  let staged=false;
  try{await stageFile(aid,bytes);staged=true;transaction(()=>{
   if(db.prepare('SELECT COUNT(*) AS n FROM assets WHERE draft_id=?').get(draft.id).n>=10)throw fail(400,'An article can contain at most 10 attachments.');
   db.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').run(aid,draft.id,name,ATTACHMENT_MIME[extension],bytes.length,hash(bytes),aid);
   save(draft,{bump:true});
  });}catch(error){if(staged)await removeFiles([aid]);throw error;}
  return publicDraft(draft);
 }
 function asset(assetId){text(assetId,180,'Attachment ID');const result=db.prepare('SELECT * FROM assets WHERE id=?').get(assetId);if(!result)throw fail(404,'The staged attachment was not found.');return result;}
 async function removeAttachment(record,body={}){
  const draft=load(record.draft_id);editable(draft);
  if(body.draftId!==undefined&&body.draftId!==draft.id)throw fail(404,'The attachment is not attached to this draft.');
  if(body.revision!==undefined){if(!Number.isSafeInteger(body.revision)||body.revision<=0)throw fail(400,'Use a positive draft revision.');if(body.revision!==draft.revision)throw fail(409,'This draft changed. Reload before removing its attachment.');}
  transaction(()=>{db.prepare('DELETE FROM assets WHERE id=?').run(record.id);save(draft,{bump:true});});
  await removeFiles([record.filename]);return publicDraft(draft);
 }
 async function removeDraft(draft,body={}){
  if(body.revision!==undefined){if(!Number.isSafeInteger(body.revision)||body.revision<=0)throw fail(400,'Use a positive draft revision.');if(body.revision!==draft.revision)throw fail(409,'This draft changed. Reload before removing it.');}
  if(isBusy(draft.id)||['uploading','creating','uncertain'].includes(draft.state))throw fail(409,'Resolve the pending remote operation before removing its local record.');
  const files=db.prepare('SELECT filename FROM assets WHERE draft_id=?').all(draft.id).map(row=>row.filename);
  transaction(()=>{db.prepare('DELETE FROM drafts WHERE id=?').run(draft.id);db.prepare('DELETE FROM reviews WHERE draft_id=?').run(draft.id);});
  await removeFiles(files);return {removed:true};
 }
 async function duplicate(draft,{readAttachment,revision,evenIfThere}){
  if(revision!==undefined){if(!Number.isSafeInteger(revision)||revision<=0)throw fail(400,'Use a positive draft revision.');if(revision!==draft.revision)throw fail(409,'This draft changed. Reload before duplicating it.');}
  if((draft.state==='uncertain'||draft.state==='partial'&&draft.remote?.id)&&evenIfThere!==true)throw Object.assign(fail(409,'This post may already be on Civitai, and sending a copy would put it there twice. Look there first; only the person can ask for a copy anyway, in Studio.'),{reasonCode:'may_already_exist'});
  const next=await stage({kind:draft.kind,title:draft.title}),files=[],assets=[];
  Object.assign(next,{detail:draft.detail,content:draft.content,tags:draft.tags,rating:draft.rating,category:draft.category,coverId:draft.coverId,coverOnlyImageId:draft.coverOnlyImageId,modelVersionId:draft.modelVersionId,images:draft.images.map(image=>({...image,upload:null,hideApplied:false,resourcesApplied:[]}))});
  try{
   for(const record of db.prepare('SELECT * FROM assets WHERE draft_id=?').all(draft.id)){
    const bytes=await readAttachment(record),aid='attachment_'+randomUUID();
    await stageFile(aid,bytes);files.push(aid);assets.push({...record,id:aid,draft_id:next.id,filename:aid});
   }
   transaction(()=>{save(next);for(const record of assets)db.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').run(record.id,record.draft_id,record.name,record.mime,record.size,record.digest,record.filename);});
  }catch(error){await removeFiles(files);throw error;}
  return publicDraft(next);
 }
 async function importDraft(body){
  if (body.portable === true) studioEditingFields(body, ['portable', 'document'], ['portable', 'document']);
  const value = body.portable === true ? validateStudioPortableDocument(body.document) : body.document;
  if(value?.format!=='awiw-web-studio-v1'||!['article','images'].includes(value.kind)||!Array.isArray(value.images))throw fail(400,'Choose an AWIW WEB Studio export.');
  const draft=await stage({kind:value.kind,title:value.title,content:value.content||'',imageIds:value.images.map(image=>image?.galleryId)});
  normalizePatch(draft,{...value,revision:draft.revision,category:null});save(draft,{bump:true});return publicDraft(draft);
 }
 function exportDraft(draft, options = {}) {
  if (options.portable === true) {
   studioEditingFields(options, ['draftId', 'portable', 'revision'], ['draftId', 'portable']);
   return studioPortableExport(draft, options);
  }
  return {format:'awiw-web-studio-v1',kind:draft.kind,title:draft.title,detail:draft.detail,content:draft.content,tags:draft.tags,rating:draft.rating,images:draft.images.map(({galleryId,name,positive,negative,hideMeta,meta,resources})=>({galleryId,name,positive,negative,hideMeta,meta,resources})),coverId:draft.coverId,category:draft.category,modelVersionId:draft.modelVersionId,sendJpg:draft.sendJpg,sendWorkflow:draft.sendWorkflow};
 }
 // What the screen draws for a draft without opening it (the screen's list only; the summary view the AI reads stays without
 // body text): every picture with its shape and whether Civitai has it, an article's cover and the start of its body, the first tags.
 const sent=image=>/^[a-f0-9]{64}$/.test(image.upload?.digest||'');
 const previewImage=image=>({galleryId:image.galleryId,width:image.width,height:image.height,...(image.mediaType==='video'?{mediaType:'video',duration:image.duration}:{}),...(sent(image)?{sent:true}:{})});
 const listPreview=draft=>({images:draft.kind==='images'?draft.images.map(previewImage):[],cover:draft.coverId?{galleryId:draft.coverId}:null,excerpt:draft.kind==='article'?draft.content.slice(0,600):'',tags:draft.tags.slice(0,6)});
 function list(input={}){return {items:db.prepare('SELECT id FROM drafts ORDER BY updated DESC').all().map(row=>{const draft=load(row.id);return {id:draft.id,kind:draft.kind,title:draft.title,revision:draft.revision,state:draft.state,error:draft.error,updatedAt:draft.updatedAt,imageCount:draft.images.length,remote:draft.remote,...(input.view==='summary'?{createdAt:draft.createdAt,attachmentCount:db.prepare('SELECT COUNT(*) AS n FROM assets WHERE draft_id=?').get(draft.id).n}:{preview:listPreview(draft)})};})};}
 function listTemplates(){return {items:[...STUDIO_TEMPLATES,...db.prepare('SELECT * FROM templates ORDER BY name').all()]};}
 function saveTemplate(body){const template={id:'template_'+randomUUID(),name:text(body.name,100,'Template name').trim(),content:text(body.content,MiB,'Template body')};if(!template.name)throw fail(400,'Enter a template name.');db.prepare('INSERT INTO templates VALUES(?,?,?)').run(template.id,template.name,template.content);return template;}
 return {db,mediaDir,load,save,transaction,assetDto,publicDraft,create,update,updateImage,addImages,setArticleCover,addAttachment,asset,removeAttachment,removeDraft,duplicate,importDraft,exportDraft,list,listTemplates,saveTemplate,activityDrafts:()=>db.prepare('SELECT id FROM drafts WHERE state IN (?,?,?,?,?)').all('uploading','creating','partial','submitted','uncertain').map(row=>activityDraft(load(row.id))),close(){if(closed)return;closed=true;db.close();}};
}
