import { randomUUID } from 'node:crypto';
import { activityId, activityText as text, createActivityStore } from './activity-store.mjs';
import { comfyOperationDetail } from './activity-comfy-detail.mjs';
import { createActivityOperations } from './activity-operations.mjs';
import { createActivityHttpHandler } from './activity-http.mjs';
import { mcpAuditActivity } from './mcp-audit.mjs';
import { measureRuntimeSync } from './runtime-latency-probe.mjs';

const ACTIVE = new Set(['queued','running','paused']);
const attention = new Set(['failed','partial','interrupted']);
const states = { waiting:'queued', starting:'running', 'starting-slow':'running', stopping:'running', uploading:'running', creating:'running', scanning:'running', applying:'running', submitted:'complete', committed:'complete', stopped:'complete', canceled:'canceled', cancelled:'canceled', error:'failed', uncertain:'interrupted', recovery_required:'failed',rolled_back:'failed',stale:'failed',restored:'complete' };
const status = value => states[value] || (['queued','running','paused','complete','canceled','failed','partial','interrupted'].includes(value) ? value : 'complete');
const route = (domain,leaf) => '#'+domain+'/'+(domain==='assets'&&leaf==='gallery'?'images':leaf);
const errors = value => value ? [{message:text(value,4000)}] : [];
const fact = (labelEn,labelKo,value) => ({labelEn,labelKo,value:text(value,4000)});
const control = (action,labelEn,labelKo,url,body={}) => ({action,labelEn,labelKo,method:'POST',url,body});
const progress = (done,total,unit='files') => Number.isFinite(Number(total))&&Number(total)>0 ? {completed:Math.max(0,Number(done)||0),total:Number(total),unit} : null;
const executionProgress = job => {
  // Work that reports few node steps (H3 Relay windows) shows elapsed time against its expected time, held below 100% until it really ends.
  const started=Date.parse(job.startedAt||job.submittedAt||'');
  if(Number.isFinite(job.expectedSeconds)&&job.expectedSeconds>0&&job.status==='running'&&Number.isFinite(started))
    return {completed:Math.max(1,Math.min(97,Math.floor((Date.now()-started)/1000/job.expectedSeconds*100))),total:100,unit:'percent',scope:'estimate'};
  const node=job.progress?.node;
  if(job.progress?.status==='disconnected'||!Number.isFinite(node?.value)||!Number.isFinite(node?.max)||node.max<=0)return null;
  return {completed:Math.max(0,Math.min(node.max,node.value)),total:node.max,unit:'steps',scope:'node',label:text(node.label,200)};
};

const bilingual = (field, en, ko) => ({ [field]:text(en,4000), [field+'En']:text(en,4000), [field+'Ko']:text(ko,4000) });
const comfyFact = (labelEn,labelKo,en,ko=en) => ({labelEn,labelKo,...bilingual('value',en,ko)});
export async function createActivityService({dataDir,clock=()=>Date.now(),pollMs=1500}={}) {
  const store=await createActivityStore({dataDir,clock});
  const stamp=()=>new Date(clock()).toISOString();
  try { store.interruptActive(); } catch (error) { store.close(); throw error; }
  let providers={},timer=null,closed=false,closing=null,taskController=null;
  const boundary=createActivityOperations({store,getTaskController:()=>taskController,refreshActiveWork:observe});
  const handle=createActivityHttpHandler({operations:boundary.operations});
  function captureUnsafe(event){
    if(closed||!event)return;
    const j=event.data||event;
    let item, resolvedSyncSource = '';
    if(event.kind==='scan'){
      const kind=event.sourceKind||j.sourceKind,p=j.progress;
      if(!p?.startedAt)return;
      const stages=['metadata','thumbnails','search','relations'].filter(k=>p[k]);
      const failures=stages.reduce((n,k)=>n+(Number(p[k].failed)||0),0);
      const state=failures&&(p.status==='complete'||p.phase==='complete')?'partial':status(p.status);
      const scanId=activityId('scan:'+kind+':'+j.id+':'+(p.runId||p.startedAt));
      const baselineKey='scan-baseline:'+kind+':'+j.id;
      const baseline=event.baseline&&!store.getState(baselineKey);
      if(event.baseline&&!baseline)return;
      const pendingPreparation=!['discovering','indexing'].includes(p.phase)&&stages.some(k=>Number(p[k].total)>Number(p[k].completed||0)+Number(p[k].failed||0)+Number(p[k].skipped||0));
      const quiet=!baseline&&['watch','startup'].includes(p.trigger)&&![p.added,p.updated,p.missing].some(Number)&&!attention.has(state)&&!pendingPreparation&&!store.has(scanId);
      const expectedStages=kind==='gallery'?['metadata','thumbnails','search','relations']:kind==='models'?['metadata','thumbnails']:[];
      const completionProof=p.status==='complete'&&p.phase==='complete'&&!p.error&&!failures&&expectedStages.length>0&&expectedStages.every(k=>stages.includes(k))&&stages.every(k=>p[k].total!==null&&Number.isFinite(Number(p[k].total))&&Number(p[k].completed||0)+Number(p[k].skipped||0)>=Number(p[k].total));
      // A watcher may replace the source's run before its final preparation
      // receipt is published. A quiet successor must still settle that older
      // task when the owner confirms every preparation stage is finished.
      // Discovery alone is not completion evidence and stays quiet as before.
      if(quiet&&!completionProof)return;
      const observationKey='scan-observation:'+kind+':'+j.id;
      const observed=store.getState(observationKey);
      if(observed&&Date.parse(p.startedAt)<Date.parse(observed.startedAt))return;
      store.setState(observationKey,{id:scanId,startedAt:p.startedAt});
      // Exact-source owner evidence retires earlier warnings from Tasks only.
      // Their failure status, errors, timestamps and dismissal stay in History.
      if(completionProof)store.setState('task-scan-completion:'+kind+':'+j.id,{
        verified:true,startedAt:p.startedAt,finishedAt:p.updatedAt||stamp(),activityId:scanId,
      });
      for(const previous of store.unsettledSourceScans(j.id,kind)){
        if(previous.id===scanId||Date.parse(previous.startedAt)>Date.parse(p.startedAt))continue;
        // A restart warning is recoverable only from completed owner evidence;
        // a new scan merely starting must not rewrite that retained warning.
        if(previous.status==='interrupted'&&!completionProof)continue;
        if(completionProof){
          const previousFailures=previous.detail.errors?.length||(previous.detail.facts||[]).some(f=>/\([1-9]\d* failed\)/.test(f.value));
          const priorStage=(previous.detail.facts||[]).find(f=>f.labelEn==='Stage')?.value;
          const counters=p[priorStage];
          const facts=previousFailures?previous.detail.facts:(previous.detail.facts||[]).map(f=>f.labelEn==='Stage'?{...f,value:'complete'}:stages.includes(f.labelEn)?{...f,value:`${p[f.labelEn].completed||0} / ${p[f.labelEn].total}`} :f);
          store.record({...previous,status:previousFailures?'partial':'complete',phase:'complete',updatedAt:p.updatedAt||stamp(),finishedAt:p.updatedAt||stamp(),controls:[],progress:previousFailures?previous.progress:counters?progress(Number(counters.completed||0)+Number(counters.skipped||0),counters.total):previous.progress,detail:{...previous.detail,facts,...bilingual('message','A later scan confirmed this folder\'s preparation is complete. The earlier attempt is retained in history.','이후 스캔에서 이 폴더의 준비 완료를 확인했어요. 이전 시도는 기록에 보존돼요.'),completionObservation:{runId:p.runId||p.startedAt,startedAt:p.startedAt,updatedAt:p.updatedAt,stages:Object.fromEntries(stages.map(k=>[k,p[k]]))}}});
        }else{
          store.record({...previous,status:'canceled',updatedAt:stamp(),finishedAt:stamp(),controls:[],detail:{...previous.detail,...bilingual('message','A new scan of this folder replaced this attempt.','이 폴더의 새 스캔이 이전 시도를 이어받았어요.'),supersededByScanRunId:p.runId||p.startedAt}});
        }
      }
      if(quiet)return;
      if(baseline)store.setState(baselineKey,true);
      const base=kind==='models'?'/api/model-sources/':'/api/gallery/sources/';
      const controls=[];if(state==='running'||state==='queued')controls.push(control('pause','Pause','일시 정지',base+encodeURIComponent(j.id)+'/pause'));if(state==='paused'||attention.has(state))controls.push(control('resume','Resume','계속',base+encodeURIComponent(j.id)+'/resume'));
      const issues=(event.issues||[]).filter(i=>i.status==='failed').slice(0,50).map(i=>({message:text(i.error,2000),target:text(i.relativePath||i.file,1000)}));
      const stage=stages.find(k=>Number(p[k].total)>Number(p[k].completed||0)+Number(p[k].failed||0)+Number(p[k].skipped||0));
      const preparing=!['discovering','indexing'].includes(p.phase)&&stage;
      const done=preparing?Number(p[stage].completed||0)+Number(p[stage].failed||0)+Number(p[stage].skipped||0):p.indexed,total=preparing?p[stage].total:p.total;
      item={id:scanId,domain:'assets',action:'scan',titleEn:kind==='models'?'Model folder scan':'Gallery folder scan',titleKo:kind==='models'?'모델 폴더 스캔':'갤러리 폴더 스캔',target:j.name||j.path,status:state,createdAt:p.startedAt,startedAt:p.startedAt,updatedAt:p.updatedAt,finishedAt:ACTIVE.has(state)?null:p.updatedAt,progress:progress(done,total),route:route('assets',kind),controls,detail:{sourceId:j.id,sourceKind:kind,facts:[fact('Folder','폴더',j.path),...['added','updated','unchanged','missing'].map(k=>fact(k,{added:'추가',updated:'변경',unchanged:'변경 없음',missing:'누락'}[k],p[k]||0)),fact('Stage','단계',preparing?stage:p.phase),...stages.map(k=>fact(k,{metadata:'메타데이터',thumbnails:'썸네일',search:'검색 색인',relations:'관련 자산'}[k],`${p[k].completed||0} / ${p[k].total??'?'}${p[k].failed?` (${p[k].failed} failed)`:''}`))],errors:[...errors(p.error),...issues],message:failures?`${failures} preparation operations failed.`:''}};
    } else if(event.kind==='source-sync'){
      const p=j.civitaiSync;if(!p||(!p.total||!p.enabled)&&!store.getState('sync-run:'+j.id))return;
      const key='sync-run:'+j.id,old=store.getState(key);
      // The scheduler waits for local scans even when every remote result is cached.
      const noPendingWork=p.pending===0&&Number(p.completed)>=Number(p.total)&&!p.failed&&!p.previewFailed;
      const observedStatus=noPendingWork&&['waiting','queued'].includes(p.status)?'complete':p.status;
      const current=!p.enabled?'canceled':!p.total?'complete':observedStatus==='error'&&(p.matched>0||p.noMatch>0)?'partial':status(observedStatus);
      const restarted=old&&!ACTIVE.has(old.status)&&ACTIVE.has(current);
      const runId=!old||restarted?randomUUID():old.runId,createdAt=!old||restarted?(event.imported?p.updatedAt||stamp():stamp()):old.createdAt;
      if(current==='complete'&&old&&ACTIVE.has(old.status)&&p.enabled&&noPendingWork&&!p.error)resolvedSyncSource=j.id;
      store.setState(key,{runId,createdAt,status:current});
      const controls=[];
      if(['running','queued'].includes(current))controls.push(control('pause','Pause','일시 정지','/api/civitai/source-sync/'+j.id,{action:'pause'}));
      if(current==='paused'||attention.has(current))controls.push(control('resume',attention.has(current)?'Retry failed models':'Resume',attention.has(current)?'실패 모델 다시 시도':'계속','/api/civitai/source-sync/'+j.id,{action:attention.has(current)?'retry':'resume'}));
      item={id:activityId('source-sync:'+j.id+':'+runId),domain:'civitai',action:'source-sync',titleEn:'Folder Civitai sync',titleKo:'폴더 Civitai 동기화',target:j.name||j.path,status:current,createdAt,updatedAt:p.updatedAt||createdAt,progress:progress(p.completed,p.total,'models'),route:'#assets/models',controls,detail:{sourceId:j.id,sourceKind:'models',facts:[fact('Folder','폴더',j.path),fact('Matched','일치',p.matched||0),fact('No public match','공개 일치 정보 없음',p.noMatch||0),fact('Reused cache','캐시 재사용',p.cached||0),fact('Preview failures','미리보기 실패',p.previewFailed||0)],errors:[...errors(p.error),...(event.issues||[]).slice(0,50).map(i=>({message:text(i.error,2000),target:text(i.file,1000)}))]}};
    } else if(event.kind==='mcp-operation'){
      item=mcpAuditActivity(j,id=>store.has(id)?store.read(id):null);
    } else if(event.kind==='change'){
      item={...j,id:activityId('change:'+randomUUID()),status:'complete',createdAt:stamp(),updatedAt:stamp()};
    } else if(event.kind==='source'){
      const kind=event.sourceKind||j.sourceKind,key='source:'+kind+':'+j.id,previous=store.getState(key);
      const removed=event.action==='removed';if(!removed)store.setState(key,{id:j.id,name:j.name,path:j.path});
      const source=removed?(previous||j):j;
      item={id:activityId(key+':'+(removed?'removed':'registered')),domain:'assets',action:removed?'folder-removed':'folder-registered',titleEn:removed?'Folder removed':'Folder registered',titleKo:removed?'폴더 등록 해제':'폴더 등록',target:source.name||source.path||j.id,status:'complete',createdAt:event.at||stamp(),route:route('assets',kind),detail:{facts:[fact('Folder','폴더',source.path)],errors:[]}};
      if(removed){store.setState(key,{...source,removed:true});invalidateSource(j.id,kind);}
    } else if(event.kind==='civitai'){
      const state=status(j.status),controls=[];
      if(['running','queued'].includes(state))controls.push(control('cancel','Cancel','취소','/api/civitai/jobs/'+j.id+'/cancel'));
      if(['failed','interrupted','canceled'].includes(state))controls.push(control('retry','Retry','다시 시도','/api/civitai/jobs/'+j.id+'/retry'));
      item={id:activityId('civitai:'+j.id),domain:'civitai',action:j.kind,titleEn:j.kind==='download'?'Model download':'Civitai model sync',titleKo:j.kind==='download'?'모델 다운로드':'Civitai 모델 동기화',target:j.payload?.filename||j.destination||j.title,status:state,createdAt:j.createdAt,updatedAt:j.updatedAt,progress:progress(j.completed,j.total,j.kind==='download'?'bytes':'models'),route:route('civitai','search'),controls,detail:{facts:[fact('Destination','저장 위치',j.destination||j.result?.path||''),fact('Job ID','작업 ID',j.id)],errors:[...errors(j.error),...(j.results||[]).filter(r=>['error','failed'].includes(r.status)).slice(0,50).map(r=>({message:text(r.error,2000),target:text(r.id)}))],message:text(j.warning)}};
    } else if(event.kind==='component-hash'){
      const controls=[];
      if(j.status==='running')controls.push(control('pause','Pause','일시 정지','/api/components/hashes',{action:'pause',jobId:j.id}));
      if(j.status==='paused')controls.push(control('resume','Resume','계속','/api/components/hashes',{action:'resume',jobId:j.id}));
      item={id:activityId('component-hash:'+j.id),domain:'assets',action:'component-hash',titleEn:'Component indexing and SHA-256',titleKo:'보조 모델 인덱싱 및 SHA-256',target:j.current,status:status(j.status),createdAt:j.createdAt,updatedAt:j.updatedAt,finishedAt:j.finishedAt,progress:progress(j.completed,j.total,j.phase==='scan'?'folders':'files'),route:'#assets/components',controls,detail:{facts:[fact('Stage','단계',j.phase),fact('Failed files or folders','실패한 파일 또는 폴더',j.failed)],errors:errors(j.error)}};
    } else if(event.kind==='comfy-model-download'){
      const state=status(j.status),controls=[];
      if(['queued','running'].includes(state))controls.push(control('cancel','Cancel','취소','/api/comfy/model-hub/jobs/'+encodeURIComponent(j.id)+'/cancel'));
      if(['failed','interrupted','canceled'].includes(state))controls.push(control('retry','Retry','다시 시도','/api/comfy/model-hub/jobs/'+encodeURIComponent(j.id)+'/retry'));
      item={id:activityId('comfy-model-download:'+j.id),domain:'comfy',action:'model-download',titleEn:'Model Hub download',titleKo:'모델 허브 다운로드',target:j.bundleTitle||j.bundleId,status:state,createdAt:j.createdAt,updatedAt:j.updatedAt,finishedAt:j.finishedAt,progress:progress(j.completedBytes,j.totalBytes,'bytes'),route:'#comfy/model-hub',controls,detail:{facts:[fact('Environment','환경',j.environmentName||j.environmentId),fact('Model bundle','모델 구성',j.bundleTitle||j.bundleId),...(j.files||[]).slice(0,20).map(f=>fact('File','파일',f.path||f.filename))],errors:[...errors(j.error),...(j.files||[]).filter(f=>f.error).map(f=>({message:text(f.error,2000),target:text(f.path||f.filename,1000)}))],message:text(j.warning)}};
    } else if(event.kind==='asset-deletion'||event.kind==='asset-move'){
      if(j.status==='review')return;
      const model=j.kind==='model',moving=event.kind==='asset-move',members=j.items||[],completed=members.filter(i=>i.status==='completed').length,removed=members.filter(i=>i.asset?.recordRemoved).length;
      item={id:activityId(event.kind+':'+j.id),domain:'assets',action:moving?(model?'move':'gallery-move'):(model?'model-delete':'gallery-delete'),titleEn:moving?(model?'Model files moved':'Gallery files moved'):(model?'Model deletion':'Gallery file deletion'),titleKo:moving?(model?'모델 파일 이동':'갤러리 파일 이동'):(model?'모델 삭제':'갤러리 파일 삭제'),target:j.name||j.files?.[0]?.path,status:status(j.status),createdAt:j.createdAt,updatedAt:j.updatedAt,route:route('assets',model?'models':'gallery'),progress:members.length>1?progress(completed,members.length,'files'):null,detail:{facts:[fact('Selected assets','선택한 자산',members.length||1),...(moving?[fact('Destination','이동할 폴더',j.destination?.path)]:[comfyFact('Deletion method','삭제 방식',j.mode==='recycle'?'Recycle Bin':'Permanent deletion',j.mode==='recycle'?'휴지통':'영구 삭제'),...(members.length>1?[fact('Metadata records deleted','삭제된 메타데이터 기록',removed)]:[comfyFact('Metadata records','메타데이터 기록',j.asset?.recordRemoved?'Deleted':'Retained',j.asset?.recordRemoved?'삭제됨':'보존됨')])]),...(j.files||[]).slice(0,30).flatMap(f=>moving?[fact('From','이전 위치',f.from),fact('To','변경 위치',f.to)]:[fact('File','파일',f.path)])],errors:errors(j.error),operationId:j.id}};
    } else if(event.kind==='model-operation'){
      if(j.status==='review')return;
      const names={rename:['Model renamed','모델 이름 변경'],move:['Model moved','모델 이동'],quarantine:['Model moved to recovery','모델 복구함 이동'],restore:['Model restored','모델 복구']};
      const titles=names[j.action]||['Model file operation','모델 파일 작업'];
      item={id:activityId('model-operation:'+j.id),domain:'assets',action:j.action,titleEn:titles[0],titleKo:titles[1],target:j.files?.[0]?.from||j.modelId,status:status(j.status),createdAt:j.createdAt,updatedAt:j.updatedAt,route:route('assets','models'),detail:{facts:(j.files||[]).slice(0,20).flatMap(f=>[fact('From','이전 위치',f.from),fact('To','변경 위치',f.to)]),errors:errors(j.error),message:text((j.warnings||[]).join('\n')),operationId:j.id}};
    } else if(event.kind==='video-project-run'||event.kind==='video-project-export'){
      const exporting=event.kind==='video-project-export',state=j.status==='exporting'?'running':status(j.status),controls=[];
      if(!exporting&&['running','queued'].includes(state))controls.push(control('cancel','Stop sequence','장면 생성 중단','/api/comfy/environments/'+encodeURIComponent(j.environmentId)+'/video/projects/'+encodeURIComponent(j.projectId)+'/stop'));
      item={id:activityId(event.kind+':'+j.id),domain:'comfy',action:exporting?'video-export':'video-sequence',titleEn:exporting?'Video project export':'Video scene generation',titleKo:exporting?'영상 프로젝트 내보내기':'영상 장면 생성',target:j.name,status:state,createdAt:j.createdAt||j.startedAt,startedAt:j.startedAt,updatedAt:j.finishedAt||j.updatedAt||j.startedAt||j.createdAt,finishedAt:j.finishedAt,progress:progress(j.completed,j.total,'scenes'),route:route('composer','video'),controls,detail:{facts:[fact('Project','프로젝트',j.name),fact('Environment','환경',j.environmentName||j.environmentId),...(j.output?.filename?[fact('Output','출력',j.output.filename)]:[])],errors:errors(j.error),projectId:j.projectId,environmentId:j.environmentId}};
    } else if(event.kind==='comfy-job'||event.kind==='comfy-runtime'){
      const runtime=event.kind==='comfy-runtime',execution=j.kind==='execution'||j.mcpImageRequest===true||j.mcpComposerRequest===true,state=j.activityUnverified&&ACTIVE.has(status(j.status))?'interrupted':!runtime&&execution&&['submitting','unknown'].includes(j.status)?j.status==='submitting'?'queued':'running':status(j.status||j.state),controls=[];
      const operation=runtime?{facts:[],errors:errors(j.error)}:comfyOperationDetail(j,state);
      const base='/api/comfy/environments/'+encodeURIComponent(j.environmentId);
      const nodeNames=j.nodeNames?.length?j.nodeNames:(j.sourceRecovery||[]).map(r=>String(r.path||'').split(/[\\/]/).filter(Boolean).at(-1)).filter(Boolean);
      if(!runtime&&['queued','running'].includes(state)&&(j.kind==='execution'||j.canCancel))controls.push(control('cancel','Cancel','취소',base+(j.kind==='execution'?'/cancel':'/cancel-job'),j.kind==='execution'?{promptId:j.promptId}:{jobId:j.id}));
      item={id:activityId(event.kind+':'+j.id),domain:'comfy',action:runtime?'launch':j.kind||(execution?'execution':undefined),titleEn:runtime?'ComfyUI session':j.name||'ComfyUI operation',titleKo:runtime?'ComfyUI 실행 세션':j.origin==='composer-radio-preview'?'목소리 미리듣기':({execution:'워크플로 실행','core-update':'ComfyUI 업데이트','nodes-update':'커스텀 노드 업데이트','node-git-install':'Git 노드 설치','node-registry-install':'노드 설치','node-enable':'노드 활성화','node-disable':'노드 비활성화','node-remove':'노드 복구함 이동','node-restore':'노드 복원','node-dependencies':'노드 의존성 설치',diagnostic:'ComfyUI 진단'})[j.kind]||j.name||'ComfyUI 작업',target:runtime?j.name:j.target||j.name,status:state,createdAt:j.createdAt||j.submittedAt||j.startedAt,startedAt:j.startedAt||j.submittedAt,updatedAt:j.finishedAt||j.observedAt||j.startedAt||j.submittedAt,finishedAt:j.finishedAt,route:j.origin==='composer-image-remix'?route('composer','image'):['composer-radio','composer-radio-preview'].includes(j.origin)?route('director','radio'):j.origin==='composer-music'?route('composer','music'):route('comfy',runtime?'launcher':['core-update','nodes-update','git-update'].includes(j.kind)?'updates':execution?'workspace':'custom-nodes'),controls,detail:{...operation,facts:[fact('Environment','환경',j.environmentName||'Removed environment'),...(nodeNames.length?[fact('Packages','대상 패키지',nodeNames.join(', '))]:[]),...(j.exitCode!==undefined&&j.exitCode!==null?[fact('Exit code','종료 코드',j.exitCode)]:[]),...operation.facts,...(j.backup?[fact('Recovery copy','복구 사본',j.backup)]:[])],errors:[...operation.errors,...(j.activityUnverified?[bilingual('message','The previous ComfyUI execution has not yet been confirmed.','이전 ComfyUI 실행의 완료 여부를 아직 확인하지 못했어요.')]:[])],log:text(j.output,60000),logTruncated:text(j.output,Infinity).length>60000,environmentId:j.environmentId,runId:runtime?j.id:undefined}};
    } else if(event.kind==='prompt-reference'){
      const state=status(j.status),controls=[];if(state==='running')controls.push(control('cancel','Cancel','취소','/api/prompts/references/jobs/'+j.id+'/cancel'));
      item={id:activityId('prompt-reference:'+j.id),domain:'prompts',action:'ai',titleEn:'Reference image analysis',titleKo:'레퍼런스 이미지 분석',target:'',status:state,createdAt:j.createdAt,updatedAt:j.updatedAt,finishedAt:j.finishedAt,progress:progress(j.completed,j.total,'images'),route:route('composer','prompt'),controls,detail:{facts:[fact('Images','이미지',j.total)],errors:errors(j.error)}};
    } else if(event.kind==='voice'){
      const state=status(j.status),controls=[];if(['queued','running'].includes(state))controls.push(control('cancel','Cancel','취소','/api/voice/runs/'+j.id+'/cancel'));
      item={id:activityId('voice:'+j.id),domain:'prompts',action:'voice',titleEn:j.operation==='setup'?'Voice runtime setup':j.kind==='stt'?'Audio transcription':'Speech generation',titleKo:j.operation==='setup'?'음성 실행 환경 준비':j.kind==='stt'?'오디오 받아쓰기':'음성 생성',target:j.name||j.title||j.source?.name||j.settings?.text?.slice(0,80)||'',status:state,createdAt:j.createdAt,updatedAt:j.updatedAt,finishedAt:j.finishedAt,progress:null,route:route('composer','voice'),controls,detail:{facts:[fact('Phase','단계',j.phase||''),fact('Model','모델',j.settings?.modelId||j.settings?.model||'')],errors:errors(j.error?.message||j.error)}};
    } else if(event.kind==='radio-ai'){
      const state=status(j.status),controls=[];if(['queued','running'].includes(state))controls.push(control('cancel','Cancel','취소','/api/radio/ai/runs/'+j.id+'/cancel'));
      const titles={ideas:['Radio story ideas','라디오 이야기 아이디어'],script:['Radio script candidates','라디오 대본 후보'],polish:['Radio dialogue refinement','라디오 대사 다듬기'],performance:['Radio acting and pauses','라디오 연기·쉼 추천']}[j.kind]||['Radio script draft','라디오 대본 초안'];
      const phase={queued:['Queued','대기 중'],writing:['Writing script candidates','대본 후보 작성 중'],ideas:['Proposing story ideas','이야기 아이디어 추천 중'],polishing:['Polishing dialogue','대사 다듬는 중'],performance:['Suggesting acting and pauses','연기와 쉼 추천 중'],retrying:['Rewriting an overlapping option','겹치는 후보 다시 작성 중'],complete:['Complete','완료'],partial:['Partially complete','일부 완료'],failed:['Failed','실패'],canceled:['Canceled','취소됨'],interrupted:['Interrupted','중단됨']}[j.phase]||[j.phase,j.phase];
      const multiple=j.kind==='ideas'||j.kind==='script'&&Number(j.totalStages)>1;
      item={id:activityId('radio-ai:'+j.id),domain:'prompts',action:'radio-ai',titleEn:titles[0],titleKo:titles[1],target:j.title||'',status:state,createdAt:j.createdAt,updatedAt:j.updatedAt,finishedAt:j.finishedAt,progress:progress(j.completedStages,j.totalStages,multiple?'candidates':'stages'),route:route('director','radio'),controls,detail:{facts:[...(j.phase?[comfyFact('Phase','단계',...phase)]:[]),...(Number.isFinite(j.candidateCount)?[fact('Ready suggestions','완료된 제안',j.candidateCount)]:[])],errors:errors(j.error)}};
    } else if(event.kind==='director-operation'){
      const state=({succeeded:'complete',unknown:'interrupted',canceling:'running'})[j.status]||status(j.status);
      item={id:activityId('director-operation:'+j.id),domain:'comfy',action:'director-operation',titleEn:j.shotId?'Director shot generation':'Director film assembly',titleKo:j.shotId?'디렉터 샷 생성':'디렉터 필름 조립',target:j.title||'',status:state,createdAt:j.createdAt,updatedAt:j.updatedAt,finishedAt:j.finishedAt,progress:null,route:route('director','film'),controls:[],detail:{facts:[...(j.shotId?[fact('Shot','샷',j.shotId)]:[]),fact('Phase','단계',j.phase),fact('Operation','작업',j.operationId||j.id)],errors:errors(j.error),projectId:j.projectId,operationId:j.operationId||j.id,message:j.status==='unknown'?'The native submission outcome is unknown. Inspect this exact Director operation without resubmitting.':''}};
    } else if(event.kind==='director-ai'){
      const state=status(j.status),controls=[];
      if(['queued','running'].includes(state))controls.push(control('cancel','Cancel planning','계획 생성 취소','/api/director/projects/'+encodeURIComponent(j.projectId)+'/cancel-ai'));
      const revising=j.operation==='revise';
      item={id:activityId('director-ai:'+j.id),domain:'prompts',action:'director-ai',titleEn:revising?'Director plan revision':'Director story planning',titleKo:revising?'디렉터 계획 수정':'디렉터 이야기 계획',target:j.title||'',status:state,createdAt:j.createdAt,updatedAt:j.updatedAt,finishedAt:j.finishedAt,progress:progress(j.completedStages,j.totalStages,'stages'),route:route('director','film'),controls,detail:{facts:[fact('Phase','단계',j.phase)],errors:errors(j.error),projectId:j.projectId}};
    } else if(event.kind==='video-ai'){
      const state=status(j.status),controls=[];if(['queued','running'].includes(state))controls.push(control('cancel','Cancel','취소','/api/video/ideas/runs/'+j.id+'/cancel'));
      item={id:activityId('video-ai:'+j.id),domain:'prompts',action:'video-ai',titleEn:'Video concept suggestions',titleKo:'영상 구상 후보',target:'',status:state,createdAt:j.createdAt,updatedAt:j.updatedAt,finishedAt:j.finishedAt,progress:progress(j.completedStages,j.totalStages,'candidates'),route:route('composer','video'),controls,detail:{facts:[fact('Phase','단계',j.phase)],errors:errors(j.error)}};
    } else if(event.kind==='scene-production'){
      // A drama scene made cut by cut on a canvas (scene-production.mjs): the cut and step it is at, the cuts' progress.
      const state=status(j.status),controls=[];
      if(state==='running')controls.push(control('cancel','Stop after this cut','이 컷 뒤에 멈추기','/api/canvas/productions/'+encodeURIComponent(j.id)+'/stop'));
      item={id:activityId('scene-production:'+j.id),domain:'comfy',action:'scene-production',titleEn:'Drama scene production',titleKo:'드라마 장면 제작',target:text(j.step||j.title||'',400),status:state,createdAt:j.createdAt,updatedAt:j.updatedAt,finishedAt:ACTIVE.has(state)?null:j.updatedAt,
        progress:j.cuts?{completed:Math.max(0,Math.min(100,Number(j.percent)||0)),total:100,unit:'percent',label:text((j.made||0)+'/'+j.cuts+' cuts',80)}:null,
        route:j.boardId?'#director/canvas?board='+encodeURIComponent(j.boardId):route('director','canvas'),controls,detail:{facts:[fact('Step','단계',j.step||''),fact('Cuts','컷',(j.made||0)+'/'+(j.cuts||0))],errors:errors(j.error)}};
    } else if(event.kind==='influencer-assembly'){
      const current=status(j.status==='succeeded'?'complete':j.status==='stopping'?'running':j.status),controls=[];
      if(['queued','running'].includes(current))controls.push(control('cancel','Stop assembly','컷 연결 중지','/api/ai-influencer/works/'+encodeURIComponent(j.workId)+'/assembly/stop',{requestId:j.requestId}));
      item={id:activityId('influencer-assembly:'+j.id),domain:'comfy',action:'video-edit',titleEn:j.mode==='preview'?'Influencer preview assembly':'Influencer final assembly',titleKo:j.mode==='preview'?'인플루언서 미리보기 연결':'인플루언서 최종 영상 연결',target:j.workId,status:current,createdAt:j.createdAt,updatedAt:j.updatedAt,finishedAt:ACTIVE.has(current)?null:j.updatedAt,progress:progress(Math.round((j.progress||0)*100),100,'percent'),route:'#director/ai-influencer?work='+encodeURIComponent(j.workId),controls,detail:{facts:[fact('Work','작업',j.workId),fact('Snapshot','구성',j.snapshotDigest),...(j.saved?.path?[fact('Output','출력',j.saved.path)]:[])],errors:errors(j.error)}};
    } else if(event.kind==='image-remix'){
      const state=status(j.status),controls=[];if(['queued','running'].includes(state))controls.push(control('cancel','Cancel','취소','/api/image/remix/runs/'+j.id+'/cancel'));
      const analyzing=j.kind==='analysis';
      item={id:activityId('image-remix:'+j.id),domain:'prompts',action:'image-remix',titleEn:analyzing?'Image source analysis':'Image remix suggestions',titleKo:analyzing?'리믹스 원본 이미지 분석':'이미지 리믹스 후보',target:j.source?.name||'',status:state,createdAt:j.createdAt,updatedAt:j.updatedAt,finishedAt:j.finishedAt,progress:progress(j.completedStages,j.totalStages,'stages'),route:route('composer','image'),controls,detail:{facts:[fact('Phase','단계',j.phase),...(j.input?.modelName?[fact('AI model','AI 모델',j.input.modelName)]:[])],errors:errors(j.error)}};
    } else if(event.kind==='music-ai'){
      const state=status(j.status),controls=[];if(['queued','running'].includes(state))controls.push(control('cancel','Cancel','취소','/api/music/ai/runs/'+j.id+'/cancel'));
      const titles=j.kind==='ideas'?['Song idea suggestions','곡 아이디어 추천']:j.kind==='refine'?['Lyrics refinement','가사 다듬기']:['Lyric candidates','가사 후보 생성'];
      item={id:activityId('music-ai:'+j.id),domain:'prompts',action:'music-ai',titleEn:titles[0],titleKo:titles[1],target:'',status:state,createdAt:j.createdAt,updatedAt:j.updatedAt,finishedAt:j.finishedAt,progress:progress(j.completedStages,j.totalStages,'candidates'),route:route('composer','music'),controls,detail:{facts:[fact('Phase','단계',j.phase)],errors:errors(j.error)}};
    } else if(event.kind==='prompt-ai'){
      const state=status(j.status),controls=[];if(['queued','running'].includes(state))controls.push(control('cancel','Cancel','취소','/api/prompts/ai/runs/'+j.id+'/cancel'));
      item={id:activityId('prompt-ai:'+j.id),domain:'prompts',action:'ai',titleEn:j.kind==='refine'?'Prompt refinement':'Prompt candidates',titleKo:j.kind==='refine'?'프롬프트 다듬기':'프롬프트 후보 생성',target:'',status:state,createdAt:j.createdAt,updatedAt:j.updatedAt,finishedAt:j.finishedAt,progress:progress(j.completedStages,j.totalStages,'stages'),route:route('composer','prompt'),controls,detail:{facts:[fact('Phase','단계',j.phase)],errors:errors(j.error)}};
    } else if(event.kind==='studio'){
      if(!j.submissionId&&!['uploading','creating','partial','submitted','uncertain'].includes(j.state))return;
      item={id:activityId('studio:'+j.id+':'+(j.submissionId||'import')),domain:'civitai',action:'studio-submit',titleEn:j.kind==='article'?'Article draft submission':'Image post draft submission',titleKo:j.kind==='article'?'아티클 초안 전송':'이미지 게시물 초안 전송',target:j.title,status:status(j.state),createdAt:j.submissionStartedAt||j.updatedAt||j.createdAt,updatedAt:j.updatedAt,route:route('civitai','studio'),detail:{facts:[fact('Draft ID','초안 ID',j.id),...(j.remote?.url?[fact('Remote draft','전송된 초안',j.remote.url)]:[])],errors:errors(j.error),message:j.state==='uncertain'?'Check the remote draft before attempting another submission.':''}};
    } else if(event.kind==='prompt-saved'){
      const savedKey='prompt-saved:last:'+j.id;if(event.imported&&store.getState(savedKey)===j.updatedAt)return;store.setState(savedKey,j.updatedAt||'');
      const titles={saved:['Prompt saved','프롬프트 저장'],updated:['Saved prompt updated','저장된 프롬프트 수정'],removed:['Saved prompt removed','저장된 프롬프트 삭제']},t=titles[j.action]||titles.saved;
      item={id:activityId('prompt-saved:'+j.id+':'+(event.imported?j.updatedAt:randomUUID())),domain:'prompts',action:'prompt-'+j.action,titleEn:t[0],titleKo:t[1],target:j.title,status:'complete',createdAt:event.imported?j.updatedAt:stamp(),route:route('assets','prompts'),detail:{facts:[fact('Prompt ID','프롬프트 ID',j.id)],errors:[]}};
    }
    if(item){
      if(event.kind==='comfy-job'&&j.kind==='execution'&&typeof j.requestId==='string'&&/^[a-f0-9]{64}$/.test(j.requestFingerprint||'')){
        item.detail.executionAdmission={requestId:j.requestId,requestFingerprint:j.requestFingerprint,
          ...(j.promptId?{promptId:j.promptId}:{}),...(j.activityReservationId?{reservationId:j.activityReservationId}:{})};
      }
      if(event.kind==='comfy-job'&&!j.promptId&&(j.mcpImageRequest===true||j.mcpComposerRequest===true)&&typeof j.environmentId==='string')item.id=activityId('comfy-job:'+j.environmentId+':'+j.id);
      const phase=event.kind==='comfy-runtime'?j.state||j.status:event.kind==='comfy-job'?(j.status==='submitting'?'submitting':j.status==='unknown'?'checking':typeof j.stage==='string'?j.stage:j.stage?.id):event.kind==='scan'?j.progress?.phase:j.phase;
      if(typeof phase==='string'&&phase)item.phase=phase;
      if(event.kind==='comfy-job'&&j.kind==='execution'){
        item.progress=executionProgress(j);
        if(j.progress?.status==='disconnected')item.observationStatus='disconnected';
      }
      if(event.kind==='video-project-export'){
        // Project scene counts do not measure encoding or muxing. Only an
        // export owner's actual frame counter can give this stage a gauge.
        item.progress=progress(j.progress?.completedFrames,j.progress?.frameCount,'frames');
        const phase=j.progress?.stage||j.progress?.phase;
        if(typeof phase==='string'&&phase)item.phase=phase;
      }
      if(event.kind==='comfy-model-download'||event.kind==='civitai'&&j.kind==='download'){
        if(['builtin','aria2'].includes(j.transfer?.engine))item.transfer={engine:j.transfer.engine,resumed:j.transfer.resumed===true};
        item.resumeAvailable=j.resumeAvailable===true;
        if(item.resumeAvailable)for(const action of item.controls||[])if(action.action==='retry'){action.labelEn='Resume download';action.labelKo='이어받기';}
      }
      const removed=item.detail?.sourceId&&store.getState('source:'+item.detail.sourceKind+':'+item.detail.sourceId)?.removed;
      if(removed){item.controls=[];if(ACTIVE.has(item.status))item.status='interrupted';item.detail.message='This folder is no longer registered.';}
      const existed=store.has(item.id);
      if(existed&&['scan','source-sync'].includes(event.kind)&&event.issues===undefined&&attention.has(item.status)){const previous=store.read(item.id);if(previous.detail.errors?.length)item.detail.errors=previous.detail.errors;}
      const record=store.record(item);
      if(event.kind==='comfy-job'&&j.kind==='execution'&&j.promptId&&j.id===j.promptId){
        store.linkComfyReservation(item.id,j);
      }
      // Successful call receipts stay in Activity without crowding recent
      // generation Tasks. Failed calls remain visible for inspection.
      if(event.kind==='mcp-operation'&&item.status==='complete')store.dismiss(item.id);
      if(event.kind==='comfy-job'&&typeof j.requestId==='string'&&j.promptId&&j.id===j.promptId){
        const provisional=j.mcpImageRequest===true?(j.mcpImageAdvanced===true?'mcp-image-advanced-':'mcp-image-')+j.requestId
          :j.mcpComposerRequest===true&&typeof j.mcpComposerKind==='string'?'mcp-'+j.mcpComposerKind+'-'+j.requestId:null;
        if(provisional){
          store.linkIdentity(activityId('comfy-job:'+j.environmentId+':'+provisional),item.id);
          // Reconcile receipts emitted before admission IDs were scoped to
          // their environment. The store verifies the exact owner matches.
          store.linkIdentity(activityId('comfy-job:'+provisional),item.id);
        }
      }
      if(resolvedSyncSource){
        // A completed retry resolves the folder's current failures. Keep its
        // older attempts in history without leaving obsolete Tasks alerts.
        for(const previous of store.sourceRecords(resolvedSyncSource,'models')){
          if(previous.id===item.id||previous.action!=='source-sync'||!['failed','partial'].includes(previous.status))continue;
          store.record({...previous,controls:[],detail:{...previous.detail,...bilingual('message','A later sync of this folder completed without failures.','이 폴더의 이후 동기화가 실패 없이 완료됐어요.'),resolvedByActivityId:item.id}});
          store.dismiss(previous.id);
        }
      }
      if(event.imported&&!existed&&!ACTIVE.has(item.status)&&Date.parse(item.finishedAt||item.updatedAt||item.createdAt)<clock()-600000)store.dismiss(item.id);
      return record;
    }
  }
  function capture(event){if(closed)return;try{return measureRuntimeSync('activity.capture',()=>store.transaction(()=>captureUnsafe(event)));}catch(error){console.error('Activity recording failed:',text(error.message,1000));}}
  function seedSources(sources){if(closed)return;store.transaction(()=>{for(const source of sources)store.setState('source:'+source.sourceKind+':'+source.id,{id:source.id,name:source.name,path:source.path});});}
  function invalidateSource(id,kind){
    for(const record of store.sourceRecords(id,kind))store.record({...record,controls:[],status:ACTIVE.has(record.status)?'interrupted':record.status,updatedAt:stamp(),detail:{...record.detail,message:'This folder is no longer registered.'}});
  }
  function observe(){return measureRuntimeSync('activity.observe',()=>{
    if(closed)return {observedAt:stamp(),availability:{status:'partial',failedSources:['activity']}};
    const failedSources=[];
    for(const [kind,get]of Object.entries(providers)){
      const stage={'scan':'activity.providerScan','source-sync':'activity.providerSync','comfy-job':'activity.providerComfy'}[kind];
      try{measureRuntimeSync(stage,()=>{for(const data of get()||[])store.transaction(()=>captureUnsafe({kind,data,...(kind==='scan'?{sourceKind:data.sourceKind,issues:data.issues}:{}),...(kind==='prompt-saved'?{imported:true}:{})}));});}catch(error){failedSources.push(kind);console.error('Activity observation failed:',kind,text(error.message,1000));}
    }
    return {observedAt:stamp(),availability:{status:failedSources.length?'partial':'ready',failedSources}};
  });}
  function connect(next){if(closed||closing)return;providers=next;observe();if(timer)clearInterval(timer);timer=setInterval(observe,pollMs);timer.unref?.();}
  function stopObserving(){clearInterval(timer);timer=null;}
  function stop(){boundary.stop();stopObserving();}
  function drainOperations(){return boundary.drain();}
  function close(){
    if(closing)return closing;
    stop();
    closing=drainOperations().then(async()=>{closed=true;await store.close();});
    return closing;
  }
  function setTaskController(callback){if(callback!==null&&typeof callback!=='function')throw Object.assign(new Error('Use a task controller callback.'),{statusCode:400});taskController=callback;}
  return {capture,seedSources,connect,observe,handle,store,operations:boundary.operations,setTaskController,stopObserving,stop,drainOperations,close};
}
