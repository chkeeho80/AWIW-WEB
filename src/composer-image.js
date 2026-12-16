import { placeImagePromptDock } from './composer-image-layout.js';
import { mountPromptPair } from './reminique-prompt-pair.js';
import { takeOnePicture } from './reminique-one-picture.js';
import { rememberPictureReview, showPictureReview } from './reminique-picture-evaluation.js';
import { imagePostprocessingSummaryRows } from './image-postprocessing-summary.js';
import { imageRecentWorkItem, imageRecentWorkRequests } from './composer-recent-image.js';
export { imageRecentWorkItem, imageRecentWorkRequests } from './composer-recent-image.js';
import { builtinPreparationHint, readBuiltinPreparation } from './comfy-preparation.js';
import { engineDown, onEngineReady, reportEngine, reportEngineError, useEngine, watchEnvironments } from './comfy-engine.js';
import { composerExecutionBinding, composerEnvironmentBinding, newComposerEnvironment, retainComposerEnvironment, composerExecutionRequest, environmentFingerprint } from './composer-execution-environment.js';
import { restoreComposerJobEnvironments, rememberComposerJobEnvironment, composerJobEnvironment, composerJobEnvironmentGroups } from './composer-job-environments.js';
import { t, getLocale } from './i18n.js';
import { composerHint, modelHubTarget } from './composer-hints.js';
import './locales/composer-image.js';
import { createComposerLoraPicker } from './composer-lora-picker.js';
import { resolveComposerLoraAsset, safeComposerLoraPreviewUrl } from './composer-lora-assets.js';
import { cleanupPrompt } from './prompt-cleanup.js';
import { hasPromptTrigger, insertPromptTriggers, relativeOutputFolder } from './composer-prompt-tools.js';
import { createFolderPicker } from './folder-picker.js';
import { createImageEditorWorkspace as createImageEditor } from './image-editor-workspace.js';
import { createImageEditSourcePicker } from './image-edit-source-picker.js';
import { createImageRemixAssistant } from './image-remix.js';
import { createImageRemixStage } from './composer-image-remix-stage.js';
import { createComposerAiSetup } from './composer-ai-setup.js';
import { patchAssetWorkspace } from './asset-dom.js';
import { renderComposerExecution, paintComposerExecution } from './composer-execution.js';
import { renderComposerIconButton, renderComposerIconLink } from './composer-controls.js';
import { renderIcon } from './icons.js';
import { composerOutputText, renderComposerOutputSettings, renderComposerOutputFolder } from './composer-output-settings.js';
import { bindComposerSplitters, readPanelGeometry } from './composer-regions.js';
import { createComposerWorkSession, composerWorkEntry } from './composer-work-session.js';
import { imageWorkSupportsWorkspace } from './image-workspace-kind.js';
import { renderComposerStart, composerStartText } from './composer-start.js';
import { composerRecentItems, updateComposerRecentPreview } from './composer-recent.js';
import { createComposerHomePainter } from './composer-home-dom.js';
import { imageGenerationSettings } from './image-generation-settings.js';
import { restoreCharacterEditSession, characterEditSaveBinding, characterEditOutputContext, recordCharacterEditSaved, applyCharacterEditSaved } from './character-edit-session.js';
import './locales/character-edit.js';
import { createStageFrame, renderStageRecipe, paintStageRecipe, paintStageWash } from './create-stage-frame.js';
import { createImageMaterials, restoreImageMaterials, restoreImageMaterialRuns, composeImagePrompt } from './composer-image-materials.js';
import './locales/create-stage-frame.js';
import { mountImageSettingsDeck } from './composer-image-settings-deck.js';
import { libraryHasResult } from './create-library-check.js';
import { bindStageTilt } from './stage-motion.js';

const STORAGE = 'awiw.composer.image.v1';
const tr = (key, values) => t('composerImage.' + key, values);
const st = (key, values) => t('createStage.' + key, values);
const active = job => ['queued', 'running'].includes(job?.status);
const clone = value => JSON.parse(JSON.stringify(value));
const defaults = () => ({recipeId:'', prompt:'', negativePrompt:'', width:1024, height:1024, modelName:'', clipName1:'', clipName2:'', vaeName:'', generation:{seed:0,steps:8,cfg:1,sampler:'euler',scheduler:'simple'}, loras:[], output:{format:'png',quality:95,pngCompression:4,embedWorkflow:true,subfolder:''}, includeRefiner:false,refiner:{mode:'polish',strength:0.55},includeUpscale:false,upscale:{target:'4k',tileSize:0,tileOverlap:128}});
// The only workspace boundary separates all authoring controls from the result.
// Old LoRA rail widths and collapsed preferences intentionally do not participate.
function imageComposerResultMinimum(available,gap,collapsedColumns){
  return collapsedColumns.settings||collapsedColumns.result?320:Math.min(available*.7,Math.max(320,available-gap-1400));
}
export function imageComposerColumnLayout({availableWidth,previewHeight,ratio=2/3,collapsedColumns={},preferredWidths={},dividerWidth=12,collapsedWidth=20}){
  const available=Math.max(0,Number.isFinite(availableWidth)?availableWidth:1600),height=Math.max(280,Math.min(1280,Number.isFinite(previewHeight)?previewHeight:620));
  const collapsed=Math.max(0,Number.isFinite(collapsedWidth)?collapsedWidth:20),gap=Math.min(available,Math.max(0,Number.isFinite(dividerWidth)?dividerWidth:12));
  const room=Math.max(0,available-gap),minimum=Math.min(320,room/2),previewWidthLimit=Math.max(840,height/620*840);
  const preferred=Number.isFinite(preferredWidths.result)?Math.max(0,preferredWidths.result):Math.max(320,Math.min(previewWidthLimit,height*(Number.isFinite(ratio)&&ratio>0?ratio:2/3)+36));
  const widths={settings:0,result:0};
  if(collapsedColumns.settings&&collapsedColumns.result){widths.settings=Math.min(collapsed,room/2);widths.result=Math.min(collapsed,room-widths.settings);}
  else if(collapsedColumns.settings){widths.settings=Math.min(collapsed,room);widths.result=room-widths.settings;}
  else if(collapsedColumns.result){widths.result=Math.min(collapsed,room);widths.settings=room-widths.result;}
  else{widths.result=Math.min(room-minimum,Math.max(minimum,preferred,imageComposerResultMinimum(available,gap,collapsedColumns)));widths.settings=room-widths.result;}
  return {widths,workspaceWidth:available};
}
const imageOutputFiles=job=>(job?.files||[]).filter(file=>/\.(?:png|jpe?g|webp|avif)$/i.test(file.filename)&&file.type==='output'&&typeof file.url==='string'&&file.url.startsWith('/api/comfy/'));

function ownedImagePreview(job, environmentId, preview) {
  if (job?.progress?.status === 'disconnected' || !preview || preview.environmentId !== environmentId
    || preview.promptId !== job.promptId || typeof preview.revision !== 'string' || typeof preview.url !== 'string') return null;
  const expected = `/api/comfy/environments/${encodeURIComponent(environmentId)}/preview?${new URLSearchParams({ promptId: job.promptId, revision: preview.revision })}`;
  return preview.url === expected ? preview : null;
}
export function imageJobPreview(job, environmentId) {
  return job?.status === 'running' ? ownedImagePreview(job, environmentId, job.preview) : null;
}
export function imageJobBasePreview(job, environmentId) {
  if (!['running','complete'].includes(job?.status) || imageOutputFiles(job).length || job.basePreview?.kind !== 'base') return null;
  return ownedImagePreview(job, environmentId, job.basePreview);
}
export function restoreImageDraft(value) {
  const base = defaults();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return base;
  for (const key of ['recipeId','prompt','negativePrompt','modelName','clipName1','clipName2','vaeName']) if (typeof value[key] === 'string') base[key] = value[key].slice(0, key.includes('rompt') ? 262144 : 1024);
  for (const key of ['width','height']) if (Number.isInteger(value[key])) base[key] = value[key];
  for (const key of ['includeRefiner','includeUpscale']) if (typeof value[key] === 'boolean') base[key] = value[key];
  for (const group of ['generation','output','refiner','upscale']) if (value[group] && typeof value[group] === 'object') for (const key of Object.keys(base[group])) if (typeof value[group][key] === typeof base[group][key]) base[group][key] = value[group][key];
  if (Array.isArray(value.loras)) base.loras=value.loras.filter(row=>row&&typeof row.name==='string').slice(0,64).map(row=>({name:row.name,strengthModel:Number.isFinite(row.strengthModel)?row.strengthModel:1,strengthClip:Number.isFinite(row.strengthClip)?row.strengthClip:1}));
  return base;
}

export function createImageComposer({escapeHtml,icon=()=>'',toast=()=>{},navigate=()=>{},openWorkflow=()=>{},openVideo,receiveCharacterEdit,fetcher=(...args)=>fetch(...args),storage,workStore,pollMs=1800,livePollMs=pollMs===1800?500:pollMs,folderPicker,loadEditorBitmap,loadBasicEditor}={}) {
  if(storage===undefined)try{storage=globalThis.localStorage;}catch{storage=null;}
  const esc=escapeHtml||(value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  let saved;try{saved=JSON.parse(storage?.getItem(STORAGE)||'null');}catch{}
  let workspace='create',workWorkspace=saved?.workspace;
  const lastWorkspaceWork=new Map();
  const editing=()=>workspace==='edit';
  const workspaceRoute=()=>editing()?'edit/image':'composer/image';
  let preserveModelSelection=saved?.preserveModelSelection===true;
  const picker=folderPicker||createFolderPicker({esc,icon});
  let cleanupUndo=null,cleanupNewlines=['keep','comma','space'].includes(saved?.cleanupNewlines)?saved.cleanupNewlines:'keep';
  const loraLabels=Object.fromEntries(Object.entries(saved?.loraLabels||{}).filter(([key,value])=>key.length<1400&&typeof value==='string').slice(-256));
  const state={draft:restoreImageDraft(saved?.draft),random:saved?.random!==false,environmentId:saved?.environmentId||'',environments:[],catalog:null,loading:true,submitting:false,uncertain:saved?.imageUncertain===true,error:'',connectionError:'',historyError:'',storageError:typeof storage?.setItem!=='function',jobs:[],selectedId:typeof saved?.selectedId==='string'?saved.selectedId:'',selected:null,file:Number.isInteger(saved?.file)&&saved.file>=0?saved.file:0,canceling:false};
  state.executionBinding = composerExecutionBinding(saved?.executionBinding);
  const jobIds=value=>Array.isArray(value)?[...new Set(value.filter(id=>typeof id==='string'&&id&&id.length<=1024))].slice(-256):null;
  let workJobIds=jobIds(saved?.jobIds);
  let historyEnvironmentId=saved?.historyEnvironmentId||state.environmentId;
  state.jobEnvironments=restoreComposerJobEnvironments(saved?.jobEnvironments,[...(workJobIds||[]),state.selectedId].filter(Boolean),state.environmentId);
  const manualTileSize=value=>Number.isInteger(value)&&value>=64&&value<=4096&&value%64===0;
  let upscaleManualTileSize=manualTileSize(state.draft.upscale.tileSize)?state.draft.upscale.tileSize:manualTileSize(saved?.upscaleManualTileSize)?saved.upscaleManualTileSize:1024;
  let loraViewPreference=typeof saved?.loraAdvanced==='boolean'?saved.loraAdvanced:null;
  const loraAdvancedByName=Object.fromEntries(Object.entries(saved?.loraAdvancedByName||{}).filter(([key,value])=>key.length<1400&&typeof value==='boolean').slice(-256));
  const collapsedColumns=Object.fromEntries(['settings','result'].map(name=>[name,saved?.collapsedColumns?.[name]===true]));
  if(collapsedColumns.settings&&collapsedColumns.result)collapsedColumns.result=false;
  const columnFocus=new Map();
  // Until the first engine check settles, the dock says nothing: no launcher, no
  // 'not ready' text and no generation gauge for a check that is not a generation.
  let host,epoch=0,controller,timer,polling=false,checking=false,settled=false,liveChecking=false,environmentStamp='',resultHtml='',stageHtml='',loraHydrating=false,loraController,layoutObserver,splitters,nextPollAt=0;
  const recentPreviews=new Map(),recentJobs=new Map();let recentHydration,recentController,recentRetry;
  const executionNoticeMarkup=new WeakMap();
  let pendingImage=saved?.pendingImage||null,pendingNeedsConfirmation=saved?.pendingNeedsConfirmation===true,editorVisible=saved?.editorVisible===true,editorStarted=false,choosingSource=saved?.choosingSource!==false,sourceOpening=false,sourceRevision=0;
  let resolveSourceConfirmation=null,editSourceError='',sourceOpeningCharacter=null;
  let workSession,applyingWork=false,mountingWork=false,unmounting=false,editorRestored=false,pendingEntry=null,entryPromise=null,workRevision=0,refreshQueued=false,paintedFormContext='';
  let retainedEditorState=saved?.editor||null,editorMounted=false,editorPreparing=false,editorReadyPromise=null,createDomReady=false,editDomReady=false,sourcePickerMounted=false;
  const paintHome=createComposerHomePainter();
  let imageDeck=null;
  const stageFrame=createStageFrame({kind:'image',storage,onToggle:opened=>{if(opened)materialsUi.close();},sections:{model:'.ci-model',lora:'[data-ci-loras]',size:'.ci-generation',sampling:'.ci-generation-grid',seed:'.ci-seed-setting',finish:'.studio-finishing',output:'.ci-output',avoid:'.ci-prompt-options'}});
  // Prompt materials chosen in the composer: one per category, saved with the work. A run remembers the sentence
  // as it was written and the materials it used, so using its settings again does not add them twice.
  let imageMaterials=restoreImageMaterials(saved?.materials),materialRuns=restoreImageMaterialRuns(saved?.materialRuns,workJobIds||[]);
  const materialsUi=createImageMaterials({fetcher,esc,getHost:()=>host,getMaterials:()=>imageMaterials,setMaterials:value=>{imageMaterials=value;if(!applyingWork)persist();},isLocked:()=>editorVisible||state.submitting||state.uncertain,onOpen:()=>stageFrame.close()});
  // Remix of a result, on the stage: three new pictures from the lines chosen to change.
  async function makeRemixPictures({sourceJobId,runId,candidates,reference}){
    if(reference){
      // The picture itself is the reference: a whole-frame edit (complete white selection) by the reference-edit engine.
      const canvas=document.createElement('canvas'),ids=[];canvas.width=reference.width;canvas.height=reference.height;const pen=canvas.getContext('2d');pen.fillStyle='#fff';pen.fillRect(0,0,canvas.width,canvas.height);const maskDataUrl=canvas.toDataURL('image/png');
      for(const instruction of reference.instructions){
        const data=await api(path('/image/edit/generate'),{sourceId:reference.sourceId,operation:'modify',engine:reference.engine,maskDataUrl,replacementPrompt:instruction}),job=data.job,jobId=data.promptId||job?.promptId||data.prompt_id;
        rememberComposerJobEnvironment(state,jobId);if(workJobIds!==null&&!workJobIds.includes(jobId))workJobIds.push(jobId);
        state.jobs=[{...job,promptId:jobId,purpose:'edit',settings:data.settings||job?.settings},...state.jobs.filter(item=>item.promptId!==jobId)];ids.push(jobId);
      }
      persist();paintResults();void poll();return ids;
    }
    let from=sourceJobId;for(let i=0;i<8&&remixStage.referenceIds().includes(from)&&remixStage.parentOf(from);i++)from=remixStage.parentOf(from);
    const found=state.jobs.find(item=>item.promptId===from)||(state.selected?.promptId===from?state.selected:null),source=found?.purpose?null:found;
    const base=restoreImageDraft(source?.settings||state.draft),ids=[];
    for(const candidate of candidates){
      const settings=clone(base),buffer=new Uint32Array(1);globalThis.crypto.getRandomValues(buffer);settings.prompt=candidate.positivePrompt;settings.generation.seed=buffer[0];
      const data=await api(path('/image/generate'),{settings,remix:{runId,candidateId:candidate.id}}),job=data.job,jobId=job?.promptId||data.prompt_id;
      rememberComposerJobEnvironment(state,jobId);if(workJobIds!==null&&!workJobIds.includes(jobId))workJobIds.push(jobId);
      state.jobs=[{...job,promptId:jobId,settings:data.settings||job?.settings||settings},...state.jobs.filter(item=>item.promptId!==jobId)];ids.push(jobId);
    }
    persist();paintResults();void poll();return ids;
  }
  // The AI on this PC (the reader and the writer the remix needs) is prepared in the shared settings window, opened from where it is missing.
  const aiSetup=createComposerAiSetup({fetcher,toast,onClose:()=>remixStage.retry()});
  const remixStage=createImageRemixStage({fetcher,esc,getHost:()=>host,openSetup:()=>aiSetup.open(),getContext:()=>({environmentId:state.environmentId,locked:editorVisible||state.submitting||state.uncertain||!workSession.hasCurrent()}),
    picture:id=>{const job=state.jobs.find(item=>item.promptId===id);if(!job)return null;const file=imageFiles(job)[0],preview=!file?imageJobPreview(job,composerJobEnvironment(state,id)):null;
      return {url:file?.url||'',previewUrl:preview?.url||'',failed:['failed','canceled','interrupted','error'].includes(job.status),error:job.error||''};},
    makePictures:makeRemixPictures,selectJob:async id=>{state.peek=null;state.selectedId=id;state.selected=null;state.file=0;await loadJob(id);persist();},onChange:()=>{if(!applyingWork)persist();}});
  remixStage.restoreState(saved?.remixStage,workJobIds);
  // A picture of the person's own (no prompt behind it) can start a remix: it is read like a result and three pictures are made from it.
  // It is not added to the Library; only the pictures made from it are results.
  let photoUrl='';
  const photoAllowed=()=>workSession?.hasCurrent()&&!editorVisible&&!state.submitting&&!state.uncertain&&!remixStage.isOpen();
  function startFromPhoto(file){
    if(!file||!photoAllowed())return;
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)){toast(st('photoKind'));return;}
    if(file.size>30*1024*1024){toast(st('photoLarge'));return;}
    if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl=URL.createObjectURL(file);
    void remixStage.open({promptId:'photo-'+globalThis.crypto.randomUUID()},{url:photoUrl,blob:file,filename:String(file.name||'photo.png').slice(0,120)});
  }
  const takeRunMaterials=id=>{const run=materialRuns[id];imageMaterials=run?clone(run.materials):[];if(run)state.draft.prompt=run.prompt;};
  const readWorkContext=()=>({revision:workRevision,id:workSession?.getActiveId()||''});
  let promptPair,onePicture;
  const sameWorkContext=context=>context.revision===workRevision&&context.id===(workSession?.getActiveId()||'');
  const formContext=()=>JSON.stringify({work:workSession?.getActiveId()||'',environment:state.environmentId,catalog:state.catalog,recipe:state.draft.recipeId,locale:getLocale()});
  let editorEnvironmentCheck={key:'',ready:false,succeeded:false};
  let characterEdit=restoreCharacterEditSession(saved?.characterEdit),characterEditPresent=Object.hasOwn(saved||{},'characterEdit'),characterEditBusy=false,characterEditError='';
  function createEditor(){let owner;owner=createImageEditor({fetcher,escapeHtml:esc,navigate,...(loadEditorBitmap?{loadBitmap:loadEditorBitmap}:{}),...(loadBasicEditor?{loadEditor:loadBasicEditor}:{}),getModeHost:()=>host?.querySelector('[data-ci-edit-modes]'),getWorkTitle:()=>host?.querySelector('.composer-work-tab-button[aria-selected="true"]')?.title||'',renderSaveButton:()=>workSession?.renderSaveButton()||'',getSaveContext:()=>characterEditSaveBinding(characterEdit,workSession?.getActiveId()),getCharacterContext:()=>characterEditOutputContext(characterEdit),onSaved:(asset,binding)=>{if(editor!==owner)return;const next=recordCharacterEditSaved(characterEdit,asset,binding,workSession?.getActiveId());if(next){characterEdit=next;characterEditError='';persist();paintCharacterEdit();}},onBack:()=>{choosingSource=true;paintEditorMode();persist();},onAddSource:(kind,assetId)=>{if(mountingWork||editorPreparing||sourceOpening||!editorSession().canChangeSource)return;if(kind==='asset'){if(typeof assetId==='string'&&assetId)void beginImageEdit({assetId},{activate:editorVisible});}else if(kind==='assets')sourcePicker.openAssets();else sourcePicker.openFile();},onStateChange:()=>{if(editor!==owner||!editorMounted)return;paintEditorMode();if(!applyingWork&&editorRestored)persist();}});return owner;}
  let editor=createEditor();
  const sourcePicker=createImageEditSourcePicker({escapeHtml:esc,icon,fetcher,toast,dialogContainer:element=>element.ownerDocument.body,onError:message=>{editSourceError=message;paintEditorMode();},onChoose:value=>beginImageEdit(value,{activate:editorVisible})});
  const remix=createImageRemixAssistant({fetcher,escapeHtml:esc,icon,pollMs,getContext:()=>({workId:workSession?.getActiveId()||'',environmentId:state.environmentId,prompt:state.draft.prompt,negativePrompt:state.draft.negativePrompt,disabled:editorVisible||state.submitting||state.uncertain||state.loading||Boolean(executionJob())}),applyPrompt:value=>{if(!workSession.hasCurrent()||editorVisible||state.submitting||state.uncertain)return false;cleanupUndo=null;state.draft.prompt=value.prompt;state.draft.negativePrompt=value.negativePrompt;persist();updatePromptFields();return true;},onChange:()=>{if(!applyingWork)persist();paintRemixToggle();},onBusyChange:()=>{workSession?.paint();paintConnection();}});
  /* The old remix panel has no way in any more: a work saved with it open must not bring it back. */
  remix.restoreState(saved?.remix?{...saved.remix,opened:false}:saved?.remix);
  let remixHost=null;
  // The picker is transient navigation. A work with a source (or an admitted
  // AI operation) must reopen its editor instead of saving an empty chooser.
  function snapshot(){const editState=!sourceOpening&&editorMounted&&editorRestored?editor.exportState():retainedEditorState,editContext=sourceOpening?sourceOpeningCharacter:characterEdit;return clone({...(['edit-image','create-image'].includes(workWorkspace)?{workspace:workWorkspace}:{}),draft:state.draft,random:state.random,preserveModelSelection,environmentId:state.environmentId,executionBinding:state.executionBinding,remix:remix.exportState(),loraLabels,loraAdvancedByName,cleanupNewlines,upscaleManualTileSize,materials:imageMaterials,materialRuns,remixStage:remixStage.exportState(),collapsedColumns,...(loraViewPreference===null?{}:{loraAdvanced:loraViewPreference}),editorVisible,choosingSource:!editing()&&!retainedSource(editState)&&!retainedAiPending(editState),editor:editState,...(characterEditPresent||editContext?{characterEdit:editContext}:{}),selectedId:state.selectedId,file:state.file,jobIds:workJobIds,historyEnvironmentId,jobEnvironments:state.jobEnvironments,imageUncertain:state.uncertain||state.submitting,...(pendingImage&&!pendingImage.imageDataUrl?{pendingImage}:{}),pendingNeedsConfirmation});}
  // Keep the full saved edit outside unmounted owners. Reusing an old AI
  // owner would briefly resume its previous job when mounting the next work.
  function suspendEditor(){if(editorMounted&&editorRestored&&!sourceOpening)retainedEditorState=editor.exportState();editor.unmount();editorMounted=false;editorPreparing=false;editorReadyPromise=null;editorRestored=false;editor=createEditor();}
  function retainedSource(value=retainedEditorState){return value?.workspaceVersion===1?(value.mode==='ai'?value.ai?.source:value.basic?.source):value?.source;}
  function retainedAiPending(value=retainedEditorState){const ai=value?.workspaceVersion===1?value.ai:value;return ai?.uncertain===true||Boolean(ai?.source&&typeof ai.job?.promptId==='string'&&ai.job.promptId)||Boolean(ai?.source&&ai.guideJob?.sourceId===ai.source.id&&typeof ai.guideJob?.promptId==='string'&&ai.guideJob.promptId);}
  function editorSession(){
    if(editorMounted)return editor.getSessionState();
    const value=retainedEditorState;
    // Both editor modes retain the AI owner's admission/recovery lock, even
    // when Basic is selected and that owner's DOM has not been mounted.
    return {hasSource:Boolean(retainedSource()),canChangeSource:!retainedAiPending(),dirty:Boolean(value?.workspaceVersion===1?value.basic?.source||value.ai?.source:value?.source),loading:false};
  }
  async function applySnapshot(value){state.peek=null;
    value=value&&typeof value==='object'?value:{};workRevision++;applyingWork=true;
    try{
      suspendEditor();workWorkspace=value.workspace;retainedEditorState=value.editor?clone(value.editor):null;
      finishSourceConfirmation(false);sourcePicker.cancelPendingRead();sourcePicker.closeAssets({restoreFocus:false});pendingImage=value.pendingImage||null;pendingNeedsConfirmation=value.pendingNeedsConfirmation===true;sourceOpening=false;sourceOpeningCharacter=null;sourceRevision++;
      characterEdit=restoreCharacterEditSession(value.characterEdit);characterEditPresent=Object.hasOwn(value,'characterEdit');characterEditBusy=false;characterEditError='';
      cleanupUndo=null;state.draft=restoreImageDraft(value.draft);state.random=value.random!==false;preserveModelSelection=value.preserveModelSelection===true;state.environmentId=typeof value.environmentId==='string'?value.environmentId:'';state.executionBinding=composerExecutionBinding(value.executionBinding);state.catalog=null;state.selected=null;state.selectedId=typeof value.selectedId==='string'?value.selectedId:'';state.file=Number.isInteger(value.file)&&value.file>=0?value.file:0;
      remix.restoreState(value.remix?{...value.remix,opened:false}:value.remix);
      workJobIds=jobIds(value.jobIds);imageMaterials=restoreImageMaterials(value.materials);materialRuns=restoreImageMaterialRuns(value.materialRuns,workJobIds||[]);materialsUi.close();remixStage.restoreState(value.remixStage,workJobIds);
      historyEnvironmentId=value.historyEnvironmentId||state.environmentId;
      state.jobEnvironments=restoreComposerJobEnvironments(value.jobEnvironments,[...(workJobIds||[]),state.selectedId].filter(Boolean),state.environmentId);
      state.jobs=[];state.error='';state.connectionError='';state.historyError='';state.uncertain=value.imageUncertain===true;
      cleanupNewlines=['keep','comma','space'].includes(value.cleanupNewlines)?value.cleanupNewlines:'keep';
      upscaleManualTileSize=manualTileSize(state.draft.upscale.tileSize)?state.draft.upscale.tileSize:manualTileSize(value.upscaleManualTileSize)?value.upscaleManualTileSize:1024;
      for(const key of Object.keys(loraLabels))delete loraLabels[key];Object.assign(loraLabels,Object.fromEntries(Object.entries(value.loraLabels||{}).filter(([key,label])=>key.length<1400&&typeof label==='string').slice(-256)));
      loraViewPreference=typeof value.loraAdvanced==='boolean'?value.loraAdvanced:null;for(const key of Object.keys(loraAdvancedByName))delete loraAdvancedByName[key];Object.assign(loraAdvancedByName,Object.fromEntries(Object.entries(value.loraAdvancedByName||{}).filter(([key,advanced])=>key.length<1400&&typeof advanced==='boolean').slice(-256)));const modelPanel=host?.querySelector('[data-ci-model-settings]');if(modelPanel?.open)modelPanel.close();
      for(const name of Object.keys(collapsedColumns))collapsedColumns[name]=value.collapsedColumns?.[name]===true;if(collapsedColumns.settings&&collapsedColumns.result)collapsedColumns.result=false;
      loraController?.abort();loraController=null;loraHydrating=false;loraAttempted.clear();loraPresentations.clear();columnFocus.clear();resultHtml='';stageHtml='';editorVisible=editing();editorStarted=Boolean(retainedSource());choosingSource=!editing()&&!editorStarted&&!retainedAiPending();editSourceError='';
      // Filerobot needs the restored edit pane's measured size. Show it before
      // awaiting canvas readiness rather than relying on a later connection poll.
      paintEditorMode();
      if(editorVisible&&!choosingSource)await ensureEditorReady();
      if(host){paintForm();paintResults();paintConnection();if(editorVisible&&pendingImage)void loadPendingImage();if(!mountingWork)void refresh({silent:true});}
    }finally{applyingWork=false;}
  }
  function newWorkSnapshot(edit=editing()){return {...snapshot(),workspace:edit?'edit-image':'create-image',...newComposerEnvironment(state.environments,state.environmentId),draft:defaults(),materials:[],materialRuns:{},remixStage:null,random:true,preserveModelSelection:false,remix:null,loraAdvancedByName:{},loraAdvanced:null,editor:null,characterEdit:null,editorVisible:edit,choosingSource:!edit,pendingImage:null,pendingNeedsConfirmation:false,selectedId:'',file:0,jobIds:[],historyEnvironmentId:'',jobEnvironments:{},imageUncertain:false,collapsedColumns:{settings:false,result:false}};}
  const legacyDraft=restoreImageDraft(saved?.draft),baseDraft=defaults();
  // Picking a picture to edit is not yet a work: only a real change (a colour or crop step, a selection, words, a result) makes one.
  const text=value=>typeof value==='string'&&Boolean(value.trim());
  const basicEdited=basic=>{
    // Opening a tool fills in neutral values (a full-size crop, a 0 brightness step) and marks the editor busy;
    // only what the edit summary counts as changed (crop, colour, filter, LUT, size, signature) or a saved result is an edit.
    if(!basic?.source)return false;if(basic.savedResult)return true;
    const design=basic.designState||{};
    return Object.keys(design.annotations||{}).length>0||imagePostprocessingSummaryRows({source:basic.source,designState:design,lutId:basic.lutId||'',lutStrength:basic.lutStrength,signature:basic.signature?.id?{}:null}).some(row=>row.changed);
  };
  const aiEdited=ai=>Boolean(ai?.source&&(['generationPrompt','replacementPrompt','scenePrompt','manualReplacementPrompt','manualScenePrompt'].some(key=>text(ai[key]))||ai.hasMask||ai.maskId||ai.points?.length||ai.accepted?.length||ai.candidate||ai.job||ai.jobPoints?.length||ai.comparisonResults?.length||ai.reference||ai.guide||ai.prepared));
  const editorEdited=editor=>Boolean(editor&&(editor.workspaceVersion?basicEdited(editor.basic)||aiEdited(editor.ai):aiEdited(editor)||basicEdited(editor.basic)));
  const authoredImage=value=>Boolean(value.draft?.prompt?.trim()||value.draft?.negativePrompt?.trim()||value.draft?.loras?.length||value.materials?.length||value.jobIds?.length||value.remix?.source||editorEdited(value.editor)||value.characterEdit?.savedAsset);
  const hasLegacyWork=Boolean(legacyDraft.prompt.trim()||legacyDraft.negativePrompt.trim()||legacyDraft.modelName||legacyDraft.clipName1||legacyDraft.clipName2||legacyDraft.vaeName||legacyDraft.loras.length||legacyDraft.includeUpscale||legacyDraft.includeRefiner||legacyDraft.width!==baseDraft.width||legacyDraft.height!==baseDraft.height||['generation','output','refiner','upscale'].some(key=>JSON.stringify(legacyDraft[key])!==JSON.stringify(baseDraft[key]))||saved?.editor?.source||saved?.editor?.job||saved?.editor?.uncertain||saved?.editor?.replacementPrompt?.trim()||saved?.editor?.scenePrompt?.trim()||saved?.pendingImage||saved?.characterEdit||saved?.selectedId||saved?.jobIds?.length||saved?.imageUncertain);
  workSession=createComposerWorkSession({kind:'image',deferEmptyWork:true,saveSettingsOnlyDraft:false,hasAuthoredContent:authoredImage,isAuthoringAction:target=>['size','add-lora','remove-lora','reuse','cleanup-apply','starter','peek-take','photo-start'].includes(target.closest('[data-ci-action]')?.dataset.ciAction),acceptsWork:work=>imageWorkSupportsWorkspace(work,workspace),storage,store:workStore,hasLegacyWork,getSnapshot:snapshot,applySnapshot,createSnapshot:()=>newWorkSnapshot(editing()),duplicateSnapshot:value=>({...value,materialRuns:{},remixStage:null,characterEdit:null,selectedId:'',file:0,jobIds:[],jobEnvironments:{},imageUncertain:false,...(value.editor?{editor:{...value.editor,job:null,uncertain:false,jobKind:'edit',jobPoints:[]}}:{})}),isBusy:()=>Boolean(workSession?.hasCurrent()&&(mountingWork||state.loading||remix.busy()||editorPreparing||state.submitting||state.uncertain||state.canceling||sourceOpening||resolveSourceConfirmation||characterEditBusy||!editorSession().canChangeSource||executionJob())),toast,onLastClose:()=>startWork(editing()),onChange:()=>{paintEditorMode();loadPendingEntry();}});
  function recentWorkKey(work){const snapshot=work.snapshot||{},editor=snapshot.editor||{},ai=editor.workspaceVersion?editor.ai:editor;return JSON.stringify([imageRecentWorkRequests(work),snapshot.file,snapshot.editorVisible,editor.mode,ai?.candidate?.id,ai?.accepted?.at(-1)?.id,ai?.source?.id,editor.basic?.source?.id,editor.basic?.savedResult?.assetId,snapshot.characterEdit?.savedAsset?.assetId]);}
  function recentWorkItem(work){
    const cached=recentPreviews.get(work.id),key=recentWorkKey(work);
    if(cached?.key===key)return {...work,preview:cached.preview,previewStatus:cached.status};
    const requests=imageRecentWorkRequests(work),known=[state.selected,...state.jobs].filter(job=>requests.some(request=>request.promptId===job?.promptId&&request.environmentId===job.environmentId)),item=imageRecentWorkItem(work,known.length?known:undefined);
    return item;
  }
  const recentWorks=()=>workSession.getRecentItems?workSession.getRecentItems():composerRecentItems(workSession.getState().items);
  function startView(){
    if(editing())return '';
    const disabled=mountingWork||!workSession.canCreateWork(),items=recentWorks().map(recentWorkItem),loadingWorks=mountingWork||workSession.getSaveStatus().phase==='loading';
    const statusHtml=`${loadingWorks?`<p data-ci-home-works>${esc(tr('loadingWorks'))}</p>`:''}${state.loading&&!editing()?`<p data-ci-home-preparing>${esc(tr('loading'))}</p>`:''}${!editing()&&(state.error||state.connectionError)?`<p>${esc(state.error||state.connectionError)}</p>`:''}`;
    queueMicrotask(()=>void hydrateRecentPreviews());
    return renderComposerStart({kind:editing()?'image-edit':'image',title:tr(editing()?'editHomeTitle':'createHomeTitle'),description:tr(editing()?'editHomeHelp':'createHomeHelp'),choices:[{label:composerStartText(editing()?'editImage':'createImage'),description:composerStartText(editing()?'editImageHelp':'createImageHelp'),icon:editing()?'action-edit-image':'image',attributes:`data-ci-action="${editing()?'start-edit':'start-create'}"`,disabled}],openDisabled:disabled,toolsHtml:workSession.renderSaveButton({statusOnly:true}),statusHtml,contentHtml:workSession.renderRecent({items,disabled})});
  }
  async function readRecentJob(request,signal){
    const key=request.environmentId+':'+request.promptId,cached=recentJobs.get(key);if(cached&&cached.expires>Date.now()){if(cached.unavailable)throw new Error('Saved image result unavailable.');return cached.promise||cached.job;}
    const pending=(async()=>{const url=`/api/comfy/environments/${encodeURIComponent(request.environmentId)}/image/jobs/${encodeURIComponent(request.promptId)}?view=recent`,response=await fetcher(url,{signal}),data=await response.json();if(!response.ok)throw new Error('Saved image result unavailable.');const job=data.job||data;if(job.promptId!==request.promptId||job.environmentId!==request.environmentId)throw new Error('Saved image result owner mismatch.');return job;})();
    recentJobs.set(key,{promise:pending,expires:Infinity});
    try{const job=await pending;if(signal.aborted){if(recentJobs.get(key)?.promise===pending)recentJobs.delete(key);throw new DOMException('Image recent view changed.','AbortError');}recentJobs.set(key,{job,expires:['queued','running','submitting','unknown'].includes(job.status)?Date.now()+10000:Infinity});while(recentJobs.size>128)recentJobs.delete(recentJobs.keys().next().value);return job;}
    catch(error){if(recentJobs.get(key)?.promise===pending){if(signal.aborted||error.name==='AbortError')recentJobs.delete(key);else recentJobs.set(key,{unavailable:true,expires:Date.now()+30000});}throw error;}
  }
  async function hydrateRecentPreviews(){
    if(editing()||!host||workSession.hasCurrent()||recentHydration)return;
    const own=epoch,rows=recentWorks(),abort=new AbortController();recentController=abort;
    const queue=rows.filter(work=>{const cached=recentPreviews.get(work.id);return !cached||cached.key!==recentWorkKey(work)||cached.expires<=Date.now();});if(!queue.length){recentController=null;return;}
    const publish=(work,key,item)=>{
      if(abort.signal.aborted||own!==epoch)return;
      recentPreviews.delete(work.id);recentPreviews.set(work.id,{key,preview:item.preview,status:item.previewStatus,expires:item.previewStatus==='pending'?Date.now()+10000:item.previewStatus==='unavailable'?Date.now()+30000:Infinity});while(recentPreviews.size>64)recentPreviews.delete(recentPreviews.keys().next().value);
      const current=recentWorks().find(row=>row.id===work.id);
      if(host&&!workSession.hasCurrent()&&current&&recentWorkKey(current)===key)updateComposerRecentPreview(host,work.id,item.preview,{status:item.previewStatus});
    };
    const worker=async()=>{while(queue.length&&!abort.signal.aborted&&host&&!workSession.hasCurrent()){
      const work=queue.shift(),key=recentWorkKey(work),known=imageRecentWorkItem(work,[state.selected,...state.jobs].filter(Boolean));
      if(known.preview||!imageRecentWorkRequests(work).length){publish(work,key,known);continue;}
      const jobs=[];let unavailable=false;
      for(const request of imageRecentWorkRequests(work)){
        if(abort.signal.aborted||workSession.hasCurrent())break;
        try{
          const job=await readRecentJob(request,abort.signal);jobs.push(job);
          if(imageRecentWorkItem(work,jobs).preview)break;
        }catch(error){if(error.name==='AbortError'||abort.signal.aborted)return;unavailable=true;}
      }
      publish(work,key,imageRecentWorkItem(work,jobs,{unavailable}));
    }};
    const pending=Promise.allSettled([worker(),worker()]);recentHydration=pending;
    try{await pending;}finally{if(recentHydration===pending)recentHydration=null;if(recentController===abort)recentController=null;if(own!==epoch&&host&&!workSession.hasCurrent())queueMicrotask(()=>void hydrateRecentPreviews());else if(host&&!workSession.hasCurrent()&&rows.some(work=>recentPreviews.get(work.id)?.status==='pending')){clearTimeout(recentRetry);recentRetry=setTimeout(()=>void hydrateRecentPreviews(),10000);recentRetry.unref?.();}}
  }
  async function startWork(edit=false,entry){const next=newWorkSnapshot(edit);if(entry?.kind==='image'){next.pendingImage=entry.value;next.characterEdit=restoreCharacterEditSession(entry.value.characterEdit);}if(entry?.kind==='prompt'){next.draft.prompt=entry.value.text.slice(0,262144);next.draft.negativePrompt=typeof entry.value.negativePrompt==='string'?entry.value.negativePrompt.slice(0,262144):'';}if(entry?.kind==='settings'){next.draft=restoreImageDraft(entry.value.settings);next.random=false;next.preserveModelSelection=true;}// A picture brought in to edit stays an unsaved draft until something in it is changed, like an empty editor.
    return workSession.createWork({snapshot:next,transient:!entry||entry.kind==='image'&&!next.characterEdit,...(next.characterEdit?{title:t('characterEdit.title',{name:next.characterEdit.context.characterName||t('characterEdit.unnamed')})}:entry?.kind==='settings'?{title:tr('reusedImageName',{name:String(entry.value.name||tr('title')).replace(/\.[^./\\]+$/,'').slice(0,130)})}:{})});}
  function loadPendingEntry(){
    if(!host||unmounting||mountingWork||polling||entryPromise||!pendingEntry||!workSession.canCreateWork())return;
    // Hash navigation runs after queued microtasks. An incoming source must
    // wait for Edit to mount rather than capturing it into the old Create work.
    if((pendingEntry.kind==='image')!==editing())return;
    const own=epoch,entry=pendingEntry;pendingEntry=null;
    entryPromise=(async()=>{
      if(entry.workId&&(!workSession.hasCurrent()||workSession.getActiveId()!==entry.workId)){
        const opened=await workSession.openWork(entry.workId);
        if(own!==epoch||!host)return;
        if(!opened){pendingEntry??=entry;return;}
      }
      if(own!==epoch||!host)return;
      if(entry.kind==='pair'){
        const {settings,environment,title,changedMessage}=entry.value;
        const grant=entry.value.approval && takeOnePicture(entry.value);
        if(entry.value.approval && !grant){toast(changedMessage);return;}
        const previous=readWorkContext();
        try {
          const {items}=await api('/environments');
          if(own!==epoch||!host)return;
          if(!sameWorkContext(previous)||!workSession.canCreateWork()||
              (entry.value.promptAtClick!==undefined&&entry.value.promptAtClick!==state.draft.prompt)||
              JSON.stringify(newComposerEnvironment(items))!==JSON.stringify(environment)||
              !items.some(row=>row.id===environment.environmentId&&row.runtimeState==='ready')){
            toast(changedMessage);return;
          }
          state.environments=items;
          const next=newWorkSnapshot(false);
          next.draft=restoreImageDraft(settings);
          next.preserveModelSelection=true;
          if(!await workSession.createWork({snapshot:next,title})){
            if(own===epoch)toast(tr('reuseBusy'));
            return;
          }
          if(grant && own===epoch)await generateOnePicture(grant,settings,environment,previous);
        } catch {if(own===epoch)toast(changedMessage);}
        return;
      }
      if(entry.kind==='settings'||entry.value?.characterEdit||!workSession.hasCurrent()){
        const started=await startWork(entry.kind==='image',entry);if(!started&&own===epoch)pendingEntry??=entry;
        if(!started||entry.kind!=='photo'||own!==epoch||!host)return;
      }
      if(entry.kind==='photo'){remixStage.close();setEditorMode(false);startFromPhoto(entry.value.file);return;}
      if(entry.kind==='image')await beginImageEdit(entry.value);
      else{
        remix.setGenerationProof(null);setEditorMode(false);cleanupUndo=null;
        state.draft.prompt=entry.value.text.slice(0,262144);
        if(typeof entry.value.negativePrompt==='string')state.draft.negativePrompt=entry.value.negativePrompt.slice(0,262144);
        persist();paintForm();paintEditorMode();toast(tr('imported'));
      }
    })().catch(issue=>{if(own===epoch){pendingEntry??=entry;state.error=issue.message;paintConnection();toast(issue.message);}}).finally(()=>{entryPromise=null;if(own===epoch&&pendingEntry&&pendingEntry!==entry)loadPendingEntry();});
  }
  function setEditorMode(visible){
    if(Boolean(visible)!==editing()){persist();navigate(visible?'edit':'composer','image');return;}
    if(!workSession.hasCurrent())return;
    editorVisible=visible;
    if(!visible)sourcePicker.closeAssets({restoreFocus:false});
    paintEditorMode();
    if(!visible)paintForm();
    if(editorRestored&&!applyingWork)persist();
  }
  function paintCharacterEdit(){
    const target=host?.querySelector('[data-character-edit-return]');if(!target)return;
    target.hidden=!characterEdit;if(!characterEdit){target.innerHTML='';return;}
    const text=key=>t('characterEdit.'+key),closed=characterEdit.canceled||Boolean(characterEdit.appliedAssetId),session=editorSession(),asset=characterEdit.savedAsset;
    const status=characterEditError||text(characterEdit.canceled?'canceled':characterEdit.appliedAssetId?'applied':asset?'saved':'waiting');
    const markup=`<h3>${esc(t('characterEdit.title',{name:characterEdit.context.characterName||text('unnamed')}))}</h3><p>${esc(text('help'))}</p>${asset?`<img width="64" src="/api/gallery/images/${encodeURIComponent(asset.assetId)}/thumbnail" alt="">`:''}<p role="status">${esc(status)}</p><div class="ie-control-actions">${button('character-edit-save',text('save'),{disabled:closed||characterEditBusy||!session.hasSource||!session.canChangeSource})}${button('character-edit-apply',text('apply'),{primary:true,disabled:closed||characterEditBusy||!asset||!session.canChangeSource||typeof receiveCharacterEdit!=='function'})}${button('character-edit-back',text('back'),{disabled:characterEditBusy})}${button('character-edit-cancel',text('cancel'),{disabled:closed||characterEditBusy})}</div>`;
    if(target.innerHTML!==markup)target.innerHTML=markup;
  }
  function paintEditorMode(){
    if(!host||unmounting)return;
    promptPair?.sync();
    const session=editorSession(),empty=!workSession.hasCurrent(),start=host.querySelector('[data-ci-start]');
    if(!empty)recentController?.abort();
    if(start){start.hidden=editing()||!empty;paintHome(start,!editing()&&empty?startView():'');paintSheet();}
    host.querySelector('.ci-workspace').dataset.emptyWorkspace=String(empty);
    const workbar=host.querySelector('[data-composer-workbar]');if(workbar)workbar.hidden=false;
    const modes=host.querySelector('.composer-work-modes');if(modes)modes.hidden=true;
    const editWorkSave=host.querySelector('[data-ci-edit-work-save]');if(editWorkSave)editWorkSave.hidden=empty||!editorVisible||!choosingSource;
    if(empty&&!editing()){host.querySelector('[data-ci-create]').hidden=true;host.querySelector('[data-ci-edit-pane]').hidden=true;host.querySelector('[data-ci-action="change-image"]').hidden=true;host.querySelector('[data-ci-action="resume-edit"]').hidden=true;workSession.paint();return;}
    if(editorVisible)ensureEditDom();else ensureCreateDom();
    host.querySelector('[data-ci-create]').hidden=empty||editorVisible;
    host.querySelector('[data-ci-edit-pane]').hidden=!editorVisible;
    const pickingSource=empty||choosingSource;
    const canvas=host.querySelector('[data-ci-editor]'),landing=host.querySelector('[data-ci-edit-landing]');if(canvas)canvas.hidden=pickingSource;if(landing)landing.hidden=!pickingSource;
    const editHeading=host.querySelector('[data-ci-edit-heading]');if(editHeading)editHeading.hidden=!pickingSource;
    if(!empty&&editorVisible&&!choosingSource&&!mountingWork)void ensureEditorReady();
    for(const tab of host.querySelectorAll('[data-ci-mode]')){
      const selected=(tab.dataset.ciMode==='edit')===editorVisible;
      tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;
    }
    const change=host.querySelector('[data-ci-action="change-image"]');
    change.hidden=empty||!editorVisible||choosingSource;
    change.disabled=mountingWork||editorPreparing||sourceOpening||!session.canChangeSource;
    const sourceLabel=session.hasSource?tr('changeImage'):(getLocale()==='ko'?'이미지 추가':'Add image');change.setAttribute('aria-label',sourceLabel);change.title=sourceLabel;change.dataset.composerTooltip=sourceLabel;
    // an edit work is its picture: another picture is another work (the work list's "new"), so the bar has no change-picture mark
    if(editing())change.classList.add('ci-change-in-menu');
    host.querySelector('[data-ci-action="resume-edit"]').hidden=empty||!editorVisible||!choosingSource;
    if(sourcePickerMounted)sourcePicker.setBusy(empty||mountingWork||editorPreparing||sourceOpening||!session.canChangeSource);
    const message=host.querySelector('[data-ci-source-error]');if(message){message.textContent=editSourceError;message.hidden=!editSourceError;}
    if(empty){const characterReturn=host.querySelector('[data-character-edit-return]');if(characterReturn)characterReturn.hidden=true;}else paintCharacterEdit();
    paintLayout();
    workSession?.paint();
    if(remixHost)remix.sync();
  }
  function confirmSourceChange(value){
    const dialog=host?.querySelector('[data-ci-source-confirm]');
    if(!dialog)return Promise.resolve(false);
    dialog.querySelector('p').textContent=tr('replaceEditSource',{name:value.name||tr('editImage')});
    return new Promise(resolve=>{resolveSourceConfirmation=resolve;dialog.showModal();dialog.querySelector('[data-ci-action="cancel-source"]').focus();});
  }
  function finishSourceConfirmation(accepted){
    const resolve=resolveSourceConfirmation;resolveSourceConfirmation=null;
    const dialog=host?.querySelector('[data-ci-source-confirm]');if(dialog?.open)dialog.close();resolve?.(accepted);
  }
  async function loadPendingImage(){
    if(!host||unmounting||!workSession.hasCurrent()||!pendingImage||sourceOpening)return false;
    const value=pendingImage,environmentId=state.environmentId;
    const editPrompt=characterEdit&&!characterEdit.canceled&&value.assetId===characterEdit.context.sourceAssetId?characterEdit.context.editPrompt:undefined;
    const needsEnvironment=Boolean(editPrompt?.trim())||editor.requiresExecutionEnvironment?.(value)!==false;
    if(needsEnvironment&&state.loading)return false;
    if(!environmentId&&needsEnvironment)return false;
    if(needsEnvironment&&!state.environments.some(item=>item.id===environmentId)){
      editSourceError=tr('editEnvironmentMissing');paintEditorMode();return false;
    }
    if(pendingNeedsConfirmation){
      if(resolveSourceConfirmation)return false;
      const own=epoch,accepted=await confirmSourceChange(value);
      if(own!==epoch||pendingImage!==value)return false;
      pendingNeedsConfirmation=false;
      if(!accepted){pendingImage=null;choosingSource=!editorSession().hasSource;paintEditorMode();return false;}
    }
    const own=epoch,revision=++sourceRevision;
    const previousCharacter=characterEdit;sourceOpeningCharacter=previousCharacter;
    if(characterEdit&&value.assetId!==characterEdit.context.sourceAssetId){characterEdit={...characterEdit,canceled:true};characterEditError='';}
    // Source admission is transactional for the work. Native owners may clear
    // their other mode during import, so keep the prior full draft until success.
    const previous=editorMounted&&editorRestored?editor.exportState():retainedEditorState;
    retainedEditorState=previous;
    sourceOpening=true;editorStarted=true;choosingSource=false;editSourceError='';
    sourcePicker.closeAssets({restoreFocus:false});paintEditorMode();
    const request=value.assetId?{assetId:value.assetId}:value.sourceId?{sourceId:value.sourceId}:value.imageDataUrl?{imageDataUrl:value.imageDataUrl,name:value.name}:{promptId:value.promptId,fileIndex:value.fileIndex};
    if(value.environmentId!==environmentId&&value.environmentId&&(value.sourceId||value.promptId))request.sourceEnvironmentId=value.environmentId;
    if(!await ensureEditorReady()||own!==epoch||revision!==sourceRevision)return false;
    const opened=await editor.open({environmentId,executionBinding:state.executionBinding,request,...(editPrompt?{editPrompt}:{})});
    if(own!==epoch||revision!==sourceRevision)return false;
    if(!opened&&previous){
      const problem=host.querySelector('[data-ci-editor] .ipp-error:not([hidden]),[data-ci-editor] .ie-status [role=alert]')?.textContent;
      await editor.restoreState(previous);
      if(own!==epoch||revision!==sourceRevision)return false;
      editSourceError=problem||t('imageEditSource.openFailed');
    }
    if(!opened)characterEdit=previousCharacter;
    sourceOpening=false;sourceOpeningCharacter=null;if(pendingImage===value)pendingImage=null;
    // Import errors stay in the shared editor, with Change image available.
    paintEditorMode();persist();return opened;
  }
  async function beginImageEdit(value,{activate=true}={}){
    if(!workSession.hasCurrent())return startWork(true,{kind:'image',value});
    if(resolveSourceConfirmation||sourceOpening||!editorSession().canChangeSource){toast(tr('editSourceBusy'));return false;}
    const own=epoch;
    if(editorSession().dirty&&!await confirmSourceChange(value))return null;
    if(own!==epoch)return false;
    sourcePicker.cancelPendingRead();
    pendingImage={...value};pendingNeedsConfirmation=false;choosingSource=!editing();editSourceError='';if(activate)setEditorMode(true);else paintEditorMode();
    if(!host||(state.loading||!state.environmentId)&&editor.requiresExecutionEnvironment?.(value)!==false)return true;
    return loadPendingImage();
  }
  const loraPresentations=new Map(),loraAttempted=new Set();
  const loraKey=name=>state.environmentId+'|'+String(name).replaceAll('\\','/');
  const loraPicker=createComposerLoraPicker({escapeHtml:esc,fetcher,getSelectedNames:()=>state.draft.loras.map(row=>row.name),onAdd:row=>{
    const key=name=>String(name).replaceAll('\\','/').toLowerCase();
    if(state.draft.loras.some(item=>key(item.name)===key(row.name)))return;
    if(state.draft.loras.length>=64)throw new Error(tr('loraLimit'));
    if(typeof row.displayName==='string'&&row.displayName.trim())loraLabels[state.environmentId+'|'+key(row.name)]=row.displayName.slice(0,500);
    if(row.modelId&&row.displayName){loraPresentations.set(loraKey(row.name),{modelId:row.modelId,displayName:row.displayName,previewUrl:safeComposerLoraPreviewUrl(row.previewUrl),version:row.version,base:row.base,triggerWords:row.triggerWords||[]});loraAttempted.add(loraKey(row.name));}
    state.draft.loras.push({name:row.name,strengthModel:row.strengthModel??1,strengthClip:row.strengthClip??1});
    persist();paintLoras();hydrateLoras();
  }});
  const environment=()=>state.environments.find(item=>item.id===state.environmentId);
  const recipe=()=>state.catalog?.recipes?.find(item=>item.id===state.draft.recipeId);
  const requiredLora=row=>recipe()?.requiredLoras?.some(required=>required.name.replaceAll('\\','/')===row.name.replaceAll('\\','/'))===true;
  const path=(suffix,environmentId=state.environmentId)=>`/environments/${encodeURIComponent(environmentId)}${suffix}`;
  function executionBusy(){return state.submitting||state.uncertain||state.canceling||state.jobs.some(active)||remix.busy()||!editorSession().canChangeSource;}
  const api=async(route,body)=>{
    if(body!==undefined&&/\/(?:prepare|generate)$/.test(route))body=composerExecutionRequest(state,body);
    const own=epoch;
    const response=await fetcher('/api/comfy'+route,{signal:controller?.signal,method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const data=await response.json();
    if(own!==epoch)throw new DOMException('Image workspace changed.','AbortError');
    if(!response.ok)throw Object.assign(new Error(composerHint(data.error,'message')||tr('connectionError')),{code:data.error?.code,messageCode:data.error?.messageCode,messageValues:data.error?.messageValues,statusCode:response.status,details:data.error?.details});
    return data;
  };
  function persist(){
    if(!workSession?.hasCurrent())return;
    if(!applyingWork)workSession.capture();
    if(workSession.isTransient())return;
    if(typeof storage?.setItem!=='function')state.storageError=true;
    else try{storage.setItem(STORAGE,JSON.stringify(snapshot()));state.storageError=false;}catch{state.storageError=true;}
    const status=host?.querySelector('.ci-submit small'),message=tr(state.storageError?'storageError':'local');
    if(status&&status.textContent!==message){status.setAttribute('role','status');status.textContent=message;}
    paintExecution();
  }
  const button=(action,label,options={})=>`<button type="button" class="button ${options.primary?'primary':''}" data-ci-action="${action}" ${options.value!==undefined?`data-value="${esc(options.value)}"`:''} ${options.disabled?'disabled':''} ${options.icon?`title="${esc(label)}" data-composer-tooltip="${esc(label)}"`:''} ${options.attributes||''}>${options.icon?`${icon(options.icon)}<span class="sf-label">${esc(label)}</span>`:esc(label)}</button>`;
  const iconButton=(action,label,iconName,options={})=>['edit-image','create-video','reuse','gallery'].includes(action)?button(action,label,{...options,icon:iconName}):renderComposerIconButton({icon:iconName,label,attributes:`data-ci-action="${action}" ${options.value!==undefined?`data-value="${esc(options.value)}"`:''} ${options.attributes||''}`,className:options.className||'',disabled:options.disabled});
  const selectOptions=(values,selected,empty)=>`${selected&&!(values||[]).includes(selected)?`<option value="${esc(selected)}" selected disabled>${esc(selected)} · ${tr('missing')}</option>`:''}${empty!==undefined?`<option value="">${esc(empty)}</option>`:''}${(values||[]).map(value=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(value)}</option>`).join('')}`;
  const number=(key,label,value,min,max,step=1,accessibleLabel=label)=>`<label class="field ci-number-field" data-ci-number="${key}"><span>${esc(label)}</span><input type="number" data-ci-field="${key}" ${key.startsWith('loras.')?'form="ci-generation-form"':''} ${accessibleLabel!==label?`aria-label="${esc(accessibleLabel)}"`:''} value="${esc(value)}" min="${min}" max="${max}" step="${step}" required></label>`;
  const choice=(key,label,values,value,empty)=>`<label class="field ci-choice-field"><span>${esc(label)}</span><select data-ci-field="${key}" title="${esc(value)}" ${key==='modelName'?'required':''}>${selectOptions(values,value,empty)}</select></label>`;
  const check=(key,label,value,disabled=false)=>`<label class="ci-check"><input type="checkbox" data-ci-field="${key}" ${value?'checked':''} ${disabled?'disabled':''}>${esc(label)}</label>`;
  function upscaleAvailability(){const processing=recipe()?.processing?.upscale;return processing?.vaeModes?.[state.draft.upscale.tileSize===0?'auto':'manual']||processing;}
  function upscaleControls(){
    const d=state.draft,processing=recipe()?.processing?.upscale,availability=upscaleAvailability();
    const ready=processing?.vaeModes?Object.values(processing.vaeModes).some(item=>item.available):processing?.available!==false;
    const model='SeedVR2';
    return `<section class="ci-section ci-upscale-section" data-ci-upscale-main><div class="ci-processing-heading"><div class="ci-processing-label"><h2>${tr('aiUpscale')}</h2><p class="ci-upscale-summary" data-enabled="${d.includeUpscale}"><span data-ci-upscale-model title="${esc(model)}">${esc(model)}</span><span aria-hidden="true">·</span><span data-ci-upscale-target>${esc(d.upscale.target.toUpperCase())}</span></p></div><label class="ci-check ci-switch"><input type="checkbox" role="switch" data-ci-field="includeUpscale" aria-label="${esc(tr('aiUpscale'))}" ${d.includeUpscale?'checked':''} ${!ready&&!d.includeUpscale?'disabled':''}><span>${tr(d.includeUpscale?'enabled':'disabled')}</span></label></div>${d.includeUpscale?`<div class="ci-upscale-main">${choice('upscale.target',tr('target'),['2k','4k'],d.upscale.target)}</div>`:''}${!ready||d.includeUpscale&&availability?.available===false?`<p class="muted small">${esc(composerHint(availability)||composerHint(processing))}</p>`:''}${d.includeUpscale?`<details data-ci-details="upscale"><summary>${tr('advancedUpscale')}</summary>${upscaleDetails()}</details>`:''}</section>`;
  }
  function upscaleDetails(){
    const d=state.draft,mode=d.upscale.tileSize===0?'auto':'manual';
    return d.includeUpscale?`<div class="ci-upscale-details"><label class="field"><span>${tr('upscaleVaeMode')}</span><select data-ci-upscale-mode>${['auto','manual'].map(value=>`<option value="${value}" ${mode===value?'selected':''}>${tr('upscaleVae_'+value)}</option>`).join('')}</select></label><p class="muted small">${tr('upscaleVaeHelp_'+mode)}</p>${mode==='manual'?`<div class="ci-upscale-tiles">${number('upscale.tileSize',tr('upscaleTileSize'),d.upscale.tileSize,64,4096,64)}${number('upscale.tileOverlap',tr('upscaleTileOverlap'),d.upscale.tileOverlap,0,Math.min(1024,d.upscale.tileSize-8),8)}</div>`:''}</div>`:'';
  }
  const options=()=>state.catalog?.options||{};
  function isLoraAdvanced(row){return loraAdvancedByName[loraKey(row.name)]??(loraViewPreference===false?false:row.strengthModel!==row.strengthClip);}
  function loraWeights(row,index){
    const fixed=requiredLora(row),mixed=row.strengthModel!==row.strengthClip;
    const help=fixed?tr('requiredLoraWeights',{model:row.strengthModel,text:row.strengthClip}):[mixed?tr('loraMixedValues',{model:row.strengthModel,text:row.strengthClip}):'',tr('loraLinkedHelp')].filter(Boolean).join(' · ');
    return `<div id="ci-lora-weights-${index}" class="ci-lora-weights is-linked"><label class="field"><span class="sr-only">${tr('loraWeight')}</span><input type="number" data-ci-field="loras.${index}.weight" form="ci-generation-form" aria-label="${esc(tr('loraWeight')+' · '+row.name)}" value="${esc(row.strengthModel)}" min="-20" max="20" step="0.05" title="${esc(help)}" required ${fixed?'disabled':''} ${mixed?`aria-describedby="ci-lora-mixed-${index}"`:''}></label></div>`;
  }
  function loraIdentity(name){
    const info=loraPresentations.get(loraKey(name)),filename=name.replaceAll('\\','/').split('/').pop();
    const title=(info?.displayName||loraLabels[state.environmentId+'|'+name.replaceAll('\\','/').toLowerCase()]||filename).replace(/\.(safetensors|gguf|pt|pth|ckpt)$/i,'');
    const subtitle=[info?.version,info?.base].filter(Boolean).join(' · '),preview=safeComposerLoraPreviewUrl(info?.previewUrl);
    const index=state.draft.loras.findIndex(row=>row.name===name),row=state.draft.loras[index],mixed=row&&row.strengthModel!==row.strengthClip;
    return `<span class="ci-lora-thumb" aria-hidden="true"><span>${icon('image')||'LoRA'}</span>${preview?`<img src="${esc(preview)}" alt="" loading="lazy">`:''}</span><div class="ci-lora-name"><strong title="${esc([title,name,subtitle].filter(Boolean).join('\n'))}">${esc(title)}</strong>${mixed?`<span id="ci-lora-mixed-${index}" class="ci-lora-mixed sr-only">${tr('loraMixedValues',{model:row.strengthModel,text:row.strengthClip})}</span>`:''}</div>`;
  }
  function paintLoraIdentity(name){
    for(const slot of host?.querySelectorAll('[data-ci-lora-name]')||[])if(slot.dataset.ciLoraName===name)slot.innerHTML=loraIdentity(name);
    paintTriggers();
  }
  function triggerView(row,index){
    const info=loraPresentations.get(loraKey(row.name)),words=info?.triggerWords||[];
    if(!info)return `<small class="muted">${tr(loraAttempted.has(loraKey(row.name))?'triggersUnavailable':'triggersLoading')}</small>`;
    if(!words.length)return `<small class="muted">${tr('noTriggers')}</small>`;
    return `<span class="ci-trigger-label">${tr('triggers')}</span><div class="ci-trigger-chips">${words.map((word,i)=>{const included=hasPromptTrigger(state.draft.prompt,word);return `<button type="button" class="ci-trigger" data-ci-action="trigger" data-value="${index}:${i}" title="${esc(tr(included?'triggerIncluded':'insertTrigger'))}" ${included?'disabled':''}>${included?'✓ ':'+ '}${esc(word)}</button>`;}).join('')}</div>${words.length>1?button('triggers',tr('insertTriggers'),{value:index,disabled:words.every(word=>hasPromptTrigger(state.draft.prompt,word))}):''}`;
  }
  function paintTriggers(){for(const slot of host?.querySelectorAll('[data-ci-triggers]')||[]){const index=Number(slot.dataset.ciTriggers),row=state.draft.loras[index];if(row)slot.innerHTML=triggerView(row,index);}}
  function outputFolderView(){
    const output=options().output||{},root=output.root||'',subfolder=state.draft.output.subfolder,auto=(recipe()?.defaultOutputSubfolder||`AWIW/${state.draft.recipeId||'…'}/YYYY-MM-DD`).replace('%date:yyyy-MM-dd%','YYYY-MM-DD'),relative=subfolder==='.'?'':subfolder||auto;
    const separator=root.includes('\\')?'\\':'/',destination=root?root.replace(/[\\/]+$/,'')+(relative?separator+relative.replaceAll('/',separator):''):tr('comfyOutput')+(relative?' / '+relative:'');
    return renderComposerOutputFolder({id:'ci-output-subfolder',value:subfolder,fieldAttributes:'data-ci-field="output.subfolder"',pathAttributes:'data-ci-output-path',browseAttributes:'data-ci-action="browse-output"',resetAttributes:'data-ci-action="reset-output"',canBrowse:Boolean(root&&output.browseable),destination,help:tr('saveFolderHelp'),maxLength:output.maxSubfolderLength||180,className:'ci-output-folder'});
  }
  function updatePromptFields(){promptPair?.sync();for(const key of ['prompt','negativePrompt']){const field=host?.querySelector(`[data-ci-field="${key}"]`);if(field&&field.value!==state.draft[key])field.value=state.draft[key];}paintTriggers();const undo=host?.querySelector('[data-ci-action="undo-cleanup"]');if(undo)undo.disabled=!cleanupUndo;}
  function hydrateLoras(){
    if(loraHydrating||!host||!state.catalog||!state.environmentId)return;
    const own=epoch,environmentId=state.environmentId,requestController=new AbortController();loraController=requestController;
    controller.signal.addEventListener('abort',()=>requestController.abort(),{once:true});
    const signal=requestController.signal;
    loraHydrating=true;
    const worker=async()=>{
      while(own===epoch&&!signal.aborted){
        const row=state.draft.loras.find(item=>!loraAttempted.has(loraKey(item.name)));
        if(!row)return;
        const name=row.name,key=loraKey(name);loraAttempted.add(key);
        try{
          const info=await resolveComposerLoraAsset({name,environmentId,fetcher,signal});
          if(own!==epoch||signal.aborted)return;
          loraPresentations.set(key,info);paintLoraIdentity(name);
        }catch{if(own!==epoch||signal.aborted)return;paintTriggers();}
      }
    };
    void Promise.all(Array.from({length:3},worker)).finally(()=>{if(own===epoch&&loraController===requestController){loraHydrating=false;loraController=null;}});
  }
  let builtinPreparation = null;
  function preparationHint(){ return !state.environments.length && !state.catalog && !state.error && !state.connectionError ? builtinPreparationHint(builtinPreparation) : null; }
  // ComfyUI off is said once, under the composer; this screen reads its catalog again the moment it is on.
  // Whether ComfyUI can take work is kept in one place (comfy-engine.js); this screen reads its catalog again the moment it is on.
  const engineOff=()=>engineDown(state.environmentId);
  onEngineReady(id=>{if(host&&!state.catalog&&id===state.environmentId)void refresh({silent:true});});
  // The shell reads the environment list once for every screen; this screen acts when it changes.
  watchEnvironments(data=>void checkLiveEnvironment(data));
  function connectionNotice(){
    return settled&&!state.loading&&!state.catalog&&!engineOff()?button('launcher',preparationHint()?.actionLabel || tr('launcher')):'';
  }
  function loraFields(){
    const d=state.draft;
    return `<section class="ci-section ci-loras creation-loras ${d.loras.length?'has-loras':'is-empty'}"><div class="ci-section-heading creation-loras-heading"><h2>${tr('loras')} <span class="ci-count creation-lora-count" aria-label="${tr('loraCount',{count:d.loras.length})}">${d.loras.length}</span></h2><div class="ci-lora-actions">${iconButton('add-lora',tr('addLora'),'plus',{className:'composer-control-bare',disabled:!state.catalog||state.submitting||d.loras.length>=64})}</div></div>
      ${(recipe()?.requiredLoras||[]).map(row=>`<p class="muted small" data-ci-required-lora>${esc(tr('requiredLora',{name:row.name}))}</p>`).join('')}
      ${d.loras.length?`<div class="ci-lora-list creation-lora-list" aria-label="${tr('loras')}">${d.loras.map((row,index)=>`<div class="ci-lora"><div class="ci-lora-identity" data-ci-lora-name="${esc(row.name)}">${loraIdentity(row.name)}</div>${loraWeights(row,index)}${iconButton('remove-lora',tr('remove')+' '+row.name,'x',{value:index,className:'ci-remove composer-control-bare',disabled:requiredLora(row)})}<div class="ci-lora-triggers" data-ci-triggers="${index}">${triggerView(row,index)}</div></div>`).join('')}</div>`:''}
    </section>`;
  }
  const modelKeys=['modelName','clipName1','clipName2','vaeName'];
  function modelFields(){
    const r=recipe();
    if(r?.modelFields&&typeof r.modelFields==='object')return modelKeys.filter(key=>r.modelFields[key]).map(key=>({key,...r.modelFields[key]}));
    return r?.modelSelection?[{key:'modelName',kind:'checkpoint',label:tr('model'),choices:r.modelChoices||[],selected:''},{key:'vaeName',label:tr('vae'),choices:r.vaeChoices||[],selected:'',optional:true}]:[];
  }
  function unavailableModelSelection(){return modelFields().some(field=>state.draft[field.key]&&Array.isArray(field.choices)&&!field.choices.some(name=>String(name).replaceAll('\\','/')===state.draft[field.key].replaceAll('\\','/')));}
  function incompleteSavedModels(){return preserveModelSelection&&modelFields().some(field=>!field.optional&&field.type!=='embedded'&&!state.draft[field.key]);}
  function modelSetupMissing(){return unavailableModelSelection()||incompleteSavedModels()||recipe()?.setupRequired===true&&modelFields().some(field=>!state.draft[field.key]);}
  function modelFieldLabel(field){return tr(field.key==='modelName'?(field.kind==='checkpoint'?'model':'diffusionModel'):field.key==='vaeName'?'vae':field.key==='clipName2'?'textEncoder2':'textEncoder1');}
  function selectedModelFile(field){return state.draft[field.key]||(preserveModelSelection?'':field.selected||'');}
  function modelFileNames(){
    const chosen=modelFields().map(field=>selectedModelFile(field)).filter(Boolean);
    return chosen.length?chosen:(recipe()?.components||[]).map(item=>item.name).filter(Boolean);
  }
  function modelSettingsFields(){
    const r=recipe(),fields=modelFields();
    const help=[tr('modelSettingsHelp'),tr('modelCompatibility')].join(' ');
    return `<div class="ci-model-settings-intro"><strong>${esc(r?.name||tr('modelFiles'))}</strong><span class="ci-model-settings-help" role="note" tabindex="0" aria-label="${esc(help)}" title="${esc(help)}">${icon('circle-info')}</span></div>${r?.setupRequired?`<p class="ci-model-setup-note">${tr('manualModelSetup')}</p>`:''}<fieldset class="ci-model-files-grid" ${state.submitting?'disabled':''}>${fields.map(field=>`<label class="field" data-ci-model-file="${field.key}"><span>${esc(modelFieldLabel(field))}</span><select data-ci-field="${field.key}" form="ci-generation-form" title="${esc(selectedModelFile(field))}" ${field.key==='modelName'||r?.setupRequired?'required':''}>${selectOptions(field.choices,selectedModelFile(field),r?.setupRequired||preserveModelSelection&&!state.draft[field.key]&&!field.optional&&field.type!=='embedded'?tr('chooseModelFile'):field.optional||field.type==='embedded'?tr('embedded'):field.key==='modelName'&&r?.modelSelection?'—':undefined)}</select></label>`).join('')}${!fields.length&&r?.components?.length?`<ul class="ci-component-list">${r.components.map(item=>`<li><strong>${esc(item.label)}</strong><span>${esc(item.name||item.status)}</span></li>`).join('')}</ul>`:''}</fieldset>`;
  }
  function modelSettingsDialog(){
    return `<dialog id="ci-model-settings-dialog" class="ci-dialog ci-model-settings" data-ci-model-settings aria-labelledby="ci-model-settings-title"><header class="ci-dialog-header"><h2 id="ci-model-settings-title">${tr('modelSettings')}</h2>${iconButton('close-model-settings',tr('close'),'x',{className:'composer-control-bare'})}</header><div id="ci-model-settings-fields" data-ci-model-settings-fields>${modelSettingsFields()}</div><footer class="ci-dialog-footer">${button('close-model-settings',tr('settingsDone'),{primary:true})}</footer></dialog>`;
  }
  function paintModelSettings(){
    const slot=host?.querySelector('[data-ci-model-settings-fields]');if(!slot)return;
    host.querySelector('[data-ci-action="model-settings"]')?.setAttribute('aria-expanded',String(Boolean(slot.closest('[data-ci-model-settings]')?.open)));
    const focused=document.activeElement,key=slot.contains(focused)?focused.dataset.ciField:null;
    slot.innerHTML=modelSettingsFields();if(key)slot.querySelector(`[data-ci-field="${key}"]`)?.focus();
  }
  function setModelSettingsOpen(open){
    const panel=host?.querySelector('[data-ci-model-settings]');if(!panel)return;
    // Wide layout: no window. The settings drawer opens and its Files used line unfolds.
    if(open&&host.ownerDocument.documentElement.dataset.uiViewport==='wide'&&host.querySelector('.sd-files')){stageFrame.open();host.ownerDocument.dispatchEvent(new CustomEvent('awiw:image-model-files'));return;}
    if(open){if(!panel.open)panel.showModal();([...panel.querySelectorAll('select')].find(field=>!field.validity.valid)||panel.querySelector('select'))?.focus();}
    else if(panel.open)panel.close();
    host.querySelector('[data-ci-action="model-settings"]')?.setAttribute('aria-expanded',String(Boolean(open)));
    if(!open)host.querySelector('[data-ci-action="model-settings"]')?.focus();
  }
  function paneHeader(kicker,title,description,iconName){
    return `<header class="studio-pane-header"><div><span class="studio-kicker studio-workarea-kicker">${tr(kicker)}</span><h2>${tr(title)}</h2><p>${tr(description)}</p></div><span class="studio-pane-icon" aria-hidden="true" data-icon="${iconName}">${icon(iconName)}</span></header>`;
  }
  function paintShape(){
    const {width,height}=state.draft;
    for(const control of host?.querySelectorAll('[data-ci-action="size"]')||[]){
      const selected=control.dataset.value==='square'?width===height:control.dataset.value==='portrait'?height>width:width>height;
      control.classList.toggle('studio-shape-selected',selected);control.setAttribute('aria-pressed',String(selected));
    }
  }
  function fields(){
    const d=state.draft,r=recipe(),o=options();
    const recipeOptions=(d.recipeId&&!r?`<option value="${esc(d.recipeId)}" selected disabled>${esc(d.recipeId)} · ${tr('unavailable')}</option>`:'')+[true,false].map(ready=>{const items=(state.catalog?.recipes||[]).filter(item=>Boolean(item.available)===ready);return items.length?`<optgroup label="${tr(ready?'availablePresets':'unavailablePresets')}">${items.map(item=>`<option value="${esc(item.id)}" ${d.recipeId===item.id?'selected':''}>${esc(item.name)}</option>`).join('')}</optgroup>`:'';}).join('');
    return `<form id="ci-generation-form" class="ci-form"><fieldset ${state.submitting?'disabled':''}>
      <section class="studio-ingredients creation-model-stack" data-composer-model-stack aria-label="${tr('studioIngredients')}">
      <section class="ci-section ci-model studio-workarea-card">${paneHeader('studioMaterials','studioIngredients','studioIngredientsHelp','layers')}<div class="ci-section-heading"><h2>${tr('modelSection')}</h2>${r?.available?`<span class="ci-model-status creation-model-readiness" data-ready="${!modelSetupMissing()}" data-studio-state="${modelSetupMissing()?'setup':'ready'}" role="status">${modelSetupMissing()?tr('manualModelNeeded'):'Ready'}</span>`:''}${iconButton('model-settings',tr('modelSettings'),'sliders-horizontal',{className:'ci-model-settings-toggle',disabled:!state.catalog||state.submitting,attributes:'aria-haspopup="dialog" aria-expanded="false" aria-controls="ci-model-settings-dialog"'})}</div>
        <div class="ci-model-choice"><label class="field"><span class="sr-only">${tr('preset')}</span><select data-ci-field="recipeId" title="${esc([r?.name,...modelFileNames()].filter(Boolean).join('\n'))}">${recipeOptions}</select></label></div>
        ${state.catalog&&d.recipeId&&(!r||!r.available||unavailableModelSelection()||incompleteSavedModels())?`<p class="ci-error">${esc(r&&!r.available?composerHint(r)||tr('unavailable'):tr('invalidStored'))}</p><div>${button('hub',tr('hub'))}${button('nodes',tr('nodes'))}</div>`:''}
      </section>
      <div data-ci-loras>${loraFields()}</div>
      </section><section class="studio-authoring" aria-label="${tr('studioDirection')}">
      <section class="ci-section ci-prompts studio-workarea-card">${paneHeader('studioDirectionKicker','studioDirection','studioDirectionHelp','feather')}<div class="ci-prompt-tools"><label>${tr('cleanupNewlines')}<select data-ci-cleanup-newlines>${['keep','comma','space'].map(mode=>`<option value="${mode}" ${cleanupNewlines===mode?'selected':''}>${tr('newlines_'+mode)}</option>`).join('')}</select></label>${iconButton('cleanup',tr('cleanup'),'action-clean-prompt')}${iconButton('undo-cleanup',tr('undoCleanup'),'action-undo',{disabled:!cleanupUndo})}</div><label class="field"><span>${tr('positive')}</span><textarea data-ci-field="prompt" maxlength="262144" placeholder="${tr('positivePlaceholder')}" required>${esc(d.prompt)}</textarea></label>
        ${r?.supportsNegativePrompt===false?'':`<label class="field"><span>${tr('negative')}</span><textarea class="ci-negative" data-ci-field="negativePrompt" maxlength="262144" placeholder="${tr('negativePlaceholder')}">${esc(d.negativePrompt)}</textarea></label>`}
        <div data-ci-remix>${remix.render()}</div>
      </section>
      <div class="studio-settings-grid ci-settings-controls"><details class="ci-prompt-options" data-ci-details="prompt-options"><summary>${tr('negative')} · ${tr('cleanup')}</summary><div data-ci-prompt-options>${r?.supportsNegativePrompt===false?`<p class="muted small">${tr('noNegative')}</p>`:''}</div></details>
      <section class="ci-section ci-generation"><div class="ci-section-heading"><h2>${tr('generation')}</h2><div class="ci-presets">${['square','portrait','landscape'].map(key=>button('size',tr(key),{value:key})).join('')}</div></div>
        <div class="ci-generation-grid">${number('width',tr('width'),d.width,512,2048,64)}${number('height',tr('height'),d.height,512,2048,64)}${number('generation.steps',tr('steps'),d.generation.steps,1,1000)}${number('generation.cfg',tr('cfg'),d.generation.cfg,0,100,.1)}${choice('generation.sampler',tr('sampler'),o.samplers,d.generation.sampler)}${choice('generation.scheduler',tr('scheduler'),o.schedulers,d.generation.scheduler)}</div>
        <div class="ci-seed-setting">${number('generation.seed',tr('seed'),d.generation.seed,0,2 ** 50)}${check('random',tr('random'),state.random)}</div>
      </section>
      ${renderComposerOutputSettings({className:'ci-section ci-output',format:`<label class="field"><span>${composerOutputText('format')}</span><select data-ci-field="output.format">${['png','jpeg','webp'].map(value=>`<option value="${value}"${value===d.output.format?' selected':''}>${value.toUpperCase()}</option>`).join('')}</select></label>`,detail:d.output.format==='png'?number('output.pngCompression',tr('compression'),d.output.pngCompression,0,9):number('output.quality',tr('quality'),d.output.quality,1,100),folder:outputFolderView(),options:check('output.embedWorkflow',tr('embed'),d.output.embedWorkflow)})}
      <section class="studio-finishing"><div class="studio-card-head"><span>${icon('sparkles')}${tr('studioFinishing')}</span><small>${tr('studioOptional')}</small></div>
      ${upscaleControls()}
      <section class="ci-section ci-refiner-section"><div class="ci-processing-heading"><h2>${tr('optionalPolish')}</h2><label class="ci-check ci-switch"><input type="checkbox" role="switch" data-ci-field="includeRefiner" aria-label="${esc(tr('refine'))}" ${d.includeRefiner?'checked':''} ${r?.processing?.refiner?.available===false&&!d.includeRefiner?'disabled':''}><span>${tr(d.includeRefiner?'enabled':'disabled')}</span></label></div>${r?.processing?.refiner?.available===false?`<p class="muted small">${esc(composerHint(r.processing.refiner))}</p>`:''}${d.includeRefiner?`${number('refiner.strength',tr('strength'),d.refiner.strength,0,2,.05)}<p class="muted small">${tr('refineHelp')}</p>`:''}</section>
      </section></div></section>
      </fieldset></form>`;
  }
  const imageFiles=imageOutputFiles;
  function resultRatio(file,job){
    const width=file?.width||job?.settings?.width,height=file?.height||job?.settings?.height;
    return Number.isFinite(width)&&width>0&&Number.isFinite(height)&&height>0?width/height:2/3;
  }
  function elapsed(job){const start=Date.parse(job?.startedAt||job?.createdAt),end=Date.parse(job?.finishedAt)||Date.now();return Number.isFinite(start)?`${Math.max(0,Math.floor((end-start)/60000))}:${String(Math.max(0,Math.floor((end-start)/1000))%60).padStart(2,'0')}`:'—';}
  function runningStage(job){return job?.status==='running'&&job.progress?.status!=='disconnected'?job.stage?.id:'';}
  function jobTitle(job){
    const stage=runningStage(job),keys={preparing:'stagePreparing',loading:'stageLoading',encoding:'stageEncoding','preparing-sampling':'stagePreparingSampling',sampling:'stageSampling',decoding:'stageDecoding',polishing:'stagePolishing',saving:'stageSaving'};
    if(stage==='upscaling'){
      const target=['2k','4k'].includes(job.settings?.upscale?.target)?job.settings.upscale.target.toUpperCase():'';
      return target?tr('stageUpscaling',{target}):tr('stageUpscalingGeneric');
    }
    return keys[stage]?tr(keys[stage]):tr(job.status);
  }
  function emptyResultView(job){
    if(!job)return state.jobs.length?`<div class="ci-empty"><span class="studio-empty-symbol" aria-hidden="true">${icon('image')}</span><span class="ci-empty-label">${tr('result')}</span></div>`:startView();
    return `<div class="ci-empty">${icon('image')}<h3>${tr(active(job)?'waiting':'noFiles')}</h3><p>${esc(job.error||tr(active(job)?'readyHelp':'checkJob'))}</p></div>`;
  }
  function resultView(){
    if(state.peek)return peekView();
    const job=state.selected,files=imageFiles(job),file=files[state.file]||files[0];
    const basePreview=!file?imageJobBasePreview(job,composerJobEnvironment(state,job?.promptId)):null;
    const preview=basePreview||(!file?imageJobPreview(job,composerJobEnvironment(state,job?.promptId)):null);
    const previewTitle=tr(basePreview?'basePreview':'generationPreview'),previewHelp=basePreview?(job.status==='complete'?tr('stageFinishing'):runningStage(job)?jobTitle(job):tr('basePreviewHelp')):tr('generationPreviewHelp');
    return `<div class="ci-result-header"><span class="muted small">${job?`${esc(jobTitle(job))} · ${elapsed(job)}`:''}</span></div>
      <div class="ci-stage ${file||preview?'has-media':''}" style="--ci-media-ratio:${resultRatio(file,job)}">${file?`<button type="button" class="ci-image-open" data-ci-action="enlarge" aria-label="${tr('enlarge')}"><img src="${esc(file.url)}" alt="${esc(job.name||tr('result'))}"></button>`:preview?`<div class="ci-live-preview" data-ci-preview="${esc(job.promptId)}" data-ci-preview-kind="${basePreview?'base':'sampling'}"><img src="${esc(preview.url)}" alt="${previewTitle}"><span>${previewTitle}<small>${esc(previewHelp)}</small></span></div>`:emptyResultView(job)}</div>
      ${files.length>1?`<div class="ci-files">${files.map((item,index)=>`<button type="button" class="button" data-ci-action="file" data-value="${index}" aria-pressed="${item===file}"><img src="${esc(item.url)}" alt="${index+1}" loading="lazy"></button>`).join('')}</div>`:''}
      ${job?`<div class="ci-result-actions" role="toolbar" aria-label="${tr('resultActions')}">${file?`<button type="button" class="cir-enter" data-ci-action="remix-open" ${state.submitting||state.uncertain?'disabled':''}>${esc(t('imageRemixStage.enter'))}</button>${iconButton('edit-image',tr('editImage'),'action-edit-image',{value:JSON.stringify({environmentId:composerJobEnvironment(state,job.promptId),promptId:job.promptId,fileIndex:Number.isInteger(file.index)?file.index:job.files.indexOf(file)})})}${typeof openVideo==='function'?iconButton('create-video',tr('createVideo'),'video',{value:JSON.stringify({environmentId:composerJobEnvironment(state,job.promptId),promptId:job.promptId,fileIndex:Number.isInteger(file.index)?file.index:job.files.indexOf(file)})}):''}${iconButton('enlarge',tr('enlarge'),'image')}${renderComposerIconLink({icon:'download',label:tr('download'),href:file.url,download:file.filename})}`:''}${iconButton('reuse',tr('reuse'),'action-reuse-settings',{disabled:!job.settings||Boolean(job.purpose)||state.submitting})}${iconButton('workflow',tr('workspace'),'workflow',{disabled:!job.graph&&!job.prompt})}${iconButton('gallery',tr('gallery'),'action-open-library')}<i class="ci-marks-end" aria-hidden="true"></i></div>${settingsView(job)}`:''}
      <div class="ci-run-list" aria-label="${esc(st('takes'))}">${takesColumn()}</div>`;
  }
  // Takes of this work grouped by when they were made, then recent results of other works.
  function runCard(item,action){const preview=imageFiles(item)[0];return `<button type="button" class="ci-run" data-ci-action="${action}" data-value="${esc(item.promptId)}" aria-label="${esc(item.name||tr('result'))} · ${esc(tr(item.status))}" aria-pressed="${action==='select-job'?!state.peek&&item.promptId===state.selectedId:state.peek?.promptId===item.promptId}"${action==='select-job'&&remixStage.parentOf(item.promptId)?' data-cir-child':''}>${preview?`<img src="${esc(preview.url)}" alt="" loading="lazy">`:`<span class="ci-run-placeholder">${icon(active(item)?'play':'image')}</span>`}<small>${esc(tr(item.status))}</small></button>`;}
  // The left list is simply the latest results, newest first: this work's and, after them in time order, other works'.
  // Results from other works are listed only while their file is still in the Library (a deleted asset keeps its record).
  const otherAlive=new Map();
  function checkOtherFile(id,file){
    if(!file?.url||otherAlive.has(id))return;otherAlive.set(id,'checking');
    libraryHasResult(fetcher,file).then(alive=>{otherAlive.set(id,alive);if(host)paintResults();});
  }
  function takesColumn(){
    // This work's takes first (newest first), then a few recent results from other works; the rest on request.
    // Shown on every work, an empty one too: then it starts with other works.
    const mine=state.jobs.slice(0,24);for(const item of state.otherJobs||[])checkOtherFile(item.promptId,imageFiles(item)[0]);
    const others=(state.otherJobs||[]).filter(item=>otherAlive.get(item.promptId)===true),shown=state.railAll?others:others.slice(0,4);
    return mine.map(item=>runCard(item,'select-job')).join('')+(others.length?`<p class="ci-run-group is-other">${esc(st('otherWorks'))}</p><div class="ci-run-others">${shown.map(item=>runCard(item,'open-recent')).join('')}</div>${others.length>4?`<button type="button" class="ci-run-more" data-ci-action="rail-more" aria-expanded="${Boolean(state.railAll)}">${esc(st(state.railAll?'railLess':'railMore',{count:others.length}))}</button>`:''}`:'');
  }
  const starterIdeas=[['ideaPortrait','A man in his thirties reading by a rainy cafe window at dusk, warm lamp light, cinematic photo'],['ideaPlace','A quiet seaside town street at golden hour, soft film grain, wide shot'],['ideaStill','A ceramic coffee cup on a worn wooden table, morning window light, minimal still life'],['ideaCharacter','Full-body character sheet of a young man in a rain jacket, front, side and back views, plain grey background']];
  function modelLabel(){const d=state.draft,r=recipe();return d.modelName&&r?.modelSelection?String(d.modelName).replaceAll('\\','/').split('/').pop().replace(/\.(safetensors|gguf|ckpt|pt)$/i,''):r?.name||'';}
  function sheetInfo(){const d=state.draft,r=recipe(),w=Number(d.width)||1024,h=Number(d.height)||1024;return {w,h,model:modelLabel(),ready:Boolean(r?.available&&!modelSetupMissing()),steps:d.generation?.steps};}
  const sheetModelText=s=>s.model?`${s.model} · ${st(s.ready?'filmReady':'filmNotReady')}`:st('startNoModel');
  const sheetSizeText=s=>`${s.w} × ${s.h}`+(s.steps?` · ${st('sheetSteps',{steps:s.steps})}`:'');
  const sheetRatio=s=>{let a=s.w,b=s.h;while(b){[a,b]=[b,a%b];}return `${s.w/a} : ${s.h/a}`;};
  // The sheet's markup carries no size or model, so a size change keeps the same element and paintSheet eases it.
  function startView(){
    return `<div class="ci-empty ci-start ci-sheet-start" data-ci-sheet-start><div class="ci-sheet-wrap"><div class="ci-sheet" data-ci-sheet><i class="ci-sheet-light" aria-hidden="true"><b></b><b></b><b></b></i><i class="ci-sheet-sheen" aria-hidden="true"></i><div class="ci-sheet-copy"><h3>${esc(st('startTitle'))}</h3><p>${esc(st('sheetHelp'))}</p></div><div class="ci-sheet-drop" aria-hidden="true">${esc(st('photoDrop'))}</div><div class="ci-sheet-meta"><button type="button" class="ci-sheet-model" data-sf-open="model" data-ci-sheet-model style="visibility:hidden"></button><span data-ci-sheet-size></span></div></div><span class="ci-sheet-ratio" data-ci-sheet-ratio aria-hidden="true"></span></div><div class="ci-sheet-ideas" role="group" aria-label="${esc(st('startIdeas'))}">${starterIdeas.map(([key],index)=>`<button type="button" data-ci-action="starter" data-value="${index}" data-ci-mood="${index}">${esc(st(key))}</button>`).join('')}<button type="button" class="ci-sheet-photo" data-ci-action="photo-start">${icon('image')}<span>${esc(st('startPhoto'))}</span></button><input type="file" accept="image/png,image/jpeg,image/webp" data-ci-photo hidden></div></div>`;
  }
  // Size, model and steps change the sheet in place, so its shape eases to the new ratio instead of jumping.
  function paintSheet(){
    if(!host)return;const s=sheetInfo();
    for(const sheet of host.querySelectorAll('[data-ci-sheet]')){
      sheet.style.setProperty('--ci-sheet-ar',(s.w/s.h).toFixed(4));const start=sheet.closest('[data-ci-sheet-start]');
      const model=start.querySelector('[data-ci-sheet-model]');if(model){model.style.visibility=state.catalog?'':'hidden';model.textContent=state.catalog?sheetModelText(s):'';model.dataset.ready=String(Boolean(state.catalog&&s.ready));}
      start.querySelector('[data-ci-sheet-size]').textContent=sheetSizeText(s);start.querySelector('[data-ci-sheet-ratio]').textContent=sheetRatio(s);
    }
  }
  async function openRecent(promptId){
    const owner=workSession.getState().items.find(item=>!item.deletedAt&&Array.isArray(item.snapshot?.jobIds)&&item.snapshot.jobIds.includes(promptId));
    if(owner&&owner.id!==workSession.getActiveId()){if(!await workSession.openWork(owner.id))return;state.selectedId=promptId;state.selected=null;state.file=0;await loadJob(promptId);persist();toast(st('openedWork'));return;}
    // No saved work holds it: show it on the stage and let the person choose to take its settings.
    const data=await api(path('/image/jobs/'+encodeURIComponent(promptId),composerJobEnvironment(state,promptId))),job=data.job||data;
    if(!job||!imageFiles(job).length)return;state.peek=job;paintResults();
  }
  function peekView(){
    const job=state.peek,file=imageFiles(job)[0];
    return `<div class="ci-peek-bar" role="status"><span>${esc(st('peekFrom'))}</span>${job.settings?`<button type="button" class="button primary" data-ci-action="peek-take">${esc(st('peekTake'))}</button>`:''}<button type="button" class="button" data-ci-action="peek-close">${esc(st('peekClose'))}</button></div>
      <div class="ci-stage has-media ci-peek" style="--ci-media-ratio:${resultRatio(file,job)}"><div class="ci-image-open"><img src="${esc(file.url)}" alt="${esc(job.name||tr('result'))}"></div></div>
      <div class="ci-run-list" aria-label="${esc(st('takes'))}">${takesColumn()}</div>`;
  }
  function settingsView(job){const s=job.settings;if(!s)return '';if(job.purpose)return `<details class="ci-result-settings"><summary title="${esc(tr('details'))}">${renderIcon('circle-info',{size:18})}<span>${tr('details')}</span></summary><dl><dt>${esc(t('imageRemixStage.details'))}</dt><dd>${esc(t('imageRemixStage.referenceMade'))}</dd><dt>${tr('preset')}</dt><dd>${esc(s.recipeId||s.engine||'')}</dd><dt>${esc(t('imageRemixStage.instruction'))}</dt><dd>${esc(s.replacementPrompt||s.prompt||'')}</dd></dl></details>`;return `<details class="ci-result-settings"><summary title="${esc(tr('details'))}">${renderIcon('circle-info',{size:18})}<span>${tr('details')}</span></summary><dl><dt>${tr('preset')}</dt><dd>${esc(s.recipeId)}</dd>${s.modelName?`<dt>${tr('model')}</dt><dd>${esc(s.modelName)}</dd>`:''}<dt>${tr('size')}</dt><dd>${s.width} × ${s.height}</dd><dt>${tr('usedSeed')}</dt><dd>${esc(s.generation?.seed)}</dd><dt>${tr('sampling')}</dt><dd>${esc(s.generation?.steps)} / CFG ${esc(s.generation?.cfg)} / ${esc(s.generation?.sampler)} / ${esc(s.generation?.scheduler)}</dd></dl><pre>${esc(s.prompt)}</pre></details>`;}
  const executionJob=()=>state.jobs.find(item=>item.status==='running')||state.jobs.find(active);
  const submitBlocked=()=>!!onePicture||remix.busy()||!workSession.hasCurrent()||!state.catalog||!recipe()?.available||modelSetupMissing()||state.submitting||state.uncertain||state.draft.includeUpscale&&upscaleAvailability()?.available===false;
  function submitView(){return `<div class="ci-submit"><small${workStore?' hidden':''}>${tr(state.storageError?'storageError':'local')}</small><div class="ci-run-controls">${workSession.renderSaveButton()}<button class="button primary" type="submit" form="ci-generation-form" ${submitBlocked()?'disabled':''}>${icon('play')}${tr(state.submitting?'submitting':'generate')}</button><button type="button" class="button" data-ci-action="stop" hidden>${tr('stop')}</button></div></div>`;}
  function executionView(){return renderComposerExecution({label:tr('generate'),attributes:'data-ci-execution',statusNotices:'<p class="ci-error" data-ci-form-error role="alert"></p><div class="ci-dock-notices" data-ci-execution-notices></div>',actions:`<div data-ci-connection>${connectionNotice()}</div><div data-ci-submit>${submitView()}</div>`});}
  function paintRecipe(){
    const slot=host?.querySelector('[data-sf-recipe-slot]');if(!slot)return;
    const d=state.draft,r=recipe(),g=d.generation,model=modelLabel();
    const chips=[{section:'model',dot:r?.available&&!modelSetupMissing()?'#7cc7ff':'#ffb86b',value:model||st('noModel'),strong:true},{section:'size',label:`${d.width} × ${d.height}`},{section:'sampling',label:st('sampling',{steps:g.steps,cfg:g.cfg,sampler:g.sampler})},{section:'lora',label:st('lora'),value:String(d.loras.length)},{section:'seed',label:state.random?st('randomSeed'):st('seed',{seed:g.seed})},d.includeUpscale?{section:'finish',label:st('finish',{target:d.upscale.target.toUpperCase()})}:null,d.includeRefiner?{section:'finish',label:st('polish')}:null,r?.supportsNegativePrompt===false?null:{section:'avoid',label:st('avoid'),value:d.negativePrompt.trim()?'✓':''}];
    paintStageRecipe(slot,renderStageRecipe({chips,allLabel:st('allSettings'),esc}));stageFrame.paint();paintSheet();
  }
  function paintExecution(){
    if(!host)return;
    const job=executionJob(),node=job?.progress?.node||{},waiting=state.loading||!settled,working=Boolean(job||remix.busy()||state.submitting),status=job?.status||(state.submitting||remix.busy()?'queued':waiting?'loading':state.uncertain||state.error||state.historyError||state.catalog&&state.connectionError?'failed':state.catalog&&recipe()?.available&&!modelSetupMissing()?'ready':state.catalog?'blocked':'disconnected');
    const start=Date.parse(job?.startedAt||job?.createdAt),end=Date.parse(job?.finishedAt)||Date.now(),elapsedMs=Number.isFinite(start)?Math.max(0,end-start):null;
    const preparation=preparationHint();
    const title=job?jobTitle(job):remix.busy()?t('imageRemix.running'):state.submitting?tr('submitting'):waiting?'':state.catalog&&state.connectionError?tr('connectionError'):state.catalog?tr(modelSetupMissing()?'manualModelNeeded':recipe()?.available?'ready':'unavailable'):engineOff()?'':preparation?.title || tr(state.environments.length?'offline':'noEnvironment');
    const summary=[state.draft.modelName||recipe()?.name,Number.isFinite(state.draft.width)&&Number.isFinite(state.draft.height)?`${state.draft.width} × ${state.draft.height}`:''].filter(Boolean).join(' · ');
    const connectionDetail=state.connectionError||preparation?.detail||tr(state.environments.length?'offlineHelp':'registerHelp');
    const detail=job?`${hasObservedProgress(node)?`${node.value} / ${node.max} · `:''}${runningStage(job)==='upscaling'?tr('baseImageReady'):job.name||tr('result')}`:!waiting&&!state.catalog?(engineOff()?'':connectionDetail):waiting?'':summary;
    paintRecipe();
    paintComposerExecution(host.querySelector('[data-ci-execution]'),{state:status,active:working,title,detail,value:node.value,max:node.max,elapsedMs,progressLabel:job?title:tr('progress')});
    const submit=host.querySelector('[data-ci-submit] button[type="submit"]');if(submit){submit.disabled=Boolean(submitBlocked());const label=tr(state.submitting?'submitting':'generate');if(!submit.textContent.includes(label))submit.innerHTML=icon('play')+esc(label);}
    const stop=host.querySelector('[data-ci-submit] [data-ci-action="stop"]');if(stop){stop.hidden=!job;stop.disabled=state.canceling;stop.dataset.value=job?.promptId||'';}
    const error=host.querySelector('[data-ci-form-error]'),errorText=(state.catalog||job)&&state.connectionError?state.connectionError:state.uncertain&&state.error===tr('networkHelp')?'':state.error;if(error&&error.textContent!==errorText)error.textContent=errorText;
    const notices=host.querySelector('[data-ci-execution-notices]'),markup=`${state.historyError?`<p class="ci-history-error ci-error" role="status">${esc(state.historyError)} ${button('poll',tr('checkJob'))}</p>`:''}${state.uncertain?`<p class="ci-uncertain ci-error">${tr('networkHelp')} ${button('recover',tr('reconnect'))}</p>`:''}`;if(notices&&executionNoticeMarkup.get(notices)!==markup){notices.innerHTML=markup;executionNoticeMarkup.set(notices,markup);}
  }
  function hasObservedProgress(node){return Number.isFinite(node.value)&&Number.isFinite(node.max)&&node.max>0;}
  function columnView(name,label,content){
    const id=`ci-${name}-content`,collapsed=collapsedColumns[name];
    const railLabel=columnLabel(name),expand=tr('expandColumn',{name:railLabel});
    return `<section class="ci-column" data-ci-column="${name}" data-collapsed="${collapsed}" aria-label="${esc(label)}"${name==='settings'?' data-sf-drawer-panel data-sf-drawer-scroll':''}><div class="ci-column-heading composer-panel-header" ${collapsed?'hidden':''}>${name==='result'?paneHeader('studioOutput','studioPreview','studioPreviewHelp','image'):`<h2>${esc(label)}</h2>`}${headerCollapse(name,name==='settings'?'left':'right')}</div><button type="button" class="ci-column-rail composer-region-rail" data-ci-action="toggle-column" data-value="${name}" aria-label="${esc(expand)}" title="${esc(expand)}" data-composer-tooltip="${esc(expand)}" aria-controls="${id}" aria-expanded="${!collapsed}" ${collapsed?'':'hidden'}><img class="icon" src="/public/icons/chevron-${name==='settings'?'right':'left'}.svg" alt="" aria-hidden="true"><span>${esc(railLabel)}</span></button><div id="${id}" class="ci-column-body" data-ci-column-content ${collapsed?'hidden':''}>${content}</div></section>`;
  }
  const columnLabel=name=>tr(name==='settings'?'settingsColumn':'result');
  const headerCollapse=(name,side)=>iconButton('toggle-column',tr('collapseColumn',{name:columnLabel(name)}),side==='left'?'chevron-left':'chevron-right',{value:name,className:'composer-region-collapse panel-header-toggle',attributes:`data-ci-side="${side}" aria-controls="ci-${name}-content" aria-expanded="${!collapsedColumns[name]}"`});
  function dividerView(){
    return `<div class="composer-region-divider panel-resize-gap" data-ci-divider="main"><div class="composer-region-resize" data-ci-resize="result" role="separator" tabindex="0" aria-orientation="vertical" aria-label="${esc(tr('resizeColumn',{name:tr('result')}))}" aria-controls="ci-result-content"></div></div>`;
  }
  function columnResizeMax(){
    const columns=host?.querySelector('.ci-columns');if(!columns)return 0;
    const available=columns.offsetWidth||host.clientWidth||host.parentElement?.clientWidth||window.innerWidth;
    return Math.max(0,available-320-readPanelGeometry(columns).dividerWidth);
  }
  function columnResizeMin(){
    const columns=host?.querySelector('.ci-columns');if(!columns)return 320;
    const available=columns.offsetWidth||host.clientWidth||host.parentElement?.clientWidth||window.innerWidth;
    return imageComposerResultMinimum(available,readPanelGeometry(columns).dividerWidth,collapsedColumns);
  }
  function paintLayout(){
    if(!host)return;
    const columns=host.querySelector('.ci-columns');
    if(!columns)return;
    const stage=host.querySelector('.ci-stage'),ratio=Number(stage?.style.getPropertyValue('--ci-media-ratio'))||2/3;
    const availableWidth=host.clientWidth||host.parentElement?.clientWidth||window.innerWidth;
    const preferredWidths=Object.fromEntries(['result'].map(name=>[name,parseFloat(columns?.style.getPropertyValue(`--ci-${name}-width`))]));
    const layout=imageComposerColumnLayout({availableWidth,previewHeight:window.innerHeight*.62,ratio,collapsedColumns,preferredWidths,...readPanelGeometry(columns)});
    for(const column of host.querySelectorAll('[data-ci-column]')){
      const name=column.dataset.ciColumn,collapsed=document.documentElement.dataset.ui==='studio'&&!editing()?false:collapsedColumns[name];
      column.dataset.collapsed=String(collapsed);
      if(name==='result')columns.dataset.resultCollapsed=String(collapsed);
      column.querySelector('.ci-column-heading').hidden=collapsed;
      column.querySelector('.ci-column-rail').hidden=!collapsed;
      column.querySelector('[data-ci-column-content]').hidden=collapsed;
      const rail=column.querySelector('.ci-column-rail'),railLabel=columnLabel(name),expand=tr('expandColumn',{name:railLabel});
      rail.setAttribute('aria-expanded',String(!collapsed));rail.setAttribute('aria-label',expand);rail.setAttribute('title',expand);rail.dataset.composerTooltip=expand;rail.querySelector('span').textContent=railLabel;
      if(name==='settings')columns?.style.setProperty('--ci-settings-track',collapsed?'var(--composer-collapsed-width,20px)':'minmax(0,1fr)');
      else{
        columns?.style.setProperty(`--ci-${name}-default`,`${layout.widths[name]}px`);
        columns?.style.setProperty(`--ci-${name}-track`,collapsed?'var(--composer-collapsed-width,20px)':collapsedColumns.settings?'minmax(0,1fr)':`var(--ci-${name}-width,var(--ci-${name}-default))`);
        if(!collapsed&&!collapsedColumns.settings&&Number.isFinite(preferredWidths[name])&&preferredWidths[name]!==layout.widths[name])columns?.style.setProperty(`--ci-${name}-width`,`${layout.widths[name]}px`);
      }
    }
    for(const control of host.querySelectorAll('.composer-region-collapse[data-ci-action="toggle-column"]')){
      const name=control.dataset.value,collapsed=collapsedColumns[name],label=tr(collapsed?'expandColumn':'collapseColumn',{name:columnLabel(name)});
      control.setAttribute('aria-expanded',String(!collapsed));control.setAttribute('aria-label',label);control.setAttribute('title',label);control.dataset.composerTooltip=label;
      control.querySelector('img').src=`/public/icons/chevron-${(control.dataset.ciSide==='left')!==collapsed?'left':'right'}.svg`;
    }
    splitters?.refresh();paintShape();
    for(const control of host.querySelectorAll('[data-ci-action="add-lora"]'))control.disabled=!state.catalog||state.submitting||state.draft.loras.length>=64;
  }
  function rememberColumnFocus(element){
    const column=element?.closest?.('[data-ci-column]');
    if(column&&element.closest('[data-ci-column-content]'))columnFocus.set(column.dataset.ciColumn,{element,start:element.selectionStart,end:element.selectionEnd});
  }
  function toggleColumn(name){
    if(!Object.hasOwn(collapsedColumns,name))return;
    const column=host.querySelector(`[data-ci-column="${name}"]`);
    if(!column)return;
    const focusInside=column.contains(document.activeElement);
    if(!collapsedColumns[name]&&focusInside)rememberColumnFocus(document.activeElement);
    collapsedColumns[name]=!collapsedColumns[name];if(collapsedColumns[name])collapsedColumns[name==='settings'?'result':'settings']=false;paintLayout();persist();
    if(collapsedColumns[name]){if(focusInside)column.querySelector('.ci-column-rail').focus();}
    else{
      const remembered=columnFocus.get(name);
      if(remembered?.element.isConnected){remembered.element.focus();if(typeof remembered.element.setSelectionRange==='function'&&remembered.start!==null)try{remembered.element.setSelectionRange(remembered.start,remembered.end);}catch{}}
      else{
        [...host.querySelectorAll(`.composer-region-collapse[data-value="${name}"]`)].find(control=>!control.closest('[hidden]'))?.focus();
      }
    }
  }
  function createPaneView(){return `
        <div class="studio-heading"><div><span class="studio-kicker">${tr('studioKicker')}</span><h1>${tr('studioTitle')}</h1></div><p>${tr('studioHelp')}</p></div>
        <div class="ci-scroll"><div class="ci-columns studio-layout">${columnView('settings',tr('settingsColumn'),`<div class="sf-drawer-head"><h2>${esc(st('settings'))}</h2><button type="button" class="sf-drawer-close" data-sf-close aria-label="${esc(st('closeSettings'))}" title="${esc(st('closeSettings'))}">${icon('x')}</button></div><div data-ci-form>${fields()}</div>`)}${dividerView()}<div class="ci-v2-main"><div class="sf-wash" data-sf-wash aria-hidden="true"></div><div class="ci-stage-workspace">${columnView('result',tr('result'),`<div class="ci-results" data-ci-results>${resultView()}</div>`)}<div id="ci-remix-overlay" data-ci-remix-overlay></div></div><div class="ci-v2-dock" data-sf-composer><div data-sf-recipe-slot></div><div data-ci-prompt-dock></div><div class="ci-materials" data-ci-materials></div>${executionView()}</div></div></div></div>
        <div data-ci-dialogs></div>${modelSettingsDialog()}<dialog class="ci-image-dialog" aria-label="${tr('enlarge')}"><div class="ci-dialog-header"><strong>${tr('result')}</strong>${button('close-preview',tr('close'))}</div><img alt="${tr('result')}"></dialog>`;}
  function editPaneView(){return `<div class="studio-heading" data-ci-edit-heading><div><h1>${tr('editTitle')}</h1></div></div><section class="ie-review character-edit-return" data-character-edit-return hidden></section><div class="ci-edit-landing" data-ci-edit-landing><div data-ci-source-picker></div></div><div class="ci-editor-slot" data-ci-editor></div><p class="ci-error" data-ci-source-error role="alert" hidden></p>`;}
  function ensureCreateDom(){
    if(!host||createDomReady)return;createDomReady=true;const pane=host.querySelector('[data-ci-create]');pane.innerHTML=createPaneView();placeImagePromptDock(host);
    if(!editing())promptPair=mountPromptPair({
      host,signal:controller.signal,fetcher,storage,esc,toast,L:(ko,en)=>getLocale()==='ko'?ko:en,
      read:()=>{
        if(!host||mountingWork||unmounting||editing()||editorVisible||!workSession.hasCurrent()||executionBusy())return null;
        const {prompt,modelName,loras}=state.draft;
        return {...readWorkContext(),prompt,modelName,loras:loras.map(row=>row.name)};
      },
      open:value=>{
        if(busyForSettings()||!workSession.canCreateWork()||polling||state.loading)return false;
        persist();pendingEntry={kind:'pair',value};queueMicrotask(loadPendingEntry);return true;
      },
    });
    splitters=bindComposerSplitters(pane.querySelector('.ci-columns'),{key:'awiw.composer.image.regions.v1',splitters:[{selector:'[data-ci-resize="result"]',panel:'[data-ci-column="result"]',variable:'--ci-result-width',min:()=>columnResizeMin(),max:()=>columnResizeMax(),maxRatio:.7,preservePreferredWidth:true,direction:-1,isCollapsed:()=>document.documentElement.dataset.ui==='studio'||collapsedColumns.settings||collapsedColumns.result}],storage,onResize:()=>paintLayout()});
    const Resize=globalThis.ResizeObserver||window.ResizeObserver;if(typeof Resize==='function'){layoutObserver=new Resize(()=>paintLayout());layoutObserver.observe(pane.querySelector('.ci-columns'));}
    mountRemix();stageFrame.mount(host.querySelector('.ci-workspace'));imageDeck?.unmount();imageDeck=mountImageSettingsDeck(host.querySelector('[data-ci-column=settings] .sf-drawer-head')?.parentElement);paintLayout();
  }
  function ensureEditDom(){if(!host||editDomReady)return;editDomReady=true;host.querySelector('[data-ci-edit-pane]').innerHTML=editPaneView();sourcePickerMounted=true;sourcePicker.mount(host.querySelector('[data-ci-source-picker]'));}
  function ensureEditorReady(){
    if(!host||unmounting||!workSession.hasCurrent())return Promise.resolve(false);if(editorReadyPromise)return editorReadyPromise;if(editorMounted&&editorRestored)return Promise.resolve(true);
    ensureEditDom();const owner=editor,own=epoch,work=readWorkContext(),retained=retainedEditorState?clone(retainedEditorState):null;editorPreparing=true;
    // An explicit Edit/Resume must expose the pending owner's recovery tools,
    // rather than leaving a hidden AI lock behind the Basic mode selector.
    if(retained?.workspaceVersion===1&&retainedAiPending(retained))retained.mode='ai';
    const pending=Promise.resolve().then(async()=>{
      if(own!==epoch||!host||owner!==editor||!sameWorkContext(work))return false;
      editorMounted=true;owner.mount(host.querySelector('[data-ci-editor]'));if(retained)await owner.restoreState(retained);
      if(own!==epoch||!host||owner!==editor||!sameWorkContext(work))return false;
      editorRestored=true;editorStarted=owner.getSessionState().hasSource;retainedEditorState=owner.exportState();return true;
    }).catch(issue=>{if(own===epoch&&host&&owner===editor&&sameWorkContext(work)){owner.unmount();editorMounted=false;editorRestored=false;choosingSource=true;sourceOpening=false;editSourceError=issue.message;}return false;}).finally(()=>{if(editorReadyPromise!==pending)return;editorReadyPromise=null;editorPreparing=false;if(own===epoch&&host&&owner===editor){paintEditorMode();workSession.paint();}});
    editorReadyPromise=pending;return pending;
  }
  function render(){
    return `<section class="ci-workspace" data-image-layout="v2" data-studio-page="${editing()?'image-edit':'image'}" data-image-workspace="${workspace}">
      ${workSession.render({modesHtml:editing()?'<span class="ci-edit-modes" data-ci-edit-modes></span>':'',modesLeading:editing()||undefined,toolsHtml:`${editing()?'':`<button type="button" class="button sf-toggle" data-sf-toggle="image" aria-expanded="false">${icon('sliders-horizontal')}<span>${esc(st('settings'))}</span></button>`}${iconButton('change-image',tr('changeImage'),'image',{className:'composer-control-bare'})}${iconButton('resume-edit',tr('resumeEdit'),'move-right',{className:'composer-control-bare'})}${editing()?`<span class="ci-edit-work-save" data-ci-edit-work-save${!workSession.hasCurrent()||!choosingSource?' hidden':''}>${workSession.renderSaveButton()}</span>`:''}`})}
      <div class="composer-start-host" data-ci-start${editing()||workSession.hasCurrent()?' hidden':''}>${editing()||workSession.hasCurrent()?'':startView()}</div>
      <div id="ci-create-pane" class="ci-create-pane" role="region" aria-label="${tr('studioTitle')}" data-ci-create hidden></div>
      <div id="ci-edit-pane" class="ci-edit-pane" role="region" aria-label="${tr('editTitle')}" data-ci-edit-pane hidden></div>
      <dialog class="ci-source-confirm" data-ci-source-confirm aria-labelledby="ci-source-confirm-title"><h2 id="ci-source-confirm-title">${tr('changeImage')}</h2><p></p><div>${button('cancel-source',tr('cancel'))}${button('confirm-source',tr('replaceSource'),{primary:true})}</div></dialog>
    </section>`;
  }
  function paintLoras(){
    const slot=host?.querySelector('[data-ci-loras]');if(!slot)return;
    const body=slot.closest('.studio-ingredients')||slot.closest('.ci-column-body'),top=body?.scrollTop||0,listTop=slot.querySelector('.ci-lora-list')?.scrollTop||0,focused=document.activeElement,focusKey=slot.contains(focused)?focused.dataset.ciField:null;
    slot.innerHTML=loraFields();if(body)body.scrollTop=top;if(slot.querySelector('.ci-lora-list'))slot.querySelector('.ci-lora-list').scrollTop=listTop;paintLayout();
    if(focusKey)host.querySelector(`[data-ci-field="${focusKey}"]`)?.focus();
  }
  function paintForm(){
    if(!workSession.hasCurrent()||editorVisible)return;
    ensureCreateDom();
    const slot=host?.querySelector('[data-ci-form]');if(!slot)return;
    const opened=[...host.querySelectorAll('details[open][data-ci-details]')].map(item=>item.dataset.ciDetails),focused=document.activeElement,focusKey=host.contains(focused)?focused.dataset.ciField:null,start=focused?.selectionStart,end=focused?.selectionEnd;
    const scrolls=['.studio-ingredients','.studio-authoring','.ci-scroll'].map(selector=>[selector,host.querySelector(selector)?.scrollTop||0]);
    const retainedRemix=host.querySelector('[data-ci-remix]');
    slot.innerHTML=fields();placeImagePromptDock(host);if(retainedRemix&&retainedRemix===remixHost)host.querySelector('[data-ci-remix]').replaceWith(retainedRemix);for(const item of host.querySelectorAll('[data-ci-details]'))if(opened.includes(item.dataset.ciDetails))item.open=true;
    mountRemix();paintModelSettings();promptPair?.attachOption();
    paintLoras();paintExecution();materialsUi.paint();
    if(focusKey){const replacement=host.querySelector(`[data-ci-field="${focusKey}"]`);replacement?.focus();if(start!==null&&typeof replacement?.setSelectionRange==='function')try{replacement.setSelectionRange(start,end);}catch{}}
    for(const [selector,top] of scrolls){const element=host.querySelector(selector);if(element)element.scrollTop=top;}
    paintedFormContext=formContext();
  }
  function paintRemixToggle(){const button=host?.querySelector('[data-ci-action="toggle-remix"]');if(button)button.setAttribute('aria-expanded',String(remix.exportState().opened));}
  function mountRemix(){if(!workSession.hasCurrent()||editorVisible)return;const next=host?.querySelector('[data-ci-remix]');if(next&&next!==remixHost){remixHost=next;remix.mount(next);}if(remixHost)remix.sync();paintRemixToggle();}
  function paintConnection(){
    if(!host)return;
    const slot=host.querySelector('[data-ci-connection]');if(slot){const launcher=slot.querySelector('[data-ci-action=launcher]');if(settled&&!state.loading&&!state.catalog&&!engineOff()){if(!launcher)slot.innerHTML=connectionNotice();else {const label=preparationHint()?.actionLabel || tr('launcher');if(launcher.textContent!==label)launcher.textContent=label;}}else if(slot.firstChild)slot.replaceChildren();}
    paintExecution();paintEditorMode();
  }
  function paintResults(){remixStage.paint();
    paintExecution();const slot=host?.querySelector('[data-ci-results]');if(!slot)return;
    {const files=imageFiles(state.selected),file=files[state.file]||files[0];paintStageWash(host.querySelector('[data-sf-wash]'),workSession.hasCurrent()?file?.url:'');}
    const next=workSession.hasCurrent()?resultView():'';if(next===resultHtml)return;resultHtml=next;
    const list=slot.querySelector('.ci-run-list'),left=list?.scrollTop||0,details=slot.querySelector('details')?.open;
    const template=document.createElement('div');template.innerHTML=next;
    if(details&&template.querySelector('details'))template.querySelector('details').open=true;
    // A new frame changes only src. Keep the connected image in place so the
    // browser can display the previous decoded frame while loading its update.
    const currentPreview=slot.querySelector('[data-ci-preview]'),nextPreview=template.querySelector('[data-ci-preview]');
    const keepPreview=currentPreview&&nextPreview&&currentPreview.dataset.ciPreview===nextPreview.dataset.ciPreview;
    if(keepPreview){
      const image=currentPreview.querySelector('img');
      const nextImage=nextPreview.querySelector('img');
      if(image.getAttribute('src')!==nextImage.getAttribute('src'))image.setAttribute('src',nextImage.getAttribute('src'));
      image.setAttribute('alt',nextImage.getAttribute('alt'));image.hidden=false;
      currentPreview.dataset.ciPreviewKind=nextPreview.dataset.ciPreviewKind;
      if(currentPreview.querySelector('span').innerHTML!==nextPreview.querySelector('span').innerHTML)currentPreview.querySelector('span').innerHTML=nextPreview.querySelector('span').innerHTML;
    }
    // The stage is painted after it is drawn (the empty sheet's size, model and light), so the live stage never matches
    // fresh markup. Keep it whenever its markup is unchanged since the last paint, so updates elsewhere (the other-works
    // list filling in) do not rebuild it and make it flash.
    const nextStageHtml=template.querySelector('.ci-stage')?.outerHTML||'',sameStage=Boolean(nextStageHtml)&&nextStageHtml===stageHtml&&Boolean(slot.querySelector('.ci-stage'));stageHtml=nextStageHtml;
    const currentStage=slot.querySelector('.ci-stage'),nextStage=template.querySelector('.ci-stage'),currentImage=currentStage?.querySelector('img'),nextImage=nextStage?.querySelector('img');
    if(currentImage&&nextImage&&currentImage.getAttribute('src')===nextImage.getAttribute('src'))nextStage.style.setProperty('--ci-media-ratio',currentStage.style.getPropertyValue('--ci-media-ratio'));
    // Keep unchanged controls and decoded images connected while progress changes.
    // Replacing the whole pane between pointerdown and pointerup loses the click.
    patchAssetWorkspace(slot,template,{gridSelector:'.ci-run-list',cardAttribute:'data-value',preserveSelectors:keepPreview||sameStage?['.ci-stage']:[]});
    if(slot.querySelector('.ci-run-list'))slot.querySelector('.ci-run-list').scrollTop=left;
    if(!state.peek && state.selected?.status==='complete'){
      const files=imageFiles(state.selected);
      showPictureReview({slot,job:state.selected,file:files[state.file]||files[0],
        environmentId:composerJobEnvironment(state,state.selectedId),storage,fetcher,ko:getLocale()==='ko',signal:controller.signal});
    }
    paintSheet();paintLayout();
  }
  function applyRecipe(id){
    const previous=recipe(),r=state.catalog?.recipes.find(item=>item.id===id);
    const normalized=name=>String(name).replaceAll('\\','/');
    const previousRequired=new Set((previous?.requiredLoras||[]).map(row=>normalized(row.name)));
    const nextRequired=new Set((r?.requiredLoras||[]).map(row=>normalized(row.name)));
    // Selecting a different recipe replaces only the recipe-bound accelerator.
    // User styles remain; reopening saved work never calls this conversion.
    if(previous?.id!==id)state.draft.loras=state.draft.loras.filter(row=>!previousRequired.has(normalized(row.name)));
    if(r?.requiredLoras?.length)state.draft.loras=[...r.requiredLoras.map(row=>({...row})),...state.draft.loras.filter(row=>!nextRequired.has(normalized(row.name)))];
    preserveModelSelection=false;state.draft.recipeId=id;
    if(r){const d=r.defaults||{};state.draft.width=d.width||1024;state.draft.height=d.height||1024;Object.assign(state.draft.generation,d);delete state.draft.generation.width;delete state.draft.generation.height;for(const key of modelKeys)state.draft[key]=r.modelFields?.[key]?.selected||'';}
    persist();paintForm();
  }
  function resetEnvironment(id){Object.assign(state,{environmentId:id,executionBinding:composerEnvironmentBinding(state.environments,id),catalog:null,loading:true,canceling:false,jobs:[],selected:null,selectedId:'',file:0,uncertain:false,error:'',connectionError:'',historyError:''});}
  async function syncEditorEnvironment({force=false}={}){
    // Opening a source supplies its engine explicitly. An empty, hidden editor
    // does not need to reload its catalog during every availability check.
    const session=editorSession();if(!editorMounted||!workSession.hasCurrent()||!session.canChangeSource)return;
    const key=JSON.stringify([workRevision,sourceRevision,state.environmentId,state.executionBinding]),ready=Boolean(state.catalog);
    if(!force&&editorEnvironmentCheck.key===key&&(editorEnvironmentCheck.succeeded||editorEnvironmentCheck.ready===ready))return;
    // A failed offline read may retry when the engine becomes ready, or when
    // requested explicitly, without repeatedly locking the current work tabs.
    const check={key,ready,succeeded:false};editorEnvironmentCheck=check;
    check.succeeded=Boolean(await editor.setExecutionEnvironment?.({environmentId:state.environmentId,executionBinding:state.executionBinding}));
  }
  async function checkLiveEnvironment(data){
    if(!host||checking||liveChecking||document.hidden||mountingWork)return;liveChecking=true;const own=epoch,work=readWorkContext();
    try{if(own!==epoch||!sameWorkContext(work))return;builtinPreparation=readBuiltinPreparation(data.builtin);const rows=data.items||[],target={...state,environments:rows};retainComposerEnvironment(target,{busy:executionBusy()});if(own===epoch&&(target.environmentId!==state.environmentId||environmentFingerprint(rows)!==environmentStamp||!state.catalog&&!engineOff()))await refresh({silent:true,environments:rows});else{if(state.connectionError){state.connectionError='';paintConnection();}if(!executionBusy())await syncEditorEnvironment();}}
    catch(error){if(own===epoch&&sameWorkContext(work)&&error.name!=='AbortError'){state.connectionError=error.message;paintConnection();}}
    finally{if(own===epoch)liveChecking=false;}
  }
  async function refresh({silent=false,environments}={}){
    // A background check retains the last settled connection message until it
    // resolves. Intermediate history paints must not blank the offline status.
    if(!host)return;if(checking){refreshQueued=true;return;}checking=true;refreshQueued=false;let historyRestored=false;const own=epoch,work=readWorkContext(),current=()=>own===epoch&&sameWorkContext(work);if(!silent){state.loading=true;state.error='';paintConnection();}
    try{const data=environments?{items:environments}:await api('/environments');if(!current())return;state.environments=data.items||[];if(!environments)builtinPreparation=readBuiltinPreparation(data.builtin);environmentStamp=environmentFingerprint(state.environments);
      // Restore submitted jobs before selecting the next target, so an active
      // job keeps its owner even when this work was reopened on another engine.
      if(workSession.hasCurrent()&&state.environmentId){await poll();historyRestored=true;}
      if(!current())return;
      const previousEnvironment=state.environmentId;retainComposerEnvironment(state,{busy:executionBusy()});
      if(previousEnvironment!==state.environmentId){loraController?.abort();loraController=null;loraHydrating=false;loraAttempted.clear();loraPresentations.clear();}
      await syncEditorEnvironment({force:!silent});
      if(!current())return;
      persist();useEngine('image',state.environmentId);if(!state.environmentId){state.catalog=null;state.connectionError='';return;}const catalog=await api(path('/image/catalog'));if(!current())return;state.catalog=catalog;state.connectionError='';reportEngine(state.environmentId,'ready');await syncEditorEnvironment();if(!current())return;if(workSession.hasCurrent()&&!state.draft.recipeId)applyRecipe(catalog.recipes.find(r=>r.available)?.id||catalog.recipes[0]?.id||'');if(workSession.hasCurrent()){if(!preserveModelSelection)for(const [key,field] of Object.entries(recipe()?.modelFields||{}))if(modelKeys.includes(key)&&!state.draft[key]&&field.selected)state.draft[key]=field.selected;persist();if(!historyRestored)await poll();}}
    catch(error){if(current()&&error.name!=='AbortError'){builtinPreparation=null;loraController?.abort();loraController=null;loraHydrating=false;state.catalog=null;state.connectionError=reportEngineError(state.environmentId,error)?'':error.message;if(state.environmentId&&!historyRestored)await poll();}}
    finally{if(own===epoch){checking=false;if(!current()||refreshQueued){void refresh({silent:true});}else{state.loading=false;settled=true;paintConnection();if(paintedFormContext!==formContext())paintForm();loraAttempted.clear();if(workSession.hasCurrent())hydrateLoras();if(pendingImage)void loadPendingImage();loadPendingEntry();}}}
  }
  async function loadJob(id){const work=readWorkContext(),job=await api(path('/image/jobs/'+encodeURIComponent(id),composerJobEnvironment(state,id)));if(!sameWorkContext(work)||state.selectedId!==id)return;state.selected=job.job||job;if(job.connectionError)state.historyError=job.connectionError;paintResults();}
  async function poll(){
    if(polling||!workSession.hasCurrent()||!host)return;polling=true;const own=epoch,work=readWorkContext(),current=()=>own===epoch&&sameWorkContext(work);
    try{const groups=[...new Set([...composerJobEnvironmentGroups({...state,jobIds:workJobIds||Object.keys(state.jobEnvironments)}),...(workJobIds===null&&historyEnvironmentId?[historyEnvironmentId]:[])])],all=[],errors=[],deleted=new Set();
      for(const environmentId of groups){try{const data=await api(path('/image/jobs',environmentId));if(!current())return;for(const item of data.items||data.jobs||[]){if(item.outputsDeleted){deleted.add(item.promptId);continue;}if(workJobIds===null||workJobIds.includes(item.promptId)||item.promptId===state.selectedId)rememberComposerJobEnvironment(state,item.promptId,environmentId);all.push(item);}if(data.error){errors.push(data.error);const listed=new Set((data.items||data.jobs||[]).map(item=>item.promptId));all.push(...state.jobs.filter(item=>composerJobEnvironment(state,item.promptId)===environmentId&&!listed.has(item.promptId)));}}catch(error){if(error.name==='AbortError')throw error;if(!current())return;errors.push(error.message);all.push(...state.jobs.filter(item=>composerJobEnvironment(state,item.promptId)===environmentId));}}
      /* Pictures a remix drew with the reference engine are edit jobs, which the list above leaves out. */{const listed=new Set(all.map(item=>item.promptId));for(const id of remixStage.referenceIds()){if(listed.has(id)||deleted.has(id)||!(workJobIds||[]).includes(id))continue;const known=state.jobs.find(item=>item.promptId===id);if(known?.status==='complete'&&imageFiles(known).length){all.push(known);continue;}try{const data=await api(path('/image/jobs/'+encodeURIComponent(id),composerJobEnvironment(state,id))),job=data.job||data;if(job.outputsDeleted)deleted.add(id);else all.push(job);}catch(error){if(error.name==='AbortError')throw error;if(known)all.push(known);}}}
      if(!current())return;state.jobs=(workJobIds===null?all:all.filter(item=>workJobIds.includes(item.promptId))).sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));state.otherJobs=workJobIds===null?[]:all.filter(item=>!workJobIds.includes(item.promptId)&&item.status==='complete'&&imageFiles(item).length).sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||''))).slice(0,24);state.historyError=errors.join(' ');/* A result whose picture file was deleted leaves the work's list. */if(deleted.has(state.selectedId)){state.selectedId='';state.selected=null;state.file=0;}if(!state.selectedId&&state.jobs.length)state.selectedId=state.jobs[0].promptId;const selected=state.jobs.find(item=>item.promptId===state.selectedId);if(selected){if(!state.selected||state.selected.status!==selected.status||active(selected)||!imageFiles(state.selected).length)await loadJob(selected.promptId);else state.selected={...state.selected,...selected,graph:state.selected.graph,prompt:state.selected.prompt};}if(!current())return;paintResults();persist();return !errors.length&&!state.selected?.connectionError;}
    catch(error){if(current()&&error.name!=='AbortError'){state.historyError=tr('historyError')+' '+error.message;paintResults();}}
    finally{if(own===epoch){polling=false;workSession.paint();}}
  }
  async function generateOnePicture(grant,settings,environment,previous){
    const work=readWorkContext(),own=epoch,signal=controller.signal;
    const draft=JSON.stringify(restoreImageDraft(settings));
    const here=()=>own===epoch && host && !unmounting && !signal.aborted && sameWorkContext(work);
    const ready=()=>here() && work.id && work.id!==previous.id && work.revision===previous.revision+1 &&
      grant.current() && !host.ownerDocument.hidden && !editing() && !editorVisible && !executionBusy() &&
      !state.selectedId && !workJobIds?.length && !imageMaterials.length && state.random &&
      environment.environmentId===state.environmentId &&
      JSON.stringify(environment.executionBinding)===JSON.stringify(state.executionBinding) &&
      JSON.stringify(state.draft)===draft;
    const ticket={grant,environmentId:environment.environmentId,ready,dispatched:false};
    onePicture=ticket;
    try {
      paintExecution();
      // Installing a separate work starts a catalog refresh. Do not race it
      // or dispatch while the previous work is still being saved.
      while(ready() && (checking||polling||state.loading))await new Promise(resolve=>setTimeout(resolve,60));
      if(ready() && await workSession.flush() && ready())await submit(ticket);
    } catch (issue) {
      if(ticket.dispatched)throw issue;
      // A failed recheck leaves the saved draft unsubmitted.
    } finally {
      if(onePicture===ticket)onePicture=null;
      if(here()){
        paintExecution();
        if(!ticket.dispatched)toast(getLocale()==='ko'?'생성 조건을 다시 확인할 수 없어 초안만 열었어요.':'Could not verify the approved settings. Only the draft was opened.');
      }
    }
  }
  async function submit(ticket){
    if(onePicture && onePicture!==ticket)return;
    if(remix.busy()||!workSession.hasCurrent()||state.loading||checking||state.submitting||state.uncertain||!recipe()?.available||modelSetupMissing()||state.draft.includeUpscale&&upscaleAvailability()?.available===false)return;
    const form=host?.querySelector('form');if(!form?.reportValidity())return;
    // Fetch the selected target and its current catalog at admission, then let
    // the backend guard that exact binding through preparation and dispatch.
    const admissionEpoch=epoch;state.loading=true;state.error='';paintConnection();await refresh({silent:true});
    if(admissionEpoch!==epoch||!host||!workSession.hasCurrent()||!recipe()?.available||modelSetupMissing()||state.error||state.draft.includeUpscale&&upscaleAvailability()?.available===false)return;
    if(!host.querySelector('form')?.reportValidity())return;
    materialsUi.close();await materialsUi.resolve();if(admissionEpoch!==epoch||!host||!workSession.hasCurrent())return;
    if(ticket){
      // Verify the original ranking, exact files, required LoRAs and target
      // after refresh. A failed check never falls back to another pairing.
      if(ticket!==onePicture||ticket.dispatched||!ticket.ready()||
          !await ticket.grant.recheck(fetcher,controller.signal,storage)||!ticket.ready()||ticket!==onePicture)return;
      ticket.dispatched=true;
    }
    const own=epoch,settings=clone(state.draft),sent={prompt:state.draft.prompt,materials:clone(imageMaterials)};settings.prompt=composeImagePrompt(settings.prompt,imageMaterials);if(recipe().supportsNegativePrompt===false)settings.negativePrompt='';
    if(state.random){const buffer=new Uint32Array(1);globalThis.crypto.getRandomValues(buffer);settings.generation.seed=buffer[0];}
    state.submitting=true;state.error='';persist();paintForm();paintConnection();
    try{const proof=remix.getGenerationProof(),data=await api(path('/image/generate'),{settings,...(proof?{remix:proof}:{})});const job=data.job;state.selectedId=job?.promptId||data.prompt_id;
      if(ticket)rememberPictureReview(storage,ticket.environmentId,state.selectedId,ticket.grant.reviewTicket);
      rememberComposerJobEnvironment(state,state.selectedId);if(workJobIds!==null&&!workJobIds.includes(state.selectedId))workJobIds.push(state.selectedId);if(sent.materials.length)materialRuns[state.selectedId]=sent;state.file=0;state.selected={...job,promptId:state.selectedId,settings:data.settings||job?.settings||settings,graph:data.graph||job?.graph};state.jobs=[state.selected,...state.jobs.filter(item=>item.promptId!==state.selectedId)];paintResults();await poll();}
    catch(error){if(error.name!=='AbortError'){state.error=error.message;if(!error.statusCode||error.statusCode>=500){state.uncertain=true;state.error=tr('networkHelp');}paintResults();}}
    finally{if(own===epoch){state.submitting=false;persist();paintForm();paintConnection();}}
  }
  function setField(field){
    if(!workSession.hasCurrent())return;
    const key=field.dataset.ciField;if(!key)return;
    const value=field.type==='checkbox'?field.checked:field.type==='number'?field.valueAsNumber:field.value;
    const loraField=/^loras\.(\d+)\.(weight|strengthModel|strengthClip)$/.exec(key);
    if(loraField){
      const row=state.draft.loras[Number(loraField[1])];if(!row||!Number.isFinite(value))return;
      if(loraField[2]==='weight'){
        row.strengthModel=value;row.strengthClip=value;
        field.title=tr('loraLinkedHelp');field.removeAttribute('aria-describedby');field.closest('.ci-lora')?.querySelector('.ci-lora-mixed')?.remove();
      }else row[loraField[2]]=value;
    }else if(key==='random')state.random=value;
    else{const bits=key.split('.');let target=state.draft;while(bits.length>1){target=target[bits.shift()];if(!target)return;}target[bits[0]]=value;}
    persist();
    if(key==='upscale.tileSize'){
      if(manualTileSize(value))upscaleManualTileSize=value;
      const overlap=host?.querySelector('[data-ci-field="upscale.tileOverlap"]');if(overlap)overlap.max=String(Math.min(1024,value-8));
      persist();
    }
    if(modelKeys.includes(key)){field.title=String(value);const recipeField=host?.querySelector('[data-ci-field=recipeId]');if(recipeField)recipeField.title=[recipe()?.name,...modelFileNames()].filter(Boolean).join('\n');const status=host?.querySelector('.ci-model-status');if(status){status.textContent=modelSetupMissing()?tr('manualModelNeeded'):'Ready';status.dataset.ready=String(!modelSetupMissing());status.dataset.studioState=modelSetupMissing()?'setup':'ready';}paintExecution();}
    if(key==='width'||key==='height')paintShape();
    if(key==='prompt'||key==='negativePrompt'){cleanupUndo=null;updatePromptFields();remix.sync();}
    if(key==='upscale.target'){const summary=host?.querySelector('[data-ci-upscale-target]');if(summary)summary.textContent=String(value).toUpperCase();}
    if(key==='output.subfolder'){
      const output=host?.querySelector('.ci-output-folder'),template=document.createElement('div');template.innerHTML=outputFolderView();
      if(output){const path=output.querySelector('[data-ci-output-path]'),text=template.querySelector('[data-ci-output-path]').textContent;path.textContent=text;path.title=text;output.querySelector('[data-ci-action="reset-output"]').disabled=!state.draft.output.subfolder;}
    }
  }
  async function action(name,value){
    const own=epoch;
    if(name==='start-create'||name==='start-edit')return startWork(name==='start-edit');
    if(!workSession.hasCurrent()&&!['launcher','hub','nodes','gallery'].includes(name))return;
    if(name==='character-edit-back'){navigate('composer','character-studio');return;}
    if(name==='character-edit-cancel'&&characterEdit&&!characterEditBusy){characterEdit={...characterEdit,canceled:true};characterEditError='';persist();paintCharacterEdit();return;}
    if(name==='character-edit-save'||name==='character-edit-apply'){
      if(!characterEdit||characterEdit.canceled||characterEdit.appliedAssetId||characterEditBusy||!editorSession().canChangeSource)return;
      const work=readWorkContext(),token=characterEdit.context.token;characterEditBusy=true;characterEditError='';paintCharacterEdit();
      try{
        if(name==='character-edit-save'){if(!await editor.saveEditedAsset())throw new Error(t('characterEdit.saveFailed'));}
        else{
          await workSession.flush();
          const next=await applyCharacterEditSaved(characterEdit,{receiveEditedAsset:receiveCharacterEdit,isCurrent:expected=>sameWorkContext(work)&&characterEdit?.context.token===expected});
          if(!sameWorkContext(work)||characterEdit?.context.token!==token)return;
          characterEdit=next;persist();if(host&&own===epoch)navigate('composer','character-studio');
        }
      }catch(error){if(sameWorkContext(work)&&characterEdit?.context.token===token){characterEditError=error.code==='CHARACTER_EDIT_TARGET_CHANGED'?t('characterEdit.targetChanged'):error.code==='CHARACTER_EDIT_INVALID'?t('characterEdit.error'):error.message||t('characterEdit.error');toast(characterEditError,{kind:'error'});}}
      finally{if(sameWorkContext(work)){characterEditBusy=false;paintEditorMode();}}
      return;
    }
    if(name==='model-settings'){setModelSettingsOpen(true);return;}
    if(name==='close-model-settings'){setModelSettingsOpen(false);return;}
    if(name==='photo-start'){const input=host.querySelector('[data-ci-photo]');if(input){input.value='';input.click();}return;}
    if(name==='remix-open'){const job=state.selected,files=imageFiles(job),file=files[state.file]||files[0];if(job&&file)void remixStage.open(job,file);return;}
    if(name==='toggle-column'){toggleColumn(value);return;}
    if(name==='resume-edit'){choosingSource=false;setEditorMode(true);return;}
    if(name==='change-image'){if(!sourceOpening&&editorSession().canChangeSource){choosingSource=true;paintEditorMode();persist();}return;}
    if(name==='cancel-source'||name==='confirm-source'){finishSourceConfirmation(name==='confirm-source');return;}
    if(name==='create-video'){
      const target=JSON.parse(value);
      if(typeof target?.environmentId==='string'&&typeof target?.promptId==='string'&&Number.isInteger(target.fileIndex)&&target.fileIndex>=0)openVideo?.(target);
      return;
    }
    if(name==='edit-image'){
      // Keep the visible output's identity even if a background history request
      // is replacing state.selected while this button is being clicked.
      const target=JSON.parse(value);
      if(typeof target?.environmentId!=='string'||typeof target?.promptId!=='string'||!Number.isInteger(target.fileIndex)||target.fileIndex<0)return;
      if(!editing()){persist();pendingEntry={kind:'image',value:target};navigate('edit','image');queueMicrotask(loadPendingEntry);return;}
      beginImageEdit(target);paintConnection();return;
    }
    if(name==='cleanup'){
      const before={prompt:state.draft.prompt,negativePrompt:state.draft.negativePrompt},after={prompt:cleanupPrompt(before.prompt,{newlineMode:cleanupNewlines}),negativePrompt:recipe()?.supportsNegativePrompt===false?before.negativePrompt:cleanupPrompt(before.negativePrompt,{newlineMode:cleanupNewlines})};
      if(before.prompt===after.prompt&&before.negativePrompt===after.negativePrompt){toast(tr('alreadyClean'));return;}
      cleanupUndo=before;Object.assign(state.draft,after);persist();updatePromptFields();toast(tr('cleaned'));return;
    }
    if(name==='undo-cleanup'){if(cleanupUndo){Object.assign(state.draft,cleanupUndo);cleanupUndo=null;persist();updatePromptFields();}return;}
    if(name==='trigger'||name==='triggers'){
      const [index,wordIndex]=String(value).split(':').map(Number),row=state.draft.loras[index],words=loraPresentations.get(loraKey(row?.name))?.triggerWords||[],chosen=name==='trigger'?[words[wordIndex]]:words;
      const next=insertPromptTriggers(state.draft.prompt,chosen);if(next.length>262144)throw new Error(tr('promptTooLong'));
      cleanupUndo=null;state.draft.prompt=next;persist();updatePromptFields();return;
    }
    if(name==='browse-output'){
      const output=options().output;if(!output?.root||!output.browseable)return;
      const workId=workSession.getActiveId(),environmentId=state.environmentId;
      const selected=await picker.choose({initialPath:output.root,title:composerOutputText('chooseFolder'),signal:controller.signal});if(own!==epoch||!selected||workId!==workSession.getActiveId()||environmentId!==state.environmentId||output.root!==options().output?.root)return;
      const relative=relativeOutputFolder(output.root,selected);if(relative===null)throw new Error(tr('outsideOutput'));
      state.error='';state.draft.output.subfolder=relative;persist();workSession.capture({userEdit:true});paintForm();return;
    }
    if(name==='reset-output'){state.error='';state.draft.output.subfolder='';persist();workSession.capture({userEdit:true});paintForm();return;}
    if(name==='lora-advanced'){const index=Number(value),row=state.draft.loras[index];if(!row)return;loraAdvancedByName[loraKey(row.name)]=!isLoraAdvanced(row);persist();paintLoras();host?.querySelector(`[data-ci-action="lora-advanced"][data-value="${index}"]`)?.focus();return;}
    if(name==='add-lora'){return loraPicker.open({host:host.querySelector('[data-ci-dialogs]'),environmentId:state.environmentId,files:options().loras||[],model:{label:modelLabel(),files:modelFields().filter(field=>field.key==='modelName').map(field=>selectedModelFile(field)).filter(Boolean)},focusReturn:()=>host?.querySelector('[data-ci-action="add-lora"]')?.focus()});}
    if(name==='enlarge'){
      const files=imageFiles(state.selected),file=files[state.file]||files[0],dialog=host.querySelector('.ci-image-dialog');
      if(file&&dialog){dialog.querySelector('img').src=file.url;dialog.showModal();}return;
    }
    if(name==='close-preview'){host.querySelector('.ci-image-dialog')?.close();return;}
    if(name==='poll')return poll();
    if(name==='recover'){await refresh();if(state.catalog&&(await poll())===true){state.uncertain=false;persist();paintForm();paintResults();}return;}
    if(name==='launcher')return navigate('comfy','launcher?'+new URLSearchParams({returnTo:workspaceRoute()}));
    if(name==='hub')return navigate('comfy',modelHubTarget({environmentId:state.environmentId,bundleId:state.draft.recipeId,returnTo:workspaceRoute()}));
    if(name==='nodes')return navigate('comfy','workspace?'+new URLSearchParams({setup:'nodes',environmentId:state.environmentId,returnTo:workspaceRoute()}));
    if(name==='gallery')return navigate('assets','images');
    if(name==='size'){const base=recipe()?.defaults?.width||1024;const long=base===512?768:1536;[state.draft.width,state.draft.height]=value==='portrait'?[base,long]:value==='landscape'?[long,base]:[base,base];persist();paintForm();return;}
    if(name==='remove-lora'){const focused=host.querySelector('[data-ci-loras]').contains(document.activeElement);state.draft.loras.splice(Number(value),1);persist();paintLoras();if(focused){const next=Math.min(Number(value),state.draft.loras.length-1);host.querySelector(state.draft.loras.length?`[data-ci-action="remove-lora"][data-value="${next}"]`:'[data-ci-action="add-lora"]')?.focus();}return;}
    if(name==='select-job'){state.peek=null;state.selectedId=value;state.selected=null;state.file=0;await loadJob(value);persist();return;}
    if(name==='open-recent')return openRecent(value);
    if(name==='rail-more'){state.railAll=!state.railAll;paintResults();return;}
    if(name==='peek-close'){state.peek=null;paintResults();return;}
    if(name==='peek-take'){const job=state.peek;state.peek=null;if(job?.settings){cleanupUndo=null;state.draft=restoreImageDraft(job.settings);takeRunMaterials(job.promptId);remix.setGenerationProof(job.settings.remix);state.random=false;persist();paintForm();hydrateLoras();toast(st('tookSettings'));}paintResults();return;}
    if(name==='starter'){const idea=starterIdeas[Number(value)];if(!idea||String(state.draft.prompt||'').trim())return;const sheet=host.querySelector('[data-ci-sheet]');if(sheet){sheet.classList.remove('is-developing');void sheet.offsetWidth;sheet.classList.add('is-developing');}state.draft.prompt=idea[1];persist();paintForm();host.querySelector('[data-sf-composer] textarea')?.focus();return;}
    if(name==='file'){state.file=Number(value);paintResults();persist();return;}
    if(name==='reuse'&&state.selected?.settings&&!state.selected.purpose){cleanupUndo=null;state.draft=restoreImageDraft(state.selected.settings);takeRunMaterials(state.selected.promptId);remix.setGenerationProof(state.selected.settings.remix);if(manualTileSize(state.draft.upscale.tileSize))upscaleManualTileSize=state.draft.upscale.tileSize;state.random=false;persist();paintForm();hydrateLoras();return;}
    if(name==='workflow'&&state.selected){const job=state.selected;return openWorkflow({name:job.name||'Image',environmentId:composerJobEnvironment(state,job.promptId),workflow:job.graph||job.prompt,format:job.graph?'comfy-ui':'comfy-api'});}
    if(name==='stop'){state.canceling=true;paintResults();try{await api(path('/cancel',composerJobEnvironment(state,value)),{promptId:value});toast(tr('cancelRequested'));await poll();}finally{if(own===epoch){state.canceling=false;paintResults();}}}
  }
  function unmount(){
    if(host && pendingEntry?.value?.approval)pendingEntry=null;
    onePicture=null;promptPair=null;aiSetup.close({notify:false,restoreFocus:false});if(host&&workSession.hasCurrent())lastWorkspaceWork.set(workspace,workSession.getActiveId());unmounting=true;recentController?.abort();clearTimeout(recentRetry);if(host&&!applyingWork)persist();workSession.unmount();finishSourceConfirmation(false);sourceRevision++;if(editorMounted||editorPreparing)suspendEditor();if(sourceOpening)characterEdit=sourceOpeningCharacter;sourceOpening=false;sourceOpeningCharacter=null;sourcePicker.unmount();sourcePickerMounted=false;createDomReady=false;editDomReady=false;remix.unmount();remixHost=null;picker.cancel();loraPicker.unmount();const modelPanel=host?.querySelector('[data-ci-model-settings]');if(modelPanel?.open)modelPanel.close();host?.querySelector('.ci-image-dialog[open]')?.close();if(state.submitting)state.uncertain=true;epoch++;controller?.abort();layoutObserver?.disconnect();layoutObserver=null;stageFrame.unmount();imageDeck?.unmount();imageDeck=null;splitters?.dispose();splitters=null;clearInterval(timer);host=null;polling=false;checking=false;liveChecking=false;environmentStamp='';loraHydrating=false;loraAttempted.clear();loraPresentations.clear();state.submitting=false;state.canceling=false;resultHtml='';unmounting=false;}
  function mount(element,options={}){const previousWorkspace=workspace;unmount();workspace=options.workspace==='edit'?'edit':'create';editorVisible=editing();const explicitEntry=composerWorkEntry(element.ownerDocument?.defaultView?.location.hash,'image');if(previousWorkspace!==workspace||explicitEntry||!options.restoreCurrent||!workSession.hasCurrent())workSession.showHome();mountingWork=true;state.loading=true;settled=false;host=element;controller=new AbortController();host.innerHTML=render();const signal=controller.signal;
    paintEditorMode();
    // Reflow all columns before splitter bounds inspect peer widths from the previous viewport.
    window.addEventListener('resize',paintLayout,{signal});
    host.querySelector('[data-ci-source-confirm]').addEventListener('cancel',event=>{event.preventDefault();finishSourceConfirmation(false);},{signal});
    host.querySelector('[data-ci-source-confirm]').addEventListener('close',()=>{if(resolveSourceConfirmation)finishSourceConfirmation(false);},{signal});
    host.addEventListener('error',event=>{if(event.target.matches?.('.ci-lora-thumb > img'))event.target.remove();else if(event.target.matches?.('.ci-live-preview > img'))event.target.hidden=true;},{signal,capture:true});
    host.addEventListener('load',event=>{const image=event.target;if(image.matches?.('.ci-stage img')&&image.naturalWidth>0&&image.naturalHeight>0){image.closest('.ci-stage').style.setProperty('--ci-media-ratio',String(image.naturalWidth/image.naturalHeight));paintLayout();}},{signal,capture:true});
    host.addEventListener('focusin',event=>rememberColumnFocus(event.target),{signal});
    host.addEventListener('close',event=>{if(event.target.matches('[data-ci-model-settings]'))host?.querySelector('[data-ci-action="model-settings"]')?.setAttribute('aria-expanded','false');},{signal,capture:true});
    host.addEventListener('invalid',event=>{for(let parent=event.target.parentElement;parent&&parent!==host;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;if(event.target.closest('[data-ci-model-settings]'))setModelSettingsOpen(true);const column=event.target.closest('[data-ci-column]');if(column&&collapsedColumns[column.dataset.ciColumn]){collapsedColumns[column.dataset.ciColumn]=false;paintLayout();persist();}},{signal,capture:true});
    host.addEventListener('change',event=>{if(event.target.matches('[data-ci-photo]'))startFromPhoto(event.target.files?.[0]);},{signal});
    const carriesFile=event=>[...(event.dataTransfer?.types||[])].includes('Files'),dropRoot=()=>host?.querySelector('.ci-workspace');let dropDepth=0;
    host.addEventListener('dragenter',event=>{if(!carriesFile(event)||!photoAllowed())return;event.preventDefault();dropDepth+=1;dropRoot()?.setAttribute('data-ci-photo-drop','');},{signal});
    host.addEventListener('dragover',event=>{if(!carriesFile(event)||!photoAllowed())return;event.preventDefault();event.dataTransfer.dropEffect='copy';},{signal});
    host.addEventListener('dragleave',event=>{if(!carriesFile(event))return;dropDepth=Math.max(0,dropDepth-1);if(!dropDepth)dropRoot()?.removeAttribute('data-ci-photo-drop');},{signal});
    host.addEventListener('drop',event=>{if(!carriesFile(event))return;event.preventDefault();dropDepth=0;dropRoot()?.removeAttribute('data-ci-photo-drop');startFromPhoto([...event.dataTransfer.files].find(file=>file.type.startsWith('image/')));},{signal});
    host.addEventListener('submit',event=>{if(!event.target.matches('.ci-form'))return;event.preventDefault();void submit();},{signal});
    host.addEventListener('input',event=>{if(event.target.matches('[data-ci-field]')&&event.target.tagName!=='SELECT')setField(event.target);},{signal});
    host.addEventListener('change',event=>{if(!workSession.hasCurrent())return;const field=event.target;
      if(field.matches('[data-ci-upscale-mode]')){if(field.value==='auto'||field.value==='manual'){state.draft.upscale.tileSize=field.value==='auto'?0:upscaleManualTileSize;persist();paintForm();}return;}
      if(field.matches('[data-ci-cleanup-newlines]')){cleanupNewlines=field.value;persist();return;}
      if(field.dataset.ciField==='recipeId'){applyRecipe(field.value);return;}
      setField(field);if(['output.format','includeRefiner','includeUpscale'].includes(field.dataset.ciField))paintForm();
    },{signal});
    bindStageTilt(host,{area:'[data-ci-sheet-start]',target:'[data-ci-sheet]',prefix:'--ci',signal});
    const sheetMood=event=>{const sheet=event.target.closest?.('[data-ci-sheet-start]')?.querySelector('[data-ci-sheet]');if(sheet)sheet.dataset.mood=event.target.closest('[data-ci-mood]')?.dataset.ciMood||'';};
    host.addEventListener('pointerover',sheetMood,{signal});host.addEventListener('focusin',sheetMood,{signal});
    host.addEventListener('pointerout',event=>{const start=event.target.closest?.('[data-ci-sheet-start]');if(!start||start.contains(event.relatedTarget))return;const sheet=start.querySelector('[data-ci-sheet]');if(sheet)sheet.dataset.mood='';},{signal});
    host.addEventListener('click',event=>{const tab=event.target.closest('[data-ci-mode]');if(tab){setEditorMode(tab.dataset.ciMode==='edit');return;}const control=event.target.closest('[data-ci-action]');if(!control||control.disabled)return;void action(control.dataset.ciAction,control.dataset.value).catch(error=>{if(error.name!=='AbortError'){state.error=error.message;paintConnection();paintForm();toast(error.message);}});},{signal});
    const own=epoch;mountingWork=true;
    void workSession.mount(host,options).then(async()=>{if(own!==epoch)return;mountingWork=false;state.loading=false;const resumeId=options.restoreCurrent&&!explicitEntry?lastWorkspaceWork.get(workspace):'';if(resumeId&&!pendingEntry&&workSession.getActiveId()!==resumeId)await workSession.openWork(resumeId);if(own!==epoch)return;if(!pendingEntry&&!workSession.hasCurrent())await startWork(editing());if(own!==epoch)return;paintEditorMode();
      // The initial refresh marks an existing work busy. Finish checking the
      // incoming pair first so returning to Composer can create a separate work.
      const incomingPair=pendingEntry?.kind==='pair';
      loadPendingEntry();
      if(incomingPair){await entryPromise;if(own!==epoch)return;}
      if(pendingImage)void loadPendingImage();if(!checking)void refresh();}).catch(issue=>{if(own!==epoch||issue.name==='AbortError')return;mountingWork=false;state.loading=false;settled=true;state.error=issue.message;paintConnection();toast(issue.message);});
    nextPollAt=Date.now()+pollMs;
    timer=setInterval(async()=>{if(document.hidden||mountingWork)return;if(!workSession.hasCurrent())return;const live=state.jobs.some(active)||imageJobBasePreview(state.selected,composerJobEnvironment(state,state.selectedId));const inspect=Date.now()>=nextPollAt;if(!live&&!inspect)return;if(inspect)nextPollAt=Date.now()+pollMs;if(workSession.hasCurrent())void poll();},Math.min(pollMs,livePollMs));timer.unref?.();
  }
  function busyForSettings(){
    return pendingEntry||entryPromise||state.submitting||state.uncertain||state.canceling||remix.busy()||sourceOpening||resolveSourceConfirmation||!editorSession().canChangeSource||workSession.hasCurrent()&&executionJob();
  }
  return {render,mount,unmount,openRecommendedPair(value){
    if(value?.signal?.aborted||!value?.settings?.modelName||!value.settings.loras?.length||!value.environment?.environmentId||busyForSettings())return false;
    const {settings,environment,title,changedMessage,approval}=value;
    persist();pendingEntry={kind:'pair',value:{settings,environment,title,changedMessage,approval}};
    navigate('composer','image');queueMicrotask(loadPendingEntry);return true;
  },openSettings(value){
    const settings=imageGenerationSettings(value?.generation);if(!settings)return false;
    if(busyForSettings()){toast(tr('reuseBusy'));return false;}
    persist();pendingEntry={kind:'settings',value:{settings,name:typeof value.name==='string'?value.name:''}};navigate('composer','image');queueMicrotask(loadPendingEntry);return true;
  },openImage(value){
    if(!value||!(typeof value.assetId==='string'||typeof value.sourceId==='string'||typeof value.promptId==='string'&&Number.isInteger(value.fileIndex)&&value.fileIndex>=0))return false;
    if(value.characterEdit){
      const incoming=restoreCharacterEditSession(value.characterEdit);
      if(!incoming||incoming.canceled||incoming.appliedAssetId||value.assetId!==incoming.context.sourceAssetId)return false;
      if(pendingEntry||entryPromise||state.submitting||state.uncertain||state.canceling||remix.busy()||characterEditBusy||sourceOpening||resolveSourceConfirmation||!editorSession().canChangeSource||workSession.hasCurrent()&&executionJob()){toast(tr('editSourceBusy'));return false;}
      persist();pendingEntry={kind:'image',value:{...value,characterEdit:incoming}};navigate('edit','image');queueMicrotask(loadPendingEntry);return true;
    }
    // Route mounting restores the selected work snapshot. Keep an incoming
    // Assets source outside that snapshot until restoration has completed.
    if(!host||mountingWork||!editing()||!workSession.hasCurrent()){pendingEntry={kind:'image',value:{...value}};navigate('edit','image');queueMicrotask(loadPendingEntry);return true;}
    const session=editorSession();
    if(resolveSourceConfirmation||sourceOpening||!session.canChangeSource){toast(tr('editSourceBusy'));return false;}
    sourcePicker.cancelPendingRead();persist();pendingEntry={kind:'image',value:{...value},workId:workSession.getActiveId()};
    navigate('edit','image');queueMicrotask(loadPendingEntry);return true;
  },
  // A saved picture (from the Library) starts a remix here, the same way as a photo the person drops in.
  async openPhoto(value){
    if(!value?.assetId||!/^[A-Za-z0-9_-]{1,200}$/.test(String(value.assetId)))return false;
    try{const response=await fetcher('/api/gallery/images/'+encodeURIComponent(value.assetId)+'/file');if(!response.ok)throw new Error(st('photoGone'));const blob=await response.blob();
      const file=new File([blob],String(value.name||'picture.png').slice(0,120),{type:blob.type||'image/png'});
      persist();pendingEntry={kind:'photo',value:{file},...(!editing()&&workSession.hasCurrent()?{workId:workSession.getActiveId()}:{})};navigate('composer','image');queueMicrotask(loadPendingEntry);return true;
    }catch(error){toast(error.message||st('photoGone'),{kind:'error'});return false;}
  },openPrompt(value){if(typeof value?.text!=='string'||!value.text.trim())return false;persist();pendingEntry={kind:'prompt',value:{...value},...(!editing()&&workSession.hasCurrent()?{workId:workSession.getActiveId()}:{})};navigate('composer','image');queueMicrotask(loadPendingEntry);return true;}};
}
