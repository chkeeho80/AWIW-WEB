const fail=(statusCode,message,code='hf-unavailable',sourceUrl)=>Object.assign(new Error(message),{statusCode,code,...(sourceUrl?{sourceUrl}:{})});
export const MAX_HUB_FILE_BYTES=100*1024**3;
const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/i.test(value);
const commit=value=>typeof value==='string'&&/^[a-f0-9]{40}$/i.test(value);
export function validateHubSource(spec){
  if(!spec||!/^([A-Za-z0-9][A-Za-z0-9_.-]*)\/([A-Za-z0-9][A-Za-z0-9_.-]*)$/.test(spec.repo)||typeof spec.path!=='string'||spec.path.length>1000||spec.path.split('/').some(part=>!part||part==='.'||part==='..'||/[\\\u0000-\u001f?#:]/.test(part))||spec.revision&&!commit(spec.revision))throw fail(400,'The selected model is not a valid catalog source.','invalid-source');
  return spec;
}
export const hubSourceUrl=spec=>'https://huggingface.co/'+spec.repo+'/blob/'+(spec.revision||'main')+'/'+spec.path.split('/').map(encodeURIComponent).join('/');
async function limitedJson(response){const reader=response.body?.getReader();if(!reader)throw fail(502,'Hugging Face returned no metadata.');let size=0,parts=[];try{while(true){const{done,value}=await reader.read();if(done)break;if((size+=value.length)>8*1024*1024)throw fail(502,'The repository metadata exceeds the inspection limit.');parts.push(Buffer.from(value));}return JSON.parse(Buffer.concat(parts).toString('utf8'));}catch(error){if(error.statusCode)throw error;throw fail(502,'Hugging Face returned invalid metadata.');}finally{await reader.cancel().catch(()=>{});}}
function providerError(response,spec){return fail([401,403].includes(response.status)?403:response.status===404?404:502,[401,403].includes(response.status)?'This file requires Hugging Face access or a license agreement. Open its official page.':response.status===404?'This official file or revision is unavailable. Open its official page.':response.status===429?'Hugging Face rate limit reached. Retry later.':'Hugging Face could not return the selected file.',[401,403].includes(response.status)?'hf-gated':response.status===404?'hf-not-found':'hf-unavailable',hubSourceUrl(spec));}
export async function inspectHubSource(spec,{fetchImpl=fetch,signal,allowGatedMetadata=false}={}){
  validateHubSource(spec);const url='https://huggingface.co/api/models/'+spec.repo+'/revision/'+(spec.revision||'main')+'?blobs=true';
  let response;try{response=await fetchImpl(url,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(45000)])});}catch(error){if(signal?.aborted)throw error;throw fail(502,'Hugging Face metadata could not be reached. Retry the source check.','hf-unavailable',hubSourceUrl(spec));}
  if(!response.ok){await response.body?.cancel().catch(()=>{});throw providerError(response,spec);}
  const info=await limitedJson(response);if(!commit(info.sha)||spec.revision&&info.sha!==spec.revision||info.id&&info.id.toLowerCase()!==spec.repo.toLowerCase())throw fail(502,'The repository identity or immutable revision could not be verified.','hf-unverified',hubSourceUrl(spec));
  const selected=info.siblings?.find(file=>file.rfilename===spec.path);if(!selected)throw fail(404,'The selected file is not in this official repository revision.','hf-not-found',hubSourceUrl(spec));
  // HF Git stores small configs without LFS SHA256. The curated SHA256 is
  // anchored to that exact commit/blob; downloaded bytes still require SHA256.
  const gitFile=!selected.lfs&&commit(spec.gitBlobSha1)&&selected.blobId===spec.gitBlobSha1&&commit(spec.revision)&&sha(spec.sha256)&&Number.isSafeInteger(spec.sizeBytes)&&spec.sizeBytes>0&&spec.sizeBytes<=8*1024*1024&&selected.size===spec.sizeBytes;
  const identity=gitFile?{sha256:spec.sha256,size:spec.sizeBytes}:selected.lfs;
  if(!sha(identity?.sha256)||!Number.isSafeInteger(identity?.size)||identity.size<=0||identity.size>MAX_HUB_FILE_BYTES)throw fail(409,'The selected file has no supported full SHA256 and size for a verified download.','hf-unverified',hubSourceUrl(spec));
  if(info.gated&&info.gated!==false&&!allowGatedMetadata)throw fail(403,'This repository requires Hugging Face access or a license agreement. Download from its official page after obtaining access.','hf-gated',hubSourceUrl(spec));
  if(spec.sha256&&spec.sha256.toLowerCase()!==identity.sha256.toLowerCase()||spec.sizeBytes&&spec.sizeBytes!==identity.size)throw fail(409,'The official file differs from this catalog entry. Refresh AWIW before downloading.','hf-catalog-changed',hubSourceUrl(spec));
  return {repo:spec.repo,path:spec.path,revision:info.sha,sha256:identity.sha256.toLowerCase(),sizeBytes:identity.size,sourceUrl:hubSourceUrl({...spec,revision:info.sha}),checkedAt:new Date().toISOString(),remoteStatus:info.gated?'gated':'ready'};
}
function allowed(url){const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&(u.hostname==='huggingface.co'||u.hostname.endsWith('.huggingface.co')||u.hostname==='hf.co'||u.hostname.endsWith('.hf.co'));}
export async function openHubDownload(spec,{fetchImpl=fetch,signal,range}={}){
  validateHubSource(spec);if(!commit(spec.revision)||!sha(spec.sha256)||!Number.isSafeInteger(spec.sizeBytes))throw fail(409,'Review this file before downloading.','review-required');
  let url='https://huggingface.co/'+spec.repo+'/resolve/'+spec.revision+'/'+spec.path.split('/').map(encodeURIComponent).join('/');
  for(let attempt=0;attempt<6;attempt++){
    signal?.throwIfAborted();if(!allowed(url))throw fail(502,'The model download redirected outside supported Hugging Face hosts.','hf-redirect');
    const response=await fetchImpl(url,{redirect:'manual',signal,headers:{'Accept-Encoding':'identity',...(range?{Range:range}:{})}});
    if([301,302,303,307,308].includes(response.status)){const location=response.headers.get('location');await response.body?.cancel().catch(()=>{});if(!location)throw fail(502,'The model redirect has no destination.','hf-redirect');url=new URL(location,url).href;continue;}
    if(!response.ok){await response.body?.cancel().catch(()=>{});throw providerError(response,spec);}
    if(response.status!==200&&!(range&&response.status===206)||!response.body||response.headers.get('content-encoding')&&response.headers.get('content-encoding')!=='identity'){await response.body?.cancel().catch(()=>{});throw fail(502,'The model server returned an unsupported download response.');}
    if(response.status===200&&response.headers.has('content-length')&&Number(response.headers.get('content-length'))!==spec.sizeBytes){await response.body?.cancel().catch(()=>{});throw fail(409,'The model response size differs from its verified metadata.','hf-size-mismatch');}
    return response;
  }
  throw fail(502,'The model download redirected too many times.','hf-redirect');
}
