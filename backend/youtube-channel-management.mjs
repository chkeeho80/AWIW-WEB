import { createHash, randomUUID } from 'node:crypto';
import { lstat, open, readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { ensureTunnelDirectory, inspectTunnelPath } from './mcp-tunnel-storage.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { isMcpOperationExecution, getMcpOperationReview } from './mcp-operations.mjs';
import { canonicalPublishAt, normalizeSchedule, requireFuturePublication } from './youtube-scheduling.mjs';
import { createYouTubeUpload } from './youtube-upload.mjs';
import { getYouTubeUploadCardApproval } from './youtube-upload-card.mjs';
import { getYouTubeActionCardApproval } from './youtube-action-card.mjs';
import { isPlainObject as plain } from './plain-values.mjs';
import { openHistory } from './app-database.mjs';

const tools={upload:'awiw_youtube_video_upload',video_update:'awiw_youtube_video_update',playlist_create:'awiw_youtube_playlist_create',playlist_add:'awiw_youtube_playlist_video_add',playlist_remove:'awiw_youtube_playlist_video_remove',comment_reply:'awiw_youtube_comment_reply'};
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const remoteId=value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,200}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const canonical=value=>Array.isArray(value)?value.map(canonical):plain(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const fingerprint=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const pick=(value,keys)=>Object.fromEntries(keys.filter(key=>value?.[key]!==undefined).map(key=>[key,structuredClone(value[key])]));
const text=(value,max)=>typeof value==='string'&&value.length<=max&&value.isWellFormed()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
const clean=(value,max)=>typeof value==='string'?value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'').slice(0,max):'';
const privacy=value=>['private','unlisted','public'].includes(value);
const snippetFields=['title','description','tags','categoryId','defaultLanguage','defaultAudioLanguage'];
const statusFields=['privacyStatus','license','embeddable','publicStatsViewable','publishAt','selfDeclaredMadeForKids','containsSyntheticMedia'];
const pageFields=['maxResults','pageToken'];

export async function createYouTubeChannelManagement({youtube,dataDir,resolveVideoAsset,now=Date.now,platform=process.platform,protect,unprotect,onHistorySetAside}) {
  const error=youtube.error,directory=join(dataDir,'youtube','management'),file=join(directory,'jobs.json');
  const uploader=createYouTubeUpload({youtube,dataDir,resolveVideoAsset,platform,protect,unprotect});
  let state={version:1,jobs:[],links:[]},tail=Promise.resolve(),closed=false,unsaved=false,retry=null;
  const workers=new Map();
  const iso=()=>new Date(now()).toISOString();
  await inspectTunnelPath(file,{allowMissing:true});
  await openHistory(file,async()=>{ try {
    const info=await lstat(file);if(!info.isFile()||info.nlink!==1||info.size>32*1048576)throw error('youtube_storage_unavailable');
    const bytes=await readFile(file,'utf8');let saved;try{saved=JSON.parse(bytes);}catch{/* Told below. */}
    if(!plain(saved)||saved.version!==1||!Array.isArray(saved.jobs)||saved.jobs.length>10000||!Array.isArray(saved.links)||saved.links.length>10000
      ||saved.jobs.some(row=>!uuid(row.jobId)||!uuid(row.operationId)||!Object.hasOwn(tools,row.action)||!['queued','running','complete','failed','uncertain'].includes(row.status)||!plain(row.input)||typeof row.inputDigest!=='string'||!plain(row.review)))throw Object.assign(error('youtube_storage_unavailable'),{damaged:true});
    state=saved;
    for(const job of state.jobs)if(['queued','running'].includes(job.status)){job.status='uncertain';job.phase='interrupted';job.errorCode='youtube_mutation_uncertain';job.updatedAt=iso();}
  } catch(cause){if(cause.code!=='ENOENT')throw cause.damaged?cause:error('youtube_storage_unavailable');} },onHistorySetAside);
  // An upload's resumable address is kept, encrypted, only while that upload can still be finished or confirmed: until
  // it is complete or failed, and for an unconfirmed one at most the week YouTube keeps an unfinished upload. After that
  // the unconfirmed upload is recorded as expired and its address is removed.
  const SESSION_LIFE=7*24*60*60*1000;
  async function pruneSessions(){
    const expired=state.jobs.filter(row=>row.action==='upload'&&row.status==='uncertain'&&now()-Date.parse(row.updatedAt||row.createdAt||0)>SESSION_LIFE).map(row=>row.jobId);
    if(expired.length)await edit(next=>{for(const value of next.jobs)if(expired.includes(value.jobId))Object.assign(value,{status:'failed',phase:'expired',errorCode:'youtube_upload_expired',updatedAt:iso()});});
    const keep=new Set(state.jobs.filter(row=>row.action==='upload'&&['queued','running','uncertain'].includes(row.status)).map(row=>row.jobId));
    for(const jobId of await readdir(join(dataDir,'youtube','management','upload-sessions')).catch(()=>[]))if(!keep.has(jobId))await uploader.forget(jobId).catch(()=>{});
  }
  async function publish(next) {
    await ensureTunnelDirectory(directory);await inspectTunnelPath(file,{allowMissing:true});
    const temporary=join(directory,'.jobs-'+randomUUID()+'.tmp');let staged=true;
    try {
      const bytes=JSON.stringify(next)+'\n';if(Buffer.byteLength(bytes)>32*1048576)throw error('youtube_job_capacity');
      const handle=await open(temporary,'wx',0o600);try{await handle.writeFile(bytes);await handle.sync();}finally{await handle.close();}
      await replaceAtomicFile(temporary,file,{beforeAttempt:async()=>{await inspectTunnelPath(temporary);await inspectTunnelPath(file,{allowMissing:true});}});staged=false;
    }catch(cause){throw error(cause.code==='youtube_job_capacity'?cause.code:'youtube_storage_unavailable');}finally{if(staged){try{await inspectTunnelPath(temporary);await unlink(temporary);}catch{/* Preserve source index on a failed replacement. */}}}
  }
  function edit(change) {
    const task=tail.then(async()=>{const next=structuredClone(state),result=change(next);await publish(next);state=next;unsaved=false;return result;});tail=task.catch(()=>{});return task;
  }
  // How a change ended is known only here. When the disk refuses it, it is kept in memory and written again until it is taken.
  function settle(change) {
    tail=tail.then(async()=>{const next=structuredClone(state);change(next);try{await publish(next);}catch{writeLater();}state=next;});return tail;
  }
  function writeLater() {
    unsaved=true;clearTimeout(retry);if(!closed)retry=setTimeout(()=>edit(()=>{}).catch(writeLater),5000).unref();
  }
  function requireOpen(){if(closed)throw error('youtube_closed');}
  function normalize(action,input) {
    if(!Object.hasOwn(tools,action)||!plain(input))throw error('youtube_invalid_request');
    const keys={upload:['assetId','channelId','title','description','tags','privacyStatus','categoryId','madeForKids','syntheticMedia','publishAt'],video_update:['videoId','title','description','tags','privacyStatus','madeForKids','syntheticMedia','publishAt'],playlist_create:['channelId','title','description','privacyStatus'],playlist_add:['playlistId','videoId'],playlist_remove:['playlistId','playlistItemId'],comment_reply:['parentId','text']}[action];
    if(Object.keys(input).some(key=>!keys.includes(key)))throw error('youtube_invalid_request');
    const result=structuredClone(input);
    for(const key of ['channelId','videoId'])if(result[key]!==undefined&&!id(result[key]))throw error('youtube_invalid_request');
    for(const key of ['playlistId','playlistItemId','parentId'])if(result[key]!==undefined&&!remoteId(result[key]))throw error('youtube_invalid_request');
    if(result.assetId!==undefined&&!(typeof result.assetId==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(result.assetId)))throw error('youtube_invalid_request');
    if(result.title!==undefined&&(!text(result.title,action==='playlist_create'?150:100)||!result.title.trim()||/[<>]/.test(result.title)))throw error('youtube_invalid_request');
    if(result.description!==undefined&&(!text(result.description,5000)||Buffer.byteLength(result.description)>5000||/[<>]/.test(result.description)))throw error('youtube_invalid_request');
    if(result.tags!==undefined&&(!Array.isArray(result.tags)||result.tags.length>50||result.tags.some(value=>!text(value,100)||!value.trim())||result.tags.join(',').length>500))throw error('youtube_invalid_request');
    if(result.privacyStatus!==undefined&&!privacy(result.privacyStatus)||result.madeForKids!==undefined&&typeof result.madeForKids!=='boolean'||result.syntheticMedia!==undefined&&typeof result.syntheticMedia!=='boolean'||result.categoryId!==undefined&&!/^\d{1,3}$/.test(result.categoryId))throw error('youtube_invalid_request');
    const required={upload:['assetId','channelId','title'],video_update:['videoId'],playlist_create:['channelId','title'],playlist_add:['playlistId','videoId'],playlist_remove:['playlistId','playlistItemId'],comment_reply:['parentId','text']}[action];
    if(required.some(key=>result[key]===undefined))throw error('youtube_invalid_request');
    if(action==='comment_reply'&&(!text(result.text,10000)||!result.text.trim()))throw error('youtube_invalid_request');
    if(action==='video_update'&&!['title','description','tags','privacyStatus','madeForKids','syntheticMedia','publishAt'].some(key=>result[key]!==undefined))throw error('youtube_invalid_request');
    if(['upload','playlist_create'].includes(action)){result.description??='';result.privacyStatus??='private';}
    if(action==='upload'){result.tags??=[];result.categoryId??='22';}
    normalizeSchedule(action,result,error);
    return result;
  }
  function query(input,keys) {
    const entries=input instanceof URLSearchParams?[...input]:Object.entries(input||{});
    if(entries.some(([key,value])=>!keys.includes(key)||typeof value!=='string')||new Set(entries.map(([key])=>key)).size!==entries.length)throw error('youtube_invalid_request');
    const value=Object.fromEntries(entries);
    if(value.maxResults!==undefined&&!/^(?:[1-9]|[1-4]\d|50)$/.test(value.maxResults)||value.pageToken!==undefined&&(!text(value.pageToken,2048)||/\s/.test(value.pageToken)))throw error('youtube_invalid_request');
    return value;
  }
  function page(data) {return {...(data.nextPageToken?{nextPageToken:clean(data.nextPageToken,2048)}:{}),pageInfo:{totalResults:Number.isSafeInteger(data.pageInfo?.totalResults)?data.pageInfo.totalResults:null,resultsPerPage:data.items?.length||0}};}
  function rows(data){if(!Array.isArray(data.items)||data.items.length>50)throw error('youtube_api_error');return data.items;}
  const read=(path,parameters,context,signal,scopes=[youtube.scopes.read])=>youtube.authenticatedRequest({path,query:parameters,authorizationContext:context,signal,requiredScopes:scopes});
  async function channel(channelId,context,signal,creating=false){const owned=await youtube.getOwnedChannels({signal,authorizationContext:context}),selected=owned.items.find(row=>row.id===channelId);if(!selected)throw error('youtube_channel_not_owned');if(creating&&owned.items.length!==1)throw error('youtube_channel_selection_required');return {id:selected.id,title:selected.title};}
  async function playlist(playlistId,context,signal){const data=await read('/playlists',{part:'snippet,status,contentDetails',id:playlistId},context,signal),value=rows(data).find(row=>row.id===playlistId);if(!value||!id(value.snippet?.channelId))throw error('youtube_channel_not_owned');await channel(value.snippet.channelId,context,signal);return value;}
  async function playlistItem(playlistId,itemId,context,signal){const data=await read('/playlistItems',{part:'snippet,contentDetails,status',id:itemId},context,signal),item=rows(data).find(row=>row.id===itemId);if(!item||item.snippet?.playlistId!==playlistId)throw error('youtube_channel_not_owned');return item;}
  async function comment(parentId,context,signal){const data=await read('/comments',{part:'snippet',id:parentId,textFormat:'plainText'},context,signal),value=rows(data).find(row=>row.id===parentId);if(!value||value.snippet?.parentId||!id(value.snippet?.videoId))throw error('youtube_channel_not_owned');await youtube.getOwnedVideo(value.snippet.videoId,{signal,authorizationContext:context});return value;}
  const etag=value=>{if(typeof value?.etag!=='string'||!value.etag||value.etag.length>512)throw error('youtube_api_error');return value.etag;};
  function updateBody(input,current){
    const body={id:current.id},parts=[];
    if(['title','description','tags'].some(key=>input[key]!==undefined)){body.snippet={...pick(current.snippet,snippetFields),...pick(input,['title','description','tags'])};if(!body.snippet.title||!body.snippet.categoryId)throw error('youtube_api_error');parts.push('snippet');}
    if (Object.hasOwn(input, 'publishAt')) {
      if (current.status?.privacyStatus !== 'private') throw error('youtube_schedule_ineligible');
      body.status = pick(current.status, statusFields);
      if (input.publishAt === null) {
        if (!body.status.publishAt) throw error('youtube_schedule_missing');
        delete body.status.publishAt;
      } else {
        body.status.publishAt = input.publishAt;
      }
      parts.push('status');
    } else if(input.privacyStatus!==undefined||input.madeForKids!==undefined||input.syntheticMedia!==undefined){body.status={...pick(current.status,statusFields),...pick(input,['privacyStatus']),...(input.madeForKids===undefined?{}:{selfDeclaredMadeForKids:input.madeForKids}),...(input.syntheticMedia===undefined?{}:{containsSyntheticMedia:input.syntheticMedia})};if(body.status.publishAt&&body.status.privacyStatus!=='private')throw error('youtube_invalid_request');parts.push('status');}
    return {body,part:parts.join(',')};
  }
  function matchesField(actual,expected,key) {
    if(key==='publishAt')return typeof actual==='string'&&canonicalPublishAt(actual)===canonicalPublishAt(expected);
    if(key==='description'&&expected===''&&actual===undefined)return true;
    if(key==='tags'&&Array.isArray(expected))return Array.isArray(actual)||actual===undefined?fingerprint([...(actual||[])].sort())===fingerprint([...expected].sort()):false;
    if(actual===undefined||expected===undefined)return actual===expected;
    return fingerprint(actual)===fingerprint(expected);
  }
  function mutationMatches(action,input,review,value){
    if(!plain(value))return false;
    if(action==='video_update')return value.id===input.videoId&&(value.snippet?.channelId===undefined||value.snippet.channelId===review.target.channelId)
      &&(input.publishAt!==null||value.status?.publishAt===undefined)
      &&['snippet','status'].every(part=>Object.entries(review.target.after[part]||{}).every(([key,expected])=>matchesField(value[part]?.[key],expected,key)));
    if(action==='playlist_create')return id(value.id)&&value.snippet?.channelId===input.channelId&&value.snippet?.title===input.title&&matchesField(value.snippet?.description,input.description,'description')&&value.status?.privacyStatus===input.privacyStatus;
    if(action==='playlist_add')return remoteId(value.id)&&value.snippet?.playlistId===input.playlistId
      &&(value.snippet?.resourceId?.videoId||value.contentDetails?.videoId)===input.videoId
      &&(value.snippet?.resourceId?.videoId===undefined||value.snippet.resourceId.videoId===input.videoId)
      &&(value.contentDetails?.videoId===undefined||value.contentDetails.videoId===input.videoId);
    if(action==='comment_reply')return remoteId(value.id)&&value.snippet?.parentId===input.parentId&&value.snippet?.textOriginal===input.text;
    return false;
  }
  async function confirmMutation(action,input,review,response,context,signal){
    if(action==='playlist_remove'){
      try{const data=await read('/playlistItems',{part:'snippet,contentDetails,status',id:input.playlistItemId},context,signal);if(rows(data).length!==0)throw error('youtube_mutation_uncertain');return response;}
      catch{throw error('youtube_mutation_uncertain');}
    }
    // Never substitute a different returned resource with a read of an
    // unrelated or merely pre-existing target that happens to look correct.
    if(action==='video_update'?response?.id!==input.videoId:!remoteId(response?.id))throw error('youtube_mutation_uncertain');
    if(input.publishAt!==null&&mutationMatches(action,input,review,response))return response;
    try{
      let value;
      if(action==='video_update')value=await youtube.getOwnedVideo(input.videoId,{signal,authorizationContext:context});
      else if(action==='playlist_create')value=await playlist(response.id,context,signal);
      else if(action==='playlist_add')value=await playlistItem(input.playlistId,response.id,context,signal);
      else if(action==='comment_reply'){const data=await read('/comments',{part:'snippet',id:response.id,textFormat:'plainText'},context,signal);value=rows(data).find(row=>row.id===response.id);}
      youtube.assertAuthorization(context);if(!mutationMatches(action,input,review,value))throw error('youtube_mutation_uncertain');return value;
    }catch{throw error('youtube_mutation_uncertain');}
  }
  async function prepareMutation(action,input,{signal,authorizationContext}={}) {
    requireOpen();const normalized=normalize(action,input),context=authorizationContext||youtube.captureAuthorization();
    youtube.requireScopes([action==='upload'?youtube.scopes.upload:youtube.scopes.manage]);
    let target,asset,selected;
    if (typeof normalized.publishAt === 'string') requireFuturePublication(normalized.publishAt, now(), error);
    if (action === 'video_update' && typeof normalized.publishAt === 'string') {
      const knownPublic = state.jobs.some(row =>
        row.action === 'video_update' && row.input.videoId === normalized.videoId
          && (row.review.target?.before?.status?.privacyStatus === 'public' || row.status === 'complete' && row.input.privacyStatus === 'public')
        || row.action === 'upload' && row.status === 'complete' && row.result?.videoId === normalized.videoId && row.result.privacyStatus === 'public');
      if (knownPublic) throw error('youtube_schedule_ineligible');
    }
    if(action==='upload'){selected=await channel(normalized.channelId,context,signal,true);asset=(await uploader.inspect(normalized.assetId,signal)).public;target={channel:selected};}
    if(action==='video_update'){const video=await youtube.getOwnedVideo(normalized.videoId,{signal,authorizationContext:context});const next=updateBody(normalized,video);target={videoId:video.id,channelId:video.snippet.channelId,etag:etag(video),before:{snippet:pick(video.snippet,snippetFields),status:pick(video.status,statusFields)},after:next.body};}
    if(action==='playlist_create'){selected=await channel(normalized.channelId,context,signal,true);target={channel:selected};}
    if(action==='playlist_add'||action==='playlist_remove'){const list=await playlist(normalized.playlistId,context,signal);target={playlistId:list.id,channelId:list.snippet.channelId,title:clean(list.snippet.title,200),etag:etag(list)};if(action==='playlist_add'){const video=await youtube.getOwnedVideo(normalized.videoId,{signal,authorizationContext:context});target.video={id:video.id,etag:etag(video),title:clean(video.snippet.title,200)};}else{const item=await playlistItem(normalized.playlistId,normalized.playlistItemId,context,signal);target.item={id:item.id,etag:etag(item),videoId:item.contentDetails?.videoId||item.snippet?.resourceId?.videoId,title:clean(item.snippet?.title,200)};}}
    if(action==='comment_reply'){const parent=await comment(normalized.parentId,context,signal);target={parentId:parent.id,videoId:parent.snippet.videoId,etag:etag(parent),text:clean(parent.snippet.textOriginal||parent.snippet.textDisplay,1000),authorDisplayName:clean(parent.snippet.authorDisplayName,200)};}
    youtube.assertAuthorization(context);
    if (typeof normalized.publishAt === 'string') requireFuturePublication(normalized.publishAt, now(), error);
    return {version:1,action,input:normalized,accountBinding:youtube.authorizationBinding(context),target,...(asset?{asset}:{}),localApprovalRequired:true};
  }
  const publicJob=job=>pick(job,['jobId','operationId','action','status','phase','createdAt','updatedAt','bytesSent','totalBytes','result','errorCode','dispatchedAt','approvalSource']);
  const activeJobs=()=>state.jobs.filter(row=>['queued','running'].includes(row.status)).map(row=>({id:row.jobId,jobId:row.jobId,action:'youtube-'+row.action,status:row.status,titleEn:'YouTube '+row.action,titleKo:'YouTube 작업'}));
  function historyPage(values,params){const q=query(params,pageFields),offset=q.pageToken===undefined?0:Number(q.pageToken),limit=Number(q.maxResults||20);if(!Number.isSafeInteger(offset)||offset<0||offset>10000||q.pageToken!==undefined&&!/^(?:0|[1-9]\d{0,4})$/.test(q.pageToken))throw error('youtube_invalid_request');const items=values.slice(offset,offset+limit);return {items,total:values.length,...(offset+limit<values.length?{nextPageToken:String(offset+limit)}:{})};}
  async function executeMutation(action,input,{operationExecution,signal}={}) {
    requireOpen();
    const localApproval=isMcpOperationExecution(operationExecution)&&operationExecution.confirmationSource==='local'&&operationExecution.toolName===tools[action];
    const privateCardApproval=getYouTubeUploadCardApproval(operationExecution),actionCardApproval=getYouTubeActionCardApproval(operationExecution),cardApproval=privateCardApproval||actionCardApproval;
    if(!localApproval&&(!privateCardApproval||action!=='upload'||input?.privacyStatus!=='private')&&(!actionCardApproval||actionCardApproval.action!==action))throw error('youtube_approval_required');
    const normalized=normalize(action,input);
    if(privateCardApproval&&(action!=='upload'||normalized.privacyStatus!=='private')||cardApproval&&fingerprint(normalized)!==fingerprint(cardApproval.input))throw error('youtube_approval_required');
    const inputDigest=fingerprint({action,input:normalized}),existing=state.jobs.find(row=>row.operationId===operationExecution.operationId);
    if(existing){if(existing.inputDigest!==inputDigest)throw error('youtube_operation_conflict');return {jobId:existing.jobId,status:existing.status,action:existing.action};}
    const approved=cardApproval?.review||getMcpOperationReview(operationExecution),context=youtube.captureAuthorization(),review=await prepareMutation(action,normalized,{signal,authorizationContext:context});
    if(!approved||fingerprint(approved)!==fingerprint(review))throw error('youtube_review_stale');
    const cardStillValid=()=>privateCardApproval?getYouTubeUploadCardApproval(operationExecution):actionCardApproval?getYouTubeActionCardApproval(operationExecution):true;
    if(!cardStillValid())throw error('youtube_approval_required');
    const job={jobId:randomUUID(),operationId:operationExecution.operationId,action,input:normalized,inputDigest,review,status:'queued',phase:'queued',createdAt:iso(),updatedAt:iso(),...(cardApproval?{approvalSource:privateCardApproval?'app-card-private-upload':'app-card-youtube-action'}:{})},permit=youtube.admitMutation(operationExecution,action,context);
    let admitted;
    try {admitted=await edit(next=>{const prior=next.jobs.find(row=>row.operationId===job.operationId);if(prior){if(prior.inputDigest!==inputDigest)throw error('youtube_operation_conflict');return prior;}if(next.jobs.some(row=>['queued','running'].includes(row.status)))throw error('youtube_job_busy');if(next.jobs.length>=10000)throw error('youtube_job_capacity');next.jobs.push(job);return job;});}
    finally {youtube.releaseMutationAdmission(permit);}
    if(admitted.jobId!==job.jobId)return {jobId:admitted.jobId,status:admitted.status,action};
    if(!cardStillValid()){
      await edit(next=>Object.assign(next.jobs.find(row=>row.jobId===job.jobId),{status:'failed',phase:'failed',errorCode:'youtube_approval_required',updatedAt:iso()}));
      return {jobId:job.jobId,status:'failed',action};
    }
    const controller=new AbortController(),worker={controller,promise:null};workers.set(job.jobId,worker);
    const patched=patch=>next=>{const value=next.jobs.find(row=>row.jobId===job.jobId);Object.assign(value,patch,{...(Number.isSafeInteger(patch.bytesSent)?{bytesSent:Math.max(value.bytesSent||0,patch.bytesSent)}:{}),updatedAt:iso()});if(patch.dispatched&&!value.dispatchedAt)value.dispatchedAt=iso();delete value.dispatched;},update=patch=>edit(patched(patch));
    worker.promise=Promise.resolve().then(async()=>{
      let dispatched=false;
      const mark=async patch=>{if(patch.dispatched)dispatched=true;await update(patch);};
      try {
        if(closed)throw error('youtube_canceled');await mark({status:'running',phase:'checking'});
        const current=await prepareMutation(action,normalized,{signal:controller.signal,authorizationContext:context});if(fingerprint(current)!==fingerprint(review))throw error('youtube_review_stale');
        let result;
        if(action==='upload')result=await uploader.run(job,{permit,authorizationContext:context,signal:controller.signal,update:mark});
        else {
          let path,method,parameters={part:'snippet'},body,headers={'Content-Type':'application/json'};
          if(action==='video_update'){const changed=updateBody(normalized,{id:review.target.videoId,...review.target.before});path='/videos';method='PUT';parameters={part:changed.part};body=changed.body;headers['If-Match']=review.target.etag;}
          if(action==='playlist_create'){path='/playlists';method='POST';parameters={part:'snippet,status'};body={snippet:{title:normalized.title,description:normalized.description},status:{privacyStatus:normalized.privacyStatus}};}
          if(action==='playlist_add'){path='/playlistItems';method='POST';body={snippet:{playlistId:normalized.playlistId,resourceId:{kind:'youtube#video',videoId:normalized.videoId}}};}
          if(action==='playlist_remove'){path='/playlistItems';method='DELETE';parameters={id:normalized.playlistItemId};headers['If-Match']=review.target.item.etag;}
          if(action==='comment_reply'){path='/comments';method='POST';body={snippet:{parentId:normalized.parentId,textOriginal:normalized.text}};}
          await mark({phase:'executing',dispatched:true});
          const response=await confirmMutation(action,normalized,review,await youtube.authenticatedRequest({path,method,query:parameters,body,headers,requiredScopes:[youtube.scopes.manage],permit,authorizationContext:context,signal:controller.signal}),context,controller.signal);
          if(action==='video_update'&&response.id!==normalized.videoId||action==='playlist_add'&&(!remoteId(response.id)||response.snippet?.playlistId!==normalized.playlistId)||action==='comment_reply'&&(!remoteId(response.id)||response.snippet?.parentId!==normalized.parentId))throw error('youtube_mutation_uncertain');
          result={...(Object.hasOwn(normalized,'publishAt')?{publishAt:normalized.publishAt}:{}),...(typeof response.id==='string'?{id:clean(response.id,128)}:{}),...(normalized.videoId?{videoId:normalized.videoId,url:'https://www.youtube.com/watch?v='+encodeURIComponent(normalized.videoId)}:{}),...(normalized.playlistId?{playlistId:normalized.playlistId}:{})};
          if(action==='playlist_create'){if(!id(response.id)||response.snippet?.channelId!==normalized.channelId)throw error('youtube_mutation_uncertain');result={id:response.id,playlistId:response.id,url:'https://www.youtube.com/playlist?list='+encodeURIComponent(response.id)};}
        }
        await settle(next=>{const value=next.jobs.find(row=>row.jobId===job.jobId);Object.assign(value,{status:'complete',phase:'complete',result,updatedAt:iso(),...(action==='upload'?{bytesSent:review.asset.bytes,totalBytes:review.asset.bytes}:{})});delete value.errorCode;if(action==='upload'&&!next.links.some(row=>row.operationId===job.operationId))next.links.push({operationId:job.operationId,jobId:job.jobId,assetId:normalized.assetId,videoId:result.videoId,channelId:normalized.channelId,url:result.url,createdAt:iso()});});
      } catch(cause) {
        const safe=youtube.safeError(cause),uncertain=dispatched&&(safe.statusCode>=500||safe.statusCode===499||safe.code==='youtube_asset_changed'||closed);
        await settle(patched({status:uncertain?'uncertain':'failed',phase:uncertain?'needs-review':'failed',errorCode:uncertain?(action==='upload'?'youtube_upload_uncertain':'youtube_mutation_uncertain'):safe.code}));
      } finally {workers.delete(job.jobId);if(action==='upload')await pruneSessions().catch(()=>{});}
    });
    return {jobId:job.jobId,status:'queued',action};
  }
  async function jobRead(jobId,{signal}={}) {
    const job=state.jobs.find(row=>row.jobId===jobId);if(!job)throw error('youtube_not_found');
    if(job.action==='upload'&&job.status==='uncertain'){
      try{const context=youtube.captureAuthorization();if(youtube.authorizationBinding(context)!==job.review.accountBinding)throw error('youtube_review_stale');const result=await uploader.probe(job,{signal,authorizationContext:context,update:patch=>edit(next=>{const value=next.jobs.find(row=>row.jobId===jobId);Object.assign(value,patch,{bytesSent:Math.max(value.bytesSent||0,patch.bytesSent||0),updatedAt:iso()});})});youtube.assertAuthorization(context);if(result)await edit(next=>{const value=next.jobs.find(row=>row.jobId===jobId);Object.assign(value,{status:'complete',phase:'recovered',result,updatedAt:iso(),bytesSent:job.review.asset.bytes,totalBytes:job.review.asset.bytes});delete value.errorCode;if(!next.links.some(row=>row.operationId===job.operationId))next.links.push({operationId:job.operationId,jobId,assetId:job.input.assetId,videoId:result.videoId,channelId:job.input.channelId,url:result.url,createdAt:iso()});});}catch{/* The original uncertain job remains retained; a read never retries its write. */}
    }
    return {job:publicJob(state.jobs.find(row=>row.jobId===jobId))};
  }
  async function readUploadCardJob({operationId,jobId}={}, {signal}={}) {
    requireOpen();if(!uuid(operationId)||jobId!==undefined&&!uuid(jobId))throw error('youtube_invalid_request');
    const binding=youtube.authorizationBinding(youtube.captureAuthorization());youtube.requireScopes([youtube.scopes.read]);
    const job=state.jobs.find(row=>row.operationId===operationId&&row.review.accountBinding===binding
      &&row.approvalSource==='app-card-private-upload'&&row.action==='upload'&&row.input.privacyStatus==='private');
    if(!job||jobId!==undefined&&job.jobId!==jobId)return null;
    return (await jobRead(job.jobId,{signal})).job;
  }
  async function readActionCardJob({operationId,jobId,action}={}, {signal}={}) {
    requireOpen();if(!uuid(operationId)||jobId!==undefined&&!uuid(jobId)||action!==undefined&&!Object.hasOwn(tools,action))throw error('youtube_invalid_request');
    const binding=youtube.authorizationBinding(youtube.captureAuthorization());youtube.requireScopes([youtube.scopes.read]);
    const job=state.jobs.find(row=>row.operationId===operationId&&row.review.accountBinding===binding&&row.approvalSource==='app-card-youtube-action'&&(action===undefined||row.action===action));
    if(!job||jobId!==undefined&&job.jobId!==jobId)return null;
    return (await jobRead(job.jobId,{signal})).job;
  }
  /** Which library video each uploaded one came from. A new sign-in keeps this: the channel is the same. */
  const assetsOfVideos=channelId=>new Map(state.links.filter(row=>row.channelId===channelId).map(row=>[row.videoId,row.assetId]));
  function commentSummary(value){return {id:clean(value.id,128),etag:clean(value.etag,512),text:clean(value.snippet?.textOriginal||value.snippet?.textDisplay,4000),authorDisplayName:clean(value.snippet?.authorDisplayName,200),publishedAt:clean(value.snippet?.publishedAt,40),updatedAt:clean(value.snippet?.updatedAt,40)};}
  async function handle({method,path,query:params,signal}) {
    if(!['GET','HEAD'].includes(method))return null;requireOpen();
    if(path==='/api/youtube/jobs'){const binding=youtube.authorizationBinding(youtube.captureAuthorization());return {data:historyPage(state.jobs.filter(row=>row.review.accountBinding===binding).reverse().map(publicJob),params)};}
    if(path==='/api/youtube/links'){const binding=youtube.authorizationBinding(youtube.captureAuthorization());return {data:historyPage(structuredClone(state.links.filter(row=>state.jobs.some(job=>job.jobId===row.jobId&&job.review.accountBinding===binding))).reverse(),params)};}
    const match=/^\/api\/youtube\/jobs\/([a-f0-9-]{36})$/.exec(path);if(match){query(params,[]);return {data:await jobRead(match[1],{signal})};}
    const context=youtube.captureAuthorization(),processing=/^\/api\/youtube\/videos\/([A-Za-z0-9_-]{11})\/processing$/.exec(path),video=/^\/api\/youtube\/videos\/([A-Za-z0-9_-]{1,128})$/.exec(path);
    if(processing){query(params,[]);return {data:{processing:await youtube.getOwnedVideoProcessing(processing[1],{signal,authorizationContext:context})},headers:{'Cache-Control':'no-store'}};}
    if(video){query(params,[]);return {data:{item:await youtube.getOwnedVideo(video[1],{signal,authorizationContext:context})}};}
    if(path==='/api/youtube/playlists'){const q=query(params,[...pageFields,'channelId']);if(q.channelId!==undefined){if(!id(q.channelId))throw error('youtube_invalid_request');await channel(q.channelId,context,signal);}const data=await read('/playlists',{part:'snippet,status,contentDetails',...(!q.channelId?{mine:'true'}:{}),maxResults:'12',...q},context,signal);const owned=await youtube.getOwnedChannels({signal,authorizationContext:context});return {data:{items:rows(data).filter(row=>owned.items.some(channel=>channel.id===row.snippet?.channelId)).map(row=>({id:row.id,etag:clean(row.etag,512),channelId:row.snippet.channelId,title:clean(row.snippet.title,200),description:clean(row.snippet.description,1000),privacyStatus:row.status?.privacyStatus,itemCount:row.contentDetails?.itemCount,thumbnailUrl:null})),...page(data)}};}
    if(path==='/api/youtube/playlist-items'){const q=query(params,[...pageFields,'playlistId']);if(!remoteId(q.playlistId))throw error('youtube_invalid_request');await playlist(q.playlistId,context,signal);const data=await read('/playlistItems',{part:'snippet,contentDetails,status',maxResults:'12',...q},context,signal);return {data:{playlistId:q.playlistId,items:rows(data).map(row=>({id:row.id,etag:clean(row.etag,512),videoId:row.contentDetails?.videoId||row.snippet?.resourceId?.videoId,title:clean(row.snippet?.title,200),description:clean(row.snippet?.description,1000),position:row.snippet?.position})),...page(data)}};}
    if(path==='/api/youtube/comments'){const q=query(params,[...pageFields,'videoId']);if(!id(q.videoId))throw error('youtube_invalid_request');await youtube.getOwnedVideo(q.videoId,{signal,authorizationContext:context});const data=await read('/commentThreads',{part:'snippet',maxResults:'12',textFormat:'plainText',...q},context,signal);return {data:{videoId:q.videoId,items:rows(data).map(row=>({...commentSummary(row.snippet?.topLevelComment||{}),id:row.id,topLevelCommentId:row.snippet?.topLevelComment?.id,totalReplyCount:row.snippet?.totalReplyCount,canReply:row.snippet?.canReply})),...page(data)}};}
    if(path==='/api/youtube/comment-replies'){const q=query(params,[...pageFields,'parentId']);if(!remoteId(q.parentId))throw error('youtube_invalid_request');await comment(q.parentId,context,signal);const data=await read('/comments',{part:'snippet',maxResults:'12',textFormat:'plainText',...q},context,signal);return {data:{parentId:q.parentId,items:rows(data).map(commentSummary),...page(data)}};}
    return null;
  }
  await pruneSessions().catch(()=>{});
  return {handle,assetsOfVideos,prepareMutation,executeMutation,readUploadCardJob,readActionCardJob,activeJobs,async close(){if(closed)return;closed=true;for(const worker of workers.values())worker.controller.abort();await Promise.allSettled([...workers.values()].map(row=>row.promise));clearTimeout(retry);await tail;if(unsaved)await edit(()=>{}).catch(()=>{});}};
}
