import {mkdir,readFile,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {setTimeout as wait} from 'node:timers/promises';
import {createAtomicStateStore} from './atomic-state-store.mjs';
import {newComposerEnvironment} from '../src/composer-execution-environment.js';
import {selectInfluencerReferences,buildInfluencerSettings,INFLUENCER_RECIPE_ID} from '../src/ai-influencer-settings.js';
import {prepareInfluencerProductionDraft} from './ai-influencer-mcp-contracts.mjs';
import { GENERATION_OUTPUT_FOLDERS, outputIdentitySegment } from './generation-output-folders.mjs';
import { characterVersionView } from '../src/character-studio-state.js';
import {getInfluencerCutPlan} from '../src/ai-influencer-cuts.js';
import {influencerCutId,flatInfluencerDraft,mutateInfluencerCutPlan} from './ai-influencer-cuts.mjs';
import {influencerIntentDigest} from './ai-influencer-intent.mjs';

const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const clone=value=>structuredClone(value);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const now=()=>new Date().toISOString();
const active=value=>['running','stopping'].includes(value?.status);
const pendingPhase=value=>['preparing','prepared','submitting','running','stopping','uncertain'].includes(value);
const fail=(statusCode,code,message)=>Object.assign(new Error(message),{statusCode,code:'INFLUENCER_'+code});
const MAX_REQUESTS=64,MAX_WORKS=256,MAX_BYTES=32*1024*1024;
const collectionPath='/api/composer/works/ai-influencer';
function nativeProgress(project){
  const run=project?.run,take=project?.scenes?.[0]?.candidates?.find(row=>row.promptId===run?.currentPromptId&&row.runId===run?.id),source=take?.progress;
  if(!plain(source))return null;
  const progress={};
  for(const key of ['completed','total','queueRemaining'])if(Number.isFinite(source[key])&&source[key]>=0)progress[key]=source[key];
  if(Number.isFinite(source.percent)&&source.percent>=0&&source.percent<=100){progress.percent=source.percent;progress.value=source.percent;}
  if(typeof source.status==='string')progress.status=source.status.slice(0,100);
  if(plain(source.node)){const node={};for(const key of ['value','max'])if(Number.isFinite(source.node[key])&&source.node[key]>=0)node[key]=source.node[key];for(const key of ['id','type','title'])if(typeof source.node[key]==='string')node[key]=source.node[key].slice(0,300);if(Object.keys(node).length)progress.node=node;}
  return Object.keys(progress).length?progress:null;
}

// The authoring work owns identity and choices. Its native video project owns
// execution, cancellation, immutable takes and saved media, in every client.
export async function createAiInfluencerProduction({dataDir,composerWorks,characterStudio,videoProjects,videoCatalog,videoSources,videoJobs,listEnvironments,storeFactory=createAtomicStateStore,batchPollMs=1000}={}){
  if(!composerWorks?.handle||!characterStudio?.get||!videoProjects?.createInfluencerVideo||!videoSources?.source||typeof videoCatalog!=='function'||typeof listEnvironments!=='function')throw new TypeError('Use the shared Character, work and native Video owners.');
  await mkdir(dataDir,{recursive:true});const filename=join(dataDir,'ai-influencer-production.json');
  let state={version:1,works:{}};
  try{
    const stat=await lstat(filename);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_BYTES)throw fail(503,'STORAGE_INVALID','Influencer production storage cannot be verified. Its file was preserved.');
    const value=JSON.parse(await readFile(filename,'utf8'));
    if(value?.version!==1||!plain(value.works)||Object.keys(value.works).length>MAX_WORKS)throw fail(503,'STORAGE_INVALID','Influencer production storage is invalid. Its file was preserved.');
    for(const [workId,row]of Object.entries(value.works)){
      if(!id(workId)||row?.workId!==workId||!Array.isArray(row.requests)||row.requests.length>MAX_REQUESTS||!Array.isArray(row.projects)||row.projects.some(item=>!id(item.environmentId)||!id(item.projectId)||item.cutId!==undefined&&!id(item.cutId))||row.requests.some(item=>!uuid(item.requestId)||!id(item.environmentId)||item.cutId!==undefined&&!id(item.cutId)||!plain(item.draft)||!Array.isArray(item.references)||!Array.isArray(item.sourceIds)))throw fail(503,'STORAGE_INVALID','Influencer production ownership is invalid. Its file was preserved.');
      if(row.selections!==undefined&&(!plain(row.selections)||Object.entries(row.selections).some(([cutId,selection])=>!id(cutId)||!plain(selection)||!id(selection.assetId)||!id(selection.projectId)||!id(selection.environmentId))))throw fail(503,'STORAGE_INVALID','The retained cut selections are invalid. Their original file was preserved.');
      if(row.batches!==undefined&&(!Array.isArray(row.batches)||row.batches.length>16||row.batches.some(item=>!plain(item)||!uuid(item.requestId)||!['queued','running','paused','complete','canceled'].includes(item.status)||!Array.isArray(item.cutIds)||!item.cutIds.length||item.cutIds.length>32||new Set(item.cutIds).size!==item.cutIds.length||item.cutIds.some(cutId=>!id(cutId))||!Array.isArray(item.expectedCuts)||item.expectedCuts.length!==item.cutIds.length||item.expectedCuts.some((cut,index)=>!plain(cut)||cut.id!==item.cutIds[index]||!(/^[a-f0-9]{64}$/).test(cut.draftDigest)||!(/^[a-f0-9]{64}$/).test(cut.referenceDigest))||!Number.isSafeInteger(item.position)||item.position<0||item.position>item.cutIds.length||item.currentCutId!=null&&!item.cutIds.includes(item.currentCutId)||item.currentRequestId!=null&&!uuid(item.currentRequestId))))throw fail(503,'STORAGE_INVALID','The retained remaining-cut queue is invalid. Its original file was preserved.');
    }
    state=value;
  }catch(error){if(error.code!=='ENOENT')throw error;}
  const store=storeFactory({path:filename,initialState:state}),workQueues=new Map(),controllers=new Map(),batchWorkers=new Map();let writes=Promise.resolve(),closed=false;
  const record=workId=>Object.hasOwn(state.works,workId)?state.works[workId]:undefined;
  const latest=workId=>record(workId)?.requests.at(-1);
  const latestForCut=(workId,cutId)=>record(workId)?.requests.filter(row=>influencerCutId(row)===cutId).at(-1);
  const selectionForCut=(row,cutId)=>row?.selections&&Object.hasOwn(row.selections,cutId)?row.selections[cutId]:cutId==='legacy'?row?.selection:null;
  const operation=(workId,requestId)=>record(workId)?.requests.find(row=>row.requestId===requestId);
  const batch=(workId,requestId)=>record(workId)?.batches?.find(row=>row.requestId===requestId);
  const batchView=(workId,requestId)=>{const value=requestId?batch(workId,requestId):record(workId)?.batches?.at(-1);if(!value)return null;const active=['queued','running'].includes(value.status)&&batchWorkers.get(workId)?.requestId===value.requestId;return {requestId:value.requestId,active,status:['queued','running'].includes(value.status)&&!active?'paused':value.status,cutIds:clone(value.cutIds),completed:value.position||0,total:value.cutIds.length,currentCutId:value.currentCutId||null,...(value.currentRequestId?{currentRequestId:value.currentRequestId}:{}),...(value.error?{error:value.error}:{})};};
  function commit(workId,update){
    const task=writes.then(async()=>{const next=clone(state);next.works[workId]=update(Object.hasOwn(next.works,workId)?next.works[workId]:{workId,projects:[],requests:[],selection:null});if(Object.keys(next.works).length>MAX_WORKS||Buffer.byteLength(JSON.stringify(next))>MAX_BYTES)throw fail(409,'LIMIT','The retained Influencer production history limit was reached. Existing history was preserved.');await store.save(next);state=next;return clone(next.works[workId]);});writes=task.catch(()=>{});return task;
  }
  const changeOperation=(workId,requestId,patch)=>commit(workId,row=>{const next=row.requests.find(item=>item.requestId===requestId);if(!next)throw fail(409,'REQUEST_MISSING','The retained production request is unavailable.');Object.assign(next,patch);return row;});
  function queue(workId,task){if(closed)throw fail(503,'CLOSED','Influencer production is closing.');const next=(workQueues.get(workId)||Promise.resolve()).then(task);workQueues.set(workId,next.catch(()=>{}));return next;}
  async function readWork(workId){
    if(!id(workId))throw fail(400,'WORK_INVALID','Choose an exact Influencer work.');
    const response=await composerWorks.handle({method:'GET',path:collectionPath}),collection=response?.data;
    const item=collection?.state?.items.find(row=>row.id===workId&&!row.deletedAt);
    if(!item||collection.state.tombstones?.some(row=>row.id===workId))throw fail(404,'WORK_UNAVAILABLE','This Influencer work was deleted or is unavailable. Its original media was preserved.');
    return {collection,item};
  }
  async function patchWork(workId,patch){
    for(let attempt=0;attempt<4;attempt++){
      const {collection,item}=await readWork(workId),next={...item.snapshot,...patch};
      if(isDeepStrictEqual(item.snapshot,next))return collection.revision;
      const state=clone(collection.state),target=state.items.find(row=>row.id===workId);target.snapshot=next;target.updatedAt=now();
      try{return(await composerWorks.handle({method:'PUT',path:collectionPath,body:{revision:collection.revision,state}})).data.revision;}
      catch(error){if((error.statusCode||error.status)!==409||attempt===3)throw error;}
    }
  }
  async function readReferences(draft){
    const current=await characterStudio.get(),items=(current.state||current).items,character=characterVersionView(items.find(row=>row.id===draft.characterId),items);
    const references=selectInfluencerReferences(character,draft).map(row=>({role:row.role,assetId:row.assetId,canonicalId:row.canonicalId||'',approved:true}));
    if(!references.length)throw fail(409,'REFERENCES_REQUIRED','Choose approved current Character references before generating.');
    if(draft.locationAssetId)references.push({role:'location',assetId:draft.locationAssetId,canonicalId:'',approved:false});
    if(references.length>9)throw fail(409,'REFERENCE_LIMIT','This model accepts at most nine reference images including the location. Disable optional body views or remove the location reference before generating.');
    return {characterId:character.id,canonicalId:character.canonicalId,references};
  }
  function prepareCutDraft(value){
    const draft=prepareInfluencerProductionDraft(value);
    if((draft.timeline||[]).some(segment=>segment.end>Number(draft.duration)))throw fail(409,'TIMELINE_BOUNDS','A scene event extends beyond this cut’s duration. Shorten its time range or increase the cut duration before generating.');
    return draft;
  }
  function resolveCut(item,cutId,{retired=false}={}){
    const plan=getInfluencerCutPlan(item.snapshot.draft),chosen=cutId===undefined?plan.activeCutId:cutId;
    if(!id(chosen))throw fail(400,'CUT_ID_INVALID','Use one exact cut identity.');
    const cut=plan.items.find(row=>row.id===chosen&&(retired||!row.retiredAt));
    if(!cut)throw fail(404,'CUT_UNAVAILABLE','This cut is retired or unavailable. Existing takes were preserved.');
    return cut;
  }
  async function assertIntent(workId,requestId,signal){
    if(signal.aborted||closed)throw fail(409,'CANCELED','Influencer preparation was stopped.');
    const op=operation(workId,requestId),{item}=await readWork(workId),cut=resolveCut(item,influencerCutId(op)),draft=prepareCutDraft(cut.draft);
    if(hash(draft)!==hash(prepareCutDraft(op.draft)))throw fail(409,'DRAFT_CHANGED','The Influencer scene changed during preparation. Existing takes were preserved; review the new scene before generating again.');
    const references=await readReferences(draft);
    if(hash(references)!==op.referenceDigest)throw fail(409,'REFERENCES_CHANGED','The approved Character references changed during preparation. Review them before generating again.');
    return op;
  }
  function assertProject(project,workId,environmentId,projectId,cutId='legacy'){
    if(project?.id!==projectId||project.environmentId!==environmentId||project.workspace!=='ai-influencer'||project.influencer?.version!==1||project.influencer.workId!==workId||influencerCutId(project.influencer)!==cutId||project.deletedAt||project.scenes?.length!==1||project.directorVerification||project.musicVideo||project.externalDirector)throw fail(409,'PROJECT_OWNER','The native video project no longer belongs to this Influencer cut. No other work was changed.');
  }
  async function ownedProject(workId,binding){const project=await videoProjects.get(binding.environmentId,binding.projectId);assertProject(project,workId,binding.environmentId,binding.projectId,influencerCutId(binding));return project;}
  function takeProjection(project,take,job=take){
    const environmentId=take.environmentId||project.environmentId,files=job?.files||take.files||[],fileIndex=files.findIndex(file=>file?.role!=='download'&&/\.(mp4|webm|mov|m4v|mkv|avi)$/i.test(file.filename||'')),file=files[fileIndex];
    const registration=job?.assetRegistrations?.[fileIndex]||take.assetRegistrations?.[fileIndex];
    const assetId=take.status==='complete'&&job?.outputsFinalized!==false&&registration?.status==='complete'&&id(registration.assetId)&&registration.environmentId===environmentId&&registration.promptId===take.promptId&&registration.fileIndex===fileIndex?registration.assetId:undefined;
    const assetStatus=assetId?'complete':registration?.status==='failed'?'failed':take.status==='complete'?(job?.outputsFinalized===false?'pending':fileIndex<0||registration?.status==='complete'?'unavailable':'pending'):undefined;
    const expected=id(environmentId)&&id(take.promptId)&&fileIndex>=0?`/api/comfy/environments/${encodeURIComponent(environmentId)}/output?promptId=${encodeURIComponent(take.promptId)}&index=${fileIndex}`:'';
    const src=assetId?`/api/gallery/images/${encodeURIComponent(assetId)}/file`:file?.url===expected?expected:'';
    const delivery=job?.delivery,download=delivery?.status==='complete'&&files.find(item=>item.role==='download'&&item.format===delivery.format&&['webm','avi','webp'].includes(item.format));
    const downloadMatch=typeof download?.url==='string'&&/^\/api\/comfy\/environments\/([^/]+)\/video\/project-exports\/([0-9a-f-]{36})\/file$/.exec(download.url);
    const downloadUrl=downloadMatch&&downloadMatch[1]===encodeURIComponent(environmentId)&&uuid(downloadMatch[2])?download.url:src;
    const format=downloadUrl&&downloadUrl===download?.url?download.format:(file?.filename||'').split('.').at(-1)?.toLowerCase();
    return {projectId:project.id,environmentId,promptId:take.promptId,runId:take.runId||'',status:job?.status||take.status,createdAt:take.createdAt||'',...(fileIndex>=0?{fileIndex}:{}),...(assetStatus?{assetStatus}:{}),...(assetId?{assetId}:{}),...(src?{url:src,preview:{type:'video',src,...(assetId?{assetId,poster:`/api/gallery/images/${encodeURIComponent(assetId)}/thumbnail`}:{}),provenance:'result'}}:{}),...(downloadUrl?{downloadUrl,format}:{}),...(delivery?{delivery:{status:delivery.status,format:delivery.format,...(delivery.error?{error:String(delivery.error).slice(0,1000)}:{}),...(delivery.warning?{warning:String(delivery.warning).slice(0,1000)}:{})}}:{}),...(registration?.status==='failed'?{assetError:String(registration.error||'Asset registration failed.').slice(0,1000)}:{})};
  }
  async function synchronize(workId,{cutId}={}){
    const {collection,item}=await readWork(workId),focus=resolveCut(item,cutId,{retired:true}),plan=getInfluencerCutPlan(item.snapshot.draft),row=record(workId);
    const projects=[],takes=[],errors=[];
    for(const binding of row?.projects||[]){
      try{
        const project=await ownedProject(workId,binding);projects.push(project);
        for(const take of project.scenes[0].candidates||[]){
          let job=take;if(take.status==='complete'&&videoJobs?.getJob)try{job=await videoJobs.getJob(take.environmentId||project.environmentId,take.promptId);}catch(error){errors.push({projectId:project.id,promptId:take.promptId,message:String(error.message).slice(0,1000)});}
          const receipt=row.requests.find(request=>request.projectId===project.id&&request.environmentId===project.environmentId&&request.runId===take.runId);
          takes.push({...takeProjection(project,take,job),cutId:influencerCutId(binding),...(receipt?{requestId:receipt.requestId,recorded:{version:1,draft:clone(receipt.draft),references:clone(receipt.references),...(receipt.recipeReceipt?{recipe:clone(receipt.recipeReceipt)}:{}),...(receipt.settingsReceipt?{settings:clone(receipt.settingsReceipt)}:{})}}:{})});
        }
      }catch(error){errors.push({projectId:binding.projectId,message:String(error.message).slice(0,1000)});}
    }
    takes.sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
    // Keep the already verified original request result independently of the
    // user's current selection. Canvas reads must not reconcile native jobs.
    const resultReceipts=[];
    for(const request of row?.requests||[]){
      if(request.resultReceipt||!request.runId)continue;
      const take=takes.filter(take=>take.status==='complete'&&take.assetStatus==='complete'&&take.assetId
        &&take.projectId===request.projectId&&take.environmentId===request.environmentId&&take.runId===request.runId).at(-1);
      if(take)resultReceipts.push({requestId:request.requestId,receipt:Object.fromEntries(['assetId','projectId','environmentId','promptId','runId','fileIndex'].map(key=>[key,take[key]]))});
    }
    if(resultReceipts.length)await commit(workId,current=>{for(const result of resultReceipts){const request=current.requests.find(request=>request.requestId===result.requestId);if(request&&!request.resultReceipt)request.resultReceipt=result.receipt;}return current;});
    for(const op of record(workId)?.requests||[]){
      const project=projects.find(item=>item.id===op.projectId);
      if(project&&['submitting','running','stopping','uncertain'].includes(op.phase)){
        const run=project.run;
        if(run&&(!op.runId?run.id!==op.previousRunId:run.id===op.runId)){
          const phase=active(run)?run.status:['complete','canceled','failed','interrupted'].includes(run.status)?run.status:'uncertain';
          if(op.phase!==phase||op.runId!==run.id)await changeOperation(workId,op.requestId,{phase,runId:run.id,...(run.error?{error:String(run.error).slice(0,1000)}:{})});
        }
      }
    }
    for(const cut of plan.items){
      const op=latestForCut(workId,cut.id),selection=selectionForCut(record(workId),cut.id),newest=takes.filter(take=>take.assetId&&take.status==='complete'&&take.cutId===cut.id&&take.projectId===op?.projectId&&take.runId===op?.runId).at(-1);
      if(newest&&(selection?.latestObservedRequestId||selection?.requestId)!==op.requestId){const next={...Object.fromEntries(['assetId','projectId','environmentId','promptId','runId','fileIndex','cutId'].map(key=>[key,newest[key]])),requestId:op.requestId,latestObservedRequestId:op.requestId};await commit(workId,current=>({...current,selections:{...current.selections,[cut.id]:next},...(cut.id==='legacy'?{selection:next}:{})}));}
    }
    const cutDtos=[];
    for(const cut of plan.items){
      const op=latestForCut(workId,cut.id),selection=selectionForCut(record(workId),cut.id),cutTakes=takes.filter(take=>take.cutId===cut.id),selected=cutTakes.find(take=>take.assetId===selection?.assetId&&take.projectId===selection?.projectId&&take.environmentId===selection?.environmentId)||null;
      let draftDigest,referenceDigest;try{draftDigest=hash(prepareCutDraft(cut.draft));referenceDigest=hash(await readReferences(cut.draft));}catch{/* An incomplete new scene is still a valid editable cut. */}
      for(const take of cutTakes){const original=operation(workId,take.requestId);let recordedDigest;try{if(original)recordedDigest=hash(prepareCutDraft(original.draft));}catch{/* Keep the original receipt even if a later contract cannot compile it. */}take.outdated=Boolean(original&&(recordedDigest!==draftDigest||original.referenceDigest!==referenceDigest));}
      const project=projects.find(row=>row.id===op?.projectId),progress=nativeProgress(project);
      cutDtos.push({id:cut.id,title:cut.title||cut.draft.name||'',draft:clone(cut.draft),draftDigest:draftDigest||hash(flatInfluencerDraft(cut.draft)),trim:clone(cut.trim||{start:0,end:null}),...(cut.retiredAt?{retiredAt:cut.retiredAt}:{}),status:op?.phase||'idle',...(op?{requestId:op.requestId}:{}),takes:cutTakes,selectedTake:selected,selectedAssetId:selected?.assetId||null,run:project?.run?{...clone(project.run),...(progress?{progress}:{})}:null,progress,...(op?.error?{error:op.error}:{}),canResume:Boolean(op&&!controllers.has(workId)&&(['preparing','prepared','submitting','uncertain'].includes(op.phase)||op.retryable))});
    }
    const currentCut=cutDtos.find(cut=>cut.id===focus.id),op=latestForCut(workId,focus.id),project=projects.find(item=>item.id===op?.projectId)||null,selected=currentCut.selectedTake,status=op?.phase||'idle';
    const history=takes.filter(take=>take.assetId).map(take=>Object.fromEntries(['assetId','projectId','environmentId','promptId','fileIndex','runId','createdAt','cutId','requestId'].map(key=>[key,take[key]])));
    const production={version:item.snapshot.draft.cutPlan?2:1,...(op?{requestId:op.requestId,status,cutId:focus.id,environmentId:op.environmentId,...(op.projectId?{projectId:op.projectId,sceneId:op.sceneId}:{}),...(op.runId?{runId:op.runId}:{})}:{status:'idle',cutId:focus.id}),projects:clone(record(workId)?.projects||[]),history,...(item.snapshot.draft.cutPlan?{cuts:cutDtos.map(cut=>({id:cut.id,status:cut.status,selectedAssetId:cut.selectedAssetId,...(cut.retiredAt?{retiredAt:cut.retiredAt}:{})}))}:{}),...(selected?{selectedAssetId:selected.assetId}:{})};
    // A viewing/query focus is not authored state. Persist one aggregate for
    // multi-cut works so inspecting another cut cannot rewrite its revision.
    const savedProduction=item.snapshot.draft.cutPlan?{version:2,activeCutId:plan.activeCutId,projects:production.projects,history,cuts:production.cuts}:production;
    const patch={production:savedProduction,...(!item.snapshot.draft.cutPlan&&selected?{resultAssetId:selected.assetId,thumbnailAssetId:selected.assetId}:{})};
    const revision=row?await patchWork(workId,patch):collection.revision;
    const progress=nativeProgress(project),run=project?.run?{...project.run,...(progress?{progress}:{})}:null;
    const activeRequests=(record(workId)?.requests||[]).filter(request=>pendingPhase(request.phase)).map(request=>({cutId:influencerCutId(request),requestId:request.requestId,status:request.phase,...(request.runId?{runId:request.runId}:{})}));
    return {version:1,workId,title:item.title,revision,workRevision:revision,status,cutId:focus.id,activeCutId:plan.activeCutId,cuts:cutDtos,activeRequests,batch:batchView(workId),production,...(op?{requestId:op.requestId,environmentId:op.environmentId,projectId:op.projectId,sceneId:op.sceneId}:{}),project,run,progress,takes:currentCut.takes,needsSync:takes.some(take=>take.assetStatus==='pending'),selectedAssetId:selected?.assetId||null,resultAssetId:selected?.assetId||null,result:selected,...(op?.error?{error:op.error}:{}),...(errors.length?{errors}:{}),preparing:controllers.get(workId)?.requestId===op?.requestId,canResume:currentCut.canResume};
  }
  async function runGeneration(workId,requestId){
    let op=operation(workId,requestId);if(!op)throw fail(409,'REQUEST_MISSING','The original production request was not retained.');
    const cutId=influencerCutId(op);
    if(!['preparing','prepared','submitting','uncertain'].includes(op.phase)&&!op.retryable)return synchronize(workId,{cutId});
    const controller=new AbortController();controllers.set(workId,{requestId,controller});
    try{
      await assertIntent(workId,requestId,controller.signal);
      const catalog=await videoCatalog(op.environmentId),recipe=catalog.recipes?.find(row=>row.id===INFLUENCER_RECIPE_ID);
      buildInfluencerSettings(recipe,op.draft,op.references.map((_,index)=>'pending-'+index),op.references);
      for(let index=op.sourceIds.length;index<op.references.length;index++){
        await assertIntent(workId,requestId,controller.signal);
        const source=await videoSources.source(op.environmentId,{assetId:op.references[index].assetId});
        if(!id(source?.id))throw fail(502,'SOURCE_INVALID','The shared video source owner returned no verified source.');
        await changeOperation(workId,requestId,{sourceIds:[...operation(workId,requestId).sourceIds,source.id]});op=operation(workId,requestId);
      }
      await assertIntent(workId,requestId,controller.signal);
      const settings=op.settingsReceipt?clone(op.settingsReceipt):buildInfluencerSettings(recipe,op.draft,op.sourceIds,op.references);
      // This work owns its managed default, while an explicit saved folder
      // stays authoritative in both manual and AI production.
      if(!settings.output?.folder)settings.output={...settings.output,folder:GENERATION_OUTPUT_FOLDERS.influencer+'/'+outputIdentitySegment(workId)};
      if(!op.settingsReceipt){await changeOperation(workId,requestId,{settingsReceipt:clone(settings),recipeReceipt:{id:recipe.id,family:recipe.family||'',...(typeof recipe.name==='string'?{name:recipe.name.slice(0,200)}:{}),samplingProfileId:settings.samplingProfileId||'base',decodingProfileId:settings.decodingProfileId||'standard'}});op=operation(workId,requestId);}
      let project;
      if(op.projectId)project=await ownedProject(workId,op);
      else{
        project=await videoProjects.createInfluencerVideo(op.environmentId,{name:op.name,draft:settings,random:op.draft.random,autoReleaseMemory:true,...(op.executionBinding?{executionBinding:op.executionBinding}:{})},{version:1,workId,...(cutId!=='legacy'?{cutId}:{})});
        assertProject(project,workId,op.environmentId,project.id,cutId);
        await commit(workId,row=>{if(!row.projects.some(binding=>binding.projectId===project.id))row.projects.push({environmentId:op.environmentId,projectId:project.id,...(cutId!=='legacy'?{cutId}:{})});Object.assign(row.requests.find(item=>item.requestId===requestId),{projectId:project.id,sceneId:project.scenes[0].id});return row;});op=operation(workId,requestId);
      }
      const recoveringSubmission=['submitting','uncertain'].includes(op.phase);
      if(recoveringSubmission&&project.run?.id&&project.run.id!==op.previousRunId){await changeOperation(workId,requestId,{phase:active(project.run)?'running':project.run.status,runId:project.run.id,retryable:false});return synchronize(workId,{cutId});}
      if(active(project.run))throw fail(409,'PROJECT_BUSY','This Influencer work already has an active video. Check it before submitting another.');
      await assertIntent(workId,requestId,controller.signal);
      if(!recoveringSubmission){
        const scenes=clone(project.scenes);scenes[0].settings=settings;scenes[0].random=op.draft.random;
        project=await videoProjects.save(op.environmentId,project.id,{revision:project.revision,scenes});
        await changeOperation(workId,requestId,{phase:'prepared',projectRevision:project.revision,previousRunId:project.run?.id||'',settingsDigest:hash(settings),retryable:false});
      }else if(project.revision!==op.projectRevision)throw fail(409,'ADMISSION_UNCERTAIN','The native project changed while the submission reply was lost. Inspect this original request; it was not submitted again.');
      await assertIntent(workId,requestId,controller.signal);op=operation(workId,requestId);
      await changeOperation(workId,requestId,{phase:'submitting'});
      project=await videoProjects.generate(op.environmentId,op.projectId,{revision:op.projectRevision,sceneIds:[op.sceneId],executionEnvironmentId:op.environmentId,...(op.executionBinding?{executionBinding:op.executionBinding}:{})});
      await changeOperation(workId,requestId,{phase:project.run?.status||'running',runId:project.run?.id||''});
      return synchronize(workId,{cutId});
    }catch(error){
      const current=operation(workId,requestId),phase=['submitting','uncertain'].includes(current?.phase)?'uncertain':controller.signal.aborted?'canceled':'failed';
      await changeOperation(workId,requestId,{phase,retryable:phase==='failed'&&!error.statusCode,error:String(error.message||'Production failed.').slice(0,1000)});
      throw error;
    }finally{if(controllers.get(workId)?.controller===controller)controllers.delete(workId);}
  }
  async function generate(workId,body={},internal={}){
    if(!plain(body)||Object.keys(body).some(key=>!['revision','requestId','cutId'].includes(key))||!Number.isSafeInteger(body.revision)||body.revision<0||!uuid(body.requestId)||body.cutId!==undefined&&!id(body.cutId))throw fail(400,'REQUEST_INVALID','Use the current work revision and a stable lowercase UUID requestId.');
    return queue(workId,async()=>{
      if(internal.signal?.aborted)throw fail(409,'BATCH_STOPPED','The remaining-cut request was stopped.');
      if(batchWorkers.has(workId)&&batchWorkers.get(workId).requestId!==internal.batchRequestId)throw fail(409,'BATCH_BUSY','Stop the remaining-cut request before starting an independent take.');
      const previous=operation(workId,body.requestId);if(previous){if(body.cutId!==undefined&&body.cutId!==influencerCutId(previous))throw fail(409,'REQUEST_OWNER','This request ID belongs to another cut.');return runGeneration(workId,body.requestId);}
      if(Object.values(state.works).some(row=>row.workId!==workId&&row.requests.some(op=>op.requestId===body.requestId)))throw fail(409,'REQUEST_OWNER','This request ID belongs to another Influencer work.');
      await synchronize(workId);const {collection,item}=await readWork(workId);
      if(collection.revision!==body.revision)throw fail(409,'REVISION_CONFLICT','The saved Influencer work changed. Reload it before generating.');
      const prior=record(workId)?.requests.find(request=>pendingPhase(request.phase));if(prior)throw fail(409,'REQUEST_BUSY','Recover or stop the original Influencer request before generating another.');
      if((record(workId)?.requests.length||0)>=MAX_REQUESTS)throw fail(409,'LIMIT','This work has retained 64 production requests. Preserve it and create another work for more takes.');
      const cut=resolveCut(item,body.cutId),draft=prepareCutDraft(cut.draft),references=await readReferences(draft),environment=newComposerEnvironment(await listEnvironments(),draft.environmentId);
      if(!id(environment.environmentId))throw fail(409,'ENVIRONMENT_REQUIRED','Choose a registered execution environment before generating.');
      await commit(workId,row=>{row.requests.push({requestId:body.requestId,...(cut.id!=='legacy'?{cutId:cut.id}:{}),name:cut.title||draft.name||item.title,environmentId:environment.environmentId,executionBinding:environment.executionBinding,draft,draftDigest:hash(draft),...references,referenceDigest:hash(references),sourceIds:[],phase:'preparing',createdAt:now()});return row;});
      return runGeneration(workId,body.requestId);
    });
  }
  async function stop(workId,body={}){
    if(!plain(body)||Object.keys(body).some(key=>!['requestId','cutId'].includes(key))||!uuid(body.requestId)||body.cutId!==undefined&&!id(body.cutId))throw fail(400,'REQUEST_INVALID','Stop one exact retained Influencer request.');
    const requested=operation(workId,body.requestId);if(body.cutId!==undefined&&requested&&body.cutId!==influencerCutId(requested))throw fail(409,'REQUEST_OWNER','This Stop belongs to another cut.');
    const activeController=controllers.get(workId);if(activeController?.requestId===body.requestId)activeController.controller.abort();
    return queue(workId,async()=>{await readWork(workId);const op=operation(workId,body.requestId),cutId=influencerCutId(op);if(!op||latestForCut(workId,cutId)?.requestId!==body.requestId)throw fail(409,'REQUEST_OWNER','This Stop belongs to an older Influencer request.');let phase=op.phase;if(op.projectId){const project=await ownedProject(workId,op);if(active(project.run)){if(op.runId&&project.run.id!==op.runId)throw fail(409,'REQUEST_OWNER','Another native video run owns this project.');const stopped=await videoProjects.stop(op.environmentId,op.projectId);phase=stopped.run?.status||'stopping';}else if(project.run?.id===op.runId)phase=project.run.status;}if(['preparing','prepared','failed','uncertain','submitting'].includes(phase))phase='canceled';await changeOperation(workId,body.requestId,{phase});return synchronize(workId,{cutId});});
  }
  async function select(workId,body={}){
    if(!plain(body)||Object.keys(body).some(key=>!['assetId','cutId'].includes(key))||!id(body.assetId)||body.cutId!==undefined&&!id(body.cutId))throw fail(400,'RESULT_INVALID','Select an exact completed video asset from this work.');
    return queue(workId,async()=>{resolveCut((await readWork(workId)).item,body.cutId);const current=await synchronize(workId,{cutId:body.cutId}),take=current.takes.find(row=>row.assetId===body.assetId&&row.status==='complete');if(!take)throw fail(409,'RESULT_OWNER','This asset is not a verified completed take of this Influencer cut.');const cutId=current.cutId,requests=(record(workId)?.requests||[]).filter(request=>request.requestId===take.requestId&&influencerCutId(request)===cutId&&request.projectId===take.projectId&&request.environmentId===take.environmentId&&request.runId===take.runId);if(requests.length!==1)throw fail(409,'RESULT_OWNER','The selected take has no exact retained request for this cut. Recover its original receipt before selecting it.');const project=await ownedProject(workId,take);if(active(project.run))throw fail(409,'PROJECT_BUSY','Wait for or stop the current video before selecting another take.');const scenes=clone(project.scenes);scenes[0].selectedCandidateId=take.promptId;await videoProjects.save(take.environmentId,project.id,{revision:project.revision,scenes});const next={...Object.fromEntries(['assetId','projectId','environmentId','promptId','runId','fileIndex','cutId'].map(key=>[key,take[key]])),requestId:requests[0].requestId,latestObservedRequestId:latestForCut(workId,cutId)?.requestId||requests[0].requestId};await commit(workId,row=>({...row,selections:{...row.selections,[cutId]:next},...(cutId==='legacy'?{selection:next}:{})}));return synchronize(workId,{cutId});});
  }
  const get=(workId,options={})=>queue(workId,()=>synchronize(workId,options));
  async function inspectCuts(workId){
    const value=await get(workId),cut=value.cuts.find(row=>!row.retiredAt)||value.cuts[0];
    const cuts=value.cuts.filter(row=>!row.retiredAt).map(row=>({id:row.id,title:row.title,draftDigest:row.draftDigest,trim:clone(row.trim),status:row.status,selectedTake:row.selectedTake?clone(row.selectedTake):null}));
    const snapshotDigest=hash(cuts.map(row=>({id:row.id,draftDigest:row.draftDigest,trim:row.trim,selectedTake:row.selectedTake?Object.fromEntries(['assetId','environmentId','projectId','runId','promptId','fileIndex','cutId','requestId'].map(key=>[key,row.selectedTake[key]])):null})));
    return {version:1,workId,revision:value.revision,title:value.title,activeCutId:value.activeCutId,cuts,snapshotDigest,output:{width:cut.draft.width,height:cut.draft.height,...(cut.draft.fps?{fps:cut.draft.fps}:{}),...clone(cut.draft.output)}};
  }
  async function mutateCuts(workId,body={}){
    if(!plain(body)||!Number.isSafeInteger(body.revision)||body.revision<0)throw fail(400,'CUT_REQUEST_INVALID','Use the current work revision and one cut operation.');
    return queue(workId,async()=>{
      const {collection,item}=await readWork(workId);if(collection.revision!==body.revision)throw fail(409,'REVISION_CONFLICT','The saved short changed. Read its current cuts before editing.');
      const beforeDigest=influencerIntentDigest(workId,item);let authoringRevision=collection.revision;
      const lockedCutIds=new Set((record(workId)?.requests||[]).filter(row=>pendingPhase(row.phase)).map(influencerCutId));
      const draft=mutateInfluencerCutPlan(item.snapshot.draft,body,{lockedCutIds});
      if(!isDeepStrictEqual(item.snapshot.draft,draft)){
        const state=clone(collection.state),target=state.items.find(row=>row.id===workId);target.snapshot={...target.snapshot,draft};target.updatedAt=now();
        authoringRevision=(await composerWorks.handle({method:'PUT',path:collectionPath,body:{revision:collection.revision,state}})).data.revision;
      }
      const value=await synchronize(workId),after=await readWork(workId);
      return {...value,draft:clone(after.item.snapshot.draft),writeReceipt:{version:1,workId,beforeRevision:collection.revision,beforeDigest,authoringRevision,revision:after.collection.revision,afterDigest:influencerIntentDigest(workId,after.item)}};
    });
  }
  const childRequestId=(batchId,cutId)=>{
    const value=createHash('sha256').update(batchId+'\n'+cutId).digest('hex').slice(0,32).split('');value[12]='4';value[16]=((parseInt(value[16],16)&3)|8).toString(16);const text=value.join('');return [text.slice(0,8),text.slice(8,12),text.slice(12,16),text.slice(16,20),text.slice(20)].join('-');
  };
  const patchBatch=(workId,requestId,patch)=>commit(workId,row=>{const target=row.batches?.find(item=>item.requestId===requestId);if(!target)throw fail(409,'BATCH_MISSING','The retained remaining-cut request is unavailable.');Object.assign(target,patch);return row;});
  async function assertBatchIntent(workId,value){
    const {item}=await readWork(workId),plan=getInfluencerCutPlan(item.snapshot.draft),ordered=plan.items.filter(cut=>!cut.retiredAt&&value.cutIds.includes(cut.id));
    if(!isDeepStrictEqual(ordered.map(cut=>cut.id),value.cutIds))throw fail(409,'BATCH_CHANGED','The queued cut order changed. Inspect the retained request before starting a new remaining-cut request.');
    for(const expected of value.expectedCuts){const cut=ordered.find(cut=>cut.id===expected.id),draft=prepareCutDraft(cut.draft);if(hash(draft)!==expected.draftDigest||hash(await readReferences(draft))!==expected.referenceDigest)throw fail(409,'BATCH_CHANGED','A queued cut or its approved references changed. Inspect the retained request before starting a new remaining-cut request.');}
  }
  function launchBatch(workId,requestId){
    if(batchWorkers.has(workId)||closed)return;
    const controller=new AbortController(),worker={requestId,controller,promise:null},resumeChild=batch(workId,requestId)?.currentRequestId;let recoveredChild=false;batchWorkers.set(workId,worker);
    worker.promise=(async()=>{
      try{
        await patchBatch(workId,requestId,{status:'running',error:null});
        while(!controller.signal.aborted&&!closed){
          const current=batch(workId,requestId);if(current.position>=current.cutIds.length){await patchBatch(workId,requestId,{status:'complete',currentCutId:null,currentRequestId:null});break;}
          await assertBatchIntent(workId,current);if(controller.signal.aborted||closed)break;
          const cutId=current.cutIds[current.position],childId=childRequestId(requestId,cutId);
          await patchBatch(workId,requestId,{currentCutId:cutId,currentRequestId:childId});
          const value=await get(workId,{cutId}),existing=operation(workId,childId);
          if(!existing)await generate(workId,{cutId,revision:value.revision,requestId:childId},{batchRequestId:requestId,signal:controller.signal});
          else if(['preparing','prepared','submitting','uncertain'].includes(existing.phase)||existing.retryable){
            if(childId!==resumeChild||recoveredChild)throw fail(409,'BATCH_PAUSED','A queued cut needs recovery. Inspect its original request before explicitly resuming this sequence.');
            recoveredChild=true;await generate(workId,{cutId,revision:value.revision,requestId:childId},{batchRequestId:requestId,signal:controller.signal});
          }
          if(controller.signal.aborted||closed)break;
          const updated=await get(workId,{cutId}),op=operation(workId,childId),cut=updated.cuts.find(cut=>cut.id===cutId);
          if(op?.phase==='complete'&&cut?.selectedTake?.requestId===childId){await patchBatch(workId,requestId,{position:current.position+1,currentCutId:null,currentRequestId:null});continue;}
          if(['failed','canceled','cancelled','interrupted','uncertain'].includes(op?.phase))throw fail(409,'BATCH_PAUSED','A queued cut stopped or needs recovery. Inspect its original request before continuing.');
          await wait(Math.max(10,batchPollMs),undefined,{signal:controller.signal});
        }
      }catch(error){if(!controller.signal.aborted&&!closed)await patchBatch(workId,requestId,{status:'paused',error:String(error.message||'The remaining-cut request needs review.').slice(0,1000)}).catch(()=>{});}
      finally{if(batchWorkers.get(workId)===worker)batchWorkers.delete(workId);}
    })();
  }
  async function generateRemaining(workId,body={}){
    if(!plain(body)||Object.keys(body).some(key=>!['revision','requestId'].includes(key))||!Number.isSafeInteger(body.revision)||body.revision<0||!uuid(body.requestId))throw fail(400,'REQUEST_INVALID','Use the current work revision and one stable remaining-cut request ID.');
    const result=await queue(workId,async()=>{
      const previous=batch(workId,body.requestId);if(previous){if(['complete','canceled'].includes(previous.status))return false;if(batchWorkers.has(workId)){if(batchWorkers.get(workId).requestId!==body.requestId)throw fail(409,'BATCH_BUSY','A different remaining-cut request is running.');return false;}await assertBatchIntent(workId,previous);return true;}
      if(batchWorkers.has(workId))throw fail(409,'BATCH_BUSY','This short already has an active remaining-cut request.');
      if(Object.values(state.works).some(row=>row.workId!==workId&&row.batches?.some(item=>item.requestId===body.requestId)))throw fail(409,'REQUEST_OWNER','This remaining-cut request belongs to another short.');
      const value=await synchronize(workId),{collection}=await readWork(workId);if(collection.revision!==body.revision)throw fail(409,'REVISION_CONFLICT','Read the current cuts before generating the remaining cuts.');
      if((record(workId)?.requests||[]).some(row=>pendingPhase(row.phase)))throw fail(409,'REQUEST_BUSY','Recover or stop the current cut request before generating remaining cuts.');
      const cuts=value.cuts.filter(cut=>!cut.retiredAt&&!cut.selectedTake);if(!cuts.length)throw fail(409,'CUTS_COMPLETE','Every available cut already has a selected take.');
      if((record(workId)?.requests.length||0)+cuts.length>MAX_REQUESTS||(record(workId)?.batches?.length||0)>=16)throw fail(409,'LIMIT','This short reached its retained production request limit. Existing media was preserved.');
      const expectedCuts=[];for(const cut of cuts){const draft=prepareCutDraft(cut.draft);expectedCuts.push({id:cut.id,draftDigest:hash(draft),referenceDigest:hash(await readReferences(draft))});}
      await commit(workId,row=>({...row,batches:[...row.batches||[],{requestId:body.requestId,status:'queued',cutIds:cuts.map(cut=>cut.id),expectedCuts,position:0,createdAt:now()}]}));return true;
    });
    if(result)launchBatch(workId,body.requestId);return {...await get(workId),batch:batchView(workId,body.requestId)};
  }
  async function stopRemaining(workId,body={}){
    if(!plain(body)||Object.keys(body).some(key=>key!=='requestId')||!uuid(body.requestId))throw fail(400,'REQUEST_INVALID','Stop one exact remaining-cut request.');
    const current=batch(workId,body.requestId),latestBatch=record(workId)?.batches?.at(-1);if(!current||latestBatch?.requestId!==body.requestId)throw fail(409,'REQUEST_OWNER','This Stop belongs to an older remaining-cut request.');
    const worker=batchWorkers.get(workId);if(worker&&worker.requestId!==body.requestId)throw fail(409,'REQUEST_OWNER','A different remaining-cut request is running.');
    worker?.controller.abort();await patchBatch(workId,body.requestId,{status:'canceled'});
    const op=current.currentRequestId&&operation(workId,current.currentRequestId);if(op&&pendingPhase(op.phase))await stop(workId,{requestId:op.requestId,cutId:influencerCutId(op)});
    await worker?.promise;return get(workId);
  }
  // Canvas reads the existing retained owner state without synchronize writes.
  const peek=workId=>record(workId)?clone(record(workId)):null;
  return {get,generate,stop,select,peek,inspectCuts,mutateCuts,generateRemaining,stopRemaining,busy:()=>controllers.size>0||batchWorkers.size>0,
    async handle({method,path,body={},query}={}){
      const match=/^\/api\/ai-influencer\/works\/([A-Za-z0-9_-]{1,200})\/(production(?:\/(generate|stop|select|generate-remaining|stop-remaining))?|cuts)$/.exec(path);if(!match)return null;const [,workId,route,action]=match;
      const entries=query instanceof URLSearchParams?[...query.entries()]:Object.entries(query||{});
      if(entries.some(([key,value])=>key!=='cutId'||!id(value))||entries.length>1||entries.length&&(method!=='GET'||route==='cuts'))throw fail(400,'QUERY_INVALID','Use only one exact production cutId query.');
      if(route==='cuts'){if(method==='GET')return {data:await inspectCuts(workId)};if(method==='POST')return {data:await mutateCuts(workId,body)};}
      else{if(method==='GET'&&!action)return {data:await get(workId,entries.length?{cutId:entries[0][1]}:{})};if(method==='POST'&&action)return {status:['generate','generate-remaining'].includes(action)?202:200,data:await({generate,stop,select,'generate-remaining':generateRemaining,'stop-remaining':stopRemaining}[action])(workId,body)};}
      throw fail(405,'METHOD_INVALID','Use the declared Influencer cut or production operation.');
    },
    async close(){closed=true;for(const row of controllers.values())row.controller.abort();for(const row of batchWorkers.values())row.controller.abort();await Promise.allSettled([...batchWorkers.values()].map(row=>row.promise));await Promise.allSettled([...workQueues.values()]);await writes;await store.flush();}};
}
