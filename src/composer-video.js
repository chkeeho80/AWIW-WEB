import { composerExecutionBinding, composerEnvironmentBinding, newComposerEnvironment, retainComposerEnvironment, composerExecutionRequest } from './composer-execution-environment.js';
import { t, getLocale } from './i18n.js';
import { composerHint, modelHubTarget } from './composer-hints.js';
import './locales/composer-video.js';
import { patchAssetCards, patchAssetWorkspace } from './asset-dom.js';
import { createComposerLoraPicker } from './composer-lora-picker.js';
import { resolveComposerLoraAsset, safeComposerLoraPreviewUrl } from './composer-lora-assets.js';
import { hasPromptTrigger, insertPromptTriggers, relativeOutputFolder } from './composer-prompt-tools.js';
import { createFolderPicker } from './folder-picker.js';
import { snapVideoFrameCount, requestedVideoFrameCount, videoDurationOptions, videoFrameLimits, videoFpsLimits } from './composer-video-duration.js';
import { videoDurationGuidance } from './composer-video-guidance.js';
import { renderVideoDurationGuidance } from './composer-video-guidance-view.js';
import { enhanceChoicePickers } from './choice-picker.js';
import { createVideoAssetPicker } from './composer-video-assets.js';
import { createImageEditSourcePicker } from './image-edit-source-picker.js';
import { createVideoAIAssistant } from './composer-video-ai.js';
import { createComposerAiSetup } from './composer-ai-setup.js';
import { createVideoModelNotice } from './composer-video-model-notice.js';
import { createVideoUpscale } from './composer-video-upscale.js';
import { createVideoAudioTrack, videoAudioTrackPayload } from './composer-video-audio.js';
import { videoGenerationView } from './composer-video-generation.js';
import { samplingLoraMatches, samplingProfileLoras, upgradeVideoSampling } from './composer-video-sampling.js';
import { restoreVideoReferences, moveVideoReference, renderVideoReferenceInputs } from './composer-video-references.js';
import { videoModelChoices, videoModelFields, selectVideoModelChoice, videoComposerCatalog, videoComposerModelRecipes, videoComposerInputModes, videoComposerRecipeForMode } from './composer-video-models.js';
import { videoDecodingSelection, selectVideoDecodingProfile } from './composer-video-decoding.js';
import { videoStartConfigurations } from './composer-video-start-configurations.js';
import { resolveVideoExecution } from './composer-video-execution.js';
import { videoExecutionDock, paintVideoExecutionDock, paintVideoSettingsSummary, videoMediaLayout } from './composer-video-workbench.js';
import { mountWorkbenchInteractions, openWorkbenchDrawer, closeWorkbenchDrawer } from './workbench-interactions.js';
import { renderComposerIconButton, renderComposerIconLink } from './composer-controls.js';
import { renderComposerWorkbar, renderWorkMode, workText } from './composer-work-session.js';
import { renderComposerStart } from './composer-start.js';
import { paintComposerWorkbar, renderSavedWorkRow } from './composer-workbar.js';
import { describeSavedWork, savedWorkMatches } from './composer-work-summary.js';
import { bindComposerSplitters, readPanelGeometry } from './composer-regions.js';

const STORAGE = 'awiw.composer.video.v1';
const tr = (key, values) => t(`composerVideo.${key}`, values);
const active = job => ['queued', 'running'].includes(job?.status);
const clone = value => JSON.parse(JSON.stringify(value));
const MODEL_FIELDS = [
  ['primary', 'primary', 'modelName'], ['secondary', 'secondary', 'lowNoiseModelName'],
  ['textEncoder', 'textEncoders', 'encoderName'], ['projection', 'projections', 'projection'], ['vae', 'vaes', 'vaeName'],
  ['videoDecoder', 'videoDecoders', 'videoDecoderName'],
];
const defaults = () => ({ recipeId: '', mode: 'text', prompt: '', negativePrompt: '', width: 640, height: 384, frames: 49, fps: 16, seed: 0, steps: 20, cfg: 3.5, memoryMode: 'balanced', generateAudio:false, decodingProfileId:'standard', models: { primary: '', secondary: '', textEncoder: '', projection: '', vae: '', audioVae:'', videoDecoder:'' }, loras:[],sourceId: '', lastSourceId: '', output: { format:'mp4',folder: '', embedWorkflow: true } });
const resetVideoSources = settings => {
  const value={...settings,sourceId:'',lastSourceId:''};
  if(value.mode==='reference')value.referenceSourceIds=[];
  delete value.guideSourceId;
  return value;
};

export function restoreVideoDraft(value, profile = null) {
  const draft = defaults();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return draft;
  for (const key of ['recipeId', 'prompt', 'negativePrompt', 'sourceId', 'lastSourceId']) if (typeof value[key] === 'string') draft[key] = value[key].slice(0, key.includes('rompt') ? 16000 : 1024);
  if (typeof value.samplingProfileId === 'string') draft.samplingProfileId = value.samplingProfileId.slice(0, 200);
  if (typeof value.decodingProfileId === 'string') draft.decodingProfileId = value.decodingProfileId.slice(0, 200);
  if (['text', 'image', 'reference'].includes(value.mode)) draft.mode = value.mode;
  Object.assign(draft, restoreVideoReferences(value));
  if (['balanced', 'conservative'].includes(value.memoryMode)) draft.memoryMode = value.memoryMode;
  if(typeof value.generateAudio==='boolean')draft.generateAudio=value.generateAudio;
  for (const key of ['width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg']) if (typeof value[key] === 'number' && Number.isFinite(value[key]) && (['seed', 'cfg'].includes(key) ? value[key] >= 0 : value[key] > 0)) draft[key] = value[key];
  for (const key of Object.keys(draft.models)) if (typeof value.models?.[key] === 'string') draft.models[key] = value.models[key].slice(0, 1400);
  if(Array.isArray(value.loras))draft.loras=value.loras.filter(row=>row&&typeof row.name==='string'&&row.name).slice(0,16).map(row=>{
    const strengthModel=Number.isFinite(row.strengthModel)?row.strengthModel:1;
    // Keep an omitted text weight omitted until the current loader is known.
    const strengthClip=Number.isFinite(row.strengthClip)?row.strengthClip:profile?.loraSupport?profile.loraSupport.clip===false?0:strengthModel:undefined;
    return {name:row.name.slice(0,1400),strengthModel,...(strengthClip===undefined?{}:{strengthClip}),phase:['high','low'].includes(row.phase)?row.phase:'both'};
  });
  if (typeof value.output?.folder === 'string') draft.output.folder = value.output.folder.slice(0, 180);
  if (typeof value.output?.embedWorkflow === 'boolean') draft.output.embedWorkflow = value.output.embedWorkflow;
  if(['mp4','webm','avi','webp'].includes(value.output?.format))draft.output.format=value.output.format;
  return upgradeVideoSampling(profile, draft);
}

export function videoFrameCount(seconds, fps, { frameStep = 8, frameOffset = 1, minFrames = 9, maxFrames = 257 } = {}) {
  return snapVideoFrameCount(seconds, fps, { frameStep, frameOffset, minFrames, maxFrames });
}

export function safeVideoMediaUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('/api/comfy/') || value.startsWith('//') || /[\\\u0000-\u001f]/.test(value)) return '';
  return value;
}

export function completedVideoDurationMs(job) {
  if(job?.status!=='complete')return null;
  const timestamp=value=>{
    if(typeof value!=='string')return NaN;
    const parts=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
    if(!parts)return NaN;
    const [,year,month,day,hour,minute,second]=parts.map(Number);
    if(month<1||month>12||day<1||day>new Date(Date.UTC(year,month,0)).getUTCDate()||hour>23||minute>59||second>59)return NaN;
    return Date.parse(value);
  };
  const start=timestamp(job.startedAt),end=timestamp(job.finishedAt);
  return Number.isFinite(start)&&Number.isFinite(end)&&end>=start?end-start:null;
}

const frameConstraints = (recipe, settings) => {
  const frames = videoFrameLimits(recipe, settings) || videoFrameLimits(recipe);
  return { frameStep: frames?.step || 8, frameOffset: frames?.offset ?? 1, minFrames: frames?.min ?? null, maxFrames: frames?.max ?? null };
};

export function createVideoComposer({ escapeHtml, icon = () => '', toast = () => {}, navigate = () => {}, openWorkflow = () => {}, fetcher = (...args) => fetch(...args), storage, pollMs = 2000, folderPicker } = {}) {
  if (storage === undefined) try { storage = globalThis.localStorage; } catch { storage = null; }
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])));
  let saved; try { saved = JSON.parse(storage?.getItem(STORAGE) || 'null'); } catch {}
  const state = { draft: restoreVideoDraft(saved?.draft), random: saved?.random !== false, environmentId: typeof saved?.environmentId === 'string' ? saved.environmentId : '', environments: [], catalog: null, loading: true, starting: false, submitting: false, uncertain: false, error: '', historyError: '', source: null, sourceError: '', lastSource: null, lastSourceError: '', uploading: false, storageError: !storage?.setItem, jobs: [], selectedId: '', selected: null, canceling: false, project:null, projectTransition:false, projects:[], sceneId:'', dirty:false, saving:false, saveError:'', conflict:false, playing:false, previewOnly:false, dragging:null,clipId:'',previewSource:null,playbackError:'',binSort:['newest','oldest','name'].includes(saved?.binSort)?saved.binSort:'newest',binFilter:['all','complete','active','failed'].includes(saved?.binFilter)?saved.binFilter:'all' };
  state.executionBinding = composerExecutionBinding(saved?.executionBinding);
  state.generationEnvironmentId = typeof saved?.generationEnvironmentId==='string' ? saved.generationEnvironmentId : state.environmentId;
  const assetPicker=createVideoAssetPicker({onSelect:asset=>importVideo(asset),fetcher});
  const outputPicker=folderPicker||createFolderPicker({esc,icon});
  const resultAssets=new Map();
  let pendingSettings=null, openingResultKey='', resultAssetError=null;
  let imageAssetTarget=null, previewChoice=0;
  const referenceSources = new Map(), referenceErrors = new Map(), recipeInputSelections = new Map();
  let referenceError = '';
  const referenceKey = id => state.environmentId + ':' + id;
  const referenceSource = id => referenceSources.get(referenceKey(id));
  const imageAssetPicker=createImageEditSourcePicker({escapeHtml:esc,icon,fetcher,assetsOnly:true,
    getMessage:(key,values)=>{
      const last=imageAssetTarget?.role==='last', reference=imageAssetTarget?.role==='reference';
      const labels={assetsDescription:reference?'referenceAssetsHelp':last?'endingImageAssetsHelp':'imageAssetsHelp',choose:reference?'useReferenceImage':last?'useEndingImage':'useStartingImage',choosing:'uploading',openFailed:'imageOpenFailed',pageEmpty:'imageAssetsPageEmpty'};
      return labels[key]?tr(labels[key],values):undefined;
    },
    onChoose:async value=>{
      if(!imageAssetTarget||imageAssetTarget.epoch!==epoch||imageAssetTarget.environmentId!==state.environmentId||imageAssetTarget.projectId!==state.project?.id||imageAssetTarget.sceneId!==state.sceneId||imageAssetTarget.recipeId!==state.draft.recipeId)throw new Error(tr('imageSceneChanged'));
      if(!canChooseSource(imageAssetTarget.role))throw new Error(tr('projectBusy'));
      return importSource({assetId:value.assetId},{role:imageAssetTarget.role,throwOnError:true});
    },
  });
  const projectRefs = saved?.projectRefs || {}, recovery = saved?.recovery || {};
  const openedProjectIds=Object.fromEntries(Object.entries(saved?.openedProjectIds||{}).filter(([,ids])=>Array.isArray(ids)).map(([id,ids])=>[id,[...new Set(ids.filter(value=>typeof value==='string'))]]));
  const viewRefs = Object.fromEntries(Object.entries(saved?.viewRefs || {}).filter(([, value]) => ['generate', 'assemble'].includes(value)));
  let workspaceView = 'generate', formContext = '', inputCollapsed = Boolean(saved?.inputCollapsed);
  const inspectorScroll = { generate: 0, assemble: 0 };
  const detailStates = new Map(), recipeModelSelections = new Map(), recipeDecodingSelections = new Map();
  let host, controller, timer, saveTimer, savePromise, epoch = 0, checking = false, polling = false, liveChecking = false, admitting = false, environmentStamp = '', pendingImage = null, pendingVideo=null, baseline='', baselineAuthoring='', advancing=false,projectRead=0,transitionRead=0,loraAdvanced=Boolean(saved?.loraAdvanced),loraHydrating=false,loraTarget=null,releasingMemory=false,storageTimer,storageController,storageRead=0;
  let savedListRead=0,savedListLoading=false,savedListError='';
  let takeRemoval=null,removingTake=false,takeSaving=false,renameTarget=null,contextMarkup='';
  let upscaleReview=null,upscaleSubmitting=false,refreshWorkbench=()=>{},regionControls=null,layoutObserver=null,inputFocus=null;
  let noticeTransition=false,noticeActivation='',assistantMounted=false;
  let guidanceRead=0,guidanceRefreshing=false;
  const guidanceCompletions=new Map();
  const guidanceMarkup=new WeakMap();
  const isH3 = settings => ['minimax-h3','minimax-h3-ref2va'].includes(settings?.recipeId);
  const noticeKey = () => JSON.stringify([epoch,state.generationEnvironmentId,state.project?.id||'',state.sceneId,'minimax-h3']);
  const emptyWorkspace = () => !state.project;
  const noticeBlocked = () => Boolean(state.project)&&isH3(state.draft)&&!modelNotice.approved(noticeKey());
  const modelNotice=createVideoModelNotice({fetcher,escapeHtml:esc,onChange:()=>{if(!host)return;if(state.dirty&&modelNotice.approved(noticeKey())&&!noticeTransition&&!state.projectTransition)persist();paintForm();paintResults();paintTimeline();}});
  async function checkNotice({key=noticeKey(),isCurrent=()=>host&&key===noticeKey()}={}){
    noticeActivation=key;
    return modelNotice.request({key,isCurrent});
  }
  function activateNotice(){
    if(emptyWorkspace()){if(!noticeTransition){noticeActivation='';if(['checking','review','saving'].includes(modelNotice.status()))modelNotice.cancel();}return;}
    if(!isH3(state.draft)){if(!noticeTransition){noticeActivation='';if(['checking','review','saving'].includes(modelNotice.status()))modelNotice.cancel();}return;}
    const key=noticeKey();
    if(host&&state.catalog&&state.project&&!state.projectTransition&&!noticeTransition&&noticeActivation!==key){noticeActivation=key;void checkNotice({key});}
  }
  const noticeText=key=>t('videoModelNotice.'+key);
  function blockedNoticeView(){
    const other=state.catalog?.recipes?.filter(item=>!isH3({recipeId:item.id}))||[];
    return `<div class="cv-notice-closed-copy"><h2>${esc(noticeText('blocked'))}</h2><p class="cv-muted">${esc(noticeText('preserved'))}</p><div class="cv-actions">${button('review-model-notice',noticeText('review'),{disabled:state.loading||state.projectTransition||noticeTransition})}${button('open-projects',tr('openProjects'))}${other.length?`<select data-cv-notice-recipe aria-label="${esc(tr('model'))}">${other.map(item=>`<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('')}</select>${button('other-model-work',noticeText('otherModel'),{disabled:state.loading||state.projectTransition})}`:''}${button('refresh',tr('refresh'),{disabled:state.loading||state.submitting})}</div></div>`;
  }
  function emptyWorkspaceView(){
    const recipes=videoComposerModelRecipes(state.catalog),disabled=state.loading||state.projectTransition||noticeTransition;
    const configurations=videoStartConfigurations(state.catalog,{existingWork:Boolean(state.project)});
    const statusHtml=!recipes.length?esc(tr(state.loading?'checking':state.environments.length?'offlineHelp':'registerHelp')):configurations.length?`<p class="cv-muted cv-small">${tr('installedConfigurations')}</p><div class="cv-actions">${configurations.map(item=>button('start-video-configuration',tr('startWithConfiguration',{name:item.name}),{value:item.id,disabled})).join('')}</div>`:'';
    return renderComposerStart({kind:'video',title:tr('chooseVideoModel'),description:tr('chooseVideoModelHelp'),choices:recipes.map(item=>({label:item.name,description:(item.modes||[]).map(mode=>tr(mode==='image'?'i2v':'t2v')).join(' · '),status:tr(item.available?'available':'setup'),attributes:`data-cv-action="choose-video-model" data-value="${esc(item.id)}"`,disabled})),openAttributes:'data-cv-action="open-projects"',toolsHtml:`${!state.catalog?button('launcher',tr('launcher')):''}${button('refresh',tr('refresh'),{disabled:state.loading||state.projectTransition})}`,statusHtml});
  }
  const cancelingExports=new Set();
  const upscaleDialog=createVideoUpscale({escapeHtml:esc,icon,fetcher,navigate,onSubmit:payload=>submitUpscale(payload)});
  const storageCache=new Map();
  const mediaRatios=new Map(),mediaDurations=new Map();
  let playbackRead = 0;
  const loraPresentations=new Map(),loraAttempted=new Set();
  const loraDetails=new Map(Object.entries(saved?.loraDetails||{}).filter(([key,value])=>key.length<2400&&typeof value==='boolean').slice(-512));
  const loraKey=name=>state.generationEnvironmentId+'|'+String(name).replaceAll('\\','/');
  const loraDetailKey=name=>JSON.stringify([state.generationEnvironmentId,state.project?.id,state.sceneId,name]);
  const loraPicker=createComposerLoraPicker({escapeHtml:esc,fetcher,getSelectedNames:()=>state.draft.loras.map(row=>row.name),onAdd:row=>{
    if(busyProject()||state.submitting||!recipe()?.loraSupport?.available||!loraTarget||loraTarget.environmentId!==state.generationEnvironmentId||loraTarget.projectId!==state.project?.id||loraTarget.sceneId!==state.sceneId)throw new Error(tr('loraSceneChanged'));
    const key=name=>String(name).replaceAll('\\','/').toLowerCase();if(state.draft.loras.some(item=>key(item.name)===key(row.name)))return;
    if(state.draft.loras.length>=16)throw new Error(tr('loraLimit'));
    if(row.displayName){loraPresentations.set(loraKey(row.name),{...row,previewUrl:safeComposerLoraPreviewUrl(row.previewUrl)});loraAttempted.add(loraKey(row.name));}
    state.draft.loras.push({name:row.name,strengthModel:row.strengthModel??1,strengthClip:recipe()?.loraSupport?.clip===false?0:row.strengthClip??1,phase:'both'});persist();paintForm();
  }});
  const scene = () => state.project?.scenes?.find(item=>item.id===state.sceneId);
  const projectRoute = suffix => route('/video/projects/'+encodeURIComponent(state.project.id)+(suffix||''));
  const runtimeBusy = () => removingTake || ['running','stopping'].includes(state.project?.run?.status) || state.project?.exports?.some(item=>['exporting','canceling'].includes(item.status));
  const busyProject = () => noticeTransition||state.projectTransition||takeSaving||runtimeBusy();
  const supportsEndingImage = () => state.draft.mode==='image'&&recipe()?.supportsLastFrame===true;
  const canChooseSource = (role='first') => Boolean(host&&!noticeBlocked()&&state.environmentId&&state.project&&!state.loading&&!busyProject()&&!state.conflict&&!state.uploading&&!state.submitting&&(role==='reference'?state.draft.mode==='reference'&&(state.draft.referenceSourceIds?.length||0)<9:role==='guide'?state.draft.mode==='reference'&&recipe()?.guideImageSupport?.available:state.draft.mode==='image'&&(role==='last'?supportsEndingImage():!scene()?.continuation)));
  const sourceFields = role => role==='guide'?{id:'guideSourceId',value:'guideSource',error:'guideSourceError'}:role==='last'?{id:'lastSourceId',value:'lastSource',error:'lastSourceError'}:{id:'sourceId',value:'source',error:'sourceError'};
  const clearEndingImage = () => {state.draft.lastSourceId='';state.lastSource=null;state.lastSourceError='';};
  const soundtrack = createVideoAudioTrack({ fetcher, escapeHtml: esc,
    getContext: () => {
      const video = host?.querySelector('.cv-stage video'), current = timelineClip(); let timelineDuration = 0, at = 0;
      for (const item of state.project?.timeline || []) {
        const length = Math.max(0, (item.trimEnd ?? clipDuration(item) ?? 0) - (item.trimStart || 0));
        if (item.id === current?.id) at = timelineDuration; timelineDuration += length;
      }
      return { environmentId: state.environmentId, projectId: state.project?.id || '', track: state.project?.audioTrack || null,
        disabled: !state.project || busyProject() || state.conflict || state.submitting,
        timelinePreview: workspaceView === 'assemble' && Boolean(current && state.previewSource && sourceKey(current.source) === sourceKey(state.previewSource)),
        timelineTime: at + Math.max(0, (video?.currentTime || 0) - (current?.trimStart || 0)), timelineDuration, video };
    },
    onChange: track => { if (!state.project || busyProject() || state.conflict) return; state.project.audioTrack = track ? clone(track) : null; persist(); paintTimeline(); paintToolbar(); },
    onBusyChange: () => paintToolbar(),
  });
  const aiSetup=createComposerAiSetup({fetcher,toast,onClose:()=>videoAI.refresh()});
  const videoAI = createVideoAIAssistant({fetcher,storage,escapeHtml:esc,pollMs,
    getContext:()=>({environmentId:state.environmentId,executionEnvironmentId:state.generationEnvironmentId,executionBinding:composerExecutionBinding(state.executionBinding),executionRuntimeState:environment()?.runtimeState,projectId:state.project?.id||'',sceneId:state.sceneId,recipeId:state.draft.recipeId,
      mode:state.draft.mode,sourceId:state.draft.mode==='image'?state.draft.sourceId:'',sourceName:state.source?.name||'',sourceReady:Boolean(state.source&&state.source.id===state.draft.sourceId),
      referenceSourceIds:state.draft.mode==='reference'?[...(state.draft.referenceSourceIds||[])]:[],referenceCount:state.draft.referenceSourceIds?.length||0,referenceNames:(state.draft.referenceSourceIds||[]).map(id=>referenceSource(id)?.name||''),referenceReady:state.draft.mode==='reference'&&Boolean(state.draft.referenceSourceIds?.length)&&state.draft.referenceSourceIds.every(id=>referenceSource(id)),
      lastSourceId:supportsEndingImage()?state.draft.lastSourceId:'',lastSourceReady:!state.draft.lastSourceId||Boolean(state.lastSource&&state.lastSource.id===state.draft.lastSourceId),lastSourceName:state.lastSource?.name||'',
      prompt:state.draft.prompt,durationSeconds:state.draft.frames/state.draft.fps,includeAudio:Boolean(state.draft.generateAudio),
      language:getLocale()==='ko'?'Korean':'English',continuation:Boolean(scene()?.continuation),
      disabled:noticeBlocked()||!state.project||state.loading||Boolean(pendingImage)||busyProject()||state.conflict||state.submitting||state.uploading}),
    applyPrompt:text=>{
      if(noticeBlocked()||!state.project||state.loading||pendingImage||busyProject()||state.conflict||state.submitting||state.uploading||videoAI.busy())return false;
      state.draft.prompt=text;const field=host?.querySelector('[data-cv-field=prompt]');if(field)field.value=text;
      persist();paintTimeline();paintToolbar();return true;
    },onBusyChange:()=>paintToolbar(),openSetup:()=>aiSetup.open(),openModels:()=>navigate('comfy',modelHubTarget({environmentId:state.environmentId,bundleId:'ltx23',componentIds:['textEncoder'],returnTo:'composer/video'}))});
  const takeIsLinked = (sceneId,promptId) => state.project?.scenes.some(item=>(!sceneId||item.continuation?.sceneId===sceneId)&&item.continuation?.candidateId===promptId)||state.project?.timeline?.some(item=>item.source.kind==='job'&&item.source.promptId===promptId);
  const enhanceContextChoices = () => host && enhanceChoicePickers(host,{selector:'[data-cv-environment],[data-cv-generation],[data-cv-bin-sort],[data-cv-bin-filter],[data-cv-field=recipeId],[data-cv-field=mode]',signal:controller?.signal});
  const scenePayload = item => ({id:item.id,name:item.name,settings:item.settings,random:item.random,continuation:item.continuation||null,selectedCandidateId:item.selectedCandidateId||'',trimStart:item.trimStart||0,trimEnd:item.trimEnd??null,...(item.importPromptId?{importPromptId:item.importPromptId,...(item.importEnvironmentId?{importEnvironmentId:item.importEnvironmentId}:{})}:{})});
  const clipPayload = item => ({id:item.id,name:item.name,source:clone(item.source),...(item.sourceInfo?.revision?{sourceInfo:{revision:item.sourceInfo.revision}}:{}),...(item.refreshSource?{refreshSource:true}:{})});
  const timelinePayload = item => ({...clipPayload(item),trimStart:item.trimStart||0,trimEnd:item.trimEnd??null});
  const projectPayload = project => ({name:project.name,autoReleaseMemory:project.autoReleaseMemory!==false,scenes:project.scenes.map(scenePayload),clips:(project.clips||[]).map(clipPayload),timeline:(project.timeline||[]).map(timelinePayload),clipNames:(project.clipNames||[]).map(item=>({source:clone(item.source),name:item.name})),hiddenJobIds:[...(project.hiddenJobIds||[])],audioTrack:videoAudioTrackPayload(project.audioTrack)});
  // API field order is not an authoring change. Keep the pinned audio revision
  // in the comparison while excluding hydrated video preview information.
  const comparablePayload=(value,audioTrack)=>Array.isArray(value)?value.map(item=>comparablePayload(item,audioTrack))
    :value&&typeof value==='object'?Object.fromEntries(Object.keys(value).filter(key=>key!=='sourceInfo'||value===audioTrack).sort().map(key=>[key,comparablePayload(value[key],audioTrack)])):value;
  const payloadFingerprint=payload=>JSON.stringify(comparablePayload(payload,payload.audioTrack));
  const fingerprint = project => payloadFingerprint(projectPayload(project));
  const authoringFingerprint = project => {
    const payload=projectPayload(project);
    return payloadFingerprint({scenes:payload.scenes.map(({id,settings,random,continuation})=>({id,settings,random,continuation})),clips:payload.clips.map(({id,source})=>({id,source})),timeline:payload.timeline.map(({id,source,trimStart,trimEnd})=>({id,source,trimStart,trimEnd})),audioTrack:payload.audioTrack&&Object.fromEntries(Object.entries(payload.audioTrack).filter(([key])=>key!=='sourceInfo'))});
  };
  const videoFile = job => {const files=job?.files||[],playable=item=>item.role!=='download'&&safeVideoMediaUrl(item.url)&&(/\.(mp4|webm|mov|avi)$/i.test(item.filename||'')||item.mimeType?.startsWith('video/'));return files.find(item=>item.role==='preview'&&playable(item))||files.find(playable);};
  const mediaDurationKey=file=>file?.url?state.environmentId+'|'+file.url.split('#')[0]+'|'+(file.revision||''):'';
  const selectedCandidate = item => item?.candidates?.find(candidate=>candidate.promptId===item.selectedCandidateId);
  const thumb = (candidate,sourceId='') => {
    const file=videoFile(candidate),sourceUrl=sourceId?`/api/comfy/environments/${encodeURIComponent(state.environmentId)}/video/sources/${encodeURIComponent(sourceId)}/file`:'';
    return file?`<video data-cv-duration-key="${esc(mediaDurationKey(file))}" data-asset-media-key="${esc('video-thumb:'+state.environmentId+':'+file.url)}" src="${esc(file.url)}#t=0.01" muted playsinline preload="metadata" tabindex="-1" aria-hidden="true"></video>`:sourceUrl?`<img data-asset-media-key="${esc('video-source:'+sourceUrl)}" src="${esc(sourceUrl)}" alt="" loading="lazy">`:'';
  };
  const recipe = () => state.catalog?.recipes?.find(item => item.id === state.draft.recipeId);
  const restoreDraft=value=>restoreVideoDraft(value,state.catalog?.recipes?.find(item=>item.id===value?.recipeId));
  const environment = () => state.environments.find(item => item.id === state.generationEnvironmentId);
  const route = (suffix,environmentId=state.environmentId) => `/environments/${encodeURIComponent(environmentId)}${suffix}`;
  const executionRoute = suffix => route(suffix,state.generationEnvironmentId);
  const api = async (path, body, signal=controller?.signal) => {
    if(body!==undefined&&/(?:\/(?:prepare|generate)|\/video\/projects)$/.test(path)){
      const owner=path.match(/^\/environments\/([^/]+)\/video\/projects$/)?.[1];
      body=composerExecutionRequest(owner?{executionBinding:composerEnvironmentBinding(state.environments,decodeURIComponent(owner))}:state,body);
    }
    const own = epoch;
    const response = await fetcher('/api/comfy' + path, { signal, method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json();
    if (own !== epoch) throw new DOMException('Video workspace changed.', 'AbortError');
    if (!response.ok) throw Object.assign(new Error(composerHint(data.error, 'message') || tr('connectionError')), { statusCode: response.status, code: data.error?.code });
    return data;
  };
  const actionIcons = { 'save-project':'save', 'new-project':'plus', 'rename-project':'action-rename', 'duplicate-project':'copy', 'choose-reference-asset':'library-big', 'choose-reference-file':'folder-open', 'reference-up':'chevron-up', 'reference-down':'chevron-down', 'reference-remove':'x', 'choose-guide-image-asset':'library-big', 'choose-guide-image':'folder-open', 'remove-guide-image':'x', 'choose-image-asset':'library-big', 'choose-image':'folder-open', 'remove-image':'x', 'choose-last-image-asset':'library-big', 'choose-last-image':'folder-open', 'remove-last-image':'x', 'model-files':'action-open-library', 'open-settings':'sliders-horizontal', 'close-settings':'x', 'upscale-clip':'scan', refresh:'action-refresh', reuse:'action-reuse-settings', workflow:'workflow', 'rename-clip':'action-rename', 'remove-import':'x', 'remove-history':'x', 'remove-take':'x', 'add-scene':'plus', 'duplicate-scene':'copy', 'delete-scene':'x', 'add-lora':'plus', 'remove-lora':'x', 'lora-advanced':'sliders-horizontal', 'duplicate-clip':'copy', 'remove-clip':'x', 'import-gallery':'image', 'toggle-input':'panel-right' };
  const button = (action, label, { primary = false, disabled = false, value, accessibleLabel, attributes = '', text = false, className = '' } = {}) => {
    const data = `data-cv-action="${action}"${value !== undefined ? ` data-value="${esc(value)}"` : ''}${attributes ? ' ' + attributes : ''}`;
    const actionIcon = action === 'shape' ? value === 'portrait' ? 'rectangle-vertical' : 'rectangle-horizontal' : action === 'toggle-input' ? inputCollapsed ? 'chevron-right' : 'chevron-left' : actionIcons[action];
    return !primary && !text && actionIcon ? renderComposerIconButton({ icon:actionIcon,label:accessibleLabel || label,attributes:data,disabled,className }) : `<button type="button" class="button${primary ? ' primary' : ''}${className ? ' '+esc(className) : ''}" ${data}${accessibleLabel ? ` aria-label="${esc(accessibleLabel)}" title="${esc(accessibleLabel)}"` : ''}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
  };
  const number = (key, label, value, min, max, step = 1, disabled = false, attributes = '') => `<label class="field"><span>${esc(label)}</span><input type="number" data-cv-field="${key}" value="${esc(value)}" min="${min}" max="${max}" step="${step}" required${disabled?' disabled':''}${attributes?' '+attributes:''}></label>`;
  const check = (key, label, value) => `<label class="cv-check"><input type="checkbox" data-cv-field="${key}"${value ? ' checked' : ''}>${esc(label)}</label>`;
  const choices = (key, label, values, selected, empty = false, suggestions = []) => {
    const available = values.map(value => typeof value === 'string' ? { value, label: value } : { value: value.value || value.id || value.name, label: value.label || value.name || value.value || value.id });
    const options = list => list.map(item => `<option value="${esc(item.value)}"${item.value === selected ? ' selected' : ''}>${esc(item.label)}</option>`).join('');
    const suggested = available.filter(item => suggestions.includes(item.value)), others = available.filter(item => !suggestions.includes(item.value));
    const optionsHtml = suggested.length ? `<optgroup label="${tr('suggestedFiles')}">${options(suggested)}</optgroup>${others.length ? `<optgroup label="${tr('otherFiles')}">${options(others)}</optgroup>` : ''}` : options(available);
    return `<label class="field"><span>${esc(label)}</span><select data-cv-field="${key}" required>${selected && !available.some(item => item.value === selected) ? `<option value="${esc(selected)}" selected disabled>${esc(selected)} · ${tr('missing')}</option>` : ''}${empty || !selected ? `<option value=""${!selected ? ' selected' : ''}>${tr('chooseModel')}</option>` : ''}${optionsHtml}</select></label>`;
  };
  function persist({ commitRestoredSettings = false } = {}) {
    if(state.project){const current=scene();if(current&&!noticeBlocked()){
      // Restoration supplies UI defaults and current loader capabilities. Reading
      // an older work is not an edit, so retain its stored settings until the
      // editable draft actually differs from that restored view.
      if(commitRestoredSettings||payloadFingerprint(state.draft)!==payloadFingerprint(restoreDraft(current.settings))){const settings=clone(state.draft);if(!settings.lastSourceId&&!Object.hasOwn(current.settings||{},'lastSourceId'))delete settings.lastSourceId;current.settings=settings;}
      if(state.random!==(current.random!==false))current.random=state.random;
    }state.dirty=fingerprint(state.project)!==baseline;
      if(authoringFingerprint(state.project)!==baselineAuthoring)state.project.saveKind='auto';
      projectRefs[state.environmentId]={id:state.project.id,sceneId:state.sceneId,clipId:state.clipId};
      if(state.dirty)recovery[state.environmentId+':'+state.project.id]={revision:state.project.revision,...projectPayload(state.project)};
      else delete recovery[state.environmentId+':'+state.project.id];
      if(state.dirty&&!noticeBlocked()&&!state.conflict&&!busyProject()){clearTimeout(saveTimer);saveTimer=setTimeout(()=>void flushSave().catch(()=>{}),700);saveTimer.unref?.();}
    }
    writeStorage();
    paintSaveState();
  }
  function writeStorage() {
    try {
      if (!storage?.setItem) throw new Error('Storage unavailable');
      storage.setItem(STORAGE, JSON.stringify({ draft: state.draft, random: state.random, environmentId: state.environmentId,generationEnvironmentId:state.generationEnvironmentId,executionBinding:state.executionBinding,projectRefs,recovery,openedProjectIds,loraAdvanced,loraDetails:Object.fromEntries([...loraDetails].slice(-512)),binSort:state.binSort,binFilter:state.binFilter,viewRefs,inputCollapsed }));
      state.storageError = false;
    } catch { state.storageError = true; }
  }
  const viewKey = () => state.environmentId + ':' + (state.project?.id || '');
  function setWorkspaceView(value) {
    if (!['generate', 'assemble'].includes(value)) return;
    const changed = workspaceView !== value, inspector = host?.querySelector('.cv-inspector');
    if (changed && inspector) inspectorScroll[workspaceView] = inspector.scrollTop;
    workspaceView = value;
    if (state.project) viewRefs[viewKey()] = value;
    writeStorage();
    paintProjectHeader();paintWorkspaceView();
    if (changed && inspector) inspector.scrollTop = inspectorScroll[value];
    paintSaveState();
    paintExecution();
  }
  function paintWorkspaceView() {
    if (!host) return;
    activateNotice();
    const root = host.querySelector('.cv-workspace'); root.dataset.view = workspaceView;
    const assembling = workspaceView === 'assemble';
    const collapsed = !assembling && inputCollapsed && host.ownerDocument.defaultView.innerWidth > 999;
    root.dataset.inputCollapsed = String(collapsed);
    const inputColumn=host.querySelector('.cv-inspector');inputColumn.hidden=false;inputColumn.dataset.collapsed=String(collapsed);inputColumn.tabIndex=collapsed?-1:0;
    host.querySelector('.cv-input-heading').hidden=collapsed;
    const rail=host.querySelector('[data-cv-input-rail]');rail.hidden=!collapsed;rail.setAttribute('aria-expanded',String(!collapsed));
    host.querySelector('[data-cv-input-divider]').hidden = assembling;
    const toggle = host.querySelector('[data-cv-action=toggle-input]');
    toggle.hidden = assembling; toggle.setAttribute('aria-pressed', String(inputCollapsed));
    toggle.setAttribute('aria-expanded',String(!inputCollapsed));
    toggle.setAttribute('aria-label', tr(inputCollapsed ? 'showInput' : 'hideInput')); toggle.title = tr(inputCollapsed ? 'showInput' : 'hideInput'); toggle.dataset.composerTooltip = toggle.title;
    toggle.querySelector('img').src = '/public/icons/' + (inputCollapsed ? 'chevron-right' : 'chevron-left') + '.svg';
    for (const selector of ['.cv-media-bin', '.cv-timeline', '[data-cv-sequence-actions]', '[data-cv-action=play-sequence]']) host.querySelector(selector).hidden = !assembling;
    const settingsAction=host.querySelector('[data-cv-action=open-settings]');if(settingsAction)settingsAction.hidden=assembling;
    host.querySelector('.cv-form').hidden = assembling || collapsed;
    host.querySelector('[data-cv-edit-inspector]').hidden = !assembling;
    host.querySelector('.cv-submit').hidden = assembling;
    for (const value of ['generate', 'assemble']) host.querySelector(`[data-cv-action=view-${value}]`)?.setAttribute('aria-pressed', String(workspaceView === value));
    const heading = host.querySelector('[data-cv-inspector-heading]'); heading.textContent = tr(assembling ? 'editClip' : 'videoInputs');
    host.querySelector('[data-cv-input-kicker]').textContent = tr(assembling ? 'studioEditKicker' : 'studioCreateKicker');
    host.querySelector('[data-cv-input-description]').textContent = tr(assembling ? 'studioEditDescription' : 'studioInputDescription');
    host.querySelector('[data-cv-result-kicker]').textContent = tr(assembling ? 'studioPreviewKicker' : 'studioOutputKicker');
    const emptyStage=host.querySelector('.cv-stage:has(.cv-empty)');
    if(emptyStage)paintMediaLayout(emptyStage,Number(state.draft.width)/Number(state.draft.height));
    host.querySelector('.cv-inspector').setAttribute('aria-label', heading.textContent);
    const empty = host.querySelector('[data-cv-edit-empty]'); empty.hidden = Boolean(timelineClip());
    host.querySelector('[data-cv-edit-actions]').hidden = !timelineClip();
    const exports = host.querySelector('[data-cv-exports]'), destination = host.querySelector(assembling ? '[data-cv-bin-exports]' : '[data-cv-generation-exports]');
    if (exports && destination && exports.parentElement !== destination) destination.append(exports);
    const audioStatus = host.querySelector('[data-cv-preview-audio]'); if (audioStatus) audioStatus.innerHTML = resultAudioView(videoFile(state.selected));
    soundtrack.sync();
    const blocked=noticeBlocked(),emptyWork=emptyWorkspace();root.dataset.modelNoticeBlocked=String(blocked);root.dataset.emptyWorkspace=String(emptyWork);
    host.querySelector('[data-cv-studio-heading]').hidden=blocked||emptyWork;
    host.querySelector('.cv-editing-grid').hidden=blocked||emptyWork;
    // Read the input width only after restored work has revealed its canvas.
    regionControls?.refresh();
    const chooser=host.querySelector('[data-cv-empty-workspace]');chooser.hidden=!emptyWork;
    if(emptyWork){const html=emptyWorkspaceView();if(chooser.innerHTML!==html)chooser.innerHTML=html;}else chooser.replaceChildren();
    const placeholder=host.querySelector('[data-cv-license-blocked]');placeholder.hidden=!blocked;
    if(blocked){const html=blockedNoticeView();if(placeholder.innerHTML!==html)placeholder.innerHTML=html;}else placeholder.replaceChildren();
    if(blocked||emptyWork){host.querySelector('.cv-timeline').hidden=true;host.querySelector('[data-composer-execution]')?.setAttribute('hidden','');}else host.querySelector('[data-composer-execution]')?.removeAttribute('hidden');
    for(const control of host.querySelectorAll('[data-cv-action=view-generate],[data-cv-action=view-assemble],[data-cv-action=open-settings]'))control.hidden=blocked||emptyWork||control.dataset.cvAction==='open-settings'&&assembling;
  }
  function revealInvalidField(field) {
    if (!field?.closest('.cv-form')) return;
    inputCollapsed = false;
    setWorkspaceView('generate');
    openWorkbenchDrawer(field.closest('.cv-settings-drawer'));
    for (let node = field.parentElement; node; node = node.parentElement) if (node.tagName === 'DETAILS') node.open = true;
  }
  function paintSaveState(){
    const save=host?.querySelector('[data-cv-action=save-project]');if(!save)return;
    const status=tr(state.storageError?'storageError':state.saveError?'saveFailed':state.saving?'saving':!state.project?'draftSavedLocal':state.dirty?'unsaved':'savedProject');
    save.dataset.state=state.storageError||state.saveError?'error':state.saving?'saving':state.dirty?'dirty':'saved';
    save.disabled=!state.project||state.saving||state.conflict||busyProject();save.setAttribute('aria-busy',String(state.saving));
    save.title=workText('save')+' · '+status;save.dataset.composerTooltip=save.title;
  }
  const sourceKey = source => source?.kind==='asset'?'asset:'+source.assetId:source?.kind==='job'?'job:'+(source.environmentId&&source.environmentId!==state.environmentId?source.environmentId+':':'')+source.promptId+':'+(source.fileIndex||0):'';
  const timelineClip = () => state.project?.timeline?.find(item=>item.id===state.clipId);
  const findJob = (id,environmentId) => state.project?.scenes.flatMap(item=>item.candidates||[]).find(item=>item.promptId===id&&(!environmentId||jobEnvironment(item)===environmentId))||state.jobs.find(item=>item.promptId===id&&(!environmentId||jobEnvironment(item)===environmentId));
  const jobEnvironment=job=>job?.environmentId||state.project?.environmentId||state.environmentId;
  function resultAssetTarget() {
    const job=state.selected,file=videoFile(job);
    if(job?.status!=='complete'||!file)return null;
    if(state.previewSource?.kind==='asset')return {key:'asset:'+state.previewSource.assetId,assetId:state.previewSource.assetId,file};
    const environmentId=state.previewSource?.environmentId||jobEnvironment(job),recorded=findJob(job.promptId,environmentId)||job;
    const fileIndex=state.previewSource?.kind==='job'?state.previewSource.fileIndex:(recorded.files||[]).findIndex(item=>item.url===file.url);
    if(!job.settings||!Number.isInteger(fileIndex)||fileIndex<0)return null;
    return {key:JSON.stringify([environmentId,job.promptId,fileIndex,file.url]),environmentId,promptId:job.promptId,fileIndex,file,registration:recorded.assetRegistrations?.[fileIndex]||job.assetRegistrations?.[fileIndex]};
  }
  async function openResultAsset() {
    const target=resultAssetTarget();if(!target||openingResultKey)return;
    const own=epoch,projectId=state.project?.id;
    openingResultKey=target.key;resultAssetError=null;paintResults();
    try {
      await flushSave();
      const receipt=target.assetId?target:await api(route('/video/jobs/'+encodeURIComponent(target.promptId)+'/asset',target.environmentId),{fileIndex:target.fileIndex});
      if(own!==epoch||projectId!==state.project?.id||resultAssetTarget()?.key!==target.key)return;
      if(typeof receipt.assetId!=='string'||!receipt.assetId)throw new Error(tr('resultAssetUnavailable'));
      resultAssets.set(target.key,receipt);
      navigate('assets','videos?asset='+encodeURIComponent(receipt.assetId));
    } catch(error) {
      if(own===epoch&&error.name!=='AbortError'){resultAssetError={key:target.key,message:error.message};toast(error.message,{kind:'error'});}
    } finally {
      if(own===epoch){openingResultKey='';paintResults();}
    }
  }
  const jobSource=job=>({kind:'job',promptId:job.promptId,fileIndex:Math.max(0,(job.files||[]).indexOf(videoFile(job))),...(jobEnvironment(job)!==state.environmentId?{environmentId:jobEnvironment(job)}:{})});
  function sourceName(source,fallback=''){
    const key=sourceKey(source),override=state.project?.clipNames?.find(item=>sourceKey(item.source)===key)?.name;if(override)return override;
    const imported=state.project?.clips?.find(item=>sourceKey(item.source)===key),job=source?.kind==='job'?findJob(source.promptId,source.environmentId||state.environmentId):null;
    const owner=state.project?.scenes.find(item=>item.candidates.some(candidate=>candidate.promptId===source?.promptId));
    const candidate=owner?.candidates.find(item=>item.promptId===source?.promptId),label=candidate?owner.name+' · '+tr('candidate',{number:candidate.takeNumber||owner.candidates.indexOf(candidate)+1}):'';
    const generatedNames=new Set([owner?.name,job?.name,label,videoFile(job)?.filename,imported?.name,imported?.sourceInfo?.filename,tr('timelineClipName'),tr('importedClip'),'Video'].filter(Boolean));
    const existing=state.project?.timeline.find(item=>sourceKey(item.source)===key&&item.name&&!generatedNames.has(item.name));
    return existing?.name||imported?.name||label||job?.name||fallback||tr('timelineClipName');
  }
  function renameSource(source,value){
    if(!state.project||busyProject()||state.conflict)return false;const name=String(value||'').trim();if(!name||name.length>160)return false;
    const key=sourceKey(source),record=state.project.clipNames.find(item=>sourceKey(item.source)===key);if(record)record.name=name;else state.project.clipNames.push({source:clone(source),name});
    for(const item of [...state.project.clips,...state.project.timeline])if(sourceKey(item.source)===key)item.name=name;
    persist();paintResults();paintTimeline();return true;
  }
  function binEntries(){
    const rows=new Map(),add=row=>{const key=sourceKey(row.source),previous=rows.get(key);if(previous){previous.imported ||= row.imported;previous.owner ||= row.owner;previous.job ||= row.job;previous.info ||= row.info;previous.addedAt ||= row.addedAt;return;}rows.set(key,{...row,key});};
    for(const imported of state.project?.clips||[])add({source:imported.source,imported,info:imported.sourceInfo,addedAt:imported.addedAt,job:sourceJob(imported.source,imported.sourceInfo)});
    for(const owner of state.project?.scenes||[])for(const job of owner.candidates||[])add({source:jobSource(job),owner,job});
    for(const job of state.jobs)if(!state.project?.hiddenJobIds?.includes(job.promptId))add({source:jobSource(job),job});
    return [...rows.values()].map(row=>({...row,name:sourceName(row.source,row.imported?.name||row.job?.name),status:row.job?.status||'complete',time:Date.parse(row.addedAt||row.job?.createdAt||row.job?.submittedAt||'')}));
  }
  function binControlsView(){return `<div class="cv-bin-controls"><label class="field"><span>${tr('binSort')}</span><select data-cv-bin-sort>${['newest','oldest','name'].map(value=>`<option value="${value}"${state.binSort===value?' selected':''}>${tr('sort_'+value)}</option>`).join('')}</select></label><label class="field"><span>${tr('binStatus')}</span><select data-cv-bin-filter>${['all','complete','active','failed'].map(value=>`<option value="${value}"${state.binFilter===value?' selected':''}>${tr('filter_'+value)}</option>`).join('')}</select></label></div>`;}
  function paintBin(){
    const list=host.querySelector('[data-cv-bin]'),next=document.createElement('div');next.className='cv-run-list cv-bin-list';
    const entries=binEntries().filter(item=>state.binFilter==='all'||state.binFilter==='active'&&active(item)||state.binFilter==='failed'&&['failed','canceled','interrupted'].includes(item.status)||state.binFilter==='complete'&&item.status==='complete');
    entries.sort((a,b)=>{if(state.binSort==='name')return a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'})||a.key.localeCompare(b.key);const ak=Number.isFinite(a.time),bk=Number.isFinite(b.time);return ak!==bk?(ak?-1:1):ak&&a.time!==b.time?(state.binSort==='oldest'?a.time-b.time:b.time-a.time):a.key.localeCompare(b.key);});
    next.innerHTML=entries.map(item=>{
      const {source,job,imported,owner,name,key,status}=item,linked=job&&takeIsLinked(owner?.id,job.promptId),selected=!state.clipId&&(state.previewSource?sourceKey(state.previewSource)===key:state.selectedId===job?.promptId);
      const action=imported?'preview-import':owner?'candidate':'select-job',value=imported?.id||job?.promptId;
      return `<div class="cv-take" data-cv-bin-key="${esc(key)}"${owner?` data-cv-take-id="${esc(job.promptId)}" data-cv-candidates`:''}${imported?` data-bin-id="${esc(imported.id)}" data-cv-imports`:''}><button type="button" class="cv-candidate${owner||imported?'':' cv-run'}" data-cv-action="${action}" data-value="${esc(value)}" ${imported?`data-bin-import="${esc(imported.id)}"`:`data-bin-job="${esc(job.promptId)}"`} draggable="${status==='complete'&&Boolean(videoFile(job))&&!busyProject()}" aria-pressed="${selected}">${thumb(job)}<strong title="${esc(name)}">${esc(name)}</strong><span>${esc(tr(status))}</span>${generationTimeView(job,true)}<small>${tr(imported?'importedClip':owner?'projectClip':'historyClip')}${Number.isFinite(item.time)?' · '+esc(new Date(item.time).toLocaleString()):''}</small></button><div class="cv-bin-item-actions">${button('rename-clip',tr('renameClip'),{value:key,disabled:busyProject()||state.conflict||!state.project,accessibleLabel:tr('renameClipNamed',{name})})}${imported?button('remove-import',tr('removeFromBin'),{value:imported.id,disabled:busyProject()||state.conflict}):owner&&!active(job)?button('remove-take',tr('removeTake'),{value:job.promptId,disabled:busyProject()||state.conflict||linked,accessibleLabel:linked?tr('takeLinked'):tr('removeTakeNamed',{take:name})}):!owner?button('remove-history',tr('removeFromBin'),{value:job?.promptId,disabled:busyProject()||state.conflict||!state.project||linked||!['complete','failed','canceled','interrupted'].includes(status),accessibleLabel:linked?tr('takeLinked'):tr('removeHistoryNamed',{name})}):''}</div></div>`;
    }).join('')||`<p class="cv-muted cv-small">${tr(state.binFilter==='all'?'noCandidates':'noFilteredClips')}</p>`;
    patchAssetCards(list,next,'data-cv-bin-key');
  }
  function sourceJob(source,info){
    if(!source)return null;
    const job=source.kind==='job'?findJob(source.promptId,source.environmentId||state.environmentId):null;
    const file=job?.files?.[source.fileIndex||0];
    const trusted=info||state.project?.clips?.find(item=>sourceKey(item.source)===sourceKey(source))?.sourceInfo;
    if(job&&file)return {...job,files:[{...file,...(trusted||{}),role:'preview'},...job.files.filter(item=>item!==file&&item.role!=='preview')]};
    return trusted?{promptId:sourceKey(source),name:trusted.filename,status:'complete',files:[{...trusted,filename:trusted.filename||'video.mp4'}]}:job||null;
  }
  function previewSource(source,info){state.previewSource=clone(source);state.previewOnly=true;state.playbackError='';state.selected=sourceJob(source,info);state.selectedId=state.selected?.promptId||'';}
  function acceptProject(value,{preserveDraft=false,preserveRevision=false}={}){
    const project=value.project||value;project.timeline??=[];project.clips??=[];project.clipNames??=[];project.hiddenJobIds??=[];project.audioTrack??=null;
    // A project's binding records prior execution; catalog refresh supplies the
    // current generation binding without changing its source/history owner.
    const same=state.project?.id===project.id,previousSource=same?state.previewSource:null,previousId=same?state.selectedId:'';
    if(preserveDraft&&same){
      if(!preserveRevision)state.project.revision=project.revision;state.project.run=project.run;state.project.exports=project.exports;
      state.project.saveKind=project.saveKind||'auto';state.project.savedAt=project.savedAt||project.updatedAt;state.project.deletedAt=project.deletedAt||null;
      if(authoringFingerprint(state.project)!==baselineAuthoring)state.project.saveKind='auto';
      for(const item of state.project.scenes){const remote=project.scenes.find(row=>row.id===item.id);if(remote){item.candidates=remote.candidates;item.staleContinuation=remote.staleContinuation;}}
      for(const kind of ['timeline','clips'])for(const item of state.project[kind]||[]){const remote=project[kind].find(row=>row.id===item.id&&sourceKey(row.source)===sourceKey(item.source));if(remote?.sourceInfo)item.sourceInfo=remote.sourceInfo;if(remote?.addedAt)item.addedAt=remote.addedAt;}
      const localAudio=state.project.audioTrack,remoteAudio=project.audioTrack;
      if(localAudio&&remoteAudio&&JSON.stringify(localAudio.source)===JSON.stringify(remoteAudio.source)&&(!localAudio.sourceInfo?.revision||localAudio.sourceInfo.revision===remoteAudio.sourceInfo?.revision))localAudio.sourceInfo=remoteAudio.sourceInfo||localAudio.sourceInfo;
    }else{const sourceId=state.draft.sourceId,lastSourceId=state.draft.lastSourceId;state.project=project;baseline=fingerprint(project);baselineAuthoring=authoringFingerprint(project);if(!scene())state.sceneId=project.scenes[0]?.id||'';const current=scene();state.draft=restoreDraft(current?.settings);state.random=current?.random!==false;if(sourceId!==state.draft.sourceId){state.source=null;state.sourceError='';}if(lastSourceId!==state.draft.lastSourceId){state.lastSource=null;state.lastSourceError='';}}
    if(!same){state.clipId='';state.previewSource=null;state.selected=null;state.selectedId='';state.previewOnly=false;workspaceView=viewRefs[viewKey()]||(project.timeline.length?'assemble':'generate');}
    if(previousSource){const clip=timelineClip();previewSource(previousSource,clip?.sourceInfo);}
    else if(previousId&&state.previewOnly){state.selected=findJob(previousId)||state.selected;state.selectedId=previousId;}
    else {state.selected=selectedCandidate(scene())||null;state.selectedId=state.selected?.promptId||'';}
  }
  async function flushSave({saveKind='auto'}={}){
    if(noticeBlocked()){writeStorage();return;}
    clearTimeout(saveTimer);if(savePromise){await savePromise;if(state.dirty||saveKind==='manual')return flushSave({saveKind});return;}
    if(!state.project||!state.dirty&&saveKind!=='manual')return;
    if(state.conflict)throw new Error(tr('saveConflict'));
    if(runtimeBusy())throw new Error(tr('projectBusy'));
    const own=epoch,id=state.project.id,payload=clone(projectPayload(state.project)),sent=payloadFingerprint({...payload,clips:payload.clips.map(({refreshSource,...item})=>item)});state.saving=true;state.saveError='';paintToolbar();
    savePromise=(async()=>{
      try{const remote=await api(projectRoute('/save'),{revision:state.project.revision,...payload,saveKind});if(own!==epoch||state.project?.id!==id)return;if(payload.hiddenJobIds.some(promptId=>!(remote.project||remote).hiddenJobIds?.includes(promptId)))throw new Error(tr('removeNeedsUpdate'));baseline=sent;baselineAuthoring=authoringFingerprint(payload);for(const item of state.project.clips)if(payload.clips.some(row=>row.id===item.id&&row.refreshSource))delete item.refreshSource;acceptProject(remote,{preserveDraft:true});state.dirty=fingerprint(state.project)!==baseline;state.saveError='';persist();}
      catch(error){if(own===epoch&&error.name!=='AbortError'){state.saveError=error.message;state.conflict=error.statusCode===409;persist();clearTimeout(saveTimer);}throw error;}
      finally{if(own===epoch){state.saving=false;savePromise=null;paintToolbar();}}
    })();await savePromise;if(state.dirty)return flushSave();
  }
  async function saveProject({manual=true}={}){
    if(!state.project)return false;
    const own=epoch,id=state.project.id;
    try{persist({commitRestoredSettings:manual});await flushSave({saveKind:manual?'manual':'auto'});}
    catch(error){if(own!==epoch||state.project?.id!==id)return false;throw error;}
    if(own!==epoch||state.project?.id!==id||state.dirty||state.saveError)return false;
    paintProjectHeader();toast(tr('savedProject'),{kind:'success'});return true;
  }
  async function loadProject(id){
    const owner=state.projects.find(item=>item.id===id)?.environmentId||state.environmentId;
    const token=++projectRead;const value=await api(route('/video/projects/'+encodeURIComponent(id),owner));if(token!==projectRead)return;
    const project=value.project||value;
    if(project.environmentId!==owner)throw new Error(tr('savedWorkOwnerMismatch'));
    if(owner!==state.environmentId){state.environmentId=owner;state.jobs=[];state.source=null;state.lastSource=null;state.guideSource=null;state.sourceError='';state.lastSourceError='';state.guideSourceError='';state.historyError='';referenceError='';state.sceneId=projectRefs[owner]?.sceneId||'';}
    acceptProject(value);state.saveError='';state.conflict=false;
    const local=recovery[state.environmentId+':'+id];
    const recoverMedia=item=>{const rows=[...state.project.timeline,...state.project.clips],revision=item.sourceInfo?.revision;return {...item,sourceInfo:rows.find(row=>sourceKey(row.source)===sourceKey(item.source)&&(revision?row.sourceInfo?.revision===revision:row.id===item.id))?.sourceInfo||item.sourceInfo};};
    if(local){const remote=state.project;state.project={...remote,name:local.name,autoReleaseMemory:local.autoReleaseMemory!==false,clipNames:local.clipNames||remote.clipNames||[],hiddenJobIds:local.hiddenJobIds||remote.hiddenJobIds||[],scenes:local.scenes.map(item=>({...item,candidates:remote.scenes.find(row=>row.id===item.id)?.candidates||[]})),timeline:(local.timeline||[]).map(recoverMedia),clips:(local.clips||[]).map(recoverMedia)};state.sceneId=projectRefs[state.environmentId]?.sceneId||state.project.scenes[0].id;const current=scene()||state.project.scenes[0];state.sceneId=current.id;state.draft=restoreDraft(current.settings);state.random=current.random!==false;state.dirty=true;state.conflict=local.revision!==remote.revision;if(state.conflict)state.saveError=tr('saveConflict');}
    if(local&&Object.hasOwn(local,'audioTrack')){
      const remoteAudio=(value.project||value).audioTrack,localAudio=local.audioTrack,sameAudio=localAudio&&remoteAudio&&JSON.stringify(localAudio.source)===JSON.stringify(remoteAudio.source)&&(!localAudio.sourceInfo?.revision||localAudio.sourceInfo.revision===remoteAudio.sourceInfo?.revision);
      state.project.audioTrack=localAudio?{...clone(localAudio),sourceInfo:sameAudio?remoteAudio.sourceInfo||localAudio.sourceInfo:localAudio.sourceInfo}:null;
    }
    openedProjectIds[state.environmentId]||=[];if(!openedProjectIds[state.environmentId].includes(id))openedProjectIds[state.environmentId].push(id);
    state.clipId=projectRefs[state.environmentId]?.clipId||'';if(timelineClip())previewSource(timelineClip().source,timelineClip().sourceInfo);persist();
    // Authoring and saved takes can appear before input/audio verification finishes.
    paintForm();paintResults();paintTimeline();paintProjectHeader();
    const restored=await Promise.allSettled([restoreSource(),soundtrack.restore()]);
    for(const result of restored)if(result.status==='rejected')throw result.reason;
    if(token!==projectRead)return;paintForm();paintResults();paintTimeline();paintProjectHeader();
  }
  async function ensureProject(){
    if(state.project)return;
    const list=await api(route('/video/projects'));state.projects=list.items||[];
    const ref=projectRefs[state.environmentId],kept=openedProjectIds[state.environmentId];
    if(kept)openedProjectIds[state.environmentId]=kept.filter(id=>state.projects.some(item=>item.id===id));
    const opened=openedProjectIds[state.environmentId],id=opened?opened.find(id=>id===ref?.id)||opened[0]:state.projects.find(item=>item.id===ref?.id)?.id||state.projects[0]?.id;
    if(id){state.sceneId=ref?.sceneId||'';await loadProject(id);}
    else if(!opened&&saved?.draft&&(saved.draft.recipeId||saved.draft.prompt?.trim()||saved.draft.sourceId)&&!pendingImage){const value=await api(route('/video/projects'),{name:tr('untitledVideo'),draft:state.draft,random:state.random});acceptProject(value);state.projects=[state.project];openedProjectIds[state.environmentId]=[state.project.id];persist();paintProjectHeader();}
    else {openedProjectIds[state.environmentId]||=[];writeStorage();paintProjectHeader();}
  }
  function workbarView(){
    const tabs=(openedProjectIds[state.environmentId]||[]).map(id=>state.projects.find(item=>item.id===id)).filter(Boolean).map(item=>({id:item.id,title:(item.id===state.project?.id?state.project.name:item.name)||tr('untitledVideo')}));
    const modes=['generate','assemble'].map(value=>renderWorkMode({id:value,label:tr(value==='generate'?'createVideo':'arrangeVideo'),iconName:value==='generate'?'video':'layers',active:workspaceView===value,attributes:`data-cv-action="view-${value}"`})).join('');
    return renderComposerWorkbar({kind:'video',tabs,activeId:state.project?.id||'',titleLabel:tr('openProjects'),disabled:state.submitting||removingTake||state.projectTransition,
      newAttributes:`data-cv-action="new-project"${!state.environmentId||state.loading?' disabled':''}`,openAttributes:'data-cv-action="open-projects" aria-haspopup="dialog"',
      tabAttributes:id=>`data-cv-action="select-project" data-value="${esc(id)}"`,closeAttributes:id=>`data-cv-action="close-project" data-value="${esc(id)}"`,modesHtml:state.project?modes:'',
      toolsHtml:state.project?`${button('rename-project',tr('renameProject'),{className:'composer-control-bare',disabled:busyProject(),attributes:'aria-haspopup="dialog"'})}${button('duplicate-project',tr('duplicateProject'),{className:'composer-control-bare',disabled:busyProject()||state.conflict})}${button('open-settings',tr('allSettings'),{className:'composer-control-bare',attributes:'aria-haspopup="dialog"'})}`:''});
  }
  function patchSavedRow(current,next){
    if(current.nodeType===3){if(current.nodeValue!==next.nodeValue)current.nodeValue=next.nodeValue;return;}
    for(const attribute of [...current.attributes])if(!next.hasAttribute(attribute.name))current.removeAttribute(attribute.name);
    for(const attribute of [...next.attributes])if(current.getAttribute(attribute.name)!==attribute.value)current.setAttribute(attribute.name,attribute.value);
    for(let index=0;index<next.childNodes.length;index++){
      const old=current.childNodes[index],fresh=next.childNodes[index];
      if(!old)current.appendChild(fresh.cloneNode(true));
      else if(old.nodeType!==fresh.nodeType||old.nodeName!==fresh.nodeName)old.replaceWith(fresh.cloneNode(true));
      else patchSavedRow(old,fresh);
    }
    while(current.childNodes.length>next.childNodes.length)current.lastChild.remove();
  }
  function paintProjectHeader(){
    if(!host)return;const summary=state.projects.find(item=>item.id===state.project?.id);if(summary)Object.assign(summary,{name:state.project.name,revision:state.project.revision,saveKind:state.project.saveKind||'auto',savedAt:state.project.savedAt||state.project.updatedAt,run:state.project.run,exports:state.project.exports});
    paintComposerWorkbar(host.querySelector('[data-cv-workbar]'),workbarView());
    const select=host.querySelector('[data-cv-project]');select.innerHTML=state.projects.map(item=>`<option value="${esc(item.id)}"${item.id===state.project?.id?' selected':''}>${esc(item.id===state.project?.id?state.project.name:item.name)}</option>`).join('');
    const title=host.querySelector('[data-cv-project-name]');if(document.activeElement!==title)title.value=state.project?.name||'';
    const list=host.querySelector('[data-cv-project-list]'),items=state.projects.filter(item=>!item.deletedAt),query=(host.querySelector('[data-cv-work-query]')?.value||'').toLocaleLowerCase(),disabled=state.submitting||removingTake||state.projectTransition||videoAI.busy();
    host.querySelector('[data-cv-saved-controls]').innerHTML=`<div class="composer-saved-work-controls"><p>${esc(workText('savedListHelp'))}</p></div>`;
    const savedDescription=project=>({name:project.name,snapshot:{draft:project.workSummary||{}}});
    const filtered=items.filter(project=>savedWorkMatches('video',savedDescription(project),query)),rowsMarkup=filtered.map(project=>{
      const selected=project.id===state.project?.id,name=(selected?state.project.name:project.name)||tr('untitledVideo'),date=project.deletedAt||project.savedAt||project.updatedAt;
      return renderSavedWorkRow({id:project.id,title:name,description:describeSavedWork('video',savedDescription(project)),saveKind:project.saveKind||'auto',date:date?new Date(date).toLocaleString(getLocale()):'',disabled:disabled||project.environmentRegistered===false||['running','stopping'].includes(project.run?.status)||project.exports?.some(item=>['exporting','canceling'].includes(item.status)),detail:project.environmentRegistered===false?tr('savedWorkEnvironmentUnavailable'):selected?tr('currentProject'):'',openAttributes:`data-cv-action="select-project" data-cv-project-row="${esc(project.id)}" data-value="${esc(project.id)}" aria-pressed="${selected}"`,deleteAttributes:project.environmentRegistered===false?'':`data-cv-action="delete-project" data-value="${esc(project.id)}"`});
    }).join('');
    if(list.innerHTML!==rowsMarkup){const parsed=document.createElement('div');parsed.innerHTML=rowsMarkup;const old=new Map([...list.children].map(row=>[row.dataset.savedWork,row]));let cursor=list.firstElementChild;for(const fresh of [...parsed.children]){const existing=old.get(fresh.dataset.savedWork),row=existing||fresh;if(existing)patchSavedRow(existing,fresh);if(row!==cursor)list.insertBefore(row,cursor);else cursor=cursor.nextElementSibling;old.delete(fresh.dataset.savedWork);}for(const row of old.values())row.remove();}
    const empty=host.querySelector('[data-cv-projects-empty]');empty.hidden=filtered.length>0&&!savedListError;empty.textContent=savedListError||(savedListLoading?tr('loadingProjects'):query&&!filtered.length?workText('noMatches'):tr('noSavedProjects'));empty.classList.add('composer-saved-work-empty');
    paintSaveState();enhanceContextChoices();
  }
  async function refreshSavedProjects(){
    const own=epoch,read=++savedListRead;savedListLoading=true;savedListError='';paintProjectHeader();
    try{
      const result=await api('/video/projects');if(own!==epoch||read!==savedListRead)return;
      state.projects=(result.items||[]).filter(item=>!item.deletedAt);
    }catch(error){if(own===epoch&&read===savedListRead&&error.name!=='AbortError')savedListError=error.message;throw error;}
    finally{if(own===epoch&&read===savedListRead){savedListLoading=false;paintProjectHeader();}}
  }
  function clearCurrentProject(){state.project=null;state.sceneId='';state.clipId='';state.previewSource=null;state.selected=null;state.selectedId='';state.source=null;state.dirty=false;baseline='';baselineAuthoring='';state.lastSource=null;state.sourceError='';state.lastSourceError='';state.playing=false;delete projectRefs[state.environmentId];}
  async function changeSavedProject(id){
    const item=state.projects.find(project=>project.id===id);if(!item||item.environmentRegistered===false||busyProject()||state.submitting||state.uploading||videoAI.busy())return;
    const owner=item.environmentId||state.environmentId;
    const own=epoch,environmentId=state.environmentId,transition=++transitionRead,focusRow=host.ownerDocument.activeElement?.closest('[data-saved-work]'),focusIndex=focusRow?[...focusRow.parentElement.children].indexOf(focusRow):-1;let changed=false;state.projectTransition=true;paintToolbar();
    try{
      if(state.project?.id===id)await flushSave();
      const revision=state.project?.id===id?state.project.revision:item.revision;
      await api(route('/video/projects/'+encodeURIComponent(id)+'/delete',owner),{revision});if(own!==epoch||environmentId!==state.environmentId)return;
      state.projects=state.projects.filter(row=>row.id!==id);
      openedProjectIds[owner]=(openedProjectIds[owner]||[]).filter(key=>key!==id);
      if(state.project?.id===id){++projectRead;const next=(openedProjectIds[owner]||[]).find(key=>state.projects.some(row=>row.id===key));clearCurrentProject();if(next)await loadProject(next);}
      writeStorage();paintProjectHeader();paintForm();paintTimeline();paintResults();
      changed=true;
    }finally{if(own===epoch&&transition===transitionRead){state.projectTransition=false;paintForm();paintProjectHeader();if(changed&&focusIndex>=0){const controls=[...host.querySelectorAll('[data-cv-project-list] .composer-saved-work-open')];(controls[Math.min(focusIndex,controls.length-1)]||host.querySelector('[data-cv-work-query]'))?.focus();}}}
  }
  async function selectProject(id){
    if(!state.projects.some(project=>project.id===id)||state.submitting||removingTake||id===state.project?.id&&!state.projectTransition)return;
    if(state.projects.find(item=>item.id===id)?.environmentRegistered===false)throw new Error(tr('savedWorkEnvironmentUnavailable'));
    const transition=++transitionRead;state.projectTransition=true;paintToolbar();
    try{await flushSave();state.playing=false;await loadProject(id);}catch(error){showError(error);paintProjectHeader();}
    finally{if(transition===transitionRead){state.projectTransition=false;paintForm();}}
  }
  async function selectScene(id){if(state.projectTransition||state.submitting)return;if(!state.project?.scenes.some(item=>item.id===id))return;persist();state.sceneId=id;state.source=null;state.sourceError='';state.lastSource=null;state.lastSourceError='';const current=scene();state.draft=restoreDraft(current.settings);state.random=current.random!==false;persist();paintForm();paintResults();await restoreSource();if(scene()?.id===id)paintForm();}
  function clipDuration(item){
    const job=sourceJob(item?.source,item?.sourceInfo),file=videoFile(job);
    for(const value of [item?.sourceInfo?.duration,item?.sourceInfo?.durationSeconds,file?.durationSeconds,file?.duration,mediaDurations.get(mediaDurationKey(file)),job?.durationSeconds]){const seconds=Number(value);if(Number.isFinite(seconds)&&seconds>0)return seconds;}
    return null;
  }
  function trimView(){const item=timelineClip(),seconds=clipDuration(item);if(!item||!state.previewSource||sourceKey(item.source)!==sourceKey(state.previewSource))return '';return `<div class="cv-trim"><strong>${tr('trim')}</strong><label class="field"><span>${tr('timelineClipName')}</span><input data-cv-clip-name maxlength="160" value="${esc(sourceName(item.source,item.name))}"${busyProject()?' disabled':''}></label><div class="cv-two"><label class="field"><span>${tr('trimStart')}</span><input data-cv-trim="trimStart" type="number" min="0" max="${seconds||0}" step="any" value="${item.trimStart||0}"${!seconds||busyProject()?' disabled':''}></label><label class="field"><span>${tr('trimEnd')}</span><input data-cv-trim="trimEnd" type="number" min="0" max="${seconds||0}" step="any" value="${item.trimEnd??seconds??''}"${!seconds||busyProject()?' disabled':''}></label></div><small class="cv-muted">${seconds?tr('sourceDuration',{seconds:seconds.toFixed(2)}):tr('durationLoading')}</small></div>`;}
  function paintTimeline(){
    const slot=host?.querySelector('[data-cv-timeline]');if(!slot)return;if(noticeBlocked()||emptyWorkspace()){slot.replaceChildren();return;}if(state.dragging){paintDropPosition();return;}const disabled=busyProject(),items=state.project?.timeline||[];let time=0;
    const next=document.createElement('div');next.className='cv-timeline-clips';
    next.innerHTML=items.map((item,index)=>{const name=sourceName(item.source,item.name),seconds=clipDuration(item),length=seconds?(item.trimEnd??seconds)-(item.trimStart||0):null,at=time;time+=length||0;
      return `<div class="cv-clip${item.id===state.clipId?' is-selected':''}" data-clip-id="${esc(item.id)}" draggable="${!disabled}" style="--cv-clip-width:${Math.max(140,Math.min(260,(length||0)*35||140))}px"><span class="cv-clip-time">${at.toFixed(1)} s</span><button type="button" data-cv-action="timeline-clip" data-value="${esc(item.id)}" aria-pressed="${item.id===state.clipId}">${thumb(sourceJob(item.source,item.sourceInfo))}<small>${String(index+1).padStart(2,'0')}</small><strong>${esc(name)}</strong><span>${length!==null?length.toFixed(1)+' s':tr('durationLoading')}</span></button><div class="cv-clip-order">${button('move-left','←',{value:item.id,disabled:disabled||index===0,accessibleLabel:tr('moveEarlier',{scene:name})})}${button('move-right','→',{value:item.id,disabled:disabled||index===items.length-1,accessibleLabel:tr('moveLater',{scene:name})})}</div></div>`;
    }).join('')||`<div class="cv-timeline-empty">${icon('video')}<strong>${tr('emptyTimeline')}</strong><span>${tr('emptyTimelineHelp')}</span></div>`;
    patchAssetCards(slot,next,'data-clip-id');host.querySelector('[data-cv-scene-count]').textContent=tr('sceneCount',{count:items.length})+' · '+time.toFixed(1)+' s';
    for(const action of ['duplicate-clip','remove-clip','continue-scene']){const control=host.querySelector(`[data-cv-action="${action}"]`);if(control)control.disabled=disabled||!timelineClip()||state.conflict||action==='continue-scene'&&!recipe()?.modes?.includes('image');}
    paintDropPosition();
    soundtrack.paint();
  }
  function selectClip(id,{explicit=false}={}){const item=state.project?.timeline.find(item=>item.id===id);if(!item)return;if(explicit)previewChoice++;state.clipId=id;previewSource(item.source,item.sourceInfo);setWorkspaceView('assemble');persist();paintResults();paintTimeline();}
  function appendClip(source,info,name,index=state.project?.timeline.length||0){if(!state.project||busyProject()||state.conflict)return;if(state.project.timeline.length>=96)throw new Error(tr('clipLimit'));const item={id:'clip-'+globalThis.crypto.randomUUID(),name:sourceName(source,name||info?.filename),source:clone(source),sourceInfo:info?clone(info):undefined,trimStart:0,trimEnd:null};state.project.timeline.splice(index,0,item);state.playing=false;state.clipId=item.id;previewSource(source,info);setWorkspaceView('assemble');persist();paintTimeline();paintResults();paintToolbar();}
  function sourceForJob(job){const file=videoFile(job);return file&&job?.status==='complete'?jobSource(job):null;}
  function upscalePreview(){
    const source=state.previewSource||sourceForJob(state.selected),file=videoFile(state.selected);
    if(!source||state.selected?.status!=='complete'||!file)return null;
    const timeline=timelineClip(),selected=timeline&&sourceKey(timeline.source)===sourceKey(source)?timeline:null;
    const imported=state.project?.clips?.find(item=>sourceKey(item.source)===sourceKey(source));
    const sourceInfo={...(state.selected.settings||{}),...file,...(selected?.sourceInfo||imported?.sourceInfo||{})};
    return {source:clone(source),sourceInfo,name:sourceName(source,state.selected.name),trimStart:selected?.trimStart||0,trimEnd:selected?.trimEnd??null};
  }
  function upscaleContext(){return {environmentId:state.environmentId,executionEnvironmentId:state.generationEnvironmentId,executionBinding:composerExecutionBinding(state.executionBinding),projectId:state.project?.id||'',revision:state.project?.revision,autoReleaseMemory:state.project?.autoReleaseMemory!==false,timeline:state.project?.timeline||[],preview:upscalePreview(),disabled:!state.project||busyProject()||state.conflict||state.submitting||state.uploading||state.loading||upscaleSubmitting};}
  function sequenceFingerprint(){return JSON.stringify((state.project?.timeline||[]).map(item=>[item.id,sourceKey(item.source),item.sourceInfo?.revision||'',item.trimStart||0,item.trimEnd??null]));}
  function openUpscale(target){
    if(!host||!state.project||busyProject()||state.conflict||upscaleSubmitting)return false;
    if(target==='sequence'&&(soundtrack.busy()||!soundtrack.validate()))return false;
    if([...host.querySelectorAll('[data-cv-trim]')].some(field=>!field.reportValidity()))return false;
    const context=upscaleContext();
    upscaleReview={epoch,environmentId:state.environmentId,projectId:state.project.id,context:clone(context),preview:context.preview?clone(context.preview):null,sequence:sequenceFingerprint()};
    return upscaleDialog.open({host:host.querySelector('[data-cv-dialogs]'),context,target});
  }
  async function submitUpscale(payload){
    const review=upscaleReview;
    if(!review||upscaleSubmitting||busyProject()||state.conflict)throw new Error(tr('projectBusy'));
    const sameProject=()=>review.epoch===epoch&&review.environmentId===state.environmentId&&review.projectId===state.project?.id&&review.context.executionEnvironmentId===state.generationEnvironmentId;
    if(!sameProject())throw new Error(tr('upscaleSourceChanged'));
    if(payload.target==='sequence'&&(soundtrack.busy()||!soundtrack.validate()))throw new Error(t('videoAudio.invalidTiming'));
    let success=false;upscaleSubmitting=true;paintToolbar();
    try{
      persist();await flushSave();
      if(!sameProject())throw new Error(tr('upscaleSourceChanged'));
      const output=composerExecutionRequest(review.context,{revision:state.project.revision,target:payload.target,format:'mp4',upscale:payload.upscale,executionEnvironmentId:review.context.executionEnvironmentId});
      if(payload.target==='clip'){
        const preview=upscalePreview(),saved=review.preview;
        if(!saved||!preview||sourceKey(saved.source)!==sourceKey(preview.source)||(saved.sourceInfo?.revision||'')!==(preview.sourceInfo?.revision||'')||saved.trimStart!==preview.trimStart||saved.trimEnd!==preview.trimEnd)throw new Error(tr('upscaleSourceChanged'));
        Object.assign(output,{source:clone(saved.source),...(saved.sourceInfo?.revision?{sourceRevision:saved.sourceInfo.revision}:{}),trimStart:saved.trimStart,trimEnd:saved.trimEnd});
      }else if(payload.target==='sequence'){
        if(!state.project.timeline.length||review.sequence!==sequenceFingerprint())throw new Error(tr('upscaleSourceChanged'));
      }else throw new Error(tr('upscaleSourceChanged'));
      const project=await api(projectRoute('/export'),output);
      if(!sameProject())return false;
      acceptProject(project);persist();success=true;upscaleDialog.close();paintResults();paintTimeline();return true;
    }finally{if(review.epoch===epoch){upscaleSubmitting=false;if(success)upscaleReview=null;paintToolbar();}}
  }
  function exportProgressView(item){
    if(!['exporting','canceling'].includes(item.status)||!item.progress)return '';
    const progress=item.progress,stages=['preparing','normalizing','upscaling','joining','encoding','rendering','saving'],stage=stages.includes(progress.stage)?tr('exportStage_'+(progress.stage==='encoding'?'rendering':progress.stage)):tr('exporting');
    const max=Number(progress.frames??progress.frameCount??progress.max??progress.total),value=Number(progress.completedFrames??progress.value??progress.completed);
    const determinate=Number.isFinite(max)&&max>0&&Number.isFinite(value)&&value>=0;
    const clip=Number.isSafeInteger(progress.clipIndex)&&progress.clipIndex>=0?tr('exportClip',{number:progress.clipIndex+1}):'';
    return `<p class="cv-muted cv-small">${esc([stage,clip].filter(Boolean).join(' · '))}</p><progress aria-label="${esc(tr('progress'))}" ${determinate?`max="${max}" value="${Math.min(max,value)}"`:''}></progress>${determinate?`<small>${Math.min(max,value)} / ${max}</small>`:''}`;
  }
  function paintExports(){
    const list=host.querySelector('[data-cv-exports]'),previous=new Map([...list.children].map(node=>[node.dataset.cvExportId,node]));
    for(const item of state.project?.exports||[]){
      let row=previous.get(item.id);previous.delete(item.id);
      if(!row){row=document.createElement('div');row.className='cv-export-item';row.dataset.cvExportId=item.id;row.innerHTML='<strong data-cv-export-title></strong><span data-cv-export-status></span><div data-cv-export-progress></div><div class="cv-actions" data-cv-export-actions></div><p class="cv-error" data-cv-export-error hidden></p>';list.append(row);}
      row.querySelector('[data-cv-export-title]').textContent=tr(item.upscale?'aiUpscale':'exportSequence');
      row.querySelector('[data-cv-export-status]').textContent=tr(item.status==='canceling'?'cancelingExport':item.status==='exporting'?'exporting':item.status);
      const progress=row.querySelector('[data-cv-export-progress]'),progressMarkup=exportProgressView(item);if(progress.innerHTML!==progressMarkup)progress.innerHTML=progressMarkup;
      const actions=row.querySelector('[data-cv-export-actions]'),markup=(safeVideoMediaUrl(item.url)?`<a class="button" href="${esc(item.url)}" download>${tr('downloadSequence')} · ${esc((item.format||'mp4').toUpperCase())}</a>`:'')+(['exporting','canceling'].includes(item.status)?button('cancel-export',tr(cancelingExports.has(item.id)||item.status==='canceling'?'cancelingExport':'cancelExport'),{value:item.id,disabled:cancelingExports.has(item.id)||item.status==='canceling'}):'');if(actions.innerHTML!==markup)actions.innerHTML=markup;
      const error=row.querySelector('[data-cv-export-error]');error.textContent=item.error?(typeof item.error==='string'?item.error:item.error.message||''):'';error.hidden=!error.textContent;
    }
    for(const row of previous.values())row.remove();
  }
  async function cancelExport(id){
    const item=state.project?.exports?.find(value=>value.id===id);if(!item||!['exporting','canceling'].includes(item.status)||cancelingExports.has(id))return;
    const own=epoch,projectId=state.project.id;cancelingExports.add(id);paintExports();
    try{const project=await api(projectRoute('/exports/'+encodeURIComponent(id)+'/cancel'),{});if(own!==epoch||state.project?.id!==projectId)return;acceptProject(project);persist();paintResults();paintToolbar();}
    finally{cancelingExports.delete(id);if(own===epoch&&host)paintExports();}
  }
  function previewBinJob(job){previewChoice++;state.playing=false;state.clipId='';state.previewSource=sourceForJob(job);state.previewOnly=true;state.playbackError='';state.selected=job;state.selectedId=job?.promptId||'';persist();paintResults();paintTimeline();}
  function mutateScenes(change){if(!state.project||busyProject())return;persist();change(state.project.scenes);state.dirty=true;const current=scene()||state.project.scenes[0];state.sceneId=current.id;state.draft=restoreDraft(current.settings);state.random=current.random!==false;for(const role of ['first','last']){const fields=sourceFields(role);if(state[fields.value]?.id!==state.draft[fields.id])state[fields.value]=null;state[fields.error]='';}persist();paintForm();paintResults();paintTimeline();void restoreSource().then(()=>paintForm()).catch(showError);}
  function createScene({duplicate=false,continuation=false}={}){const settings=duplicate||continuation?clone(state.draft):restoreDraft({...resetVideoSources(state.draft),prompt:'',negativePrompt:''});if(continuation){settings.mode='image';settings.sourceId='';settings.lastSourceId='';}return{id:'scene-'+globalThis.crypto.randomUUID(),name:tr('sceneName',{number:(state.project?.scenes.length||0)+1}),settings,random:state.random,continuation:continuation?{timelineId:state.clipId}:null,selectedCandidateId:'',trimStart:0,trimEnd:null,candidates:[]};}
  function generationView(){return `<div class="cv-generation-actions"><label class="field"><span>${tr('generationSetup')}</span><select data-cv-generation>${(state.project?.scenes||[]).map(item=>`<option value="${esc(item.id)}"${item.id===state.sceneId?' selected':''}>${esc(item.name)}</option>`).join('')}</select></label><div class="cv-actions">${button('add-scene',tr('addScene'))}${button('duplicate-scene',tr('duplicateSetup'))}${button('delete-scene',tr('deleteScene'))}</div><div class="cv-actions"><button type="button" class="button" data-cv-action="generate-pending" data-project-mutation>${tr('generatePending')}</button></div><small class="cv-muted cv-small" data-cv-pending-reason role="status" hidden></small></div>`;}
  function contextView() {
    return `<div class="cv-runtime-actions">${button('refresh', tr('refresh'), { disabled: state.loading || state.submitting || state.starting })}</div>`;
  }
  function noticeView() {
    return state.catalog && state.error ? `<p class="cv-error" role="alert">${esc(state.error)}</p>` : '';
  }
  function readyToSubmit() {
    return generationRuntimeReady()&&!durationInputReason()&&!setupReason(state.draft,scene())&&Boolean(state.draft.prompt.trim());
  }
  function generationRuntimeReady(){return Boolean(!noticeBlocked()&&state.project&&!busyProject()&&!videoAI.busy()&&!state.conflict&&state.catalog&&!checking&&!state.loading&&!state.submitting&&!state.uncertain&&!state.uploading);}
  function samplingInfo(settings){
    const selected=state.catalog?.recipes?.find(item=>item.id===settings.recipeId);
    if(selected?.family!=='h3'&&settings.recipeId!=='minimax-h3')return null;
    const profiles=selected?.samplingProfiles||[],id=settings.samplingProfileId||'base';
    if(!profiles.length&&id==='base')return null;
    const profile=profiles.find(item=>item.id===id),info={profile,id,reason:'',repairable:false};
    if(!profile)return {...info,reason:tr('samplingProfileMissing')};
    if(profile.available===false||profile.loraRequired&&!profile.matchingLoras?.length)return {...info,reason:composerHint(profile)||tr('samplingProfileUnavailable')};
    const basename=value=>String(value||'').replaceAll('\\','/').split('/').at(-1).toLowerCase();
    if(profile.supportedModelBasename&&basename(settings.models?.primary)!==basename(profile.supportedModelBasename))return {...info,reason:tr('samplingModelRequired',{file:profile.supportedModelBasename})};
    const required=(settings.loras||[]).filter(row=>samplingLoraMatches(profile,row));
    const other=(settings.loras||[]).some(row=>profiles.some(item=>samplingLoraMatches(item,row))&&!samplingLoraMatches(profile,row));
    if(other||profile.loraRequired&&(required.length!==1||!profile.matchingLoras.includes(required[0].name)||required[0].strengthModel!==1||required[0].strengthClip!==0||(required[0].phase||'both')!=='both'))return {...info,reason:tr('samplingLoraSetup'),repairable:true};
    if(profile.fixedSteps&&settings.steps!==profile.steps)return {...info,reason:tr('samplingFixedSteps',{steps:profile.steps}),repairable:true};
    return info;
  }
  function applySamplingProfile(id){
    if(noticeBlocked()||busyProject()||state.submitting||state.projectTransition||state.conflict)return false;
    const selected=recipe(),profile=selected?.samplingProfiles?.find(item=>item.id===id);
    if((selected?.family!=='h3'&&selected?.id!=='minimax-h3')||!profile||profile.available===false||profile.loraRequired&&!profile.matchingLoras?.length)return false;
    let loras;try{loras=samplingProfileLoras(selected,state.draft.loras,id);}catch(error){toast(error.code==='sampling_lora_limit'?tr('samplingLoraLimit'):error.message,{kind:'error'});return false;}
    state.draft.samplingProfileId=id;state.draft.loras=loras;
    if(profile.fixedSteps)state.draft.steps=profile.steps;
    else if(profile.steps!==undefined)state.draft.steps=profile.steps;
    persist();paintForm();paintTimeline();videoAI.sync();return true;
  }
  function paintSamplingGuidance(){
    const info=samplingInfo(state.draft),reason=host?.querySelector('[data-cv-sampling-reason]');
    if(reason){reason.textContent=info?.reason||'';reason.hidden=!info?.reason;}
    const repair=host?.querySelector('[data-cv-action=apply-sampling-profile]');if(repair)repair.hidden=!info?.repairable;
  }
  function setupReason(settings,item){
    const selected=state.catalog?.recipes?.find(value=>value.id===settings.recipeId);
    if(!selected?.available)return composerHint(selected)||tr('unavailable');
    if(!videoDecodingSelection(selected,settings).supported)return tr('decodingUnavailable');
    const labels={primary:'modelName',secondary:'lowNoiseModelName',textEncoder:'encoderName',projection:'projection',vae:'vaeName',audioVae:'audioVaeName',videoDecoder:'videoDecoderName'};
    const missing=videoModelChoices(selected,settings).current.missingFields.map(key=>tr(labels[key]));
    if(missing.length)return tr('generationMissingModels',{fields:missing.join(', ')});
    if(videoModelChoices(selected,settings).current.conflictingFields.length)return tr('wanModelPair');
    const sampling=samplingInfo(settings);if(sampling?.reason)return sampling.reason;
    if(settings.generateAudio&&(!selected.audioSupport?.available||!selected.models?.audioVaes?.includes(settings.models?.audioVae)))return composerHint(selected.audioSupport)||tr('audioUnavailable');
    if(!videoDurationOptions(selected,settings).current.valid)return t('composerVideoGuidance.status_outside-preset');
    if(settings.mode==='image'&&!item?.continuation&&(!settings.sourceId||item?.id===state.sceneId&&!state.source))return tr('imageRequired');
    if(settings.lastSourceId&&(settings.mode!=='image'||selected.supportsLastFrame!==true||item?.id===state.sceneId&&state.lastSource?.id!==settings.lastSourceId))return tr('endingImageUnavailable');
    if(settings.mode==='reference'){
      if(!settings.referenceSourceIds?.length)return tr('referencesRequired');
      if(item?.id===state.sceneId&&settings.referenceSourceIds.some(id=>!referenceSource(id)))return tr('referenceMissing');
      if(settings.guideSourceId&&item?.id===state.sceneId&&state.guideSource?.id!==settings.guideSourceId)return tr('referenceGuideUnavailable');
    }
    if(selected.limits?.maxPixels&&settings.width*settings.height>selected.limits.maxPixels)return tr('resolutionLimit',{grid:selected.limits.width.step,pixels:selected.limits.maxPixels.toLocaleString(),edge:selected.limits.width.max});
    return '';
  }
  function generationReason(){
    if(noticeBlocked())return noticeText('blocked');
    if(!state.project)return tr('noProjectGeneration');
    if(state.loading)return tr('checking');
    if(!state.catalog)return state.error||tr(state.environments.length?'offlineHelp':'registerHelp');
    if(state.conflict)return tr('saveConflict');
    if(state.uncertain)return tr('networkHelp');
    if(state.submitting)return tr('submitting');
    if(state.uploading)return tr('uploading');
    if(videoAI.busy())return tr(videoAI.busyMode()==='ideas'?'planningBusy':'promptAssistBusy');
    if(busyProject())return tr('projectBusy');
    return durationInputReason()||setupReason(state.draft,scene())||(!state.draft.prompt.trim()?tr('promptRequired'):'');
  }
  function eligiblePending(){return (state.project?.scenes||[]).filter(item=>!videoFile(selectedCandidate(item))&&item.settings?.prompt?.trim()&&!setupReason(item.settings,item)&&(item.id!==state.sceneId||!durationInputReason()));}
  function paintToolbar() {
    if (!host) return;
    const context=contextView(),contextSlot=host.querySelector('[data-cv-context]');if(contextSlot&&context!==contextMarkup){contextSlot.innerHTML=context;contextMarkup=context;}
    const memory=host.querySelector('[data-cv-memory]');if(memory&&!memory.contains(document.activeElement))memory.innerHTML=memoryView();const memorySelect=memory?.querySelector('select');if(memorySelect)memorySelect.disabled=state.submitting||busyProject();
    const launcher=host.querySelector('[data-cv-action=launcher]');if(launcher)launcher.hidden=Boolean(state.catalog||state.loading);
    const submit = host.querySelector('button[type=submit]');
    submit.disabled = !readyToSubmit(); submit.textContent = tr(state.submitting ? 'submitting' : 'generateScene');
    const reason=host.querySelector('[data-cv-generation-reason]');reason.textContent=submit.disabled?generationReason():'';reason.hidden=!reason.textContent;
    host.querySelector('[data-cv-notice]').innerHTML = noticeView()+ (state.saveError?`<div class="cv-save-error" role="alert">${esc(state.saveError)} ${button('retry-save',tr('retrySave'),{disabled:state.conflict})}${state.conflict?button('reload-project',tr('reloadProject')):''}</div>`:state.storageError?`<p class="cv-save-error" role="alert">${esc(tr('storageError'))}</p>`:'');
    paintProjectHeader();
    const generationSelect=host.querySelector('[data-cv-generation]');if(generationSelect)generationSelect.disabled=state.projectTransition||state.submitting;
    host.querySelector('[data-cv-project]').disabled=state.submitting||removingTake||state.projectTransition;
    const environmentSelect=host.querySelector('[data-cv-environment]');if(environmentSelect)environmentSelect.disabled=state.submitting||state.uploading||removingTake;
    host.querySelector('[data-cv-action=new-project]').disabled=!state.environmentId||state.loading||removingTake||state.submitting||state.projectTransition;
    for(const control of host.querySelectorAll('[data-project-mutation]'))control.disabled=!state.project||busyProject()||state.submitting||state.conflict;
    const stop=host.querySelector('[data-cv-action=stop-project]');if(stop){stop.hidden=!['running','stopping'].includes(state.project?.run?.status);stop.disabled=state.canceling||state.project?.run?.status==='stopping';}
    for (const fieldset of host.querySelectorAll('.cv-fields,.cv-settings-fields')) fieldset.disabled=!state.project||state.submitting||busyProject();
    host.querySelector('[data-cv-project-name]').disabled=busyProject()||!state.project;
    for(const control of host.querySelectorAll('[data-cv-action=reuse],[data-cv-action=import-candidate]'))control.disabled=busyProject();
    const pending=host.querySelector('[data-cv-action=generate-pending]');
    if(pending){pending.disabled=pending.disabled||!generationRuntimeReady()||!eligiblePending().length;pending.title=pending.disabled?(!generationRuntimeReady()?generationReason():tr(state.project?.scenes.some(item=>!videoFile(selectedCandidate(item)))?'pendingNotReady':'nothingPending')):'';const hint=host.querySelector('[data-cv-pending-reason]');hint.textContent=pending.title;hint.hidden=!pending.disabled;}
    for(const action of ['add-scene','duplicate-scene','delete-scene','continue-scene']){const control=host.querySelector(`[data-cv-action="${action}"]`);if(control)control.disabled=!state.project||busyProject()||state.conflict||action==='delete-scene'&&state.project.scenes.length<=1||action==='continue-scene'&&(!timelineClip()||!recipe()?.modes?.includes('image'));}
    for(const action of ['export','play-sequence']){const control=host.querySelector(`[data-cv-action="${action}"]`);if(control)control.disabled=!state.project?.timeline?.length||action==='export'&&(busyProject()||state.conflict||soundtrack.busy());}
    const upscale=host.querySelector('[data-cv-action=upscale-sequence]');if(upscale)upscale.disabled=!state.project?.timeline?.length||busyProject()||state.conflict||upscaleSubmitting;
    const clipUpscale=host.querySelector('[data-cv-action=upscale-clip]');if(clipUpscale)clipUpscale.disabled=!upscalePreview()||busyProject()||state.conflict||upscaleSubmitting;
    if(!upscaleSubmitting){const context=upscaleContext();upscaleDialog.setContext(upscaleReview?.epoch===epoch&&upscaleReview.projectId===context.projectId&&upscaleReview.environmentId===context.environmentId&&upscaleReview.context.executionEnvironmentId===context.executionEnvironmentId?{...upscaleReview.context,disabled:context.disabled}:context);}
    enhanceContextChoices();
    videoAI.sync();
    paintWorkspaceView();
    soundtrack.paint();
    paintExecution();
    paintVideoSettingsSummary(host,state.draft,tr);
    refreshWorkbench();
  }
  function recommendationView() {
    const r = state.catalog?.recommendation, system = state.catalog?.environment?.system, vram = r?.vramBytes, ram = r?.ramBytes || system?.system?.ram_total;
    if (!r && !system) return '';
    const specs = [r?.gpuName || '', vram ? tr('vram', { value: Number(vram / 1024 ** 3).toFixed(1) }) : '', ram ? tr('ram', { value: Math.round(ram / 1024 ** 3) }) : ''].filter(Boolean).join(' · ');
    const text = typeof r?.reason === 'string' ? composerHint(r) : composerHint(r, 'message');
    return `<div class="cv-recommendation"><strong>${tr('recommendation')}</strong>${specs ? `<span class="cv-muted cv-small">${esc(specs)}</span>` : ''}${text ? `<p class="cv-muted cv-small">${esc(text)}</p>` : ''}${r?.memoryMode ? `<span class="cv-muted cv-small">${tr('memory')}: ${tr('memory_' + r.memoryMode)}</span>` : ''}${r?.settings || r?.recipeId || r?.memoryMode ? button('recommend', tr('applyRecommendation')) : ''}</div>`;
  }
  function lengthGuidance(useInput=true) {
    const environmentId=state.generationEnvironmentId, environment=state.environments.find(item=>item.id===environmentId);
    const input=useInput?host?.querySelector('[data-cv-field=duration]'):null;
    return videoDurationGuidance({draft:state.draft,recipe:recipe(),catalog:state.catalog,environmentId,
      environmentName:environment?.name||state.catalog?.environment?.name||environmentId,
      requestedSeconds:input?input.valueAsNumber:undefined});
  }
  function durationInputReason(){return state.catalog&&lengthGuidance().status==='outside-preset'?t('composerVideoGuidance.status_outside-preset'):'';}
  function paintLengthGuidance(){
    const slot=host?.querySelector('[data-cv-length-guidance]');if(!slot)return;
    const input=host.querySelector('[data-cv-field=duration]'),guidance=lengthGuidance();
    input?.setCustomValidity(guidance.status==='outside-preset'?t('composerVideoGuidance.status_outside-preset'):'');
    const markup=state.catalog?renderVideoDurationGuidance(guidance,{esc}):'';
    if(guidanceMarkup.get(slot)===markup){const refresh=slot.querySelector('[data-cv-action=guidance-refresh]');if(refresh)refresh.disabled=guidanceRefreshing;return;}
    const opened=slot.querySelector('details')?.open,focused=slot.contains(document.activeElement)?document.activeElement:null;
    const action=focused?.dataset.cvAction,summary=focused?.tagName==='SUMMARY';
    slot.innerHTML=markup;guidanceMarkup.set(slot,markup);
    if(opened&&slot.querySelector('details'))slot.querySelector('details').open=true;
    const refresh=slot.querySelector('[data-cv-action=guidance-refresh]');if(refresh)refresh.disabled=guidanceRefreshing;
    if(focused)(summary?slot.querySelector('summary'):action?slot.querySelector(`[data-cv-action="${action}"]`):null)?.focus({preventScroll:true});
  }
  async function refreshLengthGuidance(){
    const environmentId=state.generationEnvironmentId,own=epoch,read=++guidanceRead;
    if(!host||!state.catalog||!environmentId)return;
    guidanceRefreshing=true;paintLengthGuidance();
    try{
      const guidance=await api(executionRoute('/video/guidance'));
      if(own!==epoch||read!==guidanceRead||environmentId!==state.generationEnvironmentId||!state.catalog||guidance.environmentId!==environmentId)return;
      state.catalog.durationGuidance=guidance;paintLengthGuidance();
    }catch{/* The last dated snapshot stays visible; this read cannot affect generation. */}
    finally{if(own===epoch&&read===guidanceRead){guidanceRefreshing=false;paintLengthGuidance();}}
  }
  function memoryView(){const options=state.catalog?.options?.memoryModes||['balanced','conservative'];return `<div class="cv-memory-control"><div title="${tr('memoryHelp')}">${choices('memoryMode',tr('memory'),options.map(item=>{const value=typeof item==='string'?item:item.id;return{value,label:tr('memory_'+value)};}),state.draft.memoryMode)}</div>${button('release-memory',tr(releasingMemory?'releasingMemory':'releaseMemory'),{disabled:releasingMemory||busyProject()||!state.catalog})}<label class="cv-check" title="${tr('autoReleaseHelp')}"><input type="checkbox" data-cv-auto-release${state.project?.autoReleaseMemory!==false?' checked':''}${!state.project||busyProject()?' disabled':''}>${tr('autoReleaseMemory')}</label></div>`;}
  function selectedStorageModels(){return [['diffusion_models',state.draft.models.primary],['diffusion_models',state.draft.models.secondary],['text_encoders',state.draft.models.textEncoder],['text_encoders',state.draft.models.projection],['vae',state.draft.models.vae],...(state.draft.decodingProfileId==='lightvae-lite-int8'?[['vae',state.draft.models.videoDecoder]]:[]),...(state.draft.generateAudio?[['vae',state.draft.models.audioVae]]:[]),...state.draft.loras.map(item=>['loras',item.name])].filter(([,name])=>name).map(([role,name])=>({role,name}));}
  function storageWarningView(){const selections=selectedStorageModels(),key=name=>String(name||'').replaceAll('\\','/');const hdd=(state.catalog?.storage?.models||[]).filter(item=>item.mediaType==='hdd'&&selections.some(({role,name})=>role===item.role&&key(name)===key(item.name)));return hdd.length?`<p class="cv-storage-warning">${tr('hddWarning',{drives:[...new Set(hdd.map(item=>item.drive||item.name))].map(esc).join(', ')})}</p>`:'';}
  function inspectStorage(){clearTimeout(storageTimer);storageController?.abort();const token=++storageRead;if(!host||!state.catalog)return;const models=selectedStorageModels(),key=state.generationEnvironmentId+':'+JSON.stringify(models),cached=storageCache.get(key);const apply=value=>{if(token!==storageRead||!state.catalog)return;state.catalog.storage=value;const slot=host.querySelector('[data-cv-storage-warning]');if(slot)slot.innerHTML=storageWarningView();};if(cached&&Date.now()-cached.at<300000){apply(cached.value);return;}storageTimer=setTimeout(async()=>{storageController=new AbortController();try{const value=await api(executionRoute('/video/storage'),{models},storageController.signal);if(token!==storageRead)return;storageCache.set(key,{value,at:Date.now()});while(storageCache.size>48)storageCache.delete(storageCache.keys().next().value);apply(value);}catch(error){if(error.name!=='AbortError'&&token===storageRead)apply({models:[],issues:[]});}},350);storageTimer.unref?.();}
  function loraIdentity(name){const info=loraPresentations.get(loraKey(name)),filename=name.replaceAll('\\','/').split('/').pop(),preview=safeComposerLoraPreviewUrl(info?.previewUrl),title=info?.displayName||filename;return `<span class="cv-lora-thumb" aria-hidden="true">${preview?`<img src="${esc(preview)}" alt="" loading="lazy">`:'LoRA'}</span><span class="cv-lora-name"><strong title="${esc(title)}">${esc(title)}</strong>${info?.version||info?.base?`<small>${esc([info.version,info.base].filter(Boolean).join(' · '))}</small>`:''}<small title="${esc(name)}">${esc(name)}</small></span>`;}
  function loraTriggers(row,index){
    const words=loraPresentations.get(loraKey(row.name))?.triggerWords||[];
    if(!words.length)return '';
    return `<span>${tr('triggers')}</span><div class="cv-trigger-chips">${words.map((word,i)=>{const included=hasPromptTrigger(state.draft.prompt,word);return `<button type="button" class="cv-trigger" data-cv-action="lora-trigger" data-value="${index}:${i}" title="${esc(tr(included?'triggerIncluded':'insertTrigger'))}" ${included?'disabled':''}>${included?'✓ ':'+ '}${esc(word)}</button>`;}).join('')}</div>`;
  }
  function paintLoraTriggers(){for(const slot of host?.querySelectorAll('[data-cv-lora-triggers]')||[]){const index=Number(slot.dataset.cvLoraTriggers),row=state.draft.loras[index];if(row)slot.innerHTML=loraTriggers(row,index);}}
  function loraStrengthField(key,label,value,accessibleLabel){return number(key,tr(label),value,-10,10,'any').replace('<input ',`<input aria-label="${esc(tr(accessibleLabel))}" `);}
  function loraView(){
    const support=recipe()?.loraSupport,clip=support?.clip!==false,phases=support?.phases||['both'],rows=state.draft.loras;
    // Migrate the old global preference once; future edits belong to their scene and file.
    if(loraAdvanced&&state.project){for(const row of rows)if(!loraDetails.has(loraDetailKey(row.name)))loraDetails.set(loraDetailKey(row.name),true);loraAdvanced=false;}
    return `<section class="cv-section cv-loras" aria-labelledby="cv-loras-title"><div class="cv-section-heading"><h2 id="cv-loras-title">${tr('loras')} <small data-cv-summary="loras">${rows.length}</small></h2><div class="cv-actions">${button('add-lora',tr('addLora'),{className:'composer-control-bare',disabled:!support?.available||rows.length>=16,attributes:'aria-haspopup="dialog" aria-describedby="cv-lora-help"'})}</div></div><span id="cv-lora-help" class="sr-only">${tr('loraHelp')}</span>${support&&!support.available?`<p class="cv-error">${esc(composerHint(support)||tr('loraUnavailable'))}</p>`:''}<div id="cv-lora-list" class="cv-lora-list">${rows.map((row,index)=>{
      const textWeight=row.strengthClip??row.strengthModel,mixed=clip&&row.strengthModel!==textWeight;
      const key=loraDetailKey(row.name),hasAdvanced=clip||phases.length>1||row.phase!=='both',advanced=hasAdvanced&&(loraDetails.has(key)?loraDetails.get(key):mixed||row.phase!=='both');
      const weight=advanced?loraStrengthField('loras.'+index+'.strengthModel',clip?'modelWeightShort':'loraWeight',row.strengthModel,clip?'modelWeight':'loraWeight'):`<label class="field"><span>${tr('loraWeight')}</span><input type="number" data-cv-field="loras.${index}.weight" min="-10" max="10" step="any" value="${esc(row.strengthModel)}" required${mixed?` aria-describedby="cv-lora-mixed-${index}"`:''}></label>`;
      return `<div class="cv-lora${hasAdvanced?'':' cv-lora-simple'}"><div class="cv-lora-identity" data-cv-lora-name="${esc(row.name)}">${loraIdentity(row.name)}</div><div class="cv-lora-weight">${weight}</div>${hasAdvanced?button('lora-advanced',tr('advancedLorasFor',{name:row.name}),{value:index,className:'composer-control-bare cv-lora-advanced',attributes:`aria-pressed="${advanced}" aria-expanded="${advanced}" aria-controls="cv-lora-details-${index}"`}):''}${button('remove-lora',tr('removeLora',{name:row.name}),{value:index,className:'cv-remove-lora composer-control-bare'})}${mixed&&!advanced?`<small id="cv-lora-mixed-${index}" class="cv-lora-mixed">${tr('loraMixedValues',{model:row.strengthModel,text:textWeight})}</small>`:''}${hasAdvanced?`<div id="cv-lora-details-${index}" class="cv-lora-expert" ${advanced?'':'hidden'}>${advanced?`<div class="cv-lora-controls">${clip?loraStrengthField('loras.'+index+'.strengthClip','textWeightShort',textWeight,'textWeight'):''}${phases.length>1||row.phase!=='both'?choices('loras.'+index+'.phase',tr('loraPhase'),phases.map(value=>({value,label:tr('loraPhase_'+value)})),row.phase):''}</div><p class="cv-muted cv-small cv-lora-advanced-help">${clip?tr('loraAdvancedHelp'):''}${phases.length>1?' '+tr('loraPhaseHelp'):''}</p>`:''}</div>`:''}<div class="cv-lora-triggers" data-cv-lora-triggers="${index}">${loraTriggers(row,index)}</div></div>`;
    }).join('')}</div></section>`;
  }
  function hydrateLoras(){if(loraHydrating||!host||!state.catalog)return;loraHydrating=true;const own=epoch,environmentId=state.generationEnvironmentId;const worker=async()=>{while(own===epoch&&environmentId===state.generationEnvironmentId){const row=state.draft.loras.find(item=>!loraAttempted.has(loraKey(item.name)));if(!row)return;const name=row.name,key=loraKey(name);loraAttempted.add(key);try{const info=await resolveComposerLoraAsset({name,environmentId,fetcher,signal:controller.signal});if(own!==epoch||environmentId!==state.generationEnvironmentId)return;if(info){loraPresentations.set(key,info);for(const slot of host.querySelectorAll('[data-cv-lora-name]'))if(slot.dataset.cvLoraName===name)slot.innerHTML=loraIdentity(name);paintLoraTriggers();}}catch(error){if(error.name==='AbortError')return;}}};void Promise.all([worker(),worker()]).finally(()=>{if(own===epoch){loraHydrating=false;if(environmentId!==state.generationEnvironmentId)hydrateLoras();}});}
  const outputFormatHelp=format=>tr('formatHelp')+(format==='webp'?' '+tr('webpAudioHelp'):'');
  const exportFormatHelp=format=>format==='webp'?tr('webpHelp')+' '+(state.project?.audioTrack?t('videoAudio.webp'):tr('webpAudioHelp')):state.project?.audioTrack?t('videoAudio.exportHelp'):tr('exportAudioHelp');
  function audioView(){
    const r=recipe(),d=state.draft,support=r?.audioSupport,hasAudio=r?.family==='h3'||d.recipeId==='minimax-h3'||d.recipeId==='ltx23'||r?.id==='ltx23'||support?.available;
    if(!hasAudio&&!d.generateAudio)return `<p class="cv-muted cv-small cv-audio-mode">${tr('silentPreset')}</p>`;
    return `<div class="cv-audio-controls" data-cv-audio data-enabled="${d.generateAudio}"><div class="cv-section-heading"><label class="cv-check"><input type="checkbox" data-cv-field="generateAudio"${d.generateAudio?' checked':''}${!support?.available&&!d.generateAudio?' disabled':''}>${tr('generateAudio')}</label><span class="cv-tag" data-cv-audio-mode data-video-studio-state="${d.generateAudio?'enabled':''}">${tr(d.generateAudio?'audioEnabled':'silentVideo')}</span></div><p class="cv-muted cv-small cv-audio-description">${tr(d.generateAudio?'audioPromptHelp':'audioOffHelp')}</p>${support?.reason||!support?.available?`<p class="${state.catalog?'cv-error':'cv-muted'}">${esc(composerHint(support)||tr(state.catalog?'audioUnavailable':'audioAvailabilityUnknown'))}</p>`:''}${d.generateAudio?`${choices('models.audioVae',tr('audioVaeName'),r?.models?.audioVaes||[],d.models.audioVae)}<p class="cv-muted cv-small">${tr('audioVaeHelp')}</p>${state.catalog&&!(r?.models?.audioVaes||[]).length?button('hub',tr('hub')):''}`:''}</div>`;
  }
  function sourceView(role='first') {
    const fields=sourceFields(role),last=role==='last',guide=role==='guide',source=state[fields.value],error=state[fields.error],url = safeVideoMediaUrl(source?.url);
    const key = url ? 'reference:' + url : '', layout = videoMediaLayout({ratio:mediaRatios.get(key),width:source?.width,height:source?.height});
    const disabled=!canChooseSource(role),prefix=guide?'guide-':last?'last-':'';
    return `<div class="cv-source" data-cv-source-role="${role}">${url ? `<div class="cv-source-media" data-cv-orientation="${layout.orientation}" style="--cv-source-ratio:${layout.ratio}"><img data-cv-source-key="${esc(key)}" src="${esc(url)}" alt="${esc(source.name || tr(last?'endingImage':'source'))}"></div><p class="cv-muted cv-small cv-source-info" title="${esc(source.name)}">${esc(source.name)} · ${esc(source.width)} × ${esc(source.height)}</p>` : ''}<div class="cv-actions">${button('choose-'+prefix+'image-asset',tr('chooseImageAsset'),{disabled,text:!source})}${button('choose-'+prefix+'image', tr(state.uploading ? 'uploading' : 'browseImageFile'), { disabled,text:!source })}${source||state.draft[fields.id] ? button('remove-'+prefix+'image', tr('removeImage'), { disabled }) : ''}</div><input type="file" data-cv-upload="${role}" accept="image/png,image/jpeg,image/webp,image/avif" hidden><p class="cv-muted cv-small cv-source-help">${tr(last?'endingImageHelp':'sourceHelp')}</p>${error ? `<p class="cv-error" role="alert">${esc(error)}</p>` : ''}</div>`;
  }
  function modelChoiceView() {
    const info = videoModelChoices(recipe(), state.draft);
    const preset = info.choices.find(item => item.id === 'catalog-default');
    const status = info.current.ready ? 'modelFilesReady' : 'chooseModelFiles';
    info.html = '<div class="cv-model-choice"><span><strong>' + tr(info.matchesPreset ? 'catalogModelPreset' : 'manualModelSelection') + '</strong><small data-video-studio-state="' + (info.current.ready?'ready':'') + '">' + tr(status) + '</small></span><div class="cv-actions">' +
      (!info.matchesPreset && preset.ready ? button('use-model-preset', tr('useCatalogPreset')) : '') + button('model-files', tr('modelSettings'),{text:true,attributes:'aria-haspopup="dialog"'}) + '</div></div>';
    return info;
  }
  function formView() {
    if(noticeBlocked()||emptyWorkspace())return '';
    const r = recipe(), d = state.draft;
    const supportedFields=videoModelFields(r,d);
    const modelFields = MODEL_FIELDS.filter(([key, list]) => supportedFields.includes(key)&&((r?.models?.[list] || []).length || d.models[key] || r?.modelFiles?.[key])).map(([key, list, label]) => {
      const values = [...(r?.models?.[list] || [])].sort((a, b) => Number(r?.suggestedModels?.includes(b)) - Number(r?.suggestedModels?.includes(a)));
      return choices('models.' + key, tr(key === 'primary' && r?.models?.secondary?.length ? 'highNoiseModelName' : label), values, d.models[key], false, ['primary', 'secondary'].includes(key) ? r?.suggestedModels : []);
    }).join('');
    return videoGenerationView({ draft: { ...d, random: state.random }, recipe: r, catalog: state.catalog, scene: scene(),
      controls: generationView(), modelFields, modelChoice: modelChoiceView(), source: sourceView(), lastSource:supportsEndingImage()?sourceView('last'):'',
      references:state.draft.mode==='reference'?renderVideoReferenceInputs({draft:state.draft,sources:Object.fromEntries((state.draft.referenceSourceIds||[]).map(id=>[id,referenceSource(id)])),errors:Object.fromEntries((state.draft.referenceSourceIds||[]).map(id=>[id,referenceErrors.get(referenceKey(id))])),error:referenceError,disabled:noticeBlocked()||!state.project||busyProject()||state.uploading||state.loading||state.conflict||state.submitting,esc,tr,button,choices}):'',guideSource:state.draft.mode==='reference'&&state.draft.guideSourceId?sourceView('guide'):'',audio: audioView(),
      loras: loraView(), recommendation: recommendationView(), storageWarning: storageWarningView(), samplingInfo:samplingInfo(d),
      lengthGuidance:state.catalog?renderVideoDurationGuidance(lengthGuidance(false),{esc}):'',
      runtimeSettings: `<section class="cv-runtime-settings"><div data-cv-context>${contextView()}</div><div data-cv-memory>${memoryView()}</div></section>`,
      outputFolder: outputFolderView(), disabled: state.submitting || busyProject(), tr, esc, button, number, check, choices });
  }
  function outputFolderView() {
    const output=state.catalog?.options?.output||{},root=output.root||'',folder=state.draft.output.folder;
    const automatic='AWIW/Video/'+(state.draft.recipeId||'…')+'/YYYY-MM-DD',relative=folder||automatic;
    const destination=root?root.replace(/[\\/]$/,'')+(root.includes('\\')?'\\':'/')+relative.replace(/[\\/]/g,root.includes('\\')?'\\':'/'):relative;
    return `<section class="cv-section cv-generation-save"><div class="field"><label for="cv-output-folder">${tr('saveFolder')}</label><div class="cv-output-folder-input"><input id="cv-output-folder" type="text" data-cv-field="output.folder" value="${esc(folder)}" maxlength="180" placeholder="${tr('automaticFolder')}" spellcheck="false" aria-describedby="cv-output-help">${button('browse-output',tr('browseOutput'),{text:true,disabled:!root||!output.browseable})}</div></div><code data-cv-output-path>${esc(destination)}</code><p id="cv-output-help" class="cv-muted cv-small">${tr('saveFolderHelp')}</p></section>`;
  }
  function paintForm() {
    const form = host?.querySelector('.cv-form'); if (!form) return;
    activateNotice();
    const context = state.environmentId + ':' + (state.project?.id || '') + ':' + state.sceneId;
    if (formContext) detailStates.set(formContext, Object.fromEntries([...form.querySelectorAll('[data-cv-detail]')].map(item => [item.dataset.cvDetail, item.open])));
    const scroll = host.querySelector('.cv-inspector').scrollTop;
    const loraScroll = form.querySelector('.cv-lora-list')?.scrollTop || 0;
    const sameContext = context === formContext, drawer = form.querySelector('.cv-settings-drawer');
    const oldDuration=form.querySelector('[data-cv-field=duration]');
    const preservedDuration=sameContext&&oldDuration&&(!oldDuration.validity.valid||Number.isFinite(oldDuration.valueAsNumber)
      &&requestedVideoFrameCount(oldDuration.valueAsNumber,state.draft.fps,frameConstraints(recipe(),state.draft))===state.draft.frames)?oldDuration.value:null;
    const wasDrawerOpen = Boolean(drawer?.open), drawerOpen = wasDrawerOpen && sameContext;
    const drawerScroll = drawer?.querySelector('.cv-drawer-body')?.scrollTop || 0;
    const focused = form.contains(document.activeElement) ? document.activeElement : null;
    const selection = focused && typeof focused.selectionStart==='number' ? [focused.selectionStart,focused.selectionEnd,focused.selectionDirection] : null;
    const assistantSlot = form.querySelector('[data-cv-ai-assistant]');
    const assistantFocus = assistantSlot?.contains(focused) ? focused : null;
    const nativeChoice = focused?.closest('.choice-picker')?.previousElementSibling;
    const focusedField = focused?.dataset.cvField || nativeChoice?.dataset.cvField;
    const focusedAction = focused?.dataset.cvAction, focusedValue = focused?.dataset.value;
    const focusedSummary = focused?.tagName === 'SUMMARY' ? focused.closest('[data-cv-detail]')?.dataset.cvDetail : null;
    if (drawer?.open) drawer.close();
    form.innerHTML = formView(); formContext = context;
    if(preservedDuration!==null&&form.querySelector('[data-cv-field=duration]'))form.querySelector('[data-cv-field=duration]').value=preservedDuration;
    paintDurationControls();paintLengthGuidance();
    // Keep helper inputs and running jobs attached when model/source changes rebuild the video form.
    const nextAssistant=form.querySelector('[data-cv-ai-assistant]');
    if(noticeBlocked()||emptyWorkspace()){if(assistantMounted){videoAI.unmount();assistantMounted=false;}}
    else if(assistantSlot&&assistantMounted)nextAssistant?.replaceWith(assistantSlot);
    else if(nextAssistant){videoAI.mount(host);assistantMounted=true;}
    const previous = detailStates.get(context);
    for (const item of form.querySelectorAll('[data-cv-detail]')) if (previous && Object.hasOwn(previous, item.dataset.cvDetail)) item.open = previous[item.dataset.cvDetail];
    while (detailStates.size > 96) detailStates.delete(detailStates.keys().next().value);
    host.querySelector('.cv-inspector').scrollTop = scroll;
    if(sameContext&&form.querySelector('.cv-lora-list'))form.querySelector('.cv-lora-list').scrollTop=loraScroll;
    if (drawerOpen && !noticeBlocked() && !emptyWorkspace()) {
      const nextDrawer = form.querySelector('.cv-settings-drawer'); openWorkbenchDrawer(nextDrawer);
      nextDrawer.querySelector('.cv-drawer-body').scrollTop = drawerScroll;
    }
    paintToolbar(); hydrateLoras(); inspectStorage();
    if (focused && sameContext) {
      const control = assistantFocus?.isConnected ? assistantFocus : focusedField ? [...form.querySelectorAll('[data-cv-field]')].find(field=>field.dataset.cvField===focusedField) : focusedAction ? [...form.querySelectorAll('[data-cv-action]')].find(control=>control.dataset.cvAction===focusedAction&&control.dataset.value===focusedValue) : focusedSummary ? [...form.querySelectorAll('[data-cv-detail]')].find(detail=>detail.dataset.cvDetail===focusedSummary)?.querySelector('summary') : null;
      const target = control?.hidden && control.nextElementSibling?.matches('.choice-picker') ? control.nextElementSibling.querySelector('.choice-picker-trigger') : control;
      target?.focus({preventScroll:true});
      if(selection&&typeof target?.setSelectionRange==='function')target.setSelectionRange(...selection);
    } else if (wasDrawerOpen && !drawerOpen) host.querySelector('[data-cv-action=open-settings]')?.focus({preventScroll:true});
  }
  function generationTimeView(job,compact=false){
    const ms=completedVideoDurationMs(job);if(ms===null)return '';
    const total=Math.floor(ms/1000),hours=Math.floor(total/3600),minutes=Math.floor(total%3600/60),seconds=total%60;
    const elapsed=ms>0&&ms<1000?tr('timeUnderSecond'):hours?tr('timeHours',{hours,minutes,seconds}):minutes?tr('timeMinutes',{minutes,seconds}):tr('timeSeconds',{seconds});
    const tag=compact?'small':'p';
    return `<${tag} class="cv-generation-time${compact?' cv-generation-time-compact':''}" data-cv-generation-time title="${esc(tr('generationTimeHelp'))}">${tr('generationTime')} · <strong>${esc(elapsed)}</strong>${compact?'':` <span>· ${tr('queueWaitExcluded')}</span>`}</${tag}>`;
  }
  function paintExecution() {
    if (!host) return;
    const options = {project:state.project,jobs:state.jobs,selected:state.selected,submitting:state.submitting,canceling:state.canceling,loading:state.loading,ready:readyToSubmit(),reason:generationReason(),uncertain:state.uncertain};
    let execution = resolveVideoExecution(options);
    const environmentJob = !execution.active && (state.jobs.find(item=>item.status==='running') || state.jobs.find(active));
    if (environmentJob) execution = resolveVideoExecution({...options,project:{environmentId:state.environmentId,scenes:[{candidates:[environmentJob]}]},selected:null,submitting:false});
    paintVideoExecutionDock(host,{execution,external:Boolean(environmentJob),draft:state.draft,tr,icon,canceling:state.canceling,reason:generationReason(),workspaceView,timelineCount:state.project?.timeline?.length||0,timelineSummary:host.querySelector('[data-cv-scene-count]')?.textContent||''});
  }
  function resultAudioView(file) {
    const clip = timelineClip(), withTrack = Boolean(file && state.project?.audioTrack && workspaceView === 'assemble' && clip && state.previewSource && sourceKey(clip.source) === sourceKey(state.previewSource));
    const label = withTrack ? t('videoAudio.' + (typeof file.hasAudio === 'boolean' ? file.hasAudio ? 'videoWithSound' : 'videoSilent' : 'previewWithSoundtrack')) : typeof file?.hasAudio === 'boolean' ? tr(file.hasAudio ? 'audioPresent' : 'silentVideo') : '';
    return (label ? `<p class="cv-result-audio cv-muted cv-small">${esc(label)}</p>` : '') + (file && state.project?.audioTrack ? `<p class="cv-muted cv-small" data-cva-export-note>${esc(t('videoAudio.clipDownloadHelp'))}</p>` : '');
  }
  function resultSaveView() {
    const target=resultAssetTarget();if(!target)return '';
    const receipt=resultAssets.get(target.key)||(target.registration?.status==='complete'?target.registration:null),file=target.file;
    const relative=[file.subfolder,file.filename].filter(Boolean).join('/');
    const manualError=resultAssetError?.key===target.key?resultAssetError.message:'';
    const registrationError=manualError||(!receipt&&target.registration?.status==='failed'?target.registration.error:'');
    return `<div class="cv-result-save" data-cv-result-save><strong>${tr(receipt?.path?'savedVideo':'outputVideo')}</strong><code>${esc(receipt?.path||file.localPath||relative)}</code><p class="cv-muted cv-small">${tr(target.assetId?'assetVideoHelp':'savedVideoHelp')}</p>${button('open-result-asset',tr(openingResultKey===target.key?'openingAsset':registrationError?'retryResultAsset':'openResultAsset'),{text:true,disabled:Boolean(openingResultKey),attributes:'aria-busy="'+(openingResultKey===target.key)+'"'})}${registrationError?`<p class="cv-error" role="alert">${manualError?'':tr('assetRegistrationFailed')+' '}${esc(registrationError)}</p>`:''}</div>`;
  }
  function resultSettingsView(job) {
    const settings=job?.settings;if(!settings)return '';
    const selected=state.catalog?.recipes?.find(item=>item.id===settings.recipeId),profile=selected?.samplingProfiles?.find(item=>item.id===(settings.samplingProfileId||'base'));
    const row=(label,value)=>`<dt>${tr(label)}</dt><dd>${esc(value)}</dd>`,owner=jobEnvironment(job);
    const sourceName=id=>referenceSources.get(owner+':'+id)?.name||id;
    const references=Array.isArray(settings.referenceSourceIds)?settings.referenceSourceIds:[];
    return `<details class="cv-result-settings"><summary>${tr('details')}</summary><dl>${row('preset',job.name||settings.recipeId)}${settings.models?.primary?row('modelName',settings.models.primary):''}${settings.samplingProfileId||profile?row('samplingProfile',profile?.name||settings.samplingProfileId||'base'):''}${['minimax-h3','minimax-h3-ref2va'].includes(settings.recipeId)?row('decodingProfile',tr((settings.decodingProfileId||'standard')==='standard'?'decodingStandard':'decodingFast'))+(settings.decodingProfileId==='lightvae-lite-int8'&&settings.models?.videoDecoder?row('videoDecoderName',settings.models.videoDecoder):''):''}${row('steps',settings.steps)}${row('timing',`${settings.width} × ${settings.height} · ${settings.frames} frames · ${settings.fps} fps`)}${row('audio',tr(settings.generateAudio===true?'audioEnabled':'silentVideo'))}${row('usedSeed',settings.seed)}${settings.sourceId?row('source',settings.sourceId):''}${settings.lastSourceId?row('lastImage',settings.lastSourceId):''}${references.length?row('referenceImages',references.map((id,index)=>`Picture ${index+1}: ${sourceName(id)}`).join(' · '))+row('referenceSizing',tr(settings.refImageSize==='max'?'referenceSizeMax':'referenceSizeMatch')):''}${settings.guideSourceId?row('referenceGuide',sourceName(settings.guideSourceId)):''}</dl><pre>${esc(settings.prompt)}</pre></details>`;
  }
  function paintMediaLayout(stage, ratio) {
    if (!stage) return;
    const layout = videoMediaLayout({ratio});
    stage.style.setProperty('--cv-media-ratio', String(layout.ratio)); stage.dataset.cvOrientation = layout.orientation;
    const workspace = host?.querySelector('.cv-workspace');
    if (workspace) { workspace.style.setProperty('--cv-preview-ratio', String(layout.ratio)); workspace.dataset.previewOrientation = layout.orientation; }
  }
  function resultView() {
    if(noticeBlocked()||emptyWorkspace())return '';
    const job = state.selected, file = videoFile(job),downloadFile=(job?.files||[]).find(item=>item.role==='download'&&safeVideoMediaUrl(item.url))||file;
    const deliveryError=job?.delivery?.error,deliveryWarning=job?.delivery?.warning;const displayName=state.previewSource?sourceName(state.previewSource,job?.name):job?sourceName(jobSource(job),job.name):tr('result');
    const referenceUrl=!file&&!job&&state.draft.mode==='image'?safeVideoMediaUrl(state.source?.url):'',referenceKey=referenceUrl?'reference:'+referenceUrl:'';
    const media = file ? `<video data-cv-duration-key="${esc(mediaDurationKey(file))}" data-asset-media-key="${esc(job.promptId + ':' + file.url)}" src="${esc(file.url)}" controls playsinline preload="metadata" aria-label="${esc(displayName)}"></video>` : referenceUrl ? `<div class="cv-reference-preview"><img data-cv-reference-key="${esc(referenceKey)}" src="${esc(referenceUrl)}" alt="${esc(state.source.name || tr('source'))}"></div>` : `<div class="cv-empty">${icon('video')}<h3>${tr(active(job) ? 'waiting' : job?.status === 'failed' ? 'failed' : job?.status === 'complete' ? 'noFiles' : 'emptyTitle')}</h3><p class="cv-muted">${tr(active(job) ? 'background' : 'emptyHelp')}</p></div>`;
    const ratio=referenceUrl?mediaRatios.get(referenceKey)||Number(state.source.width)/Number(state.source.height):mediaRatios.get(mediaDurationKey(file))||Number(file?.width)/Number(file?.height)||Number(job?.settings?.width)/Number(job?.settings?.height)||(!file&&!referenceUrl?Number(state.draft.width)/Number(state.draft.height):0);
    const layout = videoMediaLayout({ratio}), downloadLabel = tr('download') + (downloadFile && downloadFile !== file ? ' · ' + (downloadFile.filename || '').split('.').pop().toUpperCase() : '');
    const download = downloadFile ? renderComposerIconLink({icon:'download',label:downloadLabel,href:downloadFile.url,download:downloadFile.filename || 'video.mp4'}) : '';
    return `<div class="cv-stage" data-cv-orientation="${layout.orientation}" style="--cv-media-ratio:${layout.ratio}">${media}</div>${referenceUrl?`<p class="cv-reference-caption">${tr('inputPreviewCaption')}</p>`:''}${generationTimeView(job)}${resultSaveView()}<div data-cv-preview-audio>${resultAudioView(file)}</div>${state.playbackError?`<p class="cv-muted cv-small" role="status">${esc(state.playbackError)}</p>`:''}<div class="cv-actions cv-result-tools">${download}${file&&job?.status==='complete'?button('upscale-clip',tr('aiUpscale'),{disabled:busyProject()||state.conflict||upscaleSubmitting}):''}${job?.settings ? button('reuse', tr('reuse')) : ''}${job?.graph || job?.prompt ? button('workflow', tr('workflow')) : ''}</div>${deliveryWarning?`<p class="cv-muted cv-small" role="status">${esc(typeof deliveryWarning==='string'?deliveryWarning:deliveryWarning.message||'')}</p>`:''}${deliveryError?`<p class="cv-error" role="alert">${tr('conversionFailed')} ${esc(typeof deliveryError==='string'?deliveryError:deliveryError.message||'')}</p>`:''}${job?.error ? `<p class="cv-error" role="alert">${esc(typeof job.error === 'string' ? job.error : job.error.message)}</p>` : ''}${resultSettingsView(job)}`;
  }
  function paintResults() {
    if (!host) return;
    if(noticeBlocked()||emptyWorkspace()){
      for(const selector of ['[data-cv-result]','[data-cv-bin]','[data-cv-trim-panel]','[data-cv-exports]'])host.querySelector(selector)?.replaceChildren();
      paintWorkspaceView();return;
    }
    const errors = host.querySelector('[data-cv-result-error]'), runError=state.project?.run?.error,error = state.uncertain ? tr('networkHelp') : state.historyError|| (typeof runError==='string'?runError:runError?.message||'');
    const errorHtml = `${error ? `<p class="cv-error" role="alert">${esc(error)}</p>` : ''}${state.uncertain ? button('recover', tr('reconnect')) : ''}`;
    if (errors.innerHTML !== errorHtml) errors.innerHTML = errorHtml;
    paintExecution();
    const result = host.querySelector('[data-cv-result]'), template = document.createElement('div'); template.innerHTML = resultView();
    if (result.querySelector('details')?.open && template.querySelector('details')) template.querySelector('details').open = true;
    // Stable media and its stage remain attached while background jobs progress.
    const stage = result.querySelector('.cv-stage'), nextStage = template.querySelector('.cv-stage');
    const media=stage?.querySelector('video,.cv-reference-preview img'),nextMedia=nextStage?.querySelector('video,.cv-reference-preview img');
    patchAssetWorkspace(result, template, { gridSelector: '.cv-run-list', cardAttribute: 'data-value', preserveSelectors: media&&media.tagName===nextMedia?.tagName&&media.getAttribute('src')===nextMedia.getAttribute('src') ? ['.cv-stage'] : [] });
    const attachedStage = result.querySelector('.cv-stage'); paintMediaLayout(attachedStage, attachedStage?.style.getPropertyValue('--cv-media-ratio'));
    if(!state.dragging)paintBin();
    const add=host.querySelector('[data-cv-action=import-candidate]');if(add)add.disabled=busyProject()||state.conflict||!(state.previewSource||sourceForJob(state.selected))||state.selected?.status!=='complete';
    const previewName=host.querySelector('[data-cv-preview-name]');previewName.textContent=state.selected?(state.previewSource?sourceName(state.previewSource,state.selected.name):sourceName(jobSource(state.selected),state.selected.name)):'';previewName.title=previewName.textContent;
    const player=host.querySelector('.cv-stage video');if(player)player.setAttribute('aria-label',previewName.textContent||tr('result'));
    enhanceContextChoices();
    const trim=host.querySelector('[data-cv-trim-panel]');if(!trim.contains(document.activeElement))trim.innerHTML=trimView();
    paintExports();
    const info=host.querySelector('[data-cv-run-state]');info.textContent=state.project?.run?tr('runState',{status:tr(state.project.run.status==='stopping'?'stopping':state.project.run.status),scene:state.project.scenes.find(item=>item.id===state.project.run.currentSceneId)?.name||''}):'';
    host.querySelector('[data-cv-action=play-sequence]').textContent=tr(state.playing?'pauseSequence':'playSequence');
    paintWorkspaceView();
    soundtrack.paint();
  }
  function projectPickerView(){
    return `<dialog class="cv-work-open-dialog composer-work-dialog composer-saved-work-dialog" aria-labelledby="cv-open-work-title"><div class="composer-saved-work-body"><header><h2 id="cv-open-work-title">${workText('open')}</h2>${renderComposerIconButton({icon:'x',label:workText('cancel'),className:'composer-control-bare',attributes:'data-cv-action="close-projects"'})}</header><label class="composer-saved-work-search"><span class="sr-only">${workText('search')}</span>${icon('search')}<input type="search" data-cv-work-query placeholder="${workText('search')}" aria-label="${workText('search')}"></label><select data-cv-project aria-label="${tr('project')}" aria-hidden="true" tabindex="-1" hidden></select><div data-cv-saved-controls></div><div class="composer-work-dialog-list cv-project-list" data-cv-project-list role="group" aria-label="${tr('savedProjects')}"></div><p class="cv-muted cv-small" data-cv-projects-empty>${tr('noSavedProjects')}</p></div></dialog><dialog class="cv-work-name-dialog composer-work-dialog" aria-labelledby="cv-work-name-title"><h2 id="cv-work-name-title">${tr('renameProject')}</h2><label class="field"><span>${tr('projectName')}</span><input data-cv-project-name maxlength="160" placeholder="${tr('untitledVideo')}" aria-label="${tr('projectName')}" required></label><div class="cv-actions">${button('close-project-name',tr('close'))}${button('confirm-project-name',tr('saveProject'),{primary:true})}</div></dialog>`;
  }
  function projectDockView(){
    return videoExecutionDock({tr,button,icon}).replace('<div class="composer-execution-actions">',`<div class="composer-execution-actions">${button('save-project',workText('save'),{disabled:true,attributes:'data-cv-storage'})}`);
  }
  function render() {
    return `<div class="cv-workspace cv-timeline-workspace creation-workbench video-studio" data-view="${workspaceView}" data-projects="tabs"><div class="cv-project-bar" data-cv-workbar>${workbarView()}</div><div data-cv-notice>${noticeView()}</div><section class="cv-empty-workspace" data-cv-empty-workspace hidden></section><section class="cv-notice-closed" data-cv-license-blocked hidden></section><div data-cv-model-notice-dialog></div><header class="studio-heading video-studio-heading" data-cv-studio-heading><div><span class="studio-kicker">${tr('studioKicker')}</span><h1>${tr('studioTitle')}</h1></div><p>${tr('studioDescription')}</p></header><div class="cv-editing-grid"><aside class="cv-media-bin"><div class="cv-bin-heading composer-panel-header"><div class="studio-workarea-heading"><span class="studio-kicker studio-workarea-kicker">${tr('studioMaterialsKicker')}</span><h2>${tr('candidates')}</h2></div>${button('import-gallery',tr('importGallery'))}</div><p class="cv-muted cv-small cv-bin-help">${tr('binHelp')}</p>${binControlsView()}<div class="cv-run-list cv-bin-list" data-cv-bin></div>${button('import-candidate',tr('addToTimeline'))}<div data-cv-bin-exports><div data-cv-exports></div></div></aside><aside id="cv-input-column" class="cv-inspector workbench-scroll" tabindex="0" aria-label="${tr('createVideo')}"><button type="button" class="composer-region-rail" data-cv-input-rail data-cv-action="show-input" aria-label="${tr('showInput')}" aria-controls="cv-form" aria-expanded="false" hidden><img class="icon" src="/public/icons/chevron-right.svg" alt=""><span>${tr('videoInputs')}</span></button><header class="cv-input-heading composer-panel-header studio-pane-header"><div class="video-pane-copy studio-pane-copy"><span class="studio-kicker studio-workarea-kicker" data-cv-input-kicker>${tr('studioCreateKicker')}</span><h2 class="cv-inspector-heading" data-cv-inspector-heading>${tr('videoInputs')}</h2><p class="video-pane-description" data-cv-input-description>${tr('studioInputDescription')}</p></div>${button('toggle-input',tr(inputCollapsed?'showInput':'hideInput'),{className:'composer-region-collapse panel-header-toggle',attributes:`aria-pressed="${inputCollapsed}" aria-expanded="${!inputCollapsed}" aria-controls="cv-input-column"`})}</header><form id="cv-form" class="cv-form">${formView()}</form><div class="cv-edit-inspector" data-cv-edit-inspector hidden><div data-cv-trim-panel></div><div class="cv-section" data-cv-edit-empty><h2>${tr('selectClipToEdit')}</h2><p class="cv-muted">${tr('selectClipToEditHelp')}</p></div><div class="cv-section" data-cv-edit-actions><p class="cv-muted">${tr('clipEditingHelp')}</p>${button('return-generation',tr('returnGeneration'))}</div><div data-cva-card></div></div></aside><div class="composer-region-divider panel-resize-gap cv-input-divider" data-cv-input-divider><div class="composer-region-resize" data-cv-resize-input role="separator" tabindex="0" aria-orientation="vertical" aria-label="${tr('resizeInputs')}" aria-controls="cv-input-column"></div></div><section class="cv-results workbench-scroll" tabindex="0" aria-label="${tr('result')}"><div class="cv-result-heading composer-panel-header studio-pane-header"><div class="video-pane-copy studio-pane-copy"><span class="studio-kicker studio-workarea-kicker" data-cv-result-kicker>${tr('studioOutputKicker')}</span><h2>${tr('result')}</h2><p class="video-pane-description">${tr('studioOutputDescription')}</p><span data-cv-preview-name></span></div><span class="studio-pane-icon video-preview-symbol" aria-hidden="true">${icon('video')}</span>${button('play-sequence',tr('playSequence'))}</div><div data-cv-result-error></div><div data-cv-result>${resultView()}</div><div data-cv-generation-exports></div></section></div><section class="cv-timeline"><div class="cv-timeline-heading"><div><strong>${tr('timeline')}</strong><span data-cv-scene-count></span></div><div class="cv-actions">${button('continue-scene',tr('continueScene'))}${button('duplicate-clip',tr('duplicateClip'))}${button('remove-clip',tr('removeClip'))}</div></div><div class="cv-timeline-clips" data-cv-timeline></div><div class="cv-audio-track" data-cva-track></div><p class="cv-muted cv-small" data-cv-run-state role="status"></p></section>${projectDockView()}${projectPickerView()}<dialog class="cv-export-dialog"><form method="dialog"><h2>${tr('exportSequence')}</h2><p class="cv-muted">${tr('exportHelp')}</p><label class="field">${tr('fileFormat')}<select data-cv-export="format">${['mp4','webm','avi','webp'].map(value=>`<option value="${value}">${tr('format_'+value)}</option>`).join('')}</select></label><p class="cv-muted cv-small" data-cv-export-help>${esc(exportFormatHelp('mp4'))}</p><div class="cv-two"><label class="field">${tr('width')}<input data-cv-export="width" type="number" min="256" max="3840" step="2" value="1280"></label><label class="field">${tr('height')}<input data-cv-export="height" type="number" min="256" max="2160" step="2" value="720"></label></div><label class="field">${tr('fps')}<input data-cv-export="fps" type="number" min="8" max="60" value="24"></label><div class="cv-actions">${button('confirm-export',tr('exportSequence'),{primary:true})}${button('close-export',tr('close'))}</div></form></dialog><dialog class="cv-take-dialog" aria-labelledby="cv-take-title" aria-describedby="cv-take-description"><h2 id="cv-take-title">${tr('removeTakeTitle')}</h2><p id="cv-take-description" class="cv-muted">${tr('removeTakeHelp')}</p><p data-cv-take-name></p><p class="cv-error" data-cv-take-error role="alert"></p><div class="cv-actions">${button('close-remove-take',tr('cancel'))}${button('confirm-remove-take',tr('removeTake'),{primary:true})}</div></dialog><dialog class="cv-rename-dialog" aria-labelledby="cv-rename-title"><h2 id="cv-rename-title">${tr('renameClip')}</h2><p class="cv-muted">${tr('renameClipHelp')}</p><label class="field"><span>${tr('timelineClipName')}</span><input data-cv-rename-name maxlength="160" required></label><div class="cv-actions">${button('cancel-rename',tr('cancel'))}${button('confirm-rename',tr('saveProject'),{primary:true})}</div></dialog><div data-cv-dialogs></div></div>`;
  }
  async function createModelWork(id,configurationId=''){
    if(!host||state.project||!state.environmentId||state.loading||state.projectTransition||noticeTransition)return false;
    const selected=state.catalog?.recipes?.find(item=>item.id===id);if(!selected)return false;
    const configuration=configurationId?videoStartConfigurations(state.catalog).find(item=>item.id===configurationId&&item.recipeId===id):null;
    if(configurationId&&!configuration)return false;
    const own=epoch,environmentId=state.environmentId,token=++projectRead,approvalKey=noticeKey();
    const current=()=>Boolean(host&&own===epoch&&environmentId===state.environmentId&&token===projectRead&&!state.project);
    noticeTransition=isH3({recipeId:id});state.projectTransition=true;paintToolbar();
    try{
      if(isH3({recipeId:id})&&(!await checkNotice({key:approvalKey,isCurrent:current})||!current()))return false;
      const draft=restoreDraft({...selected.defaults,...configuration?.settings,recipeId:id,mode:configuration?.settings.mode||(selected.modes?.includes('text')?'text':selected.modes?.[0]||'text'),prompt:'',negativePrompt:'',sourceId:'',lastSourceId:''});
      const created=await api(route('/video/projects'),{name:tr('untitledVideo'),draft,random:true});if(!current())return false;
      acceptProject(created);if(isH3({recipeId:id})&&modelNotice.retargetApproved(approvalKey,noticeKey()))noticeActivation=noticeKey();state.projects=[state.project,...state.projects.filter(item=>item.id!==state.project.id)];openedProjectIds[environmentId]=[state.project.id];state.conflict=false;state.saveError='';state.error='';setWorkspaceView('generate');persist();paintProjectHeader();paintForm();paintResults();paintTimeline();return true;
    }finally{if(own===epoch&&token===projectRead){noticeTransition=false;state.projectTransition=false;paintForm();paintResults();paintTimeline();}}
  }
  async function applyRecipe(id) {
    if (id === state.draft.recipeId) return true;
    if(isH3({recipeId:id})){
      const own=epoch,key=noticeKey(),previousRecipe=state.draft.recipeId,projectId=state.project?.id,sceneId=state.sceneId,environmentId=state.environmentId;
      const current=()=>Boolean(host&&own===epoch&&environmentId===state.environmentId&&projectId===state.project?.id&&sceneId===state.sceneId&&state.draft.recipeId===previousRecipe);
      noticeTransition=true;paintForm();
      try{if(!await checkNotice({key,isCurrent:current})||!current())return false;}
      finally{if(own===epoch){noticeTransition=false;paintForm();}}
    }
    const selectionKey = recipeId => state.generationEnvironmentId + ':' + (state.project?.id || '') + ':' + state.sceneId + ':' + recipeId;
    if (state.draft.recipeId) {recipeModelSelections.set(selectionKey(state.draft.recipeId), clone(state.draft.models));recipeDecodingSelections.set(selectionKey(state.draft.recipeId),state.draft.decodingProfileId||'standard');}
    const oldRecipe=recipe(),r = state.catalog?.recipes?.find(item => item.id === id),oldDecoding=state.draft.decodingProfileId||'standard',oldDecoder=state.draft.models.videoDecoder;
    if(oldRecipe)recipeInputSelections.set(selectionKey(oldRecipe.id),{mode:state.draft.mode,sourceId:state.draft.sourceId,lastSourceId:state.draft.lastSourceId,...(state.draft.mode==='reference'?restoreVideoReferences(state.draft):{})});
    if(oldRecipe?.family==='h3'&&oldRecipe.id!==r?.id)state.draft.loras=samplingProfileLoras(oldRecipe,state.draft.loras,'base');
    const firstSource=state.source;
    state.draft.recipeId = id;if(isH3({recipeId:id}))noticeActivation=noticeKey();
    clearEndingImage();
    if (r) {
      const values = r.defaults || {};
      for (const key of ['width', 'height', 'frames', 'fps', 'steps', 'cfg', 'memoryMode']) if (values[key] !== undefined) state.draft[key] = values[key];
      state.draft.mode = (r.modes || ['text']).includes(state.draft.mode) ? state.draft.mode : r.modes[0];
      if(r.supportsNegativePrompt===false)state.draft.negativePrompt='';
      for (const [key] of MODEL_FIELDS) state.draft.models[key] = values.models?.[key] || '';
      state.draft.generateAudio=values.generateAudio===true;state.draft.models.audioVae=values.models?.audioVae||'';
      if(r.family==='h3')state.draft.samplingProfileId=values.samplingProfileId||'base';else delete state.draft.samplingProfileId;
      const previous = recipeModelSelections.get(selectionKey(id)); if (previous) state.draft.models = clone(previous);
      state.draft.decodingProfileId=r.family==='h3'?(oldRecipe?.family==='h3'?oldDecoding:recipeDecodingSelections.get(selectionKey(id))||'standard'):'standard';
      if(r.family==='h3'&&oldRecipe?.family==='h3')state.draft.models.videoDecoder=oldDecoder||'';
      if(r.family!=='h3')state.draft.models.videoDecoder='';
      const inputs=recipeInputSelections.get(selectionKey(id));
      if(r.conditioning==='reference'){
        state.draft.sourceId='';
        Object.assign(state.draft,restoreVideoReferences(inputs||{mode:'reference',referenceSourceIds:firstSource?[firstSource.id]:[]}));
        if(firstSource)referenceSources.set(referenceKey(firstSource.id),firstSource);
      }else{
        delete state.draft.referenceSourceIds;delete state.draft.refImageSize;delete state.draft.guideSourceId;
        if(inputs){state.draft.mode=inputs.mode;state.draft.sourceId=inputs.sourceId;state.draft.lastSourceId=inputs.lastSourceId;}
      }
    }
    referenceError='';setWorkspaceView('generate');persist(); paintForm();await restoreSource();paintForm();return true;
  }
  async function applyInputMode(mode){
    if(!host||busyProject()||state.uploading||state.submitting||state.conflict)return false;
    const target=videoComposerRecipeForMode(recipe(),mode,state.catalog);if(!target)return false;
    const before={width:state.draft.width,height:state.draft.height,frames:state.draft.frames,fps:state.draft.fps,seed:state.draft.seed};
    if(target.id!==state.draft.recipeId&&!await applyRecipe(target.id))return false;
    state.draft.mode=mode;
    for(const[key,value]of Object.entries(before)){
      const bound=recipe()?.limits?.[key];if(!bound||value>=bound.min&&value<=bound.max)state.draft[key]=value;
    }
    if(mode==='reference'){
      state.draft.sourceId='';clearEndingImage();
      state.draft.referenceSourceIds||=[];state.draft.refImageSize||='match';
    }else{
      delete state.draft.referenceSourceIds;delete state.draft.refImageSize;delete state.draft.guideSourceId;
      if(mode==='text')state.draft.sourceId='';
      if(mode!=='image')clearEndingImage();
    }
    referenceError='';persist();paintForm();paintResults();await restoreSource();paintForm();paintResults();return true;
  }
  function resetEnvironment(id) {
    guidanceRead++;guidanceRefreshing=false;
    savedListError='';savedListLoading=false;++savedListRead;
    Object.assign(state, { environmentId: id, executionBinding:composerEnvironmentBinding(state.environments,id), catalog: null, loading: true, starting: false, submitting: false, jobs: [], selected: null, selectedId: '', source: null, sourceError: '', lastSource: null, lastSourceError: '', uploading: false, uncertain: false, error: '', historyError: '',project:null,projects:[],sceneId:'',clipId:'',previewSource:null,dirty:false,conflict:false,saveError:'',playing:false });baseline='';baselineAuthoring='';
    state.generationEnvironmentId=id;
    state.draft.sourceId = '';clearEndingImage();referenceError='';referenceSources.clear();referenceErrors.clear();recipeInputSelections.clear();state.guideSource=null;state.guideSourceError='';
  }
  async function restoreSource() {
    if (!state.project || !state.environmentId || state.uploading) return;
    const own=epoch,environmentId=state.environmentId,projectId=state.project?.id,sceneId=state.sceneId,recipeId=state.draft.recipeId;
    await Promise.all(['first',...(supportsEndingImage()?['last']:[]),...(state.draft.mode==='reference'&&state.draft.guideSourceId?['guide']:[])].map(async role=>{
      const fields=sourceFields(role),sourceId=state.draft[fields.id];
      if(!sourceId||state[fields.value]?.id===sourceId)return;
      state[fields.value]=null;
      const current=()=>own===epoch&&environmentId===state.environmentId&&projectId===state.project?.id&&sceneId===state.sceneId&&recipeId===state.draft.recipeId&&sourceId===state.draft[fields.id];
      try {const data=await api(`/environments/${encodeURIComponent(environmentId)}/video/sources`,{sourceId});if(current()){state[fields.value]=data.source||data;state[fields.error]='';}}
      catch(error){if(error.name==='AbortError')throw error;if(current())state[fields.error]=error.message;}
    }));
    if(recipeId==='minimax-h3-ref2va')await Promise.all((state.draft.referenceSourceIds||[]).map(async sourceId=>{
      const key=environmentId+':'+sourceId;
      if(referenceSources.has(key))return;
      const current=()=>own===epoch&&environmentId===state.environmentId&&projectId===state.project?.id&&sceneId===state.sceneId&&recipeId===state.draft.recipeId&&state.draft.referenceSourceIds?.includes(sourceId);
      try{const data=await api(`/environments/${encodeURIComponent(environmentId)}/video/sources`,{sourceId});if(current()){referenceSources.set(key,data.source||data);referenceErrors.delete(key);}}
      catch(error){if(error.name==='AbortError')throw error;if(current())referenceErrors.set(key,error.message);}
    }));
  }
  const environmentFingerprint=rows=>JSON.stringify(rows.map(row=>[row.id,row.defaultForNewWork,row.currentForNewWork,row.runtimeState,row.executionBinding?.identity,row.executionBinding?.registryId,row.executionBinding?.profileRevision,row.connection]));
  const executionBusy=()=>state.submitting||state.uncertain||runtimeBusy();
  function selectCurrentExecution(){
    const activeRun=['running','stopping'].includes(state.project?.run?.status)?state.project.run:null;
    const target={environments:state.environments,environmentId:activeRun?.executionEnvironmentId||(activeRun?state.project.environmentId:state.generationEnvironmentId)||state.environmentId,executionBinding:activeRun?.executionBinding||state.executionBinding};
    retainComposerEnvironment(target,{busy:executionBusy()});
    state.generationEnvironmentId=target.environmentId;state.executionBinding=target.executionBinding;
    if(!state.environmentId)state.environmentId=target.environmentId;
  }
  async function checkLiveEnvironment(){
    if(!host||checking||liveChecking)return;liveChecking=true;const own=epoch;
    try{const data=await api('/environments'),rows=data.items||[],target={environments:rows,environmentId:state.generationEnvironmentId||state.environmentId,executionBinding:state.executionBinding};retainComposerEnvironment(target,{busy:executionBusy()});if(own===epoch&&(target.environmentId!==state.generationEnvironmentId||environmentFingerprint(rows)!==environmentStamp||!state.catalog))await refresh({silent:true,environments:rows});}
    catch(error){if(own===epoch&&error.name!=='AbortError')state.error=error.message;}
    finally{if(own===epoch)liveChecking=false;}
  }
  async function refresh({revalidateNotice=false,silent=false,environments}={}) {
    if (checking || !host) return; checking = true; const own = epoch;
    if(!silent)state.loading = true; state.error = ''; if(!silent)paintToolbar();
    try {
      const data = environments?{items:environments}:await api('/environments'); state.environments = data.items || [];environmentStamp=environmentFingerprint(state.environments);
      selectCurrentExecution();
      if (!state.generationEnvironmentId) { state.catalog = null; return; }
      persist();
      // The engine inventory and saved work are independent reads. A cold model
      // scan must not hold the user's project, preview and timeline off screen.
      const restored=await Promise.allSettled([
        (()=>{const executionEnvironment=state.generationEnvironmentId;return api(executionRoute('/video/catalog')).then(catalog=>{if(own!==epoch||executionEnvironment!==state.generationEnvironmentId)return;state.catalog=videoComposerCatalog(catalog);state.draft=restoreDraft(state.draft);state.starting=false;paintForm();paintResults();paintTimeline();});})(),
        ensureProject(),
      ]);
      for(const result of restored)if(result.status==='rejected')throw result.reason;
      if (!state.draft.recipeId&&(state.project||!openedProjectIds[state.environmentId]&&saved?.draft?.prompt?.trim())) await applyRecipe(state.catalog.recipes.find(item => item.available)?.id || state.catalog.recipes[0]?.id || '');
      if(['running','stopping'].includes(state.project?.run?.status)){const previous=state.generationEnvironmentId;selectCurrentExecution();if(previous!==state.generationEnvironmentId)state.catalog=videoComposerCatalog(await api(executionRoute('/video/catalog')));}
      if(revalidateNotice&&isH3(state.draft)&&modelNotice.approved(noticeKey()))void checkNotice();
      await restoreSource(); await poll();
      if(pendingVideo){const asset=pendingVideo;pendingVideo=null;await importVideo(asset);}
      if (pendingImage) await openPendingImage();
    } catch (error) {
      if (error.name !== 'AbortError') { state.catalog = null; state.error = error.message; if (state.environmentId){try{await ensureProject();await poll();if(pendingVideo){const asset=pendingVideo;pendingVideo=null;await importVideo(asset);}if(pendingImage)await openPendingImage();}catch(projectError){state.saveError=projectError.message;}} }
    } finally { if (own === epoch) { checking = false; state.loading = false; paintToolbar(); paintForm(); paintResults();paintTimeline();paintProjectHeader(); if(pendingSettings)void openPendingSettings(); } }
  }
  async function loadJob(id) {
    const targetEnvironment = jobEnvironment(findJob(id));
    const value = await api(route('/video/jobs/' + encodeURIComponent(id),targetEnvironment));
    if (jobEnvironment(findJob(id)) !== targetEnvironment || state.selectedId !== id) return;
    state.selected = value.job || value;
    if (value.connectionError) state.historyError = value.connectionError;
    paintResults();
  }
  async function poll() {
    if (polling || removingTake || !state.environmentId || !host) return; polling = true; const own = epoch, targetEnvironment = state.environmentId;
    try {
      const environments=[...new Set([state.generationEnvironmentId,state.environmentId,...(state.project?.scenes||[]).flatMap(item=>(item.candidates||[]).map(job=>jobEnvironment(job)))].filter(Boolean))];
      const results=await Promise.allSettled(environments.map(async environmentId=>({environmentId,value:await api(route('/video/jobs',environmentId))})));
      if(own!==epoch||targetEnvironment!==state.environmentId)return false;const jobs=[],errors=[],unavailable=new Set();
      for(const [index,result] of results.entries()){if(result.status==='rejected'){unavailable.add(environments[index]);if(result.reason.name!=='AbortError')errors.push(result.reason.message);continue;}const {environmentId,value}=result.value;for(const job of value.items||[])jobs.push({...job,environmentId:job.environmentId||environmentId});if(value.error){unavailable.add(environmentId);errors.push(typeof value.error==='string'?value.error:value.error.message);}}
      // Losing a job-list response does not release an active execution or its origin.
      for(const job of state.jobs){const owner=jobEnvironment(job);if(unavailable.has(owner)&&!jobs.some(item=>item.promptId===job.promptId&&jobEnvironment(item)===owner))jobs.push(job);}
      state.jobs=jobs;state.historyError=errors.join(' ');
      const completed=jobs.filter(job=>jobEnvironment(job)===state.generationEnvironmentId&&job.status==='complete').map(job=>job.promptId+':'+job.finishedAt).sort().join('|');
      const previousCompleted=guidanceCompletions.get(state.generationEnvironmentId);
      guidanceCompletions.set(state.generationEnvironmentId,completed);
      if(previousCompleted!==undefined&&previousCompleted!==completed)void refreshLengthGuidance();
      if(state.project){const id=state.project.id,preview=state.previewOnly?state.selected:null;const response=await api(projectRoute()),project=response.project||response;if(targetEnvironment===state.environmentId&&state.project?.id===id&&!removingTake&&project.revision>=state.project.revision){if(!state.dirty&&!state.saving){acceptProject(project);if(preview&&!state.previewSource){state.previewOnly=true;state.selected=findJob(preview.promptId)||preview;state.selectedId=preview.promptId;}persist();}else{acceptProject(project,{preserveDraft:true,preserveRevision:true});}}}
      if(targetEnvironment!==state.environmentId)return false;
      if(state.previewOnly){const selected = state.jobs.find(item => item.promptId === state.selectedId);if(selected&&(!state.selected||state.selected.status!==selected.status||active(selected)||state.selected.startedAt!==selected.startedAt||state.selected.finishedAt!==selected.finishedAt||JSON.stringify(state.selected.delivery)!==JSON.stringify(selected.delivery)))await loadJob(selected.promptId);}
      paintResults();paintTimeline();paintToolbar();return !state.historyError && !state.selected?.connectionError;
    } catch (error) { if (targetEnvironment === state.environmentId && error.name !== 'AbortError') { state.historyError = tr('historyError') + ' ' + error.message; paintResults(); } }
    finally { if (own === epoch) polling = false; }
  }
  async function submit(sceneIds) {
    if(admitting)return;
    if(sceneIds){const eligible=new Set(eligiblePending().map(item=>item.id));if(!generationRuntimeReady()||!sceneIds.length||sceneIds.some(id=>!eligible.has(id)))return;}
    else if (!readyToSubmit() || !host.querySelector('form').reportValidity()) return;
    const preflight=epoch;admitting=true;try{await refresh({silent:true});}finally{if(preflight===epoch)admitting=false;}
    if(preflight!==epoch||!host||!generationRuntimeReady())return;
    if(sceneIds){const eligible=new Set(eligiblePending().map(item=>item.id));if(sceneIds.some(id=>!eligible.has(id)))return;}else if(!readyToSubmit())return;
    const own = epoch, previewAtSubmit=previewChoice, requestedSceneIds = sceneIds ? [...sceneIds] : [state.sceneId];
    if(requestedSceneIds.some(id=>isH3(state.project.scenes.find(item=>item.id===id)?.settings))){
      const projectId=state.project.id,environmentId=state.environmentId,targetScene=state.sceneId,settings=JSON.stringify(requestedSceneIds.map(id=>state.project.scenes.find(item=>item.id===id)?.settings));
      const current=()=>Boolean(host&&own===epoch&&projectId===state.project?.id&&environmentId===state.environmentId&&targetScene===state.sceneId&&settings===JSON.stringify(requestedSceneIds.map(id=>state.project.scenes.find(item=>item.id===id)?.settings)));
      noticeTransition=true;paintToolbar();
      try{if(!await checkNotice({isCurrent:current})||!current())return;}
      finally{if(own===epoch){noticeTransition=false;paintForm();}}
    }
    persist({commitRestoredSettings:true});
    state.submitting = true; state.error = ''; paintToolbar(); host.querySelector('fieldset').disabled = true;
    try {
      await flushSave();if(own!==epoch)return;const data = await api(projectRoute('/generate'), { revision:state.project.revision,sceneIds:requestedSceneIds,executionEnvironmentId:state.generationEnvironmentId });
      if(own!==epoch)return;
      // Release the previous result, while preserving a newer explicit preview chosen during admission.
      if(previewChoice===previewAtSubmit){state.playing=false;state.clipId='';state.previewSource=null;state.previewOnly=false;state.selected=null;state.selectedId='';}
      acceptProject(data);persist();paintResults();paintTimeline();await poll();
    } catch (error) {
      if (error.name !== 'AbortError') {
        state.error = error.message;
        if (!error.statusCode || error.statusCode >= 500) { state.uncertain = true; state.error = tr('networkHelp'); }
        paintResults();
      }
    } finally { if (own === epoch) { state.submitting = false; if (host) host.querySelector('fieldset').disabled = false; paintToolbar(); } }
  }
  async function importSource(body,{role='first',throwOnError=false}={}) {
    if(role==='reference')return importReferenceSource(body,{throwOnError});
    if (!state.environmentId) { pendingImage = body; return false; }
    if(role==='last'&&!supportsEndingImage())return false;
    const fields=sourceFields(role),own = epoch,targetEnvironment=state.environmentId,targetProject=state.project?.id,targetScene=state.sceneId,targetRecipe=state.draft.recipeId;
    const current=()=>own===epoch&&targetEnvironment===state.environmentId&&targetProject===state.project?.id&&targetScene===state.sceneId&&targetRecipe===state.draft.recipeId&&(role!=='last'||supportsEndingImage());
    state.uploading = true; state[fields.error] = ''; paintForm();
    try {
      const data = await api(route('/video/sources'), body);if(!current()){if(own===epoch)toast(tr('uploadSceneChanged'));return false;}state[fields.value] = data.source || data; state.draft[fields.id] = state[fields.value].id;
      if(role==='first'){state.draft.mode = 'image';if (!recipe()?.modes?.includes('image')) { const candidate = state.catalog?.recipes?.find(item => item.available && item.modes?.includes('image')) || state.catalog?.recipes?.find(item => item.modes?.includes('image')); if (candidate) applyRecipe(candidate.id); }}
      setWorkspaceView('generate');persist();return true;
    } catch (error) { if (current()&&error.name !== 'AbortError') {state[fields.error] = error.message;if(throwOnError)throw error;}return false; }
    finally { if (own === epoch) { state.uploading = false; await restoreSource(); if(own===epoch)paintForm(); } }
  }
  async function importReferenceSource(body,{throwOnError=false}={}){
    if(!state.project||state.draft.mode!=='reference'||state.submitting||busyProject())return false;
    if((state.draft.referenceSourceIds?.length||0)>=9){referenceError=tr('referenceLimit');paintForm();return false;}
    const own=epoch,environmentId=state.environmentId,projectId=state.project.id,sceneId=state.sceneId;
    const current=()=>own===epoch&&environmentId===state.environmentId&&projectId===state.project?.id&&sceneId===state.sceneId&&state.draft.mode==='reference';
    state.uploading=true;referenceError='';paintForm();
    try{
      const data=await api(route('/video/sources'),body);if(!current())return false;
      const source=data.source||data;referenceSources.set(referenceKey(source.id),source);referenceErrors.delete(referenceKey(source.id));
      const ids=state.draft.referenceSourceIds||[];if(!ids.includes(source.id))state.draft.referenceSourceIds=[...ids,source.id];
      persist();paintResults();return true;
    }catch(error){if(current()&&error.name!=='AbortError'){referenceError=error.message;if(throwOnError)throw error;}return false;}
    finally{if(own===epoch){state.uploading=false;if(host)paintForm();}}
  }
  async function openPendingImage() {
    if (!pendingImage || !host || !state.environmentId || state.projectTransition || state.uploading) return false;
    const request = pendingImage, own = epoch, previousEnvironment = state.environmentId, previousProject = state.project?.id;
    const targetEnvironment = newComposerEnvironment(state.environments,state.generationEnvironmentId).environmentId, token = ++projectRead;
    const current = () => own === epoch && token === projectRead && previousEnvironment === state.environmentId && previousProject === state.project?.id;
    // Keep ownership until this mount finishes, so a route/locale remount can retry the handoff.
    state.projectTransition = true; state.uploading = true; state.sourceError = ''; persist(); paintToolbar(); paintForm();
    try {
      // Save the old work and verify the image before creating or activating its new draft.
      await flushSave(); if (!current()) return false;
      const targetRoute = suffix => `/environments/${encodeURIComponent(targetEnvironment)}${suffix}`;
      const imported = await api(targetRoute('/video/sources'), request.body); if (!current()) return false;
      const source = imported.source || imported;
      const catalog = targetEnvironment === state.generationEnvironmentId ? state.catalog : videoComposerCatalog(await api(targetRoute('/video/catalog')));
      if (!current()) return false;
      const selectedRecipe = catalog?.recipes?.find(item => item.id === state.draft.recipeId && item.modes?.includes('image'))
        || catalog?.recipes?.find(item => item.available && item.modes?.includes('image')) || catalog?.recipes?.find(item => item.modes?.includes('image'));
      const approvalKey=noticeKey();
      noticeTransition=isH3({recipeId:selectedRecipe?.id});
      if(isH3({recipeId:selectedRecipe?.id})&&!await checkNotice({key:approvalKey,isCurrent:current}))return false;
      if(!current())return false;
      const keepSettings = Boolean(previousProject) && targetEnvironment === previousEnvironment && selectedRecipe?.id === state.draft.recipeId;
      const draft = restoreVideoDraft({ ...(keepSettings ? state.draft : selectedRecipe ? selectedRecipe.defaults : state.draft),
        recipeId: selectedRecipe?.id || state.draft.recipeId, mode: 'image', sourceId: source.id, lastSourceId:'', prompt: '', negativePrompt: '',
        output: keepSettings ? state.draft.output : selectedRecipe?.defaults?.output }, selectedRecipe);
      const projects = targetEnvironment === previousEnvironment ? state.projects : (await api(targetRoute('/video/projects'))).items || [];
      if (!current()) return false;
      const name = String(source.name || request.name || tr('untitledVideo')).replace(/\.[^./\\]+$/, '').slice(0, 160);
      const created = await api(targetRoute('/video/projects'), { name, draft, random: true, autoReleaseMemory: state.project?.autoReleaseMemory !== false });
      if (!current()) return false;
      if (targetEnvironment !== previousEnvironment) { state.jobs = []; state.historyError = ''; state.starting = false;savedListError='';savedListLoading=false;++savedListRead; }
      state.environmentId = targetEnvironment; state.generationEnvironmentId=targetEnvironment; state.executionBinding=composerEnvironmentBinding(state.environments,targetEnvironment); state.catalog = catalog; state.dirty = false; state.conflict = false; state.saveError = ''; state.error = ''; state.uncertain = false; state.playbackError = ''; state.playing = false;
      acceptProject(created);if(isH3({recipeId:selectedRecipe?.id})&&modelNotice.retargetApproved(approvalKey,noticeKey()))noticeActivation=noticeKey();state.source = source; state.sourceError = ''; state.projects = [state.project, ...projects.filter(item => item.id !== state.project.id)];
      openedProjectIds[targetEnvironment] ||= [];
      if (!openedProjectIds[targetEnvironment].includes(state.project.id)) openedProjectIds[targetEnvironment].push(state.project.id);
      setWorkspaceView('generate'); persist(); paintProjectHeader(); paintResults(); paintTimeline();
      return true;
    } catch (error) {
      if (current() && error.name !== 'AbortError') { state.sourceError = error.message; toast(error.message, { kind: 'error' }); }
      return false;
    } finally {
      if (own === epoch && token === projectRead) { if(pendingImage===request)pendingImage=null;noticeTransition=false;state.projectTransition = false; state.uploading = false; paintToolbar(); paintForm(); }
    }
  }
  async function upload(file,role='first') {
    if (!file || state.uploading) return;
    if(!canChooseSource(role))return;
    const fields=sourceFields(role);
    const setError=value=>{if(role==='reference')referenceError=value;else state[fields.error]=value;};
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/avif'].includes(file.type)) { setError(tr('invalidImage')); paintForm(); return; }
    if (file.size > 16 * 1024 * 1024) { setError(tr('imageTooLarge')); paintForm(); return; }
    const own = epoch,targetEnvironment=state.environmentId,targetProject=state.project?.id,targetScene=state.sceneId,targetRecipe=state.draft.recipeId; state.uploading = true; state[fields.error] = ''; paintForm();
    try {
      const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error(tr('invalidImage'))); reader.readAsDataURL(file); });
      if (own === epoch) {if(targetEnvironment!==state.environmentId||targetProject!==state.project?.id||targetScene!==state.sceneId||targetRecipe!==state.draft.recipeId){toast(tr('uploadSceneChanged'));return;}await importSource({ dataUrl, name: file.name },{role});}
    } finally { if (own === epoch) { state.uploading = false; await restoreSource(); if(own===epoch){paintForm();paintToolbar();} } }
  }
  async function openPendingSettings() {
    if(!pendingSettings||!host||state.loading||state.projectTransition||state.uploading)return false;
    const request=pendingSettings,own=epoch,previousEnvironment=state.environmentId,previousProject=state.project?.id,token=++projectRead;
    const current=()=>own===epoch&&token===projectRead&&state.environmentId===previousEnvironment&&state.project?.id===previousProject;
    state.projectTransition=true;paintToolbar();paintForm();
    try {
      await flushSave();if(!current())return false;
      const owner=request.environmentId||state.environmentId;
      if(!state.environments.some(item=>item.id===owner))throw new Error(tr('reuseEnvironmentUnavailable'));
      const draft=restoreDraft(request.settings);
      let first=null,last=null,guide=null;
      if(draft.sourceId){const data=await api(route('/video/sources',owner),{sourceId:draft.sourceId});first=data.source||data;draft.sourceId=first.id;}
      if(draft.lastSourceId){const data=await api(route('/video/sources',owner),{sourceId:draft.lastSourceId});last=data.source||data;draft.lastSourceId=last.id;}
      if(draft.mode==='reference'){
        const sources=await Promise.all((draft.referenceSourceIds||[]).map(async sourceId=>{const data=await api(route('/video/sources',owner),{sourceId});return data.source||data;}));
        if(!current())return false;
        draft.referenceSourceIds=sources.map(source=>source.id);
        for(const source of sources){referenceSources.set(owner+':'+source.id,source);referenceErrors.delete(owner+':'+source.id);}
        if(draft.guideSourceId){const data=await api(route('/video/sources',owner),{sourceId:draft.guideSourceId});guide=data.source||data;draft.guideSourceId=guide.id;}
      }
      if(!current())return false;
      const projects=owner===previousEnvironment?state.projects:(await api(route('/video/projects',owner))).items||[];
      const name=tr('reusedVideoName',{name:String(request.name||tr('untitledVideo')).replace(/\.[^./\\]+$/,'').slice(0,130)});
      const created=await api(route('/video/projects',owner),{name,draft,random:false,autoReleaseMemory:state.project?.autoReleaseMemory!==false});
      if(!current())return false;
      if(owner!==previousEnvironment){state.jobs=[];savedListError='';savedListLoading=false;++savedListRead;}
      state.environmentId=owner;state.dirty=false;state.conflict=false;state.saveError='';state.error='';state.historyError='';state.uncertain=false;state.playing=false;state.playbackError='';
      acceptProject(created);state.source=first;state.lastSource=last;state.guideSource=guide;state.sourceError='';state.lastSourceError='';state.guideSourceError='';referenceError='';
      state.projects=[state.project,...projects.filter(item=>item.id!==state.project.id)];openedProjectIds[owner]||=[];openedProjectIds[owner].push(state.project.id);
      setWorkspaceView('generate');persist();paintProjectHeader();paintResults();paintTimeline();toast(tr('reusedVideoName',{name:String(request.name||tr('untitledVideo')).replace(/\.[^./\\]+$/,'').slice(0,130)}));return true;
    } catch(error){if(current()&&error.name!=='AbortError')toast(error.message,{kind:'error'});return false;}
    finally{if(own===epoch&&token===projectRead){if(pendingSettings===request)pendingSettings=null;state.projectTransition=false;paintToolbar();paintForm();}}
  }
  function setField(field) {
    if(noticeBlocked()||busyProject())return;
    const key = field.dataset.cvField; if (!key) return;
    const value = field.type === 'checkbox' ? field.checked : field.type === 'number' ? field.valueAsNumber : field.value;
    if(key==='samplingProfileId'){if(!applySamplingProfile(value))field.value=state.draft.samplingProfileId||'base';return;}
    if(key==='decodingProfileId'){
      const next=selectVideoDecodingProfile(recipe(),state.draft,value);
      if(!next){field.value=state.draft.decodingProfileId||'standard';return;}
      state.draft=next;persist();paintForm();inspectStorage();return;
    }
    if (field.type === 'number' && !Number.isFinite(value)) {if(key==='duration'){paintLengthGuidance();paintToolbar();}return;}
    if(key==='generateAudio'&&value&&!recipe()?.audioSupport?.available){field.checked=state.draft.generateAudio;return;}
    if(key==='generateAudio'&&value&&!state.draft.models.audioVae){const candidate=recipe()?.defaults?.models?.audioVae;if(candidate&&recipe()?.models?.audioVaes?.includes(candidate))state.draft.models.audioVae=candidate;}
    if (key === 'fps' && value <= 0) return;
    if(key==='steps'&&samplingInfo(state.draft)?.profile?.fixedSteps){field.value=state.draft.steps;return;}
    const selectedFps=videoFpsLimits(recipe(),state.draft);
    if(key==='fps'&&selectedFps?.min>0&&selectedFps.min===selectedFps.max){field.value=state.draft.fps;return;}
    const loraField=/^loras\.(\d+)\.(weight|strengthModel|strengthClip|phase)$/.exec(key);
    if(loraField){const row=state.draft.loras[Number(loraField[1])];if(!row)return;if(loraField[2]==='weight'){row.strengthModel=value;row.strengthClip=recipe()?.loraSupport?.clip===false?0:value;field.required=true;field.removeAttribute('placeholder');field.removeAttribute('aria-describedby');field.closest('.cv-lora')?.querySelector('.cv-lora-mixed')?.remove();}else row[loraField[2]]=value;}
    else if(key==='fps'){const seconds=Number(host.querySelector('[data-cv-field=duration]')?.value)||state.draft.frames/state.draft.fps;state.draft.fps=value;state.draft.frames=requestedVideoFrameCount(seconds,value,frameConstraints(recipe(),state.draft))??state.draft.frames;}
    else if (key === 'random') state.random = value;
    else if (key === 'duration') state.draft.frames = requestedVideoFrameCount(value, state.draft.fps, frameConstraints(recipe(),state.draft))??state.draft.frames;
    else if (key === 'frames') state.draft.frames = requestedVideoFrameCount(value/state.draft.fps,state.draft.fps,frameConstraints(recipe(),state.draft))??state.draft.frames;
    else if (key.startsWith('models.')) state.draft.models[key.slice(7)] = value;
    else if (key.startsWith('output.')) state.draft.output[key.slice(7)] = value;
    else if (Object.hasOwn(state.draft, key)) state.draft[key] = value;
    if(key==='mode'&&value==='text')clearEndingImage();
    persist();
    if (['duration', 'frames', 'fps'].includes(key)) {
      const limits=videoFrameLimits(recipe(),state.draft);
      const outside=!videoDurationOptions(recipe(),state.draft).current.valid;
      host.querySelector('[data-cv-frame-label]').textContent = tr(outside?'requestedFrameCount':'frameCount', { frames: state.draft.frames, seconds: Number((state.draft.frames / state.draft.fps).toFixed(2)) });
      const frames = host.querySelector('[data-cv-field=frames]'); if (key !== 'frames') frames.value = state.draft.frames;
      frames.min=limits?.min??'';frames.max=limits?.max??'';frames.step=limits?.step||8;
      const seconds = host.querySelector('[data-cv-field=duration]'); if (key !== 'duration') seconds.value = Number((state.draft.frames / state.draft.fps).toFixed(2));
      const durationOptions=videoDurationOptions(recipe(),state.draft);
      seconds.min = durationOptions.minSeconds??''; seconds.max = durationOptions.maxSeconds??'';
      paintDurationControls(key==='duration'?value:undefined);
    }
    if(key==='output.folder'){const template=document.createElement('div');template.innerHTML=outputFolderView();host.querySelector('[data-cv-output-path]').textContent=template.querySelector('[data-cv-output-path]').textContent;}
    if (key.startsWith('models.')) {paintToolbar();const selection=host.querySelector('[data-cv-model-choice]');if(selection)selection.innerHTML=modelChoiceView().html;const warning=host.querySelector('[data-cv-storage-warning]');if(warning)warning.innerHTML=storageWarningView();inspectStorage();}
    if (['width','height'].includes(key)) {
      for (const shape of host.querySelectorAll('[data-cv-action=shape]')) shape.setAttribute('aria-pressed', String(shape.dataset.value === 'portrait' ? state.draft.height > state.draft.width : state.draft.width > state.draft.height));
      paintToolbar();
    }
    if(key==='prompt'){paintToolbar();paintLoraTriggers();}
    if(key==='output.format'){const help=host.querySelector('[data-cv-workflow-help]');if(help)help.hidden=value==='mp4';const formatHelp=host.querySelector('[data-cv-output-format-help]');if(formatHelp)formatHelp.textContent=outputFormatHelp(value);}
    if(key==='generateAudio'){paintForm();inspectStorage();}
    if (key === 'mode') paintForm();
    paintSamplingGuidance();paintLengthGuidance();paintToolbar();
    paintVideoSettingsSummary(host,state.draft,tr);paintExecution();
    paintTimeline();
    videoAI.sync();
  }
  function paintDurationControls(requestedSeconds) {
    const requested=requestedSeconds??host?.querySelector('[data-cv-field=duration]')?.valueAsNumber;
    const options=videoDurationOptions(recipe(),{fps:state.draft.fps,frames:state.draft.frames,requestedSeconds:requested,generateAudio:state.draft.generateAudio});
    if(!host?.querySelector('[data-cv-duration-range]'))return;
    const nativeRange=recipe()?.durationLimits?.scope==='technical-node-range'||['ltx23','wan22'].includes(recipe()?.family||({ltx23:'ltx23','wan22-i2v':'wan22'})[recipe()?.id]);
    host.querySelector('[data-cv-duration-range]').textContent=options.valid?tr(nativeRange?'nativeDurationInput':'supportedDuration',{min:Number(options.minSeconds.toFixed(2)),max:Number(options.maxSeconds.toFixed(2)),fps:state.draft.fps}):tr('durationInputUnavailable');
    const adjustment=host.querySelector('[data-cv-duration-adjustment]');
    const unsupported=options.valid&&!options.current.valid&&Number.isFinite(requested)&&requested>0;
    adjustment.hidden=!(unsupported||options.current.valid&&options.current.adjusted&&Math.abs(options.current.seconds-requested)>.0051);
    adjustment.textContent=adjustment.hidden?'':unsupported?tr('durationUnsupported',{requested,min:Number(options.minSeconds.toFixed(2)),max:Number(options.maxSeconds.toFixed(2)),fps:state.draft.fps}):tr('durationAdjusted',{requested,seconds:Number(options.current.seconds.toFixed(2)),frames:options.current.frames});
  }
  function playCurrent(){
    const video=host?.querySelector('.cv-stage video');if(!video)return;
    const request=++playbackRead,own=epoch,clipId=state.clipId;
    video.currentTime=timelineClip()?.trimStart||0;
    const result=video.play();result?.catch(error=>{
      if(own!==epoch||request!==playbackRead||!state.playing||state.clipId!==clipId||host?.querySelector('.cv-stage video')!==video)return;
      state.playing=false;showError(error);paintResults();
    });
  }
  async function advanceSequence(){if(!state.playing||advancing)return;advancing=true;try{const index=state.project.timeline.findIndex(item=>item.id===state.clipId),next=state.project.timeline[index+1];if(!next){state.playing=false;host?.querySelector('.cv-stage video')?.pause();paintResults();return;}selectClip(next.id);if(state.playing)playCurrent();}finally{advancing=false;}}
  function mediaEvent(event){
    if(event.type==='load'&&event.target.matches?.('img[data-cv-reference-key],img[data-cv-source-key]')){
      const image=event.target,ratio=image.naturalWidth/image.naturalHeight;
      if(Number.isFinite(ratio)&&ratio>0){
        const key = image.dataset.cvReferenceKey || image.dataset.cvSourceKey;
        mediaRatios.set(key,ratio);while(mediaRatios.size>512)mediaRatios.delete(mediaRatios.keys().next().value);
        for (const source of host.querySelectorAll('img[data-cv-source-key]')) if(source.dataset.cvSourceKey===key){const frame=source.closest('.cv-source-media');frame.style.setProperty('--cv-source-ratio',String(ratio));frame.dataset.cvOrientation=videoMediaLayout({ratio}).orientation;}
        const reference=host.querySelector('img[data-cv-reference-key]');
        if(reference?.dataset.cvReferenceKey===key)paintMediaLayout(reference.closest('.cv-stage'),ratio);
      }
      return;
    }
    const video=event.target;if(!video.matches?.('video[data-cv-duration-key]'))return;
    const stage=video.matches('.cv-stage video'),key=video.dataset.cvDurationKey;
    if(event.type==='loadedmetadata'&&key){
      // Metadata from any attached thumbnail resolves its exact file version,
      // including migrated clips that have not been selected in the main player.
      const seconds=video.duration,ratio=video.videoWidth/video.videoHeight;
      if(Number.isFinite(seconds)&&seconds>0){mediaDurations.set(key,seconds);while(mediaDurations.size>512)mediaDurations.delete(mediaDurations.keys().next().value);}
      if(Number.isFinite(ratio)&&ratio>0){mediaRatios.set(key,ratio);while(mediaRatios.size>512)mediaRatios.delete(mediaRatios.keys().next().value);if(stage)paintMediaLayout(video.closest('.cv-stage'),ratio);}
      const trim=host.querySelector('[data-cv-trim-panel]');if(!trim.contains(document.activeElement))trim.innerHTML=trimView();paintTimeline();
      if(stage){state.playbackError='';if(state.playing)playCurrent();}
    }
    if(!stage)return;
    soundtrack.sync();
    if(event.type==='error'){state.playing=false;state.playbackError=tr('playbackUnavailable');paintResults();return;}
    if(state.playing&&(event.type==='ended'||event.type==='timeupdate'&&video.currentTime>=(timelineClip()?.trimEnd??video.duration)-.035))void advanceSequence();
  }
  function updateTrim(field,{report=true}={}){const current=timelineClip(),seconds=clipDuration(current);if(!current||!seconds||busyProject())return;const start=field.dataset.cvTrim==='trimStart'?field.valueAsNumber:current.trimStart||0,end=field.dataset.cvTrim==='trimEnd'?field.valueAsNumber:current.trimEnd??seconds;const valid=Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end<=seconds+.01&&end>start;field.setCustomValidity(valid?'':tr('invalidTrim'));if(!valid){if(report)field.reportValidity();return;}field.setCustomValidity('');current.trimStart=start;current.trimEnd=Math.min(seconds,end);persist();paintTimeline();}
  function clearDrop(){const wasDragging=Boolean(state.dragging);state.dragging=null;state.dropPosition=null;paintDropPosition();if(wasDragging&&host){paintResults();paintTimeline();}}
  function paintDropPosition(){if(!host)return;for(const item of host.querySelectorAll('[data-clip-id]'))delete item.dataset.drop;const slot=host.querySelector('[data-cv-timeline]');if(!slot)return;slot.classList.toggle('is-drop-end',Boolean(state.dragging&&state.dropPosition?.atEnd));if(state.dropPosition?.id){const item=[...slot.querySelectorAll('[data-clip-id]')].find(item=>item.dataset.clipId===state.dropPosition.id);if(item)item.dataset.drop=state.dropPosition.after?'after':'before';}}
  function dropAt(index){const drag=state.dragging;if(!drag||busyProject()||!state.project)return;
    if(drag.kind==='timeline'){const items=state.project.timeline,from=items.findIndex(item=>item.id===drag.id);if(from<0)return;const [item]=items.splice(from,1);items.splice(Math.max(0,index-(from<index?1:0)),0,item);persist();paintTimeline();}
    else if(drag.kind==='bin-job'){const job=findJob(drag.id),source=sourceForJob(job);if(source)appendClip(source,videoFile(job),job.name,index);}
    else if(drag.kind==='bin-import'){const item=state.project.clips.find(item=>item.id===drag.id);if(item)appendClip(item.source,item.sourceInfo,item.name,index);}
  }
  async function importVideo(asset){
    const assetId=typeof asset==='string'?asset:asset?.assetId||asset?.id;if(!assetId)return false;
    if(!state.project){pendingVideo=asset;return false;}if(busyProject())throw new Error(tr('projectBusy'));
    const projectId=state.project.id,own=epoch;persist();await flushSave();if(own!==epoch||state.project?.id!==projectId)return false;
    let item=state.project.clips.find(item=>item.source.kind==='asset'&&item.source.assetId===assetId);
    const before=item?clone(item):null;
    if(!item){item={id:'media-'+globalThis.crypto.randomUUID(),name:typeof asset==='object'&&(asset.name||asset.file)?asset.name||asset.file:tr('importedClip'),source:{kind:'asset',assetId}};state.project.clips.push(item);}else item.refreshSource=true;
    const itemId=item.id;
    try{persist();await flushSave();}
    catch(error){
      if(own===epoch&&state.project?.id===projectId){
        const index=state.project.clips.findIndex(row=>row.id===itemId);if(index>=0){if(before)state.project.clips[index]=before;else state.project.clips.splice(index,1);}
        if(error.statusCode===409){try{const result=await api(projectRoute()),remote=result.project||result;if(remote.revision===state.project.revision)state.conflict=false;}catch{}}
        state.saveError=state.conflict?tr('saveConflict'):'';persist();paintResults();paintToolbar();
      }
      throw error;
    }
    if(own!==epoch||state.project?.id!==projectId)return false;item=state.project.clips.find(row=>row.id===itemId);state.clipId='';state.playing=false;previewSource(item.source,item.sourceInfo);setWorkspaceView('assemble');persist();paintResults();paintTimeline();return true;
  }
  function receiveVideo(asset){
    const assetId=typeof asset==='string'?asset:asset?.assetId||asset?.id;if(typeof assetId!=='string'||!assetId)return false;
    const mounted=Boolean(host);if(mounted&&busyProject()){toast(tr('projectBusy'));return false;}
    pendingVideo=asset;navigate('composer','video');
    if(mounted&&host&&state.project){pendingVideo=null;return importVideo(asset).catch(error=>{showError(error);return false;});}return true;
  }
  async function action(name, value) {
    const own = epoch;
    if(name==='open-result-asset')return openResultAsset();
    if(name==='choose-video-model')return createModelWork(value);
    if(name==='start-video-configuration'){const configuration=videoStartConfigurations(state.catalog,{existingWork:Boolean(state.project)}).find(item=>item.id===value);if(configuration)return createModelWork(configuration.recipeId,configuration.id);return;}
    if(name==='new-project'&&emptyWorkspace()){host.querySelector('[data-cv-action=choose-video-model]')?.focus({preventScroll:true});return;}
    if(name==='review-model-notice'){await checkNotice();return;}
    if(name==='other-model-work')return action('new-project',host.querySelector('[data-cv-notice-recipe]')?.value);
    if(noticeBlocked()&&!['select-project','open-projects','close-projects','close-project','delete-project','new-project','refresh','launcher','hub','reload-project','stop-project','stop'].includes(name))return;
    if(name==='guidance-refresh'){if(!guidanceRefreshing)return refreshLengthGuidance();return;}
    if(name==='apply-sampling-profile'){applySamplingProfile(state.draft.samplingProfileId||'base');return;}
    if(name==='guidance-apply-start'){
      if(busyProject()||state.submitting||state.projectTransition||state.conflict)return;
      const recommendation=lengthGuidance().recommendation;if(!recommendation)return;
      const field=host.querySelector('[data-cv-field=duration]');if(!field)return;
      field.value=recommendation.seconds;setField(field);field.value=Number(recommendation.seconds.toFixed(2));
      const memory=host.querySelector('[data-cv-field=memoryMode]');
      if(memory&&[...memory.options].some(option=>option.value===recommendation.memoryMode)){memory.value=recommendation.memoryMode;setField(memory);}
      paintDurationControls();paintLengthGuidance();return;
    }
    if(name==='browse-output'){
      const output=state.catalog?.options?.output;if(!output?.browseable||!output.root||busyProject())return;
      const projectId=state.project?.id,environmentId=state.generationEnvironmentId;
      const folder=await outputPicker.choose({initialPath:output.root,title:tr('chooseOutputFolder'),signal:controller.signal});
      if(!folder||own!==epoch||projectId!==state.project?.id||environmentId!==state.generationEnvironmentId)return;
      const relative=relativeOutputFolder(output.root,folder);if(relative===null)throw new Error(tr('outsideOutput'));if(relative==='.')throw new Error(tr('chooseOutputSubfolder'));
      const field=host.querySelector('[data-cv-field="output.folder"]');field.value=relative;setField(field);return;
    }
    if(name==='focus-output-folder'){closeWorkbenchDrawer(host.querySelector('.cv-settings-drawer'));host.querySelector('[data-cv-field="output.folder"]')?.focus();return;}
    if(name==='delete-project')return changeSavedProject(value);
    if(name==='select-project'){await selectProject(value);if(state.project?.id===value){host.querySelector('.cv-work-open-dialog').close();host.querySelector(`.composer-work-tab-button[data-value="${value}"]`)?.focus();}return;}
    if(name==='open-projects'){
      host.querySelector('[data-cv-work-query]').value='';paintProjectHeader();
      host.querySelector('.cv-work-open-dialog').showModal();host.querySelector('[data-cv-work-query]').focus();
      await refreshSavedProjects();return;
    }
    if(name==='close-projects'){host.querySelector('.cv-work-open-dialog').close();host.querySelector('[data-cv-action=open-projects]')?.focus();return;}
    if(name==='rename-project'){if(!state.project||busyProject())return;const dialog=host.querySelector('.cv-work-name-dialog');dialog.showModal();const field=dialog.querySelector('input');field.focus();field.select();return;}
    if(name==='close-project-name'){host.querySelector('.cv-work-name-dialog').close();host.querySelector('[data-cv-action=rename-project]')?.focus();return;}
    if(name==='confirm-project-name'){const field=host.querySelector('[data-cv-project-name]');if(!field.reportValidity())return;if(await saveProject({manual:false}))host.querySelector('.cv-work-name-dialog').close();return;}
    if(name==='close-project'){
      if(state.projectTransition||state.submitting||removingTake||state.uploading)return;
      const ids=openedProjectIds[state.environmentId]||[];if(!ids.includes(value))return;
      if(value!==state.project?.id){openedProjectIds[state.environmentId]=ids.filter(id=>id!==value);writeStorage();paintProjectHeader();return;}
      const token=++transitionRead;state.projectTransition=true;paintToolbar();
      try{
        await flushSave();const next=ids[ids.indexOf(value)+1]||ids[ids.indexOf(value)-1];state.playing=false;
        if(next)await loadProject(next);
        else clearCurrentProject();
        openedProjectIds[state.environmentId]=ids.filter(id=>id!==value);persist();paintProjectHeader();paintForm();paintTimeline();paintResults();
      }finally{if(token===transitionRead){state.projectTransition=false;paintForm();host.querySelector('.composer-work-tab-button[aria-selected=true], [data-cv-action=open-projects]')?.focus();}}
      return;
    }
    if(name==='toggle-input'||name==='show-input'){
      if(workspaceView!=='generate')return;
      inputCollapsed=name==='show-input'?false:!inputCollapsed;
      if(inputCollapsed)closeWorkbenchDrawer(host.querySelector('.cv-settings-drawer'));
      writeStorage();paintWorkspaceView();refreshWorkbench();
      if(inputCollapsed)host.querySelector('[data-cv-input-rail]')?.focus({preventScroll:true});
      else if(inputFocus?.element.isConnected&&!inputFocus.element.closest('[hidden]')){
        inputFocus.element.focus({preventScroll:true});if(typeof inputFocus.start==='number')inputFocus.element.setSelectionRange?.(inputFocus.start,inputFocus.end);
      }else host.querySelector('[data-cv-action=toggle-input]')?.focus({preventScroll:true});return;
    }
    if(name==='view-generate'||name==='view-assemble'||name==='return-generation'){setWorkspaceView(name==='view-assemble'?'assemble':'generate');return;}
    if(name==='open-settings'){if(inputCollapsed){inputCollapsed=false;writeStorage();paintWorkspaceView();}openWorkbenchDrawer(host.querySelector('.cv-settings-drawer'));refreshWorkbench();return;}
    if(name==='close-settings'){closeWorkbenchDrawer(host.querySelector('.cv-settings-drawer'));return;}
    if(name==='model-files'){openWorkbenchDrawer(host.querySelector('.cv-settings-drawer'));const details=host.querySelector('[data-cv-detail=models]');if(details){details.open=true;details.scrollIntoView?.({block:'nearest'});}return;}
    if(name==='use-model-preset'){if(busyProject()||state.conflict)return;const models=selectVideoModelChoice(recipe(),state.draft,'catalog-default');if(models){state.draft.models=models;persist();paintForm();}return;}
    if(name==='rename-clip'){if(busyProject()||state.conflict)return;const item=binEntries().find(item=>item.key===value);if(!item)return;renameTarget={projectId:state.project.id,source:clone(item.source)};const dialog=host.querySelector('.cv-rename-dialog'),input=dialog.querySelector('[data-cv-rename-name]');input.value=item.name;input.setCustomValidity('');dialog.showModal();input.focus();input.select();return;}
    if(name==='cancel-rename'){renameTarget=null;host.querySelector('.cv-rename-dialog').close();return;}
    if(name==='confirm-rename'){const input=host.querySelector('[data-cv-rename-name]');input.setCustomValidity(input.value.trim()?'':tr('clipNameRequired'));if(!input.reportValidity()||!renameTarget||renameTarget.projectId!==state.project?.id)return;if(renameSource(renameTarget.source,input.value)){renameTarget=null;host.querySelector('.cv-rename-dialog').close();}return;}
    if(name==='save-project')return saveProject();
    if(name==='remove-take'||name==='remove-history'){
      if(busyProject()||state.conflict||!state.project)return;
      const current=state.project.scenes.find(item=>item.candidates.some(candidate=>candidate.promptId===value)),candidate=name==='remove-take'?current?.candidates.find(item=>item.promptId===value):findJob(value);
      if(!candidate||!['complete','failed','canceled','interrupted'].includes(candidate.status)||name==='remove-history'&&current)return;
      if(takeIsLinked(current?.id,value))throw new Error(tr('takeLinked'));
      const history=name==='remove-history';takeRemoval={kind:history?'history':'candidate',projectId:state.project.id,sceneId:current?.id,promptId:value};
      const dialog=host.querySelector('.cv-take-dialog');dialog.querySelector('[data-cv-take-error]').textContent='';dialog.querySelector('[data-cv-take-name]').textContent=sourceName(jobSource(candidate),candidate.name);
      dialog.querySelector('#cv-take-description').textContent=tr(history?'removeHistoryHelp':'removeTakeHelp');dialog.querySelector('[data-cv-action=confirm-remove-take]').textContent=tr(history?'removeFromBin':'removeTake');
      dialog.showModal();dialog.querySelector('[data-cv-action=close-remove-take]').focus();return;
    }
    if(name==='close-remove-take'){if(removingTake||takeSaving)return;takeRemoval=null;host.querySelector('.cv-take-dialog').close();return;}
    if(name==='confirm-remove-take'){
      if(!takeRemoval||busyProject()||takeSaving)return;
      const target={...takeRemoval},dialog=host.querySelector('.cv-take-dialog');
      takeSaving=true;paintToolbar();
      for(const control of dialog.querySelectorAll('button'))control.disabled=true;
      try{
        persist();await flushSave();
        if(own!==epoch||state.project?.id!==target.projectId||target.kind!=='history'&&!state.project.scenes.some(item=>item.id===target.sceneId))throw new Error(tr('takeChanged'));
        if(takeIsLinked(target.sceneId,target.promptId))throw new Error(tr('takeLinked'));
        if(target.kind==='history'){
          const job=findJob(target.promptId);if(!job||!['complete','failed','canceled','interrupted'].includes(job.status)||state.project.scenes.some(item=>item.candidates.some(candidate=>candidate.promptId===target.promptId)))throw new Error(tr('takeChanged'));
          removingTake=true;paintToolbar();const payload=clone(projectPayload(state.project));payload.hiddenJobIds=[...new Set([...payload.hiddenJobIds,target.promptId])];
          const project=await api(projectRoute('/save'),{revision:state.project.revision,...payload});
          if(own!==epoch||state.project?.id!==target.projectId)return;acceptProject(project);persist();
          if(!state.project.hiddenJobIds.includes(target.promptId))throw new Error(tr('removeNeedsUpdate')); 
          if(state.selectedId===target.promptId||state.previewSource?.kind==='job'&&state.previewSource.promptId===target.promptId){state.playing=false;state.clipId='';state.selectedId='';state.previewSource=null;state.selected=null;}
        }else{
          removingTake=true;state.playing=false;paintToolbar();
          const project=await api(projectRoute('/takes/remove'),{revision:state.project.revision,sceneId:target.sceneId,promptId:target.promptId});
          if(state.project?.id!==target.projectId)return;
          if(state.selectedId===target.promptId){state.selectedId='';state.previewSource=null;state.selected=null;}acceptProject(project);persist();if(!state.project.hiddenJobIds.includes(target.promptId))throw new Error(tr('removeNeedsUpdate'));
        }
        persist();takeRemoval=null;dialog.close();paintResults();paintTimeline();paintProjectHeader();
      }catch(error){
        if(error.name!=='AbortError')dialog.querySelector('[data-cv-take-error]').textContent=error.message;
      }
      finally{if(own===epoch){takeSaving=false;removingTake=false;for(const control of dialog.querySelectorAll('button'))control.disabled=false;paintToolbar();paintResults();}}
      return;
    }
    if(name==='release-memory'){if(releasingMemory||busyProject())return;releasingMemory=true;paintToolbar();try{const result=await api(executionRoute('/video/memory/release'),{});toast(tr(result.requested?'memoryReleaseRequested':'memoryReleaseBusy'));}finally{releasingMemory=false;paintToolbar();}return;}
    if(name==='add-lora'){if(busyProject()||state.submitting||!recipe()?.loraSupport?.available)return;loraTarget={environmentId:state.generationEnvironmentId,projectId:state.project?.id,sceneId:state.sceneId};return loraPicker.open({host:host.querySelector('[data-cv-dialogs]'),environmentId:state.generationEnvironmentId,files:state.catalog?.options?.loras||[],focusReturn:()=>host?.querySelector('[data-cv-action=add-lora]')?.focus()});}
    if(name==='lora-trigger'){
      if(busyProject()||state.submitting)return;
      const [index,wordIndex]=String(value).split(':').map(Number),row=state.draft.loras[index],word=loraPresentations.get(loraKey(row?.name))?.triggerWords?.[wordIndex];
      if(!word)return;
      const next=insertPromptTriggers(state.draft.prompt,[word]);if(next.length>16000)throw new Error(tr('promptTooLong'));
      state.draft.prompt=next;persist();const field=host.querySelector('[data-cv-field=prompt]');if(field)field.value=next;paintLoraTriggers();paintToolbar();paintTimeline();videoAI.sync();return;
    }
    if(name==='lora-advanced'){if(busyProject()||state.submitting)return;const row=state.draft.loras[Number(value)];if(!row)return;const key=loraDetailKey(row.name),control=host.querySelector(`[data-cv-action="lora-advanced"][data-value="${Number(value)}"]`);loraDetails.set(key,control?.getAttribute('aria-expanded')!=='true');persist();paintForm();return;}
    if(name==='remove-lora'){if(busyProject()||state.submitting)return;const index=Number(value);if(!Number.isInteger(index)||!state.draft.loras[index])return;state.draft.loras.splice(index,1);persist();paintForm();const next=Math.min(index,state.draft.loras.length-1);host.querySelector(next<0?'[data-cv-action=add-lora]':`[data-cv-action=remove-lora][data-value="${next}"]`)?.focus({preventScroll:true});return;}
    if(name==='scene')return selectScene(value);
    if(name==='timeline-clip'){state.playing=false;selectClip(value,{explicit:true});return;}
    if(name==='import-gallery'){if(!busyProject())assetPicker.open();return;}
    if(name==='retry-save'){state.saveError='';return saveProject();}
    if(name==='reload-project'){delete recovery[state.environmentId+':'+state.project.id];state.dirty=false;state.conflict=false;state.saveError='';return loadProject(state.project.id);}
    if(name==='duplicate-project'){
      if(!state.project||busyProject()||state.conflict||state.submitting||state.uploading)return;
      const token=++projectRead;state.projectTransition=true;paintToolbar();
      try{
        await flushSave();const name=tr('projectCopy',{name:state.project.name||tr('untitledVideo')}).slice(0,160),project=await api(projectRoute('/duplicate'),{revision:state.project.revision,name});
        if(token!==projectRead)return;acceptProject(project);state.projects.unshift(state.project);openedProjectIds[state.environmentId]||=[];openedProjectIds[state.environmentId].push(state.project.id);persist();paintProjectHeader();paintForm();paintTimeline();paintResults();
      }finally{if(token===projectRead){state.projectTransition=false;paintForm();}}
      return;
    }
    if(name==='new-project'){if(!state.environmentId||state.loading||state.projectTransition||state.submitting||removingTake||state.uploading)return;const token=++projectRead;state.projectTransition=true;paintToolbar();try{await flushSave();const target=newComposerEnvironment(state.environments,state.environmentId);if(target.environmentId!==state.environmentId){resetEnvironment(target.environmentId);state.loading=false;state.catalog=videoComposerCatalog(await api(route('/video/catalog')));}state.executionBinding=target.executionBinding;const alternative=noticeBlocked()?state.catalog?.recipes?.find(item=>item.id!=='minimax-h3'&&(!value||item.id===value)):null;if(noticeBlocked()&&!alternative){await action('open-projects');return;}const draft=restoreDraft({...resetVideoSources(alternative?{...alternative.defaults,recipeId:alternative.id}:state.draft),prompt:'',negativePrompt:''});const project=await api(route('/video/projects'),{name:tr('untitledVideo'),draft,random:true});if(token!==projectRead)return;acceptProject(project);setWorkspaceView('generate');state.projects.unshift(state.project);openedProjectIds[state.environmentId]||=[];openedProjectIds[state.environmentId].push(state.project.id);persist();paintProjectHeader();paintForm();paintTimeline();paintResults();}finally{if(token===projectRead){state.projectTransition=false;paintForm();}}return;}
    if(name==='add-scene'||name==='duplicate-scene'||name==='continue-scene'){
      if(busyProject())return;
      if(name==='continue-scene'&&(!timelineClip()||!recipe()?.modes?.includes('image')))throw new Error(tr('continueUnavailable'));
      const next=createScene({duplicate:name==='duplicate-scene',continuation:name==='continue-scene'});mutateScenes(items=>{items.splice(items.findIndex(item=>item.id===state.sceneId)+1,0,next);state.sceneId=next.id;});setWorkspaceView('generate');return;
    }
    if(name==='delete-scene'){if(state.project.scenes.length<=1)return;if(state.project.scenes.some(item=>item.continuation?.sceneId===state.sceneId))throw new Error(tr('dependentScene'));mutateScenes(items=>items.splice(items.findIndex(item=>item.id===state.sceneId),1));return;}
    if(name==='detach-continuation'){mutateScenes(()=>{scene().continuation=null;});return;}
    if(name==='move-left'||name==='move-right'){
      const items=state.project?.timeline;if(!items||busyProject())return;const index=items.findIndex(item=>item.id===value),target=index+(name==='move-left'?-1:1);if(index<0||target<0||target>=items.length)return;items.splice(target,0,items.splice(index,1)[0]);persist();paintTimeline();return;
    }
    if(name==='duplicate-clip'){const current=timelineClip();if(!current||busyProject())return;if(state.project.timeline.length>=96)throw new Error(tr('clipLimit'));const next={...clone(current),id:'clip-'+globalThis.crypto.randomUUID()};state.project.timeline.splice(state.project.timeline.indexOf(current)+1,0,next);state.clipId=next.id;persist();paintTimeline();paintResults();return;}
    if(name==='remove-clip'){const current=timelineClip();if(!current||busyProject())return;if(state.project.scenes.some(item=>item.continuation?.timelineId===current.id))throw new Error(tr('clipHasContinuation'));state.playing=false;state.project.timeline=state.project.timeline.filter(item=>item.id!==current.id);state.clipId='';state.previewSource=null;state.selected=null;state.selectedId='';persist();paintTimeline();paintResults();paintToolbar();return;}
    if(name==='candidate'){const candidate=findJob(value);if(candidate)previewBinJob(candidate);return;}
    if(name==='preview-import'){const item=state.project.clips.find(item=>item.id===value);if(item){previewChoice++;state.clipId='';state.playing=false;previewSource(item.source,item.sourceInfo);persist();paintResults();paintTimeline();}return;}
    if(name==='remove-import'){if(busyProject())return;state.project.clips=state.project.clips.filter(item=>item.id!==value);persist();paintResults();return;}
    if(name==='import-candidate'){if(busyProject())return;const source=state.previewSource||sourceForJob(state.selected);if(!source||state.selected?.status!=='complete')throw new Error(tr('selectVideo'));appendClip(source,timelineClip()?.sourceInfo||videoFile(state.selected),state.selected.name);return;}
    if(name==='generate-pending'){if(!generationRuntimeReady()){toast(generationReason());return;}const pending=eligiblePending().map(item=>item.id);if(!pending.length){toast(tr('pendingNotReady'));return;}await submit(pending);return;}
    if(name==='stop-project'){
      if(state.canceling||state.project?.run?.status!=='running')return;
      const projectId=state.project.id;state.canceling=true;paintToolbar();paintResults();
      try {const project=await api(projectRoute('/stop'),{});if(own!==epoch||state.project?.id!==projectId)return;acceptProject(project);persist();}
      finally {if(own===epoch&&state.project?.id===projectId){state.canceling=false;paintToolbar();paintResults();}}
      return;
    }
    if(name==='play-sequence'){if(state.playing){state.playing=false;host.querySelector('.cv-stage video')?.pause();paintResults();return;}if(!state.project?.timeline.length||!state.project.timeline.every(item=>videoFile(sourceJob(item.source,item.sourceInfo))))throw new Error(tr('sequenceNotReady'));state.playing=true;selectClip(state.project.timeline[0].id,{explicit:true});playCurrent();paintResults();return;}
    if(name==='export'){if(soundtrack.busy()||!soundtrack.validate()||[...host.querySelectorAll('[data-cv-trim]')].some(field=>!field.reportValidity()))return;await flushSave();if(!state.project?.timeline.length)throw new Error(tr('sequenceNotReady'));const dialog=host.querySelector('.cv-export-dialog'),first=state.project.timeline[0],info=first.sourceInfo||sourceJob(first.source)?.settings||state.draft;for(const key of ['width','height','fps'])dialog.querySelector(`[data-cv-export="${key}"]`).value=info[key]||state.draft[key];dialog.querySelector('[data-cv-export-help]').textContent=exportFormatHelp(dialog.querySelector('[data-cv-export=format]').value);dialog.showModal();return;}
    if(name==='upscale-sequence'||name==='upscale-clip'){openUpscale(name==='upscale-clip'?'clip':'sequence');return;}
    if(name==='cancel-export'){await cancelExport(value);return;}
    if(name==='close-export'){host.querySelector('.cv-export-dialog').close();return;}
    if(name==='confirm-export'){const dialog=host.querySelector('.cv-export-dialog');if(!soundtrack.validate()||!dialog.querySelector('form').reportValidity())return;await flushSave();const output=Object.fromEntries([...dialog.querySelectorAll('[data-cv-export]')].map(field=>[field.dataset.cvExport,field.tagName==='SELECT'?field.value:field.valueAsNumber]));const project=await api(projectRoute('/export'),{revision:state.project.revision,...output});acceptProject(project);persist();dialog.close();paintToolbar();paintResults();return;}
    if(name==='gallery')return navigate('assets','videos');
    if (name === 'refresh') return refresh({revalidateNotice:true});
    if (name === 'launcher') return navigate('comfy', 'launcher');
    if (name === 'hub') return navigate('comfy', modelHubTarget({environmentId:state.generationEnvironmentId,bundleId:state.draft.recipeId,returnTo:'composer/video'}));
    if (name === 'decoding-hub') return navigate('comfy', modelHubTarget({environmentId:state.generationEnvironmentId,bundleId:state.draft.recipeId,componentIds:['videoDecoder'],returnTo:'composer/video'}));
    if (name === 'sampling-hub') {const reference=state.draft.recipeId==='minimax-h3-ref2va';return navigate('comfy',modelHubTarget({environmentId:state.generationEnvironmentId,bundleId:reference?'minimax-h3-ref2va':'minimax-h3-fl2va-turbo',componentIds:reference?['turbo']:['samplingLora'],returnTo:'composer/video'}));}
    if (name === 'start') { state.starting = true; state.error = ''; paintToolbar(); try { await api(executionRoute('/runtime/start'), {}); } catch (error) { if (own === epoch) state.starting = false; throw error; } return; }
    if (name === 'recover') { await refresh(); if (state.catalog && await poll() === true) { state.uncertain = false; state.error = ''; paintToolbar(); paintResults(); } return; }
    if (name === 'shape') { const sizes = [state.draft.width, state.draft.height].sort((a, b) => a - b); [state.draft.width, state.draft.height] = value === 'portrait' ? sizes : sizes.reverse(); persist(); paintForm(); return; }
    if (['choose-image-asset','choose-last-image-asset','choose-guide-image-asset','choose-reference-asset'].includes(name)) {
      const role=name==='choose-reference-asset'?'reference':name==='choose-guide-image-asset'?'guide':name==='choose-last-image-asset'?'last':'first';if(!canChooseSource(role))return;
      imageAssetTarget={role,epoch,environmentId:state.environmentId,projectId:state.project.id,sceneId:state.sceneId,recipeId:state.draft.recipeId};imageAssetPicker.openAssets();return;
    }
    if (['choose-image','choose-last-image','choose-guide-image','choose-reference-file'].includes(name)) {const role=name==='choose-reference-file'?'reference':name==='choose-guide-image'?'guide':name==='choose-last-image'?'last':'first';if(canChooseSource(role))host.querySelector(`[data-cv-upload="${role}"]`)?.click();return;}
    if (['remove-image','remove-last-image','remove-guide-image'].includes(name)) {const role=name==='remove-guide-image'?'guide':name==='remove-last-image'?'last':'first';if(!canChooseSource(role))return;const fields=sourceFields(role);state[fields.value]=null;state[fields.error]='';if(role==='guide')delete state.draft[fields.id];else state.draft[fields.id]='';persist();paintForm();return;}
    if(['reference-remove','reference-up','reference-down'].includes(name)){
      if(state.draft.mode!=='reference'||busyProject()||state.uploading||state.conflict||state.submitting)return;
      const index=Number(value),ids=state.draft.referenceSourceIds||[];if(!Number.isInteger(index)||index<0||index>=ids.length)return;
      state.draft.referenceSourceIds=name==='reference-remove'?ids.filter((_,i)=>i!==index):moveVideoReference(ids,index,name==='reference-up'?-1:1);
      referenceError='';persist();paintForm();paintResults();return;
    }
    if (name === 'recommend') {
      const recommendation = state.catalog?.recommendation; if (!recommendation) return;
      const values = { ...recommendation, ...recommendation.settings };
      const authoredTiming=Object.fromEntries(['width','height','frames','fps'].filter(key=>!Object.hasOwn(values,key)).map(key=>[key,state.draft[key]]));
      if (recommendation.recipeId&&!await applyRecipe(recommendation.recipeId))return;
      Object.assign(state.draft,authoredTiming);
      const fixedSteps=samplingInfo(state.draft)?.profile?.fixedSteps;
      for (const key of ['width', 'height', 'frames', 'fps', 'steps', 'cfg', 'memoryMode']) if (values[key] !== undefined&&!(key==='steps'&&fixedSteps)) state.draft[key] = values[key];
      persist(); paintForm(); return;
    }
    if(name==='select-job'){const job=findJob(value);if(job)previewBinJob(job);else{previewChoice++;state.clipId='';state.previewSource=null;state.playing=false;state.previewOnly=true;state.selectedId=value;state.selected=null;}await loadJob(value);return;}
    if (name === 'reuse' && state.selected?.settings) {if(busyProject())return;const selected=state.selected,settings=clone(selected.settings),owner=jobEnvironment(selected),selectedId=state.selectedId,projectId=state.project?.id,sceneId=state.sceneId;const current=()=>host&&own===epoch&&projectId===state.project?.id&&sceneId===state.sceneId&&selectedId===state.selectedId;if(isH3(settings)){noticeTransition=true;paintToolbar();try{if(!await checkNotice({isCurrent:current})||!current())return;}finally{if(own===epoch){noticeTransition=false;paintForm();}}}if(owner!==state.environmentId){pendingSettings={environmentId:owner,settings,name:selected.name||tr('untitledVideo')};await openPendingSettings();return;}state.draft = restoreDraft(settings); state.random = false; state.source = null; state.sourceError = ''; state.lastSource=null;state.lastSourceError='';state.guideSource=null;state.guideSourceError='';persist(); await restoreSource(); setWorkspaceView('generate');paintForm(); return; }
    if (name === 'workflow' && state.selected) { const job = state.selected; return openWorkflow({ name: job.name || 'Video', environmentId: jobEnvironment(job), workflow: job.graph || job.prompt, format: job.graph ? 'comfy-ui' : 'comfy-api' }); }
    if (name === 'stop') {if(state.canceling)return;if(['running','stopping'].includes(state.project?.run?.status))return action('stop-project');state.canceling = true; paintResults(); try { await api(route('/cancel',jobEnvironment(findJob(value))), { promptId: value }); toast(tr('cancelRequested')); await poll(); } finally { if (own === epoch) { state.canceling = false; paintResults(); } } }
  }
  function showError(error) { if (error.name !== 'AbortError') { state.error = error.message; paintToolbar(); toast(error.message,{kind:'error'}); } }
  function unmount() {
    aiSetup.close({notify:false,restoreFocus:false});
    guidanceRead++;guidanceRefreshing=false;
    outputPicker.cancel();openingResultKey='';
    modelNotice.unmount();noticeTransition=false;noticeActivation='';assistantMounted=false;
    layoutObserver?.disconnect();layoutObserver=null;regionControls?.dispose();regionControls=null;inputFocus=null;
    soundtrack.unmount();
    videoAI.unmount();
    upscaleDialog.destroy();upscaleReview=null;upscaleSubmitting=false;cancelingExports.clear();
    assetPicker.close();imageAssetPicker.unmount();imageAssetTarget=null;clearDrop();
    takeRemoval=null;removingTake=false;takeSaving=false;renameTarget=null;contextMarkup='';state.projectTransition=false;
    clearTimeout(storageTimer);storageController?.abort();storageRead++;
    loraPicker.unmount();loraTarget=null;loraHydrating=false;loraAttempted.clear();loraPresentations.clear();
    if(state.project)persist();clearTimeout(saveTimer);savePromise=null;state.playing=false;
    if (state.submitting) state.uncertain = true;
    epoch++; controller?.abort(); clearInterval(timer); host = null; checking = false; polling = false; liveChecking = false; admitting = false; state.submitting = false; state.canceling = false; state.uploading = false;
  }
  function mount(element) {
    unmount(); state.loading=true; host = element; controller = new AbortController(); host.innerHTML = render(); const signal = controller.signal;
    modelNotice.mount(host.querySelector('[data-cv-model-notice-dialog]'));
    imageAssetPicker.mount(host.querySelector('[data-cv-dialogs]'));
    refreshWorkbench = mountWorkbenchInteractions(host, signal);
    // Establish the generation/assembly and empty-work visibility before the
    // splitter measures tracks; the bin is not a generation input column.
    paintWorkspaceView();
    const editingGrid=host.querySelector('.cv-editing-grid');
    const dividerWidth=()=>readPanelGeometry(editingGrid).dividerWidth;
    const collapsedWidth=()=>readPanelGeometry(editingGrid).collapsedWidth;
    regionControls = bindComposerSplitters(editingGrid, {
      // Studio uses its own geometry preferences. Older narrow input widths
      // belong to the previous layout and must not override this composition.
      key:'awiw.composer.video.studio.regions.v1',
      splitters:[
        {selector:'[data-cv-resize-input]',panel:'#cv-input-column',variable:'--cv-input-width',min:460,max:()=>Math.max(0,editingGrid.getBoundingClientRect().width-dividerWidth()-280),maxRatio:.7,direction:1,preservePreferredWidth:true,isCollapsed:()=>inputCollapsed || workspaceView!=='generate' || !host.querySelector('#cv-input-column').getBoundingClientRect().width}
      ],
      onResize:()=>refreshWorkbench(),
    });
    host.ownerDocument.defaultView.addEventListener('resize',paintWorkspaceView,{signal});
    const LayoutObserver=host.ownerDocument.defaultView.ResizeObserver;
    if(LayoutObserver){let layoutWidth=editingGrid.getBoundingClientRect().width;layoutObserver=new LayoutObserver(()=>{const width=editingGrid.getBoundingClientRect().width;if(width!==layoutWidth){layoutWidth=width;paintWorkspaceView();}});layoutObserver.observe(editingGrid);}
    host.addEventListener('focusout',event=>{const element=event.target;if(element.closest?.('#cv-input-column')&&!element.matches('.cv-inspector,[data-cv-input-rail]'))inputFocus={element,start:element.selectionStart,end:element.selectionEnd};},{signal});
    host.addEventListener('keydown',event=>{
      if(event.target.matches('.composer-work-tab-button')&&['ArrowLeft','ArrowRight','Home','End','Delete'].includes(event.key)){
        const tabs=[...host.querySelectorAll('.composer-work-tab-button:not(:disabled)')],at=tabs.indexOf(event.target);if(at<0)return;event.preventDefault();
        if(event.key==='Delete'){void action('close-project',event.target.dataset.value).catch(showError);return;}
        const next=tabs[event.key==='Home'?0:event.key==='End'?tabs.length-1:(at+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];if(next)void action('select-project',next.dataset.value).catch(showError);return;
      }
      if(!event.target.matches('[data-cv-project-row]')||!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;const rows=[...host.querySelectorAll('[data-cv-project-row]:not(:disabled):not([hidden])')],at=rows.indexOf(event.target);if(at<0)return;event.preventDefault();rows[event.key==='Home'?0:event.key==='End'?rows.length-1:Math.max(0,Math.min(rows.length-1,at+(event.key==='ArrowDown'?1:-1)))]?.focus();
    },{signal});
    host.addEventListener('submit', event => { if (event.target.matches('.cv-form')) { event.preventDefault(); void submit(); } }, { signal });
    host.addEventListener('invalid', event => revealInvalidField(event.target), { signal, capture: true });
    host.addEventListener('input', event => {const field=event.target;if(field.matches('[data-cv-work-query]')){paintProjectHeader();return;}if(busyProject())return;if(field.matches('[data-cv-trim]')){updateTrim(field,{report:false});return;}if(field.matches('[data-cv-clip-name]')&&timelineClip()){field.setCustomValidity(field.value.trim()?'':tr('clipNameRequired'));if(field.value.trim())renameSource(timelineClip().source,field.value);return;}if(field.matches('[data-cv-scene-name]')&&scene()){scene().name=field.value;persist();paintTimeline();return;}if(field.matches('[data-cv-project-name]')&&state.project){state.project.name=field.value;persist();paintProjectHeader();return;}if (field.matches('[data-cv-field]') && field.tagName !== 'SELECT') setField(field); }, { signal });
    host.addEventListener('change', event => {
      const field = event.target;
      if(field.matches('[data-cv-bin-sort]')){state.binSort=['newest','oldest','name'].includes(field.value)?field.value:'newest';persist();paintResults();return;}
      if(field.matches('[data-cv-bin-filter]')){state.binFilter=['all','complete','active','failed'].includes(field.value)?field.value:'all';persist();paintResults();return;}
      if(field.matches('[data-cv-generation]')){void selectScene(field.value).catch(showError);return;}
      if(field.matches('[data-cv-auto-release]')){if(state.project&&!busyProject()){state.project.autoReleaseMemory=field.checked;persist();}return;}
      if(field.matches('[data-cv-export=format]')){host.querySelector('[data-cv-export-help]').textContent=exportFormatHelp(field.value);return;}
      if(field.matches('[data-cv-project]')){void selectProject(field.value);return;}
      if(field.matches('[data-cv-trim]')){updateTrim(field);return;}
      if (field.matches('[data-cv-environment]')) {const id=field.value;void(async()=>{await flushSave();resetEnvironment(id);persist();mount(host);})().catch(showError);return; }
      if (field.matches('[data-cv-upload]')) {
        const role=field.dataset.cvUpload||'first',files=[...(field.files||[])];
        if(role==='reference'){
          if(files.length+(state.draft.referenceSourceIds?.length||0)>9){referenceError=tr('referenceLimit');paintForm();return;}
          const own=epoch,projectId=state.project?.id,sceneId=state.sceneId;
          void(async()=>{for(const file of files){if(own!==epoch||projectId!==state.project?.id||sceneId!==state.sceneId||state.draft.mode!=='reference')break;await upload(file,role);}})().catch(showError);
        }else void upload(files[0],role).catch(showError);return;
      }
      if (field.dataset.cvField === 'recipeId') { void applyRecipe(field.value).catch(showError); return; }
      if (field.dataset.cvField === 'mode') { void applyInputMode(field.value).catch(showError); return; }
      setField(field);
      if(field.dataset.cvField==='frames')field.value=state.draft.frames;
    }, { signal });
    host.addEventListener('click', event => { const control = event.target.closest('[data-cv-action]'); if (control) void action(control.dataset.cvAction, control.dataset.value).catch(showError); }, { signal });
    host.querySelector('.cv-rename-dialog').addEventListener('cancel',()=>{renameTarget=null;},{signal});
    host.querySelector('.cv-take-dialog').addEventListener('cancel',event=>{if(removingTake||takeSaving)event.preventDefault();else takeRemoval=null;},{signal});
    host.addEventListener('dragstart',event=>{if(busyProject()||state.conflict)return;const clip=event.target.closest('[data-clip-id]'),job=event.target.closest('[data-bin-job]'),asset=event.target.closest('[data-bin-import]');state.dragging=clip?{kind:'timeline',id:clip.dataset.clipId}:job&&sourceForJob(findJob(job.dataset.binJob))?{kind:'bin-job',id:job.dataset.binJob}:asset?{kind:'bin-import',id:asset.dataset.binImport}:null;if(state.dragging){event.dataTransfer?.setData('application/x-awiw-video',JSON.stringify(state.dragging));if(event.dataTransfer)event.dataTransfer.effectAllowed=state.dragging.kind==='timeline'?'move':'copy';}else event.preventDefault();},{signal});
    host.addEventListener('dragover',event=>{const slot=event.target.closest('[data-cv-timeline]');if(!slot||!state.dragging)return;event.preventDefault();const clip=event.target.closest('[data-clip-id]');if(clip){const rect=clip.getBoundingClientRect();state.dropPosition={id:clip.dataset.clipId,after:event.clientX>=rect.left+rect.width/2};}else state.dropPosition={atEnd:true};if(event.dataTransfer)event.dataTransfer.dropEffect=state.dragging.kind==='timeline'?'move':'copy';paintDropPosition();},{signal});
    host.addEventListener('dragleave',event=>{const slot=event.target.closest('[data-cv-timeline]');if(slot&&!slot.contains(event.relatedTarget)){state.dropPosition=null;paintDropPosition();}},{signal});
    host.addEventListener('drop',event=>{if(!event.target.closest('[data-cv-timeline]')||!state.dragging)return;event.preventDefault();const position=state.dropPosition,items=state.project.timeline,index=position?.id?items.findIndex(item=>item.id===position.id)+(position.after?1:0):items.length;try{dropAt(index);}catch(error){showError(error);}finally{clearDrop();}},{signal});
    host.addEventListener('dragend',clearDrop,{signal});host.addEventListener('keydown',event=>{if(event.key==='Escape')clearDrop();if(event.key==='Enter'&&event.target.matches('[data-cv-rename-name]')){event.preventDefault();void action('confirm-rename').catch(showError);}},{signal});
    for(const type of ['load','loadedmetadata','timeupdate','ended','error','play','pause','seeking','seeked','ratechange','volumechange'])host.addEventListener(type,mediaEvent,{signal,capture:true});
    soundtrack.mount(host);
    if(!noticeBlocked()&&!emptyWorkspace()){videoAI.mount(host);assistantMounted=true;}
    // Restore the complete retained workspace synchronously on route return.
    // Generation still waits for the fresh environment/catalog validation below.
    paintResults();paintTimeline();paintToolbar();
    void refresh();
    timer = setInterval(async () => {
      if (document.hidden) return;
      const own = epoch;
      if (state.starting) {
        try { const data = await api(executionRoute('/runtime')), runtime = data.runtime || data; if (['failed', 'stopped', 'running'].includes(runtime.state)) { if (runtime.state !== 'running') state.starting = false; await refresh(); } }
        catch (error) { if (own === epoch && error.name !== 'AbortError') { state.starting = false; showError(error); } }
      } else if(!checking){await checkLiveEnvironment();if(state.catalog||state.jobs.length)void poll();}
    }, pollMs); timer.unref?.();
  }
  return {
    render, mount, unmount, receiveVideo,
    openSettings(value) {
      if(!value?.settings||typeof value.settings!=='object'||Array.isArray(value.settings)||typeof value.settings.recipeId!=='string')return false;
      if(busyProject()||state.uploading||state.submitting||state.projectTransition||videoAI.busy()||pendingImage||pendingSettings){toast(tr('projectBusy'));return false;}
      persist();pendingSettings=clone(value);navigate('composer','video');
      if(host&&!state.loading)return openPendingSettings();return true;
    },
    openPrompt(value) {if(noticeBlocked()||busyProject()){toast(tr('projectBusy'));return false;}if (typeof value?.text !== 'string' || !value.text.trim()) return false; state.draft.prompt = value.text.slice(0, 16000); if (typeof value.negativePrompt === 'string') state.draft.negativePrompt = value.negativePrompt.slice(0, 16000); setWorkspaceView('generate');persist(); navigate('composer', 'video'); if (host) paintForm(); toast(tr('imported')); return true; },
    openImage(value) {
      if (!value || !(typeof value.assetId === 'string' || typeof value.sourceId === 'string' || typeof value.promptId === 'string' && Number.isInteger(value.fileIndex))) return false;
      if(busyProject()||state.uploading||state.submitting||videoAI.busy()||pendingImage){toast(tr('projectBusy'));return false;}persist();
      const body = value.assetId ? { assetId: value.assetId } : value.sourceId ? { sourceId: value.sourceId } : { promptId: value.promptId, fileIndex: value.fileIndex };
      pendingImage = { body, environmentId: typeof value.environmentId === 'string' ? value.environmentId : '', name: value.name || '' };
      navigate('composer', 'video');
      if (host && state.environmentId && !state.loading) void openPendingImage();
      return true;
    },
  };
}
