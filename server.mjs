import { createActivityService } from './backend/activity.mjs';
import { createTaskController } from './backend/task-control.mjs';
import { createSettingsService } from './backend/settings.mjs';
import { describeActivityRequest } from './backend/activity-requests.mjs';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLibrary } from './backend/library.mjs';
import { createModelQueries } from './backend/model-queries.mjs';
import { browseDirectories } from './backend/directories.mjs';
import { createNativeFolderPicker } from './backend/native-folder-picker.mjs';
import { registerSourceBatch } from './backend/source-registration.mjs';
import { createCivitaiService } from './backend/civitai.mjs';
import { createGalleryService } from './backend/gallery.mjs';
import { createComfyService } from './backend/comfy.mjs';
import { createComfyPreviewResponder } from './backend/comfy-preview-http.mjs';
import { createComfyVideoAssetResolver, createRegisteredGalleryMediaResolver } from './backend/comfy-video-asset-resolver.mjs';
import { AUDIO_MIME } from './backend/gallery-audio.mjs';
import { VIDEO_AUDIO_UPLOAD_JSON_LIMIT } from './backend/comfy-video-audio-sources.mjs';
import { createComfyModelHub } from './backend/comfy-model-hub.mjs';
import { createComponentsService } from './backend/components.mjs';
import { createPromptsService } from './backend/prompts.mjs';
import { createComposerWorksService } from './backend/composer-works.mjs';
import { createPromptAiService } from './backend/prompt-ai.mjs';
import { createImageEditPromptAssistService } from './backend/image-edit-prompt-assist.mjs';
import { createImageEditGuidanceService } from './backend/image-edit-guidance.mjs';
import { createMusicAiService } from './backend/music-ai.mjs';
import { createRadioAiService } from './backend/radio-ai.mjs';
import { createVideoIdeasService } from './backend/video-ideas.mjs';
import { createImageRemixService } from './backend/image-remix.mjs';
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
import { createServiceLifecycle } from './backend/service-lifecycle.mjs';
import { createHttpLifecycle } from './backend/http-lifecycle.mjs';
import { createAppRuntime } from './backend/app-runtime.mjs';
import { createExecutionEnvironmentManager } from './backend/execution-environments.mjs';
import { createComfyExecutionAdapter } from './backend/comfy-execution-adapter.mjs';
import { createComfyEnvironmentMigration } from './backend/comfy-environment-migration.mjs';
import { createLocalAiExecutionAdapter } from './backend/local-ai-execution-adapter.mjs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createAppRuntimeSources } from './backend/app-runtime-sources.mjs';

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
  if(response.destroyed||response.writableEnded)return;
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
// Close consumers before the services they use. Activity remains available
// while final job states are persisted; its polling stops before workers close.
const appCloseOrder = ['httpStop','folderPicker','requestProducersStop','httpDrain','activityObserver','settings',
  'environmentMigration','hashEnrichment','components','assetDeletions','assetMoves','assetProvenance',
  'modelHub','studio','updates','curate','modelActions','imageEditPromptAssist','imageEditGuidance','imageRemix','videoIdeas','comfy','executionEnvironments','gallery','civitai',
  'promptReferences','radioAi','musicAi','promptAi','prompts','composerWorks','library','activity'];

export async function createApp({dataDir=process.env.AWIW_DATA_DIR||resolve(root,'.awiw-data'),appRoot=root,civitaiOptions={},hashEnrichmentOptions={},promptAiOptions={},modelHubOptions={},provenanceOptions={},nativeFolderPicker,serviceFactories={},httpShutdownOptions={},appRuntime={}}={}) {
  const lifecycle=createServiceLifecycle({order:appCloseOrder});
  const servePreview=createComfyPreviewResponder();
  const start=(name,factory,options)=>lifecycle.start(name,()=> (serviceFactories[name]||factory)(options));
  try {
  const activity=await start('activity',createActivityService,{dataDir:resolve(dataDir)});
  lifecycle.register('activityObserver',async()=>{activity.stop();await activity.drainOperations();});
  let importingActivity=true;
  const onActivity=event=>activity.capture({...event,imported:importingActivity});
  const folderPicker=nativeFolderPicker||createNativeFolderPicker();
  lifecycle.register('folderPicker',()=>folderPicker.close());
  const library=await start('library',createLibrary,{dataDir:resolve(dataDir),onActivity});
  let gallery;
  const civitai=await start('civitai',createCivitaiService,{...civitaiOptions,dataDir:resolve(dataDir),library,galleryProvider:()=>gallery,onActivity});
  gallery=await start('gallery',createGalleryService,{dataDir:resolve(dataDir),appRoot:resolve(appRoot),library,resolveResources:civitai.resolveResources,getRelationCatalog:civitai.relationCatalog,createRelationResolver:civitai.createResourceResolver,subscribeRelations:civitai.subscribeRelations,getCachedVersion:civitai.getCachedVersion,requestFilenameLookup:civitai.requestFilenameLookup,onActivity});
  let modelHub,components,imageEditPromptAssist,imageEditGuidance,imageRemix,executionEnvironments,environmentMigration;
  const executionAdmissionContext=new AsyncLocalStorage();
  const videoAssets=createComfyVideoAssetResolver({gallery});
  const audioAssets=createRegisteredGalleryMediaResolver({gallery,mediaTypes:AUDIO_MIME,mediaLabel:'audio',maxBytes:128*1024*1024});
  const comfy=await start('comfy',createComfyService,{dataDir:resolve(dataDir),appRoot:resolve(appRoot),library,readGalleryImage:id=>gallery.readImageForEdit(id),resolveGalleryVideo:videoAssets.resolve,resolveGalleryAudio:audioAssets.resolve,radioAudioAssets:createRadioAudioAssets({gallery}),onActivity,onEnvironmentRegistered:async item=>{components?.activate();if(item.setup?.managed&&item.setup.origin==='awiw')await gallery.addManagedOutputSource?.(item);await executionEnvironments?.refresh();},externalEnvironmentBusy:id=>Boolean(modelHub?.busy(id)),promptAssist:()=>imageEditPromptAssist,imageEditGuidance:()=>imageEditGuidance,imageRemix:()=>imageRemix});
  executionEnvironments=await start('executionEnvironments',createExecutionEnvironmentManager,{dataDir:resolve(dataDir),adapters:{comfy:createComfyExecutionAdapter({comfy,migration:()=>environmentMigration})}});
  comfy.attachExecutionManager?.(executionEnvironments,{excludedOperations:()=>executionAdmissionContext.getStore()||[]});
  await executionEnvironments.refresh();
  for(const item of comfy.listEnvironments().filter(item=>item.setup?.managed&&item.setup.origin==='awiw'))await gallery.addManagedOutputSource?.(item);
  environmentMigration=await start('environmentMigration',createComfyEnvironmentMigration,{dataDir:resolve(dataDir),getEnvironment:id=>comfy.environments.get(id),library,
    readPresets:async id=>(await comfy.runtime.readLaunchOptions({environmentId:id})).presets,
    savePreset:async(id,body)=>comfy.runtime.updateLaunchPreset({environmentId:id,action:'save',...body}),
    configureModelPaths:({targetEnvironmentId,sources})=>comfy.runtime.configureImportedModelPaths({environmentId:targetEnvironmentId,sources}),
    saveWorkflow:body=>comfy.workflows.save(body),isBusy:id=>comfy.executionAdmissionBusy(id),
    acquireEnvironments:({sourceEnvironmentId,targetEnvironmentId})=>executionEnvironments.acquireMany({environments:[sourceEnvironmentId,targetEnvironmentId].map(environmentId=>({adapterId:'comfy',environmentId})),consumer:'comfy-migration',kind:'environment-mutation'}),
    withEnvironmentAdmission:(lease,operation)=>executionAdmissionContext.run(lease.leases.map(row=>row.id),operation)});
  modelHub=await start('modelHub',createComfyModelHub,{...modelHubOptions,getDownloadTransfer:modelHubOptions.getDownloadTransfer||(()=>civitai.settings().downloadTransfer),dataDir:resolve(dataDir),getEnvironment:id=>comfy.getModelHubEnvironment(id),getLocalModels:query=>library.findModelIdentityCandidates(query),onVerified:proof=>library.acceptVerifiedHash(proof),onActivity,onFilesPublished:async({files})=>{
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
    // Publication can create a previously absent declared component folder.
    // Keep this in the same owner as periodic Launcher path reconciliation.
    if(components)try{await components.refreshFolders();}catch(error){warnings.push(error.message);}
    return{warnings};
  }});
  components=await start('components',createComponentsService,{dataDir:resolve(dataDir),library,getEnvironment:id=>comfy.getModelHubEnvironment(id),listEnvironments:()=>comfy.listEnvironments(),getVerifiedHash:file=>modelHub.verifiedHash(file),onActivity});
  const prompts=await start('prompts',createPromptsService,{dataDir:resolve(dataDir),onSaved:data=>onActivity({kind:'prompt-saved',data})});
  const composerWorks=await start('composerWorks',createComposerWorksService,{dataDir:resolve(dataDir)});
  const promptAi=await start('promptAi',createPromptAiService,{...promptAiOptions,runtimeOptions:{...promptAiOptions.runtimeOptions,runtimeRoot:promptAiOptions.runtimeOptions?.runtimeRoot??resolve(appRoot,'runtimes','local-ai'),executionManager:executionEnvironments},dataDir:resolve(dataDir),onActivity});
  if(promptAi.runtime?.execution){executionEnvironments.registerAdapter('local-ai',createLocalAiExecutionAdapter({runtime:promptAi.runtime}));await executionEnvironments.refresh();}
  imageEditPromptAssist=await start('imageEditPromptAssist',createImageEditPromptAssistService,{runtime:promptAi.runtime,
    getEnvironment:id=>comfy.environments.get(id),isComfyBusy:id=>comfy.isImageEditPromptBusy(id)});
  imageEditGuidance=await start('imageEditGuidance',createImageEditGuidanceService,{runtime:promptAi.runtime,textEncoderRuntime:comfy.imageRemixRuntime,
    getEnvironment:id=>comfy.environments.get(id),readSourceImage:(id,sourceId)=>comfy.imageEdits.readSourceImage(id,sourceId),isComfyBusy:id=>comfy.isImageEditGuidanceBusy(id)});
  const musicAi=await start('musicAi',createMusicAiService,{dataDir:resolve(dataDir),runtime:promptAi.runtime,onActivity});
  const radioAi=await start('radioAi',createRadioAiService,{dataDir:resolve(dataDir),runtime:promptAi.runtime,onActivity});
  const videoIdeas=await start('videoIdeas',createVideoIdeasService,{dataDir:resolve(dataDir),runtime:promptAi.runtime,textEncoderRuntime:comfy.videoIdeasRuntime,readSourceImage:(id,sourceId)=>comfy.videos.readSourceImage(id,sourceId),onActivity});
  imageRemix=await start('imageRemix',createImageRemixService,{dataDir:resolve(dataDir),runtime:promptAi.runtime,textEncoderRuntime:comfy.imageRemixRuntime,readSourceImage:(id,sourceId)=>comfy.videos.readSourceImage(id,sourceId),onActivity});
  const promptReferences=await start('promptReferences',createPromptReferencesService,{dataDir:resolve(dataDir),runtime:promptAi.runtime,onActivity});
  const studio=await start('studio',createCivitaiStudioService,{dataDir:resolve(dataDir),client:civitai.client,civitai,tokenProvider:civitai.tokenProvider,galleryProvider:()=>gallery,onActivity});
  const modelActions=await start('modelActions',createModelActionsService,{dataDir:resolve(dataDir),library,onActivity});
  const assetDeletions=await start('assetDeletions',createAssetDeletionsService,{dataDir:resolve(dataDir),library,gallery,assertModelRemovable:modelActions.assertModelRecordRemovable,onActivity});
  const assetMoves=await start('assetMoves',createAssetMovesService,{dataDir:resolve(dataDir),library,gallery,assertModelRemovable:modelActions.assertModelRecordRemovable,onActivity});
  const assetProvenance=await start('assetProvenance',createAssetProvenanceService,{...provenanceOptions,dataDir:resolve(dataDir),library,civitai,onActivity});
  library.attachProvenanceMetadata();
  const updates=await start('updates',createCivitaiUpdatesService,{dataDir:resolve(dataDir),getContentRatings:()=>civitai.contentRatings()});
  const curate=await start('curate',createCivitaiCurate,{dataDir:resolve(dataDir),client:civitai.client,mediaURL:civitai.mediaURL,resolveResources:civitai.resolveResources,getContentRatings:()=>civitai.contentRatings(),legacyFeeds:async()=>(await civitai.handle({method:'GET',path:'/api/civitai/curates'})).data.items});
  civitai.setSettingsEffects({onCredentialsChanged:()=>curate.resetProviderCache(),onContentRatingsChanged:()=>curate.invalidateContentRatings()});
  const settings=await start('settings',createSettingsService,{civitai,components});
  activity.setTaskController(createTaskController({library,gallery,civitai,components,modelHub,comfy,promptReferences,radioAi,musicAi,promptAi,videoIdeas,imageRemix}));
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
  for(const data of videoIdeas.activityJobs())activity.capture({kind:'video-ai',data,imported:true});
  for(const data of imageRemix.activityJobs())activity.capture({kind:'image-remix',data,imported:true});
  for(const data of modelHub.activityJobs())activity.capture({kind:'comfy-model-download',data,imported:true});
  for(const data of components.activityJobs())activity.capture({kind:'component-hash',data,imported:true});
  let activeMutations=0;
  const runtimeOptions={...createAppRuntimeSources({civitai,comfy,modelHub,modelActions,assetMoves,assetDeletions,promptReferences,promptAi,radioAi,musicAi,videoIdeas,imageRemix,imageEditPromptAssist,imageEditGuidance,studio}),...appRuntime};
  const runtimeControl=createAppRuntime({...runtimeOptions,getActiveTasks:async()=>{
    const tasks=await runtimeOptions.getActiveTasks();
    return activeMutations?[...tasks,{id:'http-mutations',action:'request',status:'running',titleEn:'Saving or preparing a request',titleKo:'저장 또는 요청 준비 중'}]:tasks;
  }});
  const services=[runtimeControl,executionEnvironments,environmentMigration,activity,settings,components,assetDeletions,assetMoves,assetProvenance,modelHub,studio,updates,curate,modelActions,gallery,civitai,imageEditPromptAssist,imageEditGuidance,comfy,promptReferences,radioAi,musicAi,videoIdeas,imageRemix,promptAi,prompts,composerWorks];
  const hashEnrichment=await start('hashEnrichment',createHashEnrichment,{
    ...hashEnrichmentOptions,dataDir:resolve(dataDir),library,
    isForegroundBusy:()=>library.isForegroundBusy()||
      library.listSources().some(source=>source.status==='scanning'||source.progress?.status==='running')||
      gallery.listSources().some(source=>source.status==='scanning'||source.progress?.status==='running')||
      civitai.jobs().some(job=>['queued','running'].includes(job.status))||
      civitai.sourceSync.list().some(source=>source.civitaiSync.enabled&&source.civitaiSync.status!=='paused'&&
        (source.civitaiSync.pending>0||['waiting','queued','running'].includes(source.civitaiSync.status))),
    isSourcePaused:id=>civitai.sourceSync.list().some(source=>source.id===id&&source.civitaiSync.status==='paused'),
  });
  const modelQueries=createModelQueries({library,civitai,hashEnrichment,assetProvenance});
  const server=createServer((request,response)=>httpLifecycle.track(request,response,async signal=>{
    let activeMutation=false;
    try{
      if(lifecycle.closing)throw failure(503,'The local server is shutting down.');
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
        if(mutation&&runtimeControl.state!=='running'&&!pathname.startsWith('/api/app/runtime'))throw failure(503,'The local server is preparing to stop or restart.');
        // Cover uploads and generation preparation before their owner has a job.
        if(mutation&&!pathname.startsWith('/api/app/runtime')){activeMutations++;activeMutation=true;}
        // Music writing accepts up to 16,000 lyric characters plus style and
        // materials. Allow their UTF-8/JSON representation without enlarging
        // unrelated API requests; field limits still apply in the service.
        // Settings owners bound characters; routing and escaped credentials
        // need separate byte caps for their full Unicode/JSON representation.
        const maxBytes=/^\/api\/composer\/works\/(image|music|radio)$/.test(pathname)?32*1024*1024+4096:pathname==='/api/settings/downloads'?256*1024:pathname==='/api/settings/civitai'?32*1024:['/api/music/ai/runs','/api/radio/ai/runs'].includes(pathname)?256*1024:/^\/api\/comfy\/environments\/[^/]+\/video\/audio\/sources$/.test(pathname)?VIDEO_AUDIO_UPLOAD_JSON_LIMIT:/^\/api\/comfy\/environments\/[^/]+\/video\/sources$/.test(pathname)?24*1024*1024:/^\/api\/asset-(?:moves|deletions)\//.test(pathname)?256*1024:pathname==='/api/directories/pick'?64*1024:/^\/api\/(model-sources|gallery\/sources)\/batch$/.test(pathname)?4*1024*1024:/^\/api\/civitai\/studio\/drafts\/[^/]+\/attachments$/.test(pathname)?42*1024*1024:/^\/api\/(comfy|prompts|gallery|civitai)(\/|$)/.test(pathname)?16*1024*1024:8192;
        const body=mutation?await readJson(request,['/api/video/ideas/runs','/api/video/ideas/revisions'].includes(pathname)?128*1024:maxBytes):null;
        signal.throwIfAborted();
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
          signal.throwIfAborted();
          const result=await service.handle({method,path:pathname,query:url.searchParams,body:body||{},signal});
          if(!result)continue;
          activity.capture(describeActivityRequest(activityContext,result));
          if(result.afterResponse){
            response.once('finish',()=>setImmediate(()=>Promise.resolve().then(()=>result.afterResponse()).catch(()=>console.error('AWIW server action could not be completed.'))));
            response.once('close',()=>{if(!response.writableFinished)result.abandonResponse?.();});
          }
          if(result.file)await serveHandle(request,response,result.file);
          else if(Buffer.isBuffer(result.buffer))servePreview(request,response,result,securityHeaders);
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
          const query=Object.fromEntries(['q','group','sourceId','folder','status','base','family','metadata','sort','scope','componentKind','view','offset','limit'].map(key=>[key,url.searchParams.get(key)??undefined]).filter(([,v])=>v!==undefined));
          send(request,response,200,modelQueries.list(query));return;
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
            send(request,response,200,modelQueries.read(model[1]));return;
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
      if(signal.aborted||request.aborted||response.destroyed||response.writableEnded)return;
      if(response.headersSent){response.destroy();return;}
      const shutdownAbort=lifecycle.closing&&(error.name==='AbortError'||error.code==='ABORT_ERR');
      const code=error.statusCode||(shutdownAbort?503:['ENOENT','ENOTDIR','EACCES','EPERM'].includes(error.code)?404:500);
      if(code===500)console.error('AWIW request failed:',error.message);
      const detail={message:shutdownAbort?'The local server is shutting down.':code===500?'The request failed. Check the local server.':error.message};
      if(code!==500&&typeof error.code==='string')detail.code=error.code;
      if(error.committed===true)detail.committed=true;
      if(code!==500&&typeof error.sourceUrl==='string'&&/^https:\/\/huggingface\.co\//.test(error.sourceUrl))detail.sourceUrl=error.sourceUrl;
      send(request,response,code,{error:detail});
    }finally{if(activeMutation)activeMutations--;}
  }));
  const httpLifecycle=createHttpLifecycle(server,httpShutdownOptions);
  lifecycle.register('httpStop',()=>httpLifecycle.stop());
  lifecycle.register('requestProducersStop',async()=>{
    // Signal request-producing workers without disposing their stores. An
    // accepted mutation still retains all dependencies until httpDrain settles.
    activity.stopObserving();
    const results=await Promise.allSettled([modelHub,gallery,imageEditPromptAssist,imageEditGuidance,comfy,studio,updates,civitai.sourceSync].map(service=>Promise.resolve().then(()=>service.stop?.())));
    const errors=results.filter(result=>result.status==='rejected').map(result=>result.reason);
    if(errors.length)throw new AggregateError(errors,'Request producers could not all be stopped.');
  });
  lifecycle.register('httpDrain',()=>httpLifecycle.drain());
  server.requestTimeout=30000;
  server.headersTimeout=15000;
  library.reconcileSources?.();
  return {server,activity,settings,executionEnvironments,environmentMigration,operations:Object.freeze({activity:activity.operations,settings:settings.operations}),library,modelQueries,civitai,gallery,comfy,modelHub,components,prompts,promptAi,imageEditPromptAssist,imageEditGuidance,promptReferences,musicAi,radioAi,videoIdeas,imageRemix,studio,modelActions,assetDeletions,assetMoves,assetProvenance,updates,curate,hashEnrichment,close:()=>lifecycle.close()};
  } catch(error) { return lifecycle.rollback(error); }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const port=Number(process.env.PORT||4173);
  if(!Number.isInteger(port)||port<0||port>65535)throw new Error('PORT must be an integer between 0 and 65535.');
  const app=await createApp({appRuntime:{requestAction:async()=>{await app.close();process.exit(0);}}});
  app.server.on('error',async(error)=>{
    console.error('AWIW WEB could not start: '+error.message);
    try{await app.close();}catch(closeError){console.error('AWIW WEB cleanup failed:',closeError);}
    process.exitCode=1;
  });
  app.server.listen(port,'127.0.0.1',()=>{console.log('AWIW WEB: http://127.0.0.1:'+app.server.address().port);console.log('Models: local SQLite library. Press Ctrl+C to stop.');
    if(process.env.AWIW_PREPARE_BUILTIN!=='0')void app.comfy.prepareDefault().then(async()=>{await app.executionEnvironments.refresh();}).catch(error=>console.error('Built-in runtime preparation: '+error.message));
  });
  let closing=false;
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{
    if(closing)return;closing=true;
    let exitCode=0;
    try{await app.close();}catch(error){console.error('AWIW WEB cleanup failed:',error);exitCode=1;}
    process.exit(exitCode);
  });
}
