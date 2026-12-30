import { randomUUID,randomBytes } from 'node:crypto';
import { renderStudioMarkdown,studioMarkdownImageIds } from '../shared/studio-markdown.js';
import { sentForm,sentName,workflowGoes } from './civitai-studio-picture.mjs';
import { RATINGS,UUID,fail,hash,id,includedResources,isStudioVideo,metaForImage,parsedTrpc,stamp } from './civitai-studio-validation.mjs';

const assertActive=signal=>{if(signal?.aborted)throw fail(499,'The Studio operation was cancelled.');};

// Review receipts and confirmed provider identities stay durable across a
// failed upload or interrupted create. Every remote write remains explicit.
export function createStudioSubmission({library,media,client,tokenProvider}){
 const {db,save,transaction,publicDraft,assetDto}=library;
 const {readGallery,digestGalleryVideo,readAttachment,aboutSending,graphOf,uploadImage,uploadVideo,uploadAttachment}=media;
 const running=new Map();
 async function trpc(procedure,payload,options={}){assertActive(options.signal);return parsedTrpc(await client.request('/api/trpc/'+procedure,{method:'POST',body:{json:payload},signal:options.signal,expectedCredentialHash:options.expectedCredentialHash}));}
 function imagesNeeded(draft){if(draft.kind==='images')return draft.images;const ids=new Set(studioMarkdownImageIds(draft.content));if(draft.coverId)ids.add(draft.coverId);if([...ids].some(gid=>!draft.images.some(i=>i.galleryId===gid)))throw fail(400,'The article refers to an image that is not attached.');return draft.images.filter(i=>ids.has(i.galleryId));}
 // A file that is gone is said by its name: which picture to put back, or to leave out of a copy.
 const gone=image=>error=>{throw error.statusCode===404||error.code==='ENOENT'?Object.assign(fail(409,`This file of the post is no longer in the library: ${image.name}. Put it back and read its folder again, or send a copy of the post without it.`),{reasonCode:'picture_missing'}):error;};
 async function fingerprints(draft,options={}){const values=[],sizes=new Map();for(const image of imagesNeeded(draft)){const file=await (isStudioVideo(image)?digestGalleryVideo:readGallery)(image,options).catch(gone(image));values.push([image.galleryId,file.digest]);sizes.set(image.galleryId,file.size??file.bytes.length);}for(const attachment of db.prepare('SELECT * FROM assets WHERE draft_id=? ORDER BY id').all(draft.id)){await readAttachment(attachment,options);values.push([attachment.id,attachment.digest]);}return{values,sizes,digest:hash(JSON.stringify(values))};}
 function validateReady(draft){if(draft.state==='uncertain')throw fail(409,'The previous create result is uncertain. Record and verify the remote draft ID before retrying.');if(draft.kind==='images'&&!draft.images.length)throw fail(400,'Add at least one Gallery image.');if(draft.kind==='article'&&(!draft.title.trim()||!draft.content.trim()))throw fail(400,'An article needs a title and body.');if(draft.kind==='images'&&draft.state==='submitted')throw fail(409,'This post has already been created.');}
 const positive=value=>Number.isSafeInteger(value)&&value>0;
 const assets=draft=>db.prepare('SELECT * FROM assets WHERE draft_id=? ORDER BY rowid').all(draft.id);
 const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
 const bound=draft=>draft.submissionReview?.version===1&&positive(draft.submissionReview.accountId)&&/^[a-f0-9]{64}$/.test(draft.submissionReview.credentialHash||'');
 const hasCheckpoints=draft=>Boolean(draft.remote?.id||draft.images.some(image=>image.upload)||Object.keys(draft.uploads||{}).length);
 function requireBound(draft){if(hasCheckpoints(draft)&&!bound(draft))throw fail(409,'Inspect this legacy submission in Studio before using remote tools.');}
 function checkRevision(draft,value){if(!positive(value))throw fail(400,'Use a positive draft revision.');if(value!==draft.revision)throw fail(409,'This draft changed. Review the current revision.');}
 async function credential(options={}){assertActive(options.signal);const token=await tokenProvider();assertActive(options.signal);if(typeof token!=='string'||!token)throw fail(401,'Configure a Civitai API key before reviewing or submitting.');return hash(token);}
 function payloadDigest(draft,files){return hash(JSON.stringify(stable({kind:draft.kind,title:draft.title,detail:draft.detail,content:draft.content,tags:draft.tags,rating:draft.rating,category:draft.category,coverId:draft.coverId,modelVersionId:draft.modelVersionId,...(draft.sendJpg===false&&draft.sendWorkflow===true?{}:{sendJpg:draft.sendJpg,sendWorkflow:draft.sendWorkflow}),
   images:imagesNeeded(draft).map(image=>({galleryId:image.galleryId,name:image.name,width:image.width,height:image.height,...(isStudioVideo(image)?{mediaType:'video',duration:image.duration,audio:image.audio}:{}),hideMeta:image.hideMeta,meta:metaForImage(image),resources:includedResources(image)})),attachments:assets(draft).map(assetDto),files})));}
 function assertBaseline(draft,fingerprint){const accepted=draft.submissionReview;if(bound(draft)&&hasCheckpoints(draft)&&(accepted.revision!==draft.revision&&(draft.kind==='images'&&draft.remote?.id||draft.state!=='local')||accepted.revision===draft.revision&&(JSON.stringify(accepted.files)!==JSON.stringify(fingerprint.values)||accepted.payloadDigest!==payloadDigest(draft,fingerprint.values))))throw fail(409,'The recorded submission files or content changed. Inspect the existing submission in Studio.');}
 async function self(options){assertActive(options.signal);const account=parsedTrpc(await client.request('/api/trpc/user.getSelfStatus',{signal:options.signal,expectedCredentialHash:options.expectedCredentialHash}));assertActive(options.signal);if(!positive(account?.id))throw fail(502,'Civitai did not confirm the authenticated account.');return account.id;}
 function receipt(row){try{const value=JSON.parse(row.fingerprint);return value?.version===1&&/^[a-f0-9]{64}$/.test(value.payloadDigest)&&/^[a-f0-9]{64}$/.test(value.credentialHash)?value:null;}catch{return null;}}
 function replay(draft,body){
  const accepted=draft.submissionReview;
  if(body.view!=='summary'||!accepted||accepted.nonce!==body.nonce)return null;
  checkRevision(draft,body.revision);
  if(accepted.revision!==body.revision||accepted.payloadDigest!==body.payloadDigest)throw fail(409,'This submission receipt does not match the reviewed draft.');
  return publicDraft(draft,{preview:false});
 }
 function status(draft){
  const needed=imagesNeeded(draft), attached=assets(draft);
  if(needed.length>100||attached.length>10)throw fail(502,'The saved Studio submission exceeds its supported item limits.');
  const uploaded=image=>UUID.test(image.upload?.uuid||'')&&/^[a-f0-9]{64}$/.test(image.upload?.digest||'');
  return {busy:running.has(draft.id),unbound:hasCheckpoints(draft)&&!bound(draft),progress:{imagesRequired:needed.length,imagesUploaded:needed.filter(uploaded).length,
   imagesMetadataComplete:needed.filter(image=>uploaded(image)&&(draft.kind==='article'||(!image.hideMeta||image.hideApplied===true)&&includedResources(image).every(resource=>(image.resourcesApplied||[]).includes(resource.versionId)))).length,
   attachmentsRequired:attached.length,attachmentsUploaded:attached.filter(asset=>draft.uploads?.[asset.id]?.digest===asset.digest&&draft.uploads[asset.id].result).length}};
 }
 async function review(draft,options={}){
  if(options.summary){checkRevision(draft,options.revision);requireBound(draft);}
  validateReady(draft);if(running.has(draft.id))throw fail(409,'The draft is busy.');
  const credentialHash=options.summary?await credential(options):null,fingerprint=await fingerprints(draft,options),nonce=randomBytes(24).toString('hex'),expires=Date.now()+10*60*1000;
  assertActive(options.signal);
  const sending=new Map();for(const image of imagesNeeded(draft))if(!isStudioVideo(image))sending.set(image.galleryId,await aboutSending(draft,image,options));
  assertActive(options.signal);
  let digest=fingerprint.digest,planDigest;
  if(options.summary){assertBaseline(draft,fingerprint);if(await credential(options)!==credentialHash)throw fail(409,'The Civitai credential changed during review.');planDigest=payloadDigest(draft,fingerprint.values);digest=JSON.stringify({version:1,fileDigest:fingerprint.digest,payloadDigest:planDigest,credentialHash});}
  transaction(()=>{db.prepare('DELETE FROM reviews WHERE draft_id=?').run(draft.id);db.prepare('INSERT INTO reviews VALUES(?,?,?,?,?)').run(nonce,draft.id,draft.revision,expires,digest);});
  if(options.summary){const files=new Map(fingerprint.values);return{nonce,revision:draft.revision,expiresAt:new Date(expires).toISOString(),kind:draft.kind,title:draft.title,destination:'Civitai unpublished draft',publish:false,payloadDigest:planDigest,credentialBound:true,
   contentLength:draft.content.length,detailLength:draft.detail.length,existingRemote:draft.remote,images:imagesNeeded(draft).map(image=>({galleryId:image.galleryId,name:image.name,size:sending.get(image.galleryId)?.size??fingerprint.sizes.get(image.galleryId),digest:files.get(image.galleryId),positiveLength:image.positive.length,negativeLength:image.negative.length,hideMeta:image.hideMeta,
    resourceVersionIds:includedResources(image).map(resource=>resource.versionId),hasGenerationMetadata:Object.keys(image.meta||{}).length>0})),attachments:assets(draft).map(assetDto)};}
  return{nonce,revision:draft.revision,expiresAt:new Date(expires).toISOString(),kind:draft.kind,title:draft.title,destination:'Civitai unpublished draft',publish:false,images:imagesNeeded(draft).map(i=>({galleryId:i.galleryId,name:isStudioVideo(i)?i.name:sentName(i.name,sentForm(draft,i)),size:sending.get(i.galleryId)?.size??i.size,...(isStudioVideo(i)?{}:{workflowNodes:sending.get(i.galleryId).graph?.nodes||0,workflowGoes:workflowGoes(draft,i)}),positive:i.positive,negative:i.negative,hideMeta:i.hideMeta,resources:includedResources(i),meta:metaForImage(i)})),attachments:assets(draft).map(assetDto),content:draft.content,tags:draft.tags,existingRemote:draft.remote};
 }
 async function postPayload(draft){const graphs=new Map();for(const image of draft.images)if(!isStudioVideo(image)&&workflowGoes(draft,image))graphs.set(image.galleryId,await graphOf(image));return{title:draft.title,detail:draft.detail,tags:draft.tags,publish:false,...(draft.modelVersionId?{modelVersionId:draft.modelVersionId}:{}),images:draft.images.map((image,index)=>({url:image.upload.uuid,index,type:isStudioVideo(image)?'video':'image',...(image.width?{width:image.width}:{}),...(image.height?{height:image.height}:{}),
   // (A video carries what Civitai's own editor measures from it; Civitai reads no generation data out of a video file, so meta is always sent.)
   ...(isStudioVideo(image)?{name:image.name,mimeType:image.mime,metadata:{width:image.width,height:image.height,size:image.size,...(image.duration?{duration:image.duration}:{}),audio:image.audio===true}}:{}),meta:{...metaForImage(image),...(graphs.get(image.galleryId)?{comfy:graphs.get(image.galleryId).text}:{})}}))};}
 function articlePayload(draft,attachments){const cover=draft.images.find(i=>i.galleryId===draft.coverId);return{...(draft.remote?.id?{id:draft.remote.id}:{}),title:draft.title,content:renderStudioMarkdown(draft.content,{imageUrl:imageId=>{const image=draft.images.find(i=>i.galleryId===imageId);return image?.upload?.uuid?`https://image.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/${image.upload.uuid}/original=true/${encodeURIComponent(sentName(image.name,image.upload.form||'original'))}`:null;}}),coverImage:cover?{url:cover.upload.uuid,width:cover.width||1024,height:cover.height||576,hash:null,name:sentName(cover.name,cover.upload.form||'original'),meta:null,type:'image'}:null,tags:[...draft.tags.filter(t=>t!==draft.category?.name).map(name=>({name})),...(draft.category?[draft.category]:[])],userNsfwLevel:RATINGS[draft.rating],status:'Draft',attachments};}
 function accountOwner(raw){const values=[raw?.userId,raw?.user?.id].filter(value=>value!==undefined);return values.length&&values.every(value=>positive(value)&&value===values[0])?values[0]:null;}
 function unpublishedArticle(raw,accountId,remoteId){if(!raw||typeof raw!=='object'||raw.id!==remoteId||raw.status!=='Draft'||raw.publishedAt!==null||accountOwner(raw)!==accountId)throw fail(409,'Civitai did not confirm this account owns the exact unpublished article.');}
 async function readRemote(draft,remoteId,options){return parsedTrpc(await client.request(`/api/trpc/${draft.kind==='article'?'article.getById':'post.getEdit'}?input=`+encodeURIComponent(JSON.stringify({json:{id:remoteId}})),{signal:options.signal,expectedCredentialHash:options.expectedCredentialHash}));}
 async function confirmedImageResources(draft,accountId,options){
  const raw=await readRemote(draft,draft.remote.id,options);assertActive(options.signal);
  if(raw?.id!==draft.remote.id||raw.publishedAt!==null||raw.published===true||accountId!==undefined&&accountOwner(raw)!==accountId
    ||!Array.isArray(raw.images)||raw.images.length!==draft.images.length||!Array.isArray(draft.remote.imageIds)
    ||draft.remote.imageIds.length!==draft.images.length)throw fail(409,'Civitai did not confirm the exact owned unpublished image post.');
  const imageIds=new Set();
  return raw.images.map((image,index)=>{
   if(!image||!positive(image.id)||imageIds.has(image.id)||image.id!==draft.remote.imageIds[index]||image.index!==index
     ||image.type!==(isStudioVideo(draft.images[index])?'video':'image')||image.url!==draft.images[index].upload?.uuid)throw fail(409,'The remote images do not match the exact recorded upload identities and ordering.');
   imageIds.add(image.id);
   if(!Array.isArray(image.resourceHelper)||image.resourceHelper.length>100)throw fail(502,'Civitai did not return verifiable image resource links.');
   const resources=new Set();
   for(const resource of image.resourceHelper){
    if(!resource||typeof resource!=='object'||Array.isArray(resource)||resource.modelVersionId!==null&&!positive(resource.modelVersionId)
      ||resource.imageId!==undefined&&resource.imageId!==image.id)throw fail(502,'Civitai returned an invalid image resource link.');
    if(resource.modelVersionId!==null)resources.add(resource.modelVersionId);
   }
   return resources;
  });
 }
 async function submit(draft,body,options={}){
  const summary=body.view==='summary',previous=replay(draft,body);if(previous)return previous;
  if(summary){checkRevision(draft,body.revision);requireBound(draft);}
  validateReady(draft);if(running.has(draft.id))throw fail(409,'The draft is already being submitted.');
  const reviewRow=db.prepare('SELECT * FROM reviews WHERE nonce=? AND draft_id=?').get(String(body.nonce||''),draft.id),reviewed=summary&&reviewRow?receipt(reviewRow):null;
  if(!reviewRow||reviewRow.revision!==draft.revision||body.revision!==draft.revision||reviewRow.expires<=Date.now()||summary&&(!reviewed||reviewed.payloadDigest!==body.payloadDigest))throw fail(409,'Review this exact draft again before submitting.');
  const credentialHash=await credential(options);let accountId;
  if(summary){
   if(credentialHash!==reviewed.credentialHash)throw fail(409,'The Civitai credential changed after review.');
   options={...options,expectedCredentialHash:credentialHash};accountId=await self(options);
   if(hasCheckpoints(draft)&&draft.submissionReview.accountId!==accountId)throw fail(409,'The saved uploads belong to another Civitai account.');
  }
  const fingerprint=await fingerprints(draft,options);
  if(summary)assertBaseline(draft,fingerprint);
  if(fingerprint.digest!==(summary?reviewed.fileDigest:reviewRow.fingerprint)||summary&&payloadDigest(draft,fingerprint.values)!==reviewed.payloadDigest)throw fail(409,'The selected files or submission content changed after review. Review again.');
  if(summary&&await credential(options)!==credentialHash)throw fail(409,'The Civitai credential changed before submission.');
  assertActive(options.signal);if(reviewRow.expires<=Date.now())throw fail(409,'This review expired. Review the current draft again.');
  draft.submissionId=randomUUID();draft.submissionStartedAt=stamp();
  if(summary){
   draft.submissionReview={version:1,nonce:body.nonce,revision:body.revision,payloadDigest:reviewed.payloadDigest,credentialHash,accountId,files:fingerprint.values};
   transaction(()=>{const consumed=db.prepare('DELETE FROM reviews WHERE nonce=? AND draft_id=? AND revision=?').run(body.nonce,draft.id,draft.revision);if(consumed.changes!==1)throw fail(409,'This review was already consumed.');draft.error='';draft.state='uploading';save(draft);});
   // Once admitted the owner finishes or checkpoints the remote operation.
   // Losing the caller response cannot trigger an implicit second create.
   options={...options,signal:options.lifecycleSignal||options.signal};
  }else db.prepare('DELETE FROM reviews WHERE draft_id=?').run(draft.id);
  const work=Promise.resolve().then(async()=>{try{draft.error='';draft.state='uploading';save(draft);
    for(const image of imagesNeeded(draft))await (isStudioVideo(image)?uploadVideo:uploadImage)(draft,image,new Map(fingerprint.values).get(image.galleryId),options);
    const attachments=[];for(const asset of db.prepare('SELECT * FROM assets WHERE draft_id=? ORDER BY rowid').all(draft.id))attachments.push(await uploadAttachment(draft,asset,options));
    if(!draft.remote?.id||draft.kind==='article'){
       if(summary&&draft.kind==='article'&&draft.remote?.id){const existing=await readRemote(draft,draft.remote.id,options);assertActive(options.signal);unpublishedArticle(existing,accountId,draft.remote.id);}
       const payload=draft.kind==='article'?articlePayload(draft,attachments):await postPayload(draft);
       assertActive(options.signal);draft.state='creating';save(draft);const raw=await trpc(draft.kind==='article'?'article.upsert':'post.createWithImages',payload,options);
      if(draft.kind==='article'){const remoteId=id(typeof raw==='number'?raw:raw?.id,false);if(summary&&(typeof raw!=='object'||raw.status!=='Draft'||raw.publishedAt!==null)||raw?.status&&raw.status!=='Draft'||draft.remote?.id&&draft.remote.id!==remoteId)throw fail(502,'Civitai returned an unexpected article state.');draft.remote={id:remoteId,url:`https://civitai.com/articles/${remoteId}`,status:'Draft'};}
      else{const remoteId=id(raw?.id,false);if(summary&&raw.publishedAt!==null||raw.publishedAt!=null||raw.published===true||!Array.isArray(raw.imageIds)||raw.imageIds.length!==draft.images.length||new Set(raw.imageIds).size!==raw.imageIds.length)throw fail(502,'Civitai did not confirm the exact unpublished image post.');draft.remote={id:remoteId,imageIds:raw.imageIds.map(v=>id(v,false)),url:`https://civitai.com/posts/${remoteId}`,published:false};}
       draft.state='partial';save(draft);assertActive(options.signal);
    }
    if(draft.kind==='images'){
     // Creation can already link resources from the reviewed metadata. Read the
     // actual owned post before treating those links as completed or adding any
     // missing ones; supplied metadata alone never proves a provider relation.
     const needsResources=draft.images.some(image=>includedResources(image).some(resource=>!image.resourcesApplied.includes(resource.versionId)));
     const linked=needsResources?await confirmedImageResources(draft,summary?accountId:undefined,options):null;
     for(let index=0;index<draft.images.length;index++){
      assertActive(options.signal);
      const image=draft.images[index],remoteId=draft.remote.imageIds[index];let reconciled=false;
      for(const resource of includedResources(image))if(!image.resourcesApplied.includes(resource.versionId)&&linked?.[index].has(resource.versionId)){image.resourcesApplied.push(resource.versionId);reconciled=true;}
      if(reconciled)save(draft);
      if(image.hideMeta&&!image.hideApplied){await trpc('post.updateImage',{id:remoteId,hideMeta:true},options);image.hideApplied=true;save(draft);}
      for(const resource of includedResources(image))if(!image.resourcesApplied.includes(resource.versionId)){const result=await trpc('post.addResourceToImage',{id:[remoteId],modelVersionId:resource.versionId},options);if(!Array.isArray(result))throw fail(502,'Civitai did not confirm the image resource.');image.resourcesApplied.push(resource.versionId);save(draft);}
     }
    }
     assertActive(options.signal);draft.state='submitted';draft.error='';save(draft);return publicDraft(draft);
   }catch(e){
     // Only a refusal of the key or of too many requests, and a request that never left, prove that nothing was made. After any
     // other answer the post may be there, and sending it again could make a second one.
     const nothingMade=e.neverSent||[401,403,429].includes(e.statusCode);
     draft.state=draft.state==='creating'&&!nothingMade?'uncertain':'partial';draft.error=e.message||'The draft operation failed.';save(draft);throw Object.assign(fail(e.statusCode||502,draft.error),{draft:publicDraft(draft),...(e.reasonCode?{reasonCode:e.reasonCode}:{})});}finally{running.delete(draft.id);}
  });running.set(draft.id,work);return work;
 }

 async function recover(draft,body,options={}){
  const summary=body.view==='summary';if(summary){checkRevision(draft,body.revision);requireBound(draft);if(!bound(draft)||draft.submissionReview.revision!==draft.revision)throw fail(409,'The recorded submission does not match this draft revision.');}
  if(draft.state!=='uncertain')throw fail(409,'This draft does not need identity recovery.');
  const remoteId=id(body.remoteId,false);
  if(draft.remote?.id&&draft.remote.id!==remoteId)throw fail(409,'Recover the already recorded remote draft identity.');
  let accountId;
  if(summary){if(await credential(options)!==draft.submissionReview.credentialHash)throw fail(409,'Use the reviewed Civitai credential to recover this draft.');options={...options,expectedCredentialHash:draft.submissionReview.credentialHash};accountId=await self(options);if(accountId!==draft.submissionReview.accountId)throw fail(409,'The authenticated Civitai account differs from the submission.');}
  if(summary){const fingerprint=await fingerprints(draft,options);assertBaseline(draft,fingerprint);}
  const raw=await readRemote(draft,remoteId,options);
  assertActive(options.signal);
  if(raw?.id!==remoteId||draft.kind==='article'&&raw.status!=='Draft'||draft.kind==='images'&&(raw.publishedAt!=null||raw.published===true))throw fail(409,'The returned object is not the expected unpublished draft.');
  if(raw.title!==draft.title)throw fail(409,'The remote draft title differs from this local draft.');
  if(draft.kind==='images'){
   const remoteImages=Array.isArray(raw.images)?raw.images:[];
   if(summary&&(accountOwner(raw)!==accountId||raw.publishedAt!==null||raw.detail!==draft.detail||(raw.modelVersionId??null)!==(draft.modelVersionId??null)||remoteImages.some((image,index)=>image.index!==index)))throw fail(409,'The returned post does not prove this account and exact reviewed content and image ordering.');
   if(remoteImages.length!==draft.images.length||remoteImages.some((image,index)=>image.url!==draft.images[index].upload?.uuid))throw fail(409,'The remote images do not match the recorded uploads.');
   const imageIds=remoteImages.map(image=>id(image.id,false));
   if(new Set(imageIds).size!==imageIds.length)throw fail(409,'The remote image identities do not match distinct uploads.');
   draft.remote={id:remoteId,imageIds,url:`https://civitai.com/posts/${remoteId}`,published:false};
  }else{
   if(summary){
    unpublishedArticle(raw,accountId,remoteId);
    const expected=articlePayload(draft,assets(draft).map(asset=>draft.uploads?.[asset.id]?.result));
    if(expected.attachments.some(value=>!value)||raw.content!==expected.content||(expected.coverImage?raw.coverImage?.url!==expected.coverImage.url:raw.coverImage!==null))throw fail(409,'The remote article content or cover does not match the submission.');
    const key=value=>JSON.stringify([value.name,value.url,value.sizeKB]),remoteAttachments=raw.attachments;
    if(!Array.isArray(remoteAttachments)||remoteAttachments.length!==expected.attachments.length||new Set(remoteAttachments.map(key)).size!==remoteAttachments.length||remoteAttachments.some(value=>typeof value.name!=='string'||typeof value.url!=='string'||typeof value.sizeKB!=='number'||!Number.isFinite(value.sizeKB)||value.entityId!==undefined&&value.entityId!==remoteId)||expected.attachments.some(value=>!remoteAttachments.some(other=>key(other)===key(value))))throw fail(409,'The remote article attachments do not match the submission.');
   }
   draft.remote={id:remoteId,url:`https://civitai.com/articles/${remoteId}`,status:'Draft'};
  }
  if(summary&&await credential(options)!==draft.submissionReview.credentialHash)throw fail(409,'The Civitai credential changed during recovery.');assertActive(options.signal);
  draft.state='partial';draft.error='';save(draft);return publicDraft(draft);
 }
 // The person looked on Civitai and it is not there: the post is theirs again, to send, change or delete.
 function notThere(draft){if(draft.state!=='uncertain')throw fail(409,'This draft does not need identity recovery.');draft.state='local';draft.error='';save(draft);return publicDraft(draft);}
 return {review,submit,recover,notThere,replay,status,busy:draftId=>running.has(draftId)};
}
