import { normalizeSchedule, scheduleErrors } from './youtube-scheduling.mjs';
import { youtubeCardReviewError } from './youtube-card-review-errors.mjs';
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {lstat,open,readFile,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {ensureTunnelDirectory,inspectTunnelPath} from './mcp-tunnel-storage.mjs';
import {replaceAtomicFile} from './atomic-file-replace.mjs';
import {readYouTubeCardProcessing} from './youtube-action-card-processing.mjs';

const SOURCE='app-card-youtube-action';
const tools={upload:'awiw_youtube_video_upload',video_update:'awiw_youtube_video_update',playlist_create:'awiw_youtube_playlist_create',playlist_add:'awiw_youtube_playlist_video_add',playlist_remove:'awiw_youtube_playlist_video_remove',comment_reply:'awiw_youtube_comment_reply'};
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const remoteId=value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,200}$/.test(value);
const privacy=value=>['private','unlisted','public'].includes(value);
const pick=(value,keys)=>Object.fromEntries(keys.filter(key=>value?.[key]!==undefined).map(key=>[key,structuredClone(value[key])]));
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
 youtube_action_card_invalid_request:[400,'Use the exact YouTube action card fields.'],
 youtube_action_card_forbidden:[403,'Use the current authenticated YouTube action card connection.'],
 youtube_action_card_not_found:[404,'This YouTube action card is not available for this account and connection.'],
 youtube_action_card_capability_invalid:[403,'This YouTube action card capability is invalid.'],
 youtube_action_card_conflict:[409,'This request or decision conflicts with the original YouTube action card.'],
 youtube_action_card_review_unavailable:[503,'The exact YouTube action review could not be verified.'],
 youtube_action_card_capacity:[409,'The YouTube action card journal is full. Preserve its records before archiving.'],
 youtube_action_card_storage:[503,'The YouTube action card journal could not be safely read or saved.'],
 youtube_action_card_canceled:[499,'The YouTube action card request was canceled. Read the same card before repeating it.'],
 youtube_action_card_closed:[503,'The YouTube action card owner is closing.'],
};
const fail=code=>{const [statusCode,message]=definitions[code]||definitions.youtube_action_card_storage;return Object.assign(new Error(message),{statusCode,code:Object.hasOwn(definitions,code)?code:'youtube_action_card_storage'});};
function strict(value,keys){if(!plain(value)||Object.keys(value).some(key=>!keys.includes(key)))throw fail('youtube_action_card_invalid_request');return value;}
function canonical(value,depth=0,budget={nodes:0}){
 if(depth>24||++budget.nodes>20000)throw fail('youtube_action_card_review_unavailable');
 if(value===null||typeof value==='boolean')return value;
 if(typeof value==='string'){if(!text(value,MAX_REVIEW))throw fail('youtube_action_card_review_unavailable');return value;}
 if(typeof value==='number'){if(!Number.isFinite(value))throw fail('youtube_action_card_review_unavailable');return value;}
 if(Array.isArray(value)){if(value.length>20000||Object.keys(value).length!==value.length)throw fail('youtube_action_card_review_unavailable');return value.map(item=>canonical(item,depth+1,budget));}
 if(!plain(value))throw fail('youtube_action_card_review_unavailable');const fields=Object.getOwnPropertyDescriptors(value);
 if(Object.values(fields).some(field=>!Object.hasOwn(field,'value')||!field.enumerable))throw fail('youtube_action_card_review_unavailable');
 return Object.fromEntries(Object.keys(fields).sort().map(key=>[key,canonical(fields[key].value,depth+1,budget)]));
}
function digest(value){const encoded=JSON.stringify(canonical(value));if(Buffer.byteLength(encoded)>MAX_REVIEW)throw fail('youtube_action_card_review_unavailable');return hash(encoded);}
function normalize(value){
 let input;try{input=canonical(value);}catch{throw fail('youtube_action_card_invalid_request');}
 strict(input,['requestId','action','input']);
 if(!uuid(input.requestId)||!Object.hasOwn(tools,input.action)||!plain(input.input))throw fail('youtube_action_card_invalid_request');
 const action=input.action,result=structuredClone(input.input);
 const keys={upload:['assetId','channelId','title','description','tags','privacyStatus','categoryId','madeForKids','syntheticMedia','publishAt'],video_update:['videoId','title','description','tags','privacyStatus','madeForKids','syntheticMedia','publishAt'],playlist_create:['channelId','title','description','privacyStatus'],playlist_add:['playlistId','videoId'],playlist_remove:['playlistId','playlistItemId'],comment_reply:['parentId','text']}[action];
 strict(result,keys);
 for(const key of ['channelId','videoId'])if(result[key]!==undefined&&!id(result[key]))throw fail('youtube_action_card_invalid_request');
 for(const key of ['playlistId','playlistItemId','parentId'])if(result[key]!==undefined&&!remoteId(result[key]))throw fail('youtube_action_card_invalid_request');
 if(result.assetId!==undefined&&!(typeof result.assetId==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(result.assetId)))throw fail('youtube_action_card_invalid_request');
 if(result.title!==undefined&&(!text(result.title,action==='playlist_create'?150:100)||!result.title.trim()||/[<>]/.test(result.title)))throw fail('youtube_action_card_invalid_request');
 if(result.description!==undefined&&(!text(result.description,5000)||Buffer.byteLength(result.description)>5000||/[<>]/.test(result.description)))throw fail('youtube_action_card_invalid_request');
 if(result.tags!==undefined&&(!Array.isArray(result.tags)||result.tags.length>50||result.tags.some(item=>!text(item,100)||!item.trim())||result.tags.join(',').length>500))throw fail('youtube_action_card_invalid_request');
 if(result.privacyStatus!==undefined&&!privacy(result.privacyStatus)||result.madeForKids!==undefined&&typeof result.madeForKids!=='boolean'||result.syntheticMedia!==undefined&&typeof result.syntheticMedia!=='boolean'||result.categoryId!==undefined&&(typeof result.categoryId!=='string'||!/^\d{1,3}$/.test(result.categoryId)))throw fail('youtube_action_card_invalid_request');
 const required={upload:['assetId','channelId','title','privacyStatus'],video_update:['videoId'],playlist_create:['channelId','title'],playlist_add:['playlistId','videoId'],playlist_remove:['playlistId','playlistItemId'],comment_reply:['parentId','text']}[action];
 if(required.some(key=>result[key]===undefined)||action==='comment_reply'&&(!text(result.text,10000)||!result.text.trim())||action==='video_update'&&!['title','description','tags','privacyStatus','madeForKids','syntheticMedia','publishAt'].some(key=>result[key]!==undefined))throw fail('youtube_action_card_invalid_request');
 if(['upload','playlist_create'].includes(action)){result.description??='';result.privacyStatus??='private';}
 if(action==='upload'){result.tags??=[];result.categoryId??='22';}
 normalizeSchedule(action,result,fail);
 return {requestId:input.requestId.toLowerCase(),action,input:result};
}
function summarize(review,normalized,{stored=false}={}){
 const {action,input}=normalized,target=review?.target;
 if(!plain(review)||review.action!==action||!plain(review.input)||digest(review.input)!==digest(input)||!hex(review.accountBinding)||!plain(target))throw fail('youtube_action_card_review_unavailable');
 const out={action,input:structuredClone(input),target:{}};
 const valid=(condition)=>{if(!condition)throw fail('youtube_action_card_review_unavailable');};
 if(action==='upload'||action==='playlist_create'){
  valid(plain(target.channel)&&target.channel.id===input.channelId&&text(target.channel.title,200));out.target.channel=pick(target.channel,['id','title']);
  if(action==='upload'){const asset=review.asset;valid(plain(asset)&&asset.assetId===input.assetId&&text(asset.filename,240)&&asset.filename&&!/[\\/:]/.test(asset.filename)&&Number.isSafeInteger(asset.bytes)&&asset.bytes>=1&&asset.bytes<=MAX_VIDEO&&['video/mp4','video/webm','video/quicktime','video/x-matroska'].includes(asset.mimeType)&&hex(asset.fingerprint));out.asset=pick(asset,['assetId','filename','bytes','mimeType','fingerprint']);}
 }
 if(action==='video_update'){
  valid(target.videoId===input.videoId&&id(target.channelId)&&plain(target.before)&&plain(target.before.snippet)&&plain(target.before.status)&&plain(target.after)&&target.after.id===input.videoId);
  valid(text(target.before.snippet.title,200)&&text(target.before.snippet.description??'',5000)&&privacy(target.before.status.privacyStatus));
  for(const key of ['title','description','tags'])if(input[key]!==undefined)valid(plain(target.after.snippet)&&digest(target.after.snippet[key])===digest(input[key]));
  if(Object.hasOwn(input,'publishAt'))valid(target.before.status.privacyStatus==='private'&&target.after.status?.privacyStatus==='private'&&(target.after.status?.publishAt??null)===input.publishAt&&!target.after.snippet);
  if(input.privacyStatus!==undefined)valid(target.after.status?.privacyStatus===input.privacyStatus);
  if(input.madeForKids!==undefined)valid(target.after.status?.selfDeclaredMadeForKids===input.madeForKids);
  const statusKeys = ['privacyStatus','selfDeclaredMadeForKids'];
  if (Object.hasOwn(input,'publishAt')) statusKeys.push('publishAt');
  if (input.syntheticMedia !== undefined) {
    // Older saved summaries omitted the disclosure. They are read as historical
    // records only; pending cards from a previous run always expire.
    const legacy = stored && plain(target.after.status) && !Object.hasOwn(target.before.status,'containsSyntheticMedia') && !Object.hasOwn(target.after.status,'containsSyntheticMedia');
    valid(legacy || target.after.status?.containsSyntheticMedia === input.syntheticMedia);
    statusKeys.push('containsSyntheticMedia');
  }
  out.target={videoId:input.videoId,channelId:target.channelId,before:{snippet:pick(target.before.snippet,['title','description','tags']),status:pick(target.before.status,statusKeys)},after:{id:input.videoId,...(target.after.snippet?{snippet:pick(target.after.snippet,['title','description','tags'])}:{}),...(target.after.status?{status:pick(target.after.status,statusKeys)}:{})}};
 }
 if(action==='playlist_add'||action==='playlist_remove'){
  valid(target.playlistId===input.playlistId&&id(target.channelId)&&text(target.title,200));out.target=pick(target,['playlistId','channelId','title']);
  if(action==='playlist_add'){valid(plain(target.video)&&target.video.id===input.videoId&&text(target.video.title,200));out.target.video=pick(target.video,['id','title']);}
  else{valid(plain(target.item)&&target.item.id===input.playlistItemId&&id(target.item.videoId)&&text(target.item.title,200));out.target.item=pick(target.item,['id','videoId','title']);}
 }
 if(action==='comment_reply'){valid(target.parentId===input.parentId&&id(target.videoId)&&text(target.text,1000)&&text(target.authorDisplayName,200));out.target=pick(target,['parentId','videoId','text','authorDisplayName']);}
 return canonical(out);
}

// Only a currently active card-owner dispatch can mint this authority. JSON,
// caller headers and an arbitrary confirmationSource cannot manufacture it.
export function getYouTubeActionCardApproval(proof){
 try{const held=approvals.get(proof);if(!held||!held.valid()||!Object.hasOwn(tools,held.claims.action)||held.claims.review.action!==held.claims.action||held.claims.toolName!==tools[held.claims.action]||digest(held.claims.input)!==digest(held.claims.review.input))return undefined;return structuredClone(held.claims);}catch{return undefined;}
}

export async function createYouTubeActionCard({dataDir,prepareReview,executeMutation,readJob,readProcessing,isPrincipalCurrent,isAccountCurrent,now=Date.now,ttlMs=600000}={}){
 if(typeof dataDir!=='string'||!dataDir||[prepareReview,executeMutation,readJob,isPrincipalCurrent,isAccountCurrent,now].some(value=>typeof value!=='function')||readProcessing!==undefined&&typeof readProcessing!=='function'||!Number.isInteger(ttlMs)||ttlMs<1000||ttlMs>600000)throw fail('youtube_action_card_invalid_request');
 const directory=join(dataDir,'youtube','action-cards'),file=join(directory,'cards.json');
 let state={version:1,cards:[]},tail=Promise.resolve(),closed=false;
 const capabilities=new Map(),dispatches=new Set(),proofs=new Set(),processingReads=new Set(),iso=()=>new Date(now()).toISOString();
 const assertOpen=signal=>{if(closed)throw fail('youtube_action_card_closed');if(signal?.aborted)throw fail('youtube_action_card_canceled');};
 const identity=value=>{if(!text(value,1024)||!value||/\s/.test(value))throw fail('youtube_action_card_forbidden');return hash(value);};
 const currentPrincipal=principal=>{try{return isPrincipalCurrent(principal)===true;}catch{return false;}};
 const currentAccount=binding=>{try{return isAccountCurrent(binding)===true;}catch{return false;}};
 function context(options,row,{requireRun=false}={}){const run=identity(options?.principal),connection=identity(options?.connectionPrincipal);if(!currentPrincipal(options.principal))throw fail('youtube_action_card_forbidden');if(row&&(row.connectionHash!==connection||!currentAccount(row.accountBinding)))throw fail('youtube_action_card_not_found');if(row&&requireRun&&row.principalHash!==run)throw fail('youtube_action_card_forbidden');return {run,connection};}
 const projected=row=>({cardId:row.cardId,requestId:row.requestId,operationId:row.cardId,action:row.input.action,status:row.status,createdAt:row.createdAt,expiresAt:row.expiresAt,reviewDigest:row.reviewDigest,review:structuredClone(row.review),...(row.decision?{decision:row.decision,decidedAt:row.decidedAt}:{}),...(row.reason?{reason:row.reason}:{}),...(row.jobId?{jobId:row.jobId}:{}),...(row.job?{changeStatus:row.job.status,job:structuredClone(row.job)}:{}),changeExecuted:row.status==='complete'});
 async function publish(next){let temporary;try{
  const encoded=JSON.stringify(next)+'\n';if(next.cards.length>MAX_RECORDS||Buffer.byteLength(encoded)>MAX_BYTES)throw fail('youtube_action_card_capacity');await ensureTunnelDirectory(directory);await inspectTunnelPath(file,{allowMissing:true});temporary=join(directory,'.card-'+randomUUID()+'.tmp');
  const handle=await open(temporary,'wx',0o600);try{await handle.writeFile(encoded);await handle.sync();}finally{await handle.close();}
  await replaceAtomicFile(temporary,file,{beforeAttempt:async()=>{await inspectTunnelPath(temporary);await inspectTunnelPath(file,{allowMissing:true});}});temporary=undefined;
 }catch(error){throw fail(error?.code==='youtube_action_card_capacity'?error.code:'youtube_action_card_storage');}finally{if(temporary)try{await inspectTunnelPath(temporary);await unlink(temporary);}catch{/* Keep only an owner-created bounded stage. */}}}
 async function change(mutator){const next=structuredClone(state),result=mutator(next);await publish(next);state=next;return result;}
 function sanitizedJob(value,row){
  const native=plain(value?.job)?value.job:value,{action,input}=row.input;
  if(!plain(native)||!uuid(native.jobId)||native.operationId!==row.cardId||native.action!==action||!nativeStates.includes(native.status)||row.jobId&&row.jobId!==native.jobId)throw fail('youtube_action_card_review_unavailable');
  const output={jobId:native.jobId,status:native.status};
  if(['queued','checking','initiating','uploading','executing','complete','needs-review','recovered','failed','interrupted'].includes(native.phase))output.phase=native.phase;
  const errors=[...Object.keys(scheduleErrors),'youtube_invalid_request','youtube_auth_required','youtube_scope_required','youtube_network','youtube_quota_exceeded','youtube_api_disabled','youtube_permission_denied','youtube_api_error','youtube_storage_unavailable','youtube_canceled','youtube_closed','youtube_review_stale','youtube_asset_changed','youtube_asset_invalid','youtube_upload_uncertain','youtube_upload_expired','youtube_mutation_uncertain'];
  if(errors.includes(native.errorCode))output.errorCode=native.errorCode;
  if(action==='upload'){const total=row.review.asset.bytes;output.totalBytes=total;output.bytesSent=Number.isSafeInteger(native.bytesSent)&&native.bytesSent>=0&&native.bytesSent<=total?native.bytesSent:0;}
  if(native.status==='complete'){
   const result=native.result;if(!plain(result))throw fail('youtube_action_card_review_unavailable');const valid=condition=>{if(!condition)throw fail('youtube_action_card_review_unavailable');};
   if(Object.hasOwn(input,'publishAt'))valid(result.publishAt===input.publishAt);
   if(action==='upload'){valid(typeof result.videoId==='string'&&/^[A-Za-z0-9_-]{11}$/.test(result.videoId)&&result.privacyStatus===input.privacyStatus&&result.channelId===input.channelId&&result.assetId===input.assetId);output.result={...(input.publishAt?{publishAt:input.publishAt}:{}),videoId:result.videoId,privacyStatus:result.privacyStatus,assetId:input.assetId,channelId:input.channelId,url:'https://www.youtube.com/watch?v='+encodeURIComponent(result.videoId)};output.bytesSent=output.totalBytes;}
   if(action==='video_update'){valid(result.id===input.videoId&&result.videoId===input.videoId);output.result={...(Object.hasOwn(input,'publishAt')?{publishAt:input.publishAt}:{}),id:input.videoId,videoId:input.videoId,url:'https://www.youtube.com/watch?v='+encodeURIComponent(input.videoId)};}
   if(action==='playlist_create'){valid(id(result.id)&&result.playlistId===result.id);output.result={id:result.id,playlistId:result.id,url:'https://www.youtube.com/playlist?list='+encodeURIComponent(result.id)};}
   if(action==='playlist_add'){valid(remoteId(result.id)&&result.playlistId===input.playlistId&&result.videoId===input.videoId);output.result={id:result.id,playlistId:input.playlistId,videoId:input.videoId,url:'https://www.youtube.com/watch?v='+encodeURIComponent(input.videoId)};}
   if(action==='playlist_remove'){valid(result.playlistId===input.playlistId);output.result={playlistId:input.playlistId};}
   if(action==='comment_reply'){valid(remoteId(result.id));output.result={id:result.id};}
  }
  return output;
 }
 try{await inspectTunnelPath(file,{allowMissing:true});const info=await lstat(file);if(!info.isFile()||info.nlink!==1||info.size>MAX_BYTES)throw fail('youtube_action_card_storage');const stored=JSON.parse(await readFile(file,'utf8'));strict(stored,['version','cards']);if(stored.version!==1||!Array.isArray(stored.cards)||stored.cards.length>MAX_RECORDS)throw fail('youtube_action_card_storage');
  const ids=new Set(),requests=new Set();for(const row of stored.cards){strict(row,['cardId','requestId','principalHash','connectionHash','accountBinding','inputDigest','capabilityHash','input','reviewDigest','review','status','createdAt','expiresAt','updatedAt','decision','decidedAt','reason','jobId','job']);
   if(!uuid(row.cardId)||!uuid(row.requestId)||ids.has(row.cardId)||requests.has(row.requestId)||!hex(row.principalHash)||!hex(row.connectionHash)||!hex(row.accountBinding)||!hex(row.inputDigest)||!hex(row.capabilityHash)||!hex(row.reviewDigest)||!cardStates.includes(row.status)
    ||!text(row.createdAt,32)||!Number.isFinite(Date.parse(row.createdAt))||!text(row.expiresAt,32)||!Number.isFinite(Date.parse(row.expiresAt))||Date.parse(row.expiresAt)<Date.parse(row.createdAt)||Date.parse(row.expiresAt)-Date.parse(row.createdAt)>600000||!plain(row.input)||row.input.requestId!==row.requestId)throw fail('youtube_action_card_storage');
   const normalized=normalize(row.input);strict(row.review,['action','input','target','asset']);
   const summary=summarize({action:normalized.action,input:normalized.input,accountBinding:row.accountBinding,target:row.review.target,...(row.review.asset?{asset:row.review.asset}:{})},normalized,{stored:true});
   if(digest(normalized)!==row.inputDigest||digest(row.review)!==digest(summary)||row.reason!==undefined&&!reasons.includes(row.reason)||row.jobId!==undefined&&!uuid(row.jobId)
    ||['dispatching',...nativeStates].includes(row.status)&&row.decision!=='approve'||row.status==='denied'&&row.decision!=='deny'||['pending','expired','stale'].includes(row.status)&&row.decision!==undefined
    ||row.decision!==undefined&&(!text(row.decidedAt,32)||!Number.isFinite(Date.parse(row.decidedAt))))throw fail('youtube_action_card_storage');
   if(row.job){strict(row.job,['jobId','status','bytesSent','totalBytes','phase','errorCode','result']);if(!uuid(row.job.jobId)||row.jobId!==row.job.jobId||!nativeStates.includes(row.job.status)||row.decision!=='approve'||row.status!=='uncertain'&&row.status!==row.job.status)throw fail('youtube_action_card_storage');
    const reconstructed=sanitizedJob({...row.job,operationId:row.cardId,action:normalized.action},row);if(digest(reconstructed)!==digest(row.job))throw fail('youtube_action_card_storage');
   }
   if(row.status==='complete'&&!row.job)throw fail('youtube_action_card_storage');ids.add(row.cardId);requests.add(row.requestId);
  }
  state=stored;if(state.cards.some(row=>['pending','dispatching'].includes(row.status))){for(const row of state.cards)if(row.status==='pending'){row.status='expired';row.reason='restarted';}else if(row.status==='dispatching'){row.status='uncertain';row.reason='restarted';}await publish(state);}
 }catch(error){if(error?.code!=='ENOENT')throw fail('youtube_action_card_storage');}
 function queued(operation,signal){const task=tail.then(async()=>{assertOpen(signal);return operation();});tail=task.catch(()=>{});return task.catch(error=>{throw youtubeCardReviewError(error)||fail(Object.hasOwn(definitions,error?.code)?error.code:'youtube_action_card_storage');});}
 const find=id=>{if(!uuid(id))throw fail('youtube_action_card_invalid_request');const row=state.cards.find(value=>value.cardId===id.toLowerCase());if(!row)throw fail('youtube_action_card_not_found');return row;};
 async function mark(cardId,patch){const row=find(cardId);if(Object.entries(patch).every(([key,value])=>JSON.stringify(row[key])===JSON.stringify(value)))return row;await change(next=>{Object.assign(next.cards.find(row=>row.cardId===cardId),patch,{updatedAt:iso()});});return find(cardId);}
 async function expire(row,options){if(row.status==='pending'&&(Date.parse(row.expiresAt)<=now()||row.principalHash!==identity(options.principal))){const reason=row.principalHash!==identity(options.principal)?'run-changed':'timeout';const current=await mark(row.cardId,{status:'expired',reason});capabilities.delete(row.cardId);return current;}return row;}
 async function verify(input,options){try{const review=await prepareReview(input.action,structuredClone(input.input),{signal:options.signal});assertOpen(options.signal);context(options);const summary=summarize(review,input);if(!currentAccount(review.accountBinding))throw fail('youtube_action_card_not_found');return {full:structuredClone(review),accountBinding:review.accountBinding,reviewDigest:digest(review),review:summary};}catch(error){if(['youtube_action_card_canceled','youtube_action_card_closed','youtube_action_card_forbidden','youtube_action_card_not_found'].includes(error?.code))throw error;if(options.signal?.aborted)throw fail('youtube_action_card_canceled');throw youtubeCardReviewError(error)||fail('youtube_action_card_review_unavailable');}}
 async function invalidate(row){capabilities.delete(row.cardId);return mark(row.cardId,{status:'stale',reason:'review-changed'});}
 async function reconcile(row,options){
  if(row.decision!=='approve'||['complete','failed'].includes(row.status))return row;context(options,row);
  try{const result=await readJob({operationId:row.cardId,action:row.input.action,...(row.jobId?{jobId:row.jobId}:{})},{signal:options.signal});assertOpen(options.signal);context(options,row);if(!result)return mark(row.cardId,{status:'uncertain',reason:'job-not-confirmed'});const job=sanitizedJob(result,row);if(row.status===job.status&&row.jobId===job.jobId&&row.reason===undefined&&row.job&&digest(row.job)===digest(job))return row;return mark(row.cardId,{status:job.status,jobId:job.jobId,job,reason:undefined});}
  catch(error){if(['youtube_action_card_canceled','youtube_action_card_closed','youtube_action_card_forbidden','youtube_action_card_not_found'].includes(error?.code))throw error;return mark(row.cardId,{status:'uncertain',reason:'job-read-unavailable'});}
 }
 async function dispatch(row,full,options){
  const controller=new AbortController();dispatches.add(controller);let proof;
  try{assertOpen();context(options,row,{requireRun:true});const claims={operationId:row.cardId,toolName:tools[row.input.action],confirmationSource:SOURCE,action:row.input.action,input:structuredClone(full.input),review:structuredClone(full)};proof=Object.freeze({operationId:row.cardId,toolName:tools[row.input.action],confirmationSource:SOURCE});const until=now()+60000;
   proofs.add(proof);approvals.set(proof,{claims,valid:()=>!closed&&proofs.has(proof)&&now()<=until&&currentPrincipal(options.principal)&&currentAccount(row.accountBinding)});
   const nativeInput=row.input.input;
   const reply=await executeMutation(row.input.action,structuredClone(nativeInput),{operationExecution:proof,signal:controller.signal});
   if(uuid(reply?.jobId))row=await mark(row.cardId,{jobId:reply.jobId});else row=await mark(row.cardId,{status:'uncertain',reason:'dispatch-unconfirmed'});
  }catch{row=await mark(row.cardId,{status:'uncertain',reason:'dispatch-unconfirmed'});}
  finally{if(proof){proofs.delete(proof);approvals.delete(proof);}dispatches.delete(controller);}
  assertOpen();context(options,row);return reconcile(row,options);
 }
 function prepare(input,options={}){return queued(async()=>{
  const normalized=normalize(input),who=context(options),inputDigest=digest(normalized),existing=state.cards.find(row=>row.requestId===normalized.requestId);
  if(existing){context(options,existing);if(existing.inputDigest!==inputDigest)throw fail('youtube_action_card_conflict');let row=await expire(existing,options);if(row.status!=='pending')return projected(await reconcile(row,options));const reviewed=await verify(normalized,options);row=await expire(row,options);if(row.status!=='pending')return projected(row);if(reviewed.reviewDigest!==row.reviewDigest)return projected(await invalidate(row));const raw=capabilities.get(row.cardId);if(!raw)throw fail('youtube_action_card_storage');return {...projected(row),capability:raw};}
  if(state.cards.length>=MAX_RECORDS)throw fail('youtube_action_card_capacity');const reviewed=await verify(normalized,options),raw=randomBytes(32).toString('base64url');
  const created=now(),createdAt=new Date(created).toISOString();
  const publishAt = reviewed.review.input.publishAt;
  if (publishAt && Date.parse(publishAt) <= created) throw fail('youtube_schedule_expired');
  const expires = publishAt ? Math.min(created + ttlMs, Date.parse(publishAt)) : created + ttlMs;
  const row={cardId:randomUUID(),requestId:normalized.requestId,principalHash:who.run,connectionHash:who.connection,accountBinding:reviewed.accountBinding,inputDigest,capabilityHash:hash(raw),input:normalized,reviewDigest:reviewed.reviewDigest,review:reviewed.review,status:'pending',createdAt,expiresAt:new Date(expires).toISOString()};
  await change(next=>{next.cards.push(row);});capabilities.set(row.cardId,raw);return {...projected(row),capability:raw};
 },options.signal);}
 function status(cardId,options={}){return queued(async()=>{let row=find(cardId);context(options,row);row=await expire(row,options);return projected(await reconcile(row,options));},options.signal);}
 function decide(input,options={}){return queued(async()=>{
  strict(input,['cardId','capability','decision','reviewedPublishAt']);if(!cap(input.capability)||!['approve','deny'].includes(input.decision))throw fail('youtube_action_card_invalid_request');let row=find(input.cardId);context(options,row);row=await expire(row,options);if(row.status==='expired')return projected(row);context(options,row,{requireRun:true});
  if(!timingSafeEqual(Buffer.from(row.capabilityHash,'hex'),Buffer.from(hash(input.capability),'hex')))throw fail('youtube_action_card_capability_invalid');
  if(row.status!=='pending'){if(row.decision&&row.decision!==input.decision)throw fail('youtube_action_card_conflict');return {...projected(await reconcile(row,options)),deduplicated:true};}
  if(input.decision==='deny'){capabilities.delete(row.cardId);return projected(await mark(row.cardId,{status:'denied',decision:'deny',decidedAt:iso()}));}
  // A cached card that did not display the schedule cannot approve it.
  if (input.reviewedPublishAt !== row.review.input.publishAt) throw fail('youtube_action_card_conflict');
  const reviewed=await verify(row.input,options);context(options,row,{requireRun:true});row=await expire(row,options);if(row.status!=='pending')return projected(row);if(reviewed.reviewDigest!==row.reviewDigest)return projected(await invalidate(row));
  // This durable claim precedes the only executor call. Interrupted claims are
  // reconciled by this same operationId and are never automatically dispatched.
  row=await mark(row.cardId,{status:'dispatching',decision:'approve',decidedAt:iso()});capabilities.delete(row.cardId);return projected(await dispatch(row,reviewed.full,options));
 },options.signal);}
 async function attachProcessing(result,options){
  if(!readProcessing||result.action!=='upload'||result.status!=='complete')return result;
  const row=find(result.cardId),videoId=row.job?.result?.videoId,channelId=row.input.input.channelId;assertOpen(options.signal);context(options,row);
  const controller=new AbortController(),abort=()=>controller.abort();processingReads.add(controller);options.signal?.addEventListener('abort',abort,{once:true});
  try{const processing=await readYouTubeCardProcessing(readProcessing,{videoId,channelId,signal:controller.signal});assertOpen(options.signal);context(options,row);return {...result,processing};}
  finally{options.signal?.removeEventListener('abort',abort);processingReads.delete(controller);}
 }
 const withProcessing=operation=>(input,options={})=>operation(input,options).then(result=>attachProcessing(result,options));
 return {prepare:withProcessing(prepare),status:withProcessing(status),decide:withProcessing(decide),async close(){closed=true;for(const controller of processingReads)controller.abort();for(const controller of dispatches)controller.abort();for(const proof of proofs)approvals.delete(proof);proofs.clear();await tail;capabilities.clear();}};
}
