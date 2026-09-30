import { t, getLocale } from './i18n.js';
import './locales/composer-music.js';
import { enhanceChoicePickers } from './choice-picker.js';
import { musicMaterialChoices as materialChoices, musicStyles, musicStyleName, randomMusicMaterials, musicThemeIdeas, musicThemeIdeaValues, musicSoundChoices, MUSIC_SOUND_VERSION, restoreMusicSound, buildMusicStyle, randomMusicSound, mergeMusicSoundStyle } from './music-writing-materials.js';
import { createMusicWritingAi } from './music-writing-ai.js';
import { estimateMusicDuration } from './music-duration.js';

const STORAGE = 'awiw.composer.music.v1';
const tr = (key, values) => t(`composerMusic.${key}`, values);
const active = job => ['queued', 'running'].includes(job?.status);
const clone = value => JSON.parse(JSON.stringify(value));
const defaults = () => ({checkpoint:'', style:'', lyrics:'', maxDuration:120, seed:0, steps:32, planning:'full', format:'flac', folder:''});

export function restoreMusicDraft(value) {
  const draft = defaults();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return draft;
  for (const [key, max] of Object.entries({checkpoint:1400, style:10000, lyrics:50000, folder:180})) if (typeof value[key] === 'string') draft[key] = value[key].slice(0, max);
  for (const key of ['maxDuration','seed','steps']) if (Number.isFinite(value[key]) && (key === 'seed' ? Number.isSafeInteger(value[key]) && value[key] >= 0 : value[key] > 0)) draft[key] = value[key];
  if (['full','melody','off'].includes(value.planning)) draft.planning = value.planning;
  if (['flac','wav','mp3'].includes(value.format)) draft.format = value.format;
  return draft;
}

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

export function createMusicComposer({escapeHtml, icon = () => '', toast = () => {}, navigate = () => {}, openWorkflow = () => {}, fetcher = (...args) => fetch(...args), storage, pollMs = 2000} = {}) {
  if (storage === undefined) try { storage = globalThis.localStorage; } catch { storage = null; }
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char])));
  let saved; try { saved = JSON.parse(storage?.getItem(STORAGE) || 'null'); } catch {}
  const draft = restoreMusicDraft(saved?.draft);
  const state = {draft, durationAuto:typeof saved?.durationAuto === 'boolean' ? saved.durationAuto : !saved?.draft, materials:restoreMaterials(saved?.materials), sound:restoreMusicSound(saved?.sound, draft.style), styleLocked:saved?.styleLocked === true, random:saved?.random !== false, environmentId:typeof saved?.environmentId === 'string' ? saved.environmentId : '', environments:[], catalog:null, loading:true, starting:false, submitting:false, uncertain:false, canceling:false, releasing:false, error:'', historyError:'', storageError:!storage?.setItem, jobs:[], selectedId:'', selected:null, writingUndo:null};
  if (saved?.sound?.version === MUSIC_SOUND_VERSION) state.draft.style = buildMusicStyle(state.sound);
  let host, controller, timer, epoch = 0, checking = false, polling = false, detailsRead = 0;
  let mediaKey = '', contextHtml = '', historyHtml = '', resultActionsHtml = '', activeHtml = '', durationHtml = '';
  const environment = () => state.environments.find(item => item.id === state.environmentId);
  const route = suffix => `/environments/${encodeURIComponent(state.environmentId)}${suffix}`;
  const supportedFormats = () => (state.catalog?.formats || []).filter(value => ['flac','wav','mp3'].includes(value));
  const selectedFile = () => (state.selected?.files || []).find(file => safeMusicMediaUrl(file.url) && (file.mimeType?.startsWith('audio/') || /\.(flac|wav|mp3|ogg|m4a|opus)$/i.test(file.filename || '')));
  const statusText = job => tr(['queued','running','complete','failed','canceled','interrupted'].includes(job?.status) ? job.status : 'unknown');
  const styleMaximum = () => Number.isInteger(state.catalog?.limits?.styleMaxLength) && state.catalog.limits.styleMaxLength > 0 ? state.catalog.limits.styleMaxLength : 10000;
  const ready = () => !!(state.environmentId && state.catalog?.ready && state.catalog.models?.includes(state.draft.checkpoint) && supportedFormats().includes(state.draft.format) && state.draft.style.trim() && state.draft.style.length <= styleMaximum() && state.draft.lyrics.trim() && !state.loading && !state.starting && !state.submitting && !state.uncertain);
  const button = (action, label, disabled = false, value) => `<button type="button" class="button" data-cm-action="${action}"${disabled ? ' disabled' : ''}${value !== undefined ? ` data-value="${esc(value)}"` : ''}>${esc(label)}</button>`;
  const number = (key, label, min, max, step = 1) => `<label class="field"><span>${esc(label)}</span><input type="number" data-cm-field="${key}" min="${min}" max="${max}" step="${step}" value="${esc(state.draft[key])}" required></label>`;
  const select = (key, values, selected, material = false) => `<label class="field"><span>${tr(key)}</span><select data-cm-${material ? 'material' : 'field'}="${key}">${material ? `<option value="">${tr('choose')}</option>` : ''}${values.map(value => `<option value="${value}"${value === selected ? ' selected' : ''}>${tr(`${key}_${value}`)}</option>`).join('')}</select></label>`;
  const lockControl = (key, sound = false) => `<label class="cm-lock"><input type="checkbox" data-cm-${sound ? 'sound-lock' : 'lock'}="${key}"${(sound ? state.sound.locks : state.materials.locks)[key] ? ' checked' : ''}><span>${tr(sound ? ['vocalist','vocals'].includes(key) ? 'keepVoice' : 'keepShuffle' : 'keep')}</span><span class="sr-only"> · ${tr(sound ? key === 'preset' ? 'stylePreset' : `sound_${key}` : key)}</span></label>`;
  const materialSelect = key => `<div class="cm-ingredient">${select(key,materialChoices[key],state.materials[key],true)}${lockControl(key)}</div>`;
  const api = async (path, body, signal = controller?.signal) => {
    const own = epoch, response = await fetcher('/api/comfy' + path, {signal, method:body === undefined ? 'GET' : 'POST', headers:body === undefined ? {} : {'Content-Type':'application/json','X-AWIW-Request':'1'}, ...(body === undefined ? {} : {body:JSON.stringify(body)})});
    const data = await response.json();
    if (own !== epoch) throw new DOMException('Music workspace changed.', 'AbortError');
    if (!response.ok) throw Object.assign(new Error(data.error?.message || tr('connectionError')), {statusCode:response.status});
    return data;
  };
  function persist() {
    try {
      if (!storage?.setItem) throw new Error('Storage unavailable');
      storage.setItem(STORAGE, JSON.stringify({draft:state.draft, durationAuto:state.durationAuto, materials:state.materials, sound:state.sound, styleLocked:state.styleLocked, random:state.random, environmentId:state.environmentId}));
      state.storageError = false;
    } catch { state.storageError = true; }
    const label = host?.querySelector('[data-cm-storage]');
    if (label) { label.textContent = tr(state.storageError ? 'storageError' : 'local'); label.dataset.state = state.storageError ? 'error' : 'saved'; }
  }
  const writingSnapshot = () => ({style:state.draft.style, lyrics:state.draft.lyrics, materials:clone(state.materials), styleLocked:state.styleLocked});
  const writingState = () => ({...writingSnapshot(), sound:clone(state.sound)});
  const canUndoWriting = () => !!(state.writingUndo && JSON.stringify(writingState()) === JSON.stringify(state.writingUndo.after));
  function applyWriting(value) {
    const before = writingState();
    if (typeof value.lyrics === 'string') state.draft.lyrics = value.lyrics;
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
    if (!canUndoWriting()) return;
    const previous = state.writingUndo.before; state.draft.style = previous.style; state.draft.lyrics = previous.lyrics; state.materials = previous.materials; state.sound = previous.sound; state.styleLocked = previous.styleLocked; state.writingUndo=null;persist();syncDraft();toast(tr('aiUndone'));
  }
  const writingAi = createMusicWritingAi({fetcher,escapeHtml:esc,getDraft:writingSnapshot,getAuthorSource:()=>state.sound.preset === 'custom' ? state.sound.customStyle : state.draft.style,applyDraft:applyWriting,undoDraft:undoWriting,canUndo:canUndoWriting,navigate,toast,pollMs});
  function syncWriting() {
    if (!host) return;
    const preset=host.querySelector('[data-cm-style-preset]');preset.value=state.sound.preset === 'custom' ? '' : state.sound.preset;
    for (const field of host.querySelectorAll('[data-cm-material]')) field.value=state.materials[field.dataset.cmMaterial];
    for (const field of host.querySelectorAll('[data-cm-lock]')) field.checked=state.materials.locks[field.dataset.cmLock];
    for (const field of host.querySelectorAll('[data-cm-sound]')) field.value=state.sound[field.dataset.cmSound];
    for (const field of host.querySelectorAll('[data-cm-sound-lock]')) field.checked=state.sound.locks[field.dataset.cmSoundLock];
    host.querySelector('[data-cm-style-lock]').checked=state.styleLocked;
    host.querySelector('[data-cm-theme-idea]').value=state.materials.themeIdea;
    for (const field of host.querySelectorAll('[data-cm-sound]')) field.disabled=state.sound.preset === 'custom' && !['vocalist','vocals'].includes(field.dataset.cmSound);
    host.querySelector('[data-cm-sound-custom]').hidden=state.sound.preset !== 'custom';
    const styleDetails=host.querySelector('[data-cm-style-details]');if(state.sound.preset === 'custom' && state.draft.style)styleDetails.open=true;
    const preview=host.querySelector('[data-cm-style-preview]');if(preview.textContent!==state.draft.style)preview.textContent=state.draft.style;
    for (const control of host.querySelectorAll('[data-cm-action="shuffle-field"]')) control.disabled=!!state.materials.locks[control.dataset.value];
    host.querySelector('[data-cm-action="random-style"]').disabled=state.styleLocked;
    enhanceChoicePickers(host,{selector:'[data-cm-style-preset],[data-cm-theme-idea],[data-cm-material],[data-cm-sound]',signal:controller.signal});
    writingAi.syncDraft();
  }
  function renderAuthor() {
    const themeFields = ['theme','keyphrase'].map(key => `<div class="cm-ingredient"><label class="field"><span>${tr(key)}</span><input data-cm-material="${key}" value="${esc(state.materials[key])}" maxlength="${key === 'theme' ? 1200 : 400}" placeholder="${esc(tr(`${key}Placeholder`))}"></label>${lockControl(key)}</div>`).join('');
    const soundField = key => `<div class="cm-ingredient"><label class="field"><span>${tr(`sound_${key}`)}</span><select data-cm-sound="${key}">${musicSoundChoices[key].map(value => `<option value="${value}"${state.sound[key] === value ? ' selected' : ''}>${tr(`sound_${key}_${value}`)}</option>`).join('')}</select></label>${lockControl(key,true)}</div>`;
    return `<div class="cm-easy-start"><div><strong>${tr('easyStart')}</strong><p class="cm-muted">${tr('easyStartHelp')}</p></div>${button('random-song',tr('randomSong'))}</div>
      <section class="cm-card" data-cm-materials><div class="cm-heading"><h2><span class="cm-step">1</span>${tr('materials')}</h2>${button('random-materials',tr('randomMaterials'))}</div><p class="cm-muted">${tr('exampleSource')}</p>
      <label class="field"><span>${tr('themeExamples')}</span><select data-cm-theme-idea><option value="">${tr('chooseThemeExample')}</option>${musicThemeIdeas.map(idea => `<option value="${idea.id}">${esc(idea[getLocale()] || idea.en)}</option>`).join('')}</select></label>
      <div class="cm-two">${themeFields}</div><div class="cm-two">${materialSelect('mood')}${materialSelect('language')}</div>
      <p class="cm-muted">${tr('lockHelp')}</p><details><summary>${tr('writingDetails')}</summary><div class="cm-two">${['viewpoint','progression','repetition'].map(materialSelect).join('')}</div></details>
      <div class="cm-actions">${button('brief',tr('copyBrief'))}</div><label class="field" data-cm-brief-wrap hidden><span>${tr('showBrief')}</span><textarea class="cm-brief" data-cm-brief readonly></textarea></label></section>
      <section class="cm-card"><div class="cm-heading"><h2><span class="cm-step">2</span>${tr('style')}</h2><span class="cm-tag">${tr('engine')}</span></div>
      <div class="cm-style-picker"><div class="cm-ingredient cm-style-ingredient"><label class="field"><span>${tr('stylePreset')}</span><select data-cm-style-preset><option value="">${tr('customStyle')}</option>${musicStyles.map(style => `<option value="${style.id}">${esc(musicStyleName(style))}</option>`).join('')}</select></label>${lockControl('preset',true)}</div>${button('random-style',tr('randomStyle'))}</div>
      <div class="cm-voice-grid">${['vocalist','vocals'].map(soundField).join('')}</div><p class="cm-muted">${tr('voiceSelectionHelp')}</p><div class="cm-arrangement-grid">${['instruments','tempo'].map(soundField).join('')}</div><p class="cm-muted" data-cm-sound-custom>${tr('customSoundHelp')}</p><p class="cm-muted">${tr('soundHelp')}</p>
      <label class="cm-check"><input type="checkbox" data-cm-style-lock${state.styleLocked ? ' checked' : ''}>${tr('keepStyle')}</label>
      <details data-cm-style-details><summary>${tr('editStyle')}</summary><label class="field"><span class="sr-only">${tr('style')}</span><textarea data-cm-field="style" rows="3" maxlength="10000" placeholder="${esc(tr('stylePlaceholder'))}" required>${esc(state.sound.preset === 'custom' ? state.sound.customStyle : state.draft.style)}</textarea></label></details><details class="cm-style-request"><summary>${tr('styleRequest')}</summary><p data-cm-style-preview></p></details><p class="cm-error" role="alert" data-cm-style-error></p></section>
      <section class="cm-card"><div data-cm-ai></div></section>
      <section class="cm-card"><div class="cm-heading"><h2>${tr('lyrics')}</h2><span class="cm-muted" data-cm-count></span></div><div class="cm-tags" aria-label="${tr('sections')}"><span class="cm-muted">${tr('sections')}</span>${['Verse','Chorus','Bridge','Outro'].map(tag => button('section',tr(tag.toLowerCase()),false,tag)).join('')}</div><label class="field"><span class="sr-only">${tr('lyrics')}</span><textarea data-cm-field="lyrics" rows="12" maxlength="50000" placeholder="${esc(tr('lyricsPlaceholder'))}" required>${esc(state.draft.lyrics)}</textarea></label><p class="cm-muted">${tr('lyricsHelp')}</p><span class="cm-save" data-cm-storage></span></section>`;
  }
  function renderDuration() {
    return `<section class="cm-duration" aria-label="${tr('songLength')}"><div class="cm-heading"><strong>${tr('songLength')}</strong><label class="cm-check"><input type="checkbox" data-cm-duration-auto${state.durationAuto ? ' checked' : ''}>${tr('durationAuto')}</label></div><div class="cm-duration-estimate" data-cm-duration-estimate></div><div class="cm-two">${number('maxDuration', tr('duration'), .04, 900, .01)}${select('planning', ['full','melody','off'], state.draft.planning)}</div><p class="cm-muted">${tr('durationHelp')}</p><p class="cm-duration-warning" data-cm-duration-warning role="status"></p><details><summary>${tr('durationHow')}</summary><p class="cm-muted">${tr('durationMethod')}</p></details></section>`;
  }
  function paintDuration() {
    if (!host) return;
    const estimate = estimateMusicDuration({...state.draft, limits:state.catalog?.limits?.maxDuration});
    const checkbox = host.querySelector('[data-cm-duration-auto]'); checkbox.checked = state.durationAuto;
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
      nextHtml = `<strong>${esc(tr('durationRange',values))}</strong><span class="cm-muted">${esc(tr('durationRecommendation',values))}</span><span class="cm-muted">${esc(tr(estimate.explicitTempo ? 'durationBasis' : 'durationBasisAssumed',values))}</span>${!state.durationAuto ? button('duration-recommend',tr('durationUse')) : ''}`;
    } else nextHtml = `<span class="cm-muted">${tr('durationNeedsLyrics')}</span>`;
    if (nextHtml !== durationHtml) { slot.innerHTML = nextHtml; durationHtml = nextHtml; }
    const warning = host.querySelector('[data-cm-duration-warning]');
    const short = estimate && Number.isFinite(state.draft.maxDuration) && state.draft.maxDuration < estimate.maxSeconds;
    warning.textContent = estimate?.capped ? tr('durationCapped',{limit:formatTime(estimate.recommendedSeconds)}) : short ? tr('durationShort') : '';
  }
  function render() {
    return `<section class="cm-workspace"><header class="cm-toolbar"><div class="cm-context" data-cm-context></div>${button('library', tr('library'))}<button class="button primary" type="submit" form="cm-form" data-cm-generate>${tr('generate')}</button></header><div class="cm-scroll"><div data-cm-connection></div><p class="cm-error" role="alert" data-cm-error></p><form id="cm-form" class="cm-columns"><div class="cm-author">${renderAuthor()}</div><aside class="cm-side"><section class="cm-card"><div class="cm-heading"><h2>${tr('generation')}</h2>${button('hub', tr('hub'))}</div><label class="field"><span>${tr('checkpoint')}</span><select data-cm-field="checkpoint" required></select></label>${renderDuration()}<p class="cm-muted">${tr('planningHelp')}</p><label class="field"><span>${tr('format')}</span><select data-cm-field="format" required></select><span>${tr('formatHelp')}</span></label><details><summary>${tr('advanced')}</summary><div class="cm-stack"><div class="cm-two">${number('steps', tr('steps'), 1, 10000)}${number('seed', tr('seed'), 0, Number.MAX_SAFE_INTEGER)}</div><label class="cm-check"><input type="checkbox" data-cm-field="random"${state.random ? ' checked' : ''}>${tr('random')}</label><label class="field"><span>${tr('folder')}</span><input data-cm-field="folder" value="${esc(state.draft.folder)}" maxlength="180" placeholder="${esc(tr('folderPlaceholder'))}"><span>${tr('folderHelp')}</span></label><div class="cm-actions">${button('release', tr('releaseMemory'))}</div></div></details></section><div data-cm-active aria-live="polite"></div><section class="cm-card"><div class="cm-heading"><h2>${tr('result')}</h2><span class="cm-muted" data-cm-result-status></span></div><div class="cm-preview" data-cm-preview></div><p class="cm-error" data-cm-playback-error></p><p class="cm-error" data-cm-result-error></p><div class="cm-actions" data-cm-result-actions></div></section><section class="cm-card"><h2>${tr('history')}</h2><p class="cm-error" data-cm-history-error></p><div class="cm-history" data-cm-history></div></section></aside></form></div></section>`;
  }
  function paintToolbar() {
    if (!host) return;
    const context = `<div class="cm-environment">${state.environments.length > 1 ? `<label>${tr('environment')}<select data-cm-environment${state.submitting ? ' disabled' : ''}>${state.environments.map(item => `<option value="${esc(item.id)}"${item.id === state.environmentId ? ' selected' : ''}>${esc(item.name)}</option>`).join('')}</select></label>` : `<span class="cm-muted">${tr('environment')}</span><strong>${esc(environment()?.name || 'ComfyUI')}</strong>`}${state.catalog?.ready ? `<span class="cm-ready">${tr('ready')}</span>` : ''}</div><div class="cm-actions">${button('refresh', tr('refresh'), state.loading || state.submitting || state.starting)}${button('launcher', tr('launcher'))}</div>`;
    if (context !== contextHtml) { host.querySelector('[data-cm-context]').innerHTML = context; contextHtml = context; enhanceChoicePickers(host, {selector:'[data-cm-environment]', signal:controller.signal}); }
    const generate = host.querySelector('[data-cm-generate]'), generateLabel = tr(state.submitting ? 'submitting' : 'generate'); generate.disabled = !ready();
    host.querySelector('[data-cm-style-error]').textContent=state.draft.style.length>styleMaximum() ? tr('styleLengthError',{max:styleMaximum().toLocaleString()}) : '';
    // A field's blur/change can run between pointerdown and click. Keep the label node
    // attached unless its state actually changes, so the pending click keeps its target.
    if (generate.textContent !== generateLabel) generate.textContent = generateLabel;
    let connection = '';
    if (state.loading) connection = `<div class="cm-note" role="status">${tr('checking')}</div>`;
    else if (!state.environmentId) connection = `<div class="cm-note"><strong>${tr('noEnvironment')}</strong><p>${tr('registerHelp')}</p>${button('launcher', tr('launcher'))}</div>`;
    else if (!state.catalog) connection = `<div class="cm-note"><strong>${tr('offline')}</strong><p>${tr('offlineHelp')}</p>${button('start', tr(state.starting ? 'starting' : 'start'), state.starting)}</div>`;
    else if (!state.catalog.ready) connection = `<div class="cm-note"><strong>${tr('setup')}</strong><p>${esc(state.catalog.reason || tr('setupHelp'))}</p>${state.catalog.missingNodes?.length ? `<p>${tr('missingNodes')}: ${esc(state.catalog.missingNodes.join(', '))}</p>` : ''}${button('hub', tr('hub'))}</div>`;
    const slot = host.querySelector('[data-cm-connection]'); if (slot.innerHTML !== connection) slot.innerHTML = connection;
    host.querySelector('[data-cm-error]').textContent = state.uncertain ? tr('networkHelp') : state.error;
    const release = host.querySelector('[data-cm-action=release]'), releaseLabel = tr(state.releasing ? 'releasingMemory' : 'releaseMemory'); release.disabled = !state.catalog || state.releasing || state.submitting || state.jobs.some(active); if (release.textContent !== releaseLabel) release.textContent = releaseLabel;
    if (state.uncertain && !host.querySelector('[data-cm-action=reconnect]')) slot.insertAdjacentHTML('beforeend', `<div class="cm-note">${button('reconnect', tr('reconnect'))}</div>`);
  }
  function paintChoices() {
    if (!host) return;
    const models = state.catalog?.models || [], checkpoint = state.draft.checkpoint;
    const options = `<option value="">${tr('chooseModel')}</option>${checkpoint && !models.includes(checkpoint) ? `<option value="${esc(checkpoint)}" selected disabled>${esc(checkpoint)} · ${tr('missingModel')}</option>` : ''}${models.map(value => `<option value="${esc(value)}"${value === checkpoint ? ' selected' : ''}>${esc(value)}</option>`).join('')}`;
    const modelSelect = host.querySelector('[data-cm-field=checkpoint]'); if (modelSelect.innerHTML !== options) modelSelect.innerHTML = options;
    let modelName = modelSelect.parentElement.querySelector('[data-cm-checkpoint-name]');
    if (!modelName) { modelName = host.ownerDocument.createElement('strong'); modelName.dataset.cmCheckpointName = ''; modelName.className = 'cm-record-name'; modelSelect.after(modelName); }
    modelSelect.hidden = models.length === 1 && checkpoint === models[0]; modelName.hidden = !modelSelect.hidden; modelName.textContent = checkpoint;
    const formats = supportedFormats(), chosenFormat = state.draft.format;
    const formatOptions = `${!formats.includes(chosenFormat) ? `<option value="${esc(chosenFormat)}" selected disabled>${esc(chosenFormat.toUpperCase())} · ${tr('unavailableFormat')}</option>` : ''}${formats.map(value => `<option value="${value}"${value === chosenFormat ? ' selected' : ''}>${value.toUpperCase()}</option>`).join('')}`;
    const formatSelect = host.querySelector('[data-cm-field=format]'); if (formatSelect.innerHTML !== formatOptions) formatSelect.innerHTML = formatOptions;
    for (const key of ['maxDuration','steps','seed']) { const field = host.querySelector(`[data-cm-field=${key}]`), limit = state.catalog?.limits?.[key]; if (limit) for (const bound of ['min','max']) if (Number.isFinite(limit[bound])) field[bound] = limit[bound]; }
    for (const key of ['style','lyrics','folder']) { const maximum = state.catalog?.limits?.[`${key}MaxLength`]; if (Number.isInteger(maximum)) host.querySelector(`[data-cm-field=${key}]`).maxLength = maximum; }
    updateCount(); paintDuration(); host.querySelector('[data-cm-field=seed]').disabled = state.random; persist();
  }
  const updateCount = () => { if (host) host.querySelector('[data-cm-count]').textContent = tr('lyricsCount', {count:state.draft.lyrics.length.toLocaleString()}); };
  function syncDraft() {
    for (const field of host?.querySelectorAll('[data-cm-field]') || []) { const key = field.dataset.cmField; if (key === 'random') field.checked = state.random; else field.value = key === 'style' && state.sound.preset === 'custom' ? state.sound.customStyle : state.draft[key]; field.setCustomValidity(''); }
    paintChoices(); paintToolbar(); syncWriting();
  }
  function paintResults() {
    if (!host) return;
    const running = state.jobs.find(job => job.status === 'running') || state.jobs.find(active), progress = running?.progress;
    const stage = running?.stage?.id || (typeof progress?.stage === 'string' ? progress.stage : progress?.stage?.kind || progress?.stage?.id || '');
    const knownStages = ['queued','loading','planning','music-tokens','encoding','preparing-sampling','sampling','decoding','saving','preparing','running'];
    const label = knownStages.includes(stage) ? tr(`stage_${stage}`) : running?.status === 'queued' ? tr('stage_queued') : tr('stage_running');
    const step = progress?.node, validStep = Number.isFinite(step?.value) && Number.isFinite(step?.max) && step.max > 0;
    const started = Date.parse(running?.startedAt || ''), elapsed = Number.isFinite(started) ? Math.max(0, Math.floor((Date.now() - started) / 1000)) : null;
    const nodeName = progress?.node?.label || progress?.currentNode?.title || progress?.nodeTitle || progress?.nodeName;
    const activity = running ? `<div class="cm-active"><div class="cm-heading"><strong>${esc(label)}</strong><span class="cm-muted">${elapsed === null ? '' : tr('elapsed', {time:`${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2,'0')}`})}</span></div>${validStep ? `<progress max="${step.max}" value="${Math.min(step.max,Math.max(0,step.value))}" aria-label="${tr('progress')}"></progress><span class="cm-muted">${tr('stepCount', {value:step.value,max:step.max})}</span>` : `<span class="cm-muted">${esc(nodeName ? tr('runningNode', {node:nodeName}) : tr('background'))}</span>`}<div class="cm-actions">${button('stop', tr('stop'), state.canceling, running.promptId)}</div></div>` : '';
    if (activity !== activeHtml) { host.querySelector('[data-cm-active]').innerHTML = activity; activeHtml = activity; }
    const job = state.selected, file = selectedFile(), nextMediaKey = file ? `${state.environmentId}|${job.promptId}|${file.url}` : `empty|${job?.promptId || ''}|${job?.status || ''}`;
    // Polling never replaces an existing audio element: playback and its controls remain live.
    if (nextMediaKey !== mediaKey) {
      const preview = host.querySelector('[data-cm-preview]');
      preview.innerHTML = file ? `<strong class="cm-record-name">${esc(file.filename || job.name || tr('record'))}</strong><audio controls preload="metadata" src="${esc(file.url)}" aria-label="${esc(file.filename || tr('result'))}"></audio>` : `<div class="cm-empty">${icon('music')}<strong>${esc(job ? statusText(job) : tr('emptyTitle'))}</strong><p>${esc(job ? active(job) ? tr('background') : tr('noFiles') : tr('emptyHelp'))}</p></div>`;
      host.querySelector('[data-cm-playback-error]').textContent = ''; mediaKey = nextMediaKey;
    }
    host.querySelector('[data-cm-result-status]').textContent = job ? statusText(job) : '';
    host.querySelector('[data-cm-result-error]').textContent = typeof job?.error === 'string' ? job.error : job?.error?.message || '';
    const actions = `${file ? `<a class="button" href="${esc(file.url)}" download="${esc(file.filename || '')}">${tr('download')}</a>` : ''}${job?.settings ? button('reuse', tr('reuse')) : ''}${job?.graph || job?.prompt ? button('workflow', tr('workflow')) : ''}`;
    if (actions !== resultActionsHtml) { host.querySelector('[data-cm-result-actions]').innerHTML = actions; resultActionsHtml = actions; }
    const history = state.jobs.length ? state.jobs.map(item => `<button type="button" class="cm-history-row" data-cm-action="select" data-value="${esc(item.promptId)}" aria-pressed="${item.promptId === state.selectedId}"><span>${esc(item.name || item.files?.[0]?.filename || item.settings?.style || tr('record'))}</span><small><span>${esc(statusText(item))}</span><span>${esc(Number.isSafeInteger(item.settings?.seed) ? tr('usedSeed', {seed:item.settings.seed}) : '')}</span></small></button>`).join('') : `<p class="cm-muted">${tr('noHistory')}</p>`;
    if (history !== historyHtml) { const slot = host.querySelector('[data-cm-history]'), top = slot.scrollTop; slot.innerHTML = history; slot.scrollTop = top; historyHtml = history; }
    host.querySelector('[data-cm-history-error]').textContent = state.historyError;
  }
  async function loadJob(id) {
    const read = ++detailsRead, value = await api(route('/music/jobs/' + encodeURIComponent(id)));
    if (state.selectedId !== id || read !== detailsRead) return;
    state.selected = value.job || value; if (value.connectionError) state.historyError = value.connectionError;
    paintResults();
  }
  async function poll() {
    if (polling || !host || !state.environmentId) return false;
    polling = true; const own = epoch;
    try {
      const value = await api(route('/music/jobs')); state.jobs = value.items || []; state.historyError = typeof value.error === 'string' ? value.error : value.error?.message || '';
      const previous = state.selected, existing = state.jobs.find(job => job.promptId === state.selectedId);
      if (existing) state.selected = {...previous, ...existing};
      else if (!state.selectedId && state.jobs.length) { state.selectedId = state.jobs[0].promptId; state.selected = state.jobs[0]; }
      paintResults(); paintToolbar();
      if (state.selectedId && (!state.selected?.graph && !state.selected?.prompt || previous?.status !== state.selected?.status)) await loadJob(state.selectedId);
      return !state.historyError;
    } catch (error) { if (own === epoch && error.name !== 'AbortError') { state.historyError = `${tr('historyError')} ${error.message}`; paintResults(); } return false; }
    finally { if (own === epoch) polling = false; }
  }
  async function refresh() {
    if (checking || !host) return;
    checking = true; const own = epoch; state.loading = true; state.error = ''; paintToolbar();
    try {
      const value = await api('/environments'); state.environments = value.items || [];
      if (!environment()) {
        const next = state.environments[0]?.id || '';
        if (next !== state.environmentId) { state.environmentId = next; state.catalog = null; state.jobs = []; state.selectedId = ''; state.selected = null; ++detailsRead; }
      }
      if (!state.environmentId) return;
      state.catalog = await api(route('/music/catalog')); state.starting = false;
      // Only initialize a never-selected checkpoint. A missing user selection is retained.
      if (!state.draft.checkpoint && state.catalog.models?.includes(state.catalog.defaults?.checkpoint)) state.draft.checkpoint = state.catalog.defaults.checkpoint;
      await poll();
    } catch (error) {
      if (own === epoch && error.name !== 'AbortError') { state.catalog = null; state.error = error.message; if (state.environmentId) await poll(); }
    } finally { if (own === epoch) { checking = false; state.loading = false; paintChoices(); paintToolbar(); paintResults(); } }
  }
  function setField(field) {
    const key = field.dataset.cmField, material = field.dataset.cmMaterial;
    if (material) { state.materials[material] = field.value; state.materials.locks[material] = !!field.value.trim(); if (['theme','keyphrase'].includes(material)) state.materials.themeIdea = ''; }
    else if (key === 'random') { state.random = field.checked; host.querySelector('[data-cm-field=seed]').disabled = state.random; }
    else if (Object.hasOwn(state.draft, key)) {
      state.draft[key] = field.type === 'number' ? field.valueAsNumber : field.value;
      if (key === 'style') { const merged = mergeMusicSoundStyle(state.sound,field.value); state.sound = merged.sound; state.draft.style = merged.style; }
      if (key === 'maxDuration') state.durationAuto = false;
      if (key === 'folder') field.setCustomValidity(/^(?:[A-Za-z]:|[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)|[\u0000-\u001f]/.test(field.value) ? tr('invalidFolder') : '');
      else field.setCustomValidity('');
    } else return;
    paintDuration(); persist(); updateCount(); paintToolbar(); syncWriting();
  }
  async function submit() {
    if (!ready() || !host.querySelector('form').reportValidity()) return;
    if (!state.draft.style.trim() || !state.draft.lyrics.trim()) { state.error = tr('invalidSettings'); paintToolbar(); return; }
    const own = epoch, settings = clone(state.draft);
    if (state.random) { const bytes = new Uint32Array(1); globalThis.crypto.getRandomValues(bytes); settings.seed = bytes[0]; }
    state.submitting = true; state.error = ''; persist(); paintToolbar();
    try {
      const value = await api(route('/music/generate'), {settings}), job = value.job;
      if (job?.promptId) { state.jobs = [job, ...state.jobs.filter(item => item.promptId !== job.promptId)]; state.selectedId = job.promptId; state.selected = job; paintResults(); }
      else if (value.prompt_id) { state.selectedId = value.prompt_id; state.selected = null; }
      await poll();
    } catch (error) {
      if (own === epoch && error.name !== 'AbortError') { state.uncertain = !error.statusCode || error.statusCode >= 500; state.error = state.uncertain ? tr('networkHelp') : error.message; }
    } finally { if (own === epoch) { state.submitting = false; paintToolbar(); } }
  }
  async function action(name, value) {
    if (name === 'duration-recommend') { const estimate = estimateMusicDuration({...state.draft,limits:state.catalog?.limits?.maxDuration}); if (estimate) { state.draft.maxDuration = estimate.recommendedSeconds; state.durationAuto = true; syncDraft(); } return; }
    if (name === 'library') return navigate('assets', 'music');
    if (name === 'random-song') { state.materials=restoreMaterials(randomMusicMaterials(state.materials));if(!state.styleLocked){state.sound=restoreMusicSound(randomMusicSound(state.sound));state.draft.style=buildMusicStyle(state.sound);}persist();syncDraft();toast(tr('randomSongDone'));return; }
    if (name === 'random-style') { if(state.styleLocked)return;state.sound=restoreMusicSound(randomMusicSound(state.sound));state.draft.style=buildMusicStyle(state.sound);persist();syncDraft();toast(tr('randomStyleDone'));return; }
    if (name === 'random-materials') { state.materials=restoreMaterials(randomMusicMaterials(state.materials));persist();syncWriting();toast(tr('randomMaterialsDone'));return; }
    if (name === 'launcher') return navigate('comfy', 'launcher');
    if (name === 'hub') return navigate('comfy', 'model-hub');
    if (name === 'refresh') return refresh();
    if (name === 'reconnect') { if (await poll()) { state.uncertain = false; state.error = ''; paintToolbar(); } return; }
    if (name === 'start') { state.starting = true; state.error = ''; paintToolbar(); try { await api(route('/runtime/start'), {}); } catch (error) { state.starting = false; throw error; } return; }
    if (name === 'section') {
      if (!['Verse','Chorus','Bridge','Outro'].includes(value)) return;
      const field = host.querySelector('[data-cm-field=lyrics]'), start = field.selectionStart, end = field.selectionEnd, before = field.value.slice(0,start), after = field.value.slice(end);
      const insert = `${before && !before.endsWith('\n\n') ? before.endsWith('\n') ? '\n' : '\n\n' : ''}[${value}]\n`;
      if (before.length + insert.length + after.length > field.maxLength) return;
      const scroll = field.scrollTop; field.setRangeText(insert, start, end, 'end'); setField(field); field.focus({preventScroll:true}); field.scrollTop = scroll; return;
    }
    if (name === 'brief') {
      if (!Object.values(state.materials).some(Boolean) && !state.draft.style.trim()) { toast(tr('noMaterials')); return; }
      const text = musicWritingBrief(state.materials, state.draft.style), field = host.querySelector('[data-cm-brief]'); host.querySelector('[data-cm-brief-wrap]').hidden = false; field.value = text;
      try { await host.ownerDocument.defaultView.navigator.clipboard.writeText(text); toast(tr('copied')); }
      catch { field.focus({preventScroll:true}); field.select(); toast(tr('copyFailed')); } return;
    }
    if (name === 'select') { state.selectedId = value; state.selected = state.jobs.find(job => job.promptId === value) || null; paintResults(); await loadJob(value); return; }
    if (name === 'reuse' && state.selected?.settings) { state.draft = restoreMusicDraft(state.selected.settings); state.durationAuto = false; state.sound=restoreMusicSound(undefined,state.draft.style);state.writingUndo=null;state.random = false; persist(); syncDraft(); toast(tr('settingsCopied')); return; }
    if (name === 'workflow' && state.selected) { const job = state.selected; return openWorkflow({name:job.name || 'YuE 2 Music', environmentId:state.environmentId, workflow:job.graph || job.prompt, format:job.graph ? 'comfy-ui' : 'comfy-api'}); }
    if (name === 'stop') { if (state.canceling || !state.jobs.some(job => job.promptId === value && active(job))) return; state.canceling = true; paintResults(); try { await api(route('/cancel'), {promptId:value}); toast(tr('cancelRequested')); await poll(); } finally { state.canceling = false; paintResults(); } return; }
    if (name === 'release') { if (state.releasing || state.jobs.some(active)) return; state.releasing = true; paintToolbar(); try { const result = await api(route('/memory/release'), {}); toast(tr(result.requested ? 'memoryReleased' : 'memoryBusy')); } finally { state.releasing = false; paintToolbar(); } }
  }
  function showError(error) { if (error.name === 'AbortError' || !host) return; state.error = error.message; paintToolbar(); }
  function unmount() { writingAi.unmount(); if (state.submitting) state.uncertain = true; epoch++; controller?.abort(); clearInterval(timer); host = null; checking = false; polling = false; state.submitting = false; state.canceling = false; state.releasing = false; ++detailsRead; }
  function mount(element) {
    unmount(); host = element; controller = new AbortController(); contextHtml = historyHtml = resultActionsHtml = activeHtml = mediaKey = durationHtml = ''; host.innerHTML = render(); const signal = controller.signal;
    host.addEventListener('submit', event => { if (event.target.matches('#cm-form')) { event.preventDefault(); void submit(); } }, {signal});
    host.addEventListener('input', event => { if (event.target.matches('[data-cm-field],[data-cm-material]') && event.target.tagName !== 'SELECT') setField(event.target); }, {signal});
    host.addEventListener('change', event => {
      const field = event.target;
      if (field.matches('[data-cm-duration-auto]')) { state.durationAuto = field.checked; paintDuration(); persist(); return; }
      if (field.matches('[data-cm-environment]')) { if (state.submitting) return; state.environmentId = field.value; state.catalog = null; state.jobs = []; state.selectedId = ''; state.selected = null; state.uncertain = false; state.starting = false; persist(); mount(host); return; }
      if (field.matches('[data-cm-theme-idea]')) {
        if(!musicThemeIdeas.some(idea=>idea.id===field.value))return;
        const idea=musicThemeIdeaValues(field.value,state.materials.language || getLocale());
        if(!state.materials.locks.theme&&!state.materials.locks.keyphrase){Object.assign(state.materials,idea);}
        else if(!state.materials.locks.theme){state.materials.theme=idea.theme;state.materials.themeIdea='';}
        else {state.materials.themeIdea='';toast(tr('unlockThemeHelp'));}
        persist();syncWriting();return;
      }
      if (field.matches('[data-cm-style-preset]')) { state.sound.preset=field.value||'custom';if(!field.value)state.sound.customStyle=state.draft.style;else for(const key of Object.keys(musicSoundChoices))if(!state.sound.locks[key])state.sound[key]='preset';state.draft.style=buildMusicStyle(state.sound);persist();syncDraft();return; }
      if (field.matches('[data-cm-sound]')) {const key=field.dataset.cmSound;state.sound[key]=field.value;state.sound.locks[key]=field.value!=='preset';state.draft.style=buildMusicStyle(state.sound);persist();syncDraft();return;}
      if (field.matches('[data-cm-lock]')) {state.materials.locks[field.dataset.cmLock]=field.checked;persist();syncWriting();return;}
      if (field.matches('[data-cm-sound-lock]')) {state.sound.locks[field.dataset.cmSoundLock]=field.checked;persist();syncWriting();return;}
      if (field.matches('[data-cm-style-lock]')) {state.styleLocked=field.checked;persist();syncWriting();return;}
      if (field.matches('[data-cm-field],[data-cm-material]')) setField(field);
    }, {signal});
    host.addEventListener('click', event => { const control = event.target.closest('[data-cm-action]'); if (control) void action(control.dataset.cmAction, control.dataset.value).catch(showError); }, {signal});
    host.addEventListener('error', event => { if (event.target.matches('audio')) host.querySelector('[data-cm-playback-error]').textContent = tr('playbackError'); }, {signal, capture:true});
    writingAi.mount(host.querySelector('[data-cm-ai]'));
    syncWriting();
    paintChoices(); paintToolbar(); paintResults(); void refresh();
    timer = setInterval(async () => {
      if (!host || host.ownerDocument.hidden) return;
      if (state.starting) {
        try { const value = await api(route('/runtime')), runtime = value.runtime || value; if (['failed','stopped','running'].includes(runtime.state)) { state.starting = false; await refresh(); } } catch (error) { if (error.name !== 'AbortError') { state.starting = false; showError(error); } }
      } else if (state.environmentId && !checking) void poll();
    }, pollMs); timer.unref?.();
  }
  function openAsset(data) {
    if (!data?.settings || typeof data.settings !== 'object') return false;
    state.draft=restoreMusicDraft({...state.draft,...data.settings});state.durationAuto=false;state.sound=restoreMusicSound(undefined,state.draft.style);state.random=false;state.writingUndo=null;
    if (data.environmentId && state.environments.some(item=>item.id===data.environmentId)) state.environmentId=data.environmentId;
    persist();navigate('composer','music');if(host){syncDraft();void refresh();}toast(tr('settingsCopied'));return true;
  }
  return {render, mount, unmount, openAsset};
}
