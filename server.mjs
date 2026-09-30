import { createActivityService } from './backend/activity.mjs';
import { describeActivityRequest } from './backend/activity-requests.mjs';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLibrary } from './backend/library.mjs';
import { browseDirectories } from './backend/directories.mjs';
import { createNativeFolderPicker } from './backend/native-folder-picker.mjs';
import { registerSourceBatch } from './backend/source-registration.mjs';
import { createCivitaiService } from './backend/civitai.mjs';
import { createGalleryService } from './backend/gallery.mjs';
import { createComfyService } from './backend/comfy.mjs';
import { createComfyVideoAssetResolver } from './backend/comfy-video-asset-resolver.mjs';
import { createComfyModelHub } from './backend/comfy-model-hub.mjs';
import { createComponentsService } from './backend/components.mjs';
import { createPromptsService } from './backend/prompts.mjs';
import { createPromptAiService } from './backend/prompt-ai.mjs';
import { createMusicAiService } from './backend/music-ai.mjs';
import { createRadioAiService } from './backend/radio-ai.mjs';
import { createRadioAudioAssets } from './backend/comfy-radio-assets.mjs';
import { createPromptReferencesService } from './backend/prompt-references.mjs';
import { createCivitaiStudioService } from './backend/civitai-studio.mjs';
import { createModelActionsService } from './backend/model-actions.mjs';
import { createAssetDeletionsService } from './backend/asset-deletions.mjs';
import { createAssetMovesService } from './backend/asset-moves.mjs';
import { createAssetProvenanceService } from './backend/asset-provenance.mjs';
import { createCivitaiUpdatesService } from './backend/civitai-updates.mjs';
import { createCivitaiCurate } from './backend/civitai-curate.mjs';
import { createHashEnrichment } from './backend/hash-enrichment.mjs';
import { singleByteRange } from './backend/http-range.mjs';

const root = await realpath(dirname(fileURLToPath(import.meta.url)));
const contentTypes = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.avif':'image/avif','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2'};
const securityHeaders = {
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'self'; img-src 'self' data:; media-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-src http://127.0.0.1:* http://localhost:* http://[::1]:*; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
function isPublicFile(path) {
  const local=relative(root,path);
  if(isAbsolute(local)||local==='..'||local.startsWith('..'+sep))return false;
  const segments=local.split(sep);
  if(segments.some(s=>s.startsWith('.')))return false;
  return local==='index.html'||segments[0]==='src'||segments[0]==='public';
}
function send(request,response,status,data,headers={}) {
  const json=typeof data!=='string',body=json?JSON.stringify(data):data+'\n';
  response.writeHead(status,{...securityHeaders,'Content-Type':json?'application/json; charset=utf-8':'text/plain; charset=utf-8','Content-Length':Buffer.byteLength(body),...headers});
  response.end(request.method==='HEAD'?undefined:body);
}
function failure(statusCode,message){return Object.assign(new Error(message),{statusCode});}
function allowedRequest(request) {
  const port=request.socket.localPort;
  const hosts=new Set(['127.0.0.1:'+port,'localhost:'+port]);
  if(!hosts.has((request.headers.host||'').toLowerCase()))return false;
  if(request.headers['sec-fetch-site']==='cross-site')return false;
  const origin=request.headers.origin;
  return !origin||hosts.has(origin.replace(/^http:\/\//,'').toLowerCase())&&origin.startsWith('http://');
}
async function readJson(request, maxBytes=8192) {
  if(!(request.headers['content-type']||'').toLowerCase().startsWith('application/json'))throw failure(415,'A JSON request is required.');
  return new Promise((resolveBody,reject)=>{
    let size=0,finished=false;const chunks=[];
    request.on('data',chunk=>{
      if(finished)return;
      size+=chunk.length;
      if(size>maxBytes){finished=true;reject(failure(413,'The request is too large.'));return;}
      chunks.push(chunk);
    });
    request.on('end',()=>{
      if(finished)return;
      try{
        const value=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');
        if(!value||typeof value!=='object'||Array.isArray(value))throw new Error();
        resolveBody(value);
      }catch{reject(failure(400,'A valid JSON object is required.'));}
    });
    request.on('error',reject);
    request.on('aborted',()=>reject(failure(400,'The request was interrupted.')));
  });
}
function serveFile(request,response,path,info,mime) {
  response.writeHead(200,{...securityHeaders,'Content-Type':mime,'Content-Length':info.size});
  if(request.method==='HEAD'){response.end();return;}
  const stream=createReadStream(path);
  stream.on('error',()=>response.destroy());
  response.on('close',()=>stream.destroy());
  stream.pipe(response);
}
async function serveHandle(request,response,file){
  const {handle,mime}=file;
  let stream,closing;
  const close=()=>closing??=handle.close().catch(()=>{});
  const disconnected=()=>request.aborted||response.destroyed||response.writableEnded;
  try{
    // The browser may leave a card while its remote preview is still loading.
    // Its close event can precede delivery of this already-open file handle.
    if(disconnected())return;
    const info=await handle.stat(),headers={...securityHeaders,'Content-Type':mime||'application/octet-stream'};
    if(file.downloadName)headers['Content-Disposition']="attachment; filename*=UTF-8''"+encodeURIComponent(file.downloadName);
    if(disconnected())return;
    const seekable = mime?.startsWith('video/') || mime?.startsWith('audio/');
    // Revalidation can return a new thumbnail as soon as preparation finishes.
    // Never mark a stale fallback immutable under the new file's URL.
    if(typeof file.cacheKey==='string'&&/^[a-zA-Z0-9._:-]{1,200}$/.test(file.cacheKey)){
      headers.ETag='"awiw-'+file.cacheKey+(seekable?`-${info.size}-${info.mtimeMs}`:'')+'"';headers['Cache-Control']='private, no-cache';
      if((request.headers['if-none-match']||'').split(',').some(v=>v.trim()===headers.ETag)){
        response.writeHead(304,headers);response.end();return;
      }
    }
    if (seekable) headers['Accept-Ranges'] = 'bytes';
    const ifRange = request.headers['if-range'];
    const range = seekable && request.method === 'GET' && (!ifRange || ifRange === headers.ETag)
      ? singleByteRange(request.headers.range, info.size) : null;
    if (range?.unsatisfiable) {
      response.writeHead(416,{...headers,'Content-Range':`bytes */${info.size}`,'Content-Length':0});response.end();return;
    }
    if (range) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${info.size}`;
    response.writeHead(range ? 206 : 200,{...headers,'Content-Length':range ? range.length : info.size});
    if(request.method==='HEAD'){response.end();return;}
    stream=handle.createReadStream({autoClose:false,...(range ? {start:range.start,end:range.end} : {})});
    await pipeline(stream,response);
  }catch(error){if(!disconnected())throw error;}
  finally{stream?.destroy();await close();}
}
export async function createApp({dataDir=process.env.AWIW_DATA_DIR||resolve(root,'.awiw-data'),civitaiOptions={},hashEnrichmentOptions={},promptAiOptions={},modelHubOptions={},provenanceOptions={},nativeFolderPicker}={}) {
  const activity=await createActivityService({dataDir:resolve(dataDir)});
  let importingActivity=true;
  const onActivity=event=>activity.capture({...event,imported:importingActivity});
  const folderPicker=nativeFolderPicker||createNativeFolderPicker();
  const library=await createLibrary({dataDir:resolve(dataDir),onActivity});
  let gallery;
  const civitai=await createCivitaiService({...civitaiOptions,dataDir:resolve(dataDir),library,galleryProvider:()=>gallery,onActivity});
  gallery=await createGalleryService({dataDir:resolve(dataDir),library,resolveResources:civitai.resolveResources,getRelationCatalog:civitai.relationCatalog,createRelationResolver:civitai.createResourceResolver,subscribeRelations:civitai.subscribeRelations,getCachedVersion:civitai.getCachedVersion,requestFilenameLookup:civitai.requestFilenameLookup,onActivity});
  let modelHub,components;
  const videoAssets=createComfyVideoAssetResolver({gallery});
  const comfy=await createComfyService({dataDir:resolve(dataDir),library,readGalleryImage:id=>gallery.readImageForEdit(id),resolveGalleryVideo:videoAssets.resolve,radioAudioAssets:createRadioAudioAssets({gallery}),onActivity,onEnvironmentRegistered:()=>components?.activate(),externalEnvironmentBusy:id=>Boolean(modelHub?.busy(id))});
  modelHub=await createComfyModelHub({...modelHubOptions,dataDir:resolve(dataDir),getEnvironment:id=>comfy.getModelHubEnvironment(id),getLocalModels:query=>library.findModelIdentityCandidates(query),onVerified:proof=>library.acceptVerifiedHash(proof),onActivity,onFilesPublished:async({files})=>{
    const containing=(folder,file)=>{const rel=relative(resolve(folder),resolve(file));return rel!==''&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep);};
    const scans=new Map(),warnings=[];
    for(const file of files||[]){
      try{
        const matching=library.listSources().filter(source=>containing(source.path,file.path));
        if(!matching.length)matching.push(await library.addSource(dirname(file.path),{autoSync:false}));
        for(const source of matching){if(!scans.has(source.id))scans.set(source.id,[]);scans.get(source.id).push(file.path);}
      }catch(error){warnings.push(error.message);}
    }
    for(const[id,paths]of scans)try{
      await library.scanSource(id,{paths});await library.waitForScan(id);
      for(const file of files||[])if(paths.includes(file.path)){const proof=await modelHub.verifiedHash(file.path);if(proof)await library.acceptVerifiedHash(proof);}
    }catch(error){warnings.push(error.message);}
    return{warnings};
  }});
  components=await createComponentsService({dataDir:resolve(dataDir),library,getEnvironment:id=>comfy.getModelHubEnvironment(id),listEnvironments:()=>comfy.listEnvironments(),getVerifiedHash:file=>modelHub.verifiedHash(file),onActivity});
  const prompts=await createPromptsService({dataDir:resolve(dataDir),onSaved:data=>onActivity({kind:'prompt-saved',data})});
  const promptAi=await createPromptAiService({...promptAiOptions,dataDir:resolve(dataDir),onActivity});
  const musicAi=await createMusicAiService({dataDir:resolve(dataDir),runtime:promptAi.runtime,onActivity});
  const radioAi=await createRadioAiService({dataDir:resolve(dataDir),runtime:promptAi.runtime,onActivity});
  const promptReferences=await createPromptReferencesService({dataDir:resolve(dataDir),runtime:promptAi.runtime,onActivity});
  const studio=await createCivitaiStudioService({dataDir:resolve(dataDir),client:civitai.client,civitai,tokenProvider:civitai.tokenProvider,galleryProvider:()=>gallery,onActivity});
  const modelActions=await createModelActionsService({dataDir:resolve(dataDir),library,onActivity});
  const assetDeletions=await createAssetDeletionsService({dataDir:resolve(dataDir),library,gallery,assertModelRemovable:modelActions.assertModelRecordRemovable,onActivity});
  const assetMoves=await createAssetMovesService({dataDir:resolve(dataDir),library,gallery,assertModelRemovable:modelActions.assertModelRecordRemovable,onActivity});
  const assetProvenance=await createAssetProvenanceService({...provenanceOptions,dataDir:resolve(dataDir),library,civitai,onActivity});
  library.attachProvenanceMetadata();
  const updates=await createCivitaiUpdatesService({dataDir:resolve(dataDir),getContentRatings:()=>civitai.contentRatings()});
  const curate=await createCivitaiCurate({dataDir:resolve(dataDir),client:civitai.client,mediaURL:civitai.mediaURL,resolveResources:civitai.resolveResources,getContentRatings:()=>civitai.contentRatings(),legacyFeeds:async()=>(await civitai.handle({method:'GET',path:'/api/civitai/curates'})).data.items});
  const activitySources=()=>[...library.activitySources(),...gallery.activitySources()];
  activity.seedSources(activitySources());
  for(const [kind,items]of Object.entries({scan:activitySources(),'source-sync':civitai.sourceSync.list(),civitai:civitai.activityJobs(),'model-operation':modelActions.activityOperations(),'comfy-job':comfy.activityJobs(),'comfy-runtime':comfy.activityRuns(),'prompt-ai':promptAi.activityJobs(),studio:studio.activityDrafts(),'prompt-saved':prompts.activitySaved()}))for(const data of items)activity.capture({kind,data,sourceKind:data.sourceKind,imported:true});
  importingActivity=false;
  for(const event of comfy.videos.projects.activityEvents())activity.capture({...event,imported:true});
  activity.connect({scan:activitySources,'source-sync':()=>civitai.sourceSync.list()});
  for(const data of assetDeletions.activityOperations())activity.capture({kind:'asset-deletion',data,imported:true});
  for(const data of assetMoves.activityOperations())activity.capture({kind:'asset-move',data,imported:true});
  for(const data of promptReferences.activityJobs())activity.capture({kind:'prompt-reference',data,imported:true});
  for(const data of radioAi.activityJobs())activity.capture({kind:'radio-ai',data,imported:true});
  for(const data of musicAi.activityJobs())activity.capture({kind:'music-ai',data,imported:true});
  for(const data of modelHub.activityJobs())activity.capture({kind:'comfy-model-download',data,imported:true});
  for(const data of components.activityJobs())activity.capture({kind:'component-hash',data,imported:true});
  const services=[activity,components,assetDeletions,assetMoves,assetProvenance,modelHub,studio,updates,curate,modelActions,gallery,civitai,comfy,promptReferences,radioAi,musicAi,promptAi,prompts];
  const hashEnrichment=await createHashEnrichment({
    ...hashEnrichmentOptions,dataDir:resolve(dataDir),library,
    isForegroundBusy:()=>library.isForegroundBusy()||
      library.listSources().some(source=>source.status==='scanning'||source.progress?.status==='running')||
      gallery.listSources().some(source=>source.status==='scanning'||source.progress?.status==='running')||
      civitai.jobs().some(job=>['queued','running'].includes(job.status))||
      civitai.sourceSync.list().some(source=>source.civitaiSync.enabled&&source.civitaiSync.status!=='paused'&&
        (source.civitaiSync.pending>0||['waiting','queued','running'].includes(source.civitaiSync.status))),
    isSourcePaused:id=>civitai.sourceSync.list().some(source=>source.id===id&&source.civitaiSync.status==='paused'),
  });
  const server=createServer(async(request,response)=>{
    try{
      if(!allowedRequest(request)){send(request,response,403,{error:{message:'Only requests from this local app are allowed.'}});return;}
      let pathname,url;
      try{url=new URL(request.url,'http://127.0.0.1');pathname=decodeURIComponent(url.pathname);}
      catch{throw failure(400,'Invalid request path');}
      if(pathname.includes('\\')||pathname.includes('\0'))throw failure(400,'Invalid request path');
      if(pathname.startsWith('/api/')){
        const method=request.method;
        if(!['GET','HEAD','POST','PUT','DELETE'].includes(method))throw failure(405,'Method not allowed');
        const mutation=['POST','PUT','DELETE'].includes(method);
        if(mutation&&request.headers['x-awiw-request']!=='1')throw failure(403,'The AWIW request header is required.');
        // Music writing accepts up to 16,000 lyric characters plus style and
        // materials. Allow their UTF-8/JSON representation without enlarging
        // unrelated API requests; field limits still apply in the service.
        const maxBytes=['/api/music/ai/runs','/api/radio/ai/runs'].includes(pathname)?256*1024:/^\/api\/comfy\/environments\/[^/]+\/video\/sources$/.test(pathname)?24*1024*1024:/^\/api\/asset-(?:moves|deletions)\//.test(pathname)?256*1024:pathname==='/api/directories/pick'?64*1024:/^\/api\/(model-sources|gallery\/sources)\/batch$/.test(pathname)?4*1024*1024:/^\/api\/civitai\/studio\/drafts\/[^/]+\/attachments$/.test(pathname)?42*1024*1024:/^\/api\/(comfy|prompts|gallery|civitai)(\/|$)/.test(pathname)?16*1024*1024:8192;
        const body=mutation?await readJson(request,maxBytes):null;
        if(mutation&&pathname.startsWith('/api/gallery/sources'))await library.yieldBackgroundHashes();
        // Read a small before-change snapshot only for changes recorded here.
        // This preserves removed names and avoids logging no-op preferences.
        const activityContext={method,path:pathname,body:body||{}};
        if(mutation){
          if(pathname==='/api/model-actions/watch'&&method==='PUT'){
            activityContext.target=library.listSources().find(s=>s.id===body.sourceId);
            activityContext.previous=(await modelActions.handle({method:'GET',path:'/api/model-actions/watch',body:{}})).data.items.find(s=>s.sourceId===body.sourceId);
          }else if(/^\/api\/civitai\/source-sync(?:\/[^/]+)?$/.test(pathname)&&['enable','disable'].includes(body.action)){
            const ids=pathname.split('/').length===5?[pathname.split('/').at(-1)]:Array.isArray(body.sourceIds)?body.sourceIds:[];
            const sources=library.listSources().filter(s=>ids.includes(s.id));
            if(sources.length===1)activityContext.target=sources[0];
            if(sources.length&&sources.every(s=>s.civitaiAutoSync===(body.action==='enable')))activityContext.previous={enabled:body.action==='enable'};
          }else if(/^\/api\/gallery\/sources\/[^/]+\/watch$/.test(pathname)){
            activityContext.target=gallery.listSources().find(s=>s.id===pathname.split('/')[4]);
            if(activityContext.target)activityContext.previous={enabled:activityContext.target.watchEnabled};
          }else if(/^\/api\/gallery\/images\/[^/]+\/(favorite|collections)$/.test(pathname)){
            activityContext.target=gallery.activityTarget?.('image',pathname.split('/')[4]);
            activityContext.previous=activityContext.target;
          }else if(/^\/api\/gallery\/collections\/[^/]+$/.test(pathname)&&method==='DELETE'){
            activityContext.target=gallery.activityTarget?.('collection',pathname.split('/')[4]);
          }
        }
        for(const service of services){
          const previousRatingRevision=service===civitai&&method==='POST'&&pathname==='/api/civitai/content-ratings'?civitai.contentRatings().revision:null;
          const result=await service.handle({method,path:pathname,query:url.searchParams,body:body||{}});
          if(!result)continue;
          activity.capture(describeActivityRequest(activityContext,result));
          if(service===civitai&&method==='POST'&&pathname==='/api/civitai/settings'&&Object.hasOwn(body||{},'apiKey'))await curate.resetProviderCache();
          if(previousRatingRevision!==null&&civitai.contentRatings().revision!==previousRatingRevision)await curate.invalidateContentRatings();
          if(result.file)await serveHandle(request,response,result.file);
          else send(request,response,result.status||200,result.data??{});
          return;
        }
        if(pathname==='/api/health'&&['GET','HEAD'].includes(method)){
          send(request,response,200,{app:'AWIW-WEB',models:'local',database:'sqlite'});return;
        }
        if(pathname==='/api/assets/progress'&&method==='GET'){
          const groups=[['models',library.listSources().map(civitai.decorateSource)],['gallery',gallery.listSources()]];
          const items=groups.flatMap(([kind,sources])=>sources.filter(source=>source.progress||source.civitaiSync?.enabled).map(source=>({...source.progress,kind,sourceId:source.id,name:source.name,path:source.path,...(source.civitaiSync?{civitaiSync:source.civitaiSync}:{})})));
          send(request,response,200,{items});return;
        }
        if(pathname==='/api/directories'&&method==='GET'){
          send(request,response,200,await browseDirectories(url.searchParams.get('path')||''));return;
        }
        if(pathname==='/api/directories/pick'){
          if(method!=='POST')throw failure(405,'Method not allowed');
          if(body.initialPath!==undefined&&(typeof body.initialPath!=='string'||body.initialPath.length>32768))throw failure(400,'Enter a valid initial folder path.');
          const controller=new AbortController(),abort=()=>controller.abort();
          request.once('aborted',abort);response.once('close',abort);
          if(request.aborted||response.destroyed)controller.abort();
          try {
            const result=await folderPicker.pick({initialPath:body.initialPath||'',signal:controller.signal});
            if(!response.destroyed)send(request,response,200,result);
          } finally {request.removeListener('aborted',abort);response.removeListener('close',abort);}
          return;
        }
        if(pathname==='/api/model-sources/batch'){
          if(method!=='POST')throw failure(405,'Method not allowed');
          if(body.autoSync!==undefined&&typeof body.autoSync!=='boolean')throw failure(400,'Automatic Civitai sync must be a boolean.');
          send(request,response,200,await registerSourceBatch(body.paths,{register:folder=>library.addSource(folder,{autoSync:body.autoSync===true}),scan:library.scanSource}));return;
        }
        if(pathname==='/api/model-sources'){
          if(method==='GET'){send(request,response,200,{items:library.listSources({scope:url.searchParams.get('scope')||'all'}).map(civitai.decorateSource)});return;}
          if(method==='POST'){
            if(typeof body.path!=='string'||body.path.length>32768)throw failure(400,'Enter the full folder path.');
            if(body.autoSync!==undefined&&typeof body.autoSync!=='boolean')throw failure(400,'Automatic Civitai sync must be a boolean.');
            send(request,response,201,civitai.decorateSource(await library.addSource(body.path,{autoSync:body.autoSync===true})));return;
          }
          throw failure(405,'Method not allowed');
        }
        const source=pathname.match(/^\/api\/model-sources\/([^/]+)(\/scan|\/pause|\/resume)?$/);
        if(source){
          if(source[2]&&method==='POST'){const run=source[2]==='/pause'?library.pauseScan:source[2]==='/resume'?library.resumeScan:library.scanSource;send(request,response,202,await run(source[1]));return;}
          if(!source[2]&&method==='DELETE'){modelActions.assertSourceRemovable(source[1]);await library.removeSource(source[1]);modelActions.sourceRemoved(source[1]);send(request,response,200,{removed:true});return;}
          throw failure(405,'Method not allowed');
        }
        if(pathname==='/api/models/hash-enrichment'&&method==='GET'){
          send(request,response,200,hashEnrichment.getStatus());return;
        }
        if(pathname==='/api/models'&&method==='GET'){
          const query=Object.fromEntries(['q','group','sourceId','status','base','family','metadata','sort','scope','componentKind'].map(key=>[key,url.searchParams.get(key)||undefined]).filter(([,v])=>v!==undefined));
          for(const key of ['offset','limit']){
            if(url.searchParams.has(key)){const n=Number(url.searchParams.get(key));if(!Number.isInteger(n)||n<0||(key==='limit'&&n<1))throw failure(400,'The page range is invalid.');query[key]=n;}
          }
          query.limit=Math.min(query.limit||60,120);
          const result=await library.listModels(query);result.items=result.items.map(item=>assetProvenance.decorate(civitai.decorate(hashEnrichment.decorateModel(item))));
          send(request,response,200,result);return;
        }
        const relatedImages=pathname.match(/^\/api\/models\/([^/]+)\/related-images$/);
        if(relatedImages){
          if(method!=='GET')throw failure(405,'Method not allowed');
          const query=Object.fromEntries(['limit','offset'].filter(key=>url.searchParams.has(key)).map(key=>[key,url.searchParams.get(key)]));
          send(request,response,200,await gallery.relatedImages(relatedImages[1],query));return;
        }
        const modelRecord=pathname.match(/^\/api\/models\/([^/]+)\/record$/);
        if(modelRecord){
          if(method!=='DELETE')throw failure(405,'Method not allowed');
          const target=library.getModel(modelRecord[1]);const removed=await library.removeModelRecord(modelRecord[1],{assertRemovable:modelActions.assertModelRecordRemovable});activity.capture(describeActivityRequest({method,path:pathname,body:body||{},target},removed));send(request,response,200,removed);return;
        }
        const model=pathname.match(/^\/api\/models\/([^/]+)(\/hash|\/preview)?$/);
        if(model){
          if(!model[2]&&method==='GET'){
            const detail=await library.getModel(model[1]);if(!detail)throw failure(404,'The model could not be found.');
            send(request,response,200,assetProvenance.decorate(civitai.decorate(hashEnrichment.decorateModel(detail))));return;
          }
          if(model[2]==='/hash'&&method==='POST'){
            send(request,response,202,await library.hashModel(model[1]));return;
          }
          if(model[2]==='/preview'&&['GET','HEAD'].includes(method)){
            const preview=await library.previewFile(model[1],{openHandle:true,original:url.searchParams.get('original')==='1'});if(!preview)throw failure(404,'No local preview is available.');
            await serveHandle(request,response,preview);
            return;
          }
          throw failure(405,'Method not allowed');
        }
        throw failure(404,'API endpoint not found');
      }
      if(!['GET','HEAD'].includes(request.method)){send(request,response,405,'Method not allowed',{Allow:'GET, HEAD'});return;}
      const candidate=resolve(root,pathname==='/'?'index.html':'.'+pathname);
      if(!isPublicFile(candidate))throw failure(404,'Not found');
      const path=await realpath(candidate);
      if(!isPublicFile(path))throw failure(404,'Not found');
      const info=await stat(path);if(!info.isFile())throw failure(404,'Not found');
      serveFile(request,response,path,info,contentTypes[extname(path).toLowerCase()]||'application/octet-stream');
    }catch(error){
      if(request.aborted||response.destroyed||response.writableEnded)return;
      if(response.headersSent){response.destroy();return;}
      const code=error.statusCode||(['ENOENT','ENOTDIR','EACCES','EPERM'].includes(error.code)?404:500);
      if(code===500)console.error('AWIW request failed:',error.message);
      const detail={message:code===500?'The request failed. Check the local server.':error.message};
      if(code!==500&&typeof error.code==='string')detail.code=error.code;
      if(code!==500&&typeof error.sourceUrl==='string'&&/^https:\/\/huggingface\.co\//.test(error.sourceUrl))detail.sourceUrl=error.sourceUrl;
      send(request,response,code,{error:detail});
    }
  });
  server.requestTimeout=30000;
  server.headersTimeout=15000;
  library.reconcileSources?.();
  return {server,activity,library,civitai,gallery,comfy,modelHub,components,prompts,promptAi,promptReferences,musicAi,radioAi,studio,modelActions,assetDeletions,assetMoves,assetProvenance,updates,curate,hashEnrichment,async close(){
    const stopped=new Promise(resolveClose=>server.listening?server.close(resolveClose):resolveClose());
    server.closeIdleConnections();
    await folderPicker.close();
    await stopped;activity.stop();await hashEnrichment.close();for(const service of services)if(service!==activity)await service.close();await library.close();activity.close();
  }};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const port=Number(process.env.PORT||4173);
  if(!Number.isInteger(port)||port<0||port>65535)throw new Error('PORT must be an integer between 0 and 65535.');
  const app=await createApp();
  app.server.on('error',async(error)=>{console.error('AWIW WEB could not start: '+error.message);await app.close();process.exitCode=1;});
  app.server.listen(port,'127.0.0.1',()=>{console.log('AWIW WEB: http://127.0.0.1:'+app.server.address().port);console.log('Models: local SQLite library. Press Ctrl+C to stop.');});
  let closing=false;
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{if(closing)return;closing=true;await app.close();process.exit(0);});
}
