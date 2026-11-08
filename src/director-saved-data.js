import {composerRecentMediaUrl} from './composer-recent.js';

export const savedList=value=>Array.isArray(value)?value:[];
export const savedIdentifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
export const savedNumber=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
export const savedAssetUrl=value=>savedIdentifier(value)?`/api/gallery/images/${encodeURIComponent(value)}/file`:'';
export const savedThumbnailUrl=value=>savedIdentifier(value)?`/api/gallery/images/${encodeURIComponent(value)}/thumbnail`:'';
export function savedDirectorScenes(work){return savedList(work?.plan?.scenes);}
export function savedTakeMedia(take,type='video'){
  if(take?.deletedAt||take?.fileAvailable===false)return {url:'',assetId:undefined,type,unavailable:true};
  const files=savedList(take?.files),file=files.find(row=>row&&!row.deletedAt&&row.fileAvailable!==false&&(row.mimeType?.startsWith(type+'/')||(type==='video'?/\.(?:mp4|webm|mov)$/i:/\.(?:wav|flac|mp3|ogg|opus|m4a)$/i).test(row.filename||'')));
  if(files.length&&!file&&files.some(row=>row?.deletedAt||row?.fileAvailable===false))return {url:'',assetId:undefined,type,unavailable:true};
  const assetId=take?.assetId||file?.assetId;
  return {url:composerRecentMediaUrl(take?.url||take?.src||take?.file?.url||file?.url||savedAssetUrl(assetId)),assetId,type};
}
export function savedDirectorSceneTake(work,scene,previewIndex=-1){
  const execution=savedList(work?.execution?.scenes).find(row=>row.id===scene?.id||row.sceneId===scene?.id),takes=savedList(execution?.candidates||execution?.takes);
  const adopted=takes.find(row=>row&&(typeof execution?.selectedCandidateId==='string'&&[row.id,row.promptId].includes(execution.selectedCandidateId)||typeof execution?.selectedTakeId==='string'&&row.id===execution.selectedTakeId))||execution?.selected;
  const selected=takes[previewIndex]||adopted;
  return {execution,takes,selected,adopted,...savedTakeMedia(selected)};
}
export function savedSceneKind(scene){const value=scene?.kind||scene?.type;return ['performance','story','lyrics'].includes(value)?value:'unclassified';}
export function savedSceneTiming(scene){const start=savedNumber(scene?.start),end=savedNumber(scene?.end);return start!==null&&end!==null&&start>=0&&end>start?{start,end,duration:end-start}:null;}
export function savedRadioDraft(work){return work?.snapshot?.draft||{};}
export function savedRadioLine(work,index){const draft=savedRadioDraft(work),line=savedList(draft.lines)[index],cast=savedList(draft.cast).find(row=>row.id===line?.castId);return {draft,line,cast,tone:Math.max(0,savedList(draft.cast).findIndex(row=>row.id===line?.castId))%4};}
// A retained episode is not a set of individually generated dialogue clips.
// Only explicit timing/takes can populate those future controls.
export function savedRadioTakes(line){return savedList(line?.takes).filter(row=>row&&typeof row==='object');}
export const savedRadioTiming=savedSceneTiming;
