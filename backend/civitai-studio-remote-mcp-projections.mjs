import path from 'node:path';
import {fail,UUID} from './civitai-studio-validation.mjs';
import {isPublished} from './civitai-studio-mcp-projections.mjs';

const positive=value=>Number.isSafeInteger(value)&&value>0;
const count=(value,max)=>Number.isSafeInteger(value)&&value>=0&&value<=max;
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const galleryId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(value);
const bad=()=>{throw fail(502,'The Studio submission data exceeds its supported summary boundary.');};
function text(value,max){if(typeof value!=='string')return bad();let result='',used=0;for(const character of value){const cost=Buffer.byteLength(JSON.stringify(character))-2;if(used+cost>max)return bad();result+=character;used+=cost;}return result;}
function name(value){return text(path.win32.basename(path.posix.basename(text(value,1530))),1530);}
function remote(value,kind,there){if(!value)return null;if(!positive(value.id))return bad();return{id:value.id,pageUrl:'https://civitai.com/'+(kind==='article'?'articles/':'posts/')+value.id,unpublished:!isPublished(there)&&(value.status==='Draft'||value.published===false)?true:null};}
export function studioSubmissionSummary(draft){
 const status=draft.submissionStatus,states=['local','uploading','creating','partial','uncertain','submitted'];
 if(!positive(draft.revision)||!states.includes(draft.state)||!status||typeof status.busy!=='boolean'||!status.progress)return bad();
 const progress={};for(const key of ['imagesRequired','imagesUploaded','imagesMetadataComplete','attachmentsRequired','attachmentsUploaded']){const value=status.progress[key];if(!count(value,key.startsWith('images')?100:10))return bad();progress[key]=value;}
 if(progress.imagesUploaded>progress.imagesRequired||progress.imagesMetadataComplete>progress.imagesUploaded||progress.attachmentsUploaded>progress.attachmentsRequired)return bad();
 const nextAction=status.unbound?'inspect_in_studio':status.busy||['uploading','creating'].includes(draft.state)?'wait':draft.state==='uncertain'?'recover_identity':draft.state==='submitted'?'complete':draft.state==='partial'?'review_and_resume':'review';
 if(draft.submissionId!=null&&!UUID.test(draft.submissionId))return bad();
 return {draftId:draft.id,revision:draft.revision,state:draft.state,busy:status.busy,submissionId:draft.submissionId||null,submissionStartedAt:draft.submissionStartedAt?text(draft.submissionStartedAt,40):null,
  remote:remote(draft.remote,draft.kind,draft.there),hasError:Boolean(draft.error),progress,nextAction};
}
export function studioSubmissionReviewSummary(value,draftId){
 if(!value||!positive(value.revision)||typeof value.nonce!=='string'||!/^[a-f0-9]{48}$/.test(value.nonce)||!digest(value.payloadDigest)||value.credentialBound!==true||!['article','images'].includes(value.kind)||value.publish!==false||value.destination!=='Civitai unpublished draft'||!count(value.contentLength,1048576)||!count(value.detailLength,32768)||!Array.isArray(value.images)||value.images.length>100||!Array.isArray(value.attachments)||value.attachments.length>10)return bad();
 if(value.kind==='images'&&value.images.length>20)return bad();
 const images=value.images.map(image=>{if(!galleryId(image.galleryId)||!positive(image.size)||image.size>50*1048576||!digest(image.digest)||!count(image.positiveLength,32768)||!count(image.negativeLength,32768)||typeof image.hideMeta!=='boolean'||typeof image.hasGenerationMetadata!=='boolean'||!Array.isArray(image.resourceVersionIds)||image.resourceVersionIds.length>20||image.resourceVersionIds.some(id=>!positive(id))||new Set(image.resourceVersionIds).size!==image.resourceVersionIds.length)return bad();return{galleryId:image.galleryId,name:name(image.name),size:image.size,digest:image.digest,positiveLength:image.positiveLength,negativeLength:image.negativeLength,hideMeta:image.hideMeta,resourceVersionIds:[...image.resourceVersionIds],hasGenerationMetadata:image.hasGenerationMetadata};});
 const attachments=value.attachments.map(item=>{if(typeof item.id!=='string'||!/^attachment_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(item.id)||!positive(item.size)||item.size>30*1048576||!digest(item.digest))return bad();return{id:item.id,name:name(item.name),mime:text(item.mime,80),size:item.size,digest:item.digest};});
 if(new Set(images.map(image=>image.galleryId)).size!==images.length||new Set(attachments.map(item=>item.id)).size!==attachments.length)return bad();
 return{review:{draftId,nonce:value.nonce,revision:value.revision,expiresAt:text(value.expiresAt,40),kind:value.kind,title:text(value.title,1200),destination:'Civitai unpublished draft',publish:false,payloadDigest:value.payloadDigest,credentialBound:true,contentLength:value.contentLength,detailLength:value.detailLength,imageCount:images.length,attachmentCount:attachments.length,existingRemote:remote(value.existingRemote,value.kind)},images,attachments};
}
