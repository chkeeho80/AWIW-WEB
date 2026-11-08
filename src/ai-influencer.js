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
import { relativeOutputFolder } from './composer-prompt-tools.js';
import {createInfluencerAssistant} from './ai-influencer-assistant.js';
import {renderInfluencerAiWorkspace} from './ai-influencer-ai-view.js';
import './locales/ai-influencer-create.js';
import { INFLUENCER_PRESETS, INFLUENCER_RECIPE_ID, selectInfluencerReferences, buildInfluencerPrompt, buildInfluencerSettings,
  createInfluencerDraft, normalizeInfluencerDraft, influencerDurationOptions, influencerAudioMode, applyInfluencerAudioMode, INFLUENCER_ACTION_EXAMPLES } from './ai-influencer-settings.js';
import { renderInfluencerWorkspace, renderInfluencerProduction,renderInfluencerCast,renderInfluencerManualDirection,renderInfluencerManualSettings,renderInfluencerManualComposition,renderInfluencerManualSummary,renderInfluencerSceneList,renderInfluencerExecution } from './ai-influencer-view.js';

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
      const view=productionView(),chosen=view.production.selectedAssetId||snapshotExtras.resultAssetId;
      return node.kind==='result'&&node.mediaType==='video'&&view.takes.some(take=>take.assetId===node.assetId)?[{id:'adopt',label:node.assetId===chosen?aiTr('adopted'):aiTr('adoptTake'),primary:false,disabled:readOnly||busy()||running(view.production.status)||node.assetId===chosen}]:[];
    },
    onResultSelected:node=>selectResult(node.assetId),
    onStop:requestId=>{if(requestId===(production?.production?.requestId||production?.requestId))void stop();},
  });
  const preview=createProductionMediaPreview({getRoot:()=>host,labels:name=>tr(name==='preview'?'viewLarger':name==='close'?'closePreview':'previewError')});
  const folderPicker=createFolderPicker({icon});
  try{
    if(!storage?.getItem||!storage?.setItem)throw new Error(tr('storageError'));
    expectedRaw=storage.getItem(legacyKey);
    if(expectedRaw!==null){const saved=JSON.parse(expectedRaw);draft=normalizeInfluencerDraft(saved);originalDraft=copy(saved);appliedDraft=JSON.stringify(draft);}
  }catch(cause){initialError=cause.message;storageError=initialError;}
  const busy=()=>loading||submitting||assistant.isBusy();
  const current=()=>characters.find(item=>item.id===draft.characterId);
  const executionEnvironment=()=>newComposerEnvironment(environments,draft.environmentId).environmentId||'';
  const references=()=>selectInfluencerReferences(current(),draft);
  const recipe=()=>catalog?.recipes?.find(item=>item.id===INFLUENCER_RECIPE_ID);
  const effectiveDraft=()=>applyInfluencerAudioMode(draft,influencerAudioMode(draft));
  const prompt=()=>{try{return draft.promptOverride||buildInfluencerPrompt(effectiveDraft(),references());}catch{return draft.promptOverride||'';}};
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
  function persist(){try{works?.capture();storageError='';}catch(cause){storageError=cause.message;}paintStatus();return !storageError;}
  async function api(path,body,{method=body===undefined?'GET':'POST',signal=events?.signal}={}){
    const response=await fetcher(path,{method,signal,headers:body===undefined?{Accept:'application/json'}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const data=await response.json();if(!response.ok)throw Object.assign(new Error(data.error?.message||data.message||tr('sourceError')),{status:response.status,code:data.error?.code});return data;
  }
  async function flushCurrent(workId){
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
      deferEmptyWork:true,hasAuthoredContent:value=>Boolean(value.resultAssetId||value.draft?.characterId||['name','location','action','dialogue','promptOverride'].some(key=>value.draft?.[key]?.trim())),
      isAuthoringAction:target=>['character','preset','load-example','apply-example','reset','reset-prompt'].includes(target.closest('[data-ai-action]')?.dataset.aiAction),
      applySnapshot:async value=>{
        const activeId=works?.getActiveId();draft=normalizeInfluencerDraft(value.draft);originalDraft=copy(value.draft);appliedDraft=JSON.stringify(draft);
        snapshotExtras={...value};delete snapshotExtras.draft;setupWorkId='';castPickerOpen=false;selectedExampleId='';
        if(production?.workId!==activeId){production=null;selectedAssetId='';}render();if(host&&works.hasCurrent())await refresh();
      },
      createSnapshot:()=>({draft:createInfluencerDraft()}),isBusy:()=>busy()&&!acknowledgingProduction,toast,onChange:workChanged,onLastClose:()=>works.createWork()});
  }
  function productionView(){
    const savedId=snapshotExtras.resultAssetId,view=production||{},seen=new Set();
    const takes=(view.takes||[]).flatMap(item=>{
      const key=identifier(item.assetId)?item.assetId:[item.projectId,item.promptId,item.fileIndex].join(':'),url=assetUrl(item.assetId)||productionPreviewMediaUrl(item.url||item.preview?.src);
      if(!url||seen.has(key))return [];seen.add(key);return [{...item,id:key,url,label:item.label||item.promptId||item.assetId}];
    });
    if(identifier(savedId)&&!seen.has(savedId))takes.unshift({id:savedId,assetId:savedId,url:assetUrl(savedId),label:tr('result')});
    const pendingTake=view.needsSync?takes.filter(item=>item.runId===view.run?.id).at(-1):null;
    const chosen=selectedAssetId||pendingTake?.id||view.selectedAssetId||view.resultAssetId||savedId,selectedTake=takes.find(item=>item.assetId===chosen||item.id===chosen)||takes.at(-1);
    const rawStatus=view.status||view.production?.status||view.run?.status||'idle';
    const status=view.canResume&&!view.preparing&&!running(view.run?.status)?'uncertain':rawStatus;
    return {takes,selectedTake,production:{...view,status,phase:view.run?.phase||view.production?.phase||view.phase||status,progress:view.run?.progress??view.progress,message:view.message||view.run?.error?.message||''}};
  }
  function viewProps(){
    const selected=current(),rows=references(),view=productionView();
    const durationOptions=recipe()?influencerDurationOptions(recipe(),draft):{options:[]};let validationError='';
    if(selected&&rows.length&&recipe()?.available)try{buildInfluencerSettings(recipe(),effectiveDraft(),rows.map((_,index)=>'preflight-'+index),rows);}catch(cause){const label=tr('error_'+String(cause.code||'').replace(/^INFLUENCER_/,''));validationError=label.startsWith('aiInfluencer.')?cause.message:label;}
    if(!draft.action.trim()&&!draft.promptOverride.trim())validationError=tr('actionRequired');
    if(draft.width*16!==draft.height*9)validationError=tr('portraitRequired');
    return {tr,icon,esc,draft,selected,characters,references:rows,rows,row:rows.find(item=>item.role===draft.referenceRole)||rows[0],recipe:recipe(),recipes:catalog?.recipes?.filter(item=>item.id===INFLUENCER_RECIPE_ID)||[],catalog,environments,environment:environments.find(item=>item.id===executionEnvironment()),environmentId:executionEnvironment(),busy:busy()||running(view.production.status),loading,readOnly,error:storageError||error||validationError,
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
      updateAssistant();works.paint();paintRecovery();paintStatus();return;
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
    paintCenterView();updateAssistant();restoreDetails();const pane=page.querySelector('.aii-form-scroll');if(pane)pane.scrollTop=scroll;
    if(focusKey){const input=[...page.querySelectorAll('[data-ai-field]')].find(node=>node.dataset.aiField===focusKey);if(input&&!input.disabled){input.focus({preventScroll:true});if(Number.isInteger(selection)&&input.tagName!=='SELECT'&&input.type!=='number')input.setSelectionRange?.(selection,selection);}}
    works.paint();paintProduction();paintRecovery();paintStatus();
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
    clearTimeout(pollTimer);if(!host||!works?.hasCurrent()||host.ownerDocument.visibilityState==='hidden'||!running(productionView().production.status)&&!production?.needsSync)return;
    pollTimer=setTimeout(()=>void readProduction(),Math.min(30000,3000*2**Math.min(pollFailures,3)));
  }
  async function readProduction(){
    if(readOnly||!host||!works?.hasCurrent()||!works.isAcknowledged(works.getActiveId()))return;if(pollPromise)return pollPromise;
    const own=epoch,workId=works.getActiveId();
    const request=(async()=>{try{
      const result=await api(productionRoute());if(own!==epoch||!host||workId!==works.getActiveId())return;
      const previousStatus=productionView().production.status,wasSync=production?.needsSync,wasResume=production?.canResume;
      production=result;if(pollFailures)error='';pollFailures=0;if(result.revision!==works.getRevision())await works.recover();
      if(own!==epoch||!host||workId!==works.getActiveId())return;if(previousStatus!==productionView().production.status||wasSync!==production?.needsSync||wasResume!==production?.canResume)render();else paintProduction();
    }catch(cause){if(own===epoch&&host&&workId===works.getActiveId()&&cause.name!=='AbortError'){pollFailures++;error=cause.message;paintStatus();}}
    finally{if(own===epoch&&host&&workId===works.getActiveId())schedulePoll();}})();
    pollPromise=request;try{return await request;}finally{if(pollPromise===request)pollPromise=null;}
  }
  async function generate(){
    if(readOnly||busy()||running(productionView().production.status)||!works?.hasCurrent())return;
    const own=epoch,workId=works.getActiveId(),requestKey='awiw.ai-influencer.request.'+workId;
    try{
      if(!viewProps().canGenerate)return;
      draft=effectiveDraft();
      if(!draft.characterId&&current())draft.characterId=current().id;
      if(!draft.environmentId)draft.environmentId=executionEnvironment();
      await flushCurrent(workId);if(own!==epoch||!host)return;let pending;try{pending=JSON.parse(storage.getItem(requestKey)||'null');}catch{}
      const fingerprint=JSON.stringify(snapshot().draft);if(pending&&pending.fingerprint!==fingerprint)throw new Error(tr('uncertainRequest'));
      const requestId=pending?.requestId||(production?.canResume?production.requestId:null)||host.ownerDocument.defaultView.crypto.randomUUID();storage.setItem(requestKey,JSON.stringify({requestId,fingerprint}));submitting=true;error='';render();
      const result=await api(productionRoute('/generate'),{revision:works.getRevision(),requestId});if(!result.canResume)storage.removeItem(requestKey);
      if(own!==epoch||!host||workId!==works.getActiveId())return;production=result;selectedAssetId='';await recoverProductionReceipt();
    }catch(cause){if(cause.status>=400&&cause.status<500)storage?.removeItem(requestKey);if(own===epoch&&host){error=cause.message;toast(error,{kind:'error'});void readProduction();}}
    finally{if(own===epoch&&host){submitting=false;render();schedulePoll();}}
  }
  async function stop(){
    if(readOnly||submitting||!running(productionView().production.status))return;
    const requestId=production?.production?.requestId||production?.requestId;if(!requestId)return;const own=epoch,workId=works.getActiveId();submitting=true;render();
    try{const result=await api(productionRoute('/stop'),{requestId});if(own===epoch&&host&&workId===works.getActiveId())production=result;}
    catch(cause){if(own===epoch&&host)error=cause.message;}
    finally{if(own===epoch&&host){submitting=false;render();schedulePoll();}}
  }
  async function selectResult(assetId){
    if(readOnly||busy()||!productionView().takes.some(item=>item.assetId===assetId))return;
    const own=epoch,workId=works.getActiveId();await flushCurrent(workId);submitting=true;render();
    try{const result=await api(productionRoute('/select'),{assetId});if(own!==epoch||!host||workId!==works.getActiveId())return;production=result;selectedAssetId=assetId;await recoverProductionReceipt();}
    finally{if(own===epoch&&host){submitting=false;render();await assistant.refresh();}}
  }
  async function recoverProductionReceipt(){
    // Inputs were flushed before this owned mutation and remain locked. The
    // work session's own recovery lock still blocks navigation; the completed
    // mutation must not be mistaken for a concurrently edited active work.
    acknowledgingProduction=true;
    try{await works.recover();}finally{acknowledgingProduction=false;}
  }
  async function openAiMaterial(selection){
    const workId=works?.getActiveId(),id=selection?.target?.nodeId,own=epoch;
    if(busy()||!workId||selection.projectId!==workId||selection.stale||!identifier(id))return;
    await flushCurrent(workId);
    if(host&&own===epoch&&workId===works.getActiveId())navigate('director/ai-influencer?view=ai&work='+encodeURIComponent(workId)+'&material='+encodeURIComponent(id));
  }
  function setField(node){
    const field=node.dataset.aiField;
    if(field==='actionExample'){selectedExampleId=node.value;render();return;}
    if(field==='audioMode')draft=applyInfluencerAudioMode(draft,node.value);
    else if(field==='dimensions'||field==='aspect'){const [width,height]=node.value.split('x').map(Number);if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height))return;draft.width=width;draft.height=height;}
    else{const value=node.type==='checkbox'?node.checked:node.type==='number'?(node.value===''?null:Number(node.value)):node.value;if(field.startsWith('output.'))draft.output={...draft.output,[field.slice(7)]:value};else draft[field]=value;}
    if(field==='samplingProfileId')draft.steps=null;
    if(field==='promptOverride')try{if(node.value===buildInfluencerPrompt({...draft,promptOverride:''},references()))draft.promptOverride='';}catch{/* Keep an authored override while other fields are being corrected. */}persist();
    if(node.tagName==='SELECT'||node.type==='checkbox'||field==='environmentId')render();paintSceneList();const generated=page.querySelector('[data-ai-prompt]');if(generated&&!draft.promptOverride&&generated!==node)generated.value=prompt();
  }
  async function browseOutput(){
    const output=catalog?.options?.output;if(readOnly||busy()||!output?.browseable||!output.root)return;
    const own=epoch,workId=works.getActiveId(),folder=await folderPicker.choose({initialPath:output.root,title:tr('chooseOutputFolder'),signal:events.signal});if(!folder||own!==epoch||workId!==works.getActiveId())return;
    const relative=relativeOutputFolder(output.root,folder);if(relative===null||relative==='.')throw new Error(tr('outsideOutput'));draft.output={...draft.output,folder:relative};persist();render();
  }
  async function action(node){
    const name=node.dataset.aiAction,id=node.dataset.id||node.dataset.value;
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
    if(name==='reference'||name==='preview-reference'){const character=current(),row=Object.entries(character?.references||{}).map(([role,value])=>({...value,role})).find(item=>item.assetId===id||item.role===id)||character?.candidates?.filter(item=>item.assetId===id).map(item=>({...item,role:'portrait'}))[0];if(row)preview.open({mediaType:'image',mediaUrl:assetUrl(row.assetId),title:tr('role_'+row.role)},{origin:node});return;}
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
    if(name==='character'&&characters.some(item=>item.id===id)){draft.characterId=id;draft.referenceRole='portrait';castPickerOpen=false;}
    if(name==='preset'&&INFLUENCER_PRESETS.some(item=>item.id===id))draft.preset=id;
    if(name==='reset-prompt')draft.promptOverride='';if(name==='reset')draft=createInfluencerDraft({characterId:draft.characterId,environmentId:draft.environmentId});persist();render();
  }
  function mount(target,{restoreCurrent=false}={}){
    unmount();host=target;events=new host.ownerDocument.defaultView.AbortController();const signal=events.signal;
    host.innerHTML=`<div class="ai-influencer creation-workbench aii-refresh${aiMode?' ai-influencer-create aii-ai-mode':''}"><div data-ai-workbar></div><div class="aii-body aii-shell" data-aic-body>${aiMode?'<aside class="aiic-chat"><div data-aic-chat></div></aside>':''}<main data-ai-page></main></div><div data-aic-empty hidden></div></div>`;
    page=host.querySelector('[data-ai-page]');workbar=host.querySelector('[data-ai-workbar]');
    render();
    host.addEventListener('click',event=>{const node=event.target.closest('[data-ai-action]');if(node&&!node.disabled)void action(node).catch(cause=>{error=cause.message;toast(error,{kind:'error'});paintStatus();});},{signal});
    host.addEventListener('input',event=>{const node=event.target;if(readOnly||busy()||!node.matches('[data-ai-field]')||node.tagName==='SELECT'||node.type==='checkbox')return;setField(node);},{signal});
    host.addEventListener('change',event=>{const node=event.target;if(readOnly||busy()||!node.matches('[data-ai-field]')||node.disabled)return;if(node.tagName==='SELECT'||node.type==='checkbox'){const environment=node.dataset.aiField==='environmentId';setField(node);if(environment)void refresh();}else if(node.type==='number')render();},{signal});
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
  function unmount(){epoch++;setupRead++;clearTimeout(pollTimer);clearTimeout(changedTimer);recovering=null;requestedMaterial='';assistant.unmount();assistantAttached=false;projection=null;centerView='scene';pollPromise=null;setupWorkId='';mountReady=false;preview.close();folderPicker.cancel();works?.unmount();events?.abort();loading=false;submitting=false;host=null;page=null;workbar=null;}
  function showHome(){if(!host||busy())return false;if(works?.showHome()===false)return false;void works.createWork().catch(cause=>{error=cause.message;render();});return true;}
  return {mount,unmount,showHome};
}
