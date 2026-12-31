import { reportEngine, reportEngineError } from './comfy-engine.js';
import { t } from './i18n.js';
import { readCharacterPack, importCharacterPack } from './character-pack.js';
import { workText } from './creation-text.js';
import { CHARACTER_RECIPE_IDS, CHARACTER_REFERENCE_ROLES, CHARACTER_BASE_REFERENCE_ROLES, createCharacterDraft, createCharacterStudioStore, buildCandidatePrompt } from './character-studio-state.js';
import { createCharacterStudioApi } from './character-studio-api.js';
import { createCharacterFaceSimilarity, characterFaceComparisonContext, characterFaceComparisonPresentation } from './character-face-similarity.js';
import { characterCandidateSettings, characterGenerationOutputContext, characterReferencePlan, characterReferenceSettings, assertCharacterReferenceRoom, replaceCharacterReference, applyCharacterEditedReceipt } from './character-generation-requests.js';
import { createCharacterStudioSync } from './character-studio-sync.js';
import { createCharacterReferenceQueue } from './character-reference-queue.js';
import { ROOM_ROLES } from './character-camera.js';
import { characterIsCanvasOnly, characterIsDeleted, characterIsPurged, characterCurrentView } from './character-studio-state.js';
import { environmentForNewWork } from './composer-execution-environment.js';
import { appRequestInit } from './app-request.js';

// One owner of character collection changes, generation receipts and edit returns.
export function createCharacterProject({signal,fetcher,toast,openImageEdit,storage,sessionStorage,pollMs,visible,
  paint,paintStatus,paintResults,paintLibrary,paintBatchStatus,paintFaceScores,repaintSynced,environments}){
  const tryScores=new Map();
  let defaultsTimer=null;
  const cs={referenceDefaults:{},
    collection:undefined,
    storageError:'',
    timer:undefined,
    polling:false,
    loading:false,
    loadEpoch:0,
    environments:[],
    catalog:null,
    editCatalog:null,
    catalogEnvironmentId:'',
    connectionError:'',
    selectedAsset:'',
    sharedReady:false,
    sharedStatus:{phase:'loading'},
    saveTimer:null,
    dirty:false,
    editVersion:0,
    syncPaintNeeded:false,
    syncRefreshNeeded:false,
    syncPaintTimer:null,
    referenceQueue:null,
    queuePlanId:'',
    queueLoadedSignature:'',
    queueRestoring:false,
    editOpening:false,editReturning:false,
    home:true,
    pendingOpenId:'',
    presentationEpoch:0,
    reviewRole:'',
    entryInitialized:false,
    viewStep:null,
    autoRun:null,wording:false,
    reviewWithBody:false,
    usedIn:{characterId:'',rows:null},
    faceWay:{spread:false,count:3,models:[...CHARACTER_RECIPE_IDS]},
    candidateRun:null,
    candidateLook:'',
    looking:{role:'',assetId:''}};
  const terminal=job=>['complete','failed','canceled'].includes(job.status);
  const tr = (key,values={}) => t('characterStudio.'+key,values);
  const ex = (key,values={}) => t('characterEvolution.'+key,values);
  const api = createCharacterStudioApi({fetcher}), store = createCharacterStudioStore({storage});
  // Words the person adds to a reference view's prompt for every character (the server keeps them; Director canvas uses them too).
  const defaultsUrl = '/api/character-studio/reference-defaults';
  const editedDefaults = new Set();
  // Read before they are ever written: words that could not be read are asked for again, never written over.
  let defaultsRead = null;
  const readDefaults = () => defaultsRead ??= Promise.resolve().then(() => fetcher(defaultsUrl,appRequestInit())).then(async response => {
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.defaults || typeof data.defaults !== 'object') throw new Error(data?.error?.message || tr('sharedSaveError'));
    if (data.setAside) toast(ex('defaultsSetAside',{name:data.setAside}),{kind:'error'});
    for (const [role,text] of Object.entries(data.defaults)) if (!editedDefaults.has(role)) cs.referenceDefaults[role]=text;
    if (visible() && cs.sharedReady) paintResults();
  }).catch(error => { defaultsRead = null; throw error; });
  void readDefaults().catch(() => {});
  function setReferenceDefault(role,value) {
    if (!CHARACTER_REFERENCE_ROLES.includes(role)) return;
    editedDefaults.add(role);
    const text=value.replace(/[\r\n]+/g,' ').slice(0,2000);
    if (text.trim()) cs.referenceDefaults[role]=text;
    else delete cs.referenceDefaults[role];
    clearTimeout(defaultsTimer);
    defaultsTimer=setTimeout(()=>{void readDefaults().then(()=>fetcher(defaultsUrl,appRequestInit({defaults:cs.referenceDefaults},{method:'PUT'})))
      .then(response=>{if(!response.ok)throw new Error(tr('sharedSaveError'));})
      .catch(error=>toast(error.message,{kind:'error'}));},500);
  }
  const faceSimilarity = createCharacterFaceSimilarity({api,onChange:()=>paintFaceScores()});
  const jobWaiters=new Map(),appliedEditTokens=new Set();
  const manualRequests=new Map(),contentSignature=row=>JSON.stringify(Object.fromEntries(Object.keys(row).filter(key=>!['saveKind','savedAt'].includes(key)).sort().map(key=>[key,row[key]])));
  // Untouched entry/New forms are presentation state, never shared characters.
  const transientIds=new Set();
  try { cs.collection=store.load(); } catch(error) { cs.collection={items:[],openIds:[],activeId:''}; cs.storageError=error.message; }
  const liveItems = () => cs.collection.items.filter(item=>!characterIsDeleted(item));
  // A person a canvas cast for itself is no work of this page (it opens by its id): it stands on its canvas.
  const ownItems = () => liveItems().filter(item=>!characterIsCanvasOnly(item)&&!transientIds.has(item.id));
  const current = () => liveItems().find(item=>item.id===cs.collection.activeId);
  const blankAppearance=JSON.stringify(createCharacterDraft().appearance);
  const blankCharacter=row=>!String(row.name||'').trim()&&!row.jobs?.length&&!row.candidates?.length&&!row.canonicalId&&!String(row.candidatePrompt||'').trim()&&JSON.stringify(row.appearance)===blankAppearance;
  const transientCapacityBlocked = () => transientIds.has(cs.collection.activeId)&&ownItems().length>=64;
  const currentView = () => characterCurrentView(current());
  // The home screen is a view, not a mutation of the saved workspace tabs.
  function clearReviewState(){cs.reviewRole='';cs.viewStep=null;cs.candidateLook='';cs.looking={role:'',assetId:''};tryScores.clear();backNotes.clear();}
  function showCharacter(id){const draft=liveItems().find(item=>item.id===id);if(!draft)return false;if(cs.collection.activeId!==id)clearReviewState();cs.presentationEpoch++;cs.home=false;cs.collection.activeId=id;if(!cs.collection.openIds.includes(id))cs.collection.openIds.push(id);cs.selectedAsset=draft.canonicalId||'';if(!visible())cs.pendingOpenId=id;return true;}
  async function openWork(value){
    if(signal?.aborted)return false;
    const id=typeof value==='string'?value:value?.characterId||value?.workId||value?.id;
    if(typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id))return false;
    const own=++cs.presentationEpoch;
    if(!cs.sharedReady){await sync.initialize();cs.sharedReady=true;}else await sync.loadLatest({apply:true});
    if(signal?.aborted||own!==cs.presentationEpoch)return false;
    if(!showCharacter(id))return false;
    await persist({touch:false});if(visible())await refresh();return !signal?.aborted;
  }
  const effectiveEnvironment = draft => cs.environments.some(row=>row.id===draft?.environmentId)?draft.environmentId:environmentForNewWork(cs.environments)?.id||'';
  const nativeBusy = () => cs.collection.items.some(item=>item.jobs.some(job=>!terminal(job)));
  const busy = () => cs.wording||cs.editOpening||cs.editReturning||!cs.sharedReady||nativeBusy()||Boolean(cs.referenceQueue?.isRunning());
  const pending = () => cs.collection.items.flatMap(draft=>draft.jobs.filter(job=>!terminal(job)).map(job=>({draft,job})));
  const canonical = () => current()?.candidates.find(row=>row.assetId===current().canonicalId);
  const referenceIdentityReady = () => Boolean(canonical());
  const recipe = () => cs.catalogEnvironmentId===effectiveEnvironment(current())?cs.catalog?.recipes?.find(row=>row.id===current()?.candidateRecipeId):null;
  function savedWorks(text='',trash=false){
    const query=text.trim().toLocaleLowerCase();
    return (trash?cs.collection.items.filter(row=>characterIsDeleted(row)&&!characterIsPurged(row)):ownItems()).filter(item=>!transientIds.has(item.id)&&(!query||[named(item),item.candidatePrompt,buildCandidatePrompt(item.appearance),tr(item.canonicalId?'identitySelected':'draft')].join(' ').toLocaleLowerCase().includes(query))).sort((a,b)=>String(b.savedAt||b.updatedAt).localeCompare(String(a.savedAt||a.updatedAt)));
  }
  const named = draft => draft.name||tr('untitled');
  const sync=createCharacterStudioSync({api,localStore:store,storage,sessionStorage,
    onState:applySharedState,
    onStatus:status=>{cs.sharedStatus=status;if(['conflict','error'].includes(status.phase))cs.storageError=status.message||tr('sharedSaveError');else if(status.phase==='saved')cs.storageError='';paintStatus();},
    onError:error=>{cs.storageError=error.message;paintStatus();}});
  function applySharedState(state,{pending=false}={}) {
    const before=JSON.stringify({items:cs.collection.items.map(contentSignature),openIds:cs.collection.openIds,activeId:cs.collection.activeId});
    const activeId=cs.collection.activeId,environmentId=effectiveEnvironment(current()),selection=cs.selectedAsset,existing=new Map(cs.collection.items.map(row=>[row.id,row]));
    const transient=cs.collection.items.filter(row=>transientIds.has(row.id)&&!state.items.some(value=>value.id===row.id)),transientOpen=cs.collection.openIds.filter(id=>transient.some(row=>row.id===id));
    for(const row of state.items)transientIds.delete(row.id);
    // Generation and polling retain draft/job objects across awaits. Reconcile
    // their contents without detaching those owners from the live collection.
    cs.collection.items=state.items.map(row=>{
      const draft=existing.get(row.id);if(!draft)return structuredClone(row);
      const jobs=new Map(draft.jobs.map(job=>[job.requestId,job]));
      const nextJobs=row.jobs.map(value=>{
        const job=jobs.get(value.requestId);if(!job)return structuredClone(value);
        for(const key of Object.keys(job))if(!Object.hasOwn(value,key))delete job[key];
        return Object.assign(job,structuredClone(value));
      });
      for(const key of Object.keys(draft))if(!Object.hasOwn(row,key))delete draft[key];
      Object.assign(draft,structuredClone(row),{jobs:nextJobs});return draft;
    });
    cs.collection.items.push(...transient);cs.collection.openIds=[...state.openIds,...transientOpen];cs.collection.activeId=transient.some(row=>row.id===activeId)?activeId:state.activeId;
    cs.selectedAsset=activeId===cs.collection.activeId&&current()?.candidates.some(row=>row.assetId===selection)?selection:current()?.canonicalId||'';
    if(cs.sharedReady&&environmentId!==effectiveEnvironment(current())){cs.catalog=null;cs.editCatalog=null;cs.catalogEnvironmentId='';cs.syncRefreshNeeded=true;if(cs.loading){cs.loadEpoch++;cs.loading=false;}}
    cs.storageError='';cs.dirty=pending;
    notifyJobWaiters();
    if(cs.referenceQueue&&!cs.referenceQueue.isRunning())restoreQueueView();
    const after=JSON.stringify({items:cs.collection.items.map(contentSignature),openIds:cs.collection.openIds,activeId:cs.collection.activeId});
    if(cs.sharedReady&&before!==after){cs.syncPaintNeeded=true;clearTimeout(cs.syncPaintTimer);cs.syncPaintTimer=setTimeout(repaintSynced,0);}
  }
  const generation=(target='candidate')=>target==='candidate'?current().generation:current().referenceGeneration[target];
  // Which model the LoRAs are for: the face model's own file (candidate) or the reference-edit model's.
  function loraModel(target){
    const r=target==='candidate'?recipe():null,fields=r?.modelFields||{};
    const files=[fields.modelName?.selected,r?.modelName,r?.defaults?.modelName,r?.models?.primary].filter(value=>typeof value==='string'&&value);
    return {label:r?.name||'',files};
  }
  cs.referenceQueue=createCharacterReferenceQueue({
    canRun:plan=>visible()&&current()?.id===plan.characterId&&current()?.canonicalId===plan.canonicalId&&!cs.storageError&&!cs.loading&&pending().every(({job})=>cs.referenceQueue.getStatus()?.roles.some(row=>row.requestId===job.requestId)),
    runRole:runReferenceRole,
    onChange:plan=>{
      if(cs.queueRestoring||!plan)return;
      const draft=cs.collection.items.find(row=>row.id===plan?.characterId&&!characterIsDeleted(row));
      if(!draft||draft.canonicalId!==plan.canonicalId)return;
      draft.referenceBatch=structuredClone(plan);cs.queuePlanId=draft.id;cs.queueLoadedSignature=JSON.stringify(plan);
      void persist({touchId:draft.id});
      paintBatchStatus();
    },
  });

  function notifyJobWaiters(){
    for(const [id,waiters] of jobWaiters){const job=cs.collection.items.flatMap(row=>row.jobs).find(row=>row.requestId===id);if(!job||!terminal(job)&&!['uncertain','unknown'].includes(job.status))continue;for(const waiter of waiters)waiter(job);jobWaiters.delete(id);}
  }
  function waitForJob(job,signal){
    if(terminal(job))return Promise.resolve({status:job.status,error:job.error});
    return new Promise((resolve,reject)=>{
      const done=value=>{signal?.removeEventListener('abort',abort);if(value?.status==='complete')resolve({status:'complete'});else reject(new Error(value?.error||tr('generationFailed')));};
      const abort=()=>{jobWaiters.get(job.requestId)?.delete(done);reject(Object.assign(new Error(ex('batchPaused')),{name:'AbortError'}));};
      if(signal?.aborted){abort();return;}
      if(!jobWaiters.has(job.requestId))jobWaiters.set(job.requestId,new Set());jobWaiters.get(job.requestId).add(done);signal?.addEventListener('abort',abort,{once:true});notifyJobWaiters();
    });
  }
  async function runReferenceRole({characterId,canonicalId,role,requestId,signal}){
    const draft=current();if(!draft||draft.id!==characterId||draft.canonicalId!==canonicalId)throw new Error(ex('targetChanged'));
    let job=draft.jobs.find(row=>row.requestId===requestId);
    if(job&&(job.kind!=='reference'||job.role!==role||job.canonicalId!==canonicalId))throw new Error(ex('targetChanged'));
    if(!job||job.preSubmitCanceled){await submitReference(role,{requestId,queued:true,signal,retainedJob:job});job=draft.jobs.find(row=>row.requestId===requestId);}
    if(!job)throw new Error(tr('generationFailed'));
    schedule();return waitForJob(job,signal);
  }
  function restoreQueueView(){
    if(cs.referenceQueue.isRunning())return;
    const draft=current(),signature=JSON.stringify(draft?.referenceBatch||null);if(cs.queuePlanId===(draft?.id||'')&&cs.queueLoadedSignature===signature)return;
    const saved=draft?.referenceBatch,roles=saved?.roles.filter(row=>CHARACTER_REFERENCE_ROLES.includes(row.role))||[],plan=roles.length?{...saved,roles}:null;
    cs.queueRestoring=true;try{cs.referenceQueue.restore(plan);cs.queuePlanId=draft?.id||'';cs.queueLoadedSignature=signature;}finally{cs.queueRestoring=false;}
  }
  async function receiveEditedAsset({context,asset}={}){
    if(signal?.aborted)return false;
    if(!context||!asset?.assetId||!openImageEdit)throw new Error(ex('editUnavailable'));
    if(!cs.sharedReady){await sync.initialize();cs.sharedReady=true;}
    clearTimeout(cs.saveTimer);await sync.flush();await sync.loadLatest({apply:true});
    if(signal?.aborted)return false;
    const find=()=>cs.collection.items.find(row=>row.id===context.characterId&&!characterIsDeleted(row));
    const validate=()=>{
      const draft=find();if(!draft||draft.lifecycleVersion!==context.expectedLifecycleVersion)throw new Error(ex('targetChanged'));
      const row=draft.references[context.role];
      if(row?.assetId===asset.assetId&&row.characterEditToken===context.token)return {draft,already:true};
      if(draft.canonicalId!==context.canonicalId||row?.assetId!==context.sourceAssetId||!CHARACTER_REFERENCE_ROLES.includes(context.role))throw new Error(ex('targetChanged'));
      if(draft.jobs.some(job=>!terminal(job)))throw new Error(workText('busy'));
      return {draft,already:false};
    };
    if(appliedEditTokens.has(context.token)){showCharacter(context.characterId);if(visible())await refresh();return {applied:true};}
    let checked=validate();if(checked.already){appliedEditTokens.add(context.token);showCharacter(context.characterId);if(visible())await refresh();return {applied:true};}
    const response=await fetcher('/api/gallery/images/'+encodeURIComponent(asset.assetId));const detail=await response.json();
    if(!response.ok||detail.mediaType!=='image'||detail.availability&&detail.availability!=='available')throw new Error(tr('assetError'));
    await sync.loadLatest({apply:true});if(signal?.aborted)return false;
    checked=validate();if(checked.already){showCharacter(context.characterId);if(visible())await refresh();return {applied:true};}
    const draft=checked.draft,row={assetId:asset.assetId,sourceId:detail.sourceId||'',width:detail.width||asset.width||0,height:detail.height||asset.height||0,name:detail.file||asset.name||'',origin:'character-edit',characterEditToken:context.token,sourceAssetId:context.sourceAssetId,approved:false};
    applyCharacterEditedReceipt(draft,context,row);
    // The returned asset must be saved before the room can request its comparison.
    cs.editReturning=true;
    try{
      if(!await persist({immediate:true,touchId:draft.id}))throw new Error(cs.storageError||tr('sharedSaveError'));
    }finally{cs.editReturning=false;if(visible())paintStatus();}
    const acknowledged=find(),accepted=acknowledged?.references[context.role];
    if(!acknowledged||acknowledged.lifecycleVersion!==context.expectedLifecycleVersion||accepted?.assetId!==row.assetId||accepted.characterEditToken!==context.token)throw new Error(ex('targetChanged'));
    appliedEditTokens.add(context.token);showCharacter(draft.id);
    if(visible())await refresh();return {applied:true};
  }
  /** Hands a reference to the touch-up screen, or with `say` to be changed by words. */
  async function editImage(role,say=false){
    if(busy()||!openImageEdit||!current()?.canonicalId)return;
    if(!CHARACTER_REFERENCE_ROLES.includes(role))return;
    const draft=current();
    cs.editOpening=true;paint();
    try{
      if(!await persist({immediate:true,touch:false}))throw new Error(tr('sharedSaveError'));
      if(characterIsDeleted(draft))throw new Error(ex('targetChanged'));
      const row=draft.references[role];if(!row)throw new Error(ex('targetChanged'));
      const opened=await openImageEdit({characterId:draft.id,canonicalId:draft.canonicalId,role,sourceAssetId:row.assetId,environmentId:effectiveEnvironment(draft),characterName:named(draft),expectedLifecycleVersion:draft.lifecycleVersion||0},say);if(opened===false)throw new Error(workText('busy'));
    }finally{cs.editOpening=false;if(visible())paint();}
  }
  async function lifecycle(action,id,expectedVersion){
    const target=cs.collection.items.find(row=>row.id===id);if(!target||characterIsPurged(target))throw new Error(ex('targetChanged'));
    const version=expectedVersion??target.lifecycleVersion;
    clearTimeout(cs.saveTimer);await sync.flush();const latest=await sync.loadLatest({apply:true});
    const saved=latest.state.items.find(row=>row.id===id);if(!saved||saved.lifecycleVersion!==version)throw new Error(ex('characterGone'));
    await api.lifecycle({revision:latest.revision,id,action});await sync.loadLatest({apply:true});
    if(action==='restore'){showCharacter(id);void persist({touch:false});}
    await refresh();paintLibrary();toast(ex(action==='restore'?'restored':action==='purge'?'purged':'trashed'));
  }
  function assertReferenceRoom(draft,role){
    try{assertCharacterReferenceRoom(draft,role);}catch{throw new Error(tr('historyLimit'));}
  }
  function replaceReference(draft,role,row){
    try{replaceCharacterReference(draft,role,row);}catch{throw new Error(tr('historyLimit'));}
  }

  function persist({immediate=false,touch=true,manual=false,touchId=cs.collection.activeId}={}) {
    const target=liveItems().find(row=>row.id===touchId),savedAt=new Date().toISOString();
    if(target&&transientIds.has(target.id)&&transientCapacityBlocked()&&(touch||manual)){cs.storageError=tr('limit');paintStatus();return Promise.resolve(false);}
    // A new character with nothing in it (no name, no face, the starting description, no words of its own) is not saved just because a setting was changed.
    if(target&&(manual||touch&&!blankCharacter(target)))transientIds.delete(target.id);
    if(target&&touch){target.updatedAt=savedAt;target.saveKind='auto';delete target.savedAt;manualRequests.delete(target.id);}
    if(manual&&target)manualRequests.set(target.id,{savedAt,signature:contentSignature(target)});
    const version=++cs.editVersion;cs.dirty=true;clearTimeout(cs.saveTimer);
    const snapshot=structuredClone(cs.collection);snapshot.items=snapshot.items.filter(row=>!transientIds.has(row.id));snapshot.openIds=snapshot.openIds.filter(id=>snapshot.items.some(row=>row.id===id));if(!snapshot.openIds.includes(snapshot.activeId))snapshot.activeId=snapshot.openIds[0]||'';
    for(const [id,request] of manualRequests){const row=snapshot.items.find(item=>item.id===id);if(!row||request.signature!==contentSignature(row)){manualRequests.delete(id);continue;}row.saveKind='manual';row.savedAt=request.savedAt;}
    const acknowledge=saved=>{
      for(const row of saved?.state?.items||[]){if(!characterIsDeleted(row))continue;const local=cs.collection.items.find(item=>item.id===row.id);if(local)Object.assign(local,row);else cs.collection.items.push(row);}
      cs.collection.openIds=cs.collection.openIds.filter(id=>cs.collection.items.some(row=>row.id===id&&!characterIsDeleted(row)));
      if(!cs.collection.openIds.includes(cs.collection.activeId))cs.collection.activeId=cs.collection.openIds[0]||'';
      for(const row of saved?.state?.items||[]){const local=cs.collection.items.find(item=>item.id===row.id);if(row.saveKind==='manual'&&local&&contentSignature(local)===contentSignature(row)){local.saveKind='manual';local.savedAt=row.savedAt;if(manualRequests.get(row.id)?.savedAt===row.savedAt)manualRequests.delete(row.id);}}
      paintLibrary();
      if(target&&characterIsDeleted(target)){cs.selectedAsset=current()?.canonicalId||'';paint();return false;}
      if(visible()&&!cs.home){syncFaceSimilarity();void faceSimilarity.refresh({onlyPending:true});}
      return true;
    };
    if(!cs.sharedReady){paintStatus();return Promise.resolve(false);}
    try{sync.stage(snapshot);}catch(error){cs.storageError=error.message;paintStatus();return Promise.resolve(false);}
    const save=async()=>{try{const saved=await sync.save(snapshot);const retained=acknowledge(saved);if(version===cs.editVersion)cs.dirty=false;cs.storageError='';paintStatus();return retained;}catch(error){cs.storageError=error.message;paintStatus();return false;}};
    paintStatus();if(immediate)return save();cs.saveTimer=setTimeout(()=>void save(),240);return Promise.resolve(true);
  }
  function facePresentation(role,assetId) {
    return characterFaceComparisonPresentation({role,assetId,canonicalId:currentView().canonicalId,state:faceSimilarity.state(),item:faceSimilarity.item(role,assetId)},tr);
  }
  function syncFaceSimilarity(notify=true){
    faceSimilarity.setContext(!cs.home&&referenceIdentityReady()?characterFaceComparisonContext(currentView()):null);
    if(notify)paintFaceScores();
  }
  // The tries of one view: every picture made for it (the earlier ones kept in its history and the one in use), newest first,
  // numbered in the order they were made. One is chosen here by looking at it large first — never by a single click.
  /** The chosen face still standing in for the upper body, in clothes: the pictures of the room are one bare body, so it is taken anew. */
  const dressed=(draft,role)=>role==='front'&&draft.references.front?.approved===false&&draft.references.front.assetId===draft.canonicalId;
  function roomReview(role){
    const draft=currentView(),row=draft.references[role],tries=triesFor(role);
    const look=(cs.looking.role===role&&tries.find(item=>item.row.assetId===cs.looking.assetId))||tries.find(item=>item.current);
    const other=Boolean(look&&!look.current),needed=ROOM_NEEDED.filter(name=>!draft.references[name]||dressed(draft,name));
    return {row,tries,look,other,needed,all:!cs.autoRun&&!other&&needed.length>1&&(!row||row.approved||needed.includes(role))};
  }
  function triesFor(role){
    const draft=currentView(),now=draft.references[role],seen=new Set(),rows=[];
    for(const row of [...(draft.referenceHistory[role]||[]),...(now?[now]:[])].reverse())if(row?.assetId&&!seen.has(row.assetId)){seen.add(row.assetId);rows.push(row);}
    return rows.map((row,index)=>({row,number:rows.length-index,current:row.assetId===now?.assetId}));
  }
  const thumbUrl=row=>row?.assetId?'/api/gallery/images/'+encodeURIComponent(row.assetId)+'/thumbnail':'';
  // The same picture lifted off its backdrop, so the person can stand in the room.
  const cutUrl=row=>row?.assetId?'/api/character-studio/cutout/'+encodeURIComponent(row.assetId):'';
  // How alike each try's face is to the chosen face (Character face comparison), asked once per picture and kept.
  function loadTryScores(role){
    if(!referenceIdentityReady()||['back','fullbodyBack','bodyBack'].includes(role))return;
    const identity=current().canonicalId;
    const ids=triesFor(role).map(item=>item.row.assetId).filter(id=>!tryScores.has(id));if(!ids.length)return;
    for(const id of ids)tryScores.set(id,null);
    void fetcher('/api/character-studio/face-similarity/score',appRequestInit({characterId:current().id,assetIds:ids}))
      .then(response=>response.ok?response.json():null).then(data=>{if(current()?.canonicalId!==identity)return;for(const item of data?.items||[])if(Number.isFinite(item?.score)){tryScores.set(item.assetId,item.score);}if(visible())paintResults();})
      // A failed request (server restarting, offline) is asked again only after a pause, never straight from the repaint it causes.
      .catch(()=>{if(current()?.canonicalId!==identity)return;if(visible())paintResults();setTimeout(()=>{if(current()?.canonicalId!==identity)return;for(const id of ids)if(tryScores.get(id)===null)tryScores.delete(id);if(visible())paintResults();},30000);});
  }
  function stepProgress(draft){
    const chosen=Boolean(draft.canonicalId),created=CHARACTER_BASE_REFERENCE_ROLES.filter(role=>draft.references[role]).length,approved=CHARACTER_BASE_REFERENCE_ROLES.filter(role=>draft.references[role]?.approved).length;
    return !draft.candidates.length?0:!chosen?1:created<CHARACTER_BASE_REFERENCE_ROLES.length?2:approved<CHARACTER_BASE_REFERENCE_ROLES.length?3:5;
  }
  const freshFace=draft=>!draft.canonicalId;
  function viewedStep(draft){const progress=Math.min(stepProgress(draft),4),last=draft.canonicalId?4:freshFace(draft)?1:progress;return Number.isInteger(cs.viewStep)&&cs.viewStep>=0&&cs.viewStep<=Math.max(progress,last)?cs.viewStep:Math.min(progress,draft.canonicalId?2:progress);}
  function displayRow(draft){return draft.covers?.find(row=>row.assetId===draft.coverId)||(draft.references.portrait?.approved?draft.references.portrait:null);}
  async function loadUsedIn(id){
    try{const list=(await (await fetcher('/api/canvas/boards',appRequestInit())).json())?.items||[],rows=[];
      for(const board of list){const data=await (await fetcher('/api/canvas/boards/'+encodeURIComponent(board.id),appRequestInit())).json().catch(()=>null);const cards=(data?.nodes||[]).filter(node=>node.kind==='character'&&node.characterId===id).length;if(cards)rows.push({id:board.id,name:board.name||'Canvas',cards});}
      if(cs.usedIn.characterId===id){cs.usedIn.rows=rows;if(visible())paintResults();}}
    catch{if(cs.usedIn.characterId===id){cs.usedIn.rows=[];if(visible())paintResults();}}
  }
  function studioMaking(){
    const draft=current(),roles=new Set(draft.jobs.filter(job=>!terminal(job)&&job.kind==='reference').map(job=>job.role));
    if(cs.autoRun?.role)roles.add(cs.autoRun.role);
    const plan=cs.referenceQueue.getStatus();if(plan?.characterId===draft.id)for(const row of plan.roles)if(row.phase==='running')roles.add(row.role);
    return roles;
  }
  const studioScore=(role,assetId)=>{if(!assetId)return null;const value=tryScores.get(assetId);if(Number.isFinite(value))return value;const shown=facePresentation(role,assetId);return shown.score?Number(shown.score):null;};
  async function refresh() {
    cs.syncRefreshNeeded=false;restoreQueueView();const epoch=++cs.loadEpoch, draft=cs.home?null:current();cs.catalog=null;cs.editCatalog=null;cs.catalogEnvironmentId='';if(!draft){cs.loading=false;paint();schedule();return;}
    cs.loading=true;cs.connectionError='';paint();
    try {
      const data=await environments();if(epoch!==cs.loadEpoch)return;
      cs.environments=data.items;
      const environmentId=effectiveEnvironment(draft);cs.catalogEnvironmentId=environmentId;
      if(environmentId){const rows=await Promise.allSettled([api.catalog(environmentId),api.editCatalog(environmentId)]);if(epoch!==cs.loadEpoch)return;if(rows[0].status==='fulfilled'){cs.catalog=rows[0].value;reportEngine(environmentId,'ready');}else throw rows[0].reason;cs.editCatalog=rows[1].status==='fulfilled'?rows[1].value:null;}
      else{cs.catalog=null;cs.editCatalog=null;}
    }catch(error){if(epoch===cs.loadEpoch){cs.connectionError=reportEngineError(cs.catalogEnvironmentId,error)?'':error.message;cs.catalog=null;cs.editCatalog=null;}}
    finally{if(epoch===cs.loadEpoch){cs.loading=false;paint();schedule();}}
  }
  /** The character this picture is a face of already, the one with its face decided first. */
  const withFace = assetId => ownItems().filter(row=>row.candidates.some(item=>item.assetId===assetId)).sort((a,b)=>Number(b.canonicalId===assetId)-Number(a.canonicalId===assetId))[0];
  function addDraft({entry=false}={}) {
    if(busy()&&!entry)return;
    if(!entry&&ownItems().length>=64)throw new Error(tr('limit'));
    cs.collection.items=cs.collection.items.filter(row=>!transientIds.has(row.id));cs.collection.openIds=cs.collection.openIds.filter(id=>!transientIds.has(id));transientIds.clear();
    const draft=createCharacterDraft();
    cs.collection.items.push(draft);cs.collection.openIds.push(draft.id);showCharacter(draft.id);transientIds.add(draft.id);void refresh();return draft;
  }
  function candidateSettings(draft) {
    const r=recipe();if(!r?.available)throw new Error(tr('unavailable'));
    return characterCandidateSettings(draft,r);
  }
  async function submitCandidate() {
    if(busy()||!current()||current().canonicalId||cs.loading)return;
    if(transientCapacityBlocked())throw new Error(tr('limit'));
    const draft=current(),settings=candidateSettings(draft),job={requestId:crypto.randomUUID(),environmentId:effectiveEnvironment(draft),kind:'candidate',owner:'advanced',status:'pending',settings,appearance:{...draft.appearance},recipeName:recipe().name,createdAt:new Date().toISOString()};
    draft.jobs.push(job);paint();if(!await persist({immediate:true})){draft.jobs=draft.jobs.filter(row=>row!==job);sync.stage?.(structuredClone(cs.collection));paint();throw new Error(tr('saveError'));}
    try{if(!visible())throw new Error(tr('requestPaused'));const result=await api.generateCandidate(job.environmentId,{requestId:job.requestId,settings,characterContext:characterGenerationOutputContext(draft,job),name:'Character Studio · '+named(draft)},{owner:job.owner});job.promptId=result.promptId||'';job.status=result.status==='failed'?'failed':'running';}
    catch(error){job.status=error.uncertain?'uncertain':'failed';job.error=error.message;toast(error.message,{kind:'error'});}
    await persist({immediate:true});paintStatus();schedule();return job;
  }
  // Face candidates made in one go: three from the chosen model (quick), or one from each model turned on (each has to be
  // loaded in turn, so it takes minutes). The same choice the Director canvas offers for a new character.
  async function runCandidates(){
    if(busy()||!current()||current().canonicalId||cs.loading||cs.candidateRun)return;
    const draft=current(),models=cs.faceWay.spread?CHARACTER_RECIPE_IDS.filter(id=>cs.faceWay.models.includes(id)&&cs.catalog?.recipes?.find(row=>row.id===id)?.available):Array(cs.faceWay.count).fill(draft.candidateRecipeId);
    if(!models.length)throw new Error(tr('faceWayNone'));
    const first=draft.candidateRecipeId;cs.candidateRun={total:models.length,done:0,stopped:false};paint();
    try{for(const model of models){if(cs.candidateRun.stopped||current()?.id!==draft.id||draft.canonicalId)break;
        draft.candidateRecipeId=model;let job=null;try{job=await submitCandidate();if(job)await waitForJob(job);}catch(error){if(job)toast(error.message,{kind:'error'});}
        cs.candidateRun.done+=1;paint();}}
    finally{if(cs.faceWay.spread&&!draft.canonicalId)draft.candidateRecipeId=first;cs.candidateRun=null;persist();if(visible())paint();}
  }
  // Every base view not approved yet, made the way the Director canvas makes them: each up to three times and held against the
  // chosen face (Character face comparison); a try alike enough is approved at once. A view none of whose tries is alike enough
  // keeps its most alike try, unapproved, for the person to choose. Back views show no face: their first try is approved.
  const ROOM_NEEDED=['front','portrait','back','fullbody'],AUTO_ROLES=ROOM_NEEDED,AUTO_ENOUGH={default:.7,profileLeft:.35,profileRight:.35,fullbody:.6},NO_FACE=['back','fullbodyBack'];
  /** null: no likeness was found in it; undefined: it could not be compared at all. */
  async function faceScoreOf(assetId){
    try{const response=await fetcher('/api/character-studio/face-similarity/score',appRequestInit({characterId:current().id,assetIds:[assetId]}));
      if(!response.ok)return undefined;
      const value=(await response.json())?.items?.[0]?.score;if(Number.isFinite(value)){tryScores.set(assetId,value);return value;}return null;}catch{return undefined;}
  }
  // Back views have no face to score: the signed-in AI looks at the tries beside the view they were turned from (the
  // upper-body front, or the full-body front) and says how surely each is the same person from behind (0–10, 7 is enough).
  // Without an AI to ask, the first try is approved as before.
  const backNotes=new Map();
  async function judgeBacks(role,tries){
    const base=current().references[role==='back'?'front':'fullbody'];if(!base?.assetId||tries.length<1)return null;
    try{const response=await fetcher('/api/character-studio/face-similarity/back-judge',appRequestInit({characterId:current().id,role,baseAssetId:base.assetId,assetIds:tries.map(row=>row.assetId)}));
      if(!response.ok)return null;const verdict=await response.json();
      for(const item of verdict?.items||[]){if(Number.isFinite(item?.score))tryScores.set(item.assetId,item.score/10);if(item?.note)backNotes.set(item.assetId,item.note);}
      for(const row of tries)row.score=tryScores.get(row.assetId)??0;return verdict;}
    catch{return null;}
  }
  // A try that is not the current reference becomes it again (the current one stays among the tries), approved or not.
  function adoptTry(draft,role,assetId,approved){
    const now=draft.references[role];
    if(assetId!==now?.assetId){const history=draft.referenceHistory[role]||[],previous=history.find(row=>row.assetId===assetId);if(!previous)return false;
      assertReferenceRoom(draft,role);
      const retained=[...history];if(now&&!retained.some(row=>row.assetId===now.assetId))retained.push({...now});draft.referenceHistory[role]=retained;draft.references[role]={...previous,canonicalId:draft.canonicalId,approved};}
    else draft.references[role].approved=approved;
    persist();return true;
  }
  /** The picture model takes English only: what the person wishes for is put into English before anything is asked of it. */
  async function englishWish(wish){
    if(!wish.trim())return '';
    cs.wording=true;paint();
    try{const response=await fetcher('/api/character-studio/wish',appRequestInit({text:wish})),data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error?.message||data.error||tr('generationFailed'));
      return data.english;}
    finally{cs.wording=false;paint();}
  }
  async function autoReferences(wanted=AUTO_ROLES,wish=''){
    if(busy()||!referenceIdentityReady()||cs.autoRun)return;
    const draft=current(),roles=wanted.filter(role=>!draft.references[role]?.approved);
    if(!roles.length){toast(tr('autoNothing'));return;}
    wish=await englishWish(wish);if(current()?.id!==draft.id)return;
    cs.autoRun={total:roles.length,done:0,role:'',attempt:0,stopped:false,review:[]};paint();
    try{for(const role of roles){if(cs.autoRun.stopped||current()?.id!==draft.id)break;cs.autoRun.role=role;if(ROOM_ROLES.includes(role))cs.reviewRole=role;const tries=[];
        for(let attempt=1;attempt<=3&&!cs.autoRun.stopped;attempt+=1){cs.autoRun.attempt=attempt;paint();let job=null;
          try{job=await submitReference(role,{queued:true,wish});if(!job||['failed','canceled'].includes(job.status))break;await waitForJob(job);}catch(error){toast(error.message,{kind:'error'});break;}
          const made=current().references[role];if(!made)break;
          if(NO_FACE.includes(role)){tries.push({assetId:made.assetId,score:null});
            cs.autoRun.judging=true;paint();const verdict=await judgeBacks(role,tries);cs.autoRun.judging=false;
            if(!verdict){made.approved=true;persist();break;}
            if(verdict.ok&&verdict.best&&adoptTry(draft,role,verdict.best,true))break;continue;}
          const score=await faceScoreOf(made.assetId);tries.push({assetId:made.assetId,score});
          if(score===undefined)break; // Nothing could compare it: more tries would not be judged either. It is left for the person.
          if(Number.isFinite(score)&&score>=(AUTO_ENOUGH[role]??AUTO_ENOUGH.default)){made.approved=true;persist();break;}}
        const now=current().references[role];
        if(tries.length&&!now?.approved){const best=tries.reduce((one,two)=>(two.score??-1)>(one.score??-1)?two:one,tries[0]);
          adoptTry(draft,role,best.assetId,false);cs.autoRun.review.push(role);}
        cs.autoRun.done+=1;paint();}}
    finally{const review=cs.autoRun?.review||[];cs.autoRun=null;if(visible())paint();if(review.length)toast(tr('autoReview',{views:review.map(role=>tr('role_'+role)).join(', ')}));}
  }
  async function submitReference(role,{requestId=crypto.randomUUID(),queued=false,signal,retainedJob,wish=''}={}) {
    if((queued?nativeBusy()||!cs.sharedReady:busy())||!referenceIdentityReady()||!CHARACTER_REFERENCE_ROLES.includes(role))return;
    const capability=cs.editCatalog?.editing?.flux3ReferenceEdit;
    if(!capability?.available||capability.outputSize?.available!==true)throw new Error(tr('referenceUnavailable'));
    const draft=current();assertReferenceRoom(draft,role);
    wish=await englishWish(wish);if(current()?.id!==draft.id)return;
    const plan=characterReferencePlan(characterCurrentView(draft),role,{canonical:canonical(),capability,added:cs.referenceDefaults,wish}),{generationSettings,replacementPrompt}=plan;
    if(generationSettings.loras.length&&capability.loraSupport?.available!==true)throw new Error(tr('referenceLoraUnavailable'));
    if(signal?.aborted)return;
    const job=retainedJob||{requestId,environmentId:effectiveEnvironment(draft),kind:'reference',role,canonicalId:draft.canonicalId,sourceAssetId:plan.sourceAssetId,...(plan.referenceAssetId?{referenceAssetId:plan.referenceAssetId}:{}),width:generationSettings.width,height:generationSettings.height,generationSettings,replacementPrompt,status:'pending',createdAt:new Date().toISOString()};
    if(retainedJob){job.status='pending';delete job.error;delete job.preSubmitCanceled;}else draft.jobs.push(job);
    paint();if(!await persist({immediate:true})){if(!retainedJob)draft.jobs=draft.jobs.filter(row=>row!==job);sync.stage?.(structuredClone(cs.collection));paint();throw new Error(tr('saveError'));}
    const checkAdmission=()=>{if(signal?.aborted||!visible())throw Object.assign(new Error(ex('batchPaused')),{name:'AbortError',preSubmitCanceled:true});};
    try{
      checkAdmission();
      const source=await api.prepareReferenceSource(job.environmentId,{assetId:job.sourceAssetId}),reference=job.referenceAssetId?await api.prepareReferenceSource(job.environmentId,{assetId:job.referenceAssetId}):null;
      job.sourceWidth=source.width;job.sourceHeight=source.height;
      checkAdmission();
      const canvas=document.createElement('canvas');canvas.width=source.width;canvas.height=source.height;const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
      const settings=characterReferenceSettings({generationSettings,replacementPrompt,referenceAssetId:job.referenceAssetId},{source,reference,maskDataUrl:canvas.toDataURL('image/png'),capability});
      job.settings={...settings};delete job.settings.maskDataUrl;if(!await persist({immediate:true}))throw new Error(tr('saveError'));
      checkAdmission();
      const result=await api.generateReference(job.environmentId,{requestId:job.requestId,settings,characterContext:characterGenerationOutputContext(draft,job),name:'Character Studio · '+named(draft)+' · '+role});job.nativeId=result.nativeId||'';job.status=result.status==='failed'?'failed':'running';
    }catch(error){job.status=error.preSubmitCanceled?'canceled':error.uncertain?'uncertain':'failed';if(error.preSubmitCanceled)job.preSubmitCanceled=true;job.error=error.message;if(!error.preSubmitCanceled)toast(error.message,{kind:'error'});}
    await persist({immediate:true});notifyJobWaiters();paintStatus();schedule();return job;
  }
  function schedule() {clearTimeout(cs.timer);if(visible()&&pending().length)cs.timer=setTimeout(()=>void poll(),pollMs);}
  async function poll() {
    if(cs.polling)return;const active=pending()[0];if(!active)return;
    cs.polling=true;const {draft,job}=active,before=JSON.stringify(job);
    try{
      const result=job.kind==='candidate'?await api.getCandidateJob(job.environmentId,job.requestId,{owner:job.owner||'legacy'}):await api.getReferenceJob(job.environmentId,job.requestId);
      if(terminal(job))return;
      job.promptId=result.promptId||job.promptId||'';job.nativeId=result.nativeId||job.nativeId||'';
      if(['failed','canceled'].includes(result.status)){job.status=result.status;job.error=tr(result.status==='canceled'?'generationCanceled':'generationFailed');}
      else if(result.status==='complete'){
        job.status='saving';if(!await persist({immediate:true,touchId:draft.id}))throw new Error(tr('saveError'));
        const fileIndex=result.outputs?.[0]?.index;
        if(job.kind==='candidate'&&!Number.isInteger(fileIndex)&&!result.asset?.assetId)throw new Error(tr('outputPending'));
        const saved=result.asset?.assetId?result:job.kind==='candidate'?await api.saveCandidate(job.environmentId,{requestId:job.requestId,fileIndex},{owner:job.owner||'legacy'}):await api.saveReference(job.environmentId,{requestId:job.requestId,name:'Character Studio · '+named(draft)+' · '+job.role});
        const asset=saved.asset||saved;if(!asset.assetId)throw new Error(tr('outputPending'));
        const row={assetId:asset.assetId,sourceId:asset.sourceId||'',environmentId:job.environmentId,requestId:job.requestId,promptId:job.promptId,nativeId:job.nativeId||'',settings:job.settings,recipeName:job.recipeName||'FLUX.3',width:result.result?.width||job.settings?.width||job.width||0,height:result.result?.height||job.settings?.height||job.height||0,approved:false,...(job.appearance?{appearance:{...job.appearance}}:{})};
        if(job.kind==='candidate'){if(!draft.candidates.some(item=>item.assetId===row.assetId))draft.candidates.push(row);if(draft.id===cs.collection.activeId)cs.selectedAsset=row.assetId;}
        else if(draft.canonicalId===job.canonicalId)replaceReference(draft,job.role,{...row,sourceAssetId:job.sourceAssetId||job.canonicalId});
        job.assetId=row.assetId;job.status='complete';delete job.error;
      } else job.status='running';
    }catch(error){job.error=error.message;job.status='uncertain';}
    finally{cs.polling=false;if(JSON.stringify(job)!==before)await persist({immediate:true,touchId:draft.id});notifyJobWaiters();if(visible()){if(terminal(job))paint();else paintStatus();}if(pending()[0]?.job.status!=='uncertain')schedule();}
  }
  // An imported character whose ID is already here comes in as a new character starting from the same chosen face.
  function importedCopy(item){
    const face=item.candidates.find(row=>row.assetId===item.canonicalId);
    return createCharacterDraft({name:(named(item)+' · '+tr('imported')).slice(0,160),appearance:item.appearance,environmentId:item.environmentId,candidateRecipeId:item.candidateRecipeId,
      generation:item.generation,referenceGeneration:item.referenceGeneration,candidates:face?[structuredClone(face)]:[],canonicalId:face?.assetId||'',saveKind:'auto'});
  }
  async function importFile(file) {
    if(!file||busy())return;
    if(file.name?.toLowerCase().endsWith('.awiw-character-pack')){
      const pack=await readCharacterPack(file);clearTimeout(cs.saveTimer);await sync.flush();const saved=await importCharacterPack({fetcher,pack});await sync.loadLatest({apply:true});
      const imported=liveItems().find(row=>row.id===saved.characterId);if(!imported)throw new Error(tr('sharedSaveError'));
      showCharacter(imported.id);void persist({touch:false});await refresh();toast(ex('packImportComplete'));return;
    }
    if(file.size>4*1024*1024)throw new Error(tr('importTooLarge'));
    const incoming=store.importJSON(await file.text()),working=structuredClone(cs.collection),rows=[];
    for(const item of incoming.items){const existing=working.items.find(row=>row.id===item.id);if(characterIsDeleted(existing))continue;if(characterIsDeleted(item)){if(!existing)rows.push(item);continue;}if(existing){rows.push(importedCopy(item));}else rows.push(item);}
    if([...working.items,...rows].filter(row=>!characterIsDeleted(row)&&!characterIsCanvasOnly(row)).length>64)throw new Error(tr('limit'));
    working.items.push(...rows);working.openIds=working.openIds.filter(id=>working.items.some(row=>row.id===id&&!characterIsDeleted(row)));
    const added=rows.filter(row=>!characterIsDeleted(row));working.openIds.push(...added.map(row=>row.id));if(added.length)working.activeId=added[0].id;if(!working.openIds.includes(working.activeId))working.activeId=working.openIds[0]||'';
    cs.collection=store.importJSON(store.exportJSON(working));
    if(added.length)showCharacter(added[0].id);cs.selectedAsset=current()?.canonicalId||'';persist({touch:false});await refresh();
  }
  async function chooseAsset(role,value,isCurrent,signal){
    if(busy()||!current()||(role?!current().canonicalId:Boolean(current().canonicalId)))return false;
    if(role&&!CHARACTER_REFERENCE_ROLES.includes(role))return false;
    const draft=current(),draftId=draft.id,anchor=draft.canonicalId,epoch=cs.loadEpoch;
    const response=await fetcher('/api/gallery/images/'+encodeURIComponent(value.assetId),{signal:signal});
    const asset=await response.json();if(!response.ok)throw new Error(asset.error?.message||tr('assetError'));
    if(asset.mediaType!=='image')throw new Error(tr('assetError'));
    if(!visible()||!isCurrent()||epoch!==cs.loadEpoch||current()?.id!==draftId||draft.canonicalId!==anchor||busy())return false;
    const row={assetId:value.assetId,sourceId:asset.sourceId||'',name:value.name||'',width:asset.width||0,height:asset.height||0,origin:'assets'};
    if(role){replaceReference(draft,role,row);persist();paint();return true;}
    if(!draft.candidates.some(item=>item.assetId===row.assetId))draft.candidates.push(row);
    cs.selectedAsset=row.assetId;persist();paint();return true;
  }
  function chooseFace(row){
    const draft=current();
    if(!row||busy()||draft.canonicalId||!draft.candidates.includes(row))return;
    cs.selectedAsset=row.assetId;
    if(row.appearance)draft.appearance={...row.appearance};
    draft.canonicalId=row.assetId;draft.references.front={...row,approved:!row.appearance||row.appearance.outfit==='swimwear'};
    cs.viewStep=2;cs.reviewRole='';persist();paint();
  }
  async function batch(roles,resume=false,retry=false){
    if(!referenceIdentityReady())return;
    if(!resume&&!retry&&!roles.length)throw new Error(ex('batchChoose'));
    const input={characterId:current().id,canonicalId:current().canonicalId};
    const result=retry?cs.referenceQueue.retryFailed():cs.referenceQueue.start(resume?{...input,resume:true}:{...input,roles});paintBatchStatus();
    await result;if(visible())paint();
  }
  return {cs,savedWorks,withFace,chooseFace,chooseAsset,batch,tr,ex,api,store,setReferenceDefault,faceSimilarity,tryScores,transientIds,current,currentView,showCharacter,openWork,effectiveEnvironment,nativeBusy,busy,pending,canonical,recipe,named,sync,generation,loraModel,receiveEditedAsset,editImage,lifecycle,persist,syncFaceSimilarity,thumbUrl,cutUrl,loadTryScores,viewedStep,displayRow,loadUsedIn,studioMaking,studioScore,roomReview,refresh,addDraft,runCandidates,ROOM_NEEDED,AUTO_ROLES,NO_FACE,backNotes,autoReferences,submitReference,poll,importFile,adoptTry,schedule};
}
