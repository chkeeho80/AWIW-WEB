import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {lstat,open,readFile,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {ensureTunnelDirectory,inspectTunnelPath} from './mcp-tunnel-storage.mjs';
import {replaceAtomicFile} from './atomic-file-replace.mjs';

// This canary owns consent-card state only. It deliberately has no YouTube
// adapter, upload executor, operation-execution context or execution callback.
const MAX_RECORDS=1000,MAX_JOURNAL_BYTES=16*1024*1024,MAX_REVIEW_BYTES=128*1024;
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
const hash=value=>createHash('sha256').update(value).digest('hex');
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const capability=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
const text=(value,max)=>typeof value==='string'&&value.length<=max&&value.isWellFormed()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
const definitions={
 youtube_probe_invalid_request:[400,'Use the exact private-upload approval test fields.'],
 youtube_probe_principal_required:[403,'Use the authenticated approval-card connection.'],
 youtube_probe_not_found:[404,'This approval test is not available for this connection.'],
 youtube_probe_capability_invalid:[403,'This approval card capability is invalid.'],
 youtube_probe_conflict:[409,'This request or decision conflicts with the original approval test.'],
 youtube_probe_review_unavailable:[503,'The private-upload review could not be verified. No upload was performed.'],
 youtube_probe_capacity:[409,'The approval-test journal is full. Preserve its records before archiving.'],
 youtube_probe_storage:[503,'The approval-test journal could not be safely read or saved.'],
 youtube_probe_canceled:[499,'The approval test was canceled. No upload was performed.'],
 youtube_probe_closed:[503,'The approval-test owner is closing.'],
};
const fail=code=>{const [statusCode,message]=definitions[code]||definitions.youtube_probe_storage;return Object.assign(new Error(message),{statusCode,code:Object.hasOwn(definitions,code)?code:'youtube_probe_storage'});};
function strict(value,keys){if(!plain(value)||Object.keys(value).some(key=>!keys.includes(key)))throw fail('youtube_probe_invalid_request');return value;}
function canonical(value,depth=0,budget={nodes:0}){
 if(depth>24||++budget.nodes>20000)throw fail('youtube_probe_review_unavailable');
 if(value===null||typeof value==='boolean')return value;
 if(typeof value==='string'){if(!text(value,MAX_REVIEW_BYTES))throw fail('youtube_probe_review_unavailable');return value;}
 if(typeof value==='number'){if(!Number.isFinite(value))throw fail('youtube_probe_review_unavailable');return value;}
 if(Array.isArray(value)){if(value.length>20000||Object.keys(value).length!==value.length)throw fail('youtube_probe_review_unavailable');return value.map(item=>canonical(item,depth+1,budget));}
 if(!plain(value))throw fail('youtube_probe_review_unavailable');
 const descriptors=Object.getOwnPropertyDescriptors(value);
 if(Object.values(descriptors).some(field=>!Object.hasOwn(field,'value')||!field.enumerable))throw fail('youtube_probe_review_unavailable');
 return Object.fromEntries(Object.keys(descriptors).sort().map(key=>[key,canonical(descriptors[key].value,depth+1,budget)]));
}
function digest(value){const encoded=JSON.stringify(canonical(value));if(Buffer.byteLength(encoded)>MAX_REVIEW_BYTES)throw fail('youtube_probe_review_unavailable');return hash(encoded);}
function normalize(input){
 strict(input,['requestId','assetId','channelId','title','description','tags']);
 if(!uuid(input.requestId)||typeof input.assetId!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(input.assetId)
  ||typeof input.channelId!=='string'||!/^UC[A-Za-z0-9_-]{22}$/.test(input.channelId)
  ||!text(input.title,100)||!input.title.trim()||/[<>\x00-\x1f\x7f]/.test(input.title))throw fail('youtube_probe_invalid_request');
 const description=input.description??'',tags=input.tags??[];
 if(!text(description,5000)||Buffer.byteLength(description)>5000||/[<>]/.test(description)||!Array.isArray(tags)||tags.length>50
  ||tags.some(value=>!text(value,100)||!value.trim())||tags.join(',').length>500)throw fail('youtube_probe_invalid_request');
 return {requestId:input.requestId.toLowerCase(),assetId:input.assetId,channelId:input.channelId,title:input.title.trim(),description,tags:[...tags],privacyStatus:'private'};
}
function publicReview(review,input){
 const target=review?.target?.channel,asset=review?.asset;
 if(!plain(review)||review.action!=='upload'||!plain(review.input)||review.input.privacyStatus!=='private'||!hex(review.accountBinding)
  ||['assetId','channelId','title','description','tags','privacyStatus'].some(key=>digest(review.input[key])!==digest(input[key]))
  ||!plain(target)||target.id!==input.channelId||!text(target.title,200)||!plain(asset)||asset.assetId!==input.assetId
  ||!text(asset.filename,240)||!asset.filename||/[\\/:]/.test(asset.filename)||!Number.isSafeInteger(asset.bytes)||asset.bytes<1||asset.bytes>32*1024**3
  ||!['video/mp4','video/webm','video/quicktime','video/x-matroska'].includes(asset.mimeType)||!hex(asset.fingerprint))throw fail('youtube_probe_review_unavailable');
 return {input:structuredClone(input),target:{channel:{id:target.id,title:target.title}},asset:{assetId:asset.assetId,filename:asset.filename,bytes:asset.bytes,mimeType:asset.mimeType,fingerprint:asset.fingerprint}};
}

export async function createYouTubeApprovalProbe({dataDir,prepareReview,now=Date.now,ttlMs=600000}={}){
 if(typeof dataDir!=='string'||!dataDir||typeof prepareReview!=='function'||typeof now!=='function'||!Number.isInteger(ttlMs)||ttlMs<1000||ttlMs>600000)throw fail('youtube_probe_invalid_request');
 const directory=join(dataDir,'youtube','approval-card-probe'),file=join(directory,'probes.json');
 let state={version:1,probes:[]},tail=Promise.resolve(),closed=false;
 const capabilities=new Map(),iso=()=>new Date(now()).toISOString();
 const assertOpen=signal=>{if(closed)throw fail('youtube_probe_closed');if(signal?.aborted)throw fail('youtube_probe_canceled');};
 const principalHash=principal=>{if(!text(principal,1024)||!principal||/\s/.test(principal))throw fail('youtube_probe_principal_required');return hash(principal);};
 const projected=row=>({probeId:row.probeId,requestId:row.requestId,status:row.status,createdAt:row.createdAt,expiresAt:row.expiresAt,reviewDigest:row.reviewDigest,review:structuredClone(row.review),...(row.decidedAt?{decidedAt:row.decidedAt}:{}),...(row.decision?{decision:row.decision}:{}),...(row.reason?{reason:row.reason}:{}),uploadExecuted:false});
 async function publish(next){
  let temporary;
  try{const encoded=JSON.stringify(next)+'\n';if(next.probes.length>MAX_RECORDS||Buffer.byteLength(encoded)>MAX_JOURNAL_BYTES)throw fail('youtube_probe_capacity');
   await ensureTunnelDirectory(directory);await inspectTunnelPath(file,{allowMissing:true});temporary=join(directory,'.probe-'+randomUUID()+'.tmp');
   const handle=await open(temporary,'wx',0o600);try{await handle.writeFile(encoded);await handle.sync();}finally{await handle.close();}
   await replaceAtomicFile(temporary,file,{beforeAttempt:async()=>{await inspectTunnelPath(temporary);await inspectTunnelPath(file,{allowMissing:true});}});temporary=undefined;
  }catch(error){throw fail(error?.code==='youtube_probe_capacity'?error.code:'youtube_probe_storage');}
  finally{if(temporary)try{await inspectTunnelPath(temporary);await unlink(temporary);}catch{/* Only the owner's bounded stage may remain. */}}
 }
 try{await inspectTunnelPath(file,{allowMissing:true});const info=await lstat(file);if(!info.isFile()||info.nlink!==1||info.size>MAX_JOURNAL_BYTES)throw fail('youtube_probe_storage');
  const parsed=JSON.parse(await readFile(file,'utf8'));strict(parsed,['version','probes']);
  if(parsed.version!==1||!Array.isArray(parsed.probes)||parsed.probes.length>MAX_RECORDS)throw fail('youtube_probe_storage');
  const requestIds=new Set(),probeIds=new Set();
  for(const row of parsed.probes){strict(row,['probeId','requestId','principalHash','inputDigest','capabilityHash','input','reviewDigest','review','status','createdAt','expiresAt','decidedAt','decision','reason']);
   if(!uuid(row.probeId)||!uuid(row.requestId)||requestIds.has(row.requestId)||probeIds.has(row.probeId)||!hex(row.principalHash)||!hex(row.inputDigest)||!hex(row.capabilityHash)||!hex(row.reviewDigest)
    ||!['pending','approved','denied','expired','stale'].includes(row.status)||!text(row.createdAt,32)||!text(row.expiresAt,32)||!Number.isFinite(Date.parse(row.createdAt))||!Number.isFinite(Date.parse(row.expiresAt))
    ||!plain(row.review)||!plain(row.input)||row.input.privacyStatus!=='private'||row.input.requestId!==row.requestId)throw fail('youtube_probe_storage');
   const normalized=normalize(Object.fromEntries(Object.entries(row.input).filter(([key])=>key!=='privacyStatus')));
   strict(row.review,['input','target','asset']);strict(row.review.target,['channel']);strict(row.review.target.channel,['id','title']);strict(row.review.asset,['assetId','filename','bytes','mimeType','fingerprint']);
   const summary=publicReview({action:'upload',input:normalized,accountBinding:'0'.repeat(64),target:row.review.target,asset:row.review.asset},normalized);
   if(digest(normalized)!==row.inputDigest||digest(row.review)!==digest(summary)
    ||row.reason!==undefined&&!['timeout','restarted','review-changed'].includes(row.reason)
    ||['approved','denied'].includes(row.status)&&(!text(row.decidedAt,32)||!Number.isFinite(Date.parse(row.decidedAt))||row.decision!==(row.status==='approved'?'approve':'deny'))
    ||!['approved','denied'].includes(row.status)&&(row.decision!==undefined||row.decidedAt!==undefined))throw fail('youtube_probe_storage');
   requestIds.add(row.requestId);probeIds.add(row.probeId);
  }
  state=parsed;
  if(state.probes.some(row=>row.status==='pending')){for(const row of state.probes)if(row.status==='pending'){row.status='expired';row.reason='restarted';}await publish(state);}
 }catch(error){if(error?.code!=='ENOENT')throw fail('youtube_probe_storage');}
 function queued(operation,signal){const task=tail.then(async()=>{assertOpen(signal);return operation();});tail=task.catch(()=>{});return task.catch(error=>{throw fail(Object.hasOwn(definitions,error?.code)?error.code:'youtube_probe_storage');});}
 async function change(mutator){const next=structuredClone(state),result=mutator(next);await publish(next);state=next;return result;}
 const lookup=(probeId,principal)=>{if(!uuid(probeId))throw fail('youtube_probe_invalid_request');const expected=principalHash(principal),row=state.probes.find(value=>value.probeId===probeId.toLowerCase());if(!row||row.principalHash!==expected)throw fail('youtube_probe_not_found');return row;};
 async function expire(row){if(row.status==='pending'&&Date.parse(row.expiresAt)<=now()){await change(next=>{const target=next.probes.find(value=>value.probeId===row.probeId);target.status='expired';target.reason='timeout';});capabilities.delete(row.probeId);return state.probes.find(value=>value.probeId===row.probeId);}return row;}
 async function verify(input,signal){try{const review=await prepareReview(structuredClone(input),{signal});assertOpen(signal);return {reviewDigest:digest(review),review:publicReview(review,input)};}catch(error){if(['youtube_probe_canceled','youtube_probe_closed'].includes(error?.code))throw error;if(signal?.aborted)throw fail('youtube_probe_canceled');throw fail('youtube_probe_review_unavailable');}}
 async function invalidate(row){await change(next=>{const target=next.probes.find(value=>value.probeId===row.probeId);target.status='stale';target.reason='review-changed';});capabilities.delete(row.probeId);return projected(state.probes.find(value=>value.probeId===row.probeId));}
 function prepare(input,{principal,signal}={}){return queued(async()=>{
  const normalized=normalize(input),identity=principalHash(principal),inputDigest=digest(normalized),existing=state.probes.find(row=>row.requestId===normalized.requestId);
  if(existing){if(existing.principalHash!==identity)throw fail('youtube_probe_not_found');if(existing.inputDigest!==inputDigest)throw fail('youtube_probe_conflict');const current=await expire(existing);if(current.status!=='pending')return projected(current);
   const verified=await verify(normalized,signal),unexpired=await expire(current);if(unexpired.status!=='pending')return projected(unexpired);if(verified.reviewDigest!==current.reviewDigest)return invalidate(current);
   const raw=capabilities.get(current.probeId);if(!raw)throw fail('youtube_probe_storage');return {...projected(current),capability:raw};
  }
  if(state.probes.length>=MAX_RECORDS)throw fail('youtube_probe_capacity');const verified=await verify(normalized,signal),raw=randomBytes(32).toString('base64url');
  const row={probeId:randomUUID(),requestId:normalized.requestId,principalHash:identity,inputDigest,capabilityHash:hash(raw),input:normalized,...verified,status:'pending',createdAt:iso(),expiresAt:new Date(now()+ttlMs).toISOString()};
  await change(next=>{next.probes.push(row);});capabilities.set(row.probeId,raw);return {...projected(row),capability:raw};
 },signal);}
 function status(probeId,{principal,signal}={}){return queued(async()=>projected(await expire(lookup(probeId,principal))),signal);}
 function decide(input,{principal,signal}={}){return queued(async()=>{
  strict(input,['probeId','capability','decision']);if(!capability(input.capability)||!['approve','deny'].includes(input.decision))throw fail('youtube_probe_invalid_request');
  const row=lookup(input.probeId,principal),supplied=hash(input.capability);if(!timingSafeEqual(Buffer.from(row.capabilityHash,'hex'),Buffer.from(supplied,'hex')))throw fail('youtube_probe_capability_invalid');
  const current=await expire(row);if(current.status!=='pending'){if(current.decision&&current.decision!==input.decision)throw fail('youtube_probe_conflict');return {...projected(current),deduplicated:true};}
  if(input.decision==='approve'){const verified=await verify(current.input,signal),unexpired=await expire(current);if(unexpired.status!=='pending')return projected(unexpired);if(verified.reviewDigest!==current.reviewDigest)return invalidate(current);}
  const decidedAt=iso();await change(next=>{const target=next.probes.find(value=>value.probeId===current.probeId);target.status=input.decision==='approve'?'approved':'denied';target.decision=input.decision;target.decidedAt=decidedAt;});capabilities.delete(current.probeId);
  return projected(state.probes.find(value=>value.probeId===current.probeId));
 },signal);}
 return {prepare,status,decide,async close(){closed=true;await tail;capabilities.clear();}};
}
