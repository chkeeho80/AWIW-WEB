import { createSynaviqueService } from './backend/synavique.mjs';
import { createActivityService } from './backend/activity.mjs';
import { createTaskController } from './backend/task-control.mjs';
import { createSettingsService } from './backend/settings.mjs';
import { createAiConnections } from './backend/ai-connections.mjs';
import { createMcpOperations } from './backend/mcp-operations.mjs';
import { createMcpAuditService } from './backend/mcp-audit.mjs';
import { attachOperationReviews } from './backend/mcp-operation-reviews.mjs';
import { createAwiwTools } from './mcp/tools.mjs';
import { createAwiwHttpClient } from './mcp/awiw-http-client.mjs';
import { createRemoteAiConnections } from './backend/remote-ai-connections.mjs';
import { describeActivityRequest } from './backend/activity-requests.mjs';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLibrary } from './backend/library.mjs';
import { createModelQueries } from './backend/model-queries.mjs';
import { createModelAssetCatalog } from './backend/model-asset-catalog.mjs';
import { browseDirectories } from './backend/directories.mjs';
import { createNativeFolderPicker } from './backend/native-folder-picker.mjs';
import { registerSourceBatch } from './backend/source-registration.mjs';
import { createCivitaiService } from './backend/civitai.mjs';
import { createGalleryService } from './backend/gallery.mjs';
import { createImagePostprocessingService, POSTPROCESS_JSON_LIMIT } from './backend/image-postprocessing.mjs';
import { createImagePostprocessingHdr } from './backend/image-postprocessing-hdr.mjs';
import { managedComfyPaths } from './backend/comfy-managed-paths.mjs';
import { createComfyService } from './backend/comfy.mjs';
import { createComfyPreviewResponder } from './backend/comfy-preview-http.mjs';
import { createComfyVideoAssetResolver, createRegisteredGalleryMediaResolver } from './backend/comfy-video-asset-resolver.mjs';
import { AUDIO_MIME } from './backend/gallery-audio.mjs';
import { VIDEO_AUDIO_UPLOAD_JSON_LIMIT } from './backend/comfy-video-audio-sources.mjs';
import { createComfyModelHub } from './backend/comfy-model-hub.mjs';
import { resolveHubModelPaths } from './backend/comfy-model-hub-paths.mjs';
import { createComponentsService } from './backend/components.mjs';
import { createPromptsService } from './backend/prompts.mjs';
import { createComposerWorksService } from './backend/composer-works.mjs';
import { createPromptAiService } from './backend/prompt-ai.mjs';
import { createImageEditPromptAssistService } from './backend/image-edit-prompt-assist.mjs';
import { createImageEditGuidanceService } from './backend/image-edit-guidance.mjs';
import { createMusicAiService } from './backend/music-ai.mjs';
import { createRadioAiService } from './backend/radio-ai.mjs';
import { createVoiceRuntime } from './backend/voice-runtime.mjs';
import { classifyVoiceModelFile } from './backend/voice-model-catalog.mjs';
import { createVoiceModelAssets } from './backend/voice-model-assets.mjs';
import { attachVoiceModelContexts } from './backend/voice-model-context.mjs';
import { createVoiceService } from './backend/voice-service.mjs';
import { createMcpAssets } from './backend/mcp-assets.mjs';
import { createMcpComposers } from './backend/mcp-composers.mjs';
import { createMcpImageEditSave } from './backend/mcp-image-edit-save.mjs';
import { createVoiceTranscriptSaver } from './backend/voice-assets.mjs';
import { createVideoIdeasService } from './backend/video-ideas.mjs';
import { createMusicVideo } from './backend/music-video.mjs';
import { createMusicVideoPlanner } from './backend/music-video-plan.mjs';
import { createMusicVideoSource } from './backend/music-video-source.mjs';
import { createDirectorService } from './backend/director.mjs';
import { createDirectorMcpEvidence } from './backend/director-mcp-evidence.mjs';
import { createDirectorExecution } from './backend/director-execution.mjs';
import { createDirectorExternalVideoDriver } from './backend/director-mcp-video-driver.mjs';
import { createDirectorSimpleExecution } from './backend/director-simple-execution.mjs';
import { createDirectorProduction } from './backend/director-production.mjs';
import { createDirectorMaterialReferenceAdapter } from './backend/director-materials-reference.mjs';
import { createDirectorMaterialInspector } from './backend/director-materials-inspector.mjs';
import { createDirectorOpeningDepictionRevision } from './backend/director-opening-depiction-revision.mjs';
import { createDirectorTakeDirectionRevision } from './backend/director-take-direction-revision.mjs';
import { createDirectorShotExecutionProjection } from './backend/director-shot-execution-projection.mjs';
import { createDirectorTakeInspector } from './backend/director-take-inspector.mjs';
import { createDirectorFilmSave } from './backend/director-film-save.mjs';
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
import { createCurateImagePreview } from './backend/civitai-curate-image-preview.mjs';
import { createHashEnrichment } from './backend/hash-enrichment.mjs';
import { singleByteRange } from './backend/http-range.mjs';
import { createServiceLifecycle } from './backend/service-lifecycle.mjs';
import { createHttpLifecycle } from './backend/http-lifecycle.mjs';
import { directorTimingHttpObserver, directorTimingSnapshot } from './backend/director-timing.mjs';
import { createAppRuntime } from './backend/app-runtime.mjs';
import { createAppUpdates } from './backend/app-updates.mjs';
import { createExecutionEnvironmentManager } from './backend/execution-environments.mjs';
import { createComfyExecutionAdapter } from './backend/comfy-execution-adapter.mjs';
import { createComfyEnvironmentMigration } from './backend/comfy-environment-migration.mjs';
import { createLocalAiExecutionAdapter } from './backend/local-ai-execution-adapter.mjs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readMcpRequestActor, readMcpOperationLocator } from './backend/mcp-request-actor.mjs';
import { directorMcpPublicError } from './backend/director-mcp-errors.mjs';
import { createAppRuntimeSources } from './backend/app-runtime-sources.mjs';
import { normalizeCivitaiVisitDomain } from './src/civitai-visit-links.js';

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
  response.writeHead(status,{...securityHeaders,'Content-Type':json?'application/json; charset=utf-8':'text/plain; charset=utf-8','Content-Length':Buffer.byteLength(body),
    ...(json?{'X-AWIW-Civitai-Visit-Domain':normalizeCivitaiVisitDomain(request.civitaiVisitDomain?.())}:{}),...headers});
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
const appCloseOrder = ['httpStop','folderPicker','requestProducersStop','appUpdates','remoteAiConnections','aiConnections','mcpOperations','httpDrain','synavique','mcpAudit','activityObserver','settings',
  'environmentMigration','modelAssetCatalog','hashEnrichment','components','assetDeletions','assetMoves','assetProvenance','mcpComposers','mcpImageEditSave','mcpAssets',
  'modelHub','studio','updates','curateImagePreview','curate','modelActions','imagePostprocessingHdr','imagePostprocessing','imageEditPromptAssist','imageEditGuidance','imageRemix','musicVideo','director','videoIdeas','voice','comfy','executionEnvironments','gallery','civitai',
  'promptReferences','radioAi','musicAi','promptAi','prompts','composerWorks','library','activity'];

export async function createApp({dataDir=process.env.AWIW_DATA_DIR||resolve(root,'.awiw-data'),appRoot=root,civitaiOptions={},hashEnrichmentOptions={},promptAiOptions={},modelHubOptions={},provenanceOptions={},synaviqueOptions={},nativeFolderPicker,serviceFactories={},httpShutdownOptions={},appRuntime={}}={}) {
  const lifecycle=createServiceLifecycle({order:appCloseOrder});
  const servePreview=createComfyPreviewResponder();
  const start=(name,factory,options)=>lifecycle.start(name,()=> (serviceFactories[name]||factory)(options));
  try {
  const activity=await start('activity',createActivityService,{dataDir:resolve(dataDir)});
  const synavique=await start('synavique',createSynaviqueService,{dataDir:resolve(dataDir),appRoot:resolve(appRoot),...synaviqueOptions});
  lifecycle.register('activityObserver',async()=>{activity.stop();await activity.drainOperations();});
  let importingActivity=true;
  const onActivity=event=>activity.capture({...event,imported:importingActivity});
  const folderPicker=nativeFolderPicker||createNativeFolderPicker();
  lifecycle.register('folderPicker',()=>folderPicker.close());
  const library=await start('library',createLibrary,{dataDir:resolve(dataDir),onActivity});
  let gallery;
  const civitai=await start('civitai',createCivitaiService,{...civitaiOptions,dataDir:resolve(dataDir),library,galleryProvider:()=>gallery,onActivity});
  gallery=await start('gallery',createGalleryService,{dataDir:resolve(dataDir),appRoot:resolve(appRoot),library,resolveResources:civitai.resolveResources,getRelationCatalog:civitai.relationCatalog,createRelationResolver:civitai.createResourceResolver,subscribeRelations:civitai.subscribeRelations,getCachedVersion:civitai.getCachedVersion,requestFilenameLookup:civitai.requestFilenameLookup,onActivity});
  const imagePostprocessing=await start('imagePostprocessing',createImagePostprocessingService,{directory:resolve(dataDir,'image-postprocessing'),outputDirectory:resolve(managedComfyPaths(resolve(appRoot)).outputDirectory,'Image edits'),readGalleryImage:async id=>{
    const [image,detail]=await Promise.all([gallery.readImageForEdit(id),gallery.detail(id)]);
    return {...image,postprocessing:detail.postprocessing};
  },indexImageAsset:(filename,options)=>gallery.indexImageAsset(filename,options)});
  let modelHub,components,imageEditPromptAssist,imageEditGuidance,imageRemix,executionEnvironments,environmentMigration;
  const executionAdmissionContext=new AsyncLocalStorage();
  const videoAssets=createComfyVideoAssetResolver({gallery});
  const audioAssets=createRegisteredGalleryMediaResolver({gallery,mediaTypes:AUDIO_MIME,mediaLabel:'audio',maxBytes:128*1024*1024});
  const directorFilmSave=await createDirectorFilmSave({directory:resolve(dataDir,'director-film-save'),appRoot:resolve(appRoot),gallery});
  const musicVideoSave=await createDirectorFilmSave({directory:resolve(dataDir,'music-video-save'),appRoot:resolve(appRoot),gallery,kind:'music-video'});
  const filmSave={validateFolder:(folder,context)=>(context?.musicVideo?musicVideoSave:directorFilmSave).validateFolder(folder),...Object.fromEntries(['save','view','trash','restore'].map(method=>[method,(record,...args)=>(record.musicVideo?musicVideoSave:directorFilmSave)[method](record,...args)]))};
  const comfy=await start('comfy',createComfyService,{dataDir:resolve(dataDir),appRoot:resolve(appRoot),library,readGalleryImage:id=>gallery.readImageForEdit(id),resolveGalleryVideo:videoAssets.resolve,resolveGalleryAudio:audioAssets.resolve,indexImageAsset:(filename,options)=>gallery.indexImageAsset(filename,options),indexVideoAsset:(filename,options)=>gallery.indexSavedFilm(filename,options),indexMusicAsset:(filename,options)=>gallery.indexGeneratedMusic(filename,options),radioAudioAssets:createRadioAudioAssets({gallery}),filmSave,onActivity,onEnvironmentRegistered:async item=>{components?.activate();if(item.setup?.managed&&item.setup.origin==='awiw')await gallery.addManagedOutputSource?.(item);await executionEnvironments?.refresh();},externalEnvironmentBusy:id=>Boolean(modelHub?.busy(id)),promptAssist:()=>imageEditPromptAssist,imageEditGuidance:()=>imageEditGuidance,imageRemix:()=>imageRemix});
  const imagePostprocessingHdr=await start('imagePostprocessingHdr',createImagePostprocessingHdr,{postprocessing:imagePostprocessing,hdr:comfy.imageHdr,outputDirectory:resolve(managedComfyPaths(resolve(appRoot)).outputDirectory,'Image edits'),indexImageAsset:(filename,options)=>gallery.indexImageAsset(filename,options)});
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
  modelHub=await start('modelHub',createComfyModelHub,{...modelHubOptions,getVoiceInventory:()=>voiceRuntime.inspect(),getDownloadTransfer:modelHubOptions.getDownloadTransfer||(()=>civitai.settings().downloadTransfer),dataDir:resolve(dataDir),getEnvironment:id=>comfy.getModelHubEnvironment(id),getLocalModels:query=>library.findModelIdentityCandidates(query),onVerified:proof=>library.acceptVerifiedHash(proof),onActivity,onFilesPublished:async({files})=>{
    const containing=(folder,file)=>{const rel=relative(resolve(folder),resolve(file));return rel!==''&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep);};
    const scans=new Map(),warnings=[];
    for(const file of files||[]){
      try{
        const matching=library.listSources().filter(source=>containing(source.path,file.path));
        // A Voice download is one model package. Register its root once,
        // rather than registering tokenizer/encoder subfolders as new models.
        const voiceFile=classifyVoiceModelFile(file.path);
        if(!matching.length)matching.push(await library.addSource(voiceFile?.packagePath||dirname(file.path),{autoSync:false}));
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
  const voiceModelContexts=async()=>{
    const environments=comfy.listEnvironments().filter(item=>item.root);
    const results=await Promise.allSettled(environments.map(async item=>resolveHubModelPaths(await comfy.getModelHubEnvironment(item.id))));
    return results.flatMap((result,index)=>result.status==='fulfilled'?[{...result.value,environment:environments[index]}]:[{environment:environments[index],folders:{}}]);
  };
  const voiceRuntime=createVoiceRuntime({appRoot:resolve(appRoot),dataDir:resolve(dataDir),getComfySetupStatus:()=>comfy.managedSetupStatus?.() || null,getModelRoots:async()=>{
    const contexts=await voiceModelContexts(),roots=contexts.map(item=>resolve(item.environment.root,'models'));
    for(const context of contexts)for(const role of ['tts','asr'])for(const folder of context.folders[role]||[])roots.push(folder.path);
    return [...new Set(roots)];
  }});
  const inspectVoiceRuntime=voiceRuntime.inspect;
  voiceRuntime.inspect=async()=>{
    return attachVoiceModelContexts(await inspectVoiceRuntime(),await voiceModelContexts());
  };
  const voiceModelAssets=createVoiceModelAssets({library,getInventory:()=>voiceRuntime.inspect()});
  // Reconcile runtime-verified package locations before the first visual
  // browse, including compatible snapshots whose folder was renamed.
  await voiceModelAssets.list();
  const voice=await start('voice',createVoiceService,{directory:resolve(dataDir,'voice'),outputDirectory:resolve(managedComfyPaths(resolve(appRoot)).outputDirectory,'Voice'),runtime:voiceRuntime,resolveAudioAsset:audioAssets.resolve,indexMusicAsset:(filename,options)=>gallery.indexGeneratedMusic(filename,options),saveTranscript:createVoiceTranscriptSaver({composerWorks}),onActivity});
  let mcpComposers;
  const mcpAssets=await start('mcpAssets',createMcpAssets,{gallery,readRecordedComposerAsset:assetId=>mcpComposers?.recordedAssetSettings(assetId)});
  const mcpImageEditSave=await start('mcpImageEditSave',createMcpImageEditSave,{outputDirectory:resolve(managedComfyPaths(resolve(appRoot)).outputDirectory,'Image edits','MCP'),imageEdits:comfy.imageEdits,indexImageAsset:(filename,options)=>gallery.indexImageAsset(filename,options)});
  const saveComposerAsset=kind=>async(environmentId,promptId,body)=>{
    const result=await comfy.handle({method:'POST',path:`/api/comfy/environments/${encodeURIComponent(environmentId)}/${kind}/jobs/${encodeURIComponent(promptId)}/asset`,body});
    if(!result)throw failure(503,'The Composer asset owner is unavailable.');return result.data;
  };
  mcpComposers=await start('mcpComposers',createMcpComposers,{directory:resolve(dataDir,'mcp-composers'),nativeAdmission:comfy.mcpComposerAdmission,isClosing:()=>lifecycle.closing,
    video:{catalog:comfy.videos.catalog,generate:comfy.videos.generate,getJob:comfy.videos.getJob,source:comfy.videoSources.source,save:saveComposerAsset('video')},
    music:{catalog:comfy.music.catalog,generate:comfy.music.generate,getJob:comfy.music.getJob,source:comfy.music.source,save:saveComposerAsset('music')},
    imageEdit:{catalog:comfy.imageEdits.catalog,source:comfy.imageEdits.source,readSourceImage:comfy.imageEdits.readSourceImage,generate:comfy.imageEdits.generate,getJob:comfy.imageEdits.getJob,save:mcpImageEditSave.save},
    voice:{catalog:voice.catalog,submit:voice.submit,get:voice.get,save:voice.save,putSource:voice.putSource}});
  const promptAi=await start('promptAi',createPromptAiService,{...promptAiOptions,runtimeOptions:{...promptAiOptions.runtimeOptions,runtimeRoot:promptAiOptions.runtimeOptions?.runtimeRoot??resolve(appRoot,'runtimes','local-ai'),executionManager:executionEnvironments},dataDir:resolve(dataDir),onActivity});
  if(promptAi.runtime?.execution){executionEnvironments.registerAdapter('local-ai',createLocalAiExecutionAdapter({runtime:promptAi.runtime}));await executionEnvironments.refresh();}
  imageEditPromptAssist=await start('imageEditPromptAssist',createImageEditPromptAssistService,{runtime:promptAi.runtime,
    getEnvironment:id=>comfy.environments.get(id),readPromptContext:(id,body)=>comfy.imageEdits.readPromptContext(id,body),isComfyBusy:id=>comfy.isImageEditPromptBusy(id)});
  imageEditGuidance=await start('imageEditGuidance',createImageEditGuidanceService,{runtime:promptAi.runtime,textEncoderRuntime:comfy.imageRemixRuntime,
    getEnvironment:id=>comfy.environments.get(id),readSourceImage:(id,sourceId)=>comfy.imageEdits.readSourceImage(id,sourceId),isComfyBusy:id=>comfy.isImageEditGuidanceBusy(id)});
  const musicAi=await start('musicAi',createMusicAiService,{dataDir:resolve(dataDir),runtime:promptAi.runtime,onActivity});
  const radioAi=await start('radioAi',createRadioAiService,{dataDir:resolve(dataDir),runtime:promptAi.runtime,onActivity});
  const videoIdeas=await start('videoIdeas',createVideoIdeasService,{dataDir:resolve(dataDir),runtime:promptAi.runtime,textEncoderRuntime:comfy.videoIdeasRuntime,sources:comfy.videoSources,validateExecutionBinding:comfy.validateExecutionBinding,readSourceImage:(id,sourceId)=>comfy.videos.readSourceImage(id,sourceId),onActivity});
  const musicVideo=await start('musicVideo',createMusicVideo,{directory:resolve(dataDir,'music-video'),videoProjects:comfy.videos.projects,videoCatalog:id=>comfy.videos.catalog(id),videoPreflight:(id,body)=>comfy.videos.preflight(id,body),
    inspectMusicAsset:createMusicVideoSource({gallery,probeAudio:(id,body)=>comfy.videos.probeAudio(id,body),getEnvironmentId:()=>{const items=comfy.listEnvironments();return(items.find(item=>item.defaultForNewWork)||items.find(item=>item.connection==='connected')||items[0])?.id;}}),planner:createMusicVideoPlanner({runtime:promptAi.runtime}),onActivity});
  const managedDirectorModelState=()=>promptAi.runtime.status();
  const directorTakeDirectionRevision=createDirectorTakeDirectionRevision({runtime:promptAi.runtime,modelState:managedDirectorModelState});
  const directorShotExecutionProjection=createDirectorShotExecutionProjection({runtime:promptAi.runtime,modelState:managedDirectorModelState});
  const directorTakeInspector={...createDirectorTakeInspector({runtime:promptAi.runtime,modelState:managedDirectorModelState,probeTake:comfy.videos.probeTake,extractFrame:comfy.videos.extractFrame,readSourceImage:(id,sourceId)=>comfy.videos.readSourceImage(id,sourceId)}),reviseTakeDirection:input=>directorTakeDirectionRevision.revise(input)};
  const directorExecution=createDirectorExecution({videoProjects:comfy.videos.projects,sources:comfy.videoSources,videoCatalog:id=>comfy.videos.catalog(id),prepare:(id,body)=>comfy.videos.prepare(id,body),videoPreflight:(id,body)=>comfy.videos.preflight(id,body),getEnvironment:id=>comfy.environments.get(id),probeTake:comfy.videos.probeTake,extractFrame:comfy.videos.extractFrame,takeInspector:directorTakeInspector,executionProjection:directorShotExecutionProjection});
  const directorExternalExecution=createDirectorExternalVideoDriver({videoProjects:comfy.videos.projects,nativeAdmission:comfy.mcpComposerAdmission,
    videoCatalog:id=>comfy.videos.catalog(id),videoPreflight:(id,body)=>comfy.videos.preflight(id,body),getEnvironment:id=>comfy.environments.get(id),
    readSourceImage:(id,sourceId)=>comfy.videos.readSourceImage(id,sourceId),validateExecutionBinding:comfy.validateExecutionBinding,probeTake:comfy.videos.probeTake});
  const directorMaterialReferences=createDirectorMaterialReferenceAdapter({imageEdits:comfy.imageEdits,readSourceImage:(id,sourceId)=>comfy.videos.readSourceImage(id,sourceId),preparePrompt:(id,body)=>imageEditPromptAssist.prepare(id,body)});
  const directorSimpleExecution=createDirectorSimpleExecution({videoProjects:comfy.videos.projects,sources:comfy.videoSources,images:comfy.images,conditionedImages:directorMaterialReferences,
    videoCatalog:id=>comfy.videos.catalog(id),videoPreflight:(id,body,options)=>comfy.videos.preflight(id,body,options),getEnvironment:id=>comfy.environments.get(id),
    probeTake:comfy.videos.probeTake,extractFrame:comfy.videos.extractFrame,
    cancelJob:(id,promptId)=>comfy.execution.cancel(id,{promptId})});
  const directorMaterialInspector=createDirectorMaterialInspector({runtime:promptAi.runtime,modelState:managedDirectorModelState,readSourceImage:(id,sourceId)=>comfy.videos.readSourceImage(id,sourceId)});
  const directorOpeningDepictionRevision=createDirectorOpeningDepictionRevision({runtime:promptAi.runtime,modelState:managedDirectorModelState});
  const directorProduction=createDirectorProduction({images:comfy.images,conditionedImages:directorMaterialReferences,materialInspector:directorMaterialInspector,openingDepictionRevision:directorOpeningDepictionRevision,prepareMaterialInspection:comfy.prepareDirectorInspection,music:comfy.music,sources:comfy.videoSources,importSoundtrack:comfy.videos.importSoundtrack,cancelJob:(id,promptId)=>comfy.execution.cancel(id,{promptId})});
  const director=await start('director',createDirectorService,{dataDir:resolve(dataDir),runtime:promptAi.runtime,textEncoderRuntime:comfy.videoIdeasRuntime,modelState:id=>videoIdeas.status(id),getEnvironment:id=>comfy.environments.get(id),readSourceImage:(id,sourceId)=>comfy.videos.readSourceImage(id,sourceId),cloneSourceImage:(from,sourceId,to)=>comfy.videoSources.clone(from,sourceId,to),production:directorProduction,validateExecutionBinding:comfy.validateExecutionBinding,execution:directorExecution,simpleExecution:directorSimpleExecution,externalExecution:directorExternalExecution,
    externalFilm:{media:comfy.videos.directorFilmMedia,evidence:createDirectorMcpEvidence({media:comfy.videos.directorFilmMedia}),
      voice:{catalog:voice.catalog,putSource:voice.putSource,submit:voice.submit,get:voice.get}},onActivity});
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
  const curateImagePreview=await start('curateImagePreview',createCurateImagePreview,{client:civitai.client,mediaURL:civitai.mediaURL,
    readMedia:async(path,{signal})=>(await civitai.handle({method:'GET',path,signal})).file,
    getContentRatings:()=>civitai.contentRatings(),getMediaEnabled:()=>civitai.settings().mediaEnabled});
  civitai.setSettingsEffects({onCredentialsChanged:()=>{curateImagePreview.invalidate();return curate.resetProviderCache();},onContentRatingsChanged:()=>{curateImagePreview.invalidate();return curate.invalidateContentRatings();}});
  const settings=await start('settings',createSettingsService,{civitai,components});
  const aiConnections=await start('aiConnections',createAiConnections,{dataDir:resolve(dataDir),appRoot,getBaseUrl:()=>{
    const address=server.address();
    if(!address||typeof address!=='object')throw failure(503,'Start the AWIW local server before connecting.');
    return 'http://127.0.0.1:'+address.port;
  }});
  let mcpAudit;
  const remoteAiConnections=await start('remoteAiConnections',createRemoteAiConnections,{dataDir:resolve(dataDir),onToolCall:event=>mcpAudit?.record(event),getBaseUrl:()=>{
    const address=server.address();
    if(!address||typeof address!=='object')throw failure(503,'Start the AWIW local server before connecting.');
    return 'http://127.0.0.1:'+address.port;
  }});
  activity.setTaskController(createTaskController({library,gallery,civitai,components,modelHub,comfy,promptReferences,radioAi,musicAi,voice,promptAi,videoIdeas,imageRemix,director}));
  const activitySources=()=>[...library.activitySources(),...gallery.activitySources()];
  activity.seedSources(activitySources());
  for(const [kind,items]of Object.entries({scan:activitySources(),'source-sync':civitai.sourceSync.list(),civitai:civitai.activityJobs(),'model-operation':modelActions.activityOperations(),'comfy-job':comfy.activityJobs(),'comfy-runtime':comfy.activityRuns(),'prompt-ai':promptAi.activityJobs(),studio:studio.activityDrafts(),'prompt-saved':prompts.activitySaved()}))for(const data of items)activity.capture({kind,data,sourceKind:data.sourceKind,imported:true});
  importingActivity=false;
  for(const event of comfy.videos.projects.activityEvents())activity.capture({...event,imported:true});
  activity.connect({scan:activitySources,'source-sync':()=>civitai.sourceSync.list(),'comfy-job':()=>comfy.activityJobs({activeOnly:true})});
  for(const data of assetDeletions.activityOperations())activity.capture({kind:'asset-deletion',data,imported:true});
  for(const data of assetMoves.activityOperations())activity.capture({kind:'asset-move',data,imported:true});
  for(const data of promptReferences.activityJobs())activity.capture({kind:'prompt-reference',data,imported:true});
  for(const data of radioAi.activityJobs())activity.capture({kind:'radio-ai',data,imported:true});
  for(const data of voice.activityJobs())activity.capture({kind:'voice',data,imported:true});
  for(const data of musicAi.activityJobs())activity.capture({kind:'music-ai',data,imported:true});
  for(const data of videoIdeas.activityJobs())activity.capture({kind:'video-ai',data,imported:true});
  for(const data of director.activityJobs())activity.capture({kind:'director-ai',data,imported:true});
  for(const data of director.mcpExecution.activityJobs())activity.capture({kind:'director-operation',data,imported:true});
  for(const data of director.mcpFilm.activityJobs())activity.capture({kind:'director-operation',data,imported:true});
  for(const data of imageRemix.activityJobs())activity.capture({kind:'image-remix',data,imported:true});
  for(const data of modelHub.activityJobs())activity.capture({kind:'comfy-model-download',data,imported:true});
  for(const data of components.activityJobs())activity.capture({kind:'component-hash',data,imported:true});
  let activeMutations=0,appUpdates;
  const runtimeOptions={...createAppRuntimeSources({civitai,comfy,modelHub,modelActions,assetMoves,assetDeletions,promptReferences,promptAi,radioAi,musicAi,voice,videoIdeas,director,imageRemix,imageEditPromptAssist,imageEditGuidance,studio}),...appRuntime};
  const runtimeControl=createAppRuntime({...runtimeOptions,getActiveTasks:async()=>{
    const tasks=await runtimeOptions.getActiveTasks();
    if(synavique.activeCount?.())tasks.push({id:'synavique-runs',action:'synavique',status:'running',titleEn:'SYNAVIQUE conversations',titleKo:'시나비크 대화 응답'});
    if(musicVideo.busy())tasks.push({id:'music-video-production',action:'music-video',status:'running',titleEn:'Music video production',titleKo:'뮤직비디오 제작'});
    if(appUpdates?.busy())tasks.push({id:'app-update-preparation',action:'update',status:'running',titleEn:'Preparing an AWIW update',titleKo:'AWIW 업데이트 준비 중'});
    return activeMutations?[...tasks,{id:'http-mutations',action:'request',status:'running',titleEn:'Saving or preparing a request',titleKo:'저장 또는 요청 준비 중'}]:tasks;
  }});
  appUpdates=await start('appUpdates',createAppUpdates,{appRoot:resolve(appRoot),dataDir:resolve(dataDir),runtime:runtimeControl});
  let operationTools;
  const getOperationTools=()=>{
    if(!operationTools){const address=server.address();if(!address||typeof address!=='object')throw failure(503,'Start the local application first.');
      operationTools=attachOperationReviews(createAwiwTools(createAwiwHttpClient({url:'http://127.0.0.1:'+address.port,maxResponseBytes:4_000_000}),{profile:'partner',capabilities:['app-use']}),{modelHub,civitai,studio});}
    return operationTools;
  };
  const mcpOperations=await start('mcpOperations',createMcpOperations,{directory:resolve(dataDir,'mcp-operations'),getTools:getOperationTools});
  mcpAudit=await start('mcpAudit',createMcpAuditService,{getTools:getOperationTools,recordEvent:event=>activity.capture(event)});
  const services=[appUpdates,synavique,runtimeControl,mcpAudit,mcpOperations,executionEnvironments,environmentMigration,activity,settings,remoteAiConnections,aiConnections,mcpAssets,mcpComposers,components,assetDeletions,assetMoves,assetProvenance,modelHub,studio,updates,curateImagePreview,curate,modelActions,imagePostprocessingHdr,imagePostprocessing,gallery,civitai,imageEditPromptAssist,imageEditGuidance,comfy,promptReferences,voice,radioAi,musicAi,videoIdeas,musicVideo,director,imageRemix,promptAi,prompts,composerWorks];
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
  const modelAssetCatalog=await start('modelAssetCatalog',createModelAssetCatalog,{library,modelQueries,getVoicePackages:()=>voiceModelAssets.list(),getLocalAiPackages:()=>promptAi.runtime.assetInventory?.()||{items:[],sources:[]}});
  const server=createServer((request,response)=>httpLifecycle.track(request,response,async signal=>{
    // Presentation preference travels beside canonical API payloads so MCP
    // validators and remote submission identities keep their original URLs.
    request.civitaiVisitDomain=()=>civitai.settings().preferredDomain;
    let activeMutation=false,pathname;
    try{
      if(lifecycle.closing)throw failure(503,'The local server is shutting down.');
      if(!allowedRequest(request)){send(request,response,403,{error:{message:'Only requests from this local app are allowed.'}});return;}
      let url;
      try{url=new URL(request.url,'http://127.0.0.1');pathname=decodeURIComponent(url.pathname);}
      catch{throw failure(400,'Invalid request path');}
      if(pathname.includes('\\')||pathname.includes('\0'))throw failure(400,'Invalid request path');
      if(pathname.startsWith('/api/')){
        const method=request.method;
        if(!['GET','HEAD','POST','PUT','DELETE'].includes(method))throw failure(405,'Method not allowed');
        const mutation=['POST','PUT','DELETE'].includes(method);
        if(mutation&&request.headers['x-awiw-request']!=='1')throw failure(403,'The AWIW request header is required.');
        // Local bounded metadata only; no workflow state or permission change.
        if(pathname==='/api/director/mcp/timing'&&method==='GET'){send(request,response,200,directorTimingSnapshot());return;}
        if(mutation&&runtimeControl.updateMaintenance)throw failure(503,'AWIW is checking the replacement version before accepting changes.');
        if(mutation&&runtimeControl.state!=='running'&&!pathname.startsWith('/api/app/runtime'))throw failure(503,'The local server is preparing to stop, update or restart.');
        // Cover uploads and generation preparation before their owner has a job.
        if(mutation&&!pathname.startsWith('/api/app/runtime')&&!pathname.startsWith('/api/app/updates')){activeMutations++;activeMutation=true;}
        // Music writing accepts up to 16,000 lyric characters plus style and
        // materials. Allow their UTF-8/JSON representation without enlarging
        // unrelated API requests; field limits still apply in the service.
        // Settings owners bound characters; routing and escaped credentials
        // need separate byte caps for their full Unicode/JSON representation.
        const maxBytes=pathname.startsWith('/api/synavique/')?128*1024:pathname==='/api/composer/works/music/mcp/work'?256*1024:pathname==='/api/voice/sources'?VIDEO_AUDIO_UPLOAD_JSON_LIMIT:(pathname.startsWith('/api/voice/')||pathname.startsWith('/api/mcp-composers/'))?256*1024:pathname.startsWith('/api/image-postprocessing/')?POSTPROCESS_JSON_LIMIT:/^\/api\/composer\/works\/(image|music|radio|voice)$/.test(pathname)?32*1024*1024+4096:pathname==='/api/settings/downloads'?256*1024:pathname==='/api/settings/civitai'?32*1024:['/api/music/ai/runs','/api/radio/ai/runs'].includes(pathname)?256*1024:/^\/api\/comfy\/environments\/[^/]+\/video\/audio\/sources$/.test(pathname)?VIDEO_AUDIO_UPLOAD_JSON_LIMIT:/^\/api\/comfy\/environments\/[^/]+\/video\/sources$/.test(pathname)?24*1024*1024:/^\/api\/asset-(?:moves|deletions)\//.test(pathname)?256*1024:pathname==='/api/directories/pick'?64*1024:/^\/api\/(model-sources|gallery\/sources)\/batch$/.test(pathname)?4*1024*1024:/^\/api\/civitai\/studio\/drafts\/[^/]+\/attachments$/.test(pathname)?42*1024*1024:/^\/api\/(comfy|prompts|gallery|civitai)(\/|$)/.test(pathname)?16*1024*1024:8192;
        // Native edit carries a bounded PNG mask; other MCP requests keep the
        // smaller JSON limit and their own field validation.
        const body=mutation?await readJson(request,pathname==='/api/mcp-composers/image-edit-native/generate'?3*1024*1024:pathname.startsWith('/api/mcp/operations')?300*1024:(pathname.startsWith('/api/director/')||pathname.startsWith('/api/music-video/'))?1024*1024:['/api/video/ideas/runs','/api/video/ideas/revisions','/api/video/ideas/prompts'].includes(pathname)?128*1024:maxBytes):null;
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
          }else if(/^\/api\/gallery\/images\/[^/]+\/(favorite|collections|record)$/.test(pathname)){
            activityContext.target=gallery.activityTarget?.('image',pathname.split('/')[4]);
            activityContext.previous=activityContext.target;
          }else if(/^\/api\/gallery\/collections\/[^/]+$/.test(pathname)&&method==='DELETE'){
            activityContext.target=gallery.activityTarget?.('collection',pathname.split('/')[4]);
          }
        }
        const synaviqueEvents=method==='GET'&&/^\/api\/synavique\/rooms\/([a-zA-Z0-9-]+)\/events$/.exec(pathname);
        if(synaviqueEvents){synavique.attachEvents(request,response,synaviqueEvents[1],securityHeaders);return;}
        for(const service of services){
          signal.throwIfAborted();
          let directorContext;
          if(service===director){
            const actor=readMcpRequestActor(request.headers);directorContext={actor};
            const finalClientApproval=/^\/api\/director\/mcp\/projects\/([A-Za-z0-9_-]{1,200})\/(client-approval|client-feedback-withdrawal)$/.exec(pathname);
            if(method==='POST'&&finalClientApproval){
              const locator=readMcpOperationLocator(request.headers);
              const protectedTool=finalClientApproval[2]==='client-approval'?'awiw_app_director_approval_submit':'awiw_app_director_feedback_withdraw';
              if(!locator||locator.toolName!==protectedTool)throw failure(403,'Use the exact protected Film approval or withdrawal tool.');
              directorContext.operationExecution=mcpOperations.verifyExecution({...locator,actor,input:{...body,projectId:finalClientApproval[1]}});
            }
          }
          const result=await service.handle({method,path:pathname,query:url.searchParams,body:body||{},signal,
            ...(directorContext||{})});
          if(!result)continue;
          activity.capture(describeActivityRequest(activityContext,result));
          if(result.afterResponse){
            response.once('finish',()=>setImmediate(()=>Promise.resolve().then(()=>result.afterResponse()).catch(()=>console.error('AWIW server action could not be completed.'))));
            response.once('close',()=>{if(!response.writableFinished)result.abandonResponse?.();});
          }
          if(result.file)await serveHandle(request,response,result.file);
          else if(Buffer.isBuffer(result.buffer)&&pathname.startsWith('/api/image-postprocessing/')){response.writeHead(200,{...securityHeaders,'Content-Type':result.mime,'Content-Length':result.buffer.length});response.end(method==='HEAD'?undefined:result.buffer);}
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
          if(method==='GET'){send(request,response,200,{items:library.listSources({scope:url.searchParams.get('scope')||'all',domain:url.searchParams.get('domain')||'all'}).map(civitai.decorateSource)});return;}
          if(method==='POST'){
            if(typeof body.path!=='string'||body.path.length>32768)throw failure(400,'Enter the full folder path.');
            if(body.autoSync!==undefined&&typeof body.autoSync!=='boolean')throw failure(400,'Automatic Civitai sync must be a boolean.');
            send(request,response,201,civitai.decorateSource(await library.addSource(body.path,{autoSync:body.autoSync===true})));return;
          }
          throw failure(405,'Method not allowed');
        }
        const source=pathname.match(/^\/api\/model-sources\/([^/]+)(\/scan|\/pause|\/resume)?$/);
        if(source){
          if(source[2]&&method==='POST'){
            if(source[2]==='/scan'){
              if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(key=>key!=='paths')||body.paths!==undefined&&(!Array.isArray(body.paths)||!body.paths.length||body.paths.length>2048||body.paths.some(value=>typeof value!=='string')))throw failure(400,'Provide up to 2048 model paths inside this registered folder.');
              send(request,response,202,await library.scanSource(source[1],{paths:body.paths??null}));return;
            }
            const run=source[2]==='/pause'?library.pauseScan:library.resumeScan;send(request,response,202,await run(source[1]));return;
          }
          if(!source[2]&&method==='DELETE'){modelActions.assertSourceRemovable(source[1]);await library.removeSource(source[1]);modelActions.sourceRemoved(source[1]);send(request,response,200,{removed:true});return;}
          throw failure(405,'Method not allowed');
        }
        if(pathname==='/api/model-assets/sources'){
          if(method!=='GET')throw failure(405,'Method not allowed');
          const data=await modelAssetCatalog.sources({scope:url.searchParams.get('scope')||'all',purpose:url.searchParams.get('purpose')||'all'});
          send(request,response,200,{...data,items:data.items.map(source=>source.managed?source:civitai.decorateSource(source))});return;
        }
        if(pathname==='/api/model-assets'){
          if(method!=='GET')throw failure(405,'Method not allowed');
          const query=Object.fromEntries(['q','group','sourceId','folder','status','base','family','metadata','sort','scope','componentKind','purpose','view','offset','limit'].map(key=>[key,url.searchParams.get(key)??undefined]).filter(([,v])=>v!==undefined));
          send(request,response,200,await modelAssetCatalog.list(query));return;
        }
        const modelAsset=pathname.match(/^\/api\/model-assets\/([^/]+)$/);
        if(modelAsset){
          if(method!=='GET')throw failure(405,'Method not allowed');
          let id;try{id=decodeURIComponent(modelAsset[1]);}catch{throw failure(400,'Invalid model asset ID.');}
          send(request,response,200,await modelAssetCatalog.read(id));return;
        }
        if(pathname==='/api/models/hash-enrichment'&&method==='GET'){
          send(request,response,200,hashEnrichment.getStatus());return;
        }
        if(pathname==='/api/models/voice'){
          if(method!=='GET')throw failure(405,'Method not allowed');
          send(request,response,200,await voiceModelAssets.list());return;
        }
        if(pathname==='/api/models'&&method==='GET'){
          const query=Object.fromEntries(['q','group','sourceId','folder','status','base','family','metadata','sort','scope','componentKind','domain','view','offset','limit'].map(key=>[key,url.searchParams.get(key)??undefined]).filter(([,v])=>v!==undefined));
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
      const directorError=directorMcpPublicError(error,{path:pathname,status:code});
      if(directorError){send(request,response,code,{error:directorError});return;}
      const detail={message:shutdownAbort?'The local server is shutting down.':code===500?'The request failed. Check the local server.':error.message};
      if(code!==500&&typeof error.code==='string')detail.code=error.code;
      if(code!==500&&typeof error.messageCode==='string'){
        detail.messageCode=error.messageCode;
        if(error.messageValues&&typeof error.messageValues==='object'&&!Array.isArray(error.messageValues))detail.messageValues=error.messageValues;
      }
      if(error.committed===true)detail.committed=true;
      if(code!==500&&typeof error.sourceUrl==='string'&&/^https:\/\/huggingface\.co\//.test(error.sourceUrl))detail.sourceUrl=error.sourceUrl;
      send(request,response,code,{error:detail});
    }finally{if(activeMutation)activeMutations--;}
  }));
  const httpLifecycle=createHttpLifecycle(server,{...httpShutdownOptions,observeRequest:directorTimingHttpObserver});
  lifecycle.register('httpStop',()=>httpLifecycle.stop());
  lifecycle.register('requestProducersStop',async()=>{
    // Signal request-producing workers without disposing their stores. An
    // accepted mutation still retains all dependencies until httpDrain settles.
    activity.stopObserving();
    const results=await Promise.allSettled([synavique,modelHub,gallery,imageEditPromptAssist,imageEditGuidance,comfy,studio,updates,civitai.sourceSync].map(service=>Promise.resolve().then(()=>service.stop?.())));
    const errors=results.filter(result=>result.status==='rejected').map(result=>result.reason);
    if(errors.length)throw new AggregateError(errors,'Request producers could not all be stopped.');
  });
  lifecycle.register('httpDrain',()=>httpLifecycle.drain());
  server.requestTimeout=30000;
  server.headersTimeout=15000;
  library.reconcileSources?.();
  return {server,synavique,activity,settings,aiConnections,remoteAiConnections,executionEnvironments,environmentMigration,operations:Object.freeze({activity:activity.operations,settings:settings.operations}),library,modelQueries,civitai,gallery,comfy,modelHub,components,prompts,promptAi,imageEditPromptAssist,imageEditGuidance,promptReferences,musicAi,radioAi,voice,videoIdeas,musicVideo,director,imageRemix,studio,modelActions,assetDeletions,assetMoves,assetProvenance,updates,curate,hashEnrichment,close:()=>lifecycle.close()};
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
    void app.aiConnections?.restore?.().catch(()=>console.error('Saved ChatGPT connection could not be restored. Check AI connections in Settings.'));
    void app.remoteAiConnections?.restore?.().catch(()=>console.error('Saved external AI connection could not be restored. Check AI connections in Settings.'));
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
