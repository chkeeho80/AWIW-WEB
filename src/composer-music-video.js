import { renameInPlace } from './rename-in-place.js';
import { t } from './i18n.js';
import './locales/composer-music-video.js';
import './locales/composer-music.js';
import { renderComposerWorkbar, renderSavedWorkRow, workText, workEscape, paintComposerWorkbar } from './composer-workbar.js';
import { renderComposerIconButton } from './composer-controls.js';
import { renderComposerStart } from './composer-start.js';
import { renderComposerExecution, paintComposerExecution } from './composer-execution.js';
import { newComposerEnvironment, composerEnvironmentBinding } from './composer-execution-environment.js';
import { videoStartConfigurations } from './composer-video-start-configurations.js';
import { videoModelChoices } from './composer-video-models.js';
import { samplingProfileLoras, samplingLoraMatches } from './composer-video-sampling.js';
import { requestedVideoFrameCount, videoFrameLimits } from './composer-video-duration.js';
import { modelHubTarget } from './composer-hints.js';
import { createImageEditSourcePicker } from './image-edit-source-picker.js';
import { createComposerAiSetup } from './composer-ai-setup.js';
import { analyzeSong, monoSamples, nearestDownbeat, songWaveform } from './music-video-analysis.js';
import { MUSIC_VIDEO_SUBTITLE_FONTS, normalizeMusicVideoSubtitleSettings, normalizeMusicVideoSceneSubtitleSettings, resolveMusicVideoSubtitleSettings, buildMusicVideoSubtitlePlan, musicVideoSubtitleCues, musicVideoSubtitleAt, musicVideoSubtitleStyle, musicVideoSubtitleOpacity } from './music-video-subtitles.js';
import { logicalRect, readUiScale } from './ui-geometry.js';
import { MUSIC_VIDEO_SUBTITLE_EFFECTS, MUSIC_VIDEO_SUBTITLE_EFFECT_IDS, MUSIC_VIDEO_SUBTITLE_MATERIALS, musicVideoSubtitleNeedsRaster, musicVideoSubtitleEffectFrameGeometry, prepareMusicVideoSubtitleEffectMask, renderMusicVideoSubtitleEffectFrame } from './music-video-subtitle-effects.js';

const tr = (key, values) => t('composerMusicVideo.' + key, values);
const copy = value => JSON.parse(JSON.stringify(value));
const opaque = value => typeof value === 'string' && /^[\w-]{1,160}$/.test(value);
const activeStatuses = new Set(['queued', 'running', 'planning', 'generating', 'saving', 'assembling', 'stopping', 'transcribing']);
const time = value => { const seconds = Math.max(0, Number(value) || 0); return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2,'0')}`; };
const preciseTime = value => { const seconds = Math.max(0, Number(value) || 0); return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4,'0')}`; };
const seconds = value => Number(Number(value || 0).toFixed(2));
const MIN_CUT_SECONDS = 1;
const SUBTITLE_EFFECTS = MUSIC_VIDEO_SUBTITLE_EFFECT_IDS;
const subtitleField = (value,key) => key.startsWith('effects.') ? value?.effects?.[key.slice(8)] : value?.[key];
const subtitleEffects = value => ({enter:'none',exit:'none',intensity:.65,...value?.effects});
const hasSubtitleEffects = musicVideoSubtitleNeedsRaster;
const subtitleEffectColor = effects => effects.color||MUSIC_VIDEO_SUBTITLE_EFFECTS.find(row=>row.id===(effects.enter!=='none'?effects.enter:effects.exit))?.color||'#FFFFFF';
const REFERENCE_VIEWS = ['front', 'portrait', 'profileLeft', 'profileRight', 'threeQuarterLeft', 'threeQuarterRight', 'fullBody'];
export const safeMusicVideoUrl = value => typeof value === 'string' && /^\/api\/(?:music-video|comfy|gallery)\//.test(value) && !/[\\\u0000-\u001f]/.test(value) ? value : '';
const sceneRows = work => work?.plan?.scenes || [];
const executionScene = (work,id) => (work?.execution?.scenes || []).find(item => item.id === id || item.sceneId === id);
const takes = scene => scene?.candidates || scene?.takes || [];
const selectedTake = scene => takes(scene).find(item => [item.id,item.promptId].includes(scene?.selectedCandidateId) || item.id === scene?.selectedTakeId) || scene?.selected || null;
const mediaFile = item => (item?.files || []).find(file => safeMusicVideoUrl(file.url) && (file.mimeType?.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.filename || '')));
const videoUrl = item => safeMusicVideoUrl(item?.url || item?.file?.url || mediaFile(item)?.url);
const exportsOf = work => (work?.execution?.exports || work?.exports || []).filter(item=>item.status==='complete'&&!item.deletedAt);
const exportedAsset = item => item?.assetId || item?.asset?.id || item?.assetRegistration?.assetId || '';
const exportUrl = item => { const asset = exportedAsset(item); return asset && opaque(asset) ? '/api/gallery/images/' + encodeURIComponent(asset) + '/file' : safeMusicVideoUrl(item?.url); };
const defaultPresentation = () => ({mode:'auto',act:'auto',gender:'auto',memberCount:4});
const validPresentation = value => value && typeof value==='object'&&!Array.isArray(value)
  && ['auto','performance','mixed','imagery'].includes(value.mode) && ['auto','solo','group'].includes(value.act)
  && ['auto','male','female','mixed'].includes(value.gender) && Number.isSafeInteger(value.memberCount)&&value.memberCount>=2&&value.memberCount<=20;
const validRecovery = value => value && opaque(value.workId) && Number.isSafeInteger(value.revision) && value.revision>0
  && typeof value.name==='string' && value.name.length<=160 && typeof value.concept==='string' && value.concept.length<=4000
  && value.settings && typeof value.settings==='object' && !Array.isArray(value.settings) && JSON.stringify(value.settings).length<=96000
  && (value.presentation===undefined||validPresentation(value.presentation))
  && (value.subtitles===undefined||value.subtitles&&typeof value.subtitles==='object'&&!Array.isArray(value.subtitles)&&JSON.stringify(value.subtitles).length<=2000)
  && (value.sceneSubtitles===undefined||value.sceneSubtitles&&typeof value.sceneSubtitles==='object'&&!Array.isArray(value.sceneSubtitles)&&JSON.stringify(value.sceneSubtitles).length<=64000)
  && Array.isArray(value.scenes) && value.scenes.length<=96 && value.scenes.every(row=>opaque(row.id)&&typeof row.title==='string'&&row.title.length<=160&&typeof row.prompt==='string'&&row.prompt.length<=16000);
// The kind a scene will actually be generated as: its own choice, or the
// work-wide presentation (mixed alternates by position).
export const sceneKindOf = (row, index, presentation) => row?.kind || (presentation?.mode==='mixed'?(index%2?'imagery':'performance'):presentation?.mode==='imagery'?'imagery':presentation?.mode==='performance'?'performance':'auto');
// Cut times for scenes laid out from song sections: each section is cut on
// downbeats into scenes of about `bars` bars, never longer than the model can
// render. Without sections the whole song is one section.
export function sectionCuts({sections, duration, downbeats = [], bpm = 0, bars = 4, maxSeconds = Infinity, minSeconds = 2}) {
  const parts = (sections?.length ? sections : [{label:'', start:0, end:duration}]).filter(row => row.end - row.start > 0.2);
  const barSeconds = bpm > 0 ? 240 / bpm : 2, cuts = [], titles = [];
  // The downbeat nearest the wanted time that keeps the scene inside the
  // model's length; the wanted time itself when no downbeat fits.
  const snap = (value, previous, limit = barSeconds * 0.55, fits = true, rest = () => true) => {
    let best = null, distance = limit;
    for (const beat of downbeats) { const gap = Math.abs(beat - value); if (gap <= distance && beat - previous >= 1 && (!fits || beat - previous <= maxSeconds + 1e-9) && rest(beat)) { distance = gap; best = beat; } }
    return best ?? value;
  };
  let previous = 0;
  parts.forEach((part, index) => {
    const last = index === parts.length - 1, end = last ? duration : snap(parts[index + 1].start, previous, barSeconds, false);
    if (end - previous <= 0.5) return;
    const target = Math.min(maxSeconds, Math.max(minSeconds, bars * barSeconds)), span = end - previous;
    const pieces = Math.max(1, Math.round(span / target), Math.ceil(span / maxSeconds - 1e-9));
    for (let piece = 0; piece < pieces; piece++) {
      const wanted = previous + (end - previous) / (pieces - piece), cut = piece === pieces - 1 ? end : snap(wanted, previous, barSeconds * 0.55, true, beat => end - beat <= maxSeconds * (pieces - piece - 1) + 1e-9);
      titles.push(part.label ? (pieces > 1 ? `${part.label} · ${piece + 1}` : part.label) : '');
      if (cut < duration - 0.05) cuts.push(Number(cut.toFixed(3)));
      previous = cut;
    }
  });
  const ordered = []; for (const cut of cuts) if (cut - (ordered.at(-1) ?? 0) >= 1 && duration - cut >= 1) ordered.push(cut);
  return {cuts:ordered, titles:titles.slice(0, ordered.length + 1)};
}

// Direct authoring workspace. Scenes, cuts and takes are server-owned; the
// browser estimates the beat grid and plays the song with the chosen takes.
export function createMusicVideoComposer({ escapeHtml = workEscape, icon = () => '', toast = () => {}, navigate = () => {}, fetcher = (...args) => fetch(...args), storage, pollMs = 2000 } = {}) {
  if (storage === undefined) try { storage = globalThis.localStorage; } catch { storage = null; }
  const esc = escapeHtml;
  let remembered; try { remembered = JSON.parse(storage?.getItem('awiw.composer.music-video.v1') || 'null'); } catch {}
  const state = { work:null, works:[], openIds:Array.isArray(remembered?.openIds)?remembered.openIds.filter(opaque):[], activeId:opaque(remembered?.activeId)?remembered.activeId:'', recovery:validRecovery(remembered?.recovery)?copy(remembered.recovery):null, environments:[], catalog:null, ai:null, modelId:'', creationEnvironmentId:'', sceneId:'', groupIndex:0, view:'group', exportId:'', loading:false, task:'', stopRequested:false, error:'', dirty:false, saving:false, saveError:'', conflict:false, castDirty:false, subtitlesOnlyDirty:false, suggestions:{}, notes:{}, characters:null };
  let host, controller, timer, saveTimer, savePromise, cutDrag=null, analysisKey='', analysis=null, waveform=null, epoch = 0, editVersion = 0, polling = false, frame = 0, playRange = null, songPicker, castPicker, pickerTimer, pickerRequest, pickerRevision = 0, sourceQuery = '', sourceOffset = 0, sourceItems = [], sourceTotal = 0, sourceLoading = false, sourceError = '';
  let pendingAsset = '', pendingWork = '', subtitleFonts = [], subtitleFontError = '', subtitleFontPromise = null, subtitleResize, finalSubtitleFrame=0, subtitleCueCache, subtitlePlanCache, subtitleDialog, subtitleDrag, lyricTimingDialog, lyricTimingEdit;
  let commonSubtitleDirty=false, sceneSubtitlePatches={}, effectPreviewStatus='';
  const effectMasks=new Map(),effectCanvases=new WeakMap();
  const loadedSubtitleFonts = new Set();
  const keys = {};
  const view = () => host?.ownerDocument?.defaultView || globalThis;
  const raf = callback => typeof view().requestAnimationFrame === 'function' ? view().requestAnimationFrame(callback) : setTimeout(callback, 16);
  const caf = id => { if (!id) return; if (typeof view().cancelAnimationFrame === 'function') view().cancelAnimationFrame(id); else clearTimeout(id); };
  const aiSetup=createComposerAiSetup({fetcher,toast,onClose:async()=>{if(!host)return;const own=epoch,ai=await request('/api/music-video/status');if(own!==epoch||!host)return;state.ai=ai;paint();}});
  const busy = () => Boolean(state.task || activeStatuses.has(state.work?.execution?.status) || activeStatuses.has(state.work?.execution?.run?.status));
  const recipes = () => state.catalog?.recipes || [];
  const recipe = () => state.catalog?.recipes?.find(item => item.id === state.work?.settings?.recipeId);
  const settings = () => state.work?.settings || {};
  const presentation = () => ({...defaultPresentation(),...state.work?.presentation});
  const lyrics = () => state.work?.lyrics && state.work.lyrics.sourceRevision === state.work?.source?.revision ? state.work.lyrics : null;
  const subtitleSettings = () => normalizeMusicVideoSubtitleSettings(state.work?.subtitles);
  const subtitleCues = () => {
    const lines=lyrics()?.lines,duration=state.work?.source?.duration||0;
    if(subtitleCueCache&&subtitleCueCache.lines===lines&&subtitleCueCache.duration===duration)return subtitleCueCache.cues;
    let cues=[];try{cues=musicVideoSubtitleCues({lines:lines||[],duration});}catch{}
    subtitleCueCache={lines,duration,cues};return cues;
  };
  const subtitleAvailable = () => state.work?.subtitleStatus?.available ?? subtitleCues().length>0;
  const sceneSubtitleSettings = id => resolveMusicVideoSubtitleSettings(subtitleSettings(),state.work?.sceneSubtitles?.[id]||{});
  const subtitlesRequested = () => {
    const rows=sceneRows(state.work);return rows.length?rows.some(row=>sceneSubtitleSettings(row.id).mode==='burn'):subtitleSettings().mode==='burn';
  };
  const subtitlePlan = () => {
    const lines=lyrics()?.lines||[],duration=state.work?.source?.duration||0,scenes=sceneRows(state.work),value=state.work?.subtitles,overrides=state.work?.sceneSubtitles;
    if(!subtitleDrag&&subtitlePlanCache?.lines===lines&&subtitlePlanCache.duration===duration&&subtitlePlanCache.settings===value&&subtitlePlanCache.scenes===scenes&&subtitlePlanCache.overrides===overrides)return subtitlePlanCache.plan;
    let plan={cues:[]};try{plan=buildMusicVideoSubtitlePlan({lines,duration,settings:subtitleSettings(),scenes,sceneSubtitles:subtitleDrag?.placement?{...overrides,[subtitleDrag.sceneId]:{...overrides?.[subtitleDrag.sceneId],position:'custom',placement:subtitleDrag.placement}}:overrides||{},sourceRevision:state.work?.source?.revision||'preview'});}catch{}
    if(!subtitleDrag)subtitlePlanCache={lines,duration,settings:value,scenes,overrides,plan};return plan;
  };
  const selectedExport = () => exportsOf(state.work).find(row=>row.id===state.exportId)||exportsOf(state.work).at(-1);
  const exportSubtitlesMatch = row => {
    if(commonSubtitleDirty||Object.keys(sceneSubtitlePatches).length)return false;
    const value=subtitleSettings();return !subtitlePlan().cues.length?row.subtitles?.mode!=='burn':row.subtitles?.mode==='burn'&&JSON.stringify(normalizeMusicVideoSubtitleSettings(row.subtitles.settings))===JSON.stringify(value);
  };
  const hasLyrics = () => Boolean(state.work?.source?.lyrics?.replace(/\[[^\]]*\]/g,'').trim());
  const lyricAlignmentReady = () => state.ai?.lyrics?.modelId === 'qwen3-forced-aligner-0.6b' && state.ai.lyrics.ready === true;
  const lyricAlignmentHub = () => navigate('comfy',modelHubTarget({environmentId:state.work.environmentId,bundleId:'qwen3-forced-aligner-0.6b',returnTo:'director/music-video'}));
  const maxSceneSeconds = () => { const limits=videoFrameLimits(recipe(),settings()); return limits?.max ? limits.max/(Number(settings().fps)||24) : Infinity; };
  const barSeconds = () => analysis?.bpm ? 240/analysis.bpm : 0;
  const settingsWithinLimits = () => {
    const value=settings(),limits=recipe()?.limits||{};
    for(const key of ['width','height','fps','steps','cfg']){
      const range=limits[key];if(!range)continue;const number=value[key];
      if(!Number.isFinite(number)||Number.isFinite(range.min)&&number<range.min||Number.isFinite(range.max)&&number>range.max)return false;
      if(Number.isFinite(range.step)&&range.step>0&&Math.abs((number-(range.offset||0))/range.step-Math.round((number-(range.offset||0))/range.step))>1e-8)return false;
    }
    if(Number.isFinite(limits.maxPixels)&&value.width*value.height>limits.maxPixels)return false;
    const frames=videoFrameLimits(recipe(),value);
    if(frames&&(!Number.isSafeInteger(value.frames)||value.frames<frames.min||value.frames>frames.max||(value.frames-frames.offset)%frames.step!==0))return false;
    return true;
  };
  const formValid = () => !host || [...host.querySelectorAll('[data-cmv-setting],[data-cmv-presentation]')].filter(node=>node.dataset.cmvPresentation!=='memberCount'||presentation().mode!=='imagery'&&presentation().act==='group').every(node=>node.checkValidity());
  const sceneStatus = id => { const row=executionScene(state.work,id),take=selectedTake(row); return row?.status || take?.status || 'pending'; };
  const sceneReady = id => { const row = executionScene(state.work,id), take = selectedTake(row); return row?.status === 'complete' && Boolean(videoUrl(take) || videoUrl(row)); };
  const done = () => sceneRows(state.work).filter(row => sceneReady(row.id)).length;
  const written = () => sceneRows(state.work).filter(row => row.prompt?.trim()).length;
  const allDone = () => sceneRows(state.work).length > 0 && done() === sceneRows(state.work).length;
  const ready = () => {
    const value=settings(),current=recipe(),profile=current?.samplingProfiles?.find(row=>row.id===value.samplingProfileId);
    const profileReady=!profile || profile.available!==false&&(!profile.fixedSteps||value.steps===profile.steps)&&(!profile.loraRequired||(value.loras||[]).some(row=>samplingLoraMatches(profile,row)&&profile.matchingLoras?.includes(row.name)&&row.strengthModel===1&&row.strengthClip===0&&row.phase==='both'));
    return Boolean(state.work&&current&&videoModelChoices(current,value).current.ready&&profileReady&&settingsWithinLimits()&&(value.mode!=='image'||value.sourceId)&&(value.mode!=='reference'||value.referenceSourceIds?.length));
  };
  const request = async (path, body, {method, signal=controller?.signal} = {}) => {
    const response = await fetcher(path,{signal,method:method || (body === undefined ? 'GET' : 'POST'),headers:body === undefined?{}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body === undefined?{}:{body:JSON.stringify(body)})});
    const data = await response.json();
    if(!response.ok)throw Object.assign(new Error(data.error?.message || data.error || tr('error')),{status:response.status,code:data.error?.code});
    return data;
  };
  const workPath = suffix => '/api/music-video/works/' + encodeURIComponent(state.work.id) + (suffix || '');
  const button = (action,label,{disabled=false,value='',primary=false,ai=false,small=false,mini=false,quiet=false,title=''}={}) => `<button type="button" class="button${primary?' primary':''}${ai?' cmv-ai':''}${small?' cmv-small':''}${mini?' cmv-mini':''}${quiet?' cmv-quiet':''}" data-cmv-action="${action}"${value?` data-value="${esc(value)}"`:''}${title?` title="${esc(title)}"`:''}${disabled?' disabled':''}>${esc(label)}</button>`;
  const iconButton = (action,label,name,disabled=false) => renderComposerIconButton({icon:name,label,disabled,attributes:`data-cmv-action="${action}"`,className:'composer-control-bare'});
  const field = (key,label,value,type='number',attributes='') => `<label class="field"><span>${esc(label)}</span><input data-cmv-setting="${key}" type="${type}" value="${esc(value ?? '')}" ${attributes}></label>`;
  const chip = (label,tone='mute') => `<span class="cmv-chip" data-tone="${tone}">${esc(label)}</span>`;
  const statusTone = status => ({complete:'ok',running:'info',queued:'info',stale:'warn',failed:'danger',canceled:'mute',interrupted:'warn'}[status]||'mute');
  const statusLabel = status => tr(status==='stale'?'sceneNeedsGeneration':status);
  const persist = () => { try { storage?.setItem('awiw.composer.music-video.v1',JSON.stringify({openIds:state.openIds,activeId:state.activeId,...(state.recovery?{recovery:state.recovery}:{})})); } catch {} };
  function captureRecovery() {
    if(!state.work||!state.dirty)return;
    const work=state.work,prior=state.recovery;
    state.recovery={workId:work.id,revision:state.conflict&&prior?.workId===work.id?prior.revision:work.revision,name:work.name,concept:work.concept||'',presentation:copy(presentation()),settings:copy(work.settings),subtitles:copy(subtitleSettings()),sceneSubtitles:copy(work.sceneSubtitles||{}),commonSubtitleDirty,sceneSubtitlePatches:copy(sceneSubtitlePatches),subtitlesOnlyDirty:state.subtitlesOnlyDirty,scenes:sceneRows(work).map(row=>({id:row.id,title:row.title||'',prompt:row.prompt||''}))};persist();
  }
  function recoverEdits() {
    const recovery=state.recovery,work=state.work;if(!work||recovery?.workId!==work.id)return;
    const sameRevision=work.revision===recovery.revision;
    work.name=recovery.name;work.concept=recovery.concept;work.presentation=copy(recovery.presentation||defaultPresentation());work.settings=copy(recovery.settings);if(recovery.subtitles)work.subtitles=normalizeMusicVideoSubtitleSettings(recovery.subtitles);
    if(recovery.sceneSubtitles)work.sceneSubtitles=copy(recovery.sceneSubtitles);commonSubtitleDirty=recovery.commonSubtitleDirty===true;sceneSubtitlePatches=copy(recovery.sceneSubtitlePatches||{});state.subtitlesOnlyDirty=recovery.subtitlesOnlyDirty===true;
    for(const row of recovery.scenes){const scene=sceneRows(work).find(scene=>scene.id===row.id);if(scene){scene.title=row.title;scene.prompt=row.prompt;}}
    state.dirty=true;state.conflict=!sameRevision;state.saveError=sameRevision?'':tr('stale');editVersion++;
    if(sameRevision){toast(tr('recoveredEdits'));clearTimeout(saveTimer);saveTimer=setTimeout(()=>void flush().catch(()=>{}),500);}else state.error=tr('stale');
    captureRecovery();
  }
  const updateWorkList = work => { const row = {id:work.id,name:work.name,updatedAt:work.updatedAt,source:work.source}; state.works = [row,...state.works.filter(item => item.id !== work.id)]; };
  function rememberWork(work) { state.work={...work,presentation:{...defaultPresentation(),...work.presentation}}; state.activeId=work.id;if(!state.openIds.includes(work.id))state.openIds.push(work.id);updateWorkList(work);persist(); }
  function resetView() { for(const key of Object.keys(keys))delete keys[key]; cutDrag=null;subtitleDrag=null;clearEffectMasks();commonSubtitleDirty=false;sceneSubtitlePatches={};closeDialog(subtitleDialog);subtitleDialog=null;closeDialog(lyricTimingDialog);lyricTimingDialog=null;lyricTimingEdit=null; analysisKey=''; analysis=null; waveform=null; stopPlayback(); }

  // ---- Song structure -----------------------------------------------------
  // Groups shown in the centre: the song's lyric sections when they are known,
  // otherwise runs of six scenes.
  function groups() {
    const rows=sceneRows(state.work),found=lyrics()?.sections;
    if(found?.length){
      const result=found.map(section=>({label:section.label,start:section.start,end:section.end,scenes:rows.filter(row=>{const middle=(row.start+row.end)/2;return middle>=section.start&&middle<section.end;})})).filter(group=>group.scenes.length);
      const placed=new Set(result.flatMap(group=>group.scenes.map(row=>row.id))),rest=rows.filter(row=>!placed.has(row.id));
      if(rest.length)result.push({label:tr('otherScenes'),start:rest[0].start,end:rest.at(-1).end,scenes:rest});
      return result.sort((a,b)=>a.start-b.start);
    }
    const result=[];for(let index=0;index<rows.length;index+=6){const chunk=rows.slice(index,index+6);result.push({label:tr('scenesRange',{from:index+1,to:index+chunk.length}),start:chunk[0].start,end:chunk.at(-1).end,scenes:chunk});}
    return result;
  }
  const groupOf = id => Math.max(0,groups().findIndex(group=>group.scenes.some(row=>row.id===id)));
  const sceneIndex = id => sceneRows(state.work).findIndex(row=>row.id===id);
  const sceneLyrics = row => (lyrics()?.lines||[]).filter(line=>line.start>=row.start-0.3&&line.start<row.end-0.3||line.start<row.start-0.3&&line.end>row.start+1);
  const barsIn = row => { const seconds=barSeconds(); return seconds?Math.max(1,Math.round((row.end-row.start)/seconds)):0; };
  const sectionOf = row => (lyrics()?.sections||[]).find(section=>(row.start+row.end)/2>=section.start&&(row.start+row.end)/2<section.end)?.label||'';

  // ---- Markup -------------------------------------------------------------
  function markup() {
    return `<section class="cmv-workspace cmv-v3"><div data-cmv-toolbar></div><header class="studio-heading cmv-studio-heading"><div><h1>${esc(tr('title'))}</h1><span class="studio-kicker">${esc(tr('kicker'))}</span></div><p>${esc(tr('help'))}</p></header><div data-cmv-start></div><div class="cmv-scroll" hidden>`
      +`<section class="cmv-card cmv-timeline"><div class="cmv-tl-top"><div class="cmv-tl-head" data-cmv-tl-head></div><div class="cmv-tl-tools" data-cmv-tl-actions></div><span class="cmv-help" tabindex="0" title="${esc(tr('cutHelp'))}" aria-label="${esc(tr('cutHelp'))}">?</span></div><div class="cmv-tl-grid" data-cmv-tl-grid><span class="cmv-tl-label">${esc(tr('rowSections'))}</span><div class="cmv-track cmv-track-sections" data-cmv-sections></div><span class="cmv-tl-label">${esc(tr('rowSong'))}</span><div class="cmv-track cmv-track-wave" data-cmv-wave></div><span class="cmv-tl-label">${esc(tr('rowBars'))}</span><div class="cmv-track cmv-track-bars" data-cmv-bars></div><span class="cmv-tl-label">${esc(tr('rowScenes'))}</span><div class="cmv-track cmv-track-scenes" data-cmv-cutbar></div><span class="cmv-tl-label">${esc(tr('rowLyrics'))}</span><div class="cmv-track cmv-track-lyrics" data-cmv-lyrics></div><i class="cmv-playhead" data-cmv-playhead aria-hidden="true"></i></div><audio data-cmv-audio preload="auto" hidden></audio></section>`
      +`<div class="cmv-columns"><aside class="cmv-column cmv-left"><section class="cmv-card" data-cmv-steps></section><section class="cmv-card" data-cmv-caption-summary></section><section class="cmv-card" data-cmv-cast></section><section class="cmv-card"><div class="cmv-heading"><h2>${esc(tr('concept'))}</h2></div><label class="field"><span class="sr-only">${esc(tr('concept'))}</span><textarea data-cmv-concept rows="3" maxlength="4000" placeholder="${esc(tr('conceptPlaceholder'))}"></textarea></label><div data-cmv-presentation-slot></div><div class="cmv-actions" data-cmv-ai-actions></div><details class="cmv-ai-details"><summary>${esc(tr('aiModel'))}</summary><label class="field"><span class="sr-only">${esc(tr('aiModel'))}</span><select data-cmv-ai-model></select></label>${button('ai-setup',tr('aiSetup'),{small:true})}</details></section><section class="cmv-card"><div class="cmv-heading"><h2>${esc(tr('generation'))}</h2>${iconButton('refresh',tr('refresh'),'action-refresh')}</div><div data-cmv-settings></div></section></aside>`
      +`<section class="cmv-column cmv-center"><div class="cmv-center-head" data-cmv-center-head></div><div class="cmv-cards" data-cmv-cards></div><div class="cmv-final" data-cmv-final hidden></div><section class="cmv-preview" data-cmv-preview><div class="cmv-preview-frame"><div class="cmv-preview-stage"><video data-cmv-preview-video muted playsinline preload="auto"></video><p class="cmv-preview-empty" data-cmv-preview-empty></p><span class="cmv-preview-tag" data-cmv-preview-tag></span><p class="cmv-subtitle" data-cmv-subtitle data-cmv-caption-drag></p></div><div class="cmv-preview-bar"><button type="button" class="button cmv-small" data-cmv-action="toggle-play" data-cmv-play-button>${esc(tr('play'))}</button><span class="cmv-mono" data-cmv-preview-time>0:00</span><div class="cmv-preview-progress" data-cmv-preview-progress><i></i></div><span class="cmv-mono" data-cmv-preview-end>0:00</span>${button('preview-prev',tr('previousScene'),{small:true,quiet:true})}${button('preview-next',tr('nextScene'),{small:true,quiet:true})}</div></div></section></section>`
      +`<aside class="cmv-column cmv-right" data-cmv-inspector></aside></div></div><p class="cmv-error" data-cmv-error role="alert" hidden></p>${renderComposerExecution({label:tr('generate'),actions:button('stop',tr('stop'))+button('preview-all',tr('previewAll'))+button('generate-remaining',tr('generateRemaining'))+button('save-film',tr('save'),{primary:true})})}<div data-cmv-dialogs></div></section>`;
  }
  const once = (name,key,render) => { if(keys[name]===key)return false; keys[name]=key; render(); return true; };
  const pct = value => `${(Math.max(0,value)/(state.work.source.duration||1)*100).toFixed(4)}%`;

  function paintTimelineHead() {
    const source=state.work.source,found=lyrics(),job=state.work.operation?.status==='transcribing'?state.work.operation:null;
    const key=JSON.stringify([source.name,source.duration,analysis?.bpm,analysis?.downbeats?.length,found?.createdAt,found?.coverage,job?.progress,busy(),hasLyrics(),playing(),state.ai?.lyrics]);
    once('head',key,()=>{
      const lyricChip=found?chip(tr('lyricsFound',{lines:found.lines.length,sections:found.sections.length}),'ok'):job?chip(tr('lyricsFinding',{done:job.progress?.completed||0,total:job.progress?.total||'…'}),'info'):hasLyrics()?chip(tr('lyricsNotFound'),'warn'):chip(tr('instrumental'),'mute');
      host.querySelector('[data-cmv-tl-head]').innerHTML=`<button type="button" class="cmv-play" data-cmv-action="toggle-song" aria-label="${esc(tr(playing()?'pause':'play'))}">${playing()?'❚❚':'▶'}</button><div class="cmv-song"><strong>${esc(source.name||source.assetId)}</strong><span class="cmv-muted">${esc([time(source.duration),analysis?tr('analysisBpm',{bpm:Math.round(analysis.bpm*10)/10}):'',source.settings?.recipeId||''].filter(Boolean).join(' · '))}</span></div>${analysis?chip(tr('barsFound',{bars:analysis.downbeats.length}),'ok'):chip(tr('analyzing'),'mute')}${lyricChip}${hasLyrics()&&!job?button(lyricAlignmentReady()?'find-lyrics':'prepare-lyrics',tr(lyricAlignmentReady()?(found?'findLyricsAgain':'findLyrics'):'prepareLyricAlignment'),{mini:true,quiet:Boolean(found),disabled:busy(),title:lyricAlignmentReady()?tr('findLyricsAligned'):state.ai?.lyrics?.reason||tr('lyricAlignmentRequired')}):''}<div class="cmv-legend"><span data-kind="performance">${esc(tr('kind_performance'))}</span><span data-kind="imagery">${esc(tr('kind_imagery'))}</span><span>♪ ${esc(tr('lipSyncShort'))}</span><strong class="cmv-mono" data-cmv-clock>0:00 / ${esc(time(source.duration))}</strong></div>`;
    });
  }
  function paintTracks() {
    const rows=sceneRows(state.work),found=lyrics(),total=state.work.source.duration||1,selectedGroup=groups()[state.groupIndex];
    once('sections',JSON.stringify([found?.sections,state.groupIndex,state.view,rows.length]),()=>{
      const list=found?.sections||[];
      host.querySelector('[data-cmv-sections]').innerHTML=list.length?list.map((section,index)=>`<button type="button" class="cmv-section${selectedGroup&&state.view==='group'&&Math.abs(selectedGroup.start-section.start)<0.01?' is-selected':''}" data-cmv-action="select-section" data-value="${index}" style="left:${pct(section.start)};width:${pct(section.end-section.start)}" title="${esc(section.label+' · '+time(section.start)+'–'+time(section.end))}">${esc(section.label)}</button>`).join(''):`<span class="cmv-track-empty">${esc(tr(hasLyrics()?'sectionsEmpty':'sectionsInstrumental'))}</span>`;
    });
    once('wave',JSON.stringify([waveform?.length,selectedGroup?.start,selectedGroup?.end,state.view]),()=>{
      host.querySelector('[data-cmv-wave]').innerHTML=waveform?waveform.map((value,index)=>{const at=(index+0.5)/waveform.length*total,on=state.view==='group'&&selectedGroup&&at>=selectedGroup.start&&at<selectedGroup.end;return `<i style="height:${Math.max(6,Math.round(value*100))}%"${on?' class="is-on"':''}></i>`;}).join(''):`<span class="cmv-track-empty">${esc(tr('analyzing'))}</span>`;
    });
    once('bars',JSON.stringify([analysis?.downbeats?.length,total]),()=>{host.querySelector('[data-cmv-bars]').innerHTML=(analysis?.downbeats||[]).map(at=>`<i style="left:${pct(at)}"></i>`).join('');});
    const locked=busy()||rows.length<2,pres=presentation();
    if(!cutDrag)once('scenes',JSON.stringify([rows.map(row=>[row.id,row.kind,row.lipSync,row.prompt?1:0]),state.sceneId,locked,pres.mode,(state.work.execution?.scenes||[]).map(row=>row.status)]),()=>{
      host.querySelector('[data-cmv-cutbar]').innerHTML=rows.length?rows.map((row,index)=>`<button type="button" class="cmv-block${row.id===state.sceneId?' is-selected':''}" data-kind="${esc(sceneKindOf(row,index,pres))}" data-status="${esc(sceneStatus(row.id))}"${row.prompt?.trim()?'':' data-empty="true"'} data-cmv-cut-seg="${index}" data-cmv-action="select-scene" data-value="${esc(row.id)}"><span>${index+1}</span>${row.lipSync?'<em>♪</em>':''}</button>`).join('')
        +rows.slice(0,-1).map((row,index)=>`<span class="cmv-cut-handle" role="slider" tabindex="${locked?-1:0}" data-cmv-cut="${index}" aria-label="${esc(tr('cutHandle',{left:index+1,right:index+2}))}" aria-valuemin="0" aria-valuemax="${seconds(total)}"${locked?' aria-disabled="true"':''}></span>`).join('')
        :`<span class="cmv-track-empty">${esc(tr('scenesEmptyTrack'))}</span>`;
    });
    once('lyrics',JSON.stringify([found?.lines,selectedGroup?.start,state.view]),()=>{
      const lines=found?.lines||[];
      host.querySelector('[data-cmv-lyrics]').innerHTML=lines.map((line,index)=>{const next=lines[index+1]?.start??total,width=Math.max(0.5,Math.min(next,line.start+10)-line.start),inside=state.view!=='group'||!selectedGroup||line.start>=selectedGroup.start-0.3&&line.start<selectedGroup.end;
        return inside?`<span class="cmv-lyric${line.estimated?' is-estimated':''}" data-cmv-lyric="${index}" style="left:${pct(line.start)};width:${pct(width)}" title="${esc(time(line.start)+' · '+line.text)}">${esc(line.text)}</span>`:`<span class="cmv-lyric-dot" style="left:${pct(line.start)}" title="${esc(time(line.start)+' · '+line.text)}"></span>`;}).join('');
    });
    paintCutPositions();
    once('tl-actions',JSON.stringify([busy(),rows.length,Boolean(analysis),Boolean(found)]),()=>{
      host.querySelector('[data-cmv-tl-actions]').innerHTML=button('snap-cuts',tr('snapToBars'),{mini:true,disabled:!analysis||busy()||rows.length<2})+button('split-at-playhead',tr('splitAtPlayhead'),{mini:true,disabled:busy()||!rows.length})+button('layout-open',tr(found?'layoutFromSections':'layoutFromBars'),{mini:true,disabled:busy()});
    });
  }
  function paintCutPositions() {
    const slot=host.querySelector('[data-cmv-cutbar]'),rows=sceneRows(state.work);
    for(const node of slot.querySelectorAll('[data-cmv-cut-seg]')){const row=rows[+node.dataset.cmvCutSeg];if(!row)continue;node.style.left=pct(row.start);node.style.width=pct(row.end-row.start);node.title=`${row.title||tr('scene',{number:+node.dataset.cmvCutSeg+1})} · ${preciseTime(row.start)}–${preciseTime(row.end)}`;}
    for(const node of slot.querySelectorAll('[data-cmv-cut]')){const row=rows[+node.dataset.cmvCut];if(!row)continue;node.style.left=pct(row.end);node.setAttribute('aria-valuenow',String(seconds(row.end)));node.setAttribute('aria-valuetext',time(row.end));}
    const selected=rows.find(row=>row.id===state.sceneId);
    const timing=host.querySelector('[data-cmv-inspector-timing]');if(timing&&selected)timing.textContent=sceneMeta(selected);
    const length=host.querySelector('[data-cmv-scene-length]');if(length&&selected&&length!==host.ownerDocument.activeElement)length.value=String(seconds(selected.end-selected.start));
  }
  const sceneMeta = row => [sectionOf(row),`${preciseTime(row.start)} – ${preciseTime(row.end)}`,barsIn(row)?tr('barsCount',{bars:barsIn(row)}):'',tr('secondsValue',{seconds:seconds(row.end-row.start)})].filter(Boolean).join(' · ');

  // ---- Left column --------------------------------------------------------
  function paintSteps() {
    const rows=sceneRows(state.work),found=lyrics(),cast=state.work.cast,saved=exportsOf(state.work).some(row=>row.current&&row.saveStatus==='saved'),pres=presentation();
    const castDone=Boolean(cast)||pres.mode==='imagery'||Boolean(settings().referenceSourceIds?.length)||settings().mode==='image';
    const steps=[
      {done:Boolean(found)||!hasLyrics(),label:tr('stepLyrics'),detail:found?tr('sectionsCount',{count:found.sections.length}):hasLyrics()?lyricAlignmentReady()?'':tr('prepareLyricAlignment'):tr('instrumentalShort'),action:hasLyrics()&&!found?lyricAlignmentReady()?'find-lyrics':'prepare-lyrics':''},
      {done:castDone,label:tr('stepCast'),detail:cast?.name||(pres.mode==='imagery'?tr('noCastNeeded'):''),action:castDone?'':'cast-open'},
      {done:rows.length>0,label:tr('stepLayout'),detail:rows.length?tr('scenesCount',{count:rows.length}):'',action:rows.length?'':'layout-open'},
      {done:rows.length>0&&written()===rows.length,label:tr('stepWrite'),detail:rows.length?`${written()} / ${rows.length}`:'',action:rows.length&&written()<rows.length?'write-empty':''},
      {done:allDone(),label:tr('stepGenerate'),detail:rows.length?`${done()} / ${rows.length}`:'',action:rows.length&&!allDone()?'generate-remaining':''},
      {done:saved,label:tr('stepSave'),detail:saved?tr('savedShort'):allDone()?tr('readyShort'):'',action:allDone()&&!saved?'save-film':''},
    ],current=steps.findIndex(step=>!step.done);
    once('steps',JSON.stringify([steps,current,busy()]),()=>{
      host.querySelector('[data-cmv-steps]').innerHTML=`<div class="cmv-heading"><h2>${esc(tr('stepsTitle'))}</h2><span class="cmv-muted">${steps.filter(step=>step.done).length} / ${steps.length}</span></div><ol class="cmv-steps">${steps.map((step,index)=>`<li class="${step.done?'is-done':index===current?'is-current':''}"><i>${step.done?'✓':index+1}</i><span>${esc(step.label)}</span><small>${esc(step.detail)}</small>${index===current&&step.action?button(step.action,tr('stepGo'),{small:true,disabled:busy()}):''}</li>`).join('')}</ol>`;
    });
  }
  function paintCast() {
    const cast=state.work.cast,refs=settings().referenceSourceIds||[],environment=state.work.environmentId;
    once('cast',JSON.stringify([cast,refs,settings().mode,busy(),presentation().mode]),()=>{
      const thumb=row=>`<figure><img loading="lazy" src="/api/gallery/images/${encodeURIComponent(row.assetId)}/thumbnail" alt=""><figcaption>${esc(REFERENCE_VIEWS.includes(row.view)?tr('view_'+row.view):row.view)}</figcaption></figure>`;
      host.querySelector('[data-cmv-cast]').innerHTML=`<div class="cmv-heading"><h2>${esc(tr('cast'))}</h2>${cast?button('cast-open',tr('changeCast'),{small:true,quiet:true,disabled:busy()}):''}</div>`
        +(cast?`<div class="cmv-cast"><img class="cmv-avatar" src="/api/gallery/images/${encodeURIComponent(cast.references[0]?.assetId||'')}/thumbnail" alt=""><div><strong>${esc(cast.name)}</strong><span class="cmv-muted">${esc(tr('castPictures',{count:cast.references.length}))}</span></div>${chip(tr('linked'),'ok')}</div><div class="cmv-refs">${cast.references.map(thumb).join('')}</div>${button('cast-clear',tr('unlinkCast'),{small:true,quiet:true,disabled:busy()})}`
          :refs.length?`<p class="cmv-muted">${esc(tr('legacyReferences',{count:refs.length}))}</p><div class="cmv-refs">${refs.filter(opaque).map(id=>`<figure><img loading="lazy" src="/api/comfy/environments/${encodeURIComponent(environment)}/video/sources/${encodeURIComponent(id)}/file" alt=""></figure>`).join('')}</div>${button('cast-open',tr('chooseCharacter'),{small:true,disabled:busy()})}`
          :`<p class="cmv-muted">${esc(tr(presentation().mode==='imagery'?'castImageryHelp':'castHelp'))}</p>${button('cast-open',tr('chooseCharacter'),{disabled:busy()})}`);
    });
  }
  function presentationMarkup() {
    const select=(key,label,values)=>`<label class="field"><span>${esc(tr(label))}</span><select data-cmv-presentation="${key}">${values.map(value=>`<option value="${value}">${esc(tr(key+'_'+value))}</option>`).join('')}</select></label>`;
    return `<div class="cmv-presentation">${select('mode','videoTreatment',['auto','performance','mixed','imagery'])}<div class="cmv-two" data-cmv-performer-options>${select('act','performerAct',['auto','solo','group'])}${select('gender','performerGender',['auto','male','female','mixed'])}<label class="field" data-cmv-member-count><span>${esc(tr('memberCount'))}</span><input type="number" data-cmv-presentation="memberCount" min="2" max="20" step="1" required></label><p class="cmv-muted" data-cmv-solo-count>${esc(tr('soloCount'))}</p></div></div>`;
  }
  function paintPresentation() {
    const value=presentation();
    for(const node of host.querySelectorAll('[data-cmv-presentation]')){const key=node.dataset.cmvPresentation;if(node!==host.ownerDocument.activeElement&&String(node.value)!==String(value[key]))node.value=value[key];}
    host.querySelector('[data-cmv-performer-options]').hidden=value.mode==='imagery';
    host.querySelector('[data-cmv-member-count]').hidden=value.act!=='group';
    host.querySelector('[data-cmv-solo-count]').hidden=value.act!=='solo';
    const rows=sceneRows(state.work);
    once('ai-actions',JSON.stringify([rows.length,written(),busy(),ready(),state.task]),()=>{
      host.querySelector('[data-cmv-ai-actions]').innerHTML=rows.length
        ?button('write-empty',tr(written()<rows.length?'writeEmpty':'writeAllAgain'),{ai:true,disabled:busy()||!ready()})
        :button('generate',tr('aiDoAll'),{ai:true,disabled:busy()||!ready()||!formValid(),title:tr('aiDoAllHelp')});
    });
  }
  function settingsMarkup() {
    const value=settings(), current=recipe(),available=recipes(),profiles=current?.samplingProfiles || [], limits=videoFrameLimits(current,value), target=seconds((value.frames || 1)/(value.fps || 24));
    const selectedProfile=profiles.find(item=>item.id===value.samplingProfileId);
    const modes=(current?.modes || ['text']).filter(mode=>['text','image','reference'].includes(mode));
    const imageNeeded=value.mode==='image';
    const refs=[value.sourceId].filter(Boolean);
    const option=(id,name,selected)=>`<option value="${esc(id)}"${id===selected?' selected':''}>${esc(name)}</option>`;
    const nativeRange=(key,{forceReadOnly=false}={})=>{
      const range=current?.limits?.[key]||{},step=Number.isFinite(range.step)?range.step:key==='cfg'?'any':1;
      return `${Number.isFinite(range.min)?`min="${range.min}" `:''}${Number.isFinite(range.max)?`max="${range.max}" `:''}step="${step}" required${forceReadOnly||Number.isFinite(range.min)&&range.min===range.max?' readonly':''}`;
    };
    const imageMarkup=imageNeeded?`<div class="cmv-actions">${button('image',tr('chooseImage'),{small:true})}${refs.length?button('remove-image',tr('removeImage'),{small:true}):''}</div>${refs.length?`<div class="cmv-refs">${refs.filter(opaque).map(id=>`<figure><img loading="lazy" src="/api/comfy/environments/${encodeURIComponent(state.work.environmentId)}/video/sources/${encodeURIComponent(id)}/file" alt=""></figure>`).join('')}</div>`:''}`:'';
    const summary=current?`${current.name||current.id} · ${value.width}×${value.height} · ${value.fps}fps${limits?` · ${tr('maxSceneSeconds',{seconds:Math.floor(limits.max/value.fps*10)/10})}`:''}`:tr('model');
    return `<div class="cmv-model"><strong>${esc(summary)}</strong><span class="cmv-muted">${esc(state.environments.find(row=>row.id===state.work.environmentId)?.name||state.work.environmentId)}</span></div>
      ${value.mode==='reference'&&!value.referenceSourceIds?.length?`<p class="cmv-muted">${esc(tr('referenceNeeded'))}</p>`:imageNeeded&&!refs.length?`<p class="cmv-muted">${esc(tr('startImageNeeded'))}</p>`:!ready()?`<p class="cmv-muted">${esc(tr('missingModel'))}</p>`:''}
      <details><summary>${esc(tr('settings'))}</summary><div class="cmv-settings-body">
      <label class="field"><span>${esc(tr('model'))}</span><select data-cmv-recipe>${!value.recipeId?option('',tr('model'),''):''}${available.map(row=>option(row.id,row.name || row.id,value.recipeId)).join('')}${value.recipeId&&!available.some(row=>row.id===value.recipeId)?option(value.recipeId,value.recipeId,value.recipeId):''}</select></label>
      ${profiles.length?`<label class="field"><span>${esc(tr('profile'))}</span><select data-cmv-profile>${profiles.map(row=>`<option value="${esc(row.id)}"${row.id===value.samplingProfileId?' selected':''}${row.available===false?' disabled':''}>${esc(row.name || row.id)}</option>`).join('')}</select></label>`:''}
      ${modes.length>1?`<label class="field"><span>${esc(tr('inputMode'))}</span><select data-cmv-setting="mode">${modes.map(mode=>option(mode,tr('mode_'+mode),value.mode)).join('')}</select></label>`:''}
      ${imageMarkup}<div class="cmv-actions">${button('hub',tr('findModels'),{small:true})}</div>
      ${field('sceneSeconds',tr('sceneSeconds'),target,'number',`min="${limits?seconds(limits.min/value.fps):.1}" max="${limits?seconds(limits.max/value.fps):60}" step="0.01" required`)}
      <div class="cmv-two">
        ${field('width',tr('width'),value.width,'number',nativeRange('width'))}
        ${field('height',tr('height'),value.height,'number',nativeRange('height'))}
        ${field('fps',tr('fps'),value.fps,'number',nativeRange('fps'))}
        ${field('steps',tr('steps'),value.steps,'number',nativeRange('steps',{forceReadOnly:selectedProfile?.fixedSteps}))}
        ${field('cfg',tr('cfg'),value.cfg,'number',nativeRange('cfg'))}
      </div><p class="cmv-muted">${esc(tr('randomSeeds'))}</p>
      <label class="field"><span>${esc(tr('memoryMode'))}</span><select data-cmv-setting="memoryMode">${['balanced','conservative'].map(mode=>option(mode,tr(mode),value.memoryMode)).join('')}</select></label>
      ${field('outputFolder',tr('sceneOutputFolder'),value.output?.folder || 'AWIW/MusicVideo','text','maxlength="180"')}</div></details>`;
  }
  function paintSettings() {
    const key=JSON.stringify([state.work.environmentId,settings(),state.catalog,state.environments]),slot=host.querySelector('[data-cmv-settings]'),active=host.ownerDocument.activeElement,inside=slot.contains(active);
    if(keys.settings===key||inside&&active.tagName!=='SELECT')return;
    const focus=inside?['data-cmv-recipe','data-cmv-profile','data-cmv-setting'].find(name=>active.hasAttribute(name)):null,focusValue=focus?active.getAttribute(focus):null;
    const open=slot.querySelector('details')?.open;slot.innerHTML=settingsMarkup();if(open)slot.querySelector('details').open=true;keys.settings=key;
    if(focus)[...slot.querySelectorAll(`[${focus}]`)].find(node=>node.getAttribute(focus)===focusValue)?.focus({preventScroll:true});
  }

  // ---- Centre -------------------------------------------------------------
  function cardMarkup(row) {
    const index=sceneIndex(row.id),execution=executionScene(state.work,row.id),take=selectedTake(execution),url=videoUrl(take)||videoUrl(execution),status=sceneStatus(row.id),kind=sceneKindOf(row,index,presentation());
    const line=sceneLyrics(row)[0]?.text,empty=!row.prompt?.trim();
    return `<article class="cmv-scene-card${row.id===state.sceneId?' is-selected':''}" data-cmv-scene="${esc(row.id)}"><button type="button" class="cmv-scene-hit" data-cmv-action="select-scene" data-value="${esc(row.id)}" aria-label="${esc(row.title||tr('scene',{number:index+1}))}"></button><div class="cmv-thumb">${url&&status!=='stale'?`<video muted preload="metadata" playsinline src="${esc(url)}#t=1.5"></video>`:url?`<video muted preload="metadata" playsinline src="${esc(url)}#t=1.5" class="is-stale"></video>`:`<span class="cmv-thumb-empty">${esc(empty?tr('needsPrompt'):statusLabel(status))}</span>`}<span class="cmv-thumb-number">${index+1}</span>${row.lipSync?`<span class="cmv-thumb-lip">♪ ${esc(tr('lipSyncShort'))}</span>`:''}</div><div class="cmv-card-title"><strong>${esc(row.title||tr('scene',{number:index+1}))}</strong><span class="cmv-chip" data-kind="${esc(kind)}">${esc(tr('kind_'+kind))}</span></div><p class="cmv-card-lyric">${esc(line?`“${line}”`:tr(lyrics()?'noLyricLine':'noLyricsYet'))}</p><div class="cmv-card-foot"><span class="cmv-muted">${esc([`${time(row.start)}–${time(row.end)}`,barsIn(row)?tr('barsCount',{bars:barsIn(row)}):'',tr('secondsValue',{seconds:seconds(row.end-row.start)})].filter(Boolean).join(' · '))}</span>${empty?chip(tr('needsPrompt'),'warn'):chip(statusLabel(status),statusTone(status))}</div></article>`;
  }
  function paintCenter() {
    const list=groups(),rows=sceneRows(state.work),finals=exportsOf(state.work);
    if(state.groupIndex>=list.length)state.groupIndex=Math.max(0,list.length-1);
    const group=list[state.groupIndex];
    once('center-head',JSON.stringify([state.view,group?.label,group?.scenes.map(row=>row.id),list.length,rows.length,finals.length]),()=>{
      const first=group?sceneIndex(group.scenes[0].id)+1:0,last=group?sceneIndex(group.scenes.at(-1).id)+1:0;
      const title=state.view==='final'?tr('finalTitle'):state.view==='all'?tr('allScenes',{count:rows.length}):group?`${group.label} · ${tr('scenesRangeShort',{from:first,to:last})}`:tr('noScenesTitle');
      host.querySelector('[data-cmv-center-head]').innerHTML=`<h2>${esc(title)}</h2>${state.view==='group'&&list.length>1?button('group-prev',tr('previousSection'),{small:true,quiet:true,disabled:state.groupIndex<=0})+button('group-next',tr('nextSection'),{small:true,quiet:true,disabled:state.groupIndex>=list.length-1}):''}<div class="cmv-tabs" role="tablist">${['group','all','final'].map(view=>`<button type="button" role="tab" aria-selected="${state.view===view}" class="${state.view===view?'is-selected':''}" data-cmv-action="view" data-value="${view}">${esc(view==='group'?tr('tabSection'):view==='all'?tr('tabAll',{count:rows.length}):tr('tabFinal',{count:finals.length}))}</button>`).join('')}</div>`;
    });
    const cards=host.querySelector('[data-cmv-cards]'),final=host.querySelector('[data-cmv-final]'),preview=host.querySelector('[data-cmv-preview]');
    cards.hidden=state.view==='final';final.hidden=state.view!=='final';preview.hidden=state.view==='final'||!rows.length;
    const shown=state.view==='all'?rows:group?.scenes||[];
    once('cards',JSON.stringify([state.view,shown.map(row=>[row.id,row.title,row.kind,row.lipSync,row.prompt?.trim()?1:0,row.start,row.end]),state.sceneId,(state.work.execution?.scenes||[]).filter(row=>shown.some(item=>item.id===row.id)).map(row=>[row.status,row.promptId]),Boolean(lyrics()),presentation().mode,analysis?.bpm]),()=>{
      cards.dataset.view=state.view;
      raf(revealCard);cards.innerHTML=shown.length?shown.map(cardMarkup).join(''):`<div class="cmv-empty-state"><strong>${esc(tr('noScenesTitle'))}</strong><p class="cmv-muted">${esc(tr('noScenesHelp'))}</p><div class="cmv-actions">${button('layout-open',tr(lyrics()?'layoutFromSections':'layoutFromBars'),{primary:true,disabled:busy()||!ready()})}${button('generate',tr('aiDoAll'),{ai:true,disabled:busy()||!ready()||!formValid()})}</div></div>`;
    });
    if(state.view==='final'){
      const selected=selectedExport(),url=exportUrl(selected);
      if(!final.dataset.cmvFinalLayout){
        final.dataset.cmvFinalLayout='1';final.innerHTML='<div class="cmv-final-player"></div><p class="cmv-muted cmv-caption-preview-note" data-cmv-caption-preview-note></p><div class="cmv-final-list"></div><div class="cmv-final-actions"></div><p class="cmv-muted" data-cmv-final-empty></p>';
        delete keys['final-player'];delete keys['final-list'];
      }
      once('final-player',JSON.stringify([selected?.id,url]),()=>{
        const player=final.querySelector('.cmv-final-player');player.hidden=!url;
        player.innerHTML=url?`<video data-cmv-final-video controls preload="metadata" playsinline src="${esc(url)}"></video><div class="cmv-caption-surface" data-cmv-final-caption-surface><p class="cmv-subtitle" data-cmv-final-subtitle data-cmv-caption-drag></p></div>`:'';
        subtitleResize?.observe(player);
      });
      once('final-list',JSON.stringify([finals,selected?.id]),()=>{
        final.querySelector('.cmv-final-list').innerHTML=finals.slice().reverse().map(row=>`<button type="button" class="cmv-final-row${row.id===selected?.id?' is-selected':''}" data-cmv-action="select-export" data-value="${esc(row.id)}"><strong>${esc(row.name||row.filename||tr('final'))}</strong><small>${esc([row.createdAt?new Date(row.createdAt).toLocaleString():'',row.current?tr('finalCurrent'):tr('finalOlder'),tr(row.subtitles?.mode==='burn'?'subtitleBurned':'subtitleOriginal')].filter(Boolean).join(' · '))}</small></button>`).join('');
        final.querySelector('.cmv-final-actions').innerHTML=`${exportedAsset(selected)?button('video-asset',tr('showVideo'),{value:exportedAsset(selected),small:true}):''}${typeof selected?.outputPath==='string'?`<p class="cmv-muted cmv-path">${esc(selected.outputPath)}</p>`:''}`;
      });
      const empty=final.querySelector('[data-cmv-final-empty]');empty.hidden=Boolean(finals.length);empty.textContent=tr('noFinal');
    }
    syncFinalSubtitles();
    paintPreviewChrome();
    // A still preview shows the frame under the playhead once takes exist.
    if(!playing())once('preview-still',JSON.stringify([state.sceneId,(state.work.execution?.scenes||[]).map(row=>row.promptId)]),()=>raf(syncPreview));
  }

  // ---- Inspector ----------------------------------------------------------
  function subtitleResetButton(key,sceneId,disabled=false) {
    return `<button type="button" class="cmv-caption-reset" data-cmv-action="subtitle-field-reset" data-value="${esc(key)}" data-scene="${esc(sceneId)}" title="${esc(tr(sceneId?'subtitleUseCommon':'subtitleEffectColorAuto'))}" aria-label="${esc(tr(sceneId?'subtitleUseCommon':'subtitleEffectColorAuto'))}"${disabled?' disabled':''}>${icon('undo-2')}</button>`;
  }
  function subtitlesMarkup({sceneId='',downloads=false}={}) {
    const individual=Boolean(sceneId),patch=state.work?.sceneSubtitles?.[sceneId]||{},value=individual?sceneSubtitleSettings(sceneId):subtitleSettings(),available=subtitleAvailable(),reason=state.work?.subtitleStatus?.reason;
    const unavailable=state.work?.lyrics&&!lyrics()||reason==='stale-timing'?tr('subtitleStale'):tr('subtitleMissing'),own=key=>key.startsWith('effects.')?Object.hasOwn(patch.effects||{},key.slice(8)):Object.hasOwn(patch,key),effects=subtitleEffects(value),hasEffects=effects.enter!=='none'||effects.exit!=='none',canEffectPreview=subtitlePlan().cues.some(row=>(!individual||row.sceneId===sceneId)&&hasSubtitleEffects(row.settings)),controlsDisabled=busy()||individual&&value.mode==='off';
    const reset=key=>individual&&own(key)?subtitleResetButton(key,sceneId,busy()):'';
    const heading=(key,label)=>`<span class="cmv-caption-field-label">${esc(label)}${reset(key)}</span>`;
    const select=(key,label,choices)=>`<label class="field cmv-caption-inline">${heading(key,label)}<select aria-label="${esc(label)}" data-cmv-caption="${key}"${controlsDisabled?' disabled':''}>${individual?`<option value="inherit"${!own(key)?' selected':''}>${esc(tr('subtitleCommon'))}</option>`:''}${choices.map(([id,name])=>`<option value="${esc(id)}"${(!individual||own(key))&&(key.startsWith('effects.')?effects[key.slice(8)]:key==='material'?value.material||'plain':value[key])===id?' selected':''}>${esc(name)}</option>`).join('')}</select></label>`;
    const range=(key,label,{duration=false}={})=>`<label class="cmv-caption-size${duration?' cmv-caption-duration':''}">${duration?`<span class="sr-only">${esc(label)}</span>`:heading(key,label)}<input aria-label="${esc(label)}" type="range" min="${duration?0:24}" max="${duration?2:80}" step="${duration?'.05':1}" data-cmv-caption="${key}" value="${value[key]}"${controlsDisabled?' disabled':''}><output data-cmv-caption-output="${key}">${duration?Number(value[key]).toFixed(2)+'s':value[key]}</output>${duration?reset(key):''}</label>`;
    const fontChoices=subtitleFonts.map(font=>[font.id,font.id==='kimjungchul'?tr('subtitleFontKimjungchul'):font.label]),modes=individual?['inherit','burn','off']:['off','burn'];
    const help=tr(individual?(value.mode==='off'?'subtitleSceneOffHelp':sceneLyrics(sceneRows(state.work).find(row=>row.id===sceneId)||{}).length?'subtitleDragHelp':'subtitleNoSceneLyrics'):value.mode==='burn'?'subtitleBurnHelp':'subtitleSidecarHelp');
    return `<section class="cmv-caption-panel${individual?' cmv-scene-captions':''}" data-cmv-caption-scope="${individual?'scene':'common'}"${individual?` data-scene="${esc(sceneId)}"`:''}><div class="cmv-heading"><h${individual?'3':'2'}>${esc(tr(individual?'sceneSubtitles':'subtitles'))}</h${individual?'3':'2'}><div class="cmv-actions cmv-caption-downloads">${individual?`<button type="button" class="cmv-caption-reset" data-cmv-action="subtitle-scene-reset" data-value="${esc(sceneId)}" title="${esc(tr('subtitleResetScene'))}" aria-label="${esc(tr('subtitleResetScene'))}"${!Object.keys(patch).length||busy()?' disabled':''}>${icon('undo-2')}</button>`:downloads?['srt','vtt'].map(format=>`<button type="button" class="button cmv-mini" data-cmv-action="subtitle-download" data-value="${format}" title="${esc(tr('subtitleDownload',{format:format.toUpperCase()}))}" aria-label="${esc(tr('subtitleDownload',{format:format.toUpperCase()}))}"${!available||busy()?' disabled':''}>${icon('download')}<span>${format.toUpperCase()}</span></button>`).join(''):''}</div></div>
      <div class="cmv-caption-output-row"><div class="cmv-caption-mode" role="group" aria-label="${esc(tr('subtitleOutput'))}" title="${esc(help)}">${modes.map(mode=>`<button type="button" class="button${(individual?(patch.mode||'inherit'):value.mode)===mode?' is-selected':''}" data-cmv-action="subtitle-mode" data-value="${mode}" aria-pressed="${(individual?(patch.mode||'inherit'):value.mode)===mode}"${busy()||mode==='burn'&&!available?' disabled':''}>${esc(tr(mode==='inherit'?'subtitleCommon':individual?'subtitleSceneMode_'+mode:'subtitleMode_'+mode))}</button>`).join('')}</div>${available&&!individual?`<span class="cmv-caption-linecount" role="status" title="${esc(tr('subtitleLines',{count:state.work?.subtitleStatus?.cueCount??subtitleCues().length}))}">${esc(tr('subtitleLinesCompact',{count:state.work?.subtitleStatus?.cueCount??subtitleCues().length}))}</span>`:''}</div>
      ${!available?`<p class="cmv-muted cmv-caption-unavailable" role="status">${esc(unavailable)}</p>`:''}
      <div class="cmv-caption-controls${value.mode==='off'?' is-inactive':''}">
        <div class="cmv-caption-font-row">${select('fontId',tr('subtitleFont'),fontChoices.length?fontChoices:[['pretendard','Pretendard'],['maruburi','MaruBuri'],['suite','SUITE'],['kimjungchul',tr('subtitleFontKimjungchul')]])}${select('material',tr('subtitleMaterial'),MUSIC_VIDEO_SUBTITLE_MATERIALS.map(({id})=>[id,tr('subtitleMaterial_'+id)]))}</div>
        ${individual?select('preset',tr('subtitleStyle'),['clean','cinema','stage'].map(id=>[id,tr('subtitlePreset_'+id)])):`<div class="cmv-caption-style-row"><span class="cmv-caption-field-label">${esc(tr('subtitleStyle'))}</span><div class="cmv-caption-presets" role="group" aria-label="${esc(tr('subtitleStyle'))}">${['clean','cinema','stage'].map(preset=>`<button type="button" data-cmv-action="subtitle-preset" data-value="${preset}" class="cmv-caption-preset${value.preset===preset?' is-selected':''}" aria-pressed="${value.preset===preset}"${busy()?' disabled':''}>${esc(tr('subtitlePreset_'+preset))}</button>`).join('')}</div></div><div class="cmv-caption-specimen" aria-hidden="true"><span data-cmv-caption-specimen></span></div>`}
        <div class="cmv-caption-geometry-row">${select('position',tr('subtitlePosition'),['bottom','center','top',...(value.position==='custom'?['custom']:[])].map(id=>[id,tr('subtitlePosition_'+id)]))}${range('fontSize',tr('subtitleSize'))}</div>
        <div class="cmv-caption-effect-head"><span>${esc(tr('subtitleEffects'))}</span><button type="button" class="cmv-caption-reset" data-cmv-action="subtitle-effect-preview" title="${esc(tr('subtitleEffectPreview'))}" aria-label="${esc(tr('subtitleEffectPreview'))}"${controlsDisabled||!available||!canEffectPreview?' disabled':''}>${icon('play')}</button></div>
        <div class="cmv-caption-motions">${['fadeIn','fadeOut'].map(key=>{const effectKey=key==='fadeIn'?'enter':'exit',effect=effects[effectKey],label=tr(effect==='none'?'subtitle_'+key:key==='fadeIn'?'subtitleEnterDuration':'subtitleExitDuration');return `<div class="cmv-caption-motion-row">${select('effects.'+effectKey,tr(key==='fadeIn'?'subtitleEffectEnter':'subtitleEffectExit'),SUBTITLE_EFFECTS.map(id=>[id,tr('subtitleEffect_'+id)]))}${range(key,label,{duration:true})}</div>`;}).join('')}</div>
        ${hasEffects?`<div class="cmv-caption-effect-tuning"><label class="cmv-caption-size">${heading('effects.intensity',tr('subtitleEffectIntensity'))}<input aria-label="${esc(tr('subtitleEffectIntensity'))}" type="range" min="0" max="1" step=".05" data-cmv-caption="effects.intensity" value="${effects.intensity}"${controlsDisabled?' disabled':''}><output data-cmv-caption-output="effects.intensity">${Math.round(effects.intensity*100)}%</output></label><label class="cmv-caption-effect-color">${heading('effects.color',tr('subtitleEffectColor'))}<input aria-label="${esc(tr('subtitleEffectColor'))}" type="color" data-cmv-caption="effects.color" value="${esc(subtitleEffectColor(effects))}" title="${esc(tr(effects.color?'subtitleEffectColor':'subtitleEffectColorAuto'))}"${controlsDisabled?' disabled':''}>${!individual&&effects.color?subtitleResetButton('effects.color','',busy()):''}</label></div>`:''}
        <div class="cmv-caption-effect-status" data-cmv-effect-status hidden><span role="status"></span><button type="button" class="cmv-caption-reset" data-cmv-action="subtitle-effect-retry" title="${esc(tr('refresh'))}" aria-label="${esc(tr('refresh'))}">${icon('refresh-cw')}</button></div>
      </div>
      ${subtitleFontError?`<p class="cmv-error" role="status">${esc(tr('subtitleFontError'))} ${button('subtitle-font-retry',tr('refresh'),{mini:true})}</p>`:''}
      ${individual&&(value.mode==='off'||!sceneLyrics(sceneRows(state.work).find(row=>row.id===sceneId)||{}).length)?`<p class="cmv-muted cmv-caption-note">${esc(help)}</p>`:''}
    </section>`;
  }
  function paintSubtitleSummary() {
    const slot=host.querySelector('[data-cmv-caption-summary]'),count=Object.keys(state.work?.sceneSubtitles||{}).length;
    once('caption-summary',JSON.stringify([subtitleSettings(),count,busy()]),()=>{slot.innerHTML=`<div class="cmv-heading"><h2>${esc(tr('subtitles'))}</h2>${iconButton('subtitle-common-open',tr('subtitleCommonSettings'),'settings-2',busy())}</div><p class="cmv-muted">${esc([tr(subtitleSettings().mode==='burn'?'subtitleMode_burn':'subtitleMode_off'),count?tr('subtitleSceneOverrides',{count}):''].filter(Boolean).join(' · '))}</p>`;});
    if(subtitleDialog?.isConnected){
      const editor=subtitleDialog.querySelector('[data-cmv-subtitle-dialog-body]'),active=host.ownerDocument.activeElement;
      if(!editor.contains(active)||!active.matches('input,select')||active.matches('select[data-cmv-caption="effects.enter"],select[data-cmv-caption="effects.exit"]'))editor.innerHTML=subtitlesMarkup();
      updateSubtitleSpecimen();
    }
  }
  function openSubtitleSettings() {
    if(state.view==='final'){host.querySelector('[data-cmv-caption-scope="common"]')?.scrollIntoView?.({block:'nearest'});return;}
    closeDialog(subtitleDialog);subtitleDialog=openDialog('cmv-subtitle-dialog',`<header><h2>${esc(tr('subtitleCommonSettings'))}</h2>${iconButton('close-dialog',tr('close'),'x')}</header><div data-cmv-subtitle-dialog-body>${subtitlesMarkup()}</div>`);updateSubtitleSpecimen();
  }
  function setSceneSubtitles(id,patch) {
    if(!sceneRows(state.work).some(row=>row.id===id)||busy())return;
    const value=patch===null?{}:normalizeMusicVideoSceneSubtitleSettings(patch),map={...state.work.sceneSubtitles};
    if(Object.keys(value).length)map[id]=value;else delete map[id];
    if(JSON.stringify(map[id]||{})===JSON.stringify(state.work.sceneSubtitles?.[id]||{}))return;
    state.work.sceneSubtitles=map;sceneSubtitlePatches={...sceneSubtitlePatches,[id]:Object.keys(value).length?value:null};delete keys.inspector;edited({subtitlesOnly:true});syncSectionSubtitle();
  }
  function updateSubtitleField(target,key,value) {
    if(key.startsWith('effects.')){const name=key.slice(8),effects={...target.effects};if(value==='inherit')delete effects[name];else effects[name]=value;if(Object.keys(effects).length)target.effects=effects;else delete target.effects;}
    else if(value==='inherit'){delete target[key];if(key==='position')delete target.placement;}else{target[key]=value;if(key==='position'&&value!=='custom')delete target.placement;}
    return target;
  }
  function setSubtitleField(node,key,value) {
    if(busy())return;const scope=node.closest('[data-cmv-caption-scope]'),id=scope?.dataset.scene,current=id?sceneSubtitleSettings(id):subtitleSettings();
    const target=updateSubtitleField(id?{...state.work.sceneSubtitles?.[id]}:{...subtitleSettings()},key,value);
    if(['effects.enter','effects.exit'].includes(key)&&value!=='inherit'&&value!=='none'){const duration=key==='effects.enter'?'fadeIn':'fadeOut';if(current[duration]===0)target[duration]=value==='light-trails'?1.4:.6;}
    if(id)setSceneSubtitles(id,target);
    else {const next=normalizeMusicVideoSubtitleSettings(target);if(JSON.stringify(next)===JSON.stringify(subtitleSettings()))return;state.work.subtitles=next;commonSubtitleDirty=true;delete keys.inspector;edited({subtitlesOnly:true});syncSectionSubtitle();}
  }
  function inspectorMarkup(row) {
    const index=sceneIndex(row.id),rows=sceneRows(state.work),execution=executionScene(state.work,row.id),status=sceneStatus(row.id),kind=sceneKindOf(row,index,presentation()),explicit=row.kind;
    const lines=sceneLyrics(row),suggestion=state.suggestions[row.id],supportsLip=recipe()?.supportsGuideAudio,list=takes(execution),current=execution?.selectedCandidateId,empty=!row.prompt?.trim();
    const takeMarkup=list.length?list.map((take,number)=>{const url=videoUrl(take),usable=take.status==='complete'&&url,outdated=usable&&execution&&JSON.stringify(take.settings?.prompt||'')!==JSON.stringify(list.find(item=>item.promptId===current)?.settings?.prompt||'')&&status==='stale'||usable&&status!=='stale'&&take.settings?.prompt!==list.find(item=>item.promptId===current)?.settings?.prompt;
      return `<button type="button" class="cmv-take${take.promptId===current?' is-selected':''}${outdated?' is-outdated':''}" data-cmv-action="select-take" data-value="${esc(take.promptId)}"${!usable||take.promptId===current||busy()?' disabled':''}>${url?`<video muted preload="metadata" playsinline src="${esc(url)}#t=1.5"></video>`:`<span>${esc(statusLabel(take.status))}</span>`}<small>${esc(tr('take',{number:number+1})+(take.promptId===current?' · '+tr('inUse'):outdated?' · '+tr('earlierDirection'):''))}</small></button>`;}).join(''):'';
    return `<div class="cmv-inspector-head"><label class="field cmv-title-field"><span class="sr-only">${esc(tr('sceneTitle'))}</span><input data-cmv-scene-title="${esc(row.id)}" maxlength="160" value="${esc(row.title||'')}" placeholder="${esc(tr('scene',{number:index+1}))}"></label>${empty?chip(tr('needsPrompt'),'warn'):chip(statusLabel(status),statusTone(status))}</div>
      <p class="cmv-muted cmv-mono" data-cmv-inspector-timing>${esc(sceneMeta(row))}</p>
      <div class="cmv-actions cmv-scene-tools"><label class="cmv-length"><span>${esc(tr('sceneLength'))}</span><input type="number" data-cmv-scene-length="${esc(row.id)}" min="${MIN_CUT_SECONDS}" step="0.1" value="${seconds(row.end-row.start)}"${rows.length<2||busy()?' disabled':''}><span>${esc(tr('secondsUnit'))}</span></label>${button('split-scene',tr('splitHere'),{small:true,value:row.id,disabled:busy()||row.end-row.start<MIN_CUT_SECONDS*2})}${index<rows.length-1?button('merge-scene',tr('mergeNext'),{small:true,value:row.id,disabled:busy()}):''}<span class="cmv-spacer"></span>${button('scene-prev',tr('previousSceneShort'),{small:true,quiet:true,disabled:index<=0})}${button('scene-next',tr('nextSceneShort'),{small:true,quiet:true,disabled:index>=rows.length-1})}</div>
      <section class="cmv-inspector-section"><h3>${esc(tr('sceneLyrics'))}</h3>${lines.length?`<blockquote class="cmv-lyric-box">${lines.map(line=>`<div class="cmv-lyric-line"><p>${esc(line.text)}</p><button type="button" class="cmv-lyric-time" data-cmv-action="lyric-timing-open" data-value="${lyrics().lines.indexOf(line)}" title="${esc(tr('lyricTimingEdit'))}" aria-label="${esc(tr('lyricTimingEdit')+': '+line.text)}"${busy()?' disabled':''}>${Number(line.start).toFixed(2)}–${Number(line.end).toFixed(2)}</button></div>`).join('')}</blockquote>`:`<p class="cmv-muted">${esc(tr(lyrics()?'noLyricLine':hasLyrics()?'noLyricsYet':'instrumental'))}</p>`}</section>
      <section class="cmv-inspector-section">${subtitlesMarkup({sceneId:row.id})}</section>
      <section class="cmv-inspector-section"><h3>${esc(tr('sceneKind'))}</h3><div class="cmv-segment" role="radiogroup">${['performance','imagery'].map(value=>`<button type="button" role="radio" aria-checked="${explicit===value}" class="${(explicit||kind)===value?'is-selected':''}${!explicit&&kind===value?' is-implied':''}" data-cmv-action="scene-kind" data-value="${value}"${busy()?' disabled':''}><strong>${esc(tr('kind_'+value))}</strong><small>${esc(tr('kindHelp_'+value))}</small></button>`).join('')}</div>${explicit?button('scene-kind',tr('kindFollowPresentation'),{small:true,quiet:true,value:'auto',disabled:busy()}):`<p class="cmv-muted">${esc(tr('kindFollowing'))}</p>`}
        <label class="cmv-switch${kind==='imagery'?' is-muted':''}"><input type="checkbox" data-cmv-scene-lipsync="${esc(row.id)}"${row.lipSync?' checked':''}${busy()||!supportsLip?' disabled':''}><span class="cmv-switch-track" aria-hidden="true"></span><span><strong>${esc(tr('lipSync'))}</strong><small class="cmv-muted">${esc(tr(supportsLip?(kind==='imagery'?'lipSyncImagery':'lipSyncHelp'):'lipSyncUnavailable'))}</small></span></label></section>
      <section class="cmv-inspector-section"><div class="cmv-heading"><h3>${esc(tr('scenePrompt'))}</h3><span class="cmv-muted">${esc(tr('englishHint'))}</span></div><label class="field"><span class="sr-only">${esc(tr('scenePrompt'))}</span><textarea data-cmv-scene-prompt="${esc(row.id)}" rows="6" maxlength="16000" placeholder="${esc(tr('promptPlaceholder'))}">${esc(row.prompt||'')}</textarea></label>
        <div class="cmv-ai-box"><span class="cmv-ai-label">✦ AI</span><input type="text" data-cmv-scene-note="${esc(row.id)}" maxlength="600" value="${esc(state.notes[row.id]||'')}" placeholder="${esc(tr(empty?'aiNoteEmpty':'aiNotePlaceholder'))}">${button('rewrite-scene',tr(empty?'aiWrite':'aiRewrite'),{ai:true,small:true,value:row.id,disabled:busy()||!ready()})}</div>
        ${suggestion?`<div class="cmv-suggestion"><div class="cmv-heading"><strong>${esc(tr('aiSuggestion'))}</strong><div class="cmv-actions">${button('suggestion-apply',tr('apply'),{small:true,primary:true,value:row.id})}${button('suggestion-discard',tr('discard'),{small:true,quiet:true,value:row.id})}</div></div><p>${esc(suggestion)}</p></div>`:''}</section>
      <section class="cmv-inspector-section"><div class="cmv-heading"><h3>${esc(tr('takes'))}</h3><span class="cmv-muted">${esc(tr('takesHelp'))}</span></div>${takeMarkup?`<div class="cmv-takes">${takeMarkup}</div>`:`<p class="cmv-muted">${esc(tr('noTakes'))}</p>`}
        ${button('regenerate',tr(list.length?'regenerate':'generateScene'),{value:row.id,disabled:busy()||!ready()||!formValid()||state.work.planStale||empty})}${execution?.error?`<p class="cmv-error">${esc(execution.error?.message||execution.error)}</p>`:''}</section>`;
  }
  function paintInspector() {
    const slot=host.querySelector('[data-cmv-inspector]'),row=sceneRows(state.work).find(item=>item.id===state.sceneId),active=host.ownerDocument.activeElement,editing=slot.contains(active)&&active.matches('input,textarea');
    if(state.view==='final'){
      const key=JSON.stringify(['subtitles',subtitleSettings(),state.work.subtitleStatus,state.work.lyrics?.sourceRevision,state.work.source.revision,subtitleFonts,subtitleFontError,busy()]);
      if(keys.inspector!==key&&!editing){keys.inspector=key;slot.innerHTML=subtitlesMarkup({downloads:true});}updateSubtitleSpecimen();void ensureSubtitleFonts();return;
    }
    const execution=executionScene(state.work,state.sceneId);
    const key=JSON.stringify([row,execution?.status,execution?.selectedCandidateId,takes(execution).map(take=>[take.promptId,take.status]),busy(),ready(),formValid(),state.work.planStale,state.suggestions[state.sceneId],lyrics()?.lines,presentation().mode,recipe()?.supportsGuideAudio,analysis?.bpm,sceneRows(state.work).length,subtitleSettings(),state.work.sceneSubtitles?.[state.sceneId],subtitleFonts]);
    if(keys.inspector===key||editing)return;keys.inspector=key;
    const scroll=slot.scrollTop;slot.innerHTML=row?inspectorMarkup(row):`<div class="cmv-empty-state"><strong>${esc(tr('noSceneSelected'))}</strong><p class="cmv-muted">${esc(tr('noSceneSelectedHelp'))}</p></div>`;slot.scrollTop=scroll;
  }

  // ---- Playback -----------------------------------------------------------
  async function ensureSubtitleFonts() {
    if(subtitleFonts.length||subtitleFontError||subtitleFontPromise)return subtitleFontPromise;
    const own=epoch;
    subtitleFontPromise=(async()=>{
      try{const data=await request('/api/music-video/subtitles/fonts');if(own!==epoch||!host)return;
        subtitleFonts=(data.fonts||[]).filter(font=>MUSIC_VIDEO_SUBTITLE_FONTS.includes(font.id)&&font.url===`/api/music-video/subtitles/fonts/${font.id}`&&typeof font.browserFamily==='string');
        if(!subtitleFonts.length)throw new Error('No subtitle fonts');
        delete keys.inspector;paint();
      }catch(problem){if(own===epoch&&host){subtitleFontError=problem.message;delete keys.inspector;paint();}}
      finally{subtitleFontPromise=null;}
    })();return subtitleFontPromise;
  }
  function loadSubtitleFont(fontId) {
    const font=subtitleFonts.find(row=>row.id===fontId),win=view();
    if(!font||!win.FontFace||!host?.ownerDocument.fonts)return;
    const key=font.id+':'+font.sha256;if(loadedSubtitleFonts.has(key))return;
    loadedSubtitleFonts.add(key);
    const face=new win.FontFace(font.browserFamily,`url("${font.url}")`),doc=host.ownerDocument;
    void face.load().then(loaded=>{doc.fonts.add(loaded);syncFinalSubtitles();syncSectionSubtitle();}).catch(()=>{subtitleFontError=tr('subtitleFontError');delete keys.inspector;if(host)paint();});
  }
  function updateSubtitleSpecimen() {
    for(const scope of host?.querySelectorAll('[data-cmv-caption-scope]')||[]){
      const value=scope.dataset.scene?sceneSubtitleSettings(scope.dataset.scene):subtitleSettings(),style=musicVideoSubtitleStyle(value,{width:1920,height:1080}),font=subtitleFonts.find(row=>row.id===value.fontId),family=font?`"${font.browserFamily}", sans-serif`:'sans-serif',node=scope.querySelector('[data-cmv-caption-specimen]');
      if(node){
        node.textContent=subtitleCues()[0]?.text||'Aa 가나다';node.parentElement.dataset.material=value.material||'plain';
        Object.assign(node.style,style.css,{fontFamily:family,fontSize:`${Math.min(value.fontSize*.5,22)}px`,lineHeight:'1.2',letterSpacing:`${style.letterSpacing*.5}px`,WebkitTextStroke:`${style.outline}px ${style.outlineColor}`,textShadow:`${style.shadow*.5}px ${style.shadow*.5}px 0 ${style.shadowColor}`,backgroundImage:'none',backgroundClip:'border-box',WebkitBackgroundClip:'border-box',WebkitTextFillColor:'currentColor'});
        if(value.material==='gold')Object.assign(node.style,{backgroundImage:'linear-gradient(155deg,#9b6c29 0%,#e5c984 30%,#fff4d3 47%,#bb8a3d 61%,#dfbd76 100%)',backgroundClip:'text',WebkitBackgroundClip:'text',WebkitTextFillColor:'transparent',WebkitTextStroke:'0 transparent',textShadow:'none'});
        if(value.material==='ink-paper')Object.assign(node.style,{color:'#272930',WebkitTextFillColor:'#272930',WebkitTextStroke:'0 transparent',textShadow:'none'});
      }
      for(const sample of scope.querySelectorAll('.cmv-caption-sample'))sample.style.fontFamily=family;loadSubtitleFont(value.fontId);
    }
  }
  function captionGeometry(video) {
    const width=video.videoWidth||Number(settings().width)||1920,height=video.videoHeight||Number(settings().height)||1080,rect=logicalRect(video);
    const boxWidth=rect.width||video.clientWidth||width,boxHeight=rect.height||video.clientHeight||height,scale=Math.min(boxWidth/width,boxHeight/height);
    return {width,height,scale,left:rect.left+(boxWidth-width*scale)/2,top:rect.top+(boxHeight-height*scale)/2,pictureWidth:width*scale,pictureHeight:height*scale};
  }
  function clearEffectMasks() {
    for(const entry of effectMasks.values()){entry.cancelTimer?.();entry.abort?.();}effectMasks.clear();effectPreviewStatus='';
  }
  function paintEffectStatus() {
    if(!host)return;for(const slot of host.querySelectorAll('[data-cmv-effect-status]')){slot.hidden=!effectPreviewStatus;slot.dataset.state=effectPreviewStatus;slot.querySelector('span').textContent=tr(effectPreviewStatus==='error'?'subtitleEffectError':'subtitleEffectLoading');slot.querySelector('button').hidden=effectPreviewStatus!=='error';}
  }
  function setEffectPreviewStatus(value) {if(effectPreviewStatus===value)return;effectPreviewStatus=value;paintEffectStatus();}
  function ensureEffectMask(cue,geometry) {
    const value=cue.settings,key=JSON.stringify([state.work.id,state.work.source.revision,cue.text,value.fontId,value.preset,value.fontSize,value.material||'plain',geometry.width,geometry.height]);
    let entry=effectMasks.get(key);if(entry?.state==='stale'&&entry.revision!==state.work.revision){effectMasks.delete(key);entry=null;}
    if(entry)return entry;
    for(const [oldKey,old]of effectMasks)if(old.state==='pending'){old.cancelTimer?.();effectMasks.delete(oldKey);}
    while(effectMasks.size>=8){const oldest=[...effectMasks].find(([,item])=>!['pending','loading'].includes(item.state));if(!oldest)break;effectMasks.delete(oldest[0]);}
    const own=epoch,id=state.work.id,revision=state.work.revision,win=view(),at=(cue.start+cue.end)/2;
    entry={state:'pending',revision};effectMasks.set(key,entry);
    const timer=win.setTimeout(()=>{
      entry.state='loading';entry.cancelTimer=null;const ownController=new win.AbortController(),abort=()=>ownController.abort();entry.abort=abort;
      const parentSignal=controller?.signal;parentSignal?.addEventListener('abort',abort,{once:true});
      void (async()=>{try{
        const query=new URLSearchParams({revision:String(revision),at:String(at),fontId:value.fontId,preset:value.preset,fontSize:String(value.fontSize),width:String(geometry.width),height:String(geometry.height),material:value.material||'plain'});
        const data=await request('/api/music-video/works/'+encodeURIComponent(id)+'/subtitle-mask?'+query,undefined,{signal:ownController.signal});
        if(own!==epoch||!host)return;
        if(data.revision!==revision||data.canvas?.width!==geometry.width||data.canvas?.height!==geometry.height||!Number.isInteger(data.width)||!Number.isInteger(data.height)||typeof data.rgbaBase64!=='string'||typeof data.signature!=='string'||!(data.cue?.start<=at&&data.cue?.end>at))throw new Error('The effect preview does not match its source.');
        const binary=win.atob(data.rgbaBase64),bytes=new Uint8ClampedArray(binary.length);for(let index=0;index<binary.length;index++)bytes[index]=binary.charCodeAt(index);
        entry.mask=prepareMusicVideoSubtitleEffectMask({width:data.width,height:data.height,data:bytes,textBox:data.textBox,signature:data.signature});entry.state='ready';
      }catch(problem){if(problem.name==='AbortError'||own!==epoch)return;entry.state=problem.status===409?'stale':'error';}
      finally{entry.abort=null;parentSignal?.removeEventListener('abort',abort);if(own===epoch&&host){syncSectionSubtitle();syncFinalSubtitles();paintEffectStatus();}}})();
    },120);entry.cancelTimer=()=>win.clearTimeout(timer);return entry;
  }
  function hideEffectCanvas(node) {const drawing=effectCanvases.get(node);if(drawing)drawing.canvas.hidden=true;node.classList.remove('is-effect-text');}
  function drawSubtitleEffect(node,video,cue,at,geometry,style) {
    hideEffectCanvas(node);if(!cue||!hasSubtitleEffects(cue.settings)){setEffectPreviewStatus('');return;}
    const entry=ensureEffectMask(cue,geometry);if(entry.state!=='ready'){setEffectPreviewStatus(entry.state==='error'?'error':'loading');return;}
    try{
      let drawing=effectCanvases.get(node);if(!drawing){const canvas=host.ownerDocument.createElement('canvas');canvas.className='cmv-subtitle-effect';canvas.setAttribute('aria-hidden','true');canvas.hidden=true;node.before(canvas);const context=canvas.getContext('2d');if(!context)throw new Error('Canvas unavailable');drawing={canvas,context};effectCanvases.set(node,drawing);}
      const mask=entry.mask,{canvas,context}=drawing,canvasSize={width:geometry.width,height:geometry.height},frameSize=musicVideoSubtitleEffectFrameGeometry({mask,settings:cue.settings,canvas:canvasSize});
      if(canvas.width!==frameSize.width||canvas.height!==frameSize.height||!drawing.image){canvas.width=frameSize.width;canvas.height=frameSize.height;drawing.image=context.createImageData(frameSize.width,frameSize.height);}
      const box=mask.textBox,anchor=style.anchor==='bottom'?1:style.anchor==='center'?.5:0,placement={left:Math.round(style.position.x-box.width/2-box.left),top:Math.round(style.position.y-box.height*anchor-box.top)};
      renderMusicVideoSubtitleEffectFrame({mask,cue,at,output:drawing.image.data,canvas:canvasSize,placement});context.putImageData(drawing.image,0,0);
      const parent=logicalRect(node.parentElement),scale=geometry.scale,left=geometry.left-parent.left+(frameSize.fullFrame?0:placement.left*scale),top=geometry.top-parent.top+(frameSize.fullFrame?0:placement.top*scale);
      Object.assign(canvas.style,{left:`${left}px`,top:`${top}px`,width:`${frameSize.width*scale}px`,height:`${frameSize.height*scale}px`,opacity:'1',clipPath:`inset(${Math.max(0,geometry.top-parent.top-top)}px ${Math.max(0,left+frameSize.width*scale-(geometry.left-parent.left+geometry.pictureWidth))}px ${Math.max(0,top+frameSize.height*scale-(geometry.top-parent.top+geometry.pictureHeight))}px ${Math.max(0,geometry.left-parent.left-left)}px)`});canvas.hidden=false;
      Object.assign(node.style,{left:`${geometry.left-parent.left+(placement.left+box.left+box.width/2)*scale}px`,top:`${geometry.top-parent.top+(placement.top+box.top+box.height*anchor)*scale}px`,width:`${box.width*scale}px`,height:`${box.height*scale}px`,color:'transparent',WebkitTextStroke:'0 transparent',textShadow:'none',opacity:'1'});node.classList.add('is-effect-text');setEffectPreviewStatus('');
    }catch{entry.state='error';hideEffectCanvas(node);setEffectPreviewStatus('error');}
  }
  function applySubtitle(node,video,at,enabled=true) {
    if(!node||!video)return;
    if(!state.work){node.hidden=true;node.textContent='';hideEffectCanvas(node);return;}
    const cue=enabled&&subtitleAvailable()?musicVideoSubtitleAt(subtitlePlan().cues,at):null;
    if(node.textContent!==(cue?.text||''))node.textContent=cue?.text||'';node.hidden=!cue;
    const value=cue?.settings||subtitleSettings(),geometry=captionGeometry(video),{width,height,scale}=geometry;
    const style=musicVideoSubtitleStyle(value,{width,height}),parent=logicalRect(node.parentElement),left=geometry.left-parent.left,top=geometry.top-parent.top;
    Object.assign(node.style,style.css||{}, {left:`${left+style.position.x*scale}px`,top:`${top+style.position.y*scale}px`,bottom:'auto',right:'auto',height:'auto',width:`${style.maxWidth*scale}px`,maxWidth:'none',fontSize:`${style.fontSize*scale}px`,letterSpacing:`${style.letterSpacing*scale}px`,fontWeight:String(style.fontWeight),lineHeight:String(style.lineHeight),color:style.color,textAlign:'center',whiteSpace:'pre-line',transform:`translate(-50%,${style.anchor==='bottom'?'-100%':style.anchor==='center'?'-50%':'0'})`,WebkitTextStroke:`${style.outline*scale*2}px ${style.outlineColor}`,textShadow:`${style.shadow*scale}px ${style.shadow*scale}px 0 ${style.shadowColor}`});
    node.style.opacity=String(cue?musicVideoSubtitleOpacity(cue,at):0);node.classList.toggle('is-positionable',Boolean(cue&&!busy()&&cue.sceneId));node.dataset.captionScene=cue?.sceneId||'';node.title=tr('subtitleDragHelp');
    const font=subtitleFonts.find(row=>row.id===value.fontId);node.style.fontFamily=font?`"${font.browserFamily}", sans-serif`: 'sans-serif';loadSubtitleFont(value.fontId);drawSubtitleEffect(node,video,cue,at,geometry,style);
  }
  function syncSectionSubtitle() {if(host&&state.view!=='final')applySubtitle(host.querySelector('[data-cmv-subtitle]'),host.querySelector('[data-cmv-preview-video]'),audio()?.currentTime||0);}
  function syncFinalSubtitles() {
    if(!host||state.view!=='final'){caf(finalSubtitleFrame);finalSubtitleFrame=0;return;}
    const video=host.querySelector('[data-cmv-final-video]'),node=host.querySelector('[data-cmv-final-subtitle]'),selected=selectedExport(),burned=selected?.subtitles?.mode==='burn',preview=Boolean(video)&&subtitlePlan().cues.length>0&&!burned;
    applySubtitle(node,video,video?.currentTime||0,preview);
    const note=host.querySelector('[data-cmv-caption-preview-note]');if(note){note.hidden=!preview;note.textContent=preview?tr('subtitlePreviewOnly'):'';}
    if(video&&!video.paused&&!video.ended&&!finalSubtitleFrame)finalSubtitleFrame=raf(()=>{finalSubtitleFrame=0;syncFinalSubtitles();});else if(!video||video.paused||video.ended){caf(finalSubtitleFrame);finalSubtitleFrame=0;}
  }
  function beginSubtitleDrag(event) {
    const node=event.target.closest?.('[data-cmv-caption-drag].is-positionable');if(!node||busy()||event.button!==0||!node.dataset.captionScene)return;
    const video=node.hasAttribute('data-cmv-final-subtitle')?host.querySelector('[data-cmv-final-video]'):host.querySelector('[data-cmv-preview-video]'),geometry=captionGeometry(video),rect=logicalRect(node),scale=readUiScale(view()),x=event.clientX/scale,y=event.clientY/scale;
    if(!geometry.pictureWidth||!geometry.pictureHeight)return;event.preventDefault();event.stopPropagation();stopPlayback();if(!video.paused)video.pause();
    subtitleDrag={node,video,sceneId:node.dataset.captionScene,geometry,offsetX:x-(rect.left+rect.width/2),offsetY:y-(rect.top+rect.height/2),startX:x,startY:y,moved:false};node.setPointerCapture?.(event.pointerId);node.classList.add('is-dragging');
  }
  function moveSubtitleDrag(event) {
    if(!subtitleDrag)return;const own=subtitleDrag,scale=readUiScale(view()),x=event.clientX/scale,y=event.clientY/scale;
    if(!own.moved&&Math.hypot(x-own.startX,y-own.startY)<3)return;own.moved=true;
    own.placement={x:Math.max(.05,Math.min(.95,(x-own.offsetX-own.geometry.left)/own.geometry.pictureWidth)),y:Math.max(.05,Math.min(.95,(y-own.offsetY-own.geometry.top)/own.geometry.pictureHeight))};
    syncSectionSubtitle();syncFinalSubtitles();
  }
  function finishSubtitleDrag(cancel=false) {
    if(!subtitleDrag)return;const own=subtitleDrag;subtitleDrag=null;own.node.classList.remove('is-dragging');
    if(!cancel&&own.moved&&own.placement)setSceneSubtitles(own.sceneId,{...state.work.sceneSubtitles?.[own.sceneId],position:'custom',placement:own.placement});
    syncSectionSubtitle();syncFinalSubtitles();
  }
  async function downloadSubtitles(format) {
    if(!['srt','vtt'].includes(format)||!subtitleAvailable()||busy())return;
    await flush();const response=await fetcher(workPath('/subtitles')+'?format='+format,{signal:controller?.signal});
    if(!response.ok){let message;try{const data=await response.json();message=data.error?.message||data.error;}catch{}throw new Error(message||tr('error'));}
    const blob=await response.blob(),win=view();if(!host)return;
    const url=win.URL.createObjectURL(blob),link=host.ownerDocument.createElement('a');
    link.href=url;link.download=(state.work.name||'Music video').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_')+'.'+format;link.hidden=true;host.append(link);link.click();link.remove();win.setTimeout(()=>win.URL.revokeObjectURL(url),1000);
  }
  const audio = () => host?.querySelector('[data-cmv-audio]');
  const playing = () => Boolean(audio()&&!audio().paused);
  function stopPlayback() { caf(frame);caf(finalSubtitleFrame);finalSubtitleFrame=0; frame=0; const node=audio(); if(node&&!node.paused)node.pause(); for(const video of host?.querySelectorAll('[data-cmv-preview-video],[data-cmv-final-video]')||[])if(!video.paused)video.pause(); }
  function sceneAt(at) { const rows=sceneRows(state.work); return rows.find(row=>at>=row.start&&at<row.end)||rows.at(-1); }
  function syncPreview() {
    if(!host||!state.work)return;const node=audio(),at=node?.currentTime||0,video=host.querySelector('[data-cmv-preview-video]');
    const head=host.querySelector('[data-cmv-playhead]');if(head)head.style.left=`calc(var(--cmv-label-width) + (100% - var(--cmv-label-width)) * ${(at/(state.work.source.duration||1)).toFixed(5)})`;
    const clock=host.querySelector('[data-cmv-clock]');if(clock)clock.textContent=`${time(at)} / ${time(state.work.source.duration)}`;
    const row=sceneAt(at);
    if(row&&video){
      const execution=executionScene(state.work,row.id),url=videoUrl(selectedTake(execution))||videoUrl(execution),emptyNote=host.querySelector('[data-cmv-preview-empty]');
      if(video.dataset.src!==(url||'')){video.dataset.src=url||'';if(url)video.src=url;else video.removeAttribute('src');}
      emptyNote.hidden=Boolean(url);emptyNote.textContent=url?'':tr('previewMissing',{number:sceneIndex(row.id)+1});
      if(url&&video.readyState>=1){const desired=Math.max(0,at-row.start);if(Math.abs(video.currentTime-desired)>(playing()?0.3:0.04))try{video.currentTime=desired;}catch{}if(playing()&&video.paused)void video.play().catch(()=>{});if(!playing()&&!video.paused)video.pause();}
      host.querySelector('[data-cmv-preview-tag]').textContent=`${sceneIndex(row.id)+1} · ${row.title||''}`;
    }
    syncSectionSubtitle();
    const range=playRange||{start:0,end:state.work.source.duration};
    const bar=host.querySelector('[data-cmv-preview-progress] i');if(bar)bar.style.width=`${Math.max(0,Math.min(100,(at-range.start)/Math.max(0.01,range.end-range.start)*100))}%`;
    const now=host.querySelector('[data-cmv-preview-time]');if(now)now.textContent=time(at);
    if(playing()&&playRange&&at>=playRange.end){node.pause();node.currentTime=playRange.end;}
    if(playing())frame=raf(syncPreview);else{frame=0;keys.head='';paintTimelineHead();paintPreviewChrome();}
  }
  function paintPreviewChrome() {
    const range=playRange||{start:0,end:state.work?.source?.duration||0},end=host?.querySelector('[data-cmv-preview-end]');if(end)end.textContent=time(range.end);
    const toggle=host?.querySelector('[data-cmv-play-button]');if(toggle){const label=tr(playing()?'pause':'play');if(toggle.textContent!==label)toggle.textContent=label;}
  }
  function play(range) {
    const node=audio();if(!node||!state.work)return;const url=safeMusicVideoUrl(state.work.source.url);if(!url)return;
    if(node.dataset.src!==url){node.dataset.src=url;node.src=url;}
    playRange=range||null;if(range&&(node.currentTime<range.start-0.05||node.currentTime>=range.end-0.05))node.currentTime=range.start;
    void node.play().then(()=>{caf(frame);frame=raf(syncPreview);keys.head='';paintTimelineHead();paintPreviewChrome();}).catch(()=>{});
  }
  function seek(at) { const node=audio();if(!node||!state.work)return;const url=safeMusicVideoUrl(state.work.source.url);if(url&&node.dataset.src!==url){node.dataset.src=url;node.src=url;}try{node.currentTime=Math.max(0,Math.min(state.work.source.duration,at));}catch{}if(!playing())raf(syncPreview); }
  const groupRange = () => { const group=groups()[state.groupIndex]; return state.view==='group'&&group?{start:group.start,end:group.end}:null; };

  // ---- Cuts ---------------------------------------------------------------
  const frameSeconds = () => 1 / (Number(settings().fps) > 0 ? Number(settings().fps) : 24);
  function setCut(index,end) {
    const rows=sceneRows(state.work),left=rows[index],right=rows[index+1];if(!left||!right)return false;
    const step=frameSeconds(),longest=maxSceneSeconds();
    const low=Math.max(left.start+MIN_CUT_SECONDS,right.end-longest),high=Math.min(right.end-MIN_CUT_SECONDS,left.start+longest);if(high<low)return false;
    const value=Math.min(high,Math.max(low,Math.round(end/step)*step));if(Math.abs(value-left.end)<1e-9)return false;
    left.end=value;left.duration=value-left.start;right.start=value;right.duration=right.end-value;return true;
  }
  function commitCuts() {state.timingDirty=true;keys.scenes='';edited();}
  function analyzeSource() {
    const source=state.work.source,url=safeMusicVideoUrl(source.url),key=source.revision||url,win=host.ownerDocument.defaultView;
    if(!url||key===analysisKey)return;analysisKey=key;analysis=null;waveform=null;const Context=win.OfflineAudioContext||win.webkitOfflineAudioContext;if(!Context)return;
    void (async()=>{try{const bytes=await (await fetcher(url)).arrayBuffer(),decoded=await new Context(1,22050,22050).decodeAudioData(bytes);
      const samples=monoSamples(Array.from({length:decoded.numberOfChannels},(_,index)=>decoded.getChannelData(index)));
      const result=analyzeSong(samples,decoded.sampleRate,{bpmHint:Number(source.settings?.bpm)||undefined,duration:source.duration});
      if(analysisKey!==key||!host)return;analysis=result;waveform=songWaveform(samples,360);paint();}catch{/* Without an estimate, cuts move freely. */}})();
  }
  function snapCuts() {
    if(!analysis)return;const rows=sceneRows(state.work);let changed=false;
    for(let index=0;index<rows.length-1;index++){const target=nearestDownbeat(analysis,rows[index].end);if(target!==null&&setCut(index,target))changed=true;}
    if(changed){paintCutPositions();commitCuts();}
  }

  // ---- Paint --------------------------------------------------------------
  function paint() {
    if(!host)return;
    paintComposerWorkbar(host.querySelector('[data-cmv-toolbar]'),renderComposerWorkbar({kind:'music-video',tabs:state.openIds.map(id=>state.works.find(item=>item.id===id)).filter(Boolean).map(item=>({id:item.id,title:item.name})),activeId:state.activeId,disabled:busy() || state.loading,
      newAttributes:'data-cmv-action="new"',openAttributes:'data-cmv-action="open"',tabAttributes:id=>`data-cmv-action="activate" data-value="${esc(id)}"`,closeAttributes:id=>`data-cmv-action="close-work" data-value="${esc(id)}"`,
      toolsHtml:state.work?iconButton('rename',tr('rename'),'action-rename',busy())+iconButton('flush',workText('save'),'save',state.saving):''}));
    const work=Boolean(state.work);host.querySelector('.cmv-scroll').hidden=!work;host.querySelector('[data-composer-execution]').hidden=!work;const start=host.querySelector('[data-cmv-start]');start.hidden=work;
    // Reopening the last work shows a quiet loading line, not the start page.
    if(!work&&state.loading&&state.activeId){const markup=`<p class="cmv-muted cmv-loading" role="status">${esc(tr('loading'))}</p>`;if(start.innerHTML!==markup)start.innerHTML=markup;}
    else if(!work){const markup=renderComposerStart({kind:'music-video',title:tr('startTitle'),description:tr('startHelp'),openAttributes:'data-cmv-action="open"',openDisabled:state.loading,choices:[{icon:'music',label:tr('chooseSong'),description:tr('noSources'),attributes:'data-cmv-action="new"',disabled:state.loading}],toolsHtml:button('music',tr('music'))});if(start.innerHTML!==markup)start.innerHTML=markup;}
    const operationError=['failed'].includes(state.work?.operation?.status)?state.work.operation.error:'',executionError=state.work?.execution?.error,shownError=state.error || operationError || executionError?.message || executionError || '',error=host.querySelector('[data-cmv-error]');error.hidden=!shownError;error.textContent=shownError;
    if(!work)return;
    if(sceneRows(state.work).length&&!sceneRows(state.work).some(row=>row.id===state.sceneId)){state.sceneId=sceneRows(state.work)[0].id;state.groupIndex=groupOf(state.sceneId);}
    const aspect=Number(settings().width)>0&&Number(settings().height)>0?`${settings().width} / ${settings().height}`:'16 / 9';host.querySelector('.cmv-workspace').style.setProperty('--cmv-aspect',aspect);host.querySelector('.cmv-workspace').style.setProperty('--cmv-ratio',String(Number(settings().width)>0&&Number(settings().height)>0?settings().width/settings().height:16/9));
    if(lyrics()?.lines?.length)void ensureSubtitleFonts();
    paintSubtitleSummary();analyzeSource();paintTimelineHead();paintTracks();paintSteps();paintCast();paintPresentation();paintSettings();paintCenter();paintInspector();paintEffectStatus();
    const concept=host.querySelector('[data-cmv-concept]');if(concept!==host.ownerDocument.activeElement&&concept.value!==(state.work.concept||''))concept.value=state.work.concept || '';
    const models=(state.ai?.models || []).filter(item=>item.installed===true&&item.provider!=='comfy'),chooser=host.querySelector('[data-cmv-ai-model]'),modelMarkup=`<option value="">${esc(tr('defaultAi'))}</option>`+models.map(item=>`<option value="${esc(item.id)}">${esc(item.name || item.id)}</option>`).join('');if(chooser.innerHTML!==modelMarkup)chooser.innerHTML=modelMarkup;chooser.value=state.modelId;chooser.disabled=busy();
    for(const control of host.querySelectorAll('[data-cmv-setting],[data-cmv-presentation],[data-cmv-recipe],[data-cmv-profile],[data-cmv-concept]'))control.disabled=busy();
    for(const control of host.querySelectorAll('[data-cmv-scene-title],[data-cmv-scene-prompt],[data-cmv-scene-note]'))control.disabled=busy();
    paintExecution();
  }
  function paintExecution() {
    const rows=sceneRows(state.work),count=rows.length,total=done(),isActive=busy(),operation=state.work.operation||{},phase=state.work.execution?.status || 'idle';
    const transcribing=phase==='transcribing',writing=state.task==='write'||phase==='planning',saving=state.task==='save'||['saving','assembling'].includes(phase);
    const nativeActive=!writing&&!transcribing&&(activeStatuses.has(phase)||['produce','generate','save','stop'].includes(state.task));
    const savedNow=exportsOf(state.work).some(row=>row.current&&row.saveStatus==='saved'&&exportSubtitlesMatch(row));
    const title=transcribing?tr('lyricsFindingTitle'):writing?tr('writing'):state.task==='layout'?tr('layingOut'):state.saving?tr('savePending'):state.task==='stop'||state.stopRequested?tr('stopping'):saving?tr('saving'):nativeActive?tr('generating'):savedNow?tr('saved'):allDone()?tr('readyToSave'):count?tr('idle'):tr('noScenesTitle');
    const currentId=state.work.execution?.progress?.currentSceneId,currentScene=executionScene(state.work,currentId),native=currentScene?.progress,node=native?.node;
    const nodeSteps=Number.isFinite(node?.value)&&Number.isFinite(node?.max)&&node.max>0;
    const nativeFraction=Math.max(0,Math.min(1,nodeSteps?node.value/node.max:Number.isFinite(node?.percent)?node.percent/100:Number.isFinite(native?.percent)?native.percent/100:0));
    const pending=rows.filter(row=>!sceneReady(row.id)),missing=pending.filter(row=>!row.prompt?.trim()).length;
    const detail=transcribing?tr('lyricsProgress',{done:operation.progress?.completed||0,total:operation.progress?.total||'…'}):writing?tr('writingProgress',{done:operation.progress?.completedScenes||0,total:operation.progress?.totalScenes||'…'})
      :[!formValid()?tr('invalidSettings'):count?tr('progress',{done:total,total:count}):tr(ready()?'planNeeded':'generationNotReady'),missing?tr('emptyScenes',{count:missing}):'',currentScene?.title||'',isActive&&nodeSteps?`${node.label||''} ${node.value} / ${node.max}`.trim():''].filter(Boolean).join(' · ');
    paintComposerExecution(host,{state:state.error?'failed':isActive?'running':allDone()?'complete':ready()?'ready':'blocked',active:isActive,title,detail,value:transcribing?(operation.progress?.completed||0):writing||!count?null:total+nativeFraction,max:transcribing?(operation.progress?.total||null):writing||!count?null:count,progressLabel:title});
    const setAction=(name,disabled,label,hidden=false)=>{for(const element of host.querySelectorAll(`[data-composer-execution] [data-cmv-action="${name}"]`)){element.disabled=disabled;element.hidden=hidden;if(label&&element.textContent!==label)element.textContent=label;}};
    setAction('generate-remaining',isActive||!ready()||!formValid()||state.conflict||!count||pending.length===missing,tr(nativeActive&&!saving?'generating':'generateRemaining'),!count);
    setAction('preview-all',!count,tr('previewAll'),!count);
    setAction('save-film',isActive||!allDone()||savedNow||state.dirty||state.saving||state.conflict||!formValid()||subtitlesRequested()&&(!subtitleAvailable()||Boolean(subtitleFontError)),tr(saving?'saving':'save'),!count);
    setAction('stop',Boolean(state.task==='stop'||state.stopRequested),tr(state.task==='stop'||state.stopRequested?'stopping':'stop'),!isActive||state.task==='layout');
  }
  function edited({subtitlesOnly=false}={}) {subtitlePlanCache=null;state.subtitlesOnlyDirty=subtitlesOnly&&(!state.dirty||state.subtitlesOnlyDirty);editVersion++;state.dirty=true;state.error='';state.saveError='';captureRecovery();clearTimeout(saveTimer);saveTimer=setTimeout(()=>void flush().catch(()=>{}),500);paint();}
  async function flush() {
    clearTimeout(saveTimer);if(savePromise)return savePromise;if(!state.work||!state.dirty)return true;if(state.conflict)throw new Error(tr('stale'));
    const id=state.work.id;state.saving=true;paint();
    savePromise=(async()=>{while(state.dirty&&state.work?.id===id){const version=editVersion,value=state.work,castDirty=state.castDirty,sentCommon=commonSubtitleDirty?value.subtitles:null,sentScenes=sceneSubtitlePatches,captionChanges={...(commonSubtitleDirty?{subtitles:copy(subtitleSettings())}:{}),...(Object.keys(sentScenes).length?{sceneSubtitles:copy(sentScenes)}:{})},payload=state.subtitlesOnlyDirty?{revision:value.revision,...captionChanges}:{revision:value.revision,name:value.name,concept:value.concept || '',presentation:copy(presentation()),settings:copy(value.settings),subtitles:copy(subtitleSettings()),...(Object.keys(sentScenes).length?{sceneSubtitles:copy(sentScenes)}:{}),...(value.executionBinding?{executionBinding:value.executionBinding}:{}),...(castDirty?{cast:value.cast||null}:{}),...(value.plan?{scenes:sceneRows(value).map(row=>({id:row.id,title:row.title,prompt:row.prompt||'',lipSync:row.lipSync===true,kind:row.kind||'auto'}))}:{}),...(value.plan&&state.timingDirty?{timing:sceneRows(value).map(row=>({id:row.id,end:row.end}))}:{})};let data;
      try{data=await request('/api/music-video/works/'+encodeURIComponent(id),payload,{signal:null});}catch(problem){if(state.timingDirty&&problem.status===400){state.timingDirty=false;state.dirty=false;try{const current=await request('/api/music-video/works/'+encodeURIComponent(id),undefined,{signal:null});if(state.work?.id===id)rememberWork(current.work||current);}catch{}keys.scenes='';toast(problem.message||tr('cutFailed'),{kind:'error'});return false;}state.saveError=problem.message;if(problem.status===409)state.conflict=true;captureRecovery();throw problem;}
      if(state.work?.id!==id)return false;if(sentCommon&&state.work.subtitles===sentCommon)commonSubtitleDirty=false;sceneSubtitlePatches=Object.fromEntries(Object.entries(sceneSubtitlePatches).filter(([key,patch])=>patch!==sentScenes[key]));const next=data.work||data;if(castDirty)state.castDirty=false;if(version===editVersion){commonSubtitleDirty=false;sceneSubtitlePatches={};state.dirty=false;state.subtitlesOnlyDirty=false;state.timingDirty=false;if(state.recovery?.workId===id)state.recovery=null;rememberWork(next);}else{state.work={...next,name:state.work.name,concept:state.work.concept,presentation:state.work.presentation,settings:state.work.settings,subtitles:state.work.subtitles,sceneSubtitles:state.work.sceneSubtitles,executionBinding:state.work.executionBinding,cast:state.work.cast,plan:state.work.plan};updateWorkList(state.work);captureRecovery();}state.saveError='';}
      return true;})();
    try{return await savePromise;}finally{savePromise=null;state.saving=false;paint();}
  }
  function defaultSettings(catalog) {
    const fast=videoStartConfigurations(catalog).find(item=>item.settings.mode==='text'),fallback=(catalog?.recipes||[]).find(item=>item.modes?.includes('text')&&videoModelChoices(item,item.defaults).choices[0]?.ready)||(catalog?.recipes||[]).find(item=>item.modes?.includes('text'))||(catalog?.recipes||[])[0];
    const value=fast?copy(fast.settings):{...copy(fallback?.defaults||{}),recipeId:fallback?.id||'',mode:fallback?.modes?.includes('text')?'text':fallback?.modes?.[0]||'text'};
    return {...value,generateAudio:false,sourceId:value.sourceId||'',lastSourceId:'',output:{...value.output,format:'mp4',folder:'AWIW/MusicVideo',embedWorkflow:true}};
  }
  async function refreshEnvironment(id) { state.catalog=await request(`/api/comfy/environments/${encodeURIComponent(id)}/video/catalog`); }
  async function refresh() {
    const own=epoch;state.loading=true;paint();
    try{const results=await Promise.allSettled([request('/api/comfy/environments'),request('/api/music-video/status'),request('/api/music-video/works')]);if(own!==epoch)return;
      if(results[0].status==='fulfilled')state.environments=results[0].value.items||[];
      if(results[1].status==='fulfilled')state.ai=results[1].value;
      if(results[2].status==='fulfilled'){state.works=(results[2].value.items||[]).filter(item=>!item.deletedAt);state.openIds=state.openIds.filter(id=>state.works.some(item=>item.id===id));}
      if(state.work)try{await refreshEnvironment(state.work.environmentId);}catch(problem){state.catalog=null;state.error=problem.message;}
      else if(results[2].status==='rejected')throw results[2].reason;
    }catch(problem){if(own===epoch)state.error=problem.message;}finally{if(own===epoch){state.loading=false;paint();}}
  }
  async function activate(id) {
    if(!opaque(id))return false;if(busy()){toast(tr('busy'));return false;}await flush();const own=epoch;state.loading=true;paint();
    try{const data=await request('/api/music-video/works/'+encodeURIComponent(id));if(own!==epoch)return false;resetView();rememberWork(data.work||data);state.dirty=false;state.saveError='';state.conflict=false;state.error='';state.suggestions={};state.notes={};state.sceneId=sceneRows(state.work)[0]?.id||'';state.groupIndex=0;state.view='group';state.exportId=exportsOf(state.work).at(-1)?.id||'';recoverEdits();try{await refreshEnvironment(state.work.environmentId);}catch(problem){state.catalog=null;state.error=problem.message;}return true;}
    finally{if(own===epoch){state.loading=false;paint();}}
  }
  async function createFromAsset(assetId,chosenEnvironmentId='') {
    if(!opaque(assetId))throw new Error(tr('error'));if(busy())throw new Error(tr('busy'));await flush();
    state.loading=true;paint();try{
      if(!state.environments.length){const data=await request('/api/comfy/environments');state.environments=data.items||[];}
      const binding=chosenEnvironmentId?{environmentId:chosenEnvironmentId,executionBinding:composerEnvironmentBinding(state.environments,chosenEnvironmentId)}:newComposerEnvironment(state.environments),source=await request('/api/music-video/sources/'+encodeURIComponent(assetId));
      let catalog=null;try{catalog=await request(`/api/comfy/environments/${encodeURIComponent(binding.environmentId)}/video/catalog`);}catch{}
      const record=source.source||source,value=await request('/api/music-video/works',{assetId,environmentId:binding.environmentId,...(binding.executionBinding?{executionBinding:binding.executionBinding}:{}),name:tr('newName',{name:record.name||record.filename||assetId}).slice(0,160),settings:defaultSettings(catalog),presentation:defaultPresentation(),concept:''});
      resetView();rememberWork(value.work||value);state.catalog=catalog;state.dirty=false;state.conflict=false;state.sceneId='';state.groupIndex=0;state.view='group';state.exportId='';state.saveError='';state.error='';state.suggestions={};state.notes={};return true;
    }finally{state.loading=false;paint();}
  }
  // One server action that returns the work; the view keeps the selected scene.
  async function mutate(suffix,body={},{task=suffix.slice(1)}={}) {await flush();const own=epoch,id=state.work.id;state.task=task;state.error='';paint();try{const data=await request(workPath(suffix),{revision:state.work.revision,...body});if(own!==epoch)return data;rememberWork(data.work||data);if(suffix==='/save'){state.exportId='';}for(const key of ['cards','scenes','center-head','steps'])delete keys[key];return data;}finally{if(state.work?.id===id&&state.task===task)state.task='';if(own===epoch)paint();}}
  async function produce() {
    if(!state.work||busy()||!ready()||!formValid()||state.conflict)return;
    await mutate('/produce',state.modelId?{modelId:state.modelId}:{},{task:'produce'});
  }
  async function generateRemaining() {
    const ids=sceneRows(state.work).filter(row=>!sceneReady(row.id)&&row.prompt?.trim()).map(row=>row.id);if(!ids.length)return;
    await mutate('/generate',{sceneIds:ids,autoSave:false},{task:'generate'});
  }
  async function writeScenes(body,{task='write'}={}) {
    await flush();const id=state.work.id;state.task=task;state.error='';paint();
    try{const data=await request(workPath('/write'),{revision:state.work.revision,...(state.modelId?{modelId:state.modelId}:{}),...body});if(state.work?.id!==id)return null;rememberWork(data.work);for(const key of ['cards','scenes','steps','inspector'])delete keys[key];return data;}
    finally{if(state.work?.id===id)state.task='';paint();}
  }
  async function poll() {
    if(!host||polling||!state.work||state.dirty||state.saving||state.task&&state.task!=='write'||!busy())return;polling=true;const own=epoch,id=state.work.id,version=editVersion;
    try{const data=await request('/api/music-video/works/'+encodeURIComponent(id));if(own===epoch&&state.work?.id===id&&version===editVersion&&!state.dirty){rememberWork(data.work||data);paint();}}catch(problem){if(own===epoch&&problem.name!=='AbortError'){state.error=problem.message;paint();}}finally{polling=false;}
  }

  // ---- Dialogs ------------------------------------------------------------
  function closeDialog(dialog) {if(dialog){try{dialog.close();}catch{}dialog.remove();}}
  function openDialog(className,html) {const dialog=host.ownerDocument.createElement('dialog');dialog.className='composer-work-dialog '+className;dialog.innerHTML=html;dialog.addEventListener('cancel',event=>{event.preventDefault();closeDialog(dialog);});host.querySelector('[data-cmv-dialogs]').append(dialog);dialog.showModal();return dialog;}
  function openLyricTiming(index) {
    const line=lyrics()?.lines?.[index];if(busy()||!Number.isSafeInteger(index)||!line)return;
    closeDialog(lyricTimingDialog);lyricTimingEdit={workId:state.work.id,sourceRevision:state.work.source.revision,index,text:line.text};
    lyricTimingDialog=openDialog('cmv-lyric-timing-dialog',`<header class="cmv-heading"><h2>${esc(tr('lyricTimingEdit'))}</h2>${iconButton('close-dialog',tr('close'),'x')}</header><p class="cmv-lyric-timing-text">${esc(line.text)}</p><div class="cmv-lyric-timing-fields">${['start','end'].map(key=>`<label class="field"><span>${esc(tr('lyricTiming_'+key))}</span><div class="cmv-lyric-timing-value"><input type="number" data-cmv-lyric-time="${key}" aria-label="${esc(tr('lyricTiming_'+key))}" min="0" max="${state.work.source.duration}" step=".001" value="${line[key]}" required><button type="button" class="cmv-caption-reset" data-cmv-action="lyric-timing-playhead" data-value="${key}" title="${esc(tr('lyricTimingPlayhead'))}" aria-label="${esc(tr('lyricTimingPlayhead')+': '+tr('lyricTiming_'+key))}">${icon('history')}</button></div></label>`).join('')}</div><p class="cmv-error" data-cmv-lyric-timing-error role="alert" hidden></p><footer class="cmv-actions">${button('close-dialog',tr('cancel'),{small:true})}${button('lyric-timing-save',tr('lyricTimingSave'),{primary:true,small:true})}</footer>`);
  }
  async function saveLyricTiming(dialog) {
    if(dialog!==lyricTimingDialog||!lyricTimingEdit||dialog.dataset.saving)return;
    const edit=lyricTimingEdit,start=Number(dialog.querySelector('[data-cmv-lyric-time="start"]').value),end=Number(dialog.querySelector('[data-cmv-lyric-time="end"]').value),error=dialog.querySelector('[data-cmv-lyric-timing-error]');
    error.hidden=true;
    if(![...dialog.querySelectorAll('input')].every(node=>node.checkValidity())||!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>state.work?.source?.duration){error.textContent=tr('lyricTimingInvalid');error.hidden=false;return;}
    dialog.dataset.saving='1';for(const node of dialog.querySelectorAll('input,button'))node.disabled=true;
    let own=epoch;
    try {
      await flush();if(own!==epoch||state.work?.id!==edit.workId||state.work.source.revision!==edit.sourceRevision||lyrics()?.lines?.[edit.index]?.text!==edit.text)throw new Error(tr('lyricTimingChanged'));
      if(busy())throw new Error(tr('busy'));state.task='lyrics-timing';paint();
      const data=await request(workPath('/lyrics/timing'),{revision:state.work.revision,sourceRevision:state.work.source.revision,lines:[{index:edit.index,start,end}]});
      if(own!==epoch||state.work?.id!==edit.workId)return;
      rememberWork(data.work||data);for(const key of ['cards','scenes','center-head','steps','inspector'])delete keys[key];syncSectionSubtitle();syncFinalSubtitles();closeDialog(dialog);lyricTimingDialog=null;lyricTimingEdit=null;
    }catch(problem){if(dialog.isConnected){error.textContent=problem.message||tr('error');error.hidden=false;}}
    finally{if(state.work?.id===edit.workId&&state.task==='lyrics-timing')state.task='';delete dialog.dataset.saving;for(const node of dialog.querySelectorAll('input,button'))node.disabled=false;if(own===epoch&&host)paint();}
  }
  async function showWorks() {
    await flush();const data=await request('/api/music-video/works');state.works=(data.items||[]).filter(item=>!item.deletedAt);paint();
    openDialog('composer-saved-work-dialog',`<header class="cmv-heading"><h2>${esc(tr('open'))}</h2>${button('close-dialog',tr('close'))}</header><div class="composer-work-dialog-list">${state.works.length?state.works.map(item=>renderSavedWorkRow({id:item.id,title:item.name,date:new Date(item.updatedAt).toLocaleString(),detail:time(item.source?.duration),openAttributes:`data-cmv-action="choose-work" data-value="${esc(item.id)}"`})).join(''):`<p>${esc(tr('noWorks'))}</p>`}</div>`);
  }
  function layoutPlanFor(bars) {
    const found=lyrics();return sectionCuts({sections:found?.sections?.map(row=>({label:row.label,start:row.start,end:row.end})),duration:state.work.source.duration,downbeats:analysis?.downbeats||[],bpm:analysis?.bpm||0,bars,maxSeconds:Math.min(maxSceneSeconds(),15)});
  }
  function openLayout() {
    if(busy())return;const rows=sceneRows(state.work),bars=4,preview=layoutPlanFor(bars);
    const dialog=openDialog('cmv-layout-dialog',`<header class="cmv-heading"><h2>${esc(tr(lyrics()?'layoutFromSections':'layoutFromBars'))}</h2>${button('close-dialog',tr('close'))}</header><p class="cmv-muted">${esc(tr(lyrics()?'layoutHelpSections':'layoutHelpBars'))}</p><label class="field"><span>${esc(tr('barsPerScene'))}</span><select data-cmv-layout-bars>${[2,4,6,8].map(value=>`<option value="${value}"${value===bars?' selected':''}>${esc(tr('barsCount',{bars:value}))}${analysis?` · ${tr('secondsValue',{seconds:seconds(value*barSeconds())})}`:''}</option>`).join('')}</select></label><p class="cmv-layout-count" data-cmv-layout-count>${esc(tr('layoutCount',{count:preview.cuts.length+1}))}</p>${rows.length?`<p class="cmv-warning">${esc(tr('layoutReplaces',{count:rows.length}))}</p>`:''}<footer class="cmv-actions">${button('close-dialog',tr('cancel'))}${button('layout-apply',tr('layoutApply'),{primary:true})}</footer>`);
    dialog.querySelector('[data-cmv-layout-bars]').addEventListener('change',event=>{dialog.querySelector('[data-cmv-layout-count]').textContent=tr('layoutCount',{count:layoutPlanFor(+event.target.value).cuts.length+1});});
  }
  async function applyLayout(dialog) {
    const bars=+dialog.querySelector('[data-cmv-layout-bars]').value||4,plan=layoutPlanFor(bars);closeDialog(dialog);
    await mutate('/layout',{cuts:plan.cuts,titles:plan.titles.length===plan.cuts.length+1?plan.titles.map(title=>title.slice(0,160)):undefined},{task:'layout'});
    state.sceneId=sceneRows(state.work)[0]?.id||'';state.groupIndex=0;state.view='group';state.suggestions={};paint();
  }
  async function openCast() {
    if(busy())return;const dialog=openDialog('cmv-cast-dialog',`<header class="cmv-heading"><h2>${esc(tr('chooseCharacter'))}</h2>${button('close-dialog',tr('close'))}</header><p class="cmv-muted">${esc(tr('castDialogHelp'))}</p><div class="composer-work-dialog-list" data-cmv-cast-list><p role="status">${esc(tr('loading'))}</p></div>`);castPicker=dialog;
    try{const data=await request('/api/character-studio/collection');const items=(data.state?.items||data.collection?.state?.items||[]).filter(item=>item&&typeof item==='object');
      state.characters=items.map(item=>({id:item.id,name:item.name||tr('unnamedCharacter'),references:REFERENCE_VIEWS.map(view=>({view,...item.references?.[view]})).filter(row=>row.approved===true&&opaque(row.assetId))})).filter(item=>opaque(item.id)&&item.references.length);
      const list=dialog.querySelector('[data-cmv-cast-list]');if(!list)return;
      list.innerHTML=state.characters.length?state.characters.map(item=>`<article class="cmv-character-row"><img src="/api/gallery/images/${encodeURIComponent(item.references[0].assetId)}/thumbnail" alt=""><div><strong>${esc(item.name)}</strong><span class="cmv-muted">${esc(tr('castPictures',{count:Math.min(3,item.references.length)}))}</span></div>${button('cast-choose',tr('useCharacter'),{value:item.id,small:true,primary:item.id===state.work.cast?.characterId})}</article>`).join(''):`<p class="cmv-muted">${esc(tr('noCharacters'))}</p>${button('characters',tr('openCharacters'),{small:true})}`;
    }catch(problem){const list=dialog.querySelector('[data-cmv-cast-list]');if(list)list.innerHTML=`<p class="cmv-error">${esc(problem.message)}</p>`;}
  }
  async function chooseCast(characterId,dialog) {
    const character=state.characters?.find(item=>item.id===characterId);if(!character||!state.work)return;
    // A character needs a model that takes reference pictures. Switch to the
    // installed one (FastH3 Omni first) rather than refusing the choice.
    let switched=null;
    if(!recipe()?.modes?.includes('reference')){const candidates=recipes().filter(row=>row.available!==false&&row.modes?.includes('reference'));switched=candidates.find(row=>row.id==='fasth3-omni')||candidates[0];if(!switched)throw new Error(tr('castNeedsReference'));}
    const environment=state.work.environmentId,id=state.work.id,chosen=character.references.slice(0,3),references=[];
    for(const row of chosen){const data=await request(`/api/comfy/environments/${encodeURIComponent(environment)}/video/sources`,{assetId:row.assetId});const source=data.source||data;if(!opaque(source.id))throw new Error(tr('error'));references.push({view:row.view,assetId:row.assetId,sourceId:source.id});}
    if(state.work?.id!==id)return;closeDialog(dialog);castPicker=null;
    const base=switched?{...copy(switched.defaults),recipeId:switched.id,sourceId:'',lastSourceId:'',generateAudio:false,output:{...settings().output,format:'mp4'}}:state.work.settings;
    state.work.cast={characterId:character.id,name:character.name.slice(0,160),references};state.work.settings={...base,mode:'reference',referenceSourceIds:references.map(row=>row.sourceId)};if(switched){keys.settings='';toast(tr('castModelSwitched',{model:switched.name||switched.id}));}state.castDirty=true;keys.cast='';edited();await flush();
  }
  function paintPicker() {if(!songPicker)return;songPicker.querySelector('[data-cmv-song-error]').textContent=sourceError;songPicker.querySelector('[data-cmv-song-list]').innerHTML=sourceLoading?`<p role="status">${esc(tr('loading'))}</p>`:sourceItems.length?sourceItems.map(item=>`<article class="cmv-asset-row"><div><strong>${esc(item.file||item.name||item.id)}</strong><small class="cmv-muted">${esc([time(item.duration),item.sourceName,item.folder].filter(Boolean).join(' · '))}</small></div>${button('choose-song',tr('useSong'),{value:item.id,disabled:state.loading||item.availability!=='available'})}</article>`).join(''):`<p class="cmv-muted">${esc(tr('noSongs'))}</p>`;songPicker.querySelector('[data-cmv-song-pages]').innerHTML=`<span class="cmv-muted">${esc(tr('range',{start:sourceTotal?sourceOffset+1:0,end:Math.min(sourceTotal,sourceOffset+sourceItems.length),total:sourceTotal}))}</span><div class="cmv-actions">${button('song-previous',tr('previous'),{disabled:sourceLoading||!sourceOffset})}${button('song-next',tr('next'),{disabled:sourceLoading||sourceOffset+24>=sourceTotal})}</div>`;}
  async function loadSongs() {if(!songPicker)return;const revision=++pickerRevision;pickerRequest?.abort();pickerRequest=new AbortController();sourceLoading=true;sourceError='';paintPicker();try{const params=new URLSearchParams({mediaType:'audio',q:sourceQuery,offset:String(sourceOffset),limit:'24',sort:'recent'}),data=await request('/api/gallery/images?'+params,undefined,{signal:pickerRequest.signal});if(revision!==pickerRevision||!songPicker)return;sourceItems=(data.items||[]).filter(item=>item.mediaType==='audio');sourceTotal=data.total||0;}catch(problem){if(revision===pickerRevision&&problem.name!=='AbortError'){sourceError=problem.message;sourceItems=[];sourceTotal=0;}}finally{if(revision===pickerRevision){sourceLoading=false;paintPicker();}}}
  function chooseSong() {
    if(busy()){toast(tr('busy'));return;}closeSongPicker();sourceQuery='';sourceOffset=0;sourceItems=[];sourceTotal=0;
    try{state.creationEnvironmentId=newComposerEnvironment(state.environments).environmentId;}catch{state.creationEnvironmentId='';}
    songPicker=host.ownerDocument.createElement('dialog');songPicker.className='composer-work-dialog cmv-picker';songPicker.setAttribute('aria-label',tr('chooseSong'));
    songPicker.innerHTML=`<header class="cmv-heading"><h2>${esc(tr('chooseSong'))}</h2>${button('close-song-picker',tr('close'))}</header><p class="cmv-muted">${esc(tr('sourceTypes'))}</p><label class="field"><span>${esc(tr('environment'))}</span><select data-cmv-new-environment>${state.environments.map(row=>`<option value="${esc(row.id)}"${row.id===state.creationEnvironmentId?' selected':''}>${esc(row.name||row.id)}</option>`).join('')}</select></label><label class="field"><span class="sr-only">${esc(tr('searchSongs'))}</span><input type="search" data-cmv-song-query placeholder="${esc(tr('searchSongs'))}"></label><p class="cmv-error" data-cmv-song-error role="alert"></p><div class="composer-work-dialog-list" data-cmv-song-list></div><footer data-cmv-song-pages></footer>`;
    songPicker.addEventListener('cancel',event=>{event.preventDefault();closeSongPicker();});host.querySelector('[data-cmv-dialogs]').append(songPicker);songPicker.showModal();void loadSongs();
  }
  function closeSongPicker() {pickerRevision++;pickerRequest?.abort();clearTimeout(pickerTimer);closeDialog(songPicker);songPicker=null;}
  function rename() {if(renameInPlace(host.querySelector('[data-cwb-pill]'),{value:state.work.name||'',label:tr('name'),onKeep:next=>{state.work.name=next;edited();void flush().catch(report);}}))return;const dialog=openDialog('',`<form><header><h2>${esc(tr('rename'))}</h2></header><label class="field"><span>${esc(tr('name'))}</span><input name="name" maxlength="160" required value="${esc(state.work.name)}"></label><footer>${button('close-dialog',tr('close'))}<button type="submit" class="button primary">${esc(tr('confirm'))}</button></footer></form>`);dialog.addEventListener('submit',event=>{event.preventDefault();state.work.name=dialog.querySelector('input').value.trim();edited();closeDialog(dialog);void flush().catch(report);});}
  function report(problem) {if(problem.name==='AbortError')return;state.error=problem.message||tr('error');paint();toast(state.error,{kind:'error'});}
  const imagePicker=createImageEditSourcePicker({escapeHtml:esc,icon,fetcher,assetsOnly:true,onChoose:async value=>{if(!state.work||busy())throw new Error(tr('busy'));const id=state.work.id,environment=state.work.environmentId,data=await request(`/api/comfy/environments/${encodeURIComponent(environment)}/video/sources`,{assetId:value.assetId});if(state.work?.id!==id||state.work.environmentId!==environment)throw new Error(tr('busy'));const source=data.source||data;state.work.settings.sourceId=source.id;edited();return true;}});
  function selectScene(id,{seekTo=true}={}) {
    if(!sceneRows(state.work).some(row=>row.id===id))return;state.sceneId=id;state.exportId='';if(state.view==='final')state.view='group';
    const index=groupOf(id);if(index!==state.groupIndex){state.groupIndex=index;}
    const row=sceneRows(state.work).find(item=>item.id===id);if(seekTo&&row&&!playing())seek(row.start+0.05);
    paint();revealCard();
  }
  // Keep the selected scene visible in the sideways strip without scrolling
  // any column or the page.
  function revealCard() {
    const strip=host?.querySelector('[data-cmv-cards]'),card=[...(strip?.children||[])].find(node=>node.dataset?.cmvScene===state.sceneId);if(!strip||!card)return;
    const left=card.offsetLeft,right=left+card.offsetWidth;if(left<strip.scrollLeft)strip.scrollLeft=Math.max(0,left-8);else if(right>strip.scrollLeft+strip.clientWidth)strip.scrollLeft=right-strip.clientWidth+8;
  }
  async function action(name,value,element) {
    if(['close-dialog','close-song-picker'].includes(name)){if(name==='close-song-picker')closeSongPicker();else{const dialog=element.closest('dialog');closeDialog(dialog);if(dialog===castPicker)castPicker=null;if(dialog===subtitleDialog)subtitleDialog=null;if(dialog===lyricTimingDialog){lyricTimingDialog=null;lyricTimingEdit=null;}}return;}
    if(name==='lyric-timing-open'){openLyricTiming(Number(value));return;}
    if(name==='lyric-timing-playhead'){const dialog=element.closest('dialog'),field=dialog?.querySelector(`[data-cmv-lyric-time="${value}"]`);if(dialog===lyricTimingDialog&&field){field.value=Math.min(state.work.source.duration,Math.max(0,audio()?.currentTime||0)).toFixed(3);field.dispatchEvent(new (view().Event)('input',{bubbles:true}));}return;}
    if(name==='lyric-timing-save'){await saveLyricTiming(element.closest('dialog'));return;}
    if(name==='new'){await flush();chooseSong();return;}
    if(name==='open'){await showWorks();return;}
    if(name==='choose-song'){await createFromAsset(value,state.creationEnvironmentId);closeSongPicker();return;}
    if(name==='song-next'||name==='song-previous'){sourceOffset=Math.max(0,sourceOffset+(name==='song-next'?24:-24));await loadSongs();return;}
    if(name==='activate'||name==='choose-work'){if(await activate(value))closeDialog(element.closest('dialog'));return;}
    if(name==='close-work'){if(busy())return;await flush();state.openIds=state.openIds.filter(id=>id!==value);if(value===state.activeId){resetView();state.work=null;state.activeId='';const next=state.openIds.at(-1);if(next)await activate(next);}persist();paint();return;}
    if(name==='music'){navigate('composer','music');return;}
    if(name==='characters'){navigate('composer','character');return;}
    if(name==='ai-setup'){aiSetup.open();return;}
    if(name==='refresh'){await refresh();return;}
    if(!state.work)return;
    if(name==='subtitle-font-retry'){subtitleFontError='';subtitleFonts=[];loadedSubtitleFonts.clear();await ensureSubtitleFonts();return;}
    if(name==='subtitle-download'){await downloadSubtitles(value);return;}
    if(name==='subtitle-common-open'){openSubtitleSettings();return;}
    if(name==='subtitle-effect-retry'){clearEffectMasks();syncSectionSubtitle();syncFinalSubtitles();return;}
    if(name==='subtitle-effect-preview'){const sceneId=element.closest('[data-cmv-caption-scope]')?.dataset.scene,cues=subtitlePlan().cues,cue=cues.find(row=>row.sceneId===(sceneId||state.sceneId))||(!sceneId?cues[0]:null);if(!cue)return;closeDialog(subtitleDialog);subtitleDialog=null;state.view='group';state.sceneId=cue.sceneId;state.groupIndex=groupOf(cue.sceneId);seek(cue.fadeStart+.001);play({start:cue.fadeStart,end:cue.fadeEnd});paint();return;}
    if(name==='subtitle-scene-reset'){setSceneSubtitles(value,null);return;}
    if(name==='subtitle-field-reset'){
      const id=element.dataset.scene;if(id)setSceneSubtitles(id,updateSubtitleField({...state.work.sceneSubtitles?.[id]},value,'inherit'));else setSubtitleField(element,value,'inherit');return;
    }
    if(name==='subtitle-mode'||name==='subtitle-preset'){
      if(busy()||name==='subtitle-mode'&&value==='burn'&&!subtitleAvailable())return;
      setSubtitleField(element,name==='subtitle-mode'?'mode':'preset',value);return;
    }
    if(name==='flush'){await flush();return;}
    if(name==='rename'){rename();return;}
    if(name==='video-asset'){navigate('assets','videos?asset='+encodeURIComponent(value));return;}
    if(name==='hub'){navigate('comfy',modelHubTarget({environmentId:state.work.environmentId,bundleId:settings().recipeId,returnTo:'director/music-video'}));return;}
    if(name==='toggle-song'){if(playing()){stopPlayback();paint();}else play(null);return;}
    if(name==='toggle-play'){if(playing()){stopPlayback();paint();}else play(groupRange());return;}
    if(name==='preview-all'){state.view=state.view==='final'?'group':state.view;seek(0);play(null);paint();return;}
    if(name==='preview-prev'||name==='preview-next'){const rows=sceneRows(state.work),current=sceneAt(audio()?.currentTime||0),index=rows.indexOf(current)+(name==='preview-next'?1:-1),row=rows[Math.max(0,Math.min(rows.length-1,index))];if(row){seek(row.start+0.02);selectScene(row.id,{seekTo:false});}return;}
    if(name==='prepare-lyrics'){lyricAlignmentHub();return;}
    if(name==='find-lyrics'){if(!lyricAlignmentReady()){lyricAlignmentHub();return;}await mutate('/lyrics',{},{task:'lyrics-start'});return;}
    if(name==='layout-open'){openLayout();return;}
    if(name==='layout-apply'){await applyLayout(element.closest('dialog'));return;}
    if(name==='cast-open'){await openCast();return;}
    if(name==='cast-choose'){element.disabled=true;try{await chooseCast(value,element.closest('dialog'));}finally{element.disabled=false;}return;}
    if(name==='cast-clear'){delete state.work.cast;state.work.settings={...state.work.settings,referenceSourceIds:[],...(settings().mode==='reference'?{mode:recipe()?.modes?.includes('text')?'text':settings().mode}:{})};state.castDirty=true;keys.cast='';edited();return;}
    if(name==='write-empty'){const all=written()===sceneRows(state.work).length;await writeScenes(all?{}:{onlyEmpty:true});return;}
    if(name==='rewrite-scene'){const note=(state.notes[value]||'').trim(),row=sceneRows(state.work).find(item=>item.id===value);const data=await writeScenes({sceneIds:[value],...(note?{note}:{}),apply:!row?.prompt?.trim()?true:false});const suggestion=data?.written?.find(item=>item.sceneId===value)?.prompt;if(suggestion&&row?.prompt?.trim())state.suggestions={...state.suggestions,[value]:suggestion};delete keys.inspector;paint();return;}
    if(name==='suggestion-apply'){const row=sceneRows(state.work).find(item=>item.id===value),suggestion=state.suggestions[value];if(row&&suggestion){row.prompt=suggestion;const next={...state.suggestions};delete next[value];state.suggestions=next;delete keys.inspector;edited();}return;}
    if(name==='suggestion-discard'){const next={...state.suggestions};delete next[value];state.suggestions=next;delete keys.inspector;paint();return;}
    if(name==='generate'){await produce();return;}
    if(name==='generate-remaining'){await generateRemaining();return;}
    if(name==='regenerate'){await mutate('/generate',{sceneIds:[value],autoSave:false},{task:'generate'});state.sceneId=value;paint();return;}
    if(name==='select-take'){await mutate('/take',{sceneId:state.sceneId,promptId:value},{task:'take'});return;}
    if(name==='stop'){await mutate('/stop',{},{task:'stop'});return;}
    if(name==='save-film'){await mutate('/save',{},{task:'save'});state.view='final';paint();return;}
    if(name==='select-scene'){selectScene(value);return;}
    if(name==='scene-prev'||name==='scene-next'){const rows=sceneRows(state.work),index=sceneIndex(state.sceneId)+(name==='scene-next'?1:-1);if(rows[index])selectScene(rows[index].id);return;}
    if(name==='select-section'){const sections=lyrics()?.sections||[],section=sections[+value];if(!section)return;const list=groups(),index=list.findIndex(group=>Math.abs(group.start-section.start)<0.01||group.scenes.some(row=>(row.start+row.end)/2>=section.start&&(row.start+row.end)/2<section.end));state.view='group';if(index>=0){state.groupIndex=index;state.sceneId=list[index].scenes[0].id;}if(!playing())seek(section.start);paint();return;}
    if(name==='group-prev'||name==='group-next'){const list=groups();state.groupIndex=Math.max(0,Math.min(list.length-1,state.groupIndex+(name==='group-next'?1:-1)));const group=list[state.groupIndex];if(group){state.sceneId=group.scenes[0].id;if(!playing())seek(group.start);}paint();return;}
    if(name==='view'){if(state.view==='final'&&value!=='final')host.querySelector('[data-cmv-final-video]')?.pause();state.view=value;if(value==='final'){stopPlayback();state.exportId=state.exportId||exportsOf(state.work).at(-1)?.id||'';}paint();return;}
    if(name==='snap-cuts'){if(!busy())snapCuts();return;}
    if(name==='scene-kind'){const row=sceneRows(state.work).find(item=>item.id===state.sceneId);if(!row||busy())return;if(value==='auto')delete row.kind;else row.kind=value;if(row.kind==='imagery'&&row.lipSync)row.lipSync=false;delete keys.inspector;edited();return;}
    if(name==='split-scene'||name==='merge-scene'||name==='split-at-playhead'){
      const at=audio()?.currentTime||0,row=name==='split-at-playhead'?sceneAt(at):sceneRows(state.work).find(item=>item.id===value);if(!row||busy())return;
      const inside=at>row.start+MIN_CUT_SECONDS&&at<row.end-MIN_CUT_SECONDS,cut=inside?at:row.start+(row.end-row.start)/2,snapped=analysis?nearestDownbeat(analysis,cut,0.35)??cut:cut;
      const data=await mutate('',name==='merge-scene'?{merge:{id:row.id}}:{split:{id:row.id,at:snapped>row.start+MIN_CUT_SECONDS&&snapped<row.end-MIN_CUT_SECONDS?snapped:cut}},{task:'scene-edit'});
      if(data){const rows=sceneRows(state.work);if(name!=='merge-scene'){const index=rows.findIndex(item=>item.id===row.id);state.sceneId=rows[index+1]?.id||row.id;}else state.sceneId=row.id;state.groupIndex=groupOf(state.sceneId);paint();}
      return;}
    if(name==='select-export'){state.exportId=value;paint();return;}
    if(name==='image'){imagePicker.openAssets();return;}
    if(name==='remove-image'){state.work.settings.sourceId='';edited();}
  }
  function input(event) {
    const node=event.target;if(node.matches('[data-cmv-song-query]')){sourceQuery=node.value;sourceOffset=0;clearTimeout(pickerTimer);pickerTimer=setTimeout(()=>void loadSongs(),180);return;}
    if(!state.work||busy())return;
    if(node.matches('[data-cmv-caption]')){
      if(!node.checkValidity())return;const key=node.dataset.cmvCaption,value=node.type==='range'?node.valueAsNumber:node.value;
      setSubtitleField(node,key,value);
      const scope=node.closest('[data-cmv-caption-scope]'),id=scope?.dataset.scene,resolved=id?sceneSubtitleSettings(id):subtitleSettings();
      for(const output of scope?.querySelectorAll('[data-cmv-caption-output]')||[]){const field=output.dataset.cmvCaptionOutput;output.textContent=field.startsWith('fade')?Number(resolved[field]).toFixed(2)+'s':field==='effects.intensity'?Math.round(subtitleEffects(resolved).intensity*100)+'%':subtitleField(resolved,field);}return;
    }
    if(node.matches('[data-cmv-scene-note]')){state.notes={...state.notes,[node.dataset.cmvSceneNote]:node.value};return;}
    if(node.matches('[data-cmv-concept]')){state.work.concept=node.value;edited();return;}
    if(node.matches('[data-cmv-presentation]')){
      if(!node.checkValidity()){paint();return;}
      const key=node.dataset.cmvPresentation,value=node.type==='number'?node.valueAsNumber:node.value;
      state.work.presentation={...presentation(),[key]:value};edited();return;
    }
    if(node.matches('[data-cmv-scene-length]')){const rows=sceneRows(state.work),index=rows.findIndex(row=>row.id===node.dataset.cmvSceneLength),value=node.valueAsNumber;if(index<0||!Number.isFinite(value)||value<MIN_CUT_SECONDS)return;
      const row=rows[index],changed=index<rows.length-1?setCut(index,row.start+value):setCut(index-1,row.end-value);if(changed){paintCutPositions();commitCuts();}return;}
    if(node.matches('[data-cmv-scene-title],[data-cmv-scene-prompt]')){const id=node.dataset.cmvSceneTitle||node.dataset.cmvScenePrompt,row=sceneRows(state.work).find(item=>item.id===id);if(row){row[node.dataset.cmvSceneTitle?'title':'prompt']=node.value;edited();}return;}
    if(node.matches('[data-cmv-setting]')){
      if(!node.checkValidity()){paint();return;}const key=node.dataset.cmvSetting,value=node.type==='number'?node.valueAsNumber:node.value;if(node.type==='number'&&!Number.isFinite(value))return;
      if(key==='sceneSeconds'){const limits=videoFrameLimits(recipe(),settings());state.work.settings.frames=requestedVideoFrameCount(value,settings().fps,{frameStep:limits?.step||8,frameOffset:limits?.offset??1});}
      else if(key==='outputFolder')state.work.settings.output={...settings().output,folder:value};
      else {if(key==='fps'){const duration=settings().frames/settings().fps,limits=videoFrameLimits(recipe(),settings());state.work.settings.frames=requestedVideoFrameCount(duration,value,{frameStep:limits?.step||8,frameOffset:limits?.offset??1});}state.work.settings[key]=value;if(key==='mode'){state.work.settings.sourceId='';if(value!=='reference')state.work.settings.referenceSourceIds=[];}}
      edited();
    }
  }
  async function change(event) {
    const node=event.target;if(node.matches('[data-cmv-new-environment]')){state.creationEnvironmentId=node.value;return;}if(!state.work||busy())return;
    if(node.matches('[data-cmv-ai-model]')){state.modelId=node.value;return;}
    if(node.matches('[data-cmv-scene-lipsync]')){const row=sceneRows(state.work).find(item=>item.id===node.dataset.cmvSceneLipsync);if(row){row.lipSync=node.checked;delete keys.inspector;edited();}return;}
    if(node.matches('[data-cmv-recipe]')){const row=state.catalog.recipes.find(item=>item.id===node.value);if(!row)return;state.work.settings={...copy(row.defaults),recipeId:row.id,mode:row.modes?.includes('reference')&&state.work.cast?'reference':row.modes?.includes('text')?'text':row.modes?.[0]||'text',sourceId:'',lastSourceId:'',referenceSourceIds:row.modes?.includes('reference')&&state.work.cast?state.work.cast.references.map(item=>item.sourceId):[],generateAudio:false,output:{...settings().output,format:'mp4'}};keys.settings='';edited();return;}
    if(node.matches('[data-cmv-profile]')){const profile=recipe()?.samplingProfiles?.find(row=>row.id===node.value);if(!profile)return;state.work.settings.samplingProfileId=profile.id;state.work.settings.steps=profile.steps || settings().steps;state.work.settings.loras=samplingProfileLoras(recipe(),settings().loras||[],profile.id);edited();return;}
    if(node.tagName==='SELECT'&&!node.matches('[data-cmv-layout-bars]'))input(event);
  }
  async function mount(element) {
    unmount();host=element;const own=epoch;controller=new (host.ownerDocument.defaultView.AbortController)();host.innerHTML=markup();host.querySelector('[data-cmv-presentation-slot]').innerHTML=presentationMarkup();imagePicker.mount(host.querySelector('[data-cmv-dialogs]'));
    const cutTime=event=>{const bar=host.querySelector('[data-cmv-cutbar]').getBoundingClientRect();return Math.max(0,Math.min(1,(event.clientX-bar.left)/bar.width))*state.work.source.duration;};
    host.addEventListener('pointerdown',event=>{const handle=event.target.closest('[data-cmv-cut]');if(!handle||!state.work||busy()||handle.getAttribute('aria-disabled'))return;event.preventDefault();cutDrag={index:+handle.dataset.cmvCut,moved:false};handle.setPointerCapture?.(event.pointerId);handle.classList.add('is-dragging');},{signal:controller.signal});
    host.addEventListener('pointermove',event=>{if(!cutDrag)return;let at=cutTime(event);if(analysis&&!event.altKey){const snapped=nearestDownbeat(analysis,at,0.35);if(snapped!==null)at=snapped;}if(setCut(cutDrag.index,at)){cutDrag.moved=true;paintCutPositions();}},{signal:controller.signal});
    for(const type of ['pointerup','pointercancel'])host.addEventListener(type,()=>{if(!cutDrag)return;const moved=cutDrag.moved;cutDrag=null;for(const node of host.querySelectorAll('.cmv-cut-handle.is-dragging'))node.classList.remove('is-dragging');keys.scenes='';if(moved)commitCuts();else paint();},{signal:controller.signal});
    // Clicking the song rows (not a block, section or handle) moves the playhead.
    host.addEventListener('click',event=>{const track=event.target.closest('[data-cmv-wave],[data-cmv-bars],[data-cmv-lyrics]');if(!track||!state.work)return;const box=track.getBoundingClientRect();seek(Math.max(0,Math.min(1,(event.clientX-box.left)/box.width))*state.work.source.duration);},{signal:controller.signal});
    host.addEventListener('keydown',event=>{const handle=event.target.closest('[data-cmv-cut]');if(!handle||!state.work||busy()||handle.getAttribute('aria-disabled')||!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();const index=+handle.dataset.cmvCut,row=sceneRows(state.work)[index],delta=(event.shiftKey?1:0.1)*(event.key==='ArrowLeft'?-1:1);if(row&&setCut(index,row.end+delta)){paintCutPositions();commitCuts();}},{signal:controller.signal});
    host.addEventListener('click',event=>{const node=event.target.closest('[data-cmv-action]');if(!node||node.disabled)return;event.preventDefault();void action(node.dataset.cmvAction,node.dataset.value,node).catch(report);},{signal:controller.signal});
    host.addEventListener('pointerdown',beginSubtitleDrag,{signal:controller.signal});host.addEventListener('pointermove',moveSubtitleDrag,{signal:controller.signal});host.addEventListener('pointerup',()=>finishSubtitleDrag(),{signal:controller.signal});host.addEventListener('pointercancel',()=>finishSubtitleDrag(true),{signal:controller.signal});
    host.addEventListener('input',input,{signal:controller.signal});host.addEventListener('change',event=>void change(event).catch(report),{signal:controller.signal});
    host.addEventListener('focusout',event=>{if(event.target.closest('[data-cmv-settings],[data-cmv-inspector]'))setTimeout(paint,0);},{signal:controller.signal});
    host.addEventListener('keydown',event=>{const node=event.target.closest('.composer-work-tab-button');if(!node)return;const tabs=[...host.querySelectorAll('.composer-work-tab-button')],index=tabs.indexOf(node),target=event.key==='ArrowRight'?tabs[(index+1)%tabs.length]:event.key==='ArrowLeft'?tabs[(index-1+tabs.length)%tabs.length]:null;if(target){event.preventDefault();target.click();target.focus();}},{signal:controller.signal});
    host.querySelector('[data-cmv-audio]').addEventListener('pause',()=>{const video=host?.querySelector('[data-cmv-preview-video]');if(video&&!video.paused)video.pause();},{signal:controller.signal});
    host.querySelector('[data-cmv-preview-video]').addEventListener('loadedmetadata',()=>{if(!playing())syncPreview();},{signal:controller.signal});
    for(const type of ['play','pause','ended','timeupdate','seeking','seeked','loadedmetadata','resize'])host.addEventListener(type,event=>{if(event.target.matches?.('[data-cmv-final-video]'))syncFinalSubtitles();},{capture:true,signal:controller.signal});
    view().addEventListener('resize',()=>{syncFinalSubtitles();syncSectionSubtitle();},{signal:controller.signal});
    view().addEventListener('awiw:uiscalechange',()=>{syncFinalSubtitles();syncSectionSubtitle();},{signal:controller.signal});
    if(view().ResizeObserver){subtitleResize=new (view().ResizeObserver)(()=>{syncFinalSubtitles();syncSectionSubtitle();});subtitleResize.observe(host.querySelector('.cmv-preview-stage'));}
    paint();if(savePromise)try{await savePromise;}catch{}await refresh();if(own!==epoch)return;
    try{if(pendingAsset){const assetId=pendingAsset;pendingAsset='';await createFromAsset(assetId);}else if(pendingWork){const id=pendingWork;pendingWork='';await activate(id);}else if(state.activeId)await activate(state.activeId);}catch(problem){report(problem);}
    if(own===epoch)timer=setInterval(()=>void poll(),pollMs);
  }
  function unmount() {aiSetup.close({notify:false,restoreFocus:false});stopPlayback();++epoch;clearTimeout(saveTimer);clearInterval(timer);closeSongPicker();closeDialog(castPicker);castPicker=null;closeDialog(subtitleDialog);subtitleDialog=null;closeDialog(lyricTimingDialog);lyricTimingDialog=null;lyricTimingEdit=null;subtitleDrag=null;clearEffectMasks();imagePicker.unmount();subtitleResize?.disconnect();subtitleResize=null;subtitleFontPromise=null;controller?.abort();controller=null;host=null;for(const key of Object.keys(keys))delete keys[key];cutDrag=null;if(state.dirty)void flush().catch(()=>{});}
  function openAsset(value) {const assetId=typeof value==='string'?value:value?.assetId;if(!opaque(assetId)||busy())return false;pendingAsset=assetId;pendingWork='';navigate('director','music-video');return true;}
  function openWork(value) {const id=typeof value==='string'?value:value?.workId;if(!opaque(id)||busy())return false;pendingWork=id;pendingAsset='';navigate('director','music-video');return true;}
  return {mount,unmount,openAsset,openWork,flush,refresh};
}
