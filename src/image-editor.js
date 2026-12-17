import { composerExecutionBinding, composerExecutionRequest } from './composer-execution-environment.js';
import { t } from './i18n.js';
import './locales/image-editor.js';
import './locales/image-editor-guided.js';
import './locales/image-editor-flux3.js';
import './locales/image-editor-moss.js';
import './locales/image-editor-preparation.js';
import { renderComposerExecution, paintComposerExecution } from './composer-execution.js';
import { renderComposerIconButton, renderComposerIconLink } from './composer-controls.js';
import { bindComposerSplitters } from './composer-regions.js';
import { imageEditNeedsPreparation, imageEditPromptAssistance, imageEditMemoryGuide, imageEditErrorMessage } from './image-edit-assistance.js';
import { createImageEditGuidance } from './image-edit-guidance.js';
import { createImageEditReferencePicker } from './image-edit-reference-picker.js';
import { renderIcon } from './icons.js';
import { modelHubTarget } from './composer-hints.js';
import { bindEditAiTouch } from './edit-ai-touch.js';
import { escapeHtml } from './html-escape.js';
import { appRequest } from './app-request.js';
import { onEngineReady, reportEngineError, useEngine } from './comfy-engine.js';

const tr = (key, values) => t('imageEditor.' + key, values);
const running = job => ['queued', 'running'].includes(job?.status);
const escape = escapeHtml;
const safeUrl = value => typeof value === 'string' && value.startsWith('/api/comfy/') && !/[\x00-\x20\\]/.test(value) ? value : '';
const copy = value => JSON.parse(JSON.stringify(value));
const text = (value, max = 4000) => typeof value === 'string' ? value.slice(0, max) : '';
const editNumber = (value, fallback, min, max, integer = false) => Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value)) ? value : fallback;
const editEngines = ['reference-edit', 'native-inpaint', 'flux3-reference-edit', 'moss-reference-edit'];
const defaultSteps = (engine, operation, capability) => engine === 'moss-reference-edit'
  ? editNumber(capability?.defaultSteps, 30, 1, 100, true) : engine === 'flux3-reference-edit'
  ? editNumber(capability?.defaultSteps, 16, 1, 100, true) : engine === 'native-inpaint' || operation === 'remove' ? 40 : 20;
const guideModes = ['canny','pose','depth','grayscale','hed','lineart','mlsd','scribble'];

// Work records contain pointers to the existing image files, never copies of
// source or result bytes. The painted selection is the only embedded bitmap.
export function restoreImageEditorDraft(value) {
  value = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const environmentId = text(value.environmentId, 1024);
  const image = row => {
    if (!row || typeof row.id !== 'string' || !row.id || row.id.length > 1024 || !Number.isInteger(row.width) || !Number.isInteger(row.height) || row.width <= 0 || row.height <= 0 || row.width * row.height > 40000000) return null;
    const owner=text(row.environmentId,1024)||environmentId,downloadUrl=safeUrl(row.downloadUrl),prefix=`/api/comfy/environments/${encodeURIComponent(owner)}/`;
    return {id:row.id,environmentId:owner,width:row.width,height:row.height,name:text(row.name,1024),url:`${prefix}image/edit/sources/${encodeURIComponent(row.id)}/file`,...(downloadUrl.startsWith(prefix)?{downloadUrl}:{}),...(row.characterOutputAvailable===true?{characterOutputAvailable:true}:{})};
  };
  const source = image(value.source);
  const lowThreshold = editNumber(value.lowThreshold, .1, 0, 1), highThreshold = editNumber(value.highThreshold, .2, 0, 1);
  const thresholds = lowThreshold < highThreshold ? {lowThreshold,highThreshold} : {lowThreshold:.1,highThreshold:.2};
  const guideRow = value.guide, guidePrefix = `/api/comfy/environments/${encodeURIComponent(environmentId)}/image/edit/guides/`;
  const guideMode=guideModes.includes(value.guideMode)?value.guideMode:'canny';
  const guide = source && guideRow?.sourceId === source.id && guideRow.mode===guideMode && typeof guideRow.id === 'string' && guideRow.id && guideRow.id.length <= 1024 && guideRow.width === source.width && guideRow.height === source.height && (guideMode!=='canny'||guideRow.lowThreshold === thresholds.lowThreshold && guideRow.highThreshold === thresholds.highThreshold) && safeUrl(guideRow.url) === `${guidePrefix}${encodeURIComponent(guideRow.id)}/file`
    ? {id:guideRow.id,url:guideRow.url,mode:guideMode,width:guideRow.width,height:guideRow.height,sourceId:source.id,...(guideMode==='canny'?thresholds:{})} : null;
  const guideJob=source&&typeof value.guideJob?.promptId==='string'&&value.guideJob.promptId&&value.guideJob.sourceId===source.id?{promptId:text(value.guideJob.promptId,1024),status:text(value.guideJob.status,64),sourceId:source.id,mode:guideModes.includes(value.guideJob.mode)?value.guideJob.mode:'canny',...(value.guideJob.mode&&value.guideJob.mode!=='canny'?{}:{lowThreshold:editNumber(value.guideJob.lowThreshold,.1,0,1),highThreshold:editNumber(value.guideJob.highThreshold,.2,0,1)})}:null;
  const points = source && Array.isArray(value.points) ? value.points.filter(point => Number.isInteger(point?.x) && Number.isInteger(point?.y) && point.x >= 0 && point.x < source.width && point.y >= 0 && point.y < source.height && [0,1].includes(point.label)).slice(0,64).map(point => ({x:point.x,y:point.y,label:point.label})) : [];
  const maskDataUrl = typeof value.maskDataUrl === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(value.maskDataUrl) ? value.maskDataUrl : '';
  const prepared = value.prepared && typeof value.prepared.preparedId === 'string' && typeof value.prepared.prepared?.replacementPrompt === 'string' && typeof value.prepared.prepared?.scenePrompt === 'string' ? {
    preparedId:text(value.prepared.preparedId,1024),preparedAt:text(value.prepared.preparedAt,128),method:text(value.prepared.method,128),
    engine:text(value.prepared.engine,128),operation:text(value.prepared.operation,128),
    ...(value.prepared.generationMode==='guided'?{generationMode:'guided'}:{}),
    ...(value.prepared.context && typeof value.prepared.context === 'object' && !Array.isArray(value.prepared.context) ? {context:copy(value.prepared.context)} : {}),
    original:{replacementPrompt:text(value.prepared.original?.replacementPrompt,8000),scenePrompt:text(value.prepared.original?.scenePrompt)},
    prepared:{replacementPrompt:text(value.prepared.prepared.replacementPrompt,8000),scenePrompt:text(value.prepared.prepared.scenePrompt)}
  } : null;
  return {environmentId,executionBinding:composerExecutionBinding(value.executionBinding),source,reference:image(value.reference),candidate:image(value.candidate),accepted:Array.isArray(value.accepted)?value.accepted.map(image).filter(Boolean).slice(-20):[],
    generationMode:value.engine==='moss-reference-edit'?'whole-image':value.generationMode==='guided'?'guided':'masked',generationPrompt:text(value.generationPrompt),guideMode,maskedEngine:editEngines.includes(value.maskedEngine)?value.maskedEngine:editEngines.includes(value.engine)?value.engine:'reference-edit',
    mossSettings:restoreMossSettings(value.mossSettings),mossSettingsInvalid:value.mossSettingsInvalid===true||Boolean(value.mossSettings&&!restoreMossSettings(value.mossSettings)),sourceDigest:/^[a-f0-9]{64}$/.test(value.sourceDigest)?value.sourceDigest:'',
    candidateDraft:value.candidateDraft&&source?restoreImageEditorDraft({...value.candidateDraft,candidateDraft:null,comparisonResults:[]}):null,
    comparisonResults:Array.isArray(value.comparisonResults)?value.comparisonResults.slice(-8).map(row=>{const result=image(row.result);return result&&row.sourceId===source?.id?{sourceId:source.id,result,engine:editEngines.includes(row.engine)?row.engine:'reference-edit',instruction:text(row.instruction,row.engine==='moss-reference-edit'?8000:4000),mossSettings:restoreMossSettings(row.mossSettings),draft:row.draft?restoreImageEditorDraft({...row.draft,candidateDraft:null,comparisonResults:[]}):null}:null;}).filter(Boolean):[],
    operation:['modify','add','remove'].includes(value.operation)?value.operation:'modify',engine:editEngines.includes(value.engine)?value.engine:'reference-edit',
    replacementPrompt:text(value.replacementPrompt,value.engine==='moss-reference-edit'?8000:4000),scenePrompt:text(value.scenePrompt),manualReplacementPrompt:text(value.manualReplacementPrompt,8000),manualScenePrompt:text(value.manualScenePrompt),prepared,preparedAccepted:Boolean(prepared&&value.preparedAccepted),preparedEdited:Boolean(prepared&&value.preparedEdited),
    tool:['include','exclude','paint','erase'].includes(value.tool)?value.tool:'include',brushSize:Number.isFinite(value.brushSize)?Math.min(240,Math.max(4,value.brushSize)):32,
    maskDataUrl:source?maskDataUrl:'',maskId:source?text(value.maskId,1024):'',hasMask:Boolean(source&&value.hasMask),points,compare:value.compare===true,
    job:source&&typeof value.job?.promptId==='string'&&value.job.promptId?{promptId:text(value.job.promptId,1024),status:text(value.job.status,64),createdAt:text(value.job.createdAt,128),startedAt:text(value.job.startedAt,128)}:null,
    jobKind:['segment','edit'].includes(value.jobKind)?value.jobKind:'edit',jobPoints:Array.isArray(value.jobPoints)?value.jobPoints.filter(point=>Number.isInteger(point?.x)&&Number.isInteger(point?.y)&&[0,1].includes(point.label)).slice(0,64).map(point=>({x:point.x,y:point.y,label:point.label})):[],uncertain:value.uncertain===true,
    guideEnabled:value.guideEnabled===true,guide,guideJob,...thresholds,controlStrength:editNumber(value.controlStrength,1,0,1),
    maskExpansion:editNumber(value.maskExpansion,3,0,32,true),feather:editNumber(value.feather,1,0,16,true),contextPadding:value.contextPadding===null||value.contextPadding===undefined?null:editNumber(value.contextPadding,null,32,512,true),
    steps:value.steps===null||value.steps===undefined?null:editNumber(value.steps,null,1,100,true),seed:value.seed===null||value.seed===undefined?null:editNumber(value.seed,null,0,Number.MAX_SAFE_INTEGER,true),
    collapsedRegions:{canvas:value.collapsedRegions?.canvas===true,settings:value.collapsedRegions?.settings===true}};
}

function restoreMossSettings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const names=['modelName','clipName','vaeName','editLora'];
  if (!names.every(key=>typeof value[key]==='string'&&value[key]&&value[key].length<=1024&&!/[:\x00-\x1f\x7f]|^[\\/]/.test(value[key])&&!value[key].split(/[\\/]/).some(part=>['.','..'].includes(part)))
      ||value.loraStrength!==1||value.cfg!==4||value.shift!==5)return null;
  return Object.fromEntries([...names.map(key=>[key,value[key]]),['loraStrength',1],['cfg',4],['shift',5]]);
}

/** Convert coordinates on the displayed image, not on its outer letterbox. */
export function imageEditorPoint(event, rect, source) {
  if (!rect || ![event?.clientX,event?.clientY,rect.left,rect.top,rect.width,rect.height,source?.width,source?.height].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0 || source.width <= 0 || source.height <= 0) return null;
  const x = event.clientX - rect.left, y = event.clientY - rect.top;
  if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null;
  return { x: Math.min(source.width - 1, Math.floor(x * source.width / rect.width)), y: Math.min(source.height - 1, Math.floor(y * source.height / rect.height)) };
}

function bitmap(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(tr('imageError')));
    image.src = url;
  });
}

// The editor owns a stable canvas, independent of generation-result rerenders.
// All requests and decoded masks belong to one source/environment revision.
export function createImageEditor({ fetcher = (...args) => fetch(...args), escapeHtml = escape, onBack = () => {}, onAddSource = onBack, onStateChange = () => {}, navigate = () => {}, pollMs = 1200, releaseRefreshMs = 1000, loadBitmap = bitmap, renderSaveButton = () => '', renderResultSaveButton = () => '', getCharacterContext = () => null } = {}) {
  const esc = escapeHtml;
  let host, controller, epoch = 0, timer, maskRevision = 0, drawing = null, maskCanvas, splitters;
  const collapsedRegions={canvas:false,settings:false};
  let executionBinding = null;
  let environmentId = '', source = null, catalog = null, candidate = null, accepted = [], points = [], history = [], maskId = '', hasMask = false;
  let operation = 'modify', replacementPrompt = '', scenePrompt = '', reference = null, referenceRevision = 0, wholeImage = false;
  let generationMode='masked',generationPrompt='',guideMode='canny',maskedEngine='reference-edit';
  let engine = 'reference-edit', tool = 'include', brushSize = 32, compare = false, busy = '', error = '', job = null, jobKind = '', uncertain = false, checking = false;
  let mossSettings=null,mossSettingsInvalid=false,sourceDigest='',comparisonResults=[],candidateDraft=null;
  let selectionBefore = null, jobPoints = [];
  let preparationStatus = null, prepared = null, preparedAccepted = false, preparedEdited = false, restoredPreparation = false, manualReplacementPrompt = '', manualScenePrompt = '', resourceAssessment = null;
  const disclosures = new Map();
  let exportedMaskRevision = -1, exportedMask = '', pendingRestore = null;
  let guideEnabled=false,guide=null,lowThreshold=.1,highThreshold=.2,controlStrength=1,guideBusy=false,guideError='',guideRevision=0,guideTimer,guideJob=null,guideChecking=false;
  const guideAdmissions=new Set(),guideRetirements=new Map();
  let maskExpansion=3,feather=1,contextPadding=null,steps=null,seed=null,regionPreview=null,regionBusy=false,regionError='',regionRevision=0;
  const guidance = createImageEditGuidance({ fetcher, pollMs, notify:paintGuidance });
  let referencePickerMounted=false;
  const referenceAssets=createImageEditReferencePicker({fetcher,escapeHtml:esc,icon:renderIcon,dialogContainer:()=>host?.querySelector('.ie-workspace'),
    getMessage:key=>{const keys={assetsTitle:'chooseReferenceAsset',assetsDescription:'referenceAssetHelp',choose:'useReferenceAsset',choosing:'referenceAssetOpening'};return keys[key]?tr(keys[key]):undefined;},
    onChoose:(row,context)=>{if(!context.current()||source?.id!==context.sourceId||environmentId!==context.environmentId)return false;referenceRevision++;reference={...copy(row),environmentId:context.environmentId};invalidatePreparation(true);error='';paintControls();return true;},
    onError:issue=>{if(host&&issue){error=typeof issue==='string'?issue:issue.message;paintControls();}},
    onPending:pending=>{if(!referencePickerMounted||!host)return;if(pending){busy='uploading';error='';}else if(busy==='uploading')busy='';paintControls();}});
  let lastGuidanceState='idle';
  function exportState() {
    if (pendingRestore) return copy(pendingRestore);
    if (exportedMaskRevision !== maskRevision) {
      exportedMask = source && maskCanvas && hasMask ? maskCanvas.toDataURL('image/png') : '';
      exportedMaskRevision = maskRevision;
    }
    return restoreImageEditorDraft({environmentId,executionBinding,source,reference,candidate,accepted,operation,engine,generationMode,generationPrompt,guideMode,maskedEngine:guided()?maskedEngine:engine,replacementPrompt,scenePrompt,manualReplacementPrompt,manualScenePrompt,prepared,preparedAccepted,preparedEdited,tool,brushSize,maskDataUrl:exportedMask,maskId,hasMask,points,compare,job,jobKind,jobPoints,uncertain:uncertain||(['generating','segmenting'].includes(busy)&&!job),collapsedRegions,guideEnabled,guide,guideJob,lowThreshold,highThreshold,controlStrength,maskExpansion,feather,contextPadding,steps,seed,mossSettings,mossSettingsInvalid,sourceDigest,comparisonResults,candidateDraft});
  }
  function getSessionState() {
    return { hasSource: Boolean(source), sourceId: source?.id || '', environmentId,
      dirty: Boolean(generationMode==='guided'||generationPrompt.trim()||guideMode!=='canny'||hasMask || maskId || points.length || history.length || replacementPrompt.trim() || scenePrompt.trim() || reference || candidate || accepted.length || prepared || guideEnabled || guide || guideJob || lowThreshold!==.1 || highThreshold!==.2 || controlStrength!==1 || maskExpansion!==3 || feather!==1 || contextPadding!==null || steps!==null || seed!==null),
      canChangeSource: !busy && !job && !uncertain && !guideBusy && !guideJob, loading: busy === 'loading' };
  }
  const base = (id = environmentId) => `/api/comfy/environments/${encodeURIComponent(id)}`;
  const isCurrent = own => Boolean(host && own === epoch && !controller?.signal.aborted);
  async function request(suffix, body, global = false, targetEnvironmentId = environmentId) {
    if(body!==undefined&&/^\/(?:generate|segment|guide)$/.test(suffix))body=composerExecutionRequest({executionBinding},body);
    const own = epoch;
    return appRequest(base(targetEnvironmentId) + (global ? suffix : '/image/edit' + suffix), { body, signal: controller?.signal, fetcher, isCurrent: () => isCurrent(own), fallback: tr('requestError'), describe: data => imageEditErrorMessage(data?.error, tr) });
  }
  const actionIcons = {back:'folder-open',refresh:'rotate-ccw',hub:'box','remove-reference':'x','undo-accepted':'undo-2',retry:'rotate-ccw',discard:'trash-2','select-all':'scan','undo-selection':'undo-2',clear:'x'};
  const button = (action, label, disabled = false, extra = '') => actionIcons[action] ? renderComposerIconButton({icon:actionIcons[action],label:tr(action==='back'?'chooseAnotherImage':label),disabled,attributes:`data-ie-action="${action}" ${extra}`}) : `<button type="button" class="button${action==='apply'?' primary':''}" data-ie-action="${action}" ${disabled ? 'disabled' : ''} ${extra}>${esc(tr(label))}</button>`;
  const disabled = () => Boolean(busy || uncertain || candidate || job);
  const nativeAvailable = () => catalog?.editing?.nativeInpaint?.available === true;
  const referenceAvailable = () => catalog?.editing?.referenceEdit ? catalog.editing.referenceEdit.available === true
    : catalog?.editing?.flux3ReferenceEdit ? false : catalog?.editing?.available === true;
  const flux3 = () => engine === 'flux3-reference-edit';
  const moss = () => engine === 'moss-reference-edit';
  const mossAvailable = () => catalog?.editing?.mossReferenceEdit?.available === true;
  const flux3Available = () => catalog?.editing?.flux3ReferenceEdit?.available === true;
  const engineCapability = () => moss() ? catalog?.editing?.mossReferenceEdit : flux3() ? catalog?.editing?.flux3ReferenceEdit : engine === 'native-inpaint' ? catalog?.editing?.nativeInpaint : catalog?.editing?.referenceEdit;
  const engineAvailable = () => moss() ? mossAvailable() : flux3() ? flux3Available() : engine === 'native-inpaint' ? nativeAvailable() : referenceAvailable();
  const samplingDefaultSteps = () => defaultSteps(engine, operation, engineCapability());
  // Catalog resource advice is read for its preferred engine. Do not apply a
  // Qwen/Union memory blocker to a restored FLUX.3 work before its own check.
  const catalogAssessment = () => (flux3()||moss()) && catalog?.resourceAssessment?.engine !== engine ? null : catalog?.resourceAssessment || null;
  const guided = () => generationMode==='guided';
  const guidedAvailable = () => catalog?.editing?.nativeGuidedGeneration?.available===true;
  const guideCapability = () => catalog?.structureGuide?.modes?.find(row=>row.mode===guideMode) || (guideMode==='canny'?catalog?.structureGuide:null);
  const guideAvailable = () => guideCapability()?.available===true;
  const guideUsable = () => guideAvailable()||guideCapability()?.importAvailable===true;
  const guideReadiness = (capability = guideCapability()) => capability?.available===true ? 'extract'
    : capability?.extractor || ['missing_model','missing_node','schema_incompatible','incompatible_node'].includes(capability?.reasonCode) ? 'setup'
      : capability?.importAvailable===true ? 'import' : 'unavailable';
  const usesGuide = () => guided() || engine === 'native-inpaint' && operation !== 'remove' && guideEnabled;
  const guideActivity = () => Boolean(guideBusy || guideJob || guideAdmissions.size || guideRetirements.size);
  const guideMissingStep = () => guideAvailable() ? !guided()&&guideMode==='canny'?'guideRequired':'guideExtractRequired'
    : guideReadiness()==='setup' ? guideCapability()?.importAvailable===true?'guideSetupImportRequired':'guideSetupRequired' : guideUsable() ? 'guideImportRequired' : 'guideUnavailable';
  const guideStatusText = () => !validThresholds()?tr('guideThresholdInvalid'):currentGuide()?tr(guided()||guideMode!=='canny'?'guideMapReady':'guideReady'):tr(guideMissingStep());
  const guideModelSource = () => {
    const official={pose:['https://huggingface.co/Comfy-Org/SDPose','https://huggingface.co/yzd-v/DWPose'],depth:['https://huggingface.co/Comfy-Org/lotus'],hed:['https://huggingface.co/lllyasviel/Annotators'],lineart:['https://huggingface.co/lllyasviel/Annotators'],mlsd:['https://huggingface.co/lllyasviel/Annotators'],scribble:['https://huggingface.co/lllyasviel/Annotators']};
    const source=guideCapability()?.modelSource;
    return official[guideMode]?.includes(source)?source:'';
  };
  function guideSetup() {
    const capability=guideCapability(),managed=capability?.modelProvisioning==='extractor-managed';
    if(!managed&&(guideAvailable()||currentGuide()||guideReadiness()==='import'))return '';
    const explanation=guideAvailable()?tr('guideWeightsUnverified'):capability?.reasonCode==='missing_model'&&capability.extractor==='native-sdpose'?tr('poseModelMissing')
      : capability?.reasonCode==='missing_model'&&capability.extractor==='native-lotus-depth'?tr('depthModelMissing')
        : capability?.reasonCode==='missing_node'&&capability?.nodeType?tr('guideExtractorNodeMissing',{node:capability.nodeType})
          : ['incompatible_node','schema_incompatible'].includes(capability?.reasonCode)&&capability?.nodeType?tr('guideExtractorNodeIncompatible',{node:capability.nodeType})
          : capability?.reason||tr('guideExtractionMissing');
    const source=guideModelSource(),setupSource=capability?.setupSource==='https://github.com/Fannovel16/comfyui_controlnet_aux'?capability.setupSource:'';
    const models=Array.isArray(capability?.requiredModels)?capability.requiredModels.filter(value=>typeof value==='string'&&value.length<1024):[];
    const content=`<p class="ie-help">${esc(explanation)}${!guideAvailable()&&capability?.importAvailable?` ${tr('guideImportHelp')}`:''}</p>${models.length?`<p class="muted small" data-ie-guide-model-requirements>${esc(tr('guideRequiredModels',{models:models.join(' · ')}))}</p>`:''}<div class="ie-control-actions">${setupSource?`<a class="button" data-ie-guide-setup-source href="${esc(setupSource)}" target="_blank" rel="noopener noreferrer">${tr('guideExtractorSetup')}</a>`:''}${source?`<a class="button" data-ie-guide-model-source href="${esc(source)}" target="_blank" rel="noopener noreferrer">${tr('guideModelFiles')}</a>`:''}${guideReadiness()==='setup'?button('refresh','guideRefresh',disabled()||guideActivity()):''}</div>`;
    return managed&&guideAvailable()?`<details class="ie-guide-setup" data-ie-guide-model-help data-ie-disclosure="guide-model-files"><summary>${tr('guideManagedSetup')}</summary>${content}</details>`:`<div class="ie-guide-setup" data-ie-guide-model-help>${content}</div>`;
  }
  const guideStepState = () => guideActivity()?'preparing':!currentGuide()?guideReadiness():!generationPrompt.trim()?'describe':generationBlocker()?'attention':'ready';
  const guideStepText = step => step==='attention'?tr(generationBlocker()):tr(step==='setup'&&guideCapability()?.importAvailable!==true?'guideStep_setupOnly':'guideStep_'+step);
  function guideNextStep() {if(!guided())return '';const step=guideStepState();return `<p class="ie-guide-next" data-ie-guide-step="${step}" role="status">${guideStepText(step)}</p>`;}
  function areaNextStep() {
    if(guided()||!['modify','add','remove'].includes(guidance.snapshot().selected))return '';
    return `<p class="ie-method-next" data-ie-method-next role="status">${tr(operation==='remove'?'areaRemoveStep':hasMask?'areaDescribeStep':operation==='add'?'areaAddStep':'areaSelectStep')}</p>`;
  }
  function paintNextSteps() {
    const guideStep=host?.querySelector('[data-ie-guide-step]');if(guideStep){const step=guideStepState();guideStep.dataset.ieGuideStep=step;guideStep.textContent=guideStepText(step);}
    const areaStep=host?.querySelector('[data-ie-method-next]');if(areaStep)areaStep.textContent=tr(operation==='remove'?'areaRemoveStep':hasMask?'areaDescribeStep':operation==='add'?'areaAddStep':'areaSelectStep');
  }
  function focusMethodStep(method) {
    const guidedMethod=guideModes.includes(method),section=host?.querySelector(guidedMethod?'.ie-guide-section':'.ie-control-section');
    section?.scrollIntoView?.({block:'start'});
    const target=host?.querySelector(guidedMethod?'[data-ie-field="guideMode"]':method==='remove'?'[data-ie-canvas]':'[data-ie-field="replacementPrompt"]');
    target?.focus({preventScroll:true});
  }
  const thresholdLimit = key => {
    const limit=catalog?.structureGuide?.thresholdLimits?.[key]||{};
    return {min:editNumber(limit.min,0,0,1),max:editNumber(limit.max,1,0,1),step:Number.isFinite(limit.step)&&limit.step>0?limit.step:.01};
  };
  const validThresholds = () => {
    if(guideMode!=='canny')return true;
    const low=thresholdLimit('lowThreshold'),high=thresholdLimit('highThreshold');
    return Number.isFinite(lowThreshold)&&Number.isFinite(highThreshold)&&lowThreshold>=low.min&&lowThreshold<=low.max&&highThreshold>=high.min&&highThreshold<=high.max&&lowThreshold<highThreshold;
  };
  const currentGuide = () => guide?.sourceId===source?.id&&guide.mode===guideMode&&(guideMode!=='canny'||guide.lowThreshold===lowThreshold&&guide.highThreshold===highThreshold)&&guide.width===source?.width&&guide.height===source?.height;
  const validSettings = () => (guided()||editNumber(maskExpansion,null,0,32,true)!==null&&editNumber(feather,null,0,16,true)!==null&&(contextPadding===null||editNumber(contextPadding,null,32,512,true)!==null))&&(steps===null||editNumber(steps,null,1,100,true)!==null)&&(seed===null||editNumber(seed,null,0,Number.MAX_SAFE_INTEGER,true)!==null)&&(engine!=='native-inpaint'||controlStrength>0&&editNumber(controlStrength,null,0,1)!==null);
  const referenceConflict = () => !guided()&&operation !== 'remove' && reference && engine === 'native-inpaint';
  const wholeImageConflict = () => !guided()&&wholeImage && engine === 'native-inpaint' && (operation === 'remove' || !(usesGuide()&&guideUsable()&&currentGuide()));
  const instructionContext = () => guided()?{generationMode:'guided',engine:'native-inpaint',operation:'modify',replacementPrompt:generationPrompt.trim(),scenePrompt:''}:{ engine, operation, replacementPrompt: replacementPrompt.trim(), scenePrompt: scenePrompt.trim() };
  function preparationContext() {
    const input=instructionContext();
    if(guided()||!hasMask||!source)return input;
    const saved=exportState();
    return {...input,sourceId:source.id,...(maskId?{maskId}:{maskDataUrl:saved.maskDataUrl}),maskExpansion,feather,contextPadding,...(operation!=='remove'&&reference?{referenceSourceId:reference.id}:{})};
  }
  const preparationExpired = () => prepared?.preparedAt && Number.isFinite(Date.parse(prepared.preparedAt)) && Date.now() - Date.parse(prepared.preparedAt) >= 30 * 60 * 1000;
  function invalidatePreparation(keepManual = false) { prepared = null; preparedAccepted = false; preparedEdited=false;restoredPreparation=false; if(!keepManual){manualReplacementPrompt = ''; manualScenePrompt = '';} }
  function generationBlocker() {
    if (!source || busy || job || uncertain) return '';
    if (candidate) return 'reviewFirst';
    if (guideBusy||guideJob||guideAdmissions.size||[...guideRetirements.values()].some(row=>row.task)) return 'guideExtracting';
    if (guided()?!guidedAvailable():!catalog?.editing?.available&&!engineAvailable()) return guided()?'guidedNotReady':moss()?'mossNotReady':flux3()?'flux3NotReady':'editingMissing';
    if (moss()&&!mossAvailable()) return 'mossNotReady';
    if (moss()&&mossSettingsInvalid) return 'mossSettingsInvalid';
    if (moss()&&reference) return 'mossSingleSource';
    if (!guided()&&engine === 'native-inpaint' && !nativeAvailable()) return 'nativeNotReady';
    if (!guided()&&engine === 'reference-edit' && !referenceAvailable()) return 'referenceNotReady';
    if (!guided()&&flux3()&&!flux3Available()) return 'flux3NotReady';
    if (!validSettings()) return 'settingsInvalid';
    if (usesGuide()) {
      if(!guideUsable())return guideReadiness()==='setup'?'guideSetupRequired':'guideUnavailable';
      if(!validThresholds())return 'guideThresholdInvalid';
      if(guideBusy||!currentGuide())return guideMissingStep();
    }
    if (referenceConflict()) return 'referenceConflict';
    if (wholeImageConflict()) return operation === 'remove' ? 'removeWholeImageConflict' : 'wholeImageConflict';
    if (!guided()&&!moss()&&!hasMask) return 'selectionEmpty';
    if (guided()?!generationPrompt.trim():(moss()||operation !== 'remove') && !replacementPrompt.trim()) return guided()?'generationPromptEmpty':'instructionEmpty';
    if (guided() && imageEditNeedsPreparation(instructionContext()) && (!prepared || !preparedAccepted)) return 'preparationNeeded';
    if (resourceAssessment?.canGenerate === false) return 'memoryBlocked';
    return '';
  }
  const canGenerate = () => Boolean(source && (guided()?guidedAvailable():engineAvailable()) && !disabled() && !generationBlocker());
  function selectionControls() {
    if(moss())return `<p class="ie-guided-canvas-help" data-ie-moss-scope title="${esc(tr('mossWholeImageHelp'))}">${tr('wholeImageShort')}</p>`;
    if(guided())return `<p class="ie-guided-canvas-help" title="${esc(tr('guidedCanvasHelp'))}">${tr('guidedScopeShort')}</p>`;
    const block = disabled(), selection = catalog?.selection;
    return `<div class="ie-selection-row"><div class="ie-tools" role="group" aria-label="${tr('selection')}">${['include','exclude','paint','erase'].map(name => button('tool', name, block || !source || (['include','exclude'].includes(name) && !selection?.available), `data-value="${name}" aria-pressed="${tool === name}"`)).join('')}</div>
      <label class="field ie-brush"><span>${tr('brushSize')}</span><input type="range" data-ie-field="brushSize" min="4" max="240" step="2" value="${brushSize}" ${block?'disabled':''}><output data-ie-brush-value>${brushSize}</output></label>
      </div><div class="ie-selection-bottom">
      <div class="ie-control-actions">${button('select-all','wholeImage',block || !source,`aria-pressed="${wholeImage}"`)}${button('undo-selection','undoSelection', block || !history.length)}${button('clear','clear', block || !hasMask && !points.length)}</div>
      <p class="ie-mask-summary" role="status" data-ie-mask-state="${wholeImage ? 'whole' : hasMask ? 'some' : 'none'}" title="${esc(tr(wholeImage ? 'wholeImageReady' : hasMask ? 'selectionReady' : 'selectionEmpty'))}">${tr(wholeImage ? 'wholeImageShort' : hasMask ? 'selectionShort' : 'selectionEmptyShort')}</p>
      <details class="ie-selection-help" data-ie-disclosure="selection-help"><summary title="${esc(tr('selectionHelpTitle'))}" aria-label="${esc(tr('selectionHelpTitle'))}"><img class="icon" src="/public/icons/circle-help.svg" alt="" aria-hidden="true"></summary><p class="muted small">${tr(wholeImage ? 'wholeImageReady' : hasMask ? 'selectionReady' : 'selectionEmpty')}</p><p class="muted small">${tr('selectionHelp')}</p>${selection && !selection.available ? `<p class="ie-help">${esc(selection.reason || tr('selectionMissing'))} ${source?tr('brushAvailable'):''}</p><div class="ie-control-actions">${catalog?.action==='openLauncher'?'':button('hub','setup',false,'data-value="selection"')}${button('refresh','refresh',Boolean(busy||job||!environmentId))}</div>` : ''}</details></div>`;
  }
  function guideControls() {
    if(engine!=='native-inpaint')return '';
    const block=disabled(),available=guideAvailable(),removing=!guided()&&operation==='remove',guideBlock=block||removing||Boolean(guideBusy&&!guideJob),enabled=guided()||guideEnabled;
    const options=catalog?.structureGuide?.modes||[{mode:'canny',available:guideAvailable()}];
    const setup=!removing&&(enabled||guideMode==='canny')?guideSetup():'';
    return `<section class="ie-edit-options ie-guide-section" data-ie-guide-kind="${guided()?'guided':'optional'}"><div class="ie-option-row"><h3>${tr(guided()||guideMode!=='canny'?'generationGuideTitle':'guideTitle')}</h3>${guided()?'':`<label class="ie-check"><input type="checkbox" data-ie-field="guideEnabled" ${guideEnabled?'checked':''} ${guideBlock||!guideUsable()?'disabled':''}>${tr(guideMode==='canny'?'guideUse':'guideUseStructure')}</label>`}</div>
      ${removing?`<p class="muted small" data-ie-guide-remove-notice>${tr('guideRemoveNotice')}</p>`:`<p class="muted small">${tr(guided()?'guidedHelp':'guideHelp')}</p>`}
      ${enabled||guideJob||guideBusy?`<label class="field"><span>${tr('guideModeLabel')}</span><select data-ie-field="guideMode" ${guideBlock||guideBusy||guideJob?'disabled':''}>${options.map(row=>`<option value="${esc(row.mode)}" ${row.mode===guideMode?'selected':''}>${esc(tr('guideMode_'+row.mode))}${row.available===true?'':' · '+esc(tr('guideOption_'+guideReadiness(row)))}</option>`).join('')}</select></label>
      <p class="muted small">${tr('guideHelp_'+guideMode)}</p>
      ${removing?'':`<p class="ie-help" data-ie-guide-readiness="${guideReadiness()}" role="status">${tr('guideReadiness_'+guideReadiness())}</p>`}
      ${!removing&&guideCapability()?.modelProvisioning==='extractor-managed'?`<p class="muted small" data-ie-guide-provisioning>${tr('guideManagedModels')}</p>`:''}
      `:''}
      ${setup&&!available&&!currentGuide()?`<div data-ie-guide-unavailable>${setup}</div>`:setup}${guideNextStep()}
      ${enabled?`<div class="ie-numeric-grid">${guideMode==='canny'?`<label class="field"><span>${tr('guideLow')}</span><input type="number" data-ie-field="lowThreshold" min="${thresholdLimit('lowThreshold').min}" max="${thresholdLimit('lowThreshold').max}" step="${thresholdLimit('lowThreshold').step}" value="${Number.isFinite(lowThreshold)?lowThreshold:''}" ${guideBlock?'disabled':''}></label><label class="field"><span>${tr('guideHigh')}</span><input type="number" data-ie-field="highThreshold" min="${thresholdLimit('highThreshold').min}" max="${thresholdLimit('highThreshold').max}" step="${thresholdLimit('highThreshold').step}" value="${Number.isFinite(highThreshold)?highThreshold:''}" ${guideBlock?'disabled':''}></label>`:''}<label class="field ie-guide-strength"><span>${tr('controlStrength')}</span><div><input type="range" data-ie-field="controlStrengthRange" min=".05" max="1" step=".05" value="${Number.isFinite(controlStrength)?controlStrength:1}" ${block?'disabled':''} aria-label="${tr('controlStrength')}"><input type="number" data-ie-field="controlStrength" min=".05" max="1" step=".05" value="${Number.isFinite(controlStrength)?controlStrength:''}" ${block?'disabled':''}></div></label></div>`:''}
      ${enabled||guideJob||guideBusy?`<div class="ie-control-actions">${button('extract-guide',guideBusy?'guideExtracting':guideMode==='canny'?'guideExtract':'guideMapExtract',guideBlock||!available||!source||!validThresholds()||guideBusy||Boolean(guideJob))}${guideCapability()?.importAvailable?`<label class="button ie-file-label">${tr('guideImport')}<input type="file" data-ie-field="guideFile" accept="image/png,image/jpeg,image/webp,image/avif" ${guideBlock||guideBusy||guideJob?'disabled':''}></label>`:''}${guideJob?`${button('cancel-guide','cancelGuide',guideChecking)}${!guideBusy?button('check-guide','checkJob',guideChecking):''}`:''}</div>
      ${removing?'':`<p class="ie-help" data-ie-guide-status role="status">${esc(guideError||guideStatusText())}</p>`}
      ${currentGuide()?`<figure class="ie-guide-preview"><img data-ie-guide-preview src="${esc(guide.url)}" alt="${tr(guided()||guideMode!=='canny'?'guideMapPreview':'guidePreview')}"><figcaption>${tr(removing?'guideRemovePreviewHelp':guided()?'guidedPreviewHelp':'guidePreviewHelp')}</figcaption></figure>`:''}`:''}</section>`;
  }
  function regionControls() {
    if(guided()||moss())return '';
    const block=disabled();
    return `<section class="ie-edit-options ie-region-options"><div class="ie-option-row"><h3>${tr('regionTitle')}</h3><label class="ie-check"><input type="checkbox" data-ie-field="contextAutomatic" ${contextPadding===null?'checked':''} ${block?'disabled':''}>${tr('contextAutomatic')}</label></div><div class="ie-numeric-grid"><label class="field"><span>${tr('maskExpansion')}</span><input type="number" data-ie-field="maskExpansion" min="0" max="32" step="1" value="${Number.isFinite(maskExpansion)?maskExpansion:''}" ${block?'disabled':''}></label><label class="field"><span>${tr('feather')}</span><input type="number" data-ie-field="feather" min="0" max="16" step="1" value="${Number.isFinite(feather)?feather:''}" ${block?'disabled':''}></label>${contextPadding!==null?`<label class="field"><span>${tr('contextPadding')}</span><input type="number" data-ie-field="contextPadding" min="32" max="512" step="1" value="${Number.isFinite(contextPadding)?contextPadding:''}" ${block?'disabled':''}></label>`:''}</div><p class="muted small">${tr('regionHelp')}</p><div class="ie-control-actions">${button('preview-region',regionBusy?'regionPreviewing':'regionPreview',block||!source||!hasMask||!validSettings()||regionBusy)}</div><p class="ie-help" data-ie-region-status role="status">${esc(regionError||(regionPreview?tr('regionPreviewReady'):tr('regionPreviewHelp')))}</p></section>`;
  }
  function samplingControls() {
    const block=disabled();
    return `<details class="ie-edit-options ie-sampling" data-ie-disclosure="sampling"><summary>${tr('sampling')}</summary><div class="ie-numeric-grid"><label class="field"><span>${tr('steps')}</span><input type="number" data-ie-field="steps" min="1" max="100" step="1" value="${steps===null?samplingDefaultSteps():Number.isFinite(steps)?steps:''}" ${block?'disabled':''}></label><label class="ie-check ie-seed-mode"><input type="checkbox" data-ie-field="seedRandom" ${seed===null?'checked':''} ${block?'disabled':''}>${tr('seedRandom')}</label>${seed!==null?`<label class="field"><span>${tr('seed')}</span><input type="number" data-ie-field="seed" min="0" max="${Number.MAX_SAFE_INTEGER}" step="1" value="${Number.isFinite(seed)?seed:''}" ${block?'disabled':''}></label>`:''}</div><div class="ie-control-actions">${button('reset-steps','stepsDefault',block||steps===null)}</div><p class="muted small">${tr('samplingHelp',{steps:samplingDefaultSteps()})}</p></details>`;
  }
  function controls() {
    const block = disabled(), selection = catalog?.selection;
    guidance.update({ environmentId, source, catalog, operation, engine, guideEnabled, generationMode, guideMode, blocked:block || guideActivity() });
    if(moss())return mossControls(block);
    const modes=flux3()?'':`<div class="ie-generation-mode" role="group" aria-label="${tr('generationModeLabel')}">${['masked','guided'].map(mode=>button('generation-mode',mode==='guided'?'guidedMode':'maskedMode',block||guideBusy||Boolean(guideJob),`data-value="${mode}" aria-pressed="${generationMode===mode}"`)).join('')}</div>`;
    const assistance=`<div data-ie-prompt-assistance>${imageEditPromptAssistance({ context: instructionContext(), status: preparationStatus, prepared, accepted: preparedAccepted, manualReplacementPrompt, manualScenePrompt, busy: block || guideActivity() || !source || !environmentId, canDrainGuidance:guidance.snapshot().state==='analyzing', tr, esc })}</div>`;
    if(guided())return `${modes}<div data-ie-guidance>${guidance.markup()}</div><section class="ie-control-section" data-ie-generation-mode="guided">${!guidedAvailable()?`<p class="ie-help" data-ie-native-status>${esc(catalog?.editing?.nativeGuidedGeneration?.reason||tr('guidedNotReady'))}</p>${button('refresh','refresh',block)}`:''}${guideControls()}<label class="field ie-instruction"><span>${tr('generationPromptLabel')}</span><textarea data-ie-field="generationPrompt" maxlength="4000" rows="4" placeholder="${tr('generationPromptPlaceholder')}" ${block?'disabled':''}>${esc(generationPrompt)}</textarea></label>${assistance}${samplingControls()}${imageEditMemoryGuide({ assessment: resourceAssessment, engine, busy:Boolean(busy||uncertain||job), tr, esc })}</section>`;
    return `${modes}${flux3()?'':`<div data-ie-guidance>${guidance.markup()}</div>`}<section class="ie-control-section"><div class="ie-option-row"><h3>${tr('change')}</h3><div class="ie-operation" role="group" aria-label="${tr('change')}">${['modify','add','remove'].map(name => button('operation',name,block,`data-value="${name}" aria-pressed="${operation === name}"`)).join('')}</div></div>${areaNextStep()}
      ${nativeAvailable() || engine === 'native-inpaint' || catalog?.editing?.flux3ReferenceEdit || flux3() ? `<div class="ie-option-row"><span class="muted small">${tr('editingMethod')}</span><div class="ie-operation" role="group" aria-label="${tr('editingMethod')}">${button('engine',catalog?.editing?.flux3ReferenceEdit?'qwenReferenceChoice':'referenceChoice',block || !referenceAvailable(),`data-value="reference-edit" aria-pressed="${engine === 'reference-edit'}"`)}${button('engine','nativeChoice',block || !nativeAvailable(),`data-value="native-inpaint" aria-pressed="${engine === 'native-inpaint'}"`)}${catalog?.editing?.flux3ReferenceEdit || flux3()?button('engine','flux3Choice',block,`data-value="flux3-reference-edit" aria-pressed="${flux3()}"`):''}</div></div>` : ''}
      ${engine === 'native-inpaint' && !nativeAvailable() ? `<p class="ie-help" data-ie-native-status>${esc(catalog?.editing?.nativeInpaint?.reason || tr('nativeNotReady'))}</p><div class="ie-control-actions">${button('refresh','refresh',Boolean(busy || job || !environmentId))}</div>` : ''}
      ${engine === 'reference-edit' && !referenceAvailable() ? `<p class="ie-help" data-ie-reference-status>${esc(catalog?.editing?.referenceEdit?.reason || tr('referenceNotReady'))}</p><div class="ie-control-actions">${button('refresh','refresh',Boolean(busy || job || !environmentId))}</div>` : ''}
      ${flux3()&&!flux3Available()?`<p class="ie-help" data-ie-flux3-status>${esc(catalog?.editing?.flux3ReferenceEdit?.reason||tr('flux3NotReady'))}</p><div class="ie-control-actions">${button('hub','setup')}${button('refresh','refresh',Boolean(busy||job||!environmentId))}</div>`:''}
      <details class="ie-operation-help" data-ie-disclosure="operation-help"><summary>${tr('editingHelp')}</summary>${catalog?.editing ? `<p class="muted small" data-ie-engine="${esc(engine)}">${tr(flux3()?'flux3ReferenceEdit':engine === 'native-inpaint' ? 'nativeInpaint' : 'referenceEdit')}</p>` : ''}<p class="muted small">${tr(operation + (engine === 'native-inpaint' && operation !== 'remove' ? 'TargetHelp' : 'Help'))}</p>${flux3()?`<p class="muted small" data-ie-flux3-caption-help>${tr('flux3CaptionHelp')}</p>`:''}<p class="muted small">${tr('saveHelp')}</p></details>
      <label class="field ie-instruction"><span>${tr(operation==='remove'?'removeRequestLabel':flux3()?'flux3CaptionLabel':engine === 'native-inpaint' ? operation + 'TargetLabel' : operation === 'add' ? 'addition' : 'modification')}</span><textarea data-ie-field="replacementPrompt" maxlength="4000" rows="3" placeholder="${tr(operation==='remove'?'removeRequestPlaceholder':flux3()?'flux3CaptionPlaceholder':operation + (engine === 'native-inpaint' ? 'TargetPlaceholder' : 'Placeholder'))}" ${block?'disabled':''}>${esc(replacementPrompt)}</textarea></label>${operation !== 'remove' ? `<details class="ie-reference" data-ie-disclosure="reference"${reference ? ' open' : ''}><summary>${tr('referenceOptional')}</summary><div class="ie-reference-content">${reference ? `<figure><img src="${esc(reference.url)}" alt="${tr('referencePreview')}"><figcaption>${esc(reference.name || tr('image'))}</figcaption></figure>${button('remove-reference','removeReference',block)}` : `<label class="button ie-file-label">${tr('chooseReference')}<input type="file" data-ie-field="referenceFile" accept="image/png,image/jpeg,image/webp,image/avif" ${block?'disabled':''}></label>`}<p class="muted small">${tr('referenceHelp')}</p></div></details>` : ''}
      ${referenceConflict() ? `<div class="ie-help" data-ie-reference-conflict><p>${tr('referenceConflict')}</p>${button('engine','useReference',block || !referenceAvailable(),`data-value="reference-edit"`)}</div>` : ''}
      ${wholeImageConflict() && !referenceConflict() ? `<div class="ie-help" data-ie-whole-image-conflict><p>${tr(operation==='remove'?'removeWholeImageConflict':'wholeImageConflict')}</p>${operation==='remove'?'':button('engine','useReference',block || !referenceAvailable(),`data-value="reference-edit"`)}</div>` : ''}
      ${engine === 'native-inpaint' ? `<details class="ie-scene" data-ie-disclosure="scene"><summary>${tr('sceneDescription')}</summary><p class="muted small">${tr('sceneHelp')}</p><label class="field"><span>${tr('sceneLabel')}</span><textarea data-ie-field="scenePrompt" maxlength="4000" rows="3" placeholder="${tr('scenePlaceholder')}" ${block?'disabled':''}>${esc(scenePrompt)}</textarea></label></details>` : ''}
      <div data-ie-prompt-assistance>${imageEditPromptAssistance({ context: instructionContext(), status: preparationStatus, prepared, accepted: preparedAccepted, manualReplacementPrompt, manualScenePrompt, busy: block || guideActivity() || !source || !environmentId, canDrainGuidance:guidance.snapshot().state==='analyzing', tr, esc })}</div>
      ${guideControls()}${regionControls()}${samplingControls()}
      ${engineAvailable() ? imageEditMemoryGuide({ assessment: resourceAssessment, engine, busy: Boolean(busy || uncertain || job), tr, esc }) : ''}
      ${catalog?.editing && !catalog.editing.available&&!engineAvailable()&&!flux3() ? `<p class="ie-help">${esc(catalog.editing.reason || tr('editingMissing'))}</p>${catalog?.action==='openLauncher'?'':button('hub','setup')}${selection?.available?button('refresh','refresh',Boolean(busy||job)):''}` : ''}
      </section>`;
  }
  function mossControls(block) {
    return `<section class="ie-control-section" data-ie-generation-mode="whole-image"><div class="ie-operation" role="group" aria-label="${tr('editingMethod')}">${button('engine','qwenReferenceChoice',block||!referenceAvailable(),'data-value="reference-edit"')}${button('engine','nativeChoice',block||!nativeAvailable(),'data-value="native-inpaint"')}${button('engine','flux3Choice',block||!flux3Available(),'data-value="flux3-reference-edit"')}${button('engine','mossChoice',block,'data-value="moss-reference-edit" aria-pressed="true"')}</div><p class="muted small">${tr('mossWholeImageHelp')}</p>${!mossAvailable()?`<p class="ie-help" data-ie-moss-status>${esc(catalog?.editing?.mossReferenceEdit?.reason||tr('mossNotReady'))}</p><div class="ie-control-actions">${button('hub','setup')}${button('refresh','refresh',block)}</div>`:''}${reference?`<p class="ie-help">${tr('mossSingleSource')}</p>${button('remove-reference','removeReference',block)}`:''}<label class="field ie-instruction"><span>${tr('mossInstruction')}</span><textarea data-ie-field="replacementPrompt" maxlength="4000" rows="4" placeholder="${tr('mossInstructionPlaceholder')}" ${block?'disabled':''}>${esc(replacementPrompt)}</textarea></label><p class="muted small">${tr('mossLanguageHelp')}</p>${samplingControls()}${engineAvailable()?imageEditMemoryGuide({assessment:resourceAssessment,engine,busy:Boolean(busy||uncertain||job),tr,esc}):''}</section>`;
  }
  function actions() {
    return `<div${candidate ? ' hidden' : ''}><button type="button" class="button primary ie-generate" data-ie-action="generate" ${canGenerate()?'':'disabled'}>${tr(guided()?'generateFromGuide':'generate')}</button></div><div class="ie-dock-recovery">${catalog?.action==='openLauncher'?button('launcher','launcher'):''}${job?.promptId?button('cancel','cancel',checking):''}</div>`;
  }
  function resultActions(){
    return `${candidate?`<section class="ie-review"><h3>${tr('review')}</h3><div class="ie-control-actions ie-review-primary">${button('apply','apply')}</div><div class="ie-control-actions ie-review-utilities">${renderComposerIconButton({icon:'image',label:tr(compare?'showResult':'showOriginal'),attributes:`data-ie-action="compare" aria-pressed="${compare}"`})}${button('retry','retry')}${button('discard','discard')}${renderComposerIconLink({icon:'download',label:tr('download'),href:safeUrl(candidate.downloadUrl)||safeUrl(candidate.url),download:candidate.name||'Edited.png'})}</div></section>`:''}${candidate||accepted.length?renderResultSaveButton():''}${accepted.length?`<div class="ie-accepted-action" title="${esc(tr('undoAcceptedHelp'))}">${button('undo-accepted','undoAccepted',Boolean(busy||uncertain||job))}</div>`:''}`;
  }
  function paintResults(){
    const list=host?.querySelector('[data-ie-results-list]'),actions=host?.querySelector('[data-ie-result-actions]');
    const resultEngine=candidateDraft?.engine||engine,resultSeed=candidateDraft?.seed??seed;
    if(list)list.innerHTML=`${source?`<div class="ie-results-source-heading">${tr('original')}</div><button type="button" class="ie-result-card" data-ie-action="view-source" aria-pressed="${!candidate||compare}"><img src="${esc(source.url)}" alt=""><span><strong>${esc(source.name||tr('image'))}</strong><small>${source.width} × ${source.height}</small></span></button>`:''}
      <div class="ie-results-takes-heading"><h4>${tr('resultTakes')}</h4><span>${new Set([...comparisonResults.map(row=>row.result.id),...(candidate?[candidate.id]:[])]).size}</span></div>
      ${candidate?`<button type="button" class="ie-result-card" data-ie-action="view-result" aria-pressed="${!compare}"><img src="${esc(candidate.url)}" alt=""><span><strong>${tr('latestResult')}</strong><small>${esc(resultEngine)}${Number.isSafeInteger(resultSeed)?' · '+esc(tr('seed'))+' '+resultSeed:''}</small><small>${candidate.width} × ${candidate.height}</small></span></button>`:''}${comparisonControls()}
      ${!candidate&&!comparisonResults.length?`<section class="ie-results-empty">${renderIcon('image',{size:28})}<h4>${tr('resultEmptyTitle')}</h4><p>${tr(source?'resultEmptyHelp':'sourceFirst')}</p>${source?button('focus-instruction','describeEdit'):button('add-assets','chooseFromAssets')}</section>`:''}
      <section class="ie-result-summary"><h4>${tr('currentEdit')}</h4><dl><div><dt>${tr('editingMethod')}</dt><dd data-ie-summary-engine></dd></div><div><dt>${tr('selection')}</dt><dd data-ie-summary-area></dd></div><div><dt>${tr('resultSize')}</dt><dd>${source?source.width+' × '+source.height:'—'}</dd></div></dl><p data-ie-result-progress role="status"></p></section>`;
    if(actions)actions.innerHTML=resultActions();
    const save=host?.querySelector('[data-ie-work-save]');if(save)save.innerHTML=renderSaveButton();
    const views=host?.querySelector('[data-ie-canvas-views]');if(views)views.innerHTML=`${button('view-source','original',!source,`aria-pressed="${!candidate||compare}"`)}${button('view-result','result',!candidate,`aria-pressed="${Boolean(candidate&&!compare)}"`)}`;
    paintResultSummary();
  }
  function paintResultSummary(){
    if(!host)return;
    const engineLabel=tr(moss()?'mossChoice':flux3()?'flux3Choice':engine==='native-inpaint'?'nativeChoice':'qwenReferenceChoice');
    for(const [selector,value] of [['[data-ie-summary-engine]',engineLabel],['[data-ie-summary-area]',tr(guided()?'guidedScopeShort':moss()||wholeImage?'wholeImageShort':hasMask?'selectionShort':'selectionEmptyShort')],['[data-ie-result-progress]',job?tr('resultJobStatus',{status:job.status||'queued'}):'']]){const node=host.querySelector(selector);if(node&&node.textContent!==value)node.textContent=value;}
  }
  function captureDisclosures() {
    for (const detail of host?.querySelectorAll('details[data-ie-disclosure]') || []) disclosures.set(detail.dataset.ieDisclosure, detail.open);
  }
  function restoreDisclosures() {
    for (const detail of host?.querySelectorAll('details[data-ie-disclosure]') || []) {
      if (detail.hasAttribute('data-ie-force-open')) detail.open = true;
      else if (disclosures.has(detail.dataset.ieDisclosure)) detail.open = disclosures.get(detail.dataset.ieDisclosure);
    }
  }
  // Keep one owner for each input. Rebuild the authoring groups from the actual
  // engine controls, with secondary settings in dialogs inside the event host.
  function settingsDialog(name,title,nodes) {
    const dialog=document.createElement('dialog');dialog.className='ie-dialog';dialog.dataset.ieDialog=name;
    dialog.innerHTML=`<header><h3>${esc(title)}</h3>${renderComposerIconButton({icon:'x',label:tr('closeSettings'),attributes:`data-ie-action="close-dialog" data-value="${name}"`})}</header><div class="ie-dialog-body"></div>`;
    dialog.querySelector('.ie-dialog-body').append(...nodes.filter(Boolean));return dialog;
  }
  function openSettings(name) {
    const dialog=[...host.querySelectorAll('dialog[data-ie-dialog]')].find(item=>item.dataset.ieDialog===name);
    if(!dialog)return;
    // A help window opens over what is open; any other window replaces it.
    if(dialog.dataset.ieDialogLayer!=='over')for(const other of host.querySelectorAll('dialog[open]'))if(other!==dialog&&!other.contains(dialog))other.close();
    if(!dialog.open)dialog.showModal();
  }
  function unwrapDetails(node) {
    for(const detail of [...node.querySelectorAll('details')].reverse()){
      const section=document.createElement('section');section.className=detail.className;
      for(const attribute of detail.attributes)if(!['class','open'].includes(attribute.name))section.setAttribute(attribute.name,attribute.value);
      const summary=detail.querySelector(':scope > summary');if(summary){const heading=document.createElement('h4');heading.textContent=summary.textContent;section.append(heading);summary.remove();}
      section.append(...detail.childNodes);detail.replaceWith(section);
    }
  }
  function compactControls(slot) {
    if(!slot)return;
    const section=slot.querySelector('.ie-control-section'),block=disabled(),dialogs=[],engineBody=document.createElement('div');engineBody.className='ie-engine-settings';
    engineBody.innerHTML=`<div class="ie-engine-choices" role="group" aria-label="${tr('editingMethod')}">${[['reference-edit','qwenReferenceChoice',referenceAvailable()],['native-inpaint','nativeChoice',nativeAvailable()],['flux3-reference-edit','flux3Choice',true],['moss-reference-edit','mossChoice',true]].map(([value,key,available])=>button('engine',key,block||!available,`data-value="${value}" aria-pressed="${engine===value}"`)).join('')}</div>`;
    const instruction=section?.querySelector('.ie-instruction'),assistance=section?.querySelector('[data-ie-prompt-assistance]'),referenceArea=section?.querySelector('.ie-reference'),scene=section?.querySelector('.ie-scene'),guide=section?.querySelector('.ie-guide-section'),region=section?.querySelector('.ie-region-options'),sampling=section?.querySelector('.ie-sampling'),help=section?.querySelector('.ie-operation-help');
    for(const message of slot.querySelectorAll('[data-ie-native-status],[data-ie-reference-status],[data-ie-flux3-status],[data-ie-moss-status]')){const actions=message.nextElementSibling;engineBody.append(message);if(actions?.matches('.ie-control-actions'))engineBody.append(actions);}
    if(sampling)engineBody.append(sampling);
    if(engine==='native-inpaint'&&!guided()&&!guideEnabled&&!guideJob&&!guideBusy)engineBody.insertAdjacentHTML('beforeend',`<label class="field"><span>${tr('controlStrength')}</span><input type="number" data-ie-field="controlStrength" min=".05" max="1" step=".05" value="${Number.isFinite(controlStrength)?controlStrength:''}" ${block?'disabled':''}></label>`);
    if(catalog?.editing&&!catalog.editing.available&&!engineAvailable()&&!flux3())engineBody.insertAdjacentHTML('beforeend',`<p class="ie-help">${esc(catalog.editing.reason||tr('editingMissing'))}</p>`);
    const pinned=slot.querySelector('[data-ie-action="moss-current-models"]');if(pinned){const note=pinned.previousElementSibling;engineBody.append(...[note,pinned].filter(Boolean));}
    engineBody.insertAdjacentHTML('beforeend',`<div class="ie-control-actions">${button('refresh','refresh',Boolean(busy||job||!environmentId))}${button('hub','setup')}</div>`);
    dialogs.push(settingsDialog('engine-settings',tr('settingsPanel'),[engineBody]));
    if(referenceArea){
      const choices=document.createElement('div');choices.className='ie-reference-choices';
      choices.innerHTML=`<button type="button" class="button" data-ie-action="reference-assets" ${block||!source?'disabled':''}>${renderIcon('grid-2x2',{size:16})}${tr('chooseFromAssets')}</button>`;
      const file=referenceArea.querySelector('.ie-file-label');if(file){if(file.firstChild?.nodeType===3)file.firstChild.textContent=tr('browseFiles');choices.append(file);}else choices.insertAdjacentHTML('beforeend',`<label class="button ie-file-label">${renderIcon('folder',{size:16})}${tr('browseFiles')}<input type="file" data-ie-field="referenceFile" accept="image/png,image/jpeg,image/webp,image/avif" ${block?'disabled':''}></label>`);
      referenceArea.querySelector('.ie-reference-content')?.prepend(choices);dialogs.push(settingsDialog('reference-settings',tr('referenceOptional'),[referenceArea]));
    }
    if(region)dialogs.push(settingsDialog('area-settings',tr('refineArea'),[region]));
    if(help)dialogs.push(settingsDialog('editing-help',tr('editingHelp'),[help]));
    const what=document.createElement('section');what.className='ie-authoring-group ie-task-step';
    const icon=name=>`<img class="icon" src="/public/icons/${name}.svg" alt="" aria-hidden="true">`;
    const method=(action,value,key,img,pressed,off=false)=>`<button type="button" class="button ie-method-card" data-ie-action="${action}" data-value="${value}" ${pressed===null?'':`aria-pressed="${pressed}"`} ${block||!source||off?'disabled':''}>${icon(img)}<span>${tr(key)}</span></button>`;
    what.innerHTML=`<h3 class="ie-step-heading">${tr('stepWhat')}${renderComposerIconButton({icon:'circle-help',label:tr('editingHelp'),attributes:'data-ie-action="open-dialog" data-value="editing-help"',disabled:!help})}${source?renderComposerIconButton({icon:'circle-info',label:t('imageEditGuidance.allHelp'),attributes:'data-ie-action="open-dialog" data-value="guidance-help"'}):''}</h3><div class="ie-method-cards">${['modify','add','remove'].map((name,index)=>method('operation',name,name,['pencil','plus','x'][index],!guided()&&operation===name,moss()&&name!=='modify')).join('')}${method('guided-method','','guidedModeShort','scan',guided(),!guidedAvailable())}${method('open-dialog','reference-settings','referenceShort','image',null,!referenceArea)}${method('editing-ideas','','editingIdeasShort','sparkles',null)}</div>`;
    const analysis=slot.querySelector('[data-ie-guidance]')||document.createElement('div');analysis.dataset.ieGuidance='';analysis.innerHTML=guidance.markup();
    const ideaPreview=document.createElement('div');ideaPreview.dataset.ieIdeaPreview='';what.append(ideaPreview);
    dialogs.push(settingsDialog('editing-ideas',tr('editingIdeasShort'),[analysis]));
    const guidanceHelp=document.createElement('div');guidanceHelp.dataset.ieGuidanceHelp='';guidanceHelp.innerHTML=guidance.helpMarkup();dialogs.push(guidanceHelp);
    const where=document.createElement('section');where.className='ie-authoring-group ie-selection-toolbar';where.dataset.ieSelectionTools='';where.innerHTML=`<h3 class="ie-step-heading">${tr('stepWhere')}${!guided()&&!moss()?renderComposerIconButton({icon:'sliders-horizontal',label:tr('refineArea'),attributes:'data-ie-action="open-dialog" data-value="area-settings"'}):''}</h3>${selectionControls()}`;
    const selectionHelp=where.querySelector('.ie-selection-help');if(selectionHelp){dialogs.push(settingsDialog('selection-help',tr('selectionHelpTitle'),[selectionHelp]));where.querySelector('.ie-selection-bottom')?.insertAdjacentHTML('beforeend',renderComposerIconButton({icon:'circle-help',label:tr('selectionHelpTitle'),attributes:'data-ie-action="open-dialog" data-value="selection-help"'}));}
    if(guide){
      const help=document.createElement('div');help.className='ie-guide-help-content';
      help.innerHTML=`<p>${esc(tr('guidedHelp'))}</p><p>${esc(tr('guideHelp_'+guideMode))}</p>`;
      for(const node of [...guide.querySelectorAll(':scope > .ie-guide-setup,:scope > [data-ie-guide-unavailable],:scope > p.muted')])help.append(node);
      dialogs.push(settingsDialog('guide-settings',tr('generationGuideTitle'),[help]));
      guide.querySelector(':scope > .ie-option-row')?.insertAdjacentHTML('beforeend',renderComposerIconButton({icon:'circle-help',label:tr('generationGuideTitle'),attributes:'data-ie-action="open-dialog" data-value="guide-settings"'}));
      if(guided()){where.querySelector('.ie-step-heading').firstChild.textContent=tr('generationGuideTitle');where.querySelector('.ie-guided-canvas-help')?.remove();}
      if(guided()&&!currentGuide())guide.insertAdjacentHTML('beforeend',`<div class="ie-guide-placeholder">${renderIcon('scan',{size:25})}<span>${esc(tr('guideMapRequired'))}</span></div>`);
      if(guided())where.append(guide);
      else {
        const selector=guide.querySelector('[data-ie-field="guideMode"]');selector?.closest('label')?.remove();
        const choices=catalog?.structureGuide?.modes||[{mode:'canny',available:guideAvailable()}];
        const picker=document.createElement('label');picker.className='field ie-selection-guide-type';
        picker.innerHTML=`<span>${tr('guideModeLabel')}</span><select data-ie-field="selectionGuide" ${block||operation==='remove'||guideActivity()?'disabled':''}><option value="off" ${!guideEnabled?'selected':''}>${tr('guideOff')}</option>${choices.map(row=>`<option value="${esc(row.mode)}" ${guideEnabled&&row.mode===guideMode?'selected':''}>${esc(tr('guideMode_'+row.mode))}${row.available===true?'':' · '+esc(tr('guideOption_'+guideReadiness(row)))}</option>`).join('')}</select>`;
        const heading=guide.querySelector(':scope > .ie-option-row');heading?.replaceWith(picker);
        const introduction=document.createElement('p');introduction.className='ie-selection-guide-help';introduction.textContent=tr('selectionGuideHelp');
        const more=renderComposerIconButton({icon:'circle-help',label:tr('guideDetails'),attributes:'data-ie-action="open-dialog" data-value="guide-settings"'});
        guide.dataset.ieGuideDialog='true';guide.insertAdjacentHTML('beforeend',`<div class="ie-selection-guide-details">${more}</div>`);
        dialogs.push(settingsDialog('selection-guide',tr('selectionGuideTitle'),[introduction,guide]));
        if(operation!=='remove')where.insertAdjacentHTML('beforeend',`<button type="button" class="button ie-selection-guide-button" data-ie-action="open-dialog" data-value="selection-guide" ${block?'disabled':''}>${renderIcon('scan',{size:15})}<span>${tr('generationGuideTitle')}</span><small data-enabled="${guideEnabled}">${esc(guideEnabled?tr('guideMode_'+guideMode):tr('guideOff'))}</small>${renderIcon('chevron-right',{size:14})}</button>`);
      }
    }
    const how=document.createElement('section');how.className='ie-authoring-group ie-control-section';how.innerHTML=`<h3 class="ie-step-heading">${tr('stepHow')}</h3>`;
    if(instruction)how.append(instruction);if(scene){scene.querySelector(':scope > p')?.remove();how.append(scene);}if(assistance){assistance.hidden=!source;how.append(assistance);}
    for(const conflict of slot.querySelectorAll('[data-ie-reference-conflict],[data-ie-whole-image-conflict]'))how.append(conflict);
    if(reference)how.insertAdjacentHTML('beforeend',`<button type="button" class="ie-reference-attached button" data-ie-action="open-dialog" data-value="reference-settings"><img src="${esc(reference.url)}" alt=""><span>${esc(reference.name||tr('referenceShort'))}</span></button>`);
    const areaHint=section?.querySelector('.ie-method-next');if(areaHint)where.append(areaHint);
    const modelChoice=document.createElement('section');modelChoice.className='ie-editing-model';modelChoice.innerHTML=`<div class="ie-engine-summary"><label for="ie-edit-engine">${tr('editingMethod')}</label><small class="ie-model-readiness" data-ready="${engineAvailable()}">${tr(engineAvailable()?'modelReadyShort':'modelNotReadyShort')}</small>${renderComposerIconButton({icon:'sliders-horizontal',label:tr('settingsPanel'),className:'ie-settings-button',attributes:'data-ie-action="open-dialog" data-value="engine-settings"'})}</div><select id="ie-edit-engine" data-ie-field="editEngine" ${block||guideActivity()||!source?'disabled':''}>${[['reference-edit','qwenReferenceChoice',referenceAvailable()],['native-inpaint','nativeChoice',nativeAvailable()],['flux3-reference-edit','flux3Choice',true],['moss-reference-edit','mossChoice',true]].map(([id,key,available])=>`<option value="${id}" ${engine===id?'selected':''} ${available?'':'disabled'}>${esc(tr(key))}</option>`).join('')}</select>`;
    engineBody.querySelector('.ie-engine-choices')?.remove();
    const setup=host.querySelector('[data-ie-dock-setup]');if(setup){setup.replaceChildren(modelChoice);setup.insertAdjacentHTML('beforeend',imageEditMemoryGuide({assessment:resourceAssessment,engine,busy:Boolean(busy||uncertain||job),tr,esc,compact:true}));unwrapDetails(setup);}
    slot.replaceChildren(what,where,how,...dialogs);unwrapDetails(slot);
    paintIdeaPreview();
  }
  function paintIdeaPreview(){
    const preview=host?.querySelector('[data-ie-idea-preview]'),recommendations=host?.querySelector('[data-ie-guidance] .ie-guidance-recommendations');if(!preview)return;
    preview.replaceChildren();if(recommendations)preview.append(recommendations.cloneNode(true));preview.hidden=!recommendations;
  }
  function paintGuidanceDisclosure(){
    const snapshot=guidance.snapshot(),stop=host?.querySelector('[data-ie-guidance-stop]'),status=host?.querySelector('[data-ie-guidance-compact]');
    if(stop){stop.hidden=!['loading','analyzing'].includes(snapshot.state);stop.disabled=snapshot.state==='loading';}
    if(status){status.textContent=['loading','analyzing'].includes(snapshot.state)?t('imageEditGuidance.'+snapshot.state):'';status.hidden=!status.textContent;}
  }
  function paintActions() { const slot = host?.querySelector('[data-ie-actions]'); if (slot) slot.innerHTML = actions();paintResults(); }
  function paintGuidance() {
    const slot = host?.querySelector('[data-ie-guidance]'); if (!slot) return;
    const controls = host.querySelector('.ie-settings-scroll'), scrollTop = controls?.scrollTop || 0;
    const help=host.querySelector('[data-ie-guidance-help]'),openDialogs=[slot,help].filter(Boolean).flatMap(node=>[...node.querySelectorAll('dialog[open]')]).map(dialog=>dialog.dataset.ieDialog);
    captureDisclosures(); slot.innerHTML = guidance.markup(); if(help)help.innerHTML=guidance.helpMarkup(); paintGuidanceDisclosure(); paintIdeaPreview();restoreDisclosures();for(const name of openDialogs)openSettings(name);
    if (controls) controls.scrollTop = scrollTop;
    const state=guidance.snapshot().state,finished=lastGuidanceState==='analyzing'&&state!=='analyzing';lastGuidanceState=state;
    if(finished&&!busy&&state!=='idle')void refreshPreparationStatus();
  }
  function paintControls() {
    if (!host) return;
    const slot = host.querySelector('[data-ie-controls]'),scrollHost=host.querySelector('.ie-settings-scroll'),scrollTop=scrollHost?.scrollTop||0,openDialogs=[...host.querySelectorAll('dialog[open]')].map(dialog=>dialog.dataset.ieDialog);
    captureDisclosures();
    if (slot) slot.innerHTML = (!moss()&&catalog?.editing?.mossReferenceEdit?`<div class="ie-control-actions">${button('engine','mossChoice',disabled(),'data-value="moss-reference-edit"')}</div>`:'')+controls()+(moss()&&(mossSettings||mossSettingsInvalid)?`<p class="muted small">${tr(mossSettingsInvalid?'mossSettingsInvalid':'mossPinnedSettings')}</p>${button('moss-current-models','mossUseCurrentModels',disabled()||!mossAvailable())}`:'');
    if(moss()&&slot?.querySelector('[data-ie-field="replacementPrompt"]'))slot.querySelector('[data-ie-field="replacementPrompt"]').maxLength=8000;
    const mossStatus=slot?.querySelector('[data-ie-moss-status]'),mossReason=catalog?.editing?.mossReferenceEdit?.reasonCode;
    if(mossStatus&&['moss_update_required','moss_components_missing','moss_components_ambiguous','moss_model_incompatible','moss_edit_lora_missing','moss_edit_lora_ambiguous'].includes(mossReason))mossStatus.textContent=tr(mossReason);
    compactControls(slot);
    if(!source)for(const input of slot.querySelectorAll('input,textarea,select'))input.disabled=true;
    referenceAssets.update({environmentId,sourceId:source?.id,blocked:disabled()||operation==='remove'||moss()||guided()});
    if(!environmentId)slot.insertAdjacentHTML('afterbegin',`<div class="ie-environment-notice"><p class="ie-help">${tr('environmentMissing')}</p>${button('launcher','launcher')}</div>`);
    restoreDisclosures();if(scrollHost)scrollHost.scrollTop=scrollTop;for(const name of openDialogs)openSettings(name);
    const hint=host.querySelector('.ie-canvas-heading small');if(hint){hint.hidden=guided()||moss();hint.textContent=tr('canvasHelp');}
    paintActions(); paintStatus();
  }
  function comparisonControls() {
    if(!candidate&&!comparisonResults.length)return '';
    return `<section class="ie-edit-options ie-engine-comparison" data-ie-comparison>${comparisonResults.map((row,index)=>row.result.id===candidate?.id?'':`<button type="button" class="ie-result-card ie-comparison-card" data-ie-action="comparison-result" data-value="${index}" title="${esc(row.instruction)}" ${busy||job||uncertain?'disabled':''}><img src="${esc(row.result.url)}" alt=""><span><strong>${tr('savedTake',{number:index+1})}</strong><small>${esc(row.draft?.engine||row.engine)}${Number.isSafeInteger(row.draft?.seed)?' · '+esc(tr('seed'))+' '+row.draft.seed:''}</small><small>${esc(row.instruction)}</small></span></button>`).join('')}${candidate?`<button type="button" class="ie-engine-compare-action" data-ie-action="try-engine" title="${esc(tr('engineComparisonHelp'))}" ${busy||job||uncertain?'disabled':''}><img class="icon" src="/public/icons/layers.svg" alt="" aria-hidden="true"><span>${tr('engineComparison')}</span><img class="icon" src="/public/icons/chevron-right.svg" alt="" aria-hidden="true"></button>`:''}</section>`;
  }
  function preserveComparisonCandidate() {
    if(!candidate||comparisonResults.some(row=>row.result.id===candidate.id))return;
    comparisonResults.push({sourceId:source.id,result:copy(candidate),engine,instruction:replacementPrompt,mossSettings:copy(mossSettings),draft:candidateDraft||restoreImageEditorDraft({...exportState(),candidateDraft:null,comparisonResults:[],job:null})});
    comparisonResults=comparisonResults.slice(-8);
  }
  function retainResolvedSettings(settings) {
    if(!settings)return;
    if(Number.isSafeInteger(settings.seed))seed=settings.seed;
    if(Number.isSafeInteger(settings.steps))steps=settings.steps;
    if(moss()&&/^[a-f0-9]{64}$/.test(settings.sourceDigest))sourceDigest=settings.sourceDigest;
    if(moss()&&settings.mossSettings){mossSettings=restoreMossSettings(settings.mossSettings);mossSettingsInvalid=!mossSettings;}
  }
  function paintPreparation() {
    const slot = host?.querySelector('[data-ie-prompt-assistance]'); if (!slot) return;
    const controls = host.querySelector('.ie-settings-scroll'),scrollTop=controls?.scrollTop||0,openDialog=slot.querySelector('dialog[open]')?.dataset.ieDialog;
    captureDisclosures();
    slot.innerHTML = imageEditPromptAssistance({ context: instructionContext(), status: preparationStatus, prepared, accepted: preparedAccepted, manualReplacementPrompt, manualScenePrompt, busy: disabled() || guideActivity() || !source || !environmentId, canDrainGuidance:guidance.snapshot().state==='analyzing', tr, esc });
    restoreDisclosures();if(controls)controls.scrollTop=scrollTop;if(openDialog)openSettings(openDialog);
  }
  function paintStatus() {
    if (!host) return;
    paintNextSteps();
    paintResultSummary();
    const slot=host.querySelector('[data-ie-status]'),node=job?.progress?.node||{},percent=Number.isFinite(job?.progress?.percent)?Math.min(100,Math.max(0,job.progress.percent)):null;
    const markup=`${error?`<p class="ie-error" role="alert">${esc(error)}</p>${job?.promptId&&!busy?button('check-job','checkJob'):''}`:''}${uncertain?`<p class="ie-error">${tr('uncertain')}</p>${button('workspace','checkComfy')}${button('resume','resume')}`:''}`;
    if(slot.innerHTML!==markup)slot.innerHTML=markup;
    const busyKey=busy==='loading'?'loading':busy==='uploading'?'uploading':busy==='segmenting'?'selecting':busy==='preparing'?'preparingEnglish':busy==='checking-resources'?'checkingResources':busy==='releasing-models'?'releasingModels':guided()?'guidedGenerating':'generating';
    const observed=Number.isFinite(node.value)&&Number.isFinite(node.max)&&node.max>0;
    const start=Date.parse(job?.startedAt||job?.createdAt),end=Date.parse(job?.finishedAt)||Date.now();
    host.querySelector('.ie-workspace').dataset.ieReviewing=String(Boolean(candidate));
    paintComposerExecution(host.querySelector('[data-ie-execution]'),{state:catalog?.action==='openLauncher'?'disconnected':error||uncertain?'failed':busy?job?.status||'running':guideBusy?'running':candidate?'complete':canGenerate()?'ready':'blocked',active:Boolean(busy||guideBusy),title:busy?tr(busyKey):guideBusy?tr('guideExtracting'):candidate?tr('review'):catalog?.action==='openLauncher'?tr('editingMissing'):tr(guided()?'generateFromGuide':'generate'),detail:!candidate&&generationBlocker()?tr(generationBlocker()):'',value:observed?node.value:percent,max:observed?node.max:percent===null?null:100,elapsedMs:Number.isFinite(start)?Math.max(0,end-start):null,progressLabel:tr('progress')});
    let cancel=host.querySelector('[data-ie-action="cancel"]');if(job?.promptId&&!cancel){host.querySelector('.ie-dock-recovery')?.insertAdjacentHTML('beforeend',button('cancel','cancel',checking));cancel=host.querySelector('[data-ie-action="cancel"]');}if(cancel){if(!job?.promptId)cancel.remove();else cancel.disabled=checking;}
    for(const control of host.querySelectorAll('[data-ie-action=cancel-guide],[data-ie-action=check-guide]'))control.disabled=guideChecking;
    const badge = host.querySelector('[data-ie-view-label]'); if (badge) badge.textContent = candidate && !compare ? tr('result') : tr('original');
    const title = host.querySelector('[data-ie-source-name]'); if (title) title.textContent = source ? `${source.name || tr('image')} · ${source.width} × ${source.height}` : tr('loading');
    onStateChange(getSessionState());
  }
  function paintRegionLayout(){
    if(!host)return;
    const layout=host.querySelector('.ie-layout');
    for(const region of host.querySelectorAll('[data-ie-region]')){
      const name=region.dataset.ieRegion;region.dataset.collapsed='false';
      region.querySelector('[data-ie-region-content]').hidden=false;

      layout.style.setProperty(`--ie-${name}-track`,name==='canvas'?'minmax(0,1fr)':'var(--ie-settings-width,400px)');
    }
    splitters?.refresh();
  }
  function shell() {
    return `<section class="ie-workspace edit-workbench"><div class="edit-workbench-body"><div class="edit-workbench-panel"><header class="ie-header"><div><h2>${tr('title')}</h2><p data-ie-source-name class="muted small"></p></div></header><div class="ie-layout"><section class="ie-canvas-panel" data-ie-region="canvas"><div id="ie-canvas-content" class="ie-canvas-body" data-ie-region-content><div class="ie-canvas-heading composer-panel-header"><span data-ie-view-label title="${esc(tr('canvasHelp'))}">${tr('original')}</span><div class="ie-canvas-views" data-ie-canvas-views></div></div><div class="ie-viewport"><div class="ie-stage" data-ie-stage hidden><img data-ie-image alt="${tr('image')}"><canvas data-ie-canvas aria-label="${tr('canvasLabel')}" tabindex="0"></canvas><canvas data-ie-footprint aria-hidden="true" hidden></canvas><div data-ie-context class="ie-context-outline" aria-hidden="true" hidden></div><div class="ie-points" data-ie-points></div></div><div data-ie-empty class="ie-empty-source"><h2>${tr('addImage')}</h2><p>${tr('sourceFirst')}</p><div class="ie-empty-actions">${button('add-assets','chooseFromAssets')}${button('add-file','browseFiles')}</div></div></div></div></section><div class="composer-region-divider panel-resize-gap"><div class="composer-region-resize" data-ie-resize role="separator" tabindex="0" aria-orientation="vertical" aria-label="${esc(tr('resizeSettings'))}" aria-controls="ie-settings-content"></div></div><aside class="ie-settings" data-ie-region="settings"><div class="ie-settings-scroll"><div id="ie-settings-content" class="ie-controls" data-ie-controls data-ie-region-content></div></div><div class="ie-dock-setup" data-ie-dock-setup></div>${renderComposerExecution({label:tr('generate'),attributes:'data-ie-execution',detailAttributes:'data-ie-blocker',className:'ie-action-footer ie-generation-dock',statusNotices:'<div class="ie-status" data-ie-status></div>',actions:'<div class="ie-dock-actions" data-ie-actions></div>'})}</aside><aside class="ie-results"><header class="ie-results-heading"><h3>${tr('result')}</h3><span data-ie-work-save></span></header><div class="ie-results-list" data-ie-results-list></div><div class="ie-result-actions" data-ie-result-actions></div></aside></div></div></div></section>`;
  }
  function ensureCanvas() {
    if (!host || !source) return;
    const canvas = host.querySelector('[data-ie-canvas]');
    if (!maskCanvas) maskCanvas = document.createElement('canvas');
    const resized = canvas.width !== source.width || canvas.height !== source.height;
    if (resized) { canvas.width = source.width; canvas.height = source.height; }
    if (maskCanvas.width !== source.width || maskCanvas.height !== source.height) { maskCanvas.width = source.width; maskCanvas.height = source.height; clearMask(); }
    else if (resized && hasMask) drawOverlay();
  }
  function invalidateGuide() { guideRevision++;guide=null;guideError='';host?.querySelector('.ie-guide-preview')?.remove(); }
  function invalidateRegionPreview() {
    regionRevision++;regionPreview=null;regionBusy=false;regionError='';
    const footprint=host?.querySelector('[data-ie-footprint]');if(footprint){footprint.hidden=true;footprint.getContext('2d').clearRect(0,0,footprint.width,footprint.height);}
    const outline=host?.querySelector('[data-ie-context]');if(outline)outline.hidden=true;
  }
  function resetEditOptions() {
    generationMode='masked';generationPrompt='';guideMode='canny';
    invalidateGuide();clearTimeout(guideTimer);guideJob=null;guideBusy=false;guideChecking=false;guideEnabled=false;lowThreshold=.1;highThreshold=.2;controlStrength=1;
    maskExpansion=3;feather=1;contextPadding=null;steps=null;seed=null;invalidateRegionPreview();
  }
  async function pollGuide() {
    if(guideChecking||!host||!guideJob?.promptId)return;
    const own=epoch,id=guideJob.promptId,requested={...guideJob};guideChecking=true;
    try {
      const data=await request('/jobs/'+encodeURIComponent(id));
      if(!isCurrent(own)||guideJob?.promptId!==id)return;
      const next=data.job||data;guideJob={...requested,status:next.status};
      if(running(next)||next.status==='complete'&&next.outputsFinalized===false){guideTimer=setTimeout(()=>{void pollGuide();},pollMs);guideTimer.unref?.();paintStatus();}
      else {
        guideBusy=false;guideJob=null;
        if(['complete','completed'].includes(next.status)) {
          const row=next.guide,url=`${base()}/image/edit/guides/${encodeURIComponent(row?.id||'')}/file`;
          const mode=requested.mode||'canny';
          if(!row?.id||!safeUrl(row.url)||row.url!==url||row.sourceId!==requested.sourceId||row.width!==source?.width||row.height!==source?.height||row.mode!==mode||mode==='canny'&&(row.lowThreshold!==requested.lowThreshold||row.highThreshold!==requested.highThreshold))throw new Error(tr('guideResponseInvalid'));
          if(source?.id===requested.sourceId&&guideMode===mode&&(mode!=='canny'||lowThreshold===requested.lowThreshold&&highThreshold===requested.highThreshold)){guide={...row,url};guideError='';}else{guide=null;guideError=tr('guideChanged');}
        }else guideError=next.error?imageEditErrorMessage(next.error,tr)||String(next.error):tr(next.status==='canceled'?'canceled':'guideFailed');
        paintControls();
      }
    }catch(issue){if(isCurrent(own)&&(!guideJob||guideJob.promptId===id)&&issue.name!=='AbortError'){guide=null;guideBusy=false;guideError=issue.message;paintControls();}}
    finally{if(isCurrent(own)){guideChecking=false;paintStatus();}}
  }
  async function extractGuide() {
    if(disabled()||guideBusy||guideJob||!source||engine!=='native-inpaint'||!guided()&&operation==='remove'||!guideAvailable()||!validThresholds())return;
    const own=epoch,mode=guideMode,requested={sourceId:source.id,...(mode==='canny'?{lowThreshold,highThreshold}:{mode})},revision=++guideRevision;
    guide=null;guideBusy=true;guideError='';paintControls();
    try {
      await guidance.stopForGeneration();
      await drainRetiredGuides();
      if(!isCurrent(own)||source?.id!==requested.sourceId||revision!==guideRevision)return;
      const env=environmentId;
      const admission=(async()=>{
        const data=await guideRequest(env,'/guide',requested),id=data.promptId||data.job?.promptId;
        if(!isCurrent(own)||source?.id!==requested.sourceId){if(id)await retireGuide(env,id);return null;}
        return data;
      })();
      guideAdmissions.add(admission);
      let data;try{data=await admission;}finally{guideAdmissions.delete(admission);if(isCurrent(own))guideBusy=Boolean(data);else if(guideRevision===revision&&!guideJob)guideBusy=false;if(host)paintControls();}
      if(!data)return;
      const id=data.promptId||data.job?.promptId;
      if(!isCurrent(own)||source?.id!==requested.sourceId)return;
      if(data.guide){acceptImmediateGuide(data.guide,requested,mode,revision);return;}
      if(!id)throw new Error(tr('guideResponseInvalid'));
      guideJob={promptId:id,status:data.job?.status||'queued',...requested,mode};
      // The job remains owned if thresholds change while it is queued. Its
      // completed map is only accepted for the exact settings now displayed.
      if(revision!==guideRevision)guide=null;
      paintControls();await pollGuide();
    }catch(issue){if(isCurrent(own)&&source?.id===requested.sourceId&&issue.name!=='AbortError'){guideBusy=false;guideError=issue.message;paintControls();}}
  }
  async function guideRequest(env,suffix,body) {
    if(body!==undefined&&suffix==='/guide')body=composerExecutionRequest({executionBinding},body);
    return appRequest(`/api/comfy/environments/${encodeURIComponent(env)}${suffix==='/cancel'?suffix:'/image/edit'+suffix}`,{body,fetcher,fallback:tr('requestError'),describe:data=>imageEditErrorMessage(data?.error,tr)});
  }
  function retireGuide(env,id) {
    const key=env+':'+id,row=guideRetirements.get(key)||{env,id,task:null};if(row.task)return row.task;guideRetirements.set(key,row);
    const task=(async()=>{
      await guideRequest(env,'/cancel',{promptId:id});
      for(let n=0;n<40;n++){const result=await guideRequest(env,'/jobs/'+encodeURIComponent(id)),job=result.job||result;if(!running(job)){guideRetirements.delete(key);return;}await new Promise(resolve=>setTimeout(resolve,150));}
      throw new Error(tr('guideRetiring'));
    })();row.task=task;task.finally(()=>{row.task=null;if(host)paintControls();}).catch(()=>{});return task;
  }
  async function drainRetiredGuides() {
    await Promise.all([...guideAdmissions]);
    await Promise.all([...guideRetirements.values()].map(row=>retireGuide(row.env,row.id)));
  }
  function acceptImmediateGuide(row,requested,mode,revision) {
    const url=`${base()}/image/edit/guides/${encodeURIComponent(row?.id||'')}/file`;
    if(!row?.id||row.url!==url||!safeUrl(row.url)||row.sourceId!==requested.sourceId||row.mode!==mode||row.width!==source?.width||row.height!==source?.height||mode==='canny'&&(row.lowThreshold!==lowThreshold||row.highThreshold!==highThreshold))throw new Error(tr('guideResponseInvalid'));
    if(revision!==guideRevision||source?.id!==requested.sourceId||guideMode!==mode)return;
    guide={...row,url};guideBusy=false;guideError='';paintControls();
  }
  async function uploadGuide(file) {
    if(!file||disabled()||guideBusy||guideJob||!source||!guideCapability()?.importAvailable||!guided()&&operation==='remove')return;
    if(!['image/png','image/jpeg','image/webp','image/avif'].includes(file.type)||!Number.isFinite(file.size)||file.size<=0||file.size>10*1024*1024){guideError=tr('referenceFileError');paintControls();return;}
    const own=epoch,revision=++guideRevision,sourceId=source.id,mode=guideMode,signal=controller.signal;
    guide=null;guideBusy=true;guideError='';paintControls();
    try{
      await guidance.stopForGeneration();
      await drainRetiredGuides();
      if(!isCurrent(own)||source?.id!==sourceId||revision!==guideRevision)return;
      const imageDataUrl=await new Promise((resolve,reject)=>{
        const reader=new host.ownerDocument.defaultView.FileReader(),abort=()=>{reader.abort();reject(new DOMException('Image editor changed.','AbortError'));};
        const settle=fn=>{signal.removeEventListener('abort',abort);fn();};reader.onload=()=>settle(()=>resolve(reader.result));reader.onerror=()=>settle(()=>reject(new Error(tr('referenceReadError'))));reader.onabort=()=>settle(()=>reject(new DOMException('Image editor changed.','AbortError')));signal.addEventListener('abort',abort,{once:true});reader.readAsDataURL(file);
      });
      if(!isCurrent(own)||source?.id!==sourceId||revision!==guideRevision)return;
      const imported=await request('/sources',{imageDataUrl,name:file.name}),row=imported.source||imported;
      if(!row?.id||!safeUrl(row.url))throw new Error(tr('sourceError'));
      const requested={sourceId,mode,guideSourceId:row.id,...(mode==='canny'?{lowThreshold,highThreshold}:{})},data=await request('/guide',requested);
      acceptImmediateGuide(data.guide,requested,mode,revision);
    }catch(issue){if(isCurrent(own)&&source?.id===sourceId&&issue.name!=='AbortError'){guideBusy=false;guideError=issue.message;paintControls();}}
  }
  async function previewRegion() {
    if(disabled()||!source||!hasMask||!validSettings()||regionBusy)return;
    const own=epoch,revision=++regionRevision,sourceId=source.id,selectionRevision=maskRevision;
    const settings={operation,maskExpansion,feather,contextPadding},same=()=>isCurrent(own)&&source?.id===sourceId&&selectionRevision===maskRevision&&revision===regionRevision&&Object.entries(settings).every(([key,value])=>({operation,maskExpansion,feather,contextPadding})[key]===value);
    regionBusy=true;regionError='';paintControls();
    try {
      const data=await request('/region-preview',{sourceId,maskDataUrl:maskCanvas.toDataURL('image/png'),...settings});
      if(!same())return;
      const row=data.mask,crop=data.crop;
      if(data.sourceId!==sourceId||!row?.id||row.url!==`${base()}/image/edit/masks/${encodeURIComponent(row.id)}/file`||row.width!==source.width||row.height!==source.height||!crop||!['x','y','width','height'].every(key=>Number.isInteger(crop[key]))||crop.x<0||crop.y<0||crop.width<1||crop.height<1||crop.x+crop.width>source.width||crop.y+crop.height>source.height||!Object.entries(settings).filter(([key])=>key!=='operation').every(([key,value])=>data.controls?.[key]===value))throw new Error(tr('regionResponseInvalid'));
      const image=await loadBitmap(row.url);if(!same())return;
      const canvas=host.querySelector('[data-ie-footprint]');canvas.width=source.width;canvas.height=source.height;
      const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
      for(let i=0;i<pixels.data.length;i+=4){const alpha=pixels.data[i];pixels.data[i]=245;pixels.data[i+1]=187;pixels.data[i+2]=91;pixels.data[i+3]=Math.round(alpha*.42);}
      ctx.putImageData(pixels,0,0);canvas.hidden=Boolean(candidate);
      const outline=host.querySelector('[data-ie-context]');outline.style.left=`${crop.x/source.width*100}%`;outline.style.top=`${crop.y/source.height*100}%`;outline.style.width=`${crop.width/source.width*100}%`;outline.style.height=`${crop.height/source.height*100}%`;outline.hidden=Boolean(candidate);
      regionPreview={...data};
    }catch(issue){if(same()&&issue.name!=='AbortError')regionError=issue.message;}
    finally{if(same()){regionBusy=false;paintControls();}}
  }
  function drawOverlay() {
    const pixels=maskCanvas.getContext('2d').getImageData(0,0,source.width,source.height),overlay=host.querySelector('[data-ie-canvas]').getContext('2d');
    let selected=false;wholeImage=true;
    for(let i=0;i<pixels.data.length;i+=4){const alpha=pixels.data[i];if(alpha>0)selected=true;if(alpha!==255)wholeImage=false;pixels.data[i]=63;pixels.data[i+1]=214;pixels.data[i+2]=188;pixels.data[i+3]=Math.round(alpha*.46);}
    overlay.putImageData(pixels,0,0);return selected;
  }
  function clearMask() {
    invalidateRegionPreview();
    const ctx = maskCanvas?.getContext('2d');
    if (ctx) { ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, maskCanvas.width, maskCanvas.height); }
    const canvas = host?.querySelector('[data-ie-canvas]'); canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    maskRevision++; hasMask = false; wholeImage = false; maskId = ''; points = [];
  }
  function paintPoints() {
    const slot = host?.querySelector('[data-ie-points]');
    if (slot) slot.innerHTML = source && !candidate && !guided() && !moss() ? points.map(point => `<span class="ie-point ${point.label ? 'include' : 'exclude'}" style="left:${point.x / source.width * 100}%;top:${point.y / source.height * 100}%" aria-hidden="true">${point.label ? '+' : '−'}</span>`).join('') : '';
  }
  function paintSource() {
    if (!host) return;
    const stage = host.querySelector('[data-ie-stage]'), empty = host.querySelector('[data-ie-empty]');
    stage.hidden = !source; empty.hidden = Boolean(source);
    if (source) {
      stage.style.setProperty('--ie-ratio', source.width / source.height);
      const image = host.querySelector('[data-ie-image]'), url = candidate && !compare ? candidate.url : source.url;
      if (image.getAttribute('src') !== url) image.src = url;
      ensureCanvas(); host.querySelector('[data-ie-canvas]').hidden = Boolean(candidate||guided()||moss());
      host.querySelector('[data-ie-footprint]').hidden=Boolean(candidate||!regionPreview);host.querySelector('[data-ie-context]').hidden=Boolean(candidate||!regionPreview);
    }
    paintPoints(); paintStatus();
  }
  function rememberMask() {
    history.push({ data: maskCanvas?.toDataURL('image/png'), points: points.map(p => ({...p})), maskId, hasMask });
    if (history.length > 12) history.shift();
  }
  async function setMask(url, nextId = '', restore = null, preservePreparation = false) {
    if(!preservePreparation)invalidatePreparation(true);
    invalidateRegionPreview();
    const own = epoch, revision = ++maskRevision, sourceId = source?.id;
    const image = await loadBitmap(url);
    if (!isCurrent(own) || revision !== maskRevision || source?.id !== sourceId) return false;
    ensureCanvas();
    const ctx = maskCanvas.getContext('2d'); ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#000'; ctx.fillRect(0,0,source.width,source.height); ctx.drawImage(image,0,0,source.width,source.height);
    const selected=drawOverlay();hasMask = restore ? restore.hasMask : selected; maskId = nextId;
    if (restore) points = restore.points;
    paintPoints(); paintControls(); return true;
  }
  function changeSource(next) {
    comparisonResults=[];candidateDraft=null;sourceDigest='';
    if (!next?.id || !safeUrl(next.url) || !Number.isInteger(next.width) || !Number.isInteger(next.height) || next.width <= 0 || next.height <= 0) throw new Error(tr('sourceError'));
    source = { ...next, environmentId:next.environmentId||environmentId, url: safeUrl(next.url) }; candidate = null; compare = false; history = []; points = []; maskId = ''; maskRevision++; hasMask = false;
    invalidatePreparation(true);invalidateGuide();clearTimeout(guideTimer);guideJob=null;guideBusy=false;guideChecking=false;invalidateRegionPreview();
    selectionBefore=null;jobPoints=[];
    maskCanvas = null; paintSource(); clearMask(); paintControls();
  }
  async function pollJob() {
    if (checking || !host || !job?.promptId) return;
    const own = epoch, id = job.promptId; checking = true;
    try {
      const response = await request('/jobs/' + encodeURIComponent(id));
      if (!isCurrent(own) || job?.promptId !== id) return;
      job = response.job || response;
      if (!job.promptId) job.promptId = id;
      if (running(job) || job.status === 'complete' && job.outputsFinalized === false) { paintStatus(); timer = setTimeout(() => { void pollJob(); }, pollMs); timer.unref?.(); }
      else if (job.status === 'complete' || job.status === 'completed') {
        if (jobKind === 'segment') {
          if (!job.mask?.id || !safeUrl(job.mask.url) || job.mask.width !== source.width || job.mask.height !== source.height) throw new Error(tr('maskError'));
          if(!await setMask(job.mask.url, job.mask.id) || !isCurrent(own) || job?.promptId !== id)return;
          points=jobPoints;selectionBefore=null;paintPoints();
        } else {
          if (!job.result?.id || !safeUrl(job.result.url) || job.result.width !== source.width || job.result.height !== source.height) throw new Error(tr('sourceError'));
          candidate = { ...job.result, environmentId }; compare = false;
          retainResolvedSettings(job.settings);
          candidateDraft=restoreImageEditorDraft({...exportState(),candidateDraft:null,comparisonResults:[],job:null});
        }
        if (!isCurrent(own) || job?.promptId !== id) return;
        busy = ''; error = ''; job = null; paintSource(); paintControls();
      } else { busy = ''; error = job.error || tr(job.status === 'canceled' ? 'canceled' : 'failed'); if(selectionBefore&&history.at(-1)===selectionBefore)history.pop();selectionBefore=null;job = null; paintControls(); }
    } catch (issue) { if (isCurrent(own) && issue.name !== 'AbortError') { busy = ''; error = issue.message; paintControls(); } }
    finally { if (isCurrent(own)) {checking = false;paintStatus();} }
  }
  async function submitJob(kind, body) {
    if (busy || uncertain) return;
    const own = epoch; busy = kind === 'segment' ? 'segmenting' : 'generating'; error = ''; candidate = null; compare = false; jobKind = kind;if(kind==='segment')jobPoints=body.points;paintSource(); paintControls();
    try {
      await guidance.stopForGeneration();
      await drainRetiredGuides();
      if(!isCurrent(own)||source?.id!==body.sourceId)return;
      const characterContext = kind === 'edit' ? getCharacterContext() : null;
      const data = await request(kind === 'segment' ? '/segment' : '/generate', { ...body, ...(characterContext ? { characterContext } : {}) });
      const id = data.promptId || data.prompt_id || data.job?.promptId;
      if (!id) throw new Error(tr('requestError'));
      if(kind==='edit')retainResolvedSettings(data.settings);
      job = { ...(data.job || {}), promptId: id, status: 'queued' }; await pollJob();
    } catch (issue) { if (isCurrent(own) && issue.name !== 'AbortError') { busy = ''; error = issue.message; uncertain = !issue.statusCode || issue.statusCode >= 500;if(selectionBefore&&history.at(-1)===selectionBefore)history.pop();selectionBefore=null;paintControls(); } }
  }
  async function generate() {
    if (!canGenerate()) return;
    const own=epoch,sourceId=source.id;busy='checking-resources';paintControls();
    try{await guidance.stopForGeneration();await drainRetiredGuides();}
    catch(issue){if(isCurrent(own)){busy='';error=issue.message;paintControls();}return;}
    if(!isCurrent(own)||source?.id!==sourceId)return;
    busy='';
    if (!canGenerate()) return;
    if(guided()&&prepared&&preparedAccepted&&(restoredPreparation||preparationExpired())){
      manualReplacementPrompt=prepared.prepared.replacementPrompt;manualScenePrompt='';
      if(!await prepareEnglish('manual',{accept:true}))return;
      if(!isCurrent(own)||source?.id!==sourceId||!canGenerate())return;
    }
    if(!guided()&&!moss()){
      const context=instructionContext(),needs=imageEditNeedsPreparation(context),manual=preparedEdited||Boolean(prepared&&(restoredPreparation||preparationExpired()))||!prepared&&Boolean(manualReplacementPrompt.trim()||manualScenePrompt.trim());
      const emptyRemoval=operation==='remove'&&!context.replacementPrompt&&!context.scenePrompt;
      if(manual || needs&&(!prepared||preparationExpired()) || emptyRemoval&&!prepared){
        if(manual&&prepared&&!preparedEdited){manualReplacementPrompt=prepared.prepared.replacementPrompt;manualScenePrompt=prepared.prepared.scenePrompt;}
        if(!await prepareEnglish(manual?'manual':'auto',{accept:true}))return;
      }else if(prepared&&!preparationExpired())preparedAccepted=true;
      if(!isCurrent(own)||source?.id!==sourceId||!canGenerate())return;
    }
    if (!await checkResources()) return;
    if (!canGenerate()) return;
    if(moss()){
      await submitJob('edit',{sourceId:source.id,generationMode:'whole-image',engine,operation,replacementPrompt:replacementPrompt.trim(),steps:steps??samplingDefaultSteps(),...(seed===null?{}:{seed}),...(sourceDigest?{sourceDigest}:{}),...(mossSettings?{mossSettings:copy(mossSettings)}:{})});return;
    }
    if(guided()){
      await submitJob('edit',{sourceId:source.id,generationMode:'guided',engine:'native-inpaint',operation:'modify',replacementPrompt:generationPrompt.trim(),structureGuide:{mode:guideMode,guideId:guide.id,...(guideMode==='canny'?{lowThreshold,highThreshold}:{})},controlStrength,steps:steps??40,...(seed===null?{}:{seed}),...(preparedAccepted&&prepared?.preparedId?{preparedId:prepared.preparedId}:{})});return;
    }
    const body = { sourceId: source.id, operation, engine, replacementPrompt: replacementPrompt.trim(),
      ...(scenePrompt.trim() ? {scenePrompt:scenePrompt.trim()} : {}), ...(operation !== 'remove' && reference ? {referenceSourceId:reference.id} : {}), ...(preparedAccepted && prepared?.preparedId ? { preparedId: prepared.preparedId } : {}),
      structureGuide:usesGuide()?{mode:guideMode,guideId:guide.id,...(guideMode==='canny'?{lowThreshold,highThreshold}:{})}:null,controlStrength:engine==='native-inpaint'?controlStrength:1,maskExpansion,feather,contextPadding,steps:steps??samplingDefaultSteps(),...(seed===null?{}:{seed}) };
    if (maskId) body.maskId = maskId; else body.maskDataUrl = maskCanvas.toDataURL('image/png');
    await submitJob('edit', body);
  }
  async function refreshPreparationStatus() {
    if (!environmentId || !source || moss()) return;
    const own = epoch;
    try { const data = await request('/prompt-assist/status'); if (!isCurrent(own)) return; preparationStatus = data; paintPreparation(); }
    catch (issue) { if (isCurrent(own) && issue.name !== 'AbortError') { preparationStatus = { available: false, reason: issue.message }; paintPreparation(); } }
  }
  async function prepareEnglish(mode = 'auto', {accept=false} = {}) {
    if (disabled()) return false;
    const own = epoch, context = preparationContext();
    if (!context.replacementPrompt && !context.scenePrompt && !(operation==='remove'&&context.sourceId)) return false;
    busy = 'preparing'; error = ''; prepared = null; preparedAccepted = false; paintControls();
    try {
      if(mode==='auto'){
        await guidance.stopForGeneration();
        await drainRetiredGuides();
        if(!isCurrent(own))return;
        preparationStatus=await request('/prompt-assist/status');
        if(!isCurrent(own))return;
        const defaultRemoval=context.operation==='remove'&&context.sourceId&&!context.replacementPrompt&&!context.scenePrompt;
        if(!defaultRemoval&&!preparationStatus.available&&!preparationStatus.vision?.available)throw new Error(imageEditErrorMessage({code:preparationStatus.code,message:preparationStatus.reason},tr)||preparationStatus.reason||tr('requestError'));
      }
      const data = await request('/prompt-assist/prepare', { ...context, mode, ...(mode === 'manual' ? { preparedReplacementPrompt: manualReplacementPrompt.trim(), preparedScenePrompt: guided()?'':manualScenePrompt.trim() } : {}) });
      if (!isCurrent(own)) return;
      if (!data.preparedId || typeof data.prepared?.replacementPrompt !== 'string' || typeof data.prepared?.scenePrompt !== 'string' || context.operation !== 'remove' && !data.prepared.replacementPrompt.trim()) throw new Error(tr('preparationInvalid'));
      prepared = data;preparedEdited=false;restoredPreparation=false;preparedAccepted=accept;
      return true;
    } catch (issue) { if (isCurrent(own) && issue.name !== 'AbortError') error = issue.message; }
    finally { if (isCurrent(own)) { busy = ''; paintControls(); } }
    return false;
  }
  async function checkResources() {
    if (!source || busy || uncertain || job) return false;
    const own = epoch; busy = 'checking-resources'; error = ''; paintControls();
    try {
      const data = await request('/resources', { engine });
      if (!isCurrent(own)) return false;
      if (typeof data.canGenerate !== 'boolean' || !Array.isArray(data.issues)) throw new Error(tr('memoryRequestError'));
      resourceAssessment = data; return data.canGenerate;
    } catch (issue) { if (isCurrent(own) && issue.name !== 'AbortError') error = issue.message; return false; }
    finally { if (isCurrent(own)) { busy = ''; paintControls(); } }
  }
  async function releaseModels() {
    if (!source || busy || uncertain || job) return;
    const own = epoch; busy = 'releasing-models'; error = ''; paintControls();
    try {
      await request('/memory/release', {}, true); if (!isCurrent(own)) return;
      // ComfyUI acknowledges the request before its loop unloads the models.
      // Take one delayed reading; navigation aborts both the wait and the I/O.
      await new Promise(resolve => {
        const signal = controller.signal;
        const finish = () => { clearTimeout(delay); signal.removeEventListener('abort', finish); resolve(); };
        const delay = setTimeout(finish, Math.min(1500, Math.max(0, releaseRefreshMs))); delay.unref?.();
        signal.addEventListener('abort', finish, { once: true });
        if (signal.aborted) finish();
      });
      if (!isCurrent(own)) return;
      busy = ''; await checkResources();
    }
    catch (issue) { if (isCurrent(own) && issue.name !== 'AbortError') error = issue.message; }
    finally { if (isCurrent(own)) { busy = ''; paintControls(); } }
  }
  async function uploadReference(file) {
    if (!file || disabled() || !source || operation === 'remove') return;
    if (!['image/png','image/jpeg','image/webp','image/avif'].includes(file.type) || !Number.isFinite(file.size) || file.size <= 0 || file.size > 10 * 1024 * 1024) {
      error=tr('referenceFileError');paintControls();return;
    }
    const own=epoch, revision=++referenceRevision, sourceId=source.id, ownController=controller;
    const current=()=>isCurrent(own)&&revision===referenceRevision&&source?.id===sourceId;
    busy='uploading';error='';paintControls();
    try {
      const imageDataUrl=await new Promise((resolve,reject)=>{
        const reader=new host.ownerDocument.defaultView.FileReader();
        const abort=()=>{reader.abort();reject(new DOMException('Image editor changed.','AbortError'));};
        const settle=callback=>{ownController.signal.removeEventListener('abort',abort);callback();};
        reader.onload=()=>settle(()=>resolve(reader.result));
        reader.onerror=()=>settle(()=>reject(new Error(tr('referenceReadError'))));
        reader.onabort=()=>settle(()=>reject(new DOMException('Image editor changed.','AbortError')));
        ownController.signal.addEventListener('abort',abort,{once:true});reader.readAsDataURL(file);
      });
      if(!current())return;
      const data=await request('/sources',{imageDataUrl,name:file.name});
      if(!current())return;
      const next=data.source||data;
      if(typeof next?.id!=='string'||!next.id||!safeUrl(next.url)||next.url!==`${base()}/image/edit/sources/${encodeURIComponent(next.id)}/file`||!Number.isInteger(next.width)||!Number.isInteger(next.height)||next.width<=0||next.height<=0)throw new Error(tr('sourceError'));
      reference={...next,url:safeUrl(next.url)};invalidatePreparation(true);
      const detail = host.querySelector('[data-ie-disclosure="reference"]'); if (detail) detail.open = true;
    } catch(issue) { if(current()&&issue.name!=='AbortError')error=issue.message; }
    finally { if(current()){busy='';paintControls();} }
  }
  function brush(point, from = point) {
    invalidatePreparation(true);
    invalidateRegionPreview();
    const raw = maskCanvas.getContext('2d'), canvas = host.querySelector('[data-ie-canvas]'), overlay = canvas.getContext('2d');
    for (const [ctx, rawMask] of [[raw,true],[overlay,false]]) {
      ctx.globalCompositeOperation = !rawMask && tool === 'erase' ? 'destination-out' : 'source-over';
      ctx.strokeStyle = rawMask ? tool === 'erase' ? '#000' : '#fff' : 'rgba(63,214,188,.46)'; ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = brushSize; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(from.x,from.y);ctx.lineTo(point.x,point.y);ctx.stroke();
      ctx.beginPath();ctx.arc(point.x,point.y,brushSize/2,0,Math.PI*2);ctx.fill();
    }
    maskRevision++; maskId=''; points=[]; if (tool === 'paint') hasMask=true; paintPoints();
  }
  function pointerDown(event) {
    if (event.button !== undefined && event.button !== 0 || disabled() || guided() || moss() || !source) return;
    const canvas=host.querySelector('[data-ie-canvas]'), point=imageEditorPoint(event,canvas.getBoundingClientRect(),source); if(!point)return;
    event.preventDefault();
    if (tool === 'include' || tool === 'exclude') {
      if(!catalog?.selection?.available)return;
      if(tool==='exclude'&&!points.some(p=>p.label===1)){error=tr('includeFirst');paintStatus();return;}
      if(points.length>=64){error=tr('pointLimit');paintStatus();return;}
      rememberMask();selectionBefore=history.at(-1);
      void submitJob('segment',{sourceId:source.id,points:[...points.map(p=>({...p})),{...point,label:tool==='include'?1:0}]});
    } else {
      rememberMask(); drawing={id:event.pointerId,point};canvas.setPointerCapture?.(event.pointerId);brush(point);
    }
  }
  function pointerMove(event) {
    if(!drawing||drawing.id!==event.pointerId||disabled())return;
    const canvas=host.querySelector('[data-ie-canvas]'),point=imageEditorPoint(event,canvas.getBoundingClientRect(),source);if(!point)return;
    brush(point,drawing.point);drawing.point=point;
  }
  function pointerUp(event) {
    if(!drawing||drawing.id!==event.pointerId)return;
    host.querySelector('[data-ie-canvas]').releasePointerCapture?.(event.pointerId);drawing=null;
    // Brush strokes can overlap while drawing. Rebuild the display from the
    // opaque selection once per stroke so its tint never obscures the image.
    hasMask=drawOverlay();
    paintControls();
  }
  // When the ComfyUI it makes with comes back on, read what it can do again.
  onEngineReady(id=>{if(host&&!catalog&&id===environmentId)void refreshCatalog();});
  async function refreshCatalog() {
    const own=epoch;
    useEngine('edit-image',environmentId);
    try { catalog=await request('/catalog');if(!isCurrent(own))return;resourceAssessment=catalogAssessment();if(!catalog.selection?.available&&['include','exclude'].includes(tool))tool='paint';error='';paintControls(); }
    // A ComfyUI that is off is said by the shared off line above the make button, not as this screen's error.
    catch(issue){if(isCurrent(own)&&issue.name!=='AbortError'){error=reportEngineError(environmentId,issue)?'':issue.message;paintControls();}}
  }
  async function action(name,value) {
    if(name==='close-dialog'){const dialogs=[...host.querySelectorAll('dialog[open]')],dialog=dialogs.find(row=>row.dataset.ieDialog===value)||dialogs.at(-1);dialog?.close();return;}
    if(name==='open-dialog'||name==='prompt-settings'||name==='memory-settings'){openSettings(name==='open-dialog'?value:name);return;}
    if(name==='editing-ideas'){openSettings('editing-ideas');return;}
    if(name==='focus-instruction'){host.querySelector('.ie-instruction')?.scrollIntoView({block:'nearest'});host.querySelector('.ie-instruction textarea')?.focus({preventScroll:true});return;}
    if(name==='reference-assets'&&!disabled()&&source&&!moss()&&!guided()&&operation!=='remove'){host.querySelector('[data-ie-dialog="reference-settings"]')?.close();referenceAssets.openAssets();return;}
    if(name==='back'){onBack();return;}
    if((name==='add-assets'||name==='add-file')&&!busy&&!job&&!uncertain){onAddSource(name==='add-assets'?'assets':'file');return;}
    if(name==='hub'){const selection=value==='selection';navigate('comfy',modelHubTarget({environmentId,bundleId:selection?'sam3-selection':moss()?'moss-image-edit':flux3()?'flux3-image-klein':engine==='native-inpaint'||guided()?'qwen-image-2.1-fun-union':'qwen-image-2.1',returnTo:'edit/image'}));return;}
    if(name==='launcher'){navigate('comfy','launcher');return;}
    if(name==='workspace'){navigate('comfy','workspace');return;}
    if(name==='resume'&&uncertain){uncertain=false;busy='';error='';paintControls();return;}
    if(name==='refresh'){await refreshCatalog();return;}
    if(name==='check-job'){error='';busy=jobKind==='segment'?'segmenting':'generating';await pollJob();return;}
    if(name==='cancel'&&job?.promptId){await request('/cancel',{promptId:job.promptId},true);clearTimeout(timer);await pollJob();return;}
    if(name==='cancel-guide'&&guideJob?.promptId){await request('/cancel',{promptId:guideJob.promptId},true);clearTimeout(guideTimer);await pollGuide();return;}
    if(name==='check-guide'&&guideJob?.promptId){guideError='';guideBusy=true;await pollGuide();return;}
    if(name==='cancel-guidance'){await guidance.cancel();return;}
    if(name==='view-source'||name==='view-result'){if(!source||name==='view-result'&&!candidate)return;compare=name==='view-source';paintSource();paintResults();return;}
    if(busy||uncertain||job)return;
    if(name==='analyze-guidance'){await guidance.analyze();return;}
    if(name==='refresh-guidance'){await guidance.refresh();return;}
    if(name==='guided-method'&&guidedAvailable()&&!guideBusy&&!guideJob){if(!guided())maskedEngine=moss()||flux3()?'reference-edit':engine;generationMode='guided';engine='native-inpaint';invalidatePreparation();invalidateRegionPreview();resourceAssessment=null;paintSource();paintControls();return;}
    if(name==='generation-mode'&&['masked','guided'].includes(value)){
      if(flux3())return;
      if(disabled()||guideBusy||guideJob||generationMode===value)return;
      if(value==='guided')maskedEngine=engine;
      generationMode=value;engine=guided()?'native-inpaint':maskedEngine;
      invalidatePreparation();invalidateRegionPreview();resourceAssessment=null;paintSource();paintControls();return;
    }
    if(name==='use-guidance'){
      if(flux3())return;
      if(disabled()||guideBusy||guideJob||!guidance.chooseMethod(value))return;
      const previousContext=JSON.stringify(instructionContext()),previousMode=generationMode;
      if(guideModes.includes(value)){
        if(guidedAvailable()){if(!guided())maskedEngine=engine;generationMode='guided';}else if(value!=='canny'||!nativeAvailable())return;
        engine='native-inpaint';if(!guided())operation='modify';guideEnabled=true;if(guideMode!==value){guideMode=value;invalidateGuide();}resourceAssessment=null;paintSource();
      }else if(['remove','modify','add'].includes(value)){
        if(guided())engine=maskedEngine;generationMode='masked';paintSource();
        operation=value;guideEnabled=false;
      }else return;
      if(previousMode!==generationMode||previousContext!==JSON.stringify(instructionContext())){invalidatePreparation();invalidateRegionPreview();}
      host.querySelector('[data-ie-dialog="editing-ideas"]')?.close();paintControls();focusMethodStep(value);return;
    }
    if(name==='refresh-preparation'){await refreshPreparationStatus();return;}
    if(name==='check-resources'){await checkResources();return;}
    if(name==='release-models'){await releaseModels();return;}
    if(name==='compare'){compare=!compare;paintSource();paintControls();return;}
    if(name==='try-engine'&&candidate){
      preserveComparisonCandidate();candidate=null;compare=false;paintSource();paintControls();return;
    }
    if(name==='comparison-result'&&comparisonResults[Number(value)]?.sourceId===source?.id){
      const row=comparisonResults[Number(value)];
      preserveComparisonCandidate();
      if(row.draft){await restoreState({...row.draft,candidate:row.result,candidateDraft:row.draft,comparisonResults:copy(comparisonResults),job:null,uncertain:false});return;}
      candidate=copy(row.result);engine=row.engine;mossSettings=copy(row.mossSettings);replacementPrompt=row.instruction;generationMode=moss()?'whole-image':'masked';compare=false;paintSource();paintControls();return;
    }
    if(name==='apply'&&candidate){const next=(candidate.environmentId||environmentId)===environmentId?candidate:await reusableSource(candidate);accepted.push(source);if(accepted.length>20)accepted.shift();changeSource(next);return;}
    if(name==='discard'){candidate=null;compare=false;paintSource();paintControls();return;}
    if(name==='retry'){preserveComparisonCandidate();candidate=null;compare=false;paintSource();paintControls();await generate();return;}
    if(name==='undo-accepted'&&accepted.length){const row=accepted.at(-1),next=(row.environmentId||environmentId)===environmentId?row:await reusableSource(row);accepted.pop();changeSource(next);return;}
    if(candidate)return;
    if(name==='moss-current-models'&&moss()){mossSettings=null;mossSettingsInvalid=false;paintControls();return;}
    if(name==='extract-guide'){await extractGuide();return;}
    if(name==='preview-region'){await previewRegion();return;}
    if(name==='reset-steps'){steps=null;paintControls();return;}
    if(name==='prepare-english'){await prepareEnglish();return;}
    if(name==='prepare-manual'){await prepareEnglish('manual');if(prepared&&!error){host.querySelector('dialog[open]')?.close();host.querySelector('[data-ie-prepared-preview]')?.scrollIntoView({block:'nearest'});}return;}
    if(name==='use-prepared'&&prepared){if(preparedEdited)await prepareEnglish('manual',{accept:true});else preparedAccepted=true;paintControls();return;}
    if(name==='tool'&&['include','exclude','paint','erase'].includes(value)){tool=value;paintControls();return;}
    if(name==='operation'&&['modify','add','remove'].includes(value)){if(operation!==value||guided()){invalidatePreparation();invalidateRegionPreview();}if(guided()){engine=maskedEngine;generationMode='masked';paintSource();}operation=value;paintControls();return;}
    if(name==='engine'&&editEngines.includes(value)&&(['flux3-reference-edit','moss-reference-edit'].includes(value)||(value==='reference-edit'?referenceAvailable():nativeAvailable()))){if(guideBusy||guideJob)return;if(engine!==value){invalidatePreparation();resourceAssessment=null;invalidateRegionPreview();}engine=value;generationMode=moss()?'whole-image':'masked';paintSource();paintControls();return;}
    if(name==='remove-reference'){referenceRevision++;reference=null;invalidatePreparation(true);paintControls();return;}
    if(name==='select-all'&&source){invalidatePreparation(true);invalidateRegionPreview();rememberMask();const ctx=maskCanvas.getContext('2d');ctx.globalCompositeOperation='source-over';ctx.fillStyle='#fff';ctx.fillRect(0,0,source.width,source.height);maskRevision++;maskId='';points=[];hasMask=drawOverlay();paintPoints();paintControls();return;}
    if(name==='clear'){invalidatePreparation(true);rememberMask();clearMask();paintPoints();paintControls();return;}
    if(name==='undo-selection'&&history.length){const previous=history.pop();if(previous.data)await setMask(previous.data,previous.maskId,previous);return;}
    if(name==='generate')await generate();
  }
  function editOptionInput(event) {
    const field=event.target.dataset.ieField,number=event.target.value===''?NaN:Number(event.target.value);
    if(event.target.disabled)return true;
    if(field==='guideEnabled'&&guideUsable()&&operation!=='remove'){guideEnabled=event.target.checked;paintControls();return true;}
    if(field==='contextAutomatic'){contextPadding=event.target.checked?null:128;invalidatePreparation(true);invalidateRegionPreview();paintControls();return true;}
    if(field==='seedRandom'){seed=event.target.checked?null:0;paintControls();return true;}
    if(['lowThreshold','highThreshold'].includes(field)){if(field==='lowThreshold')lowThreshold=number;else highThreshold=number;invalidateGuide();}
    else if(field==='controlStrength'||field==='controlStrengthRange'){controlStrength=number;for(const input of host.querySelectorAll('[data-ie-field="controlStrength"],[data-ie-field="controlStrengthRange"]'))if(input!==event.target)input.value=Number.isFinite(number)?String(number):'';}
    else if(['maskExpansion','feather','contextPadding'].includes(field)){if(field==='maskExpansion')maskExpansion=number;else if(field==='feather')feather=number;else contextPadding=number;invalidatePreparation(true);invalidateRegionPreview();}
    else if(field==='steps')steps=number;
    else if(field==='seed')seed=number;
    else return false;
    const guideStatus=host.querySelector('[data-ie-guide-status]');if(guideStatus)guideStatus.textContent=guideStatusText();
    const extraction=host.querySelector('[data-ie-action="extract-guide"]');if(extraction)extraction.disabled=disabled()||!guided()&&operation==='remove'||!guideAvailable()||!source||!validThresholds()||guideBusy||Boolean(guideJob);
    const regionStatus=host.querySelector('[data-ie-region-status]');if(regionStatus)regionStatus.textContent=regionPreview?tr('regionPreviewReady'):tr('regionPreviewHelp');
    const preview=host.querySelector('[data-ie-action="preview-region"]');if(preview)preview.disabled=disabled()||!source||!hasMask||!validSettings()||regionBusy;
    const reset=host.querySelector('[data-ie-action="reset-steps"]');if(reset)reset.disabled=disabled()||steps===null;
    paintActions();paintStatus();return true;
  }
  function unmount() { referencePickerMounted=false;referenceAssets.unmount();guidance.deactivate();if(['generating','segmenting'].includes(busy)&&!job){uncertain=true;busy='';}if(['loading','uploading','preparing','checking-resources','releasing-models'].includes(busy))busy='';referenceRevision++;epoch++;controller?.abort();splitters?.dispose();splitters=null;clearTimeout(timer);clearTimeout(guideTimer);guideChecking=false;guideBusy=Boolean(guideJob);regionBusy=false;regionPreview=null;drawing=null;checking=false;host=null; }
  function mount(element, { loading = false, restoring = false } = {}) {
    unmount();if(loading)busy='loading';host=element;controller=new AbortController();host.innerHTML=shell();const referenceHost=host.ownerDocument.createElement('div');referenceHost.hidden=true;host.querySelector('.ie-workspace').append(referenceHost);referenceAssets.mount(referenceHost);referencePickerMounted=true;const signal=controller.signal;
    splitters=bindComposerSplitters(host.querySelector('.ie-layout'),{key:'awiw.composer.image.edit.regions.v1',splitters:[{selector:'[data-ie-resize]',panel:'.ie-settings',variable:'--ie-settings-width',min:280,maxRatio:.7,direction:1,isCollapsed:()=>false}],onResize:()=>paintRegionLayout()});
    paintRegionLayout();
    host.addEventListener('click',event=>{const control=event.target.closest('[data-ie-action]');if(!control||control.disabled)return;const own=epoch;void action(control.dataset.ieAction,control.dataset.ieAction==='close-dialog'?control.closest('dialog')?.dataset.ieDialog:control.dataset.value).catch(issue=>{if(issue.name!=='AbortError'&&isCurrent(own)){error=issue.message;paintControls();}});},{signal});
    host.addEventListener('input',event=>{if(disabled()||editOptionInput(event))return;const field=event.target.dataset.ieField;if(['replacementPrompt','scenePrompt','generationPrompt'].includes(field)){if(field==='generationPrompt')generationPrompt=event.target.value;else if(field==='replacementPrompt')replacementPrompt=event.target.value;else scenePrompt=event.target.value;invalidatePreparation();paintPreparation();}if(['preparedReplacementPrompt','preparedScenePrompt'].includes(field)&&prepared){manualReplacementPrompt=prepared.prepared.replacementPrompt;manualScenePrompt=prepared.prepared.scenePrompt;if(field==='preparedReplacementPrompt')manualReplacementPrompt=event.target.value;else manualScenePrompt=event.target.value;prepared.prepared={replacementPrompt:manualReplacementPrompt,scenePrompt:manualScenePrompt};preparedEdited=true;preparedAccepted=false;}if(['manualReplacementPrompt','manualScenePrompt'].includes(field)){if(field==='manualReplacementPrompt')manualReplacementPrompt=event.target.value;else manualScenePrompt=event.target.value;prepared=null;preparedAccepted=false;preparedEdited=false;host.querySelector('[data-ie-prepared-preview]')?.remove();}if(['replacementPrompt','scenePrompt','generationPrompt','manualReplacementPrompt','manualScenePrompt','preparedReplacementPrompt','preparedScenePrompt'].includes(field)){host.querySelector('[data-ie-action=generate]').disabled=!canGenerate();host.querySelector('[data-ie-blocker]').textContent=generationBlocker()?tr(generationBlocker()):'';paintStatus();}if(field==='brushSize'){brushSize=Number(event.target.value);host.querySelector('[data-ie-brush-value]').textContent=brushSize;paintStatus();}},{signal});
    host.addEventListener('change',event=>{if(event.target.dataset.ieField==='editEngine')void action('engine',event.target.value);if(event.target.dataset.ieField==='referenceFile')void uploadReference(event.target.files?.[0]);if(event.target.dataset.ieField==='guideFile')void uploadGuide(event.target.files?.[0]);if(event.target.dataset.ieField==='guideMode'&&!disabled()&&!guideBusy&&!guideJob&&guideModes.includes(event.target.value)){guideMode=event.target.value;invalidateGuide();paintControls();}if(event.target.dataset.ieField==='selectionGuide'&&!disabled()&&!guideActivity()&&operation!=='remove'&&!guided()&&engine==='native-inpaint'){const value=event.target.value;if(value==='off'){guideEnabled=false;paintControls();}else if(guideModes.includes(value)){if(guideMode!==value){guideMode=value;invalidateGuide();}guideEnabled=true;paintControls();}}if(event.target.dataset.ieField==='guidanceModel')guidance.chooseModel(event.target.value);},{signal});
    host.addEventListener('error',event=>{if(event.target.matches?.('[data-ie-guide-preview]')&&host.contains(event.target)){guide=null;guideError=tr('guidePreviewFailed');paintControls();}},{signal,capture:true});
    const image=host.querySelector('[data-ie-image]');
    image.addEventListener('error',()=>{error=tr('sourceLoadError');paintStatus();},{signal});
    image.addEventListener('load',()=>{if(error===tr('sourceLoadError')){error='';paintStatus();}},{signal});
    const canvas=host.querySelector('[data-ie-canvas]');canvas.addEventListener('pointerdown',pointerDown,{signal});canvas.addEventListener('pointermove',pointerMove,{signal});canvas.addEventListener('pointerup',pointerUp,{signal});canvas.addEventListener('pointercancel',pointerUp,{signal});
    paintSource();paintControls();bindEditAiTouch(host,{signal});
    if(job?.promptId){busy=jobKind==='segment'?'segmenting':'generating';void pollJob();}
    if(guideJob?.promptId){guideBusy=true;void pollGuide();}
    if(pendingRestore&&!restoring)void restoreState(pendingRestore);
  }
  async function open({environmentId: nextEnvironment, executionBinding: nextBinding, request: selection, editPrompt}={}) {
    if(editPrompt!==undefined&&(typeof editPrompt!=='string'||editPrompt.length>4000||editPrompt.includes('\0')))return false;
    if(!host)return false;
    pendingRestore=null;
    epoch++;controller?.abort();clearTimeout(timer);controller=new AbortController();
    // Rebind listeners to the new source revision as well as aborting I/O.
    const element=host;environmentId=nextEnvironment||'';executionBinding=composerExecutionBinding(nextBinding);source=null;catalog=null;candidate=null;accepted=[];history=[];points=[];maskCanvas=null;maskId='';hasMask=false;wholeImage=false;job=null;busy='loading';error='';uncertain=false;checking=false;compare=false;engine='reference-edit';operation='modify';replacementPrompt='';reference=null;scenePrompt='';referenceRevision++;preparationStatus=null;invalidatePreparation();resourceAssessment=null;disclosures.clear();
    if(editPrompt?.trim())generationMode='masked';
    resetEditOptions();mount(element,{loading:true});const own=epoch;
    if(!environmentId){busy='';error=tr('environmentMissing');catalog={selection:{available:false,reason:error},editing:{available:false,reason:error},action:'openLauncher'};paintControls();return false;}
    try {
      const [capabilities,image]=await Promise.all([request('/catalog'),request('/sources',selection)]);
      if(!isCurrent(own))return false;catalog=capabilities;
      // New sources retain the Qwen preference. A FLUX-only installation can
      // still edit, while restoring a saved work never replaces its engine.
      engine=catalog.editing?.preferredEngine==='native-inpaint'&&nativeAvailable()?'native-inpaint':referenceAvailable()?'reference-edit':nativeAvailable()?'native-inpaint':flux3Available()?'flux3-reference-edit':mossAvailable()?'moss-reference-edit':'reference-edit';
      generationMode=moss()?'whole-image':generationMode;mossSettings=null;mossSettingsInvalid=false;sourceDigest='';comparisonResults=[];candidateDraft=null;
      resourceAssessment=catalogAssessment();
      tool=catalog.selection?.available?'include':'paint';busy='';changeSource(image.source||image);if(editPrompt?.trim()){replacementPrompt=editPrompt;invalidatePreparation();paintControls();}void refreshPreparationStatus();return true;
    } catch(issue){if(isCurrent(own)&&issue.name!=='AbortError'){busy='';error=reportEngineError(environmentId,issue)?'':issue.message;paintControls();}return false;}
  }
  async function restoreState(value) {
    const restored=restoreImageEditorDraft(value);
    pendingRestore=restored;
    if(!host)return true;
    const element=host;
    unmount();
    environmentId=restored.environmentId;executionBinding=composerExecutionBinding(restored.executionBinding);source=restored.source;reference=restored.reference;candidate=restored.candidate;accepted=restored.accepted;
    mossSettings=restored.mossSettings;mossSettingsInvalid=restored.mossSettingsInvalid;sourceDigest=restored.sourceDigest;comparisonResults=restored.comparisonResults;candidateDraft=restored.candidateDraft;
    operation=restored.operation;engine=restored.generationMode==='guided'?'native-inpaint':restored.engine;generationMode=restored.generationMode;generationPrompt=restored.generationPrompt;guideMode=restored.guideMode;maskedEngine=restored.maskedEngine;replacementPrompt=restored.replacementPrompt;scenePrompt=restored.scenePrompt;manualReplacementPrompt=restored.manualReplacementPrompt;manualScenePrompt=restored.manualScenePrompt;
    prepared=restored.prepared;preparedAccepted=restored.preparedAccepted;preparedEdited=restored.preparedEdited;restoredPreparation=Boolean(prepared);tool=restored.tool;brushSize=restored.brushSize;compare=restored.compare;
    guideEnabled=restored.guideEnabled;guide=restored.guide;guideJob=restored.guideJob;guideBusy=Boolean(guideJob);guideError='';lowThreshold=restored.lowThreshold;highThreshold=restored.highThreshold;controlStrength=restored.controlStrength;guideRevision++;
    maskExpansion=restored.maskExpansion;feather=restored.feather;contextPadding=restored.contextPadding;steps=restored.steps;seed=restored.seed;invalidateRegionPreview();
    job=null;jobKind=restored.jobKind;jobPoints=restored.jobPoints;uncertain=restored.uncertain;catalog=null;resourceAssessment=null;preparationStatus=null;history=[];selectionBefore=null;disclosures.clear();Object.assign(collapsedRegions,restored.collapsedRegions);
    maskCanvas=null;maskId='';hasMask=false;points=[];maskRevision++;exportedMaskRevision=-1;busy=source?'loading':'';error='';
    mount(element,{loading:Boolean(source),restoring:true});
    const own=epoch;
    try {
      if(source){
        const maskUrl=restored.maskDataUrl||(restored.maskId?`${base()}/image/edit/masks/${encodeURIComponent(restored.maskId)}/file`:'');
        if(maskUrl&&!await setMask(maskUrl,restored.maskId,restored,true))return false;
        points=restored.points;
        try {catalog=await request('/catalog');resourceAssessment=catalogAssessment();} catch(issue) {if(issue.name==='AbortError')throw issue;error=issue.message;}
        if(!isCurrent(own))return false;
        job=restored.job;busy=job?(jobKind==='segment'?'segmenting':'generating'):'';
      }
      pendingRestore=null;paintSource();paintControls();
      if(source)void refreshPreparationStatus();
      if(job?.promptId)void pollJob();
      return true;
    } catch(issue) {
      if(isCurrent(own)&&issue.name!=='AbortError'){
        // Keep the original persisted PNG available if decoding fails. A later
        // explicit mask change replaces it, while the restored fields remain.
        pendingRestore=null;exportedMask=restored.maskDataUrl;exportedMaskRevision=maskRevision;busy='';error=issue.message;paintSource();paintControls();
      }
      return false;
    }
  }
  async function reusableSource(row) {
    const owner=row.environmentId||environmentId;
    if(owner===environmentId)return row;
    const own=epoch;busy='loading';paintControls();
    try {const data=await request('/sources',{sourceId:row.id,sourceEnvironmentId:owner});if(!isCurrent(own))throw new DOMException('Image editor changed.','AbortError');return {...(data.source||data),environmentId};}
    finally {if(isCurrent(own)){busy='';paintControls();}}
  }
  async function setExecutionEnvironment({environmentId:nextEnvironment,executionBinding:nextBinding}={}) {
    if(!nextEnvironment||!getSessionState().canChangeSource||guideActivity())return false;
    const binding=composerExecutionBinding(nextBinding),changed=environmentId!==nextEnvironment;
    if(!changed&&JSON.stringify(binding)===JSON.stringify(executionBinding)&&catalog)return true;
    if(!host){if(source||pendingRestore?.source)return false;environmentId=nextEnvironment;executionBinding=binding;return true;}
    const own=epoch,origin=source?.environmentId||environmentId;
    busy='loading';paintControls();
    try {
      // Cached images belong to AWIW, so a new engine can reuse them without
      // contacting the previous installation or changing historical results.
      const copied=changed&&source?await request('/transfer',{sourceEnvironmentId:origin,sourceId:source.id,
        ...(reference?{referenceSourceId:reference.id,referenceEnvironmentId:reference.environmentId||environmentId}:{}),
        ...(maskId?{maskId}:{}),...(guide?{guideId:guide.id}:{})},false,nextEnvironment):null;
      if(!isCurrent(own))return false;
      if(copied){
        source={...copied.source,environmentId:nextEnvironment};
        if(reference)reference={...copied.reference,environmentId:nextEnvironment};
        maskId=copied.mask?.id||'';guide=copied.guide||null;
        history=history.map(row=>({...row,maskId:''}));
        // Prepared prompt IDs are scoped to their old assistant environment.
        // Keep reviewed English as editable text instead of sending a stale ID.
        if(preparedAccepted&&prepared){manualReplacementPrompt=manualReplacementPrompt||prepared.prepared.replacementPrompt;manualScenePrompt=manualScenePrompt||prepared.prepared.scenePrompt;}
        prepared=null;preparedAccepted=false;preparationStatus=null;
        invalidateRegionPreview();
      }
      environmentId=nextEnvironment;executionBinding=binding;catalog=null;resourceAssessment=null;error='';useEngine('edit-image',environmentId);
      catalog=await request('/catalog');if(!isCurrent(own))return false;resourceAssessment=catalogAssessment();
      if(!catalog.selection?.available&&['include','exclude'].includes(tool))tool='paint';
      return true;
    }catch(issue){if(isCurrent(own)&&issue.name!=='AbortError')error=reportEngineError(environmentId,issue)?'':issue.message;return false;}
    finally{if(isCurrent(own)){busy='';paintSource();paintControls();if(source)void refreshPreparationStatus();}}
  }
  return {mount,unmount,open,getSessionState,exportState,restoreState,setExecutionEnvironment,
    async acceptCandidate(){if(!candidate||!getSessionState().canChangeSource)return false;await action('apply',undefined);return !candidate;},
    setExecutionBinding(value){if(getSessionState().canChangeSource&&!guideActivity()&&value?.environmentId===environmentId)executionBinding=composerExecutionBinding(value);}};
}
