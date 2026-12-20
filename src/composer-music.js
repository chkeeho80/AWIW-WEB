import { mountMusicSettingsDeck } from './composer-music-settings-deck.js';
import { builtinPreparationHint, readBuiltinPreparation } from './comfy-preparation.js';
import { composerExecutionBinding, composerEnvironmentBinding, newComposerEnvironment, retainComposerEnvironment, composerExecutionRequest, environmentFingerprint } from '../shared/composer-execution-environment.js';
import { restoreComposerJobEnvironments, rememberComposerJobEnvironment, composerJobEnvironment, composerJobEnvironmentGroups } from './composer-job-environments.js';
import { t, getLocale } from '../shared/i18n.js';
import { composerHint } from './composer-hints.js';
import { modelHubTarget } from '../shared/model-hub-address.js';
import { engineDown, onEngineReady, reportEngine, reportEngineError, useEngine, watchEnvironments } from './comfy-engine.js';
import './locales/composer-music.js';
import { enhanceChoicePickers } from './choice-picker.js';
import { musicMaterialChoices as materialChoices, randomMusicMaterials, musicThemeIdeas, musicThemeIdeaValues, musicSoundChoices, MUSIC_SOUND_VERSION, restoreMusicSound, buildMusicStyle, randomMusicSound, mergeMusicSoundStyle } from './music-writing-materials.js';
import { createMusicWritingAi } from './music-writing-ai.js';
import { estimateMusicDuration } from './music-duration.js';
import { renderMusicAuthor, renderMusicGeneration, renderMusicStudioHeading, renderMusicWorkareaHeading } from './composer-music-view.js';
import { renderComposerExecution, paintComposerExecution } from './composer-execution.js';
import { renderComposerIconButton, renderComposerIconLink } from './composer-controls.js';
import { composerOutputText, renderComposerOutputFolder } from './composer-output-settings.js';
import { createFolderPicker } from './folder-picker.js';
import { relativeOutputFolder } from './composer-prompt-tools.js';
import { createStageFrame, renderStageRecipe, paintStageRecipe } from './create-stage-frame.js';
import './locales/create-stage-frame.js';
import { mountWorkbenchInteractions } from './workbench-interactions.js';
import { createMusicWaveformView } from './music-waveform-view.js';
import { mountMusicLyricsEditor, renderMusicLyrics } from './music-lyrics-editor.js';
import { createComposerWorkSession, workText } from './composer-work-session.js';
import { renderComposerStart, composerStartText } from './composer-start.js';
import { createComposerRecentAudio } from './composer-recent-audio.js';
import { updateComposerRecentPreview } from './composer-recent.js';
import { createComposerHomePainter } from './composer-home-dom.js';
import { libraryHasResult, withoutDeletedOutputs } from './create-library-check.js';
import { bindStageTilt } from './stage-motion.js';
import { musicStyles, musicStyleName } from './music-writing-materials.js';
import { restoreMusicDraft, musicRecipeCatalogs, musicRecipeName, musicEngineSnapshot, restoreMusicEngineDrafts, changeMusicEngine, musicGenerationSettings } from './music-engine-drafts.js';
import { escapeHtml as defaultEscapeHtml } from '../shared/html-escape.js';
import { appRequest } from '../shared/app-request.js';
import { datedOutputFolder } from '../shared/generation-output-folders.js';
export { restoreMusicDraft } from './music-engine-drafts.js';

const STORAGE = 'awiw.composer.music.v1';
const tr = (key, values) => t(`composerMusic.${key}`, values);
const st = (key, values) => t(`createStage.${key}`, values);
const active = job => ['queued', 'running'].includes(job?.status);
const clone = value => JSON.parse(JSON.stringify(value));

function restoreMaterials(value) {
  const notes = {theme:'', keyphrase:'', mood:'', viewpoint:'', progression:'', repetition:'', language:getLocale() === 'ko' ? 'ko' : 'en', themeIdea:'', locks:{}};
  for (const key of ['theme','keyphrase']) if (typeof value?.[key] === 'string') notes[key] = value[key].slice(0, 2000);
  for (const [key, choices] of Object.entries(materialChoices)) if (choices.includes(value?.[key])) notes[key] = value[key];
  if (musicThemeIdeas.some(idea => idea.id === value?.themeIdea)) notes.themeIdea = value.themeIdea;
  // Older drafts have no lock metadata. Restoring text must not turn it into
  // a fixed choice; preserve only locks that were actually saved.
  for (const key of ['theme','keyphrase',...Object.keys(materialChoices)]) notes.locks[key] = value?.locks?.[key] === true;
  return notes;
}

export function musicWritingBrief(materials, style = '') {
  const notes = restoreMaterials(materials), lines = [tr('briefIntro')];
  if (style.trim()) lines.push(`${tr('style')}: ${style.trim()}`);
  for (const key of ['theme','keyphrase',...Object.keys(materialChoices)]) if (notes[key]) lines.push(`${tr(key)}: ${materialChoices[key] ? tr(`${key}_${notes[key]}`) : notes[key]}`);
  return lines.join('\n');
}

export function safeMusicMediaUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('/api/comfy/') || /[\\\u0000-\u001f]/.test(value)) return '';
  return value;
}
export function safeMusicSourceUrl(value) {
  return typeof value === 'string' && /^\/api\/comfy\/environments\/[^/]+\/music\/sources\/[^/]+\/file(?:\?|$)/.test(value) && !/[\\\u0000-\u001f]/.test(value) ? value : '';
}

const musicClock = seconds => { const value = Math.max(0, Math.round(Number(seconds) || 0)); return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0'); };
// Song sections from the lyrics, placed along the song by how much is sung in each (an estimate, not timing).
export function musicSections(lyrics) {
  const blocks = []; let current = null;
  for (const raw of String(lyrics || '').split(/\r?\n/)) {
    const line = raw.trim(), head = line.match(/^\[([^\]]{1,40})\]$/);
    if (head) { current = {name:head[1].trim(), lines:[]}; blocks.push(current); continue; }
    if (!line) continue;
    if (!current) { current = {name:'', lines:[]}; blocks.push(current); }
    current.lines.push(line);
  }
  const sung = blocks.filter(block => block.lines.length), weight = block => Math.max(4, block.lines.join('').length);
  const total = sung.reduce((sum, block) => sum + weight(block), 0) || 1, lead = .06, span = .9;
  let at = 0;
  return sung.map(block => { const start = lead + at / total * span; at += weight(block); return {...block, start, end: lead + at / total * span}; });
}
export function musicSongTitle(settings = {}) {
  const sections = musicSections(settings.lyrics), hook = sections.find(section => /chorus|hook|후렴|코러스/i.test(section.name)) || sections[0];
  const line = hook?.lines?.[0] || String(settings.style || '').split(/[,·.]/)[0];
  return String(line || '').replace(/\s+/g, ' ').trim().slice(0, 48);
}
// A take's mark: a few bars whose heights come from its id, in the song colours.
function musicBars(id, count = 5) {
  let hash = 2166136261; for (const char of String(id || 'music')) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  const out = []; for (let index = 0; index < count; index++) { hash = Math.imul(hash ^ (hash >>> 13), 2654435761); out.push(.3 + ((hash >>> 0) % 71) / 100); }
  const top = Math.max(...out); return out.map(value => Math.round(value / top * 100) / 100);
}
const musicMark = id => `<span class="cm-mark" aria-hidden="true">${musicBars(id).map(value => `<i style="--h:${value}"></i>`).join('')}</span>`;
export function createMusicComposer({escapeHtml, icon = () => '', toast = () => {}, navigate = () => {}, openWorkflow = () => {}, fetcher = (...args) => fetch(...args), storage, workStore, folderPicker, pollMs = 2000} = {}) {
  if (storage === undefined) try { storage = globalThis.localStorage; } catch { storage = null; }
  const esc = escapeHtml || defaultEscapeHtml;
  const outputPicker=folderPicker||createFolderPicker({esc,icon});
  let saved; try { saved = JSON.parse(storage?.getItem(STORAGE) || 'null'); } catch {}
  const draft = restoreMusicDraft(saved?.draft);
  const state = {otherJobs:[], peek:null, railAll:false, draft, durationAuto:typeof saved?.durationAuto === 'boolean' ? saved.durationAuto : !saved?.draft, materials:restoreMaterials(saved?.materials), sound:restoreMusicSound(saved?.sound, draft.style), styleLocked:saved?.styleLocked === true, random:saved?.random !== false, environmentId:typeof saved?.environmentId === 'string' ? saved.environmentId : '', environments:[], catalog:null, loading:true,   submitting:false, uncertain:false, canceling:false, releasing:false, error:'', historyError:'', storageError:!storage?.setItem, jobs:[], selectedId:'', selected:null, writingUndo:null};
  state.executionBinding = composerExecutionBinding(saved?.executionBinding);
  Object.assign(state,{source:null,sourceLoading:false,sourceError:'',sourceEnvironmentId:'',pickerItems:[],pickerLoading:false,pickerError:'',pickerQuery:''});
  state.engineDrafts = restoreMusicEngineDrafts(saved?.engineDrafts,draft,state.durationAuto);
  state.aceTempoAuto = typeof saved?.aceTempoAuto === 'boolean' ? saved.aceTempoAuto : !(saved?.draft?.recipeId === 'ace-step-1.5' && Number.isFinite(saved.draft.bpm));
  state.aceLanguageAuto = typeof saved?.aceLanguageAuto === 'boolean' ? saved.aceLanguageAuto : !(saved?.draft?.recipeId === 'ace-step-1.5' && typeof saved.draft.language === 'string');
  if (saved?.sound?.version === MUSIC_SOUND_VERSION) state.draft.style = buildMusicStyle(state.sound);
  let host, controller, timer, faceChoice = '', wasMaking = false, epoch = 0, checking = false, polling = false, liveChecking = false, admitting = false, detailsRead = 0, environmentStamp = '', refreshMusicWorkbench = () => {};
  let mediaKey = '', historyHtml = '', resultActionsHtml = null, durationHtml = '', assetOpeningId = '', sourceMediaKey = '', sourceRead = 0, pickerRead = 0, pickerTimer;
  let workSession, lyricsEditor, resultWaveform, sourceWaveform, legacyHistory=true, displayedWork=false, writingMounted=false, sessionReady=false, pendingAsset=null, assetOpening=false;
  const hasWork = () => workSession?.hasCurrent() === true;
  // Stage-first frame: the song owns the stage, settings slide in from the right.
  let settingsDeck=null;
  const stageFrame = createStageFrame({kind:'music',storage,sections:{model:'.cm-generation-card',length:'.cm-duration',language:'.cm-idea-card',style:'.cm-sound-card',vocals:'.cm-vocal-card',generation:'.cm-generation-options',output:'.cm-output-settings'}});
  const paintHome = createComposerHomePainter();
  const recentAudio = createComposerRecentAudio({kind:'music',fetcher,onPreview:(id,preview,options)=>{if(host&&!hasWork())updateComposerRecentPreview(host,id,preview,options);}});
  state.jobIds=Array.isArray(saved?.jobIds)?saved.jobIds.filter(id=>typeof id==='string'&&id.length<=100):[];state.jobEnvironments=restoreComposerJobEnvironments(saved?.jobEnvironments,state.jobIds,state.environmentId);if(state.jobIds.includes(saved?.selectedJobId))state.selectedId=saved.selectedJobId;
  state.uncertain=saved?.generationUncertain===true;
  const environment = () => state.environments.find(item => item.id === state.environmentId);
  const route = (suffix, environmentId = state.environmentId) => `/environments/${encodeURIComponent(environmentId)}${suffix}`;
  const recipes = () => musicRecipeCatalogs(state.catalog);
  const recipe = () => recipes().find(item => item.id === state.draft.recipeId);
  const ace = () => state.draft.recipeId === 'ace-step-1.5';
  const repaint = () => ace() && state.draft.taskType === 'repaint';
  const repaintCapability = () => recipe()?.repaint;
  function repaintIssue() {
    if (!repaint()) return '';
    if (repaintCapability()?.ready !== true) return repaintCapability()?.reason || tr('repaintUnavailable');
    if (state.sourceLoading) return tr('sourceLoading');
    if (state.sourceError) return state.sourceError;
    if (!state.source || state.source.assetId !== state.draft.sourceAssetId || state.sourceEnvironmentId !== state.environmentId) return tr('needsSource');
    if(state.draft.sourceRevision&&state.source.revision!==state.draft.sourceRevision)return tr('sourceChanged');
    const {repaintingStart:start,repaintingEnd:end,maxDuration:total}=state.draft, duration=state.source.duration;
    if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(total) || start < 0 || end <= start || end > total || start >= duration) return tr('repaintInvalidRange');
    if(end-start<3||end-start>90)return tr('repaintRangeLength');
    if (!repaintCapability().extend && Math.abs(total-duration) > .01) return tr('repaintNoExtend');
    return '';
  }
  const tempoPattern = /\b(\d{1,3}(?:\.\d+)?)\s*BPM\b|\bBPM\s*[:=]?\s*(\d{1,3}(?:\.\d+)?)/gi;
  const generationStyle = () => ace() ? state.draft.style.replace(tempoPattern,`${state.draft.bpm} BPM`) : state.draft.style;
  const supportedFormats = () => (recipe()?.formats || []).filter(value => ['flac','wav','mp3'].includes(value));
  const selectedFile = () => (state.selected?.files || []).find(file => safeMusicMediaUrl(file.url) && (file.mimeType?.startsWith('audio/') || /\.(flac|wav|mp3|ogg|m4a|opus)$/i.test(file.filename || '')));
  const statusText = job => tr(['queued','running','complete','failed','canceled','interrupted'].includes(job?.status) ? job.status : 'unknown');
  const styleMaximum = () => Number.isInteger(recipe()?.limits?.styleMaxLength) && recipe().limits.styleMaxLength > 0 ? recipe().limits.styleMaxLength : 10000;
  const ready = () => !!(state.environmentId && recipe()?.ready && !repaintIssue() && recipe().models?.includes(state.draft.checkpoint) && supportedFormats().includes(state.draft.format) && generationStyle().trim() && generationStyle().length <= styleMaximum() && (state.draft.lyrics.trim() || recipe().supportsInstrumental) && (!ace() || ['keyscale','timesignature','language'].every(key => !recipe().choices?.[key]?.length || recipe().choices[key].includes(state.draft[key]))) && !checking && !state.loading && !state.submitting && !state.uncertain);
  const actionIcons = {library:'action-open-library','show-asset':'action-open-library','pick-source':'library-big',reuse:'action-reuse-settings',workflow:'workflow',refresh:'action-refresh',hub:'box','ai-refresh':'action-refresh',undo:'action-undo','random-song':'shuffle','random-style':'shuffle','edit-audio':'pencil'};
  const button = (action, label, disabled = false, value) => {
    const attributes = `data-cm-action="${action}"${value !== undefined ? ` data-value="${esc(value)}"` : ''}`;
    return actionIcons[action] ? renderComposerIconButton({icon:actionIcons[action],label,disabled,attributes,className:['random-song','random-style'].includes(action)?'composer-control-bare':''}) : `<button type="button" class="button" ${attributes}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
  };
  const number = (key, label, min, max, step = 1) => `<label class="field"><span>${esc(label)}</span><input type="number" data-cm-field="${key}" min="${min}" max="${max}" step="${step}" value="${esc(state.draft[key])}" required></label>`;
  const select = (key, values, selected, material = false) => `<label class="field"><span>${tr(key)}</span><select data-cm-${material ? 'material' : 'field'}="${key}">${material ? `<option value="">${tr('choose')}</option>` : ''}${values.map(value => `<option value="${value}"${value === selected ? ' selected' : ''}>${tr(`${key}_${value}`)}</option>`).join('')}</select></label>`;
  const lockControl = (key, sound = false) => {
    const label = `${tr(sound ? ['vocalist','vocals'].includes(key) ? 'keepVoice' : 'keepShuffle' : 'keep')} · ${tr(sound ? key === 'preset' ? 'stylePreset' : `sound_${key}` : key)}`;
    return `<label class="cm-lock" title="${esc(label)}" data-composer-tooltip="${esc(label)}"><input type="checkbox" aria-label="${esc(label)}" data-cm-${sound ? 'sound-lock' : 'lock'}="${key}"${(sound ? state.sound.locks : state.materials.locks)[key] ? ' checked' : ''}><span>${tr('keep')}</span></label>`;
  };
  const materialSelect = key => `<div class="cm-ingredient">${select(key,materialChoices[key],state.materials[key],true)}${lockControl(key)}</div>`;
  const folderValidity = value => /^(?:[A-Za-z]:|[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)|[\u0000-\u001f]/.test(value) ? tr('invalidFolder') : '';
  const api = async (path, body, signal = controller?.signal) => {
    if(body!==undefined&&/\/(?:prepare|generate)$/.test(path))body=composerExecutionRequest(state,body);
    const own = epoch;
    return appRequest('/api/comfy' + path, {body, signal, fetcher, isCurrent: () => own === epoch, fallback: tr('connectionError'), describe: data => composerHint(data?.error, 'message')});
  };
  function persist() {
    if (workSession && !hasWork()) return;
    workSession?.capture();
    if(workSession?.isTransient())return;
    try {
      if (!storage?.setItem) throw new Error('Storage unavailable');
      state.engineDrafts[state.draft.recipeId] = musicEngineSnapshot(state.draft,state.durationAuto);
      storage.setItem(STORAGE, JSON.stringify(workSnapshot()));
      state.storageError = false;
    } catch { state.storageError = true; }
    const label = host?.querySelector('[data-cm-storage]');
    if (label) { label.textContent = tr(state.storageError ? 'storageError' : 'local'); label.dataset.state = state.storageError ? 'error' : 'saved'; }
  }
  const writingSnapshot = () => ({style:state.draft.style, lyrics:state.draft.lyrics, materials:clone(state.materials), styleLocked:state.styleLocked});
  const writingState = () => ({...writingSnapshot(), sound:clone(state.sound)});
  const canUndoWriting = () => !!(state.writingUndo && JSON.stringify(writingState()) === JSON.stringify(state.writingUndo.after));
  function applyWriting(value) {
    if (!hasWork()) return;
    const before = writingState();
    if (typeof value.lyrics === 'string') { if (value.lyrics !== state.draft.lyrics) lyricsEditor?.pen(); state.draft.lyrics = value.lyrics; }
    if (typeof value.style === 'string' && !state.styleLocked && value.style !== state.draft.style) { const merged = mergeMusicSoundStyle(state.sound,value.style); state.draft.style = merged.style; state.sound = merged.sound; }
    if (value.materials) {
      const next = {...state.materials,...value.materials,locks:state.materials.locks};
      for (const key of Object.keys(state.materials.locks)) if (state.materials.locks[key]) next[key] = state.materials[key];
      state.materials = restoreMaterials(next);
      state.materials.themeIdea = '';
    }
    state.writingUndo = {before,after:writingState()}; persist(); syncDraft();
  }
  function undoWriting() {
    if (!hasWork() || !canUndoWriting()) return;
    const previous = state.writingUndo.before; state.draft.style = previous.style; state.draft.lyrics = previous.lyrics; state.materials = previous.materials; state.sound = previous.sound; state.styleLocked = previous.styleLocked; state.writingUndo=null;persist();syncDraft();toast(tr('aiUndone'));
  }
  const writingAi = createMusicWritingAi({fetcher,escapeHtml:esc,getDraft:writingSnapshot,getAuthorSource:()=>state.sound.preset === 'custom' ? state.sound.customStyle : state.draft.style,applyDraft:applyWriting,undoDraft:undoWriting,canUndo:canUndoWriting,navigate,toast,pollMs,onChange:()=>{persist();workSession?.paint();paintNotebookStart();}});
  writingAi.restore(saved?.writingAi);
  function workSnapshot() {
    state.engineDrafts[state.draft.recipeId]=musicEngineSnapshot(state.draft,state.durationAuto);
    return clone({draft:state.draft,engineDrafts:state.engineDrafts,durationAuto:state.durationAuto,aceTempoAuto:state.aceTempoAuto,aceLanguageAuto:state.aceLanguageAuto,materials:state.materials,sound:state.sound,styleLocked:state.styleLocked,random:state.random,environmentId:state.environmentId,executionBinding:state.executionBinding,writingAi:writingAi.snapshot(),jobIds:state.jobIds,jobEnvironments:state.jobEnvironments,selectedJobId:state.selectedId,generationUncertain:state.uncertain});
  }
  async function applyWorkSnapshot(value) {
    ++epoch;checking=polling=false;++detailsRead;
    ++sourceRead;state.source=null;state.sourceLoading=false;state.sourceError='';state.sourceEnvironmentId='';sourceMediaKey='';
    const next=restoreMusicDraft(value?.draft),previousEnvironment=state.environmentId;
    Object.assign(state,{draft:next,durationAuto:typeof value?.durationAuto==='boolean'?value.durationAuto:!value?.draft,materials:restoreMaterials(value?.materials),sound:restoreMusicSound(value?.sound,next.style),styleLocked:value?.styleLocked===true,random:value?.random!==false,environmentId:typeof value?.environmentId==='string'?value.environmentId:'',executionBinding:composerExecutionBinding(value?.executionBinding),aceTempoAuto:value?.aceTempoAuto!==false,aceLanguageAuto:value?.aceLanguageAuto!==false,writingUndo:null,jobs:[],selected:null,selectedId:'',jobIds:Array.isArray(value?.jobIds)?value.jobIds.filter(id=>typeof id==='string'&&id.length<=100):[],error:'',historyError:'',uncertain:false,submitting:false,canceling:false,releasing:false});
    state.jobEnvironments=restoreComposerJobEnvironments(value?.jobEnvironments,state.jobIds,state.environmentId);
    state.engineDrafts=restoreMusicEngineDrafts(value?.engineDrafts,next,state.durationAuto);
    if(value?.sound?.version===MUSIC_SOUND_VERSION)state.draft.style=buildMusicStyle(state.sound);
    if(typeof value?.selectedJobId==='string'&&state.jobIds.includes(value.selectedJobId))state.selectedId=value.selectedJobId;
    state.uncertain=value?.generationUncertain===true;
    legacyHistory=false;mediaKey=historyHtml=durationHtml='';resultActionsHtml=null;faceChoice='';wasMaking=false;
    writingAi.restore(value?.writingAi || {runIds:[]});
    if(previousEnvironment!==state.environmentId)state.catalog=null;
    if(host){syncDraft();paintResults();await refresh();}
  }
  workSession=createComposerWorkSession({kind:'music',deferEmptyWork:true,saveSettingsOnlyDraft:false,onLastClose:()=>workSession.createWork({transient:true}),hasAuthoredContent:value=>Boolean(value.draft?.lyrics?.trim()||value.materials?.theme?.trim()||value.materials?.keyphrase?.trim()||value.jobIds?.length||value.draft?.sourceAssetId||value.writingAi?.runIds?.length),isAuthoringAction:target=>['notebook-story','random-song','random-style','random-materials','shuffle-field','section','duration-recommend','ai-apply','reuse'].includes(target.closest('[data-cm-action]')?.dataset.cmAction),storage,store:workStore,hasLegacyWork:!!(saved?.draft && typeof saved.draft==='object' && !Array.isArray(saved.draft)),getSnapshot:workSnapshot,applySnapshot:applyWorkSnapshot,createSnapshot:()=>({...newComposerEnvironment(state.environments,state.environmentId),draft:restoreMusicDraft({...state.draft,style:'',lyrics:'',folder:'',taskType:'text2music',sourceAssetId:'',sourceRevision:'',repaintingStart:0,repaintingEnd:0}),engineDrafts:clone(state.engineDrafts),durationAuto:state.durationAuto,aceTempoAuto:state.aceTempoAuto,aceLanguageAuto:state.aceLanguageAuto,materials:restoreMaterials(),sound:restoreMusicSound(),styleLocked:false,random:state.random,writingAi:{direction:'',runIds:[],selectedRunId:''},jobIds:[],selectedJobId:''}),duplicateSnapshot:value=>({...value,writingAi:{...value.writingAi,runIds:[],selectedRunId:'',uncertain:false},jobIds:[],selectedJobId:'',generationUncertain:false}),isBusy:()=>hasWork()&&(state.submitting||state.uncertain||state.canceling||state.releasing||state.sourceLoading||state.jobs.some(active)||!!(state.loading&&state.jobIds.length)||writingAi.isBusy()),toast,onChange:()=>{paintToolbar();resumeAsset();}});
  workSession.restoreLocal();
  function syncWriting() {
    if (!host || !hasWork()) return;
    const preset=host.querySelector('[data-cm-style-preset]');preset.value=state.sound.preset === 'custom' ? '' : state.sound.preset;
    for (const field of host.querySelectorAll('[data-cm-material]')) field.value=state.materials[field.dataset.cmMaterial];
    for (const field of host.querySelectorAll('[data-cm-lock]')) field.checked=state.materials.locks[field.dataset.cmLock];
    for (const field of host.querySelectorAll('[data-cm-sound]')) field.value=state.sound[field.dataset.cmSound];
    for (const field of host.querySelectorAll('[data-cm-sound-lock]')) field.checked=state.sound.locks[field.dataset.cmSoundLock];
    host.querySelector('[data-cm-style-lock]').checked=state.styleLocked;
    host.querySelector('[data-cm-theme-idea]').value=state.materials.themeIdea;
    for (const field of host.querySelectorAll('[data-cm-sound]')) field.disabled=state.sound.preset === 'custom' && !['vocalist','vocals'].includes(field.dataset.cmSound);
    host.querySelector('[data-cm-sound-custom]').hidden=state.sound.preset !== 'custom';
    host.querySelector('[data-cm-manual-style]').hidden=state.sound.preset !== 'custom';
    const preview=host.querySelector('[data-cm-style-preview]');if(preview.textContent!==generationStyle())preview.textContent=generationStyle();
    for (const control of host.querySelectorAll('[data-cm-action="shuffle-field"]')) control.disabled=!!state.materials.locks[control.dataset.value];
    host.querySelector('[data-cm-action="random-style"]').disabled=state.styleLocked;
    enhanceChoicePickers(host,{selector:'[data-cm-style-preset],[data-cm-theme-idea],[data-cm-material],[data-cm-sound]',signal:controller.signal});
    writingAi.syncDraft();
  }
  function renderAuthor() { return renderMusicAuthor({state,esc,button,lockControl,materialSelect}); }
  function renderDuration() {
    return `<section class="cm-duration" aria-label="${tr('songLength')}"><div class="cm-heading"><strong>${tr('songLength')}</strong><label class="cm-check"><input type="checkbox" data-cm-duration-auto${state.durationAuto ? ' checked' : ''}>${tr('durationAuto')}</label></div><div data-cm-duration-fields>${number('maxDuration', tr('duration'), .04, 900, .01)}</div><p class="cm-duration-warning" data-cm-duration-warning role="status"></p><details><summary>${tr('durationGuide')}</summary><div class="cm-duration-estimate" data-cm-duration-estimate></div><p class="cm-muted" data-cm-duration-help>${tr('durationHelp')}</p><p class="cm-muted" data-cm-duration-method>${tr('durationMethod')}</p></details></section>`;
  }
  function durationEstimate() {
    return estimateMusicDuration({...state.draft,bpm:ace() ? state.draft.bpm : undefined,limits:recipe()?.limits?.maxDuration});
  }
  function syncAceHints() {
    if (!ace() || !host) return;
    if (state.aceTempoAuto) {
      const tempos = [...state.draft.style.matchAll(tempoPattern)].map(match=>Number(match[1] || match[2]));
      const limits = recipe()?.limits?.bpm || {min:10,max:300};
      if (tempos.length === 1 && Number.isInteger(tempos[0]) && tempos[0] >= limits.min && tempos[0] <= limits.max) state.draft.bpm = tempos[0];
    }
    if (state.aceLanguageAuto) {
      const language = state.materials.language === 'mixed' ? 'unknown' : state.materials.language;
      if (recipe()?.choices?.language?.includes(language)) state.draft.language = language;
    }
    for (const key of ['bpm','language']) { const field = host.querySelector(`[data-cm-field=${key}]`); if (field.value !== String(state.draft[key])) field.value = state.draft[key]; }
    host.querySelector('[data-cm-tempo-auto]').checked = state.aceTempoAuto;
    host.querySelector('[data-cm-language-auto]').checked = state.aceLanguageAuto;
    host.querySelector('[data-cm-engine-help]').textContent = `${tr('engineHelpAce')} ${tr(state.aceTempoAuto ? 'aceTempoFollowing' : 'aceTempoManual',{bpm:state.draft.bpm})}`;
  }
  function outputFolderDetails(){
    const output=state.catalog?.options?.output||{},root=typeof output.root==='string'?output.root:'',folder=state.draft.folder;
    // Match the native Music compiler's engine/date directory; the file prefix
    // is separate from the destination folder shown here.
    const relative=folder||datedOutputFolder('music',state.draft.recipeId),separator=root.includes('\\')?'\\':'/';
    const destination=root?root.replace(/[\\/]$/,'')+separator+relative.replace(/[\\/]/g,separator):relative;
    return {root,folder,destination,canBrowse:Boolean(root&&output.browseable),maxLength:Number.isInteger(output.maxSubfolderLength)?output.maxSubfolderLength:180};
  }
  function outputFolderView(){
    const details=outputFolderDetails();
    return renderComposerOutputFolder({id:'cm-output-folder',value:details.folder,fieldAttributes:'data-cm-field="folder"',pathAttributes:'data-cm-output-path',browseAttributes:'data-cm-action="browse-output"',resetAttributes:'data-cm-action="reset-output"',canBrowse:details.canBrowse,destination:details.destination,help:tr('folderHelp'),maxLength:details.maxLength,className:'cm-output-folder'});
  }
  function paintOutputFolder(){
    if(!host||!hasWork())return;
    const details=outputFolderDetails(),path=host.querySelector('[data-cm-output-path]'),browse=host.querySelector('[data-cm-action=browse-output]'),reset=host.querySelector('[data-cm-action=reset-output]');
    if(path&&path.textContent!==details.destination){path.textContent=details.destination;path.title=details.destination;}
    if(browse)browse.disabled=!details.canBrowse;
    if(reset)reset.disabled=!details.folder;
  }
  function setOutputFolder(value){
    const field=host?.querySelector('[data-cm-field=folder]');if(!field||field.value===value)return;
    field.value=value;state.error='';setField(field);
    // A completed picker is a user edit even though it emits no input event.
    workSession.capture({userEdit:true});paintToolbar();
  }
  function renderGeneration() { return renderMusicGeneration({state,esc,button,number,select,renderDuration,outputFolder:outputFolderView()}); }
  function paintDurationCaption(editing=false) {
    const field=host.querySelector('[data-cm-field=maxDuration]'),label=tr(editing?'repaintTotalDuration':ace()?'durationAce':'duration');
    field.previousElementSibling.textContent=tr(editing?'totalLengthSeconds':'lengthSeconds');field.previousElementSibling.title=label;field.setAttribute('aria-label',label);
  }
  function paintDuration() {
    if (!host || !hasWork()) return;
    syncAceHints();
    const editing=repaint(),checkbox = host.querySelector('[data-cm-duration-auto]');
    host.querySelector('[data-cm-field=maxDuration]').step=editing?'any':'.01';
    checkbox.closest('label').hidden=editing;checkbox.disabled=editing;
    host.querySelector('[data-cm-field=maxDuration]').readOnly=editing && repaintCapability()?.extend !== true;
    if(editing){
      paintDurationCaption(true);
      const next=`<span class="cm-muted">${esc(tr(repaintCapability()?.extend ? 'repaintDurationHelp' : 'repaintDurationFixed'))}</span>`;
      const slot=host.querySelector('[data-cm-duration-estimate]');if(slot.innerHTML!==next)slot.innerHTML=next;durationHtml=next;
      host.querySelector('[data-cm-duration-warning]').textContent='';
      host.querySelector('.cm-duration > details').hidden=true;
      return;
    }
    host.querySelector('.cm-duration > details').hidden=false;
    paintDurationCaption();
    const estimate = durationEstimate();
    checkbox.checked = state.durationAuto;
    if (state.durationAuto && estimate) {
      state.draft.maxDuration = estimate.recommendedSeconds;
      const field = host.querySelector('[data-cm-field=maxDuration]');
      if (field.valueAsNumber !== state.draft.maxDuration) field.value = state.draft.maxDuration;
    }
    const formatTime = seconds => { const whole = Math.round(seconds); return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2,'0')}`; };
    const slot = host.querySelector('[data-cm-duration-estimate]');
    let nextHtml;
    if (estimate) {
      const values = {from:formatTime(estimate.minSeconds),to:formatTime(estimate.maxSeconds),limit:formatTime(estimate.recommendedSeconds),lines:estimate.lineCount,bpm:estimate.bpm};
      nextHtml = `<strong>${esc(tr('durationRange',values))}</strong><span class="cm-muted">${esc(tr(ace() ? 'durationRecommendationAce' : 'durationRecommendation',values))}</span><span class="cm-muted">${esc(tr(ace() ? 'durationBasisAce' : estimate.explicitTempo ? 'durationBasis' : 'durationBasisAssumed',values))}</span>${!state.durationAuto ? button('duration-recommend',tr('durationUse')) : ''}`;
    } else nextHtml = `<span class="cm-muted">${tr('durationNeedsLyrics')}</span>`;
    if (nextHtml !== durationHtml) { slot.innerHTML = nextHtml; durationHtml = nextHtml; }
    const warning = host.querySelector('[data-cm-duration-warning]');
    const short = estimate && Number.isFinite(state.draft.maxDuration) && state.draft.maxDuration < (ace() ? estimate.minSeconds : estimate.maxSeconds);
    warning.textContent = estimate?.capped ? tr('durationCapped',{limit:formatTime(estimate.recommendedSeconds)}) : short ? tr(ace() ? 'durationShortAce' : 'durationShort') : '';
  }
  function currentFace() {
    // An empty work opens on the record and its ways to start; once words are written they are the work until the first take.
    return faceChoice || (state.jobs.length || state.submitting || !String(state.draft.lyrics || '').trim() ? 'listen' : 'lyrics');
  }
  // An empty notebook offers stories and an AI draft beside the page; once words are written or the AI is asked, the writing AI panel takes the place.
  let notebookStories=[],notebookHtml='';
  function shuffleNotebookStories(){const ideas=[...musicThemeIdeas].sort(()=>Math.random()-.5),keep=ideas.filter(idea=>!notebookStories.includes(idea.id));notebookStories=(keep.length>=3?keep:ideas).slice(0,3).map(idea=>idea.id);}
  function paintNotebookStart() {
    const form = host?.querySelector('#cm-form'), side = host?.querySelector('[data-cm-notebook-start]'); if (!form || !side) return;
    const ai = writingAi.status(), empty = !String(state.draft.lyrics || '').trim() && !ai.started;
    if (form.dataset.cmNotebookEmpty !== String(empty)) form.dataset.cmNotebookEmpty = String(empty);
    if (!empty) return;
    if (!notebookStories.length) shuffleNotebookStories();
    const language = state.materials.language || getLocale(), chosen = state.materials.themeIdea;
    const html = notebookStories.map(id => { const idea = musicThemeIdeas.find(item => item.id === id), values = musicThemeIdeaValues(id, language); return `<button type="button" class="cm-notebook-story" data-cm-action="notebook-story" data-value="${esc(id)}" aria-pressed="${id === chosen}"><b>${esc(idea[getLocale()] || idea.en)}</b><q>${esc(values.keyphrase)}</q><small>${esc(st(ai.ready ? 'nbStoryAi' : 'nbStoryTheme'))}</small></button>`; }).join('');
    if (html !== notebookHtml) { side.querySelector('[data-cm-notebook-stories]').innerHTML = html; notebookHtml = html; }
    const draft = side.querySelector('[data-cm-action=notebook-draft]'), label = side.querySelector('[data-cm-notebook-ai-label]'), note = side.querySelector('[data-cm-notebook-note]');
    label.textContent = st(ai.ready || ai.loading ? 'nbAiDraft' : 'nbAiSetup');
    draft.disabled = ai.loading || ai.busy;
    note.textContent = ai.error || (ai.loading || ai.ready ? '' : st('nbAiNotReady')); note.classList.toggle('is-error', Boolean(ai.error));
  }
  function paintFace() {
    const form = host?.querySelector('#cm-form'); if (!form) return;
    const face = currentFace(); if (form.dataset.cmFace !== face) form.dataset.cmFace = face;
    for (const tab of form.querySelectorAll('[data-cm-face-tab]')) tab.setAttribute('aria-selected', String(tab.dataset.cmFaceTab === face));
  }
  function paintRecipe() {
    const slot = host?.querySelector('[data-sf-recipe-slot]'); if (!slot) return;
    const draft = state.draft, time = seconds => { const whole = Math.round(seconds); return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2,'0')}`; };
    const language = ace() ? draft.language : state.materials.language;
    const languageName = ['ko','en','mixed'].includes(language) ? tr(`language_${language}`) : language;
    const chips = [
      {section:'model',label:'',value:musicRecipeName(draft.recipeId),dot:recipe()?.ready ? '#ff9d5c' : '#8a8a92',strong:true},
      Number.isFinite(draft.maxDuration) ? {section:'length',label:st('upTo',{time:time(draft.maxDuration)}),value:'',title:state.durationAuto ? st('fromLyrics') : ''} : null,
      languageName ? {section:'language',label:st('lyricsLanguage',{language:languageName})} : null,
      !ace() && draft.planning ? {section:'generation',label:st('planning',{value:tr(`planning_${draft.planning}`)})} : null,
      {section:'generation',label:state.random ? st('randomSeed') : st('seed',{seed:draft.seed})},
      draft.format ? {section:'output',label:String(draft.format).toUpperCase()} : null
    ];
    if (state.durationAuto && chips[1]) chips[1].label += ` · ${st('fromLyrics')}`;
    paintStageRecipe(slot, renderStageRecipe({chips,allLabel:st('allSettings'),esc}));
    paintDeck();
  }
  function renderWorkbench() {
    const author = renderAuthor();
    const actions = `${workSession.renderSaveButton()}${button('launcher', tr('launcher')).replace('<button ', '<button hidden ')}${button('reconnect', tr('reconnect')).replace('<button ', '<button hidden ')}${button('stop', tr('stop')).replace('<button ', '<button hidden ')}<button class="button primary" type="submit" form="cm-form" data-cm-generate>${tr('generate')}</button>`;
    const faces=`<div class="sf-faces" role="tablist" aria-label="${esc(st('faces'))}"><button type="button" role="tab" data-cm-face-tab="listen" aria-selected="true">${icon('music')}<span>${esc(st('listen'))}</span></button><button type="button" role="tab" data-cm-face-tab="lyrics" aria-selected="false">${icon('feather')}<span>${esc(st('lyricsFace'))}</span></button></div>`;
    return `<div class="cm-scroll"${hasWork()?'':' hidden'}>${renderMusicStudioHeading()}<form id="cm-form" class="cm-columns" data-cm-face="listen"><div class="sf-wash cm-wash" aria-hidden="true"></div><section class="cm-stage">${faces}<div class="cm-face cm-face-listen"><section class="cm-card cm-listen-card"><div class="cm-heading composer-panel-header">${renderMusicWorkareaHeading('result','studioOutputKicker')}<span class="cm-version-count" data-cm-version-count></span><div class="cm-heading-actions">${button('library', tr('library'))}</div></div><p class="cm-card-intro">${tr('studioListenHelp')}</p><section class="cm-card cm-history-card"><div class="cm-heading composer-panel-header"><h2>${tr('history')}</h2></div><p class="cm-error" data-cm-history-error></p><div class="cm-history" data-cm-history></div></section><span class="cm-muted" data-cm-result-status></span><div class="cm-preview" data-cm-preview></div><p class="cm-error" data-cm-playback-error></p><p class="cm-error" data-cm-result-error></p><div class="cm-actions" data-cm-result-actions></div><details class="cm-record-settings" data-cm-record-settings hidden><summary>${tr('recordSettings')}</summary><div data-cm-record-settings-body></div></details></section></div><div class="cm-writing cm-face cm-face-lyrics">${author.lyrics}</div></section><aside class="cm-side" id="cm-listen-region" data-sf-drawer-panel data-sf-drawer-scroll><div class="sf-drawer-head"><h2>${esc(st('settings'))}</h2><button type="button" class="sf-drawer-close" data-sf-close aria-label="${esc(st('closeSettings'))}" title="${esc(st('closeSettings'))}">${icon('x')}</button></div><div class="cm-author" id="cm-idea-region">${author.setup}</div><div class="cm-side-scroll">${renderGeneration()}</div></aside><div class="cm-dock" data-sf-composer><div data-sf-recipe-slot></div><div class="cm-dock-idea" data-cm-dock-idea></div>${renderComposerExecution({ label: tr('generation'), attributes: 'data-cm-active', titleAttributes:'data-cm-requirement', detailAttributes: 'data-cm-connection data-cm-error', actions })}</div></form></div><dialog class="cm-source-picker composer-work-dialog" data-cm-source-picker><header class="cm-heading"><h2>${tr('chooseSource')}</h2>${button('close-source-picker',tr('closeSourcePicker'))}</header><label class="field"><span class="sr-only">${tr('searchSource')}</span><input type="search" data-cm-source-query placeholder="${esc(tr('searchSource'))}"></label><div class="cm-source-list" data-cm-source-list></div></dialog>`;
  }
  function render() {
    return `<section class="cm-workspace" data-writing-layout="v2">${workSession.render({toolsHtml:`<button type="button" class="button sf-toggle" data-sf-toggle="music" aria-expanded="false">${icon('sliders-horizontal')}<span>${esc(st('settings'))}</span></button>`})}<div data-cm-start></div></section>`;
  }
  function ensureWorkbench() {
    if(!host||!hasWork()||host.querySelector('.cm-scroll'))return;
    host.querySelector('.cm-workspace').insertAdjacentHTML('beforeend',renderWorkbench());
    // The same native form owns authoring, inline options and execution.
    // The song idea rides in the floating composer; everything else stays in the drawer.
    host.querySelector('[data-cm-dock-idea]').append(host.querySelector('.cm-idea-grid .cm-theme'));
    stageFrame.mount(host.querySelector('.cm-workspace'));
    settingsDeck?.unmount();settingsDeck=mountMusicSettingsDeck(host.querySelector('.cm-side'));
    refreshMusicWorkbench();
    mountMusicWaveforms();
    lyricsEditor=mountMusicLyricsEditor({textarea:host.querySelector('[data-cm-field=lyrics]'),highlight:host.querySelector('[data-cm-lyrics-highlight]'),notebook:host.querySelector('[data-cm-notebook]'),signal:controller.signal});
    paintFace();paintNotebookStart();
  }
  function clearWorkbench() {
    lyricsEditor?.dispose();lyricsEditor=null;
    resultWaveform?.dispose();sourceWaveform?.dispose();resultWaveform=sourceWaveform=null;
    writingAi.unmount();writingMounted=false;settingsDeck?.unmount();settingsDeck=null;stageFrame.unmount();faceChoice='';
    for(const node of host.querySelectorAll('.cm-scroll,[data-composer-execution],.cm-source-picker'))node.remove();
    mediaKey=historyHtml=durationHtml='';resultActionsHtml=null;
  }
  function mountMusicWaveforms() {
    const request=async path=>{const response=await fetcher(path,{signal:controller.signal});const value=await response.json();if(!response.ok)throw Error(tr('waveformUnavailable'));return value;};
    const labels={waveform:()=>tr('waveformLabel'),preparing:()=>tr('waveformPreparing'),unavailable:()=>tr('waveformUnavailable'),seek:()=>tr('waveformSeek'),start:()=>tr('waveformStart'),end:()=>tr('waveformEnd')};
    resultWaveform=createMusicWaveformView({getRoot:()=>host?.querySelector('[data-cm-result-waveform]'),request,labels});
    sourceWaveform=createMusicWaveformView({getRoot:()=>host?.querySelector('[data-cm-source-waveform]'),request,labels,onRangeChange:range=>{
      if(!hasWork()||!repaint()||state.submitting||!state.source)return;
      state.draft.repaintingStart=range.start;state.draft.repaintingEnd=range.end;
      for(const key of ['repaintingStart','repaintingEnd'])host.querySelector(`[data-cm-field=${key}]`).value=state.draft[key];
      paintDuration();paintRepaint();persist();paintToolbar();
    }});
  }
  function startMarkup(disabled=false) {
    return renderComposerStart({kind:'music',choices:[{label:composerStartText('createMusic'),description:composerStartText('createMusicHelp'),icon:'music',attributes:'data-work-action="new"',disabled}],openDisabled:disabled,toolsHtml:hasWork()?'':workSession.renderSaveButton({statusOnly:true}),statusHtml:workSession.getSaveStatus().phase==='loading'?esc(workText('loading')):'',contentHtml:workSession.renderRecent({items:recentAudio.project(workSession.getRecentItems()),disabled})});
  }
  function paintWorkState() {
    if (!host) return;
    const current=hasWork(), start=host.querySelector('[data-cm-start]');
    if(current)ensureWorkbench();
    if(displayedWork && !current){++epoch;checking=polling=false;++detailsRead;state.loading=false;writingAi.unmount();writingMounted=false;for(const audio of host.querySelectorAll('audio'))if(!audio.paused)audio.pause();}
    displayedWork=current;start.hidden=current;
    if(current){host.querySelector('.cm-scroll').hidden=false;host.querySelector('[data-composer-execution]').hidden=false;paintHome(start,'');}
    else {if(host.querySelector('.cm-scroll'))clearWorkbench();const disabled=host.querySelector('[data-composer-workbar] [data-work-action=new]')?.disabled===true;paintHome(start,startMarkup(disabled));}
    if(current)recentAudio.cancel();else void recentAudio.load(workSession.getRecentItems());
    if(current && !writingMounted){writingMounted=true;writingAi.mount(host.querySelector('[data-cm-ai]'));syncWriting();}
  }
  function firstRequirement() {
    if (state.loading || !recipe()?.ready || state.submitting || state.uncertain) return null;
    if (!recipe().models?.includes(state.draft.checkpoint)) return {field:'[data-cm-field=checkpoint]',label:tr('needsModel')};
    if (!supportedFormats().includes(state.draft.format)) return {field:'[data-cm-field=format]',label:tr('needsFormat')};
    if (repaintIssue()) return {field:state.source?'[data-cm-field=repaintingStart]':'[data-cm-action=pick-source]',label:repaintIssue()};
    if (!generationStyle().trim() || generationStyle().length > styleMaximum()) return {field:'[data-cm-field=style]',label:tr('needsStyle')};
    if (!state.draft.lyrics.trim() && !recipe().supportsInstrumental) return {field:'[data-cm-field=lyrics]',label:tr('needsLyrics')};
    if (ace()) for (const key of ['keyscale','timesignature','language']) if (recipe().choices?.[key]?.length && !recipe().choices[key].includes(state.draft[key])) return {field:`[data-cm-field=${key}]`,label:tr('needsSettings')};
    return null;
  }
  function revealField(field, focus = true) {
    if (!field) return;
    for (let parent = field.parentElement; parent && parent !== host; parent = parent.parentElement) if (parent.tagName === 'DETAILS') parent.open = true;
    if (focus) {
      const control = field.hasAttribute('data-choice-picker-native') ? field.nextElementSibling?.querySelector('[role=combobox]') || field : field;
      control.scrollIntoView?.({block:'nearest'}); control.focus({preventScroll:true});
    }
  }
  let builtinPreparation = null;
  function preparationHint(){ return !state.environments.length && !state.catalog && !state.error && !state.uncertain ? builtinPreparationHint(builtinPreparation) : null; }
  function paintToolbar() {
    if (!host) return;
    workSession.paint();
    paintWorkState();
    if(!hasWork())return;
    paintOutputFolder();
    paintRepaint();
    host.querySelector('[data-cm-action=refresh]').disabled = state.loading || state.submitting || state.sourceLoading;
    const generate = host.querySelector('[data-cm-generate]'), generateLabel = tr(state.submitting ? 'submitting' : repaint() ? 'generateRepaint' : 'generate'); generate.disabled = !hasWork() || !ready();
    host.querySelector('[data-cm-style-error]').textContent=generationStyle().length>styleMaximum() ? tr('styleLengthError',{max:styleMaximum().toLocaleString()}) : '';
    // A field's blur/change can run between pointerdown and click. Keep the label node
    // attached unless its state actually changes, so the pending click keeps its target.
    if (generate.textContent !== generateLabel) generate.textContent = generateLabel;
    const release = host.querySelector('[data-cm-action=release]'), releaseLabel = tr(state.releasing ? 'releasingMemory' : 'releaseMemory'); release.disabled = !state.catalog || state.releasing || state.submitting || state.jobs.some(active); if (release.textContent !== releaseLabel) release.textContent = releaseLabel;
    host.querySelector('[data-cm-recipe]').disabled = state.submitting;
    paintHistoryVisibility();
    paintExecution();
  }
  function paintHistoryVisibility() {
    const card=host?.querySelector('.cm-history-card');if(!card)return;
    // The list shows on every work, an empty one too: then it starts with other works.
    const others=aliveOthers();
    card.hidden=!state.jobs.length&&!others.length&&!state.historyError&&!state.loading;
    if(!state.jobs.length&&!others.length){const markup=state.historyError&&!state.loading?'':`<p class="cm-muted">${esc(tr(state.loading?'refreshingTakes':'noHistory'))}</p>`;if(markup!==historyHtml){host.querySelector('[data-cm-history]').innerHTML=markup;historyHtml=markup;}}
  }
  async function resolveSource(assetId,{initialize=false,force=false}={}) {
    if(!assetId||!state.environmentId)return;
    if(!force&&state.source?.assetId===assetId&&state.sourceEnvironmentId===state.environmentId)return;
    const own=epoch,read=++sourceRead,environmentId=state.environmentId;
    state.sourceLoading=true;state.sourceError='';if(state.source?.assetId!==assetId||state.sourceEnvironmentId!==environmentId)state.source=null;paintRepaint();paintToolbar();
    try{
      const response=await api(route('/music/sources',environmentId),{assetId}),source=response.source||response;
      if(own!==epoch||read!==sourceRead||state.draft.sourceAssetId!==assetId)return;
      if(source.assetId!==assetId||!Number.isFinite(source.duration)||source.duration<=0)throw Error(tr('sourceUnavailable'));
      if(!initialize&&state.draft.sourceRevision&&source.revision!==state.draft.sourceRevision)throw Error(tr('sourceChanged'));
      state.source={...source,url:safeMusicSourceUrl(source.url)};state.sourceEnvironmentId=environmentId;
      state.draft.sourceRevision=source.revision||'';
      if(initialize){state.draft.repaintingStart=Math.max(0,Math.round((source.duration-8)*100)/100);state.draft.repaintingEnd=source.duration;state.draft.maxDuration=source.duration;state.durationAuto=false;}
      persist();syncDraft();
    }catch(error){if(own===epoch&&read===sourceRead&&error.name!=='AbortError')state.sourceError=error.message;}
    finally{if(own===epoch&&read===sourceRead){state.sourceLoading=false;paintRepaint();paintDuration();paintToolbar();}}
  }
  function paintRepaint(){
    if(!host)return;
    const editing=repaint(),capability=repaintCapability();
    host.querySelector('[data-cm-edit-mode]').hidden=!ace();
    host.querySelector('[data-cm-field=taskType]').disabled=!ace()||state.submitting;
    host.querySelector('[data-cm-repaint-fields]').hidden=!editing;
    for(const field of host.querySelectorAll('[data-cm-repaint-fields] input'))field.disabled=!editing||state.submitting;
    host.querySelector('[data-cm-action=pick-source]').disabled=state.sourceLoading||state.submitting;
    host.querySelector('[data-cm-source-error]').textContent=state.sourceError;
    host.querySelector('[data-cm-repaint-error]').textContent=editing&&!state.sourceLoading&&!state.sourceError?repaintIssue():'';
    host.querySelector('[data-cm-repaint-help]').textContent=tr(capability?.extend?'repaintHelpExtend':'repaintHelp');
    const key=JSON.stringify([state.source?.assetId,state.source?.url,state.source?.name,state.source?.duration,!state.source&&state.sourceLoading]);
    if(key!==sourceMediaKey){
      host.querySelector('[data-cm-repaint-source]').innerHTML=state.source?`<strong class="cm-record-name">${esc(state.source.name)}</strong><span class="cm-muted">${esc(tr('sourceDuration',{seconds:Math.round(state.source.duration*100)/100}))}</span>${state.source.url?`<audio controls preload="metadata" src="${esc(state.source.url)}" aria-label="${esc(tr('sourceAudio'))}"></audio><div data-cm-source-waveform></div>`:''}`:`<p class="cm-muted">${esc(tr(state.sourceLoading?'sourceLoading':'needsSource'))}</p>`;sourceMediaKey=key;
    }
    for(const key of ['repaintingStart','repaintingEnd']){const field=host.querySelector(`[data-cm-field=${key}]`);field.step='any';field.max=state.draft.maxDuration;field.setCustomValidity(editing&&state.source&&repaintIssue()?repaintIssue():'');}
    sourceWaveform?.update({assetId:editing?state.source?.assetId:'',revision:state.source?.revision,audio:host.querySelector('[data-cm-repaint-source] audio'),sourceDuration:state.source?.duration,totalDuration:state.draft.maxDuration,range:{start:state.draft.repaintingStart,end:state.draft.repaintingEnd},editable:editing&&!state.submitting&&!state.sourceLoading});
  }
  async function loadSourcePicker(){
    const read=++pickerRead;state.pickerLoading=true;state.pickerError='';paintSourcePicker();
    try{const response=await fetcher('/api/gallery/images?mediaType=audio&limit=40'+(state.pickerQuery?'&q='+encodeURIComponent(state.pickerQuery):''),{signal:controller.signal}),data=await response.json();if(!response.ok)throw Error(data.error?.message||tr('sourceUnavailable'));if(read===pickerRead)state.pickerItems=(data.items||[]).filter(item=>item.mediaType==='audio'&&item.availability!=='missing');}
    catch(error){if(read===pickerRead&&error.name!=='AbortError')state.pickerError=error.message;}
    finally{if(read===pickerRead){state.pickerLoading=false;paintSourcePicker();}}
  }
  function paintSourcePicker(){
    const slot=host?.querySelector('[data-cm-source-list]');if(!slot)return;
    slot.innerHTML=state.pickerLoading?`<p class="cm-muted">${esc(tr('sourceLoading'))}</p>`:state.pickerError?`<p class="cm-error">${esc(state.pickerError)}</p>`:state.pickerItems.length?state.pickerItems.map(item=>`<article class="cm-source-row"><strong>${esc(item.audio?.title||item.name||item.file||item.id)}</strong>${button('use-source',tr('useSource'),false,item.id)}</article>`).join(''):`<p class="cm-muted">${esc(tr('sourceEmpty'))}</p>`;
  }
  function paintExecution() {
    if (!host || !hasWork()) return;
    paintRecipe();
    const making = state.submitting || state.jobs.some(active);
    if (making && !wasMaking) faceChoice = 'listen';
    wasMaking = making; paintFace();
    const running = state.jobs.find(job => job.status === 'running') || state.jobs.find(active), progress = running?.progress, step = progress?.node;
    const stage = running?.stage?.id || (typeof progress?.stage === 'string' ? progress.stage : progress?.stage?.kind || progress?.stage?.id || '');
    const knownStages = ['queued','loading','planning','music-tokens','encoding','preparing-sampling','sampling','decoding','saving','preparing','running'];
    const requirement = firstRequirement(), blocked = !ready(), comfyOff = engineOff() && !state.loading && !state.catalog && !state.uncertain, offline = !state.loading && !state.catalog && !engineOff(), disconnected = offline || state.uncertain;
    const preparation=preparationHint();
    // While the engine is being checked the dock stays quiet instead of saying 'checking'.
    const quiet = comfyOff || state.loading && !running;
    const title = quiet ? '' : disconnected ? preparation?.title || tr(state.uncertain ? 'connectionError' : state.environmentId ? 'offline' : 'noEnvironment') : running ? tr(knownStages.includes(stage) ? `stage_${stage}` : running.status === 'queued' ? 'stage_queued' : 'stage_running') : state.loading ? tr('checking') : state.submitting ? tr('submitting') : !recipe()?.ready ? tr('engineSetup', {engine: musicRecipeName(state.draft.recipeId)}) : requirement?.label || tr('ready');
    const nodeName = progress?.node?.label || progress?.currentNode?.title || progress?.nodeTitle || progress?.nodeName;
    const detail = quiet ? '' : state.uncertain ? tr('networkHelp') : state.error || preparation?.detail || (running ? nodeName ? tr('runningNode', {node: nodeName}) : tr('background') : offline ? tr(state.environmentId ? 'offlineHelp' : 'registerHelp') : !recipe()?.ready ? composerHint(recipe()) || tr('engineSetupHelp') : '');
    const started = Date.parse(running?.startedAt || '');
    const elapsedMs = Number.isFinite(started) ? Math.max(0, Date.now() - started) : null;
    paintComposerExecution(host, {state: disconnected ? 'disconnected' : running ? running.status : state.loading ? 'blocked' : state.submitting ? 'running' : state.error ? 'failed' : blocked ? 'blocked' : 'ready', active: !disconnected && (!!running || state.submitting), title, detail, value: step?.value, max: step?.max, elapsedMs: disconnected ? null : elapsedMs, progressLabel: tr('progress'), elapsedLabel: tr('elapsed', {time: ''}).trim()});
    const titleNode=host.querySelector('[data-composer-title]'),actionable=!!(requirement&&!running&&!disconnected&&!state.submitting);
    titleNode.setAttribute('role',actionable?'button':'status');
    if(actionable){titleNode.setAttribute('tabindex','0');titleNode.dataset.cmAction='show-required';}
    else{titleNode.removeAttribute('tabindex');delete titleNode.dataset.cmAction;}
    host.querySelector('[data-cm-action=launcher]').hidden = !offline;
    host.querySelector('[data-cm-action=reconnect]').hidden = !state.uncertain;
    const stop = host.querySelector('[data-cm-action=stop]'); stop.hidden = !running; stop.disabled = state.canceling || disconnected; stop.dataset.value = running?.promptId || '';
  }
  function paintEngine() {
    const choices = recipes(), current = state.draft.recipeId;
    const known = choices.some(item => item.id === current) ? choices : [{id:current,name:musicRecipeName(current)},...choices];
    const options = known.map(item => `<option value="${item.id}"${item.id === current ? ' selected' : ''}>${esc(item.name || musicRecipeName(item.id))}${state.catalog && !item.ready ? ` · ${tr('engineUnavailable')}` : ''}</option>`).join('');
    const control = host.querySelector('[data-cm-recipe]'); if (control.innerHTML !== options) control.innerHTML = options;
    host.querySelector('[data-cm-engine-name]').textContent = musicRecipeName(current);
    const readiness=host.querySelector('[data-cm-engine-ready]'),prepared=Boolean(recipe()?.ready&&recipe()?.models?.includes(state.draft.checkpoint));
    if(readiness){readiness.textContent=prepared?'Ready':tr('engineUnavailable');readiness.dataset.ready=String(prepared);}
    host.querySelector('[data-cm-engine-help]').textContent = tr(ace() ? 'engineHelpAce' : 'engineHelpYue');
    host.querySelector('[data-cm-checkpoint-label]').textContent = tr('engineCheckpoint',{engine:musicRecipeName(current)});
    host.querySelector('[data-cm-checkpoint-summary]').textContent = tr('engineCheckpoint',{engine:musicRecipeName(current)});
    paintDurationCaption(repaint());
    for (const slot of host.querySelectorAll('[data-cm-yue-only],[data-cm-ace-only]')) {
      slot.hidden = slot.hasAttribute('data-cm-yue-only') ? ace() : !ace();
      for (const field of slot.querySelectorAll('input,select')) field.disabled = slot.hidden;
    }
    host.querySelector('[data-cm-duration-help]').textContent = tr(ace() ? 'durationHelpAce' : 'durationHelp');
    host.querySelector('[data-cm-duration-method]').textContent = tr(ace() ? 'durationMethodAce' : 'durationMethod');
    const instrumental = recipe()?.supportsInstrumental === true;
    host.querySelector('[data-cm-field=lyrics]').required = !instrumental;
    host.querySelector('[data-cm-lyrics-help]').textContent = tr(instrumental ? 'lyricsHelpInstrumental' : 'lyricsHelp');
    for (const key of ['keyscale','timesignature','language']) {
      const values = recipe()?.choices?.[key] || [], selected = state.draft[key];
      const next = `${!values.includes(selected) ? `<option value="${esc(selected)}" selected disabled>${esc(selected)}${values.length ? ` · ${tr('engineUnavailable')}` : ''}</option>` : ''}${values.map(value => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(key === 'language' && ['ko','en'].includes(value) ? tr(`language_${value}`) : value)}</option>`).join('')}`;
      const field = host.querySelector(`[data-cm-field=${key}]`); if (field.innerHTML !== next) field.innerHTML = next;
      field.required = ace();
    }
    enhanceChoicePickers(host,{selector:'[data-cm-recipe],[data-cm-ace-only] select',signal:controller.signal});
    paintRepaint();
  }
  function paintChoices() {
    if (!host || !hasWork()) return;
    paintEngine();
    const models = recipe()?.models || [], checkpoint = state.draft.checkpoint;
    const options = `<option value="">${tr('chooseModel')}</option>${checkpoint && !models.includes(checkpoint) ? `<option value="${esc(checkpoint)}" selected disabled>${esc(checkpoint)} · ${tr('missingModel')}</option>` : ''}${models.map(value => `<option value="${esc(value)}"${value === checkpoint ? ' selected' : ''}>${esc(value)}</option>`).join('')}`;
    const modelSelect = host.querySelector('[data-cm-field=checkpoint]'); if (modelSelect.innerHTML !== options) modelSelect.innerHTML = options;
    let modelName = modelSelect.parentElement.querySelector('[data-cm-checkpoint-name]');
    if (!modelName) { modelName = host.ownerDocument.createElement('strong'); modelName.dataset.cmCheckpointName = ''; modelName.className = 'cm-record-name'; modelSelect.after(modelName); }
    modelSelect.hidden = models.length === 1 && checkpoint === models[0]; modelName.hidden = !modelSelect.hidden; modelName.textContent = checkpoint;
    const formats = supportedFormats(), chosenFormat = state.draft.format;
    const formatOptions = `${!formats.includes(chosenFormat) ? `<option value="${esc(chosenFormat)}" selected disabled>${esc(chosenFormat.toUpperCase())} · ${tr('unavailableFormat')}</option>` : ''}${formats.map(value => `<option value="${value}"${value === chosenFormat ? ' selected' : ''}>${value.toUpperCase()}</option>`).join('')}`;
    const formatSelect = host.querySelector('[data-cm-field=format]'); if (formatSelect.innerHTML !== formatOptions) formatSelect.innerHTML = formatOptions;
    for (const key of ['maxDuration','steps','seed','bpm']) { const field = host.querySelector(`[data-cm-field=${key}]`), limit = recipe()?.limits?.[key]; if (limit) for (const bound of ['min','max']) if (Number.isFinite(limit[bound])) field[bound] = limit[bound]; }
    for (const key of ['style','lyrics','folder']) { const maximum = recipe()?.limits?.[`${key}MaxLength`]; if (Number.isInteger(maximum)) host.querySelector(`[data-cm-field=${key}]`).maxLength = maximum; }
    const folder = host.querySelector('[data-cm-field=folder]'); folder.setCustomValidity(folderValidity(folder.value));
    updateCount(); paintDuration(); host.querySelector('[data-cm-field=seed]').disabled = state.random; persist();
    enhanceChoicePickers(host,{selector:'[data-cm-recipe],[data-cm-ace-only] select',signal:controller.signal});
  }
  const updateCount = () => { if (host) host.querySelector('[data-cm-count]').textContent = tr('lyricsCount', {count:state.draft.lyrics.length.toLocaleString()}); };
  function syncDraft() {
    if(!host||!hasWork())return;ensureWorkbench();
    for (const field of host?.querySelectorAll('[data-cm-field]') || []) { const key = field.dataset.cmField; if (key === 'random') field.checked = state.random; else field.value = key === 'style' && state.sound.preset === 'custom' ? state.sound.customStyle : state.draft[key]; field.setCustomValidity(key === 'folder' ? folderValidity(field.value) : ''); }
    lyricsEditor?.sync();
    paintChoices(); paintToolbar(); syncWriting(); paintNotebookStart();
  }
  const takeNumber = job => { const index = state.jobs.findIndex(item => item.promptId === job.promptId); return index < 0 ? 0 : state.jobs.length - index; };
  function whenLabel(value) {
    const made = Date.parse(value || ''); if (!Number.isFinite(made)) return '';
    const day = new Date(); day.setHours(0,0,0,0); const locale = getLocale() === 'ko' ? 'ko-KR' : 'en-US';
    if (Date.now() - made < 120000) return st('now');
    if (made >= day.getTime()) return new Date(made).toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    if (made >= day.getTime() - 86400000) return st('yesterday');
    return new Date(made).toLocaleDateString(locale,{month:'numeric',day:'numeric'});
  }
  const jobAudio = job => job?.files?.find(item => item?.url && !/\.(json|txt)$/i.test(item.filename || '')) || null;
  // Results from other works are listed only while their file is still in the Library (a deleted asset keeps its job record).
  const fileAlive = new Map();
  const aliveOthers = () => state.otherJobs.filter(job => fileAlive.get(job.promptId) === true);
  function checkOtherFiles() {
    for (const job of state.otherJobs) {
      const file = jobAudio(job); if (!file?.url || fileAlive.has(job.promptId)) continue;
      fileAlive.set(job.promptId, 'checking');
      libraryHasResult(fetcher, file, job.finishedAt).then(alive => { fileAlive.set(job.promptId, alive); if (host) paintResults(); });
    }
  }
  // The chosen song owns the stage: its hook as a title, the sound, sections over the waveform, and a big play button.
  function musicHero(job, file, {peek = false} = {}) {
    const settings = job.settings || {}, sections = musicSections(settings.lyrics), number = peek ? 0 : takeNumber(job), seconds = Number(file.duration) || 0;
    const title = musicSongTitle(settings) || job.name || tr('record'), sound = String(settings.style || '').replace(/\s+/g, ' ').trim();
    const meta = [number ? `<b>${esc(st('take',{number}))}</b>` : '', esc(musicRecipeName(settings.recipeId))].filter(Boolean).join(' · ');
    const meta2 = [String(file.filename || '').split('.').pop()?.toUpperCase(), whenLabel(job.createdAt), seconds ? musicClock(seconds) : ''].filter(Boolean).map(esc).join(' · ');
    const marks = sections.map(section => `<span style="left:${(section.start * 100).toFixed(2)}%;width:${((section.end - section.start) * 100).toFixed(2)}%" data-start="${section.start}" data-end="${section.end}" title="${esc(section.name || '')}">${esc(section.name || '♪')}</span>`).join('');
    return `<article class="cm-hero" data-cm-hero data-playing="false"><header class="cm-hero-title"><div><h2>${esc(title)}</h2>${sound ? `<p>${esc(sound.length > 140 ? sound.slice(0, 139) + '…' : sound)}</p>` : ''}</div><p class="cm-hero-meta">${meta}<br>${meta2}</p></header><div class="cm-hero-wave">${marks ? `<div class="cm-sections" title="${esc(st('sectionsEstimate'))}">${marks}</div>` : ''}<div data-cm-result-waveform></div></div><div class="cm-transport"><button type="button" class="cm-play" data-cm-play aria-label="${esc(st('play'))}">${icon('play')}</button><div class="cm-now-line" data-cm-now-line aria-live="off"><b></b><span></span></div></div><strong class="cm-record-name">${esc(file.filename || job.name || tr('record'))}</strong><audio controls preload="metadata" src="${esc(file.url)}" aria-label="${esc(file.filename || tr('result'))}"></audio></article>`;
  }
  // The empty song is a record on the stage: it leans toward the pointer, its label takes the colour of the sound under the pointer,
  // and while a take is made the arm drops and the record spins.
  const deckSounds = [['synth','#ff9d5c'],['ballad','#7cc7ff'],['rock','#e0607a'],['dream','#b48cff']];
  function musicDeck(job) {
    const making = Boolean(job), style = id => musicStyles.find(item => item.id === id);
    const side = making
      ? `<h2>${esc(statusText(job))}</h2><p>${esc(tr('background'))}</p>`
      : `<h2>${esc(st('songHelloTitle'))}</h2><p>${esc(st('songHelloHelp'))}</p><div class="cm-hello-actions"><button type="button" class="cm-hello-card" data-cm-face-tab="lyrics">${icon('feather')}<b>${esc(st('songHelloLyrics'))}</b><small>${esc(st('songHelloLyricsHelp'))}</small></button><button type="button" class="cm-hello-card" data-cm-action="random-song">${icon('shuffle')}<b>${esc(st('songHelloIdea'))}</b><small>${esc(st('songHelloIdeaHelp'))}</small></button></div><div class="cm-deck-sounds" role="group" aria-label="${esc(st('deckSounds'))}">${deckSounds.filter(([id]) => style(id)).map(([id,color]) => `<button type="button" data-cm-action="deck-sound" data-value="${id}" style="--c:${color}" aria-pressed="false">${esc(musicStyleName(style(id)))}</button>`).join('')}</div>`;
    return `<div class="cm-deck-start" data-cm-deck-start data-spinning="${making}"><div class="cm-deck-wrap"><div class="cm-deck" data-cm-deck><div class="cm-disc" aria-hidden="true"><i class="cm-disc-sheen"></i><i class="cm-disc-light"></i></div><div class="cm-disc-label" aria-hidden="true"><span data-cm-deck-model></span></div><svg class="cm-arm" viewBox="0 0 120 330" aria-hidden="true"><circle cx="92" cy="30" r="20" fill="#1e1e22"/><circle cx="92" cy="30" r="9" fill="#3a3a40"/><path d="M92 30 L96 210 Q97 250 70 280" stroke="#55555d" stroke-width="5" stroke-linecap="round" fill="none"/><rect x="52" y="272" width="26" height="40" rx="5" transform="rotate(30 65 292)" fill="#3c3c44"/></svg></div></div><div class="cm-deck-side">${side}<p class="cm-deck-meta" aria-hidden="true"><span data-cm-deck-ready></span><span data-cm-deck-length></span></p></div></div>`;
  }
  function paintDeck() {
    const deck = host?.querySelector('[data-cm-deck-start]'); if (!deck) return;
    const name = musicRecipeName(state.draft.recipeId), ready = Boolean(recipe()?.ready), seconds = Number(state.draft.maxDuration);
    deck.querySelector('[data-cm-deck-model]').textContent = name;
    const status = deck.querySelector('[data-cm-deck-ready]'); status.textContent = `${name} · ${st(ready ? 'filmReady' : 'filmNotReady')}`; status.dataset.ready = String(ready);
    deck.querySelector('[data-cm-deck-length]').textContent = Number.isFinite(seconds) && seconds > 0 ? st('upTo',{time:`${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2,'0')}`}) : '';
    const chosen = deckSounds.find(([id]) => id === state.sound.preset);
    const record = deck.querySelector('[data-cm-deck]'); if (chosen) record.style.setProperty('--cm-deck-c', chosen[1]); else record.style.removeProperty('--cm-deck-c');
    for (const button of deck.querySelectorAll('[data-cm-action=deck-sound]')) { button.setAttribute('aria-pressed', String(button.dataset.value === state.sound.preset)); button.disabled = state.styleLocked; }
  }
  function paintNowLine() {
    const hero = host?.querySelector('[data-cm-hero]'); if (!hero) return;
    const audio = hero.querySelector('audio'), job = state.peek || state.selected, sections = musicSections(job?.settings?.lyrics);
    const duration = Number(audio?.duration) > 0 && Number.isFinite(audio.duration) ? audio.duration : 0, at = duration ? (Number(audio.currentTime) || 0) / duration : 0;
    const index = sections.findIndex(section => at >= section.start && at < section.end), section = sections[index];
    let line = '';
    if (section) { const local = (at - section.start) / Math.max(.0001, section.end - section.start), sizes = section.lines.map(text => Math.max(1, text.length)), total = sizes.reduce((sum, size) => sum + size, 0); let run = 0; line = section.lines.find((text, i) => (run += sizes[i]) / total > local) || section.lines.at(-1) || ''; }
    const label = section ? section.name : at <= (sections[0]?.start ?? 1) ? st('intro') : sections.length ? st('outro') : '';
    const box = hero.querySelector('[data-cm-now-line]'); if (!box) return;
    const key = JSON.stringify([label, line]); if (box.dataset.key === key) return; box.dataset.key = key;
    box.querySelector('b').textContent = line ? label : label ? '— ' + label + ' —' : ''; box.querySelector('span').textContent = line;
    for (const mark of hero.querySelectorAll('.cm-sections span')) mark.classList.toggle('is-on', Number(mark.dataset.start) <= at && at < Number(mark.dataset.end));
    box.classList.remove('is-step'); void box.offsetWidth; box.classList.add('is-step');
  }
  function paintResults() {
    if (!host || !hasWork()) return;
    paintExecution();
    const peekFile = state.peek && jobAudio(state.peek), job = peekFile ? state.peek : state.selected, file = peekFile || selectedFile(), nextMediaKey = (peekFile ? 'peek|' : '') + (file ? `${state.environmentId}|${job.promptId}|${file.url}` : `empty|${job?.promptId || ''}|${job?.status || ''}`);
    host.querySelector('.cm-listen-card')?.toggleAttribute('data-cm-peek', Boolean(peekFile));
    // Polling never replaces an existing audio element: playback and its controls remain live.
    if (nextMediaKey !== mediaKey) {
      const preview = host.querySelector('[data-cm-preview]');
      preview.innerHTML = (peekFile ? `<div class="cm-peek-bar" role="status"><span>${esc(st('peekFrom'))}</span><button type="button" class="button primary" data-cm-action="peek-take">${esc(st('peekTake'))}</button><button type="button" class="button" data-cm-action="peek-close">${esc(st('peekClose'))}</button></div>` : '') + (file ? musicHero(job, file, {peek:Boolean(peekFile)}) : job && active(job) && !peekFile ? musicDeck(job) : job ? `<div class="cm-empty${active(job) ? ' is-making' : ''}">${musicMark(job.promptId)}<strong>${esc(statusText(job))}</strong><p>${esc(active(job) ? tr('background') : tr('noFiles'))}</p></div>` : musicDeck(null));
      host.querySelector('[data-cm-playback-error]').textContent = ''; mediaKey = nextMediaKey; paintDeck();
    }
    host.querySelector('[data-cm-result-status]').textContent = job ? `${statusText(job)}${job.settings ? ` · ${musicRecipeName(job.settings.recipeId)}` : ''}` : '';
    const count=host.querySelector('[data-cm-version-count]');if(count)count.textContent=state.jobs.length?tr('takeCount',{count:state.jobs.length}):'';
    host.querySelector('[data-cm-result-error]').textContent = typeof job?.error === 'string' ? job.error : job?.error?.message || '';
    const recorded = job?.status === 'complete' && file;
    const actions = `${file ? renderComposerIconLink({icon:'download',label:tr('download'),href:file.url,download:file.filename || ''}) : ''}${recorded ? button('show-asset',tr('showAsset'),!!assetOpeningId) : ''}${recorded && job.settings?.recipeId==='ace-step-1.5' ? button('edit-audio',tr('editAudio'),!!assetOpeningId||state.sourceLoading||state.submitting) : ''}${job?.settings ? button('reuse', tr('reuse')) : ''}${job?.graph || job?.prompt ? button('workflow', tr('workflow')) : ''}`;
    if (actions !== resultActionsHtml) { host.querySelector('[data-cm-result-actions]').innerHTML = actions; resultActionsHtml = actions; }
    const details=host.querySelector('[data-cm-record-settings]'),settings=job?.settings;
    details.hidden=!settings;
    const settingsHtml=settings?`<p class="cm-muted">${esc(tr('recordSettingsHelp'))}</p><dl><dt>${esc(tr('musicEngine'))}</dt><dd>${esc(musicRecipeName(settings.recipeId))}</dd><dt>${esc(tr('engineCheckpoint',{engine:musicRecipeName(settings.recipeId)}))}</dt><dd>${esc(settings.checkpoint || '—')}</dd><dt>${esc(tr('seed'))} / ${esc(tr('steps'))}</dt><dd>${esc(settings.seed ?? '—')} / ${esc(settings.steps ?? '—')}</dd><dt>${esc(tr(settings.recipeId==='ace-step-1.5'?'durationAce':'duration'))}</dt><dd>${esc(settings.maxDuration ?? '—')}</dd>${settings.recipeId==='ace-step-1.5'?`<dt>BPM / ${esc(tr('ace_language'))}</dt><dd>${esc(settings.bpm)} / ${esc(settings.language)}</dd>`:''}<dt>${esc(tr('style'))}</dt><dd>${esc(settings.style || '')}</dd><dt>${esc(tr('lyrics'))}</dt><dd class="cm-record-lyrics">${renderMusicLyrics(settings.lyrics || tr('instrumentalRecord'))}</dd></dl>`:'';
    const repaintHtml=settings?.taskType==='repaint'?`<dl class="cm-repaint-provenance"><dt>${esc(tr('taskRepaint'))}</dt><dd>${esc(tr('repaintRecord',{source:settings.sourceAssetId,start:settings.repaintingStart,end:settings.repaintingEnd,total:settings.maxDuration}))}</dd></dl>`:'';
    const detailsBody=host.querySelector('[data-cm-record-settings-body]');if(detailsBody.innerHTML!==settingsHtml+repaintHtml)detailsBody.innerHTML=settingsHtml+repaintHtml;
    const fileIndex=file?job.files.indexOf(file):-1,registration=job?.assetRegistrations?.[fileIndex];
    resultWaveform?.update({assetId:registration?.status==='complete'?registration.assetId:'',revision:registration?.revision,audio:host.querySelector('[data-cm-preview] audio'),sourceDuration:file?.duration,editable:false});
    if(registration?.status==='failed'&&!job.error)host.querySelector('[data-cm-result-error]').textContent=tr('assetNotLinked',{error:registration.error});
    const row = (item, other) => { const audio = jobAudio(item), seconds = Number(audio?.duration) || 0, done = item.status === 'complete';
      const title = other ? musicSongTitle(item.settings) || item.name || tr('record') : st('take',{number:takeNumber(item)}) + ' · ' + musicRecipeName(item.settings?.recipeId);
      const meta = done ? (other ? [musicRecipeName(item.settings?.recipeId), seconds ? musicClock(seconds) : '', whenLabel(item.createdAt)] : [seconds ? musicClock(seconds) : '', whenLabel(item.createdAt)]) : [statusText(item)];
      return `<button type="button" class="cm-history-row${other ? ' is-other' : ''}" data-cm-action="${other ? 'peek' : 'select'}" data-value="${esc(item.promptId)}" data-status="${esc(item.status || '')}" aria-pressed="${other ? state.peek?.promptId === item.promptId : !state.peek && item.promptId === state.selectedId}" title="${esc(item.settings?.style || item.name || '')}">${musicMark(item.promptId)}<span><b>${esc(title)}</b><small>${esc(meta.filter(Boolean).join(' · '))}</small></span></button>`; };
    const others = aliveOthers(), shown = state.railAll ? others : others.slice(0, 4);
    const history = state.jobs.map(item => row(item, false)).join('') + (others.length ? `<p class="cm-rail-label">${esc(st('otherWorks'))}</p>${shown.map(item => row(item, true)).join('')}${others.length > 4 ? `<button type="button" class="cm-rail-more" data-cm-action="rail-more" aria-expanded="${state.railAll}">${esc(st(state.railAll ? 'railLess' : 'railMore',{count:others.length}))}</button>` : ''}` : '');
    if ((state.jobs.length || others.length) && history !== historyHtml) { const slot = host.querySelector('[data-cm-history]'), top = slot.scrollTop; slot.innerHTML = history; slot.scrollTop = top; historyHtml = history; }
    host.querySelector('[data-cm-history-error]').textContent = state.historyError;
    paintHistoryVisibility();paintNowLine();
  }
  async function loadJob(id) {
    const read = ++detailsRead; let value;
    try { value = await api(route('/music/jobs/' + encodeURIComponent(id),composerJobEnvironment(state,id))); }
    catch (error) {
      // A result ComfyUI's records no longer hold leaves the work's list, so it is not asked for again.
      if (error.statusCode !== 404 || state.selectedId !== id || read !== detailsRead) throw error;
      state.jobIds = state.jobIds.filter(item => item !== id); state.selectedId = ''; state.selected = null; persist(); paintResults(); return;
    }
    if (state.selectedId !== id || read !== detailsRead) return;
    state.selected = value.job || value; if (value.connectionError) state.historyError = value.connectionError;
    paintResults();
  }
  async function poll() {
    if (polling || !host || !hasWork() || !state.environmentId) return false;
    polling = true; const own = epoch;
    try {
      const environments=composerJobEnvironmentGroups(state), results=await Promise.allSettled(environments.map(async environmentId=>({environmentId,value:await api(route('/music/jobs',environmentId))})));
      if(own!==epoch)return false;
      const jobs=[],errors=[],unavailable=new Set(),others=[],deleted=new Set();
      for(const [index,result] of results.entries()){if(result.status==='rejected'){unavailable.add(environments[index]);if(result.reason.name!=='AbortError')errors.push(result.reason.message);continue;}const {environmentId,value}=result.value,items=withoutDeletedOutputs(value.items,deleted);for(const job of items)if(!legacyHistory&&!state.jobIds.includes(job.promptId)&&job.status==='complete'&&job.files?.some(item=>item?.url)&&!others.some(item=>item.promptId===job.promptId)){rememberComposerJobEnvironment(state,job.promptId,environmentId);others.push(job);}for(const job of items){if(legacyHistory||state.jobIds.includes(job.promptId)&&composerJobEnvironment(state,job.promptId)===environmentId){rememberComposerJobEnvironment(state,job.promptId,environmentId);jobs.push(job);}}const error=typeof value.error==='string'?value.error:value.error?.message;if(error){unavailable.add(environmentId);errors.push(error);}}
      // A failed history read cannot confirm that an admitted job has finished.
      for(const job of state.jobs){const owner=composerJobEnvironment(state,job.promptId);if(unavailable.has(owner)&&!jobs.some(item=>item.promptId===job.promptId&&composerJobEnvironment(state,item.promptId)===owner))jobs.push(job);}
      state.jobs=jobs;state.otherJobs=others.sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||''))).slice(0,24);checkOtherFiles();if(legacyHistory)state.jobIds=state.jobs.map(job=>job.promptId);state.historyError=errors.join(' ');
      /* A result whose audio file was deleted from the Library leaves the work's list. */if (deleted.has(state.selectedId)) { state.selectedId = ''; state.selected = null; }
      const previous = state.selected, existing = state.jobs.find(job => job.promptId === state.selectedId);
      if (existing) state.selected = {...previous, ...existing};
      else if (!state.selectedId && state.jobs.length) { state.selectedId = state.jobs[0].promptId; state.selected = state.jobs[0]; }
      persist();paintResults(); paintToolbar();
      if (state.selectedId && (!state.selected?.graph && !state.selected?.prompt || previous?.status !== state.selected?.status)) await loadJob(state.selectedId);
      return !state.historyError;
    } catch (error) { if (own === epoch && error.name !== 'AbortError') { state.historyError = `${tr('historyError')} ${error.message}`; paintResults(); } return false; }
    finally { if (own === epoch) polling = false; }
  }
  async function checkLiveEnvironment(value) {
    if(!host||!hasWork()||checking||liveChecking||host.ownerDocument.hidden)return;
    liveChecking=true;const own=epoch;
    try{builtinPreparation=readBuiltinPreparation(value.builtin);const rows=value.items||[],target={...state,environments:rows};retainComposerEnvironment(target,{busy:state.submitting||state.uncertain||state.jobs.some(active)});if(own===epoch&&(target.environmentId!==state.environmentId||environmentFingerprint(rows)!==environmentStamp||!state.catalog&&!engineOff()))await refresh({silent:true,environments:rows});}
    catch(error){if(own===epoch&&error.name!=='AbortError')state.error=error.message;}
    finally{if(own===epoch)liveChecking=false;}
  }
  // Whether ComfyUI can take work is kept in one place (comfy-engine.js); this screen reads its catalog again the moment it is on.
  const engineOff = () => engineDown(state.environmentId);
  // The ComfyUI this mount has already read its catalog from: restoring the work and finishing the mount both ask, once is enough.
  let readFor = '';
  onEngineReady(id=>{if(host&&!state.catalog&&id===state.environmentId)void refresh({silent:true});});
  // The shell reads the environment list once for every screen; this screen acts when it changes.
  watchEnvironments(value=>void checkLiveEnvironment(value));
  async function refresh({silent=false,environments}={}) {
    if (checking || !host || !hasWork()) return;
    checking = true; const own = epoch; if(!silent)state.loading = true; state.error = ''; if(!silent)paintToolbar();
    try {
      const value = environments?{items:environments}:await api('/environments'); if(own!==epoch)return;state.environments = value.items || [];if(!environments)builtinPreparation=readBuiltinPreparation(value.builtin);environmentStamp=environmentFingerprint(state.environments);
      retainComposerEnvironment(state,{busy:state.submitting||state.uncertain||state.jobs.some(active)});persist();
      useEngine('music',state.environmentId);if (!state.environmentId) {state.catalog=null;return;}
      state.catalog = await api(route('/music/catalog')); readFor = state.environmentId; reportEngine(state.environmentId, 'ready');
      // Only initialize a never-selected checkpoint. A missing user selection is retained.
      if (!state.draft.checkpoint && recipe()?.models?.includes(recipe().defaults?.checkpoint)) state.draft.checkpoint = recipe().defaults.checkpoint;
      if(repaint()&&state.draft.sourceAssetId&&!state.sourceLoading)await resolveSource(state.draft.sourceAssetId);
      await poll();
    } catch (error) {
      if (own === epoch && error.name !== 'AbortError') { builtinPreparation=null;state.catalog = null; state.error = reportEngineError(state.environmentId, error) ? '' : error.message; if (state.environmentId) await poll(); }
    } finally { if (own === epoch) { checking = false; state.loading = false; paintChoices(); paintToolbar(); paintResults(); } }
  }
  function setField(field) {
    if (!hasWork()) return;
    const key = field.dataset.cmField, material = field.dataset.cmMaterial;
    if (material) { state.materials[material] = field.value; state.materials.locks[material] = !!field.value.trim(); if (['theme','keyphrase'].includes(material)) state.materials.themeIdea = ''; }
    else if (key === 'random') { state.random = field.checked; host.querySelector('[data-cm-field=seed]').disabled = state.random; }
    else if (Object.hasOwn(state.draft, key)) {
      state.draft[key] = field.type === 'number' ? field.valueAsNumber : field.value;
      if (key === 'bpm') state.aceTempoAuto = false;
      if (key === 'language') state.aceLanguageAuto = false;
      if (key === 'style') { const merged = mergeMusicSoundStyle(state.sound,field.value); state.sound = merged.sound; state.draft.style = merged.style; }
      if (key === 'maxDuration' || key === 'taskType' && repaint()) state.durationAuto = false;
      if (key === 'folder') field.setCustomValidity(folderValidity(field.value));
      else field.setCustomValidity('');
    } else return;
    lyricsEditor?.sync();paintDuration();paintRepaint(); persist(); updateCount(); paintToolbar(); syncWriting(); paintNotebookStart();
    if(key==='taskType'&&repaint()&&state.draft.sourceAssetId)void resolveSource(state.draft.sourceAssetId);
  }
  async function submit() {
    if (admitting || !hasWork() || !ready() || !host.querySelector('#cm-form').reportValidity()) return;
    const preflight=epoch;admitting=true;try{await refresh({silent:true});}finally{if(preflight===epoch)admitting=false;}
    if(preflight!==epoch||!host||!hasWork()||!ready())return;
    if (!state.draft.style.trim() || !state.draft.lyrics.trim() && !recipe()?.supportsInstrumental) { state.error = tr('invalidSettings'); paintToolbar(); return; }
    const own = epoch, environmentId=state.environmentId, settings = {...musicGenerationSettings(state.draft),style:generationStyle()};
    if (state.random) { const bytes = new Uint32Array(1); globalThis.crypto.getRandomValues(bytes); settings.seed = bytes[0]; }
    state.submitting = true; state.error = ''; persist(); paintToolbar();
    try {
      const value = await api(route('/music/generate',environmentId), {settings}), job = value.job;
      rememberComposerJobEnvironment(state,job?.promptId||value.prompt_id,environmentId);
      if (job?.promptId) { if(!state.jobIds.includes(job.promptId))state.jobIds.push(job.promptId);state.jobs = [job, ...state.jobs.filter(item => item.promptId !== job.promptId)]; state.selectedId = job.promptId; state.selected = job; persist();paintResults(); }
      else if (value.prompt_id) { state.selectedId = value.prompt_id; state.selected = null;if(!state.jobIds.includes(value.prompt_id))state.jobIds.push(value.prompt_id);persist(); }
      await poll();
    } catch (error) {
      if (own === epoch && error.name !== 'AbortError') { state.uncertain = !error.statusCode || error.statusCode >= 500; state.error = state.uncertain ? tr('networkHelp') : error.message; }
    } finally { if (own === epoch) { state.submitting = false;persist(); paintToolbar(); } }
  }
  async function action(name, value) {
    // a sound under the record sets the musical style, as the style picker does
    if (name === 'notebook-stories') { shuffleNotebookStories(); paintNotebookStart(); return; }
    if (name === 'notebook-story' || name === 'notebook-draft') {
      if (name === 'notebook-story') {
        if (!musicThemeIdeas.some(idea => idea.id === value)) return;
        const idea = musicThemeIdeaValues(value, state.materials.language || getLocale());
        if (!state.materials.locks.theme && !state.materials.locks.keyphrase) Object.assign(state.materials, idea);
        else if (!state.materials.locks.theme) { state.materials.theme = idea.theme; state.materials.themeIdea = value; }
        else { toast(tr('unlockThemeHelp')); return; }
        persist(); syncWriting(); paintNotebookStart();
      }
      const ai = writingAi.status();
      if (!ai.ready) { if (name === 'notebook-draft') writingAi.start('setup'); return; }
      if (!ai.canDraft) { toast(st('nbNeedsStory')); revealField(host.querySelector('[data-cm-dock-idea] [data-cm-material=theme]')); return; }
      writingAi.start('draft'); return;
    }
    if (name === 'deck-sound') { if (state.styleLocked || !musicStyles.some(item => item.id === value)) return; state.sound.preset = value; for (const key of Object.keys(musicSoundChoices)) if (!state.sound.locks[key]) state.sound[key] = 'preset'; state.draft.style = buildMusicStyle(state.sound); persist(); syncDraft(); paintDeck(); return; }
    if (!hasWork()) return;
    if(name==='browse-output'){
      const output=outputFolderDetails();if(!output.canBrowse)return;
      const own=epoch,workId=workSession.getActiveId(),environmentId=state.environmentId;
      const selected=await outputPicker.choose({initialPath:output.root,title:composerOutputText('chooseFolder'),signal:controller.signal});
      if(!selected||!host||own!==epoch||workId!==workSession.getActiveId()||environmentId!==state.environmentId||output.root!==outputFolderDetails().root)return;
      const relative=relativeOutputFolder(output.root,selected);if(relative===null||relative==='.')throw new Error(composerOutputText('outsideRoot'));
      setOutputFolder(relative);return;
    }
    if(name==='reset-output'){setOutputFolder('');return;}
    if(name==='pick-source'&&ace()&&!state.submitting){state.pickerQuery='';host.querySelector('[data-cm-source-query]').value='';host.querySelector('[data-cm-source-picker]').showModal();return loadSourcePicker();}
    if(name==='close-source-picker'){++pickerRead;host.querySelector('[data-cm-source-picker]').close();return;}
    if(name==='use-source'&&!state.submitting&&state.pickerItems.some(item=>item.id===value)){
      host.querySelector('[data-cm-source-picker]').close();state.draft.taskType='repaint';state.draft.sourceAssetId=value;state.draft.sourceRevision='';state.durationAuto=false;persist();return resolveSource(value,{initialize:true,force:true});
    }
    if (name === 'show-required') { const requirement=firstRequirement(); if(requirement)revealField(host.querySelector(requirement.field)); return; }
    if (name === 'duration-recommend') { const estimate = durationEstimate(); if (estimate) { state.draft.maxDuration = estimate.recommendedSeconds; state.durationAuto = true; syncDraft(); } return; }
    if (name === 'library') return navigate('assets', 'music');
    if (name === 'random-song') { state.materials=restoreMaterials(randomMusicMaterials(state.materials));if(!state.styleLocked){state.sound=restoreMusicSound(randomMusicSound(state.sound));state.draft.style=buildMusicStyle(state.sound);}persist();syncDraft();toast(tr('randomSongDone'));return; }
    if (name === 'random-style') { if(state.styleLocked)return;state.sound=restoreMusicSound(randomMusicSound(state.sound));state.draft.style=buildMusicStyle(state.sound);persist();syncDraft();toast(tr('randomStyleDone'));return; }
    if (name === 'random-materials') { state.materials=restoreMaterials(randomMusicMaterials(state.materials));persist();syncDraft();toast(tr('randomMaterialsDone'));return; }
    if (name === 'launcher') return navigate('comfy', 'launcher?' + new URLSearchParams({returnTo:'composer/music'}));
    if (name === 'hub') return navigate('comfy', modelHubTarget({environmentId:state.environmentId,bundleId:state.draft.recipeId,returnTo:'composer/music'}));
    if (['show-asset','edit-audio'].includes(name)) {
      const job=state.selected,file=selectedFile();if(assetOpeningId||job?.status!=='complete'||!file)return;
      const own=epoch,owner=composerJobEnvironment(state,job.promptId),fileIndex=job.files.indexOf(file),settings=job.settings?clone(job.settings):null;
      assetOpeningId=job.promptId;paintResults();
      try{
        const receipt=await api(route(`/music/jobs/${encodeURIComponent(job.promptId)}/asset`,owner),{fileIndex});
        if(own!==epoch||!host)return;
        if(!receipt?.assetId)throw Error(tr('assetUnavailable'));
        persist();
        if(name==='edit-audio'){
          state.engineDrafts[state.draft.recipeId]=musicEngineSnapshot(state.draft,state.durationAuto);state.draft=restoreMusicDraft({...settings,taskType:'repaint',sourceAssetId:receipt.assetId,sourceRevision:''});state.durationAuto=false;state.aceTempoAuto=state.aceLanguageAuto=false;state.random=false;state.sound=restoreMusicSound(undefined,state.draft.style);state.writingUndo=null;persist();syncDraft();await resolveSource(receipt.assetId,{initialize:true,force:true});
        }else navigate('assets',`music?asset=${encodeURIComponent(receipt.assetId)}`);
      }finally{assetOpeningId='';if(own===epoch)paintResults();}
      return;
    }
    if (name === 'refresh') {if(repaint()&&state.draft.sourceAssetId)await resolveSource(state.draft.sourceAssetId,{force:true});return refresh();}
    if (name === 'reconnect') { if (await poll()) { state.uncertain = false; state.error = '';persist(); paintToolbar(); } return; }
    if (name === 'section') {
      if (!['Verse','Chorus','Bridge','Outro'].includes(value)) return;
      const field = host.querySelector('[data-cm-field=lyrics]'), start = field.selectionStart, end = field.selectionEnd, before = field.value.slice(0,start), after = field.value.slice(end);
      const insert = `${before && !before.endsWith('\n\n') ? before.endsWith('\n') ? '\n' : '\n\n' : ''}[${value}]\n`;
      if (before.length + insert.length + after.length > field.maxLength) return;
      const scroll = field.scrollTop; field.setRangeText(insert, start, end, 'end'); lyricsEditor?.pen(); setField(field); field.focus({preventScroll:true}); field.scrollTop = scroll; return;
    }
    if (name === 'brief') {
      if (!Object.values(state.materials).some(Boolean) && !state.draft.style.trim()) { toast(tr('noMaterials')); return; }
      const text = musicWritingBrief(state.materials, state.draft.style), field = host.querySelector('[data-cm-brief]'); host.querySelector('[data-cm-brief-wrap]').hidden = false; field.value = text;
      try { await host.ownerDocument.defaultView.navigator.clipboard.writeText(text); toast(tr('copied'), {kind:'success'}); }
      catch { field.focus({preventScroll:true}); field.select(); toast(tr('copyFailed'), {kind:'error'}); } return;
    }
    if (name === 'rail-more') { state.railAll = !state.railAll; paintResults(); return; }
    if (name === 'peek-close') { state.peek = null; paintResults(); return; }
    if (name === 'peek') { const owner = workSession.getState().items.find(item => !item.deletedAt && item.id !== workSession.getActiveId() && Array.isArray(item.snapshot?.jobIds) && item.snapshot.jobIds.includes(value)); if (owner) { if (!await workSession.openWork(owner.id)) return; state.selectedId = value; state.selected = null; persist(); await poll(); toast(st('openedWork')); return; } state.peek = state.otherJobs.find(job => job.promptId === value) || null; paintResults(); try { const data = await api(route('/music/jobs/' + encodeURIComponent(value), composerJobEnvironment(state, value))); if (state.peek?.promptId === value) { state.peek = data.job || data; mediaKey = ''; paintResults(); } } catch { /* the list entry still plays */ } return; }
    if (name === 'peek-take' && state.peek?.settings) { const keep = state.selected; state.selected = state.peek; state.peek = null; await action('reuse'); state.selected = keep; paintResults(); return; }
    if (name === 'select') { state.peek = null; state.selectedId = value; state.selected = state.jobs.find(job => job.promptId === value) || null; paintResults(); await loadJob(value); return; }
    if (name === 'reuse' && state.selected?.settings) { state.engineDrafts[state.draft.recipeId]=musicEngineSnapshot(state.draft,state.durationAuto);state.draft = restoreMusicDraft(state.selected.settings); state.durationAuto = false; if(ace()){state.aceTempoAuto=false;state.aceLanguageAuto=false;}state.sound=restoreMusicSound(undefined,state.draft.style);state.writingUndo=null;state.random = false; persist(); syncDraft();if(repaint()&&state.draft.sourceAssetId)await resolveSource(state.draft.sourceAssetId,{force:true}); toast(tr('settingsCopied')); return; }
    if (name === 'workflow' && state.selected) { const job = state.selected; return openWorkflow({name:job.name || `${musicRecipeName(job.settings?.recipeId)} Music`, environmentId:composerJobEnvironment(state,job.promptId), workflow:job.graph || job.prompt, format:job.graph ? 'comfy-ui' : 'comfy-api'}); }
    if (name === 'stop') { if (state.canceling || !state.jobs.some(job => job.promptId === value && active(job))) return; state.canceling = true; paintResults(); try { await api(route('/cancel',composerJobEnvironment(state,value)), {promptId:value}); toast(tr('cancelRequested')); await poll(); } finally { state.canceling = false; paintResults(); } return; }
    if (name === 'release') { if (state.releasing || state.jobs.some(active)) return; state.releasing = true; paintToolbar(); try { const result = await api(route('/memory/release'), {}); toast(tr(result.requested ? 'memoryReleased' : 'memoryBusy')); } finally { state.releasing = false; paintToolbar(); } }
  }
  function showError(error) { if (error.name === 'AbortError' || !host) return; state.error = error.message; paintToolbar(); }
  function unmount() { outputPicker.cancel?.();lyricsEditor?.dispose();lyricsEditor=null;resultWaveform?.dispose();sourceWaveform?.dispose();resultWaveform=sourceWaveform=null;recentAudio.cancel();sessionReady=false;if (state.submitting) state.uncertain = true;writingAi.unmount();writingMounted=false;workSession.unmount();settingsDeck?.unmount();settingsDeck=null;stageFrame.unmount(); epoch++; controller?.abort(); clearInterval(timer);clearTimeout(pickerTimer);++pickerRead;++sourceRead;state.sourceLoading=false;state.source=null;state.sourceEnvironmentId='';sourceMediaKey=''; host = null; checking = false; polling = false; liveChecking = false; admitting = false; state.submitting = false; state.canceling = false; state.releasing = false; ++detailsRead; }
  function mount(element,options={}) {
    unmount();readFor='';state.loading=true; host = element; controller = new AbortController(); historyHtml = mediaKey = durationHtml = '';resultActionsHtml=null; host.innerHTML = render(); const signal = controller.signal;
    refreshMusicWorkbench=mountWorkbenchInteractions(host,signal);
    host.addEventListener('invalid', event => { revealField(event.target,false); }, {signal,capture:true});
    host.addEventListener('submit', event => { if (event.target.matches('#cm-form')) { event.preventDefault(); void submit(); } }, {signal});
    bindStageTilt(host, {area:'[data-cm-deck-start]', target:'[data-cm-deck]', prefix:'--cm', signal});
    bindStageTilt(host, {area:'.cm-notebook', target:'.cm-notebook-paper', prefix:'--cm-nb', signal, tiltX:4, tiltY:5});
    host.addEventListener('pointerover', event => { const sound = event.target.closest?.('[data-cm-action=deck-sound]'); if (sound) host.querySelector('[data-cm-deck]')?.style.setProperty('--cm-hover-c', sound.style.getPropertyValue('--c')); }, {signal});
    host.addEventListener('pointerout', event => { const sound = event.target.closest?.('[data-cm-action=deck-sound]'); if (sound && !sound.contains(event.relatedTarget)) host.querySelector('[data-cm-deck]')?.style.removeProperty('--cm-hover-c'); }, {signal});
    host.addEventListener('input', event => { if(event.target.matches('[data-cm-source-query]')){state.pickerQuery=event.target.value;clearTimeout(pickerTimer);pickerTimer=setTimeout(()=>loadSourcePicker(),250);}else if (event.target.matches('[data-cm-field],[data-cm-material]') && event.target.tagName !== 'SELECT') setField(event.target); }, {signal});
    host.addEventListener('change', event => {
      if (!hasWork()) return;
      const field = event.target;
      if (field.matches('[data-cm-tempo-auto],[data-cm-language-auto]')) { if(field.hasAttribute('data-cm-tempo-auto'))state.aceTempoAuto=field.checked;else state.aceLanguageAuto=field.checked;paintDuration();persist();paintToolbar();syncWriting();return; }
      if (field.matches('[data-cm-recipe]')) {
        if (state.submitting || field.value === state.draft.recipeId || !recipes().some(item => item.id === field.value)) return;
        Object.assign(state,changeMusicEngine(state.draft,state.durationAuto,state.engineDrafts,field.value,recipes().find(item=>item.id===field.value),state.materials.language));
        persist();syncDraft();if(repaint()&&state.draft.sourceAssetId)void resolveSource(state.draft.sourceAssetId);return;
      }
      if (field.matches('[data-cm-duration-auto]')) { state.durationAuto = field.checked; paintDuration(); persist(); return; }
      if (field.matches('[data-cm-theme-idea]')) {
        if(!musicThemeIdeas.some(idea=>idea.id===field.value))return;
        const idea=musicThemeIdeaValues(field.value,state.materials.language || getLocale());
        if(!state.materials.locks.theme&&!state.materials.locks.keyphrase){Object.assign(state.materials,idea);}
        else if(!state.materials.locks.theme){state.materials.theme=idea.theme;state.materials.themeIdea='';}
        else {state.materials.themeIdea='';toast(tr('unlockThemeHelp'));}
        persist();syncWriting();return;
      }
      if (field.matches('[data-cm-style-preset]')) { state.sound.preset=field.value||'custom';if(!field.value){state.sound.customStyle=state.draft.style;revealField(host.querySelector('[data-cm-field=style]'));}else for(const key of Object.keys(musicSoundChoices))if(!state.sound.locks[key])state.sound[key]='preset';state.draft.style=buildMusicStyle(state.sound);persist();syncDraft();return; }
      if (field.matches('[data-cm-sound]')) {const key=field.dataset.cmSound;state.sound[key]=field.value;state.sound.locks[key]=field.value!=='preset';state.draft.style=buildMusicStyle(state.sound);persist();syncDraft();return;}
      if (field.matches('[data-cm-lock]')) {state.materials.locks[field.dataset.cmLock]=field.checked;persist();syncWriting();return;}
      if (field.matches('[data-cm-sound-lock]')) {state.sound.locks[field.dataset.cmSoundLock]=field.checked;persist();syncWriting();return;}
      if (field.matches('[data-cm-style-lock]')) {state.styleLocked=field.checked;persist();syncWriting();return;}
      if (field.matches('[data-cm-field],[data-cm-material]')) setField(field);
    }, {signal});
    host.addEventListener('click', event => { const tab = event.target.closest('[data-cm-face-tab]'); if (tab) { faceChoice = tab.dataset.cmFaceTab; paintFace(); return; } const control = event.target.closest('[data-cm-action]'); if (control) void action(control.dataset.cmAction, control.dataset.value).catch(showError); }, {signal});
    host.addEventListener('keydown',event=>{const title=event.target.closest('[data-composer-title][data-cm-action][role=button]');if(title&&['Enter',' '].includes(event.key)){event.preventDefault();title.click();}},{signal});
    host.addEventListener('click', event => { const play = event.target.closest('[data-cm-play]'); if (!play) return; const audio = play.closest('[data-cm-hero]')?.querySelector('audio'); if (!audio) return; if (audio.paused) audio.play()?.catch?.(() => {}); else audio.pause(); }, {signal});
    for (const type of ['play','pause','ended']) host.addEventListener(type, event => { const hero = event.target.closest?.('[data-cm-hero]'); if (!hero || !event.target.matches('audio')) return; const playing = type === 'play'; hero.dataset.playing = String(playing); const button = hero.querySelector('[data-cm-play]'); if (button) { button.innerHTML = icon(playing ? 'pause' : 'play'); button.setAttribute('aria-label', st(playing ? 'pause' : 'play')); } }, {signal, capture:true});
    for (const type of ['timeupdate','seeked','loadedmetadata']) host.addEventListener(type, event => { if (event.target.matches?.('[data-cm-hero] audio')) paintNowLine(); }, {signal, capture:true});
    host.addEventListener('error', event => { if (event.target.matches('audio') && !event.target.closest('[data-cm-start]')) host.querySelector('[data-cm-playback-error]')?.replaceChildren(tr('playbackError')); }, {signal, capture:true});
    void workSession.mount(host,options).then(async()=>{if(host!==element)return;if(!pendingAsset&&!hasWork())await workSession.createWork({transient:true});if(host===element){sessionReady=true;resumeAsset();if(readFor!==state.environmentId||!state.catalog)void refresh({silent:Boolean(state.catalog)});}});
    timer = setInterval(async () => {
      if (!host || !hasWork() || host.ownerDocument.hidden) return;
      if(state.environmentId&&!checking)void poll();
    }, pollMs); timer.unref?.();
  }
  function resumeAsset(){
    if(!pendingAsset||assetOpening||!host||!sessionReady||!workSession.canCreateWork())return;
    const snapshot=pendingAsset;assetOpening=true;
    void workSession.createWork({snapshot}).then(created=>{if(created&&pendingAsset===snapshot){pendingAsset=null;persist();toast(tr('settingsCopied'));}}).catch(showError).finally(()=>{assetOpening=false;if(pendingAsset!==snapshot)resumeAsset();});
  }
  function openAsset(data) {
    if (!data?.settings || typeof data.settings !== 'object') return false;
    if(hasWork()&&(state.submitting||state.uncertain||state.canceling||state.releasing||state.jobs.some(active)||!!(state.loading&&state.jobIds.length)||writingAi.isBusy())){toast(workText('busy'));return false;}
    if(!hasWork()){
      const draft=restoreMusicDraft(data.settings),snapshot={...workSnapshot(),draft,durationAuto:false,sound:restoreMusicSound(undefined,draft.style),styleLocked:false,random:false,aceTempoAuto:draft.recipeId!=='ace-step-1.5',aceLanguageAuto:draft.recipeId!=='ace-step-1.5',environmentId:typeof data.environmentId==='string'?data.environmentId:state.environmentId,executionBinding:composerEnvironmentBinding(state.environments,data.environmentId||state.environmentId),writingAi:{direction:'',runIds:[],selectedRunId:''},jobIds:[],selectedJobId:'',generationUncertain:false};
      pendingAsset=snapshot;navigate('composer','music');resumeAsset();
      return true;
    }
    state.engineDrafts[state.draft.recipeId]=musicEngineSnapshot(state.draft,state.durationAuto);state.draft=restoreMusicDraft(data.settings);state.durationAuto=false;if(ace()){state.aceTempoAuto=false;state.aceLanguageAuto=false;}state.sound=restoreMusicSound(undefined,state.draft.style);state.random=false;state.writingUndo=null;
    if (data.environmentId && state.environments.some(item=>item.id===data.environmentId)) {state.environmentId=data.environmentId;state.executionBinding=composerEnvironmentBinding(state.environments,data.environmentId);}
    workSession.capture({userEdit:true});persist();navigate('composer','music');if(host){syncDraft();void refresh();}toast(tr('settingsCopied'));return true;
  }
  return {render, mount, unmount, openAsset};
}
