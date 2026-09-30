import {plainText} from './civitai-client.mjs';

export const CIVARCHIVE_PAGE_BYTES=4*1024*1024;
const fail=(statusCode,message,sourceStatus='error',checkKind='provider-error')=>Object.assign(new Error(message),{statusCode,sourceStatus,checkKind});
const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/i.test(value)?value.toLowerCase():null;
const identity=value=>/^[1-9]\d{0,14}$/.test(String(value))?Number(value):null;
const timestamp=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
const list=(value,max)=>Array.isArray(value)?value.slice(0,max):[];

export function archiveThumbnailURL(value){
 let url;try{url=new URL(value);}catch{return null;}
 if(url.protocol!=='https:'||url.username||url.password||url.port||url.search||url.hash)return null;
 // This is the archive's public thumbnail CDN, not an arbitrary external image proxy.
 if(url.hostname==='c.genur.art'&&/^\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}_small\.(?:webp|png|jpe?g)$/i.test(url.pathname))return url.href;
 if(['image.civitai.com','images.civitai.com'].includes(url.hostname)&&/^\/[a-zA-Z0-9_.,=\/-]+\.(?:webp|png|jpe?g)$/i.test(url.pathname)&&!url.pathname.split('/').includes('..'))return url.href;
 return null;
}
function mirrorURL(value){
 let url;try{url=new URL(value);}catch{return null;}
 if(url.protocol!=='https:'||url.hostname!=='huggingface.co'||url.username||url.password||url.port||url.hash)return null;
 const p=url.pathname.split('/').filter(Boolean);if(p.length<5||!p.slice(0,2).every(v=>/^[\w.-]+$/.test(v)&&!['.','..'].includes(v))||['datasets','spaces','api'].includes(p[0])||!['resolve','blob'].includes(p[2]))return null;
 let parts;try{parts=p.map(decodeURIComponent);}catch{return null;}if(parts.some(v=>!v||v==='.'||v==='..'||/[\u0000-\u001f\\/]/.test(v)))return null;
 return 'https://huggingface.co/'+p[0]+'/'+p[1]+'/blob/'+encodeURIComponent(parts[3])+'/'+parts.slice(4).map(encodeURIComponent).join('/');
}
export function parseCivArchiveHashPage(html,hash,{checkedAt=new Date().toISOString()}={}){
 hash=sha(hash);if(!hash)throw fail(400,'A full SHA256 is required.');
 if(typeof html!=='string'||Buffer.byteLength(html)>CIVARCHIVE_PAGE_BYTES)throw fail(502,'CivArchive returned an oversized public page.','error','size-limit');
 const scripts=[];for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){if(/\bid\s*=\s*(["'])__NEXT_DATA__\1/i.test(match[1])){scripts.push(match);if(scripts.length>1)break;}}
 if(scripts.length!==1||Buffer.byteLength(scripts[0][2])>2*1024*1024)throw fail(502,'CivArchive public page metadata is missing or changed. Saved metadata is retained.','error','page-format');
 let data;try{data=JSON.parse(scripts[0][2]);}catch{throw fail(502,'CivArchive public page metadata could not be read. Saved metadata is retained.','error','page-format');}
 const page=data?.props?.pageProps;
 if(data?.page!=='/sha256/[id]'||sha(data?.query?.id)!==hash||sha(page?.id)!==hash)throw fail(502,'CivArchive returned a page for a different file identity.','error','identity-mismatch');
 if(!Array.isArray(page.models)||page.models.length>100)throw fail(502,'CivArchive public page model structure changed. Saved metadata is retained.','error','page-format');
 const candidates=[];
 for(const model of page.models){
  const version=model?.version,modelId=identity(model?.id),versionId=identity(version?.id);
  if(!modelId||!versionId||identity(version.model_id)!==modelId||!Array.isArray(version.files)||version.files.length>1000)continue;
  for(const file of version.files){
   if(sha(file?.sha256)!==hash||!identity(file.id)||identity(file.model_id)!==modelId||identity(file.model_version_id)!==versionId)continue;
   const name=typeof model.name==='string'?plainText(model.name,512):'',filename=typeof file.name==='string'?plainText(file.name,1000):'';if(!name||!filename)continue;
   const images=list(version.images,30).filter(image=>image?.type!=='video').map(image=>({url:archiveThumbnailURL(image.url||image.image_url),type:'image',width:Number.isSafeInteger(image.width)?image.width:0,height:Number.isSafeInteger(image.height)?image.height:0,nsfwLevel:Number.isSafeInteger(image.nsfwLevel)?image.nsfwLevel:null})).filter(image=>image.url);
   const mirrors=[...new Set(list(file.mirrors,100).map(mirror=>mirrorURL(mirror?.url)).filter(Boolean))].slice(0,4);
   candidates.push({metadata:{name,version:plainText(version.name,512),description:plainText(model.description,30000),versionDescription:plainText(version.description,15000),creator:plainText(model.creator_username||model.username||model.creator_name,200),baseModel:plainText(version.base_model,400),type:plainText(model.type,100),tags:list(model.tags,100).map(tag=>plainText(tag,200)).filter(Boolean),triggerWords:list(version.trigger,100).map(word=>plainText(word,500)).filter(Boolean),file:filename,fileId:identity(file.id),versionId,modelId,sizeBytes:Number.isFinite(file.size_kb)&&file.size_kb>=0?Math.round(file.size_kb*1024):null,images},mirrors,evidence:{kind:'public-hash-page',pageId:hash,sha256:hash,modelId,versionId,fileId:identity(file.id),fileName:filename},archival:{provider:'civarchive',pageUrl:'https://civarchive.com/sha256/'+hash,checkedAt,modelUpdatedAt:timestamp(model.updated_at),versionUpdatedAt:timestamp(version.updated_at),fileUpdatedAt:timestamp(file.updated_at),fileCreatedAt:timestamp(file.created_at),reportedDeletedAt:timestamp(file.deleted_at),otherVersionFiles:list(version.files,100).filter(other=>identity(other?.id)&&sha(other?.sha256)&&sha(other.sha256)!==hash).map(other=>({fileId:identity(other.id),name:plainText(other.name,1000),sha256:sha(other.sha256)}))}});
  }
 }
 if(!candidates.length)throw fail(404,'The public archive page has no version file with this exact full SHA256. This does not establish deletion.','not-found','no-exact-file');
 const selected=candidates[0];selected.alternativeMatches=candidates.slice(1,10).map(item=>({...item.evidence,name:item.metadata.name,version:item.metadata.version}));return selected;
}

export async function fetchCivArchiveHashPage(hash,{fetchImpl=fetch,signal,checkedAt=new Date().toISOString()}={}){
 hash=sha(hash);if(!hash)throw fail(400,'A full SHA256 is required.');
 const url='https://civarchive.com/sha256/'+hash,timeout=AbortSignal.timeout(15000),boundedSignal=signal?AbortSignal.any([signal,timeout]):timeout;
 let response;try{response=await fetchImpl(url,{method:'GET',headers:{Accept:'text/html'},redirect:'error',signal:boundedSignal});}catch{throw fail(503,boundedSignal.aborted?'The public archive lookup was canceled or timed out. Saved metadata is retained.':'CivArchive could not be reached. Saved metadata is retained.','error','network');}
 if(!response.ok){await response.body?.cancel?.().catch(()=>{});throw fail(response.status===404?404:response.status===401||response.status===403?403:502,response.status===404?'This public archive page is not currently available. A 404 does not establish deletion.':response.status===429?'CivArchive rate limit reached. Retry later.':response.status===401||response.status===403?'The public archive page requires access or blocked the request.':'CivArchive could not return its public page.',response.status===404?'not-found':response.status===401||response.status===403?'auth-required':'error',response.status===429?'rate-limit':response.status===404?'not-public-or-missing':'provider-error');}
 if(response.url&&response.url!==url){await response.body?.cancel?.().catch(()=>{});throw fail(502,'CivArchive redirected away from the exact public hash page.','error','identity-mismatch');}
 const type=response.headers.get('content-type')||'';if(!/^text\/html(?:;|$)/i.test(type)){await response.body?.cancel?.().catch(()=>{});throw fail(502,'CivArchive did not return a public HTML page.','error','page-format');}
 const length=Number(response.headers.get('content-length'));if(length>CIVARCHIVE_PAGE_BYTES){await response.body?.cancel?.().catch(()=>{});throw fail(502,'CivArchive returned an oversized public page.','error','size-limit');}
 const reader=response.body?.getReader();if(!reader)throw fail(502,'CivArchive returned an empty public page.','error','page-format');let count=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;count+=value.byteLength;if(count>CIVARCHIVE_PAGE_BYTES)throw fail(502,'CivArchive returned an oversized public page.','error','size-limit');chunks.push(value);}}catch(error){await reader.cancel().catch(()=>{});throw error.sourceStatus?error:fail(503,'The public archive page download was interrupted. Saved metadata is retained.','error','network');}finally{reader.releaseLock();}
 return parseCivArchiveHashPage(Buffer.concat(chunks).toString('utf8'),hash,{checkedAt});
}
