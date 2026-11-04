import {mkdir,readFile,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {createAtomicStateStore} from './atomic-state-store.mjs';
import {newComposerEnvironment} from '../src/composer-execution-environment.js';
import {selectInfluencerReferences,buildInfluencerSettings,INFLUENCER_RECIPE_ID} from '../src/ai-influencer-settings.js';
import {prepareInfluencerProductionDraft} from './ai-influencer-mcp-contracts.mjs';
import { GENERATION_OUTPUT_FOLDERS, outputIdentitySegment } from './generation-output-folders.mjs';
import { characterVersionView } from '../src/character-studio-state.js';

const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const clone=value=>structuredClone(value);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const now=()=>new Date().toISOString();
const active=value=>['running','stopping'].includes(value?.status);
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
export async function createAiInfluencerProduction({dataDir,composerWorks,characterStudio,videoProjects,videoCatalog,videoSources,videoJobs,listEnvironments,storeFactory=createAtomicStateStore}={}){
  if(!composerWorks?.handle||!characterStudio?.get||!videoProjects?.createInfluencerVideo||!videoSources?.source||typeof videoCatalog!=='function'||typeof listEnvironments!=='function')throw new TypeError('Use the shared Character, work and native Video owners.');
  await mkdir(dataDir,{recursive:true});const filename=join(dataDir,'ai-influencer-production.json');
  let state={version:1,works:{}};
  try{
    const stat=await lstat(filename);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_BYTES)throw fail(503,'STORAGE_INVALID','Influencer production storage cannot be verified. Its file was preserved.');
    const value=JSON.parse(await readFile(filename,'utf8'));
    if(value?.version!==1||!plain(value.works)||Object.keys(value.works).length>MAX_WORKS)throw fail(503,'STORAGE_INVALID','Influencer production storage is invalid. Its file was preserved.');
    for(const [workId,row]of Object.entries(value.works)){
      if(!id(workId)||row?.workId!==workId||!Array.isArray(row.requests)||row.requests.length>MAX_REQUESTS||!Array.isArray(row.projects)||row.projects.some(item=>!id(item.environmentId)||!id(item.projectId))||row.requests.some(item=>!uuid(item.requestId)||!id(item.environmentId)||!plain(item.draft)||!Array.isArray(item.references)||!Array.isArray(item.sourceIds)))throw fail(503,'STORAGE_INVALID','Influencer production ownership is invalid. Its file was preserved.');
    }
    state=value;
  }catch(error){if(error.code!=='ENOENT')throw error;}
  const store=storeFactory({path:filename,initialState:state}),workQueues=new Map(),controllers=new Map();let writes=Promise.resolve(),closed=false;
  const record=workId=>Object.hasOwn(state.works,workId)?state.works[workId]:undefined;
  const latest=workId=>record(workId)?.requests.at(-1);
  const operation=(workId,requestId)=>record(workId)?.requests.find(row=>row.requestId===requestId);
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
    return {characterId:character.id,canonicalId:character.canonicalId,references};
  }
  async function assertIntent(workId,requestId,signal){
    if(signal.aborted||closed)throw fail(409,'CANCELED','Influencer preparation was stopped.');
    const op=operation(workId,requestId),{item}=await readWork(workId),draft=prepareInfluencerProductionDraft(item.snapshot.draft);
    if(hash(draft)!==op.draftDigest)throw fail(409,'DRAFT_CHANGED','The Influencer scene changed during preparation. Existing takes were preserved; review the new scene before generating again.');
    const references=await readReferences(draft);
    if(hash(references)!==op.referenceDigest)throw fail(409,'REFERENCES_CHANGED','The approved Character references changed during preparation. Review them before generating again.');
    return op;
  }
  function assertProject(project,workId,environmentId,projectId){
    if(project?.id!==projectId||project.environmentId!==environmentId||project.workspace!=='ai-influencer'||project.influencer?.version!==1||project.influencer.workId!==workId||project.deletedAt||project.scenes?.length!==1||project.directorVerification||project.musicVideo||project.externalDirector)throw fail(409,'PROJECT_OWNER','The native video project no longer belongs to this Influencer work. No other work was changed.');
  }
  async function ownedProject(workId,binding){const project=await videoProjects.get(binding.environmentId,binding.projectId);assertProject(project,workId,binding.environmentId,binding.projectId);return project;}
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
  async function synchronize(workId){
    const {collection}=await readWork(workId),row=record(workId);if(!row)return {version:1,workId,revision:collection.revision,workRevision:collection.revision,status:'idle',takes:[],project:null,resultAssetId:null,selectedAssetId:null};
    const projects=[],takes=[],errors=[];
    for(const binding of row.projects){
      try{
        const project=await ownedProject(workId,binding);projects.push(project);
        for(const take of project.scenes[0].candidates||[]){
          let job=take;if(take.status==='complete'&&videoJobs?.getJob)try{job=await videoJobs.getJob(take.environmentId||project.environmentId,take.promptId);}catch(error){errors.push({projectId:project.id,promptId:take.promptId,message:String(error.message).slice(0,1000)});}
          takes.push(takeProjection(project,take,job));
        }
      }catch(error){errors.push({projectId:binding.projectId,message:String(error.message).slice(0,1000)});}
    }
    takes.sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
    // Keep the already verified original request result independently of the
    // user's current selection. Canvas reads must not reconcile native jobs.
    const resultReceipts=[];
    for(const request of row.requests){
      if(request.resultReceipt||!request.runId)continue;
      const take=takes.filter(take=>take.status==='complete'&&take.assetStatus==='complete'&&take.assetId
        &&take.projectId===request.projectId&&take.environmentId===request.environmentId&&take.runId===request.runId).at(-1);
      if(take)resultReceipts.push({requestId:request.requestId,receipt:Object.fromEntries(['assetId','projectId','environmentId','promptId','runId','fileIndex'].map(key=>[key,take[key]]))});
    }
    if(resultReceipts.length)await commit(workId,current=>{for(const result of resultReceipts){const request=current.requests.find(request=>request.requestId===result.requestId);if(request&&!request.resultReceipt)request.resultReceipt=result.receipt;}return current;});
    let op=latest(workId),project=projects.find(item=>item.id===op?.projectId)||projects.at(-1)||null;
    if(op&&project&&['submitting','running','stopping','uncertain'].includes(op.phase)){
      const run=project.run;
      if(run&&(!op.runId?run.id!==op.previousRunId:run.id===op.runId)){
        const phase=active(run)?run.status:['complete','canceled','failed','interrupted'].includes(run.status)?run.status:'uncertain';
        if(op.phase!==phase||op.runId!==run.id)await changeOperation(workId,op.requestId,{phase,runId:run.id,...(run.error?{error:String(run.error).slice(0,1000)}:{})});
      }
    }
    op=latest(workId);let selection=record(workId).selection;
    const newest=takes.filter(take=>take.assetId&&take.status==='complete'&&take.projectId===op?.projectId&&take.runId===op?.runId).at(-1);
    if(newest&&selection?.requestId!==op.requestId){selection={...Object.fromEntries(['assetId','projectId','environmentId','promptId','runId','fileIndex'].map(key=>[key,newest[key]])),requestId:op.requestId};await commit(workId,current=>({...current,selection}));}
    const selected=takes.find(take=>take.assetId===selection?.assetId&&take.projectId===selection?.projectId)||null;
    const status=op?.phase||'idle';
    const production={version:1,...(op?{requestId:op.requestId,status,environmentId:op.environmentId,...(op.projectId?{projectId:op.projectId,sceneId:op.sceneId}:{}),...(op.runId?{runId:op.runId}:{})}:{status:'idle'}),projects:clone(record(workId).projects),history:takes.filter(take=>take.assetId).map(take=>Object.fromEntries(['assetId','projectId','environmentId','promptId','fileIndex','runId','createdAt'].map(key=>[key,take[key]]))),...(selected?{selectedAssetId:selected.assetId}:{})};
    const patch={production,...(selected?{resultAssetId:selected.assetId,thumbnailAssetId:selected.assetId}:{})};
    const revision=await patchWork(workId,patch);
    const progress=nativeProgress(project),run=project?.run?{...project.run,...(progress?{progress}:{})}:null;
    return {version:1,workId,revision,workRevision:revision,status,production,...(op?{requestId:op.requestId,environmentId:op.environmentId,projectId:op.projectId,sceneId:op.sceneId}:{}),project,run,progress,takes,needsSync:takes.some(take=>take.assetStatus==='pending'),selectedAssetId:selected?.assetId||null,resultAssetId:selected?.assetId||null,result:selected,...(op?.error?{error:op.error}:{}),...(errors.length?{errors}:{}),preparing:controllers.has(workId),canResume:Boolean(op&&!controllers.has(workId)&&(['preparing','prepared','submitting','uncertain'].includes(op.phase)||op.retryable))};
  }
  async function runGeneration(workId,requestId){
    let op=operation(workId,requestId);if(!op)throw fail(409,'REQUEST_MISSING','The original production request was not retained.');
    if(!['preparing','prepared','submitting','uncertain'].includes(op.phase)&&!op.retryable)return synchronize(workId);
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
      const settings=buildInfluencerSettings(recipe,op.draft,op.sourceIds,op.references);
      // This work owns its managed default, while an explicit saved folder
      // stays authoritative in both manual and AI production.
      if(!settings.output?.folder)settings.output={...settings.output,folder:GENERATION_OUTPUT_FOLDERS.influencer+'/'+outputIdentitySegment(workId)};
      let project;
      if(op.projectId)project=await ownedProject(workId,op);
      else{
        project=await videoProjects.createInfluencerVideo(op.environmentId,{name:op.name,draft:settings,random:op.draft.random,autoReleaseMemory:true,...(op.executionBinding?{executionBinding:op.executionBinding}:{})},{version:1,workId});
        assertProject(project,workId,op.environmentId,project.id);
        await commit(workId,row=>{if(!row.projects.some(binding=>binding.projectId===project.id))row.projects.push({environmentId:op.environmentId,projectId:project.id});Object.assign(row.requests.find(item=>item.requestId===requestId),{projectId:project.id,sceneId:project.scenes[0].id});return row;});op=operation(workId,requestId);
      }
      const recoveringSubmission=['submitting','uncertain'].includes(op.phase);
      if(recoveringSubmission&&project.run?.id&&project.run.id!==op.previousRunId){await changeOperation(workId,requestId,{phase:active(project.run)?'running':project.run.status,runId:project.run.id,retryable:false});return synchronize(workId);}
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
      return synchronize(workId);
    }catch(error){
      const current=operation(workId,requestId),phase=['submitting','uncertain'].includes(current?.phase)?'uncertain':controller.signal.aborted?'canceled':'failed';
      await changeOperation(workId,requestId,{phase,retryable:phase==='failed'&&!error.statusCode,error:String(error.message||'Production failed.').slice(0,1000)});
      throw error;
    }finally{if(controllers.get(workId)?.controller===controller)controllers.delete(workId);}
  }
  async function generate(workId,body={}){
    if(!plain(body)||Object.keys(body).some(key=>!['revision','requestId'].includes(key))||!Number.isSafeInteger(body.revision)||body.revision<0||!uuid(body.requestId))throw fail(400,'REQUEST_INVALID','Use the current work revision and a stable lowercase UUID requestId.');
    return queue(workId,async()=>{
      if(operation(workId,body.requestId))return runGeneration(workId,body.requestId);
      if(Object.values(state.works).some(row=>row.workId!==workId&&row.requests.some(op=>op.requestId===body.requestId)))throw fail(409,'REQUEST_OWNER','This request ID belongs to another Influencer work.');
      await synchronize(workId);const {collection,item}=await readWork(workId);
      if(collection.revision!==body.revision)throw fail(409,'REVISION_CONFLICT','The saved Influencer work changed. Reload it before generating.');
      const prior=latest(workId);if(prior&&['preparing','prepared','submitting','running','stopping','uncertain'].includes(prior.phase))throw fail(409,'REQUEST_BUSY','Recover or stop the original Influencer request before generating another.');
      if((record(workId)?.requests.length||0)>=MAX_REQUESTS)throw fail(409,'LIMIT','This work has retained 64 production requests. Preserve it and create another work for more takes.');
      const draft=prepareInfluencerProductionDraft(item.snapshot.draft),references=await readReferences(draft),environment=newComposerEnvironment(await listEnvironments(),draft.environmentId);
      if(!id(environment.environmentId))throw fail(409,'ENVIRONMENT_REQUIRED','Choose a registered execution environment before generating.');
      await commit(workId,row=>{row.requests.push({requestId:body.requestId,name:draft.name||item.title,environmentId:environment.environmentId,executionBinding:environment.executionBinding,draft,draftDigest:hash(draft),...references,referenceDigest:hash(references),sourceIds:[],phase:'preparing',createdAt:now()});return row;});
      return runGeneration(workId,body.requestId);
    });
  }
  async function stop(workId,body={}){
    if(!plain(body)||Object.keys(body).some(key=>key!=='requestId')||!uuid(body.requestId))throw fail(400,'REQUEST_INVALID','Stop one exact retained Influencer request.');
    const activeController=controllers.get(workId);if(activeController?.requestId===body.requestId)activeController.controller.abort();
    return queue(workId,async()=>{await readWork(workId);const op=latest(workId);if(!op||op.requestId!==body.requestId)throw fail(409,'REQUEST_OWNER','This Stop belongs to an older Influencer request.');let phase=op.phase;if(op.projectId){const project=await ownedProject(workId,op);if(active(project.run)){if(op.runId&&project.run.id!==op.runId)throw fail(409,'REQUEST_OWNER','Another native video run owns this project.');const stopped=await videoProjects.stop(op.environmentId,op.projectId);phase=stopped.run?.status||'stopping';}else if(project.run?.id===op.runId)phase=project.run.status;}if(['preparing','prepared','failed','uncertain','submitting'].includes(phase))phase='canceled';await changeOperation(workId,body.requestId,{phase});return synchronize(workId);});
  }
  async function select(workId,body={}){
    if(!plain(body)||Object.keys(body).some(key=>key!=='assetId')||!id(body.assetId))throw fail(400,'RESULT_INVALID','Select an exact completed video asset from this work.');
    return queue(workId,async()=>{const current=await synchronize(workId),take=current.takes.find(row=>row.assetId===body.assetId&&row.status==='complete');if(!take)throw fail(409,'RESULT_OWNER','This asset is not a verified completed take of this Influencer work.');const project=await ownedProject(workId,take);if(active(project.run))throw fail(409,'PROJECT_BUSY','Wait for or stop the current video before selecting another take.');const scenes=clone(project.scenes);scenes[0].selectedCandidateId=take.promptId;await videoProjects.save(take.environmentId,project.id,{revision:project.revision,scenes});await commit(workId,row=>({...row,selection:{...Object.fromEntries(['assetId','projectId','environmentId','promptId','runId','fileIndex'].map(key=>[key,take[key]])),requestId:latest(workId)?.requestId||''}}));return synchronize(workId);});
  }
  const get=workId=>queue(workId,()=>synchronize(workId));
  // Canvas reads the existing retained owner state without synchronize writes.
  const peek=workId=>record(workId)?clone(record(workId)):null;
  return {get,generate,stop,select,peek,busy:()=>controllers.size>0,
    async handle({method,path,body={}}={}){const match=/^\/api\/ai-influencer\/works\/([A-Za-z0-9_-]{1,200})\/production(?:\/(generate|stop|select))?$/.exec(path);if(!match)return null;const [,workId,action]=match;if(method==='GET'&&!action)return {data:await get(workId)};if(method==='POST'&&action)return {status:action==='generate'?202:200,data:await({generate,stop,select}[action])(workId,body)};throw fail(405,'METHOD_INVALID','Use the declared Influencer production operation.');},
    async close(){closed=true;for(const row of controllers.values())row.controller.abort();await Promise.allSettled([...workQueues.values()]);await writes;await store.flush();}};
}
