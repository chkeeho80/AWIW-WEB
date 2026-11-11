// YouTube reports aggregate processing and uploaded-file dimensions, not a
// per-rendition 2160p readiness signal. Never infer that signal from HD/input.
export const YOUTUBE_PROCESSING_FAILURE_REASONS=Object.freeze(['other','streamingFailed','transcodeFailed','uploadFailed','codec','conversion','emptyFile','invalidFile','tooSmall','uploadAborted','claim','copyright','duplicate','inappropriate','legal','length','termsOfUse','trademark','uploaderAccountClosed','uploaderAccountSuspended']);
export const YOUTUBE_PROCESSING_NOTICES=Object.freeze(['processing_progress_is_estimate','source_resolution_is_input_only','hd_definition_does_not_confirm_4k','4k_rendition_readiness_not_exposed','processing_details_not_returned','processing_information_terminated','processing_state_conflict','processing_progress_inconsistent','source_resolution_not_returned','failure_reason_not_returned']);
const CACHE_MS=20000,MAX_CACHE=128,MAX_PENDING=32,MAX_UINT64=18446744073709551615n;
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{11}$/.test(value);
const valueIn=(value,list)=>list.includes(value)?value:null;
function uint64(value){
  const text=typeof value==='string'?value:typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?String(value):'';
  if(!/^\d{1,20}$/.test(text))return null;
  const number=BigInt(text);return number<=MAX_UINT64?number.toString():null;
}
function dimension(value){const result=uint64(value);if(result===null)return null;const number=Number(result);return number>0&&number<=4294967295?number:null;}
export function summarizeYouTubeVideoProcessing(video,checkedAt){
  const uploadStatus=valueIn(video.status?.uploadStatus,['deleted','failed','processed','rejected','uploaded']);
  const details=video.processingDetails,processingStatus=valueIn(details?.processingStatus,['processing','succeeded','failed','terminated']);
  const notices=['source_resolution_is_input_only','hd_definition_does_not_confirm_4k','4k_rendition_readiness_not_exposed'];
  if(!processingStatus)notices.push('processing_details_not_returned');
  if(processingStatus==='terminated')notices.push('processing_information_terminated');
  const positive=processingStatus==='succeeded'||uploadStatus==='processed';
  const negative=['processing','failed'].includes(processingStatus)||['deleted','failed','rejected'].includes(uploadStatus);
  const processingComplete=positive&&negative?null:positive?true:negative?false:null;
  if(positive&&negative)notices.push('processing_state_conflict');
  let processingProgress=null;
  if(processingStatus==='processing'){
    const raw=details?.processingProgress;
    const partsProcessed=uint64(raw?.partsProcessed),partsTotal=uint64(raw?.partsTotal),timeLeftMs=uint64(raw?.timeLeftMs);
    let percent=null;
    if(partsProcessed!==null&&partsTotal!==null&&BigInt(partsTotal)>0n&&BigInt(partsProcessed)<=BigInt(partsTotal))percent=Number(BigInt(partsProcessed)*100000n/BigInt(partsTotal))/1000;
    else if(partsProcessed!==null&&partsTotal!==null&&BigInt(partsProcessed)>BigInt(partsTotal))notices.push('processing_progress_inconsistent');
    processingProgress={partsProcessed,partsTotal,timeLeftMs,percent};notices.push('processing_progress_is_estimate');
  }
  const streams=Array.isArray(video.fileDetails?.videoStreams)?video.fileDetails.videoStreams.slice(0,32):[];
  const dimensions=streams.map(stream=>({width:dimension(stream.widthPixels),height:dimension(stream.heightPixels)})).filter(stream=>stream.width&&stream.height);
  dimensions.sort((a,b)=>b.width*b.height-a.width*a.height);
  const selected=dimensions[0];
  const sourceResolution=selected?{...selected,ultraHdInput:Math.max(selected.width,selected.height)>=3840&&Math.min(selected.width,selected.height)>=2160}:null;
  if(!sourceResolution)notices.push('source_resolution_not_returned');
  const failureReason=[details?.processingFailureReason,video.status?.failureReason,video.status?.rejectionReason].find(value=>YOUTUBE_PROCESSING_FAILURE_REASONS.includes(value))||null;
  if((processingStatus==='failed'||['failed','rejected'].includes(uploadStatus))&&!failureReason)notices.push('failure_reason_not_returned');
  return {status:'available',videoId:video.id,channelId:video.snippet.channelId,url:'https://www.youtube.com/watch?v='+encodeURIComponent(video.id),checkedAt,
    uploadStatus,processingStatus,processingComplete,processingProgress,sourceResolution,definition:valueIn(video.contentDetails?.definition,['hd','sd']),
    ultraHdReady:null,ultraHdReadiness:'not_exposed_by_youtube_data_api',failureReason,notices};
}

export function createYouTubeVideoProcessing({youtube,now=Date.now}={}){
  if(!youtube||['authenticatedRequest','getOwnedChannels','captureAuthorization','assertAuthorization','authorizationBinding','requireScopes','error'].some(name=>typeof youtube[name]!=='function')||typeof now!=='function')throw new TypeError('Use the existing authorized YouTube read owner.');
  let closed=false;const cache=new Map(),pending=new Map();
  const error=youtube.error;
  const current=(context,signal)=>{if(closed)throw error('youtube_closed');if(signal?.aborted)throw error('youtube_canceled');youtube.assertAuthorization(context);};
  async function read(videoId,context,signal){
    current(context,signal);
    const owned=await youtube.getOwnedChannels({signal,authorizationContext:context});current(context,signal);
    const data=await youtube.authenticatedRequest({path:'/videos',query:{part:'snippet,status,processingDetails,fileDetails,contentDetails',id:videoId},requiredScopes:[youtube.scopes.read],signal,authorizationContext:context});current(context,signal);
    if(!Array.isArray(data.items)||data.items.length>50)throw error('youtube_api_error');
    const video=data.items.find(item=>item?.id===videoId);
    if(!video||!owned.items.some(channel=>channel.id===video.snippet?.channelId))throw error('youtube_channel_not_owned');
    return summarizeYouTubeVideoProcessing(video,new Date(now()).toISOString());
  }
  async function wait(entry,context,signal){
    current(context,signal);entry.waiters++;
    let abort;
    const canceled=new Promise((resolve,reject)=>{void resolve;abort=()=>reject(error('youtube_canceled'));signal?.addEventListener('abort',abort,{once:true});});
    try{const value=await Promise.race([entry.promise,canceled]);current(context,signal);return structuredClone(value);}
    finally{signal?.removeEventListener('abort',abort);entry.waiters--;if(entry.waiters===0&&!entry.settled)entry.controller.abort();}
  }
  async function get(videoId,{signal,authorizationContext=youtube.captureAuthorization()}={}){
    if(!validId(videoId))throw error('youtube_invalid_request');current(authorizationContext,signal);youtube.requireScopes([youtube.scopes.read]);
    const key=youtube.authorizationBinding(authorizationContext)+'\0'+videoId,time=now();
    for(const [cachedKey,entry] of cache)if(entry.expiresAt<=time||entry.createdAt>time)cache.delete(cachedKey);
    const found=cache.get(key);if(found){cache.delete(key);cache.set(key,found);return structuredClone(found.value);}
    let entry=pending.get(key);
    if(!entry){
      if(pending.size>=MAX_PENDING)throw error('youtube_connection_busy');
      entry={controller:new AbortController(),waiters:0,settled:false,promise:null};pending.set(key,entry);
      entry.promise=read(videoId,authorizationContext,entry.controller.signal).then(value=>{current(authorizationContext,entry.controller.signal);const createdAt=now();cache.set(key,{createdAt,expiresAt:createdAt+CACHE_MS,value});while(cache.size>MAX_CACHE)cache.delete(cache.keys().next().value);return value;}).finally(()=>{entry.settled=true;if(pending.get(key)===entry)pending.delete(key);});
      entry.promise.catch(()=>{});
    }
    return wait(entry,authorizationContext,signal);
  }
  return {get,async close(){if(closed)return;closed=true;cache.clear();const entries=[...pending.values()];for(const entry of entries)entry.controller.abort();await Promise.allSettled(entries.map(entry=>entry.promise));pending.clear();}};
}
