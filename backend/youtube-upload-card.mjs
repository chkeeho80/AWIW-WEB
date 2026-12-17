import { normalizeSchedule, scheduleErrors } from './youtube-scheduling.mjs';
import { youtubeCardReviewError } from './youtube-card-review-errors.mjs';
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {lstat,open,readFile,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {ensureTunnelDirectory,inspectTunnelPath} from './mcp-tunnel-storage.mjs';
import {replaceAtomicFile} from './atomic-file-replace.mjs';
import {readYouTubeCardProcessing} from './youtube-action-card-processing.mjs';

const TOOL='awiw_youtube_video_upload',SOURCE='app-card-private-upload';
const MAX_RECORDS=1000,MAX_BYTES=16*1024*1024,MAX_REVIEW=128*1024,MAX_VIDEO=32*1024**3;
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const cap=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
const text=(value,max)=>typeof value==='string'&&value.length<=max&&value.isWellFormed()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
const hash=value=>createHash('sha256').update(value).digest('hex');
const nativeStates=['queued','running','complete','failed','uncertain'];
const cardStates=['pending','denied','expired','stale','dispatching',...nativeStates];
const reasons=['timeout','restarted','run-changed','review-changed','dispatch-unconfirmed','job-not-confirmed','job-read-unavailable','result-unverified'];
const approvals=new WeakMap();
const definitions={
 ...scheduleErrors,
 youtube_upload_card_invalid_request:[400,'Use the exact registered-video private-upload card fields.'],
 youtube_upload_card_forbidden:[403,'Use the current authenticated private-upload card connection.'],
 youtube_upload_card_not_found:[404,'This private-upload card is not available for this account and connection.'],
 youtube_upload_card_capability_invalid:[403,'This private-upload card capability is invalid.'],
 youtube_upload_card_conflict:[409,'This request or decision conflicts with the original private-upload card.'],
 youtube_upload_card_review_unavailable:[503,'The exact private-upload review could not be verified.'],
 youtube_upload_card_capacity:[409,'The private-upload card journal is full. Preserve its records before archiving.'],
 youtube_upload_card_storage:[503,'The private-upload card journal could not be safely read or saved.'],
 youtube_upload_card_canceled:[499,'The private-upload card request was canceled. Read the same card before repeating it.'],
 youtube_upload_card_closed:[503,'The private-upload card owner is closing.'],
};
const fail=code=>{const [statusCode,message]=definitions[code]||definitions.youtube_upload_card_storage;return Object.assign(new Error(message),{statusCode,code:Object.hasOwn(definitions,code)?code:'youtube_upload_card_storage'});};
function strict(value,keys){if(!plain(value)||Object.keys(value).some(key=>!keys.includes(key)))throw fail('youtube_upload_card_invalid_request');return value;}
function canonical(value,depth=0,budget={nodes:0}){
 if(depth>24||++budget.nodes>20000)throw fail('youtube_upload_card_review_unavailable');
 if(value===null||typeof value==='boolean')return value;
 if(typeof value==='string'){if(!text(value,MAX_REVIEW))throw fail('youtube_upload_card_review_unavailable');return value;}
 if(typeof value==='number'){if(!Number.isFinite(value))throw fail('youtube_upload_card_review_unavailable');return value;}
 if(Array.isArray(value)){if(value.length>20000||Object.keys(value).length!==value.length)throw fail('youtube_upload_card_review_unavailable');return value.map(item=>canonical(item,depth+1,budget));}
 if(!plain(value))throw fail('youtube_upload_card_review_unavailable');const fields=Object.getOwnPropertyDescriptors(value);
 if(Object.values(fields).some(field=>!Object.hasOwn(field,'value')||!field.enumerable))throw fail('youtube_upload_card_review_unavailable');
 return Object.fromEntries(Object.keys(fields).sort().map(key=>[key,canonical(fields[key].value,depth+1,budget)]));
}
function digest(value){const encoded=JSON.stringify(canonical(value));if(Buffer.byteLength(encoded)>MAX_REVIEW)throw fail('youtube_upload_card_review_unavailable');return hash(encoded);}
function normalize(input){
 strict(input,['requestId','assetId','channelId','title','description','tags','madeForKids','syntheticMedia','publishAt']);
 if(!uuid(input.requestId)||typeof input.assetId!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(input.assetId)||typeof input.channelId!=='string'||!/^UC[A-Za-z0-9_-]{22}$/.test(input.channelId)
  ||!text(input.title,100)||!input.title.trim()||/[<>\x00-\x1f\x7f]/.test(input.title))throw fail('youtube_upload_card_invalid_request');
 const description=input.description??'',tags=input.tags??[];
 if(!text(description,5000)||Buffer.byteLength(description)>5000||/[<>]/.test(description)||!Array.isArray(tags)||tags.length>50||tags.some(value=>!text(value,100)||!value.trim())||tags.join(',').length>500
  ||input.madeForKids!==undefined&&typeof input.madeForKids!=='boolean'||input.syntheticMedia!==undefined&&typeof input.syntheticMedia!=='boolean')throw fail('youtube_upload_card_invalid_request');
 const schedule=Object.hasOwn(input,'publishAt')?{publishAt:input.publishAt}:{};
 normalizeSchedule('upload',schedule,fail);
 return {...schedule,requestId:input.requestId.toLowerCase(),assetId:input.assetId,channelId:input.channelId,title:input.title.trim(),description,tags:[...tags],privacyStatus:'private',...(input.madeForKids===undefined?{}:{madeForKids:input.madeForKids}),...(input.syntheticMedia===undefined?{}:{syntheticMedia:input.syntheticMedia})};
}
function summarize(review,input){
 const channel=review?.target?.channel,asset=review?.asset;
 if(!plain(review)||review.action!=='upload'||!plain(review.input)||review.input.privacyStatus!=='private'||!hex(review.accountBinding)
  ||['assetId','channelId','title','description','tags','privacyStatus'].some(key=>digest(review.input[key])!==digest(input[key]))
  ||review.input.publishAt!==input.publishAt
  ||Object.hasOwn(review.input,'madeForKids')!==Object.hasOwn(input,'madeForKids')||review.input.madeForKids!==input.madeForKids
  ||Object.hasOwn(review.input,'syntheticMedia')!==Object.hasOwn(input,'syntheticMedia')||review.input.syntheticMedia!==input.syntheticMedia
  ||!plain(channel)||channel.id!==input.channelId||!text(channel.title,200)||!plain(asset)||asset.assetId!==input.assetId
  ||!text(asset.filename,240)||!asset.filename||/[\\/:]/.test(asset.filename)||!Number.isSafeInteger(asset.bytes)||asset.bytes<1||asset.bytes>MAX_VIDEO
  ||!['video/mp4','video/webm','video/quicktime','video/x-matroska'].includes(asset.mimeType)||!hex(asset.fingerprint))throw fail('youtube_upload_card_review_unavailable');
 return {input:structuredClone(input),target:{channel:{id:channel.id,title:channel.title}},asset:{assetId:asset.assetId,filename:asset.filename,bytes:asset.bytes,mimeType:asset.mimeType,fingerprint:asset.fingerprint}};
}

// Only a currently active card-owner dispatch can mint this authority. JSON,
// caller headers and an arbitrary confirmationSource cannot manufacture it.
export function getYouTubeUploadCardApproval(proof){
 try{const held=approvals.get(proof);if(!held||!held.valid()||held.claims.input.privacyStatus!=='private'||held.claims.review.action!=='upload'||held.claims.review.input.privacyStatus!=='private')return undefined;return structuredClone(held.claims);}catch{return undefined;}
}

export async function createYouTubeUploadCard({dataDir,prepareReview,executePrivateUpload,readJob,readProcessing,isPrincipalCurrent,isAccountCurrent=()=>true,now=Date.now,ttlMs=600000}={}){
 if(typeof dataDir!=='string'||!dataDir||[prepareReview,executePrivateUpload,readJob,isPrincipalCurrent,isAccountCurrent,now].some(value=>typeof value!=='function')||readProcessing!==undefined&&typeof readProcessing!=='function'||!Number.isInteger(ttlMs)||ttlMs<1000||ttlMs>600000)throw fail('youtube_upload_card_invalid_request');
 const directory=join(dataDir,'youtube','private-upload-cards'),file=join(directory,'cards.json');
 let state={version:1,cards:[]},tail=Promise.resolve(),closed=false;
 const capabilities=new Map(),dispatches=new Set(),proofs=new Set(),processingReads=new Set(),iso=()=>new Date(now()).toISOString();
 const assertOpen=signal=>{if(closed)throw fail('youtube_upload_card_closed');if(signal?.aborted)throw fail('youtube_upload_card_canceled');};
 const identity=value=>{if(!text(value,1024)||!value||/\s/.test(value))throw fail('youtube_upload_card_forbidden');return hash(value);};
 const currentPrincipal=principal=>{try{return isPrincipalCurrent(principal)===true;}catch{return false;}};
 const currentAccount=binding=>{try{return isAccountCurrent(binding)===true;}catch{return false;}};
 function context(options,row,{requireRun=false}={}){const run=identity(options?.principal),connection=identity(options?.connectionPrincipal);if(!currentPrincipal(options.principal))throw fail('youtube_upload_card_forbidden');if(row&&(row.connectionHash!==connection||!currentAccount(row.accountBinding)))throw fail('youtube_upload_card_not_found');if(row&&requireRun&&row.principalHash!==run)throw fail('youtube_upload_card_forbidden');return {run,connection};}
 const projected=row=>({cardId:row.cardId,requestId:row.requestId,operationId:row.cardId,status:row.status,createdAt:row.createdAt,expiresAt:row.expiresAt,reviewDigest:row.reviewDigest,review:structuredClone(row.review),...(row.decision?{decision:row.decision,decidedAt:row.decidedAt}:{}),...(row.reason?{reason:row.reason}:{}),...(row.jobId?{jobId:row.jobId}:{}),...(row.job?{uploadStatus:row.job.status,job:structuredClone(row.job)}:{}),...(row.status==='complete'&&row.job?.videoId?{videoId:row.job.videoId,url:row.job.url}:{}),uploadExecuted:row.status==='complete'});
 async function publish(next){let temporary;try{
  const encoded=JSON.stringify(next)+'\n';if(next.cards.length>MAX_RECORDS||Buffer.byteLength(encoded)>MAX_BYTES)throw fail('youtube_upload_card_capacity');await ensureTunnelDirectory(directory);await inspectTunnelPath(file,{allowMissing:true});temporary=join(directory,'.card-'+randomUUID()+'.tmp');
  const handle=await open(temporary,'wx',0o600);try{await handle.writeFile(encoded);await handle.sync();}finally{await handle.close();}
  await replaceAtomicFile(temporary,file,{beforeAttempt:async()=>{await inspectTunnelPath(temporary);await inspectTunnelPath(file,{allowMissing:true});}});temporary=undefined;
 }catch(error){throw fail(error?.code==='youtube_upload_card_capacity'?error.code:'youtube_upload_card_storage');}finally{if(temporary)try{await inspectTunnelPath(temporary);await unlink(temporary);}catch{/* Keep only an owner-created bounded stage. */}}}
 async function change(mutator){const next=structuredClone(state),result=mutator(next);await publish(next);state=next;return result;}
 function sanitizedJob(value,row){
  const native=plain(value?.job)?value.job:value;
  if(!plain(native)||!uuid(native.jobId)||native.operationId!==row.cardId||native.action!=='upload'||!nativeStates.includes(native.status)||row.jobId&&row.jobId!==native.jobId)throw fail('youtube_upload_card_review_unavailable');
  const total=row.review.asset.bytes,bytes=Number.isSafeInteger(native.bytesSent)&&native.bytesSent>=0&&native.bytesSent<=total?native.bytesSent:0;
  const output={jobId:native.jobId,status:native.status,bytesSent:bytes,totalBytes:total};
  if(['queued','checking','initiating','uploading','executing','complete','needs-review','recovered','failed','interrupted'].includes(native.phase))output.phase=native.phase;
  const errors=[...Object.keys(scheduleErrors),'youtube_invalid_request','youtube_auth_required','youtube_scope_required','youtube_network','youtube_quota_exceeded','youtube_api_disabled','youtube_permission_denied','youtube_api_error','youtube_storage_unavailable','youtube_canceled','youtube_closed','youtube_review_stale','youtube_asset_changed','youtube_asset_invalid','youtube_upload_uncertain','youtube_upload_expired','youtube_mutation_uncertain'];
  if(errors.includes(native.errorCode))output.errorCode=native.errorCode;
  if(native.status==='complete'){
   const result=plain(native.result)?native.result:native;
   if(typeof result.videoId!=='string'||!/^[A-Za-z0-9_-]{11}$/.test(result.videoId)||result.privacyStatus!=='private'||result.channelId!==undefined&&result.channelId!==row.input.channelId||result.assetId!==undefined&&result.assetId!==row.input.assetId)throw fail('youtube_upload_card_review_unavailable');
   if(result.publishAt!==row.input.publishAt)throw fail('youtube_upload_card_review_unavailable');
   if(result.publishAt)output.publishAt=result.publishAt;
   output.videoId=result.videoId;output.url='https://www.youtube.com/watch?v='+encodeURIComponent(result.videoId);output.bytesSent=total;
  }
  return output;
 }
 try{await inspectTunnelPath(file,{allowMissing:true});const info=await lstat(file);if(!info.isFile()||info.nlink!==1||info.size>MAX_BYTES)throw fail('youtube_upload_card_storage');const stored=JSON.parse(await readFile(file,'utf8'));strict(stored,['version','cards']);if(stored.version!==1||!Array.isArray(stored.cards)||stored.cards.length>MAX_RECORDS)throw fail('youtube_upload_card_storage');
  const ids=new Set(),requests=new Set();for(const row of stored.cards){strict(row,['cardId','requestId','principalHash','connectionHash','accountBinding','inputDigest','capabilityHash','input','reviewDigest','review','status','createdAt','expiresAt','updatedAt','decision','decidedAt','reason','jobId','job']);
   if(!uuid(row.cardId)||!uuid(row.requestId)||ids.has(row.cardId)||requests.has(row.requestId)||!hex(row.principalHash)||!hex(row.connectionHash)||!hex(row.accountBinding)||!hex(row.inputDigest)||!hex(row.capabilityHash)||!hex(row.reviewDigest)||!cardStates.includes(row.status)
    ||!text(row.createdAt,32)||!Number.isFinite(Date.parse(row.createdAt))||!text(row.expiresAt,32)||!Number.isFinite(Date.parse(row.expiresAt))||!plain(row.input)||row.input.privacyStatus!=='private'||row.input.requestId!==row.requestId)throw fail('youtube_upload_card_storage');
   const normalized=normalize(Object.fromEntries(Object.entries(row.input).filter(([key])=>key!=='privacyStatus')));strict(row.review,['input','target','asset']);strict(row.review.target,['channel']);strict(row.review.target.channel,['id','title']);strict(row.review.asset,['assetId','filename','bytes','mimeType','fingerprint']);
   const summary=summarize({action:'upload',input:normalized,accountBinding:row.accountBinding,target:row.review.target,asset:row.review.asset},normalized);
   if(digest(normalized)!==row.inputDigest||digest(row.review)!==digest(summary)||row.reason!==undefined&&!reasons.includes(row.reason)||row.jobId!==undefined&&!uuid(row.jobId)
    ||['dispatching',...nativeStates].includes(row.status)&&row.decision!=='approve'||row.status==='denied'&&row.decision!=='deny'||['pending','expired','stale'].includes(row.status)&&row.decision!==undefined
    ||row.decision!==undefined&&(!text(row.decidedAt,32)||!Number.isFinite(Date.parse(row.decidedAt))))throw fail('youtube_upload_card_storage');
   if(row.job){strict(row.job,['jobId','status','bytesSent','totalBytes','phase','errorCode','videoId','url','publishAt']);if(!uuid(row.job.jobId)||row.jobId!==row.job.jobId||!nativeStates.includes(row.job.status)||row.job.totalBytes!==summary.asset.bytes||!Number.isSafeInteger(row.job.bytesSent)||row.job.bytesSent<0||row.job.bytesSent>row.job.totalBytes||row.decision!=='approve'||row.status!=='uncertain'&&row.status!==row.job.status)throw fail('youtube_upload_card_storage');
    const reconstructed=sanitizedJob({...row.job,operationId:row.cardId,action:'upload',...(row.job.status==='complete'?{result:{videoId:row.job.videoId,...(row.job.publishAt?{publishAt:row.job.publishAt}:{}),privacyStatus:'private',channelId:row.input.channelId,assetId:row.input.assetId}}:{})},row);
    if(digest(reconstructed)!==digest(row.job))throw fail('youtube_upload_card_storage');
   }
   if(row.status==='complete'&&!row.job)throw fail('youtube_upload_card_storage');ids.add(row.cardId);requests.add(row.requestId);
  }
  state=stored;if(state.cards.some(row=>['pending','dispatching'].includes(row.status))){for(const row of state.cards)if(row.status==='pending'){row.status='expired';row.reason='restarted';}else if(row.status==='dispatching'){row.status='uncertain';row.reason='restarted';}await publish(state);}
 }catch(error){if(error?.code!=='ENOENT')throw fail('youtube_upload_card_storage');}
 function queued(operation,signal){const task=tail.then(async()=>{assertOpen(signal);return operation();});tail=task.catch(()=>{});return task.catch(error=>{throw youtubeCardReviewError(error)||fail(Object.hasOwn(definitions,error?.code)?error.code:'youtube_upload_card_storage');});}
 const find=id=>{if(!uuid(id))throw fail('youtube_upload_card_invalid_request');const row=state.cards.find(value=>value.cardId===id.toLowerCase());if(!row)throw fail('youtube_upload_card_not_found');return row;};
 async function mark(cardId,patch){await change(next=>{Object.assign(next.cards.find(row=>row.cardId===cardId),patch,{updatedAt:iso()});});return find(cardId);}
 async function expire(row,options){if(row.status==='pending'&&(Date.parse(row.expiresAt)<=now()||row.principalHash!==identity(options.principal))){const reason=row.principalHash!==identity(options.principal)?'run-changed':'timeout';const current=await mark(row.cardId,{status:'expired',reason});capabilities.delete(row.cardId);return current;}return row;}
 async function verify(input,options){try{const review=await prepareReview(structuredClone(input),{signal:options.signal});assertOpen(options.signal);context(options);const summary=summarize(review,input);if(!currentAccount(review.accountBinding))throw fail('youtube_upload_card_not_found');return {full:structuredClone(review),accountBinding:review.accountBinding,reviewDigest:digest(review),review:summary};}catch(error){if(['youtube_upload_card_canceled','youtube_upload_card_closed','youtube_upload_card_forbidden','youtube_upload_card_not_found'].includes(error?.code))throw error;if(options.signal?.aborted)throw fail('youtube_upload_card_canceled');throw youtubeCardReviewError(error)||fail('youtube_upload_card_review_unavailable');}}
 async function invalidate(row){capabilities.delete(row.cardId);return mark(row.cardId,{status:'stale',reason:'review-changed'});}
 async function reconcile(row,options){
  if(row.decision!=='approve'||['complete','failed'].includes(row.status))return row;context(options,row);
  try{const result=await readJob({operationId:row.cardId,...(row.jobId?{jobId:row.jobId}:{})},{signal:options.signal});assertOpen(options.signal);context(options,row);if(!result)return mark(row.cardId,{status:'uncertain',reason:'job-not-confirmed'});const job=sanitizedJob(result,row);return mark(row.cardId,{status:job.status,jobId:job.jobId,job,reason:undefined});}
  catch(error){if(['youtube_upload_card_canceled','youtube_upload_card_closed','youtube_upload_card_forbidden','youtube_upload_card_not_found'].includes(error?.code))throw error;return mark(row.cardId,{status:'uncertain',reason:'job-read-unavailable'});}
 }
 async function dispatch(row,full,options){
  const controller=new AbortController();dispatches.add(controller);let proof;
  try{assertOpen();context(options,row,{requireRun:true});const claims={operationId:row.cardId,toolName:TOOL,confirmationSource:SOURCE,input:structuredClone(full.input),review:structuredClone(full)};proof=Object.freeze({operationId:row.cardId,toolName:TOOL,confirmationSource:SOURCE});const until=now()+60000;
   proofs.add(proof);approvals.set(proof,{claims,valid:()=>!closed&&proofs.has(proof)&&now()<=until&&currentPrincipal(options.principal)&&currentAccount(row.accountBinding)});
   const {requestId,...nativeInput}=row.input;void requestId;
   const reply=await executePrivateUpload(structuredClone(nativeInput),{operationExecution:proof,signal:controller.signal});
   if(uuid(reply?.jobId))row=await mark(row.cardId,{jobId:reply.jobId});else row=await mark(row.cardId,{status:'uncertain',reason:'dispatch-unconfirmed'});
  }catch{row=await mark(row.cardId,{status:'uncertain',reason:'dispatch-unconfirmed'});}
  finally{if(proof){proofs.delete(proof);approvals.delete(proof);}dispatches.delete(controller);}
  assertOpen();context(options,row);return reconcile(row,options);
 }
 function prepare(input,options={}){return queued(async()=>{
  const normalized=normalize(input),who=context(options),inputDigest=digest(normalized),existing=state.cards.find(row=>row.requestId===normalized.requestId);
  if(existing){context(options,existing);if(existing.inputDigest!==inputDigest)throw fail('youtube_upload_card_conflict');let row=await expire(existing,options);if(row.status!=='pending')return projected(await reconcile(row,options));const reviewed=await verify(normalized,options);row=await expire(row,options);if(row.status!=='pending')return projected(row);if(reviewed.reviewDigest!==row.reviewDigest)return projected(await invalidate(row));const raw=capabilities.get(row.cardId);if(!raw)throw fail('youtube_upload_card_storage');return {...projected(row),capability:raw};}
  if(state.cards.length>=MAX_RECORDS)throw fail('youtube_upload_card_capacity');const reviewed=await verify(normalized,options),raw=randomBytes(32).toString('base64url');
  const created=now(),createdAt=new Date(created).toISOString();
  const publishAt = reviewed.review.input.publishAt;
  if (publishAt && Date.parse(publishAt) <= created) throw fail('youtube_schedule_expired');
  const expires = publishAt ? Math.min(created + ttlMs, Date.parse(publishAt)) : created + ttlMs;
  const row={cardId:randomUUID(),requestId:normalized.requestId,principalHash:who.run,connectionHash:who.connection,accountBinding:reviewed.accountBinding,inputDigest,capabilityHash:hash(raw),input:normalized,reviewDigest:reviewed.reviewDigest,review:reviewed.review,status:'pending',createdAt,expiresAt:new Date(expires).toISOString()};
  await change(next=>{next.cards.push(row);});capabilities.set(row.cardId,raw);return {...projected(row),capability:raw};
 },options.signal);}
 function status(cardId,options={}){return queued(async()=>{let row=find(cardId);context(options,row);row=await expire(row,options);return projected(await reconcile(row,options));},options.signal);}
 function decide(input,options={}){return queued(async()=>{
  strict(input,['cardId','capability','decision','reviewedPublishAt']);if(!cap(input.capability)||!['approve','deny'].includes(input.decision))throw fail('youtube_upload_card_invalid_request');let row=find(input.cardId);context(options,row);row=await expire(row,options);if(row.status==='expired')return projected(row);context(options,row,{requireRun:true});
  if(!timingSafeEqual(Buffer.from(row.capabilityHash,'hex'),Buffer.from(hash(input.capability),'hex')))throw fail('youtube_upload_card_capability_invalid');
  if(row.status!=='pending'){if(row.decision&&row.decision!==input.decision)throw fail('youtube_upload_card_conflict');return {...projected(await reconcile(row,options)),deduplicated:true};}
  if(input.decision==='deny'){capabilities.delete(row.cardId);return projected(await mark(row.cardId,{status:'denied',decision:'deny',decidedAt:iso()}));}
  // A cached card that did not display the schedule cannot approve it.
  if (input.reviewedPublishAt !== row.review.input.publishAt) throw fail('youtube_upload_card_conflict');
  const reviewed=await verify(row.input,options);context(options,row,{requireRun:true});row=await expire(row,options);if(row.status!=='pending')return projected(row);if(reviewed.reviewDigest!==row.reviewDigest)return projected(await invalidate(row));
  // This durable claim precedes the only executor call. Interrupted claims are
  // reconciled by this same operationId and are never automatically dispatched.
  row=await mark(row.cardId,{status:'dispatching',decision:'approve',decidedAt:iso()});capabilities.delete(row.cardId);return projected(await dispatch(row,reviewed.full,options));
 },options.signal);}
 async function attachProcessing(result,options){
  if(!readProcessing||result.status!=='complete')return result;
  const row=find(result.cardId),videoId=row.job?.videoId,channelId=row.input.channelId;assertOpen(options.signal);context(options,row);
  const controller=new AbortController(),abort=()=>controller.abort();processingReads.add(controller);options.signal?.addEventListener('abort',abort,{once:true});
  try{const processing=await readYouTubeCardProcessing(readProcessing,{videoId,channelId,signal:controller.signal});assertOpen(options.signal);context(options,row);return {...result,processing};}
  finally{options.signal?.removeEventListener('abort',abort);processingReads.delete(controller);}
 }
 const withProcessing=operation=>(input,options={})=>operation(input,options).then(result=>attachProcessing(result,options));
 return {prepare:withProcessing(prepare),status:withProcessing(status),decide:withProcessing(decide),async close(){closed=true;for(const controller of processingReads)controller.abort();for(const controller of dispatches)controller.abort();for(const proof of proofs)approvals.delete(proof);proofs.clear();await tail;capabilities.clear();}};
}
