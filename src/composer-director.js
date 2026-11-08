import { t, getLocale } from './i18n.js';
import './locales/composer-director.js';
import { createVideoModelNotice } from './composer-video-model-notice.js';
import { createImageEditSourcePicker } from './image-edit-source-picker.js';
import { newComposerEnvironment } from './composer-execution-environment.js';
import { renderComposerExecution, paintComposerExecution } from './composer-execution.js';
import { resolveDirectorExecution, resolveDirectorProductionExecution } from './composer-director-execution.js';
import { videoModelChoices } from './composer-video-models.js';
import { createComposerLoraPicker } from './composer-lora-picker.js';
import { samplingLoraMatches, samplingProfileLoras } from './composer-video-sampling.js';
import { renderComposerWorkbar, paintComposerWorkbar, renderWorkDialogs, renderSavedWorkRow, renderSavedWorkControls, workText } from './composer-workbar.js';
import { renderComposerIconButton } from './composer-controls.js';
import { createFolderPicker } from './folder-picker.js';
import { isExternalDirectorWork, renderExternalDirectorWork, createExternalDirectorReview, externalDirectorReviewRoute } from './composer-director-authoring.js';

const tr = (key, values) => t('composerDirector.' + key, values);
const clone = value => JSON.parse(JSON.stringify(value));
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[character]));
const activeAI = project => ['queued', 'running', 'planning', 'revising', 'canceling'].includes(project?.ai?.status);
const aiActions = ['story','plan','review','revise'];
const aiFailureId = project => project?.ai?.status === 'failed' ? JSON.stringify([project.id,project.ai.id || '',project.ai.operation || '',project.ai.finishedAt || project.ai.updatedAt || '',typeof project.ai.error === 'string' ? project.ai.error : project.ai.error?.message || '']) : '';
const activeProduction = project => ['queued','running','canceling'].includes(project?.production?.status);
const activeRun = project => ['running', 'queued', 'stopping', 'exporting'].includes(project?.execution?.status) || ['running', 'queued', 'stopping'].includes(project?.execution?.run?.status) || project?.execution?.exports?.some(item => ['exporting', 'canceling'].includes(item.status));
// Tabs and saved-work rows only need document identity and operation status.
// Keep the detailed open project out of the list cache as well as the list API.
const projectListEntry = project => ({
  ...Object.fromEntries(['id','revision','name','createdAt','updatedAt','savedAt','saveKind','deletedAt'].filter(key => project[key] !== undefined).map(key => [key,project[key]])),
  ...(isExternalDirectorWork(project) ? {authoring:{mode:project.authoring.mode,genre:project.authoring.genre,state:project.authoring.state}} : {}),
  ai:project.ai ? {status:project.ai.status} : null,
  production:project.production ? {status:project.production.status} : null,
  execution:project.execution ? {status:project.execution.status,run:project.execution.run ? {status:project.execution.run.status} : null,exports:(project.execution.exports || []).map(item => ({status:item.status}))} : null
});
const supersededExecutionFailure = project => {
  const execution = project?.execution;
  if (execution?.status !== 'failed') return false;
  if (activeAI(project) || activeProduction(project) || activeRun(project)) return true;
  const failedAt = Date.parse(execution.run?.finishedAt || execution.finishedAt || execution.run?.updatedAt || execution.updatedAt || execution.run?.startedAt || execution.startedAt);
  // Compare operation starts, not project revisions or progress updates. A
  // later AI/preparation attempt owns presentation; its outcome never erases
  // the older run, playable takes, or their saved failure diagnostics.
  return [project.ai,project.production].some(operation => operation?.status && Date.parse(operation.startedAt || operation.createdAt) > failedAt);
};
const executionFailure = project => {
  if (project?.execution?.status !== 'failed' || supersededExecutionFailure(project)) return '';
  const errors = [project.execution.error,project.execution.run?.error];
  return errors.map(error => typeof error === 'string' ? error : error?.message || '').find(Boolean) || tr('error');
};
const productionFailure = project => {
  const production = project?.production;
  if (production?.status !== 'failed' || activeAI(project) || activeRun(project)) return '';
  // Retain the failed production receipt, but let a later story/plan attempt
  // own the shared dock instead of repainting its outcome with an older error.
  const ai = project?.ai;
  if (['story','plan','revise'].includes(ai?.operation) && ['complete','failed'].includes(ai.status)
    && Date.parse(ai.createdAt) > Date.parse(production.finishedAt || production.updatedAt || production.startedAt)) return '';
  // A later video run supersedes a failed preparation attempt. Until then its
  // error belongs to the whole generate action, including the Takes screen.
  if (Date.parse(project?.execution?.run?.startedAt) > Date.parse(production.startedAt)) return '';
  return typeof production.error === 'string' ? production.error : production.error?.message || '';
};

// New work selects a complete installed recipe. Opening an existing work must
// never apply this preference or overwrite its chosen files and sampling.
export function directorNewVideoDefaults(catalog) {
  const recipes = (catalog?.recipes || []).filter(item=>item.id!=='minimax-h3-ref2va');
  const h3 = recipes.find(item => item.id === 'fasth3-omni');
  const profile = h3?.samplingProfiles?.find(item => item.id === 'fasth3-omni-8step' && item.available !== false);
  if (h3?.available && profile && videoModelChoices(h3,h3.defaults).current.ready) return { recipeId:h3.id,
    videoSettings:{...clone(h3.defaults),samplingProfileId:profile.id,steps:profile.steps ?? 8,
      loras:samplingProfileLoras(h3,h3.defaults?.loras || [],profile.id),random:true} };
  const ready = recipes.find(item => item.available && videoModelChoices(item,item.defaults).current.ready);
  const recipe = ready || h3 || recipes[0];
  return {recipeId:recipe?.id || 'minimax-h3',videoSettings:clone(recipe?.defaults || {})};
}
export function directorDeferredVideoDefaults(catalog, project) {
  if (!catalog?.recipes?.length || !project || isExternalDirectorWork(project) || Object.keys(project.videoSettings || {}).length
    || project.recipeId && project.recipeId !== 'minimax-h3' || project.plan || project.production || project.execution
    || activeAI(project)) return null;
  const defaults = directorNewVideoDefaults(catalog);
  return Object.keys(defaults.videoSettings).length ? defaults : null;
}
const fields = ['name', 'idea', 'script', 'style', 'targetSeconds', 'language', 'spokenLanguage', 'modelId', 'analysisModelId', 'story', 'environmentId', 'recipeId', 'videoSettings', 'references', 'plan', 'comments'];
// An absent story is not an authored edit; plan:null still clears a plan.
const authored = project => Object.fromEntries(fields.filter(key => project?.[key] !== undefined && !(key === 'story' && project[key] === null)).map(key => [key, clone(project[key])]));
const modelFields = [['primary','primary'], ['secondary','secondary'], ['textEncoder','textEncoders'], ['projection','projections'], ['vae','vaes'], ['audioVae','audioVaes']];
const canonicalSettings = value => Array.isArray(value) ? value.map(canonicalSettings) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key,canonicalSettings(value[key])])) : value;

function renderShotTimeline(project, shot) {
  const timeline = shot?.timeline;
  if (timeline?.version !== 1 || !Array.isArray(timeline.segments) || !timeline.segments.length) return '';
  const entities = [...(project?.story?.characters || []),...(project?.story?.locations || []),...(project?.story?.continuityGroups || project?.story?.continuity?.groups || []).flatMap(group => group.props || []),...(timeline.opening?.props || [])];
  const name = id => entities.find(entity => entity.id === id)?.name || entities.find(entity => entity.id === id)?.description || id;
  const row = (label, text) => text === undefined || text === null || text === '' ? '' : `<div><dt>${escape(label)}</dt><dd>${escape(text)}</dd></div>`;
  const stateRows = state => ['presence','position','facing','travel','pose'].map(key => row(tr('timeline_'+key),key === 'presence' && state?.[key] ? tr('timelinePresence_'+state[key]) : state?.[key])).join('');
  const cueRow = cue => `<p class="cd-timeline-story-event"><strong>${escape(tr('timelineStoryEvent'))}</strong><span>${escape(cue.text)}</span></p>`;
  const dialogueRow = (line, ordered = false) => `<p class="cd-timeline-dialogue"><strong>${escape(name(line.characterId))} · ${escape(tr(ordered ? 'timelineSpeech' : 'shotDialogue'))}</strong><span>${escape(line.text)}${line.delivery ? `<small>${escape(line.delivery)}</small>` : ''}</span></p>`;
  return `<h4>${escape(tr('shotTimeline'))}</h4><p class="cd-muted">${escape(tr('shotTimelineHelp'))}</p><ol class="cd-timeline-segments">${timeline.segments.map(segment => {
    const actors = Object.entries(segment.actors || {});
    const cues = Array.isArray(segment.sourceCues) ? segment.sourceCues : [], dialogue = segment.dialogue || [];
    const sequence = Array.isArray(segment.sourceSequence) ? segment.sourceSequence : null;
    const ordered = sequence?.map(item => ({kind:item.kind,value:(item.kind === 'cue' ? cues : item.kind === 'dialogue' ? dialogue : []).find(value => value.index === item.index)}));
    // Incomplete saved ordering metadata must not hide any original source row.
    const hasSourceOrder = ordered && ordered.length === cues.length + dialogue.length && ordered.every(item => item.value) && new Set(sequence.map(item => `${item.kind}:${item.index}`)).size === ordered.length;
    const sourceRows = hasSourceOrder ? ordered.map(item => item.kind === 'cue' ? cueRow(item.value) : dialogueRow(item.value,true)).join('') : cues.map(cueRow).join('');
    const dialogueRows = hasSourceOrder ? '' : dialogue.map(line => dialogueRow(line)).join('');
    const actorRows = actors.filter(([,actor]) => typeof actor?.action === 'string' && actor.action.trim())
      .map(([id,actor]) => `<p class="cd-timeline-actor"><strong>${escape(name(id))}</strong><span>${escape(actor.action)}</span></p>`).join('');
    const camera = segment.camera || {}, sound = segment.sound || {};
    const cameraSummary = camera.direction || [camera.shotSize,camera.angle,camera.movement].filter(Boolean).join(' · ');
    const endStates = actors.map(([id,actor]) => `<div class="cd-timeline-state"><strong>${escape(name(id))}</strong><dl>${stateRows(actor.endState)}</dl></div>`).join('');
    const propChanges = Object.entries(segment.propChanges || {}).map(([id,change]) => `<div class="cd-timeline-state"><strong>${escape(name(id))}</strong><dl>${['exists','location','ownerId','visibility'].map(key => row(tr('timeline_'+key),key === 'ownerId' ? change[key] ? name(change[key]) : change[key] === '' ? tr('timelineNoOwner') : undefined : typeof change[key] === 'boolean' ? tr(change[key] ? 'timelinePresent' : 'timelineAbsent') : change[key])).join('')}</dl></div>`).join('');
    const cameraRows = ['shotSize','angle','movement','focusEntityId','framedActorIds','endPicture'].map(key => row(tr('timeline_'+key),key === 'focusEntityId' ? camera[key] ? name(camera[key]) : undefined : key === 'framedActorIds' ? (camera[key] || []).map(name).join(', ') || tr('timelineNoVisibleCast') : key === 'endPicture' && camera[key] ? tr('timelinePicture_'+camera[key]) : camera[key])).join('');
    return `<li class="cd-timeline-segment"><strong class="cd-timeline-time">${escape(tr('timelineSeconds',{start:segment.startSeconds,end:segment.endSeconds}))}</strong><div class="cd-timeline-directions">${sourceRows}${actorRows}${cameraSummary ? `<p><strong>${escape(tr('timelineCamera'))}</strong><span>${escape(cameraSummary)}</span></p>` : ''}${['ambience','effects','music'].filter(key => sound[key]).map(key => `<p><strong>${escape(tr(key === 'effects' ? 'timelineAdditionalEffects' : 'sound_'+key))}</strong><span>${escape(sound[key])}</span></p>`).join('')}${dialogueRows}<details class="cd-timeline-result"><summary>${escape(tr('timelineResult'))}</summary>${endStates}${propChanges}<dl class="cd-timeline-camera">${cameraRows}</dl></details></div></li>`;
  }).join('')}</ol>`;
}

// Match the execution compiler's merge, including explicitly cleared files,
// zero seeds and audio off. Displaying defaults does not change the draft.
export function directorVideoSettings(recipe, saved = {}) {
  return { ...clone(recipe?.defaults || {}), ...clone(saved), recipeId:recipe?.id || saved.recipeId,
    models:{...clone(recipe?.defaults?.models || {}),...clone(saved.models || {})},
    output:{...clone(recipe?.defaults?.output || {}),...clone(saved.output || {})} };
}

export function safeDirectorMediaUrl(value) {
  if (typeof value !== 'string' || !/^\/api\/(comfy|director|gallery)\//.test(value) || /[\\\u0000-\u0020]/.test(value)) return '';
  try { const parsed = new URL(value, 'http://awiw.local'); return parsed.origin === 'http://awiw.local' && /^\/api\/(comfy|director|gallery)\//.test(parsed.pathname) && !/%(?:2e|2f|5c)/i.test(parsed.pathname) ? value : ''; } catch { return ''; }
}

// Keep the saved selection distinct from a take being previewed. Viewing an old
// take must never silently choose it for the film.
export function directorShotTakes(project, shotId) {
  const output = project?.execution?.shots?.find(item => item.id === shotId);
  const scene = project?.execution?.videoProject?.scenes?.find(item => item.id === shotId);
  return (output?.takes || scene?.candidates || []).filter(item => item.status === 'complete').map(item => ({...item,selected:item.selected === true || item.promptId === (output?.selectedPromptId || scene?.selectedCandidateId)}));
}

export function directorTakeSelectable(take) {
  return Boolean(take && !take.stale && take.selectable !== false && (!take.qualityReview?.required || take.qualityReview.status === 'passed' && take.qualityReview.passed === true));
}

export function directorTakeElapsed(take, now = Date.now()) {
  const start = Date.parse(take?.startedAt), end = ['queued','running'].includes(take?.status) ? now : Date.parse(take?.finishedAt);
  return Number.isFinite(start) && Number.isFinite(end) && end >= start ? end-start : null;
}

export function directorStoryMode(project) {
  return project?.script?.trim() ? 'script' : project?.idea?.trim() ? 'idea' : project?.references?.some(reference => reference.sourceId) ? 'references' : 'random';
}

// Inspiration images do not become film footage merely by being uploaded.
// Readiness comes from the server's current material fingerprints.
export function directorManagedStory(project) {
  return Boolean(project?.story && project?.plan?.storyId === project.story.id);
}
// This identifies the server's authored-scene delivery path, not a review or
// visual approval. Older plans keep their existing material/review contract.
export function directorSimplePlan(project) {
  return directorManagedStory(project) && project.plan.simplePlan?.version === 'source-scenes-v1'
    && project.plan.simplePlan.source === 'authored-scenes';
}
export function directorShotImageReady(project, shot) {
  if (directorSimplePlan(project)) return Boolean(shot?.sourceId);
  if (!directorManagedStory(project)) return Boolean(shot?.sourceId);
  return Boolean(shot?.sourceId && project.materialState?.readyShotIds?.includes(shot.id));
}
function directorRequiredPlanReviewBlocked(project) {
  return directorManagedStory(project) && !directorSimplePlan(project) && Boolean(project.planSemanticReview) && project.planSemanticReview.status !== 'passed';
}
export function directorStoryPlanReady(project) {
  return !directorManagedStory(project) || project.story.status === 'confirmed' && project.plan.storyFingerprint === project.story.fingerprint
    && !directorRequiredPlanReviewBlocked(project);
}

// The editor uses readable aliases, while persisted prompts keep immutable
// identities. An editor's alias table stays fixed while it has keyboard focus.
export function directorReferencePrompt(prompt, references = [], prefix = 'Reference') {
  const tokens = references.map((reference,index) => ({
    display:`[${prefix} ${index+1}: ${String(reference.label || prefix+' '+(index+1)).replace(/[\[\]]/g,match => match === '[' ? '(' : ')').replace(/\s+/g,' ').trim()}]`,
    stored:`<Reference ${reference.id}>`, id:reference.id
  }));
  const byId = new Map(tokens.map(token => [token.id,token.display]));
  return {text:String(prompt || '').replace(/<Reference\s+([^<>]+)>/gi,(span,id) => byId.get(id.trim()) || span),tokens};
}

export function directorStoredReferencePrompt(text, tokens = []) {
  const aliases = new Map(tokens.map(token => [token.display,token.stored]));
  if (!aliases.size) return String(text || '');
  const pattern = [...aliases.keys()].map(token => token.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
  return String(text || '').replace(new RegExp(pattern,'g'),token => aliases.get(token));
}

export function createDirectorComposer({ icon = () => '', escapeHtml = escape, toast = () => {}, navigate = () => {}, fetcher = (...args) => fetch(...args), pollMs = 2000, idleRefreshMs = 30000 } = {}) {
  const esc = escapeHtml;
  let host, events, requests, timer, saveTimer, generation = 0, readSerial = 0, statusRead = 0, catalogRead = 0, deliveryRead = 0, runtimeRead = 0, runtimeFingerprint = '', runtimeUnavailable = false, pollBusy = false, saveQueue = Promise.resolve(), editVersion = 0, inspectorKey = '', boardMarkup = '', previewKey = '', filmPreviewKey = '', sourceTarget, workspaceLoaded = false, workspaceKnown = false, wantedProjectId = '';
  const workspaceKey = 'awiw.director.workspace.v1';
  let previewPlaybackErrorKey = '';
  let lastFullRead = {id:'',at:0}, visibilityRefresh = false;
  let requestedReviewLink = null, reviewNavigationSerial = 0, reviewNavigationInProgress = false;
  const dirtyFields = new Set();
  const state = { project:null, projects:[], openIds:[], dismissedAiFailures:{}, selected:'', previewTakeId:'', selectedExportId:'', filmPlaybackError:false, activeSection:'', models:[], status:null, environments:[], generationEnvironmentId:'', runtimePreference:'', catalog:null, catalogError:'', upscaleCatalog:null, upscaleEnvironment:'', delivery:{mode:'original',model:'',vae:'',saveFolder:''}, productionCatalog:null, productionError:'', productionLoading:false, imageRecipeId:'', musicRecipeId:'', musicStyle:'', musicLyrics:'', statusError:'', error:'', progressError:'', conflict:false, dirty:false, saving:false, loading:true, action:'', example:false, sourceInfo:new Map() };
  const shot = () => state.project?.plan?.shots?.find(item => item.id === state.selected);
  const shots = () => state.project?.plan?.shots || [];
  const recipe = () => state.catalog?.recipes?.find(item => item.id === state.project?.recipeId);
  const effectiveSettings = () => directorVideoSettings(recipe() || {id:state.project?.recipeId,defaults:state.project?.execution?.videoProject?.scenes?.[0]?.settings},state.project?.videoSettings);
  const upscaleEngine = () => state.upscaleCatalog?.engines?.find(item => item.id === 'seedvr2');
  const upscaleReady = () => state.upscaleCatalog?.ready === true && upscaleEngine()?.ready === true && upscaleEngine().models?.includes(state.delivery.model) && upscaleEngine().vaes?.includes(state.delivery.vae);
  const modelSelection = () => videoModelChoices(recipe(),effectiveSettings()).current;
  const samplingRequirement = () => {
    const settings = effectiveSettings(), profiles = recipe()?.samplingProfiles || [], profile = profiles.find(item => item.id === (settings.samplingProfileId || 'base'));
    const matches = samplingLoraMatches;
    if ((settings.loras || []).some(row => profiles.some(sampling => matches(sampling,row) && sampling.id !== profile?.id))) return tr('loraProfileMismatch');
    if (!profile) return settings.samplingProfileId && profiles.length ? tr('profileUnavailable') : '';
    if (profile.available === false) return profile.missingNodes?.length ? tr('profileMissingNodes',{nodes:profile.missingNodes.join(', ')}) : tr('profileMissingLora',{name:profile.loraFileName || tr('matchingLora')});
    if (profile.loraRequired) { const rows = (settings.loras || []).filter(row => matches(profile,row)); if (rows.length !== 1 || !profile.matchingLoras?.includes(rows[0].name)) return tr('profileLoraRequired'); if (Number(rows[0].strengthModel ?? rows[0].weight ?? 1) !== 1 || Number(rows[0].strengthClip ?? 0) !== 0 || ![undefined,'both'].includes(rows[0].phase)) return tr('profileLoraWeight'); }
    return '';
  };
  const referenceMode = () => recipe()?.supportsReferenceImages === true || recipe()?.modes?.includes('reference');
  const recipeName = item => item.id === 'minimax-h3-ref2va' ? tr('retiredRef2va') : ['minimax-h3','ltx23','wan22-i2v'].includes(item.id) ? tr('recipe_'+item.id) : item.name || item.id;
  const profileName = item => item.id === 'base' ? tr('profile_'+item.id) : item.name || item.id;
  const referencePrompt = text => directorReferencePrompt(text,[...(state.project?.references || []),...(state.project?.materials?.artifacts || [])],tr('referenceToken'));
  const aiStatusMessage = () => state.statusError || (state.status?.requiresModelSelection && !currentModel() ? tr('aiChooseModel') : state.status?.ready === false ? tr('aiPrepareWriter') : !state.models.length ? tr('noAI') : currentModel() ? tr('aiReady') : tr('aiChooseModel'));
  const managedStory = () => directorManagedStory(state.project);
  const simplePlan = () => directorSimplePlan(state.project);
  const missingShotImage = item => simplePlan() ? false : managedStory() ? !directorShotImageReady(state.project,item) : recipe()?.modes?.includes('image') && !recipe()?.modes?.includes('text') && (!referenceMode() && item?.connection === 'continue' ? false : !item?.sourceId);
  const missingReferences = item => simplePlan() ? false : managedStory() ? missingShotImage(item) : referenceMode() && !(item?.referenceIds || []).some(refId => state.project?.references?.some(reference => reference.id === refId && reference.sourceId));
  const invalidSettings = () => [...host.querySelectorAll('[data-cd-setting][type=number]:not(:disabled),[data-cd-lora-weight]:not(:disabled)')].some(element => !element.checkValidity());
  const settingsSummary = settings => !settings?.width || !settings?.height ? '' : `${settings.width} × ${settings.height} · ${settings.fps} fps · ${tr('stepCount',{count:settings.steps})} · ${tr(settings.generateAudio ? 'audioOn' : 'audioOff')} · ${settings.random ? tr('randomSeed') : tr('fixedSeed',{seed:settings.seed ?? 0})}`;
  const modelRequirement = () => state.project?.recipeId==='minimax-h3-ref2va'?tr('retiredRef2va'):!state.environments.length ? tr('noEnvironment') : state.catalogError || (!state.catalog ? tr('noCatalog') : !modelSelection().ready ? modelSelection().reason || tr('missingModels') : '');
  const videoRequirement = () => modelRequirement() || samplingRequirement();
  const working = () => activeAI(state.project) || activeRun(state.project) || activeProduction(state.project);
  const currentModel = () => {
    const available = modelId => state.models.find(row => row.id === modelId && row.available !== false);
    return available(state.project?.modelId) || available(state.status?.textModelId);
  };
  const locked = () => !state.project || working() || Boolean(state.action) || state.conflict;
  const switchingBlocked = () => state.loading || Boolean(state.action) || state.saving || state.conflict;
  const button = (action, text, disabled = false, extra = '') => `<button type="button" class="button${['story','confirm-story','plan','generate','export'].includes(action) ? ' primary' : ''}" data-cd-action="${action}" ${disabled ? 'disabled' : ''} ${extra}>${esc(text)}</button>`;
  const input = (key, text, value = '', options = '') => `<label class="cd-field"><span>${esc(text)}</span><input data-cd-field="${key}" value="${esc(value)}" ${options}></label>`;
  const textarea = (key, text, placeholder) => `<label class="cd-field"><span>${esc(text)}</span><textarea data-cd-field="${key}" placeholder="${esc(placeholder)}"></textarea></label>`;
  const option = (value, label, disabled=false) => `<option value="${esc(value)}"${disabled?' disabled':''}>${esc(label)}</option>`;
  const id = () => globalThis.crypto?.randomUUID?.() || 'director-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  const route = suffix => '/api/director/projects/' + encodeURIComponent(state.project.id) + (suffix || '');
  const externalReview = createExternalDirectorReview({tr,escape:esc,request:api,requestId:id,
    onBusy:busy => { state.action = busy ? 'external-review' : state.action === 'external-review' ? '' : state.action; if (host) paintWorkbar(); },
    reload:async (projectId,binding) => {
      const own = generation, serial = ++readSerial, latest = await api('/api/director/projects/' + encodeURIComponent(projectId));
      const delivery = state.project?.externalFilm?.delivery;
      if (!host || generation !== own || serial !== readSerial || state.project?.id !== projectId || latest.revision < state.project.revision
        || !delivery || Object.entries(binding).some(([key,value]) => delivery[key === 'deliveryId' ? 'id' : key] !== value)) return null;
      accept(latest); lastFullRead = {id:projectId,at:Date.now()}; paint(); return latest;
    }});
  const environmentRoute = suffix => '/api/comfy/environments/' + encodeURIComponent(state.project.environmentId) + '/video/' + suffix;
  const noticeKey = () => JSON.stringify([generation, state.project?.id, state.generationEnvironmentId, state.project?.recipeId]);
  const notice = createVideoModelNotice({ fetcher, escapeHtml:esc, onChange:() => paintActions() });
  const picker = createImageEditSourcePicker({ escapeHtml:esc, icon, fetcher, assetsOnly:true,
    getMessage:key => ({assetsTitle:tr(sourceTarget?.kind === 'reference' ? 'referencePickerTitle' : 'startingPickerTitle'),assetsDescription:tr(sourceTarget?.kind === 'reference' ? 'referencePickerHelp' : 'startingPickerHelp'),choose:tr(sourceTarget?.kind === 'reference' ? 'addReference' : 'useStartingImage')})[key],
    onChoose:value => importSource({assetId:value.assetId}, sourceTarget) });
  const folderPicker = createFolderPicker({esc,
    nativePick:async ({initialPath,signal}) => { const response = await fetcher('/api/directories/pick',{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({initialPath}),signal}); const result = await response.json(); if (!response.ok) throw new Error(result.error?.message || tr('error')); return result; },
    browseDirectories:async (path,{signal}) => { const response = await fetcher('/api/directories?path='+encodeURIComponent(path || ''),{signal}); const result = await response.json(); if (!response.ok) throw new Error(result.error?.message || tr('error')); return result; }});
  const loraPicker = createComposerLoraPicker({escapeHtml:esc,fetcher,getSelectedNames:() => (effectiveSettings().loras || []).map(row => row.name),onAdd:row => {
    if (locked()) throw new Error(tr('busy'));
    const rows = [...(effectiveSettings().loras || []),{name:row.name,strengthModel:row.strengthModel ?? 1,strengthClip:recipe()?.loraSupport?.clip === false ? 0 : row.strengthClip ?? 1,phase:'both'}];
    const profile = recipe()?.samplingProfiles?.find(item => samplingLoraMatches(item,row) && item.available !== false);
    if (profile) applySamplingProfile(profile.id,rows);
    else { if (rows.length > 16) throw new Error(tr('loraLimit')); state.project.videoSettings.loras = rows; changed('videoSettings'); paint(); }
  }});

  function applySamplingProfile(profileId, rows = effectiveSettings().loras || []) {
    if (locked()) return;
    const profile = recipe()?.samplingProfiles?.find(item => item.id === profileId);
    let loras;
    try { loras = samplingProfileLoras(recipe(),rows,profileId); }
    catch(error) { if (error.code === 'sampling_lora_limit') throw new Error(tr('loraLimit')); throw error; }
    state.project.videoSettings = {...state.project.videoSettings,samplingProfileId:profileId,loras,...(profile?.steps !== undefined ? {steps:profile.steps} : {})};
    if (state.error === tr('loraLimit')) state.error = '';
    changed('videoSettings'); paint();
  }

  function readWorkspace() {
    if (workspaceLoaded) return; workspaceLoaded = true;
    try { const raw = host.ownerDocument.defaultView.localStorage.getItem(workspaceKey); workspaceKnown = raw !== null; const saved = JSON.parse(raw || '{}'); state.openIds = [...new Set((Array.isArray(saved.openIds) ? saved.openIds : []).filter(id => typeof id === 'string'))]; wantedProjectId = typeof saved.activeId === 'string' ? saved.activeId : ''; state.dismissedAiFailures = Object.fromEntries(Object.entries(saved.dismissedAiFailures || {}).filter(([,value]) => typeof value === 'string').slice(-300)); } catch { state.openIds = []; wantedProjectId = ''; }
  }
  function persistWorkspace() {
    workspaceKnown = true; wantedProjectId = state.project?.id || '';
    try { host?.ownerDocument.defaultView.localStorage.setItem(workspaceKey,JSON.stringify({openIds:state.openIds,activeId:wantedProjectId,...(Object.keys(state.dismissedAiFailures).length ? {dismissedAiFailures:state.dismissedAiFailures} : {})})); } catch { /* Server drafts remain usable when browser storage is unavailable. */ }
  }
  function savedAiFailure() {
    const project = state.project, failureId = aiFailureId(project);
    if (!failureId || state.dismissedAiFailures[project.id] === failureId || activeRun(project) || activeProduction(project) || aiActions.includes(state.action)) return '';
    return typeof project.ai.error === 'string' ? project.ai.error || tr('error') : project.ai.error?.message || tr('error');
  }
  function dismissAiFailure() {
    const failureId = aiFailureId(state.project); if (!failureId) return;
    // Retire only this displayed attempt. Its saved diagnostic and previous
    // story/plan remain intact, and a subsequent failed attempt is still shown.
    state.dismissedAiFailures[state.project.id] = failureId;
    state.dismissedAiFailures = Object.fromEntries(Object.entries(state.dismissedAiFailures).slice(-300));
    persistWorkspace();
  }
  function clearProject() {
    readSerial++; clearTimeout(saveTimer); state.project = null; state.selected = ''; state.previewTakeId = ''; state.activeSection = ''; state.dirty = false; dirtyFields.clear(); state.conflict = false; state.error = ''; state.progressError = ''; state.example = false; inspectorKey = ''; previewKey = ''; boardMarkup = ''; state.delivery.mode = 'original'; lastFullRead = {id:'',at:0}; visibilityRefresh = false; persistWorkspace();
  }
  function workbarView() {
    const disabled = switchingBlocked(), tabs = state.openIds.map(id => state.projects.find(item => item.id === id && !item.deletedAt)).filter(Boolean).map(item => ({id:item.id,title:item.id === state.project?.id ? state.project.name : item.name}));
    const tools = `<span class="cd-save-status" data-cd-save-status role="status"></span>${state.project && !isExternalDirectorWork(state.project) ? renderComposerIconButton({icon:'pencil',label:workText('rename'),className:'composer-control-bare',disabled:disabled || working(),attributes:'data-cd-action="rename" aria-haspopup="dialog"'})+button('save',tr('save'),disabled) : ''}${renderComposerIconButton({icon:'refresh-cw',label:tr('refresh'),className:'composer-control-bare',disabled:state.loading || Boolean(state.action),attributes:'data-cd-action="refresh"'})}`;
    return renderComposerWorkbar({kind:'director',tabs,activeId:state.project?.id || '',disabled,titleLabel:workText('works'),newAttributes:'data-cd-action="new"',openAttributes:'data-cd-action="open-work" aria-haspopup="dialog"',tabAttributes:id => `data-cd-action="open-project" data-cd-project-id="${esc(id)}"`,closeAttributes:id => `data-cd-action="close-project" data-cd-project-id="${esc(id)}"`,toolsHtml:tools});
  }
  function paintWorkbar() { paintComposerWorkbar(host?.querySelector('[data-cd-workbar]'),workbarView()); }
  function paintSavedWork() {
    const dialog = host?.querySelector('[data-work-picker]'); if (!dialog?.open) return;
    const query = dialog.querySelector('[data-work-query]').value.toLocaleLowerCase(), items = state.projects.filter(item => !item.deletedAt && (item.name || '').toLocaleLowerCase().includes(query)), disabled = switchingBlocked();
    const controls = renderSavedWorkControls(), controlHost = dialog.querySelector('[data-work-list-controls]'); if (controlHost.innerHTML !== controls) controlHost.innerHTML = controls;
    const rows = items.map(item => renderSavedWorkRow({id:item.id,title:item.id === state.project?.id ? state.project.name : item.name,saveKind:item.saveKind,detail:isExternalDirectorWork(item) ? tr('externalAuthoring') : '',date:item.savedAt || item.updatedAt ? new Date(item.savedAt || item.updatedAt).toLocaleString(getLocale()) : '',disabled,openAttributes:`data-cd-action="open-project" data-cd-project-id="${esc(item.id)}"`,deleteAttributes:`data-cd-action="delete-project" data-cd-project-id="${esc(item.id)}"${activeAI(item) || activeRun(item) || activeProduction(item) ? ' disabled' : ''}`})).join('') || `<p class="composer-saved-work-empty">${esc(workText(query ? 'noMatches' : 'empty'))}</p>`;
    const list = dialog.querySelector('[data-work-list]'); if (list.dataset.markup !== rows) { const focused = host.ownerDocument.activeElement, selected = focused?.closest('[data-saved-work]')?.dataset.savedWork, action = focused?.dataset.cdAction, scroll = list.scrollTop; list.innerHTML = rows; list.dataset.markup = rows; list.scrollTop = scroll; if (selected && action) [...list.querySelectorAll('[data-cd-action]')].find(element => element.dataset.cdAction === action && element.closest('[data-saved-work]')?.dataset.savedWork === selected)?.focus({preventScroll:true}); }
  }

  async function api(url, body) {
    const Controller = host?.ownerDocument.defaultView?.AbortController || globalThis.AbortController, request = new Controller(), parent = requests?.signal;
    const abort = () => request.abort(); parent?.addEventListener('abort',abort,{once:true});
    let expired = false; const deadline = body === undefined ? setTimeout(() => { expired = true; request.abort(); },url.includes('/video/catalog') ? 12000 : 6000) : null;
    try {
      const response = await fetcher(url, { signal:request.signal, headers:{ 'X-AWIW-Request':'1', ...(body !== undefined ? {'Content-Type':'application/json'} : {}) }, ...(body !== undefined ? {method:'POST', body:JSON.stringify(body)} : {}) });
      const value = await response.json();
      if (!response.ok) throw Object.assign(new Error(value?.error?.message || value?.message || tr('error')), { status:response.status, code:value?.error?.code });
      return value?.project || value;
    } catch(error) { if (expired) throw new Error(tr('requestTimeout')); throw error; }
    finally { clearTimeout(deadline); parent?.removeEventListener('abort',abort); }
  }
  function showError(error) { if (!host || error?.name === 'AbortError') return; const conflict = error.status === 409 && (error.code === 'director_revision_conflict' || /revision|conflict|project changed/i.test(error.message)); state.error = conflict ? tr('conflict') + ' ' + error.message : error.message || tr('error'); if (conflict) state.conflict = true; paint(); }
  function accept(project, { preserve = false } = {}) {
    if (!project?.id) throw new Error(tr('error'));
    if (state.project?.id !== project.id) { state.activeSection = ''; state.selectedExportId = ''; state.productionCatalog = null; state.productionLoading = false; state.productionError = ''; state.delivery.saveFolder = ''; }
    const local = preserve && state.project?.id === project.id ? Object.fromEntries([...dirtyFields].filter(key => state.project[key] !== undefined).map(key => [key,clone(state.project[key])])) : null;
    state.project = clone(project); if (local) Object.assign(state.project, local);
    if (!state.openIds.includes(project.id)) state.openIds.push(project.id);
    state.project.videoSettings ||= {}; state.project.comments ||= []; state.project.references ||= [];
    if (!shots().some(item => item.id === state.selected)) state.selected = shots()[0]?.id || '';
    const index = state.projects.findIndex(item => item.id === project.id), summary = projectListEntry(project); if (index >= 0) state.projects[index] = summary; else state.projects.unshift(summary); persistWorkspace();
  }
  function selectRuntime() {
    const receipt = state.project?.execution, rows = state.environments;
    const ready = row => row?.runtimeState === 'ready' || row?.runtimeState === undefined && row?.connection === 'connected';
    // Sources and saved results retain their project owner. Only the next
    // execution follows live availability; admitted work keeps its own target.
    if (activeAI(state.project)) state.generationEnvironmentId = state.project.ai.executionEnvironmentId || state.generationEnvironmentId || state.project?.environmentId || '';
    else if (activeProduction(state.project)) state.generationEnvironmentId = state.project.production.executionEnvironmentId || state.project.production.environmentId || state.generationEnvironmentId || state.project?.environmentId || '';
    else if (activeRun(state.project)) state.generationEnvironmentId = receipt?.run?.executionEnvironmentId || receipt?.executionEnvironmentId || state.generationEnvironmentId || state.project?.environmentId || '';
    else {
      const explicit = rows.find(row => row.id === state.runtimePreference);
      state.generationEnvironmentId = ready(explicit) ? explicit.id : newComposerEnvironment(rows, state.project?.environmentId).environmentId || '';
    }
    if (state.project && !isExternalDirectorWork(state.project) && !state.project.environmentId && !state.project.execution && state.generationEnvironmentId) { state.project.environmentId = state.generationEnvironmentId; changed('environmentId'); }
    const row = rows.find(item => item.id === state.generationEnvironmentId);
    const signature = JSON.stringify([state.generationEnvironmentId, row?.runtimeState, row?.connection, row?.executionBinding]);
    const targetChanged = runtimeFingerprint !== signature; runtimeFingerprint = signature; if (targetChanged) { state.productionCatalog = null; state.productionLoading = false; state.productionError = ''; } return targetChanged;
  }
  async function syncRuntime({ reload = false, skipUnchangedPaint = false } = {}) {
    if (isExternalDirectorWork(state.project)) return;
    const own = generation, projectId = state.project?.id, serial = ++runtimeRead;
    try {
      const data = await api('/api/comfy/environments');
      if (!host || own !== generation || serial !== runtimeRead || projectId !== state.project?.id) return;
      if (!Array.isArray(data?.items)) throw new Error(tr('noEnvironment'));
      state.environments = data.items;
      const targetChanged = selectRuntime(), recovered = runtimeUnavailable; runtimeUnavailable = false;
      if (targetChanged || reload || recovered) await Promise.allSettled([loadCatalog(),loadStatus()]);
      else if (skipUnchangedPaint) paintExecution();
      else paint();
    } catch(error) {
      if (host && own === generation && serial === runtimeRead && projectId === state.project?.id && error.name !== 'AbortError') { runtimeUnavailable = true; state.catalog = null; state.catalogError = error.message || tr('noCatalog'); paint(); }
    }
  }
  function changed(keys = 'plan') {
    if (isExternalDirectorWork(state.project)) return;
    const changedKeys = Array.isArray(keys) ? keys : [keys];
    if (changedKeys.some(key => ['idea','script','style','targetSeconds','language','spokenLanguage','references','story','plan','modelId','analysisModelId','comments'].includes(key))) dismissAiFailure();
    for (const key of changedKeys) dirtyFields.add(key);
    if (state.project?.story && changedKeys.some(key => ['idea','script','style','targetSeconds','language','spokenLanguage','references'].includes(key))) { state.project.story.status = 'draft'; delete state.project.story.confirmedAt; dirtyFields.add('story'); paintStory(); }
    state.dirty = true; editVersion++; state.error = ''; clearTimeout(saveTimer); saveTimer = setTimeout(() => void flushSave().catch(showError), 650); paintActions(); paintBoard();
  }

  // Every write waits for the previous write. Edits made while saving retain their
  // own snapshot, then save against the revision returned by the preceding write.
  function flushSave({manual = false} = {}) {
    clearTimeout(saveTimer); saveTimer = undefined;
    if (isExternalDirectorWork(state.project)) return Promise.resolve();
    const own = generation;
    const work = async () => {
      let manualPending = manual;
      while (host && own === generation && state.project && (state.dirty || manualPending) && !state.conflict) {
        const target = state.project.id, version = editVersion, payload = {revision:state.project.revision,saveKind:manualPending ? 'manual' : 'auto', ...authored(state.project)};
        state.saving = true; paintActions();
        try {
          const saved = await api(route('/save'), payload);
          if (!host || own !== generation || state.project?.id !== target) return;
          manualPending = false; const preserve = editVersion !== version; accept(saved, {preserve}); state.dirty = preserve; if (!preserve) dirtyFields.clear(); paint();
        } catch (error) { showError(error); throw error; }
        finally { if (own === generation) { state.saving = false; paintActions(); } }
      }
    };
    const next = saveQueue.catch(() => {}).then(work); saveQueue = next; return next;
  }

  function skeleton() {
    return `<section class="cd-workspace">
      <div class="cd-workbar" data-cd-workbar></div><header class="studio-heading cd-studio-heading"><div><h1>${esc(tr('title'))}</h1><span class="studio-kicker">${esc(tr('filmLabel'))}</span></div><p>${esc(tr('subtitle'))}</p></header>
      <nav class="cd-workflow" aria-label="${esc(tr('workflow'))}">${['story','plan','takes','export'].map((step,index) => `<button type="button" data-cd-step="${step}"><span class="cd-step-number">0${index+1}</span><span>${esc(tr('workflow_'+step))}</span><small data-cd-step-state="${step}"></small></button>`).join('')}</nav>
      <section class="cd-engine" aria-label="${esc(tr('generation'))}"><div class="cd-engine-main"><label class="cd-field"><span>${esc(tr('environment'))}</span><select data-cd-field="environmentId"></select></label><label class="cd-field"><span>${esc(tr('recipe'))}</span><select data-cd-field="recipeId"></select></label><label class="cd-field" data-cd-profile-field><span>${esc(tr('samplingProfile'))}</span><select data-cd-setting="samplingProfileId"></select></label><div class="cd-engine-summary"><strong data-cd-settings-summary></strong><p class="cd-muted" data-cd-video-requirement></p><p class="cd-muted" data-cd-profile-help></p></div><details class="cd-engine-details"><summary>${icon('settings')}${esc(tr('settings'))}</summary><div class="cd-settings-body"><div class="cd-model-files" data-cd-settings></div><div class="cd-actions">${button('defaults',tr('defaults'))}${button('launcher',tr('launcher'))}</div></div></details></div></section>
      <div class="cd-message is-error" data-cd-error role="alert" hidden></div><p class="cd-message" data-cd-progress-message role="status" hidden></p>
      <div class="cd-columns">
        <aside class="cd-sidebar">
          <section class="cd-panel" data-cd-section="story"><header class="cd-section-heading"><span>01 · ${esc(tr('workflow_story'))}</span><h3>${esc(tr('story'))}</h3></header>${input('name',tr('name'))}<div class="cd-reference-panel"><div class="cd-storybar"><h3>${esc(tr('references'))}</h3><div class="cd-actions">${button('reference-library',tr('library'))}${button('reference-upload',tr('upload'))}</div></div><p class="cd-muted">${esc(tr('referencesHelp'))}</p><div data-cd-references></div></div>${textarea('idea',tr('sharedDirection'),tr('sharedDirectionHelp'))}${input('style',tr('style'),'',`placeholder="${esc(tr('stylePlaceholder'))}"`)}
            ${input('targetSeconds',tr('target'),60,'type="number" min="4" max="1440" step="1"')}<div class="cd-two"><label class="cd-field"><span>${esc(tr('language'))}</span><select data-cd-field="language">${option('English','English')}${option('Korean','한국어')}</select></label><label class="cd-field"><span>${esc(tr('spokenLanguage'))}</span><select data-cd-field="spokenLanguage" aria-describedby="cd-spoken-language-help">${option('English','English')}${option('Korean','한국어')}</select></label></div><p class="cd-muted" id="cd-spoken-language-help">${esc(tr('spokenLanguageHelp'))}</p>
            <details class="cd-story-options"><summary>${esc(tr('storyOptions'))}</summary>${textarea('script',tr('script'),tr('scriptPlaceholder'))}<div class="cd-two"><label class="cd-field"><span>${esc(tr('localAI'))}</span><select data-cd-field="modelId"></select></label><label class="cd-field"><span>${esc(tr('analysisModel'))}</span><select data-cd-field="analysisModelId"></select></label></div><p class="cd-muted" data-cd-ai-requirement></p>
            <div class="cd-actions">${button('ai-settings',tr('aiSettings'))}</div></details><div class="cd-actions">${button('story',tr('createStory'))}${button('plan',tr('plan'))}${button('cancel-ai',tr('cancelAI'),true)}</div><p class="cd-muted" data-cd-story-mode></p>
          </section>

          <section class="cd-panel cd-story-review" data-cd-story-review><div class="cd-storybar"><h3>${esc(tr('storyDraft'))}</h3><span class="cd-state" data-cd-story-status></span></div><p class="cd-muted" data-cd-story-help></p><div data-cd-story-fields>${['title','synopsis','script'].map(key => `<label class="cd-field"><span>${esc(tr('storyField_'+key))}</span>${key === 'title' ? `<input data-cd-story="${key}">` : `<textarea data-cd-story="${key}"></textarea>`}</label>`).join('')}<details class="cd-story-continuity"><summary>${esc(tr('storyContinuity'))}</summary>${['bible','endingPrompt'].map(key=>`<label class="cd-field"><span>${esc(tr('storyField_'+key))}</span><textarea data-cd-story="${key}"></textarea></label>`).join('')}<div data-cd-story-entities></div></details><details><summary>${esc(tr('referenceObservations'))}</summary><div data-cd-reference-analysis></div></details><div class="cd-actions">${button('confirm-story',tr('confirmStory'))}</div></div></section>
        </aside>
        <main class="cd-center"><div class="cd-storybar" data-cd-section="plan"><div class="cd-section-heading"><span>02 · ${esc(tr('workflow_plan'))}</span><h3>${esc(tr('storyboard'))}</h3><small data-cd-count></small></div><div class="cd-actions">${button('review',tr('reviewPlan'))}${button('example',tr('example'))}${button('add',tr('add'))}</div></div><div data-cd-summary></div><div data-cd-plan-review></div><section class="cd-panel cd-production"><div class="cd-storybar"><h3>${esc(tr('productionMaterials'))}</h3>${button('production-catalog',tr('refreshMaterials'))}</div><p class="cd-muted" data-cd-production-message></p><div class="cd-production-controls"><label class="cd-field"><span>${esc(tr('imageProfile'))}</span><select data-cd-production-field="imageRecipeId"></select></label>${button('production-images',tr('generateReferences'))}${button('production-cancel',tr('stopMaterials'),true)}</div><details class="cd-material-details"><summary>${esc(tr('commonMaterials'))}</summary><div data-cd-production-entities></div></details><details class="cd-music-production"><summary>${esc(tr('optionalSoundtrack'))}</summary><div class="cd-two"><label class="cd-field"><span>${esc(tr('musicEngine'))}</span><select data-cd-production-field="musicRecipeId"></select></label><label class="cd-field"><span>${esc(tr('musicStyle'))}</span><input data-cd-production-field="musicStyle"></label></div><label class="cd-field"><span>${esc(tr('musicLyrics'))}</span><textarea data-cd-production-field="musicLyrics"></textarea></label><div class="cd-actions">${button('production-music',tr('generateSoundtrack'))}</div><div data-cd-production-music></div></details></section><div class="cd-board" data-cd-board></div>
          <section class="cd-review" data-cd-section="takes"><div class="cd-review-header"><div class="cd-section-heading"><span>03 · ${esc(tr('workflow_takes'))}</span><h3>${esc(tr('review'))}</h3></div><small class="cd-muted" data-cd-execution></small></div><div class="cd-progress" data-cd-progress><span></span></div><div class="cd-take-list" data-cd-takes></div><div class="cd-review-media"><div class="cd-stage" data-cd-preview></div><div class="cd-review-info"><p class="cd-muted" data-cd-output-length></p><p class="cd-message is-error" data-cd-stale hidden></p><p class="cd-muted" data-cd-generation-requirement></p><div class="cd-actions" data-cd-take-actions></div></div></div><div class="cd-export-section" data-cd-section="export"><div class="cd-section-heading"><span>04 · ${esc(tr('workflow_export'))}</span><h3>${esc(tr('export'))}</h3></div><p class="cd-muted" data-cd-export-help></p><div class="cd-export-list" data-cd-exports></div></div></section>
        </main>
        <aside class="cd-inspector"><section class="cd-panel" data-cd-inspector></section><section class="cd-panel"><h3>${esc(tr('comments'))}</h3><select data-cd-comment-scope aria-label="${esc(tr('comments'))}">${option('project',tr('projectComment'))}${option('shot',tr('shotComment'))}</select><textarea data-cd-comment placeholder="${esc(tr('commentPlaceholder'))}" aria-label="${esc(tr('comments'))}"></textarea><div class="cd-actions">${button('comment',tr('addComment'))}${button('revise',tr('revise'))}</div><div class="cd-note-list" data-cd-notes></div></section></aside>
      </div>
      ${renderComposerExecution({label:tr('generation'),className:'cd-execution-dock',actions:button('regenerate',tr('regenerate'))+button('stop',tr('stop'))+button('export',tr('export'))+button('generate',tr('generate'))})}
      <input type="file" data-cd-upload accept="image/png,image/jpeg,image/webp,image/avif" hidden><div data-cd-dialogs></div><div data-cd-work-dialogs>${renderWorkDialogs()}</div>
    </section>`;
  }
  function buildStagePages() {
    const doc = host.ownerDocument, columns = host.querySelector('.cd-columns'), sidebar = host.querySelector('.cd-sidebar'), center = host.querySelector('.cd-center'), inspector = host.querySelector('.cd-inspector'), review = host.querySelector('.cd-review'), delivery = host.querySelector('.cd-export-section'), board = host.querySelector('[data-cd-board]');
    columns.classList.add('cd-stage-workspace');
    const page = name => { const element = doc.createElement('section'); element.className = 'cd-step-page cd-'+name+'-page'; element.dataset.cdStagePage = name; element.setAttribute('aria-label',tr('workflow_'+name)); return element; };
    const storyPage = page('story'), planPage = page('plan'), takesPage = page('takes'), exportPage = page('export');
    sidebar.classList.add('cd-story-body'); storyPage.append(sidebar); planPage.append(center,inspector);
    const planSlot = doc.createElement('div'); planSlot.dataset.cdBoardSlot = 'plan'; center.querySelector('[data-cd-summary]').after(planSlot); planSlot.append(board);
    const preparation=center.querySelector('.cd-production'), preparationHeading=preparation.querySelector('.cd-storybar'), imageOptions=doc.createElement('details');
    imageOptions.className='cd-image-options';imageOptions.innerHTML=`<summary>${esc(tr('filmImageOptions'))}</summary>`;
    const imageActions=doc.createElement('div');imageActions.className='cd-actions';preparationHeading.append(imageActions);
    for(const action of ['production-images','production-cancel'])imageActions.append(preparation.querySelector(`[data-cd-action=${action}]`));
    imageOptions.append(preparation.querySelector('[data-cd-action=production-catalog]'),preparation.querySelector('.cd-production-controls'),preparation.querySelector('.cd-material-details'),preparation.querySelector('.cd-music-production'));
    preparation.append(imageOptions);planSlot.before(preparation);
    const takeSelector = doc.createElement('aside'); takeSelector.className = 'cd-takes-selector cd-center'; takeSelector.innerHTML = `<h3>${esc(tr('chooseShot'))}</h3><div data-cd-board-slot="takes"></div>`;
    const takeReview = doc.createElement('main'); takeReview.className = 'cd-takes-content cd-center'; takeReview.append(review); takesPage.append(takeSelector,takeReview);
    delivery.classList.add('cd-panel'); const exportContent = doc.createElement('aside'); exportContent.className = 'cd-center cd-export-content'; exportContent.append(delivery);
    const film = doc.createElement('main'); film.className = 'cd-center cd-film-content';
    film.innerHTML = `<section class="cd-panel cd-film-result"><header class="cd-film-heading"><h3>${esc(tr('finishedFilm'))}</h3><span class="cd-state" data-cd-film-status role="status"></span></header><p class="cd-muted" data-cd-film-message></p><div class="cd-film-body"><div class="cd-film-preview" data-cd-film-preview></div><div class="cd-film-info" data-cd-film-info></div></div><p class="cd-message is-error" data-cd-film-playback-error hidden role="alert">${esc(tr('filmPlaybackError'))} ${button('retry-film-preview',tr('retryPreview'))}</p></section>`;
    exportPage.append(exportContent,film);
    delivery.querySelector('[data-cd-exports]').insertAdjacentHTML('beforebegin',`<h4>${esc(tr('exportHistory'))}</h4>`);
    columns.replaceChildren(storyPage,planPage,takesPage,exportPage);
    for (const marker of columns.querySelectorAll('.cd-section-heading > span')) marker.remove();
    columns.insertAdjacentHTML('beforebegin',`<section class="cd-start-page" data-cd-start><div class="cd-start-copy">${icon('director-board')}<h2>${esc(tr('emptyTitle'))}</h2><p>${esc(tr('startHelp'))}</p><div class="cd-actions">${button('new',tr('new'))}${button('open-work',workText('open'),false,'aria-haspopup="dialog"')}</div></div></section>`);
    const main = host.querySelector('.cd-engine-main'), settingsBody = host.querySelector('.cd-settings-body'), choices = doc.createElement('div'); choices.className = 'cd-engine-choices';
    for (const field of [...main.querySelectorAll(':scope > .cd-field')]) choices.append(field);
    settingsBody.prepend(choices);
    for (const message of [...main.querySelectorAll('[data-cd-video-requirement],[data-cd-profile-help]')]) settingsBody.insertBefore(message,settingsBody.querySelector('[data-cd-settings]'));
    host.querySelector('[data-cd-profile-help]').insertAdjacentHTML('afterend',`<div class="cd-actions" data-cd-profile-repair hidden>${button('apply-profile',tr('applyProfile'))}</div>`);
    main.querySelector('.cd-engine-summary').insertAdjacentHTML('afterbegin','<strong class="cd-engine-name" data-cd-engine-name></strong>');
    const actions = host.querySelector('.composer-execution-actions');
    for (const name of ['story','plan','cancel-ai']) { const control = host.querySelector(`[data-cd-action=${name}]`), parent = control.parentElement; actions.append(control); if (!parent.children.length) parent.remove(); }
    actions.insertAdjacentHTML('beforeend',button('next-takes',tr('reviewTakes'))+button('next-export',tr('reviewExport')));
  }
  function paintStage(current) {
    if (!host) return;
    const open = Boolean(state.project), workspace = host.querySelector('.cd-workspace'); workspace.dataset.cdActiveStage = current;
    for (const page of host.querySelectorAll('[data-cd-stage-page]')) page.hidden = !open || page.dataset.cdStagePage !== current;
    for (const selector of ['.cd-workflow','.cd-engine','.cd-stage-workspace','.cd-execution-dock']) host.querySelector(selector).hidden = !open;
    host.querySelector('[data-cd-start]').hidden = open;
    const board = host.querySelector('[data-cd-board]'), target = host.querySelector(`[data-cd-board-slot=${current === 'takes' ? 'takes' : 'plan'}]`);
    if (board.parentElement !== target) target.append(board);
    const stageActions = {story:'story',plan:'story',generate:'plan',regenerate:'takes',export:'export','next-takes':'plan','next-export':'takes'};
    for (const [action,stage] of Object.entries(stageActions)) for (const element of host.querySelectorAll(`[data-cd-action=${action}]`)) element.hidden = current !== stage;
  }
  function value(element, next) { if (!element || (host.ownerDocument.activeElement === element && element.tagName !== 'SELECT')) return; if (element.type === 'checkbox') element.checked = Boolean(next); else element.value = next ?? ''; }
  function setOptions(element, items, current) { if (!element) return; const markup = items.map(item => option(item.id, item.name || item.label || item.id,item.disabled)).join(''); if (element.innerHTML !== markup && host.ownerDocument.activeElement !== element) element.innerHTML = markup; value(element,current); }
  function paintFields() {
    if (!host) return;
    for (const element of host.querySelectorAll('[data-cd-field]')) {
      value(element,element.dataset.cdField === 'environmentId' ? state.generationEnvironmentId : element.dataset.cdField === 'spokenLanguage' ? state.project?.spokenLanguage || 'English' : state.project?.[element.dataset.cdField]); element.disabled = element.dataset.cdField === 'name' ? !state.project || Boolean(state.action) || state.conflict : locked();
    }
    setOptions(host.querySelector('[data-cd-field=modelId]'), [{id:'',name:tr('aiModel')},...state.models],currentModel()?.id || '');
    setOptions(host.querySelector('[data-cd-field=analysisModelId]'), [{id:'',name:tr('analysisAutomatic')},...state.models.filter(model => model.canAnalyze === true || model.vision?.installed === true)],state.project?.analysisModelId || state.status?.analysisModelId || '');
    setOptions(host.querySelector('[data-cd-field=environmentId]'), [{id:'',name:tr('environment')},...state.environments],state.generationEnvironmentId);
    setOptions(host.querySelector('[data-cd-field=recipeId]'), [{id:'',name:tr('recipe')},...(state.project?.recipeId==='minimax-h3-ref2va'?[{id:state.project.recipeId,name:tr('retiredRef2va'),disabled:true}]:[]),...(state.catalog?.recipes || []).filter(item=>item.id!=='minimax-h3-ref2va').map(item => ({...item,name:recipeName(item)}))],state.project?.recipeId);
    host.querySelector('[data-cd-ai-requirement]').textContent = state.project?.references?.length && state.status?.analysisReady === false ? tr('analysisUnavailable') : aiStatusMessage();
    const aiSetup = host.querySelector('[data-cd-action=ai-settings]');
    const needsAiSetup = Boolean(state.statusError || state.status && (state.status.ready === false || !state.models.some(model => model.available !== false)) || state.project?.references?.length && state.status?.analysisReady === false);
    aiSetup.hidden = !needsAiSetup; aiSetup.parentElement.hidden = !needsAiSetup;
    host.querySelector('[data-cd-video-requirement]').textContent = modelRequirement();
    const profile = recipe()?.samplingProfiles?.find(item => item.id === effectiveSettings().samplingProfileId);
    const setup = host.querySelector('[data-cd-setup-actions]'); if (setup) setup.hidden = !modelRequirement() && profile?.available !== false;
    paintSettings();
    paintStory();
  }
  function paintSettings() {
    const container = host?.querySelector('[data-cd-settings]'); if (!container) return;
    const r = recipe(), settings = effectiveSettings(), signature = JSON.stringify([state.project?.id,r?.id,r?.models,r?.limits,r?.supportsCfg]);
    if (container.dataset.signature !== signature) {
      container.dataset.signature = signature;
      container.innerHTML = `<div class="cd-two">${['width','height','fps','steps','cfg','seed'].map(key => { const range = r?.limits?.[key] || {}; return `<label class="cd-field"><span>${esc(tr(key))}${Number.isFinite(range.min) && range.min === range.max || key === 'cfg' && r?.supportsCfg === false ? ' · ' + esc(tr('fixed')) : ''}</span><input type="number" required data-cd-setting="${key}" min="${esc(range.min ?? (key === 'seed' ? 0 : 1))}" max="${esc(range.max ?? (key === 'seed' ? Number.MAX_SAFE_INTEGER : 4096))}" step="${esc(key === 'cfg' ? .1 : range.step || 1)}"></label>`; }).join('')}</div><label class="cd-checkbox"><input type="checkbox" data-cd-setting="random">${esc(tr('randomSeed'))}</label><label class="cd-checkbox"><input type="checkbox" data-cd-setting="generateAudio">${esc(tr('audio'))}</label><p class="cd-muted">${esc(tr('durationSettingsHelp'))}</p><section class="cd-settings-loras"><div class="cd-actions"><strong>${esc(tr('loras'))}</strong>${button('add-lora',tr('addLora'))}</div><div data-cd-loras></div></section><details><summary>${esc(tr('files'))}</summary><div class="cd-model-files">${modelFields.filter(([key,list]) => (r?.models?.[list]?.length || settings.models?.[key])).map(([key,list]) => `<label class="cd-field"><span>${esc(tr(key))}</span><select data-cd-model="${key}">${option('',tr('noFile'))}${[...new Set([...(r?.models?.[list] || []),settings.models?.[key]].filter(Boolean))].map(name => option(name,name)).join('')}</select></label>`).join('')}</div></details>`;
    }
    for (const element of container.querySelectorAll('[data-cd-setting]')) { const key = element.dataset.cdSetting; value(element,settings[key]); element.disabled = locked() || key === 'cfg' && r?.supportsCfg === false || key === 'seed' && settings.random === true || key === 'generateAudio' && r?.audioSupport?.available === false && settings.generateAudio !== true; element.readOnly = Number.isFinite(r?.limits?.[key]?.min) && r.limits[key].min === r.limits[key].max; }
    for (const element of container.querySelectorAll('[data-cd-model]')) { value(element,settings.models?.[element.dataset.cdModel]); element.disabled = locked(); }
    host.querySelector('[data-cd-settings-summary]').textContent = settingsSummary(settings);
    const selectedRecipe = r || (state.project?.recipeId ? { id: state.project.recipeId } : null);
    host.querySelector('[data-cd-engine-name]').textContent = selectedRecipe ? recipeName(selectedRecipe) : tr('chooseVideoModel');
    const profiles = r?.samplingProfiles || [], profile = profiles.find(item => item.id === settings.samplingProfileId);
    const selector = host.querySelector('[data-cd-setting=samplingProfileId]');
    setOptions(selector,[{id:'',name:tr('customProfile')},...profiles.map(item => ({...item,name:profileName(item)})),...(settings.samplingProfileId && !profile ? [{id:settings.samplingProfileId,name:tr('savedProfile')}] : [])],settings.samplingProfileId || '');
    selector.disabled = locked() || !profiles.length;
    host.querySelector('[data-cd-profile-field]').hidden = !profiles.length && !settings.samplingProfileId;
    const requirement = samplingRequirement();
    host.querySelector('[data-cd-profile-help]').textContent = requirement || (profile ? `${tr('profileApplied',{name:profileName(profile)})} ${[profile.sampler,profile.scheduler].filter(Boolean).join(' · ')}${profile.loraRequired ? ' · '+tr('profileLoraReady') : ''}` : '');
    const repair = host.querySelector('[data-cd-profile-repair]'); repair.hidden = !requirement || !profile || profile.available === false || profile.loraRequired && !profile.matchingLoras?.length; repair.querySelector('button').disabled = locked();
    const loras = container.querySelector('[data-cd-loras]'), loraMarkup = (settings.loras || []).map((row,index) => {
      const managed = samplingLoraMatches(profile,row);
      return `<div class="cd-settings-lora${managed ? ' is-profile-lora' : ''}"><span title="${esc(row.name)}">${esc(row.name)}${managed ? `<small>${esc(tr('profileLoraManaged'))}</small>` : ''}</span><label class="cd-field"><span>${esc(tr('loraWeight'))}</span><input type="number" min="-10" max="10" step="any" required data-cd-lora-weight="${index}" aria-label="${esc(tr('loraWeight'))}"></label><button type="button" class="cd-icon-button" data-cd-remove-lora="${index}" aria-label="${esc(tr('removeLora'))}" ${managed ? `title="${esc(tr('profileLoraRemoveHelp'))}"` : ''} ${locked() || managed ? 'disabled' : ''}>×</button></div>`;
    }).join('');
    const key = JSON.stringify([settings.loras?.map(row => row.name),profile?.id,locked()]); if (loras.dataset.key !== key) { loras.dataset.key = key; loras.innerHTML = loraMarkup || `<p class="cd-muted">${esc(tr('noLoras'))}</p>`; }
    for (const element of loras.querySelectorAll('[data-cd-lora-weight]')) { const row = settings.loras[Number(element.dataset.cdLoraWeight)]; value(element,row?.strengthModel ?? 1); element.disabled = locked() || samplingLoraMatches(profile,row); }
    container.querySelector('[data-cd-action=add-lora]').disabled = locked() || recipe()?.loraSupport?.available !== true;
  }
  function paintStory() {
    const story = state.project?.story, container = host?.querySelector('[data-cd-story-review]'); if (!container) return;
    container.querySelector('[data-cd-story-status]').textContent = story ? tr(story.status === 'confirmed' ? 'storyConfirmed' : 'storyDraft') : '';
    container.querySelector('[data-cd-story-help]').textContent = tr(story ? story.status === 'confirmed' ? 'storyConfirmedHelp' : 'storyDraftHelp' : 'storyEmptyHelp');
    container.querySelector('[data-cd-story-fields]').hidden = !story;
    host.querySelector('[data-cd-story-mode]').textContent = tr('storyMode_'+directorStoryMode(state.project));
    for (const field of container.querySelectorAll('[data-cd-story]')) { value(field,story?.[field.dataset.cdStory]); field.disabled = locked(); }
    const entities = container.querySelector('[data-cd-story-entities]');
    const markup = story ? `<div class="cd-story-entities">${[['characters','storyCharacters','name','appearance'],['locations','storyLocations','name','description'],['beats','storyBeats','title','description']].map(([key,label,title,description]) => story[key]?.length ? `<details><summary>${esc(tr(label))} · ${story[key].length}</summary>${story[key].map(item => `<div class="cd-story-entity"><strong>${esc(item[title])}</strong><p>${esc(item[description] || '')}</p>${key === 'beats' ? `<small>${esc([item.cause,item.result].filter(Boolean).join(' → '))}</small>` : ''}</div>`).join('')}</details>` : '').join('')}</div>` : '';
    if (entities.dataset.markup !== markup) { entities.innerHTML = markup; entities.dataset.markup = markup; }
    const analysis = state.project?.referenceAnalysis, rows = Array.isArray(analysis) ? analysis : analysis?.items || analysis?.references || [];
    const observation = container.querySelector('[data-cd-reference-analysis]'), analysisMarkup = rows.map(item => `<article class="cd-story-entity"><strong>${esc(state.project.references.find(ref => ref.id === item.referenceId)?.label || item.label || item.referenceId || '')}</strong><p>${esc(item.description || item.summary || '')}</p>${[item.subjects?.join('; '),item.setting,item.style].filter(Boolean).map(text => `<p>${esc(text)}</p>`).join('')}${item.uncertainties?.length ? `<small>${esc(tr('analysisUncertainties'))}: ${esc(item.uncertainties.join('; '))}</small>` : ''}</article>`).join('') || `<p class="cd-muted">${esc(tr('noReferenceObservations'))}</p>`;
    if (observation.innerHTML !== analysisMarkup) observation.innerHTML = analysisMarkup;
    container.querySelector('[data-cd-action=confirm-story]').disabled = locked() || !story || story.status === 'confirmed' || !story.script?.trim();
  }
  function paintPlanReview() {
    const container = host?.querySelector('[data-cd-plan-review]'); if (!container) return;
    if (simplePlan()) {
      const markup = `<p class="cd-muted" data-cd-source-plan-ready>${esc(tr(directorStoryPlanReady(state.project) ? 'generationReady' : 'storyPlanChanged'))}</p>`;
      if (container.dataset.markup !== markup) { container.innerHTML = markup; container.dataset.markup = markup; }
      return;
    }
    const review = state.project?.plan?.review;
    const contract = review?.scope === 'preproduction-contract' || review?.semanticApproval === false;
    const blocked = directorRequiredPlanReviewBlocked(state.project);
    const markup = blocked ? `<section class="cd-plan-review is-attention" role="status" data-cd-required-plan-review><div class="cd-storybar"><strong>${esc(tr(state.project.planSemanticReview.status === 'needs_changes' ? 'requiredPlanReviewNeedsChanges' : 'requiredPlanReviewStale'))}</strong>${button('rebuild-plan',tr('rebuildReviewedPlan'),locked())}</div><p>${esc(tr('requiredPlanReviewHelp'))}</p></section>`
      : review ? `<section class="cd-plan-review ${review.status === 'passed' ? 'is-passed' : 'is-attention'}" role="status"><div class="cd-storybar"><strong>${esc(tr(review.status === 'passed' ? contract ? 'planReady' : 'planPassed' : 'planNeedsChanges'))}</strong>${contract ? '' : `<small>${esc(tr('reviewRepairs',{count:review.repairAttempts || 0}))}</small>`}</div><p>${esc(review.summary || '')}</p><p class="cd-muted">${esc(tr(contract ? 'planContractAdvisory' : 'reviewAdvisory'))}</p>${review.issues?.length ? `<details><summary>${esc(tr('reviewFindings',{count:review.issues.length}))}</summary>${review.issues.map(issue => `<article class="cd-review-issue"><strong>${esc(tr('review_'+issue.category))}</strong><p>${esc(issue.message)}</p>${issue.suggestion ? `<p class="cd-muted">${esc(issue.suggestion)}</p>` : ''}${issue.shotIds?.filter(shotId => shots().some(item => item.id === shotId)).map(shotId => `<button type="button" class="button" data-cd-review-shot="${esc(shotId)}">${esc(shots().find(item => item.id === shotId)?.title || tr('selectShot'))}</button>`).join('')}</article>`).join('')}</details>` : ''}</section>` : shots().length ? `<p class="cd-muted">${esc(tr('planNotReviewed'))}</p>` : '';
    if (container.dataset.markup !== markup) { container.innerHTML = markup; container.dataset.markup = markup; }
  }
  const imageProductionRecipe = () => state.productionCatalog?.images?.recipes?.find(item => item.id === state.imageRecipeId);
  const musicProductionRecipe = () => state.productionCatalog?.music?.recipes?.find(item => item.id === state.musicRecipeId);
  const materialEntities = () => [...(state.project?.story?.characters || []).map(item => ({...item,role:'character'})),...(state.project?.story?.locations || []).map(item => ({...item,role:'location'}))].map(item => ({...item,label:item.name,prompt:item.imagePrompt || [item.role === 'character' ? 'A clear full-body character reference, one subject.' : 'An establishing reference of the location, clear spatial layout.',item.name,item.appearance || item.description,state.project?.style].filter(Boolean).join(' ')}));
  const materialReference = entity => state.project?.materials?.artifacts?.findLast(artifact => artifact.entityId === entity.id && artifact.kind === entity.role && state.project?.materialState?.readyEntityIds?.includes(entity.id));
  const productionStageLabel = view => tr(['complete','failed','canceled','interrupted'].includes(view.state) ? view.state : view.state==='disconnected' ? 'connectionLost' : view.state==='canceling' ? 'stopping' : ['complete','failed','canceled','interrupted','unknown'].includes(view.stage) ? view.stage : 'materialStage_'+(view.stage==='pending' ? 'queued' : view.stage));
  const productionTaskLabel = task => task?.role==='music' ? tr('soundtrackTask') : task?.label || tr('productionMaterials');
  const productionTaskDetail = view => [Number.isFinite(view.value) ? tr('samplingSteps',{value:view.value,max:view.max}) : '',view.nodeLabel,view.detail].filter(Boolean).join(' · ');
  function productionProgressMarkup(task) {
    const view=resolveDirectorProductionExecution({production:state.project?.production,task,uncertain:Boolean(state.progressError)});
    return `<div class="cd-material-progress" data-state="${esc(view.state)}"><span>${esc(productionStageLabel(view))}</span>${Number.isFinite(view.value) ? `<strong>${Math.floor(view.value/view.max*100)}% · ${esc(tr('samplingSteps',{value:view.value,max:view.max}))}</strong>` : ''}${view.active ? `<progress aria-label="${esc(productionTaskLabel(task)+' · '+productionStageLabel(view))}"${Number.isFinite(view.value) ? ` value="${view.value}" max="${view.max}"` : ''}></progress>` : ''}${view.nodeLabel ? `<small>${esc(view.nodeLabel)}</small>` : ''}${Number.isFinite(view.elapsedMs) ? `<small>${esc(tr('takeElapsed',{seconds:(view.elapsedMs/1000).toFixed(1)}))}</small>` : ''}</div>`;
  }
  const imageProductionReady = () => { const r = imageProductionRecipe(); return Boolean(r?.available && Object.entries(r.modelFields || {}).every(([key,field]) => field.type === 'embedded' || (state.imageFiles?.[key] || field.selected) && field.choices?.includes(state.imageFiles?.[key] || field.selected))); };
  function paintProduction() {
    const container = host?.querySelector('.cd-production'); if (!container) return;
    container.hidden = simplePlan();
    if (container.hidden) return;
    const image = imageProductionRecipe(), music = musicProductionRecipe(), production = state.project?.production;
    const catalogError = state.productionCatalog?.images?.error, productionError = production?.error;
    const message = state.productionError || (production?.status === 'failed' ? typeof productionError === 'string' ? productionError : productionError?.message : '') || (typeof catalogError === 'string' ? catalogError : catalogError?.message) || (!state.project?.story ? tr('materialsNeedStory') : state.project.story.status !== 'confirmed' ? tr('confirmBeforeMaterials') : state.productionLoading ? tr('checkingMaterials') : !state.productionCatalog ? tr('materialsCheckHelp') : image && !imageProductionReady() ? image.reason || image.setupReason || tr('chooseImageFiles') : activeProduction(state.project) ? tr('materialsWorking') : tr('materialsHelp'));
    container.querySelector('[data-cd-production-message]').textContent = shots().length && shots().every(item=>directorShotImageReady(state.project,item)) && !activeProduction(state.project) ? tr('shotImagesReady',{count:shots().length}) : message;
    let engineHelp = container.querySelector('[data-cd-production-engine-help]');
    if (!engineHelp) { engineHelp = host.ownerDocument.createElement('p'); engineHelp.className='cd-muted'; engineHelp.dataset.cdProductionEngineHelp=''; container.querySelector('.cd-production-controls').after(engineHelp); }
    const openings=state.productionCatalog?.openingImages, hasTextOpening=openings?.perShot?.some(item=>item.conditioning==='text');
    engineHelp.hidden=!image || !openings;
    engineHelp.textContent=image && openings ? tr('filmImageEngines',{profile:image.name,engine:openings.available ? tr('referenceImageEngine') : image.name})+(hasTextOpening ? ' '+tr('textConditioningHelp') : '') : '';
    setOptions(container.querySelector('[data-cd-production-field=imageRecipeId]'),[{id:'',name:tr('imageProfile')},...(state.productionCatalog?.images?.recipes || []).map(item => ({...item,name:item.name + (item.available ? '' : ' · '+tr('unavailable'))}))],state.imageRecipeId);
    setOptions(container.querySelector('[data-cd-production-field=musicRecipeId]'),[{id:'',name:tr('musicEngine')},...(state.productionCatalog?.music?.recipes || []).map(item => ({...item,name:item.name + (item.ready ? '' : ' · '+tr('unavailable'))}))],state.musicRecipeId);
    for (const key of ['musicStyle','musicLyrics']) value(container.querySelector(`[data-cd-production-field=${key}]`),state[key]);
    let files = container.querySelector('[data-cd-production-files]');
    if (!files) { files = host.ownerDocument.createElement('div'); files.dataset.cdProductionFiles = ''; container.querySelector('.cd-production-controls').after(files); }
    const filesKey = JSON.stringify([image?.id,image?.modelFields]);
    if (files.dataset.key !== filesKey) { files.dataset.key = filesKey; files.innerHTML = image && (image.setupRequired || image.modelSelection) ? `<div class="cd-two">${Object.entries(image.modelFields || {}).map(([key,field]) => `<label class="cd-field"><span>${esc(field.label)}</span><select data-cd-production-model="${esc(key)}">${option('',field.type === 'embedded' ? tr('embeddedVae') : tr('noFile'))}${(field.choices || []).map(file => option(file,file)).join('')}</select></label>`).join('')}</div>` : ''; }
    for (const field of files.querySelectorAll('[data-cd-production-model]')) value(field,state.imageFiles?.[field.dataset.cdProductionModel] || image?.modelFields?.[field.dataset.cdProductionModel]?.selected || '');
    if(image && !imageProductionReady())container.querySelector('.cd-image-options').open=true;
    const tasks = production?.tasks || [], entities = materialEntities(), items = entities.map(entity => ({...entity,...tasks.findLast(task => task.entityId === entity.id && (task.kind || task.role) === entity.role)}));
    let overall=container.querySelector('[data-cd-production-overall]');
    if (!overall) { overall=host.ownerDocument.createElement('div'); overall.dataset.cdProductionOverall=''; container.querySelector('[data-cd-production-message]').after(overall); }
    const currentTask=tasks.find(task=>['running','submitting','queued','inspecting','repairing'].includes(task.status));
    // Idle readiness comes from current approvals, not historical native completion.
    const materialState=state.project?.materialState;
    const readyCount=!activeProduction(state.project) && materialState ? tasks.filter(task=>(task.kind || task.role)==='opening'
      ? materialState.readyShotIds?.includes(task.shotId) : materialState.readyEntityIds?.includes(task.entityId)).length : tasks.filter(task=>task.status==='complete').length;
    const overallMarkup=production?.action==='images' && tasks.length && (activeProduction(state.project) || tasks.some(task=>task.kind==='opening')) ? `<p class="cd-muted">${esc(tr('materialsProgress',{done:readyCount,total:tasks.length}))}${currentTask ? ' · '+esc(productionTaskLabel(currentTask)) : ''}</p>${currentTask ? productionProgressMarkup(currentTask) : ''}` : '';
    if (overall.dataset.markup!==overallMarkup) { overall.innerHTML=overallMarkup; overall.dataset.markup=overallMarkup; }
    const markup = items.map(entity => { const reference = materialReference(entity), sourceId = entity.sourceId || reference?.sourceId, url = sourceId && state.project?.environmentId ? safeDirectorMediaUrl(environmentRoute('sources/'+encodeURIComponent(sourceId)+'/file')) : ''; return `<article class="cd-material" data-cd-material-id="${esc(entity.id)}"><div>${url ? `<img src="${esc(url)}" alt="${esc(entity.label)}" loading="lazy">` : icon(entity.role === 'character' ? 'user' : 'image')}<span><strong>${esc(entity.label)}</strong><small>${esc(tr('role_'+entity.role))} · ${esc(sourceId ? tr('complete') : entity.status ? tr(entity.status) : tr('materialMissing'))}</small></span></div><details><summary>${esc(tr('materialPrompt'))}</summary><p>${esc(entity.prompt || '')}</p></details>${['running','submitting','queued'].includes(entity.status) ? productionProgressMarkup(entity) : ''}${entity.error ? `<p class="cd-error">${esc(typeof entity.error === 'string' ? entity.error : entity.error.message)}</p>` : ''}</article>`; }).join('');
    const list = container.querySelector('[data-cd-production-entities]'); if (list.dataset.markup !== markup) { const opened=[...list.querySelectorAll('.cd-material details[open]')].map(detail=>detail.closest('[data-cd-material-id]').dataset.cdMaterialId); list.innerHTML = markup; list.dataset.markup = markup; for (const material of list.children) if (opened.includes(material.dataset.cdMaterialId)) material.querySelector('details').open=true; }
    const audio = state.project?.music, audioUrl = safeDirectorMediaUrl(audio?.url), musicHost = container.querySelector('[data-cd-production-music]');
    const musicError = state.productionCatalog?.music?.error;
    const musicMarkup = audio ? `<p class="cd-muted">${esc(audio.filename || tr('optionalSoundtrack'))}${audio.duration ? ' · '+esc(tr('filmDuration',{seconds:Math.round(audio.duration*100)/100})) : ''}</p>${audioUrl ? `<audio controls preload="metadata" src="${esc(audioUrl)}"></audio>` : ''}` : musicError || music?.reason ? `<p class="cd-error">${esc(typeof musicError === 'string' ? musicError : musicError?.message || music?.reason)}</p>` : '';
    if (musicHost.dataset.markup !== musicMarkup) { musicHost.innerHTML = musicMarkup; musicHost.dataset.markup = musicMarkup; }
    let musicStatus=container.querySelector('[data-cd-production-music-status]');
    if (!musicStatus) { musicHost.insertAdjacentHTML('beforebegin','<div data-cd-production-music-status></div>'); musicStatus=container.querySelector('[data-cd-production-music-status]'); }
    const musicTask=tasks.find(task=>task.role==='music'), musicStatusMarkup=musicTask ? `<strong>${esc(tr('soundtrackTask'))}</strong>${productionProgressMarkup(musicTask)}${musicTask.error ? `<p class="cd-error">${esc(typeof musicTask.error==='string' ? musicTask.error : musicTask.error.message)}</p>` : ''}` : '';
    if (musicStatus.dataset.markup!==musicStatusMarkup) { musicStatus.innerHTML=musicStatusMarkup; musicStatus.dataset.markup=musicStatusMarkup; }
    for (const field of container.querySelectorAll('input,select,textarea')) field.disabled = locked();
    container.querySelector('[data-cd-action=production-catalog]').disabled = !state.project || state.productionLoading || Boolean(state.action) || activeProduction(state.project) || !state.generationEnvironmentId;
    const imagesComplete=shots().length && shots().every(item=>directorShotImageReady(state.project,item)), prepareButton=container.querySelector('[data-cd-action=production-images]');
    prepareButton.textContent=tr(imagesComplete ? 'regenerateFilmImages' : 'generateReferences');
    prepareButton.disabled = locked() || state.project?.story?.status !== 'confirmed' || !imageProductionReady() || !shots().length;
    container.querySelector('[data-cd-action=production-music]').disabled = locked() || state.project?.story?.status !== 'confirmed' || music?.ready !== true || !state.musicStyle.trim();
    container.querySelector('[data-cd-action=production-cancel]').hidden = !activeProduction(state.project); container.querySelector('[data-cd-action=production-cancel]').disabled = !activeProduction(state.project) || Boolean(state.action);
  }
  async function loadProductionCatalog() {
    if (!state.project || simplePlan() || !state.generationEnvironmentId || state.productionLoading) return;
    const own = generation, projectId = state.project.id, environmentId = state.generationEnvironmentId, fingerprint = runtimeFingerprint;
    state.productionLoading = true; state.productionError = ''; paintProduction();
    try {
      const data = await api(route('/production/catalog')+'?executionEnvironmentId='+encodeURIComponent(environmentId));
      if (!host || own !== generation || state.project?.id !== projectId || state.generationEnvironmentId !== environmentId || runtimeFingerprint !== fingerprint) return;
      state.productionCatalog = data; state.imageRecipeId = data.images?.recipes?.find(item => item.id === state.imageRecipeId)?.id || data.images?.recipes?.find(item => item.available && !item.setupRequired && !item.modelSelection)?.id || data.images?.recipes?.find(item => item.available)?.id || '';
      state.musicRecipeId = data.music?.recipes?.find(item => item.id === state.musicRecipeId)?.id || data.music?.recipes?.find(item => item.ready)?.id || ''; state.imageFiles = {};
    } catch(error) { if (host && own === generation && state.project?.id === projectId && runtimeFingerprint === fingerprint && error.name !== 'AbortError') state.productionError = error.message; }
    finally { if (host && own === generation && state.project?.id === projectId && runtimeFingerprint === fingerprint) { state.productionLoading = false; paintProduction(); paintActions(); } }
  }
  function result(item) { return state.project?.execution?.shots?.find(row => row.id === item?.id) || null; }
  function sourceInfo(item) { return state.sourceInfo.get(item?.sourceId) || (item?.sourceId && state.project?.environmentId ? {name:tr('image'),url:environmentRoute('sources/' + encodeURIComponent(item.sourceId) + '/file')} : null); }
  function mediaUrl(output) {
    const direct = safeDirectorMediaUrl(output?.url); if (direct) return direct;
    const file = output?.files?.find(row => /\.(mp4|webm|mov|mkv)(?:\?|$)/i.test(row.url || row.filename || row.name || '') || String(row.mimeType).startsWith('video/'));
    return safeDirectorMediaUrl(file?.url);
  }
  function clipUrl(item) { return mediaUrl(result(item)); }
  function previewedTake() {
    const takes = directorShotTakes(state.project,state.selected);
    return takes.find(item => item.promptId === state.previewTakeId) || takes.find(item => item.selected) || [...takes].reverse().find(item => mediaUrl(item));
  }
  function deliveryDimensions() {
    const first = shots()[0], output = result(first), selected = directorShotTakes(state.project,first?.id).find(item => item.selected);
    const settings = selected?.settings || output?.settings || state.project?.execution?.videoProject?.scenes?.find(item => item.id === first?.id)?.settings || effectiveSettings();
    return {width:Number(settings?.width) || 0,height:Number(settings?.height) || 0,fps:Number(settings?.fps) || 0};
  }
  function deliveryIssue() {
    if (state.delivery.mode !== 'upscale') return '';
    if (!upscaleReady()) return tr('upscaleUnavailable');
    const limits = upscaleEngine()?.limits || {}, size = deliveryDimensions();
    if (Array.isArray(limits.scales) && !limits.scales.includes(2) || Number.isFinite(limits.maxFps) && size.fps > limits.maxFps || Number.isFinite(limits.maxSide) && Math.max(size.width,size.height)*2 > limits.maxSide || Number.isFinite(limits.maxPixels) && size.width*size.height*4 > limits.maxPixels) return tr('upscaleLimit');
    return '';
  }
  function paintDelivery() {
    const container = host?.querySelector('[data-cd-delivery]'); if (!container) return;
    const engine = upscaleEngine(), models = engine?.models || [], vaes = engine?.vaes || [];
    setOptions(container.querySelector('[data-cd-delivery-field=model]'),[{id:'',name:tr('noFile')},...models.map(name => ({id:name,name}))],state.delivery.model);
    setOptions(container.querySelector('[data-cd-delivery-field=vae]'),[{id:'',name:tr('noFile')},...vaes.map(name => ({id:name,name}))],state.delivery.vae);
    const mode = container.querySelector('[data-cd-delivery-field=mode]'); value(mode,state.delivery.mode); mode.disabled = locked();
    mode.querySelector('option[value=upscale]').disabled = state.upscaleCatalog?.ready !== true || engine?.ready !== true;
    container.querySelector('[data-cd-upscale-files]').hidden = state.delivery.mode !== 'upscale';
    for (const element of container.querySelectorAll('[data-cd-delivery-field]:not([data-cd-delivery-field=mode])')) element.disabled = locked() || element.dataset.cdDeliveryField !== 'saveFolder' && engine?.ready !== true;
    value(container.querySelector('[data-cd-delivery-field=saveFolder]'),state.delivery.saveFolder || '');
    const chooseFolder = container.querySelector('[data-cd-action=choose-film-folder]'); if (chooseFolder) chooseFolder.disabled = locked();
    const size = deliveryDimensions(), scale = state.delivery.mode === 'upscale' ? 2 : 1;
    container.querySelector('[data-cd-delivery-summary]').textContent = size.width && size.height ? `${size.width*scale} × ${size.height*scale} · ${size.fps} fps · MP4${scale === 2 ? ' · SeedVR2 2×' : ''}` : tr('deliveryPending');
    container.querySelector('[data-cd-delivery-help]').textContent = deliveryIssue() || tr(state.delivery.mode === 'upscale' ? 'upscaleHelp' : 'deliveryHelp');
  }
  async function loadDeliveryCatalog(environmentId) {
    state.upscaleCatalog = null; if (state.upscaleEnvironment !== environmentId) state.delivery = {mode:'original',model:'',vae:'',saveFolder:state.delivery.saveFolder || ''}; state.upscaleEnvironment = environmentId;
    const own = generation, serial = ++deliveryRead; paintDelivery(); paintActions();
    try {
      const catalog = await api('/api/comfy/environments/' + encodeURIComponent(environmentId) + '/video/upscale/catalog');
      if (!host || own !== generation || serial !== deliveryRead || state.upscaleEnvironment !== environmentId) return;
      state.upscaleCatalog = catalog;
      const engine = upscaleEngine(), defaults = engine?.defaults || {};
      if (!engine?.models?.includes(state.delivery.model)) state.delivery.model = engine?.models?.includes(defaults.model) ? defaults.model : '';
      if (!engine?.vaes?.includes(state.delivery.vae)) state.delivery.vae = engine?.vaes?.includes(defaults.vae) ? defaults.vae : '';
    } catch { /* Ordinary export remains available when this optional engine is absent. */ }
    if (host && own === generation && serial === deliveryRead && state.upscaleEnvironment === environmentId) { paintDelivery(); paintActions(); }
  }
  function paintReferences() {
    const references = state.project?.references || [], container = host?.querySelector('[data-cd-references]'); if (!container) return;
    const key = JSON.stringify([state.project?.id,references.map(item => [item.id,item.sourceId])]);
    if (container.dataset.key !== key) {
      container.dataset.key = key;
      container.innerHTML = references.length ? references.map(item => { const image = sourceInfo(item), url = safeDirectorMediaUrl(image?.url); return `<article class="cd-reference" data-cd-reference="${esc(item.id)}" title="${esc(item.label)}">${url ? `<img src="${esc(url)}" alt="${esc(item.label)}" loading="lazy">` : icon('image')}<button type="button" class="cd-icon-button" data-cd-remove-reference="${esc(item.id)}" aria-label="${esc(tr('removeReference')+': '+item.label)}">${icon('x') || '×'}</button></article>`; }).join('') : `<p class="cd-muted">${esc(tr('noReferences'))}</p>`;
    }
    for (const row of container.querySelectorAll('[data-cd-reference]')) { const item = references.find(reference => reference.id === row.dataset.cdReference); for (const field of row.querySelectorAll('[data-cd-ref-field]')) { value(field,item?.[field.dataset.cdRefField]); field.disabled = locked(); } row.querySelector('[data-cd-remove-reference]').disabled = locked(); }
    for (const action of ['reference-library','reference-upload']) host.querySelector(`[data-cd-action=${action}]`).disabled = locked() || !state.project?.environmentId || references.length >= 9;
  }
  function paintBoard() {
    if (!host) return;
    const total = shots().reduce((sum,item) => sum + Number(item.duration || 0),0);
    host.querySelector('[data-cd-count]').textContent = tr('shots',{count:shots().length}) + ' · ' + tr('duration',{seconds:Math.round(total * 10) / 10});
    const summary = host.querySelector('[data-cd-summary]'), plan = state.project?.plan;
    const summaryHtml = plan ? `<section class="cd-summary">${state.example ? `<span class="cd-example-badge">${esc(tr('exampleLabel'))}</span>` : ''}<strong>${esc(plan.title || state.project.name)}</strong><p>${esc(plan.synopsis || '')}</p>${plan.bible ? `<details><summary>${esc(tr('bible'))}</summary><p>${esc(plan.bible)}</p></details>` : ''}${plan.script ? `<details><summary>${esc(tr('script'))}</summary><p>${esc(plan.script)}</p></details>` : ''}${plan.endingPrompt ? `<details data-cd-ending><summary>${esc(tr('storyEnding'))}</summary><p>${esc(referencePrompt(plan.endingPrompt).text)}</p></details>` : ''}</section>` : '';
    if (summary.dataset.markup !== summaryHtml) { summary.innerHTML = summaryHtml; summary.dataset.markup = summaryHtml; }
    paintPlanReview(); paintProduction();
    let markup = '<div class="cd-shot-grid">';
    for (let index = 0; index < shots().length; index++) {
      const item = shots()[index], output = result(item), status = output?.stale ? (output.staleReason || output.staleReasons?.[0]) === 'quality-review-required' ? 'takeUnchecked' : 'stale' : output?.status || 'pending', source = sourceInfo(item), thumbnail = safeDirectorMediaUrl(output?.thumbnailUrl || source?.url);

      const connectionLabel = managedStory() && !simplePlan() ? directorShotImageReady(state.project,item) ? 'shotImageReady' : 'shotImagePending' : item.connection === 'continue' ? 'continue' : 'cut';
      markup += `<button type="button" class="cd-shot-card${item.id === state.selected ? ' is-selected' : ''}" data-cd-shot-id="${esc(item.id)}" aria-pressed="${item.id === state.selected}"><span class="cd-shot-visual">${thumbnail ? `<img src="${esc(thumbnail)}" alt="" loading="lazy">` : icon('video')}<span class="cd-shot-number">${esc(tr('shot',{number:index+1}))}</span><span class="cd-shot-time">${esc(item.duration)} s</span></span><span class="cd-shot-copy"><strong>${esc(item.title || tr('shot',{number:index+1}))}</strong><p>${esc(referencePrompt(item.description || item.prompt || '').text)}</p><span class="cd-shot-meta"><span>${esc(tr('scene',{number:item.scene || 1}))}</span><span>${esc(tr(connectionLabel))}</span><span class="cd-state is-${esc(status)}">${esc(tr(status))}</span></span></span></button>`;
    }
    if (shots().length) markup += '</div>';
    else markup = `<div class="cd-empty">${icon('video')}<h3>${esc(tr(state.project ? 'storyboard' : 'emptyTitle'))}</h3><p>${esc(tr(state.project ? 'emptyPlan' : 'emptyHelp'))}</p>${!state.project ? button('new',tr('new')) : ''}</div>`;
    if (markup !== boardMarkup) { const board = host.querySelector('[data-cd-board]'), top = board.scrollTop; board.innerHTML = markup; board.scrollTop = top; boardMarkup = markup; }
  }
  function paintInspector() {
    if (!host) return; const current = shot(), container = host.querySelector('[data-cd-inspector]');
    const key = JSON.stringify([state.project?.id,current?.id]);
    if (key !== inspectorKey || !container.innerHTML) {
      inspectorKey = key;
      container.innerHTML = !current ? `<h3>${esc(tr('details'))}</h3><p class="cd-muted">${esc(tr('selectShot'))}</p>` : `<h3>${esc(tr('details'))}</h3><label class="cd-field"><span>${esc(tr('shotTitle'))}</span><input data-cd-shot="title"></label><div class="cd-two"><label class="cd-field"><span>${esc(tr('sceneNumber'))}</span><input type="number" data-cd-shot="scene" min="1" max="96" step="1"></label><label class="cd-field"><span>${esc(tr('shotDuration'))}</span><input type="number" data-cd-shot="duration" min="4" max="15" step="0.01"></label></div><label class="cd-field"><span>${esc(tr('connection'))}</span><select data-cd-shot="connection">${option('cut',tr('cut'))}${option('continue',tr('continue'))}</select></label><p class="cd-muted" data-cd-continuation></p><label class="cd-field"><span>${esc(tr('description'))}</span><textarea data-cd-shot="description"></textarea></label><label class="cd-field"><span>${esc(tr('prompt'))}</span><textarea data-cd-shot="prompt"></textarea></label><div class="cd-shot-reference-section"><h3>${esc(tr('shotReferences'))}</h3><p class="cd-muted">${esc(tr('shotReferencesHelp'))}</p><div data-cd-shot-references></div></div><div data-cd-starting-image><h3>${esc(tr('image'))}</h3><div class="cd-image" data-cd-image></div><p class="cd-muted">${esc(tr('imageHelp'))}</p></div><div class="cd-actions">${button('up',tr('moveUp'))}${button('down',tr('moveDown'))}${button('remove',tr('remove'))}</div>`;
    }
    if (!current) return;
    const descriptionField = container.querySelector('[data-cd-shot=description]').closest('label'), promptLabel = container.querySelector('[data-cd-shot=prompt]').closest('label');
    if (!container.querySelector('[data-cd-shot-timeline]')) descriptionField.insertAdjacentHTML('afterend','<section class="cd-shot-timeline" data-cd-shot-timeline></section>');
    const timelineHost = container.querySelector('[data-cd-shot-timeline]'), timelineMarkup = renderShotTimeline(state.project,current);
    timelineHost.hidden = !timelineMarkup;
    if (timelineHost.dataset.markup !== timelineMarkup) { timelineHost.innerHTML = timelineMarkup; timelineHost.dataset.markup = timelineMarkup; }
    if (!container.querySelector('[data-cd-shot-narrative]')) {
      descriptionField.insertAdjacentHTML('afterend',`<div class="cd-shot-narrative" data-cd-shot-narrative><label class="cd-field"><span>${esc(tr('shotCharacters'))}</span><select multiple size="2" data-cd-character-ids></select></label><label class="cd-field"><span>${esc(tr('shotLocation'))}</span><select data-cd-shot="locationId"></select></label>${['startState','action','endState'].map(key => `<label class="cd-field"><span>${esc(tr('shot_'+key))}</span><textarea data-cd-shot="${key}"></textarea></label>`).join('')}<section class="cd-dialogue-fields"><h4>${esc(tr('shotDialogue'))}</h4><div data-cd-dialogue-lines></div>${button('add-dialogue',tr('addDialogue'))}</section><details><summary>${esc(tr('shotSound'))}</summary>${['ambience','effects','music'].map(key => `<label class="cd-field"><span>${esc(tr('sound_'+key))}</span><input data-cd-sound="${key}"></label>`).join('')}</details></div>`);
      const advanced = host.ownerDocument.createElement('details'); advanced.className = 'cd-shot-advanced'; promptLabel.before(advanced); advanced.innerHTML = `<summary>${esc(tr('advancedShot'))}</summary>`;
      advanced.append(container.querySelector('[data-cd-shot-narrative]'),container.querySelector('[data-cd-shot=connection]').closest('label'),container.querySelector('[data-cd-continuation]'),promptLabel,container.querySelector('.cd-shot-reference-section'));
      descriptionField.before(container.querySelector('[data-cd-starting-image]'));
    }
    const characters = state.project?.story?.characters || [], locations = state.project?.story?.locations || [];
    const characterField = container.querySelector('[data-cd-character-ids]'), characterMarkup = characters.map(item => option(item.id,item.name)).join('');
    if (characterField.innerHTML !== characterMarkup) characterField.innerHTML = characterMarkup;
    for (const item of characterField.options) item.selected = current.characterIds?.includes(item.value) || false; characterField.disabled = locked();
    setOptions(container.querySelector('[data-cd-shot=locationId]'),[{id:'',name:tr('noLocation')},...locations.map(item => ({id:item.id,name:item.name}))],current.locationId || '');
    const dialogueHost = container.querySelector('[data-cd-dialogue-lines]'), dialogue = current.dialogue || [], dialogueKey = JSON.stringify([current.id,dialogue.map(item => item.characterId),characters.map(item => [item.id,item.name])]);
    if (dialogueHost.dataset.key !== dialogueKey) { dialogueHost.dataset.key = dialogueKey; dialogueHost.innerHTML = dialogue.map((item,index) => `<div class="cd-dialogue-line" data-cd-dialogue-index="${index}"><div class="cd-actions"><select aria-label="${esc(tr('dialogueSpeaker'))}" data-cd-dialogue="characterId">${characters.map(character => option(character.id,character.name)).join('')}</select><button type="button" class="cd-icon-button" data-cd-remove-dialogue="${index}" aria-label="${esc(tr('removeDialogue'))}">×</button></div><textarea data-cd-dialogue="text" aria-label="${esc(tr('dialogueText'))}"></textarea><input data-cd-dialogue="delivery" aria-label="${esc(tr('dialogueDelivery'))}" placeholder="${esc(tr('dialogueDelivery'))}"></div>`).join('') || `<p class="cd-muted">${esc(tr('noDialogue'))}</p>`; }
    for (const field of dialogueHost.querySelectorAll('[data-cd-dialogue]')) { value(field,dialogue[Number(field.closest('[data-cd-dialogue-index]').dataset.cdDialogueIndex)]?.[field.dataset.cdDialogue]); field.disabled = locked(); }
    for (const field of container.querySelectorAll('[data-cd-sound]')) { value(field,current.sound?.[field.dataset.cdSound]); field.disabled = locked(); }
    container.querySelector('[data-cd-action=add-dialogue]').disabled = locked() || !characters.length || dialogue.length >= 12;
    for (const field of dialogueHost.querySelectorAll('[data-cd-remove-dialogue]')) field.disabled = locked();
    for (const element of container.querySelectorAll('[data-cd-shot]')) {
      if (element.dataset.cdShot === 'prompt' && host.ownerDocument.activeElement !== element) { const shown = referencePrompt(current.prompt); element.cdReferenceTokens = shown.tokens; value(element,shown.text); }
      else value(element,current[element.dataset.cdShot]);
      element.disabled = locked() || (element.dataset.cdShot === 'connection' && shots()[0]?.id === current.id);
    }
    const promptField = container.querySelector('[data-cd-shot=prompt]');
    if (!container.querySelector('[data-cd-prompt-help]')) promptField.closest('label').insertAdjacentHTML('afterend',`<p class="cd-muted" data-cd-prompt-help>${esc(tr('referencePromptHelp'))}</p>`);
    container.querySelector('[data-cd-prompt-help]').hidden = !state.project.references?.length;
    container.querySelector('[data-cd-continuation]').textContent = simplePlan() ? tr(current.connection === 'continue' ? 'continuationHelp' : 'firstCut') : referenceMode() ? tr('referenceCutsAutomatic') : current.connection === 'continue' ? tr('continuationHelp') : shots()[0]?.id === current.id ? tr('firstCut') : '';
    container.querySelector('[data-cd-shot=connection] option[value=continue]').disabled = false;
    container.querySelector('[data-cd-starting-image]').hidden = simplePlan() || !managedStory() && referenceMode();
    const info = sourceInfo(current), url = safeDirectorMediaUrl(info?.url), image = container.querySelector('[data-cd-image]');
    const imageHtml = `${url ? `<img src="${esc(url)}" alt="${esc(info?.name || tr('image'))}">` : ''}<div><p class="cd-muted">${esc(info?.name || (current.sourceId ? current.sourceId : tr('noImage')))}</p><div class="cd-actions">${button('upload',tr('upload'),locked() || !state.project.environmentId || current.connection === 'continue')}${button('library',tr('library'),locked() || !state.project.environmentId || current.connection === 'continue')}${current.sourceId ? button('remove-image',tr('removeImage'),locked()) : ''}</div></div>`;
    if (image.dataset.markup !== imageHtml) { image.innerHTML = imageHtml; image.dataset.markup = imageHtml; }
    image.querySelector('.cd-actions').hidden = managedStory();
    const refsHost = container.querySelector('[data-cd-shot-references]'), references = managedStory() ? [] : state.project.references || [];
    container.querySelector('.cd-shot-reference-section').hidden = managedStory();
    const refsMarkup = references.length ? references.map(item => `<label class="cd-reference-choice"><input type="checkbox" data-cd-shot-reference="${esc(item.id)}" ${current.referenceIds?.includes(item.id) ? 'checked' : ''} ${locked() ? 'disabled' : ''}><span><strong>${esc(item.label || tr('role_'+item.role))}</strong><small>${esc(tr('role_'+item.role))}</small></span></label>`).join('') : `<p class="cd-muted">${esc(tr('noShotReferences'))}</p>`;
    if (refsHost.innerHTML !== refsMarkup) refsHost.innerHTML = refsMarkup;
    const index = shots().indexOf(current);
    for (const action of ['up','down','remove']) { const element = container.querySelector(`[data-cd-action=${action}]`); element.disabled = locked() || (action === 'up' && index === 0) || (action === 'down' && index === shots().length - 1); }
  }
  function paintReview() {
    if (!host) return; const done = shots().filter(item => result(item)?.status === 'complete' && !result(item)?.stale).length, current = shot(), takes = directorShotTakes(state.project,current?.id), previewTake = previewedTake();
    const url = mediaUrl(previewTake) || (!state.previewTakeId ? clipUrl(current) : '');
    const actualTotal = shots().reduce((sum,item) => sum + (result(item)?.status === 'complete' ? Number(result(item)?.actualDuration || 0) : 0),0);
    const timelineTotal = shots().reduce((sum,item) => sum + (result(item)?.status === 'complete' ? Number(result(item)?.visibleDuration || result(item)?.requestedDuration || result(item)?.actualDuration || 0) : 0),0);
    const hasPadding = shots().some(item => result(item)?.status === 'complete' && result(item)?.padded);
    host.querySelector('[data-cd-execution]').textContent = tr('execution',{done,total:shots().length}) + (actualTotal ? ' · ' + tr(hasPadding ? 'generatedTimelineDuration' : 'outputDuration',{seconds:Math.round(actualTotal*100)/100,generated:Math.round(actualTotal*100)/100,timeline:Math.round(timelineTotal*100)/100}) : '');
    const output = result(current), actual = previewTake?.actualDuration || (!previewTake || previewTake.selected ? output?.actualDuration : undefined);
    const scene = state.project?.execution?.videoProject?.scenes?.find(item => item.id === current?.id);
    const take = previewTake || scene?.candidates?.find(item => item.promptId === scene.selectedCandidateId);
    const usedSettings = take?.settings || output?.settings;
    const selectedDuration = !previewTake || previewTake.selected ? output?.visibleDuration || output?.requestedDuration : undefined;
    const durationSummary = url && actual ? selectedDuration && output?.padded ? tr('generatedTimelineDuration',{generated:Math.round(actual*100)/100,timeline:Math.round(selectedDuration*100)/100}) : tr('outputDuration',{seconds:Math.round(actual*100)/100}) : '';
    const elapsed = directorTakeElapsed(take || output), elapsedSummary = elapsed === null ? '' : tr('takeElapsed',{seconds:(elapsed/1000).toFixed(1)});
    host.querySelector('[data-cd-output-length]').textContent = [durationSummary,url ? elapsedSummary : '',url && usedSettings ? tr('usedSettings') + ': ' + settingsSummary(usedSettings) : ''].filter(Boolean).join(' · ');
    const timing = take?.timings || output?.timings, timingHost = host.querySelector('[data-cd-timing]');
    const durations = timing?.source === 'native-events' ? Object.entries(timing.phaseDurationsMs || {}).filter(([phase,ms]) => ['load','conditioning','sampling','decode','output','other'].includes(phase) && Number.isFinite(ms) && ms > 0) : [];
    const timingMarkup = durations.length ? `<details><summary>${esc(tr('timing'))}${timing.complete === false ? ' · ' + esc(tr('timingPartial')) : ''}</summary><dl class="cd-timing">${durations.map(([phase,ms]) => `<div><dt>${esc(tr('timing_'+phase))}</dt><dd>${esc(tr('timingSeconds',{seconds:(ms/1000).toFixed(1)}))}</dd></div>`).join('')}</dl><p class="cd-muted">${esc(tr('timingHelp'))}</p></details>` : '';
    if (timingHost && timingHost.dataset.markup !== timingMarkup) { const open = timingHost.querySelector('details')?.open; timingHost.innerHTML = timingMarkup; timingHost.dataset.markup = timingMarkup; if (open && timingHost.querySelector('details')) timingHost.querySelector('details').open = true; }
    host.querySelector('[data-cd-progress] > span').style.width = (shots().length ? done/shots().length*100 : 0) + '%';
    const key = [state.project?.id,current?.id,previewTake?.promptId || take?.promptId,url].join('|');
    if (key !== previewKey) { previewKey = key; previewPlaybackErrorKey = ''; const preview = host.querySelector('[data-cd-preview]'); preview.classList.toggle('is-empty',!url); preview.innerHTML = url ? `<video controls playsinline preload="metadata" src="${esc(url)}" data-cd-preview-key="${esc(key)}" aria-label="${esc(current?.title || tr('review'))}"></video>` : `<p class="cd-muted">${esc(tr(current ? 'noClip' : 'reviewHelp'))}</p>`; }
    paintPreviewPlaybackError();
    const takeList = host.querySelector('[data-cd-takes]'), takeMarkup = takes.map((item,index) => `<button type="button" class="cd-take${(previewTake?.promptId === item.promptId) ? ' is-previewing' : ''}" data-cd-take-id="${esc(item.promptId)}" aria-pressed="${previewTake?.promptId === item.promptId}"><strong>${esc(tr('takeNumber',{number:index+1}))}</strong><small>${esc(item.qualityReview?.required && !directorTakeSelectable(item) ? tr(item.qualityReview.status === 'rejected' ? 'takeRejected' : 'takeUnchecked') : item.selected ? tr('takeSelected') : tr('takePreview'))}</small></button>`).join('');
    if (takeList.innerHTML !== takeMarkup) takeList.innerHTML = takeMarkup;
    const stale = host.querySelector('[data-cd-stale]'), isStale = previewTake?.stale || output?.stale, reason = previewTake?.staleReason || output?.staleReason || output?.staleReasons?.[0];
    const needsQualityReview = reason === 'quality-review-required';
    const staleReason = needsQualityReview ? '' : typeof reason === 'string' && ['settings-missing','admission-missing','plan-changed','continuation-changed','invalidated','compiler-updated','recipe-updated','comparison-unavailable'].includes(reason) ? tr('staleReason_'+reason) : typeof reason === 'string' ? reason : reason?.message || '';
    const quality = previewTake?.qualityReview || take?.qualityReview, qualityBlocked = quality?.required && !(quality.status === 'passed' && quality.passed === true);
    const qualityReason = quality?.issues?.map(item => item.message).filter(Boolean).join(' ') || quality?.error || '';
    stale.hidden = !isStale && !qualityBlocked; stale.textContent = [isStale && !needsQualityReview && !(qualityBlocked && quality.status === 'rejected') ? tr('staleHelp') + (staleReason ? ' ' + staleReason : '') : '',qualityBlocked ? tr(quality.status === 'rejected' ? 'takeRejectedHelp' : 'takeUncheckedHelp') + (qualityReason ? ' ' + qualityReason : '') : isStale && needsQualityReview ? tr('takeUncheckedHelp') : ''].filter(Boolean).join(' ');
    let advisory = host.querySelector('[data-cd-take-advisory]');
    if (!advisory) { advisory = document.createElement('p'); advisory.className = 'cd-message'; advisory.dataset.cdTakeAdvisory = ''; stale.after(advisory); }
    const warningText = (quality?.warnings || []).map(item => item.message || item.evidence).filter(Boolean).join(' ');
    advisory.hidden = !warningText; advisory.textContent = warningText ? tr('takeCameraAdvisory') + ' ' + warningText : '';
    const actionHost = host.querySelector('[data-cd-take-actions]'), actionMarkup = `${previewTake && !previewTake.selected ? button('select-take',tr('useTake'),locked() || !directorTakeSelectable(previewTake),`data-cd-prompt-id="${esc(previewTake.promptId)}"`) : ''}${isStale || qualityBlocked ? button('regenerate',tr('regenerate'),locked()) : ''}`;
    if (actionHost.innerHTML !== actionMarkup) actionHost.innerHTML = actionMarkup;
    paintExports();
    host.querySelector('[data-cd-export-help]').textContent = state.project?.execution?.planComparisonAvailable === false ? tr('comparisonUnknown') : shots().length && done !== shots().length ? tr('exportMissing') : tr('exportHelp');
    paintDelivery();
  }
  function currentPreviewPlayer(element) {
    return element === host?.querySelector('[data-cd-preview] video') && element?.dataset.cdPreviewKey === previewKey;
  }
  function paintPreviewPlaybackError() {
    const message = host?.querySelector('[data-cd-preview-playback-error]');
    if (message) message.hidden = !previewPlaybackErrorKey || previewPlaybackErrorKey !== previewKey;
  }
  const selectedExport = () => state.project?.execution?.exports?.find(item => item.id === state.selectedExportId) || state.project?.execution?.exports?.at(-1);
  const exportName = item => item?.filename || `${state.project?.name || tr('untitled')}.${item?.format || 'mp4'}`;
  const savedFilmCopy = item => item?.saveStatus === 'saved' && Boolean(item.outputPath);
  const filmPath = item => savedFilmCopy(item) ? item.outputPath : item?.storagePath;
  const exportUrl = item => item?.status === 'complete' && !item.deletedAt && item.fileAvailable !== false ? safeDirectorMediaUrl(item.url) : '';
  const filmStatus = item => item?.deletedAt ? 'filmDeleted' : item?.saveStatus === 'saved' ? 'filmSaved' : item?.saveStatus === 'failed' ? 'filmSaveFailed' : item?.status === 'complete' ? item.fileAvailable === false ? 'filmUnavailable' : 'filmExported' : ['exporting','canceling','failed','canceled','interrupted'].includes(item?.status) ? item.status : 'unavailable';
  const exportSummary = item => [Number(item?.duration) > 0 ? tr('filmDuration',{seconds:Math.round(item.duration*100)/100}) : '',Number(item?.width) > 0 && Number(item?.height) > 0 ? `${item.width} × ${item.height}` : '',Number(item?.fps) > 0 ? `${item.fps} fps` : '',typeof item?.hasAudio === 'boolean' ? tr(item.hasAudio ? 'audioOn' : 'audioOff') : '',Number(item?.sizeBytes) > 0 ? `${new Intl.NumberFormat(getLocale(),{maximumFractionDigits:1}).format(item.sizeBytes/1024/1024)} MiB` : ''].filter(Boolean).join(' · ');
  const exportDate = item => { const date = new Date(item?.finishedAt || item?.createdAt); return Number.isFinite(date.getTime()) ? date.toLocaleString(getLocale(),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}) : ''; };
  const exportElapsed = item => { const start = Date.parse(item?.startedAt || item?.createdAt), end = ['exporting','canceling'].includes(item?.status) ? Date.now() : Date.parse(item?.finishedAt); return Number.isFinite(start) && Number.isFinite(end) && end >= start ? end-start : null; };
  const exportError = item => typeof item?.error === 'string' ? item.error : item?.error?.message || tr('error');
  function paintExports() {
    const container = host?.querySelector('[data-cd-exports]'); if (!container) return;
    const exports = state.project?.execution?.exports || [], item = selectedExport(), url = exportUrl(item);
    const markup = [...exports].reverse().map((entry,index) => `<button type="button" class="cd-export-entry${entry.id === item?.id ? ' is-selected' : ''}" data-cd-export-id="${esc(entry.id)}" aria-pressed="${entry.id === item?.id}"><span><strong>${esc(tr('exportVersion',{number:exports.length-index}))}</strong><small>${esc(exportDate(entry))}</small></span><span class="cd-state${['failed','interrupted'].includes(entry.status) || entry.saveStatus === 'failed' ? ' is-failed' : ''}">${esc(tr(filmStatus(entry)))}</span></button>`).join('') || `<p class="cd-muted">${esc(tr('noExportHistory'))}</p>`;
    if (container.innerHTML !== markup) container.innerHTML = markup;
    const pending = ['exporting','canceling'].includes(item?.status), failed = ['failed','interrupted'].includes(item?.status), missing = item?.status === 'complete' && !url && !item.deletedAt;
    const status = host.querySelector('[data-cd-film-status]');
    status.textContent = tr(item?.deletedAt ? 'filmDeleted' : url ? filmStatus(item) : pending ? 'exporting' : failed ? item.status : missing ? 'filmUnavailable' : item ? 'canceled' : 'noFilmYet');
    status.classList.toggle('is-complete',Boolean(url)); status.classList.toggle('is-failed',failed || missing);
    const message = item?.deletedAt ? tr('filmDeletedHelp') : pending ? [tr('assemblingFilm',{count:item.clips?.length || shots().length}),state.progressError].filter(Boolean).join(' ') : failed ? exportError(item) : missing ? tr('filmUnavailableHelp') : item?.saveStatus === 'failed' ? tr('filmSaveFailedHelp')+' '+(typeof item.saveError === 'string' ? item.saveError : item.saveError?.message || '') : url ? tr(item.saveStatus === 'saved' ? 'filmSavedHelp' : 'filmReadyHelp') : item ? item.error ? exportError(item) : tr('canceled') : tr('filmEmptyHelp');
    const messageHost = host.querySelector('[data-cd-film-message]'); if (messageHost.textContent !== message) messageHost.textContent = message;
    messageHost.classList.toggle('is-error',failed || missing);
    // Keep the player separate from receipt metadata: polling must not restart
    // playback or replace a film the user chose from export history.
    const playerUrl = url && (safeDirectorMediaUrl(item.previewUrl) || url), key = `${state.project?.id || ''}|${item?.id || ''}|${playerUrl || item?.status || 'empty'}`;
    if (key !== filmPreviewKey) {
      filmPreviewKey = key; state.filmPlaybackError = false;
      const preview = host.querySelector('[data-cd-film-preview]'); preview.classList.toggle('is-empty',!url);
      preview.innerHTML = url ? `<video controls playsinline preload="metadata" src="${esc(playerUrl)}" aria-label="${esc(tr('finishedFilm'))}"></video>` : `<div class="cd-film-empty">${icon('video')}<strong>${esc(tr(item?.deletedAt ? 'filmDeleted' : pending ? 'exporting' : failed ? item.status : missing ? 'filmUnavailable' : item ? 'canceled' : 'noFilmYet'))}</strong></div>`;
    }
    const info = host.querySelector('[data-cd-film-info]');
    const infoMarkup = item ? `<h4>${esc(exportName(item))}</h4><p class="cd-muted">${esc(exportSummary(item))}</p>${exportDate(item) ? `<p class="cd-muted">${esc(tr(item.status === 'complete' ? 'exportedAt' : 'exportAttemptAt',{date:exportDate(item)}))}</p>` : ''}<div class="cd-actions">${url ? `${item.assetId && item.saveStatus === 'saved' ? `<a class="button primary" href="#assets/videos?asset=${esc(encodeURIComponent(item.assetId))}">${esc(tr('openFilmAsset'))}</a>` : `${item.saveStatus !== 'saved' ? button('save-film',tr(item.saveStatus === 'failed' ? 'retrySaveFilm' : 'saveFilm'),locked()) : ''}<a class="button" href="${esc(url)}" download="${esc(exportName(item))}">${icon('download')}${esc(tr('download'))}</a>`}` : ''}${item.deletedAt ? button('restore-film',tr('restoreFilm'),locked()) : item.status === 'complete' ? button('delete-film',tr('deleteFilm'),locked()) : ''}</div>${url && filmPath(item) ? `<div class="cd-film-location"><strong>${esc(tr(savedFilmCopy(item) ? 'savedLocation' : 'assemblyLocation'))}</strong><code>${esc(filmPath(item))}</code>${button('copy-film-path',tr('copyFilmPath'))}<p class="cd-muted">${esc(tr(savedFilmCopy(item) ? item.assetId ? 'filmStorageHelp' : 'filmFileSavedHelp' : 'assemblyStorageHelp'))}</p></div>` : ''}` : '';
    if (info.innerHTML !== infoMarkup) info.innerHTML = infoMarkup;
    host.querySelector('[data-cd-film-playback-error]').hidden = !state.filmPlaybackError;
  }
  function paintNotes() {
    if (!host) return; const comments = state.project?.comments || [], container = host.querySelector('[data-cd-notes]');
    const markup = comments.length ? comments.map(item => { const target = shots().find(row => row.id === item.shotId); return `<article class="cd-note"><p>${esc(item.text)}</p><div class="cd-note-footer"><span>${esc(target?.title || (item.shotId ? tr('shot',{number:'?'}) : tr('projectComment')))} · <span class="${item.status === 'applied' ? 'is-applied' : ''}">${esc(tr(item.status === 'applied' ? 'applied' : 'notePending'))}</span></span>${item.status !== 'applied' && !activeAI(state.project) ? `<button type="button" data-cd-remove-note="${esc(item.id)}" aria-label="${esc(tr('removeComment'))}" ${state.action || state.conflict ? 'disabled' : ''}>×</button>` : ''}</div></article>`; }).join('') : `<p class="cd-muted">${esc(tr('noComments'))}</p>`;
    if (container.innerHTML !== markup) container.innerHTML = markup;
    host.querySelector('[data-cd-comment]').disabled = !state.project || Boolean(state.action) || state.conflict;
    host.querySelector('[data-cd-comment-scope]').disabled = !state.project || Boolean(state.action) || state.conflict;
    host.querySelector('[data-cd-comment-scope] option[value=shot]').disabled = !shot();
  }
  function paintActions() {
    if (!host) return;
    if (isExternalDirectorWork(state.project)) { paintExternalAuthoring(); return; }
    paintWorkbar(); paintSavedWork();
    const pending = state.project?.comments?.some(item => item.status === 'pending'), done = shots().filter(item => result(item)?.status === 'complete' && !result(item)?.stale).length;
    const available = state.status?.ready !== false && Boolean(currentModel()), confirmedStory = state.project?.story?.status === 'confirmed', changedPlan = state.dirty && [...dirtyFields].some(key => ['plan','references','recipeId','environmentId','videoSettings'].includes(key));
    const needsImage = shots().some(missingShotImage);
    const needsReferences = shots().some(missingReferences);
    const automaticImages = managedStory() && imageProductionReady();
    const generationRequirement = host.querySelector('[data-cd-generation-requirement]'); if (generationRequirement) generationRequirement.textContent = directorRequiredPlanReviewBlocked(state.project) ? tr('requiredPlanReviewHelp') : managedStory() && needsImage ? tr(automaticImages ? 'automaticShotImagesHelp' : 'prepareShotImagesHelp') : needsReferences ? tr('requiredReferences') : needsImage ? tr('requiredImage') : '';
    const generating = ['running','queued','stopping'].includes(state.project?.execution?.run?.status) || ['running','queued','stopping'].includes(state.project?.execution?.status) || activeProduction(state.project) && state.project.production.nextAction === 'generate', selectedNeedsImage = missingShotImage(shot());
    const videoReady = modelSelection().ready && !invalidSettings() && !samplingRequirement() && directorStoryPlanReady(state.project);
    const disabled = { new:state.loading || Boolean(state.action) || state.saving || state.conflict, save:!state.project || state.saving || Boolean(state.action) || state.conflict, refresh:Boolean(state.action) || state.loading, story:locked() || !available, plan:locked() || !available || !state.project?.story?.script?.trim(), review:locked() || !available || !shots().length, 'confirm-story':locked() || !state.project?.story?.script?.trim() || confirmedStory, 'cancel-ai':!activeAI(state.project) || Boolean(state.action), revise:locked() || !available || !pending, add:locked() || shots().length >= 96, example:locked(), defaults:locked() || !recipe(), generate:locked() || !shots().length || !state.project?.environmentId || !state.generationEnvironmentId || !videoReady || needsImage && !automaticImages || shots().some(item => !item.prompt?.trim()) || (done === shots().length && !changedPlan), regenerate:locked() || !shot() || !shot()?.prompt?.trim() || !state.project?.environmentId || !state.generationEnvironmentId || !videoReady || selectedNeedsImage && !automaticImages, stop:!generating || Boolean(state.action), export:locked() || !shots().length || done !== shots().length || changedPlan, comment:!state.project || Boolean(state.action) || state.conflict, 'select-take':locked() || !shot() };
    disabled.story ||= Boolean(state.project?.references?.length && state.status?.analysisReady === false);
    for (const action of ['review','revise']) {
      const control = host.querySelector(`[data-cd-action=${action}]`);
      control.hidden = simplePlan(); disabled[action] ||= simplePlan();
    }
    disabled['rebuild-plan'] = disabled.plan;
    for (const element of host.querySelectorAll('[data-cd-action]')) if (element.dataset.cdAction in disabled) element.disabled = disabled[element.dataset.cdAction];
    const selectedOutput = result(shot()), selectedScene = state.project?.execution?.videoProject?.scenes?.find(item => item.id === shot()?.id);
    const selectedHasTake = Boolean(selectedOutput?.takes?.length || selectedScene?.candidates?.length || clipUrl(shot()));
    for (const element of host.querySelectorAll('[data-cd-action=regenerate]')) element.textContent = tr(selectedHasTake ? 'regenerate' : 'generateSelected');
    const viewedTake = previewedTake(); if (viewedTake && !directorTakeSelectable(viewedTake)) for (const element of host.querySelectorAll('[data-cd-action=select-take]')) element.disabled = true;
    host.querySelector('[data-cd-action=generate]').disabled ||= needsReferences && !automaticImages;
    for (const element of host.querySelectorAll('[data-cd-action=regenerate]')) element.disabled ||= missingReferences(shot()) && !automaticImages;
    if (state.project?.execution?.planComparisonAvailable === false || deliveryIssue()) host.querySelector('[data-cd-action=export]').disabled = true;
    const saveStatus = host.querySelector('[data-cd-save-status]'); saveStatus.textContent = tr(state.saving ? 'saving' : state.dirty ? 'unsaved' : state.project ? 'saved' : 'idle');
    for (const [action,normal,busy] of [['story','createStory','writingStory'],['plan','plan','planning'],['review','reviewPlan','reviewingPlan'],['revise','revise','revising']]) { const element = host.querySelector(`[data-cd-action=${action}]`); element.textContent = tr(activeAI(state.project) && state.project.ai.operation === action ? busy : normal); }
    host.querySelector('[data-cd-action=cancel-ai]').hidden = !activeAI(state.project);
    host.querySelector('[data-cd-action=stop]').hidden = !generating;
    const visibleError = state.error || executionFailure(state.project) || savedAiFailure() || productionFailure(state.project);
    const error = host.querySelector('[data-cd-error]'); error.hidden = !visibleError;
    const errorMarkup = visibleError.length > 400 ? `<span>${esc(visibleError.split('\n')[0].replace(/Repair every automatic story-direction defect together:.*$/,'').trim())}</span><details class="cd-error-details"><summary>${esc(tr('errorDetails'))}</summary><div>${esc(visibleError)}</div></details>` : esc(visibleError);
    if (error.dataset.markup !== errorMarkup) { const open = error.querySelector('details')?.open; error.innerHTML = errorMarkup; error.dataset.markup = errorMarkup; if (open && error.querySelector('details')) error.querySelector('details').open = true; }
    if (state.conflict && !error.querySelector('button')) error.insertAdjacentHTML('beforeend',' ' + button('reload',tr('reload')));
    const progress = host.querySelector('[data-cd-progress-message]');
    const ai = state.project?.ai;
    const detail = activeAI(state.project) ? tr('aiProgress') + (ai.totalStages ? ` ${ai.completedStages || 0}/${ai.totalStages}` : '') : '';
    progress.hidden = !detail; progress.textContent = detail;
    paintWorkflow(done);
    paintExecution();
  }
  function paintWorkflow(done = shots().filter(item => result(item)?.status === 'complete' && !result(item)?.stale).length) {
    const hasPlan = shots().length > 0, allDone = hasPlan && done === shots().length;
    const latestExport = state.project?.execution?.exports?.at(-1);
    const inferred = !hasPlan ? 'story' : activeRun(state.project) || done > 0 ? allDone ? 'export' : 'takes' : 'plan', current = state.activeSection || inferred;
    for (const element of host.querySelectorAll('[data-cd-step]')) {
      const step = element.dataset.cdStep; element.dataset.state = step === current ? 'current' : step === 'story' && hasPlan || step === 'plan' && done > 0 || step === 'takes' && allDone ? 'complete' : 'pending';
      element.setAttribute('aria-current',step === current ? 'location' : 'false');
      element.querySelector('small').textContent = step === 'story' && state.project?.story ? tr(state.project.story.status === 'confirmed' ? 'storyConfirmed' : 'storyDraft') : step === 'plan' && hasPlan ? tr('shots',{count:shots().length}) : step === 'takes' && hasPlan ? tr('execution',{done,total:shots().length}) : step === 'export' && latestExport ? tr(filmStatus(latestExport)) : step === 'export' && allDone ? tr('ready') : '';
    }
    paintStage(current);
    if ((current === 'plan' || current === 'takes' && managedStory()) && state.project && state.generationEnvironmentId && !state.productionCatalog && !state.productionLoading && !state.productionError) void loadProductionCatalog();
  }
  function paintExecution() {
    if (!host) return;
    if (isExternalDirectorWork(state.project)) { paintExternalAuthoring(); return; }
    const project = state.project, execution = project?.execution, ai = project?.ai;
    const needsImage = shots().some(missingShotImage), needsPrompt = shots().some(item => !item.prompt?.trim());

    const automaticImages = managedStory() && imageProductionReady();
    const ready = Boolean(project && shots().length && directorStoryPlanReady(project) && state.generationEnvironmentId && modelSelection().ready && !invalidSettings() && !samplingRequirement() && (automaticImages || !shots().some(missingReferences) && !needsImage) && !needsPrompt);
    const reason = videoRequirement() || (!directorStoryPlanReady(project) ? tr(directorRequiredPlanReviewBlocked(project) ? 'requiredPlanReviewHelp' : 'storyPlanChanged') : managedStory() && needsImage ? tr(automaticImages ? 'automaticShotImagesHelp' : 'prepareShotImagesHelp') : shots().some(missingReferences) ? tr('requiredReferences') : needsImage ? tr('requiredImage') : needsPrompt ? tr('noPrompt') : '');
    const progressProject = supersededExecutionFailure(project) ? {...project,execution:{...execution,run:null,progress:null,videoProject:{...execution.videoProject,run:null}}} : project;
    const view = resolveDirectorExecution({project:progressProject,submitting:['generate','regenerate'].includes(state.action),canceling:state.action === 'stop',loading:state.loading,ready,reason,uncertain:Boolean(state.progressError)});
    let title = tr(view.state === 'ready' ? 'generationReady' : view.state === 'blocked' ? state.loading ? 'working' : project ? 'checkSettings' : 'idle' : view.state === 'disconnected' ? 'connectionLost' : view.state === 'canceling' ? 'stopping' : view.active ? 'stage_' + view.stage : view.state);
    if (!view.active && view.state === 'complete' && execution?.status === 'partial') title = tr('partial');
    let detail = view.detail || (!view.active && view.state === 'blocked' ? reason || (!shots().length ? tr('emptyPlan') : tr('checkSettings')) : '');
    if (view.active) {
      const parts = [view.sceneIndex ? tr('currentShot',{number:view.sceneIndex,total:view.sceneCount,title:view.sceneTitle || ''}) : '',Number.isFinite(view.value) ? tr('samplingSteps',{value:view.value,max:view.max}) : '',view.job?.status === 'queued' && view.job.queuePosition != null ? tr('queuePosition',{number:view.job.queuePosition}) : '',settingsSummary(view.settings),state.progressError || view.detail];
      detail = parts.filter(Boolean).join(' · ');
    } else if (view.state === 'ready' || view.state === 'complete') detail = [tr('execution',{done:view.completed || 0,total:shots().length}),settingsSummary(view.state === 'complete' ? view.settings : effectiveSettings())].filter(Boolean).join(' · ');
    if (activeAI(project)) { view.state = 'running'; view.active = true; view.value = null; view.max = null; view.elapsedMs = directorTakeElapsed(ai);
      const phaseLabel = { 'writing-performances':'writingPerformances','directing-shot':'directingShot','rendering-first-picture':'renderingFirstPicture','interpreting-initial-cast':'interpretingInitialCast','verifying-initial-cast':'verifyingInitialCast','interpreting-source-roles':'interpretingSourceRoles','storyboard':'planning','preparing-scene':'preparingLocation','analyzing-references':'analyzingReferences','creating-outline':'creatingOutline','checking-outline':'checkingOutline','building-world':'buildingWorld','preparing-location':'preparingLocation','checking-story':'checkingStory','repairing-story':'repairingStory','checking-shot':'checkingProgression','repairing-shot':'repairingProgression','checking-progression':'checkingProgression','repairing-progression':'repairingProgression','reviewing-plan':'reviewingWholePlan','repairing-plan':'repairingWholePlan','rechecking-plan':'recheckingWholePlan' }[ai.phase];
      title = ai.phase === 'scheduling-shot' && ai.sceneIndex && ai.sceneCount ? tr('schedulingShot',{number:ai.sceneIndex,total:ai.sceneCount}) : tr(phaseLabel || (ai.operation === 'story' ? 'writingStory' : ai.operation === 'review' ? 'reviewingPlan' : ai.operation === 'revise' ? 'revising' : 'planning'));
      detail = [ai.totalStages ? `${ai.completedStages || 0}/${ai.totalStages}` : '',ai.phase === 'checking-progression' && ai.progressionCount ? tr('progressionPair',{number:ai.progressionIndex,total:ai.progressionCount}) : '',tr('aiProgress')].filter(Boolean).join(' · ');
    }
    const exporting = execution?.exports?.find(item => ['exporting','canceling'].includes(item.status));
    if (exporting || state.action === 'export') { view.state = state.progressError ? 'disconnected' : 'running'; view.active = true; view.value = null; view.max = null; view.elapsedMs = exportElapsed(exporting); title = tr(state.progressError ? 'connectionLost' : 'exporting'); detail = state.progressError || tr('assemblingFilm',{count:exporting?.clips?.length || shots().length}); }
    else if (!view.active && host.querySelector('.cd-workspace').dataset.cdActiveStage === 'export') {
      const film = selectedExport();
      if (film) { const failed = ['failed','interrupted'].includes(film.status); view.active = false; view.value = null; view.max = null; view.elapsedMs = exportElapsed(film); view.state = film.deletedAt ? 'canceled' : film.saveStatus === 'failed' || failed ? 'failed' : exportUrl(film) ? 'complete' : film.status === 'complete' ? 'failed' : 'canceled'; title = tr(film.deletedAt || exportUrl(film) ? filmStatus(film) : film.status === 'complete' ? 'filmUnavailable' : failed ? film.status : 'canceled'); detail = film.deletedAt ? tr('filmDeletedHelp') : film.saveStatus === 'failed' ? tr('filmSaveFailedHelp') : failed ? exportError(film) : film.status === 'complete' && !exportUrl(film) ? tr('filmUnavailableHelp') : [exportName(film),exportSummary(film)].filter(Boolean).join(' · '); }
    }
    if (!view.active && host.querySelector('.cd-workspace').dataset.cdActiveStage === 'story') { const available = state.status?.ready !== false && Boolean(currentModel()); view.state = available ? 'ready' : 'blocked'; view.value = null; view.max = null; view.elapsedMs = null; title = tr(available ? project?.story?.status === 'confirmed' ? 'storyConfirmed' : 'storyReady' : 'localAI'); detail = available ? tr(project?.story ? project.story.status === 'confirmed' ? 'storyConfirmedHelp' : 'storyDraftHelp' : 'storyMode_'+directorStoryMode(project)) : aiStatusMessage(); }
    const aiError = executionFailure(project) ? '' : savedAiFailure();
    if (!view.active && aiError && !state.progressError && ['story','plan'].includes(host.querySelector('.cd-workspace').dataset.cdActiveStage)) { view.state = 'failed'; view.value = null; view.max = null; view.elapsedMs = directorTakeElapsed(ai); title = tr('failed'); detail = aiError; }
    if (simplePlan() && (activeProduction(project) || productionFailure(project) && !state.action && !activeAI(project))) {
      // A simple sequence has no legacy material task list. Keep the current
      // native video job's progress; before it starts, show its owned image job.
      if (!view.active && activeProduction(project)) {
        const opening = execution?.opening;
        if (opening && ['submitting','queued','running'].includes(opening.status)) {
          const task = {...opening,label:tr('image'),startedAt:opening.startedAt || opening.createdAt};
          const openingView = resolveDirectorProductionExecution({production:{status:'running',environmentId:execution.executionEnvironmentId || execution.environmentId,tasks:[task]},task,uncertain:Boolean(state.progressError)});
          Object.assign(view,openingView);
          title = [tr('image'),productionStageLabel(openingView)].join(' · ');
          detail = [productionTaskDetail(openingView),state.progressError].filter(Boolean).join(' · ');
        } else {
          Object.assign(view,{state:state.progressError ? 'disconnected' : 'running',active:true,value:null,max:null});
          title = tr(state.progressError ? 'connectionLost' : 'startingVideo');
          detail = state.progressError || tr('execution',{done:view.completed || 0,total:shots().length});
        }
      } else if (!view.active && productionFailure(project)) {
        Object.assign(view,{state:'failed',active:false,value:null,max:null});
        title = tr('failed'); detail = productionFailure(project);
      }
    } else if (activeProduction(project) || ['production-images','production-music'].includes(state.action) || productionFailure(project) && project.production.nextAction === 'generate' && !state.action && !activeAI(project)) {
      const sequence = project.production?.sequential === true;
      const videoPhase = sequence && ['generating-shot','starting-video'].includes(project.production.phase);
      if (videoPhase && view.active && !view.sceneIndex) {
        detail = [tr('currentShot',{number:project.production.shotIndex,total:project.production.shotCount,title:project.production.shotTitle || ''}),detail].filter(Boolean).join(' · ');
      } else if (!videoPhase || !view.active) {
        const materialView=resolveDirectorProductionExecution({production:project?.production,submitting:['production-images','production-music'].includes(state.action),uncertain:Boolean(state.progressError)});
        Object.assign(view,materialView);
        title=videoPhase ? tr('startingVideo') : [productionTaskLabel(materialView.task),productionStageLabel(materialView)].join(' · ');
        detail=[sequence ? tr('currentShot',{number:project.production.shotIndex,total:project.production.shotCount,title:project.production.shotTitle || ''}) : '',productionTaskDetail(materialView),tr('materialsProgress',{done:materialView.completed,total:materialView.total}),state.progressError].filter(Boolean).join(' · ');
      }
    }
    paintComposerExecution(host,{...view,title,detail,elapsedLabel:tr('elapsed'),progressLabel:tr('generationProgress')});
  }
  function paintExternalAuthoring() {
    paintWorkbar(); paintSavedWork();
    for (const element of host.querySelectorAll('.cd-workflow,.cd-engine,.cd-stage-workspace,.cd-execution-dock,[data-cd-start],[data-cd-progress-message]')) element.hidden = true;
    let panel = host.querySelector('[data-cd-external-authoring]');
    if (!panel || panel.hidden) {
      // A hidden legacy player must not keep sounding behind this draft.
      for (const player of host.querySelectorAll('video,audio')) { player.pause(); player.remove(); }
      previewKey = ''; filmPreviewKey = '';
    }
    if (!panel) { panel = host.ownerDocument.createElement('article'); panel.className = 'cd-external-authoring'; panel.dataset.cdExternalAuthoring = ''; panel.innerHTML = '<div data-cd-external-overview></div><section data-cd-external-review></section><div data-cd-external-content></div>'; host.querySelector('.cd-studio-heading').after(panel); }
    panel.hidden = false;
    const markup = renderExternalDirectorWork(state.project, {tr,escape:esc});
    // Keep the review subtree connected while authored status/revision changes.
    // Replacing its ancestor would interrupt native media playback in browsers.
    if (panel.dataset.markup !== markup) { const [overview,content] = markup.split('<section data-cd-external-review></section>'); for (const [selector,html] of [['[data-cd-external-overview]',overview],['[data-cd-external-content]',content]]) { const region = panel.querySelector(selector); if (region.dataset.markup !== html) { region.innerHTML = html; region.dataset.markup = html; } } panel.dataset.markup = markup; }
    externalReview.update(state.project,panel.querySelector('[data-cd-external-review]'),{requestedProjectId:requestedReviewLink?.projectId || '',requestedDeliveryId:requestedReviewLink?.deliveryId || ''});
    const error = host.querySelector('[data-cd-error]'); error.hidden = !state.error; error.textContent = state.error;
    host.querySelector('[data-cd-save-status]').textContent = tr('saved');
    picker.setBusy(true);
  }
  function paint() {
    if (!host) return;
    if (isExternalDirectorWork(state.project)) { paintExternalAuthoring(); return; }
    externalReview.deactivate();
    const external = host.querySelector('[data-cd-external-authoring]'); if (external) external.hidden = true;
    paintFields(); paintReferences(); paintBoard(); paintInspector(); paintReview(); paintNotes(); paintActions(); picker.setBusy(locked());
  }

  async function loadCatalog() {
    if (isExternalDirectorWork(state.project)) return;
    const own = generation, environmentId = state.generationEnvironmentId, serial = ++catalogRead; state.catalog = null; state.catalogError = '';
    if (!environmentId) { paint(); return; }
    try { const data = await api('/api/comfy/environments/' + encodeURIComponent(environmentId) + '/video/catalog'); if (host && own === generation && serial === catalogRead && state.generationEnvironmentId === environmentId) state.catalog = data; }
    catch(error) { if (host && own === generation && serial === catalogRead && state.generationEnvironmentId === environmentId && error.name !== 'AbortError') state.catalogError = error.message || tr('noCatalog'); }
    applyDeferredVideoDefaults(); paint();
    if (state.catalog && host && own === generation && serial === catalogRead && state.generationEnvironmentId === environmentId) void loadDeliveryCatalog(environmentId);
  }
  function applyDeferredVideoDefaults() {
    const defaults = directorDeferredVideoDefaults(state.catalog, state.project);
    if (!defaults) return;
    state.project.recipeId = defaults.recipeId; state.project.videoSettings = defaults.videoSettings;
    changed(['recipeId','videoSettings']);
  }
  async function loadStatus() {
    if (isExternalDirectorWork(state.project)) return;
    const own = generation, serial = ++statusRead, environmentId = state.generationEnvironmentId || '';
    try { const status = await api('/api/director/status' + (environmentId ? '?environmentId=' + encodeURIComponent(environmentId) : '')); if (!host || own !== generation || serial !== statusRead || environmentId !== (state.generationEnvironmentId || '')) return; state.status = status; state.models = status.models || []; state.statusError = ''; }
    catch(error) { if (host && own === generation && serial === statusRead && error.name !== 'AbortError') { state.statusError = error.message || tr('aiOffline'); state.status = {ready:false}; } }
    paint();
  }
  async function loadProject(projectId, {discard=false} = {}) {
    const own = generation;
    if (!discard) await flushSave();
    if (!host || own !== generation) return false;
    if (!discard && (state.conflict || state.dirty)) return false;
    const serial = ++readSerial;
    visibilityRefresh = false;
    const project = await api('/api/director/projects/' + encodeURIComponent(projectId));
    if (!host || own !== generation || serial !== readSerial) return;
    state.dirty = false; dirtyFields.clear(); state.conflict = false; state.error = ''; state.progressError = ''; state.example = false; state.previewTakeId = ''; state.delivery.mode = 'original'; inspectorKey = ''; previewKey = ''; state.runtimePreference = ''; accept(project); lastFullRead = {id:project.id,at:Date.now()}; selectRuntime(); paint(); await Promise.allSettled([loadCatalog(),loadStatus()]); return true;
  }
  function reviewLinkChanged() {
    const own = generation, navigation = ++reviewNavigationSerial;
    // Supersede only this navigation's reads; do not interrupt saves or running
    // work. The previous project's server history and feedback drafts remain.
    if (reviewNavigationInProgress) { readSerial++; state.loading = false; reviewNavigationInProgress = false; }
    requestedReviewLink = externalDirectorReviewRoute(host.ownerDocument.defaultView.location.hash);
    if (!requestedReviewLink || requestedReviewLink.projectId === state.project?.id) { paint(); return; }
    const projectId = requestedReviewLink.projectId;
    wantedProjectId = projectId; if (!state.openIds.includes(projectId)) state.openIds.push(projectId);
    if (!state.project) return; // The initial list read restores the latest link.
    if (state.loading || state.saving || state.dirty || state.conflict || state.action && state.action !== 'external-review') { state.error = tr('externalReviewNavigationBusy'); paint(); return; }
    state.loading = true; reviewNavigationInProgress = true; paint();
    // A deep link is a read, never an implicit legacy draft save.
    void loadProject(projectId,{discard:true}).catch(error => { if (host && own === generation && navigation === reviewNavigationSerial) showError(error); }).finally(() => {
      if (host && own === generation && navigation === reviewNavigationSerial) { reviewNavigationInProgress = false; state.loading = false; paint(); }
    });
  }
  async function refresh() {
    state.loading = true; paintActions(); const own = generation;
    try {
      if (state.project && state.dirty) await flushSave();
      if (!host || own !== generation) return;
      const results = await Promise.allSettled([api('/api/director/projects?includeDeleted=true'),api('/api/comfy/environments')]);
      if (!host || own !== generation) return;
      if (results[0].status === 'fulfilled') state.projects = results[0].value.items || []; else showError(results[0].reason);
      if (results[1].status === 'fulfilled') { state.environments = results[1].value.items || []; selectRuntime(); }
      else { state.catalog = null; state.catalogError = results[1].reason.message || tr('noCatalog'); }
      const listed = results[0].status === 'fulfilled';
      if (listed) { const available = new Set(state.projects.filter(item => !item.deletedAt).map(item => item.id)); state.openIds = state.openIds.filter(id => available.has(id)); }
      if (listed && requestedReviewLink && !state.projects.some(item => !item.deletedAt && item.id === requestedReviewLink.projectId)) state.error = tr('externalReviewProjectMissing');
      if (listed && !requestedReviewLink && !workspaceKnown && !state.openIds.length) { const recent = state.projects.find(item => !item.deletedAt); if (recent) { state.openIds = [recent.id]; wantedProjectId = recent.id; } }
      const restoreId = requestedReviewLink && !state.project ? state.openIds.find(id => id === requestedReviewLink.projectId) : state.openIds.includes(wantedProjectId) ? wantedProjectId : state.openIds[0];
      if (listed && !state.project && restoreId) await loadProject(restoreId);
      else if (state.project) { const projectId = state.project.id, serial = ++readSerial; try { visibilityRefresh = false; const latest = await api(route()); if (host && own === generation && serial === readSerial && state.project?.id === projectId) { accept(latest,{preserve:state.dirty}); lastFullRead = {id:latest.id,at:Date.now()}; } } catch(error) { showError(error); } await Promise.allSettled([loadCatalog(),loadStatus()]); }
      else await loadStatus();
      if (host && own === generation && listed) persistWorkspace();
    } finally {
      if (host && own === generation) { state.loading = false; paint(); }
    }
  }
  function focusProjectTab(projectId) { [...host.querySelectorAll('[role=tab][data-cd-project-id]')].find(element => element.dataset.cdProjectId === projectId)?.focus({preventScroll:true}); }
  async function openProject(projectId) {
    if (switchingBlocked() || !state.projects.some(item => item.id === projectId && !item.deletedAt)) return;
    if (state.project?.id === projectId) { host.querySelector('[data-work-picker]')?.close(); focusProjectTab(projectId); return; }
    const own = generation; state.action = 'open-project'; paint();
    try { if (await loadProject(projectId) && host && own === generation) host.querySelector('[data-work-picker]')?.close(); }
    finally { if (host && own === generation) { state.action = ''; paint(); focusProjectTab(state.project?.id); } }
  }
  async function closeProject(projectId) {
    if (switchingBlocked() || !state.openIds.includes(projectId)) return;
    const index = state.openIds.indexOf(projectId), remaining = state.openIds.filter(id => id !== projectId), current = state.project?.id === projectId;
    const own = generation; state.action = 'close-project'; paint();
    try {
      if (current) { await flushSave(); if (!host || own !== generation || state.conflict || state.dirty) return; if (remaining.length) await loadProject(remaining[Math.min(index,remaining.length-1)]); else clearProject(); }
      if (!host || own !== generation) return;
      state.openIds = state.openIds.filter(id => id !== projectId); persistWorkspace();
    } finally { if (host && own === generation) { state.action = ''; paint(); if (state.project) focusProjectTab(state.project.id); else host.querySelector('[data-cd-action=new]')?.focus(); } }
  }
  async function deleteSavedProject(projectId) {
    const target = state.projects.find(item => item.id === projectId); if (switchingBlocked() || !target || activeAI(target) || activeRun(target) || activeProduction(target)) return;
    const own = generation; state.action = 'delete-project'; paint();
    try {
      if (state.project?.id === projectId) { await flushSave(); if (state.conflict || state.dirty) return; }
      if (!host || own !== generation) return;
      const value = await api('/api/director/projects/'+encodeURIComponent(projectId)+'/delete',{revision:state.project?.id === projectId ? state.project.revision : target.revision});
      if (!host || own !== generation) return;
      const index = state.projects.findIndex(item => item.id === projectId); if (index >= 0) state.projects[index] = projectListEntry(value);
      state.openIds = state.openIds.filter(id => id !== projectId);
      if (state.project?.id === projectId) { clearProject(); if (state.openIds.length) await loadProject(state.openIds[0]); }
      if (!host || own !== generation) return; persistWorkspace(); toast(workText('deleted'));
    } catch(error) {
      if (!host || own !== generation) return;
      if (projectId !== state.project?.id && error.status === 409) {
        state.error = tr('savedWorkChanged');
        try { const latest = await api('/api/director/projects?includeDeleted=true'); if (host && own === generation) state.projects = latest.items || []; } catch { /* Keep the open document editable even if the list is temporarily unavailable. */ }
      } else throw error;
    } finally { if (host && own === generation) { state.action = ''; paint(); } }
  }
  async function openSavedWork() {
    if (switchingBlocked()) return;
    const dialog = host.querySelector('[data-work-picker]'); dialog.showModal(); paintSavedWork(); dialog.querySelector('[data-work-query]').focus();
    const own = generation;
    try { const value = await api('/api/director/projects?includeDeleted=true'); if (host && own === generation) { state.projects = value.items || []; paintWorkbar(); paintSavedWork(); } } catch(error) { showError(error); }
  }
  async function poll() {
    if (!host || pollBusy || state.saving || state.action) return;
    if (!state.project) { pollBusy = true; try { await syncRuntime({skipUnchangedPaint:true}); } finally { pollBusy = false; } return; }
    pollBusy = true; const own = generation, projectId = state.project.id, serial = readSerial;
    const current = () => host && own === generation && serial === readSerial && state.project?.id === projectId && !state.saving && !state.action;
    try {
      // Active reads still refresh the execution snapshot. Idle work only reads
      // its lightweight revision, without cloning and repainting an unchanged
      // story, plan and take history every two seconds. Periodic full reads
      // still reconcile completed media changed outside Director; only actual
      // GET observations advance that deadline, never an autosave response.
      let needsProject = working() || Boolean(state.progressError) || visibilityRefresh
        || lastFullRead.id !== projectId || Date.now()-lastFullRead.at >= idleRefreshMs;
      if (!needsProject) {
        const summary = await api(route('/state'));
        if (!current()) return;
        if (summary?.id !== projectId || !Number.isInteger(summary.revision) || typeof summary.active !== 'boolean') throw new Error(tr('error'));
        needsProject = summary.revision !== state.project.revision || summary.active || visibilityRefresh;
      }
      if (needsProject) {
        const requestedVisibility = visibilityRefresh;
        visibilityRefresh = false;
        const project = await api(route());
        if (!current()) { if (requestedVisibility && host && own === generation && serial === readSerial && state.project?.id === projectId) visibilityRefresh = true; return; }
        const wasAI = activeAI(state.project); accept(project,{preserve:state.dirty}); lastFullRead = {id:project.id,at:Date.now()};
        if (state.error === state.progressError) state.error = '';
        state.progressError = ''; if (wasAI && !activeAI(project)) state.example = false; paint();
      }
      if (current()) await syncRuntime({skipUnchangedPaint:true});
    }
    catch(error) { if (own === generation && serial === readSerial && state.project?.id === projectId && error.name !== 'AbortError') { state.progressError = error.message || tr('requestTimeout'); showError(error); } }
    finally { pollBusy = false; }
  }
  function defaultsForRecipe() {
    const r = recipe(); if (!r || !state.project) return;
    const next = {...clone(r.defaults || {}),recipeId:r.id,output:{format:'mp4',folder:'',embedWorkflow:true,...clone(r.defaults?.output || {})}};
    // Reapplying the values already in use is not a creative change and must
    // not invalidate completed clips merely by expanding a sparse default.
    if ((!state.project.videoSettings.recipeId || state.project.videoSettings.recipeId === r.id) && JSON.stringify(canonicalSettings(effectiveSettings())) === JSON.stringify(canonicalSettings(next))) { paint(); return; }
    state.project.videoSettings = next; changed('videoSettings'); paint();
  }
  async function newProject() {
    const own = generation; await flushSave(); if (!host || own !== generation || state.conflict || state.dirty) return; await syncRuntime(); await loadCatalog(); if (!host || own !== generation) return;
    const project = await api('/api/director/projects',{name:tr('untitled'),language:'English',spokenLanguage:'English',modelId:state.status?.textModelId || '',analysisModelId:state.status?.analysisModelId || '',environmentId:state.generationEnvironmentId || '',...directorNewVideoDefaults(state.catalog)});
    if (!host || own !== generation) return; readSerial++; state.dirty = false; dirtyFields.clear(); state.example = false; state.selected = ''; state.previewTakeId = ''; state.delivery.mode = 'original'; inspectorKey = ''; previewKey = ''; accept(project); paint();
    void loadStatus(); void loadCatalog().then(() => { if (host && own === generation && state.project?.id === project.id && !Object.keys(state.project.videoSettings).length && recipe()) defaultsForRecipe(); }).catch(showError);
  }
  function examplePlan() {
    state.project.idea ||= tr('exampleIdea'); state.project.targetSeconds = 15; state.project.plan = {title:tr('exampleTitle'),synopsis:tr('exampleSynopsis'),bible:tr('exampleBible'),shots:[1,2,3].map((number,index) => ({id:id(),scene:index === 0 ? 1 : 2,title:tr(['exampleOne','exampleTwo','exampleThree'][index]),description:tr(['exampleDescOne','exampleDescTwo','exampleDescThree'][index]),prompt:tr(['examplePromptOne','examplePromptTwo',referenceMode() ? 'examplePromptThreeCut' : 'examplePromptThree'][index]),duration:5,connection:index === 2 && !referenceMode() ? 'continue' : 'cut',sourceId:'',lastSourceId:'',referenceIds:[]}))}; state.example = true; state.selected = shots()[0].id; changed(['idea','plan','targetSeconds']); paint();
  }
  async function projectAction(action, body = {}) {
    if (!state.project) return;
    const own = generation, projectId = state.project.id, current = () => host && own === generation && state.project?.id === projectId;
    await flushSave(); if (!current() || state.conflict || state.dirty) return;
    if (['story','plan','review','revise','generate','production'].includes(action)) {
      await syncRuntime();
      if (!current()) return;
      applyDeferredVideoDefaults();
      if (['story','plan','review','revise'].includes(action) && currentModel()?.id !== state.project.modelId && currentModel()) { state.project.modelId = currentModel().id; changed('modelId'); }
      await flushSave(); if (!current() || state.conflict || state.dirty) return;
      body = {...body, executionEnvironmentId:state.generationEnvironmentId};
      const binding = state.environments.find(item => item.id === state.generationEnvironmentId)?.executionBinding;
      if (['story','plan','review','revise','production'].includes(action) && binding) body.executionBinding = clone(binding);
    }
    if (action === 'plan' && !state.project.story?.script?.trim()) throw new Error(tr('confirmBeforePlan'));
    if (action === 'generate') {
      if (!directorStoryPlanReady(state.project)) throw new Error(tr(directorRequiredPlanReviewBlocked(state.project) ? 'requiredPlanReviewHelp' : 'storyPlanChanged'));
      if (!modelSelection().ready || samplingRequirement()) throw new Error(videoRequirement() || tr('missingModels'));
      const targets = body.shotIds ? shots().filter(item => body.shotIds.includes(item.id)) : shots();
      if (!targets.every(item => item.prompt?.trim())) throw new Error(tr('noPrompt'));
      if (recipe()?.family === 'h3' || state.project.recipeId === 'minimax-h3') { const key = noticeKey(); if (!await notice.request({key,isCurrent:() => Boolean(host && key === noticeKey())})) return; }
    }
    if (!current()) return; const sectionAtRequest = state.activeSection;
    if (aiActions.includes(action)) dismissAiFailure();
    const updated = await api(route('/' + action),{revision:state.project.revision,...body});
    if (!host || own !== generation || state.project?.id !== projectId) return; accept(updated); state.dirty = false; dirtyFields.clear(); if (['story','plan','review','revise'].includes(action)) state.example = false; if (state.activeSection === sectionAtRequest && ['story','plan','generate'].includes(action)) state.activeSection = action === 'story' ? 'story' : action === 'plan' ? 'plan' : 'takes'; paint();
    if (action === 'plan') void loadProductionCatalog();
  }
  function showSection(section) {
    if (isExternalDirectorWork(state.project)) return;
    state.activeSection = section; paintWorkflow(); paintExecution();
    if (section === 'plan' && !state.productionCatalog) void loadProductionCatalog();
    const page = host.querySelector(`[data-cd-stage-page=${section}]`); page?.querySelector('input:not(:disabled),textarea:not(:disabled),button:not(:disabled)')?.focus({preventScroll:true});
  }
  function renameProject() {
    if (!state.project || isExternalDirectorWork(state.project) || switchingBlocked() || working()) return;
    const dialog = host.querySelector('[data-work-rename]'), field = dialog.querySelector('[data-work-name]'); field.value = state.project.name; dialog.showModal(); field.focus(); field.select();
  }
  async function act(action, projectId) {
    if (isExternalDirectorWork(state.project) && !['new','refresh','open-work','open-project','close-project','delete-project'].includes(action)) return;
    if (action === 'copy-film-path') { const film = selectedExport(), path = filmPath(film); if (!exportUrl(film) || !path) return; await host.ownerDocument.defaultView.navigator.clipboard.writeText(path); toast(tr('filmPathCopied')); return; }
    if (action === 'retry-film-preview') { filmPreviewKey = ''; paintExports(); return; }
    if (action === 'retry-clip-preview') { if (previewPlaybackErrorKey !== previewKey) return; previewKey = ''; paintReview(); return; }
    if (action === 'open-work') return openSavedWork();
    if (action === 'open-project') return openProject(projectId);
    if (action === 'close-project') return closeProject(projectId);
    if (action === 'delete-project') return deleteSavedProject(projectId);
    if (action === 'rename') return renameProject();
    if (action === 'next-takes' || action === 'next-export') return showSection(action.slice(5));
    if (action === 'production-catalog') return loadProductionCatalog();
    if (action === 'choose-film-folder') { if (locked()) return; const own = generation, projectId = state.project.id; const path = await folderPicker.choose({initialPath:state.delivery.saveFolder,title:tr('chooseFilmFolder'),signal:requests.signal}); if (host && own === generation && state.project?.id === projectId && path !== null) { state.delivery.saveFolder = path; paintDelivery(); } return; }
    if (action === 'add-dialogue') { if (locked() || !shot()) return; shot().dialogue ||= []; if (shot().dialogue.length >= 12) return; shot().dialogue.push({characterId:shot().characterIds?.[0] || '',text:'',delivery:''}); changed('plan'); paintInspector(); return; }
    if (['save','plan','rebuild-plan','revise','generate','regenerate','export'].includes(action)) {
      const numbers = ['generate','regenerate'].includes(action) ? 'input[type=number]:not(:disabled)' : 'input[type=number]:not([data-cd-setting]):not(:disabled)';
      const invalid = [...host.querySelectorAll(numbers)].find(element => !element.checkValidity()); if (invalid) { invalid.reportValidity(); invalid.focus(); return; }
    }
    if (action === 'launcher') return navigate('comfy','launcher');
    if (action === 'model-hub') return navigate('comfy','model-hub');
    if (action === 'ai-settings') return navigate('composer','prompt');
    if (action === 'apply-profile') return applySamplingProfile(effectiveSettings().samplingProfileId || 'base');
    if (action === 'add-lora') return loraPicker.open({host:host.querySelector('[data-cd-dialogs]'),environmentId:state.generationEnvironmentId,files:state.catalog?.options?.loras || [],focusReturn:() => host?.querySelector('[data-cd-action=add-lora]')?.focus()});
    if (action === 'reference-upload' || action === 'reference-library') { sourceTarget = {kind:'reference',projectId:state.project?.id,environmentId:state.project?.environmentId,generation}; if (action === 'reference-upload') host.querySelector('[data-cd-upload]').click(); else picker.openAssets(); return; }
    if (action === 'upload') { sourceTarget = {projectId:state.project?.id,shotId:state.selected,environmentId:state.project?.environmentId,generation}; host.querySelector('[data-cd-upload]').click(); return; }
    if (action === 'library') { sourceTarget = {projectId:state.project?.id,shotId:state.selected,environmentId:state.project?.environmentId,generation}; picker.openAssets(); return; }
    if (action === 'add') { state.project.plan ||= {title:state.project.name,synopsis:'',bible:'',shots:[]}; const newShot = {id:id(),scene:shots().at(-1)?.scene || 1,title:tr('shot',{number:shots().length+1}),description:'',prompt:'',duration:5,connection:'cut',sourceId:'',lastSourceId:''}; shots().push(newShot); state.selected = newShot.id; changed(); paint(); return; }
    if (action === 'example') { examplePlan(); return; }
    if (action === 'defaults') { defaultsForRecipe(); return; }
    if (['up','down','remove','remove-image'].includes(action)) {
      const current = shot(); if (!current) return;
      if (action === 'remove-image') current.sourceId = '';
      else { const index = shots().indexOf(current); if (action === 'remove') { shots().splice(index,1); state.selected = shots()[Math.min(index,shots().length-1)]?.id || ''; if (!shots().length) state.project.plan = null; } else { const destination = index + (action === 'up' ? -1 : 1); if (destination < 0 || destination >= shots().length) return; [shots()[index],shots()[destination]] = [shots()[destination],shots()[index]]; } if (shots()[0]) shots()[0].connection = 'cut'; }
      changed(); paint(); return;
    }
    if (action === 'comment') { const field = host.querySelector('[data-cd-comment]'), text = field.value.trim(); if (!text) { field.focus(); return; } state.project.comments.push({id:id(),shotId:host.querySelector('[data-cd-comment-scope]').value === 'shot' ? state.selected : '',text,status:'pending'}); field.value = ''; changed('comments'); paintNotes(); paintActions(); return; }
    if (state.action) return;
    const own = generation; state.action = action; state.error = ''; paint();
    try {
      if (action === 'save') await flushSave({manual:true});
      else if (action === 'new') await newProject();
      else if (action === 'refresh') { await flushSave(); await refresh(); }
      else if (action === 'reload') await loadProject(state.project.id,{discard:true});
      else if (action === 'regenerate') await projectAction('generate',{shotIds:[state.selected]});
      else if (action === 'rebuild-plan') await projectAction('plan');
      else if (action === 'select-take') { const take = previewedTake(); if (take && directorTakeSelectable(take)) await projectAction('select-take',{shotId:state.selected,promptId:take.promptId}); }
      else if (action === 'story') await projectAction('story',{mode:directorStoryMode(state.project),modelId:currentModel()?.id,analysisModelId:state.project.analysisModelId || undefined});
      else if (action === 'confirm-story') await projectAction('confirm-story',{storyId:state.project.story?.id});
      // The assembler derives original dimensions and FPS from recorded clips;
      // editable generation settings and previewed takes cannot override them.
      else if (action === 'export') { if (deliveryIssue()) throw new Error(deliveryIssue()); state.selectedExportId = ''; await projectAction('export',{saveFilm:true,format:'mp4',...(state.delivery.saveFolder.trim() ? {saveFolder:state.delivery.saveFolder.trim()} : {}),...(state.delivery.mode === 'upscale' ? {executionEnvironmentId:state.generationEnvironmentId,upscale:{engine:'seedvr2',scale:2,model:state.delivery.model,vae:state.delivery.vae}} : {})}); }
      else if (['save-film','delete-film','restore-film'].includes(action)) { const film = selectedExport(); if (film) await projectAction('films/'+encodeURIComponent(film.id)+'/'+action.split('-')[0],action === 'save-film' && state.delivery.saveFolder.trim() ? {saveFolder:state.delivery.saveFolder.trim()} : {}); }
      else if (action === 'production-images') { const r = imageProductionRecipe(); if (!imageProductionReady()) throw new Error(tr('chooseImageFiles')); const defaults = clone(r.defaults || {}), settings = {recipeId:r.id,width:defaults.width || 1024,height:defaults.height || 1024,generation:Object.fromEntries(['seed','steps','cfg','sampler','scheduler'].filter(key => defaults[key] !== undefined).map(key => [key,defaults[key]]))}; for (const [key,field] of Object.entries(r.modelFields || {})) settings[key] = state.imageFiles?.[key] || field.selected || defaults[key] || ''; await projectAction('production',{action:'images',imageSettings:settings,...(shots().length && shots().every(item=>directorShotImageReady(state.project,item)) ? {regenerate:true} : {})}); }
      else if (action === 'production-music') { const r = musicProductionRecipe(); if (!r?.ready || !state.musicStyle.trim()) return; await projectAction('production',{action:'music',musicSettings:{...clone(r.defaults || {}),recipeId:r.id,style:state.musicStyle.trim(),lyrics:state.musicLyrics,maxDuration:state.project.targetSeconds}}); }
      else if (action === 'production-cancel') await projectAction('production/cancel');
      else if (['plan','review','revise','cancel-ai','generate','stop'].includes(action)) await projectAction(action);
    } catch(error) { showError(error); }
    finally { if (host && own === generation) { state.action = ''; paint(); } }
  }
  async function importSource(body,target) {
    const current = () => host && target?.generation === generation && target.projectId === state.project?.id && (target.kind === 'reference' || target.shotId === state.selected) && target.environmentId === state.project.environmentId;
    if (!current() || locked()) throw new Error(tr('uploadChanged'));
    state.action = 'upload-source'; paint();
    try {
      const imported = await api('/api/comfy/environments/' + encodeURIComponent(target.environmentId) + '/video/sources',body), source = imported.source || imported;
      if (!current()) throw new Error(tr('uploadChanged'));
      if (!source?.id) throw new Error(tr('uploadError'));
      state.sourceInfo.set(source.id,source);
      if (target.kind === 'reference') { if (state.project.references.length >= 9) throw new Error(tr('referenceLimit')); state.project.references.push({id:id(),sourceId:source.id,label:source.name || tr('referenceLabel'),role:'auto',description:''}); changed('references'); }
      else { shot().sourceId = source.id; changed(); }
      await flushSave(); return true;
    } finally { state.action = ''; paint(); }
  }
  async function upload(file) {
    if (!file || locked()) return;
    if (file.size <= 0 || file.size > 10*1024*1024 || !['image/png','image/jpeg','image/webp','image/avif'].includes(file.type)) throw new Error(tr('uploadError'));
    const target = sourceTarget, Reader = host.ownerDocument.defaultView.FileReader;
    const dataUrl = await new Promise((resolve,reject) => { const reader = new Reader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error(tr('uploadError'))); reader.readAsDataURL(file); });
    await importSource({dataUrl,name:file.name},target);
  }
  function edit(event) {
    const element = event.target, project = state.project; if (!project || isExternalDirectorWork(project) || element.disabled || event.isComposing) return;
    if (element.matches('[data-cd-field]')) {
      const key = element.dataset.cdField; if (key === 'targetSeconds' && !element.checkValidity()) return;
      if (key === 'environmentId') { state.runtimePreference = element.value; state.generationEnvironmentId = element.value; if (!project.environmentId && !project.execution) { project.environmentId = element.value; changed(key); } state.catalog = null; state.productionCatalog = null; state.productionLoading = false; void Promise.allSettled([loadCatalog(),loadStatus()]); paintActions(); return; }
      project[key] = key === 'targetSeconds' ? Number(element.value) : element.value; changed(key);
      if (key === 'recipeId') defaultsForRecipe();
    } else if (element.matches('[data-cd-story]') && project.story) { project.story[element.dataset.cdStory] = element.value; project.story.status = 'draft'; changed('story'); paintStory();
    } else if (element.matches('[data-cd-production-field]')) { state[element.dataset.cdProductionField] = element.value; if (element.dataset.cdProductionField === 'imageRecipeId') state.imageFiles = {}; paintProduction(); return;
    } else if (element.matches('[data-cd-production-model]')) { state.imageFiles ||= {}; state.imageFiles[element.dataset.cdProductionModel] = element.value; paintProduction(); return;
    } else if (element.matches('[data-cd-character-ids]') && shot()) { shot().characterIds = [...element.selectedOptions].map(item => item.value); changed('plan'); paintInspector();
    } else if (element.matches('[data-cd-dialogue]') && shot()) { const row = shot().dialogue?.[Number(element.closest('[data-cd-dialogue-index]')?.dataset.cdDialogueIndex)]; if (!row) return; row[element.dataset.cdDialogue] = element.value; changed('plan');
    } else if (element.matches('[data-cd-sound]') && shot()) { shot().sound ||= {}; shot().sound[element.dataset.cdSound] = element.value; changed('plan');
    } else if (element.matches('[data-cd-shot]') && shot()) {
      const key = element.dataset.cdShot; if (['scene','duration'].includes(key) && !element.checkValidity()) return;
      shot()[key] = ['scene','duration'].includes(key) ? Number(element.value) : key === 'prompt' ? directorStoredReferencePrompt(element.value,element.cdReferenceTokens) : element.value; changed(); paintInspector();
    } else if (element.matches('[data-cd-setting]')) {
      if (element.type === 'number' && !element.checkValidity()) { paintActions(); return; }
      const key = element.dataset.cdSetting;
      if (key === 'samplingProfileId') { try { applySamplingProfile(element.value); } catch(error) { showError(error); } return; }
      else { project.videoSettings[key] = element.type === 'checkbox' ? element.checked : Number(element.value); if (['steps','sampler','scheduler','videoShift','audioShift'].includes(key)) { project.videoSettings.samplingProfileId = ''; project.videoSettings.loras = samplingProfileLoras(recipe(),effectiveSettings().loras || [],''); } }
      changed('videoSettings'); paintFields(); paintDelivery(); paintActions();
    } else if (element.matches('[data-cd-lora-weight]')) { if (!element.checkValidity()) { paintActions(); return; } project.videoSettings.loras = clone(effectiveSettings().loras || []); const row = project.videoSettings.loras[Number(element.dataset.cdLoraWeight)]; if (!row) return; row.strengthModel = Number(element.value); changed('videoSettings'); paintFields(); paintActions();
    } else if (element.matches('[data-cd-ref-field]')) { const reference = project.references.find(item => item.id === element.closest('[data-cd-reference]')?.dataset.cdReference); if (!reference) return; reference[element.dataset.cdRefField] = element.value; changed('references'); paintInspector();
    } else if (element.matches('[data-cd-shot-reference]') && shot()) { const selected = new Set(shot().referenceIds || []); if (element.checked) selected.add(element.dataset.cdShotReference); else selected.delete(element.dataset.cdShotReference); shot().referenceIds = project.references.filter(item => selected.has(item.id)).map(item => item.id); changed(); paintInspector();
    } else if (element.matches('[data-cd-delivery-field]')) { state.delivery[element.dataset.cdDeliveryField] = element.value; paintDelivery(); paintActions();
    } else if (element.matches('[data-cd-model]')) { project.videoSettings.models ||= {}; project.videoSettings.models[element.dataset.cdModel] = element.value; changed('videoSettings'); paintFields(); paintActions(); }
  }
  function unmount() {
    externalReview.deactivate();
    reviewNavigationSerial++; reviewNavigationInProgress = false;
    folderPicker.cancel();
    generation++; readSerial++; runtimeRead++; events?.abort(); requests?.abort(); clearTimeout(saveTimer); clearInterval(timer); picker.unmount(); loraPicker.unmount(); notice.unmount(); host = null; events = null; requests = null; timer = undefined; state.action = ''; state.saving = false; state.loading = false; pollBusy = false; runtimeFingerprint = ''; runtimeUnavailable = false; lastFullRead = {id:'',at:0}; visibilityRefresh = false;
  }
  function mount(element) {
    unmount(); host = element; if (!host) return;
    const Controller = host.ownerDocument.defaultView?.AbortController || globalThis.AbortController; events = new Controller(); requests = new Controller(); state.loading = true; inspectorKey = ''; boardMarkup = ''; previewKey = ''; filmPreviewKey = ''; readWorkspace(); requestedReviewLink = externalDirectorReviewRoute(host.ownerDocument.defaultView.location.hash); if (requestedReviewLink) { wantedProjectId = requestedReviewLink.projectId; if (state.project?.id !== wantedProjectId) state.project = null; if (!state.openIds.includes(wantedProjectId)) state.openIds.push(wantedProjectId); } host.innerHTML = skeleton(); buildStagePages();
    host.ownerDocument.addEventListener('visibilitychange',() => { if (!host.ownerDocument.hidden) { visibilityRefresh = true; void poll(); } },{signal:events.signal});
    host.ownerDocument.defaultView.addEventListener('hashchange',reviewLinkChanged,{signal:events.signal});
    host.querySelector('[data-cd-video-requirement]').insertAdjacentHTML('afterend',`<div class="cd-actions" data-cd-setup-actions hidden>${button('model-hub',tr('modelHub'))}${button('launcher',tr('launcher'))}</div>`);
    host.querySelector('[data-cd-output-length]').insertAdjacentHTML('afterend','<div data-cd-timing></div>');
    host.querySelector('[data-cd-output-length]').insertAdjacentHTML('afterend',`<p class="cd-message is-error" data-cd-preview-playback-error hidden role="alert">${esc(tr('clipPlaybackError'))} ${button('retry-clip-preview',tr('retryPreview'))}</p>`);
    host.querySelector('[data-cd-export-help]').insertAdjacentHTML('beforebegin',`<div class="cd-delivery" data-cd-delivery><div class="cd-delivery-main"><label class="cd-field"><span>${esc(tr('delivery'))}</span><select data-cd-delivery-field="mode">${option('original',tr('originalDelivery'))}${option('upscale',tr('upscaleDelivery'))}</select></label><div><strong data-cd-delivery-summary></strong><p class="cd-muted" data-cd-delivery-help></p></div></div><details data-cd-upscale-files hidden><summary>${esc(tr('files'))}</summary><div class="cd-two"><label class="cd-field"><span>${esc(tr('upscaleModel'))}</span><select data-cd-delivery-field="model"></select></label><label class="cd-field"><span>${esc(tr('vae'))}</span><select data-cd-delivery-field="vae"></select></label></div></details></div>`);
    const script = host.querySelector('[data-cd-field=script]').closest('label'), details = host.ownerDocument.createElement('details'); script.before(details); details.innerHTML = `<summary>${esc(tr('script'))}</summary>`; details.append(script);
    host.querySelector('[data-cd-delivery]').insertAdjacentHTML('beforeend',`<div class="cd-film-folder"><label class="cd-field"><span>${esc(tr('filmFolder'))}</span><input data-cd-delivery-field="saveFolder" placeholder="${esc(tr('defaultFilmFolder'))}"></label>${button('choose-film-folder',tr('chooseFilmFolder'))}<p class="cd-muted">${esc(tr('filmFolderHelp'))}</p></div>`);
    notice.mount(host.querySelector('[data-cd-dialogs]')); picker.mount(host.querySelector('[data-cd-dialogs]'));
    host.addEventListener('click',event => {
      const dismiss = event.target.closest('[data-work-action=dismiss]'); if (dismiss) { event.preventDefault(); dismiss.closest('dialog')?.close(); focusProjectTab(state.project?.id); return; }
      const step = event.target.closest('[data-cd-step]'); if (step) { showSection(step.dataset.cdStep); return; }
      const film = event.target.closest('[data-cd-export-id]'); if (film) { state.selectedExportId = film.dataset.cdExportId; paintExports(); paintExecution(); return; }
      const reviewShot = event.target.closest('[data-cd-review-shot]'); if (reviewShot) { state.selected = reviewShot.dataset.cdReviewShot; state.previewTakeId = ''; paint(); host.querySelector('[data-cd-shot=title]')?.focus({preventScroll:true}); return; }
      const dialogue = event.target.closest('[data-cd-remove-dialogue]'); if (dialogue && !dialogue.disabled && !locked() && shot()) { shot().dialogue.splice(Number(dialogue.dataset.cdRemoveDialogue),1); changed('plan'); paintInspector(); return; }
      const select = event.target.closest('[data-cd-shot-id]'); if (select) { state.selected = select.dataset.cdShotId; state.previewTakeId = ''; paintBoard(); paintInspector(); paintReview(); paintActions(); return; }
      const take = event.target.closest('[data-cd-take-id]'); if (take) { state.previewTakeId = take.dataset.cdTakeId; paintReview(); paintActions(); return; }
      const reference = event.target.closest('[data-cd-remove-reference]'); if (reference && !reference.disabled && !locked()) { state.project.references = state.project.references.filter(item => item.id !== reference.dataset.cdRemoveReference); for (const item of shots()) item.referenceIds = (item.referenceIds || []).filter(refId => refId !== reference.dataset.cdRemoveReference); changed(['references','plan']); paint(); return; }
      const lora = event.target.closest('[data-cd-remove-lora]'); if (lora && !lora.disabled && !locked()) { state.project.videoSettings.loras = (effectiveSettings().loras || []).filter((row,index) => index !== Number(lora.dataset.cdRemoveLora)); changed('videoSettings'); paint(); return; }
      const remove = event.target.closest('[data-cd-remove-note]'); if (remove && !remove.disabled && !activeAI(state.project)) { state.project.comments = state.project.comments.filter(item => item.id !== remove.dataset.cdRemoveNote); changed('comments'); paintNotes(); return; }
      const control = event.target.closest('[data-cd-action]'); if (control && !control.disabled) void act(control.dataset.cdAction,control.dataset.cdProjectId).catch(showError);
    },{signal:events.signal});
    host.addEventListener('input',event => { if (event.target.matches('[data-work-query]')) { paintSavedWork(); return; } if (!['SELECT','checkbox'].includes(event.target.tagName === 'SELECT' ? 'SELECT' : event.target.type)) edit(event); },{signal:events.signal});
    host.addEventListener('submit',event => { const dialog = event.target.closest('[data-work-rename]'); if (!dialog) return; event.preventDefault(); if (!state.project || isExternalDirectorWork(state.project) || locked()) return; const name = dialog.querySelector('[data-work-name]').value.trim(); if (!name) return; state.project.name = name; changed('name'); dialog.close(); paintFields(); focusProjectTab(state.project.id); },{signal:events.signal});
    host.addEventListener('dblclick',event => { const tab = event.target.closest('[role=tab][data-cd-project-id]'); if (tab?.dataset.cdProjectId === state.project?.id) renameProject(); },{signal:events.signal});
    host.addEventListener('keydown',event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && !event.altKey && state.project) { event.preventDefault(); if (!switchingBlocked()) void act('save').catch(showError); return; }
      const tab = event.target.closest('[role=tab][data-cd-project-id]'); if (!tab || tab.disabled) return;
      if (event.key === 'Delete') { event.preventDefault(); void closeProject(tab.dataset.cdProjectId).catch(showError); return; }
      const tabs = [...host.querySelectorAll('[role=tab][data-cd-project-id]')], index = tabs.indexOf(tab), next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length-1 : event.key === 'ArrowRight' ? (index+1)%tabs.length : event.key === 'ArrowLeft' ? (index+tabs.length-1)%tabs.length : -1;
      if (next >= 0) { event.preventDefault(); void openProject(tabs[next].dataset.cdProjectId).catch(showError); }
    },{signal:events.signal});
    host.addEventListener('compositionend',edit,{signal:events.signal});
    host.addEventListener('change',event => {
      if (event.target.matches('[data-cd-upload]')) { const file = event.target.files?.[0]; event.target.value = ''; void upload(file).catch(showError); }
      else if (event.target.tagName === 'SELECT' || event.target.type === 'checkbox') edit(event);
    },{signal:events.signal});
    host.addEventListener('error',event => { if (event.target.matches?.('.cd-shot-visual img')) event.target.remove(); if (currentPreviewPlayer(event.target)) { previewPlaybackErrorKey = previewKey; paintPreviewPlaybackError(); } },{capture:true,signal:events.signal});
    for (const type of ['loadeddata','canplay']) host.addEventListener(type,event => { if (currentPreviewPlayer(event.target)) { previewPlaybackErrorKey = ''; paintPreviewPlaybackError(); } },{capture:true,signal:events.signal});
    host.addEventListener('error',event => { if (event.target.matches?.('[data-cd-film-preview] video')) { state.filmPlaybackError = true; paintExports(); } },{capture:true,signal:events.signal});
    paint(); void refresh().catch(showError);
    timer = setInterval(() => void poll(),pollMs);
  }
  return {mount,unmount};
}
