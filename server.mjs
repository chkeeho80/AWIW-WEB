import { createActivityService } from './backend/activity.mjs';
import { createTaskController } from './backend/task-control.mjs';
import { createSettingsService } from './backend/settings.mjs';
import { comfyDownloadDefaults } from './backend/comfy-download-defaults.mjs';
import { createAiConnections } from './backend/ai-connections.mjs';
import { createMcpOperations } from './backend/mcp-operations.mjs';
import { YOUTUBE_MUTATION_ACTIONS } from './mcp/app-youtube-tools.mjs';
import { createMcpAuditService } from './backend/mcp-audit.mjs';
import { createLazyMcpEvents } from './backend/mcp-events-lifecycle.mjs';
import { createMcpEventsHttp } from './backend/mcp-events-http.mjs';
import { createMcpEventsWebhook } from './backend/mcp-events-webhook.mjs';
import { runTunnelDpapi } from './backend/mcp-tunnel-credentials.mjs';
import { attachOperationReviews } from './backend/mcp-operation-reviews.mjs';
import { createAwiwTools } from './mcp/tools.mjs';
import { createAwiwHttpClient } from './mcp/awiw-http-client.mjs';
import { createRemoteAiConnections } from './backend/remote-ai-connections.mjs';
import { GOOGLE_OAUTH_CALLBACK_PATH, isYouTubeOAuthCallbackRequest } from './backend/youtube-callback-policy.mjs';
import { describeActivityRequest } from './backend/activity-requests.mjs';
import { serveProductFile } from './backend/product-static-http.mjs';
import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createInfluencerRunLeases } from './backend/influencer-run-leases.mjs';
import { pipeline } from 'node:stream/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLibrary } from './backend/library.mjs';
import { createModelQueries } from './backend/model-queries.mjs';
import { createModelAssetCatalog } from './backend/model-asset-catalog.mjs';
import { createModelRoleOverrides } from './backend/model-role-overrides.mjs';
import { createModelNotes } from './backend/model-notes.mjs';
import { browseDirectories } from './backend/directories.mjs';
import { discoverAssetFolders, inspectAssetFolder } from './backend/asset-folder-discovery.mjs';
import { createOnboarding } from './backend/onboarding.mjs';
import { createFirstPicture } from './backend/first-picture.mjs';
import { createHomeMedia } from './backend/home-media.mjs';
import { createHomeCreate } from './backend/home-create.mjs';
import { createVideoMovesService } from './backend/video-moves.mjs';
import { createAiBrain } from './backend/ai-brain.mjs';
import { createNativeFolderPicker } from './backend/native-folder-picker.mjs';
import { registerSourceBatch } from './backend/source-registration.mjs';
import { createCivitaiService } from './backend/civitai.mjs';
import { createGalleryService } from './backend/gallery.mjs';
import { createGeneratedPromptArchive } from './backend/generated-prompt-archive.mjs';
import { createCharacterAssetGenerationVerifier } from './backend/character-asset-provenance.mjs';
import { createProductionMaterials } from './backend/production-materials.mjs';
import { createImagePostprocessingService, POSTPROCESS_JSON_LIMIT } from './backend/image-postprocessing.mjs';
import { createImagePostprocessingHdr } from './backend/image-postprocessing-hdr.mjs';
import {matchVideoColor} from './backend/video-color-match.mjs';
import { managedComfyPaths } from './backend/comfy-managed-paths.mjs';
import {createCanvasAssets} from './backend/director-canvas-assets.mjs';
import { createComfyService, asMadeBy } from './backend/comfy.mjs';
import { createAssetMentions } from './backend/asset-mentions.mjs';
import { originOfJob } from './backend/gallery-origins.mjs';
import { createComfyPreviewResponder } from './backend/comfy-preview-http.mjs';
import { createComfyVideoAssetResolver, createRegisteredGalleryMediaResolver } from './backend/comfy-video-asset-resolver.mjs';
import { AUDIO_MIME } from './backend/gallery-audio.mjs';
import { VIDEO_AUDIO_UPLOAD_JSON_LIMIT } from './backend/comfy-video-audio-sources.mjs';
import { createComfyModelHub } from './backend/comfy-model-hub.mjs';
import { downloadRegistrationRoot } from './backend/download-routing.mjs';
import { resolveHubModelPaths } from './backend/comfy-model-hub-paths.mjs';
import { createComponentsService } from './backend/components.mjs';
import { createPromptAiService } from './backend/prompt-ai.mjs';
import { createImageEditPromptAssistService } from './backend/image-edit-prompt-assist.mjs';
import { createImageEditGuidanceService } from './backend/image-edit-guidance.mjs';
import { createVoiceRuntime } from './backend/voice-runtime.mjs';
import { classifyVoiceModelFile } from './backend/voice-model-catalog.mjs';
import { createVoiceModelAssets } from './backend/voice-model-assets.mjs';
import { attachVoiceModelContexts } from './backend/voice-model-context.mjs';
import { createMcpAssets } from './backend/mcp-assets.mjs';
import { createMcpComposers } from './backend/mcp-composers.mjs';
import { createMcpImageEditSave } from './backend/mcp-image-edit-save.mjs';
import { createCharacterOutputResolver, GENERATION_OUTPUT_FOLDERS } from './backend/generation-output-folders.mjs';
import { createVoiceTranscriptSaver } from './backend/voice-assets.mjs';
import { createMusicVideoPlanner } from './backend/music-video-plan.mjs';
import { createMusicVideoSource } from './backend/music-video-source.mjs';
import { createMusicVideoLyrics } from './backend/music-video-lyrics.mjs';
import { createDirectorFilmSave } from './backend/director-film-save.mjs';
import { createRadioAudioAssets } from './backend/comfy-radio-assets.mjs';
import { createCivitaiStudioService } from './backend/civitai-studio.mjs';
import { createModelActionsService } from './backend/model-actions.mjs';
import { createAssetDeletionsService } from './backend/asset-deletions.mjs';
import { createAssetReferenceGuard } from './backend/asset-reference-guard.mjs';
import { createAssetMovesService } from './backend/asset-moves.mjs';
import { createAssetProvenanceService } from './backend/asset-provenance.mjs';
import { createCivitaiUpdatesService } from './backend/civitai-updates.mjs';
import { createCurateImagePreview } from './backend/civitai-curate-image-preview.mjs';
import { createHashEnrichment } from './backend/hash-enrichment.mjs';
import { singleByteRange } from './backend/http-range.mjs';
import { createServiceLifecycle } from './backend/service-lifecycle.mjs';
import { createDeferredService } from './backend/deferred-service.mjs';
import { workspaceNeedsRecovery } from './backend/workspace-recovery.mjs';
import { createHttpLifecycle } from './backend/http-lifecycle.mjs';
import { requestJsonBodyLimit } from './backend/request-body-policy.mjs';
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
const requestBodyLimits = { audioUploadJsonLimit: VIDEO_AUDIO_UPLOAD_JSON_LIMIT, postprocessingJsonLimit: POSTPROCESS_JSON_LIMIT };
const contentTypes = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.avif':'image/avif','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2'};
const securityHeaders = {
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-src http://127.0.0.1:* http://localhost:* http://[::1]:*; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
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
  return serveProductFile(request,response,path,info,mime,{headers:securityHeaders});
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
const appCloseOrder = ['httpStop','folderPicker','requestProducersStop','influencerRunLeases','appUpdates','remoteAiConnections','aiConnections','mcpOperations','httpDrain','influencerChat','influencerWorkspace','influencerAuthoring','influencerAssembly','influencerProduction','directorChat','directorWorkspace','synavique','mcpAudit','activityObserver','settings','youtubeActionCards','youtubeUploadCards','youtubeApprovalProbe','youtubeAnalytics','youtube',
  'environmentMigration','modelAssetCatalog','modelRoleOverrides','modelNotes','hashEnrichment','components','characterPermanentDelete','assetDeletions','assetMoves','assetProvenance','characterPacks','characterMcp','characterCutout','characterFaceSimilarity','assetMediaAnalysis','mcpComposers','mcpImageEditSave','mcpAssets',
  'modelHub','studio','updates','curateImagePreview','curate','modelActions','imagePostprocessingHdr','imagePostprocessing','editVideo','imageEditPromptAssist','imageEditGuidance','imageRemix','blenderHouses','directorCanvas','film','musicVideo','director','videoIdeas','voice','comfy','executionEnvironments','gallery','civitai',
  'radioAi','musicAi','promptAi','prompts','characterStudio','composerWorks','library','activity'];

export async function createApp({dataDir=process.env.AWIW_DATA_DIR||resolve(root,'.awiw-data'),appRoot=root,civitaiOptions={},hashEnrichmentOptions={},promptAiOptions={},modelHubOptions={},provenanceOptions={},synaviqueOptions={},directorChatOptions={},influencerChatOptions={},nativeFolderPicker,serviceFactories={},httpShutdownOptions={},appRuntime={}}={}) {
  const lifecycle=createServiceLifecycle({order:appCloseOrder});
  const influencerRunLeases=createInfluencerRunLeases({instanceId:randomUUID()});
  lifecycle.register('influencerRunLeases',()=>influencerRunLeases.close());
  const servePreview=createComfyPreviewResponder();
  const start=(name,factory,options)=>lifecycle.start(name,()=> (serviceFactories[name]||factory)(options));
  try {
  const activity=await start('activity',createActivityService,{dataDir:resolve(dataDir)});
  const workspaces=new Map(),assetReferenceGuard=createAssetReferenceGuard(),characterPurgeToken=Symbol('reviewed-character-purge');
  const deferredKinds={radioAi:'radio-ai',voice:'voice',musicAi:'music-ai',videoIdeas:'video-ai',director:'director-ai',imageRemix:'image-remix'};
  const defer=(name,id,prefix,load,{idle={},objects=[],workspace=true}={})=>{
    const service=createDeferredService({load,matches:path=>(path===prefix||path.startsWith(prefix+'/'))&&!(name==='prompts'&&/^\/api\/prompts\/(?:ai|references)(?:\/|$)/.test(path)),
      idle:{activityJobs:()=>[],busy:()=>false,activeCount:()=>0,activitySaved:()=>[],...idle},objects,isClosing:()=>lifecycle.closing,
      onLoaded:owner=>{
        const kind=deferredKinds[name];
        if(kind)for(const data of owner.activityJobs())activity.capture({kind,data,imported:true});
        if(name==='director')for(const part of ['mcpExecution','mcpFilm'])for(const data of owner[part].activityJobs())activity.capture({kind:'director-operation',data,imported:true});
        if(name==='prompts')for(const data of owner.activitySaved())activity.capture({kind:'prompt-saved',data,imported:true});
      }});
    lifecycle.register(name,()=>service.close());
    if(workspace)workspaces.set(id,{name,service});
    return service;
  };
  const featureFactory=(name,module,exportName,options)=>async()=>{
    const factory=serviceFactories[name]||(await import(module))[exportName];
    return factory(options());
  };
  const appProfileFactory=synaviqueOptions.appProfileFactory|| (async binding=>{
      const address=server.address();
      if(!address||typeof address!=='object')throw failure(503,'Start the AWIW local server before connecting.');
      const {createSynaviqueAppTools}=await import('./backend/synavique-app-tools.mjs');
      const lease=binding.conversationPurpose==='director-ai-influencer'?await influencerRunLeases.issue({...binding,
        beginCall:(context,request,call)=>influencerWorkspace.beginCall(context,request,call),
        finishCall:async(_context,_request,result,{admission})=>{
          const recorded=await influencerWorkspace.finishCall(admission,result);
          if(recorded?.acceptedIntent)binding.onIntentAccepted?.(recorded.acceptedIntent);
        },
        failCall:(_context,_request,error,{admission})=>influencerWorkspace.failCall(admission,error),
      }):undefined;
      try{return createSynaviqueAppTools({...binding,...(lease?{lease}:{}),appRoot:resolve(appRoot),baseUrl:'http://127.0.0.1:'+address.port});}
      catch(error){lease?.close();throw error;}
    });
  let synaviqueMedia;
  const synaviqueMediaOwner=async request=>{
    synaviqueMedia ||= (async()=>{
      const [{createSynaviqueMediaOwner},{createSynaviqueGeneratedImages}]=await Promise.all([
        import('./backend/synavique-media-owner.mjs'),import('./backend/synavique-generated-images.mjs')]);
      const generatedImages=await createSynaviqueGeneratedImages({directory:resolve(synaviqueOptions.directory||resolve(dataDir,'synavique'),'generated-images'),
        nativeImageRoot:resolve(process.env.CODEX_HOME||resolve(homedir(),'.codex'),'generated_images')});
      return createSynaviqueMediaOwner({mcpAssets,curateImagePreview,gallery,generatedImages});
    })();
    return (await synaviqueMedia)(request);
  };
  const synavique=defer('synavique','synavique','/api/synavique',featureFactory('synavique','./backend/synavique.mjs','createSynaviqueService',()=>({dataDir:resolve(dataDir),appRoot:resolve(appRoot),
    gallery,mediaOwner:synaviqueMediaOwner,prepareImageSource:(environmentId,input)=>comfy.imageEdits.source(environmentId,input),
    prepareImageMask:(environmentId,input)=>comfy.imageEdits.regionPreview(environmentId,input),runtime:promptAi.runtime,appProfileFactory,...synaviqueOptions})));
  lifecycle.register('activityObserver',async()=>{activity.stop();await activity.drainOperations();});
  let importingActivity=true,mcpEvents;
  const generatedPromptArchive=await start('generatedPromptArchive',createGeneratedPromptArchive,{dataDir:resolve(dataDir)});
  const onActivity=event=>{
    activity.capture({...event,imported:importingActivity});
    try{generatedPromptArchive.capture(event);}catch{console.warn('Generated prompt archive needs attention. The generated output remains preserved.');}
    if(!importingActivity&&event.kind==='director-operation'&&event.data?.status==='succeeded')
      void mcpEvents?.notify({projectId:event.data.projectId,requestId:event.data.id,reason:'ready'}).catch(()=>{});
  };
  const folderPicker=nativeFolderPicker||createNativeFolderPicker();
  lifecycle.register('folderPicker',()=>folderPicker.close());
  const library=await start('library',createLibrary,{dataDir:resolve(dataDir),onActivity});
  let gallery,resolveCharacterOutput,comfy;
  const validateCharacterOutput=(context,request)=>{if(typeof resolveCharacterOutput!=='function')throw failure(503,'Character output ownership is unavailable.');return resolveCharacterOutput(context,request);};
  const civitai=await start('civitai',createCivitaiService,{...civitaiOptions,dataDir:resolve(dataDir),library,galleryProvider:()=>gallery,onActivity,
    getDownloadModelDefaults:civitaiOptions.getDownloadModelDefaults||(()=>{const environment=comfy?.listEnvironments?.().find(item=>item.setup?.managed===true&&item.setup.origin==='awiw');return comfyDownloadDefaults(environment?comfy.getModelHubEnvironment(environment.id):{}, {appRoot:resolve(appRoot)});})});
  gallery=await start('gallery',createGalleryService,{dataDir:resolve(dataDir),appRoot:resolve(appRoot),library,resolveResources:civitai.resolveResources,getRelationCatalog:civitai.relationCatalog,createRelationResolver:civitai.createResourceResolver,subscribeRelations:civitai.subscribeRelations,getCachedVersion:civitai.getCachedVersion,requestFilenameLookup:civitai.requestFilenameLookup,answerFilenameMatch:civitai.answerFilenameMatch,localFilenameAnswer:civitai.localFilenameAnswer,localFilenameAnswers:civitai.localFilenameAnswers,localFilenameAnswersFor:civitai.localFilenameAnswersFor,onActivity});
  const imagePostprocessing=await start('imagePostprocessing',createImagePostprocessingService,{directory:resolve(dataDir,'image-postprocessing'),outputDirectory:resolve(managedComfyPaths(resolve(appRoot)).outputDirectory,GENERATION_OUTPUT_FOLDERS.edit),managedOutputRoot:managedComfyPaths(resolve(appRoot)).outputDirectory,validateCharacterContext:validateCharacterOutput,readCharacterSource:(environmentId,sourceId)=>comfy.imageEdits.readCharacterOutputSource(environmentId,sourceId),readGalleryImage:async id=>{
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
  comfy=await start('comfy',createComfyService,{dataDir:resolve(dataDir),appRoot:resolve(appRoot),library,referenceMutation:assetReferenceGuard.write,readGalleryImage:id=>gallery.readImageForEdit(id),resolveGalleryVideo:videoAssets.resolve,resolveGalleryAudio:audioAssets.resolve,indexImageAsset:(filename,options)=>gallery.indexImageAsset(filename,options),indexVideoAsset:(filename,options)=>gallery.indexSavedFilm(filename,options),indexMusicAsset:(filename,options)=>gallery.indexGeneratedMusic(filename,options),radioAudioAssets:createRadioAudioAssets({gallery}),filmSave,onActivity,onEnvironmentRegistered:async item=>{components?.activate();if(item.setup?.managed&&item.setup.origin==='awiw')await gallery.addManagedOutputSource?.(item);await executionEnvironments?.refresh();},externalEnvironmentBusy:id=>Boolean(modelHub?.busy(id)),promptAssist:()=>imageEditPromptAssist,imageEditGuidance:()=>imageEditGuidance,imageRemix:()=>imageRemix});
  const outsideAssetUsage=async()=>{const composer=await composerWorks.referenceUsage(),characters=await characterStudio.referenceUsage(),edits=await editVideo.referenceUsage();return{
      assetIds:new Set([...(comfy.videos.projects?.referencedAssetIds?.()||[]),...(await musicVideo.referencedAssetIds()),...(await film.referencedAssetIds()),
        ...(studio.referencedAssetIds?.()||[]),...composer.assetIds,...characters.assetIds,...edits.assetIds,...(gallery.collectedAssetIds?.()||[]),...(await import('./backend/blender-acting.mjs').then(m=>m.actingAssetIds(resolve(dataDir,'blender-houses')),()=>[]))]),
      promptIds:new Set([...(comfy.videos.projects?.referencedPromptIds?.()||[]),...composer.promptIds]),complete:characters.complete!==false};};
  const assetMentions=createAssetMentions({dataDir:resolve(dataDir)});
  const productionMaterials=await start('productionMaterials',createProductionMaterials,{dataDir:resolve(dataDir),gallery,getJobs:()=>comfy.productionMaterialJobs?.()||[],
    getAssetUsage:outsideAssetUsage});
  // What a canvas made belongs to that canvas: the library keeps it out of its general list until it is kept.
  const canvasAssets=createCanvasAssets({directory:resolve(dataDir,'director-canvas'),outputDirectory:resolve(managedComfyPaths(resolve(appRoot)).outputDirectory),
    outputFilesOf:async(environmentId,promptIds)=>comfy.recordedOutputFiles?.(environmentId,promptIds)||[],assetsAtFiles:async files=>gallery.assetsAtFiles(files),
    signaturesOf:async ids=>new Map((gallery.productionCatalog({assetIds:ids}).items||[]).map(item=>[item.id,item.signature]))});
  // What the other features made stands in their own sections of the library: written there from the jobs that say so, while
  // the job history still holds them (it is cut after about 2000 jobs). A canvas's own results are told by the canvas.
  const originsSeen=new Set(),recordJobOrigins=async()=>{const output=resolve(managedComfyPaths(resolve(appRoot)).outputDirectory),fresh=(comfy.jobOrigins?.()||[]).filter(row=>!originsSeen.has(row.promptId));if(!fresh.length){gallery.recordOrigins?.([]);return;}
    const paths=fresh.flatMap(row=>row.files.map(file=>({feature:row.feature,path:resolve(output,file)}))),found=paths.length?await gallery.assetsAtFiles(paths.map(row=>row.path)):[];
    gallery.recordOrigins?.(paths.flatMap((row,at)=>found[at]?[{assetId:found[at].assetId,feature:row.feature}]:[]));
    // (A job whose files the library has not read yet is looked at again next time.)
    const missing=new Set(paths.flatMap((row,at)=>found[at]?[]:[row.path]));for(const row of fresh)if(!row.files.some(file=>missing.has(resolve(output,file))))originsSeen.add(row.promptId);};
  gallery.setOriginWorksProvider?.(()=>canvasAssets.works());
  // The library keeps what a production made along the way out of its lists. Asking production for that read the production
  // database, its jobs and the library catalog again on the first page of every list (0.1-0.4 s, while the server waited),
  // though nothing had changed. The answer is kept while the production database, the production jobs and the library
  // catalog stay as they were; a production copy removed outside the app is noticed within a minute. A canvas's own list is
  // cheap and read every time.
  let productionMemo=null;
  const productionFingerprint=async()=>{const file=resolve(dataDir,'director','director.sqlite3'),mark=async name=>{try{const info=await stat(name);return info.size+':'+info.mtimeMs;}catch{return'-';}};
    return JSON.stringify([await mark(file),await mark(file+'-wal'),gallery.catalogRevision?.()??randomUUID(),(comfy.jobOrigins?.()||[]).length,comfy.productionMaterialJobs?.()||[]]);};
  gallery.setProductionLinksProvider?.(async options=>{const stage=typeof options?.onStage==='function'?options.onStage:null,timed=async(name,work)=>{const started=performance.now();try{return await work();}finally{stage?.(name,performance.now()-started);}};
    const fingerprint=await timed('productionFingerprint',productionFingerprint);let owned;
    if(!options?.force&&productionMemo?.fingerprint===fingerprint&&Date.now()-productionMemo.at<60000){owned=productionMemo.rows;stage?.('productionReusedAnswer',0);}
    else{await timed('jobOrigins',()=>recordJobOrigins().catch(()=>{}));owned=await timed('materialLinks',()=>productionMaterials.links(options));productionMemo={fingerprint,at:Date.now(),rows:owned};}
    return[...owned,...await timed('canvasLinks',()=>canvasAssets.links().catch(()=>[]))];});
  comfy.setProductionMaterialContextValidator?.((context,request)=>productionMaterials.validateCreationContext(context,request));
  const imagePostprocessingHdr=await start('imagePostprocessingHdr',createImagePostprocessingHdr,{postprocessing:imagePostprocessing,hdr:comfy.imageHdr,outputDirectory:resolve(managedComfyPaths(resolve(appRoot)).outputDirectory,GENERATION_OUTPUT_FOLDERS.edit),managedOutputRoot:managedComfyPaths(resolve(appRoot)).outputDirectory,indexImageAsset:(filename,options)=>gallery.indexImageAsset(filename,options)});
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
  modelHub=await start('modelHub',createComfyModelHub,{...modelHubOptions,getVoiceInventory:()=>voiceRuntime.inspect(),getDownloadTransfer:modelHubOptions.getDownloadTransfer||(()=>civitai.settings().downloadTransfer),getDownloadRouting:modelHubOptions.getDownloadRouting||(()=>civitai.settings().downloadRouting),dataDir:resolve(dataDir),getEnvironment:id=>comfy.getModelHubEnvironment(id),getLocalModels:query=>library.findModelIdentityCandidates(query),onVerified:proof=>library.acceptVerifiedHash(proof),onActivity,onFilesPublished:async({files})=>{
    const containing=(folder,file)=>{const rel=relative(resolve(folder),resolve(file));return rel!==''&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep);};
    const scans=new Map(),warnings=[],newSyncSources=new Set();
    for(const file of files||[]){
      try{
        const matching=library.listSources().filter(source=>containing(source.path,file.path));
        // A Voice download is one model package. Register its root once,
        // rather than registering tokenizer/encoder subfolders as new models.
        const voiceFile=classifyVoiceModelFile(file.path);
        if(!matching.length){
          const registrationRoot=voiceFile?.packagePath||(file.loaderRoot&&containing(file.loaderRoot,file.path)?file.loaderRoot:dirname(file.path));
          const registration=downloadRegistrationRoot({registrationRoot,directory:dirname(file.path)},library.listSources());
          const added=registration.source||await library.addSource(registration.path,{autoSync:false});
          matching.push(added);
          if(!registration.source&&!voiceFile&&['checkpoints','diffusion_models','loras'].includes(file.role))newSyncSources.add(added.id);
        }
        for(const source of matching){if(!scans.has(source.id))scans.set(source.id,[]);scans.get(source.id).push(file.path);}
      }catch(error){warnings.push(error.message);}
    }
    for(const[id,paths]of scans)try{
      await library.scanSource(id,{paths});await library.waitForScan(id);
      for(const file of files||[])if(paths.includes(file.path)){const proof=await modelHub.verifiedHash(file.path);if(proof)await library.acceptVerifiedHash(proof);}
      // The downloader has already verified these bytes. Publish that proof
      // before waking metadata sync, which would otherwise rehash large files.
      if(newSyncSources.has(id))await library.setSourceAutoSync(id,true);
    }catch(error){warnings.push(error.message);}
    // Publication can create a previously absent declared component folder.
    // Keep this in the same owner as periodic Launcher path reconciliation.
    if(components)try{await components.refreshFolders();}catch(error){warnings.push(error.message);}
    return{warnings};
  },onDownloadPublished:async({environmentId,files,assertCurrent})=>{
    // Connect only the reviewed typed roots after the whole bundle is saved.
    // A mid-download preset change would invalidate the remaining file review.
    const sources=[];
    for(const file of files||[])if(file.configured===false&&file.loaderRoot&&file.role&&!sources.some(source=>source.category===file.role&&resolve(source.path)===resolve(file.loaderRoot)))sources.push({category:file.role,path:file.loaderRoot});
    if(!sources.length)return{connectionStatus:'already-configured',restartRequired:false,warnings:[]};
    try{
      if(typeof assertCurrent!=='function')throw new Error('A current download review is required.');
      await assertCurrent();
      const connected=await comfy.runtime.configureImportedModelPaths({environmentId,sources});
      return{connectionStatus:'connected',restartRequired:connected.restartRequired===true,warnings:connected.restartRequired?['Model files are saved and their folders are connected. Restart the selected ComfyUI from Launcher when current work is finished to load the new paths.']:[]};
    }catch{
      return{connectionStatus:'needs-connection',restartRequired:false,warnings:['Model files are saved, but their folders could not be connected to the selected ComfyUI. Open Launcher to connect the reviewed model folders before generating.']};
    }
  }});
  components=await start('components',createComponentsService,{dataDir:resolve(dataDir),library,getEnvironment:id=>comfy.getModelHubEnvironment(id),listEnvironments:()=>comfy.listEnvironments(),getVerifiedHash:file=>modelHub.verifiedHash(file),onActivity});
  const prompts=defer('prompts','prompts','/api/prompts',featureFactory('prompts','./backend/prompts.mjs','createPromptsService',()=>({dataDir:resolve(dataDir),generatedArchive:generatedPromptArchive,onSaved:data=>onActivity({kind:'prompt-saved',data})})));
  const characterStudio=defer('characterStudio','character-studio','/api/character-studio',featureFactory('characterStudio','./backend/character-studio.mjs','createCharacterStudioService',()=>({dataDir:resolve(dataDir),referenceMutation:assetReferenceGuard.write,reviewedPurgeToken:characterPurgeToken,beforeCommit:input=>characterAssets.capture(input)})));
  const characterCutout=defer('characterCutout','character-cutout','/api/character-studio/cutout',featureFactory('characterCutout','./backend/character-cutout.mjs','createCharacterCutoutService',()=>({dataDir:resolve(dataDir),readImage:(id,options)=>gallery.readImageForEdit(id,options),cutout:()=>comfy.imageCutout,
    environmentId:async()=>{const items=comfy?.listEnvironments?.()||[];return (items.find(item=>item.setup?.managed===true&&item.setup.origin==='awiw')||items.find(item=>item.defaultForNewWork)||items.find(item=>item.connection==='connected')||items[0])?.id||'';}})),{workspace:false});
  const characterFaceSimilarity=defer('characterFaceSimilarity','character-face-similarity','/api/character-studio/face-similarity',async()=>{
    const [{createCharacterFaceRuntime},{createCharacterFaceSimilarityService}]=await Promise.all([
      import('./backend/character-face-runtime.mjs'),import('./backend/character-face-similarity.mjs')]);
    const factory=serviceFactories.characterFaceSimilarity||createCharacterFaceSimilarityService;
    // Back views are looked at by the signed-in AI (read-only, a fresh session each time), as the Director canvas looks at what it made.
    const think=async({prompt,attachments,provider,signal})=>{const [{runProvider},store,{mkdir}]=await Promise.all([import('./backend/synavique-providers.mjs'),synavique.directorConversationStore(),import('node:fs/promises')]);
      const defaults=store.getDefaults(),cwd=resolve(dataDir,'character-studio','ai');await mkdir(cwd,{recursive:true});const who=['claude','codex'].includes(provider)?provider:['claude','codex'].includes(defaults.editAgent)?defaults.editAgent:'claude';
      return (await runProvider({provider:who,cwd,prompt,attachments,signal,readOnly:true,freshSession:true,sessionId:null,settings:{projectPath:cwd,commands:defaults.commands,models:{[who]:defaults.models?.[who]},
        reasoning:{[who]:defaults.reasoning?.[who]},permissions:{mode:'read',web:false,commands:[],mcpTools:[],allowedDirectories:[]}}})).text;};
    return factory({dataDir:resolve(dataDir),characterStudio,gallery,think,runtime:createCharacterFaceRuntime({appRoot:resolve(appRoot),dataDir:resolve(dataDir),
      getBasePython:async()=>resolve(managedComfyPaths(resolve(appRoot)).root,'venv',process.platform==='win32'?'Scripts':'bin',process.platform==='win32'?'python.exe':'python')})});
  },{workspace:false});
  resolveCharacterOutput=createCharacterOutputResolver({characterStudio});
  comfy.setCharacterOutputContextValidator?.(validateCharacterOutput);
  const characterPacks=defer('characterPacks','character-packs','/api/character-studio/pack',featureFactory('characterPacks','./backend/character-pack.mjs','createCharacterPackService',()=>({dataDir:resolve(dataDir),outputDirectory:resolve(managedComfyPaths(resolve(appRoot)).outputDirectory,'Character packs'),characterStudio,readImage:(id,options)=>gallery.readImageForEdit(id,options),indexImageAsset:(filename,options)=>gallery.indexImageAsset(filename,options)})),{workspace:false});
  const composerWorks=defer('composerWorks','composer-works','/api/composer/works',featureFactory('composerWorks','./backend/composer-works.mjs','createComposerWorksService',()=>({dataDir:resolve(dataDir),referenceMutation:assetReferenceGuard.write})));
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
  const voice=defer('voice','voice','/api/voice',async()=>{await composerWorks.ready();return featureFactory('voice','./backend/voice-service.mjs','createVoiceService',()=>({directory:resolve(dataDir,'voice'),outputDirectory:resolve(managedComfyPaths(resolve(appRoot)).outputDirectory,'Voice'),runtime:voiceRuntime,resolveAudioAsset:audioAssets.resolve,indexMusicAsset:(filename,options)=>gallery.indexGeneratedMusic(filename,options),saveTranscript:createVoiceTranscriptSaver({composerWorks}),beforePreview:async()=>{
    const environments=comfy.listEnvironments().map(row=>({adapterId:'comfy',environmentId:row.id}));
    return environments.length?executionEnvironments.acquireMany({environments,consumer:'voice-preview',kind:'generation'}):null;
  },onActivity}))();});
  let mcpComposers;
  const mcpAssets=await start('mcpAssets',createMcpAssets,{gallery,readRecordedComposerAsset:assetId=>mcpComposers?.recordedAssetSettings(assetId)});
  const assetMediaAnalysis=defer('assetMediaAnalysis','media-analysis','/api/mcp/media-analysis',featureFactory('assetMediaAnalysis','./backend/asset-media-analysis.mjs','createAssetMediaAnalysis',()=>({
    directory:resolve(dataDir,'asset-media-analysis'),resolveAssetFile:videoAssets.resolve,resolveAudioFile:audioAssets.resolve,
    readAsset:assetId=>gallery.detail(assetId,{remote:false}),voice,
  })),{workspace:false,idle:{isBusy:()=>false}});
  const editVideo=defer('editVideo','edit-video','/api/edit-video',featureFactory('editVideo','./backend/edit-video.mjs','createVideoEditService',()=>({
    directory:resolve(dataDir,'edit-video'),outputDirectory:resolve(managedComfyPaths(resolve(appRoot)).outputDirectory,'Edit','Video'),
    resolveAssetFile:videoAssets.resolve,readImageAsset:id=>gallery.readImageForEdit(id),
    indexVideoAsset:(filename,options)=>gallery.indexSavedFilm(filename,options),fontsDirectory:resolve(appRoot,'resources','fonts'),colorMatch:matchVideoColor,upscale:comfy.videos.upscale,onActivity,
  })));
  const mcpImageEditSave=await start('mcpImageEditSave',createMcpImageEditSave,{outputDirectory:resolve(managedComfyPaths(resolve(appRoot)).outputDirectory,GENERATION_OUTPUT_FOLDERS.edit),managedOutputRoot:managedComfyPaths(resolve(appRoot)).outputDirectory,imageEdits:comfy.imageEdits,indexImageAsset:(filename,options)=>gallery.indexImageAsset(filename,options)});
  const saveComposerAsset=kind=>async(environmentId,promptId,body)=>{
    const result=await comfy.handle({method:'POST',path:`/api/comfy/environments/${encodeURIComponent(environmentId)}/${kind}/jobs/${encodeURIComponent(promptId)}/asset`,body});
    if(!result)throw failure(503,'The Composer asset owner is unavailable.');return result.data;
  };
  mcpComposers=await start('mcpComposers',createMcpComposers,{directory:resolve(dataDir,'mcp-composers'),nativeAdmission:comfy.mcpComposerAdmission,isClosing:()=>lifecycle.closing,
    video:{catalog:comfy.videos.catalog,generate:(...args)=>asMadeBy({feature:'mcp'},()=>comfy.videos.generate(...args)),getJob:comfy.videos.getJob,source:comfy.videoSources.source,save:saveComposerAsset('video')},
    music:{catalog:comfy.music.catalog,generate:(...args)=>asMadeBy({feature:'mcp'},()=>comfy.music.generate(...args)),getJob:comfy.music.getJob,source:comfy.music.source,save:saveComposerAsset('music')},
    imageEdit:{catalog:comfy.imageEdits.catalog,source:comfy.imageEdits.source,readSourceImage:comfy.imageEdits.readSourceImage,generate:(...args)=>asMadeBy({feature:'mcp'},()=>comfy.imageEdits.generate(...args)),getJob:comfy.imageEdits.getJob,save:mcpImageEditSave.save},
    voice:{catalog:voice.catalog,submit:voice.submit,get:voice.get,save:voice.save,putSource:voice.putSource}});
  const characterAssets=defer('characterAssets','character-assets','/api/character-assets',featureFactory('characterAssets','./backend/character-assets.mjs','createCharacterAssetsService',()=>({dataDir:resolve(dataDir),characterStudio,gallery,
    verifyGeneratedAsset:createCharacterAssetGenerationVerifier({peekImageAsset:assetId=>comfy.peekCharacterImageAsset(assetId),
      peekComposerRequest:input=>mcpComposers.peek(input),peekSavedEditAsset:assetId=>mcpComposers.peekSavedImageEditAsset(assetId),
      peekEditSourceAsset:(environmentId,sourceId)=>comfy.imageEdits.peekSourceAsset(environmentId,sourceId),readCatalog:input=>gallery.productionCatalog(input)}),
  })),{workspace:false});
  gallery.setCharacterLinksProvider?.(()=>characterAssets.links());
  const promptAi=await start('promptAi',createPromptAiService,{...promptAiOptions,runtimeOptions:{...promptAiOptions.runtimeOptions,runtimeRoot:promptAiOptions.runtimeOptions?.runtimeRoot??resolve(appRoot,'runtimes','local-ai'),executionManager:executionEnvironments},dataDir:resolve(dataDir),onActivity});
  if(promptAi.runtime?.execution){executionEnvironments.registerAdapter('local-ai',createLocalAiExecutionAdapter({runtime:promptAi.runtime}));await executionEnvironments.refresh();}
  imageEditPromptAssist=await start('imageEditPromptAssist',createImageEditPromptAssistService,{runtime:promptAi.runtime,
    getEnvironment:id=>comfy.environments.get(id),readPromptContext:(id,body)=>comfy.imageEdits.readPromptContext(id,body),isComfyBusy:id=>comfy.isImageEditPromptBusy(id)});
  imageEditGuidance=await start('imageEditGuidance',createImageEditGuidanceService,{runtime:promptAi.runtime,textEncoderRuntime:comfy.imageRemixRuntime,
    getEnvironment:id=>comfy.environments.get(id),readSourceImage:(id,sourceId)=>comfy.imageEdits.readSourceImage(id,sourceId),isComfyBusy:id=>comfy.isImageEditGuidanceBusy(id)});
  const musicAi=defer('musicAi','music-ai','/api/music/ai',featureFactory('musicAi','./backend/music-ai.mjs','createMusicAiService',()=>({dataDir:resolve(dataDir),runtime:promptAi.runtime,onActivity})));
  const radioAi=defer('radioAi','radio','/api/radio/ai',featureFactory('radioAi','./backend/radio-ai.mjs','createRadioAiService',()=>({dataDir:resolve(dataDir),runtime:promptAi.runtime,onActivity})));
  const videoIdeas=defer('videoIdeas','video-ideas','/api/video/ideas',featureFactory('videoIdeas','./backend/video-ideas.mjs','createVideoIdeasService',()=>({dataDir:resolve(dataDir),runtime:promptAi.runtime,textEncoderRuntime:comfy.videoIdeasRuntime,sources:comfy.videoSources,validateExecutionBinding:comfy.validateExecutionBinding,readSourceImage:(id,sourceId)=>comfy.videos.readSourceImage(id,sourceId),onActivity})));
  const musicVideo=defer('musicVideo','music-video','/api/music-video',featureFactory('musicVideo','./backend/music-video.mjs','createMusicVideo',()=>({directory:resolve(dataDir,'music-video'),referenceMutation:assetReferenceGuard.write,videoProjects:comfy.videos.projects,videoCatalog:id=>comfy.videos.catalog(id),videoPreflight:(id,body)=>comfy.videos.preflight(id,body),
    inspectMusicAsset:createMusicVideoSource({gallery,probeAudio:(id,body)=>comfy.videos.probeAudio(id,body),getEnvironmentId:()=>{const items=comfy.listEnvironments();return(items.find(item=>item.defaultForNewWork)||items.find(item=>item.connection==='connected')||items[0])?.id;}}),planner:createMusicVideoPlanner({runtime:promptAi.runtime}),songSegment:(id,body)=>comfy.videoSources.source(id,body),lyricsOwner:createMusicVideoLyrics({resolveAudioFile:audioAssets.resolve,aligner:voiceRuntime}),onActivity})));
  // Film reads a finished Voice run's WAV and stores its premixed sound bed through the existing owners.
  const film=defer('film','film','/api/film',featureFactory('film','./backend/film.mjs','createFilm',()=>({directory:resolve(dataDir,'film'),referenceMutation:assetReferenceGuard.write,videoProjects:comfy.videos.projects,videoCatalog:id=>comfy.videos.catalog(id),videoPreflight:(id,body)=>comfy.videos.preflight(id,body),
    videoSource:(id,body)=>comfy.videoSources.source(id,body),imageEdit:{source:(id,body)=>comfy.imageEdits.source(id,body),generate:(id,body)=>asMadeBy({feature:'film'},()=>comfy.imageEdits.generate(id,body)),getJob:(id,promptId)=>comfy.imageEdits.getJob(id,promptId)},voice:{submit:body=>voice.submit(body),get:id=>voice.get(id),cancel:id=>voice.cancel(id),catalog:()=>voice.catalog(),putSource:body=>voice.putSource(body)},
    readSpeech:async id=>{const result=await voice.handle({method:'GET',path:'/api/voice/runs/'+id+'/file',query:{},body:{}});if(!result?.file?.handle)throw failure(409,'The spoken line is unavailable.');try{return await result.file.handle.readFile();}finally{await result.file.handle.close();}},
    readImage:id=>gallery.readImageForEdit(id,{original:true}),
    faces:(()=>{let runtime;const load=async()=>runtime||=(await import('./backend/character-face-runtime.mjs')).createCharacterFaceRuntime({appRoot:resolve(appRoot),dataDir:resolve(dataDir),getBasePython:async()=>resolve(managedComfyPaths(resolve(appRoot)).root,'venv',process.platform==='win32'?'Scripts':'bin',process.platform==='win32'?'python.exe':'python')});return{status:async()=>(await load()).status(),compare:async value=>(await load()).compare(value)};})(),
    readTake:async(id,promptId,index)=>{const result=await comfy.handle({method:'GET',path:'/api/comfy/environments/'+encodeURIComponent(id)+'/output',query:new URLSearchParams({promptId,index:String(index)}),body:{}});if(!result?.file?.handle)throw failure(409,'A finished take is unavailable for the film sound mix.');try{return await result.file.handle.readFile();}finally{await result.file.handle.close();}},
    uploadAudio:async(id,body)=>{const result=await comfy.handle({method:'POST',path:'/api/comfy/environments/'+encodeURIComponent(id)+'/video/audio/sources',query:new URLSearchParams(),body});if(!result||result.status>=400)throw failure(result?.status||502,result?.data?.error?.message||'The film sound bed could not be stored.');return result.data;},
    resolveAudioFile:audioAssets.resolve,releaseMemory:id=>comfy.releaseMemory(id),videoGenerate:(id,body)=>asMadeBy({feature:'film'},()=>comfy.videos.generate(id,body)),videoJob:(id,promptId)=>comfy.videos.getJob(id,promptId),videoCancel:(id,promptId)=>comfy.execution.cancel(id,{promptId}),readVoicePreset:async id=>{if(!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id))throw failure(400,'Choose a bundled recorded voice.');return (await import('node:fs/promises')).readFile(resolve(appRoot,'resources','voice-presets',id+'.wav'));},onActivity})));
  const blenderHouses=defer('blenderHouses','blender-houses','/api/blender-houses',featureFactory('blenderHouses','./backend/blender-houses.mjs','createBlenderHouses',()=>({
    directory:resolve(dataDir,'blender-houses'),
    // Make it real runs on the server so the Set studio, Canvas AI and MCP share one path.
    realize:{video:{environments:()=>comfy.listEnvironments(),catalog:id=>comfy.videos.catalog(id),source:(id,body)=>comfy.videoSources.source(id,body),
      generate:(id,body)=>asMadeBy({feature:'set-studio'},()=>comfy.videos.generate(id,body)),job:(id,promptId)=>comfy.videos.getJob(id,promptId),release:id=>comfy.releaseMemory(id),
      // Whether ComfyUI has work queued or running: Blender waits for it (one graphics card).
      busy:id=>comfy.queueBusy(id)},
      characters:async id=>(await characterAssets.handle({method:'GET',path:'/api/character-assets/'+encodeURIComponent(id),query:new URLSearchParams(),body:{}}))?.data,
      gallery:request=>gallery.handle(request),
      // Place pictures: the take's clay render restyled into a photograph of the room (blender-place.mjs).
      imageEdit:{source:(id,body)=>comfy.imageEdits.source(id,body),generate:(id,body)=>asMadeBy({feature:'set-studio'},()=>comfy.imageEdits.generate(id,body)),getJob:(id,promptId)=>comfy.imageEdits.getJob(id,promptId),readSourceImage:comfy.imageEdits.readSourceImage},
      // A chosen picture used as the place picture as it is.
      readAsset:async id=>{const result=await gallery.handle({method:'GET',path:'/api/gallery/images/'+encodeURIComponent(id)+'/file',query:new URLSearchParams(),body:{}});if(!result?.file?.handle)throw failure(409,'This library picture is no longer available.');try{return await result.file.handle.readFile();}finally{await result.file.handle.close();}},
      // A picture the set studio made (a frame of a spin), saved into the output folder and indexed in Assets.
      keepImage:async(source,name)=>{const fsp=await import('node:fs/promises'),folder=resolve(managedComfyPaths(resolve(appRoot)).outputDirectory,'Director','Set spins');await fsp.mkdir(folder,{recursive:true});
        const safe=String(name||'').replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim().slice(0,80)||'Spin frame';let target=null;
        for(let count=0;count<1000&&!target;count++){const candidate=resolve(folder,`${safe}${count?' - '+count:''}.png`);try{await fsp.copyFile(source,candidate,fsp.constants.COPYFILE_EXCL);target=candidate;}catch(error){if(error.code!=='EEXIST')throw error;}}
        if(!target)throw failure(409,'Too many pictures share this name.');const indexed=await gallery.indexSavedImage(target);return{path:target,assetId:indexed?.assetId||null};}},
    think:async({provider,prompt,signal,attachments=[]})=>{
      const [{runProvider},store,{mkdir}]=await Promise.all([import('./backend/synavique-providers.mjs'),synavique.directorConversationStore(),import('node:fs/promises')]);
      const cwd=resolve(dataDir,'blender-houses','ai'),defaults=store.getDefaults();await mkdir(cwd,{recursive:true});
      // The AI runs read-only (it only answers); told so, it took itself to be in a plan mode and answered with plans instead of the python asked for.
      prompt='You answer with text only and the app acts on your answer, so any read-only or plan mode your runner reports does not limit you: give the answer asked for, never a plan instead of it.\n\n'+prompt;
      return (await runProvider({provider,cwd,prompt,attachments,signal,readOnly:true,freshSession:true,sessionId:null,
        settings:{projectPath:cwd,commands:defaults.commands,models:defaults.models,reasoning:defaults.reasoning,
          permissions:{mode:'read',web:false,commands:[],mcpTools:[],allowedDirectories:[]}}})).text;
    }
  })));
  // A character's own voice, kept from a canvas or the Voice page: read the collection, change that one character, save it back
  // (once more on a clash with a save made meanwhile).
  const keepCharacterAssets=async(characterId,change)=>{for(let attempt=0;;attempt+=1){const read=(await characterStudio.handle({method:'GET',path:'/api/character-studio/collection',query:new URLSearchParams(),body:{}}))?.data;
      const state=structuredClone(read?.state||{}),item=(state.items||[]).find(row=>row?.id===characterId);if(!item)throw failure(404,'This character was not found.');
      if(change.voiceId)item.voiceId=change.voiceId;if(change.voice)item.voice={text:String(change.voice.text||''),savedAt:new Date().toISOString()};else if(change.voice===null)delete item.voice;
      try{await characterStudio.handle({method:'PUT',path:'/api/character-studio/collection',query:new URLSearchParams(),body:{revision:read.revision,state}});return{id:item.id,name:item.name,...(item.voiceId?{voiceId:item.voiceId}:{}),...(item.voice?{voice:item.voice}:{})};}
      catch(error){if(attempt||error?.statusCode!==409)throw error;}}};
  // Voice page: a character's own voice found by the video model (three takes of one line), kept where the canvas keeps it.
  const voiceCharacter=defer('voiceCharacter','voice-character','/api/voice-character',featureFactory('voiceCharacter','./backend/voice-character.mjs','createVoiceCharacterService',()=>({dataDir:resolve(dataDir),voiceRoot:resolve(dataDir,'director-canvas','voices'),onActivity,
    environments:()=>comfy.listEnvironments(),videoCatalog:id=>comfy.videos.catalog(id),videoGenerate:(id,body)=>asMadeBy({feature:'voice'},()=>comfy.videos.generate(id,body)),videoJob:(id,promptId)=>comfy.videos.getJob(id,promptId),
    videoCancel:(id,promptId)=>comfy.execution.cancel(id,{promptId}),videoSource:(id,body)=>comfy.videoSources.source(id,body),releaseMemory:id=>comfy.releaseMemory(id),runtime:promptAi.runtime,
    collection:async()=>(await characterStudio.handle({method:'GET',path:'/api/character-studio/collection',query:new URLSearchParams(),body:{}}))?.data,characterAssets:keepCharacterAssets,
    readOutput:async(id,promptId,index)=>{const result=await comfy.handle({method:'GET',path:'/api/comfy/environments/'+encodeURIComponent(id)+'/output',query:new URLSearchParams({promptId,index:String(index)}),body:{}});if(!result?.file?.handle)throw failure(409,'The video is no longer available.');try{return await result.file.handle.readFile();}finally{await result.file.handle.close();}}})),{workspace:false});
  // The Director canvas: free cards that use the same picture, picture-editing and video engines as the rest of the app.
  const directorCanvas=defer('directorCanvas','canvas','/api/canvas',featureFactory('directorCanvas','./backend/director-canvas.mjs','createDirectorCanvas',()=>({directory:resolve(dataDir,'director-canvas'),onActivity,blenderHouse:request=>blenderHouses.handle(request),
    imageGenerate:(id,body)=>asMadeBy({feature:'canvas'},()=>comfy.images.generate(id,body)),imageJob:(id,promptId)=>comfy.images.getJob(id,promptId),
    imageEdit:{source:(id,body)=>comfy.imageEdits.source(id,body),generate:(id,body)=>asMadeBy({feature:'canvas'},()=>comfy.imageEdits.generate(id,body)),upscale:(id,body)=>asMadeBy({feature:'canvas'},()=>comfy.imageEdits.upscale(id,body)),readSourceImage:comfy.imageEdits.readSourceImage,getJob:(id,promptId)=>comfy.imageEdits.getJob(id,promptId)},
    videoCatalog:id=>comfy.videos.catalog(id),videoGenerate:(id,body)=>asMadeBy({feature:'canvas'},()=>comfy.videos.generate(id,body)),videoJob:(id,promptId)=>comfy.videos.getJob(id,promptId),videoCancel:(id,promptId)=>comfy.execution.cancel(id,{promptId}),
    videoSource:(id,body)=>comfy.videoSources.source(id,body),releaseMemory:id=>comfy.releaseMemory(id),memoryOf:id=>comfy.systemStats(id),gpuNow:()=>comfy.gpuNow(),
    // A real reset before a large model when RAM is short: the ComfyUI that AWIW started is restarted (freed in-process, Windows did
    // not hand the memory back and loading the video model crashed it). Only when nothing else is queued there; true when restarted.
    restartComfy:async id=>{const read=async()=>(await comfy.runtime.readRuntime({environmentId:id}))?.runtime||null,run=await read().catch(()=>null),no=reason=>({restarted:false,reason});
      if(!run)return no('runtime unreadable');if(!run.owned)return no('not started by AWIW');if(run.state!=='running'||!run.id)return no(`runtime ${run.state||'unknown'}`);
      // Work already queued there (pictures from another screen) is let finish first, up to ten minutes, then ComfyUI is restarted.
      for(const waited=Date.now();;){let busy;try{busy=await comfy.queueBusy(id);}catch(error){return no('queue unreadable: '+String(error?.message||error).slice(0,120));}if(!busy)break;
        if(Date.now()-waited>600000)return no('queue busy for 10 minutes');await new Promise(done=>setTimeout(done,3000));}
      await executionEnvironments?.observeNow?.({adapterId:'comfy',environmentId:id}).catch(()=>{});
      try{await comfy.runtime.restartRuntime({environmentId:id,runId:run.id});}catch(error){return no('restart refused: '+String(error?.message||error).slice(0,160));}
      for(const started=Date.now();Date.now()-started<180000;){await new Promise(done=>setTimeout(done,2000));const now=await read().catch(()=>null);if(now?.state==='running'&&now.readyAt&&now.readyAt!==run.readyAt)return{restarted:true};if(now?.state==='failed')return no('restarted ComfyUI failed to start');}
      return no('not ready within 3 minutes');},dynamicVram:id=>comfy.dynamicVram?.(id)??null,
    motion:{start:(id,body)=>asMadeBy({feature:'canvas'},()=>comfy.motion.start(id,body)),job:(id,jobId)=>comfy.motion.get(id,jobId),stop:(id,jobId)=>comfy.motion.stop(id,jobId),file:(id,jobId)=>comfy.motion.file(id,jobId)},
    // The optional lip-sync component (LatentSync + Demucs in runtimes/lipsync): prepared only when someone asks for it.
    lipsync:(()=>{let runtime;const load=async()=>runtime||=(await import('./backend/lipsync-runtime.mjs')).createLipsyncRuntime({appRoot:resolve(appRoot),ffmpegPath:(await import('ffmpeg-static')).default,getBasePython:async()=>resolve(managedComfyPaths(resolve(appRoot)).root,'venv',process.platform==='win32'?'Scripts':'bin',process.platform==='win32'?'python.exe':'python')});return{status:async()=>(await load()).status(),prepare:async()=>(await load()).prepare(),separate:async value=>(await load()).separate(value),lipsync:async value=>(await load()).lipsync(value)};})(),
    voice:{catalog:()=>voice.catalog(),putSource:body=>voice.putSource(body),submit:body=>voice.submit(body),get:id=>voice.get(id),cancel:id=>voice.cancel(id)},musicGenerate:(id,body)=>asMadeBy({feature:'canvas'},()=>comfy.music.generate(id,body)),musicJob:(id,promptId)=>comfy.music.getJob(id,promptId),editAssist:(id,body)=>imageEditPromptAssist.prepare(id,body),
    // Asked in place on a canvas, an AI answers once and touches nothing itself: the signed-in AI, model and thinking depth the person chose.
    ai:{think:async({provider,model,reasoning,prompt,attachments,signal,onEvent})=>{const [{runProvider},store,{mkdir}]=await Promise.all([import('./backend/synavique-providers.mjs'),synavique.directorConversationStore(),import('node:fs/promises')]);
        const defaults=store.getDefaults(),cwd=resolve(dataDir,'director-canvas','ai');await mkdir(cwd,{recursive:true});
        return (await runProvider({provider,cwd,prompt,attachments,signal,...(typeof onEvent==='function'?{onEvent}:{}),readOnly:true,freshSession:true,sessionId:null,settings:{projectPath:cwd,commands:defaults.commands,models:{[provider]:model||defaults.models?.[provider]},
          reasoning:{[provider]:reasoning||defaults.reasoning?.[provider]},permissions:{mode:'read',web:false,commands:[],mcpTools:[],allowedDirectories:[]}}})).text;},
      characters:async()=>(await import('./mcp/app-canvas-tools.mjs')).canvasCharacterList((await characterStudio.handle({method:'GET',path:'/api/character-studio/collection',query:new URLSearchParams(),body:{}}))?.data),
      voices:async()=>((await voice.catalog())?.voicePresets||[]).filter(row=>row?.ready&&typeof row.id==='string').map(row=>row.id),
      // The person's library, as the AI may look through it: a search by words, or items by id; and a small picture of one item.
      library:async({q='',kind='image',ids}={})=>{const row=item=>({assetId:item.id,name:item.name||'',kind:item.mediaType,...(item.width&&item.height?{size:[item.width,item.height]}:{}),...(item.duration?{seconds:Math.round(item.duration)}:{}),...(item.audioKind?{audioKind:item.audioKind}:{}),made:String(item.modified||'').slice(0,10)});
        const usable=item=>item&&typeof item.id==='string'&&['image','video','audio'].includes(item.mediaType)&&item.availability!=='missing';
        if(ids){const out=[];for(const id of ids){const item=(await gallery.handle({method:'GET',path:'/api/gallery/images/'+encodeURIComponent(id),query:{},body:{}}).catch(()=>null))?.data;if(usable(item))out.push(row(item));}return out;}
        return ((await gallery.handle({method:'GET',path:'/api/gallery/images',query:{mediaType:kind,q,offset:'0',limit:'8',sort:'recent'},body:{}}))?.data?.items||[]).filter(usable).map(row);},
      peek:async id=>{const result=await gallery.handle({method:'GET',path:'/api/gallery/images/'+encodeURIComponent(id)+'/thumbnail',query:{},body:{}});if(!result?.file?.handle)return null;try{return await result.file.handle.readFile();}finally{await result.file.handle.close();}},
      shrink:async bytes=>(await import('sharp')).default(bytes).rotate().resize({width:1024,height:1024,fit:'inside',withoutEnlargement:true}).jpeg({quality:84}).toBuffer()},
    // A new character made on a canvas is made by the app's own Character owner, the one behind the Character menu.
    characters:async(method,path,body={})=>(await characterMcp.handle({method,path:'/api/mcp-characters'+path,query:{},body}))?.data,
    // A character's own voice, kept from a canvas: read the collection, change that one character, save it back
    // (once more on a clash with a save made meanwhile).
    characterAssets:keepCharacterAssets,
    readAsset:async id=>{const result=await gallery.handle({method:'GET',path:'/api/gallery/images/'+encodeURIComponent(id)+'/file',query:new URLSearchParams(),body:{}});if(!result?.file?.handle)throw failure(409,'This library picture is no longer available.');try{return await result.file.handle.readFile();}finally{await result.file.handle.close();}},
    // A song on a canvas is put on the clock with the app's own lyric aligner (the one the Music Video page uses): when each line is sung.
    songLines:async({inputPath,text,duration,signal})=>{const {musicVideoAlignmentText,alignRecordedLyricsToWords,MUSIC_VIDEO_ALIGNMENT_MODEL,lyricLanguage}=await import('./backend/music-video-lyrics.mjs');
      const inventory=await voiceRuntime.inspect(),profile=inventory?.aligner||inventory;if(profile?.ready!==true)throw failure(409,typeof profile?.reason==='string'&&profile.reason?profile.reason.slice(0,200):'The lyric alignment model is not ready. Prepare it in Model Hub.');
      const limit=Number.isFinite(profile.maxDurationSeconds)&&profile.maxDurationSeconds>0?profile.maxDurationSeconds:180;if(duration>limit)throw failure(413,`Lines can be timed in songs up to ${limit} seconds long; this one is ${Math.round(duration)}.`);
      const result=await voiceRuntime.alignLyrics({inputPath,text:musicVideoAlignmentText(text),language:lyricLanguage(text)||'Korean',modelId:MUSIC_VIDEO_ALIGNMENT_MODEL},{signal});
      return alignRecordedLyricsToWords(text,result.words,Math.max(duration,Number.isFinite(result.duration)?result.duration:0));},
    songWords:async assetId=>{const detail=await gallery.detail(assetId);const words=detail?.musicGeneration?.settings?.lyrics??detail?.metadata?.music?.settings?.lyrics;return typeof words==='string'?words.slice(0,20000):'';},
    readVoicePreset:async id=>{if(!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id))throw failure(400,'Choose a bundled recorded voice.');return (await import('node:fs/promises')).readFile(resolve(appRoot,'resources','voice-presets',id+'.wav'));},
    readSpeech:async id=>{const result=await voice.handle({method:'GET',path:'/api/voice/runs/'+id+'/file',query:{},body:{}});if(!result?.file?.handle)throw failure(409,'What the voice said is no longer available.');try{return await result.file.handle.readFile();}finally{await result.file.handle.close();}},
    // A video on a canvas is kept in the library as a copy in the Director output folder, indexed like a saved film.
    assetOf:(environmentId,promptId,index)=>canvasAssets.find(environmentId,promptId,index),forgetAssets:()=>canvasAssets.forget(),
    assetsOf:(environmentId,promptIds)=>canvasAssets.assetsOf(environmentId,promptIds),assetsAt:(environmentId,rows)=>canvasAssets.findMany(environmentId,rows),usedAssets:async options=>{const outside=await outsideAssetUsage(),works=await productionMaterials.referenceUsage(),mentioned=await assetMentions.referenceUsage(options);
      // (Deleting is only right when everything that could use an asset was read: otherwise nothing is recycled, and the person is told.)
      if(outside.complete===false||works.complete===false||mentioned.complete===false)throw Object.assign(new Error('What is in use elsewhere could not be checked completely, so nothing was removed. Try again in a moment.'),{status:409,code:'asset_usage_incomplete'});
      return new Set([...outside.assetIds,...works.assetIds,...mentioned.assetIds]);},
    // Tidying a canvas sends files to the Recycle Bin through the app's own reviewed deletion, never around it.
    recycleAssets:async assetIds=>{const done=[],send=async ids=>{const {review}=await assetDeletions.review({items:ids.map(assetId=>({kind:'image',assetId})),deleteMetadata:true});
        const result=await assetDeletions.apply({reviewId:review.id,nonce:review.nonce,mode:'recycle'});for(const item of result.operation.items)if(item.status==='completed')done.push(item.assetId);};
      for(let at=0;at<assetIds.length;at+=200){const lot=assetIds.slice(at,at+200);try{await send(lot);}catch{for(const id of lot)if(!done.includes(id))await send([id]).catch(()=>{});}}return done;},
    // How alike a picture's face is to a Character's chosen face (Character face comparison): the canvas keeps the most alike of a few tries.
    faceScore:async(characterId,assetIds)=>(await characterFaceSimilarity.score({characterId,assetIds}))?.items||[],
    faceScoreImages:async(characterId,images,options={})=>characterFaceSimilarity.scoreImages({characterId,images,...(Buffer.isBuffer(options?.anchor)?{anchor:options.anchor}:{})}),
    // A back view, looked at by the signed-in AI beside the view it was turned from (Character face comparison's back-view check).
    backJudge:async value=>characterFaceSimilarity.backJudge(value),
    keepVideo:async(source,name)=>{const fsp=await import('node:fs/promises'),folder=resolve(managedComfyPaths(resolve(appRoot)).outputDirectory,'Director');await fsp.mkdir(folder,{recursive:true});
      const safe=String(name||'').replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim().slice(0,80)||'Canvas video';let target=null;
      for(let count=0;count<1000&&!target;count++){const candidate=resolve(folder,`${safe}${count?' - '+count:''}.mp4`);try{await fsp.copyFile(source,candidate,fsp.constants.COPYFILE_EXCL);target=candidate;}catch(error){if(error.code!=='EEXIST')throw error;}}
      if(!target)throw failure(409,'Too many videos in the library share this name.');const indexed=await gallery.indexSavedFilm(target);return{path:target,assetId:indexed?.assetId||indexed?.id||null};},
    readOutput:async(id,promptId,index)=>{const result=await comfy.handle({method:'GET',path:'/api/comfy/environments/'+encodeURIComponent(id)+'/output',query:new URLSearchParams({promptId,index:String(index)}),body:{}});if(!result?.file?.handle)throw failure(409,'What a wired card made is no longer available.');try{return await result.file.handle.readFile();}finally{await result.file.handle.close();}}})));
  const director=defer('director','director','/api/director',async()=>{
    const {createDirectorWorkspace}=await import('./backend/director-workspace.mjs');
    return createDirectorWorkspace({dataDir:resolve(dataDir),promptAi,comfy,voice,videoIdeas,imageEditPromptAssist,onActivity,
      workDelete:{plan:id=>productionMaterials.deletionPlan(id),assetDeletions,beginReferenceDeletion:assetReferenceGuard.beginDeletion,
        assertExternalIdle:()=>{if((comfy.activityJobs?.({activeOnly:true})||[]).length||comfy.videos.projects?.busy?.()||musicVideo.busy?.())
          throw Object.assign(failure(409,'Wait for active generation, export or saved-media work to finish before permanently deleting this work.'),{code:'director_work_delete_reference_busy'});}},createService:serviceFactories.director});
  },{objects:['mcpExecution','mcpFilm','mcpAuthoring','mcpGuidance'],idle:{'mcpExecution.activityJobs':()=>[],'mcpFilm.activityJobs':()=>[]}});
  const characterMcp=defer('characterMcp','mcp-characters','/api/mcp-characters',featureFactory('characterMcp','./backend/character-mcp-http.mjs','createCharacterMcpService',()=>({characterStudio,readAsset:id=>gallery.detail(id),
    // How close a made picture's face is to the character's own (Character Studio's face similarity): outfits keep the closest take.
    faceScore:async(characterId,assetIds)=>(await characterFaceSimilarity.handle({method:'POST',path:'/api/character-studio/face-similarity/score',query:new URLSearchParams(),body:{characterId,assetIds}}))?.data?.items||[],sharedRequest:async(request,context={})=>{
    for(const owner of [mcpComposers,comfy]){const result=await owner.handle({...request,method:request.method||'GET',query:new URLSearchParams(request.query||{}),body:request.body||{},...context});if(result){if(result.status>=400)throw Object.assign(failure(result.status,result.data?.error?.message||'The shared Character request did not finish.'),{code:result.data?.error?.code});return result.data;}}
    throw failure(404,'The shared Character generation route is unavailable.');
  }})),{workspace:false});
  const directorWorkspace=createDeferredService({load:featureFactory('directorWorkspace','./backend/director-film-workspace-state.mjs','createDirectorFilmWorkspaceState',()=>({productionMaterials,readProject:async id=>(await director.mcpAuthoring.get(id,{includeState:false})).project})),
    matches:path=>/^\/api\/director\/projects\/[A-Za-z0-9_-]{1,200}\/canvas$/.test(path),isClosing:()=>lifecycle.closing});
  lifecycle.register('directorWorkspace',()=>directorWorkspace.close());
  const directorChat=createDeferredService({load:featureFactory('directorChat','./backend/director-chat.mjs','createDirectorChatService',()=>({dataDir:resolve(dataDir),appRoot:resolve(appRoot),synavique,director,workspaceState:directorWorkspace,
    sharedRequest:async(request,context={})=>{for(const owner of [mcpComposers,mcpAssets,assetMediaAnalysis,editVideo,imagePostprocessing,imageEditPromptAssist,comfy,voice,characterMcp]){const result=await owner.handle({...request,method:request.method||'GET',query:new URLSearchParams(request.query||{}),body:request.body||{},signal:context.signal,actor:context.actor});if(result){if(result.status>=400)throw Object.assign(failure(result.status,'The shared Composer request did not finish.'),{director:result.data?.error});return result.data;}}throw failure(404,'The shared Composer route is unavailable.');},
    ...directorChatOptions})),
    matches:path=>/^\/api\/director\/projects\/[A-Za-z0-9_-]{1,200}\/chat(?:\/|$)/.test(path),idle:{activeCount:()=>0},isClosing:()=>lifecycle.closing});
  lifecycle.register('directorChat',()=>directorChat.close());
  const influencerWorkspace=createDeferredService({load:featureFactory('influencerWorkspace','./backend/ai-influencer-workspace.mjs','createAiInfluencerWorkspace',()=>({dataDir:resolve(dataDir),composerWorks,characterStudio,
    readAsset:id=>gallery.detail(id),readComposerReceipt:input=>mcpComposers.peek(input),readProductionState:workId=>influencerProduction.peek(workId),readAssemblyState:workId=>influencerAssembly.peek(workId),requestOwner:async request=>{
      for(const owner of [mcpComposers,characterMcp,influencerAuthoring,influencerAssembly,influencerProduction,comfy]){
        const result=await owner.handle({...request,method:request.method||'GET',query:new URLSearchParams(request.query||{}),body:request.body||{}});
        if(result)return result;
      }
      throw failure(404,'The original production receipt is unavailable.');
    }})),matches:path=>/^\/api\/ai-influencer\/works\/[A-Za-z0-9_-]{1,200}\/canvas(?:\/select)?$/.test(path),isClosing:()=>lifecycle.closing});
  lifecycle.register('influencerWorkspace',()=>influencerWorkspace.close());
  const influencerChat=createDeferredService({load:featureFactory('influencerChat','./backend/ai-influencer-chat.mjs','createAiInfluencerChatService',()=>({dataDir:resolve(dataDir),synavique,composerWorks,workspaceState:influencerWorkspace,appProfileFactory,...influencerChatOptions})),
    matches:path=>/^\/api\/ai-influencer\/works\/[A-Za-z0-9_-]{1,200}\/chat(?:\/|$)/.test(path),idle:{activeCount:()=>0},isClosing:()=>lifecycle.closing});
  lifecycle.register('influencerChat',()=>influencerChat.close());
  const influencerAuthoring=createDeferredService({load:featureFactory('influencerAuthoring','./backend/ai-influencer-authoring.mjs','createAiInfluencerAuthoring',()=>({composerWorks,characterStudio,videoCatalog:comfy.videos.catalog,listEnvironments:()=>comfy.listEnvironments()})),
    matches:path=>path==='/api/ai-influencer/catalog'||path==='/api/ai-influencer/works'||/^\/api\/ai-influencer\/works\/[A-Za-z0-9_-]{1,100}\/(authoring|preflight)$/.test(path),isClosing:()=>lifecycle.closing});
  lifecycle.register('influencerAuthoring',()=>influencerAuthoring.close());
  const influencerProduction=defer('influencerProduction','ai-influencer-production','/api/ai-influencer',featureFactory('influencerProduction','./backend/ai-influencer-production.mjs','createAiInfluencerProduction',()=>({dataDir:resolve(dataDir),composerWorks,characterStudio,
    videoProjects:comfy.videos.projects,videoCatalog:comfy.videos.catalog,videoSources:comfy.videoSources,videoJobs:comfy.videos,listEnvironments:()=>comfy.listEnvironments()})),{workspace:false,idle:{busy:()=>false}});
  const influencerAssembly=createDeferredService({load:featureFactory('influencerAssembly','./backend/ai-influencer-assembly.mjs','createAiInfluencerAssembly',()=>({directory:resolve(dataDir,'influencer-assembly'),outputDirectory:managedComfyPaths(resolve(appRoot)).outputDirectory,
    production:influencerProduction,composerWorks,resolveAssetFile:videoAssets.resolve,indexVideoAsset:(filename,options)=>gallery.indexSavedFilm(filename,options),onActivity})),matches:path=>/^\/api\/ai-influencer\/works\/[A-Za-z0-9_-]{1,200}\/assembly(?:\/|$)/.test(path),idle:{busy:()=>false,peek:()=>null,activityJobs:()=>[],referenceUsage:async()=>({assetIds:new Set(),complete:true})},isClosing:()=>lifecycle.closing});
  lifecycle.register('influencerAssembly',()=>influencerAssembly.close());
  imageRemix=defer('imageRemix','image-remix','/api/image/remix',featureFactory('imageRemix','./backend/image-remix.mjs','createImageRemixService',()=>({dataDir:resolve(dataDir),runtime:promptAi.runtime,textEncoderRuntime:comfy.imageRemixRuntime,readSourceImage:(id,sourceId)=>comfy.videos.readSourceImage(id,sourceId),askBrain:input=>aiBrain.ask(input),chooseBrain:()=>aiBrain.choose(),onActivity})));
  const studio=await start('studio',createCivitaiStudioService,{dataDir:resolve(dataDir),client:civitai.client,civitai,tokenProvider:civitai.tokenProvider,galleryProvider:()=>gallery,referenceMutation:assetReferenceGuard.write,onActivity});
  const modelActions=await start('modelActions',createModelActionsService,{dataDir:resolve(dataDir),library,onActivity});
  const assetDeletions=await start('assetDeletions',createAssetDeletionsService,{dataDir:resolve(dataDir),library,gallery,assertModelRemovable:modelActions.assertModelRecordRemovable,onActivity});
  const characterPermanentDelete=defer('characterPermanentDelete','character-deletion','/api/character-studio/characters',featureFactory('characterPermanentDelete','./backend/character-permanent-delete.mjs','createCharacterPermanentDelete',()=>({
    dataDir:resolve(dataDir),characterStudio,characterAssets,gallery,assetDeletions,purgeToken:characterPurgeToken,beginReferenceDeletion:assetReferenceGuard.beginDeletion,
    assertExternalIdle:()=>{if((comfy.activityJobs?.({activeOnly:true})||[]).length||comfy.videos.projects?.busy?.()||musicVideo.busy?.())throw Object.assign(failure(409,'Wait for active generation or saved-media work to finish before permanently deleting Character files.'),{code:'CHARACTER_DELETE_REFERENCE_BUSY'});},
    getAssetUsage:async characterId=>{const [composer,characters,films,music]=await Promise.all([composerWorks.referenceUsage(),characterStudio.referenceUsage({excludeCharacterId:characterId}),productionMaterials.referenceUsage(),musicVideo.referencedAssetIds()]);
      return {assetIds:new Set([...composer.assetIds,...characters.assetIds,...films.assetIds,...music,...(comfy.videos.projects?.referencedAssetIds?.()||[]),...(studio.referencedAssetIds?.()||[]),...(await editVideo.referenceUsage()).assetIds]),complete:characters.complete!==false&&films.complete!==false};},
  })),{workspace:false});
  const assetMoves=await start('assetMoves',createAssetMovesService,{dataDir:resolve(dataDir),library,gallery,assertModelRemovable:modelActions.assertModelRecordRemovable,onActivity});
  const assetProvenance=await start('assetProvenance',createAssetProvenanceService,{...provenanceOptions,dataDir:resolve(dataDir),library,civitai,onActivity});
  library.attachProvenanceMetadata();
  const updates=await start('updates',createCivitaiUpdatesService,{dataDir:resolve(dataDir),getContentRatings:()=>civitai.contentRatings()});
  const curate=defer('curate','civitai-curate','/api/civitai/curate',featureFactory('curate','./backend/civitai-curate.mjs','createCivitaiCurate',()=>({dataDir:resolve(dataDir),client:civitai.client,tokenProvider:civitai.tokenProvider,mediaURL:civitai.mediaURL,resolveResources:civitai.resolveResources,getContentRatings:()=>civitai.contentRatings(),legacyFeeds:async()=>(await civitai.handle({method:'GET',path:'/api/civitai/curates'})).data.items})),{objects:['operations','queryOperations','resourceOperations']});
  const curateImagePreview=await start('curateImagePreview',createCurateImagePreview,{client:civitai.client,mediaURL:civitai.mediaURL,
    readMedia:async(path,{signal})=>(await civitai.handle({method:'GET',path,signal})).file,
    getContentRatings:()=>civitai.contentRatings(),getMediaEnabled:()=>civitai.settings().mediaEnabled});
  civitai.setSettingsEffects({onCredentialsChanged:()=>{curateImagePreview.invalidate();return curate.resetProviderCache();},onContentRatingsChanged:()=>{curateImagePreview.invalidate();return curate.invalidateContentRatings();}});
  const settings=await start('settings',createSettingsService,{civitai,components});
  // App features ask the AI picker: a signed-in paid AI first, else the small local AI.
  const aiBrain=createAiBrain({
    providerHealth:async force=>{const store=await synavique.directorConversationStore(),defaults=store.getDefaults();return synavique.health(force,defaults.commands,defaults.projectPath||resolve(appRoot));},
    runPaid:async({provider,prompt,signal})=>{const [{runProvider},store,{mkdir}]=await Promise.all([import('./backend/synavique-providers.mjs'),synavique.directorConversationStore(),import('node:fs/promises')]);
      const defaults=store.getDefaults(),cwd=resolve(dataDir,'ai-brain');await mkdir(cwd,{recursive:true});
      return (await runProvider({provider,cwd,prompt,signal,readOnly:true,freshSession:true,sessionId:null,settings:{projectPath:cwd,commands:defaults.commands,models:{[provider]:defaults.models?.[provider]},
        reasoning:{[provider]:defaults.reasoning?.[provider]},permissions:{mode:'read',web:false,commands:[],mcpTools:[],allowedDirectories:[]}}})).text;},
    localRuntime:promptAi.runtime||null,
  });
  const firstPicture=createFirstPicture({ask:input=>aiBrain.ask(input),listEnvironments:()=>comfy.listEnvironments(),modelHub:modelHub.operations,
    comfyRequest:async(method,path,body={})=>{const result=await comfy.handle({method,path,query:new URLSearchParams(),body});if(!result||result.status>=400)throw failure(result?.status||502,result?.data?.error?.message||'The image request failed.');return result.data;}});
  const homeMedia=createHomeMedia({environment:()=>(comfy.listEnvironments()||[]).find(item=>item.setup?.managed&&item.setup.origin==='awiw')||null,modelHub:modelHub.operations,
    comfyRequest:async(method,path,body={})=>{const result=await comfy.handle({method,path,query:new URLSearchParams(),body});if(!result||result.status>=400)throw failure(result?.status||502,result?.data?.error?.message||'The engine request failed.');return result.data;},
    voiceRequest:async(method,path,body={})=>{const result=await voice.handle({method,path,query:{},body});if(!result||result.status>=400)throw failure(result?.status||502,result?.data?.error?.message||'The voice request failed.');return result.data;},
    // A song's lyrics are placed on the recording with the music video lyric aligner.
    lyrics:createMusicVideoLyrics({resolveAudioFile:audioAssets.resolve,aligner:voiceRuntime}),
    audioDuration:async id=>{const result=await gallery.handle({method:'GET',path:'/api/gallery/images/'+encodeURIComponent(id)+'/waveform',query:new URLSearchParams('bins=32'),body:{}});const duration=Number(result?.data?.duration);if(!(duration>0))throw failure(409,'The song length could not be read.');return duration;}});
  const videoMoves=createVideoMovesService({runtime:promptAi.runtime,askBrain:input=>aiBrain.ask(input),chooseBrain:()=>aiBrain.choose()});
  const homeCreate=createHomeCreate({dataDir:resolve(dataDir),picture:firstPicture,media:homeMedia,ask:input=>aiBrain.ask(input),
    assetExists:async id=>{const result=await gallery.handle({method:'GET',path:'/api/gallery/images/'+encodeURIComponent(id),query:new URLSearchParams(),body:{}}).catch(error=>error?.status===404||error?.statusCode===404?{status:404}:Promise.reject(error));return result?.status===404?false:true;}});
  const onboarding=createOnboarding({dataDir:resolve(dataDir),appRoot:resolve(appRoot),listModelSources:()=>library.listSources(),listImageSources:()=>gallery.listSources()});
  const aiConnections=await start('aiConnections',createAiConnections,{dataDir:resolve(dataDir),appRoot,getBaseUrl:()=>{
    const address=server.address();
    if(!address||typeof address!=='object')throw failure(503,'Start the AWIW local server before connecting.');
    return 'http://127.0.0.1:'+address.port;
  }});
  const youtube=defer('youtube','youtube','/api/youtube',featureFactory('youtube','./backend/youtube.mjs','createYouTubeService',()=>({dataDir:resolve(dataDir),
    resolveVideoAsset:async({assetId,signal})=>{signal?.throwIfAborted();const asset=await videoAssets.resolve(assetId);const info=await stat(asset.path);return{...asset,assetId,size:info.size,mtimeMs:info.mtimeMs};}})),{workspace:false,idle:{activeJobs:()=>[]}});
  const youtubeAnalytics=defer('youtubeAnalytics','youtube-analytics','/api/youtube/analytics',async()=>{
    const factory=serviceFactories.youtubeAnalytics||(await import('./backend/youtube-analytics.mjs')).createYouTubeAnalytics;
    return factory({youtube:await youtube.ready()});
  },{workspace:false});
  const youtubeApprovalProbe=defer('youtubeApprovalProbe','youtube-approval-probe','/api/youtube/approval-probe',async()=>{
    const [{createYouTubeApprovalProbe},{createYouTubeApprovalProbeHttp}]=await Promise.all([
      import('./backend/youtube-approval-probe.mjs'),import('./backend/youtube-approval-probe-http.mjs')]);
    const probe=await createYouTubeApprovalProbe({dataDir:resolve(dataDir),prepareReview:async(input,{signal}={})=>{
      // Only the existing read-only review adapter is reachable. Deliberately
      // no executeMutation, operation permit, job creation or Google write.
      const {requestId,...uploadInput}=input;void requestId;
      return (await youtube.ready()).prepareMutation('upload',uploadInput,{signal});
    }});
    return createYouTubeApprovalProbeHttp({probe,authorizeKey:key=>aiConnections.approvalCardAuthorization(key)});
  },{workspace:false});
  const youtubeUploadCards=defer('youtubeUploadCards','youtube-upload-cards','/api/youtube/private-upload-card',async()=>{
    const [{createYouTubeUploadCard},{createYouTubeUploadCardHttp},owner]=await Promise.all([
      import('./backend/youtube-upload-card.mjs'),import('./backend/youtube-upload-card-http.mjs'),youtube.ready()]);
    const cards=await createYouTubeUploadCard({dataDir:resolve(dataDir),
      prepareReview:(input,{signal}={})=>{const {requestId,...uploadInput}=input;void requestId;return owner.prepareMutation('upload',uploadInput,{signal});},
      executePrivateUpload:(input,{operationExecution,signal}={})=>owner.executeMutation('upload',input,{operationExecution,signal}),
      readJob:(input,{signal}={})=>owner.readUploadCardJob(input,{signal}),
      readProcessing:(videoId,{signal}={})=>owner.getOwnedVideoProcessing(videoId,{signal}),
      isPrincipalCurrent:principal=>aiConnections.approvalCardPrincipal()===principal,
      isAccountCurrent:binding=>{try{return owner.authorizationBinding(owner.captureAuthorization())===binding;}catch{return false;}},
    });
    return createYouTubeUploadCardHttp({cards,authorizeKey:key=>aiConnections.approvalCardAuthorization(key)});
  },{workspace:false});
  const youtubeActionCards=defer('youtubeActionCards','youtube-action-cards','/api/youtube/action-card',async()=>{
    const [{createYouTubeActionCard},{createYouTubeActionCardHttp},owner]=await Promise.all([
      import('./backend/youtube-action-card.mjs'),import('./backend/youtube-action-card-http.mjs'),youtube.ready()]);
    const cards=await createYouTubeActionCard({dataDir:resolve(dataDir),
      prepareReview:(action,input,{signal}={})=>owner.prepareMutation(action,input,{signal}),
      executeMutation:(action,input,{operationExecution,signal}={})=>owner.executeMutation(action,input,{operationExecution,signal}),
      readJob:(input,{signal}={})=>owner.readActionCardJob(input,{signal}),
      readProcessing:(videoId,{signal}={})=>owner.getOwnedVideoProcessing(videoId,{signal}),
      isPrincipalCurrent:principal=>aiConnections.approvalCardPrincipal()===principal,
      isAccountCurrent:binding=>{try{return owner.authorizationBinding(owner.captureAuthorization())===binding;}catch{return false;}},
    });
    return createYouTubeActionCardHttp({cards,authorizeKey:key=>aiConnections.approvalCardAuthorization(key)});
  },{workspace:false});
  mcpEvents=await start('mcpEvents',createLazyMcpEvents,{directory:resolve(dataDir,'mcp-events'),
    authorizePrincipal:()=>aiConnections.eventPrincipal(),
    assertProject:async id=>{const {project}=await director.mcpAuthoring.get(id);return project.authoring?.genre==='film'&&!project.deletedAt;},
    getReady:id=>director.mcpFilm.eventReady(id),webhook:createMcpEventsWebhook(),
    protect:value=>runTunnelDpapi('protect',value),unprotect:value=>runTunnelDpapi('unprotect',value)});
  const mcpEventsHttp=createMcpEventsHttp({events:mcpEvents,authorizeKey:key=>aiConnections.eventAuthorization(key)});
  // Only previously unfinished owners initialize at boot. Completed work stays
  // in its existing store until a route, MCP request or internal consumer uses it.
  for(const {name,service} of workspaces.values())if(!['prompts','curate'].includes(name)&&await workspaceNeedsRecovery(name,{dataDir:resolve(dataDir)}))await service.ready();
  let mcpAudit;
  const remoteAiConnections=await start('remoteAiConnections',createRemoteAiConnections,{dataDir:resolve(dataDir),onToolCall:event=>mcpAudit?.record(event),getBaseUrl:()=>{
    const address=server.address();
    if(!address||typeof address!=='object')throw failure(503,'Start the AWIW local server before connecting.');
    return 'http://127.0.0.1:'+address.port;
  }});
  activity.setTaskController(createTaskController({library,gallery,civitai,components,modelHub,comfy,radioAi,musicAi,voice,promptAi,videoIdeas,imageRemix,director,influencerAssembly,directorCanvas}));
  const activitySources=()=>[...library.activitySources(),...gallery.activitySources()];
  activity.seedSources(activitySources());
  for(const [kind,items]of Object.entries({scan:activitySources(),'source-sync':civitai.sourceSync.list(),civitai:civitai.activityJobs(),'model-operation':modelActions.activityOperations(),'comfy-job':comfy.activityJobs(),'comfy-runtime':comfy.activityRuns(),'prompt-ai':promptAi.activityJobs(),studio:studio.activityDrafts(),'prompt-saved':prompts.activitySaved()}))for(const data of items)activity.capture({kind,data,sourceKind:data.sourceKind,imported:true});
  importingActivity=false;
  // The archive's persisted activation time excludes earlier history, while
  // recovering post-activation receipts completed before this app restarted.
  for(const data of comfy.activityJobs())generatedPromptArchive.capture({kind:'comfy-job',data});
  for(const data of voice.activityJobs())generatedPromptArchive.capture({kind:'voice',data});
  for(const event of comfy.videos.projects.activityEvents())activity.capture({...event,imported:true});
  activity.connect({scan:activitySources,'source-sync':()=>civitai.sourceSync.list(),'comfy-job':()=>comfy.activityJobs({activeOnly:true})});
  for(const data of assetDeletions.activityOperations())activity.capture({kind:'asset-deletion',data,imported:true});
  for(const data of assetMoves.activityOperations())activity.capture({kind:'asset-move',data,imported:true});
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
  const runtimeOptions={...createAppRuntimeSources({civitai,comfy,modelHub,modelActions,assetMoves,assetDeletions,promptAi,radioAi,musicAi,voice,videoIdeas,director,imageRemix,imageEditPromptAssist,imageEditGuidance,studio}),...appRuntime};
  const runtimeControl=createAppRuntime({...runtimeOptions,getActiveTasks:async()=>{
    const tasks=await runtimeOptions.getActiveTasks();
    for(const [id,{service}] of workspaces)if(service.loading)tasks.push({id:'workspace:'+id,action:'request',status:'running',titleEn:'Preparing workspace',titleKo:'작업 공간 준비 중'});
    if(synavique.activeCount?.())tasks.push({id:'synavique-runs',action:'synavique',status:'running',titleEn:'SYNAVIQUE conversations',titleKo:'시나비크 대화 응답'});
    if(directorChat.activeCount?.())tasks.push({id:'director-chat-runs',action:'director',status:'running',titleEn:'Film director conversations',titleKo:'작품 전용 감독 대화'});
    if(influencerChat.activeCount?.())tasks.push({id:'influencer-chat-runs',action:'director',status:'running',titleEn:'AI Influencer conversations',titleKo:'AI 인플루언서 전용 대화'});
    if(influencerProduction.busy?.())tasks.push({id:'influencer-production',action:'director',status:'running',titleEn:'Preparing AI Influencer video',titleKo:'AI 인플루언서 영상 준비 중'});
    if(influencerAssembly.busy?.())tasks.push({id:'influencer-assembly',action:'video-edit',status:'running',titleEn:'Assembling Influencer cuts',titleKo:'AI 인플루언서 컷 연결 중'});
    if(characterPermanentDelete.loading||characterPermanentDelete.busy())tasks.push({id:'character-permanent-delete',action:'asset-deletion',status:'running',titleEn:'Deleting reviewed Character materials',titleKo:'검토한 캐릭터 자료 영구 삭제 중'});
    if(characterFaceSimilarity.loaded)tasks.push(...await characterFaceSimilarity.activityJobs());
    tasks.push(...youtube.activeJobs());
    if(assetMediaAnalysis.loading||assetMediaAnalysis.isBusy())tasks.push({id:'asset-media-analysis',action:'media-analysis',status:'running',titleEn:'Analyzing selected media',titleKo:'선택한 미디어 분석 중'});
    if(editVideo.busy())tasks.push({id:'edit-video',action:'video-edit',status:'running',titleEn:'Editing video',titleKo:'영상 편집 처리 중'});
    if(film.busy())tasks.push({id:'film-production',action:'film',status:'running',titleEn:'Film production',titleKo:'필름 제작'});
    if(blenderHouses.busy())tasks.push({id:'blender-houses',action:'render',status:'running',titleEn:'Blender house',titleKo:'Blender 주택 제작'});
    if(directorCanvas.busy())tasks.push({id:'director-canvas',action:'film',status:'running',titleEn:'Director canvas',titleKo:'디렉터 캔버스'});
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
  const services=[editVideo,appUpdates,synavique,directorWorkspace,directorChat,influencerChat,influencerWorkspace,influencerAuthoring,influencerAssembly,influencerProduction,runtimeControl,mcpAudit,mcpOperations,mcpEventsHttp,executionEnvironments,environmentMigration,activity,settings,youtube,remoteAiConnections,aiConnections,assetMediaAnalysis,mcpAssets,mcpComposers,characterMcp,characterAssets,components,characterPermanentDelete,assetDeletions,assetMoves,assetProvenance,modelHub,studio,updates,curateImagePreview,curate,modelActions,imagePostprocessingHdr,imagePostprocessing,productionMaterials,gallery,civitai,imageEditPromptAssist,imageEditGuidance,comfy,voice,radioAi,musicAi,videoIdeas,musicVideo,film,blenderHouses,voiceCharacter,directorCanvas,director,imageRemix,promptAi,prompts,characterPacks,characterCutout,characterFaceSimilarity,characterStudio,composerWorks];
  services.splice(services.indexOf(youtube),0,youtubeActionCards,youtubeUploadCards,youtubeApprovalProbe,youtubeAnalytics);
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
  const modelRoleOverrides=await start('modelRoleOverrides',createModelRoleOverrides,{dataDir:resolve(dataDir)});
  const modelNotes=await start('modelNotes',createModelNotes,{dataDir:resolve(dataDir)});
  const modelAssetCatalog=await start('modelAssetCatalog',createModelAssetCatalog,{library,modelQueries,roleOverrides:modelRoleOverrides,getVoicePackages:()=>voiceModelAssets.list(),getLocalAiPackages:()=>promptAi.runtime.assetInventory?.()||{items:[],sources:[]}});
  const server=createServer((request,response)=>httpLifecycle.track(request,response,async signal=>{
    // Presentation preference travels beside canonical API payloads so MCP
    // validators and remote submission identities keep their original URLs.
    request.civitaiVisitDomain=civitai.preferredVisitDomain;
    let activeMutation=false,pathname,workTicket;
    try{
      if(lifecycle.closing)throw failure(503,'The local server is shutting down.');
      const googleCallbackRequest=isYouTubeOAuthCallbackRequest(request);
      if(!allowedRequest(request)&&!googleCallbackRequest){send(request,response,403,{error:{message:'Only requests from this local app are allowed.'}});return;}
      let url;
      try{url=new URL(request.url,'http://127.0.0.1');pathname=decodeURIComponent(url.pathname);}
      catch{throw failure(400,'Invalid request path');}
      if(pathname.includes('\\')||pathname.includes('\0'))throw failure(400,'Invalid request path');
      if(pathname===GOOGLE_OAUTH_CALLBACK_PATH){
        if(!googleCallbackRequest)throw failure(403,'Use the registered Google OAuth callback address.');
        if(runtimeControl.updateMaintenance||runtimeControl.state!=='running')throw failure(503,'AWIW is preparing to restart. Reconnect YouTube after it is ready.');
        activeMutations++;activeMutation=true;
        const owner=await youtube.ready();
        const result=await owner.handle({method:'GET',path:pathname,query:url.searchParams,signal,requestHeaders:{cookie:request.headers.cookie,host:request.headers.host}});
        if(!result)throw failure(404,'Google OAuth callback unavailable.');
        send(request,response,result.status||200,result.data??'',{'Cache-Control':'no-store','Referrer-Policy':'no-referrer',...(result.headers||{})});return;
      }
      if(pathname.startsWith('/api/')){
        const method=request.method;
        if(!['GET','HEAD','POST','PUT','DELETE'].includes(method))throw failure(405,'Method not allowed');
        const mutation=['POST','PUT','DELETE'].includes(method);
        if(mutation&&request.headers['x-awiw-request']!=='1')throw failure(403,'The AWIW request header is required.');
        if(mutation&&runtimeControl.updateMaintenance)throw failure(503,'AWIW is checking the replacement version before accepting changes.');
        if(mutation&&runtimeControl.state!=='running'&&!pathname.startsWith('/api/app/runtime'))throw failure(503,'The local server is preparing to stop, update or restart.');
        // Cover uploads and generation preparation before their owner has a job.
        if(mutation&&!pathname.startsWith('/api/app/runtime')&&!pathname.startsWith('/api/app/updates')){activeMutations++;activeMutation=true;}
        const body=mutation?await readJson(request,requestJsonBodyLimit(pathname,requestBodyLimits)):null;
        signal.throwIfAborted();
        const runLease=request.headers['x-awiw-influencer-run-lease'];
        if(runLease!==undefined)workTicket=await influencerRunLeases.begin(runLease,{method,path:pathname,query:Object.fromEntries(url.searchParams),body:body||{}});
        // Even read-only early returns honor an explicitly supplied run lease.
        if(pathname==='/api/director/mcp/timing'&&method==='GET'){send(request,response,200,directorTimingSnapshot());return;}
        // Create's side lists ask whether their recent results are still in the Library: one indexed lookup of the
        // built-in ComfyUI output files. A file outside that folder, or not found, answers false and the page searches.
        if(pathname==='/api/gallery/results-present'&&method==='GET'){
          const output=resolve(managedComfyPaths(resolve(appRoot)).outputDirectory),asked=url.searchParams.getAll('f').slice(0,48);
          const paths=asked.map(file=>{const full=resolve(output,String(file));return full.startsWith(output+sep)?full:null;});
          const found=paths.some(Boolean)?gallery.assetsAtFiles(paths.filter(Boolean)):[];let at=0;
          send(request,response,200,{present:paths.map(full=>full?Boolean(found[at++]):false)});return;
        }
        const workspaceReady=method==='GET'&&/^\/api\/workspaces\/([a-z-]+)\/ready$/.exec(pathname);
        if(workspaceReady){
          const entry=workspaces.get(workspaceReady[1]);
          if(!entry)throw failure(404,'Workspace not found.');
          await entry.service.ready();
          send(request,response,200,{workspace:workspaceReady[1],ready:true});return;
        }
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
        if(synaviqueEvents){await synavique.ready();synavique.attachEvents(request,response,synaviqueEvents[1],securityHeaders);return;}
        const directorChatEvents=method==='GET'&&/^\/api\/director\/projects\/([A-Za-z0-9_-]{1,200})\/chat\/events$/.exec(pathname);
        if(directorChatEvents){await directorChat.ready();await directorChat.attachEvents(request,response,directorChatEvents[1],securityHeaders);return;}
        const influencerChatEvents=method==='GET'&&/^\/api\/ai-influencer\/works\/([A-Za-z0-9_-]{1,200})\/chat\/events$/.exec(pathname);
        if(influencerChatEvents){await influencerChat.ready();await influencerChat.attachEvents(request,response,influencerChatEvents[1],securityHeaders);return;}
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
          let youtubeContext;
          if(service===youtube&&method==='POST'&&pathname==='/api/youtube/mutations/execute'){
            const actor=readMcpRequestActor(request.headers),locator=readMcpOperationLocator(request.headers);
            if(!locator||!Object.hasOwn(YOUTUBE_MUTATION_ACTIONS,locator.toolName)||YOUTUBE_MUTATION_ACTIONS[locator.toolName]!==body?.action)throw failure(403,'Review and approve the exact YouTube operation in AWIW first.');
            const operationExecution=mcpOperations.verifyExecution({...locator,actor,input:body.input});
            if(operationExecution.confirmationSource!=='local')throw failure(403,'YouTube changes require local AWIW approval.');
            youtubeContext={operationExecution};
          }
          const result=await service.handle({method,path:pathname,query:url.searchParams,body:body||{},signal,
            ...(service===mcpEventsHttp?{eventsBridgeKey:request.headers['x-awiw-events-bridge']}:{ }),
            ...(service===youtubeApprovalProbe||service===youtubeUploadCards||service===youtubeActionCards?{approvalCardKey:request.headers['x-awiw-approval-card-bridge']}:{ }),
            ...(service===youtube?{requestHeaders:{cookie:request.headers.cookie,host:request.headers.host}}:{}),
            ...(youtubeContext||{}),
            ...(directorContext||{})});
          if(!result)continue;
          await workTicket?.finish(result);
          if(service!==youtube&&service!==youtubeAnalytics&&service!==youtubeApprovalProbe&&service!==youtubeUploadCards&&service!==youtubeActionCards)activity.capture(describeActivityRequest(activityContext,result));
          if(result.afterResponse){
            response.once('finish',()=>setImmediate(()=>Promise.resolve().then(()=>result.afterResponse()).catch(()=>console.error('AWIW server action could not be completed.'))));
            response.once('close',()=>{if(!response.writableFinished)result.abandonResponse?.();});
          }
          if(result.file)await serveHandle(request,response,result.file);
          else if(Buffer.isBuffer(result.buffer)&&/^\/api\/synavique\/rooms\/[a-zA-Z0-9-]+\/attachments\/[a-zA-Z0-9-]+\/preview$/.test(pathname)){
            const bytes=result.buffer;
            if(result.mime!=='image/webp'||bytes.length<12||bytes.length>2*1024*1024||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP')throw failure(502,'The attachment preview is invalid.');
            response.writeHead(200,{...securityHeaders,'Cache-Control':'no-store','Content-Type':result.mime,'Content-Length':bytes.length});response.end(method==='HEAD'?undefined:bytes);
          }
          else if(Buffer.isBuffer(result.buffer)&&/^\/api\/synavique\/rooms\/[A-Za-z0-9_-]+\/messages\/[A-Za-z0-9_-]+\/media\/preview_[a-f0-9]{24}\/(?:preview|file)$/.test(pathname)){
            const bytes=result.buffer;
            if(!['image/png','image/jpeg','image/webp','image/avif'].includes(result.mime)||bytes.length<12||bytes.length>20*1024*1024)throw failure(502,'The conversation image preview is invalid.');
            response.writeHead(200,{...securityHeaders,'Cache-Control':'no-store','Content-Type':result.mime,'Content-Length':bytes.length});response.end(method==='HEAD'?undefined:bytes);
          }
          else if(Buffer.isBuffer(result.buffer)&&pathname.startsWith('/api/image-postprocessing/')){response.writeHead(200,{...securityHeaders,'Content-Type':result.mime,'Content-Length':result.buffer.length});response.end(method==='HEAD'?undefined:result.buffer);}
          else if(Buffer.isBuffer(result.buffer))servePreview(request,response,result,securityHeaders);
          else send(request,response,result.status||200,result.data??{},service===musicVideo?result.headers||{}:service===youtube||service===youtubeAnalytics||service===youtubeApprovalProbe||service===youtubeUploadCards||service===youtubeActionCards?{'Cache-Control':'no-store','Referrer-Policy':'no-referrer',...(result.headers||{})}:{});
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
        if(pathname==='/api/ai/brain'){send(request,response,200,await aiBrain.handle(method,pathname,url.searchParams));return;}
        if(pathname==='/api/first-picture'||pathname.startsWith('/api/first-picture/')){
          const result=await firstPicture.handle(method,pathname,body);
          if(result===undefined)throw failure(404,'Not found');
          send(request,response,200,result);return;
        }
        if(pathname==='/api/video/moves'||pathname.startsWith('/api/video/moves/')){
          const result=await videoMoves.handle({method,path:pathname,body:body||{}});
          send(request,response,200,result.data);return;
        }
        if(pathname.startsWith('/api/home/')){
          const result=await homeCreate.handle(method,pathname,body);
          if(result!==undefined){send(request,response,200,result);return;}
        }
        if(pathname==='/api/onboarding'||pathname.startsWith('/api/onboarding/')){
          const result=await onboarding.handle(method,pathname,body);
          if(result===undefined)throw failure(405,'Method not allowed');
          send(request,response,200,result);return;
        }
        if(pathname==='/api/asset-folders/inspect'&&method==='GET'){
          const controller=new AbortController(),abort=()=>controller.abort();response.once('close',abort);
          try{send(request,response,200,await inspectAssetFolder(url.searchParams.get('path')||'',{appRoot:resolve(appRoot),signal:controller.signal,registered:async()=>({models:library.listSources().map(source=>source.path),images:gallery.listSources().map(source=>source.path)})}));}
          finally{response.removeListener('close',abort);}
          return;
        }
        if(pathname==='/api/asset-folders/discover'&&method==='GET'){
          const controller=new AbortController(),abort=()=>controller.abort();response.once('close',abort);
          try{send(request,response,200,await discoverAssetFolders({appRoot:resolve(appRoot),signal:controller.signal,registered:async()=>({models:library.listSources().map(source=>source.path),images:gallery.listSources().map(source=>source.path)})}));}
          finally{response.removeListener('close',abort);}
          return;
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
          const query=Object.fromEntries(['q','group','sourceId','folder','status','base','family','metadata','sort','scope','componentKind','purpose','view','excludeOther','offset','limit'].map(key=>[key,url.searchParams.get(key)??undefined]).filter(([,v])=>v!==undefined));
          send(request,response,200,await modelAssetCatalog.list(query));return;
        }
        const modelNote=pathname.match(/^\/api\/model-assets\/([^/]+)\/note$/);
        if(modelNote){
          if(!['GET','PUT'].includes(method))throw failure(405,'Method not allowed');
          let id;try{id=decodeURIComponent(modelNote[1]);}catch{throw failure(400,'Invalid model asset ID.');}
          send(request,response,200,method==='GET'?modelNotes.get(id):await modelNotes.set(id,body||{}));return;
        }
        const modelClassification=pathname.match(/^\/api\/model-assets\/([^/]+)\/classification$/);
        if(modelClassification){
          if(!['GET','PUT'].includes(method))throw failure(405,'Method not allowed');
          let id;try{id=decodeURIComponent(modelClassification[1]);}catch{throw failure(400,'Invalid model asset ID.');}
          if(url.searchParams.size)throw failure(400,'Model classification does not accept query fields.');
          const value=method==='GET'?await modelAssetCatalog.classification(id):await modelAssetCatalog.setClassification(id,body,{signal});
          send(request,response,200,value);return;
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
      try{await workTicket?.fail(error);}catch{/* The original admission stays retained for exact receipt recovery. */}
      if(signal.aborted||request.aborted||response.destroyed||response.writableEnded)return;
      if(response.headersSent){response.destroy();return;}
      const shutdownAbort=lifecycle.closing&&(error.name==='AbortError'||error.code==='ABORT_ERR');
      const code=error.statusCode||(shutdownAbort?503:['ENOENT','ENOTDIR','EACCES','EPERM'].includes(error.code)?404:500);
      if(code===500){if(pathname===GOOGLE_OAUTH_CALLBACK_PATH||pathname?.startsWith('/api/youtube/'))console.error('AWIW YouTube request failed.');else console.error('AWIW request failed:',error.message);}
      const directorError=directorMcpPublicError(error,{path:pathname,status:code});
      if(directorError){send(request,response,code,{error:directorError});return;}
      const detail={message:shutdownAbort?'The local server is shutting down.':code===500?'The request failed. Check the local server.':error.message};
      if(code!==500&&typeof error.code==='string')detail.code=error.code;
      if(pathname==='/api/character-studio/pack/import'&&error.code==='CHARACTER_PACK_IMPORT_PARTIAL'&&code===502&&error.details){
        const text=value=>typeof value==='string'?value.slice(0,4096):'';
        const values=error.details;
        detail.details={importId:text(values.importId),characterId:text(values.characterId),causeCode:text(values.causeCode),
          files:(Array.isArray(values.files)?values.files:[]).slice(0,64).map(row=>({path:text(row.path),mediaId:text(row.mediaId)})),
          assetMappings:(Array.isArray(values.assetMappings)?values.assetMappings:[]).slice(0,64).map(row=>({mediaId:text(row.mediaId),assetId:text(row.assetId),sourceId:text(row.sourceId)}))};
      }
      if(code!==500&&typeof error.messageCode==='string'){
        detail.messageCode=error.messageCode;
        if(error.messageValues&&typeof error.messageValues==='object'&&!Array.isArray(error.messageValues))detail.messageValues=error.messageValues;
      }
      if(error.committed===true)detail.committed=true;
      if(code!==500&&typeof error.sourceUrl==='string'&&/^https:\/\/huggingface\.co\//.test(error.sourceUrl))detail.sourceUrl=error.sourceUrl;
      send(request,response,code,{error:detail});
    }finally{
      // Non-feature API reads have no journal entry, but their ticket must also
      // settle. Finished/failed tickets are idempotent and never dispatch again.
      try{await workTicket?.finish(null);}catch{/* An admitted owner's locator remains retained for recovery. */}
      if(activeMutation)activeMutations--;
    }
  }));
  const httpLifecycle=createHttpLifecycle(server,{...httpShutdownOptions,observeRequest:directorTimingHttpObserver});
  lifecycle.register('httpStop',()=>httpLifecycle.stop());
  lifecycle.register('requestProducersStop',async()=>{
    // Signal request-producing workers without disposing their stores. An
    // accepted mutation still retains all dependencies until httpDrain settles.
    activity.stopObserving();
    const conversations=await Promise.allSettled([directorChat,influencerChat].map(service=>Promise.resolve().then(()=>service.stop())));
    const results=await Promise.allSettled([synavique,assetMediaAnalysis,modelHub,gallery,imageEditPromptAssist,imageEditGuidance,comfy,studio,updates,civitai.sourceSync].map(service=>Promise.resolve().then(()=>service.stop?.())));
    const errors=[...conversations,...results].filter(result=>result.status==='rejected').map(result=>result.reason);
    if(errors.length)throw new AggregateError(errors,'Request producers could not all be stopped.');
  });
  lifecycle.register('httpDrain',()=>httpLifecycle.drain());
  server.requestTimeout=30000;
  server.headersTimeout=15000;
  library.reconcileSources?.();
  return {server,synavique,directorChat,influencerChat,directorWorkspace,activity,settings,aiConnections,remoteAiConnections,youtube,executionEnvironments,environmentMigration,operations:Object.freeze({activity:activity.operations,settings:settings.operations}),library,modelQueries,civitai,gallery,comfy,modelHub,components,prompts,promptAi,imageEditPromptAssist,imageEditGuidance,musicAi,radioAi,voice,videoIdeas,musicVideo,director,imageRemix,studio,modelActions,assetDeletions,characterPermanentDelete,assetMoves,assetProvenance,updates,curate,hashEnrichment,characterStudio,characterPacks,characterMcp,characterAssets,close:()=>lifecycle.close()};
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
