import { resolveVideoExecution } from './composer-video-execution.js';

const ACTIVE = new Set(['running', 'stopping']);
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const rows = value => Array.isArray(value) ? value : [];
const id = value => typeof value === 'string' && value ? value : null;
const message = value => typeof value === 'string' ? value : typeof value?.message === 'string' ? value.message : '';
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const hasVideo = job => job?.status === 'complete' && rows(job.files).some(file => /\.(mp4|webm|mov)$/i.test(file?.filename || '') && (!file.mimeType || file.mimeType.startsWith('video/')));

function observedJob(candidate, run, owner, defaultEnvironment = owner) {
  if (!plain(candidate) || !id(run?.id) || candidate.runId !== run.id || !id(candidate.promptId)) return null;
  if ((candidate.environmentId || defaultEnvironment) !== owner) return null;
  if (run.currentPromptId !== undefined && candidate.promptId !== run.currentPromptId) return null;
  const progress = plain(candidate.progress) && (!candidate.progress.promptId || candidate.progress.promptId === candidate.promptId) ? candidate.progress : null;
  if (progress === candidate.progress && !candidate.activityUnverified) return candidate;
  return { ...candidate, progress: candidate.activityUnverified ? { ...progress, status: 'disconnected' } : progress };
}

function compactProgress(value, run, owner) {
  if (!plain(value) || !id(run?.id) || value.runId !== run.id || value.environmentId !== owner) return null;
  if (run.currentSceneId && value.sceneId !== run.currentSceneId) return null;
  if (value.sceneId && rows(run.sceneIds).length && !run.sceneIds.includes(value.sceneId)) return null;
  if (run.currentPromptId !== undefined && value.promptId !== run.currentPromptId) return null;
  if (value.job && (!id(value.sceneId) || !id(value.promptId) || value.job.promptId !== value.promptId || value.job.environmentId !== owner || value.job.runId !== run.id)) return null;
  return value;
}

// Presentation only: the Director shares the ordinary video run lifecycle.
// Old servers embed videoProject; newer servers also provide a compact receipt.
// Neither a selected preview nor a previous take can supply current measurements.
export function resolveDirectorExecution({ project, submitting = false, canceling = false, loading = false, ready = false, reason = '', uncertain = false, now = Date.now() } = {}) {
  const execution = plain(project?.execution) ? project.execution : {};
  const embedded = plain(execution.videoProject) ? execution.videoProject : {};
  const previousRun = execution.run !== undefined ? execution.run : embedded.run;
  const plan = rows(project?.plan?.shots), plannedIds = new Set(plan.map(shot => shot.id));
  const runIds = [...rows(previousRun?.sceneIds), ...(id(previousRun?.currentSceneId) ? [previousRun.currentSceneId] : [])];
  const obsoleteTerminalRun = ['complete','failed','canceled','interrupted'].includes(previousRun?.status)
    && plan.length > 0 && runIds.length > 0 && runIds.every(sceneId => !plannedIds.has(sceneId));
  const pendingSubmission = submitting && !ACTIVE.has(previousRun?.status);
  const run = pendingSubmission || obsoleteTerminalRun ? null : previousRun;
  const owner = run?.executionEnvironmentId || execution.executionEnvironmentId || embedded.environmentId || execution.environmentId || project?.environmentId;
  const compact = pendingSubmission || obsoleteTerminalRun ? null : compactProgress(execution.progress, run, owner);
  const embeddedScenes = rows(embedded.scenes);
  const sceneCount = plan.length || embeddedScenes.length || count(compact?.total) || 0;
  const sceneId = id(run?.currentSceneId) || id(compact?.sceneId) || (run?.currentPromptId ? embeddedScenes.find(scene => rows(scene.candidates).some(job => job.promptId === run.currentPromptId && job.runId === run.id))?.id : null) || null;
  const currentScene = embeddedScenes.find(scene => scene.id === sceneId);
  const scene = plan.find(shot => shot.id === sceneId);
  const scenePosition = (plan.length ? plan : embeddedScenes).findIndex(item => item.id === sceneId);
  const sceneIndex = scenePosition >= 0 ? scenePosition + 1 : count(compact?.sceneIndex) > 0 ? compact.sceneIndex : null;
  const sceneTitle = scene?.title || currentScene?.name || compact?.sceneTitle || '';

  const scopedScenes = embeddedScenes.map(scene => ({ ...scene, candidates: rows(scene.candidates).filter(candidate => {
    if (run?.currentSceneId && scene.id !== run.currentSceneId) return false;
    if (rows(run?.sceneIds).length && !run.sceneIds.includes(scene.id)) return false;
    return true;
  }).map(candidate => observedJob(candidate, run, owner, embedded.environmentId || execution.environmentId || project?.environmentId || owner)).filter(Boolean) }));
  const compactJob = compact?.job ? observedJob(compact.job, run, owner) : null;
  if (compactJob) {
    const target = scopedScenes.find(item => item.id === compact.sceneId);
    if (target) target.candidates = [compactJob];
    else scopedScenes.push({ id: compact.sceneId, selectedCandidateId: compactJob.promptId, candidates: [compactJob] });
  }
  const pollError = obsoleteTerminalRun ? '' : message(execution.pollError);
  const snapshot = { ...embedded, environmentId: owner, run, scenes: scopedScenes };
  const resolved = resolveVideoExecution({ project: snapshot, submitting, canceling, loading, ready, reason: pollError || reason, uncertain: uncertain || Boolean(pollError && ACTIVE.has(run?.status)), now });
  // The compact projection knows when sampling has finished but publication is
  // still pending. Preserve that observed stage without inventing percentages.
  if (resolved.active && resolved.state !== 'disconnected' && resolved.state !== 'canceling' && compact?.stage?.id === 'awaiting-output') resolved.stage = 'awaiting-output';
  const qualityStage = compact?.stage?.id || run?.phase;
  if (resolved.active && resolved.state !== 'disconnected' && resolved.state !== 'canceling' && ['checking-take','repairing-take'].includes(qualityStage)) {
    resolved.stage = qualityStage; resolved.value = null; resolved.max = null; resolved.indeterminate = true;
    const started = Date.parse(resolved.job?.startedAt);
    if (Number.isFinite(started) && now >= started) resolved.elapsedMs = now - started;
  }

  const completed = count(compact?.completed) ?? (rows(execution.shots).length ? rows(execution.shots).filter(shot => shot.status === 'complete' && (!plan.length || plannedIds.has(shot.id))).length : embeddedScenes.filter(item => (!plan.length || plannedIds.has(item.id)) && hasVideo(rows(item.candidates).find(candidate => candidate.promptId === item.selectedCandidateId))).length);
  const total = count(compact?.total) ?? (plan.length || rows(execution.shots).length || embeddedScenes.length);
  const settings = (!run || pendingSubmission) && plain(project?.videoSettings) ? project.videoSettings : plain(resolved.job?.settings) ? resolved.job.settings : plain(compact?.settings) ? compact.settings : plain(currentScene?.settings) ? currentScene.settings : plain(embeddedScenes[0]?.settings) ? embeddedScenes[0].settings : plain(project?.videoSettings) ? project.videoSettings : {};
  return { ...resolved, sceneId, sceneIndex, sceneTitle, sceneCount, completed: Math.min(completed, total), total, settings };
}

// A material counter belongs to one admitted native job. Completed materials
// are a count of outputs, never a percentage of the whole production sequence.
export function resolveDirectorProductionExecution({production,task,submitting=false,uncertain=false,now=Date.now()}={}) {
  const tasks=rows(production?.tasks), current=task || (production?.status==='failed' ? tasks.find(item=>item.status==='failed') : null) || tasks.find(item=>['inspecting','repairing','running','submitting'].includes(item.status)) || tasks.find(item=>['queued','pending'].includes(item.status)) || null;
  const productionActive=['queued','running','canceling'].includes(production?.status), taskActive=['queued','pending','submitting','running','inspecting','repairing'].includes(current?.status);
  const active=submitting || productionActive && (!current || taskActive), progress=current?.progress;
  const owned=Boolean(current?.promptId && (!progress?.promptId || progress.promptId===current.promptId) && (!progress?.environmentId || progress.environmentId===production?.environmentId));
  const disconnected=Boolean(uncertain || current?.connectionError || progress?.status==='disconnected' || production?.status==='disconnected');
  const known=['queued','loading','encoding','preparing-sampling','sampling','decoding','saving','preparing','running','planning','music-tokens','polishing','upscaling','awaiting-output'];
  const observed=current?.stage?.id || (typeof progress?.stage==='string' ? progress.stage : progress?.stage?.id || progress?.stage?.kind);
  const stage=!active ? current?.status || production?.status || 'preparing' : ['inspecting','repairing'].includes(current?.status) ? current.status : current?.status==='submitting' || submitting && !current ? 'submitting' : known.includes(observed) ? observed : progress?.status==='queued' || current?.status==='queued' ? 'queued' : current?.status==='pending' || !current ? 'preparing' : 'running';
  const state=active ? production?.status==='canceling' ? 'canceling' : disconnected ? 'disconnected' : stage==='queued' ? 'queued' : 'running' : !task && production?.status==='failed' ? 'failed' : current?.status || production?.status || 'blocked';
  const node=owned ? progress?.node : null, measured=active && state!=='disconnected' && state!=='canceling' && ['sampling','planning','music-tokens','upscaling','polishing'].includes(stage) && Number.isFinite(node?.value) && node.value>=0 && Number.isFinite(node?.max) && node.max>0;
  const start=Date.parse(current?.attemptStartedAt ?? current?.startedAt), end=active ? now : Date.parse(current?.attemptFinishedAt ?? current?.finishedAt);
  return {task:current,active,state,stage,indeterminate:active && !measured,value:measured ? Math.min(node.value,node.max) : null,max:measured ? node.max : null,elapsedMs:Number.isFinite(start) && Number.isFinite(end) && end>=start ? end-start : null,nodeLabel:owned && !disconnected ? message(node?.label || progress?.currentNode?.title || progress?.nodeTitle || progress?.nodeName) : '',detail:message(current?.connectionError) || message(current?.error) || (!task && production?.status==='failed' ? message(production.error) : ''),completed:tasks.filter(item=>item.status==='complete').length,total:tasks.length};
}
