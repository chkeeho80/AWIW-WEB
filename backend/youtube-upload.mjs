import { canonicalPublishAt, uploadMetadata } from './youtube-scheduling.mjs';
import { createHash } from 'node:crypto';
import { lstat, open, readdir, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { createYouTubeCredentials } from './youtube-credentials.mjs';

const CHUNK = 8 * 1024 * 1024, MAX_BYTES = 32 * 1024 * 1024 * 1024;
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sessionUrl = value => { try { const url = new URL(value); return url.protocol==='https:'&&url.hostname==='www.googleapis.com'&&!url.port&&!url.username&&!url.password&&!url.hash&&/^\/(?:resumable\/)?upload\/youtube\/v3\/videos$/.test(url.pathname)&&url.searchParams.get('upload_id')?url.href:null; } catch { return null; } };
function acknowledgedBytes(value,total) {
  if(value===null||value===undefined)return 0;
  const match=/^bytes=0-(\d+)$/i.exec(value);
  const end=match?Number(match[1]):NaN;
  return Number.isSafeInteger(end)&&end>=0&&end<total?end+1:null;
}

// Only the gallery owner can resolve an asset ID to a file. This module never
// accepts a caller path or imports bytes supplied through an MCP argument.
export function createYouTubeUpload({youtube,dataDir,resolveVideoAsset,platform,protect,unprotect}) {
  const error = youtube.error;
  async function inspect(assetId,signal) {
    if(typeof resolveVideoAsset!=='function')throw error('youtube_asset_invalid');
    let resolved,info;
    try {resolved=await resolveVideoAsset({assetId,signal});if(!resolved||typeof resolved.path!=='string'||typeof resolved.revision!=='string'||typeof resolved.assertCurrent!=='function')throw error('youtube_asset_invalid');await resolved.assertCurrent();info=await lstat(resolved.path);}
    catch {throw error('youtube_asset_invalid');}
    if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1||!Number.isSafeInteger(info.size)||info.size<1||info.size>MAX_BYTES||!['video/mp4','video/webm','video/quicktime','video/x-matroska'].includes(resolved.mimeType))throw error('youtube_asset_invalid');
    const identity={assetId,revision:resolved.revision,bytes:info.size,mtimeMs:info.mtimeMs,device:String(info.dev),inode:String(info.ino)};
    return {resolved,identity,public:{assetId,filename:basename(resolved.filename||resolved.path).slice(0,240),bytes:info.size,mimeType:resolved.mimeType,fingerprint:hash(identity)}};
  }
  const store = async jobId => createYouTubeCredentials({directory:join(dataDir,'youtube','management','upload-sessions',jobId),platform,...(protect?{protect}:{}),...(unprotect?{unprotect}:{})});
  async function saveSession(jobId,value) {const owner=await store(jobId);try{await owner.write('tokens',value);}finally{await owner.close();}}
  // The resumable address is only needed while an upload can still be finished or confirmed.
  async function forget(jobId) {if(!/^[0-9a-f-]{36}$/.test(String(jobId||'')))return;await rm(join(dataDir,'youtube','management','upload-sessions',jobId),{recursive:true,force:true});}
  async function loadSession(jobId) {const owner=await store(jobId);try{return await owner.read('tokens');}finally{await owner.close();}}
  function completed(data,job) {
    if(typeof data?.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(data.id)||data.snippet?.channelId!==job.input.channelId)throw error('youtube_upload_uncertain');
    if(job.approvalSource==='app-card-private-upload'&&data.status?.privacyStatus!=='private')throw error('youtube_upload_uncertain');
    if(job.approvalSource==='app-card-youtube-action'&&data.status?.privacyStatus!==job.input.privacyStatus)throw error('youtube_upload_uncertain');
    if (job.input.publishAt !== undefined && (data.status?.privacyStatus !== 'private' || canonicalPublishAt(data.status.publishAt) !== job.input.publishAt)) throw error('youtube_upload_uncertain');
    return {...(job.input.publishAt ? {publishAt:job.input.publishAt} : {}),videoId:data.id,assetId:job.input.assetId,channelId:job.input.channelId,url:'https://www.youtube.com/watch?v='+encodeURIComponent(data.id),privacyStatus:['private','unlisted','public'].includes(data.status?.privacyStatus)?data.status.privacyStatus:job.input.privacyStatus};
  }
  async function run(job,{permit,authorizationContext,signal,update}) {
    const source=await inspect(job.input.assetId,signal);if(source.public.fingerprint!==job.review.asset.fingerprint)throw error('youtube_asset_changed');
    let handle,session,sessionStarted=false,outcomeChecked=false;
    try {
      handle=await open(source.resolved.path,'r');
      const unchanged=async()=>{youtube.assertAuthorization(authorizationContext);if(signal?.aborted)throw error('youtube_canceled');await source.resolved.assertCurrent();const current=await handle.stat();if(current.size!==source.identity.bytes||current.mtimeMs!==source.identity.mtimeMs||String(current.ino)!==source.identity.inode||String(current.dev)!==source.identity.device)throw error('youtube_asset_changed');};
      await unchanged();
      const metadata=uploadMetadata(job.input);
      await update({phase:'initiating',dispatched:true,bytesSent:0,totalBytes:source.identity.bytes});
      const initial=await youtube.authenticatedRequest({resource:'upload',path:'/videos',method:'POST',query:{uploadType:'resumable',part:'snippet,status',notifySubscribers:'false'},headers:{'Content-Type':'application/json; charset=utf-8','X-Upload-Content-Type':source.public.mimeType,'X-Upload-Content-Length':String(source.identity.bytes)},body:metadata,requiredScopes:[youtube.scopes.upload],permit,authorizationContext,signal,rawResponse:true});
      session=sessionUrl(initial.headers.location);
      if(initial.status>=400&&initial.status<500)throw youtube.responseError(initial);
      if(initial.status<200||initial.status>=300||!session)throw error('youtube_upload_uncertain');
      // The resumable URL is a capability. Only its encrypted job-owned file
      // stores it, never the public job index, activity or operation receipts.
      await saveSession(job.jobId,{version:1,url:session,total:source.identity.bytes,channelId:job.input.channelId,assetFingerprint:source.public.fingerprint});
      sessionStarted=true;
      let offset=0;
      while(offset<source.identity.bytes){
        await unchanged();const length=Math.min(CHUNK,source.identity.bytes-offset),buffer=Buffer.allocUnsafe(length);let filled=0;
        while(filled<length){const read=await handle.read(buffer,filled,length-filled,offset+filled);if(!read.bytesRead)throw error('youtube_asset_changed');filled+=read.bytesRead;}
        await unchanged();const end=offset+length-1;
        await update({phase:'uploading',bytesSent:offset,totalBytes:source.identity.bytes});
        const reply=await youtube.authenticatedRequest({resource:'upload-session',path:session,method:'PUT',headers:{'Content-Type':source.public.mimeType,'Content-Length':String(length),'Content-Range':`bytes ${offset}-${end}/${source.identity.bytes}`},body:buffer,requiredScopes:[youtube.scopes.upload],permit,authorizationContext,signal,rawResponse:true});
        await unchanged();
        if(reply.status===308){
          const received=acknowledgedBytes(reply.headers.range,source.identity.bytes);
          if(received===null||received<=offset||received>end+1)throw error('youtube_upload_uncertain');
          offset=received;await update({phase:'uploading',bytesSent:offset,totalBytes:source.identity.bytes});
          if(reply.headers.location){const next=sessionUrl(reply.headers.location);if(!next)throw error('youtube_upload_uncertain');if(next!==session){session=next;await saveSession(job.jobId,{version:1,url:session,total:source.identity.bytes,channelId:job.input.channelId,assetFingerprint:source.public.fingerprint});}}
          if(offset===source.identity.bytes){outcomeChecked=true;const result=await probe(job,{authorizationContext,signal,update});if(result)return result;throw error('youtube_upload_uncertain');}
          continue;
        }
        if(reply.status>=200&&reply.status<300&&end+1===source.identity.bytes){const result=completed(reply.data,job);await saveSession(job.jobId,{version:1,complete:true,result});return result;}
        if(reply.status>=400&&reply.status<500)throw youtube.responseError(reply);
        throw error('youtube_upload_uncertain');
      }
      throw error('youtube_upload_uncertain');
    } catch(cause) {
      // A lost/invalid final response must not start a new session or resend a
      // chunk. One empty status request may confirm the SAME retained upload.
      const code=youtube.safeError(cause).code;
      if(sessionStarted&&!outcomeChecked&&!signal?.aborted&&['youtube_network','youtube_api_error','youtube_upload_uncertain'].includes(code)){
        try{const result=await probe(job,{authorizationContext,signal,update});if(result)return result;}catch{/* Keep the original uncertainty; never retransmit bytes here. */}
      }
      throw cause;
    } finally {await handle?.close();}
  }
  async function probe(job,{authorizationContext,signal,update}) {
    youtube.assertAuthorization(authorizationContext);if(youtube.authorizationBinding(authorizationContext)!==job.review.accountBinding)throw error('youtube_review_stale');
    const owned=await youtube.getOwnedChannels({signal,authorizationContext});if(!owned.items.some(row=>row.id===job.input.channelId))throw error('youtube_channel_not_owned');
    const saved=await loadSession(job.jobId);if(!saved)return null;if(saved.complete){youtube.assertAuthorization(authorizationContext);if(saved.version!==1||typeof saved.result?.videoId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(saved.result.videoId)||saved.result.publishAt!==job.input.publishAt||saved.result.assetId!==job.input.assetId||saved.result.channelId!==job.input.channelId||job.approvalSource==='app-card-private-upload'&&saved.result.privacyStatus!=='private'||job.approvalSource==='app-card-youtube-action'&&saved.result.privacyStatus!==job.input.privacyStatus)throw error('youtube_upload_uncertain');return saved.result;}
    if(saved.version!==1||!sessionUrl(saved.url)||saved.channelId!==job.input.channelId||!Number.isSafeInteger(saved.total)||saved.total<1||saved.total>MAX_BYTES||saved.total!==job.review.asset.bytes||saved.assetFingerprint!==job.review.asset.fingerprint)throw error('youtube_storage_unavailable');
    const reply=await youtube.authenticatedRequest({resource:'upload-session',path:saved.url,method:'PUT',headers:{'Content-Length':'0','Content-Range':'bytes */'+saved.total},body:'',statusProbe:true,requiredScopes:[youtube.scopes.upload],authorizationContext,signal,rawResponse:true});
    if(reply.status>=200&&reply.status<300){const result=completed(reply.data,job);await saveSession(job.jobId,{version:1,complete:true,result});return result;}
    // 308 means the same upload is incomplete. A read never retransmits bytes
    // or creates another session; further action needs a separate review.
    if(reply.status===308){const received=acknowledgedBytes(reply.headers.range,saved.total);if(received===null)throw error('youtube_upload_uncertain');if(update)await update({bytesSent:received,totalBytes:saved.total});if(reply.headers.location){const next=sessionUrl(reply.headers.location);if(!next)throw error('youtube_upload_uncertain');if(next!==saved.url)await saveSession(job.jobId,{...saved,url:next});}return null;}
    throw error('youtube_upload_uncertain');
  }
  return {inspect,run,probe,forget};
}
