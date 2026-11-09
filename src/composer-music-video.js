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
import { analyzeSong, monoSamples, nearestDownbeat } from './music-video-analysis.js';

const tr = (key, values) => t('composerMusicVideo.' + key, values);
const copy = value => JSON.parse(JSON.stringify(value));
const opaque = value => typeof value === 'string' && /^[\w-]{1,160}$/.test(value);
const activeStatuses = new Set(['queued', 'running', 'planning', 'generating', 'saving', 'assembling', 'stopping']);
const time = value => { const seconds = Math.max(0, Number(value) || 0); return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2,'0')}`; };
const seconds = value => Number(Number(value || 0).toFixed(2));
const MIN_CUT_SECONDS = 1;
export const safeMusicVideoUrl = value => typeof value === 'string' && /^\/api\/(?:music-video|comfy|gallery)\//.test(value) && !/[\\\u0000-\u001f]/.test(value) ? value : '';
const sceneRows = work => work?.plan?.scenes || [];
const executionScene = (work,id) => (work?.execution?.scenes || []).find(item => item.id === id || item.sceneId === id);
const takes = scene => scene?.candidates || scene?.takes || [];
const selectedTake = scene => takes(scene).find(item => [item.id,item.promptId].includes(scene?.selectedCandidateId) || item.id === scene?.selectedTakeId) || scene?.selected || null;
const mediaFile = item => (item?.files || []).find(file => safeMusicVideoUrl(file.url) && (file.mimeType?.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.filename || '')));
const videoUrl = item => safeMusicVideoUrl(item?.url || item?.file?.url || mediaFile(item)?.url);
const exportsOf = work => (work?.execution?.exports || work?.exports || []).filter(item=>item.status==='complete'&&!item.deletedAt);
const exportedAsset = item => item?.assetId || item?.asset?.id || item?.assetRegistration?.assetId || '';
const defaultPresentation = () => ({mode:'auto',act:'auto',gender:'auto',memberCount:4});
const validPresentation = value => value && typeof value==='object'&&!Array.isArray(value)
  && ['auto','performance','mixed','imagery'].includes(value.mode) && ['auto','solo','group'].includes(value.act)
  && ['auto','male','female','mixed'].includes(value.gender) && Number.isSafeInteger(value.memberCount)&&value.memberCount>=2&&value.memberCount<=20;
const validRecovery = value => value && opaque(value.workId) && Number.isSafeInteger(value.revision) && value.revision>0
  && typeof value.name==='string' && value.name.length<=160 && typeof value.concept==='string' && value.concept.length<=4000
  && value.settings && typeof value.settings==='object' && !Array.isArray(value.settings) && JSON.stringify(value.settings).length<=96000
  && (value.presentation===undefined||validPresentation(value.presentation))
  && Array.isArray(value.scenes) && value.scenes.length<=96 && value.scenes.every(row=>opaque(row.id)&&typeof row.title==='string'&&row.title.length<=160&&typeof row.prompt==='string'&&row.prompt.length<=16000);

// This workspace sequences existing single-video jobs. The song snapshot and
// final mux remain server-owned; authoring edits cannot replace the source song.
export function createMusicVideoComposer({ escapeHtml = workEscape, icon = () => '', toast = () => {}, navigate = () => {}, fetcher = (...args) => fetch(...args), storage, pollMs = 2000 } = {}) {
  if (storage === undefined) try { storage = globalThis.localStorage; } catch { storage = null; }
  const esc = escapeHtml;
  let remembered; try { remembered = JSON.parse(storage?.getItem('awiw.composer.music-video.v1') || 'null'); } catch {}
  const state = { work:null, works:[], openIds:Array.isArray(remembered?.openIds)?remembered.openIds.filter(opaque):[], activeId:opaque(remembered?.activeId)?remembered.activeId:'', recovery:validRecovery(remembered?.recovery)?copy(remembered.recovery):null, environments:[], catalog:null, ai:null, modelId:'', creationEnvironmentId:'', sceneId:'', exportId:'', preview:null, previewKey:'', loading:false, task:'', stopRequested:false, error:'', dirty:false, saving:false, saveError:'', conflict:false, sourceImage:null };
  let host, controller, timer, saveTimer, savePromise, cutDrag=null, cutKey='', analysisKey='', analysis=null, scenePress=false, scenePressTimer, epoch = 0, editVersion = 0, polling = false, songPicker, pickerTimer, pickerRequest, pickerRevision = 0, sourceQuery = '', sourceOffset = 0, sourceItems = [], sourceTotal = 0, sourceLoading = false, sourceError = '';
  let pendingAsset = '', pendingWork = '', sourceKey = '', settingsKey = '', scenesKey = '', previewKey = '', finalKey = '', playerKey = '';
  const aiSetup=createComposerAiSetup({fetcher,toast,onClose:async()=>{if(!host)return;const own=epoch,ai=await request('/api/music-video/status');if(own!==epoch||!host)return;state.ai=ai;paint();}});
  const busy = () => Boolean(state.task || activeStatuses.has(state.work?.execution?.status) || activeStatuses.has(state.work?.execution?.run?.status));
  const recipes = () => state.catalog?.recipes || [];
  const recipe = () => state.catalog?.recipes?.find(item => item.id === state.work?.settings?.recipeId);
  const settings = () => state.work?.settings || {};
  const presentation = () => ({...defaultPresentation(),...state.work?.presentation});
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
  const sceneReady = id => { const row = executionScene(state.work,id), take = selectedTake(row); return row?.status === 'complete' && Boolean(videoUrl(take) || videoUrl(row)); };
  const done = () => sceneRows(state.work).filter(row => sceneReady(row.id)).length;
  const allDone = () => sceneRows(state.work).length > 0 && done() === sceneRows(state.work).length;
  const ready = () => {
    const value=settings(),current=recipe(),profile=current?.samplingProfiles?.find(row=>row.id===value.samplingProfileId);
    const profileReady=!profile || profile.available!==false&&(!profile.fixedSteps||value.steps===profile.steps)&&(!profile.loraRequired||(value.loras||[]).some(row=>samplingLoraMatches(profile,row)&&profile.matchingLoras?.includes(row.name)&&row.strengthModel===1&&row.strengthClip===0&&row.phase==='both'));
    return Boolean(state.work&&current&&videoModelChoices(current,value).current.ready&&profileReady&&settingsWithinLimits()&&(value.mode!=='image'||value.sourceId)&&(value.mode!=='reference'||value.referenceSourceIds?.length));
  };
  const inputKey = () => JSON.stringify([state.work?.source?.revision,state.work?.source?.assetId,state.work?.concept,presentation(),settings()]);
  const request = async (path, body, {method, signal=controller?.signal} = {}) => {
    const response = await fetcher(path,{signal,method:method || (body === undefined ? 'GET' : 'POST'),headers:body === undefined?{}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body === undefined?{}:{body:JSON.stringify(body)})});
    const data = await response.json();
    if(!response.ok)throw Object.assign(new Error(data.error?.message || data.error || tr('error')),{status:response.status,code:data.error?.code});
    return data;
  };
  const workPath = suffix => '/api/music-video/works/' + encodeURIComponent(state.work.id) + (suffix || '');
  const button = (action,label,{disabled=false,value='',primary=false,ai=false}={}) => `<button type="button" class="button${primary?' primary':''}${ai?' cmv-ai':''}" data-cmv-action="${action}"${value?` data-value="${esc(value)}"`:''}${disabled?' disabled':''}>${esc(label)}</button>`;
  const iconButton = (action,label,name,disabled=false) => renderComposerIconButton({icon:name,label,disabled,attributes:`data-cmv-action="${action}"`,className:'composer-control-bare'});
  const workareaHeading = (title,kicker,attributes='') => `<div class="studio-workarea-heading"><span class="studio-kicker studio-workarea-kicker">${esc(kicker)}</span><h2 ${attributes}>${esc(tr(title))}</h2></div>`;
  const field = (key,label,value,type='number',attributes='') => `<label class="field"><span>${esc(label)}</span><input data-cmv-setting="${key}" type="${type}" value="${esc(value ?? '')}" ${attributes}></label>`;
  const persist = () => { try { storage?.setItem('awiw.composer.music-video.v1',JSON.stringify({openIds:state.openIds,activeId:state.activeId,...(state.recovery?{recovery:state.recovery}:{})})); } catch {} };
  function captureRecovery() {
    if(!state.work||!state.dirty)return;
    const work=state.work,prior=state.recovery;
    state.recovery={workId:work.id,revision:state.conflict&&prior?.workId===work.id?prior.revision:work.revision,name:work.name,concept:work.concept||'',presentation:copy(presentation()),settings:copy(work.settings),scenes:sceneRows(work).map(row=>({id:row.id,title:row.title||'',prompt:row.prompt||''}))};persist();
  }
  function recoverEdits() {
    const recovery=state.recovery,work=state.work;if(!work||recovery?.workId!==work.id)return;
    const sameRevision=work.revision===recovery.revision;
    work.name=recovery.name;work.concept=recovery.concept;work.presentation=copy(recovery.presentation||defaultPresentation());work.settings=copy(recovery.settings);
    for(const row of recovery.scenes){const scene=sceneRows(work).find(scene=>scene.id===row.id);if(scene){scene.title=row.title;scene.prompt=row.prompt;}}
    state.dirty=true;state.conflict=!sameRevision;state.saveError=sameRevision?'':tr('stale');editVersion++;
    if(sameRevision){toast(tr('recoveredEdits'));clearTimeout(saveTimer);saveTimer=setTimeout(()=>void flush().catch(()=>{}),500);}else state.error=tr('stale');
    captureRecovery();
  }
  const updateWorkList = work => { const row = {id:work.id,name:work.name,updatedAt:work.updatedAt,source:work.source}; state.works = [row,...state.works.filter(item => item.id !== work.id)]; };
  function rememberWork(work) { state.work={...work,presentation:{...defaultPresentation(),...work.presentation}}; state.activeId=work.id;if(!state.openIds.includes(work.id))state.openIds.push(work.id);updateWorkList(work);persist(); }
  function resetView() { sourceKey=settingsKey=scenesKey=previewKey=finalKey=playerKey=cutKey=analysisKey=''; cutDrag=null; analysis=null; }
  function toolbar() {
    return renderComposerWorkbar({kind:'music-video',tabs:state.openIds.map(id=>state.works.find(item=>item.id===id)).filter(Boolean).map(item=>({id:item.id,title:item.name})),activeId:state.activeId,disabled:busy() || state.loading,
      newAttributes:'data-cmv-action="new"',openAttributes:'data-cmv-action="open"',tabAttributes:id=>`data-cmv-action="activate" data-value="${esc(id)}"`,closeAttributes:id=>`data-cmv-action="close-work" data-value="${esc(id)}"`,
      toolsHtml:state.work?iconButton('rename',tr('rename'),'action-rename',busy())+iconButton('flush',workText('save'),'save',state.saving):''});
  }
  // v2 workbench: the song and its scene cuts span the top, direction and
  // generation on the left, scenes in the centre, playback and saved films right.
  function markup() {
    return `<section class="cmv-workspace cmv-v2"><div data-cmv-toolbar></div><header class="studio-heading cmv-studio-heading"><div><h1>${esc(tr('title'))}</h1><span class="studio-kicker">${esc(tr('kicker'))}</span></div><p>${esc(tr('help'))}</p></header><div data-cmv-start></div><div class="cmv-scroll" hidden>`
      +`<section class="cmv-card cmv-timeline"><div class="cmv-source" data-cmv-source></div><div class="cmv-cuts" data-cmv-cuts hidden><div class="cmv-cut-ruler"><span>0:00</span><span class="cmv-muted" data-cmv-plan-count></span><span data-cmv-cut-total></span></div><div class="cmv-sections" data-cmv-sections></div><div class="cmv-cutbar" data-cmv-cutbar></div><div class="cmv-cut-foot"><p class="cmv-muted">${esc(tr('cutHelp'))}</p>${button('snap-cuts',tr('snapToBars'),{disabled:true})}</div></div></section>`
      +`<div class="cmv-columns"><aside class="cmv-column cmv-context"><section class="cmv-card studio-workarea-card">${workareaHeading('concept',tr('studioDirectionKicker'))}<label class="field"><span class="sr-only">${esc(tr('concept'))}</span><textarea data-cmv-concept rows="3" maxlength="4000" placeholder="${esc(tr('conceptPlaceholder'))}"></textarea></label><p class="cmv-muted">${esc(tr('conceptHelp'))}</p><label class="field"><span>${esc(tr('aiModel'))}</span><select data-cmv-ai-model></select></label><div class="cmv-actions">${button('plan',tr('writePlan'),{ai:true})}${button('ai-setup',tr('aiSetup'))}</div></section><section class="cmv-card"><div class="cmv-heading"><h2>${esc(tr('generation'))}</h2>${iconButton('refresh',tr('refresh'),'action-refresh')}</div><div data-cmv-settings></div></section></aside>`
      +`<section class="cmv-column cmv-author"><section class="cmv-card cmv-preview-plan" data-cmv-plan-preview hidden></section><section class="cmv-card"><div class="cmv-heading"><h2>${esc(tr('plan'))}</h2></div><p class="cmv-muted">${esc(tr('planHelp'))}</p><div class="cmv-scenes" data-cmv-scenes></div></section></section>`
      +`<aside class="cmv-column cmv-output"><section class="cmv-card cmv-result studio-workarea-card"><div class="cmv-heading">${workareaHeading('result',t('composerMusic.studioOutputKicker'),'data-cmv-result-title')}<span class="cmv-muted" data-cmv-result-status></span></div><div class="cmv-player" data-cmv-player></div><p class="cmv-muted" data-cmv-player-help></p><div class="cmv-actions" data-cmv-result-actions></div><p class="cmv-error" data-cmv-play-error role="alert" hidden></p></section><section class="cmv-card"><h2>${esc(tr('final'))}</h2><p class="cmv-muted">${esc(tr('saveHelp'))}</p><div class="cmv-final-list" data-cmv-finals></div><p class="cmv-save-status" data-cmv-save-status role="status"></p>${button('flush',tr('retrySave'))}</section></aside></div></div><p class="cmv-error" data-cmv-error role="alert" hidden></p>${renderComposerExecution({label:tr('generate'),actions:button('stop',tr('stop'))+button('save-film',tr('save'))+button('generate',tr('generate'),{primary:true})})}<div data-cmv-dialogs></div></section>`;
  }
  function paintSource() {
    const source=state.work.source,key=JSON.stringify(source);if(key===sourceKey)return;sourceKey=key;
    const url=safeMusicVideoUrl(source.url);
    host.querySelector('[data-cmv-source]').innerHTML=`<div class="cmv-source-head"><span class="cmv-source-icon">${icon('music')}</span><div class="cmv-source-meta"><span class="studio-kicker">${esc(tr('song'))}</span><strong class="cmv-source-name">${esc(source.name || source.filename || source.assetId)}</strong><span class="cmv-muted"><span>${esc(time(source.duration))}${source.settings?.recipeId?` · ${esc(source.settings.recipeId)}`:''}</span> <span data-cmv-bpm></span></span></div></div>${url?`<audio controls preload="metadata" src="${esc(url)}"></audio>`:`<p class="cmv-error">${esc(tr('sourceUnavailable'))}</p>`}<div class="cmv-source-tools">${iconButton('song-asset',tr('openSong'),'action-open-library')}</div><details class="cmv-source-details"><summary>${esc(tr('sourceDetails'))}</summary><p class="cmv-muted">${esc(tr('sourceHelp'))}</p><div class="cmv-recorded"><div><strong>${esc(tr('style'))}</strong><p>${esc(source.style || tr('noStyle'))}</p></div><div><strong>${esc(tr('lyrics'))}</strong><p>${esc(source.lyrics || tr('instrumental'))}</p></div></div></details>`;
  }
  function presentationMarkup() {
    const select=(key,label,values)=>`<label class="field"><span>${esc(tr(label))}</span><select data-cmv-presentation="${key}">${values.map(value=>`<option value="${value}">${esc(tr(key+'_'+value))}</option>`).join('')}</select></label>`;
    return `<div class="cmv-presentation">${select('mode','videoTreatment',['auto','performance','mixed','imagery'])}<div class="cmv-two" data-cmv-performer-options>${select('act','performerAct',['auto','solo','group'])}${select('gender','performerGender',['auto','male','female','mixed'])}<label class="field" data-cmv-member-count><span>${esc(tr('memberCount'))}</span><input type="number" data-cmv-presentation="memberCount" min="2" max="20" step="1" required></label><p class="cmv-muted" data-cmv-solo-count>${esc(tr('soloCount'))}</p></div><p class="cmv-muted">${esc(tr('presentationHelp'))}</p></div>`;
  }
  function paintPresentation() {
    const value=presentation();
    for(const node of host.querySelectorAll('[data-cmv-presentation]')){const key=node.dataset.cmvPresentation;if(node!==host.ownerDocument.activeElement&&String(node.value)!==String(value[key]))node.value=value[key];}
    host.querySelector('[data-cmv-performer-options]').hidden=value.mode==='imagery';
    host.querySelector('[data-cmv-member-count]').hidden=value.act!=='group';
    host.querySelector('[data-cmv-solo-count]').hidden=value.act!=='solo';
  }
  function settingsMarkup() {
    const value=settings(), current=recipe(),available=recipes(),profiles=current?.samplingProfiles || [], limits=videoFrameLimits(current,value), target=seconds((value.frames || 1)/(value.fps || 24));
    const selectedProfile=profiles.find(item=>item.id===value.samplingProfileId);
    const modes=(current?.modes || ['text']).filter(mode=>['text','image','reference'].includes(mode));
    const imageNeeded=value.mode==='image'||value.mode==='reference';
    const refs=value.mode==='reference'?value.referenceSourceIds || []:[value.sourceId].filter(Boolean);
    const option=(id,name,selected)=>`<option value="${esc(id)}"${id===selected?' selected':''}>${esc(name)}</option>`;
    const nativeRange=(key,{forceReadOnly=false}={})=>{
      const range=current?.limits?.[key]||{},step=Number.isFinite(range.step)?range.step:key==='cfg'?'any':1;
      return `${Number.isFinite(range.min)?`min="${range.min}" `:''}${Number.isFinite(range.max)?`max="${range.max}" `:''}step="${step}" required${forceReadOnly||Number.isFinite(range.min)&&range.min===range.max?' readonly':''}`;
    };
    const imageMarkup=imageNeeded?`<div class="cmv-actions">${button('image',tr('chooseImage'))}${refs.length?button('remove-image',tr('removeImage')):''}</div>${refs.length?`<div class="cmv-image-strip">${refs.filter(opaque).map(id=>`<img loading="lazy" src="/api/comfy/environments/${encodeURIComponent(state.work.environmentId)}/video/sources/${encodeURIComponent(id)}/file" alt="${esc(tr('mode_'+value.mode))}">`).join('')}</div>`:''}<p class="cmv-muted">${esc(tr('imageCount',{count:refs.length}))}</p><p class="cmv-muted">${esc(tr('imageHelp'))}</p>`:'';
    return `<div class="field"><span>${esc(tr('environment'))}</span><strong>${esc(state.environments.find(row=>row.id===state.work.environmentId)?.name||state.work.environmentId)}</strong></div>
      <p class="cmv-muted">${esc(tr('environmentHelp'))}</p>
      <label class="field"><span>${esc(tr('model'))}</span><select data-cmv-recipe>${!value.recipeId?option('',tr('model'),''):''}${available.map(row=>option(row.id,row.name || row.id,value.recipeId)).join('')}${value.recipeId&&!available.some(row=>row.id===value.recipeId)?option(value.recipeId,value.recipeId,value.recipeId):''}</select></label>
      ${profiles.length?`<label class="field"><span>${esc(tr('profile'))}</span><select data-cmv-profile>${profiles.map(row=>`<option value="${esc(row.id)}"${row.id===value.samplingProfileId?' selected':''}${row.available===false?' disabled':''}>${esc(row.name || row.id)}</option>`).join('')}</select></label>`:''}
      ${modes.length>1?`<label class="field"><span>${esc(tr('inputMode'))}</span><select data-cmv-setting="mode">${modes.map(mode=>option(mode,tr('mode_'+mode),value.mode)).join('')}</select></label>`:''}
      ${imageMarkup}${imageNeeded&&!refs.length?`<p class="cmv-muted">${esc(tr(value.mode==='reference'?'referenceNeeded':'startImageNeeded'))}</p>`:!ready()?`<p class="cmv-muted">${esc(tr('missingModel'))}</p>`:''}
      <div class="cmv-actions">${button('hub',tr('findModels'))}</div>
      ${field('sceneSeconds',tr('sceneSeconds'),target,'number',`min="${limits?seconds(limits.min/value.fps):.1}" max="${limits?seconds(limits.max/value.fps):60}" step="0.01" required`)}
      <p class="cmv-muted">${esc(tr('sceneHelp'))}</p>
      <details><summary>${esc(tr('settings'))}</summary><div class="cmv-two">
        ${field('width',tr('width'),value.width,'number',nativeRange('width'))}
        ${field('height',tr('height'),value.height,'number',nativeRange('height'))}
        ${field('fps',tr('fps'),value.fps,'number',nativeRange('fps'))}
        ${field('steps',tr('steps'),value.steps,'number',nativeRange('steps',{forceReadOnly:selectedProfile?.fixedSteps}))}
        ${field('cfg',tr('cfg'),value.cfg,'number',nativeRange('cfg'))}
      </div><p class="cmv-muted">${esc(tr('randomSeeds'))}</p>
      <label class="field"><span>${esc(tr('memoryMode'))}</span><select data-cmv-setting="memoryMode">${['balanced','conservative'].map(mode=>option(mode,tr(mode),value.memoryMode)).join('')}</select></label>
      ${field('outputFolder',tr('sceneOutputFolder'),value.output?.folder || 'AWIW/MusicVideo','text','maxlength="180"')}</details>`;
  }
  function paintSettings() {
    // A just-changed select (model, profile, input) must show its dependent
    // fields at once; text fields being typed into keep their node instead.
    const key=JSON.stringify([state.work.environmentId,settings(),state.catalog,state.environments]),slot=host.querySelector('[data-cmv-settings]'),active=host.ownerDocument.activeElement,inside=slot.contains(active);
    if(key===settingsKey||inside&&active.tagName!=='SELECT')return;
    const focus=inside?['data-cmv-recipe','data-cmv-profile','data-cmv-setting'].find(name=>active.hasAttribute(name)):null,focusValue=focus?active.getAttribute(focus):null;
    const open=slot.querySelector('details')?.open;slot.innerHTML=settingsMarkup();if(open)slot.querySelector('details').open=true;settingsKey=key;
    if(focus)[...slot.querySelectorAll(`[${focus}]`)].find(node=>node.getAttribute(focus)===focusValue)?.focus({preventScroll:true});
  }
  function sceneMarkup(row,index,preview=false) {
    const execution=executionScene(state.work,row.id),take=selectedTake(execution),status=execution?.status || take?.status || 'pending';
    return `<article class="cmv-scene${row.id===state.sceneId?' is-selected':''}" data-cmv-scene="${esc(row.id)}"><button type="button" class="cmv-scene-select" data-cmv-action="select-scene" data-value="${esc(row.id)}"${preview?' disabled':''}><strong>${esc(row.title || tr('scene',{number:index+1}))}</strong>${preview?'':`<small>${esc(tr(status==='stale'?'sceneNeedsGeneration':status))}</small>`}</button><div class="cmv-timing-row"><p class="cmv-timing" data-cmv-scene-timing="${esc(row.id)}">${esc(tr('sceneTiming',{start:time(row.start),end:time(row.end),duration:seconds(row.duration || row.end-row.start)}))}</p>${preview?'':`<label class="cmv-length"><span>${esc(tr('sceneLength'))}</span><input type="number" data-cmv-scene-length="${esc(row.id)}" min="${MIN_CUT_SECONDS}" step="0.1" value="${seconds(row.duration || row.end-row.start)}"${sceneRows(state.work).length<2?' disabled':''}><span>${esc(tr('secondsUnit'))}</span></label>`}</div>${preview?`<p class="cmv-scene-prompt">${esc(row.prompt)}</p>`:`<details><summary>${esc(tr('scenePrompt'))}</summary><label class="field"><span>${esc(tr('sceneTitle'))}</span><input data-cmv-scene-title="${esc(row.id)}" maxlength="160" value="${esc(row.title)}"></label><label class="field"><span class="sr-only">${esc(tr('scenePrompt'))}</span><textarea data-cmv-scene-prompt="${esc(row.id)}" rows="4" maxlength="16000">${esc(row.prompt)}</textarea></label>${Number.isSafeInteger(take?.settings?.seed)?`<p class="cmv-muted">${esc(tr('usedSeed',{seed:take.settings.seed}))}</p>`:''}</details><label class="field cmv-kind"><span>${esc(tr('sceneKind'))}</span><select data-cmv-scene-kind="${esc(row.id)}"${busy()?' disabled':''}>${['auto','performance','imagery'].map(kind=>`<option value="${kind}"${(row.kind||'auto')===kind?' selected':''}>${esc(tr('kind_'+kind))}</option>`).join('')}</select></label><label class="cmv-lipsync"><input type="checkbox" data-cmv-scene-lipsync="${esc(row.id)}"${row.lipSync?' checked':''}${busy()||!recipe()?.supportsGuideAudio?' disabled':''}><span>${esc(tr('lipSync'))}</span><small class="cmv-muted">${esc(tr(recipe()?.supportsGuideAudio?'lipSyncHelp':'lipSyncUnavailable'))}</small></label><div class="cmv-actions">${button('regenerate',tr('regenerate'),{value:row.id,disabled:busy()||!ready()||!formValid()||state.work.planStale})}${button('split-scene',tr('splitScene'),{value:row.id,disabled:busy()||row.end-row.start<MIN_CUT_SECONDS*2})}${index<sceneRows(state.work).length-1?button('merge-scene',tr('mergeNext'),{value:row.id,disabled:busy()}):''}</div>${execution?.error||take?.error?`<p class="cmv-error">${esc(execution.error?.message || execution.error || take.error?.message || take.error)}</p>`:''}`}</article>`;
  }
  const frameSeconds = () => 1 / (Number(settings().fps) > 0 ? Number(settings().fps) : 24);
  // Moving a cut changes only its two neighbours. The song end stays fixed;
  // the server snaps to whole frames and decides which takes must regenerate.
  function setCut(index,end) {
    const rows=sceneRows(state.work),left=rows[index],right=rows[index+1];if(!left||!right)return false;
    const step=frameSeconds(),limits=videoFrameLimits(recipe(),settings()),longest=limits?.max?limits.max/(Number(settings().fps)||24):Infinity;
    const low=Math.max(left.start+MIN_CUT_SECONDS,right.end-longest),high=Math.min(right.end-MIN_CUT_SECONDS,left.start+longest);if(high<low)return false;
    const value=Math.min(high,Math.max(low,Math.round(end/step)*step));if(Math.abs(value-left.end)<1e-9)return false;
    left.end=value;left.duration=value-left.start;right.start=value;right.duration=right.end-value;return true;
  }
  function commitCuts() {state.timingDirty=true;scenesKey='';edited();}
  function paintCutPositions() {
    const slot=host.querySelector('[data-cmv-cutbar]'),rows=sceneRows(state.work),total=state.work.source.duration||rows.at(-1)?.end||1;
    for(const node of slot.querySelectorAll('[data-cmv-cut-seg]')){const row=rows[+node.dataset.cmvCutSeg];if(!row)continue;node.style.left=(row.start/total*100)+'%';node.style.width=((row.end-row.start)/total*100)+'%';node.title=tr('sceneTiming',{start:time(row.start),end:time(row.end),duration:seconds(row.end-row.start)});}
    for(const node of slot.querySelectorAll('[data-cmv-cut]')){const row=rows[+node.dataset.cmvCut];if(!row)continue;node.style.left=(row.end/total*100)+'%';node.setAttribute('aria-valuenow',String(seconds(row.end)));node.setAttribute('aria-valuetext',time(row.end));}
    const byId=new Map(rows.map(row=>[row.id,row]));
    for(const label of host.querySelectorAll('[data-cmv-scenes] [data-cmv-scene-timing]')){const row=byId.get(label.dataset.cmvSceneTiming);if(row)label.textContent=tr('sceneTiming',{start:time(row.start),end:time(row.end),duration:seconds(row.end-row.start)});}
    for(const field of host.querySelectorAll('[data-cmv-scene-length]')){const row=byId.get(field.dataset.cmvSceneLength);if(row&&field!==host.ownerDocument.activeElement)field.value=String(seconds(row.end-row.start));}
  }
  // The song's beat grid is estimated once per recording revision in the
  // browser. It only guides cuts; the server still owns every scene timing.
  function analyzeSource() {
    const source=state.work.source,url=safeMusicVideoUrl(source.url),key=source.revision||url,win=host.ownerDocument.defaultView;
    if(!url||key===analysisKey)return;analysisKey=key;analysis=null;const Context=win.OfflineAudioContext||win.webkitOfflineAudioContext;if(!Context)return;
    void (async()=>{try{const bytes=await (await fetcher(url)).arrayBuffer(),audio=await new Context(1,22050,22050).decodeAudioData(bytes);
      const result=analyzeSong(monoSamples(Array.from({length:audio.numberOfChannels},(_,index)=>audio.getChannelData(index))),audio.sampleRate,{bpmHint:Number(source.settings?.bpm)||undefined,duration:source.duration});
      if(analysisKey!==key||!host)return;analysis=result;cutKey='';paint();}catch{/* Without an estimate, cuts move freely. */}})();
  }
  function snapCuts() {
    if(!analysis)return;const rows=sceneRows(state.work);let changed=false;
    for(let index=0;index<rows.length-1;index++){const target=nearestDownbeat(analysis,rows[index].end);if(target!==null&&setCut(index,target))changed=true;}
    if(changed){paintCutPositions();commitCuts();}
  }
  function paintCuts() {
    const rows=sceneRows(state.work),wrap=host.querySelector('[data-cmv-cuts]'),slot=host.querySelector('[data-cmv-cutbar]');wrap.hidden=!rows.length;if(!rows.length)return;
    host.querySelector('[data-cmv-cut-total]').textContent=time(state.work.source.duration);
    const key=JSON.stringify([rows.map(row=>row.id+(row.kind||'')),state.sceneId,busy(),presentation().mode,analysis?.bpm,analysis?.downbeats.length]);
    const bpm=host.querySelector('[data-cmv-bpm]');if(bpm)bpm.textContent=analysis?'· '+tr('analysisBpm',{bpm:Math.round(analysis.bpm*10)/10}):'';
    const snap=host.querySelector('[data-cmv-action="snap-cuts"]');if(snap)snap.disabled=!analysis||busy()||rows.length<2;
    if(key!==cutKey&&!cutDrag){cutKey=key;const locked=busy()||rows.length<2;
      const mode=presentation().mode,kind=index=>rows[index]?.kind||(mode==='mixed'?(index%2?'imagery':'performance'):mode);slot.innerHTML=rows.map((row,index)=>`<button type="button" class="cmv-cut-seg${row.id===state.sceneId?' is-selected':''}" data-scene-kind="${esc(kind(index))}" data-cmv-cut-seg="${index}" data-cmv-action="select-scene" data-value="${esc(row.id)}"><span>${index+1}</span></button>`).join('')
        +(analysis?analysis.downbeats.map(at=>`<i class="cmv-bar-tick" style="left:${at/(state.work.source.duration||1)*100}%"></i>`).join(''):'')
        +rows.slice(0,-1).map((row,index)=>`<span class="cmv-cut-handle" role="slider" tabindex="${locked?-1:0}" data-cmv-cut="${index}" aria-label="${esc(tr('cutHandle',{left:index+1,right:index+2}))}" aria-valuemin="0" aria-valuemax="${seconds(state.work.source.duration)}"${locked?' aria-disabled="true"':''}></span>`).join('');}
    const strip=host.querySelector('[data-cmv-sections]'),total=state.work.source.duration||1,sections=analysis?.sections||[],skey=JSON.stringify(sections);
    if(strip.dataset.key!==skey){strip.dataset.key=skey;strip.hidden=!sections.length;strip.innerHTML=sections.map(row=>`<span data-energy="${esc(row.kind)}" style="left:${row.start/total*100}%;width:${(row.end-row.start)/total*100}%" title="${esc(tr('energy_'+row.kind)+' · '+time(row.start)+'–'+time(row.end))}">${esc(tr('energy_'+row.kind))}</span>`).join('');}
    paintCutPositions();
  }
  function paintScenes() {
    paintCuts();
    const rows=sceneRows(state.work),slot=host.querySelector('[data-cmv-scenes]'),key=JSON.stringify([rows,state.work.execution?.scenes,state.sceneId,busy(),ready(),formValid(),state.work.planStale]);
    const active=host.ownerDocument.activeElement,editing=slot.contains(active)&&active.matches('input,textarea');
    if(key!==scenesKey&&!editing&&!scenePress){
      const expanded=new Set([...slot.querySelectorAll('.cmv-scene details[open]')].map(node=>node.closest('[data-cmv-scene]').dataset.cmvScene)),scroll=slot.parentElement.parentElement.scrollTop;
      const focus=slot.contains(active)&&active.matches('[data-cmv-action]')?{action:active.dataset.cmvAction,value:active.dataset.value}:null;
      slot.innerHTML=rows.length?rows.map((row,index)=>sceneMarkup(row,index)).join(''):`<p class="cmv-muted">${esc(tr('planEmpty'))}</p>`;
      for(const node of slot.querySelectorAll('[data-cmv-scene]'))if(expanded.has(node.dataset.cmvScene))node.querySelector('details').open=true;
      if(focus){const replacement=[...slot.querySelectorAll('[data-cmv-action]')].find(node=>node.dataset.cmvAction===focus.action&&node.dataset.value===focus.value);if(replacement&&!replacement.disabled)replacement.focus({preventScroll:true});}
      slot.parentElement.parentElement.scrollTop=scroll;scenesKey=key;
    }
    // Editing preserves the actual input node and selection. Execution state is
    // independent of those fields and must keep updating while focus stays here.
    for(const node of slot.querySelectorAll('[data-cmv-scene]')){
      const execution=executionScene(state.work,node.dataset.cmvScene),status=execution?.status||selectedTake(execution)?.status||'pending',badge=node.querySelector('.cmv-scene-select small');
      const label=tr(status==='stale'?'sceneNeedsGeneration':status);if(badge&&badge.textContent!==label)badge.textContent=label;
      const regenerate=node.querySelector('[data-cmv-action=regenerate]');if(regenerate)regenerate.disabled=busy()||!ready()||!formValid()||Boolean(state.work.planStale);
    }
    host.querySelector('[data-cmv-plan-count]').textContent=rows.length?tr('sceneCount',{count:rows.length,duration:time(state.work.source.duration)}):'';
    const preview=host.querySelector('[data-cmv-plan-preview]'),changed=Boolean(state.preview&&state.previewKey!==inputKey()),pkey=JSON.stringify([state.preview,changed,busy()]);preview.hidden=!state.preview;
    if(state.preview&&pkey!==previewKey){previewKey=pkey;preview.innerHTML=`<h2>${esc(tr('preview'))}</h2><p class="cmv-muted">${esc(tr('previewHelp'))}</p>${changed?`<p class="cmv-error">${esc(tr('changed'))}</p>`:''}<div class="cmv-scenes">${state.preview.scenes.map((row,index)=>sceneMarkup(row,index,true)).join('')}</div><div class="cmv-actions">${button('apply-plan',tr('applyPlan'),{primary:true,disabled:changed||busy()})}${button('discard-plan',tr('discard'),{disabled:busy()})}</div>`;}
  }
  function paintResult() {
    const exports=exportsOf(state.work),final=exports.find(item=>item.id===state.exportId),row=executionScene(state.work,state.sceneId),take=selectedTake(row),selected=final || take || row,url=videoUrl(selected),key=JSON.stringify([url,Boolean(final),state.sceneId]);
    if(key!==playerKey){playerKey=key;host.querySelector('[data-cmv-player]').innerHTML=url?`<video controls preload="metadata" playsinline src="${esc(url)}"${final?'':' muted'}></video>`:`<p class="cmv-muted">${esc(tr('noScene'))}</p>`;host.querySelector('[data-cmv-play-error]').hidden=true;}
    host.querySelector('[data-cmv-result-title]').textContent=tr(final?'final':'result');
    host.querySelector('[data-cmv-result-status]').textContent=final?time(state.work.source.duration):state.sceneId?(sceneRows(state.work).find(item=>item.id===state.sceneId)?.title||''):'';
    host.querySelector('[data-cmv-player-help]').textContent=final?'':tr('previewAudio');
    const assetId=exportedAsset(final),actions=assetId?button('video-asset',tr('showVideo'),{value:assetId}):'';const actionSlot=host.querySelector('[data-cmv-result-actions]');if(actionSlot.innerHTML!==actions)actionSlot.innerHTML=actions;
    let location=host.querySelector('[data-cmv-save-location]');
    if(!location){location=host.ownerDocument.createElement('label');location.className='field';location.dataset.cmvSaveLocation='';location.innerHTML=`<span>${esc(tr('saveLocation'))}</span><input type="text" data-cmv-saved-path readonly>`;host.querySelector('[data-cmv-finals]').insertAdjacentElement('afterend',location);}
    const savedPath=typeof final?.outputPath==='string'?final.outputPath:'';location.hidden=!savedPath;const pathField=location.querySelector('input');pathField.value=savedPath;pathField.title=savedPath;
    const fkey=JSON.stringify([exports,state.exportId]);if(fkey!==finalKey){finalKey=fkey;host.querySelector('[data-cmv-finals]').innerHTML=exports.length?exports.map((item,index)=>`<button type="button" class="cmv-final-row${item.id===state.exportId?' is-selected':''}" data-cmv-action="select-export" data-value="${esc(item.id)}"><strong>${esc(item.name||item.filename||tr('final'))}</strong><small>${esc(item.createdAt?new Date(item.createdAt).toLocaleString():tr('take',{number:index+1}))}</small></button>`).join(''):`<p class="cmv-muted">${esc(tr('noFinal'))}</p>`;}
  }
  function paint() {
    if(!host)return;
    paintComposerWorkbar(host.querySelector('[data-cmv-toolbar]'),toolbar());
    const work=Boolean(state.work);host.querySelector('.cmv-scroll').hidden=!work;host.querySelector('[data-composer-execution]').hidden=!work;const start=host.querySelector('[data-cmv-start]');start.hidden=work;
    if(!work){const markup=renderComposerStart({kind:'music-video',title:tr('startTitle'),description:tr('startHelp'),openAttributes:'data-cmv-action="open"',openDisabled:state.loading,choices:[{icon:'music',label:tr('chooseSong'),description:tr('noSources'),attributes:'data-cmv-action="new"',disabled:state.loading}],toolsHtml:button('music',tr('music'))});if(start.innerHTML!==markup)start.innerHTML=markup;}
    const executionError=state.work?.execution?.error,shownError=state.error || executionError?.message || executionError || '',error=host.querySelector('[data-cmv-error]');error.hidden=!shownError;error.textContent=shownError;
    if(!work)return;
    paintSource();analyzeSource();paintPresentation();paintSettings();paintScenes();paintResult();
    const concept=host.querySelector('[data-cmv-concept]');if(concept!==host.ownerDocument.activeElement&&concept.value!==state.work.concept)concept.value=state.work.concept || '';
    const models=(state.ai?.models || []).filter(item=>item.installed===true&&item.provider!=='comfy'),chooser=host.querySelector('[data-cmv-ai-model]'),modelMarkup=`<option value="">${esc(tr('defaultAi'))}</option>`+models.map(item=>`<option value="${esc(item.id)}">${esc(item.name || item.id)}</option>`).join('');if(chooser.innerHTML!==modelMarkup)chooser.innerHTML=modelMarkup;chooser.value=state.modelId;chooser.disabled=busy();
    for(const control of host.querySelectorAll('[data-cmv-setting],[data-cmv-presentation],[data-cmv-recipe],[data-cmv-profile],[data-cmv-environment],[data-cmv-scene-title],[data-cmv-scene-prompt],[data-cmv-concept]'))control.disabled=busy();
    for(const control of host.querySelectorAll('[data-cmv-scene-length]'))control.disabled=busy()||sceneRows(state.work).length<2;
    const status=host.querySelector('[data-cmv-save-status]');status.textContent=state.saveError?`${tr('saveError')} ${state.saveError}`:state.saving||state.dirty?tr('savePending'):tr('savedWork');
    for(const control of host.querySelectorAll('[data-cmv-action=flush]'))control.hidden=!state.saveError&&control.closest('.cmv-card')!==null;
    const count=sceneRows(state.work).length,total=done(),isActive=busy(),phase=state.work.execution?.status || 'idle';
    const planning=state.task==='plan'||phase==='planning'||state.task==='produce'&&(!count||state.work.planStale),saving=state.task==='save'||['saving','assembling'].includes(phase),applying=state.task==='apply';
    const nativeActive=!planning&&(activeStatuses.has(phase)||['produce','generate','save','stop'].includes(state.task));
    const title=planning?tr('planning'):applying?tr('applying'):state.saving?tr('savePending'):state.task==='stop'||state.stopRequested?tr('stopping'):saving?tr('saving'):nativeActive?tr('generating'):phase==='saved'?tr('saved'):allDone()?tr('readyToSave'):tr('idle');
    const currentId=state.work.execution?.progress?.currentSceneId,currentScene=executionScene(state.work,currentId),native=currentScene?.progress,node=native?.node;
    const nodeSteps=Number.isFinite(node?.value)&&Number.isFinite(node?.max)&&node.max>0;
    const nativeFraction=Math.max(0,Math.min(1,nodeSteps?node.value/node.max:Number.isFinite(node?.percent)?node.percent/100:Number.isFinite(native?.percent)?native.percent/100:Number.isFinite(native?.value)&&native?.max>0?native.value/native.max:0));
    const nodeDetail=[node?.label||'',nodeSteps?`${node.value} / ${node.max}`:''].filter(Boolean).join(' · ');
    const detail=[!formValid()?tr('invalidSettings'):planning?tr('planningHelp'):count?tr('progress',{done:total,total:count}):tr(ready()?'planNeeded':'generationNotReady'),!planning?currentScene?.title||'':'',isActive&&!planning?nodeDetail:'',!planning&&state.work.planStale?tr('planStale'):''].filter(Boolean).join(' · ');
    paintComposerExecution(host,{state:shownError?'failed':planning||nativeActive?'running':allDone()?'complete':ready()?'ready':'blocked',active:planning||nativeActive,title,detail,value:planning?null:total+nativeFraction,max:planning?null:count,progressLabel:title});
    const setAction=(name,disabled,label,hidden=false)=>{for(const node of host.querySelectorAll(`[data-cmv-action="${name}"]`)){node.disabled=disabled;node.hidden=hidden;if(label)node.textContent=label;}};
    setAction('plan',isActive||state.loading||!ready()||!formValid(),tr(state.task==='plan'?'planning':'writePlan'));
    setAction('generate',isActive||state.loading||!ready()||!formValid()||state.conflict,tr(planning?'planning':applying?'applying':nativeActive&&!saving?'generating':'generate'));
    setAction('save-film',isActive||!allDone()||state.dirty||state.saving||state.conflict||!formValid(),tr(saving?'saving':'save'));
    setAction('stop',Boolean(state.task==='stop'||state.stopRequested),tr(state.task==='stop'||state.stopRequested?'stopping':planning?'stopPlanning':'stop'),!planning&&!nativeActive);
  }
  function edited() {editVersion++;state.dirty=true;state.error='';state.saveError='';captureRecovery();clearTimeout(saveTimer);saveTimer=setTimeout(()=>void flush().catch(()=>{}),500);paint();}
  async function flush() {
    clearTimeout(saveTimer);if(savePromise)return savePromise;if(!state.work||!state.dirty)return true;if(state.conflict)throw new Error(tr('stale'));
    const id=state.work.id;state.saving=true;paint();
    savePromise=(async()=>{while(state.dirty&&state.work?.id===id){const version=editVersion,value=state.work,payload={revision:value.revision,name:value.name,concept:value.concept || '',presentation:copy(presentation()),settings:copy(value.settings),...(value.executionBinding?{executionBinding:value.executionBinding}:{}),...(value.plan?{scenes:sceneRows(value).map(row=>({id:row.id,title:row.title,prompt:row.prompt,lipSync:row.lipSync===true,kind:row.kind||'auto'}))}:{}),...(value.plan&&state.timingDirty?{timing:sceneRows(value).map(row=>({id:row.id,end:row.end}))}:{})};let data;
      try{data=await request('/api/music-video/works/'+encodeURIComponent(id),payload,{signal:null});}catch(problem){if(state.timingDirty&&problem.status===400){state.timingDirty=false;state.dirty=false;try{const current=await request('/api/music-video/works/'+encodeURIComponent(id),undefined,{signal:null});if(state.work?.id===id)rememberWork(current.work||current);}catch{}scenesKey=cutKey='';toast(problem.message||tr('cutFailed'),{kind:'error'});return false;}state.saveError=problem.message;if(problem.status===409)state.conflict=true;captureRecovery();throw problem;}
      if(state.work?.id!==id)return false;const next=data.work||data;if(version===editVersion){state.dirty=false;state.timingDirty=false;if(state.recovery?.workId===id)state.recovery=null;rememberWork(next);}else{state.work={...next,name:state.work.name,concept:state.work.concept,presentation:state.work.presentation,settings:state.work.settings,executionBinding:state.work.executionBinding,plan:state.work.plan};updateWorkList(state.work);captureRecovery();}state.saveError='';}
      return true;})();
    try{return await savePromise;}finally{savePromise=null;state.saving=false;paint();}
  }
  function defaultSettings(catalog) {
    const fast=videoStartConfigurations(catalog).find(item=>item.settings.mode==='text'),fallback=(catalog?.recipes||[]).find(item=>item.modes?.includes('text')&&videoModelChoices(item,item.defaults).choices[0]?.ready)||(catalog?.recipes||[]).find(item=>item.modes?.includes('text'))||(catalog?.recipes||[])[0];
    const value=fast?copy(fast.settings):{...copy(fallback?.defaults||{}),recipeId:fallback?.id||'',mode:fallback?.modes?.includes('text')?'text':fallback?.modes?.[0]||'text'};
    return {...value,generateAudio:false,sourceId:value.sourceId||'',lastSourceId:'',output:{...value.output,format:'mp4',folder:'AWIW/MusicVideo',embedWorkflow:true}};
  }
  async function refreshEnvironment(id,{newWork=false}={}) {
    const catalog=await request(`/api/comfy/environments/${encodeURIComponent(id)}/video/catalog`);state.catalog=catalog;
    if(state.work&&newWork){state.work.settings=defaultSettings(catalog);state.work.environmentId=id;state.work.executionBinding=composerEnvironmentBinding(state.environments,id);edited();}
  }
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
    try{const data=await request('/api/music-video/works/'+encodeURIComponent(id));if(own!==epoch)return false;rememberWork(data.work||data);state.preview=null;state.previewKey='';state.dirty=false;state.saveError='';state.conflict=false;state.error='';state.sceneId=sceneRows(state.work)[0]?.id||'';state.exportId=exportsOf(state.work).at(-1)?.id||'';recoverEdits();resetView();try{await refreshEnvironment(state.work.environmentId);}catch(problem){state.catalog=null;state.error=problem.message;}return true;}
    finally{if(own===epoch){state.loading=false;paint();}}
  }
  async function createFromAsset(assetId,chosenEnvironmentId='') {
    if(!opaque(assetId))throw new Error(tr('error'));if(busy())throw new Error(tr('busy'));await flush();
    state.loading=true;paint();try{
      if(!state.environments.length){const data=await request('/api/comfy/environments');state.environments=data.items||[];}
      const binding=chosenEnvironmentId?{environmentId:chosenEnvironmentId,executionBinding:composerEnvironmentBinding(state.environments,chosenEnvironmentId)}:newComposerEnvironment(state.environments),source=await request('/api/music-video/sources/'+encodeURIComponent(assetId));
      let catalog=null;try{catalog=await request(`/api/comfy/environments/${encodeURIComponent(binding.environmentId)}/video/catalog`);}catch{}
      const record=source.source||source,value=await request('/api/music-video/works',{assetId,environmentId:binding.environmentId,...(binding.executionBinding?{executionBinding:binding.executionBinding}:{}),name:tr('newName',{name:record.name||record.filename||assetId}).slice(0,160),settings:defaultSettings(catalog),presentation:defaultPresentation(),concept:''});
      rememberWork(value.work||value);state.catalog=catalog;state.dirty=false;state.conflict=false;state.preview=null;state.sceneId='';state.exportId='';state.saveError='';state.error='';resetView();return true;
    }finally{state.loading=false;paint();}
  }
  async function plan() { if(!state.work||busy()||!ready())return;await flush();state.task='plan';state.stopRequested=false;state.error='';const key=inputKey(),id=state.work.id,revision=state.work.revision;paint();try{const result=await request(workPath('/plan'),{revision,preview:true,...(state.modelId?{modelId:state.modelId}:{})});if(state.work?.id!==id)return;state.work.revision=result.revision;const unchanged=key===inputKey();if(unchanged&&result.settings)state.work.settings=copy(result.settings);state.preview=result.plan;state.previewKey=unchanged?inputKey():key;previewKey='';}catch(problem){try{const result=await request(workPath());state.work.revision=(result.work||result).revision;}catch{}if(!state.stopRequested)throw problem;}finally{state.task='';state.stopRequested=false;paint();} }
  async function mutate(suffix,body={}) {await flush();const own=epoch,id=state.work.id;state.task=suffix.slice(1);state.error='';paint();try{const data=await request(workPath(suffix),{revision:state.work.revision,...body});if(own!==epoch)return;rememberWork(data.work||data);if(suffix==='/save')state.exportId=exportsOf(state.work).at(-1)?.id||'';scenesKey=finalKey='';}finally{if(state.work?.id===id)state.task='';if(own===epoch)paint();}}
  async function applyPlan() {if(!state.preview||state.previewKey!==inputKey()||busy())return;await flush();state.task='apply';paint();try{const data=await request(workPath(),{revision:state.work.revision,plan:state.preview});rememberWork(data.work||data);state.preview=null;state.previewKey='';state.sceneId=sceneRows(state.work)[0]?.id||'';state.exportId='';scenesKey=previewKey='';}finally{state.task='';paint();}}
  async function produce() {
    if(!state.work||busy()||!ready()||!formValid()||state.conflict)return;
    // A fresh optional preview is the visible authoring choice. Apply that
    // choice before producing; stale previews never replace current inputs.
    if(state.preview&&state.previewKey===inputKey())await applyPlan();
    await mutate('/produce',state.modelId?{modelId:state.modelId}:{});
    state.preview=null;state.previewKey='';previewKey='';paint();
  }
  async function poll() {
    if(!host||polling||!state.work||state.dirty||state.saving||state.task||!busy())return;polling=true;const own=epoch,id=state.work.id,version=editVersion;
    try{const data=await request('/api/music-video/works/'+encodeURIComponent(id));if(own===epoch&&state.work?.id===id&&version===editVersion&&!state.dirty){const prior=exportsOf(state.work).at(-1)?.id;rememberWork(data.work||data);const latest=exportsOf(state.work).at(-1);if(latest&&latest.id!==prior)state.exportId=latest.id;paint();}}catch(problem){if(own===epoch&&problem.name!=='AbortError'){state.error=problem.message;paint();}}finally{polling=false;}
  }
  function closeDialog(dialog) {if(dialog){try{dialog.close();}catch{}dialog.remove();}}
  async function showWorks() {
    await flush();const data=await request('/api/music-video/works');state.works=(data.items||[]).filter(item=>!item.deletedAt);paint();const dialog=host.ownerDocument.createElement('dialog');dialog.className='composer-work-dialog composer-saved-work-dialog';dialog.innerHTML=`<header class="cmv-heading"><h2>${esc(tr('open'))}</h2>${button('close-dialog',tr('close'))}</header><div class="composer-work-dialog-list">${state.works.length?state.works.map(item=>renderSavedWorkRow({id:item.id,title:item.name,date:new Date(item.updatedAt).toLocaleString(),detail:time(item.source?.duration),openAttributes:`data-cmv-action="choose-work" data-value="${esc(item.id)}"`})).join(''):`<p>${esc(tr('noWorks'))}</p>`}</div>`;host.querySelector('[data-cmv-dialogs]').append(dialog);dialog.showModal();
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
  function rename() {const dialog=host.ownerDocument.createElement('dialog');dialog.className='composer-work-dialog';dialog.innerHTML=`<form><header><h2>${esc(tr('rename'))}</h2></header><label class="field"><span>${esc(tr('name'))}</span><input name="name" maxlength="160" required value="${esc(state.work.name)}"></label><footer>${button('close-dialog',tr('close'))}<button type="submit" class="button primary">${esc(tr('confirm'))}</button></footer></form>`;dialog.addEventListener('submit',event=>{event.preventDefault();state.work.name=dialog.querySelector('input').value.trim();edited();closeDialog(dialog);void flush().catch(report);});host.querySelector('[data-cmv-dialogs]').append(dialog);dialog.showModal();}
  function report(problem) {if(problem.name==='AbortError')return;state.error=problem.message||tr('error');paint();toast(state.error,{kind:'error'});}
  const imagePicker=createImageEditSourcePicker({escapeHtml:esc,icon,fetcher,assetsOnly:true,onChoose:async value=>{if(!state.work||busy())throw new Error(tr('busy'));const id=state.work.id,environment=state.work.environmentId,data=await request(`/api/comfy/environments/${encodeURIComponent(environment)}/video/sources`,{assetId:value.assetId});if(state.work?.id!==id||state.work.environmentId!==environment)throw new Error(tr('busy'));const source=data.source||data;if(settings().mode==='reference')state.work.settings.referenceSourceIds=[...(settings().referenceSourceIds||[]),source.id].slice(0,9);else state.work.settings.sourceId=source.id;state.sourceImage=source;if(state.work.plan)state.work.planStale=true;edited();return true;}});
  async function action(name,value,element) {
    if(['close-dialog','close-song-picker'].includes(name)){if(name==='close-song-picker')closeSongPicker();else closeDialog(element.closest('dialog'));return;}
    if(name==='new'){await flush();chooseSong();return;}
    if(name==='open'){await showWorks();return;}
    if(name==='choose-song'){await createFromAsset(value,state.creationEnvironmentId);closeSongPicker();return;}
    if(name==='song-next'||name==='song-previous'){sourceOffset=Math.max(0,sourceOffset+(name==='song-next'?24:-24));await loadSongs();return;}
    if(name==='activate'||name==='choose-work'){if(await activate(value))closeDialog(element.closest('dialog'));return;}
    if(name==='close-work'){if(busy())return;await flush();state.openIds=state.openIds.filter(id=>id!==value);if(value===state.activeId){state.work=null;state.activeId='';state.preview=null;const next=state.openIds.at(-1);if(next)await activate(next);}persist();paint();return;}
    if(name==='music'){navigate('composer','music');return;}
    if(name==='ai-setup'){aiSetup.open();return;}
    if(name==='refresh'){await refresh();return;}
    if(!state.work)return;
    if(name==='flush'){await flush();return;}
    if(name==='rename'){rename();return;}
    if(name==='song-asset'){navigate('assets','music?asset='+encodeURIComponent(state.work.source.assetId));return;}
    if(name==='video-asset'){navigate('assets','videos?asset='+encodeURIComponent(value));return;}
    if(name==='hub'){navigate('comfy',modelHubTarget({environmentId:state.work.environmentId,bundleId:settings().recipeId,returnTo:'director/music-video'}));return;}
    if(name==='plan'){await plan();return;}
    if(name==='apply-plan'){await applyPlan();return;}
    if(name==='discard-plan'){state.preview=null;state.previewKey='';paint();return;}
    if(name==='generate'){await produce();return;}
    if(name==='regenerate'){await mutate('/generate',{sceneIds:[value],autoSave:false});state.sceneId=value;state.exportId='';paint();return;}
    if(name==='stop'){
      if(state.task==='plan'){state.stopRequested=true;paint();try{const result=await request(workPath('/stop'),{revision:state.work.revision});rememberWork(result.work||result);}catch(problem){state.stopRequested=false;throw problem;}finally{paint();}}
      else await mutate('/stop');return;
    }
    if(name==='save-film'){await mutate('/save');return;}
    if(name==='select-scene'){state.sceneId=value;state.exportId='';paint();return;}
    if(name==='snap-cuts'){if(!busy())snapCuts();return;}
    if(name==='split-scene'||name==='merge-scene'){
      const row=sceneRows(state.work).find(item=>item.id===value);if(!row||busy())return;await flush();const id=state.work.id;state.task='scene-edit';paint();
      try{const body=name==='split-scene'?{split:{id:row.id,at:row.start+(row.end-row.start)/2}}:{merge:{id:row.id}};const data=await request(workPath(),{revision:state.work.revision,...body});if(state.work?.id!==id)return;rememberWork(data.work||data);scenesKey=cutKey='';}
      finally{if(state.work?.id===id)state.task='';paint();}return;}
    if(name==='select-export'){state.exportId=value;paint();return;}
    if(name==='image'){imagePicker.openAssets();return;}
    if(name==='remove-image'){state.work.settings.sourceId='';state.work.settings.referenceSourceIds=[];state.sourceImage=null;if(state.work.plan)state.work.planStale=true;edited();}
  }
  function input(event) {
    const node=event.target;if(node.matches('[data-cmv-song-query]')){sourceQuery=node.value;sourceOffset=0;clearTimeout(pickerTimer);pickerTimer=setTimeout(()=>void loadSongs(),180);return;}
    if(!state.work||busy())return;
    if(node.matches('[data-cmv-concept]')){state.work.concept=node.value;if(state.work.plan)state.work.planStale=true;edited();return;}
    if(node.matches('[data-cmv-presentation]')){
      if(!node.checkValidity()){paint();return;}
      const key=node.dataset.cmvPresentation,value=node.type==='number'?node.valueAsNumber:node.value;
      state.work.presentation={...presentation(),[key]:value};if(state.work.plan)state.work.planStale=true;edited();return;
    }
    if(node.matches('[data-cmv-scene-length]')){const rows=sceneRows(state.work),index=rows.findIndex(row=>row.id===node.dataset.cmvSceneLength),value=node.valueAsNumber;if(index<0||!Number.isFinite(value)||value<MIN_CUT_SECONDS)return;
      const row=rows[index],changed=index<rows.length-1?setCut(index,row.start+value):setCut(index-1,row.end-value);if(changed){paintCutPositions();commitCuts();}return;}
    if(node.matches('[data-cmv-scene-title],[data-cmv-scene-prompt]')){const id=node.dataset.cmvSceneTitle||node.dataset.cmvScenePrompt,row=sceneRows(state.work).find(item=>item.id===id);if(row){row[node.dataset.cmvSceneTitle?'title':'prompt']=node.value;edited();}return;}
    if(node.matches('[data-cmv-setting]')){
      if(!node.checkValidity()){paint();return;}const key=node.dataset.cmvSetting,value=node.type==='number'?node.valueAsNumber:node.value;if(node.type==='number'&&!Number.isFinite(value))return;
      if(key==='sceneSeconds'){const limits=videoFrameLimits(recipe(),settings());state.work.settings.frames=requestedVideoFrameCount(value,settings().fps,{frameStep:limits?.step||8,frameOffset:limits?.offset??1});}
      else if(key==='outputFolder')state.work.settings.output={...settings().output,folder:value};
      else {if(key==='fps'){const duration=settings().frames/settings().fps,limits=videoFrameLimits(recipe(),settings());state.work.settings.frames=requestedVideoFrameCount(duration,value,{frameStep:limits?.step||8,frameOffset:limits?.offset??1});}state.work.settings[key]=value;if(key==='mode'){state.work.settings.sourceId='';state.work.settings.referenceSourceIds=[];}}
      if(state.work.plan)state.work.planStale=true;edited();
    }
  }
  async function change(event) {
    const node=event.target;if(node.matches('[data-cmv-new-environment]')){state.creationEnvironmentId=node.value;return;}if(!state.work||busy())return;
    if(node.matches('[data-cmv-ai-model]')){state.modelId=node.value;return;}
    if(node.matches('[data-cmv-scene-kind]')){const row=sceneRows(state.work).find(item=>item.id===node.dataset.cmvSceneKind);if(row){if(node.value==='auto')delete row.kind;else row.kind=node.value;scenesKey=cutKey='';edited();}return;}
    if(node.matches('[data-cmv-scene-lipsync]')){const row=sceneRows(state.work).find(item=>item.id===node.dataset.cmvSceneLipsync);if(row){row.lipSync=node.checked;scenesKey='';edited();}return;}
    if(node.matches('[data-cmv-recipe]')){const row=state.catalog.recipes.find(item=>item.id===node.value);if(!row)return;state.work.settings={...copy(row.defaults),recipeId:row.id,mode:row.modes?.includes('text')?'text':row.modes?.[0]||'text',sourceId:'',lastSourceId:'',generateAudio:false,output:{...settings().output,format:'mp4'}};if(state.work.plan)state.work.planStale=true;settingsKey='';edited();return;}
    if(node.matches('[data-cmv-profile]')){const profile=recipe()?.samplingProfiles?.find(row=>row.id===node.value);if(!profile)return;state.work.settings.samplingProfileId=profile.id;state.work.settings.steps=profile.steps || settings().steps;state.work.settings.loras=samplingProfileLoras(recipe(),settings().loras||[],profile.id);if(state.work.plan)state.work.planStale=true;edited();return;}
    if(node.tagName==='SELECT')input(event);
  }
  async function mount(element) {
    unmount();host=element;const own=epoch;controller=new (host.ownerDocument.defaultView.AbortController)();host.innerHTML=markup();host.querySelector('[data-cmv-concept]').closest('label').insertAdjacentHTML('beforebegin',presentationMarkup());imagePicker.mount(host.querySelector('[data-cmv-dialogs]'));
    // A blur paint can run between pointerdown and click. Keep the scene action
    // node connected until its activation has been delivered, including when an
    // autosave finishes during the gesture. Runtime badges still update above.
    const beginScenePress=event=>{if(event.type==='keydown'&&!['Enter',' '].includes(event.key))return;const button=event.target.closest('[data-cmv-action]');if(button&&!button.disabled&&button.closest('[data-cmv-scenes]')){clearTimeout(scenePressTimer);scenePress=true;}};
    const endScenePress=event=>{if(event.type==='keyup'&&!['Enter',' '].includes(event.key)||!scenePress)return;clearTimeout(scenePressTimer);scenePressTimer=setTimeout(()=>{if(own===epoch){scenePress=false;paint();}},0);};
    const cutTime=event=>{const bar=host.querySelector('[data-cmv-cutbar]').getBoundingClientRect();return Math.max(0,Math.min(1,(event.clientX-bar.left)/bar.width))*state.work.source.duration;};
    host.addEventListener('pointerdown',event=>{const handle=event.target.closest('[data-cmv-cut]');if(!handle||!state.work||busy()||handle.getAttribute('aria-disabled'))return;event.preventDefault();cutDrag={index:+handle.dataset.cmvCut,moved:false};handle.setPointerCapture?.(event.pointerId);handle.classList.add('is-dragging');},{signal:controller.signal});
    host.addEventListener('pointermove',event=>{if(!cutDrag)return;let at=cutTime(event);if(analysis&&!event.altKey){const snapped=nearestDownbeat(analysis,at,0.35);if(snapped!==null)at=snapped;}if(setCut(cutDrag.index,at)){cutDrag.moved=true;paintCutPositions();}},{signal:controller.signal});
    for(const type of ['pointerup','pointercancel'])host.addEventListener(type,()=>{if(!cutDrag)return;const moved=cutDrag.moved;cutDrag=null;for(const node of host.querySelectorAll('.cmv-cut-handle.is-dragging'))node.classList.remove('is-dragging');cutKey='';if(moved)commitCuts();else paint();},{signal:controller.signal});
    host.addEventListener('keydown',event=>{const handle=event.target.closest('[data-cmv-cut]');if(!handle||!state.work||busy()||handle.getAttribute('aria-disabled')||!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();const index=+handle.dataset.cmvCut,row=sceneRows(state.work)[index],delta=(event.shiftKey?1:0.1)*(event.key==='ArrowLeft'?-1:1);if(row&&setCut(index,row.end+delta)){paintCutPositions();commitCuts();}},{signal:controller.signal});
    host.addEventListener('pointerdown',beginScenePress,{signal:controller.signal,capture:true});host.addEventListener('keydown',beginScenePress,{signal:controller.signal,capture:true});
    for(const type of ['pointerup','pointercancel','keyup'])host.ownerDocument.addEventListener(type,endScenePress,{signal:controller.signal,capture:true});
    host.addEventListener('click',event=>{const node=event.target.closest('[data-cmv-action]');if(!node||node.disabled)return;event.preventDefault();void action(node.dataset.cmvAction,node.dataset.value,node).catch(report);},{signal:controller.signal});
    host.addEventListener('input',input,{signal:controller.signal});host.addEventListener('change',event=>void change(event).catch(report),{signal:controller.signal});host.addEventListener('error',event=>{if(event.target.matches('video')){const node=host.querySelector('[data-cmv-play-error]');node.hidden=false;node.textContent=tr('error');}},{signal:controller.signal,capture:true});
    host.addEventListener('focusout',event=>{if(event.target.closest('[data-cmv-settings],[data-cmv-scenes]'))setTimeout(paint,0);},{signal:controller.signal});
    host.addEventListener('keydown',event=>{const node=event.target.closest('.composer-work-tab-button');if(!node)return;const tabs=[...host.querySelectorAll('.composer-work-tab-button')],index=tabs.indexOf(node),target=event.key==='ArrowRight'?tabs[(index+1)%tabs.length]:event.key==='ArrowLeft'?tabs[(index-1+tabs.length)%tabs.length]:null;if(target){event.preventDefault();target.click();target.focus();}},{signal:controller.signal});
    paint();if(savePromise)try{await savePromise;}catch{}await refresh();if(own!==epoch)return;
    try{if(pendingAsset){const assetId=pendingAsset;pendingAsset='';await createFromAsset(assetId);}else if(pendingWork){const id=pendingWork;pendingWork='';await activate(id);}else if(state.activeId)await activate(state.activeId);}catch(problem){report(problem);}
    if(own===epoch)timer=setInterval(()=>void poll(),pollMs);
  }
  function unmount() {aiSetup.close({notify:false,restoreFocus:false});++epoch;clearTimeout(saveTimer);clearTimeout(scenePressTimer);scenePress=false;clearInterval(timer);closeSongPicker();imagePicker.unmount();controller?.abort();controller=null;host=null;resetView();if(state.dirty)void flush().catch(()=>{});}
  function openAsset(value) {const assetId=typeof value==='string'?value:value?.assetId;if(!opaque(assetId)||busy())return false;pendingAsset=assetId;pendingWork='';navigate('director','music-video');return true;}
  function openWork(value) {const id=typeof value==='string'?value:value?.workId;if(!opaque(id)||busy())return false;pendingWork=id;pendingAsset='';navigate('director','music-video');return true;}
  return {mount,unmount,openAsset,openWork,flush,refresh};
}
