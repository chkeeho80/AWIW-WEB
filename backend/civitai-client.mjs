import { createHash } from 'node:crypto';
import { parse as parseDevalue } from 'devalue';
import { normalizeMediaRating } from './civitai-content-ratings.mjs';
import { readCivitaiWebsiteVersion } from './civitai-website-version.mjs';

export const fail = (statusCode, message) => Object.assign(new Error(message), {statusCode});
export function networkFailure(error){
  // Fetch may wrap several socket errors in TypeError.cause/AggregateError.
  // Keep only known codes: raw messages, URLs, addresses and request credentials
  // must never become a persisted synchronization error or browser response.
  const groups=[
    {codes:['EACCES','EPERM'],message:code=>`Local server network access is blocked (${code}). Check how the server was started and allow its network access, then retry.`},
    {codes:['ENOTFOUND','EAI_AGAIN'],message:code=>`The local server could not resolve Civitai (${code}). Check DNS and the network connection, then retry.`},
    {codes:['CERT_HAS_EXPIRED','CERT_NOT_YET_VALID','DEPTH_ZERO_SELF_SIGNED_CERT','SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','ERR_TLS_CERT_ALTNAME_INVALID','CERT_UNTRUSTED'],message:code=>`The local server could not verify the secure connection to Civitai (${code}). Check the system clock, certificates and proxy settings, then retry.`},
    {codes:['UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','ETIMEDOUT','TIMEOUT'],message:code=>`The connection to Civitai timed out (${code}). Check the network connection and retry.`},
    {codes:['ENETUNREACH','EHOSTUNREACH','ENETDOWN','ECONNREFUSED'],message:code=>`The local server could not connect to Civitai (${code}). Check the network, firewall and proxy settings, then retry.`},
    {codes:['ECONNRESET','EPIPE','UND_ERR_SOCKET'],message:code=>`The connection to Civitai was interrupted (${code}). Check the network connection and retry.`},
  ];
  const known=new Set(groups.flatMap(group=>group.codes)),codes=new Set(),seen=new Set(),queue=[error];
  for(let visited=0;queue.length&&visited<24;visited++){
    const value=queue.shift();if(!value||typeof value!=='object'||seen.has(value))continue;seen.add(value);
    if(known.has(value.code))codes.add(value.code);if(value.name==='TimeoutError')codes.add('TIMEOUT');
    if(value.cause&&typeof value.cause==='object')queue.push(value.cause);
    if(Array.isArray(value.errors))queue.push(...value.errors.slice(0,8));
  }
  for(const group of groups){const code=group.codes.find(code=>codes.has(code));if(code)return Object.assign(fail(503,group.message(code)),{networkCode:code});}
  return Object.assign(fail(503,'Civitai could not be reached. Check the connection and retry.'),{networkCode:'NETWORK_ERROR'});
}
export const plainText = (value, max=100000) => String(value??'').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'').replace(/<\/(?:p|div|li|h[1-6])>/gi,'\n').replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').slice(0,max).trim();
const lengths={SHA256:64,BLAKE3:64,AutoV1:8,AutoV2:10,AutoV3:12,CRC32:8};
const formatKey=value=>String(value||'').toLowerCase().replace(/^safetensors?$/,'safetensors');
export function hashIdentity(algorithm,digest) {
  const key=Object.keys(lengths).find(k=>k.toLowerCase()===String(algorithm).replace(/-/g,'').toLowerCase());
  const value=String(digest||'').toUpperCase();
  if(!key||value.length!==lengths[key]||!/^[0-9A-F]+$/.test(value))throw fail(400,'The hash algorithm and value do not match.');
  return {kind:'hash',algorithm:key,digest:value};
}
export function parseIdentity(value) {
  const query=String(value??'').trim();
  if(!query||query.length>1024||/[\u0000-\u001f]/.test(query))throw fail(400,'Enter a model name, hash, AIR, ID or Civitai URL.');
  let m=query.match(/^hash:([^:]+):([a-f\d]+)$/i);
  if(m)return hashIdentity(m[1],m[2]);
  if(/^hash:/i.test(query))throw fail(400,'Use hash:SHA256:value or another supported hash algorithm.');
  m=query.match(/^(model|version):([1-9]\d{0,14})$/i);
  if(m)return {kind:m[1].toLowerCase(),[m[1].toLowerCase()+'Id']:Number(m[2])};
  if(/^(model|version):/i.test(query))throw fail(400,'The model or version ID is invalid.');
  m=query.match(/^(?:(?:urn:)?air:)?([\w-]+):([\w-]+):civitai:([1-9]\d{0,14})(?:@([1-9]\d{0,14}))?(?:\+([1-9]\d{0,14}))?(?:\.([\w-]+))?$/i);
  if(m){if(!m[4]&&(m[5]||m[6]))throw fail(400,'A file AIR must identify its version.');return {kind:'air',air:query,modelId:Number(m[3]),versionId:m[4]?Number(m[4]):null,fileId:m[5]?Number(m[5]):null,format:m[6]||null};}
  if(/:civitai:|^(urn:|air:)/i.test(query))throw fail(400,'The Civitai AIR is invalid.');
  if(/^https?:/i.test(query)){
    let u;try{u=new URL(query);}catch{throw fail(400,'The Civitai URL is invalid.');}
    m=u.pathname.match(/^\/models\/([1-9]\d*)(?:\/[^/]*)?\/?$/);
    if(u.protocol!=='https:'||!['civitai.com','www.civitai.com','civitai.red','www.civitai.red'].includes(u.hostname)||u.username||u.password||u.port||!m)throw fail(400,'Use a Civitai model page URL.');
    const version=u.searchParams.get('modelVersionId');
    if(version&&!/^[1-9]\d{0,14}$/.test(version))throw fail(400,'The version ID is invalid.');
    return {kind:'url',modelId:Number(m[1]),versionId:version?Number(version):null};
  }
  if(/^[a-f\d]{64}$/i.test(query))return hashIdentity('SHA256',query);
  if(/^[a-f\d]{10}$/i.test(query))return hashIdentity('AutoV2',query);
  if(/^[a-f\d]{12}$/i.test(query))return hashIdentity('AutoV3',query);
  if(/^[a-f\d]{8}$/i.test(query))throw fail(400,'Eight-character hashes need an explicit algorithm: hash:AutoV1:value or hash:CRC32:value.');
  return {kind:'text',query};
}
export function allowedMedia(value) {
  try{const u=new URL(value);const publicBlob=u.hostname==='blobs-b2.civitai.com'&&/^\/file\/blobs-managed-public\/[A-Za-z0-9_-]+(?:\.(?:jpe?g|png|webp|gif|avif|mp4|webm))?$/.test(u.pathname)&&!/(?:^|[\\/])(?:\.|%2e){1,2}(?:[\\/]|[?#]|$)/i.test(String(value));const publicHost=['image.civitai.com','images.civitai.com'].includes(u.hostname)||publicBlob;return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&publicHost?u.href:null;}catch{return null;}
}
function ratingMetadata(raw) {
  const primitive=value=>typeof value==='number'||typeof value==='string'?value:null;
  return {nsfw:typeof raw.nsfw==='boolean'?raw.nsfw:null,nsfwLevel:primitive(raw.nsfwLevel),browsingLevel:primitive(raw.browsingLevel),contentRating:normalizeMediaRating(raw)};
}
function requirementFiles(raw,model) {
  if(model?.id!==raw.modelId||!Array.isArray(model.modelVersions))return new Map();
  const versions=model.modelVersions.filter(version=>version?.id===raw.id);
  if(versions.length!==1)return new Map();
  const version=versions[0],files=version.files;
  if(version.modelId!=null&&version.modelId!==raw.modelId||!Array.isArray(files)||files.length>300)return new Map();
  const matches=new Map();
  for(const file of files)if(Number.isSafeInteger(file?.id)&&file.id>0)matches.set(file.id,matches.has(file.id)?null:file);
  return matches;
}
function sameRequirementFile(file,other) {
  if(!other||file.type!==other.type||typeof file.sizeKB!=='number'||!Number.isFinite(file.sizeKB)||file.sizeKB<=0||file.sizeKB!==other.sizeKB)return false;
  if(typeof file.name==='string'&&typeof other.name==='string'&&file.name!==other.name)return false;
  if(!other.metadata||typeof other.metadata!=='object'||Array.isArray(other.metadata))return false;
  for(const key of ['format','fp','size','quantType'])if(file.metadata?.[key]!=null&&other.metadata[key]!=null&&file.metadata[key]!==other.metadata[key])return false;
  const sha256=value=>{
    const entries=Object.entries(value.hashes||{}).filter(([key])=>key.replace(/-/g,'').toLowerCase()==='sha256');
    if(!entries.length)return undefined;
    try{const hashes=entries.map(([,digest])=>hashIdentity('SHA256',digest).digest);return hashes.every(hash=>hash===hashes[0])?hashes[0]:null;}catch{return null;}
  };
  const left=sha256(file),right=sha256(other);
  return left!==null&&right!==null&&(left===undefined||right===undefined||left===right);
}
function fileRequirement(file,other) {
  // File requirements apply to components, never to alternative main weights.
  if(!['Text Encoder','VAE'].includes(file.type))return {};
  if(typeof file.metadata?.isRequired==='boolean')return {requirement:file.metadata.isRequired?'required':'optional',requirementSource:'file-metadata'};
  if(!sameRequirementFile(file,other))return {};
  if(typeof other.metadata.isRequired==='boolean')return {requirement:other.metadata.isRequired?'required':'optional',requirementSource:'model-file-metadata'};
  // The model REST preserves the site's component flag; the version REST strips it.
  // Match Civitai's groupFilesByVariant default only after matching the richer file:
  // https://github.com/civitai/civitai/blob/main/src/server/utils/model-helpers.ts
  if(other.metadata.isRequired==null)return {requirement:'required',requirementSource:'civitai-component-default'};
  return {};
}
export function normalizeVersion(raw,model={}) {
  if(!Number.isSafeInteger(raw?.id)||raw.id<1||!Number.isSafeInteger(raw.modelId)||raw.modelId<1)throw fail(502,'Civitai returned invalid model identifiers.');
  const sourceFiles=(Array.isArray(raw.files)?raw.files:[]).slice(0,300).filter(f=>Number.isSafeInteger(f.id)&&f.id>0),richerFiles=requirementFiles(raw,model),fileIds=new Set(),duplicateIds=new Set();
  for(const file of sourceFiles){if(fileIds.has(file.id))duplicateIds.add(file.id);fileIds.add(file.id);}
  const files=sourceFiles.map(f=>({id:f.id,name:plainText(f.name,512),type:plainText(f.type,100),sizeKB:Number(f.sizeKB)||0,primary:!!f.primary,format:plainText(f.metadata?.format,100),precision:plainText(f.metadata?.fp,100),size:plainText(f.metadata?.size,100),hashes:Object.fromEntries(Object.entries(f.hashes||{}).flatMap(([key,value])=>{try{const h=hashIdentity(key,value);return [[h.algorithm,h.digest]];}catch{return [];}})),...fileRequirement(f,duplicateIds.has(f.id)?null:richerFiles.get(f.id))}));
  const images=(Array.isArray(raw.images)?raw.images:[]).slice(0,50).flatMap(i=>{const url=allowedMedia(i.url),username=typeof i.username==='string'&&i.username.trim()?i.username:typeof i.user?.username==='string'?i.user.username:'';return url?[{id:i.id||null,url,username:plainText(username,200),width:Number(i.width)||0,height:Number(i.height)||0,type:i.type==='video'?'video':'image',...ratingMetadata(i),meta:i.meta&&typeof i.meta==='object'?i.meta:null}]:[];});
  return {id:raw.id,modelId:raw.modelId,name:plainText(raw.name,512),modelName:plainText(model.name||raw.model?.name,512),type:plainText(model.type||raw.model?.type,100),baseModel:plainText(raw.baseModel,200),air:plainText(raw.air,512),description:plainText(raw.description||model.description),creator:plainText(model.creator?.username,200),tags:(model.tags||[]).filter(x=>typeof x==='string').slice(0,200),triggerWords:(raw.trainedWords||[]).filter(x=>typeof x==='string').slice(0,200),createdAt:raw.createdAt||null,updatedAt:raw.updatedAt||null,availability:raw.availability||raw.status||'Unknown',...ratingMetadata({...raw,...raw.model,...model}),files,images};
}
class ResponseSizeError extends Error {
  constructor(){super('The provider response is too large.');this.statusCode=502;}
}
async function discardResponse(response){try{await response.body?.cancel();}catch{}}
export async function readBounded(response,maxBytes=8*1024*1024,{signal}={}) {
  if(Number(response.headers.get('content-length'))>maxBytes){await discardResponse(response);throw new ResponseSizeError();}
  const reader=response.body?.getReader();
  if(!reader){signal?.throwIfAborted();return Buffer.alloc(0);}
  const chunks=[];let size=0;
  const cancel=()=>{void reader.cancel().catch(()=>{});};
  signal?.addEventListener('abort',cancel,{once:true});
  try{
    signal?.throwIfAborted();
    while(true){
      const {done,value}=await reader.read();signal?.throwIfAborted();if(done)break;
      size+=value.length;if(size>maxBytes)throw new ResponseSizeError();chunks.push(value);
    }
    return Buffer.concat(chunks);
  }finally{
    signal?.removeEventListener('abort',cancel);
    await reader.cancel().catch(()=>{});reader.releaseLock();
  }
}
export function createCivitaiClient({fetchImpl=fetch,tokenProvider=()=>'',baseUrl='https://civitai.com'}={}) {
  async function responseBytes(response,limit,signal,requestSignal){
    try{return await readBounded(response,limit,{signal:requestSignal});}
    catch(error){if(signal?.aborted)throw fail(499,'The operation was cancelled.');if(error instanceof ResponseSizeError)throw error;throw networkFailure(error);}
  }
  async function imageResources(imageId,{signal}={}) {
    if(!Number.isSafeInteger(imageId)||imageId<1)throw fail(400,'The Civitai image ID is invalid.');
    const raw=await request('/api/trpc/image.getResources?input='+encodeURIComponent(JSON.stringify({json:{id:imageId}})),{signal,limit:2*1024*1024});
    const unsupported=()=>fail(502,'Civitai returned unsupported linked image resources.');
    const decode=value=>{
      try {
        if(typeof value==='string')return parseDevalue(value);
        if(value&&typeof value==='object'&&Object.hasOwn(value,'json'))return value.json;
      } catch { /* Serializer errors must not expose provider text or payloads. */ }
      throw unsupported();
    };
    if(raw?.error){
      const error=decode(raw.error),status=Number(error?.data?.httpStatus);
      throw fail([401,403,404,429,503,504].includes(status)?status:502,
        status===401||status===403?'Civitai refused linked image resource reading. Check the API key and media read access.':status===429?'Civitai is rate limiting linked image resource requests. Retry later.':'Civitai could not provide linked image resources.');
    }
    if(!raw?.result||!Object.hasOwn(raw.result,'data'))throw unsupported();
    const items=decode(raw.result.data),positive=value=>Number.isSafeInteger(value)&&value>0;
    if(!Array.isArray(items)||items.length>100)throw unsupported();
    return items.map(item=>{
      if(!item||typeof item!=='object'||Array.isArray(item)||!positive(item.modelId)||!positive(item.modelVersionId)
        ||item.imageId!==undefined&&item.imageId!==imageId||item.detected!==undefined&&typeof item.detected!=='boolean')throw unsupported();
      for(const key of ['name','modelName','modelVersionName','modelType'])if(item[key]!=null&&typeof item[key]!=='string')throw unsupported();
      const modelName=plainText(item.modelName||item.name,512),modelVersionName=plainText(item.modelVersionName,512),modelType=plainText(item.modelType,100);
      // Attribution is independent of local ownership, generation support or
      // downloadable files. Keep the provider's exact model/version identity.
      return {imageId,modelId:item.modelId,modelVersionId:item.modelVersionId,versionId:item.modelVersionId,
        modelName,modelVersionName,modelType,name:modelName,versionName:modelVersionName,type:modelType,
        ...(typeof item.detected==='boolean'?{detected:item.detected}:{})};
    });
  }
  async function request(path,{signal,method='GET',body,limit=8*1024*1024,expectedCredentialHash,timeoutMs=25000}={}) {
    const token=await tokenProvider();
    if(expectedCredentialHash!==undefined&&(!/^[a-f0-9]{64}$/.test(expectedCredentialHash)||createHash('sha256').update(token||'').digest('hex')!==expectedCredentialHash))throw fail(409,'The Civitai credential changed. Review the current account before continuing.');
    const wait=Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=120000?timeoutMs:25000,requestSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(wait)]):AbortSignal.timeout(wait);
    let response;
    try{response=await fetchImpl(baseUrl+path,{method,headers:{Accept:'application/json','User-Agent':'AWIW-WEB/0.3',...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:requestSignal});}catch(error){if(signal?.aborted)throw fail(499,'The operation was cancelled.');throw networkFailure(error);}
    if(!response.ok){const retry=response.headers.get('retry-after'),retryAfterMs=retry?(Number.isFinite(Number(retry))?Math.max(0,Number(retry)*1000):Math.max(0,Date.parse(retry)-Date.now())):0;await discardResponse(response);throw Object.assign(fail([401,403,404,429,503,504].includes(response.status)?response.status:502,response.status===404?'No public Civitai result was found.':response.status===429?'Civitai is rate limiting requests. Retry later.':response.status===401||response.status===403?'Civitai refused this request. Check the API key and resource access.':'Civitai returned an error ('+response.status+').'),{retryAfterMs:Number.isFinite(retryAfterMs)?Math.min(retryAfterMs,24*60*60*1000):0});}
    const data=await responseBytes(response,limit,signal,requestSignal);try{return JSON.parse(data.toString('utf8'));}catch{throw fail(502,'Civitai returned an invalid JSON response.');}
  }
  async function version(id,options={}) {
    let raw;
    try { raw=await request('/api/v1/model-versions/'+Number(id),options); }
    catch(error){
      if(error.statusCode!==404)throw error;
      return readCivitaiWebsiteVersion(Number(id),{request:(path,readOptions)=>request(path,{...options,...readOptions}),normalizeVersion,allowedMedia,signal:options.signal});
    }
    if(raw.id!==Number(id))throw fail(502,'Civitai returned a different version.');
    let model={};try{model=await request('/api/v1/models/'+raw.modelId,options);}catch(error){if([429,499,503,504].includes(error.statusCode))throw error;}
    return normalizeVersion(raw,model);
  }
  async function resolve(identity,options={}) {
    const input=typeof identity==='string'?parseIdentity(identity):identity;
    if(input.kind==='text')return search({q:input.query},options);
    let v;
    if(input.kind==='hash'){
      const raw=await request('/api/v1/model-versions/by-hash/'+encodeURIComponent(input.digest),options);
      v=normalizeVersion(raw);
      const matches=v.files.filter(f=>f.hashes[input.algorithm]===input.digest);
      if(!matches.length)throw Object.assign(fail(404,'No returned Civitai file has this exact hash.'),{reasonCode:'hash-not-found'});
      if(matches.length>1)throw Object.assign(fail(409,'Multiple returned Civitai files have this hash; an exact file could not be selected.'),{reasonCode:'hash-ambiguous'});
      // The by-hash answer already names the model. Model details are a separate
      // request Civitai limits to about 34 in a burst (then Retry-After 60).
      if(options.hydrate===false)return {identity:input,versions:[v],fileId:matches[0].id};
      let model={};try{model=await request('/api/v1/models/'+v.modelId,options);}catch(error){if([429,499,503,504].includes(error.statusCode))throw error;}
      v=normalizeVersion(raw,model);return {identity:input,versions:[v],fileId:matches[0].id};
    }
    if(input.versionId){v=await version(input.versionId,options);if(input.modelId&&input.modelId!==v.modelId)throw fail(409,'The model and version identifiers disagree.');if(input.fileId&&!v.files.some(f=>f.id===input.fileId))throw fail(409,'The AIR file does not belong to this version.');if(input.format&&!v.files.some(f=>(!input.fileId||f.id===input.fileId)&&formatKey(f.format)===formatKey(input.format)))throw fail(409,'The AIR file format does not match.');return {identity:input,versions:[v],fileId:input.fileId||null};}
    const raw=await request('/api/v1/models/'+input.modelId,options);if(raw.id!==input.modelId)throw fail(502,'Civitai returned a different model.');
    return {identity:input,versions:(raw.modelVersions||[]).map(v=>normalizeVersion({...v,modelId:raw.id},raw)),fileId:null};
  }
  async function search(filters={},options={}) {
    const p=new URLSearchParams({limit:String(Math.min(50,Math.max(1,Number(filters.limit)||20)))});
    for(const [key,value] of Object.entries({query:filters.q,types:filters.type,baseModels:filters.base,username:filters.username,tag:filters.tag,cursor:filters.cursor,sort:filters.sort,period:filters.period}))if(value)p.set(key,String(value));
    if(filters.nsfw!==undefined){if(![true,false,'true','false'].includes(filters.nsfw))throw fail(400,'The model content filter is invalid.');p.set('nsfw',String(filters.nsfw));}
    const data=await request('/api/v1/models?'+p,options);
    return {items:(data.items||[]).map(m=>({id:m.id,name:plainText(m.name,512),type:plainText(m.type,100),creator:plainText(m.creator?.username,200),description:plainText(m.description),tags:m.tags||[],...ratingMetadata(m),versions:(m.modelVersions||[]).map(v=>normalizeVersion({...v,modelId:m.id},m))})),nextCursor:data.metadata?.nextCursor||null};
  }
  return {request,search,version,resolve,imageResources,async images(filters={},options={}){const p=new URLSearchParams({limit:'30'});for(const key of ['modelId','modelVersionId','username','cursor','sort','period','nsfw','browsingLevel'])if(filters[key]!==undefined&&filters[key]!=='')p.set(key,String(filters[key]));return request('/api/v1/images?'+p,options);},async articles(filters={},options={}){const p=new URLSearchParams({limit:'30'});if(filters.cursor)p.set('cursor',filters.cursor);return request('/api/v1/articles?'+p,options);},mediaId:url=>createHash('sha256').update(url).digest('hex')};
}
