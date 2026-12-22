import {composerExecutionBinding} from './composer-execution-environment.js';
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
export { safeUrl, copy, editNumber, editEngines, defaultSteps, guideModes, restoreMossSettings };
