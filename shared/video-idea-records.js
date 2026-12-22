import {opaque,active,terminal,modelId,referenceIds,identity,kind} from './video-idea-context.js';

const STORAGE = 'awiw.composer.video.ideas.v1', LIMIT = 50;
const text = (value, limit = 2000) => typeof value === 'string' ? value.slice(0, limit) : '';
const modelCredit = value => modelId(value?.id) ? { id: value.id, name: text(value.name, 240) || value.id } : null;
const hasImages = value => ['image', 'reference'].includes(value?.mode);
const snapshot = value => ({ prompt: text(value?.prompt, 16000), idea: text(value?.idea), usePrompt: value?.usePrompt === true, duration: Number.isFinite(value?.duration) ? value.duration : 0, includeAudio: value?.includeAudio === true });

function singlePrompt(value) {
  return opaque(value?.runId) && typeof value.prompt === 'string' && value.prompt.trim() && value.prompt.length <= 16000 && value.snapshot
    ? { prompt: value.prompt, runId: value.runId, snapshot: snapshot(value.snapshot), model: modelCredit(value.model) } : null;
}
function candidates(value, count = 3) {
  if (!Array.isArray(value) || value.length !== count || new Set(value.map(item => item?.approachId)).size !== count || new Set(value.map(item => item?.id)).size !== count) return [];
  return value.every(item => opaque(item?.id) && ['action', 'camera', 'atmosphere'].includes(item.approachId) && ['title', 'summary', 'motion', 'camera', 'prompt'].every(key => typeof item[key] === 'string' && item[key].trim() && item[key].length <= (key === 'prompt' ? 16000 : 2000)) && Array.isArray(item.beats) && item.beats.length === 3 && item.beats.every((beat, index) => beat?.phase === ['start', 'middle', 'end'][index] && typeof beat.description === 'string' && beat.description.trim() && beat.description.length <= 2000)) ? value.map(item => ({ id: item.id, approachId: item.approachId, title: item.title, summary: item.summary, motion: item.motion, camera: item.camera, beats: item.beats.map(beat => ({ phase: beat.phase, description: beat.description })), prompt: item.prompt })) : [];
}
function revision(value) {
  const candidate = candidates(value?.candidate ? [value.candidate] : [], 1)[0];
  return candidate && opaque(value.runId) && value.snapshot ? { candidate, runId: value.runId, snapshot: snapshot(value.snapshot), model: modelCredit(value.model) } : null;
}
export function restoreVideoIdeas(value) {
  const records = Object.create(null);
  for (const [key, row] of Object.entries(value?.records || {}).slice(-LIMIT)) {
    let parts; try { parts = JSON.parse(key); } catch { continue; }
    if (!Array.isArray(parts) || ![7,8].includes(parts.length) || key !== identity({ environmentId: parts[0], projectId: parts[1], sceneId: parts[2], recipeId: parts[3], mode: parts[4], sourceId: parts[5], continuation: parts[6],
      ...(parts[4] === 'reference' ? {referenceSourceIds:parts[7]} : {lastSourceId:parts[7]}) }) || typeof parts[6] !== 'boolean' || !row || typeof row !== 'object') continue;
    const drafts = Object.fromEntries(Object.entries(row.revisionDrafts || {}).slice(-12).filter(([name, value]) => name.length <= 2100 && typeof value === 'string').map(([name, value]) => [name, text(value)]));
    records[key] = { single: singlePrompt(row.single), idea: text(row.idea), usePrompt: row.usePrompt === true, candidates: candidates(row.candidates), snapshot: row.snapshot ? snapshot(row.snapshot) : null, runId: opaque(row.runId) ? row.runId : '', lastRunId: opaque(row.lastRunId) ? row.lastRunId : '', model: modelCredit(row.model), selection: revision(row.selection), revision: revision(row.revision), revisionDrafts: drafts, status: terminal(row.status) ? row.status : '', error: text(row.error), errorCode: text(row.errorCode, 80), undo: typeof row.undo?.before === 'string' && typeof row.undo?.after === 'string' ? { before: text(row.undo.before, 16000), after: text(row.undo.after, 16000) } : null, touchedAt: Number.isFinite(row.touchedAt) ? row.touchedAt : 0 };
  }
  const run = value?.run;
  return { records, modelChoices: { text: modelId(value?.modelChoices?.text), image: modelId(value?.modelChoices?.image), ...(modelId(value?.modelChoices?.reference)?{reference:modelId(value.modelChoices.reference)}:{}) }, run: active(run) && opaque(run.id) && records[run.key] && run.snapshot ? { id: run.id, key: run.key, kind: kind(run), baseRunId: opaque(run.baseRunId) ? run.baseRunId : '', candidateId: opaque(run.candidateId) ? run.candidateId : '', status: run.status, phase: text(run.phase, 80), snapshot: snapshot(run.snapshot), model: modelCredit(run.model), completedStages: 0 } : null };
}
const isComfy = model => model?.provider === 'comfy';
const unverified = model => isComfy(model) && model.compatibility === 'unverified';
export const availableModels = (info,executionId) => (Array.isArray(info?.runtime?.models) ? info.runtime.models : []).filter(model => modelId(model?.id) && (!isComfy(model) || model.environmentId === executionId));
export const modelIssue = (model,context) => !model ? 'modelUnavailable' : model.installed !== true ? 'modelNotPrepared' : hasImages(context) && !unverified(model) && !model.vision ? 'textModelOnly' : hasImages(context) && !unverified(model) && model.vision.installed !== true ? 'modelNeedsVision' : context.mode === 'reference' && !isComfy(model) && referenceIds(context).length > 6 ? 'modelReferenceLimit' : context.mode === 'reference' && isComfy(model) && referenceIds(context).length > 1 && model.supportsEndingFrame !== true ? 'modelReferencesUnsupported' : isComfy(model) && context.lastSourceId && model.supportsEndingFrame !== true ? 'modelEndingUnsupported' : isComfy(model) && model.available !== true ? 'comfyOffline' : '';
export {STORAGE, text, hasImages, modelCredit, snapshot, isComfy};

export function trimVideoHistory(records,currentKey,run) {
    const keys = Object.keys(records).sort((a, b) => records[a].touchedAt - records[b].touchedAt);
    while (keys.length > LIMIT) { const index = keys.findIndex(key => key !== currentKey && key !== run?.key); if (index < 0) break; delete records[keys.splice(index, 1)[0]]; }
}

export function storeVideoIdea(row,job,target,model,tr) {
  if (!row) return;
  row.lastRunId=job.id;
  row.status=job.status;
  row.error=text(job.error?.message||job.error);
  row.errorCode=text(job.errorCode||job.error?.code,80);
  row.touchedAt=Date.now();
  if(job.status!=='complete') return;
  const origin={runId:job.id,snapshot:target.snapshot,model};
  if(target.kind==='prompt'){
    const result=singlePrompt({...origin,prompt:job.prompt});
    if(result){row.single=result;return}
  }else{
    const plans=candidates(job.candidates,target.kind==='revision'?1:3);
    if(plans.length){
      if(target.kind==='revision'){
        row.revision=row.selection={...origin,candidate:plans[0]};
        row.revisionDrafts[JSON.stringify([job.id,plans[0].id])]=text(job.input.instruction);
      }else Object.assign(row,origin,{candidates:plans,selection:null,revision:null});
      return;
    }
  }
  row.status='failed';
  row.error=tr(target.kind==='prompt'?'invalidPrompt':target.kind==='revision'?'invalidRevision':'invalid');
  row.errorCode='';
}
