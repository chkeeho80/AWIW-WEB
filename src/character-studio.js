import { t, getLocale } from './i18n.js';
import './locales/character-studio.js';
import './locales/character-evolution.js';
import { exportCharacterPack, readCharacterPack, importCharacterPack } from './character-pack.js';
import { renderComposerWorkbar, renderWorkDialogs, renderSavedWorkRow, renderSavedWorkControls, workText } from './composer-workbar.js';
import { renderComposerIconButton } from './composer-controls.js';
import { renderComposerStart } from './composer-start.js';
import { renderComposerRecentWorks,bindComposerRecentImages } from './composer-recent.js';
import { createImageEditSourcePicker } from './image-edit-source-picker.js';
import { createComposerLoraPicker } from './composer-lora-picker.js';
import { renderCharacterLoraRows } from './character-lora-view.js';
import { resolveComposerLoraAsset, safeComposerLoraPreviewUrl } from './composer-lora-assets.js';
import { APPEARANCE_GROUPS, CHARACTER_AGE_MIN, CHARACTER_AGE_MAX, CHARACTER_HEIGHT_MIN, CHARACTER_HEIGHT_MAX, CHARACTER_RECIPE_IDS, CHARACTER_REFERENCE_ROLES, CHARACTER_EXPRESSION_REFERENCE_ROLES, CHARACTER_BASE_REFERENCE_ROLES, CHARACTER_BODY_REFERENCE_ROLES, createCharacterDraft, createCharacterStudioStore, buildCandidatePrompt } from './character-studio-state.js';
import { createCharacterStudioApi } from './character-studio-api.js';
import { createCharacterFaceSimilarity, characterFaceComparisonContext, characterFaceComparisonPresentation } from './character-face-similarity.js';
import { createCharacterDeletionDialog } from './character-delete-dialog.js';
import { createProductionMediaPreview } from './production-media-preview.js';
import { characterCandidateSettings, characterGenerationOutputContext, characterReferencePlan, characterReferenceSettings, assertCharacterReferenceRoom, replaceCharacterReference, applyCharacterEditedReceipt } from './character-generation-requests.js';
import { createCharacterStudioSync } from './character-studio-sync.js';
import { mergeCharacterCollections } from './character-studio-merge.js';
import { createWorkbenchRegionPanel } from './workbench-region-panel.js';
import { createCharacterReferenceQueue } from './character-reference-queue.js';
import { mountCharacterScene } from './character-stage-scene.js';
import { characterStageView, characterStageSentence, characterStageTray,CHARACTER_STAGE_MORE_WORDS} from './character-stage-view.js';
import { ss, noteStudioFlight, mountStudioStage } from './character-studio-stage.js';
import { rr, ROOM_ROLES, characterRoomView, mountCharacterRoom, mountCharacterPick, characterLineView, mountCharacterLine } from './character-room.js';
import { createCharacterRoomVoice } from './character-room-voice.js';
import { normalizeCharacterGeneration, characterReferencePrompt, characterCandidatePrompt, characterIsDeleted, characterIsPurged, createCharacterVariant, createPurgedCharacter, characterReferenceUsesSourceAppearance, characterVersionView, characterVersionNeedsRepresentative } from './character-studio-state.js';
// Appearance values that are numbers: every one in the range can be chosen from the list or typed.
const NUMBER_FIELDS = { age: [CHARACTER_AGE_MIN, CHARACTER_AGE_MAX], height: [CHARACTER_HEIGHT_MIN, CHARACTER_HEIGHT_MAX] };

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const terminal = job => ['complete','failed','canceled'].includes(job.status);
const imageUrl = row => row?.assetId ? '/api/gallery/images/'+encodeURIComponent(row.assetId)+'/file' : '';
const skinColors = {fair:'#f4d9c6',light:'#e6bc99',medium:'#c89573',tan:'#ac7854',brown:'#87583d',deep:'#533728'};

/** A character owns its selected identity and references; generation stays with existing Image owners. */
export function createCharacterStudio({icon=()=>'',toast=()=>{},openVideo,openInfluencer,openImageEdit,fetcher=(...args)=>fetch(...args),storage,sessionStorage,pollMs=2200,readOnly=globalThis.document?.querySelector('meta[name="awiw-character-preview"]')?.content==='read-only'}={}) {
  const tr = (key,values) => t('characterStudio.'+key,values);
  const ex = (key,values) => t('characterEvolution.'+key,values);
  const api = createCharacterStudioApi({fetcher}), store = createCharacterStudioStore({storage});
  // Words the person adds to a reference view's prompt for every character (the server keeps them; Director canvas uses them too).
  let referenceDefaults = {}, defaultsTimer = null;
  const defaultsUrl = '/api/character-studio/reference-defaults';
  void Promise.resolve().then(() => fetcher(defaultsUrl)).then(response => response?.ok ? response.json() : null).then(data => { if (data?.defaults && typeof data.defaults === 'object') referenceDefaults = data.defaults; }).catch(() => {});
  const saveReferenceDefaults = () => { clearTimeout(defaultsTimer); defaultsTimer = setTimeout(() => { void fetcher(defaultsUrl, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify({ defaults: referenceDefaults }) }).catch(() => {}); }, 500); };
  const faceSimilarity = createCharacterFaceSimilarity({api,onChange:()=>paintFaceScores()});
  let collection, storageError='', initialLoadFailed=false, host, events, timer, polling=false, loading=false, loadEpoch=0;
  const permanentDeletion=createCharacterDeletionDialog({getRoot:()=>host,fetcher,escapeHtml:esc,
    isCurrent:snapshot=>Boolean(host&&sharedStatus.revision===snapshot.revision&&collection?.items.some(row=>row.id===snapshot.id&&characterIsDeleted(row)))});
  const mediaPreview=createProductionMediaPreview({getRoot:()=>host,labels:key=>tr({preview:'viewLarger',close:'closePreview',error:'previewError'}[key])});
  let environments=[], catalog=null, editCatalog=null, catalogEnvironmentId='',connectionError='', selectedAsset='', activeGroup='identity',sourceTarget='',sourceSelection=0;
  let sharedReady=readOnly,sharedStatus={phase:'loading'},saveTimer=null,dirty=false,editVersion=0,generationRole='',loraTarget='candidate',workQuery='',syncPaintNeeded=false,syncRefreshNeeded=false,syncPaintTimer=null;
  let libraryMode='works',lifecycleRequest=null,referenceQueue=null,queuePlanId='',queueLoadedSignature='',queueRestoring=false,versionFocusId='',editOpening=false,home=true,pendingOpenId='',presentationEpoch=0,reviewRole='',entryInitialized=false;
  const jobWaiters=new Map(),appliedEditTokens=new Set();
  let viewStep=null;
  // The stage before a face is chosen: which word of the sentence is open, and the drawing on it.
  let stageWord='',stageMore=false,stageSent=false,stageScene=null,studioStop=()=>{};
  // Scene outfits: what is being drawn (per character|outfit), the new outfit being written, the last refusal.
  let outfitWork={},outfitDraft={name:'',wear:''},outfitError='';
  let autoRun=null,reviewWithBody=false,lastClickX=0,usedIn={characterId:'',rows:null},angleSet={characterId:'',data:undefined,job:null},coverState={characterId:'',theme:'normal',running:false,made:0,error:''};
  let faceWay={spread:false,models:[...CHARACTER_RECIPE_IDS]},candidateRun=null,candidateLook='';
  let looking={role:'',assetId:''};const tryScores=new Map();const scoresPending=new Set();
  const loraPresentations=new Map(),loraAttempted=new Set(),loraDetails=new Map(),loraLoads=new Map();
  const profilePanel=createWorkbenchRegionPanel({key:'character-profile',label:()=>ex('profile'),defaultWidth:300,min:280,max:440,maxRatio:.38,collapsible:false});
  const generationPanel=createWorkbenchRegionPanel({key:'character-generation',label:()=>tr('generationPanel'),prefix:'character-generation',defaultWidth:340,min:300,max:480,maxRatio:.58,collapsible:false});
  let pointerActive=false,deferredFullPaint=false,deferredResultPaint=false;
  const manualRequests=new Map(),contentSignature=row=>JSON.stringify(Object.fromEntries(Object.keys(row).filter(key=>!['saveKind','savedAt'].includes(key)).sort().map(key=>[key,row[key]])));
  // Untouched entry/New forms are presentation state, never shared characters.
  const transientIds=new Set();
  try { collection=store.load(); } catch(error) { collection={items:[],openIds:[],activeId:''}; storageError=error.message; initialLoadFailed=true; }
  let localBaseline=structuredClone(collection);
  const liveItems = () => collection.items.filter(item=>!characterIsDeleted(item));
  const current = () => liveItems().find(item=>item.id===collection.activeId);
  const blankAppearance=JSON.stringify(createCharacterDraft().appearance);
  const blankCharacter=row=>!String(row.name||'').trim()&&!row.candidates?.length&&!row.canonicalId&&!String(row.candidatePrompt||'').trim()&&JSON.stringify(row.appearance)===blankAppearance;
  const transientCapacityBlocked = () => transientIds.has(collection.activeId)&&liveItems().filter(item=>!transientIds.has(item.id)).length>=64;
  const currentView = () => characterVersionView(current(),collection.items);
  // The home screen is a view, not a mutation of the saved workspace tabs.
  function showCharacter(id){const draft=liveItems().find(item=>item.id===id);if(!draft)return false;if(collection.activeId!==id){reviewRole='';viewStep=null;}presentationEpoch++;home=false;collection.activeId=id;if(!collection.openIds.includes(id))collection.openIds.push(id);selectedAsset=draft.canonicalId||'';if(!visible())pendingOpenId=id;return true;}
  async function openWork(value){
    const id=typeof value==='string'?value:value?.characterId||value?.workId||value?.id;
    if(typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id))return false;
    const own=++presentationEpoch;let remoteDraft;
    if(!readOnly){if(!sharedReady){await sync.initialize();sharedReady=true;}else await sync.loadLatest({apply:true});}
    else if(!liveItems().some(item=>item.id===id)){const saved=await sync.loadLatest({apply:false});remoteDraft=saved.state.items.find(item=>item.id===id&&!characterIsDeleted(item));}
    if(own!==presentationEpoch)return false;
    if(remoteDraft&&!collection.items.some(item=>item.id===id))collection.items.push(structuredClone(remoteDraft));
    if(!showCharacter(id))return false;await persist({touch:false});if(visible())await refresh();return true;
  }
  const effectiveEnvironment = draft => environments.some(row=>row.id===draft?.environmentId)?draft.environmentId:(environments.find(row=>row.defaultForNewWork)||environments[0])?.id||'';
  const nativeBusy = () => collection.items.some(item=>item.jobs.some(job=>!terminal(job)));
  const busy = () => editOpening||!sharedReady||nativeBusy()||Boolean(referenceQueue?.isRunning());
  const pending = () => collection.items.flatMap(draft=>draft.jobs.filter(job=>!terminal(job)).map(job=>({draft,job})));
  const canonical = () => current()?.candidates.find(row=>row.assetId===current().canonicalId);
  const referenceIdentityReady = () => Boolean(canonical()&&!characterVersionNeedsRepresentative(current()));
  const recipe = () => catalogEnvironmentId===effectiveEnvironment(current())?catalog?.recipes?.find(row=>row.id===current()?.candidateRecipeId):null;
  const visible = () => host?.isConnected;
  const button = (action,label,{disabled=false,primary=false,attributes='',iconName='',className=''}={}) => `<button type="button" class="button${primary?' primary':''}${className?' '+esc(className):''}" data-cs-action="${action}" ${attributes}${disabled?' disabled':''}>${iconName?icon(iconName):''}<span>${esc(label)}</span></button>`;
  const workButton = (action,label,iconName,disabled=false) => renderComposerIconButton({icon:iconName,label,disabled,className:'composer-control-bare',attributes:'data-cs-action="'+action+'"'});
  const named = draft => draft.name||tr('untitled');
  const sync=createCharacterStudioSync({api,localStore:store,storage,sessionStorage,
    onState:applySharedState,
    onStatus:status=>{sharedStatus=status;if(['conflict','error'].includes(status.phase))storageError=status.message||tr('sharedSaveError');else if(status.phase==='saved')storageError='';paintStatus();},
    onError:error=>{storageError=error.message;paintStatus();}});
  function applySharedState(state,{pending=false}={}) {
    const before=JSON.stringify({items:collection.items.map(contentSignature),openIds:collection.openIds,activeId:collection.activeId});
    const activeId=collection.activeId,environmentId=effectiveEnvironment(current()),selection=selectedAsset,existing=new Map(collection.items.map(row=>[row.id,row]));
    const transient=collection.items.filter(row=>transientIds.has(row.id)&&!state.items.some(value=>value.id===row.id)),transientOpen=collection.openIds.filter(id=>transient.some(row=>row.id===id));
    for(const row of state.items)transientIds.delete(row.id);
    // Generation and polling retain draft/job objects across awaits. Reconcile
    // their contents without detaching those owners from the live collection.
    collection.items=state.items.map(row=>{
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
    collection.items.push(...transient);collection.openIds=[...state.openIds,...transientOpen];collection.activeId=transient.some(row=>row.id===activeId)?activeId:state.activeId;
    selectedAsset=activeId===collection.activeId&&current()?.candidates.some(row=>row.assetId===selection)?selection:current()?.canonicalId||'';
    if(sharedReady&&environmentId!==effectiveEnvironment(current())){catalog=null;editCatalog=null;catalogEnvironmentId='';syncRefreshNeeded=true;if(loading){loadEpoch++;loading=false;}}
    initialLoadFailed=false;storageError='';dirty=pending;
    notifyJobWaiters();
    if(referenceQueue&&!referenceQueue.isRunning())restoreQueueView();
    const after=JSON.stringify({items:collection.items.map(contentSignature),openIds:collection.openIds,activeId:collection.activeId});
    if(sharedReady&&before!==after){syncPaintNeeded=true;clearTimeout(syncPaintTimer);syncPaintTimer=setTimeout(repaintSynced,0);}
  }
  function repaintSynced() {
    if(!syncPaintNeeded||!visible()||pointerActive||loading||polling||host.querySelector('dialog[open]'))return;
    const focused=host.ownerDocument.activeElement;
    if(host.contains(focused)&&focused.matches('input,textarea,select'))return;
    if(syncRefreshNeeded){syncRefreshNeeded=false;syncPaintNeeded=false;void refresh();return;}
    syncPaintNeeded=false;paint();
  }
  function flushDeferredPaint() {
    if(pointerActive||!visible())return;
    if(deferredFullPaint)paint();else if(deferredResultPaint)paintResults();
    repaintSynced();
  }
  const generation=(target='candidate')=>target==='candidate'?current().generation:current().referenceGeneration[target];
  // Which model the LoRAs are for: the face model's own file (candidate) or the reference-edit model's.
  function loraModel(target){
    const r=target==='candidate'?recipe():null,fields=r?.modelFields||{};
    const files=[fields.modelName?.selected,r?.modelName,r?.defaults?.modelName,r?.models?.primary].filter(value=>typeof value==='string'&&value);
    return {label:r?.name||'',files};
  }
  const loraPicker=createComposerLoraPicker({icon,fetcher,escapeHtml:esc,getSelectedNames:()=>generation(loraTarget)?.loras.map(row=>row.name)||[],onAdd:row=>{
    if(busy()||!visible()||!current())return;const settings=generation(loraTarget);
    if(!settings||settings.loras.some(item=>item.name===row.name))return;
    const next=normalizeCharacterGeneration({...settings,loras:[...settings.loras,{name:row.name,strengthModel:row.strengthModel,strengthClip:row.strengthClip}]});
    Object.assign(settings,next);void persist();paintLoras(loraTarget);
  }});
  const sourcePicker=createImageEditSourcePicker({icon,fetcher,assetsOnly:true,getMessage:key=>({choose:sourceTarget==='baseline'?ex('useRepresentative'):tr(sourceTarget?'useReferenceAsset':'addCandidate'),assetsDescription:sourceTarget==='baseline'?ex('representativeHelp'):sourceTarget?tr('chooseReferenceHelp',{view:tr('role_'+sourceTarget)}):tr('chooseImageHelp')}[key]),onChoose:async value=>{
    const role=sourceTarget;
    if(busy()||!current()||(role?!current().canonicalId:Boolean(current().canonicalId)))return false;
    if(role==='baseline'){if(!current().parentId||readOnly)return false;await promoteBaseline(value.assetId);return true;}
    if(role&&!CHARACTER_REFERENCE_ROLES.includes(role))return false;
    const draft=current(),draftId=draft.id,anchor=draft.canonicalId,selection=sourceSelection,epoch=loadEpoch,dialog=host?.querySelector('.ies-dialog');
    const response=await fetcher('/api/gallery/images/'+encodeURIComponent(value.assetId),{signal:events?.signal});
    const asset=await response.json();if(!response.ok)throw new Error(asset.error?.message||tr('assetError'));
    if(asset.mediaType!=='image')throw new Error(tr('assetError'));
    if(!visible()||!dialog?.isConnected||!dialog.open||epoch!==loadEpoch||selection!==sourceSelection||sourceTarget!==role||current()?.id!==draftId||draft.canonicalId!==anchor||busy())return false;
    const row={assetId:value.assetId,sourceId:asset.sourceId||'',name:value.name||'',width:asset.width||0,height:asset.height||0,origin:'assets'};
    if(role){replaceReference(draft,role,row);persist();paint();return true;}
    if(!draft.candidates.some(item=>item.assetId===row.assetId))draft.candidates.push(row);
    selectedAsset=row.assetId;persist();paint();return true;
  }});
  referenceQueue=createCharacterReferenceQueue({
    canRun:plan=>visible()&&current()?.id===plan.characterId&&current()?.canonicalId===plan.canonicalId&&!storageError&&!loading&&pending().every(({job})=>referenceQueue.getStatus()?.roles.some(row=>row.requestId===job.requestId)),
    runRole:runReferenceRole,
    onChange:plan=>{
      if(queueRestoring||!plan)return;
      const draft=collection.items.find(row=>row.id===plan?.characterId&&!characterIsDeleted(row));
      if(!draft||draft.canonicalId!==plan.canonicalId)return;
      draft.referenceBatch=structuredClone(plan);queuePlanId=draft.id;queueLoadedSignature=JSON.stringify(plan);
      void persist({touchId:draft.id});
      paintBatchStatus();
    },
  });

  function notifyJobWaiters(){
    for(const [id,waiters] of jobWaiters){const job=collection.items.flatMap(row=>row.jobs).find(row=>row.requestId===id);if(!job||!terminal(job)&&!['uncertain','unknown'].includes(job.status))continue;for(const waiter of waiters)waiter(job);jobWaiters.delete(id);}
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
    if(referenceQueue.isRunning())return;
    const draft=current(),signature=JSON.stringify(draft?.referenceBatch||null);if(queuePlanId===(draft?.id||'')&&queueLoadedSignature===signature)return;
    const saved=draft?.referenceBatch,roles=saved?.roles.filter(row=>CHARACTER_REFERENCE_ROLES.includes(row.role))||[],plan=roles.length?{...saved,roles}:null;
    queueRestoring=true;try{referenceQueue.restore(plan);queuePlanId=draft?.id||'';queueLoadedSignature=signature;}finally{queueRestoring=false;}
  }
  async function receiveEditedAsset({context,asset}={}){
    if(readOnly||!context||!asset?.assetId||!openImageEdit)throw new Error(ex('editUnavailable'));
    if(!sharedReady){await sync.initialize();sharedReady=true;}
    clearTimeout(saveTimer);await sync.flush();await sync.loadLatest({apply:true});
    const find=()=>collection.items.find(row=>row.id===context.characterId&&!characterIsDeleted(row));
    const validate=()=>{
      const draft=find();if(!draft||draft.lifecycleVersion!==context.expectedLifecycleVersion)throw new Error(ex('targetChanged'));
      const row=context.role==='canonical'?draft.candidates.find(value=>value.assetId===draft.canonicalId):draft.references[context.role];
      if(row?.assetId===asset.assetId&&row.characterEditToken===context.token)return {draft,already:true};
      if(draft.canonicalId!==context.canonicalId||row?.assetId!==context.sourceAssetId||context.role==='canonical'&&(!draft.parentId||draft.parentId!==context.variantOf)||context.role!=='canonical'&&!CHARACTER_REFERENCE_ROLES.includes(context.role))throw new Error(ex('targetChanged'));
      if(draft.jobs.some(job=>!terminal(job)))throw new Error(workText('busy'));
      return {draft,already:false};
    };
    if(appliedEditTokens.has(context.token)){showCharacter(context.characterId);if(visible())await refresh();return {applied:true};}
    let checked=validate();if(checked.already){appliedEditTokens.add(context.token);showCharacter(context.characterId);if(visible())await refresh();return {applied:true};}
    const response=await fetcher('/api/gallery/images/'+encodeURIComponent(asset.assetId));const detail=await response.json();
    if(!response.ok||detail.mediaType!=='image'||detail.availability&&detail.availability!=='available')throw new Error(tr('assetError'));
    const latest=await sync.loadLatest({apply:true});checked=validate();if(checked.already){showCharacter(context.characterId);if(visible())await refresh();return {applied:true};}
    const draft=checked.draft,row={assetId:asset.assetId,sourceId:detail.sourceId||'',width:detail.width||asset.width||0,height:detail.height||asset.height||0,name:detail.file||asset.name||'',origin:'character-edit',characterEditToken:context.token,sourceAssetId:context.sourceAssetId,approved:false};
    if(context.role==='canonical'){
      await api.setBaseline({characterId:draft.id,revision:latest.revision,canonicalId:context.canonicalId,sourceAssetId:context.sourceAssetId,assetId:asset.assetId,expectedLifecycleVersion:context.expectedLifecycleVersion,variantOf:context.variantOf,requestId:context.token});
      await sync.loadLatest({apply:true});appliedEditTokens.add(context.token);showCharacter(draft.id);if(visible())await refresh();return {applied:true};
    }
    applyCharacterEditedReceipt(draft,context,row);
    if(!await persist({immediate:true,touchId:draft.id}))throw new Error(storageError||tr('sharedSaveError'));
    const acknowledged=find(),accepted=context.role==='canonical'?acknowledged?.candidates.find(value=>value.assetId===acknowledged.canonicalId):acknowledged?.references[context.role];
    if(!acknowledged||acknowledged.lifecycleVersion!==context.expectedLifecycleVersion||accepted?.assetId!==row.assetId||accepted.characterEditToken!==context.token)throw new Error(ex('targetChanged'));
    appliedEditTokens.add(context.token);showCharacter(draft.id);
    if(visible())await refresh();return {applied:true};
  }
  async function promoteBaseline(assetId){
    const initial=current();if(readOnly||busy()||!initial?.parentId||!initial.canonicalId)return false;
    const expected={id:initial.id,canonicalId:initial.canonicalId,lifecycle:initial.lifecycleVersion};
    clearTimeout(saveTimer);await sync.flush();const latest=await sync.loadLatest({apply:true}),draft=latest.state.items.find(row=>row.id===expected.id);
    if(!draft||draft.canonicalId!==expected.canonicalId||draft.lifecycleVersion!==expected.lifecycle||current()?.id!==expected.id)throw new Error(ex('targetChanged'));
    await api.setBaseline({characterId:draft.id,revision:latest.revision,canonicalId:draft.canonicalId,sourceAssetId:draft.canonicalId,assetId,expectedLifecycleVersion:draft.lifecycleVersion,variantOf:draft.parentId,requestId:crypto.randomUUID()});
    await sync.loadLatest({apply:true});showCharacter(draft.id);if(visible())await refresh();toast(ex('representativeChanged'));return true;
  }
  async function editImage(role='canonical',{editPrompt=''}={}){
    if(busy()||readOnly||!openImageEdit||!current()?.canonicalId)return;
    if(!['canonical',...CHARACTER_REFERENCE_ROLES].includes(role))return;
    if(typeof editPrompt!=='string'||editPrompt.length>4000||editPrompt.includes('\0'))throw new Error(ex('editRequestInvalid'));
    let draft=current();
    // Originals get a new identity once; an explicitly opened version is the
    // editing target itself, including subsequent edits to that version.
    if(role==='canonical'&&!draft.parentId){draft=addDraft(true);if(!draft)return;}
    editOpening=true;paint();
    try{
      if(!await persist({immediate:true,touch:false}))throw new Error(tr('sharedSaveError'));
      if(characterIsDeleted(draft))throw new Error(ex('targetChanged'));
      const row=role==='canonical'?draft.candidates.find(value=>value.assetId===draft.canonicalId):draft.references[role];if(!row)throw new Error(ex('targetChanged'));
      const opened=await openImageEdit({characterId:draft.id,canonicalId:draft.canonicalId,role,sourceAssetId:row.assetId,environmentId:effectiveEnvironment(draft),characterName:named(draft),expectedLifecycleVersion:draft.lifecycleVersion||0,...(editPrompt?{editPrompt}:{}),...(role==='canonical'?{variantOf:draft.parentId}:{})});if(opened===false)throw new Error(workText('busy'));
    }finally{editOpening=false;if(visible())paint();}
  }
  async function lifecycle(action,id,expectedVersion){
    const target=collection.items.find(row=>row.id===id);if(!target||characterIsPurged(target))throw new Error(ex('targetChanged'));
    const version=expectedVersion??target.lifecycleVersion;
    if(readOnly){
      if(target.lifecycleVersion!==version)throw new Error(ex('targetChanged'));
      if(target.jobs.some(job=>!terminal(job)))throw new Error(workText('busy'));
      if(action==='purge')collection.items[collection.items.indexOf(target)]=createPurgedCharacter(target);
      else{if(action==='restore'&&!characterIsDeleted(target)||action==='trash'&&characterIsDeleted(target))throw new Error(ex('targetChanged'));target.lifecycleVersion++;target.updatedAt=new Date().toISOString();if(action==='trash')target.deletedAt=target.updatedAt;else delete target.deletedAt;}
      if(!await persist({immediate:true,touch:false}))throw new Error(storageError||tr('sharedSaveError'));
    }else{
      clearTimeout(saveTimer);await sync.flush();const latest=await sync.loadLatest({apply:true});
      const saved=latest.state.items.find(row=>row.id===id);if(!saved||saved.lifecycleVersion!==version)throw new Error(ex('targetChanged'));
      await api.lifecycle({revision:latest.revision,id,action});await sync.loadLatest({apply:true});
    }
    if(action==='restore'){showCharacter(id);void persist({touch:false});}
    await refresh();paintLibrary();toast(ex(action==='restore'?'restored':action==='purge'?'purged':'trashed'));
  }
  function confirmLifecycle(action,id){
    const target=collection.items.find(row=>row.id===id);if(!target)return;
    lifecycleRequest={action,id,version:target.lifecycleVersion};
    const dialog=host.querySelector('[data-cs-confirm]');dialog.innerHTML='<header><h2>'+esc(ex(action==='purge'?'purgeTitle':'trashTitle',{name:named(target)}))+'</h2></header><p>'+esc(ex(action==='purge'?'purgeHelp':'trashHelp'))+'</p><footer>'+button('cancel-lifecycle',tr('close'))+button('confirm-lifecycle',ex(action==='purge'?'purge':'trash'),{primary:true,iconName:'trash-2'})+'</footer>';dialog.showModal();
  }
  async function permanentlyDelete(id){
    if(readOnly)return confirmLifecycle('purge',id);
    clearTimeout(saveTimer);await sync.flush();const latest=await sync.loadLatest({apply:true});
    const target=latest.state.items.find(row=>row.id===id);if(!target||!characterIsDeleted(target))throw new Error(ex('targetChanged'));
    const picker=host.querySelector('[data-work-picker]');picker?.close();
    const result=await permanentDeletion.open({id,revision:latest.revision,title:named(target)});
    if(!host)return;
    if(result.kind==='deleted'||result.kind==='incomplete'){
      await sync.loadLatest({apply:true});await refresh();paint();
      if(result.kind==='deleted')toast(t('characterDelete.done'));
    }
    if(result.kind!=='deleted'){const currentPicker=host.querySelector('[data-work-picker]');paintLibrary({force:true});if(currentPicker&&!currentPicker.open)currentPicker.showModal();}
  }

  function assertReferenceRoom(draft,role){
    try{assertCharacterReferenceRoom(draft,role);}catch{throw new Error(tr('historyLimit'));}
  }
  function replaceReference(draft,role,row){
    try{replaceCharacterReference(draft,role,row);}catch{throw new Error(tr('historyLimit'));}
  }

  function persist({immediate=false,touch=true,manual=false,touchId=collection.activeId}={}) {
    const target=liveItems().find(row=>row.id===touchId),savedAt=new Date().toISOString();
    if(target&&transientIds.has(target.id)&&transientCapacityBlocked()&&(touch||manual)){storageError=tr('limit');paintStatus();return Promise.resolve(false);}
    // A new character with nothing in it (no name, no face, the starting description, no words of its own) is not saved just because a setting was changed.
    if(target&&(manual||touch&&!blankCharacter(target)))transientIds.delete(target.id);
    if(target&&touch){target.updatedAt=savedAt;target.saveKind='auto';delete target.savedAt;manualRequests.delete(target.id);}
    if(manual&&target)manualRequests.set(target.id,{savedAt,signature:contentSignature(target)});
    const version=++editVersion;dirty=true;clearTimeout(saveTimer);
    const snapshot=structuredClone(collection);snapshot.items=snapshot.items.filter(row=>!transientIds.has(row.id));snapshot.openIds=snapshot.openIds.filter(id=>snapshot.items.some(row=>row.id===id));if(!snapshot.openIds.includes(snapshot.activeId))snapshot.activeId=snapshot.openIds[0]||'';
    for(const [id,request] of manualRequests){const row=snapshot.items.find(item=>item.id===id);if(!row||request.signature!==contentSignature(row)){manualRequests.delete(id);continue;}row.saveKind='manual';row.savedAt=request.savedAt;}
    const acknowledge=saved=>{
      for(const row of saved?.state?.items||[]){if(!characterIsDeleted(row))continue;const local=collection.items.find(item=>item.id===row.id);if(local)Object.assign(local,row);else collection.items.push(row);}
      collection.openIds=collection.openIds.filter(id=>collection.items.some(row=>row.id===id&&!characterIsDeleted(row)));
      if(!collection.openIds.includes(collection.activeId))collection.activeId=collection.openIds[0]||'';
      for(const row of saved?.state?.items||[]){const local=collection.items.find(item=>item.id===row.id);if(row.saveKind==='manual'&&local&&contentSignature(local)===contentSignature(row)){local.saveKind='manual';local.savedAt=row.savedAt;if(manualRequests.get(row.id)?.savedAt===row.savedAt)manualRequests.delete(row.id);}}
      paintLibrary();
      if(target&&characterIsDeleted(target)){selectedAsset=current()?.canonicalId||'';paint();return false;}
      if(visible()&&!home){syncFaceSimilarity();void faceSimilarity.refresh({onlyPending:true});}
      return true;
    };
    if(readOnly){try{if(initialLoadFailed)throw new Error(storageError);const remote=store.load(),state=mergeCharacterCollections({baseline:localBaseline,local:snapshot,remote});store.save(state);localBaseline=structuredClone(state);applySharedState(state);acknowledge({state});storageError='';dirty=false;return Promise.resolve(true);}catch(error){storageError=error.message;paintStatus();return Promise.resolve(false);}}
    if(!sharedReady){paintStatus();return Promise.resolve(false);}
    try{sync.stage(snapshot);}catch(error){storageError=error.message;paintStatus();return Promise.resolve(false);}
    const save=async()=>{try{const saved=await sync.save(snapshot);const retained=acknowledge(saved);if(version===editVersion)dirty=false;storageError='';paintStatus();return retained;}catch(error){storageError=error.message;paintStatus();return false;}};
    paintStatus();if(immediate)return save();saveTimer=setTimeout(()=>void save(),240);return Promise.resolve(true);
  }
  function paintStatus() {
    if(!visible())return;
    const recovery=host.querySelector('[data-cs-sync-recovery]');if(recovery)recovery.hidden=!['conflict','error'].includes(sharedStatus.phase);
    for(const tab of host.querySelectorAll('[data-work-tab]')){const row=liveItems().find(item=>item.id===tab.dataset.workTab);if(!row)continue;const title=named(row),button=tab.querySelector('.composer-work-tab-button');if(button){button.textContent=title;button.title=title;}const close=tab.querySelector('[data-cs-action="close-tab"]');if(close){const label=workText('close',{title});close.setAttribute('aria-label',label);close.setAttribute('data-composer-tooltip',label);close.title=label;}}
  }
  function optionLabel(field,value) { return t('characterStudio.option.'+field+'.'+value); }
  function loraRows(target){
    return renderCharacterLoraRows({rows:generation(target).loras,target,tr,esc,busy:busy(),details:row=>loraDetails.get(loraKey(row.name)),renderIdentity:loraIdentity});
  }
  const loraKey=name=>effectiveEnvironment(current())+'|'+String(name).replaceAll('\\','/');
  function loraIdentity(name){
    const info=loraPresentations.get(loraKey(name)),filename=name.replaceAll('\\','/').split('/').at(-1),title=info?.displayName||filename.replace(/\.(safetensors|gguf|pt|pth|ckpt)$/i,''),preview=safeComposerLoraPreviewUrl(info?.previewUrl);
    return '<span class="cs-lora-thumb" aria-hidden="true">'+(preview?'<img src="'+esc(preview)+'" alt="" loading="lazy">':icon('image'))+'</span><span class="cs-lora-name"><strong title="'+esc(title+' · '+filename)+'">'+esc(title)+'</strong>'+(info?.version?'<small>'+esc(info.version)+'</small>':'')+'</span>';
  }
  function hydrateLoras(){
    if(!visible()||!current())return;
    const environmentId=effectiveEnvironment(current());
    for(const node of host.querySelectorAll('[data-cs-lora-name]')){
      const name=node.dataset.csLoraName,key=loraKey(name);if(loraAttempted.has(key))continue;loraAttempted.add(key);
      const signal=events?.signal,token={};loraLoads.set(key,token);
      void resolveComposerLoraAsset({name,environmentId,fetcher,signal}).then(info=>{
        if(loraLoads.get(key)!==token||signal?.aborted||!visible()||environmentId!==effectiveEnvironment(current())||!info)return;loraPresentations.set(key,info);
        for(const slot of host.querySelectorAll('[data-cs-lora-name]'))if(slot.dataset.csLoraName===name)slot.innerHTML=loraIdentity(name);
      }).catch(()=>{/* Exact asset identity is optional; retain the installed filename. */}).finally(()=>{
        if(loraLoads.get(key)!==token)return;loraLoads.delete(key);if(signal?.aborted)loraAttempted.delete(key);
      });
    }
  }
  function loraFields(target){
    const rows=generation(target).loras;
    const help=tr(target==='candidate'?'candidateLoraHelp':'referenceLoraHelp');
    return '<section class="cs-loras"><header><strong title="'+esc(help)+'">LoRAs <span data-cs-lora-count="'+target+'">'+rows.length+'</span></strong>'+renderComposerIconButton({icon:'plus',label:tr('addLora'),className:'composer-control-bare',attributes:'data-cs-action="add-lora" data-target="'+target+'" aria-haspopup="dialog"',disabled:busy()||!effectiveEnvironment(current())||target==='candidate'&&Boolean(current().canonicalId)})+'</header><fieldset class="cs-lora-selection"'+(target==='candidate'&&current().canonicalId?' disabled':'')+'><div data-cs-loras="'+target+'">'+loraRows(target)+'</div></fieldset></section>';
  }
  function paintLoras(target){const list=host?.querySelector('[data-cs-loras="'+target+'"]');if(list)list.innerHTML=loraRows(target);const count=host?.querySelector('[data-cs-lora-count="'+target+'"]');if(count)count.textContent=String(generation(target).loras.length);const facts=list?.closest('.cs-facts-loras');if(facts)facts.hidden=!generation(target).loras.length;hydrateLoras();}
  function sizeFields(target){
    const settings=generation(target),locked=busy()||target==='candidate'&&Boolean(current().canonicalId),value=settings.width+'x'+settings.height;
    const presets=['1024x1536','1536x1024','1024x1024','768x1152','576x1024'];
    return '<div class="cs-output-size"><label class="field"><span title="'+esc(tr('resolutionHelp'))+'">'+esc(tr('resolution'))+'</span><select data-cs-size-preset data-target="'+target+'" aria-describedby="cs-size-help-'+target+'"'+(locked?' disabled':'')+'>'+presets.map(size=>'<option value="'+size+'"'+(value===size?' selected':'')+'>'+size.replace('x',' × ')+'</option>').join('')+'<option value="custom"'+(!presets.includes(value)?' selected':'')+'>'+esc(tr('customSize'))+'</option></select></label><div class="cs-size-pair">'+['width','height'].map(key=>'<label class="field"><span>'+esc(tr(key))+'</span><input type="number" min="512" max="2048" step="64" data-cs-size="'+key+'" data-target="'+target+'" value="'+settings[key]+'"'+(locked?' disabled':'')+'></label>').join('')+'</div><small class="sr-only" id="cs-size-help-'+target+'">'+esc(tr('resolutionHelp'))+'</small></div>';
  }
  // Making one view: what it is made from (the pictures, side by side), the words it is made with, the words added to it for every
  // character, and the engine with its LoRAs. The body views carry a plain note on what the person writes and adds themselves.
  function openReferenceSettings(role){
    if(busy()||!referenceIdentityReady()||!CHARACTER_REFERENCE_ROLES.includes(role))return;
    generationRole=role;const draft=current(),dialog=host.querySelector('[data-cs-generation-dialog]'),body=CHARACTER_BODY_REFERENCE_ROLES.includes(role),row=currentView().references[role];
    const last=draft.jobs.findLast(item=>item.kind==='reference'&&item.role===role&&(item.nativeId||item.promptId)),lastPrompt=last?.settings?.replacementPrompt||last?.replacementPrompt;
    const archived=draft.referencePromptHistory?.[role]||[];
    let plan=null;try{plan=characterReferencePlan(characterVersionView(draft,collection.items),role,{canonical:canonical(),capability:editCatalog?.editing?.flux3ReferenceEdit,added:referenceDefaults});}catch{}
    const assetRow=id=>[...currentView().candidates,...Object.values(currentView().references).filter(Boolean)].find(item=>item.assetId===id)||{assetId:id};
    const sources=[plan?.sourceAssetId&&[tr('rgSource'),assetRow(plan.sourceAssetId)],plan?.referenceAssetId&&[tr('rgReference'),assetRow(plan.referenceAssetId)]].filter(Boolean);
    const note=(cls,text)=>'<p class="cs-rg-note '+cls+'">'+icon('circle-alert')+'<span>'+esc(text)+'</span></p>';
    dialog.innerHTML='<header class="cs-rg-head"><div><span class="cs-rg-kicker">'+esc(tr(row?'rgKickerAgain':'rgKickerNew'))+'</span><h2>'+esc(tr('role_'+role))+'</h2><p>'+esc(tr('referenceEngineHelp'))+'</p></div>'+button('close-generation',tr('close'),{iconName:'x'})+'</header>'
      +'<div class="cs-rg-body"><aside class="cs-rg-side"><section><h3>'+esc(tr('rgMadeFrom'))+'</h3><div class="cs-rg-sources">'+(sources.length?sources.map(([label,item])=>'<figure><img src="'+esc(thumbUrl(item))+'" alt=""><figcaption>'+esc(label)+'</figcaption></figure>').join(''):'<p class="cs-muted">'+esc(tr('rgNoSource'))+'</p>')+'</div></section>'
      +'<section><h3>'+esc(tr('referenceEngine'))+'</h3>'+sizeFields(role)+'</section><section class="cs-rg-loras">'+loraFields(role)+(body?note('is-lora',tr('rgLoraNudeNote')):'')+'</section></aside>'
      +'<div class="cs-rg-main"><section class="cs-rg-prompt"><header><h3>'+esc(ex('nextViewPrompt'))+'</h3>'+button('reset-reference-prompt',tr('resetViewPrompt'),{attributes:'data-role="'+role+'"',iconName:'rotate-ccw'})+'</header><textarea rows="11" maxlength="8000" data-cs-reference-prompt="'+role+'">'+esc(characterReferencePrompt(draft,role,{added:referenceDefaults}))+'</textarea><p class="cs-muted">'+esc(ex(characterReferenceUsesSourceAppearance(draft)?'sourceAppearancePromptHelp':'nextViewPromptHelp'))+'</p></section>'
      +'<section class="cs-rg-added"><header><h3>'+esc(tr('referenceDefaultLabel'))+'</h3><span class="cs-muted">'+esc(tr('rgAddedScope'))+'</span></header>'+(body?note('is-added',tr('rgAddedNudeNote')):'')+'<textarea rows="4" maxlength="2000" data-cs-reference-default="'+role+'" placeholder="'+esc(tr(body?'rgAddedPlaceholderBody':'rgAddedPlaceholder'))+'">'+esc(referenceDefaults[role]||'')+'</textarea><p class="cs-muted">'+esc(tr('referenceDefaultHelp'))+'</p></section>'
      +(lastPrompt||archived.length?'<section class="cs-rg-history">'+(lastPrompt?'<details><summary>'+esc(ex('lastExecutedPrompt'))+'</summary><p class="cs-muted">'+esc(ex('historicalPromptHelp'))+'</p><pre>'+esc(lastPrompt)+'</pre><small>'+esc(last.requestId)+'</small></details>':'')+(archived.length?'<details><summary>'+esc(ex('archivedViewPrompts',{count:archived.length}))+'</summary>'+archived.map(item=>'<article><small>'+esc(item.canonicalId)+' · '+esc(new Date(item.archivedAt).toLocaleString(getLocale()))+'</small><pre>'+esc(item.prompt)+'</pre></article>').join('')+'</details>':'')+'</section>':'')+'</div></div>'
      +'<footer class="cs-rg-foot"><p>'+esc(tr('reviewHelp'))+'</p>'+button('close-generation',tr('close'))+button('reference-generate',tr('generateViewNow'),{attributes:'data-role="'+role+'"',primary:true,disabled:readOnly||!editCatalog?.editing?.flux3ReferenceEdit?.available,iconName:'sparkles'})+'</footer>';
    dialog.showModal();hydrateLoras();
  }

  function fieldView(field) {
    const draft=current(), value=draft.appearance[field.key], label=t(field.labelKey);
    const chips=['gender','bodyType','faceShape','eyes','style','skinTone'].includes(field.key);
    if(chips)return `<fieldset class="cs-choice-field"><legend>${esc(label)}</legend><div class="cs-options${field.key==='skinTone'?' cs-swatches':''}">${field.options.map(option=>`<button type="button" data-cs-field="${field.key}" data-value="${esc(option.value)}" aria-pressed="${value===option.value}"${draft.canonicalId||busy()?' disabled':''}${field.key==='skinTone'?` style="--cs-swatch:${skinColors[option.value]}"`:''}>${field.key==='skinTone'?'<span class="cs-swatch" aria-hidden="true"></span>':''}<span>${esc(t(option.labelKey))}</span></button>`).join('')}</div></fieldset>`;
    // Age and height: any value from the list, or typed in the same box.
    const range=NUMBER_FIELDS[field.key];
    if(range)return `<label class="field"><span>${esc(label)}</span><input type="number" inputmode="numeric" min="${range[0]}" max="${range[1]}" step="1" list="cs-${field.key}-list" data-cs-input="${field.key}" value="${esc(value)}"${draft.canonicalId||busy()?' disabled':''}><datalist id="cs-${field.key}-list">${field.options.map(option=>`<option value="${esc(option.value)}"></option>`).join('')}</datalist></label>`;
    return `<label class="field"><span>${esc(label)}</span><select data-cs-input="${field.key}"${draft.canonicalId||busy()?' disabled':''}>${field.options.map(option=>`<option value="${esc(option.value)}"${value===option.value?' selected':''}>${esc(t(option.labelKey))}</option>`).join('')}</select></label>`;
  }
  function summary() {
    const a=current().appearance;
    return ['gender','age','heritage','bodyType','hairStyle'].map(key=>optionLabel(key,a[key])).join(' · ');
  }
  // Ordinary edits retain the live controls through blur and pointer release.
  function paintEditableControls() {
    const draft=current();if(!visible()||!draft)return;
    const steps=host.querySelector('[data-cs-progress]');if(steps)steps.innerHTML=stepsView();
    for(const node of host.querySelectorAll('[data-cs-field]'))node.setAttribute('aria-pressed',String(draft.appearance[node.dataset.csField]===node.dataset.value));
    const prompt=host.querySelector('[data-cs-candidate-prompt]');if(prompt&&prompt!==host.ownerDocument.activeElement)prompt.value=characterCandidatePrompt(draft);
    const generated=host.querySelector('[data-cs-action="generate"]');if(generated)generated.disabled=readOnly||loading||busy()||!recipe()?.available||!effectiveEnvironment(draft);
    const caption=host.querySelector('[data-cs-summary]');if(caption)caption.textContent=summary();
    paintStageWords();paintStatus();
  }
  function versionEditRoles(draft){const view=characterVersionView(draft,collection.items);return ['canonical',...CHARACTER_REFERENCE_ROLES.filter(role=>view.references[role]?.assetId)];}
  function versionEditRequest(draft){
    return draft.versionEdit||{role:'canonical',prompt:''};
  }
  function versionEditView(draft){
    if(!draft.parentId||!draft.canonicalId)return '';
    const request=versionEditRequest(draft),roles=versionEditRoles(draft),missing=!roles.includes(request.role);
    return `<section class="cs-version-edit" data-cs-version-edit aria-labelledby="cs-version-edit-title"><h3 id="cs-version-edit-title">${esc(ex('editVersionTitle'))}</h3><p>${esc(ex('editVersionHelp'))}</p><label class="field"><span>${esc(ex('editTarget'))}</span><select data-cs-version-role${busy()?' disabled':''}>${roles.map(role=>'<option value="'+role+'"'+(request.role===role?' selected':'')+'>'+esc(role==='canonical'?tr('referencePortrait'):tr('role_'+role))+'</option>').join('')}${missing?'<option value="'+esc(request.role)+'" selected disabled>'+esc(tr('role_'+request.role)+' · '+tr('unavailable'))+'</option>':''}</select></label><label class="field"><span>${esc(ex('editRequest'))}</span><textarea data-cs-version-prompt rows="4" maxlength="4000" placeholder="${esc(ex('editRequestPlaceholder'))}"${busy()?' disabled':''}>${esc(request.prompt)}</textarea></label>${button('edit-version',ex(editOpening?'openingEditor':'editVersionStart'),{primary:true,iconName:'pencil',disabled:busy()||loading||readOnly||!openImageEdit||missing||!request.prompt.trim()})}<small>${esc(ex('editVersionSteps'))}</small>${readOnly?'<p class="cs-version-preview" data-cs-version-preview role="note">'+esc(ex('editVersionPreview'))+'</p>':''}</section>`;
  }
  function paintVersionControls(){
    const draft=current(),control=host?.querySelector('[data-cs-action="edit-version"]');if(!draft||!control)return;
    const request=versionEditRequest(draft);
    control.disabled=busy()||loading||readOnly||!openImageEdit||!versionEditRoles(draft).includes(request.role)||!request.prompt.trim();
  }
  function setupView() {
    const draft=current(), locked=Boolean(draft.canonicalId),confirmed=referenceIdentityReady();
    if(locked&&confirmed&&!draft.parentId)return '';
    if(freshFace(draft)&&viewedStep(currentView())===1)return '<div class="cs-form-scroll cs-fresh-left"><label class="field cs-name"><span>'+esc(tr('name'))+'</span><input data-cs-name maxlength="160" placeholder="'+esc(tr('namePlaceholder'))+'" value="'+esc(draft.name)+'"'+(busy()?' disabled':'')+'></label><p class="cs-identity-label">'+esc(tr('stepAppearance'))+'</p><dl class="cs-look-summary">'+['gender','age','height','bodyType','heritage','faceShape','eyes','hairStyle','hairColor','outfit'].map(key=>'<dt>'+esc(t(APPEARANCE_GROUPS.flatMap(group=>group.fields).find(field=>field.key===key).labelKey))+'</dt><dd>'+esc(optionLabel(key,draft.appearance[key]))+'</dd>').join('')+'</dl>'+button('step',tr('editLook'),{attributes:'data-index="0"',iconName:'pencil',disabled:busy()})+'</div>';
    if(freshFace(draft))return '<div class="cs-form-scroll cs-fresh-left"><label class="field cs-name"><span>'+esc(tr('name'))+'</span><input data-cs-name maxlength="160" placeholder="'+esc(tr('namePlaceholder'))+'" value="'+esc(draft.name)+'"'+(busy()?' disabled':'')+'></label><p class="cs-muted">'+esc(tr('freshLeftHelp'))+'</p></div>';
    const nameField=`<label class="field cs-name"><span${confirmed?' class="sr-only"':''}>${esc(tr('name'))}</span><input data-cs-name maxlength="160" placeholder="${esc(tr('namePlaceholder'))}" value="${esc(draft.name)}"${busy()?' disabled':''}></label>`;
    return `${locked?'':`<header class="cs-pane-heading"><h2>${esc(tr('appearanceTitle'))}</h2></header>`}
      <div class="cs-form-scroll">${confirmed?'':nameField}
      ${locked?`${versionEditView(draft)}<div class="cs-version-actions">${button('variant',ex('newVersion'),{disabled:busy(),iconName:'copy'})}${draft.parentId?button('choose-baseline',ex('chooseRepresentative'),{disabled:busy()||readOnly,iconName:'folder-open'}):button('edit-canonical',ex('editIdentity'),{disabled:busy()||readOnly||!openImageEdit,iconName:'pencil'})}</div>${draft.parentId?'<p class="cs-muted">'+esc(ex('representativeHelp'))+'</p>':''}<details class="cs-profile-settings"><summary>${esc(tr('stepAppearance'))}</summary>${characterReferenceUsesSourceAppearance(draft)?'<p class="cs-muted">'+esc(ex('originalDesignHelp'))+'</p>':''}`:''}
      <nav class="cs-group-nav" aria-label="${esc(tr('appearanceGroups'))}">${APPEARANCE_GROUPS.map(group=>`<button type="button" data-cs-group="${group.key}" aria-pressed="${activeGroup===group.key}">${esc(t(group.labelKey))}</button>`).join('')}</nav>
      <div class="cs-group-fields">${APPEARANCE_GROUPS.find(group=>group.key===activeGroup).fields.map(fieldView).join('')}</div>${locked?'</details>'+button('original-settings',tr('originalGenerationSettings'),{iconName:'sliders-horizontal',className:'cs-original-settings-button',attributes:'aria-haspopup="dialog"'}):''}</div>`;
  }
  function generationView({inDialog=false}={}) {
    const draft=current(),locked=Boolean(draft.canonicalId),ready=Boolean(!loading&&recipe()?.available&&effectiveEnvironment(draft));
    const status=loading?tr('loading'):ready?'Ready':tr('setupNeeded');
    return `<header class="cs-pane-heading cs-model-heading"><h2>${esc(tr('imageModel'))}</h2><span class="creation-model-readiness" data-ready="${ready}" role="status">${esc(status)}</span>${renderComposerIconButton({icon:'sliders-horizontal',label:tr('modelSettings'),className:'cs-model-settings-toggle',attributes:'data-cs-action="model-settings" aria-haspopup="dialog" aria-expanded="false" aria-controls="cs-model-settings-dialog"'})}</header>
      <div class="cs-generation-scroll"><section class="cs-generation-settings">${locked||freshFace(draft)?'':`<div class="cs-face-way" role="group" aria-label="${esc(tr('faceWay'))}"><span>${esc(tr('faceWay'))}</span><div class="cs-face-way-options"><button type="button" data-cs-action="face-way" data-value="one" aria-pressed="${!faceWay.spread}"${candidateRun?' disabled':''}>${esc(tr('faceWayOne'))}</button><button type="button" data-cs-action="face-way" data-value="many" aria-pressed="${faceWay.spread}"${candidateRun?' disabled':''}>${esc(tr('faceWayMany'))}</button></div>${faceWay.spread?`<div class="cs-face-models">${CHARACTER_RECIPE_IDS.map(id=>{const r=catalog?.recipes?.find(row=>row.id===id),on=faceWay.models.includes(id);return `<button type="button" data-cs-action="face-model" data-value="${id}" aria-pressed="${on}"${candidateRun||r&&!r.available?' disabled':''}>${esc(r?.name||tr('model_'+id))}</button>`;}).join('')}</div>`:''}</div>`}<label class="field cs-model-selector"${faceWay.spread&&!locked?' hidden':''}><span class="sr-only">${esc(tr('model'))}</span><select data-cs-recipe${busy()||locked?' disabled':''}>${CHARACTER_RECIPE_IDS.map(id=>{const r=catalog?.recipes?.find(row=>row.id===id);return `<option value="${id}"${id===draft.candidateRecipeId?' selected':''}${r&&!r.available?' disabled':''}>${esc(r?.name||tr('model_'+id))}${r&&!r.available?' · '+esc(tr('unavailable')):''}</option>`;}).join('')}</select></label>
      ${sizeFields('candidate')}${loraFields('candidate')}</section>
      <section class="cs-prompt"><div class="cs-prompt-heading"><label for="cs-candidate-prompt" title="${esc(tr('candidatePromptHelp'))}">${esc(tr('candidatePromptLabel'))}</label><div class="cs-prompt-tools">${workButton('reset-candidate-prompt',tr('resetViewPrompt'),'rotate-ccw',busy()||locked)}${workButton('copy-prompt',tr('copyPrompt'),'copy')}</div></div><textarea id="cs-candidate-prompt" aria-label="${esc(tr('candidateEditablePrompt'))}" title="${esc(tr('candidatePromptHelp'))}" rows="6" maxlength="8000" data-cs-candidate-prompt${busy()||locked?' disabled':''}>${esc(characterCandidatePrompt(draft))}</textarea></section></div>
      ${inDialog?'':`<footer class="cs-setup-footer">${connectionError?`<p class="cs-error">${esc(connectionError)}</p>`:''}${freshFace(draft)?button('step',tr('nextFaces'),{primary:true,iconName:'move-right',attributes:'data-index="1"'}):candidateRun?`<p class="cs-face-run" role="status">${esc(tr('faceRunning',{done:candidateRun.done,total:candidateRun.total}))}</p>`+button('candidates-stop',tr('faceStop'),{iconName:'square',disabled:candidateRun.stopped}):button('generate',loading?tr('loading'):tr('generateFaces',{count:faceWay.spread?faceWay.models.length:3}),{primary:true,iconName:'sparkles',disabled:readOnly||loading||busy()||!recipe()?.available||!effectiveEnvironment(draft)})}${button('assets',tr('fromAssets'),{iconName:'folder-open',disabled:loading||busy()})}</footer>`}`;
  }
  function originalSettingsView(){
    return `<header><h2 id="cs-original-settings-title">${esc(tr('originalGenerationSettings'))}</h2>${workButton('close-original-settings',tr('close'),'x')}</header><div class="cs-model-settings-body cs-original-settings-body">${generationView({inDialog:true})}</div><footer>${button('close-original-settings',tr('done'))}</footer>`;
  }
  function modelSettingsView(){
    const draft=current(),r=recipe(),ready=Boolean(!loading&&r?.available&&effectiveEnvironment(draft)),reference=editCatalog?.editing?.flux3ReferenceEdit;
    const referenceReady=Boolean(!loading&&reference?.available&&reference.outputSize?.available===true),status=loading?tr('loading'):ready?'Ready':tr('setupNeeded');
    const files=Object.values(r?.modelFields||{}).filter(field=>field?.selected);
    return `<header><h2 id="cs-model-settings-title">${esc(tr('modelSettings'))}</h2>${workButton('close-model-settings',tr('close'),'x')}</header><div class="cs-model-settings-body"><section class="cs-model-settings-card"><header><h3>${esc(tr('environment'))}</h3>${workButton('refresh',tr('refresh'),'refresh-cw',loading||busy())}</header><label class="field"><span class="sr-only">${esc(tr('environment'))}</span><select data-cs-environment${busy()?' disabled':''}>${!environments.length?`<option value="">${esc(tr('noEnvironment'))}</option>`:''}${environments.map(row=>`<option value="${esc(row.id)}"${effectiveEnvironment(draft)===row.id?' selected':''}>${esc(row.name)}</option>`).join('')}</select></label>${connectionError?`<p class="cs-error">${esc(connectionError)}</p>`:''}</section><section class="cs-model-settings-card cs-model-requirements"><header><h3>${esc(tr('model'))}</h3><span class="creation-model-readiness" data-ready="${ready}" role="status">${esc(status)}</span></header><strong>${esc(r?.name||tr('model_'+draft.candidateRecipeId))}</strong>${!loading&&!ready?`<p class="cs-error">${esc(r?.reason||tr('unavailable'))}</p>`:''}${files.length?`<dl>${files.map(field=>`<dt>${esc(field.label)}</dt><dd>${esc(field.selected)}</dd>`).join('')}</dl>`:''}</section><section class="cs-model-settings-card cs-model-reference-readiness"><header><h3>${esc(tr('referenceEngine'))}</h3><span class="creation-model-readiness" data-ready="${referenceReady}" role="status">${esc(loading?tr('loading'):referenceReady?'Ready':tr('setupNeeded'))}</span></header><p class="cs-muted">${esc(tr('referenceEngineHelp'))}</p>${!loading&&!referenceReady?`<p class="cs-error">${esc(reference?.reason||tr('referenceUnavailable'))}</p>`:''}</section></div><footer>${button('close-model-settings',tr('done'))}</footer>`;
  }
  function selectedRow() {
    const draft=currentView();
    if(draft.canonicalId&&!characterVersionNeedsRepresentative(draft))return draft.candidates.find(row=>row.assetId===draft.canonicalId);
    return draft.candidates.find(row=>row.assetId===selectedAsset)||draft.candidates.find(row=>row.assetId===draft.canonicalId)||draft.candidates.at(-1);
  }
  function candidateView() {
    const draft=currentView(), row=selectedRow(),confirmed=Boolean(draft.canonicalId&&!characterVersionNeedsRepresentative(draft));
    const archived=draft.candidates.filter(item=>item.assetId!==draft.canonicalId&&!item.versionSource);
    const assetUrl=assetId=>'#assets/characters?'+new URLSearchParams({character:draft.id,asset:assetId});
    // A character whose face is chosen is shown as it is everywhere else: its display picture, its name (changed right here),
    // a line on who it is, and where to go next.
    if(confirmed&&!draft.parentId){const shown=displayRow(draft)||row;
      return '<div class="cs-identity-card"><p class="cs-identity-label">'+esc(tr('referencePortrait'))+'</p><button type="button" class="cs-identity-image" data-cs-action="inspect-display" aria-label="'+esc(tr('viewLarger'))+'"><img src="'+esc(imageUrl(shown))+'" alt="'+esc(named(draft))+'"></button>'
        +'<label class="cs-identity-name"><span class="sr-only">'+esc(tr('name'))+'</span><input data-cs-name maxlength="160" value="'+esc(draft.name)+'" placeholder="'+esc(tr('namePlaceholder'))+'"'+(busy()||readOnly?' disabled':'')+'>'+icon('pencil')+'</label><p class="cs-identity-line" data-cs-summary>'+esc(summary())+'</p>'
        +'<div class="cs-identity-buttons">'+button('step',tr('coverMakeShort'),{attributes:'data-index="4"',iconName:'image'})+button('inspect-candidate',tr('viewSourceFace'),{attributes:'data-id="'+esc(draft.canonicalId)+'"',iconName:'scan'})+button('variant',ex('newVersion'),{disabled:busy()||readOnly,iconName:'copy'})+button('edit-canonical',ex('editIdentity'),{disabled:busy()||readOnly||!openImageEdit,iconName:'pencil'})+'</div></div>';}
    const assetLink=(assetId,label)=>`<a class="button composer-icon-button cs-identity-asset-link" href="${esc(assetUrl(assetId))}" aria-label="${esc(label)}" title="${esc(label)}">${icon('arrow-up-right')}</a>`;
    const identityMeta=confirmed?`<div class="cs-identity-meta"><label class="field cs-name"><span class="sr-only">${esc(tr('name'))}</span><input data-cs-name maxlength="160" value="${esc(draft.name)}" placeholder="${esc(tr('namePlaceholder'))}"${busy()?' disabled':''}></label><p data-cs-summary>${esc(summary())}</p>${draft.parentId?`<small>${esc(ex('versionOf',{name:named(collection.items.find(item=>item.id===draft.parentId)||{name:ex('originalCharacter')})}))}</small>`:''}</div>`:'';
    const metadata=[row?.recipeName||row?.name,row?.width?`${row.width} × ${row.height}`:''].filter(Boolean).join(' · ');
    // Once the face is chosen, the character is shown by its display picture (as in the Character list); the chosen face stays its source.
    const shownRow=confirmed&&displayRow(draft)||row;
    return `<div class="cs-candidate-stage">${row?.versionSource?'<p class="cs-candidate-note">'+esc(ex('versionSourceHelp'))+'</p>':''}${row?`<figure class="cs-portrait"><button type="button" class="cs-portrait-open" data-cs-action="inspect-candidate" ${shownRow!==row?'data-id="'+esc(row.assetId)+'" ':''}aria-label="${esc(tr('viewLarger'))}" title="${esc([tr('viewLarger'),metadata].filter(Boolean).join(' · '))}"><img src="${esc(imageUrl(shownRow))}" alt="${esc(tr('candidateImage'))}"></button>${confirmed?'':`<figcaption><span>${esc(row.versionSource?ex('versionSource'):row.recipeName||row.name||tr('candidate'))}</span>${row.width?`<span>${esc(row.width)} × ${esc(row.height)}</span>`:''}</figcaption>`}</figure>`:`<div class="cs-empty"><span class="cs-empty-icon" aria-hidden="true">${icon('image')}</span><h3>${esc(tr('emptyTitle'))}</h3><p>${esc(tr('emptyHelp'))}</p><div class="cs-empty-tags"><span>${esc(optionLabel('gender',draft.appearance.gender))}</span><span>${esc(optionLabel('age',draft.appearance.age))}</span><span>${esc(optionLabel('bodyType',draft.appearance.bodyType))}</span></div></div>`}</div>${identityMeta}
      ${!confirmed&&draft.candidates.length>1?`<div class="cs-candidate-strip" role="group" aria-label="${esc(tr('candidateList'))}">${draft.candidates.map((item,index)=>`<button type="button" data-cs-action="preview" data-id="${esc(item.assetId)}" aria-label="${esc(tr('candidateNumber',{number:index+1}))}" aria-pressed="${item.assetId===row?.assetId}"><img src="${esc(imageUrl(item))}" alt="" loading="lazy"><span>${esc(item.assetId===draft.canonicalId?tr('canonical'):String(index+1))}</span></button>`).join('')}</div>`:''}
      ${draft.candidates.length?`<div class="cs-result-actions">${confirmed?'<span class="cs-confirmed-identity" aria-label="'+esc(tr('canonicalSelected'))+'" title="'+esc(tr('canonicalSelected'))+'">'+icon('check')+'</span>':draft.parentId&&draft.canonicalId&&row?.assetId!==draft.canonicalId?button('use-baseline',ex('useRepresentative'),{primary:true,iconName:'check',disabled:busy()||readOnly||!row,attributes:'data-id="'+esc(row?.assetId)+'"'}):button('confirm',tr(row?.assetId===draft.canonicalId?'canonicalSelected':'confirmFace'),{primary:true,iconName:'check',disabled:busy()||Boolean(draft.canonicalId)||!row})}${confirmed&&archived.length?`<a class="cs-candidate-history-link" href="${esc(assetUrl(archived[0].assetId))}" aria-label="${esc(tr('candidateArchive',{count:archived.length}))}" title="${esc(tr('candidateArchive',{count:archived.length}))}">${icon('history')}<span>${archived.length}</span></a>`:''}${row?assetLink(row.assetId,tr('openCharacterAssets')):''}</div>`:''}`;
  }
  // A face candidate seen large, with the others a step away; choosing it happens only here.
  function openCandidateLook(){
    const draft=currentView(),rows=draft.candidates.filter(row=>!row.versionSource),at=rows.findIndex(row=>row.assetId===candidateLook),dialog=host?.querySelector('[data-cs-inspect]');if(at<0||!dialog)return;
    const row=rows[at],variant=Boolean(draft.parentId&&draft.canonicalId),chosen=row.assetId===draft.canonicalId,canChoose=variant?!chosen:!draft.canonicalId;
    const choose=chosen?'<span class="cs-candidate-chosen">'+icon('check')+esc(tr('canonicalSelected'))+'</span>':button(variant?'use-baseline':'confirm',variant?ex('useRepresentative'):tr('confirmFace'),{primary:true,disabled:busy()||readOnly||!canChoose,iconName:'check',attributes:'data-id="'+esc(row.assetId)+'"'});
    dialog.innerHTML='<header><h2>'+esc(tr('candidateList'))+(row.recipeName?' · '+esc(row.recipeName):'')+' · '+(at+1)+' / '+rows.length+'</h2>'+button('close-inspect',tr('close'),{iconName:'x'})+'</header><div class="cs-look-stage">'+(rows.length>1?button('candidate-look-move','‹',{attributes:'data-value="-1" aria-label="'+esc(tr('lookPrev'))+'"'}):'')+'<img src="'+esc(imageUrl(row))+'" alt="'+esc(tr('candidateNumber',{number:at+1}))+'">'+(rows.length>1?button('candidate-look-move','›',{attributes:'data-value="1" aria-label="'+esc(tr('lookNext'))+'"'}):'')+'</div><footer class="cs-look-foot"><p class="cs-muted">'+esc(tr(draft.canonicalId?'lookChosenNote':'lookChooseNote'))+'</p>'+choose+'</footer>';
    if(!dialog.open)dialog.showModal();
  }
  // How the faces are made, right above them: three from one model, or one from each model turned on; then make them.
  function faceBarView(){
    const draft=current(),ready=Boolean(!loading&&recipe()?.available&&effectiveEnvironment(draft)),models=CHARACTER_RECIPE_IDS.map(id=>({id,row:catalog?.recipes?.find(row=>row.id===id)}));
    return '<div class="cs-face-bar"><div class="cs-face-way-options"><button type="button" data-cs-action="face-way" data-value="one" aria-pressed="'+!faceWay.spread+'"'+(candidateRun?' disabled':'')+'>'+esc(tr('faceWayOne'))+'</button><button type="button" data-cs-action="face-way" data-value="many" aria-pressed="'+faceWay.spread+'"'+(candidateRun?' disabled':'')+'>'+esc(tr('faceWayMany'))+'</button></div>'
      +(faceWay.spread?'<div class="cs-face-models">'+models.map(({id,row})=>'<button type="button" data-cs-action="face-model" data-value="'+id+'" aria-pressed="'+faceWay.models.includes(id)+'"'+(candidateRun||row&&!row.available?' disabled':'')+'>'+esc(row?.name||tr('model_'+id))+'</button>').join('')+'</div>'
        :'<label class="cs-face-model-select"><span class="sr-only">'+esc(tr('model'))+'</span><select data-cs-recipe'+(busy()?' disabled':'')+'>'+models.map(({id,row})=>'<option value="'+id+'"'+(id===draft.candidateRecipeId?' selected':'')+(row&&!row.available?' disabled':'')+'>'+esc(row?.name||tr('model_'+id))+'</option>').join('')+'</select></label>')
      +'<span class="cs-grow"></span>'+(candidateRun?'<span class="cs-face-run" role="status">'+esc(tr('faceRunning',{done:candidateRun.done,total:candidateRun.total}))+'</span>'+button('candidates-stop',tr('faceStop'),{iconName:'square',disabled:candidateRun.stopped}):button('generate',loading?tr('loading'):tr('generateFaces',{count:faceWay.spread?faceWay.models.length:3}),{primary:true,iconName:'sparkles',disabled:readOnly||loading||busy()||!ready}))+'</div>';
  }
  // The face looked at, large, beside the candidates (before the face is chosen); chosen from here.
  function lookPanelView(){
    const draft=currentView(),rows=draft.candidates.filter(row=>!row.versionSource),at=rows.findIndex(row=>row.assetId===candidateLook);
    if(at<0)return '<div class="cs-look-panel is-empty">'+icon('scan')+'<p>'+esc(tr(rows.length?'lookPick':'lookNone'))+'</p></div>';
    const row=rows[at];
    return '<div class="cs-look-panel"><header><h3>'+esc(row.recipeName||tr('candidate'))+' · '+(at+1)+' / '+rows.length+'</h3>'+(rows.length>1?button('candidate-look-move','‹',{attributes:'data-value="-1" aria-label="'+esc(tr('lookPrev'))+'"'})+button('candidate-look-move','›',{attributes:'data-value="1" aria-label="'+esc(tr('lookNext'))+'"'}):'')+'</header><button type="button" class="cs-look-image" data-cs-action="inspect-candidate" data-id="'+esc(row.assetId)+'"><img src="'+esc(imageUrl(row))+'" alt=""></button><p class="cs-muted">'+esc(tr('lookChooseNote'))+'</p>'+button('confirm',tr('confirmFace'),{primary:true,disabled:busy()||readOnly,iconName:'check',attributes:'data-id="'+esc(row.assetId)+'"'})+'</div>';
  }
  function candidateGridView(){
    const draft=currentView(),cards=draft.candidates.map((row,index)=>{
      const label=tr('candidateNumber',{number:index+1}),source=Boolean(row.versionSource),variant=Boolean(draft.parentId&&draft.canonicalId),canChoose=variant?row.assetId!==draft.canonicalId:!draft.canonicalId;
      const metadata=[source?ex('versionSource'):row.recipeName||row.name,row.width?row.width+' × '+row.height:''].filter(Boolean).join(' · ');
      const choose=button(variant?'use-baseline':'confirm',variant?ex('useRepresentative'):tr('confirmFace'),{primary:true,disabled:busy()||readOnly||source||!canChoose,iconName:'check',attributes:'data-id="'+esc(row.assetId)+'" title="'+esc((variant?ex('useRepresentative'):tr('confirmFace'))+' · '+label)+'"'});
      const assetUrl='#assets/characters?'+new URLSearchParams({character:draft.id,asset:row.assetId});
      const chosen=row.assetId===draft.canonicalId;
      return '<article class="cs-candidate-card'+(chosen?' is-chosen':'')+'" data-candidate-id="'+esc(row.assetId)+'"><button type="button" class="cs-candidate-image" data-cs-action="candidate-look" data-id="'+esc(row.assetId)+'" aria-label="'+esc(tr('viewLarger')+' · '+label)+'" title="'+esc(tr('viewLarger')+' · '+label)+'"><img src="'+esc(imageUrl(row))+'" alt="'+esc(label)+'" loading="lazy">'+(row.recipeName&&!source?'<span class="cs-candidate-model">'+esc(row.recipeName)+'</span>':'')+'</button><div class="cs-candidate-caption"><strong>'+esc(label)+'</strong><small title="'+esc(metadata)+'">'+esc(metadata)+'</small></div><div class="cs-candidate-actions">'+(chosen&&!variant?'<span class="cs-candidate-chosen">'+icon('check')+esc(tr('canonicalSelected'))+'</span>':variant?choose:button('candidate-look',tr('lookLarger'),{iconName:'scan',attributes:'data-id="'+esc(row.assetId)+'"'}))+'<a class="button composer-icon-button cs-identity-asset-link" href="'+esc(assetUrl)+'" aria-label="'+esc(tr('openCharacterAssets'))+'" title="'+esc(tr('openCharacterAssets'))+'">'+icon('arrow-up-right')+'</a></div></article>';
    }).join('');
    return '<section class="cs-candidates-pane" aria-label="'+esc(tr('candidateList'))+'"><header class="cs-candidates-heading"><h3>'+esc(tr('candidateList'))+'</h3></header>'+(freshFace(draft)?faceBarView():'')+'<div class="cs-candidates-scroll">'+(cards?'<div class="cs-candidate-grid">'+cards+'</div>':'<div class="cs-candidate-empty"><div class="cs-empty"><span class="cs-empty-icon" aria-hidden="true">'+icon('image')+'</span><h3>'+esc(tr('emptyTitle'))+'</h3><p>'+esc(tr('emptyHelp'))+'</p></div></div>')+'</div></section>';
  }
  function facePresentation(role,assetId) {
    return characterFaceComparisonPresentation({role,assetId,canonicalId:currentView().canonicalId,state:faceSimilarity.state(),item:faceSimilarity.item(role,assetId)},tr);
  }
  function faceScoreView(role,assetId) {
    if(!assetId)return '';
    const value=facePresentation(role,assetId),label=value.score?tr(value.view==='profile'?'faceSideShort':'faceShort')+' '+value.score:value.text;
    return '<span class="cs-face-score" data-face-view="'+value.view+'" data-face-status="'+value.status+'" title="'+esc(value.help)+'">'+esc(label)+'</span>';
  }
  function facePanelView(role,assetId) {
    const value=facePresentation(role,assetId),state=faceSimilarity.state(),comparable=Boolean(assetId&&!['back-view','representative'].includes(value.status));
    const control=comparable?state.runtime?.ready?renderComposerIconButton({icon:'refresh-cw',label:tr('faceRefresh'),className:'composer-control-bare',attributes:'data-cs-action="face-refresh"',disabled:state.loading||state.preparing}):button('face-prepare',tr(state.preparing?'facePreparing':'facePrepare'),{disabled:state.loading||state.preparing||state.runtime?.canPrepare===false,iconName:'download'}):'';
    const viewLabel=tr(value.view==='profile'?'faceProfile':value.view==='back'?'faceBackLabel':'faceFrontal');
    return '<header><strong>'+esc(tr('faceSimilarity'))+'</strong><span class="cs-face-view-label">'+esc(viewLabel)+'</span>'+control+'</header><div class="cs-face-comparison-value" data-face-status="'+value.status+'">'+(value.score?'<strong>'+esc(value.score)+'</strong><span>'+esc(tr('faceAgainstRepresentative'))+'</span>':'<span>'+esc(value.text)+'</span>')+'</div><p>'+esc(value.view==='profile'?tr('faceProfileHelp'):value.help)+'</p>';
  }
  function paintFaceScores(){
    if(!visible()||home||!current())return;
    for(const node of host.querySelectorAll('[data-cs-face-score]'))node.innerHTML=faceScoreView(node.dataset.faceRole,node.dataset.faceAsset);
    for(const node of host.querySelectorAll('[data-cs-face-panel]'))node.innerHTML=facePanelView(node.dataset.faceRole,node.dataset.faceAsset);
  }
  function syncFaceSimilarity(){
    faceSimilarity.setContext(!home&&referenceIdentityReady()?characterFaceComparisonContext(currentView()):null);
    paintFaceScores();
  }
  function referenceCard(role) {
    const draft=currentView(),row=draft.references[role],label=tr('role_'+role),locked=!referenceIdentityReady(),selected=!locked&&role===reviewedRole(),tries=triesFor(role).length;
    const state=!row?'':row.approved?'<span class="cs-ref-badge is-approved">'+esc(tr('approved'))+'</span>':'<span class="cs-ref-badge is-waiting">'+esc(tr('needsReview'))+'</span>';
    return '<article class="cs-reference-card'+(selected?' is-reviewing':'')+'" data-reference-role="'+role+'" data-reference-has-image="'+Boolean(row)+'"><button type="button" class="cs-reference-select" data-cs-action="inspect-reference" data-role="'+role+'" aria-pressed="'+selected+'" aria-label="'+esc(tr('selectView',{view:label}))+'"'+(locked?' disabled title="'+esc(tr('referenceNeedsFace'))+'"':'')+'><span class="cs-reference-image">'+(row?'<img src="'+esc(imageUrl(row))+'" alt="'+esc(label)+'">':'<span class="cs-ref-empty">'+icon('image')+'<small>'+esc(tr('notCreated'))+'</small></span>')+state+(tries>1?'<span class="cs-ref-tries">'+esc(tr('triesShort',{count:tries}))+'</span>':'')+'</span><span class="cs-reference-caption"><strong title="'+esc(label)+'">'+esc(label)+'</strong><span data-cs-face-score data-face-role="'+role+'" data-face-asset="'+esc(row?.assetId||'')+'">'+faceScoreView(role,row?.assetId)+'</span></span></button></article>';
  }
  // The body views (made by the person, with their own words) share one cell beside the seven.
  function bodyCell(){
    const draft=currentView(),locked=!referenceIdentityReady();
    return '<article class="cs-body-cell"><p>'+esc(tr('referenceOptionalTitle'))+'</p><div>'+CHARACTER_BODY_REFERENCE_ROLES.map(role=>{const row=draft.references[role],selected=!locked&&role===reviewedRole();
      return '<button type="button" class="cs-body-slot'+(selected?' is-reviewing':'')+'" data-cs-action="inspect-reference" data-role="'+role+'" aria-pressed="'+selected+'"'+(locked?' disabled':'')+'>'+(row?'<img src="'+esc(thumbUrl(row))+'" alt="">':'')+'<span>'+esc(tr('role_'+role))+'<small>'+esc(tr(row?.approved?'approved':row?'needsReview':'notCreated'))+'</small></span></button>';}).join('')+'</div></article>';
  }
  function referenceView() {
    const ready=Boolean(!readOnly&&editCatalog?.editing?.flux3ReferenceEdit?.available);
    const auto=autoRun?'<span class="cs-auto-run" role="status">'+esc(tr(autoRun.judging?'autoJudging':'autoRunning',{view:tr('role_'+(autoRun.role||'front')),done:autoRun.done,total:autoRun.total,attempt:autoRun.attempt}))+'</span>'+button('auto-stop',tr('faceStop'),{iconName:'square',disabled:autoRun.stopped}):button('auto-references',tr('autoReferences'),{primary:true,disabled:busy()||readOnly||!ready,iconName:'sparkles',attributes:'title="'+esc(tr('autoReferencesHelp'))+'"'});
    return '<div class="cs-batch-toolbar">'+auto+button('batch-select',ex('batchSelect'),{disabled:busy()||readOnly||!ready,iconName:'list-todo'})+'<div data-cs-batch-status>'+batchStatusView()+'</div></div>'+
      // The seven identity views, then the optional body views on rows of their own: swimwear and shirtless (made automatically), then the nude ones.
      '<div class="cs-reference-grid cs-reference-grid--base">'+[...CHARACTER_BASE_REFERENCE_ROLES,...CHARACTER_EXPRESSION_REFERENCE_ROLES].map(role=>referenceCard(role)).join('')+bodyCell()+'</div>'+
      (!ready?'<p class="cs-muted">'+esc(tr(loading?'loading':readOnly?'previewReadOnly':'referenceUnavailable'))+'</p>':'');
  }
  function batchStatusView(){
    const plan=referenceQueue.getStatus();if(!plan||plan.characterId!==current()?.id)return '';
    const complete=plan.roles.filter(row=>row.phase==='complete').length,failed=plan.roles.filter(row=>row.phase==='failed').length,running=referenceQueue.isRunning();
    return '<span role="status" aria-live="polite">'+esc(ex('batchProgress',{done:complete,total:plan.roles.length}))+' · '+esc(ex('batch_'+plan.phase))+'</span><div class="cs-batch-actions">'+(running?button('batch-stop',ex('batchStop'),{iconName:'square'}):plan.roles.some(row=>['paused','queued','running'].includes(row.phase))?button('batch-resume',ex('batchResume'),{disabled:readOnly||loading,iconName:'play'}):'')+(!running&&failed?button('batch-retry',ex('batchRetry',{count:failed}),{disabled:readOnly||nativeBusy()||loading,iconName:'refresh-cw'}):'')+'</div><small>'+esc(ex('batchHelp'))+'</small>';
  }
  function paintBatchStatus(){const node=host?.querySelector('[data-cs-batch-status]');if(node)node.innerHTML=batchStatusView();paintStatus();}
  function openBatchSelection(){
    if(busy()||!referenceIdentityReady()||readOnly)return;
    const dialog=host.querySelector('[data-cs-batch-dialog]');
    dialog.innerHTML='<header><h2>'+esc(ex('batchSelect'))+'</h2>'+button('batch-close',tr('close'))+'</header><p>'+esc(ex('batchSelectionHelp'))+'</p><div class="cs-batch-options">'+[...CHARACTER_BASE_REFERENCE_ROLES,...CHARACTER_BODY_REFERENCE_ROLES].map(role=>'<label><input type="checkbox" data-cs-batch-role="'+role+'"'+(!current().references[role]&&CHARACTER_BASE_REFERENCE_ROLES.includes(role)?' checked':'')+'><span><strong>'+esc(tr('role_'+role))+'</strong><small>'+esc(tr(current().references[role]?.approved?'approved':current().references[role]?'needsReview':'notCreated'))+'</small></span></label>').join('')+'</div><footer>'+button('batch-close',tr('close'))+button('batch-start',ex('batchStart'),{primary:true,iconName:'sparkles'})+'</footer>';dialog.showModal();
  }
  async function startBatch({resume=false,retry=false}={}){
    if(readOnly||!referenceIdentityReady())return;
    const dialog=host?.querySelector('[data-cs-batch-dialog]'),roles=[...dialog?.querySelectorAll('[data-cs-batch-role]:checked')||[]].map(node=>node.dataset.csBatchRole);
    if(!resume&&!retry&&!roles.length)throw new Error(ex('batchChoose'));
    dialog?.close();
    const input={characterId:current().id,canonicalId:current().canonicalId};
    const result=retry?referenceQueue.retryFailed():referenceQueue.start(resume?{...input,resume:true}:{...input,roles});paintBatchStatus();
    await result;if(visible())paint();
  }
  function reviewedRole(){
    if(!referenceIdentityReady())return '';
    const refs=currentView().references;
    return CHARACTER_REFERENCE_ROLES.includes(reviewRole)?reviewRole:CHARACTER_REFERENCE_ROLES.find(role=>refs[role]&&!refs[role].approved)||CHARACTER_REFERENCE_ROLES.find(role=>refs[role])||CHARACTER_BASE_REFERENCE_ROLES[0];
  }
  function comparisonFigure(value,label){
    return '<figure><div class="cs-compare-frame"><img src="'+esc(imageUrl(value))+'" alt="'+esc(label)+'"></div><figcaption>'+esc(label)+'</figcaption><label class="cs-compare-zoom"><span>'+esc(tr('viewZoom'))+'</span><input type="range" data-cs-zoom min="1" max="3" step="0.1" value="1" aria-label="'+esc(tr('zoomFor',{view:label}))+'"><output>100%</output></label></figure>';
  }
  // The tries of one view: every picture made for it (the earlier ones kept in its history and the one in use), newest first,
  // numbered in the order they were made. One is chosen here by looking at it large first — never by a single click.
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
    if(readOnly||!referenceIdentityReady()||['back','fullbodyBack','bodyBack'].includes(role))return;
    const ids=triesFor(role).map(item=>item.row.assetId).filter(id=>!tryScores.has(id));if(!ids.length)return;
    for(const id of ids){tryScores.set(id,null);scoresPending.add(id);}
    void fetcher('/api/character-studio/face-similarity/score',{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({characterId:current().id,assetIds:ids})})
      .then(response=>response.ok?response.json():null).then(data=>{let changed=false;for(const item of data?.items||[])if(Number.isFinite(item?.score)){tryScores.set(item.assetId,item.score);changed=true;}for(const id of ids)scoresPending.delete(id);if(visible())paintResults();})
      .catch(()=>{for(const id of ids){tryScores.delete(id);scoresPending.delete(id);}if(visible())paintResults();});
  }
  function reviewView(){
    const draft=currentView(),role=reviewedRole(),row=draft.references[role],base=canonical();
    if(!role||!base)return '<aside class="cs-review-pane"><header><h2>'+esc(tr('reviewReference'))+'</h2></header><div class="cs-review-empty">'+icon('scan')+'<p>'+esc(tr('referenceNeedsFace'))+'</p></div></aside>';
    reviewRole=role;
    const tries=triesFor(role),lookId=looking.role===role&&tries.some(item=>item.row.assetId===looking.assetId)?looking.assetId:row?.assetId||'',look=tries.find(item=>item.row.assetId===lookId);
    const blocked=busy()||readOnly||characterVersionNeedsRepresentative(draft),ready=Boolean(editCatalog?.editing?.flux3ReferenceEdit?.available),settings=generation(role);
    const details=tr('viewSettings')+' · '+tr('referenceEngine')+' · '+settings.width+' × '+settings.height+' · LoRA '+settings.loras.length+(role==='front'&&row?.assetId===draft.canonicalId?' · '+tr('canonicalHelp'):'');
    const attributes='data-role="'+role+'"';
    // Held against the character's display face (its approved face close-up) when there is one, else against the chosen face.
    const shown=role!=='portrait'&&draft.references.portrait?.approved?draft.references.portrait:base;
    const comparison=look?comparisonFigure(look.row,look.current?tr('role_'+role)+' · '+tr('tryCurrent'):tr('tryLooking',{number:look.number})):'<figure><div class="cs-compare-frame"><div class="cs-compare-empty">'+icon('image')+'<span>'+esc(tr('notCreated'))+'</span></div></div><figcaption>'+esc(tr('role_'+role))+'</figcaption></figure>';
    const other=Boolean(look&&!look.current);
    const primary=(other?button('use-try',tr('useTry'),{primary:true,attributes:attributes+' data-id="'+esc(look.row.assetId)+'"',disabled:blocked,iconName:'check'})
        :button(row?.approved?'unapprove':'approve',tr(row?.approved?'unapprove':'approve'),{primary:Boolean(row&&!row.approved),attributes,disabled:blocked||!row,iconName:row?.approved?'x':'check'}))
      +button('inspect-reference-image',tr('viewLarger'),{attributes:attributes+(look?' data-id="'+esc(look.row.assetId)+'"':''),disabled:!look,iconName:'scan'});
    const score=item=>{const value=tryScores.get(item.row.assetId);return Number.isFinite(value)?value.toFixed(2):'';};
    if(tries.length)loadTryScores(role);
    const grid=tries.length?'<section class="cs-tries"><header><h3>'+esc(tr('triesTitle',{count:tries.length}))+'</h3><span>'+esc(tr('triesNewest'))+'</span></header><div class="cs-tries-grid">'+tries.map(item=>'<button type="button" class="cs-try'+(item.current?' is-current':'')+(item.row.assetId===lookId?' is-looking':'')+'" data-cs-action="look-try" '+attributes+' data-id="'+esc(item.row.assetId)+'" aria-pressed="'+(item.row.assetId===lookId)+'" title="'+esc('#'+item.number+(item.current?' · '+tr('tryCurrent'):'')+(score(item)?' · '+tr(['back','fullbodyBack'].includes(role)?'backJudgeShort':'faceShort')+' '+score(item):'')+(backNotes.get(item.row.assetId)?' · '+backNotes.get(item.row.assetId):''))+'"><img src="'+esc(thumbUrl(item.row))+'" alt="" loading="lazy"><span class="cs-try-number">#'+item.number+'</span>'+(item.current?'<em>'+esc(tr('tryCurrent'))+'</em>':'')+(score(item)?'<small>'+score(item)+'</small>':'')+'</button>').join('')+'</div></section>':'';
    const manage=button('reference',tr(row?'regenerate':'createView'),{primary:!row,attributes,disabled:blocked||!ready,iconName:row?'refresh-cw':'sparkles'})
      +button('edit-reference',tr('reviewEdit'),{attributes:attributes+' title="'+esc(ex('partialEdit'))+'"',disabled:blocked||!row||!openImageEdit,iconName:'pencil'})
      +button('reference-assets',tr(row?'replaceImage':'chooseReferenceAsset'),{attributes,disabled:blocked,iconName:'folder-open'})
      +button('reference-settings',tr('reviewSettings'),{attributes:attributes+' title="'+esc(details)+'" aria-label="'+esc(tr('viewSettings'))+'"',disabled:blocked,iconName:'settings-2'});
    return '<aside class="cs-review-pane" data-cs-review-role="'+role+'"><header><h2>'+esc(tr('role_'+role))+'</h2><span class="cs-reference-state'+(row?.approved?' is-approved':'')+'">'+esc(tr(row?.approved?'approved':row?'needsReview':'notCreated'))+'</span></header>'
      +'<div class="cs-review-comparison">'+comparisonFigure(shown,shown===base?tr('referencePortrait'):tr('displayFace'))+comparison+'</div>'
      +'<div class="cs-review-primary">'+primary+'</div>'+(other?'<p class="cs-muted">'+esc(tr('useTryHelp'))+'</p>':'')
      +grid
      +'<section class="cs-review-manage"><h3>'+esc(tr('manageView'))+'</h3><div class="cs-review-actions">'+manage+'</div></section>'
      +'<section class="cs-face-comparison" data-cs-face-panel data-face-role="'+role+'" data-face-asset="'+esc(row?.assetId||'')+'">'+facePanelView(role,row?.assetId)+'</section>'+(row?'':'<p class="cs-muted">'+esc(tr('emptyViewHelp'))+'</p>')+'</aside>';
  }
  // How far this character has come (the step it is at) and which step is being looked at: every step reached can be opened
  // again to see what was decided there. Each step says in a few words what it holds.
  function stepProgress(draft){
    const chosen=Boolean(draft.canonicalId&&!characterVersionNeedsRepresentative(draft)),created=CHARACTER_BASE_REFERENCE_ROLES.filter(role=>draft.references[role]).length,approved=CHARACTER_BASE_REFERENCE_ROLES.filter(role=>draft.references[role]?.approved).length;
    return !draft.candidates.length?0:!chosen?1:created<CHARACTER_BASE_REFERENCE_ROLES.length?2:approved<CHARACTER_BASE_REFERENCE_ROLES.length?3:5;
  }
  function stepSummaries(draft){
    const a=draft.appearance,face=draft.candidates.find(row=>row.assetId===draft.canonicalId),approved=CHARACTER_BASE_REFERENCE_ROLES.filter(role=>draft.references[role]?.approved).length,body=CHARACTER_BODY_REFERENCE_ROLES.filter(role=>draft.references[role]?.approved).length;
    const waiting=CHARACTER_BASE_REFERENCE_ROLES.filter(role=>draft.references[role]&&!draft.references[role].approved).length;
    return [[optionLabel('age',a.age),optionLabel('height',a.height),optionLabel('bodyType',a.bodyType)].join(' · '),
      draft.canonicalId?tr('stepFaceChosen',{model:face?.recipeName||tr('candidate')}):draft.candidates.length?tr('stepFaceCount',{count:draft.candidates.length}):'',
      draft.canonicalId?tr('stepRefsCount',{count:approved})+(body?' · '+tr('stepBodyCount',{count:body}):''):'',
      draft.canonicalId?(waiting?tr('stepReviewWaiting',{count:waiting}):approved===CHARACTER_BASE_REFERENCE_ROLES.length?tr('stepReviewDone'):''):'',''];
  }
  const freshFace=draft=>!draft.canonicalId&&!draft.parentId;
  function viewedStep(draft){const progress=Math.min(stepProgress(draft),4),last=draft.canonicalId?4:freshFace(draft)?1:progress;return Number.isInteger(viewStep)&&viewStep>=0&&viewStep<=Math.max(progress,last)?viewStep:Math.min(progress,draft.canonicalId?2:progress);}
  function stepsView(){
    const draft=currentView(),progress=stepProgress(draft),shown=viewedStep(draft),notes=stepSummaries(draft);
    return '<ol class="cs-progress-steps" aria-label="'+esc(tr('productionSteps'))+'">'+['stepAppearance','stepIdentity','stepReferences','stepReview','stepVideo'].map((key,index)=>{const done=index<progress,open=index<=Math.max(progress,draft.canonicalId?4:freshFace(draft)?1:0);
      return '<li class="'+(done?'is-complete':'')+(index===shown?' is-current':'')+'"'+(index===shown?' aria-current="step"':'')+'><button type="button" data-cs-action="step" data-index="'+index+'"'+(open?'':' disabled')+'><span>'+(done?'✓':index+1)+'</span><b>'+esc(tr(key))+'</b>'+(notes[index]?'<small>'+esc(notes[index])+'</small>':'')+'</button></li>';}).join('')+'</ol>';
  }
  // Boxes in three columns, each column stacked top to bottom: a short box is followed at once by the next one below it.
  const stacked=boxes=>[0,1,2].map(column=>'<div class="cs-box-column">'+boxes.filter((box,index)=>index%3===column).join('')+'</div>').join('');
  // The look, set by hand: every group at once, in the middle of the page.
  function appearanceEditView(){
    return '<section class="cs-step-view"><header class="cs-step-heading"><h3>'+esc(tr('stepAppearance'))+'</h3><span class="cs-muted">'+esc(tr('appearanceEditHelp'))+'</span></header><div class="cs-appearance-edit">'+stacked(APPEARANCE_GROUPS.map(group=>'<article><h4>'+esc(t(group.labelKey))+'</h4>'+group.fields.map(fieldView).join('')+'</article>'))+'</div></section>';
  }
  // What the first two steps decided, seen again once the face is chosen: the look it was made from, and the faces it was chosen among.
  function appearanceReadView(){
    const draft=currentView();
    return '<section class="cs-step-view"><header class="cs-step-heading"><h3>'+esc(tr('stepAppearance'))+'</h3><span class="cs-muted">'+esc(tr('appearanceLocked'))+'</span><span class="cs-grow"></span>'+button('original-settings',tr('originalGenerationSettings'),{iconName:'sliders-horizontal'})+button('variant',ex('newVersion'),{disabled:busy()||readOnly,iconName:'copy'})+'</header><div class="cs-appearance-read">'
      +stacked(APPEARANCE_GROUPS.map(group=>'<article><h4>'+esc(t(group.labelKey))+'</h4><dl>'+group.fields.map(field=>'<dt>'+esc(t(field.labelKey))+'</dt><dd>'+esc(optionLabel(field.key,draft.appearance[field.key]))+'</dd>').join('')+'</dl></article>'))
      +'</div><article class="cs-appearance-prompt"><h4>'+esc(tr('candidatePromptLabel'))+'</h4><p>'+esc(characterCandidatePrompt(draft))+'</p></article></section>';
  }
  function placeCharacterLayout(){
    const target=host?.querySelector('[data-cs-results]'),identity=target?.querySelector('.cs-identity-pane'),profile=host?.querySelector('.cs-setup .workbench-region-content');
    if(!target||!profile)return;
    profile.querySelector('.cs-identity-pane')?.remove();if(identity)profile.prepend(identity);
    const steps=host.querySelector('[data-cs-progress]');if(steps)steps.innerHTML=stepsView();
    const workspace=host.querySelector('.cs-workspace');if(workspace){workspace.dataset.csIdentityConfirmed=String(Boolean(current()?.canonicalId));workspace.dataset.csHasCandidates=String(Boolean(current()?.candidates.length));}
  }
  // The whole set side by side at one size: is it one person, does the body carry over. Each picture leads to its view.
  function reviewStepView(){
    const draft=currentView(),roles=[...CHARACTER_BASE_REFERENCE_ROLES,...(reviewWithBody?CHARACTER_BODY_REFERENCE_ROLES:[])],refs=draft.references;
    for(const role of roles)if(refs[role])loadTryScores(role);
    const score=role=>{const value=refs[role]&&tryScores.get(refs[role].assetId);return Number.isFinite(value)?value:null;};
    const fmt=role=>NO_FACE.includes(role)||role==='bodyBack'?'–':score(role)===null?'':score(role).toFixed(2);
    const lineup='<div class="cs-review-lineup" style="--cs-lineup:'+roles.length+'">'+roles.map(role=>'<figure>'+(refs[role]?'<button type="button" data-cs-action="review-open" data-role="'+role+'"><img src="'+esc(imageUrl(refs[role]))+'" alt="'+esc(tr('role_'+role))+'"></button>':'<div class="cs-review-missing">'+esc(tr('notCreated'))+'</div>')+'<figcaption><span>'+esc(tr('role_'+role))+(refs[role]&&!refs[role].approved?' · <b>'+esc(tr('needsReview'))+'</b>':'')+'</span><small>'+esc(fmt(role))+'</small></figcaption></figure>').join('')+'</div>';
    const frontal=['portrait','front','fullbody'],profiles=['profileLeft','profileRight'],ok=(list,limit)=>list.every(role=>score(role)!==null&&score(role)>=limit),range=list=>list.map(score).filter(value=>value!==null).map(value=>value.toFixed(2)).join(' · ');
    const waiting=CHARACTER_BASE_REFERENCE_ROLES.filter(role=>!refs[role]?.approved),body=CHARACTER_BODY_REFERENCE_ROLES.filter(role=>refs[role]?.approved).length;
    const check=(good,text,detail='',extra='')=>'<div class="cs-check"><b class="'+(good?'is-good':'is-warn')+'">'+(good?'✓':'!')+'</b><span>'+esc(text)+'</span><small>'+esc(detail)+'</small>'+extra+'</div>';
    const checks=check(ok(frontal,.6),tr('checkFrontal'),range(frontal))
      +check(Boolean(refs.back?.approved&&refs.fullbodyBack?.approved),tr('checkBacks'))+check(body>0,tr('checkBody',{count:body}),'',body?'':'<small>'+esc(tr('optional'))+'</small>')
      +waiting.map(role=>check(false,tr('checkWaiting',{view:tr('role_'+role)}),'',button('review-open',tr('lookLarger'),{attributes:'data-role="'+role+'"'}))).join('');
    return '<section class="cs-step-view cs-review-step"><header class="cs-step-heading"><h3>'+esc(tr('stepReview'))+'</h3><span class="cs-muted">'+esc(tr('reviewLineupHelp'))+'</span><span class="cs-grow"></span><div class="cs-face-way-options cs-review-toggle"><button type="button" data-cs-action="review-body" data-value="0" aria-pressed="'+!reviewWithBody+'">'+esc(tr('reviewBase'))+'</button><button type="button" data-cs-action="review-body" data-value="1" aria-pressed="'+reviewWithBody+'">'+esc(tr('reviewWithBody'))+'</button></div></header>'
      +'<div class="cs-review-columns"><div>'+lineup+'<p class="cs-muted">'+esc(tr('reviewOpenHelp'))+'</p><div class="cs-review-tools">'+button('review-overlay',tr('reviewOverlay'),{iconName:'layers'})+button('review-sheet',tr('reviewSheet'),{iconName:'download'})+'</div></div><aside class="cs-review-checks"><h4>'+esc(tr('checksTitle'))+'</h4>'+checks+'<div class="cs-review-done">'+button('step',tr('reviewToUse'),{primary:true,attributes:'data-index="4"',disabled:Boolean(waiting.length),iconName:'check'})+'<p class="cs-muted">'+esc(tr('reviewToUseHelp'))+'</p></div></aside></div></section>';
  }
  // What shows who the character is (as in the Character list): the display picture chosen for it, else its approved face close-up.
  function displayRow(draft){return draft.covers?.find(row=>row.assetId===draft.coverId)||(draft.references.portrait?.approved?draft.references.portrait:null);}
  // Using the character: what they usually wear, where to take them, their display picture, and the canvases they are in.
  async function followOutfit(characterId,outfitId){
    const url='/api/mcp-characters/characters/'+encodeURIComponent(characterId)+'/outfits/'+encodeURIComponent(outfitId);
    for(let i=0;i<60&&visible();i++){
      await new Promise(resolve=>setTimeout(resolve,4000));
      try{const response=await fetcher(url),data=await response.json().catch(()=>null),outfit=(data?.data||data)?.outfit;
        if(!response.ok||!outfit)return;
        if(!outfit.pending||['complete','failed','canceled'].includes(outfit.pending.status)){await sync.loadLatest({apply:true});paintResults();return;}}
      catch{return;}
    }
  }
  function useStepView({studio=false}={}){
    const draft=currentView(),covers=[...(draft.covers||[])].reverse(),making=coverState.characterId===draft.id&&coverState.running;
    if(usedIn.characterId!==draft.id){usedIn={characterId:draft.id,rows:null};void loadUsedIn(draft.id);}
    if(angleSet.characterId!==draft.id){angleSet={characterId:draft.id,data:undefined};void loadAngles(draft.id);}
    if(coverState.characterId!==draft.id)coverState={characterId:draft.id,theme:'normal',running:false,made:0,error:''};
    const wear='<article class="cs-use-card"><h4>'+esc(tr('wearTitle'))+'</h4><textarea rows="3" maxlength="300" data-cs-wear placeholder="'+esc(tr('wearPlaceholder'))+'"'+(readOnly?' disabled':'')+'>'+esc(draft.wear||'')+'</textarea><p class="cs-muted">'+esc(tr('wearHelp'))+'</p></article>';
    const go='<article class="cs-use-card"><h4>'+esc(tr('useNow'))+'</h4><div class="cs-use-actions"><a class="button primary" href="#director/canvas">'+icon('director-board')+'<span>'+esc(tr('useCanvas'))+'</span></a>'+button('video',tr('useVideo'),{iconName:'video',disabled:readOnly})+'<a class="button" href="#assets/characters?'+esc(new URLSearchParams({character:draft.id}).toString())+'">'+icon('arrow-up-right')+'<span>'+esc(tr('openCharacterAssets'))+'</span></a></div><p class="cs-muted">'+esc(tr('useCanvasHelp'))+'</p></article>';
    const cover='<article class="cs-use-card"><h4>'+esc(tr('coverTitle'))+'</h4><div class="cs-cover-row"><div class="cs-face-way-options">'+['normal','fun','sensual'].map(theme=>'<button type="button" data-cs-action="cover-theme" data-value="'+theme+'" aria-pressed="'+(coverState.theme===theme)+'"'+(making?' disabled':'')+'>'+esc(tr('coverTheme_'+theme))+'</button>').join('')+'</div>'+(making?'<span class="cs-cover-making" role="status"><span class="cs-spin"></span>'+esc(tr('coverMaking',{count:coverState.made}))+'</span>':button('cover-make',tr('coverMake'),{iconName:'sparkles',disabled:readOnly||!draft.references.portrait?.approved}))+'</div>'+(coverState.error?'<p class="cs-error">'+esc(coverState.error)+'</p>':'')
      +(covers.length?'<div class="cs-cover-grid">'+covers.map(row=>'<figure class="'+(row.assetId===draft.coverId?'is-on':'')+'"><img src="'+esc(thumbUrl(row))+'" alt="" loading="lazy"><figcaption>'+(row.assetId===draft.coverId?'<b>'+esc(tr('coverShown'))+'</b>':button('cover-use',tr('coverUse'),{attributes:'data-id="'+esc(row.assetId)+'"',disabled:readOnly}))+'</figcaption></figure>').join('')+'</div>':'<p class="cs-muted">'+esc(tr('coverEmpty'))+'</p>')
      +(draft.coverId?button('cover-use',tr('coverDefault'),{attributes:'data-id=""',disabled:readOnly}):'')+'<p class="cs-muted">'+esc(tr('coverHelp'))+'</p></article>';
    const used='<article class="cs-use-card"><h4>'+esc(tr('usedTitle'))+'</h4>'+(usedIn.rows===null?'<p class="cs-muted">'+esc(tr('loading'))+'</p>':usedIn.rows.length?'<div class="cs-used-list">'+usedIn.rows.map(row=>'<div><span>'+esc(row.name)+'</span><small>'+esc(tr('usedCards',{count:row.cards}))+'</small><a class="button" href="#director/canvas?board='+esc(row.id)+'">'+esc(tr('open'))+'</a></div>').join('')+'</div>':'<p class="cs-muted">'+esc(tr('usedNone'))+'</p>')+'</article>';
    // Their own voice, kept from a canvas: every video of theirs speaks with this voice. (Places are Set studio's, no one's own.)
    const voice='<article class="cs-use-card"><h4>'+esc(tr('voiceTitle'))+'</h4>'+(draft.voice?.savedAt?'<audio controls preload="none" src="/api/canvas/voices/'+esc(encodeURIComponent(draft.id))+'?v='+esc(encodeURIComponent(draft.voice.savedAt))+'"></audio>'+(draft.voice.text?'<p class="cs-voice-text">“'+esc(draft.voice.text)+'”</p>':'')+'<div>'+button('voice-remove',tr('voiceRemove'),{iconName:'trash-2',disabled:readOnly})+'</div>':'<p class="cs-muted">'+esc(tr('voiceEmpty'))+'</p>')+'<p class="cs-muted">'+esc(tr('voiceHelp'))+'</p></article>';
    // Their angle set and the two head-turn videos it was taken from (made on a canvas): a face turned toward someone is
    // drawn from, and checked against, the picture at its angle.
    const angleUrl=file=>'/api/canvas/angles/'+encodeURIComponent(draft.id)+'/'+encodeURIComponent(file)+'?v='+encodeURIComponent(angleSet.data?.madeAt||'');
    const angleLabel=row=>row.target===0?tr('angleFront'):tr(row.target<0?'angleLeft':'angleRight',{a:Math.abs(row.target)});
    const job=angleSet.job,busy=['making','reading'].includes(job?.status),hasSet=Boolean(angleSet.data?.pictures?.length);
    const angleActions='<div class="cs-angle-actions">'+(busy?'<span class="cs-cover-making" role="status"><span class="cs-spin"></span>'+esc(tr(job.status==='reading'?'anglesReading':job.redo?'anglesRedoing':'anglesMaking',{side:(job.sides||[]).map(side=>tr(side==='left'?'angleLeftSide':'angleRightSide')).join(', ')}))+'</span>'
      :button('angles-make',tr(hasSet?'anglesRemake':'anglesMake'),{iconName:'sparkles',disabled:readOnly})+(hasSet?button('angles-side',tr('anglesLeftOnly'),{attributes:'data-value="left"',disabled:readOnly})+button('angles-side',tr('anglesRightOnly'),{attributes:'data-value="right"',disabled:readOnly}):''))
      +(job?.status==='failed'?'<p class="cs-muted is-bad">'+esc(job.error||tr('anglesFailed'))+'</p>':'')+(job?.status==='done'?'<p class="cs-muted">'+esc(tr('anglesDone',{count:job.made||0}))+'</p>':'')+'</div>';
    const angles='<article class="cs-use-card cs-use-wide"><h4>'+esc(tr('anglesTitle'))+(angleSet.data?.pictures?.length?' <small>'+angleSet.data.pictures.length+'</small>':'')+'</h4>'+(angleSet.data===undefined?'<p class="cs-muted">'+esc(tr('loading'))+'</p>':angleSet.data?.pictures?.length?'<div class="cs-angle-row">'+[...angleSet.data.pictures].sort((a,b)=>a.target-b.target).map(row=>'<figure><img src="'+esc(angleUrl(row.file))+'" alt="" loading="lazy"><figcaption>'+esc(angleLabel(row))+'</figcaption></figure>').join('')+'</div>'+(angleSet.data.videos?.length?'<h4>'+esc(tr('turnVideosTitle'))+'</h4><div class="cs-angle-videos">'+angleSet.data.videos.map(row=>'<video src="'+esc(angleUrl(row.file))+'" controls muted preload="metadata"></video>').join('')+'</div>':''):'<p class="cs-muted">'+esc(tr('anglesEmpty'))+'</p>')+'<p class="cs-muted">'+esc(tr('anglesHelp'))+'</p>'+angleActions+'</article>';
    if(studio)return '<div class="cs-use-flow">'+wear+cover+voice+used+angles+'</div>';
    return '<section class="cs-step-view"><header class="cs-step-heading"><h3>'+esc(tr('stepVideo'))+'</h3></header><div class="cs-use-grid">'+angles+wear+go+voice+cover+used+'</div></section>';
  }
  async function loadAngles(id){let data=null,job=null;try{const response=await fetcher('/api/canvas/angles/'+encodeURIComponent(id),{headers:{'X-AWIW-Request':'1'}});if(response.ok){const body=await response.json();data=body?.data||body;}}catch{}
    try{const response=await fetcher('/api/canvas/angles/'+encodeURIComponent(id)+'/job',{headers:{'X-AWIW-Request':'1'}});if(response.ok){const body=await response.json();job=body?.data||body;}}catch{}
    // Painted again only when something changed: asked every few seconds while the videos are made, a repaint each time made the page flash.
    if(angleSet.characterId!==id)return;const before=JSON.stringify([angleSet.data?.madeAt||null,angleSet.job?.status||null,angleSet.job?.error||null]),after=JSON.stringify([data?.madeAt||null,job?.status||null,job?.error||null]);
    angleSet.data=data;angleSet.job=job;if(before!==after&&visible())paintResults();
    // While the videos are made (about three minutes each), it is asked again every few seconds.
    if(['making','reading'].includes(job?.status))setTimeout(()=>{if(angleSet.characterId===id)void loadAngles(id);},5000);}
  async function makeAngles(draft,sides){const assetId=draft.references.portrait?.assetId||draft.references.front?.assetId;if(!assetId){window.alert(tr('anglesNeedFace'));return;}
    angleSet.job={status:'making',sides};paintResults();
    try{const response=await fetcher('/api/canvas/angles/'+encodeURIComponent(draft.id)+'/make',{method:'POST',headers:{'X-AWIW-Request':'1','Content-Type':'application/json'},body:JSON.stringify({assetId,environmentId:effectiveEnvironment(draft),name:draft.name||'',sides,language:getLocale()||''})});
      const body=await response.json().catch(()=>null);if(!response.ok)throw new Error(body?.error?.message||tr('anglesFailed'));angleSet.job=body?.data||body;}
    catch(error){angleSet.job={status:'failed',error:error.message};}
    paintResults();void loadAngles(draft.id);}
  async function loadUsedIn(id){
    try{const list=(await (await fetcher('/api/canvas/boards',{headers:{'X-AWIW-Request':'1'}})).json())?.items||[],rows=[];
      for(const board of list){const data=await (await fetcher('/api/canvas/boards/'+encodeURIComponent(board.id),{headers:{'X-AWIW-Request':'1'}})).json().catch(()=>null);const cards=(data?.nodes||[]).filter(node=>node.kind==='character'&&node.characterId===id).length;if(cards)rows.push({id:board.id,name:board.name||'Canvas',cards});}
      if(usedIn.characterId===id){usedIn.rows=rows;if(visible())paintResults();}}
    catch{if(usedIn.characterId===id){usedIn.rows=[];if(visible())paintResults();}}
  }
  async function coverCall(body){const response=await fetcher('/api/canvas/covers',{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({characterId:current().id,...body})});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data?.error?.message||tr('generationFailed'));return data;}
  // What the server says this character's display pictures are, taken in at once (the shared copy catches up on its own).
  function applyCovers(data){const draft=current();if(!draft||data?.characterId!==draft.id)return;if(Array.isArray(data.covers)&&data.covers.length)draft.covers=data.covers;else delete draft.covers;if(data.coverId)draft.coverId=data.coverId;else delete draft.coverId;}
  async function watchCovers(id){
    for(;coverState.characterId===id&&coverState.running;){await new Promise(resolve=>setTimeout(resolve,4000));
      try{const data=await (await fetcher('/api/canvas/covers?characterId='+encodeURIComponent(id),{headers:{'X-AWIW-Request':'1'}})).json();coverState.made=data.making?.made||0;applyCovers(data);
        if(data.making?.status!=='running'){coverState.running=false;if(data.making?.status==='failed')coverState.error=data.making.error||'';await sync.loadLatest?.().catch(()=>{});}}catch{coverState.running=false;}
      if(visible())paintResults();}
  }
  function resultView() {
    if(studioStage(current()))return studioView();
    if(freshFace(current())&&viewedStep(currentView())===0)return '<div class="cs-character-workspace" data-cs-result-stage="appearance">'+appearanceEditView()+'</div>';
    if(!referenceIdentityReady())return '<div class="cs-character-workspace" data-cs-result-stage="candidates">'+candidateGridView()+'</div>';
    // The chosen face stays on the left whatever step is open (placeCharacterLayout moves it there).
    const step=viewedStep(currentView()),identity=()=>'<section class="cs-identity-pane" aria-label="'+esc(tr('referencePortrait'))+'"><h3 class="cs-identity-heading">'+esc(tr('referencePortrait'))+'</h3>'+candidateView()+'</section>';
    if(step===0)return '<div class="cs-character-workspace" data-cs-result-stage="appearance">'+identity()+appearanceReadView()+'</div>';
    if(step===1)return '<div class="cs-character-workspace" data-cs-result-stage="chosen">'+identity()+candidateGridView()+'</div>';
    if(step===3)return '<div class="cs-character-workspace" data-cs-result-stage="review">'+identity()+reviewStepView()+'</div>';
    if(step===4)return '<div class="cs-character-workspace" data-cs-result-stage="use">'+identity()+useStepView()+'</div>';
    const draft=current(),otherCandidate=Boolean(draft.canonicalId&&selectedRow()?.assetId!==draft.canonicalId),identityTitle=tr(draft.canonicalId&&!otherCandidate?'referencePortrait':'candidate');
    const approved=CHARACTER_REFERENCE_ROLES.filter(role=>currentView().references[role]?.approved).length;
    return `<header class="cs-pane-heading"><div class="studio-workarea-heading"><span class="studio-workarea-kicker">IDENTITY & REFERENCES</span><h2>${esc(tr('referenceTitle'))}</h2></div></header><div class="cs-character-workspace" data-cs-result-stage="references"><section class="cs-identity-pane" aria-label="${esc(identityTitle)}"><h3 class="cs-identity-heading">${esc(identityTitle)}</h3>${otherCandidate?`<p class="cs-candidate-note">${esc(tr('candidateReviewHelp'))}</p>`:''}${candidateView()}</section><section class="cs-reference-pane" aria-label="${esc(tr('references'))}"><header class="cs-reference-heading"><h3>${esc(tr('references'))}</h3><span class="cs-reference-progress">${esc(tr('baseReferenceCount',{count:approved}))}</span></header><div class="cs-reference-scroll">${referenceView()}</div></section>${reviewView()}</div>`;
  }
  function paintResults() {
    if(pointerActive){deferredResultPaint=true;return;}deferredResultPaint=false;
    if(!current())return;
    if(!visible())return;
    const workspaceScroll=host.querySelector('.cs-character-workspace')?.scrollTop||0,identityScroll=host.querySelector('.cs-identity-pane')?.scrollTop||0,referenceScroll=host.querySelector('.cs-reference-scroll')?.scrollTop||0,candidateScroll=host.querySelector('.cs-candidates-scroll')?.scrollTop||0,focused=host.ownerDocument.activeElement;
    const keys=['data-cs-action','data-role','data-id'].filter(key=>focused?.hasAttribute(key)).map(key=>[key,focused.getAttribute(key)]);
    const target=host.querySelector('[data-cs-results]'),scrolled=target.querySelector('.cs-step-view'),keep=scrolled?[scrolled.querySelector('h3')?.textContent,scrolled.scrollTop]:null;target.innerHTML=resultView();placeCharacterLayout();
    // (Painted again in the same step, it stays scrolled where it was.)
    {const view=target.querySelector('.cs-step-view');if(keep&&view&&view.querySelector('h3')?.textContent===keep[0])view.scrollTop=keep[1];}
    syncFaceSimilarity();
    {const workspace=target.querySelector('.cs-character-workspace');if(workspace&&!workspace.classList.contains('cs-studio-stage'))workspace.scrollTop=workspaceScroll;}studioStop();studioStop=mountStudio();const identity=target.querySelector('.cs-identity-pane'),references=target.querySelector('.cs-reference-scroll');if(identity)identity.scrollTop=identityScroll;if(references)references.scrollTop=referenceScroll;const candidates=host.querySelector('.cs-candidates-scroll');if(candidates)candidates.scrollTop=candidateScroll;
    if(keys.length){const control=[...target.querySelectorAll('button')].find(node=>!node.disabled&&keys.every(([key,value])=>node.getAttribute(key)===value));control?.focus({preventScroll:true});}
  }
  function paintLibrary({force=false}={}) {
    const dialog=host?.querySelector('[data-work-picker]'),list=dialog?.querySelector('[data-work-list]');if(!list||!dialog.open&&!force)return;
    const query=workQuery.trim().toLocaleLowerCase();
    const items=(libraryMode==='trash'?collection.items.filter(row=>characterIsDeleted(row)&&!characterIsPurged(row)):liveItems()).filter(item=>!transientIds.has(item.id)&&[named(item),item.candidatePrompt,buildCandidatePrompt(item.appearance),tr(item.canonicalId?'identitySelected':'draft')].join(' ').toLocaleLowerCase().includes(query)).sort((a,b)=>String(b.savedAt||b.updatedAt).localeCompare(String(a.savedAt||a.updatedAt)));
    const input=dialog.querySelector('[data-work-query]');if(input&&input.value!==workQuery)input.value=workQuery;
    const controls=dialog.querySelector('[data-work-list-controls]');if(controls)controls.innerHTML=(libraryMode==='trash'?'<strong>'+esc(ex('trash'))+'</strong>':renderSavedWorkControls())+'<p class="cs-muted">'+esc(ex(libraryMode==='trash'?'trashHelp':'libraryHelp'))+'</p>';
    list.innerHTML=items.map(item=>{const view=characterVersionView(item,collection.items);return renderSavedWorkRow({id:item.id,title:named(item),saveKind:item.saveKind,date:new Date(item.saveKind==='manual'?item.savedAt:item.updatedAt).toLocaleString(getLocale()),description:{icon:'image',metadata:characterVersionNeedsRepresentative(item,collection.items)?ex('versionSource'):tr(item.canonicalId?'identitySelected':'draft'),summary:tr('savedCharacterSummary',{candidates:view.candidates.filter(row=>!row.versionSource).length,references:CHARACTER_REFERENCE_ROLES.filter(role=>view.references[role]?.approved).length})},disabled:busy(),openDisabled:busy()||libraryMode==='trash',openAttributes:'data-cs-action="activate" data-id="'+esc(item.id)+'"',deleteAttributes:libraryMode==='works'?'data-cs-action="delete" data-id="'+esc(item.id)+'"':'',actionsHtml:libraryMode==='trash'?workButtonWithId('restore',ex('restore'),'rotate-ccw',item.id)+workButtonWithId('purge',ex('purge'),'trash-2',item.id):''});}).join('')||'<p class="composer-saved-work-empty">'+esc(workText(query?'noMatches':'empty'))+'</p>';
    let footer=dialog.querySelector('[data-cs-library-footer]');if(!footer){footer=dialog.ownerDocument.createElement('footer');footer.dataset.csLibraryFooter='';dialog.querySelector('form').append(footer);}
    footer.innerHTML=button(libraryMode==='trash'?'library-works':'library-trash',ex(libraryMode==='trash'?'backToCharacters':'trash'),{iconName:libraryMode==='trash'?'chevron-left':'trash-2'});
  }
  function workButtonWithId(action,label,iconName,id){return renderComposerIconButton({icon:iconName,label,disabled:busy(),className:'composer-control-bare',attributes:'data-cs-action="'+action+'" data-id="'+esc(id)+'"'});}
  function startView() {
    const items=liveItems().filter(item=>!transientIds.has(item.id)).map(item=>{const portrait=item.candidates.find(row=>row.assetId===item.canonicalId)||item.candidates.at(-1);return {...item,title:named(item),thumbnailAssetId:portrait?.assetId};});
    return renderComposerStart({kind:'character',title:tr('startTitle'),description:tr('startHelp'),choices:[{label:tr('createCharacter'),description:tr('createCharacterHelp'),icon:'plus',attributes:'data-cs-action="new"',disabled:busy()}],openAttributes:'data-cs-action="library"',openDisabled:busy(),contentHtml:renderComposerRecentWorks({items,kind:'character',icon:'image',disabled:busy(),attributesFor:item=>`data-cs-action="activate" data-id="${esc(item.id)}"`})});
  }
  // A new character (no face chosen yet) is made on one stage: the look as a sentence, then the faces circling the person.
  const stageFields=()=>APPEARANCE_GROUPS.flatMap(group=>group.fields);
  function stageMode(draft){return candidateRun||draft.candidates.length&&viewedStep(currentView())!==0?'faces':'who';}
  function stageView(draft){
    const settings=draft.generation;
    return characterStageView({draft,mode:stageMode(draft),openWord:stageWord,more:stageMore,sent:stageSent,sizeValue:generation('candidate').width+'x'+generation('candidate').height,prompt:characterCandidatePrompt(draft),promptOwn:Boolean(String(draft.candidatePrompt||'').trim()),loraRows:draft.canonicalId?'':loraRows('candidate'),fields:stageFields(),optionLabel,esc,icon,imageUrl,cutUrl,
      recipes:CHARACTER_RECIPE_IDS.map(id=>{const row=catalog?.recipes?.find(item=>item.id===id);return {id,name:row?.name||tr('model_'+id),available:row?row.available!==false:true};}),
      faceWay,candidateRun,look:candidateLook,busy:busy(),readOnly,loading,ready:Boolean(!loading&&recipe()?.available&&effectiveEnvironment(draft)),
      size:settings.width+' × '+settings.height,loras:settings.loras.length,error:connectionError});
  }
  function mountStage(){
    stageScene?.stop();stageScene=null;
    const stage=host?.querySelector('.cs-stage');if(!stage)return;
    stageScene=mountCharacterScene(stage);stageScene.update({mode:'who',build:current()?.appearance.bodyType});mountCharacterPick(stage,stageScene,{build:current()?.appearance.bodyType});
  }
  // A word changed (or opened): the sentence, its choices and the figure follow without repainting the page.
  function paintStageWords(){
    const stage=host?.querySelector('.cs-stage[data-cs-stage="who"]'),draft=current();if(!stage||!draft)return;
    const sentence=stage.querySelector('[data-cs-sentence]'),slot=stage.querySelector('[data-cs-tray-slot]'),field=stageFields().find(row=>row.key===stageWord);
    if(sentence)sentence.innerHTML=characterStageSentence({appearance:draft.appearance,optionLabel,esc,openWord:stageWord,disabled:busy(),more:stageMore});
    if(slot&&!slot.contains(host.ownerDocument.activeElement)||slot&&slot.dataset.word!==stageWord){slot.innerHTML=characterStageTray({field,appearance:draft.appearance,esc,disabled:busy(),label:field?t(field.labelKey):''});slot.dataset.word=stageWord;}
    else if(slot)for(const node of slot.querySelectorAll('[data-cs-field]'))node.setAttribute('aria-pressed',String(draft.appearance[node.dataset.csField]===node.dataset.value));
    stageScene?.update({build:draft.appearance.bodyType});
  }
  // The stage's settings open as a sheet over the dock, like the settings of the other Create menus (More details is not a window: it is a second paragraph of the sentence).
  function openStageDialog(){
    const dialog=host.querySelector('[data-cs-original-settings]');if(!dialog)return;
    dialog.classList.add('cs-stage-sheet');
    dialog.innerHTML='<header><h2 id="cs-original-settings-title">'+esc(t('characterStage.settingsTitle'))+'</h2>'+workButton('close-original-settings',tr('close'),'x')+'</header><div class="cs-model-settings-body cs-original-settings-body">'+generationView({inDialog:true})+'</div>';
    dialog.showModal();hydrateLoras();
  }
  // A character whose face is chosen (not a version of another) is made on one stage: the views on a ring of cameras around
  // the person, then all of them side by side, then what using them needs. Earlier steps stay one click away (More).
  const studioStage=draft=>Boolean(draft&&draft.canonicalId&&!draft.parentId&&referenceIdentityReady());
  function studioMaking(){
    const draft=current(),roles=new Set(draft.jobs.filter(job=>!terminal(job)&&job.kind==='reference').map(job=>job.role));
    if(autoRun?.role)roles.add(autoRun.role);
    const plan=referenceQueue.getStatus();if(plan?.characterId===draft.id)for(const row of plan.roles)if(row.phase==='running')roles.add(row.role);
    return roles;
  }
  const studioScore=(role,assetId)=>{if(!assetId)return null;const value=tryScores.get(assetId);if(Number.isFinite(value))return value;const shown=facePresentation(role,assetId);return shown.score?Number(shown.score):null;};
  // What stands on the stage after a paint: the More menu and old pictures gliding (the studio stage), and the room.
  const roomVoice=createCharacterRoomVoice({fetcher,toast,before:async()=>{clearTimeout(saveTimer);await sync.flush();},after:async()=>{await sync.loadLatest({apply:true});},onChange:()=>{if(visible())paintResults();}});
  const roomVoiceContext=()=>{const draft=current();return {characterId:draft.id,name:String(draft.name||'').trim(),hasVoice:Boolean(draft.voice?.savedAt),line:draft.voice?.text||'',esc,blocked:busy()||readOnly};};
  function mountStudio(){const stage=mountStudioStage(host),room=mountCharacterRoom(host,{build:current()?.appearance.bodyType});roomVoice.mount(host);mountCharacterLine(host);return()=>{stage();room();};}
  // What the three old windows held, as plain lines over the dimmed stage (opened by More): how the face was first made,
  // where it runs and with which files, what is added for every character, the last words sent, LoRA strengths, a custom size.
  const sf=(key,values)=>t('characterStage.'+key,values);
  function studioFacts(role){
    const draft=current(),r=recipe(),made=generation('candidate'),ref=editCatalog?.editing?.flux3ReferenceEdit;
    const ready=Boolean(!loading&&r?.available&&effectiveEnvironment(draft)),refReady=Boolean(!loading&&ref?.available&&ref.outputSize?.available===true);
    const files=Object.values(r?.modelFields||{}).filter(field=>field?.selected).map(field=>String(field.selected).split(/[\\/]/).pop().replace(/\.[a-z0-9]+$/i,''));
    const line=(label,body)=>'<p><b>'+esc(label)+'</b>'+body+'</p>',dot=' <i>·</i> ',state=good=>'<span class="'+(good?'is-good':'is-warn')+'">'+esc(sf(good?'ready':'notReady'))+'</span>';
    let out=line(sf('factsMade'),esc(r?.name||tr('model_'+draft.candidateRecipeId))+dot+made.width+' × '+made.height+dot+(made.loras.length?'LoRA '+made.loras.length:esc(sf('noLora')))+dot+'<button type="button" data-cs-action="copy-prompt">'+esc(sf('copySent'))+'</button>');
    out+=line(sf('factsRuns'),'<select data-cs-environment aria-label="'+esc(tr('environment'))+'"'+(busy()?' disabled':'')+'>'+(!environments.length?'<option value="">'+esc(tr('noEnvironment'))+'</option>':'')+environments.map(row=>'<option value="'+esc(row.id)+'"'+(effectiveEnvironment(draft)===row.id?' selected':'')+'>'+esc(row.name)+'</option>').join('')+'</select>'+dot+esc(sf('factsFace'))+' '+state(ready)+dot+esc(sf('factsViews'))+' '+state(refReady)+dot+'<button type="button" data-cs-action="refresh"'+(loading||busy()?' disabled':'')+'>'+esc(tr('refresh'))+'</button>'+(connectionError?'<span class="is-warn"> '+esc(connectionError)+'</span>':''));
    if(files.length)out+=line(sf('factsFiles'),esc(files.join(' · ')));
    if(!role)return out;
    const body=CHARACTER_BODY_REFERENCE_ROLES.includes(role),settings=generation(role),last=draft.jobs.findLast(item=>item.kind==='reference'&&item.role===role&&(item.nativeId||item.promptId)),lastPrompt=last?.settings?.replacementPrompt||last?.replacementPrompt;
    out+=line(sf('factsSize',{view:tr('role_'+role)}),['width','height'].map(key=>'<input type="number" min="512" max="2048" step="64" data-cs-size="'+key+'" data-target="'+role+'" value="'+settings[key]+'" aria-label="'+esc(tr(key))+'"'+(busy()?' disabled':'')+'>').join(' × '));
    out+='<div class="cs-facts-loras"'+(settings.loras.length?'':' hidden')+'><b>'+esc(sf('factsWeights'))+'</b><div data-cs-loras="'+role+'">'+loraRows(role)+'</div></div>';
    out+='<label class="cs-facts-added"><b>'+esc(sf('factsAdded'))+'</b><textarea rows="2" maxlength="2000" data-cs-reference-default="'+role+'" placeholder="'+esc(tr(body?'rgAddedPlaceholderBody':'rgAddedPlaceholder'))+'">'+esc(referenceDefaults[role]||'')+'</textarea></label>';
    if(body)out+='<p class="cs-facts-note">'+esc(tr('rgAddedNudeNote'))+'</p>';
    if(lastPrompt)out+='<details class="cs-facts-last"><summary><b>'+esc(sf('factsLast'))+'</b></summary><pre>'+esc(lastPrompt)+'</pre></details>';
    return out;
  }
  function studioDock(mode,primary='',role=''){
    const draft=currentView(),step={studio:2,lineup:3,use:4}[mode];
    const modes=mode==='studio'?'<button type="button" class="sf-chip" data-cs-action="step" data-index="3">'+icon('layers')+'<span>'+esc(rr('lineup'))+'</span></button>':'<button type="button" class="sf-chip" data-cs-action="step" data-index="2">'+icon('chevron-left')+'<span>'+esc(ss('back'))+'</span></button>';
    const more='<details class="cs-more"><summary class="sf-chip">'+icon('menu')+'<span>'+esc(ss('more'))+'</span></summary><div class="cs-more-menu">'
      +[['step',ss('firstLook'),'data-index="0"','sliders-horizontal'],['step',ss('faceCandidates'),'data-index="1"','grid-2x2'],['inspect-candidate',tr('viewSourceFace'),'data-id="'+esc(draft.canonicalId)+'"','scan'],['edit-canonical',ex('editIdentity'),'','pencil']]
        .map(([action,label,attributes,iconName])=>'<button type="button" data-cs-action="'+action+'" '+attributes+(['edit-canonical','variant'].includes(action)&&(busy()||readOnly)||action==='edit-canonical'&&!openImageEdit?' disabled':'')+'>'+icon(iconName)+'<span>'+esc(label)+'</span></button>').join('')+'<div class="cs-facts">'+studioFacts(mode==='studio'?role:'')+'</div></div></details>';
    const engine='<span class="sf-chip is-strong"><i class="sf-dot" style="--sf-dot:#ffcfa8"></i>'+esc(tr('referenceEngine'))+'</span>';
    let extra='',line='',foot='';
    const name='<label class="cs-stage-name"><span class="sr-only">'+esc(tr('name'))+'</span><input data-cs-name maxlength="160" placeholder="'+esc(tr('namePlaceholder'))+'" value="'+esc(draft.name)+'"'+(busy()||readOnly?' disabled':'')+'></label>';
    if(mode==='studio'&&role){
      // The dock is the composer of the view in front: its size and LoRAs as chips, the words it is made with as the line.
      const settings=generation(role),value=settings.width+'x'+settings.height,presets=['1024x1536','1536x1024','1024x1024','768x1152','576x1024'],own=Boolean(String(current().referencePrompts?.[role]||'').trim()),canLora=editCatalog?.editing?.flux3ReferenceEdit?.loraSupport?.available===true;
      extra=engine+'<label class="sf-chip cs-stage-model cs-dock-size"><span class="sr-only">'+esc(tr('resolution'))+'</span><select data-cs-size-preset data-target="'+role+'"'+(busy()?' disabled':'')+'>'+presets.map(size=>'<option value="'+size+'"'+(value===size?' selected':'')+'>'+size.replace('x',' × ')+'</option>').join('')+(presets.includes(value)?'':'<option value="custom" selected>'+value.replace('x',' × ')+'</option>')+'</select></label>'
        +'<button type="button" class="sf-chip" data-cs-action="add-lora" data-target="'+role+'" aria-haspopup="dialog"'+(busy()||!canLora||!effectiveEnvironment(current())?' disabled':'')+'>LoRA <span data-cs-lora-count="'+role+'">'+settings.loras.length+'</span></button>';
      line=name+'<label class="cs-dock-prompt"><span class="sr-only">'+esc(sf('promptLabel',{view:tr('role_'+role)}))+'</span><textarea rows="1" maxlength="8000" data-cs-reference-prompt="'+role+'" placeholder="'+esc(sf('promptLabel',{view:tr('role_'+role)}))+'"'+(busy()||readOnly?' disabled':'')+'>'+esc(characterReferencePrompt(current(),role,{added:referenceDefaults}))+'</textarea></label>';
      foot='<span class="cs-dock-note">'+esc(sf(own?'promptOwn':'promptSuggested'))+(own?' <button type="button" data-cs-action="reset-reference-prompt" data-role="'+role+'"'+(busy()?' disabled':'')+'>'+esc(tr('resetViewPrompt'))+'</button>':'')+'</span><div class="cs-stage-batch" data-cs-batch-status>'+batchStatusView()+'</div>'+primary;
    }else if(mode==='studio'){
      extra=engine;line=name;
      foot='<div class="cs-stage-batch" data-cs-batch-status>'+batchStatusView()+'</div>'+primary;
    }else if(mode==='lineup'){
      const refs=draft.references,score=role=>studioScore(role,refs[role]?.assetId),frontal=['portrait','front','fullbody'],waiting=CHARACTER_BASE_REFERENCE_ROLES.filter(role=>!refs[role]?.approved),body=CHARACTER_BODY_REFERENCE_ROLES.filter(role=>refs[role]?.approved).length;
      const check=(good,text,soft=false)=>'<span class="cs-stage-check '+(good?'is-good':soft?'is-soft':'is-warn')+'">'+(good?icon('check'):'○')+esc(text)+'</span>';
      extra='<span class="cs-stage-way" role="group"><button type="button" data-cs-action="review-body" data-value="0" aria-pressed="'+!reviewWithBody+'">'+esc(ss('lineBase',{count:CHARACTER_BASE_REFERENCE_ROLES.length}))+'</button><button type="button" data-cs-action="review-body" data-value="1" aria-pressed="'+reviewWithBody+'">'+esc(ss('lineBody',{count:CHARACTER_BASE_REFERENCE_ROLES.length+CHARACTER_BODY_REFERENCE_ROLES.length}))+'</button></span><button type="button" class="sf-chip" data-cs-action="review-overlay">'+icon('layers')+'<span>'+esc(tr('reviewOverlay'))+'</span></button><button type="button" class="sf-chip" data-cs-action="review-sheet">'+icon('download')+'<span>'+esc(tr('reviewSheet'))+'</span></button>';
      line=name+check(frontal.every(role=>score(role)!==null&&score(role)>=.6),tr('checkFrontal'))+check(Boolean(refs.back?.approved&&refs.fullbodyBack?.approved),tr('checkBacks'))+check(body>0,tr('checkBody',{count:body})+(body?'':' · '+tr('optional')),true)+waiting.map(role=>check(false,tr('checkWaiting',{view:tr('role_'+role)}))).join('');
      foot='';
    }else{
      line=name+'<span class="cs-stage-hint" data-cs-summary>'+esc(summary())+'</span>';
      foot='<a class="cs-stage-ghost" href="#assets/characters?'+esc(new URLSearchParams({character:draft.id}).toString())+'">'+icon('arrow-up-right')+'<span>'+esc(tr('openCharacterAssets'))+'</span></a><button type="button" class="cs-stage-ghost" data-cs-action="video"'+(readOnly?' disabled':'')+'>'+icon('video')+'<span>'+esc(tr('useVideo'))+'</span></button><a class="cs-stage-make" href="#director/canvas" title="'+esc(tr('useCanvasHelp'))+'">'+icon('director-board')+'<span>'+esc(tr('useCanvas'))+'</span></a>';
    }
    return '<div class="cs-stage-dock"><div class="cs-stage-chips">'+modes+extra+'<span class="cs-grow"></span></div>'+more+'<div class="cs-stage-line">'+line+'</div><div class="cs-stage-foot">'+(connectionError?'<p class="cs-error">'+esc(connectionError)+'</p>':'')+foot+'</div></div>';
  }
  // The person in front: the view being looked at (a try, the one in use, or for an empty camera the chosen face, dimmed).
  function studioPerson(row,role,{dim=false,turn=[]}={}){
    return '<figure class="cs-person'+(dim?' is-dim':'')+'"><span class="cs-person-pool" aria-hidden="true"></span><img class="cs-person-img" data-role="'+esc(role)+'" data-asset="'+esc(row?.assetId||'')+'" src="'+esc(imageUrl(row))+'" alt="'+esc(named(current())+' · '+tr('role_'+role))+'" draggable="false"'+(turn.length>1?' data-turn="'+esc(JSON.stringify(turn))+'" tabindex="0"':'')+'>'
      +'</figure>';
  }
  function studioView(){
    const draft=currentView(),step=viewedStep(draft),mode=step===3?'lineup':step===4?'use':step===2?'studio':'archive';
    if(angleSet.characterId!==draft.id){angleSet={characterId:draft.id,data:undefined,job:null};void loadAngles(draft.id);}
    if(mode==='archive')return '<div class="cs-character-workspace cs-studio-stage cs-studio-archive" data-mode="archive"><header class="cs-archive-head"><button type="button" class="cs-stage-ghost" data-cs-action="step" data-index="2">'+icon('chevron-left')+'<span>'+esc(ss('back'))+'</span></button><p class="cs-muted">'+esc(ss('archiveHelp'))+'</p></header><div class="cs-archive-body">'+(step===0?appearanceReadView():candidateGridView())+'</div>'+studioDock('studio')+'</div>';
    if(mode==='lineup'){
      const roles=[...CHARACTER_BASE_REFERENCE_ROLES,...(reviewWithBody?CHARACTER_BODY_REFERENCE_ROLES:[])],refs=draft.references;
      for(const role of roles)if(refs[role])loadTryScores(role);
      const fmt=role=>{if(['back','fullbodyBack','bodyBack'].includes(role))return '';const value=studioScore(role,refs[role]?.assetId);return value===null?'':value.toFixed(2);};
      return '<div class="cs-character-workspace cs-studio-stage" data-mode="lineup">'+characterLineView({id:draft.id,name:named(draft),roles,refs,label:role=>tr('role_'+role),score:fmt,cutUrl,rawUrl:imageUrl,esc})+studioDock('lineup')+'</div>';
    }
    if(mode==='use'){
      const shown=displayRow(draft)||canonical();
      return '<div class="cs-character-workspace cs-studio-stage" data-mode="use">'+studioPerson(shown,'cover')+'<section class="cs-use-flow-wrap"><header><p class="cs-stage-kicker">'+esc(tr('stepVideo'))+'</p><h2>'+esc(named(draft))+'</h2><p class="cs-stage-help">'+esc(ss('useHelp'))+'</p></header>'+useStepView({studio:true})+'</section>'+studioDock('use')+'</div>';
    }
    // The room: the person under one lamp. How near you stand and which side you see are the pictures a video takes.
    // (The voice is found at face distance: walking anywhere else leaves the finder; what is being made goes on.)
    if(roomVoice.isOpen(draft.id)&&ROOM_ROLES.includes(reviewRole)&&reviewRole!=='portrait')roomVoice.state.open=false;
    const role=ROOM_ROLES.includes(reviewRole)?reviewRole:draft.references.fullbody?'fullbody':draft.references.front?'front':'portrait';reviewRole=role;
    const making=studioMaking(),tries=triesFor(role),row=draft.references[role],lookId=looking.role===role&&tries.some(item=>item.row.assetId===looking.assetId)?looking.assetId:row?.assetId||'',look=tries.find(item=>item.row.assetId===lookId);
    if(tries.length)loadTryScores(role);
    const blocked=busy()||readOnly||characterVersionNeedsRepresentative(draft),ready=Boolean(editCatalog?.editing?.flux3ReferenceEdit?.available),attributes='data-role="'+role+'"',other=Boolean(look&&!look.current);
    const back=['back','fullbodyBack','bodyBack'].includes(role),value=back?null:studioScore(role,look?.row.assetId);
    const score=look&&role!=='portrait'?(value!==null?'<div class="cs-note-score"><strong>'+value.toFixed(2)+'</strong><span>'+esc(ss('scoreHelp'))+'</span></div>':back&&backNotes.get(look.row.assetId)?'<div class="cs-note-score"><span>'+esc(ss('scoreHelpBack'))+' · '+esc(backNotes.get(look.row.assetId))+'</span></div>':scoresPending.has(look.row.assetId)?'<div class="cs-note-score" aria-hidden="true"><strong>&nbsp;</strong></div>':''):'';
    const tryRow=tries.length>1?'<div class="cs-note-tries" role="group" aria-label="'+esc(tr('triesTitle',{count:tries.length}))+'">'+tries.map(item=>{const s=tryScores.get(item.row.assetId);return '<button type="button" class="cs-note-try'+(item.current?' is-current':'')+(item.row.assetId===lookId?' is-looking':'')+'" data-cs-action="look-try" '+attributes+' data-id="'+esc(item.row.assetId)+'" aria-pressed="'+(item.row.assetId===lookId)+'" title="'+esc('#'+item.number+(item.current?' · '+tr('tryCurrent'):'')+(Number.isFinite(s)?' · '+s.toFixed(2):''))+'"><img src="'+esc(thumbUrl(item.row))+'" alt="" loading="lazy">'+(item.current?'<i aria-hidden="true"></i>':'')+'</button>';}).join('')+'</div>':'';
    const primary=!row&&!look?'<button type="button" class="cs-stage-make" data-cs-action="reference" '+attributes+(blocked||!ready?' disabled':'')+'>'+icon('sparkles')+'<span>'+esc(tr('createView'))+'</span></button>'
      :other?'<button type="button" class="cs-stage-make" data-cs-action="use-try" '+attributes+' data-id="'+esc(look.row.assetId)+'"'+(blocked?' disabled':'')+'>'+icon('check')+'<span>'+esc(tr('useTry'))+'</span></button>'
      :row?.approved?'':'<button type="button" class="cs-stage-make" data-cs-action="approve" '+attributes+(blocked||!row?' disabled':'')+'>'+icon('check')+'<span>'+esc(tr('approve'))+'</span></button>';
    // Several needed views still missing: one button has them all made in turn (the room follows the one being made).
    const needed=ROOM_NEEDED.filter(name=>!draft.references[name]),all=!autoRun&&!other&&needed.length>1&&(!row||row.approved);
    const foot=autoRun?'<span class="cs-stage-run" role="status"><span class="cs-spin"></span>'+esc(tr(autoRun.judging?'autoJudging':'autoRunning',{view:tr('role_'+(autoRun.role||'front')),done:autoRun.done,total:autoRun.total,attempt:autoRun.attempt}))+'</span><button type="button" class="cs-stage-ghost" data-cs-action="auto-stop"'+(autoRun.stopped?' disabled':'')+'>'+esc(tr('faceStop'))+'</button>'
      :all?'<button type="button" class="cs-stage-make" data-cs-action="auto-references" data-value="room"'+(blocked||!ready?' disabled':'')+' title="'+esc(rr('makeBodyHelp'))+'">'+icon('sparkles')+'<span>'+esc(rr('makeBody',{count:needed.length}))+'</span></button>':primary;
    const link=(action,label,disabled,extra='')=>'<button type="button" class="cs-note-link" data-cs-action="'+action+'" '+attributes+extra+(disabled?' disabled':'')+'>'+esc(label)+'</button>';
    const links=(row?link('reference',tr('regenerate'),blocked||!ready):all?link('reference',rr('makeOne'),blocked||!ready):'')+link('reference-assets',tr(row?'replaceImage':'chooseReferenceAsset'),blocked)+link('edit-reference',tr('reviewEdit'),blocked||!row||!openImageEdit)+link('reference-settings',tr('reviewSettings'),blocked)
      +(look?link('inspect-reference-image',tr('viewLarger'),false,' data-id="'+esc(look.row.assetId)+'"'):'')+(row?.approved?link('unapprove',tr('unapprove'),blocked):'');
    const note='<section class="cs-note" data-cs-review-role="'+role+'">'+score+tryRow+(other?'<p class="cs-note-sub">'+esc(tr('tryLooking',{number:look.number}))+' · '+esc(tr('useTryHelp'))+'</p>':'')+'<div class="cs-note-links">'+links+'</div></section>';
    const voice=draft.voice?.savedAt?{url:'/api/canvas/voices/'+encodeURIComponent(draft.id)+'?v='+encodeURIComponent(draft.voice.savedAt),text:draft.voice.text||''}:null;
    const finder=roomVoice.view(roomVoiceContext()),voiceLinks=finder.open?'':roomVoice.links(roomVoiceContext());
    const room=characterRoomView({id:draft.id,name:named(draft),summary:summary(),role,esc,icon,refs:draft.references,shown:look?.row||null,cutUrl,rawUrl:imageUrl,voice,note,voiceLinks,finder:finder.side,score:role==='portrait'?value:null,
      state:name=>making.has(name)?'making':draft.references[name]?.approved?'ready':draft.references[name]?'waiting':'empty'});
    return '<div class="cs-character-workspace cs-studio-stage" data-mode="room">'+room+studioDock('studio',finder.open?finder.foot:foot||(!voice&&!needed.length?roomVoice.invite(roomVoiceContext()):''),role)+'</div>';
  }
  function openStudioCompare(assetId){
    const draft=currentView(),role=reviewedRole(),base=canonical(),row=triesFor(role).find(item=>item.row.assetId===assetId)?.row||draft.references[role];if(!row||!base)return;
    const shown=role!=='portrait'&&draft.references.portrait?.approved?draft.references.portrait:base,dialog=host.querySelector('[data-cs-inspect]');
    dialog.innerHTML='<header><h2>'+esc(ss('compareTitle',{view:tr('role_'+role)}))+'</h2>'+button('close-inspect',tr('close'),{iconName:'x'})+'</header><div class="cs-review-comparison cs-stage-compare">'+comparisonFigure(shown,shown===base?tr('referencePortrait'):tr('displayFace'))+comparisonFigure(row,tr('role_'+role))+'</div>';
    dialog.showModal();
  }
  function paint() {
    if(!visible())return;
    if(pointerActive){deferredFullPaint=true;return;}deferredFullPaint=false;deferredResultPaint=false;
    mediaPreview.close();
    const draft=home?null:current();
    const focused=host.ownerDocument.activeElement,keys=['data-cs-field','data-value','data-cs-group','data-cs-input','data-cs-recipe','data-cs-environment','data-cs-name','data-cs-size','data-cs-size-preset','data-cs-candidate-prompt','data-cs-lora-weight','data-index','data-target','data-cs-version-role','data-cs-version-prompt','data-cs-reference-prompt','data-cs-reference-default'].filter(key=>focused?.hasAttribute(key)).map(key=>[key,focused.getAttribute(key)]);
    const formScroll=host.querySelector('.cs-form-scroll')?.scrollTop||0,generationScroll=host.querySelector('.cs-generation-scroll')?.scrollTop||0;
    const workspaceScroll=host.querySelector('.cs-character-workspace')?.scrollTop||0,identityScroll=host.querySelector('.cs-identity-pane')?.scrollTop||0,referenceScroll=host.querySelector('.cs-reference-scroll')?.scrollTop||0,candidateScroll=host.querySelector('.cs-candidates-scroll')?.scrollTop||0;
    const profileOpen=host.querySelector('.cs-profile-settings')?.open,promptHelpOpen=host.querySelector('.cs-prompt details')?.open,originalSettingsOpen=host.querySelector('[data-cs-original-settings]')?.open,libraryOpen=host.querySelector('[data-work-picker]')?.open,modelSettingsOpen=host.querySelector('[data-cs-model-settings]')?.open;
    sourcePicker.unmount();loraPicker.close({restoreFocus:false});
    host.innerHTML=`<div class="character-studio creation-workbench" data-character-layout="v2">${renderComposerWorkbar({kind:'character',tabs:collection.openIds.map(id=>collection.items.find(item=>item.id===id)).filter(item=>item&&!characterIsDeleted(item)).map(item=>({id:item.id,title:named(item)})),activeId:draft?.id||'',newAttributes:'data-cs-action="new"',openAttributes:'data-cs-action="library"',tabAttributes:id=>`data-cs-action="activate" data-id="${esc(id)}"`,closeAttributes:id=>`data-cs-action="close-tab" data-id="${esc(id)}"`,disabled:busy(),toolsHtml:'<span data-cs-sync-recovery'+(['conflict','error'].includes(sharedStatus.phase)?'':' hidden')+'>'+workButton('retry-save',tr('retrySharedSave'),'copy')+'</span>'+(pending().length?workButton('recover',tr('checkRequest'),'refresh-cw',polling):'')+workButton('save',tr('saveCharacter'),'save',readOnly||!sharedReady||!draft)+workButton('import',tr('importCharacter'),'upload',busy())+workButton('export',ex('exportSettings'),'download',!draft)+workButton('export-pack',ex('exportPack'),'layers',readOnly||busy()||!draft)+((openInfluencer||openVideo)?workButton('video',tr(openInfluencer?'startInfluencer':'startVideo'),'video',!draft||!referenceIdentityReady()||(readOnly&&!openInfluencer)||busy()||Boolean(storageError)):'')})}
      ${draft&&(freshFace(draft)||studioStage(draft))?'':`<header class="studio-heading cs-heading"><div><h1>${esc(tr('title'))}</h1><span class="studio-kicker">CHARACTER STUDIO</span></div><p>${esc(tr('description'))}</p></header>`}
      ${draft&&freshFace(draft)?stageView(draft):draft&&studioStage(draft)?`<section class="cs-results cs-studio" data-cs-results aria-label="${esc(tr('workbenchTitle'))}"${transientCapacityBlocked()?' inert aria-disabled="true"':''}>${resultView()}</section>`:draft?`<div data-cs-progress>${stepsView()}</div><div class="cs-workspace" ${profilePanel.layoutAttributes()}${transientCapacityBlocked()?' inert aria-disabled="true"':''}>${profilePanel.render({id:'cs-profile-content',content:setupView(),heading:false,className:'cs-setup'})}<div class="cs-generation-workspace" ${generationPanel.layoutAttributes()}>${!draft.canonicalId?generationPanel.render({id:'cs-generation-content',content:freshFace(draft)&&viewedStep(currentView())===1?lookPanelView():generationView(),heading:false,className:'cs-generation'}):''}<section class="cs-results" data-cs-results aria-label="${esc(tr('workbenchTitle'))}">${resultView()}</section></div></div>`:startView()}
      <dialog class="cs-model-settings cs-original-settings" data-cs-original-settings aria-labelledby="cs-original-settings-title">${draft?.canonicalId?originalSettingsView():''}</dialog>
      <dialog class="cs-model-settings" id="cs-model-settings-dialog" data-cs-model-settings aria-labelledby="cs-model-settings-title">${draft?modelSettingsView():''}</dialog><dialog class="cs-inspect-dialog" data-cs-inspect aria-label="${esc(tr('inspectTitle'))}"></dialog><dialog class="cs-generation-dialog" data-cs-generation-dialog aria-label="${esc(tr('viewSettings'))}"></dialog><dialog class="composer-work-dialog cs-confirm-dialog" data-cs-confirm aria-label="${esc(ex('manageCharacter'))}"></dialog><dialog class="cs-inspect-dialog cs-batch-dialog" data-cs-batch-dialog aria-label="${esc(ex('batchSelect'))}"></dialog><input type="file" data-cs-import accept="application/json,.json,.awiw-character-pack" hidden><div data-cs-picker></div><div data-cs-lora-host></div>
      ${renderWorkDialogs()}</div>`;
    placeCharacterLayout();mountStage();studioStop();studioStop=mountStudio();syncFaceSimilarity();paintLibrary({force:libraryOpen});if(libraryOpen)host.querySelector('[data-work-picker]').showModal();
    const modelDialog=host.querySelector('[data-cs-model-settings]');
    modelDialog.addEventListener('close',()=>{host.querySelector('[data-cs-action="model-settings"]')?.setAttribute('aria-expanded','false');},{signal:events?.signal});
    if(originalSettingsOpen&&draft?.canonicalId)host.querySelector('[data-cs-original-settings]').showModal();
    if(modelSettingsOpen&&draft){modelDialog.showModal();host.querySelector('[data-cs-action="model-settings"]')?.setAttribute('aria-expanded','true');}
    if(transientCapacityBlocked())for(const control of host.querySelectorAll('.cs-workspace input,.cs-workspace textarea,.cs-workspace select,.cs-workspace button,[data-cs-action=save]'))control.disabled=true;
    sourcePicker.mount(host.querySelector('[data-cs-picker]'));sourcePicker.setBusy(busy());
    if(promptHelpOpen!==undefined&&host.querySelector('.cs-prompt details'))host.querySelector('.cs-prompt details').open=promptHelpOpen;
    if(profileOpen!==undefined&&host.querySelector('.cs-profile-settings'))host.querySelector('.cs-profile-settings').open=profileOpen;
    hydrateLoras();
    profilePanel.restore(host);
    generationPanel.restore(host);
    host.querySelector('[data-cs-generation-dialog]').addEventListener('close',()=>{generationRole='';paintResults();},{signal:events?.signal});
    const form=host.querySelector('.cs-form-scroll'),generationForm=host.querySelector('.cs-generation-scroll'),workspace=host.querySelector('.cs-character-workspace'),identity=host.querySelector('.cs-identity-pane'),references=host.querySelector('.cs-reference-scroll');if(form)form.scrollTop=formScroll;if(generationForm)generationForm.scrollTop=generationScroll;if(workspace)workspace.scrollTop=workspaceScroll;if(identity)identity.scrollTop=identityScroll;if(references)references.scrollTop=referenceScroll;const candidates=host.querySelector('.cs-candidates-scroll');if(candidates)candidates.scrollTop=candidateScroll;
    if(keys.length){const target=[...host.querySelectorAll('button,input,select,textarea')].find(node=>keys.every(([key,value])=>node.getAttribute(key)===value));if(target&&!target.disabled)target.focus({preventScroll:true});}
    if(versionFocusId===draft?.id&&!loading&&!busy()){
      versionFocusId='';profilePanel.setCollapsed(false);const input=host.querySelector('[data-cs-version-prompt]');input?.focus();
    }
  }
  async function refresh() {
    syncRefreshNeeded=false;restoreQueueView();const epoch=++loadEpoch, draft=home?null:current();catalog=null;editCatalog=null;catalogEnvironmentId='';if(!draft){loading=false;paint();schedule();return;}
    loading=true;connectionError='';paint();
    try {
      const data=await api.environments();if(epoch!==loadEpoch)return;
      environments=data.items||[];
      const environmentId=effectiveEnvironment(draft);
      if(environmentId){const rows=await Promise.allSettled([api.catalog(environmentId),api.editCatalog(environmentId)]);if(epoch!==loadEpoch)return;if(rows[0].status==='fulfilled'){catalog=rows[0].value;catalogEnvironmentId=environmentId;}else throw rows[0].reason;editCatalog=rows[1].status==='fulfilled'?rows[1].value:null;}
      else{catalog=null;editCatalog=null;}
    }catch(error){if(epoch===loadEpoch){connectionError=error.message;catalog=null;editCatalog=null;}}
    finally{if(epoch===loadEpoch){loading=false;paint();schedule();}}
  }
  function addDraft(variant=false,{entry=false}={}) {
    if(busy()&&!entry)return;
    if(!entry&&liveItems().filter(row=>!transientIds.has(row.id)).length>=64)throw new Error(tr('limit'));
    collection.items=collection.items.filter(row=>!transientIds.has(row.id));collection.openIds=collection.openIds.filter(id=>!transientIds.has(id));transientIds.clear();
    const previous=current(),draft=variant?createCharacterVariant(previous,{name:(named(previous)+' · '+tr('version')).slice(0,160)}):createCharacterDraft();
    if(variant){draft.versionEdit={role:'canonical',prompt:''};versionFocusId=draft.id;profilePanel.setCollapsed(false);}
    collection.items.push(draft);collection.openIds.push(draft.id);showCharacter(draft.id);if(variant)void persist();else transientIds.add(draft.id);void refresh();return draft;
  }
  function candidateSettings(draft) {
    const r=recipe();if(!r?.available)throw new Error(tr('unavailable'));
    return characterCandidateSettings(draft,r);
  }
  async function submitCandidate() {
    if(readOnly||busy()||!current()||current().canonicalId||loading)return;
    if(transientCapacityBlocked())throw new Error(tr('limit'));
    const draft=current(),settings=candidateSettings(draft),job={requestId:crypto.randomUUID(),environmentId:effectiveEnvironment(draft),kind:'candidate',owner:'advanced',status:'pending',settings,appearance:{...draft.appearance},recipeName:recipe().name,createdAt:new Date().toISOString()};
    draft.jobs.push(job);paint();if(!await persist({immediate:true})){draft.jobs=draft.jobs.filter(row=>row!==job);sync.stage?.(structuredClone(collection));paint();throw new Error(tr('saveError'));}
    try{if(!visible())throw new Error(tr('requestPaused'));const result=await api.generateCandidate(job.environmentId,{requestId:job.requestId,settings,characterContext:characterGenerationOutputContext(draft,job),name:'Character Studio · '+named(draft)},{owner:job.owner});job.promptId=result.promptId||'';job.status=result.status==='failed'?'failed':'running';}
    catch(error){job.status=error.uncertain?'uncertain':'failed';job.error=error.message;toast(error.message,{kind:'error'});}
    await persist({immediate:true});paintStatus();schedule();return job;
  }
  // Face candidates made in one go: three from the chosen model (quick), or one from each model turned on (each has to be
  // loaded in turn, so it takes minutes). The same choice the Director canvas offers for a new character.
  async function runCandidates(){
    if(readOnly||busy()||!current()||current().canonicalId||loading||candidateRun)return;
    const draft=current(),models=faceWay.spread?CHARACTER_RECIPE_IDS.filter(id=>faceWay.models.includes(id)&&catalog?.recipes?.find(row=>row.id===id)?.available):[draft.candidateRecipeId,draft.candidateRecipeId,draft.candidateRecipeId];
    if(!models.length)throw new Error(tr('faceWayNone'));
    const first=draft.candidateRecipeId;candidateRun={total:models.length,done:0,stopped:false};paint();
    try{for(const model of models){if(candidateRun.stopped||current()?.id!==draft.id||draft.canonicalId)break;
        draft.candidateRecipeId=model;let job=null;try{job=await submitCandidate();if(job)await waitForJob(job);}catch(error){if(job)toast(error.message,{kind:'error'});}
        candidateRun.done+=1;paint();}}
    finally{if(faceWay.spread&&!draft.canonicalId)draft.candidateRecipeId=first;candidateRun=null;persist();if(visible())paint();}
  }
  // Every base view not approved yet, made the way the Director canvas makes them: each up to three times and held against the
  // chosen face (Character face comparison); a try alike enough is approved at once. A view none of whose tries is alike enough
  // keeps its most alike try, unapproved, for the person to choose. Back views show no face: their first try is approved.
  const ROOM_NEEDED=['front','portrait','back','fullbody'],AUTO_ROLES=['front','portrait','back','fullbody','fullbodyBack'],AUTO_ENOUGH={default:.7,profileLeft:.35,profileRight:.35,fullbody:.6},NO_FACE=['back','fullbodyBack'];
  async function faceScoreOf(assetId){
    try{const response=await fetcher('/api/character-studio/face-similarity/score',{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({characterId:current().id,assetIds:[assetId]})});
      const value=(await response.json())?.items?.[0]?.score;if(Number.isFinite(value)){tryScores.set(assetId,value);return value;}}catch{}
    return null;
  }
  // Back views have no face to score: the signed-in AI looks at the tries beside the view they were turned from (the
  // upper-body front, or the full-body front) and says how surely each is the same person from behind (0–10, 7 is enough).
  // Without an AI to ask, the first try is approved as before.
  const backNotes=new Map();
  async function judgeBacks(role,tries){
    const base=current().references[role==='back'?'front':'fullbody'];if(!base?.assetId||tries.length<1)return null;
    try{const response=await fetcher('/api/character-studio/face-similarity/back-judge',{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({characterId:current().id,role,baseAssetId:base.assetId,assetIds:tries.map(row=>row.assetId)})});
      if(!response.ok)return null;const verdict=await response.json();
      for(const item of verdict?.items||[]){if(Number.isFinite(item?.score))tryScores.set(item.assetId,item.score/10);if(item?.note)backNotes.set(item.assetId,item.note);}
      for(const row of tries)row.score=tryScores.get(row.assetId)??0;return verdict;}
    catch{return null;}
  }
  // A try that is not the current reference becomes it again (the current one stays among the tries), approved or not.
  function adoptTry(draft,role,assetId,approved){
    const now=draft.references[role];
    if(assetId!==now?.assetId){const history=draft.referenceHistory[role]||[],previous=history.find(row=>row.assetId===assetId);if(!previous)return false;
      const retained=[...history];if(now&&!retained.some(row=>row.assetId===now.assetId))retained.push({...now});draft.referenceHistory[role]=retained;draft.references[role]={...previous,canonicalId:draft.canonicalId,approved};}
    else draft.references[role].approved=approved;
    persist();return true;
  }
  async function autoReferences(wanted=AUTO_ROLES){
    if(readOnly||busy()||!referenceIdentityReady()||autoRun)return;
    const draft=current(),roles=wanted.filter(role=>!draft.references[role]?.approved);
    if(!roles.length){toast(tr('autoNothing'));return;}
    autoRun={total:roles.length,done:0,role:'',attempt:0,stopped:false,review:[]};paint();
    try{for(const role of roles){if(autoRun.stopped||current()?.id!==draft.id)break;autoRun.role=role;if(ROOM_ROLES.includes(role))reviewRole=role;const tries=[];
        for(let attempt=1;attempt<=3&&!autoRun.stopped;attempt+=1){autoRun.attempt=attempt;paint();let job=null;
          try{job=await submitReference(role,{queued:true});if(!job||['failed','canceled'].includes(job.status))break;await waitForJob(job);}catch(error){toast(error.message,{kind:'error'});break;}
          const made=current().references[role];if(!made)break;
          if(NO_FACE.includes(role)){tries.push({assetId:made.assetId,score:null});
            autoRun.judging=true;paint();const verdict=await judgeBacks(role,tries);autoRun.judging=false;
            if(!verdict){made.approved=true;persist();break;}
            if(verdict.ok&&verdict.best&&adoptTry(draft,role,verdict.best,true))break;continue;}
          const score=await faceScoreOf(made.assetId);tries.push({assetId:made.assetId,score});
          if(Number.isFinite(score)&&score>=(AUTO_ENOUGH[role]??AUTO_ENOUGH.default)){made.approved=true;persist();break;}}
        const now=current().references[role];
        if(tries.length&&!now?.approved){const best=tries.reduce((one,two)=>(two.score??-1)>(one.score??-1)?two:one,tries[0]);
          adoptTry(draft,role,best.assetId,false);autoRun.review.push(role);persist();}
        autoRun.done+=1;paint();}}
    finally{const review=autoRun?.review||[];autoRun=null;if(visible())paint();if(review.length)toast(tr('autoReview',{views:review.map(role=>tr('role_'+role)).join(', ')}));}
  }
  async function submitReference(role,{requestId=crypto.randomUUID(),queued=false,signal,retainedJob}={}) {
    if(readOnly||(queued?nativeBusy()||!sharedReady:busy())||!referenceIdentityReady()||!CHARACTER_REFERENCE_ROLES.includes(role))return;
    const capability=editCatalog?.editing?.flux3ReferenceEdit;
    if(!capability?.available||capability.outputSize?.available!==true)throw new Error(tr('referenceUnavailable'));
    const draft=current();assertReferenceRoom(draft,role);
    const plan=characterReferencePlan(characterVersionView(draft,collection.items),role,{canonical:canonical(),capability,added:referenceDefaults}),{generationSettings,replacementPrompt}=plan;
    if(generationSettings.loras.length&&capability.loraSupport?.available!==true)throw new Error(tr('referenceLoraUnavailable'));
    if(signal?.aborted)return;
    const job=retainedJob||{requestId,environmentId:effectiveEnvironment(draft),kind:'reference',role,canonicalId:draft.canonicalId,sourceAssetId:plan.sourceAssetId,...(plan.referenceAssetId?{referenceAssetId:plan.referenceAssetId}:{}),width:generationSettings.width,height:generationSettings.height,generationSettings,replacementPrompt,status:'pending',createdAt:new Date().toISOString()};
    if(retainedJob){job.status='pending';delete job.error;delete job.preSubmitCanceled;}else draft.jobs.push(job);
    paint();if(!await persist({immediate:true})){if(!retainedJob)draft.jobs=draft.jobs.filter(row=>row!==job);sync.stage?.(structuredClone(collection));paint();throw new Error(tr('saveError'));}
    const checkAdmission=()=>{if(signal?.aborted||!visible())throw Object.assign(new Error(ex('batchPaused')),{name:'AbortError',preSubmitCanceled:true});};
    try{
      checkAdmission();
      const source=await api.prepareReferenceSource(job.environmentId,{assetId:job.sourceAssetId}),reference=job.referenceAssetId?await api.prepareReferenceSource(job.environmentId,{assetId:job.referenceAssetId}):null;
      job.sourceWidth=source.width;job.sourceHeight=source.height;
      checkAdmission();
      const canvas=host.ownerDocument.createElement('canvas');canvas.width=source.width;canvas.height=source.height;const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
      const settings=characterReferenceSettings({generationSettings,replacementPrompt,referenceAssetId:job.referenceAssetId},{source,reference,maskDataUrl:canvas.toDataURL('image/png'),capability});
      job.settings={...settings};delete job.settings.maskDataUrl;if(!await persist({immediate:true}))throw new Error(tr('saveError'));
      checkAdmission();
      const result=await api.generateReference(job.environmentId,{requestId:job.requestId,settings,characterContext:characterGenerationOutputContext(draft,job),name:'Character Studio · '+named(draft)+' · '+role});job.nativeId=result.nativeId||'';job.status=result.status==='failed'?'failed':'running';
    }catch(error){job.status=error.preSubmitCanceled?'canceled':error.uncertain?'uncertain':'failed';if(error.preSubmitCanceled)job.preSubmitCanceled=true;job.error=error.message;if(!error.preSubmitCanceled)toast(error.message,{kind:'error'});}
    await persist({immediate:true});notifyJobWaiters();paintStatus();schedule();return job;
  }
  function schedule() {clearTimeout(timer);if(!readOnly&&visible()&&pending().length)timer=setTimeout(()=>void poll(),pollMs);}
  async function poll() {
    if(readOnly||polling)return;const active=pending()[0];if(!active)return;
    polling=true;const {draft,job}=active,before=JSON.stringify(job);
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
        if(job.kind==='candidate'){if(!draft.candidates.some(item=>item.assetId===row.assetId))draft.candidates.push(row);if(draft.id===collection.activeId)selectedAsset=row.assetId;}
        else if(draft.canonicalId===job.canonicalId)replaceReference(draft,job.role,{...row,sourceAssetId:job.sourceAssetId||job.canonicalId});
        job.assetId=row.assetId;job.status='complete';delete job.error;
      } else job.status='running';
    }catch(error){job.error=error.message;job.status='uncertain';}
    finally{polling=false;if(JSON.stringify(job)!==before)await persist({immediate:true,touchId:draft.id});notifyJobWaiters();if(visible()){if(terminal(job))paint();else paintStatus();}if(pending()[0]?.job.status!=='uncertain')schedule();}
  }
  async function action(name,node) {
    if(name==='face-refresh'){await faceSimilarity.refresh();return;}
    if(name==='face-prepare'){await faceSimilarity.prepare();return;}
    if(name==='stage-details'){stageMore=!stageMore;if(!stageMore&&CHARACTER_STAGE_MORE_WORDS.includes(stageWord))stageWord='';node.setAttribute('aria-pressed',String(stageMore));paintStageWords();return;}
    if(name==='stage-settings'){stageSent=!stageSent;node.setAttribute('aria-pressed',String(stageSent));const block=host.querySelector('[data-cs-sent]');if(block){block.hidden=!stageSent;if(stageSent){hydrateLoras();block.querySelector('textarea')?.focus({preventScroll:true});}}return;}
    if((name==='original-settings'||name==='model-settings')&&host.querySelector('.cs-studio-stage .cs-more')){host.querySelector('.cs-studio-stage .cs-more').open=true;return;}
    if(name==='original-settings'){const sheet=host.querySelector('[data-cs-original-settings]');sheet?.classList.remove('cs-stage-sheet');sheet?.showModal();hydrateLoras();return;}
    if(name==='close-original-settings'){host.querySelector('[data-cs-original-settings]')?.close();return;}
    if(name==='model-settings'){host.querySelector('[data-cs-model-settings]')?.showModal();node.setAttribute('aria-expanded','true');return;}
    if(name==='close-model-settings'){host.querySelector('[data-cs-model-settings]')?.close();return;}
    if(transientCapacityBlocked()&&!['new','activate','library','library-trash','library-works','close-library','close-tab','export','import','delete','restore','purge','confirm-lifecycle','cancel-lifecycle','retry-save','refresh','copy-prompt','close-inspect','close-generation','batch-close','batch-stop'].includes(name))throw new Error(tr('limit'));
    if(name==='export-pack'){
      if(readOnly||busy()||!current())return;
      if(!await persist({immediate:true,touch:false}))throw new Error(storageError||tr('sharedSaveError'));
      const result=await exportCharacterPack({fetcher,id:current().id});
      const blob=new Blob([result.text],{type:result.mime}),url=URL.createObjectURL(blob),link=host.ownerDocument.createElement('a');link.href=url;link.download=result.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);return;
    }
    if(name==='batch-select')return openBatchSelection();
    if(name==='batch-close'){host.querySelector('[data-cs-batch-dialog]')?.close();return;}
    if(name==='batch-start')return startBatch();
    if(name==='batch-stop'){referenceQueue.cancel();paintBatchStatus();return;}
    if(name==='batch-resume')return startBatch({resume:true});
    if(name==='batch-retry')return startBatch({retry:true});
    if(name==='edit-canonical')return editImage();
    if(name==='edit-version'){
      const draft=current();if(!draft?.parentId||!draft.canonicalId)return;
      const request=versionEditRequest(draft);if(!versionEditRoles(draft).includes(request.role))throw new Error(ex('targetChanged'));if(!request.prompt.trim())throw new Error(ex('editRequestEmpty'));
      return editImage(request.role,{editPrompt:request.prompt});
    }
    if(name==='edit-reference')return editImage(node.dataset.role);
    if(name==='library-trash'||name==='library-works'){libraryMode=name==='library-trash'?'trash':'works';paintLibrary();return;}
    if(name==='cancel-lifecycle'){lifecycleRequest=null;host.querySelector('[data-cs-confirm]')?.close();return;}
    if(name==='confirm-lifecycle'){const request=lifecycleRequest;lifecycleRequest=null;host.querySelector('[data-cs-confirm]')?.close();if(request)return lifecycle(request.action,request.id,request.version);return;}
    if(name==='restore'){if(busy())return;return lifecycle('restore',node.dataset.id);}
    if(name==='purge'){if(busy())return;return permanentlyDelete(node.dataset.id);}
    if(name==='save'){if(!current())return;if(!await persist({immediate:true,touch:false,manual:true}))throw new Error(storageError||tr('sharedSaveError'));toast(tr('sharedSaved'));return;}
    if(name==='retry-save'){await sync.retryPreservingLocal();sharedReady=true;storageError='';await refresh();return;}
    if(name==='reset-candidate-prompt'){if(busy()||current().canonicalId)return;current().candidatePrompt='';host.querySelector('[data-cs-candidate-prompt]').value=characterCandidatePrompt(current());void persist();return;}
    if(name==='close-generation'){host.querySelector('[data-cs-generation-dialog]').close();generationRole='';paintResults();return;}
    // On the studio stage nothing opens a window: making goes straight ahead with the words in the dock, and settings are the More lines.
    if(studioStage(current())&&ROOM_ROLES.includes(reviewRole)&&host.querySelector('.cs-studio-stage[data-mode="room"]')){
      if(name==='reference'){const role=node.dataset.role;if(busy()||!referenceIdentityReady()||!CHARACTER_REFERENCE_ROLES.includes(role))return;return submitReference(role);}
      if(name==='reference-settings'){const more=host.querySelector('.cs-studio-stage .cs-more');if(more)more.open=true;host.querySelector('[data-cs-reference-prompt]')?.focus();return;}
    }
    if(name==='reference-settings'||name==='reference')return openReferenceSettings(node.dataset.role);
    if(name==='reference-generate'){const role=node.dataset.role;host.querySelector('[data-cs-generation-dialog]').close();generationRole='';return submitReference(role);}
    if(name==='reset-reference-prompt'){const role=node.dataset.role;if(!CHARACTER_REFERENCE_ROLES.includes(role))return;current().referencePrompts[role]='';host.querySelector('[data-cs-reference-prompt="'+role+'"]').value=characterReferencePrompt(current(),role,{added:referenceDefaults});void persist();if(host.querySelector('.cs-dock-note'))paintResults();return;}
    if(name==='add-lora'){
      const target=node.dataset.target;if(busy()||target!=='candidate'&&!CHARACTER_REFERENCE_ROLES.includes(target)||target==='candidate'&&current().canonicalId)return;
      if(target!=='candidate'&&editCatalog?.editing?.flux3ReferenceEdit?.loraSupport?.available!==true)throw new Error(tr('referenceLoraUnavailable'));
      const draftId=current().id,own=loadEpoch,environmentId=effectiveEnvironment(current());
      loraTarget=target;const choices=api.allLoraChoices?await api.allLoraChoices(environmentId):api.loraChoices?await api.loraChoices(environmentId):catalog?.options?.loras||[];
      if(!visible()||busy()||own!==loadEpoch||current()?.id!==draftId||effectiveEnvironment(current())!==environmentId||target!=='candidate'&&reviewRole!==target&&(!host.querySelector('[data-cs-generation-dialog]')?.open||generationRole!==target))return;
      loraPicker.open({host:host.querySelector('[data-cs-lora-host]'),environmentId,model:loraModel(target),files:Array.isArray(choices)?choices:choices.items||[],focusReturn:()=>host?.querySelector('[data-cs-action="add-lora"][data-target="'+target+'"]')?.focus()});return;
    }
    if(name==='lora-advanced'){const target=node.dataset.target,row=generation(target)?.loras[Number(node.dataset.index)];if(!row||busy()||target==='candidate'&&current().canonicalId||row.strengthModel!==row.strengthClip)return;loraDetails.set(loraKey(row.name),!loraDetails.get(loraKey(row.name)));paintLoras(target);return;}
    if(name==='remove-lora'){const target=node.dataset.target,index=Number(node.dataset.index);if(busy()||target==='candidate'&&current().canonicalId||target!=='candidate'&&!CHARACTER_REFERENCE_ROLES.includes(target))return;generation(target).loras.splice(index,1);void persist();paintLoras(target);return;}
    if(name==='refresh'){if(!readOnly){if(dirty&&!await persist({immediate:true,touch:false}))return;await sync.loadLatest({apply:true});}return refresh();}if(name==='recover')return poll();
    if(name==='preview'){selectedAsset=node.dataset.id;paintResults();return;}
    if(name==='inspect-candidate'){const row=node.dataset.id?currentView().candidates.find(item=>item.assetId===node.dataset.id):selectedRow();if(row)mediaPreview.open({mediaType:'image',mediaUrl:imageUrl(row),title:named(current())+' · '+tr('candidateImage')},{origin:node});return;}
    if(name==='inspect-display'){const draft=currentView(),row=displayRow(draft)||draft.candidates.find(item=>item.assetId===draft.canonicalId);if(row)mediaPreview.open({mediaType:'image',mediaUrl:imageUrl(row),title:named(current())},{origin:node});return;}
    if(name==='step'){const index=Number(node.dataset.index);if(Number.isInteger(index)){viewStep=index;paint();}return;}
    if(name==='look-try'){const role=node.dataset.role;if(!CHARACTER_REFERENCE_ROLES.includes(role))return;looking={role,assetId:node.dataset.id||''};paintResults();return;}
    // Another try becomes the view in use, approved in the same step: what was in use goes back to its history.
    if(name==='use-try'){
      const role=node.dataset.role,assetId=node.dataset.id;if(!CHARACTER_REFERENCE_ROLES.includes(role)||readOnly)return;
      const draft=current(),history=draft.referenceHistory[role]||[],existing=draft.references[role];
      if(existing?.assetId===assetId){existing.approved=true;}
      else{const previous=history.find(row=>row.assetId===assetId);if(!previous)return;assertReferenceRoom(draft,role);
        const retained=[...history];if(existing&&!retained.some(row=>row.assetId===existing.assetId))retained.push({...existing});
        draft.referenceHistory[role]=retained;draft.references[role]={...previous,canonicalId:draft.canonicalId,approved:true};}
      looking={role:'',assetId:''};persist();paintResults();return;
    }
    if(name==='inspect-reference-image'){const role=node.dataset.role,row=CHARACTER_REFERENCE_ROLES.includes(role)&&(triesFor(role).find(item=>item.row.assetId===node.dataset.id)?.row||currentView().references[role]);if(row)mediaPreview.open({mediaType:'image',mediaUrl:imageUrl(row),title:named(current())+' · '+tr('role_'+role)},{origin:node});return;}
    if(name==='inspect-reference'){
      const role=node.dataset.role;if(!referenceIdentityReady()||!CHARACTER_REFERENCE_ROLES.includes(role))return;
      noteStudioFlight(node);reviewRole=role;looking={role:'',assetId:''};paintResults();return;
    }
    if(name==='close-inspect'){host.querySelector('[data-cs-inspect]').close();return;}
    if(name==='reference-history'){
      const role=node.dataset.role;if(!CHARACTER_REFERENCE_ROLES.includes(role))return;
      const history=currentView().referenceHistory[role]||[],dialog=host.querySelector('[data-cs-inspect]');
      dialog.innerHTML='<header><h2>'+esc(tr('referenceHistoryTitle',{view:tr('role_'+role)}))+'</h2>'+button('close-inspect',tr('close'),{iconName:'x'})+'</header><p class="cs-muted">'+esc(tr('referenceHistoryHelp'))+'</p><div class="cs-history-grid">'+history.map((row,index)=>'<article><img src="'+esc(imageUrl(row))+'" alt="'+esc(tr('previousImage',{number:index+1}))+'"><p>'+esc(row.name||row.recipeName||tr('previousImage',{number:index+1}))+'</p>'+button('restore-reference',tr('restoreReference'),{attributes:'data-role="'+role+'" data-index="'+current().referenceHistory[role].indexOf(row)+'"',disabled:busy(),iconName:'copy'})+'</article>').join('')+'</div>';
      dialog.showModal();return;
    }
    if(name==='library'){
      if(busy())return;const epoch=loadEpoch;
      if(dirty){clearTimeout(saveTimer);if(readOnly){if(!await persist({immediate:true,touch:false}))throw new Error(storageError||tr('sharedSaveError'));}else await sync.flush();}
      if(!readOnly)await sync.loadLatest({apply:true});if(!visible()||epoch!==loadEpoch)return;
      await refresh();if(visible()){paintLibrary({force:true});host.querySelector('[data-work-picker]').showModal();}return;
    }
    if(name==='close-library'){host.querySelector('[data-work-picker]')?.close();return;}
    if(name==='copy-prompt'){await host.ownerDocument.defaultView.navigator.clipboard.writeText(characterCandidatePrompt(current()));toast(tr('copied'));return;}
    if(name==='export'){
      if(!current())return;const text=store.exportJSON({items:[current()],openIds:[current().id],activeId:current().id}),blob=new Blob([text],{type:'application/json'}),url=URL.createObjectURL(blob),link=host.ownerDocument.createElement('a');link.href=url;link.download='awiw-character-'+current().id+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);return;
    }
    if(busy())return;
    if(name==='new'||name==='variant')return addDraft(name==='variant');
    if(name==='activate'){if(!showCharacter(node.dataset.id))return;host.querySelector('[data-work-picker]')?.close();persist({touch:false});return refresh();}
    if(name==='delete'){return confirmLifecycle('trash',node.dataset.id);}
    if(name==='close-tab'){
      const target=liveItems().find(item=>item.id===node.dataset.id);if(!target)return;
      if(target.jobs.some(job=>!terminal(job)))throw new Error(workText('busy'));
      const index=collection.openIds.indexOf(target.id),active=collection.activeId===target.id,transient=transientIds.has(target.id);
      const win=host.ownerDocument.defaultView,hash=win.location.hash,query=new URLSearchParams(hash.split('?')[1]||'');let clearedRoute=false;
      for(const key of ['characterId','work'])if(query.get(key)===target.id){query.delete(key);clearedRoute=true;}
      if(clearedRoute)win.history.replaceState(win.history.state,'',hash.split('?')[0]+(query.size?'?'+query:''));
      if(name==='delete'){target.deletedAt=new Date().toISOString();target.updatedAt=target.deletedAt;}
      collection.openIds=collection.openIds.filter(id=>id!==target.id);
      if(active)collection.activeId=collection.openIds[Math.min(Math.max(0,index),collection.openIds.length-1)]||'';
      if(transient){collection.items=collection.items.filter(item=>item.id!==target.id);transientIds.delete(target.id);}
      selectedAsset=current()?.canonicalId||'';sourceSelection++;sourceTarget='';
      const openedDefault=active&&!current()?addDraft(false,{entry:true}):null;
      const saved=transient||await persist({immediate:true,touch:false,touchId:target.id});if(!openedDefault){if(active)await refresh();else paint();}
      if(!saved)throw new Error(storageError||tr('sharedSaveError'));if(name==='delete')toast(workText('deleted'));return;
    }
    if(name==='generate'){viewStep=1;return runCandidates();}
    if(name==='auto-references')return autoReferences(node.dataset.value==='room'?ROOM_NEEDED:AUTO_ROLES);
    if(name==='cover-theme'){coverState.theme=node.dataset.value;paintResults();return;}
    if(name==='cover-make'){coverState.error='';try{await coverCall({theme:coverState.theme,environmentId:effectiveEnvironment(current())});coverState.running=true;coverState.made=0;paintResults();void watchCovers(current().id);}catch(error){coverState.error=error.message;paintResults();}return;}
    if(name==='angles-make'){void makeAngles(current(),['left','right']);return;}
    if(name==='angles-side'){void makeAngles(current(),[node.dataset.value]);return;}
    if(name==='voice-remove'){if(!window.confirm(tr('voiceRemoveAsk')))return;try{clearTimeout(saveTimer);await sync.flush();const response=await fetcher('/api/voice-character/characters/'+encodeURIComponent(current().id)+'/voice',{method:'DELETE',headers:{'X-AWIW-Request':'1'}});if(!response.ok)throw new Error(tr('generationFailed'));await sync.loadLatest({apply:true});}catch(error){toast(error.message,{kind:'error'});}if(visible())paintResults();return;}
    // Scene outfits go through the server (the same route Canvas AI and MCP use): the shared collection is saved first and read
    // back after, so this window and the server never hold two versions of the character.
    if(['outfit-make','outfit-again','outfit-keep','outfit-unkeep','outfit-use','outfit-remove'].includes(name)){
      const draft=current();if(!draft||readOnly)return;
      const outfitId=node.dataset.id||'',base='/api/mcp-characters/characters/'+encodeURIComponent(draft.id)+'/outfits';
      if(name==='outfit-remove'&&!window.confirm(tr('outfitRemoveAsk')))return;
      let url=base+(outfitId?'/'+encodeURIComponent(outfitId):''),body={};
      if(name==='outfit-make'){const wanted={name:outfitDraft.name.trim(),wear:outfitDraft.wear.trim()};if(!wanted.name||!wanted.wear){outfitError=tr('outfitsEmpty');paintResults();return;}url=base;body={...wanted,requestId:crypto.randomUUID(),environmentId:effectiveEnvironment(draft)};}
      else if(name==='outfit-again'){const row=(draft.outfits||[]).find(item=>item.id===outfitId);if(!row)return;url=base;body={outfitId,name:row.name,wear:row.wear,requestId:crypto.randomUUID(),environmentId:effectiveEnvironment(draft)};}
      else body=name==='outfit-keep'?{approved:true}:name==='outfit-unkeep'?{approved:false}:name==='outfit-use'?{use:node.dataset.asset}:{remove:true};
      const key=draft.id+'|'+(outfitId||'new');outfitWork[key]=true;outfitError='';paintResults();
      try{
        clearTimeout(saveTimer);await sync.flush();
        const response=await fetcher(url,{method:'POST',headers:{'X-AWIW-Request':'1','Content-Type':'application/json'},body:JSON.stringify(body)}),data=await response.json().catch(()=>null);
        if(!response.ok)throw new Error(data?.error?.message||tr('generationFailed'));
        if(name==='outfit-make')outfitDraft={name:'',wear:''};
        const made=(data?.data||data)?.outfit;await sync.loadLatest({apply:true});
        // A drawing outfit is read back until it has its picture (about 15 seconds).
        if(made&&['outfit-make','outfit-again'].includes(name))void followOutfit(draft.id,made.id);
      }catch(error){outfitError=error.message;}
      finally{delete outfitWork[key];paintResults();}
      return;
    }
    if(name==='cover-use'){try{applyCovers(await coverCall({use:node.dataset.id||''}));await sync.loadLatest?.().catch(()=>{});}catch(error){toast(error.message,{kind:'error'});}if(visible())paintResults();return;}
    // Two views laid over each other (a slider fades between them): does the body line up.
    if(name==='review-overlay'||name==='review-overlay-pick'){
      const draft=currentView(),roles=[...CHARACTER_BASE_REFERENCE_ROLES,...CHARACTER_BODY_REFERENCE_ROLES].filter(role=>draft.references[role]),dialog=host.querySelector('[data-cs-inspect]');if(roles.length<2)return;
      const pick=(key,fallback)=>{const value=dialog.querySelector('[data-cs-overlay="'+key+'"]')?.value;return roles.includes(value)?value:fallback;};
      const one=name==='review-overlay'?(roles.includes('front')?'front':roles[0]):pick('a',roles[0]),two=name==='review-overlay'?(roles.includes('back')?'back':roles[1]):pick('b',roles[1]);
      const select=(key,value)=>'<select data-cs-overlay="'+key+'">'+roles.map(role=>'<option value="'+role+'"'+(role===value?' selected':'')+'>'+esc(tr('role_'+role))+'</option>').join('')+'</select>';
      dialog.innerHTML='<header><h2>'+esc(tr('reviewOverlay'))+'</h2>'+button('close-inspect',tr('close'),{iconName:'x'})+'</header><div class="cs-overlay-controls">'+select('a',one)+'<input type="range" min="0" max="1" step="0.01" value="0.5" data-cs-overlay-mix aria-label="'+esc(tr('reviewOverlayMix'))+'">'+select('b',two)+'</div><div class="cs-overlay-stage"><img src="'+esc(imageUrl(draft.references[one]))+'" alt=""><img data-cs-overlay-top src="'+esc(imageUrl(draft.references[two]))+'" alt="" style="opacity:.5"></div>';
      if(!dialog.open)dialog.showModal();return;
    }
    // The whole set as one picture, side by side, saved to the computer.
    if(name==='review-sheet'){
      const draft=currentView(),rows=[...CHARACTER_BASE_REFERENCE_ROLES,...(reviewWithBody?CHARACTER_BODY_REFERENCE_ROLES:[])].map(role=>draft.references[role]).filter(Boolean);if(!rows.length)return;
      const images=await Promise.all(rows.map(row=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src=imageUrl(row);})));
      const height=900,widths=images.map(image=>Math.round(image.naturalWidth*height/image.naturalHeight)),sheet=host.ownerDocument.createElement('canvas');sheet.width=widths.reduce((a,b)=>a+b,0);sheet.height=height;
      const context=sheet.getContext('2d');let x=0;images.forEach((image,index)=>{context.drawImage(image,x,0,widths[index],height);x+=widths[index];});
      const link=host.ownerDocument.createElement('a');link.download=(named(current())||'character')+'-references.png';link.href=sheet.toDataURL('image/png');link.click();return;
    }
    if(name==='review-body'){reviewWithBody=node.dataset.value==='1';paintResults();return;}
    if(name==='review-open'){const role=node.dataset.role;if(!CHARACTER_REFERENCE_ROLES.includes(role))return;noteStudioFlight(node);viewStep=2;reviewRole=role;looking={role:'',assetId:''};paintResults();return;}
    if(name.startsWith('room-voice-')){if(name==='room-voice-open')reviewRole='portrait';return roomVoice.action(name,node,roomVoiceContext());}
    if(name==='auto-stop'){if(autoRun)autoRun.stopped=true;paint();return;}
    if(name==='candidates-stop'){if(candidateRun)candidateRun.stopped=true;paint();return;}
    if(name==='face-way'){faceWay.spread=node.dataset.value==='many';paint();return;}
    if(name==='face-model'){const id=node.dataset.value,next=faceWay.models.includes(id)?faceWay.models.filter(row=>row!==id):[...faceWay.models,id];if(next.length){faceWay.models=next;paint();}return;}
    if(name==='stage-compare'){openStudioCompare(node.dataset.id);return;}
    if(name==='stage-look-close'){candidateLook='';paint();return;}
    if(name==='candidate-look'){candidateLook=node.dataset.id||'';if(freshFace(current())){paint();return;}return openCandidateLook();}
    if(name==='candidate-look-move'){const rows=currentView().candidates.filter(row=>!row.versionSource),at=rows.findIndex(row=>row.assetId===candidateLook);if(at<0)return;candidateLook=rows[(at+Number(node.dataset.value)+rows.length)%rows.length].assetId;if(freshFace(current())){paint();return;}return openCandidateLook();}
    if(name==='assets'){sourceTarget='';sourceSelection++;return sourcePicker.openAssets();}
    if(name==='choose-baseline'){if(!current()?.parentId||readOnly)return;sourceTarget='baseline';sourceSelection++;return sourcePicker.openAssets();}
    if(name==='use-baseline')return promoteBaseline(node.dataset.id);
    if(name==='reference-assets'){
      if(!referenceIdentityReady()||!CHARACTER_REFERENCE_ROLES.includes(node.dataset.role))return;
      sourceTarget=node.dataset.role;sourceSelection++;return sourcePicker.openAssets();
    }
    if(name==='restore-reference'){
      const role=node.dataset.role,index=Number(node.dataset.index);if(!CHARACTER_REFERENCE_ROLES.includes(role)||!Number.isSafeInteger(index))return;
      const draft=current(),history=draft.referenceHistory[role]||[],previous=history[index];if(!previous)return;
      const retained=[...history],existing=draft.references[role];assertReferenceRoom(draft,role);
      if(existing&&!retained.some(row=>row.assetId===existing.assetId))retained.push({...existing});
      draft.referenceHistory[role]=retained;draft.references[role]={...previous,canonicalId:draft.canonicalId,approved:false};
      persist();host.querySelector('[data-cs-inspect]').close();paintResults();return;
    }
    if(name==='confirm'){
      if(host.querySelector('[data-cs-inspect]')?.open)host.querySelector('[data-cs-inspect]').close();
      if(current().canonicalId)return;const row=node.dataset.id?current().candidates.find(item=>item.assetId===node.dataset.id):selectedRow();if(!row)return;
      selectedAsset=row.assetId;if(row.appearance)current().appearance={...row.appearance};current().canonicalId=row.assetId;current().references.front={...row,approved:true};viewStep=2;persist();paint();return;
    }
    if(name==='approve'||name==='unapprove'){const row=currentView().references[node.dataset.role];if(row&&CHARACTER_REFERENCE_ROLES.includes(node.dataset.role)){current().references[node.dataset.role].approved=name==='approve';persist();paintResults();}return;}
    if(name==='video'){const row=canonical();if(!readOnly&&!await persist({immediate:true,touch:false}))throw new Error(tr('sharedSaveError'));if(row&&openInfluencer)openInfluencer({characterId:current().id});else if(row&&!readOnly&&openVideo)openVideo({assetId:row.assetId,environmentId:row.environmentId||effectiveEnvironment(current()),name:named(current())});return;}
    if(name==='import'){host.querySelector('[data-cs-import]').click();return;}

  }
  async function importFile(file) {
    if(!file||busy())return;
    if(file.name?.toLowerCase().endsWith('.awiw-character-pack')){
      if(readOnly)throw new Error(ex('editUnavailable'));
      const pack=await readCharacterPack(file);clearTimeout(saveTimer);await sync.flush();const saved=await importCharacterPack({fetcher,pack});await sync.loadLatest({apply:true});
      const imported=liveItems().find(row=>row.id===saved.characterId);if(!imported)throw new Error(tr('sharedSaveError'));
      showCharacter(imported.id);void persist({touch:false});await refresh();toast(ex('packImportComplete'));return;
    }
    if(file.size>4*1024*1024)throw new Error(tr('importTooLarge'));
    const incoming=store.importJSON(await file.text()),working=structuredClone(collection),rows=[];
    for(const item of incoming.items){const existing=working.items.find(row=>row.id===item.id);if(characterIsDeleted(existing))continue;if(characterIsDeleted(item)){if(!existing)rows.push(item);continue;}if(existing){rows.push(createCharacterVariant(item,{name:(named(item)+' · '+tr('imported')).slice(0,160)}));}else rows.push(item);}
    if(working.items.filter(row=>!characterIsDeleted(row)).length+rows.filter(row=>!characterIsDeleted(row)).length>64)throw new Error(tr('limit'));
    working.items.push(...rows);working.openIds=working.openIds.filter(id=>working.items.some(row=>row.id===id&&!characterIsDeleted(row)));
    const added=rows.filter(row=>!characterIsDeleted(row));working.openIds.push(...added.map(row=>row.id));if(added.length)working.activeId=added[0].id;if(!working.openIds.includes(working.activeId))working.activeId=working.openIds[0]||'';
    collection=store.importJSON(store.exportJSON(working));
    if(added.length)showCharacter(added[0].id);selectedAsset=current()?.canonicalId||'';persist({touch:false});await refresh();
  }
  function mount(target,{characterId='',restoreCurrent=false}={}) {
    const previousHome=home,restoreEntry=restoreCurrent&&entryInitialized;unmount();host=target;events=new AbortController();const signal=events.signal;
    const query=new URLSearchParams((host.ownerDocument.defaultView.location.hash||'').split('?')[1]||''),queryId=query.get('characterId')||query.get('work')||'',entryId=characterId||pendingOpenId||queryId,entryIntent=presentationEpoch;pendingOpenId='';home=entryId?true:restoreEntry?previousHome:true;paint();
    bindComposerRecentImages(host,{signal});
    profilePanel.mount(host,{signal});
    generationPanel.mount(host,{signal});
    const deferredRepaint=()=>{clearTimeout(syncPaintTimer);syncPaintTimer=setTimeout(flushDeferredPaint,0);};
    const releasePointer=()=>{pointerActive=false;deferredRepaint();};
    const ownerDocument=host.ownerDocument;
    ownerDocument.addEventListener('pointerdown',event=>{if(host?.contains(event.target)||host?.contains(ownerDocument.activeElement))pointerActive=true;},{signal,capture:true});
    ownerDocument.addEventListener('pointerup',releasePointer,{signal,capture:true});
    ownerDocument.addEventListener('pointercancel',releasePointer,{signal,capture:true});
    ownerDocument.defaultView.addEventListener('blur',releasePointer,{signal});
    host.addEventListener('focusout',deferredRepaint,{signal});
    host.addEventListener('close',deferredRepaint,{signal,capture:true});
    host.addEventListener('error',event=>{if(event.target.matches?.('[data-cs-character-image]'))event.target.hidden=true;else if(event.target.matches?.('.cs-lora-thumb>img'))event.target.parentElement.innerHTML=icon('image');},{signal,capture:true});
    // (Where the next upright part would be cut follows the pointer.)
    host.addEventListener('click',event=>{
      const workAction=event.target.closest('[data-work-action]');if(workAction?.dataset.workAction==='dismiss'){for(const dialog of host.querySelectorAll('.composer-work-dialog[open]'))dialog.close();return;}
      const field=event.target.closest('[data-cs-field]'),group=event.target.closest('[data-cs-group]'),control=event.target.closest('[data-cs-action]');
      if(field&&!field.disabled&&!busy()&&!transientCapacityBlocked()&&!current().canonicalId){current().appearance[field.dataset.csField]=field.dataset.value;persist();paintEditableControls();return;}
      const word=event.target.closest('[data-cs-word]');if(word&&!word.disabled){stageWord=stageWord===word.dataset.csWord?'':word.dataset.csWord;paintStageWords();return;}
      if(group){activeGroup=group.dataset.csGroup;const form=host.querySelector('.cs-form-scroll');if(form)form.scrollTop=0;paint();return;}
      lastClickX=event.clientX;
      if(control&&!control.disabled)void action(control.dataset.csAction,control).catch(error=>toast(error.message,{kind:'error'}));
    },{signal});
    host.addEventListener('input',event=>{
      if(event.target.matches('[data-cs-overlay-mix]')){const top=host.querySelector('[data-cs-overlay-top]');if(top)top.style.opacity=event.target.value;return;}
      if(transientCapacityBlocked()&&event.target.closest('.cs-workspace'))return;
      if(event.target.matches('[data-work-query]')){workQuery=event.target.value;paintLibrary();return;}
      if(event.target.matches('[data-cs-zoom]')){const scale=Math.max(1,Math.min(3,Number(event.target.value)||1)),figure=event.target.closest('figure'),frame=figure.querySelector('.cs-compare-frame');figure.style.setProperty('--cs-compare-zoom',String(scale));figure.querySelector('output').textContent=Math.round(scale*100)+'%';frame.scrollLeft=(frame.scrollWidth-frame.clientWidth)/2;return;}
      if(event.target.matches('[data-cs-name]')&&!busy()){current().name=event.target.value;persist();}
      if(event.target.matches('[data-cs-version-prompt]')&&!busy()&&current()?.parentId){current().versionEdit={...versionEditRequest(current()),prompt:event.target.value};void persist();paintVersionControls();}
      if(event.target.matches('[data-cs-reference-default]')){const role=event.target.dataset.csReferenceDefault;if(CHARACTER_REFERENCE_ROLES.includes(role)){const text=event.target.value.replace(/[\r\n]+/g,' ').slice(0,2000);if(text.trim())referenceDefaults={...referenceDefaults,[role]:text};else{const {[role]:_gone,...rest}=referenceDefaults;referenceDefaults=rest;}saveReferenceDefaults();}}
      if(event.target.matches('[data-cs-reference-prompt]')&&!busy()){const role=event.target.dataset.csReferencePrompt;if(CHARACTER_REFERENCE_ROLES.includes(role)){current().referencePrompts[role]=event.target.value;void persist();}}
      if(event.target.matches('[data-cs-candidate-prompt]')&&!busy()&&!current().canonicalId){current().candidatePrompt=event.target.value;void persist();}
      if(event.target.matches('[data-cs-size],[data-cs-lora-weight]')&&!busy()){
        const node=event.target,target=node.dataset.target;
        if(target!=='candidate'&&!CHARACTER_REFERENCE_ROLES.includes(target)||target==='candidate'&&current().canonicalId||!node.value.trim())return;
        const settings=generation(target),next={...settings,loras:settings.loras.map(row=>({...row}))};
        if(node.matches('[data-cs-size]'))next[node.dataset.csSize]=Number(node.value);
        else{const index=Number(node.dataset.index);if(!next.loras[index]||!['both','strengthModel','strengthClip'].includes(node.dataset.csLoraWeight))return;for(const key of node.dataset.csLoraWeight==='both'?['strengthModel','strengthClip']:[node.dataset.csLoraWeight])next.loras[index][key]=Number(node.value);}
        try{Object.assign(settings,normalizeCharacterGeneration(next));void persist();}catch{/* Keep an incomplete numeric edit until change validation. */}
      }
    },{signal});
    host.addEventListener('keydown',event=>{const tab=event.target.closest('.composer-work-tab-button');if(!tab)return;const tabs=[...host.querySelectorAll('.composer-work-tab-button')],index=tabs.indexOf(tab),next=event.key==='ArrowRight'?tabs[(index+1)%tabs.length]:event.key==='ArrowLeft'?tabs[(index-1+tabs.length)%tabs.length]:event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):null;if(next){event.preventDefault();next.focus();next.click();}},{signal});
    host.addEventListener('change',event=>{
      const node=event.target;
      if(transientCapacityBlocked()&&node.closest('.cs-workspace'))return;
      if(node.matches('[data-cs-import]')){const file=node.files?.[0];node.value='';void importFile(file).catch(error=>toast(error.message,{kind:'error'}));return;}
      if(busy())return;
      if(node.matches('[data-cs-version-role]')&&current()?.parentId){if(versionEditRoles(current()).includes(node.value)){current().versionEdit={...versionEditRequest(current()),role:node.value};void persist();paintVersionControls();}return;}
      if(node.matches('[data-cs-size],[data-cs-size-preset],[data-cs-lora-weight]')){
        const target=node.dataset.target;if(target!=='candidate'&&!CHARACTER_REFERENCE_ROLES.includes(target)||target==='candidate'&&current().canonicalId)return;
        const settings=generation(target);
        try{
          let next={...settings,loras:settings.loras.map(row=>({...row}))};
          if(node.matches('[data-cs-size-preset]')){if(node.value==='custom')return;const [width,height]=node.value.split('x').map(Number);next={...next,width,height};}
          else if(node.matches('[data-cs-size]'))next[node.dataset.csSize]=Number(node.value);
          else{const index=Number(node.dataset.index);if(!next.loras[index]||!['both','strengthModel','strengthClip'].includes(node.dataset.csLoraWeight))return;for(const key of node.dataset.csLoraWeight==='both'?['strengthModel','strengthClip']:[node.dataset.csLoraWeight])next.loras[index][key]=Number(node.value);}
          Object.assign(settings,normalizeCharacterGeneration(next));void persist();
        }catch(error){toast(error.message,{kind:'error'});}
        for(const key of ['width','height']){const input=host.querySelector('[data-cs-size="'+key+'"][data-target="'+target+'"]');if(input)input.value=String(settings[key]);}
        const preset=host.querySelector('[data-cs-size-preset][data-target="'+target+'"]');if(preset){const value=settings.width+'x'+settings.height;preset.value=[...preset.options].some(row=>row.value===value)?value:'custom';}
        if(node.matches('[data-cs-lora-weight]'))paintLoras(target);
        return;
      }
      if(node.matches('[data-cs-overlay]')){void action('review-overlay-pick',node);return;}
      if(node.matches('[data-cs-outfit-name]')){outfitDraft.name=node.value;return;}
      if(node.matches('[data-cs-outfit-wear]')){outfitDraft.wear=node.value;return;}
      if(node.matches('[data-cs-wear]')&&!readOnly){const wear=node.value.replace(/[\r\n]+/g,' ').trim().slice(0,300);if(wear)current().wear=wear;else delete current().wear;persist();return;}
      if(node.matches('[data-cs-input]')&&!current().canonicalId){let chosen=node.value;const range=NUMBER_FIELDS[node.dataset.csInput];if(range){const number=Math.round(Number(chosen));chosen=String(chosen.trim()&&Number.isFinite(number)?Math.min(range[1],Math.max(range[0],number)):current().appearance[node.dataset.csInput]);node.value=chosen;}current().appearance[node.dataset.csInput]=chosen;persist();paintEditableControls();}
      if(node.matches('[data-cs-recipe]')&&!current().canonicalId){current().candidateRecipeId=node.value;persist();paintEditableControls();}
      if(node.matches('[data-cs-environment]')){current().environmentId=node.value;persist();void refresh();}
      if(node.matches('[data-cs-name]'))paintStatus();
    },{signal});
    void (async()=>{const own=loadEpoch;try{
      if(!readOnly){await sync.initialize();if(own!==loadEpoch||!visible())return;sharedReady=true;}
      else if(!initialLoadFailed&&!collection.items.length){
        const saved=await sync.loadLatest({apply:false});
        if(own!==loadEpoch||!visible())return;
        // Preview reads shared characters without initializing migrations or
        // replacing a local draft created while the read was in flight.
        if(!initialLoadFailed&&!collection.items.length){collection=saved.state;selectedAsset=current()?.canonicalId||'';}
      }
      if(entryIntent!==presentationEpoch)return;
      entryInitialized=true;
      if(entryId)showCharacter(entryId);
      else if(!restoreEntry||!current()){addDraft(false,{entry:true});return;}
      await refresh();
    }catch(error){if(readOnly&&(own!==loadEpoch||!visible()))return;storageError=error.message;paint();}})();
  }
  function unmount() {stageScene?.stop();stageScene=null;studioStop();studioStop=()=>{};faceSimilarity.stop();mediaPreview.close();permanentDeletion.unmount();presentationEpoch++;if(referenceQueue?.isRunning())referenceQueue.cancel();profilePanel.dispose();generationPanel.dispose();pointerActive=false;deferredFullPaint=false;deferredResultPaint=false;clearTimeout(saveTimer);clearTimeout(syncPaintTimer);if(dirty&&sharedReady)void(readOnly?persist({immediate:true,touch:false}):sync.flush()).catch(()=>{});loadEpoch++;sourceSelection++;sourceTarget='';clearTimeout(timer);events?.abort();for(const key of loraLoads.keys())loraAttempted.delete(key);loraLoads.clear();sourcePicker.unmount();loraPicker.unmount();host=null;}
  return {mount,unmount,openWork,receiveEditedAsset};
}
