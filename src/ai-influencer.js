import { t } from './i18n.js';
import './locales/ai-influencer.js';
import { createCharacterStudioStore, characterIsDeleted, characterVersionView } from './character-studio-state.js';
import { newComposerEnvironment } from './composer-execution-environment.js';
import { createCharacterStudioApi } from './character-studio-api.js';
import { createCharacterStudioSync } from './character-studio-sync.js';
import { renderComposerIconButton } from './composer-controls.js';
import { createComposerWorkSession } from './composer-work-session.js';
import { createWorkspaceLoading } from './workspace-loading.js';
import { createProductionMediaPreview, productionPreviewMediaUrl } from './production-media-preview.js';
import { createFolderPicker } from './folder-picker.js';
import { createImageEditSourcePicker } from './image-edit-source-picker.js';
import { getInfluencerCutPlan, cutDraft, updateInfluencerCut, influencerGenerationDraft } from './ai-influencer-cuts.js';
import { relativeOutputFolder } from './composer-prompt-tools.js';
import {createInfluencerAssistant} from './ai-influencer-assistant.js';
import {renderInfluencerAiWorkspace,renderInfluencerJoinedShort} from './ai-influencer-ai-view.js';
import './locales/ai-influencer-create.js';
import { INFLUENCER_PRESETS, INFLUENCER_RECIPE_ID, selectInfluencerReferences, buildInfluencerPrompt, buildInfluencerSettings,
  createInfluencerDraft, normalizeInfluencerDraft, influencerDurationOptions, influencerAudioMode, applyInfluencerAudioMode, INFLUENCER_ACTION_EXAMPLES } from './ai-influencer-settings.js';
import { renderInfluencerWorkspace, renderInfluencerProduction,renderInfluencerCast,renderInfluencerManualDirection,renderInfluencerManualSettings,renderInfluencerManualComposition,renderInfluencerManualSummary,renderInfluencerSceneList,renderInfluencerExecution,renderInfluencerManualFooter,renderInfluencerManualOutputSettings,bindInfluencerTimelineEditing } from './ai-influencer-view.js';

export { normalizeInfluencerDraft } from './ai-influencer-settings.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const legacyKey='awiw.ai-influencer.v1';
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const assetUrl=id=>identifier(id)?'/api/gallery/images/'+encodeURIComponent(id)+'/file':'';
const running=value=>['accepted','preparing','prepared','submitting','queued','running','generating','stopping'].includes(value);
const copy=value=>JSON.parse(JSON.stringify(value));

export function influencerRecentWork(item){
  const assetId=item?.snapshot?.resultAssetId;
  return {...item,name:item?.snapshot?.draft?.name||item?.title,
    ...(identifier(assetId)?{preview:{type:'video',src:assetUrl(assetId),assetId},previewStatus:undefined}
      :{preview:undefined,thumbnailAssetId:undefined,thumbnailUrl:undefined,previewStatus:'no-result'})};
}

/** One saved short-video work owns authoring, native production and its result. */
export function createAiInfluencer({icon=()=>'',toast=()=>{},navigate=()=>{},storage,workStore,fetcher=(...args)=>fetch(...args),aiMode=false,chatOptions={},pollMs=3000,idleRefreshMs=15000,readOnly=globalThis.document?.querySelector('meta[name="awiw-character-preview"]')?.content==='read-only'}={}){
  const tr=(name,values)=>t('aiInfluencer.'+name,values);
  const aiTr=(name,values)=>t('aiInfluencerCreate.'+name,values);
  if(storage===undefined)try{storage=globalThis.localStorage;}catch{storage=null;}
  let draft=createInfluencerDraft(),originalDraft=copy(draft),appliedDraft=JSON.stringify(draft),expectedRaw=null,initialError='',storageError='';
  let host,page,workbar,events,works,characterSync,epoch=0,setupRead=0,mountReady=false;
  let loading=false,submitting=false,acknowledgingProduction=false,characters=[],environments=[],catalog=null,error='',snapshotExtras={},setupWorkId='',castPickerOpen=false,selectedExampleId='';
  let production=null,productionKey='',selectedAssetId='',pollTimer=null,pollPromise=null,pollFailures=0;
  let projection=null,assistantAttached=false,centerView='scene',changedTimer,recovering,requestedMaterial='';
  let assembly=null,assemblyTimer,assemblyDirty=true,assemblyVersion=0,assemblyRead=0,pendingAssemblyPlay='',selectedSegmentId='',outputDialogOpen=false,disposeTimeline;
  const detailStates=new Map();
  const assistant=createInfluencerAssistant({fetcher,aiMode,chatOptions,readOnly,pollMs,idleRefreshMs,
    ensureWork:async({workId})=>{
      if(readOnly||!host||works?.getActiveId()!==workId)throw new Error(tr('conflict'));
      if(works.isTransient())await works.save();await flushCurrent(workId);
      if(!works.isAcknowledged(workId))throw new Error(tr('conflict'));
      return {id:workId,revision:works.getRevision(),name:works.getState().items.find(item=>item.id===workId)?.title};
    },
    beforeWrite:async({workId})=>flushCurrent(workId),
    onChanged:workId=>{
      if(!host||workId!==works?.getActiveId())return;
      clearTimeout(changedTimer);changedTimer=setTimeout(()=>void synchronize().catch(cause=>{error=cause.message;paintStatus();}),150);
    },
    onProjection:value=>{projection=value;if(host&&mountReady){if(!aiMode){rememberDetails();paintCast();restoreDetails();paintSceneList();}paintRecovery();paintStatus();if(aiMode&&requestedMaterial&&value?.graph?.nodes.some(node=>node.id===requestedMaterial)){const id=requestedMaterial;requestedMaterial='';assistant.selectNode(id);}}},
    onStatus:message=>{error=message;paintStatus();},
    onSelect:selection=>{if(selection?.openChat){if(aiMode)host?.querySelector('.fc-editor textarea')?.focus();else void openAiMaterial(selection).catch(cause=>{error=cause.message;paintStatus();});}},
    getResultActions:node=>{
      const view=productionView(node.provenance?.cutId||activeCutId()),chosen=view.production.selectedAssetId||(!draft.cutPlan?snapshotExtras.resultAssetId:'');
      return node.kind==='result'&&node.mediaType==='video'&&view.takes.some(take=>take.assetId===node.assetId)?[{id:'adopt',label:node.assetId===chosen?aiTr('adopted'):aiTr('adoptTake'),primary:false,disabled:readOnly||busy()||running(view.production.status)||node.assetId===chosen}]:[];
    },
    onResultSelected:node=>selectResult(node.assetId,node.provenance?.cutId),
    onStop:requestId=>{if(requestId===(production?.production?.requestId||production?.requestId))void stop();},
  });
  const preview=createProductionMediaPreview({getRoot:()=>host,labels:name=>tr(name==='preview'?'viewLarger':name==='close'?'closePreview':'previewError')});
  const folderPicker=createFolderPicker({icon});
  const locationPicker=createImageEditSourcePicker({icon,fetcher,assetsOnly:true,onChoose:async value=>{
    if(readOnly||busy()||!value?.assetId)return;draft.locationAssetId=value.assetId;persist();render();
  }});
  try{
    if(!storage?.getItem||!storage?.setItem)throw new Error(tr('storageError'));
    expectedRaw=storage.getItem(legacyKey);
    if(expectedRaw!==null){const saved=JSON.parse(expectedRaw);draft=normalizeInfluencerDraft(saved);originalDraft=copy(saved);appliedDraft=JSON.stringify(draft);}
  }catch(cause){initialError=cause.message;storageError=initialError;}
  const busy=()=>loading||submitting||assistant.isBusy();
  const current=()=>characters.find(item=>item.id===draft.characterId);
  const executionEnvironment=()=>newComposerEnvironment(environments,draft.environmentId).environmentId||'';
  const references=()=>selectInfluencerReferences(current(),draft);
  const generationReferences=(scene=draft)=>[...selectInfluencerReferences(characters.find(row=>row.id===scene.characterId),scene),...(identifier(scene.locationAssetId)?[{role:'location',assetId:scene.locationAssetId,approved:false}]:[])];
  const recipe=(scene=draft)=>catalog?.recipes?.find(item=>item.id===scene.recipeId&&item.id===INFLUENCER_RECIPE_ID);
  const effectiveDraft=()=>applyInfluencerAudioMode(draft,influencerAudioMode(draft));
  const prompt=()=>{try{return buildInfluencerPrompt(effectiveDraft(),generationReferences());}catch{return draft.promptOverride||'';}};
  const characterConnection=()=>characterSync||(characterSync=createCharacterStudioSync({api:createCharacterStudioApi({fetcher}),localStore:createCharacterStudioStore({storage}),storage}));
  // Normalizing an old work for display must not silently migrate its saved draft.
  const snapshot=()=>({...snapshotExtras,draft:JSON.stringify(draft)===appliedDraft?copy(originalDraft):copy(draft)});
  const workModes=()=>`<button type="button" class="aii-mode-toggle" data-ai-action="ai-create" aria-pressed="${aiMode}"${busy()?' disabled':''}>${esc(tr('aiCreate'))}</button><button type="button" class="aii-mode-toggle" data-ai-action="manual-mode" aria-pressed="${!aiMode}"${busy()?' disabled':''}>${esc(tr('manualEditor'))}</button>`;
  const workTools=()=>aiMode?`<span class="aiic-active" data-ai-active hidden></span>`+renderComposerIconButton({icon:'workflow',label:tr('materialsView'),className:'composer-control-bare',attributes:'data-ai-action="materials-view"'})+(works?.renderSaveButton()||''):renderComposerIconButton({icon:'workflow',label:tr('materialsView'),className:'composer-control-bare',attributes:'data-ai-action="materials-view"'})
    +renderComposerIconButton({icon:'rotate-ccw',label:tr('reset'),disabled:busy(),className:'composer-control-bare',attributes:'data-ai-action="reset"'})+(works?.renderSaveButton()||'');
  const workMarkup=()=>works.render({modesHtml:workModes(),modesLeading:true,toolsHtml:workTools()});
  function updateAssistant(){
    if(!assistantAttached||!works?.hasCurrent())return;
    const id=works.getActiveId(),acknowledged=works.isAcknowledged(id);assistant.update({id,revision:acknowledged?works.getRevision():0,draft:!acknowledged,name:works.getState().items.find(item=>item.id===id)?.title});
  }
  const activeCutId=()=>draft.cutPlan?.activeCutId||'legacy';
  function syncCut(){if(draft.cutPlan){const {cutPlan,...scene}=draft;draft=updateInfluencerCut(draft,cutPlan.activeCutId,scene);}}
  function invalidateAssembly(){assemblyDirty=true;assemblyVersion++;clearTimeout(assemblyTimer);if(host&&works?.hasCurrent()&&!works.isTransient()){const own=epoch,workId=works.getActiveId();assemblyTimer=setTimeout(()=>void(async()=>{try{await flushCurrent(workId);if(own===epoch&&workId===works.getActiveId())await readAssembly();}catch(cause){if(own===epoch&&host){error=cause.message;paintStatus();}}})(),650);}paintManualFooter();}
  function persist(){try{syncCut();works?.capture();storageError='';invalidateAssembly();}catch(cause){storageError=cause.message;}paintStatus();return !storageError;}
  async function api(path,body,{method=body===undefined?'GET':'POST',signal=events?.signal}={}){
    const response=await fetcher(path,{method,signal,headers:body===undefined?{Accept:'application/json'}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const data=await response.json();if(!response.ok)throw Object.assign(new Error(data.error?.message||data.message||tr('sourceError')),{status:response.status,code:data.error?.code});return data;
  }
  async function flushCurrent(workId){
    syncCut();
    works.capture();await works.flush();
    if(workId!==works.getActiveId()||['pending','error','saving','recovered'].includes(works.getSaveStatus().phase))throw new Error(tr('conflict'));
  }
  function workChanged(){
    if(!host||!mountReady)return;
    if(works.getActiveId()!==(page.dataset.workId||'')||!works.hasCurrent())render();
    else{workbar.innerHTML=workMarkup();works.paint();updateAssistant();if(!readOnly&&!loading&&setupWorkId===works.getActiveId()&&production?.workId!==works.getActiveId()&&!pollPromise)void readProduction();}
  }
  async function prepareWorks(){
    if(works)return;
    let legacyWorkId;
    if(expectedRaw&&!initialError){const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(expectedRaw));legacyWorkId='influencer-legacy-'+[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,'0')).join('');}
    works=createComposerWorkSession({kind:'ai-influencer',storage,store:readOnly?null:workStore,hasLegacyWork:Boolean(expectedRaw&&!initialError),legacyWorkId,legacyTitle:draft.name||tr('untitled'),getSnapshot:snapshot,
      deferEmptyWork:true,hasAuthoredContent:value=>Boolean(value.resultAssetId||value.draft?.characterId||value.draft?.cutPlan?.items.length>1||value.draft?.timeline?.length||['name','location','action','dialogue','promptOverride'].some(key=>value.draft?.[key]?.trim())),
      isAuthoringAction:target=>['character','preset','load-example','apply-example','reset','reset-prompt','cut-add','timeline-add'].includes(target.closest('[data-ai-action]')?.dataset.aiAction),
      applySnapshot:async value=>{
        const activeId=works?.getActiveId(),nextDraft=normalizeInfluencerDraft(value.draft),reuseSetup=!aiMode&&!loading&&setupWorkId===activeId&&Boolean(catalog)&&draft.environmentId===nextDraft.environmentId&&draft.characterId===nextDraft.characterId;if(JSON.stringify(draft)!==JSON.stringify(nextDraft)||JSON.stringify(snapshotExtras.assemblyOutput)!==JSON.stringify(value.assemblyOutput)){assemblyDirty=true;assemblyVersion++;}draft=nextDraft;originalDraft=copy(value.draft);appliedDraft=JSON.stringify(draft);
        snapshotExtras={...value};delete snapshotExtras.draft;setupWorkId=reuseSetup?activeId:'';castPickerOpen=false;selectedExampleId='';
        if(production?.workId!==activeId){production=null;assembly=null;selectedAssetId='';}render();if(host&&works.hasCurrent()){if(reuseSetup)void readProduction();else await refresh();}
      },
      createSnapshot:()=>({draft:createInfluencerDraft()}),isBusy:()=>busy()&&!acknowledgingProduction,toast,onChange:workChanged,onLastClose:()=>works.createWork()});
  }
  function productionView(cutId=activeCutId()){
    const focused=production?.cuts?.find(row=>row.id===cutId||row.cutId===cutId),view=focused?{...(production.cutId===cutId?production:{}),...focused,...focused.production,takes:focused.takes,selectedAssetId:focused.selectedAssetId||focused.selectedTake?.assetId}:production?.cutId&&production.cutId!==cutId?{}:production||{},savedId=!draft.cutPlan?snapshotExtras.resultAssetId:'',seen=new Set();
    const takes=(view.takes||[]).flatMap(item=>{
      const key=identifier(item.assetId)?item.assetId:[item.projectId,item.promptId,item.fileIndex].join(':'),url=assetUrl(item.assetId)||productionPreviewMediaUrl(item.url||item.preview?.src);
      if(!url||seen.has(key))return [];seen.add(key);let previousSettings=false;if(item.recorded?.draft)try{previousSettings=JSON.stringify(influencerGenerationDraft(item.recorded.draft))!==JSON.stringify(influencerGenerationDraft(cutDraft(draft,cutId)));}catch{/* Missing retired cut context remains retained history. */}return [{...item,settingsChanged:previousSettings,id:key,url,label:item.label||item.promptId||item.assetId}];
    });
    if(identifier(savedId)&&!seen.has(savedId))takes.unshift({id:savedId,assetId:savedId,url:assetUrl(savedId),label:tr('result')});
    const pendingTake=view.needsSync?takes.filter(item=>item.runId===view.run?.id).at(-1):null;
    const chosen=(cutId===activeCutId()?selectedAssetId:'')||pendingTake?.id||view.selectedAssetId||view.resultAssetId||savedId,selectedTake=takes.find(item=>item.assetId===chosen||item.id===chosen)||takes.at(-1);
    const rawStatus=view.status||view.production?.status||view.run?.status||'idle';
    const status=view.canResume&&!view.preparing&&!running(view.run?.status)?'uncertain':rawStatus;
    return {takes,selectedTake,production:{...view,status,phase:view.run?.phase||view.production?.phase||view.phase||status,progress:view.run?.progress??view.progress,message:view.message||view.run?.error?.message||''}};
  }
  function viewProps(){
    const selected=current(),rows=references(),view=productionView();
    const durationOptions=recipe()?influencerDurationOptions(recipe(),draft):{options:[]};let validationError=draft.recipeId==='minimax-h3-ref2va'?tr('error_RECIPE_RETIRED'):'';
    if(selected&&rows.length&&recipe()?.available)try{const nativeRows=generationReferences();buildInfluencerSettings(recipe(),effectiveDraft(),nativeRows.map((_,index)=>'preflight-'+index),nativeRows);}catch(cause){const label=tr('error_'+String(cause.code||'').replace(/^INFLUENCER_/,''));validationError=label.startsWith('aiInfluencer.')?cause.message:label;}
    if(!draft.action.trim()&&!draft.promptOverride.trim()&&!draft.timeline?.some(row=>row.track==='action'&&row.text.trim()))validationError=tr('actionRequired');
    if(draft.width*16!==draft.height*9)validationError=tr('portraitRequired');
    const cuts=getInfluencerCutPlan(draft).items.filter(row=>!row.retiredAt).map(row=>({...row,...productionView(row.id)}));
    const job=assembly?.latestJob,readyDuration=cuts.filter(row=>row.production.selectedAssetId).reduce((sum,row)=>sum+Math.max(0,(row.trim.end??Number(row.draft.duration))-row.trim.start),0);
    let remainingValid=cuts.some(row=>!row.production.selectedAssetId);
    if(remainingValid)try{for(const cut of cuts.filter(row=>!row.production.selectedAssetId)){if(!cut.draft.action.trim()&&!cut.draft.promptOverride.trim()&&!cut.draft.timeline?.some(row=>row.track==='action'&&row.text.trim()))throw new Error('Action required');const nativeRows=generationReferences(cut.draft);buildInfluencerSettings(recipe(),cut.draft,nativeRows.map((_,index)=>'preflight-'+index),nativeRows);}}catch{remainingValid=false;}
    return {tr,icon,esc,draft,selected,characters,references:rows,rows,row:rows.find(item=>item.role===draft.referenceRole)||rows[0],recipe:recipe(),recipes:catalog?.recipes?.filter(item=>item.id===INFLUENCER_RECIPE_ID)||[],catalog,environments,environment:environments.find(item=>item.id===executionEnvironment()),environmentId:executionEnvironment(),busy:busy()||running(view.production.status),loading,readOnly,error:storageError||error||validationError,
      cuts,activeCutId:activeCutId(),cutControlsBusy:busy(),selectedSegmentId,timeline:draft.timeline||[],assemblyOutput:snapshotExtras.assemblyOutput||{format:'mp4',folder:''},generatingRemaining:production?.batch?.active===true,canGenerateRemaining:!readOnly&&!busy()&&remainingValid&&!production?.activeRequests?.length,assembly:{...assembly,...job,status:job?.status||'idle',dirty:assemblyDirty,canPreview:assembly?.ready===true&&!assemblyDirty,canAssemble:assembly?.ready===true&&!assemblyDirty&&!assembly?.jobs?.some(row=>running(row.status)),readyDuration,totalDuration:cuts.reduce((sum,row)=>sum+Math.max(0,(row.trim.end??Number(row.draft.duration))-row.trim.start),0),url:assemblyDirty?'':job?.status==='succeeded'&&!job.stale&&job.snapshotDigest===assembly?.snapshotDigest?job.previewUrl:assembly?.currentResult?.previewUrl},
      ...view,projection,recoveryNotice:projection?.recoveryRequired?.length?t('aiInfluencerCreate.recovery'):'',castPickerOpen,selectedExampleId,prompt:prompt(),durationOptions,canGenerate:!readOnly&&!busy()&&!running(view.production.status)&&!production?.needsSync&&!storageError&&!validationError&&Boolean(selected&&rows.length&&recipe()?.available&&durationOptions.current?.valid)};
  }
  function rememberDetails(){if(page)for(const node of page.querySelectorAll('[data-ai-detail]'))detailStates.set(node.dataset.aiDetail,node.open);}
  function restoreDetails(){for(const node of page.querySelectorAll('[data-ai-detail]'))if(detailStates.has(node.dataset.aiDetail))node.open=detailStates.get(node.dataset.aiDetail);}
  function paintStatus(){if(!host)return;const props=viewProps(),node=page?.querySelector('[data-ai-status]');if(aiMode){if(node){node.textContent=storageError||error||'';node.hidden=!node.textContent;}const active=host.querySelector('[data-ai-active]'),count=projection?.activeRequests?.length||0;if(active){active.textContent=count?aiTr('active',{count}):'';active.hidden=!count;}assistant.setProduction({production:props.production,error:storageError||error,busy:busy()});assistant.refreshActions();}else{if(node)node.textContent=props.error||(submitting?tr('busy'):loading?tr('loading'):readOnly?tr('readOnly'):production?.needsSync?tr('pending'):tr('generateHint'));for(const button of page?.querySelectorAll('[data-ai-action=generate]')||[])button.disabled=!props.canGenerate;}works?.paint();}
  function render(){
    if(!host?.isConnected||!page)return;
    if(!works||!mountReady){workbar.hidden=true;if(!page.querySelector('.aii-entry-loading'))page.replaceChildren(createWorkspaceLoading({document:page.ownerDocument,label:t('shell.workspaceLoading'),className:'aii-entry-loading'}));return;}
    const workId=works.getActiveId()||'',same=page.dataset.workId===workId,focused=host.ownerDocument.activeElement,focusKey=focused?.dataset.aiField,selection=focused?.selectionStart;
    const scroll=page.querySelector('.aii-form-scroll')?.scrollTop||0;
    rememberDetails();workbar.hidden=!works.hasCurrent();workbar.innerHTML=works.hasCurrent()?workMarkup():'';
    host.querySelector('.ai-influencer').classList.toggle('aii-home',!works.hasCurrent());page.dataset.workId=workId;
    if(!works.hasCurrent()){
      clearTimeout(pollTimer);productionKey='';page.replaceChildren(createWorkspaceLoading({document:page.ownerDocument,label:t('shell.workspaceLoading'),className:'aii-entry-loading'}));works.paint();return;
    }
    const props=viewProps();
    if(aiMode){
      if(!page.querySelector('.aiic-workspace')){
        page.innerHTML=renderInfluencerAiWorkspace({tr:aiTr});
        assistant.mount({root:host,chatHost:host.querySelector('[data-aic-chat]'),map:page.querySelector('[data-ai-material-map]'),details:page.querySelector('[data-ai-material-detail]')});assistantAttached=true;
      }
      updateAssistant();works.paint();paintRecovery();paintStatus();paintManualFooter(props);return;
    }
    if(!page.querySelector('.aii-studio')){
      page.innerHTML=renderInfluencerWorkspace(props);productionKey=mediaKey(props);
      assistant.mount({root:host,chatHost:host.querySelector('[data-aic-chat]'),map:page.querySelector('[data-ai-material-map]'),details:page.querySelector('[data-ai-material-detail]')});assistantAttached=true;
    }else{
      paintCast();
      const direction=page.querySelector('[data-ai-direction]');if(direction)direction.innerHTML=renderInfluencerManualDirection(props);
      page.querySelector('[data-ai-editor]').innerHTML=renderInfluencerManualSettings(props);
      page.querySelector('[data-ai-execution]').innerHTML=renderInfluencerExecution(props);
      if(!same)centerView='scene';paintSceneList();
    }
    paintManualFooter(props);paintOutputDialog(props);
    paintCenterView();updateAssistant();restoreDetails();const pane=page.querySelector('.aii-form-scroll');if(pane)pane.scrollTop=scroll;
    if(focusKey){const input=[...page.querySelectorAll('[data-ai-field]')].find(node=>node.dataset.aiField===focusKey);if(input&&!input.disabled){input.focus({preventScroll:true});if(Number.isInteger(selection)&&input.tagName!=='SELECT'&&input.type!=='number')input.setSelectionRange?.(selection,selection);}}
    works.paint();paintProduction();paintRecovery();paintStatus();
  }
  function paintManualFooter(props=viewProps()){
    if(aiMode){const joined=page?.querySelector('[data-ai-joined]');if(joined){const markup=renderInfluencerJoinedShort(props);if(joined.innerHTML!==markup)joined.innerHTML=markup;}return;}
    const old=page?.querySelector('[data-ai-manual-footer]');if(old){const template=page.ownerDocument.createElement('div');template.innerHTML=renderInfluencerManualFooter(props);if(old.outerHTML!==template.firstElementChild?.outerHTML)old.replaceWith(template.firstElementChild);}
  }
  function paintOutputDialog(props=viewProps()){
    const old=page?.querySelector('[data-ai-output-dialog]');if(old?.open)return;
    const template=page.ownerDocument.createElement('div');template.innerHTML=renderInfluencerManualOutputSettings(props);if(old)old.replaceWith(template.firstElementChild);else page?.append(template.firstElementChild);
    if(outputDialogOpen)page?.querySelector('[data-ai-output-dialog]')?.showModal();
  }
  function paintRecovery(){const node=page?.querySelector('[data-ai-recovery]');if(node){node.textContent=projection?.recoveryRequired?.length?t('aiInfluencerCreate.recovery'):'';node.hidden=!node.textContent;}}
  function paintCast(){const props=viewProps(),node=page?.querySelector('[data-ai-cast]');if(node){const markup=renderInfluencerCast(props);if(node.dataset.markup!==markup){node.innerHTML=markup;node.dataset.markup=markup;}}const composition=page?.querySelector('[data-ai-composition]');if(composition){const markup=renderInfluencerManualComposition(props);if(composition.dataset.markup!==markup){const template=page.ownerDocument.createElement('div');template.innerHTML=markup;const next=template.firstElementChild;next.dataset.markup=markup;composition.replaceWith(next);}}}
  function paintSceneList(){const props=viewProps(),node=page?.querySelector('[data-ai-scene-list]');if(node)node.innerHTML=renderInfluencerSceneList(props);const summary=page?.querySelector('[data-ai-scene-summary]');if(summary){const template=page.ownerDocument.createElement('div');template.innerHTML=renderInfluencerManualSummary(props);if(summary.outerHTML!==template.firstElementChild.outerHTML)summary.replaceWith(template.firstElementChild);}}
  function paintCenterView(){
    if(!page)return;const materials=centerView==='materials';
    for(const[selector,hidden]of [['[data-ai-scene-workspace]',materials],['[data-ai-materials]',!materials],['[data-ai-editor]',materials],['[data-ai-material-inspector]',!materials],['[data-ai-execution]',materials]]){const node=page.querySelector(selector);if(node)node.hidden=hidden;}
    for(const node of page.querySelectorAll('.aii-center-views [data-ai-action]'))node.setAttribute('aria-pressed',String(node.dataset.aiAction===(materials?'materials-view':'scene-view')));
  }
  async function synchronize(){
    if(!host||!works?.hasCurrent()||!works.isAcknowledged(works.getActiveId()))return;if(recovering)return recovering;
    const own=epoch,workId=works.getActiveId(),beforeRead=setupRead,operation=(async()=>{if(workStore)await works.recover();if(own!==epoch||!host||works.getActiveId()!==workId)return;if(beforeRead===setupRead)await refresh();await assistant.refresh();})();
    recovering=operation;try{await operation;}finally{if(recovering===operation)recovering=null;}
  }
  const mediaKey=props=>JSON.stringify([works?.getActiveId(),props.selectedTake?.id,props.selectedTake?.url,props.selectedTake?.downloadUrl,props.takes.map(item=>[item.id,item.url,item.downloadUrl,item.delivery]),props.production.status]);
  function paintProduction(){
    if(!works?.hasCurrent()||!page?.querySelector('[data-ai-production]'))return;
    const props=viewProps(),key=mediaKey(props);
    const takeSection=page.querySelector('.aii-per-cut-takes');if(takeSection){const template=page.ownerDocument.createElement('div');template.innerHTML=renderInfluencerManualSettings(props);const next=template.querySelector('.aii-per-cut-takes');if(next&&next.outerHTML!==takeSection.outerHTML)takeSection.replaceWith(next);}
    if(productionKey!==key){const target=page.querySelector('[data-ai-production]'),template=page.ownerDocument.createElement('div');template.innerHTML=renderInfluencerProduction({...props,showTakeHistory:false});target.replaceWith(template.firstElementChild);productionKey=key;paintSceneList();}
    const status=page.querySelector('[data-ai-status-label]');if(status){const label=tr(props.production.status);status.textContent=label.startsWith('aiInfluencer.')?tr('pending'):label;}
    const phase=page.querySelector('[data-ai-phase]');if(phase)phase.textContent=props.production.message||'';
    const progress=page.querySelector('[data-ai-progress]');if(progress){const raw=props.production.progress,value=typeof raw==='number'?raw:raw?.value??raw?.percent;progress.hidden=!running(props.production.status);if(Number.isFinite(value)){progress.max=100;progress.value=Math.max(0,Math.min(100,value));}else progress.removeAttribute('value');}
  }
  async function loadCharacters(valid){const result=await characterConnection().loadLatest({apply:false}),items=(result.state||result).items;if(valid())characters=items.filter(item=>!characterIsDeleted(item)&&item.canonicalId&&item.candidates.some(candidate=>candidate.assetId===item.canonicalId)).map(item=>characterVersionView(item,items));}
  async function refresh(){
    if(!host||!works?.hasCurrent())return;
    if(aiMode){setupRead++;setupWorkId=works.getActiveId();loading=false;error='';render();void readProduction();return;}
    const own=epoch,read=++setupRead,workId=works.getActiveId(),valid=()=>own===epoch&&read===setupRead&&host&&workId===works.getActiveId();loading=true;error='';render();
    try{
      const results=await Promise.allSettled([loadCharacters(valid),api('/api/comfy/environments')]);if(!valid())return;
      if(results[0].status==='rejected')throw results[0].reason;if(results[1].status==='rejected')throw results[1].reason;
      environments=results[1].value.items||[];const environmentId=executionEnvironment();if(!environmentId)throw new Error(tr('noEnvironment'));
      const next=await api('/api/comfy/environments/'+encodeURIComponent(environmentId)+'/video/catalog');if(!valid())return;catalog=next;setupWorkId=workId;
    }catch(cause){if(valid())error=cause.message;}
    finally{if(valid()){setupWorkId=workId;loading=false;render();void readProduction();}}
  }
  function productionRoute(suffix=''){return '/api/ai-influencer/works/'+encodeURIComponent(works.getActiveId())+'/production'+suffix;}
  function schedulePoll(){
    clearTimeout(pollTimer);if(!host||!works?.hasCurrent()||host.ownerDocument.visibilityState==='hidden'||!running(productionView().production.status)&&!production?.activeRequests?.length&&!production?.batch?.active&&!production?.needsSync)return;
    pollTimer=setTimeout(()=>void readProduction(),Math.min(30000,3000*2**Math.min(pollFailures,3)));
  }
  async function readProduction(){
    if(readOnly||!host||!works?.hasCurrent()||!works.isAcknowledged(works.getActiveId()))return;if(pollPromise)return pollPromise;
    const own=epoch,workId=works.getActiveId();
    const request=(async()=>{try{
      const result=await api(productionRoute()+(draft.cutPlan?'?cutId='+encodeURIComponent(activeCutId()):''));if(own!==epoch||!host||workId!==works.getActiveId())return;
      const previousStatus=productionView().production.status,wasSync=production?.needsSync,wasResume=production?.canResume;
      production=result;if(pollFailures)error='';pollFailures=0;if(result.revision!==works.getRevision())await works.recover();
      if(own!==epoch||!host||workId!==works.getActiveId())return;if(previousStatus!==productionView().production.status||wasSync!==production?.needsSync||wasResume!==production?.canResume)render();else {paintProduction();paintSceneList();paintManualFooter();}void readAssembly();
    }catch(cause){if(own===epoch&&host&&workId===works.getActiveId()&&cause.name!=='AbortError'){pollFailures++;error=cause.message;paintStatus();}}
    finally{if(own===epoch&&host&&workId===works.getActiveId())schedulePoll();}})();
    pollPromise=request;try{return await request;}finally{if(pollPromise===request)pollPromise=null;}
  }
  async function generate(){
    if(readOnly||busy()||running(productionView().production.status)||!works?.hasCurrent())return;
    const own=epoch,workId=works.getActiveId(),cutId=activeCutId(),requestKey='awiw.ai-influencer.request.'+workId+'.'+cutId;
    try{
      if(!viewProps().canGenerate)return;
      draft=effectiveDraft();
      if(!draft.characterId&&current())draft.characterId=current().id;
      if(!draft.environmentId)draft.environmentId=executionEnvironment();
      await flushCurrent(workId);if(own!==epoch||!host)return;let pending;try{pending=JSON.parse(storage.getItem(requestKey)||'null');}catch{}
      const fingerprint=JSON.stringify(cutDraft(snapshot().draft,cutId));if(pending&&pending.fingerprint!==fingerprint)throw new Error(tr('uncertainRequest'));
      const focus=productionView(cutId).production,requestId=pending?.requestId||(focus.canResume?focus.requestId:null)||host.ownerDocument.defaultView.crypto.randomUUID();storage.setItem(requestKey,JSON.stringify({requestId,fingerprint}));submitting=true;error='';render();
      const result=await api(productionRoute('/generate'),{revision:works.getRevision(),requestId,cutId});if(!result.canResume)storage.removeItem(requestKey);
      if(own!==epoch||!host||workId!==works.getActiveId())return;production=result;selectedAssetId='';await recoverProductionReceipt();
    }catch(cause){if(cause.status>=400&&cause.status<500)storage?.removeItem(requestKey);if(own===epoch&&host){error=cause.message;toast(error,{kind:'error'});void readProduction();}}
    finally{if(own===epoch&&host){submitting=false;render();schedulePoll();}}
  }
  async function stop(){
    if(readOnly||submitting||!running(productionView().production.status))return;
    const requestId=productionView().production.requestId;if(!requestId)return;const own=epoch,workId=works.getActiveId();submitting=true;render();
    try{const result=await api(productionRoute('/stop'),{requestId,cutId:activeCutId()});if(own===epoch&&host&&workId===works.getActiveId())production=result;}
    catch(cause){if(own===epoch&&host)error=cause.message;}
    finally{if(own===epoch&&host){submitting=false;render();schedulePoll();}}
  }
  async function selectResult(assetId,cutId=activeCutId()){
    if(readOnly||busy()||!productionView(cutId).takes.some(item=>item.assetId===assetId))return;
    const own=epoch,workId=works.getActiveId();await flushCurrent(workId);submitting=true;render();
    try{const result=await api(productionRoute('/select'),{assetId,cutId});if(own!==epoch||!host||workId!==works.getActiveId())return;production=result;selectedAssetId=cutId===activeCutId()?assetId:'';await recoverProductionReceipt();void readAssembly();}
    finally{if(own===epoch&&host){submitting=false;render();await assistant.refresh();}}
  }
  async function recoverProductionReceipt(){
    // Inputs were flushed before this owned mutation and remain locked. The
    // work session's own recovery lock still blocks navigation; the completed
    // mutation must not be mistaken for a concurrently edited active work.
    acknowledgingProduction=true;
    try{await works.recover();}finally{acknowledgingProduction=false;}
  }
  async function mutateCut(body){
    if(readOnly||busy())return;const own=epoch,workId=works.getActiveId();if(works.isTransient())await works.save();await flushCurrent(workId);submitting=true;error='';paintStatus();
    try{await api('/api/ai-influencer/works/'+encodeURIComponent(workId)+'/cuts',{revision:works.getRevision(),...body});if(own!==epoch||workId!==works.getActiveId())return;selectedAssetId='';selectedSegmentId='';await recoverProductionReceipt();await readProduction();}
    finally{if(own===epoch&&host){submitting=false;render();}}
  }
  async function readAssembly(){
    if(readOnly||!host||!works?.hasCurrent()||!works.isAcknowledged(works.getActiveId()))return;
    const savePhase=works.getSaveStatus().phase;if(!['saved','unmodified'].includes(savePhase)){if(['pending','saving','loading'].includes(savePhase)){clearTimeout(assemblyTimer);assemblyTimer=setTimeout(()=>void readAssembly(),250);}return;}
    if(busy()){clearTimeout(assemblyTimer);assemblyTimer=setTimeout(()=>void readAssembly(),250);return;}
    const own=epoch,workId=works.getActiveId(),version=assemblyVersion,read=++assemblyRead;
    try{const next=await api('/api/ai-influencer/works/'+encodeURIComponent(workId)+'/assembly');if(own!==epoch||!host||workId!==works.getActiveId()||version!==assemblyVersion||read!==assemblyRead)return;
      if(!['saved','unmodified'].includes(works.getSaveStatus().phase)||next.revision<works.getRevision())return;
      if(next.revision!==works.getRevision()){await works.recover();if(own!==epoch||!host||workId!==works.getActiveId())return;if(version!==assemblyVersion||read!==assemblyRead){clearTimeout(assemblyTimer);assemblyTimer=setTimeout(()=>void readAssembly(),100);return;}}
      const changed=assemblyDirty||JSON.stringify(assembly)!==JSON.stringify(next);assembly=next;assemblyDirty=false;if(changed){paintManualFooter();assistant.setAssembly?.(next);}
      if(pendingAssemblyPlay){const ready=next.jobs?.find(row=>row.requestId===pendingAssemblyPlay);if(ready?.status==='succeeded'){pendingAssemblyPlay='';if(!ready.stale&&ready.snapshotDigest===next.snapshotDigest)preview.open({mediaType:'video',mediaUrl:ready.previewUrl,title:tr('joinPreview')});}else if(ready&&['failed','canceled'].includes(ready.status))pendingAssemblyPlay='';}
      clearTimeout(assemblyTimer);if(next.jobs?.some(row=>running(row.status)))assemblyTimer=setTimeout(()=>void readAssembly(),2000);return true;
    }catch(cause){if(cause.name!=='AbortError'&&own===epoch&&host){error=cause.message;paintStatus();}}
  }
  async function assemble(mode='preview'){
    if(readOnly||busy())return;const own=epoch,workId=works.getActiveId();await flushCurrent(workId);const fresh=await readAssembly();if(!fresh||own!==epoch||assemblyDirty||!assembly?.snapshotDigest)return;
    const output=snapshotExtras.assemblyOutput||{format:'mp4',folder:''};if(!['mp4','webm'].includes(output.format))throw new Error(tr('assemblyFormat'));
    const key='awiw.ai-influencer.assembly.'+workId+'.'+mode,fingerprint=JSON.stringify({mode,snapshotDigest:assembly.snapshotDigest,output});let retained;try{retained=JSON.parse(storage.getItem(key)||'null');}catch{/* An invalid local hint cannot identify a valid owner request. */}
    if(retained&&retained.fingerprint!==fingerprint)throw new Error(tr('uncertainRequest'));
    const body=retained?.body||{revision:works.getRevision(),requestId:host.ownerDocument.defaultView.crypto.randomUUID(),mode,snapshotDigest:assembly.snapshotDigest,output};storage.setItem(key,JSON.stringify({fingerprint,body}));
    submitting=true;error='';paintStatus();
    try{const receipt=await api('/api/ai-influencer/works/'+encodeURIComponent(workId)+'/assembly',body);if(receipt.workId!==workId||receipt.job?.requestId!==body.requestId)throw new Error(tr('uncertainRequest'));storage.removeItem(key);if(own!==epoch||!host||workId!==works.getActiveId())return;assembly={...assembly,jobs:[receipt.job,...(assembly.jobs||[]).filter(row=>row.requestId!==body.requestId)],latestJob:receipt.job};if(mode==='preview')pendingAssemblyPlay=body.requestId;await readAssembly();}
    catch(cause){if(cause.status>=400&&cause.status<500)storage.removeItem(key);throw cause;}
    finally{if(own===epoch&&host){submitting=false;render();}}
  }
  function editSegment(id,patch,{repaint=true}={}){
    if(readOnly||busy()||running(productionView().production.status))return;const rows=draft.timeline||[],old=rows.find(row=>row.id===id);if(!old)return;
    const next={...old,...patch};if(JSON.stringify(old)===JSON.stringify(next))return;normalizeInfluencerDraft({...draft,timeline:rows.map(row=>row.id===id?next:row)});draft.timeline=rows.map(row=>row.id===id?next:row);selectedSegmentId=id;persist();
    if(repaint)render();else{const bar=[...page.querySelectorAll('[data-ai-segment]')].find(node=>node.dataset.id===id);if(bar){bar.dataset.start=next.start;bar.dataset.end=next.end;bar.style.left=next.start/Number(draft.duration)*100+'%';bar.style.width=(next.end-next.start)/Number(draft.duration)*100+'%';bar.title=next.text+' · '+next.start+'–'+next.end+'s';const label=bar.querySelector('span:not([data-ai-segment-handle])');if(label)label.textContent=next.text||tr('timeline_'+next.track);}}
  }
  async function openAiMaterial(selection){
    const workId=works?.getActiveId(),id=selection?.target?.nodeId,own=epoch;
    if(busy()||!workId||selection.projectId!==workId||selection.stale||!identifier(id))return;
    await flushCurrent(workId);
    if(host&&own===epoch&&workId===works.getActiveId())navigate('director/ai-influencer?view=ai&work='+encodeURIComponent(workId)+'&material='+encodeURIComponent(id));
  }
  function setField(node){
    const field=node.dataset.aiField;
    if(field==='recipeId'){
      const selected=catalog?.recipes?.find(item=>item.id===node.value&&item.id===INFLUENCER_RECIPE_ID);
      if(!selected||readOnly||busy())return;
      draft={...draft,recipeId:selected.id,samplingProfileId:selected.defaults?.samplingProfileId||'fasth3-omni-8step',steps:null,cfg:null,fps:null};persist();render();return;
    }
    if(field.startsWith('assemblyOutput.')){snapshotExtras.assemblyOutput={format:'mp4',folder:'',...snapshotExtras.assemblyOutput,[field.slice(15)]:node.value};persist();paintManualFooter();return;}
    if(field==='actionExample'){selectedExampleId=node.value;render();return;}
    if(field==='audioMode')draft=applyInfluencerAudioMode(draft,node.value);
    else if(field==='dimensions'||field==='aspect'){const [width,height]=node.value.split('x').map(Number);if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height))return;draft.width=width;draft.height=height;}
    else{const value=field==='duration'?String(node.value):node.type==='checkbox'?node.checked:node.type==='number'?(node.value===''?null:Number(node.value)):node.value;if(field.startsWith('output.'))draft.output={...draft.output,[field.slice(7)]:value};else draft[field]=value;}
    if(field==='samplingProfileId')draft.steps=null;
    if(['wardrobe','characterId'].includes(field)&&draft.cutPlan){syncCut();draft.cutPlan.items=draft.cutPlan.items.map(row=>row.retiredAt?row:{...row,draft:{...row.draft,[field]:draft[field]}});}
    if(field==='promptOverride')try{if(node.value===buildInfluencerPrompt({...draft,promptOverride:''},generationReferences()))draft.promptOverride='';}catch{/* Keep an authored override while other fields are being corrected. */}persist();
    if(node.tagName==='SELECT'||node.type==='checkbox'||field==='environmentId')render();paintSceneList();const generated=page.querySelector('[data-ai-prompt]');if(generated&&!draft.promptOverride&&generated!==node)generated.value=prompt();
  }
  async function browseOutput(){
    const output=catalog?.options?.output;if(readOnly||busy()||!output?.browseable||!output.root)return;
    const own=epoch,workId=works.getActiveId(),folder=await folderPicker.choose({initialPath:output.root,title:tr('chooseOutputFolder'),signal:events.signal});if(!folder||own!==epoch||workId!==works.getActiveId())return;
    const relative=relativeOutputFolder(output.root,folder);if(relative===null||relative==='.')throw new Error(tr('outsideOutput'));draft.output={...draft.output,folder:relative};persist();render();
  }
  async function action(node){
    const name=node.dataset.aiAction,id=node.dataset.id||node.dataset.value;
    if(name==='open-output-settings'){outputDialogOpen=true;paintOutputDialog();return;}
    if(name==='close-output-settings'){outputDialogOpen=false;page.querySelector('[data-ai-output-dialog]')?.close();return;}
    if(name==='cut-select'){await mutateCut({action:'activate',cutId:id});return;}
    if(name==='cut-add'){await mutateCut({action:'add',cutId:host.ownerDocument.defaultView.crypto.randomUUID()});return;}
    if(name==='cut-remove'){await mutateCut({action:'retire',cutId:id||activeCutId()});return;}
    if(name==='cut-move'){
      const order=getInfluencerCutPlan(draft).items.filter(row=>!row.retiredAt).map(row=>row.id),index=order.indexOf(id),target=index+Number(node.dataset.direction);if(index<0||target<0||target>=order.length)return;[order[index],order[target]]=[order[target],order[index]];await mutateCut({action:'reorder',order});return;
    }
    if(name==='assemble'||name==='preview-sequence'){await assemble(name==='assemble'?'final':'preview');return;}
    if(name==='play-assembly'){
      if(readOnly||busy())return;const own=epoch,workId=works.getActiveId();await flushCurrent(workId);const fresh=await readAssembly();if(!fresh||own!==epoch||workId!==works.getActiveId()||assemblyDirty)return;
      const job=assembly?.jobs?.find(row=>row.status==='succeeded'&&!row.stale&&row.snapshotDigest===assembly.snapshotDigest&&row.previewUrl)||assembly?.currentResult;if(job?.previewUrl)preview.open({mediaType:'video',mediaUrl:job.previewUrl,title:tr('joinPreview')},{origin:node});else await assemble('preview');return;
    }
    if(name==='generate-remaining'){
      if(readOnly||busy())return;const own=epoch,workId=works.getActiveId();await flushCurrent(workId);const key='awiw.ai-influencer.batch.'+workId,requestId=production?.batch?.status==='paused'?production.batch.requestId:storage.getItem(key)||host.ownerDocument.defaultView.crypto.randomUUID();storage.setItem(key,requestId);submitting=true;
      try{const result=await api(productionRoute('/generate-remaining'),{revision:works.getRevision(),requestId});storage.removeItem(key);if(own!==epoch||workId!==works.getActiveId())return;production=result;await recoverProductionReceipt();}catch(cause){if(cause.status>=400&&cause.status<500)storage.removeItem(key);throw cause;}finally{if(own===epoch&&host){submitting=false;render();schedulePoll();}}return;
    }
    if(name==='stop-remaining'){const requestId=production?.batch?.requestId;if(requestId){await api(productionRoute('/stop-remaining'),{requestId});await readProduction();}return;}
    if(name==='stop-assembly'){const requestId=node.dataset.id||assembly?.latestJob?.requestId;if(requestId){await api('/api/ai-influencer/works/'+encodeURIComponent(works.getActiveId())+'/assembly/stop',{requestId});await readAssembly();}return;}
    if(name==='timeline-select'){selectedSegmentId=id;render();return;}
    if(name==='timeline-add'){
      if(readOnly||busy()||running(productionView().production.status))return;const track=node.dataset.track;if(!['action','dialogue','camera','sound'].includes(track))return;
      const segment={id:host.ownerDocument.defaultView.crypto.randomUUID(),track,start:0,end:Math.min(2,Number(draft.duration)),text:''};draft.timeline=[...(draft.timeline||[]),segment];if(track==='dialogue')draft=applyInfluencerAudioMode(draft,'speech');if(track==='sound'&&!draft.generateAudio)draft=applyInfluencerAudioMode(draft,'ambient');selectedSegmentId=segment.id;persist();render();return;
    }
    if(name==='timeline-remove'){if(readOnly||busy()||running(productionView().production.status))return;draft.timeline=(draft.timeline||[]).filter(row=>row.id!==id);selectedSegmentId='';persist();render();return;}
    if(name==='field-choice'){if(readOnly||busy()||running(productionView().production.status))return;setField({dataset:{aiField:node.dataset.field},value:node.dataset.value,tagName:'SELECT'});return;}
    if(name==='pick-location'){if(!readOnly&&!busy())locationPicker.openAssets();return;}
    if(name==='clear-location'){if(!readOnly&&!busy()){draft.locationAssetId='';persist();render();}return;}
    if(name==='ai-create'||name==='manual-mode'){
      const requestedAi=name==='ai-create';if(requestedAi===aiMode||busy()||!works?.hasCurrent())return;
      const workId=works.getActiveId(),query=requestedAi?'view=ai&':'';
      if(works.isTransient()){navigate('director/ai-influencer?'+query+'newWork=1');return;}
      await flushCurrent(workId);if(host&&works.getActiveId()===workId)navigate('director/ai-influencer?'+query+'work='+encodeURIComponent(workId));return;
    }
    if(name==='materials-view'||name==='scene-view'){centerView=name==='materials-view'?'materials':'scene';paintCenterView();if(centerView==='materials')assistant.showMaterials();return;}
    if(name==='inspect-request'){centerView='materials';paintCenterView();assistant.showMaterials();assistant.selectNode(id);return;}
    if(name==='current-scene'){const scene=projection?.graph?.nodes.find(item=>item.kind==='scene');if(scene)assistant.selectNode(scene.id);centerView='scene';paintCenterView();return;}
    if(name==='open'){if(!busy())await works.openWork(node.dataset.aiProject);return;}
    if(name==='studio'){navigate('composer','character-studio');return;}
    if(name==='copy'){await host.ownerDocument.defaultView.navigator.clipboard.writeText(prompt());toast(tr('copied'));return;}
    if(name==='view-larger'||name==='view-result'){const result=productionView().selectedTake;if(result)preview.open({mediaType:'video',mediaUrl:result.url,title:tr('result')},{origin:node,inlineMedia:page.querySelector('[data-ai-production] video[controls]')});return;}
    if(name==='reference'||name==='preview-reference'){if(id===draft.locationAssetId&&identifier(id)){preview.open({mediaType:'image',mediaUrl:assetUrl(id),title:tr('locationImage')},{origin:node});return;}const character=current(),row=Object.entries(character?.references||{}).map(([role,value])=>({...value,role})).find(item=>item.assetId===id||item.role===id)||character?.candidates?.filter(item=>item.assetId===id).map(item=>({...item,role:'portrait'}))[0];if(row)preview.open({mediaType:'image',mediaUrl:assetUrl(row.assetId),title:tr('role_'+row.role)},{origin:node});return;}
    if(name==='refresh-production'){await readProduction();return;}if(name==='stop'){await stop();return;}if(name==='generate'){await generate();return;}
    if(name==='select-take'||name==='select-result'){await selectResult(id);return;}if(name==='take'){selectedAssetId=id;paintProduction();return;}
    if(busy()||running(productionView().production.status))return;
    if(name==='character-picker'||name==='cast-picker'){castPickerOpen=!castPickerOpen;render();return;}
    if(name==='refresh'){await refresh();return;}if(name==='browser-folder'||name==='browse-output'){await browseOutput();return;}
    if(name==='load-example'){
      const example=INFLUENCER_ACTION_EXAMPLES.find(item=>item.id===id);if(!example||draft.promptOverride)return;
      selectedExampleId=example.id;draft.action=example.prompt;draft.preset=example.presetId;persist();render();return;
    }
    if(name==='apply-example'){
      const example=INFLUENCER_ACTION_EXAMPLES.find(item=>item.id===selectedExampleId);if(!example||draft.promptOverride)return;
      draft.action=example.prompt;draft.preset=example.presetId;persist();render();return;
    }
    if(name==='character'&&characters.some(item=>item.id===id)){draft.characterId=id;draft.referenceRole='portrait';castPickerOpen=false;if(draft.cutPlan){syncCut();draft.cutPlan.items=draft.cutPlan.items.map(row=>row.retiredAt?row:{...row,draft:{...row.draft,characterId:id}});}}
    if(name==='preset'&&INFLUENCER_PRESETS.some(item=>item.id===id))draft.preset=id;
    if(name==='reset-prompt')draft.promptOverride='';if(name==='reset')draft=createInfluencerDraft({characterId:draft.characterId,environmentId:draft.environmentId});persist();render();
  }
  function mount(target,{restoreCurrent=false}={}){
    unmount();host=target;events=new host.ownerDocument.defaultView.AbortController();const signal=events.signal;
    host.innerHTML=`<div class="ai-influencer creation-workbench aii-refresh${aiMode?' ai-influencer-create aii-ai-mode':''}"><div data-ai-workbar></div><div class="aii-body aii-shell" data-aic-body>${aiMode?'<aside class="aiic-chat"><div data-aic-chat></div></aside>':''}<main data-ai-page></main></div><div data-aic-empty hidden></div></div>`;
    page=host.querySelector('[data-ai-page]');workbar=host.querySelector('[data-ai-workbar]');
    locationPicker.mount(host);
    disposeTimeline=bindInfluencerTimelineEditing(host,{signal,onCommit:value=>{if(value.cutId&&value.cutId!==activeCutId())return;editSegment(value.id,{start:value.start,end:value.end,...(value.text===undefined?{}:{text:value.text})});}});
    render();
    host.addEventListener('click',event=>{const node=event.target.closest('[data-ai-action]');if(node&&!node.disabled)void action(node).catch(cause=>{error=cause.message;toast(error,{kind:'error'});paintStatus();});},{signal});
    host.addEventListener('input',event=>{const node=event.target;if(readOnly||busy()||!node.matches('[data-ai-field]')||node.tagName==='SELECT'||node.type==='checkbox')return;setField(node);},{signal});
    host.addEventListener('input',event=>{const input=event.target;if(readOnly||busy()||!input.matches('[data-ai-cut-title]')||input.disabled||input.dataset.aiCutTitle!==activeCutId())return;const plan=getInfluencerCutPlan(draft),cut=plan.items.find(row=>row.id===activeCutId());cut.title=input.value;draft={...draft,cutPlan:plan};persist();const ribbon=page.querySelector('[data-ai-scene-list]');if(ribbon)ribbon.innerHTML=renderInfluencerSceneList(viewProps());},{signal});
    host.addEventListener('input',event=>{const input=event.target;if(!input.matches('[data-ai-segment-field]')||input.disabled)return;const editor=input.closest('[data-ai-segment-editor]'),values=Object.fromEntries([...editor.querySelectorAll('[data-ai-segment-field]')].map(node=>[node.dataset.aiSegmentField,node.value])),start=Number(values.start),end=Number(values.end);if(values.start===''||values.end===''||!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>Number(draft.duration))return;try{editSegment(editor.dataset.aiSegmentEditor,{start,end,text:values.text||''},{repaint:false});}catch(cause){error=cause.message;paintStatus();}},{signal});
    host.addEventListener('change',event=>{const node=event.target;if(readOnly||busy()||!node.matches('[data-ai-field]')||node.disabled)return;if(node.tagName==='SELECT'||node.type==='checkbox'){const environment=node.dataset.aiField==='environmentId';setField(node);if(environment)void refresh();}else if(node.type==='number')render();},{signal});
    host.addEventListener('close',event=>{if(event.target.matches?.('[data-ai-output-dialog]')){outputDialogOpen=false;render();}},{signal,capture:true});
    host.ownerDocument.addEventListener('visibilitychange',()=>{if(host?.ownerDocument.visibilityState==='hidden')clearTimeout(pollTimer);else{void readProduction();void assistant.refresh();}},{signal});
    const win=host.ownerDocument.defaultView,entryHash=win.location.hash,parameters=new URLSearchParams(entryHash.split('?')[1]||''),requestedCharacter=parameters.get('characterId')||parameters.get('character'),requestedWork=parameters.get('work')||parameters.get('workId'),own=epoch;
    if(aiMode&&identifier(parameters.get('material')))requestedMaterial=parameters.get('material');
    return prepareWorks().then(async()=>{if(own!==epoch||!host)return;await works.mount(host,{restoreCurrent});if(own!==epoch||!host)return;
      let consumed=false;
      if(identifier(requestedWork)){if(workStore)await works.recover();if(!await works.openWork(requestedWork))toast(tr('workUnavailable'),{kind:'error'});}
      else if(identifier(requestedCharacter))consumed=await works.createWork({snapshot:{draft:createInfluencerDraft({characterId:requestedCharacter})},title:tr('untitled')});
      else if(parameters.get('newWork')==='1')consumed=await works.createWork();
      if(own!==epoch||!host)return;if(!works.hasCurrent())await works.createWork();
      if(works.hasCurrent()&&setupWorkId!==works.getActiveId())await refresh();if(own===epoch&&host){
        if(consumed&&win.location.hash===entryHash){for(const key of ['characterId','character','newWork'])parameters.delete(key);win.history.replaceState(win.history.state,'',entryHash.split('?')[0]+(parameters.size?'?'+parameters:''));}
        mountReady=true;render();
      }
    }).catch(cause=>{if(own===epoch&&host){error=cause.message;page.textContent=error;}});
  }
  function unmount(){epoch++;setupRead++;clearTimeout(pollTimer);clearTimeout(assemblyTimer);assemblyDirty=true;assemblyVersion++;assemblyRead++;pendingAssemblyPlay='';clearTimeout(changedTimer);disposeTimeline?.();disposeTimeline=null;locationPicker.unmount();assembly=null;outputDialogOpen=false;selectedSegmentId='';recovering=null;requestedMaterial='';assistant.unmount();assistantAttached=false;projection=null;centerView='scene';pollPromise=null;setupWorkId='';mountReady=false;preview.close();folderPicker.cancel();works?.unmount();events?.abort();loading=false;submitting=false;host=null;page=null;workbar=null;}
  function showHome(){if(!host||busy())return false;if(works?.showHome()===false)return false;void works.createWork().catch(cause=>{error=cause.message;render();});return true;}
  return {mount,unmount,showHome};
}
