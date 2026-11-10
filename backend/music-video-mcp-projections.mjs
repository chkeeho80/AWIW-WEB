import * as z from 'zod/v4';
import { resolveMusicVideoSubtitleSettings } from '../src/music-video-subtitles.js';

// Native Music Video DTOs contain retained workflow/candidate histories. MCP
// opts into these bounded projections before the HTTP response is serialized;
// the ordinary editor DTO remains unchanged.
const fail = (statusCode,message) => Object.assign(new Error(message),{statusCode});
const id=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const number=(maximum,fallback)=>z.coerce.number().int().min(0).max(maximum).default(fallback);
const count=(maximum,fallback)=>z.coerce.number().int().min(1).max(maximum).default(fallback);
const offset=number(Number.MAX_SAFE_INTEGER,0),limit=count(24,12),textLimit=count(16000,4000);
const schemas={
  work:z.strictObject({sceneOffset:offset,sceneLimit:limit,exportOffset:offset,exportLimit:limit}),
  list:z.strictObject({offset,limit,creationRequestId:z.uuid().optional()}),
  source:z.strictObject({field:z.enum(['metadata','lyrics','style']).default('metadata'),offset,limit:textLimit}),
  scene:z.strictObject({sceneId:id,planSource:z.enum(['current','preview']).default('current'),promptOffset:offset,promptLimit:textLimit,takeOffset:offset,takeLimit:count(24,8),fileOffset:offset,fileLimit:count(16,4)}),
  settings:z.strictObject({field:z.enum(['prompt','negativePrompt']),offset,limit:textLimit}),
  lyrics:z.strictObject({kind:z.enum(['lines','sections']).default('lines'),offset,limit}),
  plan:z.strictObject({sceneOffset:offset,sceneLimit:limit}),
  written:z.strictObject({suggestions:z.enum(['true','false']).default('false')})
};
function parseParams(view,input){
  if(!Object.hasOwn(schemas,view))throw fail(400,'Choose a supported Music Video MCP projection.');
  const parsed=schemas[view].safeParse(input);
  if(!parsed.success)throw fail(400,'Choose valid bounded Music Video MCP projection fields.');
  return parsed.data;
}
export function parseMusicVideoMcpProjection(query){
  const entries=query instanceof URLSearchParams?[...query.entries()]:Object.entries(query || {});
  const values=entries.filter(([key])=>key==='mcpView');
  if(!values.length)return null;
  if(new Set(entries.map(([key])=>key)).size!==entries.length)throw fail(400,'Do not repeat Music Video MCP projection fields.');
  const view=values[0][1];
  return {view,params:parseParams(view,Object.fromEntries(entries.filter(([key])=>key!=='mcpView')))};
}

const denied = new Set(['__proto__','constructor','prototype','graph','workflow','promptGraph','apiKey','accessToken','refreshToken','password','credential','secret','buffer','dataUrl','localPath','outputPath','storagePath','storageFolder','saveFolder','folderIdentity','creationRequest','executionBinding','profile']);
const responseText = value => String(value).replace(/(?:[A-Za-z]:[\\/]|\\\\)[^\s<>"']+/g,'[local path]').slice(0,8000);

function safe(value, depth = 0) {
  if (depth > 9) return null;
  if (typeof value === 'string') return responseText(value);
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0,100).map(row => safe(row,depth+1));
  if (!value || typeof value !== 'object') return null;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !denied.has(key) && !/path|folder/i.test(key)).slice(0,80).map(([key,row]) => [key,safe(row,depth+1)]));
}
function bounded(value) {
  if (Buffer.byteLength(JSON.stringify(value)) > 390000) throw fail(413,'The selected Music Video page exceeds the MCP result budget. Read a smaller page; any completed mutation remains saved, so inspect the same work before repeating it.');
  return value;
}
const array = value => Array.isArray(value) ? value : [];
const page = (rows, start, count) => ({ offset:start, limit:count, total:rows.length, hasMore:start + count < rows.length });
const fields = (value, names) => Object.fromEntries(names.filter(key => value?.[key] !== undefined).map(key => [key,value[key]]));
const apiUrl = value => typeof value === 'string' && value.startsWith('/api/') && !value.startsWith('//') ? value : undefined;
function sourceSummary(value) {
  return { ...fields(value,['assetId','name','duration','revision','environmentId','promptId']), ...(apiUrl(value?.url) ? {url:value.url}:{}), lyricsLength:value?.lyrics?.length || 0, styleLength:value?.style?.length || 0 };
}
const lyricQualitySummary = value => value ? safe(fields(value, ['method', 'wordCount', 'lineCount', 'zeroDurationWords', 'suffixRetryCount', 'edgeRefinementCount', 'automatic', 'asrRepairCount', 'repairModelId', 'repairMethod'])) : undefined;
function settingsSummary(value = {}) {
  const result = safe(Object.fromEntries(Object.entries(value).filter(([key]) => !['prompt','negativePrompt'].includes(key))));
  // Model names are catalog-relative choices; arbitrary local paths from old
  // drafts and native output destinations are not an MCP response contract.
  if (result.output) delete result.output.folder;
  return {...result,promptLength:value.prompt?.length || 0,negativePromptLength:value.negativePrompt?.length || 0};
}
function sceneSummary(value) {
  return { ...fields(value,['id','index','title','start','end','duration','frames','kind','lipSync','status','selectedCandidateId','promptId']), promptLength:value?.prompt?.length || 0,
    ...(Array.isArray(value?.takes) ? {takeCount:value.takes.length}:{}),
    ...(apiUrl(value?.url) ? {url:value.url}:{}), ...(value?.progress ? {progress:safe(value.progress)}:{}), ...(value?.error ? {error:responseText(value.error).slice(0,1000)}:{}) };
}
function takeSummary(value, selectedCandidateId, environmentId, fileOffset = 0, fileLimit = 4) {
  const environment=value?.environmentId || environmentId;
  const outputs=array(value?.files).flatMap((file,index)=>{
    const format=String(file.filename || '').match(/\.(mp4|webm|mov)$/i)?.[1]?.toLowerCase();
    if(!format || !id.safeParse(environment).success || !id.safeParse(value.promptId).success) return [];
    const url=`/api/comfy/environments/${encodeURIComponent(environment)}/output?${new URLSearchParams({promptId:value.promptId,index:String(index)})}`;
    return [{index,url,format,...fields(file,['mimeType','width','height','fps','duration','durationSeconds','fileAvailable'])}];
  });
  return { ...fields(value,['id','promptId','environmentId','status','createdAt','finishedAt','outputsFinalized','fileAvailable','deletedAt']), selected:value?.promptId === selectedCandidateId,
    fileCount:array(value?.files).length,outputs:outputs.slice(fileOffset,fileOffset+fileLimit),outputsPage:page(outputs,fileOffset,fileLimit), ...(value?.error ? {error:responseText(value.error).slice(0,1000)}:{}) };
}
function exportSummary(value) {
  return {...fields(value,['id','projectId','status','format','createdAt','finishedAt','saveStatus','assetId','fileAvailable','deletedAt','current']), ...(value?.subtitles?{subtitles:safe(value.subtitles)}:{}), ...(apiUrl(value?.url)?{url:value.url}:{}), ...(value?.error?{error:responseText(value.error).slice(0,1000)}:{})};
}
function planSummary(value, start = 0, count = 12) {
  if (!value) return null;
  const rows = array(value.scenes);
  return {...fields(value,['id','duration','audioDuration','timingBasis','modelId','modelName','createdAt','authored']),sceneCount:rows.length,emptyPromptSceneCount:rows.filter(row=>!row.prompt?.trim()).length,scenes:rows.slice(start,start+count).map(sceneSummary),page:page(rows,start,count)};
}
function workSummary(value, input = {}) {
  const sceneOffset=input.sceneOffset || 0, sceneLimit=input.sceneLimit || 12, exportOffset=input.exportOffset || 0, exportLimit=input.exportLimit || 12;
  const execution=value?.execution || {}, scenes=array(execution.scenes), exports=array(execution.exports);
  return bounded({ ...fields(value,['id','name','revision','creationRequestId','environmentId','videoProjectId','createdAt','updatedAt','planStale']), source:sourceSummary(value?.source),
    concept:String(value?.concept || '').slice(0,4000), presentation:safe(value?.presentation), subtitles:safe(value?.subtitles), sceneSubtitles:safe(value?.sceneSubtitles || {}), subtitleStatus:safe(value?.subtitleStatus), settings:settingsSummary(value?.settings), cast:safe(value?.cast),
    operation:safe(fields(value?.operation,['id','status','phase','startedAt','finishedAt','progress','error'])), plan:planSummary(value?.plan,sceneOffset,sceneLimit), previewPlan:planSummary(value?.previewPlan,sceneOffset,sceneLimit),
    lyrics:value?.lyrics ? { ...fields(value.lyrics,['sourceRevision','modelId','modelName','status','timingBasis','alignmentVersion','correctedLineIndices','timingUpdatedAt']), quality:lyricQualitySummary(value.lyrics.quality),
      lineCount:array(value.lyrics.lines).length, sectionCount:array(value.lyrics.sections).length, wordCount:array(value.lyrics.words).length } : null,
    execution:{ status:execution.status, progress:safe(execution.progress), run:safe(fields(execution.run,['id','status','phase','currentSceneId','sceneIds','createdAt','startedAt','finishedAt','error'])), error:execution.error ? responseText(execution.error).slice(0,1000) : null,
      scenes:scenes.slice(sceneOffset,sceneOffset+sceneLimit).map(sceneSummary), exports:exports.slice(exportOffset,exportOffset+exportLimit).map(exportSummary) },
    pages:{scenes:page(scenes,sceneOffset,sceneLimit),exports:page(exports,exportOffset,exportLimit)} });
}
function textPage(value, start, count) {
  const content=typeof value==='string'?value:'';
  // Offsets are UTF-16 positions. A boundary may include one extra code unit
  // to keep an astral character whole; even limit=1 must advance nextOffset.
  let begin=Math.min(start,content.length);
  if (begin>0 && /[\uDC00-\uDFFF]/.test(content[begin] || '') && /[\uD800-\uDBFF]/.test(content[begin-1])) begin--;
  let end=Math.min(content.length,begin+count);
  if (end>begin && /[\uD800-\uDBFF]/.test(content[end-1]) && /[\uDC00-\uDFFF]/.test(content[end] || '')) end++;
  return {text:content.slice(begin,end),page:{offset:begin,limit:count,total:content.length,nextOffset:end,hasMore:end<content.length}};
}

export function projectMusicVideoMcpResponse(view,value,query={}) {
  const raw=query instanceof URLSearchParams?Object.fromEntries([...query.entries()].filter(([key])=>key!=='mcpView')):query;
  const input=parseParams(view,raw);
  if(view==='work')return workSummary(value,input);
  if(view==='list'){
    let rows=array(value?.items);
    if(input.creationRequestId)rows=rows.filter(row=>row.creationRequestId?.toLowerCase()===input.creationRequestId.toLowerCase());
    return bounded({items:rows.slice(input.offset,input.offset+input.limit).map(row=>({...fields(row,['id','name','revision','creationRequestId','environmentId','createdAt','updatedAt','previewStatus']),source:sourceSummary(row.source),...(apiUrl(row.preview?.src)?{preview:fields(row.preview,['type','src','assetId'])}:{})})),page:page(rows,input.offset,input.limit)});
  }
  if(view==='source')return bounded(input.field==='metadata'?sourceSummary(value):{assetId:value.assetId,field:input.field,...textPage(value[input.field],input.offset,input.limit)});
  if(view==='scene'){
    const plan=input.planSource==='preview'?value.previewPlan:value.plan,scene=array(plan?.scenes).find(row=>row.id===input.sceneId);
    if(!scene)throw fail(404,'Choose a scene in the selected Music Video plan.');
    const execution=input.planSource==='current'?array(value.execution?.scenes).find(row=>row.id===input.sceneId):null,takes=array(execution?.takes),prompt=textPage(scene.prompt,input.promptOffset,input.promptLimit);
    return bounded({workId:value.id,revision:value.revision,planId:plan.id,planSource:input.planSource,scene:{...sceneSummary({...scene,...(execution || {})}),prompt:prompt.text,
      subtitleOverride:safe(input.planSource==='current' ? value.sceneSubtitles?.[scene.id] || {} : {}),
      subtitles:resolveMusicVideoSubtitleSettings(value.subtitles,input.planSource==='current' ? value.sceneSubtitles?.[scene.id] : undefined)},promptPage:prompt.page,takes:takes.slice(input.takeOffset,input.takeOffset+input.takeLimit).map(row=>takeSummary(row,execution?.selectedCandidateId,value.environmentId,input.fileOffset,input.fileLimit)),takesPage:page(takes,input.takeOffset,input.takeLimit)});
  }
  if(view==='settings')return bounded({workId:value.id,revision:value.revision,field:input.field,...textPage(value.settings?.[input.field],input.offset,input.limit)});
  if(view==='lyrics'){
    const lyrics=value.lyrics,rows=array(lyrics?.[input.kind]);
    return bounded({workId:value.id,revision:value.revision,current:Boolean(lyrics && lyrics.sourceRevision===value.source?.revision),...fields(lyrics,['sourceRevision','modelId','modelName','timingBasis','alignmentVersion','correctedLineIndices','timingUpdatedAt']),quality:lyricQualitySummary(lyrics?.quality),wordCount:array(lyrics?.words).length,kind:input.kind,
      items:safe(rows.slice(input.offset,input.offset+input.limit).map((row,index)=>input.kind==='lines'?{...row,index:input.offset+index}:row)),page:page(rows,input.offset,input.limit)});
  }
  if(view==='plan')return bounded({revision:value.revision,settings:settingsSummary(value.settings),plan:planSummary(value.plan,input.sceneOffset,input.sceneLimit)});
  const written=array(value.written),suggestions=input.suggestions==='true';
  // The public tool limits unsaved suggestions to four scenes. Keep the wire
  // bounded even for another local caller asking for a larger native batch.
  return bounded({written:(suggestions?written.slice(0,4):written).map(row=>suggestions?{sceneId:row.sceneId,prompt:String(row.prompt || '').slice(0,16000)}:{sceneId:row.sceneId,promptLength:row.prompt?.length || 0}),writtenCount:written.length,...(suggestions?{writtenPage:page(written,0,4)}:{}),work:workSummary(value.work)});
}
