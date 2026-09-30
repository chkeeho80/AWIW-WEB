import { t } from './i18n.js';
import './locales/composer-video.js';
import { patchAssetCards, patchAssetWorkspace } from './asset-dom.js';
import { createComposerLoraPicker } from './composer-lora-picker.js';
import { resolveComposerLoraAsset, safeComposerLoraPreviewUrl } from './composer-lora-assets.js';
import { enhanceChoicePickers } from './choice-picker.js';
import { createVideoAssetPicker } from './composer-video-assets.js';

const STORAGE = 'awiw.composer.video.v1';
const tr = (key, values) => t(`composerVideo.${key}`, values);
const active = job => ['queued', 'running'].includes(job?.status);
const clone = value => JSON.parse(JSON.stringify(value));
const MODEL_FIELDS = [
  ['primary', 'primary', 'modelName'], ['secondary', 'secondary', 'lowNoiseModelName'],
  ['textEncoder', 'textEncoders', 'encoderName'], ['projection', 'projections', 'projection'], ['vae', 'vaes', 'vaeName'],
];
const defaults = () => ({ recipeId: '', mode: 'text', prompt: '', negativePrompt: '', width: 640, height: 384, frames: 49, fps: 16, seed: 0, steps: 20, cfg: 3.5, memoryMode: 'balanced', generateAudio:false, models: { primary: '', secondary: '', textEncoder: '', projection: '', vae: '', audioVae:'' }, loras:[],sourceId: '', output: { format:'mp4',folder: '', embedWorkflow: true } });

export function restoreVideoDraft(value) {
  const draft = defaults();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return draft;
  for (const key of ['recipeId', 'prompt', 'negativePrompt', 'sourceId']) if (typeof value[key] === 'string') draft[key] = value[key].slice(0, key.includes('rompt') ? 16000 : 1024);
  if (['text', 'image'].includes(value.mode)) draft.mode = value.mode;
  if (['balanced', 'conservative'].includes(value.memoryMode)) draft.memoryMode = value.memoryMode;
  if(typeof value.generateAudio==='boolean')draft.generateAudio=value.generateAudio;
  for (const key of ['width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg']) if (typeof value[key] === 'number' && Number.isFinite(value[key]) && (['seed', 'cfg'].includes(key) ? value[key] >= 0 : value[key] > 0)) draft[key] = value[key];
  for (const key of Object.keys(draft.models)) if (typeof value.models?.[key] === 'string') draft.models[key] = value.models[key].slice(0, 1400);
  if(Array.isArray(value.loras))draft.loras=value.loras.filter(row=>row&&typeof row.name==='string'&&row.name).slice(0,16).map(row=>({name:row.name.slice(0,1400),strengthModel:Number.isFinite(row.strengthModel)?row.strengthModel:1,strengthClip:Number.isFinite(row.strengthClip)?row.strengthClip:1,phase:['high','low'].includes(row.phase)?row.phase:'both'}));
  if (typeof value.output?.folder === 'string') draft.output.folder = value.output.folder.slice(0, 180);
  if (typeof value.output?.embedWorkflow === 'boolean') draft.output.embedWorkflow = value.output.embedWorkflow;
  if(['mp4','webm','avi','webp'].includes(value.output?.format))draft.output.format=value.output.format;
  return draft;
}

export function videoFrameCount(seconds, fps, { frameStep = 8, frameOffset = 1, minFrames = 9, maxFrames = 257 } = {}) {
  if (!(Number.isFinite(seconds) && seconds > 0 && Number.isFinite(fps) && fps > 0)) return minFrames;
  const step = Math.max(1, frameStep), offset = frameOffset;
  const minimum = Math.ceil((minFrames - offset) / step) * step + offset;
  const maximum = Math.floor((maxFrames - offset) / step) * step + offset;
  return Math.max(minimum, Math.min(maximum, Math.round((seconds * fps - offset) / step) * step + offset));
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

const frameConstraints = recipe => ({ frameStep: recipe?.limits?.frames?.step || 8, frameOffset: recipe?.limits?.frames?.offset ?? 1, minFrames: recipe?.limits?.frames?.min || 9, maxFrames: recipe?.limits?.frames?.max || 241 });

export function createVideoComposer({ escapeHtml, icon = () => '', toast = () => {}, navigate = () => {}, openWorkflow = () => {}, fetcher = (...args) => fetch(...args), storage, pollMs = 2000 } = {}) {
  if (storage === undefined) try { storage = globalThis.localStorage; } catch { storage = null; }
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])));
  let saved; try { saved = JSON.parse(storage?.getItem(STORAGE) || 'null'); } catch {}
  const state = { draft: restoreVideoDraft(saved?.draft), random: saved?.random !== false, environmentId: typeof saved?.environmentId === 'string' ? saved.environmentId : '', environments: [], catalog: null, loading: true, starting: false, submitting: false, uncertain: false, error: '', historyError: '', source: null, sourceError: '', uploading: false, storageError: !storage?.setItem, jobs: [], selectedId: '', selected: null, canceling: false, project:null, projectTransition:false, projects:[], sceneId:'', dirty:false, saving:false, saveError:'', conflict:false, playing:false, previewOnly:false, dragging:null,clipId:'',previewSource:null,playbackError:'',binSort:['newest','oldest','name'].includes(saved?.binSort)?saved.binSort:'newest',binFilter:['all','complete','active','failed'].includes(saved?.binFilter)?saved.binFilter:'all' };
  const assetPicker=createVideoAssetPicker({onSelect:asset=>importVideo(asset),fetcher});
  const projectRefs = saved?.projectRefs || {}, recovery = saved?.recovery || {};
  let host, controller, timer, saveTimer, savePromise, epoch = 0, checking = false, polling = false, pendingImage = null, pendingVideo=null, baseline='', advancing=false,projectRead=0,transitionRead=0,loraAdvanced=Boolean(saved?.loraAdvanced),loraHydrating=false,loraTarget=null,releasingMemory=false,storageTimer,storageController,storageRead=0;
  let takeRemoval=null,removingTake=false,takeSaving=false,renameTarget=null,contextMarkup='';
  const storageCache=new Map();
  const mediaRatios=new Map(),mediaDurations=new Map();
  const loraPresentations=new Map(),loraAttempted=new Set();
  const loraKey=name=>state.environmentId+'|'+String(name).replaceAll('\\','/');
  const loraPicker=createComposerLoraPicker({escapeHtml:esc,fetcher,getSelectedNames:()=>state.draft.loras.map(row=>row.name),onAdd:row=>{
    if(busyProject()||!loraTarget||loraTarget.projectId!==state.project?.id||loraTarget.sceneId!==state.sceneId)throw new Error(tr('loraSceneChanged'));
    const key=name=>String(name).replaceAll('\\','/').toLowerCase();if(state.draft.loras.some(item=>key(item.name)===key(row.name)))return;
    if(state.draft.loras.length>=16)throw new Error(tr('loraLimit'));
    if(row.displayName){loraPresentations.set(loraKey(row.name),{...row,previewUrl:safeComposerLoraPreviewUrl(row.previewUrl)});loraAttempted.add(loraKey(row.name));}
    state.draft.loras.push({name:row.name,strengthModel:row.strengthModel??1,strengthClip:recipe()?.loraSupport?.clip===false?0:row.strengthClip??1,phase:'both'});persist();paintForm();
  }});
  const scene = () => state.project?.scenes?.find(item=>item.id===state.sceneId);
  const projectRoute = suffix => route('/video/projects/'+encodeURIComponent(state.project.id)+(suffix||''));
  const runtimeBusy = () => removingTake || ['running','stopping'].includes(state.project?.run?.status) || state.project?.exports?.some(item=>item.status==='exporting');
  const busyProject = () => state.projectTransition||takeSaving||runtimeBusy();
  const takeIsLinked = (sceneId,promptId) => state.project?.scenes.some(item=>(!sceneId||item.continuation?.sceneId===sceneId)&&item.continuation?.candidateId===promptId)||state.project?.timeline?.some(item=>item.source.kind==='job'&&item.source.promptId===promptId);
  const enhanceContextChoices = () => host && enhanceChoicePickers(host,{selector:'[data-cv-project],[data-cv-environment],[data-cv-generation],[data-cv-bin-sort],[data-cv-bin-filter]',signal:controller?.signal});
  const scenePayload = item => ({id:item.id,name:item.name,settings:item.settings,random:item.random,continuation:item.continuation||null,selectedCandidateId:item.selectedCandidateId||'',trimStart:item.trimStart||0,trimEnd:item.trimEnd??null,...(item.importPromptId?{importPromptId:item.importPromptId}:{})});
  const clipPayload = item => ({id:item.id,name:item.name,source:clone(item.source),...(item.sourceInfo?.revision?{sourceInfo:{revision:item.sourceInfo.revision}}:{}),...(item.refreshSource?{refreshSource:true}:{})});
  const timelinePayload = item => ({...clipPayload(item),trimStart:item.trimStart||0,trimEnd:item.trimEnd??null});
  const projectPayload = project => ({name:project.name,autoReleaseMemory:project.autoReleaseMemory!==false,scenes:project.scenes.map(scenePayload),clips:(project.clips||[]).map(clipPayload),timeline:(project.timeline||[]).map(timelinePayload),clipNames:(project.clipNames||[]).map(item=>({source:clone(item.source),name:item.name})),hiddenJobIds:[...(project.hiddenJobIds||[])]});
  const payloadFingerprint=payload=>JSON.stringify(payload,(key,value)=>key==='sourceInfo'?undefined:value);
  const fingerprint = project => payloadFingerprint(projectPayload(project));
  const videoFile = job => {const files=job?.files||[],playable=item=>item.role!=='download'&&safeVideoMediaUrl(item.url)&&(/\.(mp4|webm|mov|avi)$/i.test(item.filename||'')||item.mimeType?.startsWith('video/'));return files.find(item=>item.role==='preview'&&playable(item))||files.find(playable);};
  const mediaDurationKey=file=>file?.url?state.environmentId+'|'+file.url.split('#')[0]+'|'+(file.revision||''):'';
  const selectedCandidate = item => item?.candidates?.find(candidate=>candidate.promptId===item.selectedCandidateId);
  const thumb = (candidate,sourceId='') => {
    const file=videoFile(candidate),sourceUrl=sourceId?`/api/comfy/environments/${encodeURIComponent(state.environmentId)}/video/sources/${encodeURIComponent(sourceId)}/file`:'';
    return file?`<video data-cv-duration-key="${esc(mediaDurationKey(file))}" data-asset-media-key="${esc('video-thumb:'+state.environmentId+':'+file.url)}" src="${esc(file.url)}#t=0.01" muted playsinline preload="metadata" tabindex="-1" aria-hidden="true"></video>`:sourceUrl?`<img data-asset-media-key="${esc('video-source:'+sourceUrl)}" src="${esc(sourceUrl)}" alt="" loading="lazy">`:'';
  };
  const recipe = () => state.catalog?.recipes?.find(item => item.id === state.draft.recipeId);
  const environment = () => state.environments.find(item => item.id === state.environmentId);
  const route = suffix => `/environments/${encodeURIComponent(state.environmentId)}${suffix}`;
  const api = async (path, body, signal=controller?.signal) => {
    const own = epoch;
    const response = await fetcher('/api/comfy' + path, { signal, method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json();
    if (own !== epoch) throw new DOMException('Video workspace changed.', 'AbortError');
    if (!response.ok) throw Object.assign(new Error(data.error?.message || tr('connectionError')), { statusCode: response.status });
    return data;
  };
  const button = (action, label, { primary = false, disabled = false, value, accessibleLabel } = {}) => `<button type="button" class="button${primary ? ' primary' : ''}" data-cv-action="${action}"${value !== undefined ? ` data-value="${esc(value)}"` : ''}${accessibleLabel ? ` aria-label="${esc(accessibleLabel)}" title="${esc(accessibleLabel)}"` : ''}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
  const number = (key, label, value, min, max, step = 1) => `<label class="field"><span>${esc(label)}</span><input type="number" data-cv-field="${key}" value="${esc(value)}" min="${min}" max="${max}" step="${step}" required></label>`;
  const check = (key, label, value) => `<label class="cv-check"><input type="checkbox" data-cv-field="${key}"${value ? ' checked' : ''}>${esc(label)}</label>`;
  const choices = (key, label, values, selected, empty = false, suggestions = []) => {
    const available = values.map(value => typeof value === 'string' ? { value, label: value } : { value: value.value || value.id || value.name, label: value.label || value.name || value.value || value.id });
    const options = list => list.map(item => `<option value="${esc(item.value)}"${item.value === selected ? ' selected' : ''}>${esc(item.label)}</option>`).join('');
    const suggested = available.filter(item => suggestions.includes(item.value)), others = available.filter(item => !suggestions.includes(item.value));
    const optionsHtml = suggested.length ? `<optgroup label="${tr('suggestedFiles')}">${options(suggested)}</optgroup>${others.length ? `<optgroup label="${tr('otherFiles')}">${options(others)}</optgroup>` : ''}` : options(available);
    return `<label class="field"><span>${esc(label)}</span><select data-cv-field="${key}" required>${selected && !available.some(item => item.value === selected) ? `<option value="${esc(selected)}" selected disabled>${esc(selected)} · ${tr('missing')}</option>` : ''}${empty || !selected ? `<option value=""${!selected ? ' selected' : ''}>${tr('chooseModel')}</option>` : ''}${optionsHtml}</select></label>`;
  };
  function persist() {
    if(state.project){const current=scene();if(current){current.settings=clone(state.draft);current.random=state.random;}state.dirty=fingerprint(state.project)!==baseline;
      projectRefs[state.environmentId]={id:state.project.id,sceneId:state.sceneId,clipId:state.clipId};
      if(state.dirty)recovery[state.environmentId+':'+state.project.id]={revision:state.project.revision,...projectPayload(state.project)};
      else delete recovery[state.environmentId+':'+state.project.id];
      if(state.dirty&&!state.conflict&&!busyProject()){clearTimeout(saveTimer);saveTimer=setTimeout(()=>void flushSave().catch(()=>{}),700);saveTimer.unref?.();}
    }
    try {
      if (!storage?.setItem) throw new Error('Storage unavailable');
      storage.setItem(STORAGE, JSON.stringify({ draft: state.draft, random: state.random, environmentId: state.environmentId,projectRefs,recovery,loraAdvanced,binSort:state.binSort,binFilter:state.binFilter }));
      state.storageError = false;
    } catch { state.storageError = true; }
    paintSaveState();
  }
  function paintSaveState(){
    const label=host?.querySelector('[data-cv-storage]');if(!label)return;
    label.textContent=tr(state.storageError?'storageError':state.saveError?'saveFailed':state.saving?'saving':state.dirty?'unsaved':'savedProject');
    label.dataset.state=state.storageError||state.saveError?'error':state.saving?'saving':state.dirty?'dirty':'saved';
    const save=host.querySelector('[data-cv-action=save-project]');if(save){save.disabled=!state.project||!state.dirty||state.saving||state.conflict||busyProject();save.textContent=tr(state.saving?'savePending':'saveProject');}
  }
  const sourceKey = source => source?.kind==='asset'?'asset:'+source.assetId:source?.kind==='job'?'job:'+source.promptId+':'+(source.fileIndex||0):'';
  const timelineClip = () => state.project?.timeline?.find(item=>item.id===state.clipId);
  const findJob = id => state.project?.scenes.flatMap(item=>item.candidates||[]).find(item=>item.promptId===id)||state.jobs.find(item=>item.promptId===id);
  const jobSource=job=>({kind:'job',promptId:job.promptId,fileIndex:Math.max(0,(job.files||[]).indexOf(videoFile(job)))});
  function sourceName(source,fallback=''){
    const key=sourceKey(source),override=state.project?.clipNames?.find(item=>sourceKey(item.source)===key)?.name;if(override)return override;
    const imported=state.project?.clips?.find(item=>sourceKey(item.source)===key),job=source?.kind==='job'?findJob(source.promptId):null;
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
    const job=source.kind==='job'?findJob(source.promptId):null;
    const file=job?.files?.[source.fileIndex||0];
    const trusted=info||state.project?.clips?.find(item=>sourceKey(item.source)===sourceKey(source))?.sourceInfo;
    if(job&&file)return {...job,files:[{...file,...(trusted||{}),role:'preview'},...job.files.filter(item=>item!==file&&item.role!=='preview')]};
    return trusted?{promptId:sourceKey(source),name:trusted.filename,status:'complete',files:[{...trusted,filename:trusted.filename||'video.mp4'}]}:job||null;
  }
  function previewSource(source,info){state.previewSource=clone(source);state.previewOnly=true;state.playbackError='';state.selected=sourceJob(source,info);state.selectedId=state.selected?.promptId||'';}
  function acceptProject(value,{preserveDraft=false,preserveRevision=false}={}){
    const project=value.project||value;project.timeline??=[];project.clips??=[];project.clipNames??=[];project.hiddenJobIds??=[];
    const same=state.project?.id===project.id,previousSource=same?state.previewSource:null,previousId=same?state.selectedId:'';
    if(preserveDraft&&same){
      if(!preserveRevision)state.project.revision=project.revision;state.project.run=project.run;state.project.exports=project.exports;
      for(const item of state.project.scenes){const remote=project.scenes.find(row=>row.id===item.id);if(remote){item.candidates=remote.candidates;item.staleContinuation=remote.staleContinuation;}}
      for(const kind of ['timeline','clips'])for(const item of state.project[kind]||[]){const remote=project[kind].find(row=>row.id===item.id&&sourceKey(row.source)===sourceKey(item.source));if(remote?.sourceInfo)item.sourceInfo=remote.sourceInfo;if(remote?.addedAt)item.addedAt=remote.addedAt;}
    }else{const sourceId=state.draft.sourceId;state.project=project;baseline=fingerprint(project);if(!scene())state.sceneId=project.scenes[0]?.id||'';const current=scene();state.draft=restoreVideoDraft(current?.settings);state.random=current?.random!==false;if(sourceId!==state.draft.sourceId)state.source=null;}
    if(!same){state.clipId='';state.previewSource=null;state.selected=null;state.selectedId='';state.previewOnly=false;}
    if(previousSource){const clip=timelineClip();previewSource(previousSource,clip?.sourceInfo);}
    else if(previousId){state.selected=findJob(previousId)||state.selected;state.selectedId=previousId;}
    else {state.selected=selectedCandidate(scene())||null;state.selectedId=state.selected?.promptId||'';}
  }
  async function flushSave(){
    clearTimeout(saveTimer);if(savePromise){await savePromise;if(state.dirty)return flushSave();return;}
    if(!state.project||!state.dirty)return;
    if(state.conflict)throw new Error(tr('saveConflict'));
    if(runtimeBusy())throw new Error(tr('projectBusy'));
    const own=epoch,id=state.project.id,payload=clone(projectPayload(state.project)),sent=payloadFingerprint({...payload,clips:payload.clips.map(({refreshSource,...item})=>item)});state.saving=true;state.saveError='';paintToolbar();
    savePromise=(async()=>{
      try{const remote=await api(projectRoute('/save'),{revision:state.project.revision,...payload});if(own!==epoch||state.project?.id!==id)return;if(payload.hiddenJobIds.some(promptId=>!(remote.project||remote).hiddenJobIds?.includes(promptId)))throw new Error(tr('removeNeedsUpdate'));baseline=sent;for(const item of state.project.clips)if(payload.clips.some(row=>row.id===item.id&&row.refreshSource))delete item.refreshSource;acceptProject(remote,{preserveDraft:true});state.dirty=fingerprint(state.project)!==baseline;state.saveError='';persist();}
      catch(error){if(own===epoch&&error.name!=='AbortError'){state.saveError=error.message;state.conflict=error.statusCode===409;persist();clearTimeout(saveTimer);}throw error;}
      finally{if(own===epoch){state.saving=false;savePromise=null;paintToolbar();}}
    })();await savePromise;if(state.dirty)return flushSave();
  }
  async function loadProject(id){
    const token=++projectRead;const value=await api(route('/video/projects/'+encodeURIComponent(id)));if(token!==projectRead)return;acceptProject(value);state.saveError='';state.conflict=false;
    const local=recovery[state.environmentId+':'+id];
    const recoverMedia=item=>{const rows=[...state.project.timeline,...state.project.clips],revision=item.sourceInfo?.revision;return {...item,sourceInfo:rows.find(row=>sourceKey(row.source)===sourceKey(item.source)&&(revision?row.sourceInfo?.revision===revision:row.id===item.id))?.sourceInfo||item.sourceInfo};};
    if(local){const remote=state.project;state.project={...remote,name:local.name,autoReleaseMemory:local.autoReleaseMemory!==false,clipNames:local.clipNames||remote.clipNames||[],hiddenJobIds:local.hiddenJobIds||remote.hiddenJobIds||[],scenes:local.scenes.map(item=>({...item,candidates:remote.scenes.find(row=>row.id===item.id)?.candidates||[]})),timeline:(local.timeline||[]).map(recoverMedia),clips:(local.clips||[]).map(recoverMedia)};state.sceneId=projectRefs[state.environmentId]?.sceneId||state.project.scenes[0].id;const current=scene()||state.project.scenes[0];state.sceneId=current.id;state.draft=restoreVideoDraft(current.settings);state.random=current.random!==false;state.dirty=true;state.conflict=local.revision!==remote.revision;if(state.conflict)state.saveError=tr('saveConflict');}
    state.clipId=projectRefs[state.environmentId]?.clipId||'';if(timelineClip())previewSource(timelineClip().source,timelineClip().sourceInfo);persist();await restoreSource();if(token!==projectRead)return;paintForm();paintResults();paintTimeline();paintProjectHeader();
  }
  async function ensureProject(){
    if(state.project)return;
    const list=await api(route('/video/projects'));state.projects=list.items||[];
    const ref=projectRefs[state.environmentId],id=state.projects.find(item=>item.id===ref?.id)?.id||state.projects[0]?.id;
    if(id){state.sceneId=ref?.sceneId||'';await loadProject(id);}
    else{const value=await api(route('/video/projects'),{draft:state.draft,random:state.random});acceptProject(value);state.projects=[state.project];persist();paintProjectHeader();}
  }
  function paintProjectHeader(){if(!host)return;const select=host.querySelector('[data-cv-project]');select.innerHTML=state.projects.map(item=>`<option value="${esc(item.id)}"${item.id===state.project?.id?' selected':''}>${esc(item.id===state.project?.id?state.project.name:item.name)}</option>`).join('');const title=host.querySelector('[data-cv-project-name]');if(document.activeElement!==title)title.value=state.project?.name||'';paintSaveState();enhanceContextChoices();}
  async function selectScene(id){if(state.projectTransition)return;if(!state.project?.scenes.some(item=>item.id===id))return;persist();state.sceneId=id;state.source=null;state.sourceError='';const current=scene();state.draft=restoreVideoDraft(current.settings);state.random=current.random!==false;persist();paintForm();paintResults();await restoreSource();if(scene()?.id===id)paintForm();}
  function clipDuration(item){
    const job=sourceJob(item?.source,item?.sourceInfo),file=videoFile(job);
    for(const value of [item?.sourceInfo?.duration,item?.sourceInfo?.durationSeconds,file?.durationSeconds,file?.duration,mediaDurations.get(mediaDurationKey(file)),job?.durationSeconds]){const seconds=Number(value);if(Number.isFinite(seconds)&&seconds>0)return seconds;}
    return null;
  }
  function trimView(){const item=timelineClip(),seconds=clipDuration(item);if(!item||!state.previewSource||sourceKey(item.source)!==sourceKey(state.previewSource))return '';return `<div class="cv-trim"><strong>${tr('trim')}</strong><label class="field"><span>${tr('timelineClipName')}</span><input data-cv-clip-name maxlength="160" value="${esc(sourceName(item.source,item.name))}"${busyProject()?' disabled':''}></label><div class="cv-two"><label class="field"><span>${tr('trimStart')}</span><input data-cv-trim="trimStart" type="number" min="0" max="${seconds||0}" step="any" value="${item.trimStart||0}"${!seconds||busyProject()?' disabled':''}></label><label class="field"><span>${tr('trimEnd')}</span><input data-cv-trim="trimEnd" type="number" min="0" max="${seconds||0}" step="any" value="${item.trimEnd??seconds??''}"${!seconds||busyProject()?' disabled':''}></label></div><small class="cv-muted">${seconds?tr('sourceDuration',{seconds:seconds.toFixed(2)}):tr('durationLoading')}</small></div>`;}
  function paintTimeline(){
    const slot=host?.querySelector('[data-cv-timeline]');if(!slot)return;if(state.dragging){paintDropPosition();return;}const disabled=busyProject(),items=state.project?.timeline||[];let time=0;
    const next=document.createElement('div');next.className='cv-timeline-clips';
    next.innerHTML=items.map((item,index)=>{const name=sourceName(item.source,item.name),seconds=clipDuration(item),length=seconds?(item.trimEnd??seconds)-(item.trimStart||0):null,at=time;time+=length||0;
      return `<div class="cv-clip${item.id===state.clipId?' is-selected':''}" data-clip-id="${esc(item.id)}" draggable="${!disabled}" style="--cv-clip-width:${Math.max(140,Math.min(260,(length||0)*35||140))}px"><span class="cv-clip-time">${at.toFixed(1)} s</span><button type="button" data-cv-action="timeline-clip" data-value="${esc(item.id)}" aria-pressed="${item.id===state.clipId}">${thumb(sourceJob(item.source,item.sourceInfo))}<small>${String(index+1).padStart(2,'0')}</small><strong>${esc(name)}</strong><span>${length!==null?length.toFixed(1)+' s':tr('durationLoading')}</span></button><div class="cv-clip-order">${button('move-left','←',{value:item.id,disabled:disabled||index===0,accessibleLabel:tr('moveEarlier',{scene:name})})}${button('move-right','→',{value:item.id,disabled:disabled||index===items.length-1,accessibleLabel:tr('moveLater',{scene:name})})}</div></div>`;
    }).join('')||`<div class="cv-timeline-empty">${icon('video')}<strong>${tr('emptyTimeline')}</strong><span>${tr('emptyTimelineHelp')}</span></div>`;
    patchAssetCards(slot,next,'data-clip-id');host.querySelector('[data-cv-scene-count]').textContent=tr('sceneCount',{count:items.length})+' · '+time.toFixed(1)+' s';
    for(const action of ['duplicate-clip','remove-clip','continue-scene']){const control=host.querySelector(`[data-cv-action="${action}"]`);if(control)control.disabled=disabled||!timelineClip()||state.conflict||action==='continue-scene'&&!recipe()?.modes?.includes('image');}
    paintDropPosition();
  }
  function selectClip(id){const item=state.project?.timeline.find(item=>item.id===id);if(!item)return;state.clipId=id;previewSource(item.source,item.sourceInfo);persist();paintResults();paintTimeline();}
  function appendClip(source,info,name,index=state.project?.timeline.length||0){if(!state.project||busyProject()||state.conflict)return;if(state.project.timeline.length>=96)throw new Error(tr('clipLimit'));const item={id:'clip-'+globalThis.crypto.randomUUID(),name:sourceName(source,name||info?.filename),source:clone(source),sourceInfo:info?clone(info):undefined,trimStart:0,trimEnd:null};state.project.timeline.splice(index,0,item);state.playing=false;state.clipId=item.id;previewSource(source,info);persist();paintTimeline();paintResults();paintToolbar();}
  function sourceForJob(job){const file=videoFile(job);return file&&job?.status==='complete'?{kind:'job',promptId:job.promptId,fileIndex:job.files.indexOf(file)}:null;}
  function previewBinJob(job){state.playing=false;state.clipId='';state.previewSource=sourceForJob(job);state.previewOnly=true;state.playbackError='';state.selected=job;state.selectedId=job?.promptId||'';persist();paintResults();paintTimeline();}
  function mutateScenes(change){if(!state.project||busyProject())return;persist();change(state.project.scenes);state.dirty=true;const current=scene()||state.project.scenes[0];state.sceneId=current.id;state.draft=restoreVideoDraft(current.settings);state.random=current.random!==false;persist();paintForm();paintResults();paintTimeline();}
  function createScene({duplicate=false,continuation=false}={}){const settings=duplicate||continuation?clone(state.draft):restoreVideoDraft({...state.draft,prompt:'',negativePrompt:'',sourceId:''});if(continuation){settings.mode='image';settings.sourceId='';}return{id:'scene-'+globalThis.crypto.randomUUID(),name:tr('sceneName',{number:(state.project?.scenes.length||0)+1}),settings,random:state.random,continuation:continuation?{timelineId:state.clipId}:null,selectedCandidateId:'',trimStart:0,trimEnd:null,candidates:[]};}
  function generationView(){return `<div class="cv-generation-controls"><label class="field"><span>${tr('generationSetup')}</span><select data-cv-generation>${(state.project?.scenes||[]).map(item=>`<option value="${esc(item.id)}"${item.id===state.sceneId?' selected':''}>${esc(item.name)}</option>`).join('')}</select></label><div class="cv-actions">${button('add-scene',tr('addScene'))}${button('duplicate-scene',tr('duplicateSetup'))}${button('delete-scene',tr('deleteScene'))}</div></div>`;}
  function contextView() {
    return `<div class="cv-context"><div class="cv-environment">${state.environments.length > 1 ? `<label>${tr('environment')}<select data-cv-environment${state.submitting || state.uploading ? ' disabled' : ''}>${state.environments.map(item => `<option value="${esc(item.id)}"${item.id === state.environmentId ? ' selected' : ''}>${esc(item.name)}</option>`).join('')}</select></label>` : `<span class="cv-muted cv-small">${tr('environment')}</span><strong>${esc(environment()?.name || 'ComfyUI')}</strong>`}${state.catalog ? `<span class="cv-connection" role="status">${tr('ready')}</span>` : ''}</div><div class="cv-context-actions">${button('refresh', tr('refresh'), { disabled: state.loading || state.submitting || state.starting })}${button('launcher', tr('launcher'))}</div></div>`;
  }
  function noticeView() {
    if (state.loading) return `<div class="cv-notice" role="status">${tr('checking')}</div>`;
    if (state.catalog) return state.error ? `<p class="cv-error" role="alert">${esc(state.error)}</p>` : '';
    return `<div class="cv-notice"><h2>${tr(state.environments.length ? 'offline' : 'noEnvironment')}</h2><p>${tr(state.environments.length ? 'offlineHelp' : 'registerHelp')}</p>${state.error ? `<p class="cv-error" role="alert">${esc(state.error)}</p>` : ''}${environment()?.root ? button('start', tr(state.starting ? 'starting' : 'start'), { primary: true, disabled: state.starting }) : ''}${button('launcher', tr('launcher'))}</div>`;
  }
  function readyToSubmit() {
    const r = recipe(), modelsReady = r && MODEL_FIELDS.filter(([, list]) => r.models?.[list]?.length).every(([key, list]) => r.models[list].includes(state.draft.models[key]));
    return Boolean(state.project && !busyProject() && !state.conflict && state.catalog && r?.available && modelsReady && (!state.draft.generateAudio || r?.audioSupport?.available && r.models?.audioVaes?.includes(state.draft.models.audioVae)) && !state.loading && !state.submitting && !state.uncertain && !state.uploading && (state.draft.mode !== 'image' || scene()?.continuation || state.draft.sourceId && state.source));
  }
  function paintToolbar() {
    if (!host) return;
    const context=contextView();if(context!==contextMarkup){host.querySelector('[data-cv-context]').innerHTML=context;contextMarkup=context;}
    const memory=host.querySelector('[data-cv-memory]');if(memory&&!memory.contains(document.activeElement))memory.innerHTML=memoryView();const memorySelect=memory?.querySelector('select');if(memorySelect)memorySelect.disabled=state.submitting||busyProject();
    const submit = host.querySelector('button[type=submit]');
    submit.disabled = !readyToSubmit(); submit.textContent = tr(state.submitting ? 'submitting' : 'generateScene');
    host.querySelector('[data-cv-notice]').innerHTML = noticeView()+ (state.saveError?`<div class="cv-save-error" role="alert">${esc(state.saveError)} ${button('retry-save',tr('retrySave'),{disabled:state.conflict})}${state.conflict?button('reload-project',tr('reloadProject')):''}</div>`:'');
    paintSaveState();
    const generationSelect=host.querySelector('[data-cv-generation]');if(generationSelect)generationSelect.disabled=state.projectTransition;
    host.querySelector('[data-cv-project]').disabled=state.submitting||removingTake||state.projectTransition;
    const environmentSelect=host.querySelector('[data-cv-environment]');if(environmentSelect)environmentSelect.disabled=state.submitting||state.uploading||removingTake;
    host.querySelector('[data-cv-action=new-project]').disabled=removingTake||state.submitting||state.projectTransition;
    for(const control of host.querySelectorAll('[data-project-mutation]'))control.disabled=!state.project||busyProject()||state.submitting||state.conflict;
    const stop=host.querySelector('[data-cv-action=stop-project]');if(stop){stop.hidden=!['running','stopping'].includes(state.project?.run?.status);stop.disabled=state.project?.run?.status==='stopping';}
    const fieldset=host.querySelector('.cv-fields');if(fieldset)fieldset.disabled=state.submitting||busyProject();
    host.querySelector('[data-cv-project-name]').disabled=busyProject()||!state.project;
    for(const control of host.querySelectorAll('[data-cv-action=reuse],[data-cv-action=import-candidate]'))control.disabled=busyProject();
    const pending=host.querySelector('[data-cv-action=generate-pending]');if(pending)pending.disabled=pending.disabled||!state.project?.scenes.some(item=>!videoFile(selectedCandidate(item)));
    for(const action of ['add-scene','duplicate-scene','delete-scene','continue-scene']){const control=host.querySelector(`[data-cv-action="${action}"]`);if(control)control.disabled=!state.project||busyProject()||state.conflict||action==='delete-scene'&&state.project.scenes.length<=1||action==='continue-scene'&&(!timelineClip()||!recipe()?.modes?.includes('image'));}
    for(const action of ['export','play-sequence']){const control=host.querySelector(`[data-cv-action="${action}"]`);if(control)control.disabled=!state.project?.timeline?.length||action==='export'&&(busyProject()||state.conflict);}
    enhanceContextChoices();
  }
  function recommendationView() {
    const r = state.catalog?.recommendation, system = state.catalog?.environment?.system, vram = r?.vramBytes, ram = r?.ramBytes || system?.system?.ram_total;
    if (!r && !system) return '';
    const specs = [r?.gpuName || '', vram ? tr('vram', { value: Number(vram / 1024 ** 3).toFixed(1) }) : '', ram ? tr('ram', { value: Math.round(ram / 1024 ** 3) }) : ''].filter(Boolean).join(' · ');
    const text = typeof r?.reason === 'string' ? r.reason : typeof r?.message === 'string' ? r.message : '';
    return `<div class="cv-recommendation"><strong>${tr('recommendation')}</strong>${specs ? `<span class="cv-muted cv-small">${esc(specs)}</span>` : ''}${text ? `<p class="cv-muted cv-small">${esc(text)}</p>` : ''}${r?.memoryMode ? `<span class="cv-muted cv-small">${tr('memory')}: ${tr('memory_' + r.memoryMode)}</span>` : ''}${r?.settings || r?.recipeId || r?.memoryMode ? button('recommend', tr('applyRecommendation')) : ''}</div>`;
  }
  function memoryView(){const options=state.catalog?.options?.memoryModes||['balanced','conservative'];return `<div class="cv-memory-control"><div title="${tr('memoryHelp')}">${choices('memoryMode',tr('memory'),options.map(item=>{const value=typeof item==='string'?item:item.id;return{value,label:tr('memory_'+value)};}),state.draft.memoryMode)}</div>${button('release-memory',tr(releasingMemory?'releasingMemory':'releaseMemory'),{disabled:releasingMemory||busyProject()||!state.catalog})}<label class="cv-check" title="${tr('autoReleaseHelp')}"><input type="checkbox" data-cv-auto-release${state.project?.autoReleaseMemory!==false?' checked':''}${!state.project||busyProject()?' disabled':''}>${tr('autoReleaseMemory')}</label></div>`;}
  function selectedStorageModels(){return [['diffusion_models',state.draft.models.primary],['diffusion_models',state.draft.models.secondary],['text_encoders',state.draft.models.textEncoder],['text_encoders',state.draft.models.projection],['vae',state.draft.models.vae],...(state.draft.generateAudio?[['vae',state.draft.models.audioVae]]:[]),...state.draft.loras.map(item=>['loras',item.name])].filter(([,name])=>name).map(([role,name])=>({role,name}));}
  function storageWarningView(){const selections=selectedStorageModels(),key=name=>String(name||'').replaceAll('\\','/');const hdd=(state.catalog?.storage?.models||[]).filter(item=>item.mediaType==='hdd'&&selections.some(({role,name})=>role===item.role&&key(name)===key(item.name)));return hdd.length?`<p class="cv-storage-warning">${tr('hddWarning',{drives:[...new Set(hdd.map(item=>item.drive||item.name))].map(esc).join(', ')})}</p>`:'';}
  function inspectStorage(){clearTimeout(storageTimer);storageController?.abort();const token=++storageRead;if(!host||!state.catalog)return;const models=selectedStorageModels(),key=state.environmentId+':'+JSON.stringify(models),cached=storageCache.get(key);const apply=value=>{if(token!==storageRead||!state.catalog)return;state.catalog.storage=value;const slot=host.querySelector('[data-cv-storage-warning]');if(slot)slot.innerHTML=storageWarningView();};if(cached&&Date.now()-cached.at<300000){apply(cached.value);return;}storageTimer=setTimeout(async()=>{storageController=new AbortController();try{const value=await api(route('/video/storage'),{models},storageController.signal);if(token!==storageRead)return;storageCache.set(key,{value,at:Date.now()});while(storageCache.size>48)storageCache.delete(storageCache.keys().next().value);apply(value);}catch(error){if(error.name!=='AbortError'&&token===storageRead)apply({models:[],issues:[]});}},350);storageTimer.unref?.();}
  function loraIdentity(name){const info=loraPresentations.get(loraKey(name)),filename=name.replaceAll('\\','/').split('/').pop(),preview=safeComposerLoraPreviewUrl(info?.previewUrl),title=info?.displayName||filename;return `<span class="cv-lora-thumb" aria-hidden="true">${preview?`<img src="${esc(preview)}" alt="" loading="lazy">`:'LoRA'}</span><span class="cv-lora-name"><strong>${esc(title)}</strong>${info?.version||info?.base?`<small>${esc([info.version,info.base].filter(Boolean).join(' · '))}</small>`:''}<small title="${esc(name)}">${esc(name)}</small></span>`;}
  function loraView(){const support=recipe()?.loraSupport,clip=support?.clip!==false,phases=support?.phases||['both'],rows=state.draft.loras;return `<section class="cv-section cv-loras"><div class="cv-section-heading"><h2>${tr('loras')} <small>${rows.length}</small></h2><div class="cv-actions">${rows.length?`<button type="button" class="button" data-cv-action="lora-advanced" aria-pressed="${loraAdvanced}">${tr('advancedLoras')}</button>`:''}${button('add-lora',tr('addLora'),{disabled:!support?.available||rows.length>=16})}</div></div><p class="cv-muted cv-small">${tr('loraHelp')}</p>${loraAdvanced&&rows.length?`<p class="cv-muted cv-small">${tr('loraAdvancedHelp')}${phases.length>1?' '+tr('loraPhaseHelp'):''}</p>`:''}${support&&!support.available?`<p class="cv-error">${esc(support.reason||tr('loraUnavailable'))}</p>`:''}<div class="cv-lora-list">${rows.map((row,index)=>{const mixed=clip&&row.strengthModel!==row.strengthClip;return `<div class="cv-lora"><div class="cv-lora-identity" data-cv-lora-name="${esc(row.name)}">${loraIdentity(row.name)}</div><button class="button cv-remove-lora" type="button" data-cv-action="remove-lora" data-value="${index}" aria-label="${esc(tr('removeLora',{name:row.name}))}">×</button><div class="cv-lora-controls">${loraAdvanced?`<div class="cv-two">${number('loras.'+index+'.strengthModel',tr('modelWeight'),row.strengthModel,-10,10,'any')}${clip?number('loras.'+index+'.strengthClip',tr('textWeight'),row.strengthClip,-10,10,'any'):''}</div>${phases.length>1||row.phase!=='both'?choices('loras.'+index+'.phase',tr('loraPhase'),phases.map(value=>({value,label:tr('loraPhase_'+value)})),row.phase):''}`:`<label class="field"><span>${tr('loraWeight')}</span><input type="number" data-cv-field="loras.${index}.weight" min="-10" max="10" step="any" value="${mixed?'':esc(row.strengthModel)}" ${mixed?`placeholder="${tr('loraMixed')}"`:'required'}></label>${mixed?`<small class="cv-muted">${tr('loraMixedValues',{model:row.strengthModel,text:row.strengthClip})}</small>`:''}`}</div></div>`;}).join('')}</div></section>`;}
  function hydrateLoras(){if(loraHydrating||!host||!state.catalog)return;loraHydrating=true;const own=epoch,environmentId=state.environmentId;const worker=async()=>{while(own===epoch){const row=state.draft.loras.find(item=>!loraAttempted.has(loraKey(item.name)));if(!row)return;const name=row.name,key=loraKey(name);loraAttempted.add(key);try{const info=await resolveComposerLoraAsset({name,environmentId,fetcher,signal:controller.signal});if(own!==epoch)return;if(info){loraPresentations.set(key,info);for(const slot of host.querySelectorAll('[data-cv-lora-name]'))if(slot.dataset.cvLoraName===name)slot.innerHTML=loraIdentity(name);}}catch(error){if(error.name==='AbortError')return;}}};void Promise.all([worker(),worker()]).finally(()=>{if(own===epoch)loraHydrating=false;});}
  const outputFormatHelp=format=>tr('formatHelp')+(format==='webp'?' '+tr('webpAudioHelp'):'');
  const exportFormatHelp=format=>format==='webp'?tr('webpHelp')+' '+tr('webpAudioHelp'):tr('exportAudioHelp');
  function audioView(){
    const r=recipe(),d=state.draft,support=r?.audioSupport,ltx=d.recipeId==='ltx23'||r?.id==='ltx23'||support?.available;
    if(!ltx&&!d.generateAudio)return `<p class="cv-muted cv-small cv-audio-mode">${tr('silentPreset')}</p>`;
    return `<div class="cv-audio-controls" data-cv-audio><div class="cv-section-heading"><label class="cv-check"><input type="checkbox" data-cv-field="generateAudio"${d.generateAudio?' checked':''}${!support?.available&&!d.generateAudio?' disabled':''}>${tr('generateAudio')}</label><span class="cv-tag" data-cv-audio-mode>${tr(d.generateAudio?'audioEnabled':'silentVideo')}</span></div><p class="cv-muted cv-small">${tr(d.generateAudio?'audioPromptHelp':'audioOffHelp')}</p>${support?.reason||!support?.available?`<p class="${state.catalog?'cv-error':'cv-muted'}">${esc(support?.reason||tr(state.catalog?'audioUnavailable':'audioAvailabilityUnknown'))}</p>`:''}${d.generateAudio?`${choices('models.audioVae',tr('audioVaeName'),r?.models?.audioVaes||[],d.models.audioVae)}<p class="cv-muted cv-small">${tr('audioVaeHelp')}</p>${state.catalog&&!(r?.models?.audioVaes||[]).length?button('hub',tr('hub')):''}`:''}</div>`;
  }
  function sourceView() {
    const source = state.source, url = safeVideoMediaUrl(source?.url);
    return `<div class="cv-source">${url ? `<img src="${esc(url)}" alt="${esc(source.name || tr('source'))}"><p class="cv-muted cv-small cv-source-info">${esc(source.name)} · ${esc(source.width)} × ${esc(source.height)}</p>` : ''}<div class="cv-actions">${button('choose-image', tr(state.uploading ? 'uploading' : source ? 'changeImage' : 'chooseImage'), { disabled: state.uploading })}${source ? button('remove-image', tr('removeImage'), { disabled: state.uploading }) : ''}</div><input type="file" data-cv-upload accept="image/png,image/jpeg,image/webp,image/avif" hidden><p class="cv-muted cv-small">${tr('sourceHelp')}</p>${state.sourceError ? `<p class="cv-error" role="alert">${esc(state.sourceError)}</p>` : ''}</div>`;
  }
  function formView() {
    const d = state.draft, r = recipe(), o = state.catalog?.options || {}, limits = r?.limits || {};
    const recipes = state.catalog?.recipes || [];
    const groups = ['available', 'chooseModelFiles', 'setup'].map(group => {
      const list = recipes.filter(item => (!item.available ? 'setup' : item.setupRequired ? 'chooseModelFiles' : 'available') === group);
      return list.length ? `<optgroup label="${tr(group)}">${list.map(item => `<option value="${esc(item.id)}"${item.id === d.recipeId ? ' selected' : ''}>${esc(item.name || item.id)}</option>`).join('')}</optgroup>` : '';
    }).join('');
    const modes = r?.modes || ['text'];
    const modelFields = MODEL_FIELDS.filter(([key, list]) => (r?.models?.[list] || []).length || d.models[key]).map(([key, list, label]) => {
      const values = [...(r?.models?.[list] || [])].sort((a, b) => Number(r?.suggestedModels?.includes(b)) - Number(r?.suggestedModels?.includes(a)));
      return choices(`models.${key}`, tr(key === 'primary' && r?.models?.secondary?.length ? 'highNoiseModelName' : label), values, d.models[key], false, ['primary', 'secondary'].includes(key) ? r?.suggestedModels : []);
    }).join('');
    const missing = [...(r?.missingNodes || []), ...(r?.requirements || []).filter(item => typeof item === 'string' || item?.available === false || item?.missing).map(item => typeof item === 'string' ? item : item.label || item.name || item.role || item.kind)].filter(Boolean);
    return `${generationView()}<fieldset class="cv-fields"${state.submitting||busyProject() ? ' disabled' : ''}>
      <section class="cv-section cv-scene-title"><label class="field"><span>${tr('sceneLabel')}</span><input data-cv-scene-name maxlength="100" value="${esc(scene()?.name||'')}"></label>${scene()?.continuation?`<p class="cv-muted">${tr('continuationHelp')}</p>${scene()?.staleContinuation?`<p class="cv-error">${tr('staleContinuation')}</p>`:''}${button('detach-continuation',tr('detachContinuation'))}`:''}</section>
      <section class="cv-section"><div class="cv-section-heading"><h2>${tr('model')}</h2>${button('hub', tr('hub'))}</div><label class="field"><span>${tr('preset')}</span><select data-cv-field="recipeId" required>${!recipes.some(item => item.id === d.recipeId) && d.recipeId ? `<option value="${esc(d.recipeId)}" selected disabled>${esc(d.recipeId)} · ${tr('missing')}</option>` : ''}${groups || `<option value="">${tr('noRecipes')}</option>`}</select></label>
      ${modes.length > 1 ? choices('mode', tr('mode'), modes.map(value => ({ value, label: tr(value === 'image' ? 'i2v' : 't2v') })), d.mode) : `<span class="cv-tag">${tr(d.mode === 'image' ? 'i2v' : 't2v')}</span>`}
      ${r && !r.available ? `<div class="cv-requirements"><strong>${tr('unavailable')}</strong>${r.reason ? `<p class="cv-muted">${esc(r.reason)}</p>` : ''}${missing.length ? `<ul>${missing.map(item => `<li>${esc(item)}</li>`).join('')}</ul>` : ''}</div>` : ''}
      ${modelFields ? `<details${r && (!r.available || r.setupRequired || MODEL_FIELDS.some(([key, list]) => r.models?.[list]?.length && !d.models[key])) ? ' open' : ''}><summary>${tr('files')}</summary><div class="cv-stack">${modelFields}${r?.compatibilityNote ? `<p class="cv-muted cv-small">${esc(r.compatibilityNote)}</p>` : ''}</div></details>` : ''}${recommendationView()}<div data-cv-storage-warning>${storageWarningView()}</div></section>
      ${d.mode === 'image'&&!scene()?.continuation ? `<section class="cv-section"><h2>${tr('source')}</h2><div data-cv-source>${sourceView()}</div></section>` : ''}
      <section class="cv-section"><label class="field"><span>${tr('prompt')}</span><textarea data-cv-field="prompt" maxlength="16000" placeholder="${tr('promptPlaceholder')}" required>${esc(d.prompt)}</textarea></label>${audioView()}${r?.supportsNegativePrompt !== false ? `<details><summary>${tr('negative')}</summary><textarea class="cv-negative" data-cv-field="negativePrompt" aria-label="${tr('negative')}" maxlength="16000" placeholder="${tr('negativePlaceholder')}">${esc(d.negativePrompt)}</textarea></details>` : ''}</section>
      ${loraView()}
      <section class="cv-section"><div class="cv-section-heading"><h2>${tr('timing')}</h2><div class="cv-presets">${button('shape', tr('shapeLandscape'), { value: 'landscape' })}${button('shape', tr('shapePortrait'), { value: 'portrait' })}</div></div><div class="cv-two">${number('width', tr('width'), d.width, limits.width?.min || 256, limits.width?.max || 1280, limits.width?.step || 32)}${number('height', tr('height'), d.height, limits.height?.min || 256, limits.height?.max || 1280, limits.height?.step || 32)}</div><div class="cv-two">${number('duration', tr('seconds'), Number((d.frames / d.fps).toFixed(2)), (limits.frames?.min || 9) / d.fps, (limits.frames?.max || 241) / d.fps, 'any')}${number('fps', tr('fps'), d.fps, limits.fps?.min || 8, limits.fps?.max || 60, 1)}</div><p class="cv-muted cv-small">${tr('fpsHelp')}</p><p class="cv-muted cv-small" data-cv-frame-label>${tr('frameCount', { frames: d.frames, seconds: Number((d.frames / d.fps).toFixed(2)) })}</p></section>
      <section class="cv-section"><details><summary>${tr('advanced')}</summary><div class="cv-stack"><div class="cv-two">${number('steps', tr('steps'), d.steps, limits.steps?.min || 2, limits.steps?.max || 60)}${number('cfg', tr('cfg'), d.cfg, limits.cfg?.min ?? 1, limits.cfg?.max || 10, .1)}</div>${number('seed', tr('seed'), d.seed, 0, Number.MAX_SAFE_INTEGER)}${check('random', tr('random'), state.random)}${number('frames', tr('frames'), d.frames, limits.frames?.min || 9, limits.frames?.max || 241, limits.frames?.step || 8)}<p class="cv-muted cv-small">${tr('framesHelp')}</p></div></details></section>
      <section class="cv-section"><details><summary>${tr('output')}</summary><div class="cv-stack">${choices('output.format',tr('fileFormat'),['mp4','webm','avi','webp'].map(value=>({value,label:tr('format_'+value)})),d.output.format)}<p class="cv-muted cv-small" data-cv-output-format-help>${esc(outputFormatHelp(d.output.format))}</p><label class="field"><span>${tr('subfolder')}</span><input type="text" data-cv-field="output.folder" value="${esc(d.output.folder)}" maxlength="180" placeholder="AWIW/Video" spellcheck="false"></label><p class="cv-muted cv-small">${tr('subfolderHelp')}</p>${check('output.embedWorkflow', tr('embedWorkflow'), d.output.embedWorkflow)}<p class="cv-muted cv-small" data-cv-workflow-help${d.output.format==='mp4'?' hidden':''}>${tr('workflowFormatHelp')}</p></div></details></section>
    </fieldset>`;
  }
  function paintForm() {
    const form = host?.querySelector('.cv-form'); if (!form) return;
    const opened = [...form.querySelectorAll('details')].map(item => item.open), scroll = host.querySelector('.cv-inspector').scrollTop;
    form.innerHTML = formView();
    [...form.querySelectorAll('details')].forEach((item, index) => { if (opened[index]) item.open = true; });
    host.querySelector('.cv-inspector').scrollTop = scroll;
    paintToolbar();
    hydrateLoras();
    inspectStorage();
  }
  const duration = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function generationTimeView(job,compact=false){
    const ms=completedVideoDurationMs(job);if(ms===null)return '';
    const total=Math.floor(ms/1000),hours=Math.floor(total/3600),minutes=Math.floor(total%3600/60),seconds=total%60;
    const elapsed=ms>0&&ms<1000?tr('timeUnderSecond'):hours?tr('timeHours',{hours,minutes,seconds}):minutes?tr('timeMinutes',{minutes,seconds}):tr('timeSeconds',{seconds});
    const tag=compact?'small':'p';
    return `<${tag} class="cv-generation-time${compact?' cv-generation-time-compact':''}" data-cv-generation-time title="${esc(tr('generationTimeHelp'))}">${tr('generationTime')} · <strong>${esc(elapsed)}</strong>${compact?'':` <span>· ${tr('queueWaitExcluded')}</span>`}</${tag}>`;
  }
  function progressView() {
    const job = state.jobs.find(item => item.status === 'running') || state.jobs.find(active);
    if (!job) return '';
    const node = job.progress?.node, max = Number(node?.max), value = Number(node?.value), elapsed = Date.now() - Date.parse(job.startedAt || job.createdAt);
    const phase=['queued','loading','encoding','preparing-sampling','sampling','decoding','saving','preparing','running'].includes(job.stage?.id)?tr('stage_'+job.stage.id):tr(job.status);
    return `<div class="cv-progress"><div><span>${phase}${Number.isFinite(elapsed) ? ` · ${tr('elapsed')} ${duration(elapsed)}` : ''}</span>${button('stop', tr('stop'), { value: job.promptId, disabled: state.canceling })}</div><progress aria-label="${tr('progress')}"${max > 0 && value >= 0 ? ` value="${Math.min(value, max)}" max="${max}"` : ''}></progress><span class="cv-muted cv-small">${max > 0 ? `${Math.min(value, max)} / ${max}` : job.stage?.id==='preparing-sampling'?tr('samplingPreparingHelp'):node?.label?esc(node.label):tr('preparing')}</span></div>`;
  }
  function resultView() {
    const job = state.selected, file = videoFile(job),downloadFile=(job?.files||[]).find(item=>item.role==='download'&&safeVideoMediaUrl(item.url))||file;
    const deliveryError=job?.delivery?.error,deliveryWarning=job?.delivery?.warning;const displayName=state.previewSource?sourceName(state.previewSource,job?.name):job?sourceName(jobSource(job),job.name):tr('result');
    const media = file ? `<video data-cv-duration-key="${esc(mediaDurationKey(file))}" data-asset-media-key="${esc(job.promptId + ':' + file.url)}" src="${esc(file.url)}" controls playsinline preload="metadata" aria-label="${esc(displayName)}"></video>` : `<div class="cv-empty">${icon('video')}<h3>${tr(active(job) ? 'waiting' : job?.status === 'failed' ? 'failed' : job?.status === 'complete' ? 'noFiles' : 'emptyTitle')}</h3><p class="cv-muted">${tr(active(job) ? 'background' : 'emptyHelp')}</p></div>`;
    const ratio=mediaRatios.get(mediaDurationKey(file))||Number(file?.width)/Number(file?.height)||Number(job?.settings?.width)/Number(job?.settings?.height);
    return `<div class="cv-stage" style="--cv-media-ratio:${Number.isFinite(ratio)&&ratio>0?ratio:16/9}">${media}</div>${generationTimeView(job)}${typeof file?.hasAudio==='boolean'?`<p class="cv-result-audio cv-muted cv-small">${tr(file.hasAudio?'audioPresent':'silentVideo')}</p>`:''}${state.playbackError?`<p class="cv-muted cv-small" role="status">${esc(state.playbackError)}</p>`:''}<div class="cv-actions">${downloadFile ? `<a class="button" href="${esc(downloadFile.url)}" download="${esc(downloadFile.filename || 'video.mp4')}">${tr('download')}${downloadFile!==file?' · '+esc((downloadFile.filename||'').split('.').pop().toUpperCase()):''}</a>` : ''}${job?.settings ? button('reuse', tr('reuse')) : ''}${job?.graph || job?.prompt ? button('workflow', tr('workflow')) : ''}</div>${deliveryWarning?`<p class="cv-muted cv-small" role="status">${esc(typeof deliveryWarning==='string'?deliveryWarning:deliveryWarning.message||'')}</p>`:''}${deliveryError?`<p class="cv-error" role="alert">${tr('conversionFailed')} ${esc(typeof deliveryError==='string'?deliveryError:deliveryError.message||'')}</p>`:''}${job?.error ? `<p class="cv-error" role="alert">${esc(typeof job.error === 'string' ? job.error : job.error.message)}</p>` : ''}${job?.settings ? `<details class="cv-result-settings"><summary>${tr('details')}</summary><dl><dt>${tr('preset')}</dt><dd>${esc(job.name || job.settings.recipeId)}</dd><dt>${tr('timing')}</dt><dd>${esc(job.settings.width)} × ${esc(job.settings.height)} · ${esc(job.settings.frames)} frames · ${esc(job.settings.fps)} fps</dd><dt>${tr('audio')}</dt><dd>${tr(job.settings.generateAudio===true?'audioEnabled':'silentVideo')}</dd><dt>${tr('usedSeed')}</dt><dd>${esc(job.settings.seed)}</dd></dl><pre>${esc(job.settings.prompt)}</pre></details>` : ''}`;
  }
  function paintResults() {
    if (!host) return;
    const errors = host.querySelector('[data-cv-result-error]'), runError=state.project?.run?.error,error = state.uncertain ? tr('networkHelp') : state.historyError|| (typeof runError==='string'?runError:runError?.message||'');
    const errorHtml = `${error ? `<p class="cv-error" role="alert">${esc(error)}</p>` : ''}${state.uncertain ? button('recover', tr('reconnect')) : ''}`;
    if (errors.innerHTML !== errorHtml) errors.innerHTML = errorHtml;
    const progress = host.querySelector('[data-cv-progress]'), progressHtml = progressView();
    if (progress.innerHTML !== progressHtml) progress.innerHTML = progressHtml;
    const result = host.querySelector('[data-cv-result]'), template = document.createElement('div'); template.innerHTML = resultView();
    if (result.querySelector('details')?.open && template.querySelector('details')) template.querySelector('details').open = true;
    // Stable media and its stage remain attached while background jobs progress.
    const stage = result.querySelector('.cv-stage'), nextStage = template.querySelector('.cv-stage');
    patchAssetWorkspace(result, template, { gridSelector: '.cv-run-list', cardAttribute: 'data-value', preserveSelectors: stage?.querySelector('video')?.getAttribute('src') === nextStage?.querySelector('video')?.getAttribute('src') && stage?.querySelector('video') ? ['.cv-stage'] : [] });
    if(!state.dragging)paintBin();
    const add=host.querySelector('[data-cv-action=import-candidate]');if(add)add.disabled=busyProject()||state.conflict||!(state.previewSource||sourceForJob(state.selected))||state.selected?.status!=='complete';
    const previewName=host.querySelector('[data-cv-preview-name]');previewName.textContent=state.selected?(state.previewSource?sourceName(state.previewSource,state.selected.name):sourceName(jobSource(state.selected),state.selected.name)):'';previewName.title=previewName.textContent;
    const player=host.querySelector('.cv-stage video');if(player)player.setAttribute('aria-label',previewName.textContent||tr('result'));
    enhanceContextChoices();
    const trim=host.querySelector('[data-cv-trim-panel]');if(!trim.contains(document.activeElement))trim.innerHTML=trimView();
    const exports=host.querySelector('[data-cv-exports]');exports.innerHTML=(state.project?.exports||[]).map(item=>`<div class="cv-export-item"><span>${esc(tr(item.status==='exporting'?'exporting':item.status))}</span>${safeVideoMediaUrl(item.url)?`<a class="button" href="${esc(item.url)}" download>${tr('downloadSequence')} · ${esc((item.format||'mp4').toUpperCase())}</a>`:''}${item.error?`<span class="cv-error">${esc(typeof item.error==='string'?item.error:item.error.message)}</span>`:''}</div>`).join('');
    const info=host.querySelector('[data-cv-run-state]');info.textContent=state.project?.run?tr('runState',{status:tr(state.project.run.status==='stopping'?'stopping':state.project.run.status),scene:state.project.scenes.find(item=>item.id===state.project.run.currentSceneId)?.name||''}):'';
    host.querySelector('[data-cv-action=play-sequence]').textContent=tr(state.playing?'pauseSequence':'playSequence');
  }
  function render() {
    return `<div class="cv-workspace cv-timeline-workspace"><div class="cv-toolbar"><div data-cv-context>${contextView()}</div><div data-cv-memory>${memoryView()}</div><div class="cv-submit"><button type="submit" form="cv-form" class="button primary" disabled>${tr('generateScene')}</button></div></div><div class="cv-project-bar"><label class="field"><span>${tr('project')}</span><select data-cv-project aria-label="${tr('project')}"></select></label><div class="cv-project-identity"><input data-cv-project-name maxlength="160" aria-label="${tr('projectName')}"></div>${button('save-project',tr('saveProject'),{disabled:true})}${button('new-project',tr('newProject'))}<small data-cv-storage role="status" aria-live="polite">${tr('savedProject')}</small><div class="cv-actions"><button type="button" class="button" data-cv-action="generate-pending" data-project-mutation>${tr('generatePending')}</button>${button('stop-project',tr('stopSequence'))}<button type="button" class="button" data-cv-action="export" data-project-mutation>${tr('exportSequence')}</button></div></div><div data-cv-notice>${noticeView()}</div><div class="cv-editing-grid"><aside class="cv-media-bin"><div class="cv-bin-heading"><h2>${tr('candidates')}</h2>${button('import-gallery',tr('importGallery'))}</div><p class="cv-muted cv-small cv-bin-help">${tr('binHelp')}</p>${binControlsView()}<div class="cv-run-list cv-bin-list" data-cv-bin></div>${button('import-candidate',tr('addToTimeline'))}<div data-cv-exports></div></aside><aside class="cv-inspector"><form id="cv-form" class="cv-form">${formView()}</form></aside><section class="cv-results" aria-label="${tr('result')}"><div class="cv-result-heading"><div><h2>${tr('preview')}</h2><span data-cv-preview-name></span></div>${button('play-sequence',tr('playSequence'))}</div><div data-cv-result-error></div><div data-cv-progress aria-live="polite"></div><div data-cv-result>${resultView()}</div><div data-cv-trim-panel></div></section></div><section class="cv-timeline"><div class="cv-timeline-heading"><div><strong>${tr('timeline')}</strong><span data-cv-scene-count></span></div><div class="cv-actions">${button('continue-scene',tr('continueScene'))}${button('duplicate-clip',tr('duplicateClip'))}${button('remove-clip',tr('removeClip'))}</div></div><div class="cv-timeline-clips" data-cv-timeline></div><p class="cv-muted cv-small" data-cv-run-state role="status"></p></section><dialog class="cv-export-dialog"><form method="dialog"><h2>${tr('exportSequence')}</h2><p class="cv-muted">${tr('exportHelp')}</p><label class="field">${tr('fileFormat')}<select data-cv-export="format">${['mp4','webm','avi','webp'].map(value=>`<option value="${value}">${tr('format_'+value)}</option>`).join('')}</select></label><p class="cv-muted cv-small" data-cv-export-help>${esc(exportFormatHelp('mp4'))}</p><div class="cv-two"><label class="field">${tr('width')}<input data-cv-export="width" type="number" min="256" max="3840" step="2" value="1280"></label><label class="field">${tr('height')}<input data-cv-export="height" type="number" min="256" max="2160" step="2" value="720"></label></div><label class="field">${tr('fps')}<input data-cv-export="fps" type="number" min="8" max="60" value="24"></label><div class="cv-actions">${button('confirm-export',tr('exportSequence'),{primary:true})}${button('close-export',tr('close'))}</div></form></dialog><dialog class="cv-take-dialog" aria-labelledby="cv-take-title" aria-describedby="cv-take-description"><h2 id="cv-take-title">${tr('removeTakeTitle')}</h2><p id="cv-take-description" class="cv-muted">${tr('removeTakeHelp')}</p><p data-cv-take-name></p><p class="cv-error" data-cv-take-error role="alert"></p><div class="cv-actions">${button('close-remove-take',tr('cancel'))}${button('confirm-remove-take',tr('removeTake'),{primary:true})}</div></dialog><dialog class="cv-rename-dialog" aria-labelledby="cv-rename-title"><h2 id="cv-rename-title">${tr('renameClip')}</h2><p class="cv-muted">${tr('renameClipHelp')}</p><label class="field"><span>${tr('timelineClipName')}</span><input data-cv-rename-name maxlength="160" required></label><div class="cv-actions">${button('cancel-rename',tr('cancel'))}${button('confirm-rename',tr('saveProject'),{primary:true})}</div></dialog><div data-cv-dialogs></div></div>`;
  }
  function applyRecipe(id) {
    const r = state.catalog?.recipes?.find(item => item.id === id); state.draft.recipeId = id;
    if (r) {
      const values = r.defaults || {};
      for (const key of ['width', 'height', 'frames', 'fps', 'steps', 'cfg', 'memoryMode']) if (values[key] !== undefined) state.draft[key] = values[key];
      state.draft.mode = (r.modes || ['text']).includes(state.draft.mode) ? state.draft.mode : r.modes[0];
      for (const [key] of MODEL_FIELDS) state.draft.models[key] = values.models?.[key] || '';
      state.draft.generateAudio=values.generateAudio===true;state.draft.models.audioVae=values.models?.audioVae||'';
    }
    persist(); paintForm();
  }
  function resetEnvironment(id) {
    Object.assign(state, { environmentId: id, catalog: null, loading: true, starting: false, submitting: false, jobs: [], selected: null, selectedId: '', source: null, sourceError: '', uploading: false, uncertain: false, error: '', historyError: '',project:null,projects:[],sceneId:'',clipId:'',previewSource:null,dirty:false,conflict:false,saveError:'',playing:false });baseline='';
    state.draft.sourceId = '';
  }
  async function restoreSource() {
    if (!state.environmentId || !state.draft.sourceId || state.source || state.uploading) return;
    const projectId=state.project?.id,sceneId=state.sceneId,sourceId=state.draft.sourceId;
    try {
      const source = await api(route('/video/sources'), { sourceId });if(projectId!==state.project?.id||sceneId!==state.sceneId||sourceId!==state.draft.sourceId)return;state.source = source.source || source; state.sourceError = '';
    } catch (error) { if (error.name === 'AbortError') throw error;if(sceneId===state.sceneId)state.sourceError = error.message; }
  }
  async function refresh() {
    if (checking || !host) return; checking = true; const own = epoch;
    state.loading = true; state.error = ''; paintToolbar();
    try {
      const data = await api('/environments'); state.environments = data.items || [];
      if (!environment()) {
        const previous = state.environmentId, next = state.environments[0]?.id || '';
        if (previous !== next) { resetEnvironment(next); persist(); if (previous) { mount(host); return; } }
      }
      if (!state.environmentId) { state.catalog = null; return; }
      persist();
      state.catalog = await api(route('/video/catalog')); state.starting = false;
      if (!state.draft.recipeId) applyRecipe(state.catalog.recipes.find(item => item.available)?.id || state.catalog.recipes[0]?.id || '');
      await ensureProject();await restoreSource(); await poll();
      if(pendingVideo){const asset=pendingVideo;pendingVideo=null;await importVideo(asset);}
      if (pendingImage) { const image = pendingImage; pendingImage = null; await importSource(image); }
    } catch (error) {
      if (error.name !== 'AbortError') { state.catalog = null; state.error = error.message; if (state.environmentId){try{await ensureProject();await poll();if(pendingVideo){const asset=pendingVideo;pendingVideo=null;await importVideo(asset);}}catch(projectError){state.saveError=projectError.message;}} }
    } finally { if (own === epoch) { checking = false; state.loading = false; paintToolbar(); paintForm(); paintResults();paintTimeline();paintProjectHeader(); } }
  }
  async function loadJob(id) {
    const value = await api(route('/video/jobs/' + encodeURIComponent(id)));
    if (state.selectedId !== id) return;
    state.selected = value.job || value;
    if (value.connectionError) state.historyError = value.connectionError;
    paintResults();
  }
  async function poll() {
    if (polling || removingTake || !state.environmentId || !host) return; polling = true; const own = epoch;
    try {
      const data = await api(route('/video/jobs')); state.jobs = data.items || []; state.historyError = data.error || '';
      if(state.project){const id=state.project.id,preview=state.previewOnly?state.selected:null;const response=await api(projectRoute()),project=response.project||response;if(state.project?.id===id&&!removingTake&&project.revision>=state.project.revision){if(!state.dirty&&!state.saving){acceptProject(project);if(preview&&!state.previewSource){state.previewOnly=true;state.selected=findJob(preview.promptId)||preview;state.selectedId=preview.promptId;}persist();}else{acceptProject(project,{preserveDraft:true,preserveRevision:true});}}}
      if(state.previewOnly){const selected = state.jobs.find(item => item.promptId === state.selectedId);if(selected&&(!state.selected||state.selected.status!==selected.status||active(selected)||state.selected.startedAt!==selected.startedAt||state.selected.finishedAt!==selected.finishedAt||JSON.stringify(state.selected.delivery)!==JSON.stringify(selected.delivery)))await loadJob(selected.promptId);}
      paintResults();paintTimeline();paintToolbar();return !data.error && !state.selected?.connectionError;
    } catch (error) { if (error.name !== 'AbortError') { state.historyError = tr('historyError') + ' ' + error.message; paintResults(); } }
    finally { if (own === epoch) polling = false; }
  }
  async function submit(sceneIds) {
    if (!readyToSubmit() || !host.querySelector('form').reportValidity()) return;
    const own = epoch;persist();
    state.submitting = true; state.error = ''; paintToolbar(); host.querySelector('fieldset').disabled = true;
    try {
      await flushSave();const data = await api(projectRoute('/generate'), { revision:state.project.revision,sceneIds:sceneIds||[state.sceneId] });acceptProject(data);persist();paintResults();paintTimeline();await poll();
    } catch (error) {
      if (error.name !== 'AbortError') {
        state.error = error.message;
        if (!error.statusCode || error.statusCode >= 500) { state.uncertain = true; state.error = tr('networkHelp'); }
        paintResults();
      }
    } finally { if (own === epoch) { state.submitting = false; if (host) host.querySelector('fieldset').disabled = false; paintToolbar(); } }
  }
  async function importSource(body) {
    if (!state.environmentId) { pendingImage = body; return; }
    const own = epoch,targetProject=state.project?.id,targetScene=state.sceneId; state.uploading = true; state.sourceError = ''; paintForm();
    try {
      const data = await api(route('/video/sources'), body);if(targetProject!==state.project?.id||targetScene!==state.sceneId){toast(tr('uploadSceneChanged'));return;}state.source = data.source || data; state.draft.sourceId = state.source.id; state.draft.mode = 'image';
      if (!recipe()?.modes?.includes('image')) { const candidate = state.catalog?.recipes?.find(item => item.available && item.modes?.includes('image')) || state.catalog?.recipes?.find(item => item.modes?.includes('image')); if (candidate) applyRecipe(candidate.id); }
      persist();
    } catch (error) { if (error.name !== 'AbortError') state.sourceError = error.message; }
    finally { if (own === epoch) { state.uploading = false; paintForm(); } }
  }
  async function upload(file) {
    if (!file || state.uploading) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/avif'].includes(file.type)) { state.sourceError = tr('invalidImage'); paintForm(); return; }
    if (file.size > 16 * 1024 * 1024) { state.sourceError = tr('imageTooLarge'); paintForm(); return; }
    const own = epoch,targetProject=state.project?.id,targetScene=state.sceneId; state.uploading = true; state.sourceError = ''; paintForm();
    try {
      const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error(tr('invalidImage'))); reader.readAsDataURL(file); });
      if (own === epoch) {if(targetProject!==state.project?.id||targetScene!==state.sceneId){toast(tr('uploadSceneChanged'));return;}await importSource({ dataUrl, name: file.name });}
    } finally { if (own === epoch) { state.uploading = false; paintToolbar(); } }
  }
  function setField(field) {
    if(busyProject())return;
    const key = field.dataset.cvField; if (!key) return;
    const value = field.type === 'checkbox' ? field.checked : field.type === 'number' ? field.valueAsNumber : field.value;
    if (field.type === 'number' && !Number.isFinite(value)) return;
    if(key==='generateAudio'&&value&&!recipe()?.audioSupport?.available){field.checked=state.draft.generateAudio;return;}
    if(key==='generateAudio'&&value&&!state.draft.models.audioVae){const candidate=recipe()?.defaults?.models?.audioVae;if(candidate&&recipe()?.models?.audioVaes?.includes(candidate))state.draft.models.audioVae=candidate;}
    if (key === 'fps' && value <= 0) return;
    const loraField=/^loras\.(\d+)\.(weight|strengthModel|strengthClip|phase)$/.exec(key);
    if(loraField){const row=state.draft.loras[Number(loraField[1])];if(!row)return;if(loraField[2]==='weight'){row.strengthModel=value;row.strengthClip=recipe()?.loraSupport?.clip===false?0:value;}else row[loraField[2]]=value;}
    else if(key==='fps'){const seconds=Number(host.querySelector('[data-cv-field=duration]')?.value)||state.draft.frames/state.draft.fps;state.draft.fps=value;state.draft.frames=videoFrameCount(seconds,value,frameConstraints(recipe()));}
    else if (key === 'random') state.random = value;
    else if (key === 'duration') state.draft.frames = videoFrameCount(value, state.draft.fps, frameConstraints(recipe()));
    else if (key.startsWith('models.')) state.draft.models[key.slice(7)] = value;
    else if (key.startsWith('output.')) state.draft.output[key.slice(7)] = value;
    else if (Object.hasOwn(state.draft, key)) state.draft[key] = value;
    persist();
    if (['duration', 'frames', 'fps'].includes(key)) {
      host.querySelector('[data-cv-frame-label]').textContent = tr('frameCount', { frames: state.draft.frames, seconds: Number((state.draft.frames / state.draft.fps).toFixed(2)) });
      const frames = host.querySelector('[data-cv-field=frames]'); if (key !== 'frames') frames.value = state.draft.frames;
      const seconds = host.querySelector('[data-cv-field=duration]'); if (key !== 'duration') seconds.value = Number((state.draft.frames / state.draft.fps).toFixed(2));
      seconds.min = (recipe()?.limits?.frames?.min || 9) / state.draft.fps; seconds.max = (recipe()?.limits?.frames?.max || 241) / state.draft.fps;
    }
    if (key.startsWith('models.')) {paintToolbar();const warning=host.querySelector('[data-cv-storage-warning]');if(warning)warning.innerHTML=storageWarningView();inspectStorage();}
    if(key==='output.format'){const help=host.querySelector('[data-cv-workflow-help]');if(help)help.hidden=value==='mp4';const formatHelp=host.querySelector('[data-cv-output-format-help]');if(formatHelp)formatHelp.textContent=outputFormatHelp(value);}
    if(key==='generateAudio'){paintForm();inspectStorage();}
    if (key === 'mode') paintForm();
    paintTimeline();
  }
  function playCurrent(){const video=host?.querySelector('.cv-stage video');if(!video)return;video.currentTime=timelineClip()?.trimStart||0;const result=video.play();result?.catch(error=>{state.playing=false;showError(error);paintResults();});}
  async function advanceSequence(){if(!state.playing||advancing)return;advancing=true;try{const index=state.project.timeline.findIndex(item=>item.id===state.clipId),next=state.project.timeline[index+1];if(!next){state.playing=false;host?.querySelector('.cv-stage video')?.pause();paintResults();return;}selectClip(next.id);if(state.playing)playCurrent();}finally{advancing=false;}}
  function mediaEvent(event){
    const video=event.target;if(!video.matches?.('video[data-cv-duration-key]'))return;
    const stage=video.matches('.cv-stage video'),key=video.dataset.cvDurationKey;
    if(event.type==='loadedmetadata'&&key){
      // Metadata from any attached thumbnail resolves its exact file version,
      // including migrated clips that have not been selected in the main player.
      const seconds=video.duration,ratio=video.videoWidth/video.videoHeight;
      if(Number.isFinite(seconds)&&seconds>0){mediaDurations.set(key,seconds);while(mediaDurations.size>512)mediaDurations.delete(mediaDurations.keys().next().value);}
      if(Number.isFinite(ratio)&&ratio>0){mediaRatios.set(key,ratio);while(mediaRatios.size>512)mediaRatios.delete(mediaRatios.keys().next().value);if(stage)video.closest('.cv-stage').style.setProperty('--cv-media-ratio',String(ratio));}
      const trim=host.querySelector('[data-cv-trim-panel]');if(!trim.contains(document.activeElement))trim.innerHTML=trimView();paintTimeline();
      if(stage){state.playbackError='';if(state.playing)playCurrent();}
    }
    if(!stage)return;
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
    if(own!==epoch||state.project?.id!==projectId)return false;item=state.project.clips.find(row=>row.id===itemId);state.clipId='';state.playing=false;previewSource(item.source,item.sourceInfo);persist();paintResults();paintTimeline();return true;
  }
  function receiveVideo(asset){
    const assetId=typeof asset==='string'?asset:asset?.assetId||asset?.id;if(typeof assetId!=='string'||!assetId)return false;
    const mounted=Boolean(host);if(mounted&&busyProject()){toast(tr('projectBusy'));return false;}
    pendingVideo=asset;navigate('composer','video');
    if(mounted&&host&&state.project){pendingVideo=null;return importVideo(asset).catch(error=>{showError(error);return false;});}return true;
  }
  async function action(name, value) {
    const own = epoch;
    if(name==='rename-clip'){if(busyProject()||state.conflict)return;const item=binEntries().find(item=>item.key===value);if(!item)return;renameTarget={projectId:state.project.id,source:clone(item.source)};const dialog=host.querySelector('.cv-rename-dialog'),input=dialog.querySelector('[data-cv-rename-name]');input.value=item.name;input.setCustomValidity('');dialog.showModal();input.focus();input.select();return;}
    if(name==='cancel-rename'){renameTarget=null;host.querySelector('.cv-rename-dialog').close();return;}
    if(name==='confirm-rename'){const input=host.querySelector('[data-cv-rename-name]');input.setCustomValidity(input.value.trim()?'':tr('clipNameRequired'));if(!input.reportValidity()||!renameTarget||renameTarget.projectId!==state.project?.id)return;if(renameSource(renameTarget.source,input.value)){renameTarget=null;host.querySelector('.cv-rename-dialog').close();}return;}
    if(name==='save-project'){persist();await flushSave();paintProjectHeader();return;}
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
    if(name==='release-memory'){if(releasingMemory||busyProject())return;releasingMemory=true;paintToolbar();try{const result=await api(route('/video/memory/release'),{});toast(tr(result.requested?'memoryReleaseRequested':'memoryReleaseBusy'));}finally{releasingMemory=false;paintToolbar();}return;}
    if(name==='add-lora'){if(busyProject()||!recipe()?.loraSupport?.available)return;loraTarget={projectId:state.project?.id,sceneId:state.sceneId};return loraPicker.open({host:host.querySelector('[data-cv-dialogs]'),environmentId:state.environmentId,files:state.catalog?.options?.loras||[],focusReturn:()=>host?.querySelector('[data-cv-action=add-lora]')?.focus()});}
    if(name==='lora-advanced'){if(busyProject())return;loraAdvanced=!loraAdvanced;persist();paintForm();return;}
    if(name==='remove-lora'){if(busyProject())return;state.draft.loras.splice(Number(value),1);persist();paintForm();return;}
    if(name==='scene')return selectScene(value);
    if(name==='timeline-clip'){state.playing=false;selectClip(value);return;}
    if(name==='import-gallery'){if(!busyProject())assetPicker.open();return;}
    if(name==='retry-save'){state.saveError='';await flushSave();return;}
    if(name==='reload-project'){delete recovery[state.environmentId+':'+state.project.id];state.dirty=false;state.conflict=false;state.saveError='';return loadProject(state.project.id);}
    if(name==='new-project'){if(state.projectTransition)return;const token=++projectRead;state.projectTransition=true;paintToolbar();try{await flushSave();const draft=restoreVideoDraft({...state.draft,prompt:'',negativePrompt:'',sourceId:''});const project=await api(route('/video/projects'),{draft,random:true});if(token!==projectRead)return;acceptProject(project);state.projects.unshift(state.project);persist();paintProjectHeader();paintForm();paintTimeline();paintResults();}finally{if(token===projectRead){state.projectTransition=false;paintToolbar();}}return;}
    if(name==='add-scene'||name==='duplicate-scene'||name==='continue-scene'){
      if(busyProject())return;
      if(name==='continue-scene'&&(!timelineClip()||!recipe()?.modes?.includes('image')))throw new Error(tr('continueUnavailable'));
      const next=createScene({duplicate:name==='duplicate-scene',continuation:name==='continue-scene'});mutateScenes(items=>{items.splice(items.findIndex(item=>item.id===state.sceneId)+1,0,next);state.sceneId=next.id;});return;
    }
    if(name==='delete-scene'){if(state.project.scenes.length<=1)return;if(state.project.scenes.some(item=>item.continuation?.sceneId===state.sceneId))throw new Error(tr('dependentScene'));mutateScenes(items=>items.splice(items.findIndex(item=>item.id===state.sceneId),1));return;}
    if(name==='detach-continuation'){mutateScenes(()=>{scene().continuation=null;});return;}
    if(name==='move-left'||name==='move-right'){
      const items=state.project?.timeline;if(!items||busyProject())return;const index=items.findIndex(item=>item.id===value),target=index+(name==='move-left'?-1:1);if(index<0||target<0||target>=items.length)return;items.splice(target,0,items.splice(index,1)[0]);persist();paintTimeline();return;
    }
    if(name==='duplicate-clip'){const current=timelineClip();if(!current||busyProject())return;if(state.project.timeline.length>=96)throw new Error(tr('clipLimit'));const next={...clone(current),id:'clip-'+globalThis.crypto.randomUUID()};state.project.timeline.splice(state.project.timeline.indexOf(current)+1,0,next);state.clipId=next.id;persist();paintTimeline();paintResults();return;}
    if(name==='remove-clip'){const current=timelineClip();if(!current||busyProject())return;if(state.project.scenes.some(item=>item.continuation?.timelineId===current.id))throw new Error(tr('clipHasContinuation'));state.playing=false;state.project.timeline=state.project.timeline.filter(item=>item.id!==current.id);state.clipId='';state.previewSource=null;state.selected=null;state.selectedId='';persist();paintTimeline();paintResults();paintToolbar();return;}
    if(name==='candidate'){const candidate=findJob(value);if(candidate)previewBinJob(candidate);return;}
    if(name==='preview-import'){const item=state.project.clips.find(item=>item.id===value);if(item){state.clipId='';state.playing=false;previewSource(item.source,item.sourceInfo);persist();paintResults();paintTimeline();}return;}
    if(name==='remove-import'){if(busyProject())return;state.project.clips=state.project.clips.filter(item=>item.id!==value);persist();paintResults();return;}
    if(name==='import-candidate'){if(busyProject())return;const source=state.previewSource||sourceForJob(state.selected);if(!source||state.selected?.status!=='complete')throw new Error(tr('selectVideo'));appendClip(source,timelineClip()?.sourceInfo||videoFile(state.selected),state.selected.name);return;}
    if(name==='generate-pending'){const pending=state.project.scenes.filter(item=>!videoFile(selectedCandidate(item))).map(item=>item.id);if(!pending.length){toast(tr('nothingPending'));return;}await submit(pending);return;}
    if(name==='stop-project'){acceptProject(await api(projectRoute('/stop'),{}));persist();paintToolbar();paintResults();return;}
    if(name==='play-sequence'){if(state.playing){state.playing=false;host.querySelector('.cv-stage video')?.pause();paintResults();return;}if(!state.project?.timeline.length||!state.project.timeline.every(item=>videoFile(sourceJob(item.source,item.sourceInfo))))throw new Error(tr('sequenceNotReady'));state.playing=true;selectClip(state.project.timeline[0].id);playCurrent();paintResults();return;}
    if(name==='export'){if([...host.querySelectorAll('[data-cv-trim]')].some(field=>!field.reportValidity()))return;await flushSave();if(!state.project?.timeline.length)throw new Error(tr('sequenceNotReady'));const dialog=host.querySelector('.cv-export-dialog'),first=state.project.timeline[0],info=first.sourceInfo||sourceJob(first.source)?.settings||state.draft;for(const key of ['width','height','fps'])dialog.querySelector(`[data-cv-export="${key}"]`).value=info[key]||state.draft[key];dialog.showModal();return;}
    if(name==='close-export'){host.querySelector('.cv-export-dialog').close();return;}
    if(name==='confirm-export'){const dialog=host.querySelector('.cv-export-dialog');if(!dialog.querySelector('form').reportValidity())return;await flushSave();const output=Object.fromEntries([...dialog.querySelectorAll('[data-cv-export]')].map(field=>[field.dataset.cvExport,field.tagName==='SELECT'?field.value:field.valueAsNumber]));const project=await api(projectRoute('/export'),{revision:state.project.revision,...output});acceptProject(project);persist();dialog.close();paintToolbar();paintResults();return;}
    if(name==='gallery')return navigate('assets','videos');
    if (name === 'refresh') return refresh();
    if (name === 'launcher') return navigate('comfy', 'launcher');
    if (name === 'hub') return navigate('comfy', 'model-hub');
    if (name === 'start') { state.starting = true; state.error = ''; paintToolbar(); try { await api(route('/runtime/start'), {}); } catch (error) { if (own === epoch) state.starting = false; throw error; } return; }
    if (name === 'recover') { await refresh(); if (state.catalog && await poll() === true) { state.uncertain = false; state.error = ''; paintToolbar(); paintResults(); } return; }
    if (name === 'shape') { const sizes = [state.draft.width, state.draft.height].sort((a, b) => a - b); [state.draft.width, state.draft.height] = value === 'portrait' ? sizes : sizes.reverse(); persist(); paintForm(); return; }
    if (name === 'choose-image') { host.querySelector('[data-cv-upload]')?.click(); return; }
    if (name === 'remove-image') { state.source = null; state.sourceError = ''; state.draft.sourceId = ''; persist(); paintForm(); return; }
    if (name === 'recommend') {
      const recommendation = state.catalog?.recommendation; if (!recommendation) return;
      if (recommendation.recipeId) applyRecipe(recommendation.recipeId);
      const recommended = recommendation.settings || recommendation;
      const values = { ...Object.fromEntries(['width', 'height', 'frames', 'fps'].map(key => [key, recipe()?.defaults?.[key]])), ...recommended };
      for (const key of ['width', 'height', 'frames', 'fps', 'steps', 'cfg', 'memoryMode']) if (values[key] !== undefined) state.draft[key] = values[key];
      persist(); paintForm(); return;
    }
    if(name==='select-job'){const job=findJob(value);if(job)previewBinJob(job);else{state.clipId='';state.previewSource=null;state.playing=false;state.previewOnly=true;state.selectedId=value;state.selected=null;}await loadJob(value);return;}
    if (name === 'reuse' && state.selected?.settings) {if(busyProject())return;state.draft = restoreVideoDraft(state.selected.settings); state.random = false; state.source = null; state.sourceError = ''; persist(); await restoreSource(); paintForm(); return; }
    if (name === 'workflow' && state.selected) { const job = state.selected; return openWorkflow({ name: job.name || 'Video', environmentId: state.environmentId, workflow: job.graph || job.prompt, format: job.graph ? 'comfy-ui' : 'comfy-api' }); }
    if (name === 'stop') {if(['running','stopping'].includes(state.project?.run?.status))return action('stop-project');state.canceling = true; paintResults(); try { await api(route('/cancel'), { promptId: value }); toast(tr('cancelRequested')); await poll(); } finally { if (own === epoch) { state.canceling = false; paintResults(); } } }
  }
  function showError(error) { if (error.name !== 'AbortError') { state.error = error.message; paintToolbar(); toast(error.message); } }
  function unmount() {
    assetPicker.close();clearDrop();
    takeRemoval=null;removingTake=false;takeSaving=false;renameTarget=null;contextMarkup='';state.projectTransition=false;
    clearTimeout(storageTimer);storageController?.abort();storageRead++;
    loraPicker.unmount();loraTarget=null;loraHydrating=false;loraAttempted.clear();loraPresentations.clear();
    if(state.project)persist();clearTimeout(saveTimer);savePromise=null;state.playing=false;
    if (state.submitting) state.uncertain = true;
    epoch++; controller?.abort(); clearInterval(timer); host = null; checking = false; polling = false; state.submitting = false; state.canceling = false; state.uploading = false;
  }
  function mount(element) {
    unmount(); host = element; controller = new AbortController(); host.innerHTML = render(); const signal = controller.signal;
    host.addEventListener('submit', event => { if (event.target.matches('.cv-form')) { event.preventDefault(); void submit(); } }, { signal });
    host.addEventListener('input', event => {const field=event.target;if(busyProject())return;if(field.matches('[data-cv-trim]')){updateTrim(field,{report:false});return;}if(field.matches('[data-cv-clip-name]')&&timelineClip()){field.setCustomValidity(field.value.trim()?'':tr('clipNameRequired'));if(field.value.trim())renameSource(timelineClip().source,field.value);return;}if(field.matches('[data-cv-scene-name]')&&scene()){scene().name=field.value;persist();paintTimeline();return;}if(field.matches('[data-cv-project-name]')&&state.project){state.project.name=field.value;persist();return;}if (field.matches('[data-cv-field]') && field.tagName !== 'SELECT') setField(field); }, { signal });
    host.addEventListener('change', event => {
      const field = event.target;
      if(field.matches('[data-cv-bin-sort]')){state.binSort=['newest','oldest','name'].includes(field.value)?field.value:'newest';persist();paintResults();return;}
      if(field.matches('[data-cv-bin-filter]')){state.binFilter=['all','complete','active','failed'].includes(field.value)?field.value:'all';persist();paintResults();return;}
      if(field.matches('[data-cv-generation]')){void selectScene(field.value).catch(showError);return;}
      if(field.matches('[data-cv-auto-release]')){if(state.project&&!busyProject()){state.project.autoReleaseMemory=field.checked;persist();}return;}
      if(field.matches('[data-cv-export=format]')){host.querySelector('[data-cv-export-help]').textContent=exportFormatHelp(field.value);return;}
      if(field.matches('[data-cv-project]')){const id=field.value,transition=++transitionRead;state.projectTransition=true;paintToolbar();void(async()=>{await flushSave();state.playing=false;await loadProject(id);})().catch(error=>{showError(error);paintProjectHeader();}).finally(()=>{if(transition===transitionRead){state.projectTransition=false;paintToolbar();}});return;}
      if(field.matches('[data-cv-trim]')){updateTrim(field);return;}
      if (field.matches('[data-cv-environment]')) {const id=field.value;void(async()=>{await flushSave();resetEnvironment(id);persist();mount(host);})().catch(showError);return; }
      if (field.matches('[data-cv-upload]')) { void upload(field.files?.[0]).catch(showError); return; }
      if (field.dataset.cvField === 'recipeId') { applyRecipe(field.value); return; }
      setField(field);
    }, { signal });
    host.addEventListener('click', event => { const control = event.target.closest('[data-cv-action]'); if (control) void action(control.dataset.cvAction, control.dataset.value).catch(showError); }, { signal });
    host.querySelector('.cv-rename-dialog').addEventListener('cancel',()=>{renameTarget=null;},{signal});
    host.querySelector('.cv-take-dialog').addEventListener('cancel',event=>{if(removingTake||takeSaving)event.preventDefault();else takeRemoval=null;},{signal});
    host.addEventListener('dragstart',event=>{if(busyProject()||state.conflict)return;const clip=event.target.closest('[data-clip-id]'),job=event.target.closest('[data-bin-job]'),asset=event.target.closest('[data-bin-import]');state.dragging=clip?{kind:'timeline',id:clip.dataset.clipId}:job&&sourceForJob(findJob(job.dataset.binJob))?{kind:'bin-job',id:job.dataset.binJob}:asset?{kind:'bin-import',id:asset.dataset.binImport}:null;if(state.dragging){event.dataTransfer?.setData('application/x-awiw-video',JSON.stringify(state.dragging));if(event.dataTransfer)event.dataTransfer.effectAllowed=state.dragging.kind==='timeline'?'move':'copy';}else event.preventDefault();},{signal});
    host.addEventListener('dragover',event=>{const slot=event.target.closest('[data-cv-timeline]');if(!slot||!state.dragging)return;event.preventDefault();const clip=event.target.closest('[data-clip-id]');if(clip){const rect=clip.getBoundingClientRect();state.dropPosition={id:clip.dataset.clipId,after:event.clientX>=rect.left+rect.width/2};}else state.dropPosition={atEnd:true};if(event.dataTransfer)event.dataTransfer.dropEffect=state.dragging.kind==='timeline'?'move':'copy';paintDropPosition();},{signal});
    host.addEventListener('dragleave',event=>{const slot=event.target.closest('[data-cv-timeline]');if(slot&&!slot.contains(event.relatedTarget)){state.dropPosition=null;paintDropPosition();}},{signal});
    host.addEventListener('drop',event=>{if(!event.target.closest('[data-cv-timeline]')||!state.dragging)return;event.preventDefault();const position=state.dropPosition,items=state.project.timeline,index=position?.id?items.findIndex(item=>item.id===position.id)+(position.after?1:0):items.length;try{dropAt(index);}catch(error){showError(error);}finally{clearDrop();}},{signal});
    host.addEventListener('dragend',clearDrop,{signal});host.addEventListener('keydown',event=>{if(event.key==='Escape')clearDrop();if(event.key==='Enter'&&event.target.matches('[data-cv-rename-name]')){event.preventDefault();void action('confirm-rename').catch(showError);}},{signal});
    for(const type of ['loadedmetadata','timeupdate','ended','error'])host.addEventListener(type,mediaEvent,{signal,capture:true});
    void refresh();
    timer = setInterval(async () => {
      if (document.hidden) return;
      const own = epoch;
      if (state.starting) {
        try { const data = await api(route('/runtime')), runtime = data.runtime || data; if (['failed', 'stopped', 'running'].includes(runtime.state)) { if (runtime.state !== 'running') state.starting = false; await refresh(); } }
        catch (error) { if (own === epoch && error.name !== 'AbortError') { state.starting = false; showError(error); } }
      } else if (state.catalog || state.jobs.length) void poll();
    }, pollMs); timer.unref?.();
  }
  return {
    render, mount, unmount, receiveVideo,
    openPrompt(value) {if(busyProject()){toast(tr('projectBusy'));return false;}if (typeof value?.text !== 'string' || !value.text.trim()) return false; state.draft.prompt = value.text.slice(0, 16000); if (typeof value.negativePrompt === 'string') state.draft.negativePrompt = value.negativePrompt.slice(0, 16000); persist(); navigate('composer', 'video'); if (host) paintForm(); toast(tr('imported')); return true; },
    openImage(value) {
      if (!value || !(typeof value.assetId === 'string' || typeof value.sourceId === 'string' || typeof value.promptId === 'string' && Number.isInteger(value.fileIndex))) return false;
      if(busyProject()){toast(tr('projectBusy'));return false;}persist();
      if (typeof value.environmentId === 'string' && value.environmentId !== state.environmentId) { resetEnvironment(value.environmentId); persist(); }
      pendingImage = value.assetId ? { assetId: value.assetId } : value.sourceId ? { sourceId: value.sourceId } : { promptId: value.promptId, fileIndex: value.fileIndex };
      navigate('composer', 'video');
      if (host && state.environmentId && state.catalog) { const image = pendingImage; pendingImage = null; void importSource(image); }
      return true;
    },
  };
}
