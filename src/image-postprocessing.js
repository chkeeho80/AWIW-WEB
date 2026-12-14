import { getLocale, t } from './i18n.js';
import { filerobotKoreanMessages } from './locales/image-postprocessing.js';
import { createImagePostprocessingViewport, imagePostprocessingDraftGeometry } from './image-postprocessing-viewport.js';
import { createImagePostprocessingPan } from './image-postprocessing-pan.js';
import {createImagePostprocessingTools} from './image-postprocessing-tools.js';
import {renderIcon} from './icons.js';
import {renderComposerIconButton} from './composer-controls.js';
import {paintComposerExecution} from './composer-execution.js';
import {imagePostprocessingWorkbench} from './image-postprocessing-workbench.js';
import {imagePostprocessingSummaryRows,renderImagePostprocessingSummary,imagePostprocessingOutputDimensions} from './image-postprocessing-summary.js';
import {createImagePostprocessingAdjustments} from './image-postprocessing-adjustments.js';
import {createImagePostprocessingReview} from './image-postprocessing-review.js';
import {normalizePhotoAdjustments,photoAdjustmentsFromState,preparePhotoDesignState} from './image-postprocessing-photo.js';
import {renderImageLutList,paintImageLutRamp,imageLutName} from './image-postprocessing-lut-panel.js';
import {createImagePostprocessingCrop} from './image-postprocessing-crop.js';
import {bindEditStageTouch} from './edit-stage-touch.js';
import {createImagePostprocessingResize} from './image-postprocessing-resize.js';
import {createImagePostprocessingSignature} from './image-postprocessing-signature.js';
import {createImagePostprocessingFilters,normalizeFilterStrength,filterStrengthFromState,prepareFilterDesignState} from './image-postprocessing-filters.js';

const API = '/api/image-postprocessing';
const VENDOR_URL = '/public/vendor/filerobot/filerobot-4.9.1.awiw-crop-zoom.min.js';
const tr = (key, values) => t('imagePostprocessing.' + key, values);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const copy = value => JSON.parse(JSON.stringify(value));
const text = (value, limit = 1024) => typeof value === 'string' ? value.slice(0, limit) : '';
const sourceUrl = value => typeof value === 'string' && /^\/api\/image-postprocessing\/sources\/[\w-]+\/file$/.test(value) ? value : '';
const imageDataUrl = value => typeof value === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(value) ? value : '';
const assetUrl = value => typeof value === 'string' && /^\/api\/gallery\/images\/[\w-]+\/(?:file|thumbnail)(?:\?v=[\w-]+)?$/.test(value) ? value : '';

function sourceRecord(value) {
  if (!value || typeof value.id !== 'string' || !/^[\w-]{1,128}$/.test(value.id) || !sourceUrl(value.url) || !Number.isInteger(value.width) || !Number.isInteger(value.height) || value.width < 1 || value.height < 1 || value.width * value.height > 40_000_000) return null;
  const previous = value.previousPostprocessing;
  const sdrFromHdr = value.sdrFromHdr === true || previous?.type === 'hdr' || ['sdr-to-hdr', 'hdr-export'].includes(previous?.operation);
  return { id: value.id, url: value.url, name: text(value.name), width: value.width, height: value.height, originalAssetId: text(value.originalAssetId), ...(sdrFromHdr ? { sdrFromHdr: true } : {}) };
}

function savedResultRecord(value, source) {
  if(!source||!value||value.sourceId!==source.id||typeof value.assetId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value.assetId))return null;
  const url='/api/gallery/images/'+encodeURIComponent(value.assetId)+'/file';
  if(value.url!==url||!assetUrl(value.url))return null;
  return {assetId:value.assetId,url,sourceId:source.id,...Object.fromEntries(['width','height'].filter(key=>Number.isInteger(value[key])&&value[key]>0&&value[key]<=40000000).map(key=>[key,value[key]]))};
}

// Drafts contain only an opaque source pointer and editing instructions. They do
// not embed source or output pixels and cannot refer the editor to remote URLs.
export function restoreImagePostprocessingDraft(value) {
  const source = sourceRecord(value?.source);
  let designState = null;
  try {
    if (source && value.designState && typeof value.designState === 'object' && !Array.isArray(value.designState)) {
      const serialized = JSON.stringify(value.designState);
      if (serialized.length <= 512 * 1024) designState = { ...prepareFilterDesignState(preparePhotoDesignState(JSON.parse(serialized))), imgSrc: source.url };
    }
  } catch { /* An invalid vendor state must not hide an otherwise valid source. */ }
  const photoAdjustments=photoAdjustmentsFromState(value?.designState,value?.photoAdjustments);
  const filterStrength=normalizeFilterStrength(value?.filterStrength??value?.designState?.filterStrength);
  return {
    source, designState, savedResult:savedResultRecord(value?.savedResult,source), lutId: text(value?.lutId, 128),
    ...(source&&Object.values(photoAdjustments).some(Boolean)?{photoAdjustments}:{}),
    ...(source&&filterStrength!==1?{filterStrength}:{}),
    lutStrength: Number.isFinite(value?.lutStrength) && value.lutStrength >= 0 && value.lutStrength <= 1 ? value.lutStrength : 1,
    ...(source&&value?.signature&&typeof value.signature==='object'&&!Array.isArray(value.signature)?{signature:{...value.signature}}:{}),
    outputFormat: value?.outputFormat === 'hdr-avif' ? 'hdr-avif' : 'png',
    targetNits: Number.isFinite(value?.targetNits) && value.targetNits >= 100 && value.targetNits <= 2000 ? Math.round(value.targetNits) : 650,
    hdrBackground: typeof value?.hdrBackground === 'string' && /^#[a-fA-F0-9]{6}$/.test(value.hdrBackground) ? value.hdrBackground.toLowerCase() : '#ffffff',
    dirty: Boolean(source && value?.dirty),
  };
}

let vendorPromise;
export function loadFilerobot({ document: doc = globalThis.document } = {}) {
  if (globalThis.FilerobotImageEditor) return Promise.resolve(globalThis.FilerobotImageEditor);
  if (vendorPromise) return vendorPromise;
  vendorPromise = new Promise((resolve, reject) => {
    if (!doc) { reject(new Error(tr('editorError'))); return; }
    const script = doc.createElement('script');
    script.src = VENDOR_URL; script.async = true; script.dataset.awiwFilerobot = '4.9.1';
    script.onload = () => globalThis.FilerobotImageEditor ? resolve(globalThis.FilerobotImageEditor) : reject(new Error(tr('editorError')));
    script.onerror = () => { script.remove(); reject(new Error(tr('editorError'))); };
    doc.head.append(script);
  }).catch(error => { vendorPromise = null; throw error; });
  return vendorPromise;
}

function editorTheme(host) {
  const css = globalThis.getComputedStyle?.(host);
  const color = (name, fallback) => css?.getPropertyValue(name)?.trim() || fallback;
  const surface = color('--surface', '#fff'), ink = color('--ink', '#202428'), muted = color('--muted', '#636b73');
  const raised = color('--surface-2', color('--surface-hover', '#f2f3f4')), line = color('--line', '#dadde0');
  return {
    typography: { fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
    palette: {
      'bg-primary': surface, 'bg-primary-light': surface, 'bg-primary-hover': raised, 'bg-primary-active': raised,
      'bg-primary-stateless': surface, 'bg-secondary': raised, 'bg-stateless': surface, 'bg-base-light': raised, 'bg-base-medium': raised,
      'bg-grey': raised, 'bg-hover': raised, 'bg-active': color('--accent-soft', '#e7e8ef'),
      'txt-primary': ink, 'txt-secondary': muted, 'txt-secondary-invert': ink, 'txt-placeholder': muted,
      'icon-primary': ink, 'icons-secondary': muted, 'icons-placeholder': muted,
      'borders-primary': line, 'borders-secondary': line, 'borders-base-light': line,
      'border-primary-stateless':line,'borders-primary-hover':color('--border-strong',line),'borders-item':line,
      'accent-stateless':color('--accent','#626d87'),'icons-primary-hover':ink,'icons-muted':muted,
      'borders-strong': color('--border-strong', line), 'accent-primary': color('--accent', '#626d87'),
    },
  };
}

export function createImagePostprocessing({ fetcher = (...args) => fetch(...args), escapeHtml = escape, onBack = () => {}, onAddSource = onBack, onStateChange = () => {}, onSaved = () => {}, getSaveContext = () => null, getCharacterContext = () => null, getWorkTitle=()=>'', navigate = () => {}, renderSaveButton = () => '', loadEditor = loadFilerobot, getExecutionEnvironment = () => null } = {}) {
  const esc = escapeHtml;
  let host = null, controller = null, editor = null, toolbarObserver=null, deferredEditor=null, epoch = 0, previewVersion = 0;
  let source = null, designState = null, lutId = '', lutStrength = 1, luts = [], busy = '', error = '', dirty = false, ready = false;
  let preview = null, previewVisible = false, previewStale = false, saved = null, sourceRevision = 0;
  let outputFormat = 'png', targetNits = 650, hdrBackground = '#ffffff', executionEnvironment = null, hdrCapabilities = null, hdrChecking = false, hdrRevision = 0;
  let viewState={ready:false,canZoom:false,cropActive:false};
  let nativeState=null,reviewMode='edit',nativeReadPending=false,photoAdjustments=normalizePhotoAdjustments(),photoAttached=false,filterStrength=1;
  const tools=createImagePostprocessingTools({getRoot:()=>host,getEditor:()=>editor,tr,isBusy:()=>Boolean(busy||source&&!ready||pendingWrites())});
  const adjustments=createImagePostprocessingAdjustments({getRoot:()=>host,getEditor:()=>editor,isReady:()=>Boolean(ready&&source),isBusy:()=>Boolean(busy||crop.pending()||resize.pending()||filters.pending()),onChange:state=>nativeChange(state),onPending:()=>writePending(),onError:()=>writeError()});
  const nativeChange=state=>{if(host&&controller&&!controller.signal.aborted){nativeState=state;photoAdjustments=photoAdjustmentsFromState(state);filterStrength=filterStrengthFromState(state);review.observe(state);paint();notify();}};
  const writePending=()=>{if(host&&controller&&!controller.signal.aborted){paint();notify();}};
  const writeError=()=>{if(host&&controller&&!controller.signal.aborted){error=tr('adjustmentError');paint();}};
  const crop=createImagePostprocessingCrop({getEditor:()=>editor,isReady:()=>Boolean(ready&&source),isBusy:()=>Boolean(busy||adjustments.pending()||filters.pending()||resize.pending()),onChange:nativeChange,onPending:writePending,onError:writeError});
  const resize=createImagePostprocessingResize({getEditor:()=>editor,isReady:()=>Boolean(ready&&source),isBusy:()=>Boolean(busy||adjustments.pending()||filters.pending()||crop.pending()),tr,onChange:nativeChange,onPending:writePending,onError:writeError});
  const filters=createImagePostprocessingFilters({getEditor:()=>editor,getSource:()=>source,isVisible:()=>host?.querySelector('.ipp-workspace')?.dataset.ippTool==='filters',isReady:()=>Boolean(ready&&source),isBusy:()=>Boolean(busy||adjustments.pending()||crop.pending()||resize.pending()),onChange:nativeChange,onPending:writePending,onError:writeError});
  const pendingWrites=()=>adjustments.pending()||crop.pending()||resize.pending()||filters.pending();
  const signature=createImagePostprocessingSignature({fetcher,esc,getEnvironmentId:()=>environmentId(),onChange:()=>{if(source)changed();},isBusy:()=>Boolean(busy||!ready||!source)});
  const review=createImagePostprocessingReview({tr,onModeChange:mode=>{reviewMode=mode;for(const button of host?.querySelectorAll('[data-ipp-view]')||[])button.setAttribute('aria-pressed',String(button.dataset.ippView===mode));},onAvailabilityChange:()=>{if(host)syncWorkbench();}});
  const viewport=createImagePostprocessingViewport({getEditor:()=>editor,getHost:()=>host?.querySelector('[data-ipp-editor]'),onViewChange:value=>{viewState=value;decorateViewControls();}});
  const viewPan=createImagePostprocessingPan({getHost:()=>host?.querySelector('[data-ipp-editor]'),panBy:(dx,dy)=>viewport.panBy(dx,dy),zoomBy:(factor,anchor)=>viewport.zoomBy(factor,anchor),canPan:()=>Boolean(ready&&!busy&&viewState.canZoom),onChange:()=>decorateViewControls()});
  const current = own => Boolean(host && epoch === own && !controller?.signal.aborted);
  const sourceCurrent = (own, revision) => current(own) && sourceRevision === revision;
  const notify = () => onStateChange(getSessionState());
  const selectedLut = () => luts.find(row => row.id === lutId);
  const environmentId = () => {
    const value = executionEnvironment ?? getExecutionEnvironment();
    return text(typeof value === 'string' ? value : value?.environmentId);
  };
  const hdrReady = () => Boolean(hdrCapabilities?.available && hdrCapabilities.environmentId === environmentId());
  function closeOutputSettings({restoreFocus=false}={}){
    const menu=host?.querySelector('.ipp-output-menu');if(!menu?.open)return false;
    menu.open=false;if(restoreFocus)menu.querySelector('summary')?.focus({preventScroll:true});return true;
  }
  function decorateViewControls(){
    tools.sync();
    syncWorkbench();
    refreshNativePresentation();
    const zoomOut=host?.querySelector('.FIE_topbar-zoom-out-btn'),label=host?.querySelector('.FIE_topbar-zoom-label');
    if(!zoomOut||!label)return;
    const group=zoomOut.parentElement;
    if(!group.querySelector('[data-ipp-action="fit"]')){
      const doc=host.ownerDocument;
      for(const [action,key] of [['fit','viewFit'],['actual','viewActual'],['pan','viewPan']]){const button=doc.createElement('button');button.type='button';button.className='button ipp-view-button';button.dataset.ippAction=action;button.textContent=tr(key);group.insertBefore(button,zoomOut);}
      const note=doc.createElement('small');note.className='ipp-crop-view-note';note.dataset.ippCropView='';note.textContent=tr('cropViewHelp');group.append(note);
    }
    for(const button of group.querySelectorAll('.ipp-view-button')){button.disabled=Boolean(busy||!viewState.canZoom);button.title=tr(button.dataset.ippAction==='pan'?'viewPanHelp':button.dataset.ippAction==='actual'?'viewActualHelp':'viewHelp');if(button.dataset.ippAction==='pan')button.setAttribute('aria-pressed',String(viewPan.enabled));}
    for(const button of group.querySelectorAll('.FIE_topbar-zoom-in-btn,.FIE_topbar-zoom-out-btn'))button.disabled=Boolean(busy||!viewState.canZoom);
    viewPan.refresh();
    const note=host.querySelector('[data-ipp-crop-view]'),tabs=host.querySelector('.FIE_tabs');
    if(note){if(tabs&&note.parentElement!==tabs)tabs.append(note);note.hidden=!viewState.cropActive;}
    label.dataset.ippViewLabel=tr('viewScale');label.dataset.ippViewPercent=(viewState.percent||100)+'%';label.title=tr('viewHelp');label.setAttribute('role','status');label.removeAttribute('tabindex');label.removeAttribute('aria-disabled');
    label.setAttribute('aria-label',tr('viewScale')+' '+label.dataset.ippViewPercent);
    const dimensions=host.querySelector('.FIE_topbar-center-options label[title]:not(.FIE_topbar-zoom-label)');if(dimensions)dimensions.dataset.ippOutputLabel=tr('savedPixels');
    const reset=host.querySelector('.FIE_resize-reset-button');if(reset){reset.title=tr('resetResize');reset.setAttribute('aria-label',tr('resetResize'));}
  }
  function refreshNativePresentation(){
    if(!host||!editor||!ready||nativeReadPending)return;
    nativeReadPending=true;const own=epoch,revision=sourceRevision,owner=editor;
    queueMicrotask(()=>{
      if(!sourceCurrent(own,revision)||editor!==owner){nativeReadPending=false;return;}
      owner.updateState?.(state=>{nativeReadPending=false;if(sourceCurrent(own,revision)&&editor===owner){nativeState=state;adjustments.observe(state);review.observe(state);syncWorkbench();}return null;});
    });
  }
  function syncWorkbench(){
    if(!host)return;
    const selectedTool=host.querySelector('.ipp-workspace')?.dataset.ippTool||'color',context={source,designState:nativeState||designState,photoAdjustments,filterStrength,filterName:filters.getState().label,lutId,lutStrength,lutName:imageLutName(selectedLut())||lutId,signature:signature.summary(),tr};
    const workspace=host.querySelector('.ipp-workspace');
    workspace.dataset.ippViewMode=previewVisible?'lut-preview':reviewMode;
    workspace.dataset.ippHasImage=String(Boolean(source));
    const instructionKey=({transform:'transformRequiresImage',color:'colorRequiresImage',filters:'filtersRequireImage',lut:'lutRequiresImage',resize:'resizeRequiresImage'})[selectedTool]||'imageRequired';
    const emptyTool=host.querySelector('[data-ipp-empty-tool-note]');emptyTool.hidden=Boolean(source);emptyTool.textContent=source?'':tr(instructionKey);
    const markup=renderImagePostprocessingSummary({...context,selectedTool,busy:Boolean(busy),escapeHtml:esc}),slot=host.querySelector('[data-ipp-summary]');
    if(slot&&slot.innerHTML!==markup)slot.innerHTML=markup;
    for(const row of imagePostprocessingSummaryRows(context)){const button=host.querySelector('.ipp-tool[data-ipp-tool="'+row.id+'"]');if(button)button.dataset.changed=String(row.changed);}
    const dimensions=imagePostprocessingOutputDimensions(context),size=dimensions?tr('sourceDimensions',dimensions):'—';
    host.querySelector('[data-ipp-output-dimensions]').textContent=size;host.querySelector('[data-ipp-canvas-size]').textContent=source?size:'';
    adjustments.sync(nativeState||undefined);
    crop.sync(nativeState||undefined,source);resize.sync(nativeState||undefined,source);filters.sync(nativeState||undefined);
    host.querySelector('[data-ipp-resize-diagram]').hidden=selectedTool!=='resize'||!source;
    for(const button of host.querySelectorAll('[data-ipp-view]')){button.disabled=Boolean(busy||pendingWrites()||!source||!ready||button.dataset.ippView!=='edit'&&!review.getState().canCompare);button.setAttribute('aria-pressed',String(!previewVisible&&button.dataset.ippView===reviewMode));}
    const lutTab=host.querySelector('[data-ipp-action="show-lut-preview"]');lutTab.hidden=!source||selectedTool!=='lut'&&!previewVisible;lutTab.disabled=Boolean(busy||!preview);lutTab.setAttribute('aria-pressed',String(previewVisible));
    for(const button of host.querySelectorAll('.ipp-canvas-toolbar [data-ipp-action]')){
      const action=button.dataset.ippAction,native=action==='undo'?host.querySelector('.FIE_topbar-undo-button'):action==='redo'?host.querySelector('.FIE_topbar-redo-button'):null;
      button.disabled=Boolean(busy||!ready||!source||action==='show-lut-preview'&&!preview||((action==='undo'||action==='redo')&&pendingWrites())||(native&&(native.disabled||native.getAttribute('aria-disabled')==='true')));
      if(action==='pan')button.setAttribute('aria-pressed',String(viewPan.enabled));
    }
    const surface=host.querySelector('[data-ipp-editor] .konvajs-content');if(surface&&ready){review.mount(surface);crop.mountCanvas(surface);resize.mountCanvas?.(surface);signature.mountCanvas(surface);}
    signature.sync({visible:selectedTool==='signature'&&Boolean(source&&ready),onCanvas:!previewVisible&&reviewMode==='edit'});
    review.setMode(previewVisible?'edit':reviewMode);
    const lutList=host.querySelector('[data-ipp-lut-list]'),lutMarkup=renderImageLutList({items:luts,selectedId:lutId,tr,escapeHtml:esc});if(lutList.innerHTML!==lutMarkup)lutList.innerHTML=lutMarkup;
    for(const canvas of lutList.querySelectorAll('[data-ipp-lut-swatch]'))paintImageLutRamp(canvas,luts.find(row=>row.id===canvas.dataset.ippLutSwatch)?.swatch);
    for(const button of lutList.querySelectorAll('button'))button.disabled=Boolean(busy||pendingWrites()||!source||!ready);
    const previewStatus=host.querySelector('[data-ipp-lut-preview-status]');previewStatus.textContent=preview?tr(previewStale?'lutOlder':'lutLatest'):'';previewStatus.dataset.stale=String(previewStale);
    const ramp=host.querySelector('[data-ipp-lut-ramp-overlay]'),rampLut=luts.find(row=>row.id===(previewVisible?preview?.lutId:lutId));ramp.hidden=!source||selectedTool!=='lut'||!rampLut?.swatch?.length;
    if(!ramp.hidden){host.querySelector('[data-ipp-lut-ramp-title]').textContent=imageLutName(rampLut);paintImageLutRamp(host.querySelector('[data-ipp-lut-before-ramp]'),[[0,0,0],[255,255,255]]);paintImageLutRamp(host.querySelector('[data-ipp-lut-after-ramp]'),rampLut.swatch,previewVisible?preview.lutStrength:lutStrength);}
  }
  function getSessionState() { return { hasSource: Boolean(source), sourceId: source?.id || '', environmentId: '', dirty, canChangeSource: !busy&&!pendingWrites(), loading: busy === 'loading', busy: Boolean(busy||pendingWrites()) }; }
  function captured() {
    if (!editor || !ready) return null;
    const value = editor.getCurrentImgData({ extension: 'png' }, 1, true);
    try {
      if (!value?.imageData?.imageCanvas && !imageDataUrl(value?.imageData?.imageBase64)) return null;
      const dataUrl = value.imageData.imageCanvas?.toDataURL('image/png') || value.imageData.imageBase64;
      const capturedState=copy(value.designState||{});photoAdjustments=photoAdjustmentsFromState(capturedState,photoAdjustments);filterStrength=filters.exportStrength(nativeState||capturedState);
      // The service only reuses source bytes for its known empty design state.
      // Retain explicit photographic provenance on rendered requests so an
      // otherwise-empty native state cannot discard the actual edited pixels.
      return { dataUrl, designState: { ...prepareFilterDesignState(preparePhotoDesignState(capturedState)), imgSrc: source.url,...(Object.values(photoAdjustments).some(Boolean)?{awiwPhotoAdjustments:photoAdjustments}:{}),...(filterStrength!==1?{filterStrength}:{}) } };
    } finally { value?.hideLoadingSpinner?.(); }
  }
  function exportState() {
    try { const output = captured(); if (output) designState = prepareFilterDesignState(preparePhotoDesignState(output.designState)); } catch { /* Retain the latest successfully captured instructions. */ }
    return restoreImagePostprocessingDraft({ source, designState: imagePostprocessingDraftGeometry(designState, source), photoAdjustments,filterStrength, signature: signature.exportState(), savedResult:saved?{...saved,sourceId:source?.id}:null, lutId, lutStrength, outputFormat, targetNits, hdrBackground, dirty });
  }
  async function request(path, body) {
    const response = await fetcher(API + path, { signal: controller?.signal, method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result?.error?.message || (typeof result?.error === 'string' ? result.error : tr('error')));
    return result;
  }
  function outputControls() {
    return `<section class="ipp-output"><h3>${esc(tr('output'))}</h3><label class="ipp-output-format"><span>${esc(tr('outputFormat'))}</span><select class="sr-only" data-ipp-output aria-label="${esc(tr('outputFormat'))}"><option value="png">${esc(tr('outputPng'))}</option><option value="hdr-avif">${esc(tr('outputHdr'))}</option></select></label><div class="ipp-format-options" role="group" aria-label="${esc(tr('outputFormat'))}"><button type="button" class="button" data-ipp-format="png" aria-pressed="true">PNG</button><button type="button" class="button" data-ipp-format="hdr-avif" aria-pressed="false">HDR AVIF</button></div><div data-ipp-hdr hidden><label class="ipp-target-nits"><span>${esc(tr('targetNits'))}</span><input type="number" min="100" max="2000" step="1" value="650" data-ipp-nits></label><label class="ipp-hdr-background"><span>${esc(tr('hdrBackground'))}</span><input type="color" value="#ffffff" data-ipp-hdr-background aria-label="${esc(tr('hdrBackground'))}"></label><p class="ipp-hdr-help">${esc(tr('hdrBackgroundHelp'))}</p><p class="ipp-hdr-help">${esc(tr('hdrHelp'))}</p><p data-ipp-hdr-status role="status" aria-live="polite"></p><button type="button" class="button" data-ipp-action="hdr-refresh">${esc(tr('hdrCheck'))}</button></div></section>`;
  }
  // The empty stage lays out the pictures made lately; one click brings a picture into the light.
  async function loadRecentPictures() {
    const box=host?.querySelector('[data-es-prints]');if(!box||box.dataset.loaded)return;box.dataset.loaded='true';
    try{
      const response=await fetcher('/api/gallery/images?limit=40&mediaType=image',{headers:{Accept:'application/json'}});if(!response.ok)throw new Error('recent pictures');
      const data=await response.json();
      const items=(Array.isArray(data.items)?data.items:[]).filter(item=>item&&typeof item.id==='string'&&typeof item.thumbnailUrl==='string'&&!['video','audio'].includes(item.mediaType)&&item.availability!=='missing'&&item.width>0&&item.height>0).slice(0,6);
      if(!box.isConnected||!items.length)return;
      box.innerHTML=items.map(item=>`<button type="button" class="es-print" data-ipp-action="add-recent" data-asset-id="${esc(item.id)}" title="${esc(item.name||'')}" style="--es-ratio:${Math.min(1.6,Math.max(.66,item.width/item.height)).toFixed(3)}"><img alt="${esc(item.name||'')}" src="${esc(item.thumbnailUrl)}" loading="lazy"></button>`).join('');
      const note=host.querySelector('[data-es-recent-note]');if(note)note.hidden=false;
    }catch{delete box.dataset.loaded;}
  }
  function shell() {
    return imagePostprocessingWorkbench({tr,esc,renderSaveButton,outputControls});
  }
  function paint() {
    if (!host) return;
    host.querySelector('.ipp-workspace')?.setAttribute('aria-busy', String(Boolean(busy)));
    const empty = host.querySelector('[data-ipp-empty]'); empty.hidden = Boolean(source && ready);
    const emptySource=host.querySelector('[data-ipp-empty-source]');emptySource.hidden=Boolean(source);
    if(!source&&!busy)void loadRecentPictures();
    // The stage is lit by the picture being edited.
    const wash=host.querySelector('[data-es-wash]');if(wash){const washUrl=source?.url||'';if((wash.getAttribute('src')||'')!==washUrl){if(washUrl)wash.setAttribute('src',washUrl);else wash.removeAttribute('src');}wash.classList.toggle('is-shown',Boolean(washUrl));}
    const emptyStatus=host.querySelector('[data-ipp-empty-status]');emptyStatus.hidden=!busy&&!source;emptyStatus.textContent=busy==='loading'?tr('loading'):source&&!ready?tr('loadingEditor'):'';
    for(const control of host.querySelectorAll('[data-ipp-action="add-assets"],[data-ipp-action="add-file"]'))control.disabled=Boolean(busy);
    for(const control of host.querySelectorAll('[data-ipp-flip]'))control.disabled=Boolean(busy||!source||!ready);
    const sourceBox = host.querySelector('[data-ipp-source]'); sourceBox.innerHTML = source ? `<strong title="${esc(source.name || source.id)}">${esc(getWorkTitle()||source.name || source.id)}</strong><small>${esc(tr('sourceDimensions', source))}</small><small class="ipp-preserved">${esc(tr('originalPreserved'))}</small>` : '';
    const hdrSourceNote = host.querySelector('[data-ipp-hdr-source-note]');
    hdrSourceNote.hidden = !source?.sdrFromHdr;
    hdrSourceNote.textContent = source?.sdrFromHdr ? tr(outputFormat === 'hdr-avif' ? 'hdrSourceReexport' : 'hdrSourceSdrSave') : '';
    const select = host.querySelector('[data-ipp-lut]');
    const options = [{ id: '', name: tr('lutNone') }, ...luts];
    if (lutId && !selectedLut()) options.push({ id: lutId, name: lutId });
    const optionHTML = options.map(row => `<option value="${esc(row.id)}" ${row.id === lutId ? 'selected' : ''}>${esc(imageLutName(row))}</option>`).join('');
    if (select.innerHTML !== optionHTML) select.innerHTML = optionHTML;
    select.disabled = Boolean(busy||pendingWrites()||!source||!ready); select.value = lutId;
    const strength = host.querySelector('[data-ipp-strength]'); strength.value = String(Math.round(lutStrength * 100)); strength.disabled = Boolean(busy || pendingWrites() || !source || !ready || !lutId);
    host.querySelector('[data-ipp-strength-value]').textContent = Math.round(lutStrength * 100) + '%';
    host.querySelector('[data-ipp-lut-file]').disabled = Boolean(busy||pendingWrites()||!source||!ready);
    host.querySelector('[data-ipp-action="preview"]').disabled = Boolean(busy || pendingWrites() || !source || !ready || !lutId);
    host.querySelector('[data-ipp-action="save"]').disabled = Boolean(busy || pendingWrites() || !source || !ready || outputFormat === 'hdr-avif' && (hdrChecking || !hdrReady()));
    host.querySelector('[data-ipp-action="save"]').textContent = tr(outputFormat === 'hdr-avif' ? busy === 'saving' ? 'hdrSaving' : 'hdrSave' : busy === 'saving' ? 'saving' : 'save');
    const message = host.querySelector('[data-ipp-error]'); message.hidden = !error; message.textContent = error;
    const savedCurrent=Boolean(saved&&!dirty);
    paintComposerExecution(host.querySelector('[data-ipp-execution]'),{state:error?'failed':busy?'running':savedCurrent?'complete':ready?'ready':'blocked',active:Boolean(busy),title:busy?tr({loading:'loading',saving:'saving',preview:'previewing',import:'importing'}[busy]||'loadingEditor'):tr('originalPreserved'),detail:''});
    host.querySelector('[data-ipp-status]').title=tr('saveHelp');
    host.querySelector('[data-ipp-preview]').hidden = !previewVisible;
    const previewImage = host.querySelector('[data-ipp-preview-image]'); if (preview && previewImage.getAttribute('src') !== preview.dataUrl) previewImage.src = preview.dataUrl;
    host.querySelector('[data-ipp-stale]').hidden = !previewStale;
    const format = host.querySelector('[data-ipp-output]'); format.value = outputFormat; format.disabled = Boolean(busy||!source||!ready);
    const outputLabel=host.querySelector('[data-ipp-output-label]');if(outputLabel)outputLabel.textContent=outputFormat==='hdr-avif'?'HDR AVIF':'PNG';
    for(const button of host.querySelectorAll('[data-ipp-format]')){button.disabled=Boolean(busy||!source||!ready);button.setAttribute('aria-pressed',String(button.dataset.ippFormat===outputFormat));}
    host.querySelector('[data-ipp-hdr]').hidden = outputFormat !== 'hdr-avif';
    const nits = host.querySelector('[data-ipp-nits]');
    if (nits !== host.ownerDocument.activeElement) nits.value = String(targetNits);
    nits.disabled = Boolean(busy);
    const background = host.querySelector('[data-ipp-hdr-background]'); background.value = hdrBackground; background.disabled = Boolean(busy);
    const capability = hdrCapabilities?.environmentId === environmentId() ? hdrCapabilities : null;
    host.querySelector('[data-ipp-hdr-status]').textContent = hdrChecking ? tr('hdrChecking') : hdrReady() ? tr('hdrReady') : capability?.reason || tr(environmentId() ? 'hdrUnavailable' : 'hdrEnvironment');
    host.querySelector('[data-ipp-action="hdr-refresh"]').disabled = Boolean(busy || hdrChecking);
    const result = host.querySelector('[data-ipp-result]'); result.hidden = !saved;
    decorateViewControls();
    const tool=host.querySelector('.ipp-workspace')?.dataset.ippTool;
    host.querySelector('[data-ipp-property-title]').title=!source?tr(({transform:'transformRequiresImage',color:'colorRequiresImage',filters:'filtersRequireImage',resize:'resizeRequiresImage'})[tool]||'imageRequired'):'';
    if (saved && result.dataset.assetId !== saved.assetId) {
      result.dataset.assetId = saved.assetId;
      const isHdr = saved.format === 'avif' || saved.postprocessing?.hdr || saved.previewUrl;
      result.innerHTML = `<img src="/api/gallery/images/${encodeURIComponent(saved.assetId)}/thumbnail" alt=""><span class="ipp-saved-message" title="${esc(isHdr?tr('hdrPreviewHelp'):tr('savedReopenHelp'))}"><strong>${esc(tr('lastSaved'))}</strong><small>${esc(saved.width&&saved.height?tr('sourceDimensions',saved):tr('savedShort'))}</small></span>${renderComposerIconButton({icon:'arrow-up-right',label:tr('openAsset'),attributes:'data-ipp-action="asset"'})}${renderComposerIconButton({icon:'pencil',label:tr('editSaved'),attributes:'data-ipp-action="reopen"'})}`;
    }
  }
  function changed() { dirty = true; previewStale = Boolean(preview); previewVersion++; error = ''; paint(); notify(); }
  async function checkHdrCapabilities() {
    const own = epoch, revision = ++hdrRevision, id = environmentId();
    hdrCapabilities = null;
    if (!id) { hdrChecking = false; hdrCapabilities = { environmentId: '', available: false, reason: tr('hdrEnvironment') }; paint(); return false; }
    hdrChecking = true; paint();
    try {
      const result = await request('/hdr-capabilities?environmentId=' + encodeURIComponent(id));
      if (!current(own) || revision !== hdrRevision || id !== environmentId()) return false;
      hdrCapabilities = { environmentId: id, available: result.available === true, reason: text(result.reason, 2000) };
      return hdrCapabilities.available;
    } catch (problem) {
      if (current(own) && revision === hdrRevision && id === environmentId()) hdrCapabilities = { environmentId: id, available: false, reason: problem.message || tr('hdrUnavailable') };
      return false;
    } finally { if (current(own) && revision === hdrRevision) { hdrChecking = false; paint(); } }
  }
  function setExecutionEnvironment(value) {
    const before = environmentId();
    executionEnvironment = value && typeof value === 'object' ? { environmentId: text(value.environmentId), executionBinding: value.executionBinding } : typeof value === 'string' ? value : null;
    if (environmentId() !== before || hdrCapabilities && hdrCapabilities.environmentId !== environmentId()) { hdrRevision++; hdrCapabilities = null; hdrChecking = false; }
    paint();
    return outputFormat === 'hdr-avif' && host ? checkHdrCapabilities() : Promise.resolve(true);
  }
  function clearDeferredEditor() {
    deferredEditor?.observer.disconnect(); deferredEditor = null;
  }
  function editorIsVisible() {
    const bounds = host?.querySelector('[data-ipp-editor]')?.getBoundingClientRect();
    return Boolean(bounds && bounds.width > 0 && bounds.height > 0);
  }
  function deferEditorUntilVisible(own, revision) {
    clearDeferredEditor();
    const element = host?.querySelector('[data-ipp-editor]');
    const Observer = host?.ownerDocument.defaultView?.ResizeObserver || globalThis.ResizeObserver;
    if (!element || !Observer) return false;
    const deferred = { observer: null };
    deferred.observer = new Observer(() => {
      if (deferredEditor !== deferred || !sourceCurrent(own, revision)) return;
      if (!editorIsVisible()) return;
      clearDeferredEditor(); busy = 'loading'; paint(); notify();
      void startEditor(own, revision).finally(() => {
        if (sourceCurrent(own, revision)) { busy = ''; paint(); notify(); }
      });
    });
    deferredEditor = deferred;
    deferred.observer.observe(element);
    return true;
  }
  async function startEditor(own = epoch, revision = sourceRevision) {
    if (!source || !sourceCurrent(own, revision)) return;
    clearDeferredEditor();
    toolbarObserver?.disconnect(); toolbarObserver=null; review.dispose();nativeState=null;nativeReadPending=false;photoAttached=false;adjustments.observe({...designState,imgSrc:source.url,finetunesProps:{...designState?.finetunesProps,awiwPhotoAdjustments:photoAdjustments}});viewPan.dispose(); viewport.dispose(); editor?.terminate?.(); editor=null;
    ready = false; paint();
    // Retained basic drafts can belong to a saved Create/AI work. Their source
    // and instructions are valid without starting a zero-size vendor canvas.
    if (!editorIsVisible()) return deferEditorUntilVisible(own, revision);
    try {
      const Constructor = await loadEditor(); if (!sourceCurrent(own, revision)) return;
      if (!editorIsVisible()) return deferEditorUntilVisible(own, revision);
      const translations = { ...(getLocale() === 'ko' ? filerobotKoreanMessages : {}), adjustTab:tr('adjust'),finetuneTab:tr('finetune'),filtersTab:tr('filters'),resize:tr('resize'),resizeTab:tr('resize') };
      editor = new Constructor(host.querySelector('[data-ipp-editor]'), {
        source: source.url, loadableDesignState: designState || undefined,
        useBackendTranslations: false, useCloudimage: false, noCrossOrigin: true,
        defaultSavedImageType: 'png', defaultSavedImageName: 'AWIW-image', savingPixelRatio: 1,
        removeSaveButton: true, showBackButton: false, avoidChangesNotSavedAlertOnLeave: true,
        tabsIds: ['Adjust', 'Finetune', 'Filters', 'Resize'], defaultTabId: 'Finetune', defaultToolId: 'Brightness',
        observePluginContainerSize: true, awiwCropZoom: true, theme: editorTheme(host), language: getLocale(), translations,
        onModify: state => { if(!sourceCurrent(own,revision))return;nativeState=state;if(photoAttached){photoAdjustments=photoAdjustmentsFromState(state);filterStrength=filterStrengthFromState(state);}adjustments.observe(state);filters.observe(state);review.observe(state);const authored=viewport.observeDesignState(state);if (ready && authored && (dirty || state?.haveNotSavedChanges !== false)) changed();else syncWorkbench(); },
        onSave: () => {},
      });
      editor.render();
      viewPan.mount();
      const Observer=host.ownerDocument.defaultView?.MutationObserver;
      if(Observer){
        toolbarObserver=new Observer(records=>{
          // Canvas overlays are owned by this workbench. Their labels must not
          // re-enter the native toolbar observer and starve browser input.
          if(records.some(record=>!record.target?.closest?.('.ipp-review,.ipp-crop-guides,.ipp-resize-output-frame,.isg-layer')))decorateViewControls();
        });
        toolbarObserver.observe(host.querySelector('[data-ipp-editor]'),{childList:true,subtree:true,attributes:true,attributeFilter:['aria-selected']});
      }
      const initialized=await viewport.start(designState,{sourceUrl:source.url});
      if(!sourceCurrent(own,revision))return;
      if(!initialized)throw new Error(tr('imageNotReady'));
      ready = true;const restoredPhoto=await adjustments.restore(photoAdjustments);if(!sourceCurrent(own,revision))return false;if(!restoredPhoto)throw new Error(tr('adjustmentError'));const restoredFilter=await filters.restore(filterStrength);if(!sourceCurrent(own,revision))return false;if(!restoredFilter)throw new Error(tr('adjustmentError'));photoAttached=true;editor.updateState?.(state=>{if(sourceCurrent(own,revision)){nativeState=state;adjustments.observe(state);filters.observe(state);review.observe(state);}return null;});paint(); return true;
    } catch (problem) { if (sourceCurrent(own, revision)) { ready = false; error = problem.message || tr('editorError'); paint(); } return false; }
  }
  async function loadLuts(own = epoch) {
    try { const result = await request('/luts'); if (current(own)) { luts = Array.isArray(result.items) ? result.items : []; paint(); } } catch { /* A source can still be edited without an imported LUT. */ }
  }
  async function open({ request: selection, assetId, dataUrl, imageDataUrl: imageData, name } = {}) {
    selection ||= { assetId, dataUrl: dataUrl || imageData, name };
    if (!host || busy || pendingWrites()) return false;
    closeOutputSettings();
    const own = epoch, revision = ++sourceRevision;
    clearDeferredEditor();
    busy = 'loading'; error = ''; paint(); notify();
    try {
      const characterContext = getCharacterContext();
      const result = await request('/sources', { ...(selection.characterSource ? { characterSource: selection.characterSource } : selection.assetId ? { assetId: selection.assetId } : { dataUrl: selection.dataUrl || selection.imageDataUrl, name: selection.name }), ...(characterContext ? { characterContext } : {}) });
      if (!sourceCurrent(own, revision)) return false;
      const next = sourceRecord(result.source || result); if (!next) throw new Error(tr('sourceError'));
      source = next; designState = null; photoAdjustments=normalizePhotoAdjustments();filterStrength=1; lutId = ''; lutStrength = 1; outputFormat = 'png'; targetNits = 650; hdrBackground = '#ffffff'; preview = null; previewVisible = false; previewStale = false; dirty = false; saved = null; signature.restore(null);
      const started = await startEditor(own, revision); return sourceCurrent(own, revision) && Boolean(started);
    } catch (problem) { if (sourceCurrent(own, revision)) { error = problem.message || tr('sourceError'); paint(); } return false; }
    finally { if (sourceCurrent(own, revision)) { busy = ''; paint(); notify(); } }
  }
  async function process(action) {
    if (!host || busy || pendingWrites() || !source) return false;
    const hdrSave = action === 'save' && outputFormat === 'hdr-avif';
    if (hdrSave && (hdrChecking || !hdrReady())) { error = hdrCapabilities?.reason || tr(environmentId() ? 'hdrUnavailable' : 'hdrEnvironment'); paint(); return false; }
    const own = epoch, revision = sourceRevision, version = previewVersion, saveContext = action === 'save' ? getSaveContext() : null;
    busy = action === 'save' ? 'saving' : 'preview'; error = ''; paint(); notify();
    try {
      const output = captured(); if (!output) throw new Error(tr('imageNotReady'));
      designState = prepareFilterDesignState(preparePhotoDesignState(output.designState));
      const stamp = signature.placement();
      const result = await request(hdrSave ? '/hdr' : '/' + action, { sourceId: source.id, ...output, lutId, lutStrength, ...(stamp ? { signature: stamp } : {}), ...(hdrSave ? { environmentId: environmentId(), executionBinding: (executionEnvironment ?? getExecutionEnvironment())?.executionBinding, targetNits, hdrBackground } : {}) });
      if (!sourceCurrent(own, revision)) return false;
      if (action === 'preview') {
        if (!imageDataUrl(result.dataUrl)) throw new Error(tr('error'));
        preview = {...result,lutId,lutStrength}; previewVisible = true; previewStale = version !== previewVersion;
      } else {
        if (!result.assetId) throw new Error(tr('error'));
        saved = result; dirty = false; onSaved(result, saveContext);
      }
      return true;
    } catch (problem) { if (sourceCurrent(own, revision)) error = problem.message || tr('error'); return false; }
    finally { if (sourceCurrent(own, revision)) { busy = ''; paint(); notify(); } }
  }
  async function importLut(file) {
    if (!file || busy || pendingWrites() || !source || !ready) return;
    if (!/\.cube$/i.test(file.name) || file.size > 10 * 1024 * 1024) { error = tr('lutError'); paint(); return; }
    const own = epoch, revision = sourceRevision; busy = 'import'; error = ''; paint();
    try {
      const result = await request('/luts', { name: file.name, content: await file.text() });
      if (!sourceCurrent(own, revision)) return;
      const row = result.lut || result; if (typeof row.id !== 'string') throw new Error(tr('lutError'));
      luts = [row, ...luts.filter(item => item.id !== row.id)]; lutId = row.id; changed();
    } catch (problem) { if (sourceCurrent(own, revision)) error = problem.message || tr('lutError'); }
    finally { if (sourceCurrent(own, revision)) { busy = ''; paint(); notify(); } }
  }
  async function exportImage() {
    if (!host || busy || pendingWrites() || !source) throw new Error(tr('imageNotReady'));
    const own = epoch, revision = sourceRevision;
    busy = 'preview'; error = ''; paint();
    try {
      const output = captured(); if (!output) throw new Error(tr('imageNotReady'));
      designState = prepareFilterDesignState(preparePhotoDesignState(output.designState));
      if (!lutId || lutStrength === 0) return { dataUrl: output.dataUrl, name: source.name || 'AWIW-image.png' };
      const result = await request('/preview', { sourceId: source.id, ...output, lutId, lutStrength });
      if (!sourceCurrent(own, revision)) throw new DOMException('Image editor changed.', 'AbortError');
      if (!imageDataUrl(result.dataUrl)) throw new Error(tr('error'));
      return { dataUrl: result.dataUrl, name: source.name || 'AWIW-image.png' };
    } finally { if (sourceCurrent(own, revision)) { busy = ''; paint(); } }
  }
  function unmount() {
    closeOutputSettings();
    if (editor && ready) exportState();
    sourceRevision++; epoch++; hdrRevision++; hdrChecking = false; controller?.abort(); controller = null;
    clearDeferredEditor();toolbarObserver?.disconnect();toolbarObserver=null;adjustments.dispose();crop.dispose();resize.dispose();filters.dispose();signature.dispose();review.dispose();nativeState=null;nativeReadPending=false;viewPan.dispose();viewport.dispose();editor?.terminate?.(); editor = null; ready = false; host = null; busy = '';
  }
  function mount(element) {
    unmount(); host = element; controller = new AbortController(); host.innerHTML = shell();
    adjustments.mount(host.querySelector('[data-ipp-adjustments]'));
    crop.mount(host.querySelector('[data-ipp-crop]'));resize.mount(host.querySelector('[data-ipp-resize]'),host.querySelector('[data-ipp-resize-diagram]'));filters.mount(host.querySelector('[data-ipp-filters]'));signature.mount(host.querySelector('[data-ipp-signature]'));
    const signal = controller.signal;
    bindEditStageTouch(host,{signal});
    host.ownerDocument.addEventListener('click',event=>{const menu=host?.querySelector('.ipp-output-menu');if(menu?.open&&!menu.contains(event.target))closeOutputSettings();},{capture:true,signal});
    host.addEventListener('keydown',event=>{if(event.key==='Escape'&&closeOutputSettings({restoreFocus:true})){event.preventDefault();event.stopPropagation();}},{capture:true,signal});
    host.addEventListener('click',event=>{
      const button=event.target.closest('.FIE_topbar-zoom-in-btn,.FIE_topbar-zoom-out-btn');
      if(!button)return;
      event.preventDefault();event.stopImmediatePropagation();
      if(!busy&&viewState.canZoom)viewport.zoomBy(button.matches('.FIE_topbar-zoom-in-btn')?1.1:1/1.1);
    },{capture:true,signal});
    host.addEventListener('click', event => {
      const tool=event.target.closest('button[data-ipp-tool]');if(tool){if(tool.dataset.ippTool!=='lut')previewVisible=false;tools.choose(tool.dataset.ippTool);paint();return;}
      const property=event.target.closest('[data-ipp-native-property]');if(property){tools.chooseProperty(Number(property.dataset.ippNativeProperty));return;}
      const flip=event.target.closest('[data-ipp-flip]');if(flip){tools.flip(flip.dataset.ippFlip);return;}
      const action = event.target.closest('[data-ipp-action]')?.dataset.ippAction;
      const mode=event.target.closest('button[data-ipp-view]')?.dataset.ippView;if(mode&&!busy&&!pendingWrites()&&source&&ready){previewVisible=false;if(review.setMode(mode))reviewMode=mode;paint();return;}
      const format=event.target.closest('[data-ipp-format]')?.dataset.ippFormat;if(format&&!busy&&source&&ready){outputFormat=format==='hdr-avif'?'hdr-avif':'png';changed();if(outputFormat==='hdr-avif')void checkHdrCapabilities();return;}
      if(action==='reset-color'&&!busy)adjustments.reset();
      if(action==='undo'&&!busy&&!pendingWrites())host.querySelector('.FIE_topbar-undo-button')?.click();
      if(action==='redo'&&!busy&&!pendingWrites())host.querySelector('.FIE_topbar-redo-button')?.click();
      if(action==='reset-crop'&&!busy)void crop.reset();
      if(action==='reset-filter'&&!busy)void filters.reset();
      if(action==='reset-size'&&!busy)void resize.reset();
      const lutRow=event.target.closest('[data-ipp-lut-id]');if(lutRow&&!busy&&!pendingWrites()&&source&&ready){lutId=lutRow.dataset.ippLutId;changed();return;}
      if(action==='show-lut-preview'&&!busy&&preview){previewVisible=true;paint();return;}
      if (action === 'back' && !busy) onBack();
      if ((action === 'add-assets' || action === 'add-file') && !busy) onAddSource(action === 'add-assets' ? 'assets' : 'file');
      if (action === 'add-recent' && !busy) { const assetId = event.target.closest('[data-ipp-action="add-recent"]')?.dataset.assetId; if (assetId) onAddSource('asset', assetId); }
      if (action === 'preview') void process('preview');
      if (action === 'save') void process('save');
      if (action === 'editing') { previewVisible = false; paint(); }
      if (action === 'asset' && saved) navigate('assets', 'images?asset=' + encodeURIComponent(saved.assetId));
      if (action === 'reopen' && saved && !busy) void open({ request: { assetId: saved.assetId } });
      if (action === 'hdr-refresh' && !busy) void checkHdrCapabilities();
      if(action==='fit'&&!busy)viewport.fit();
      if(action==='actual'&&!busy)viewport.actualSize();
      if(action==='pan'&&!busy)viewPan.toggle();
    }, { signal });
    host.addEventListener('change', event => {
      if(event.target.matches('[data-ipp-native-tool]'))tools.chooseProperty(Number(event.target.value));
      if (event.target.matches('[data-ipp-lut]')&&!busy&&!pendingWrites()&&source&&ready) { lutId = event.target.value; changed(); }
      if (event.target.matches('[data-ipp-lut-file]')) { const file = event.target.files?.[0]; event.target.value = ''; void importLut(file); }
      if (event.target.matches('[data-ipp-output]')&&!busy&&source&&ready) { outputFormat = event.target.value === 'hdr-avif' ? 'hdr-avif' : 'png'; changed(); if (outputFormat === 'hdr-avif') void checkHdrCapabilities(); }
      if (event.target.matches('[data-ipp-nits]')) { const value = Number(event.target.value); targetNits = Number.isFinite(value) ? Math.round(Math.max(100, Math.min(2000, value))) : 650; changed(); event.target.value = String(targetNits); }
      if (event.target.matches('[data-ipp-hdr-background]')) { hdrBackground = /^#[a-fA-F0-9]{6}$/.test(event.target.value) ? event.target.value.toLowerCase() : '#ffffff'; changed(); }
    }, { signal });
    host.addEventListener('input', event => { if (event.target.matches('[data-ipp-strength]')&&!busy&&!pendingWrites()&&source&&ready) { lutStrength = Number(event.target.value) / 100; changed(); } }, { signal });
    paint(); void loadLuts(); if (source) void startEditor(); if (outputFormat === 'hdr-avif') void checkHdrCapabilities();
    return this;
  }
  async function restoreState(value) {
    closeOutputSettings();
    const state = restoreImagePostprocessingDraft(value);
    const revision = ++sourceRevision;clearDeferredEditor();toolbarObserver?.disconnect();viewPan.dispose();viewport.dispose();editor?.terminate?.(); editor = null; ready = false; busy = '';
    ({ source, designState, lutId, lutStrength, outputFormat, targetNits, hdrBackground, dirty } = state);photoAdjustments=normalizePhotoAdjustments(state.photoAdjustments);filterStrength=normalizeFilterStrength(state.filterStrength);photoAttached=false;signature.restore(state.signature);
    preview = null; previewVisible = false; previewStale = false; saved = state.savedResult; error = '';nativeState=null;nativeReadPending=false;reviewMode='edit';review.dispose();adjustments.observe(designState||{imgSrc:source?.url||'',finetunesProps:{}});
    if (!host) return Boolean(source);
    const own = epoch;
    if (!source) { ready = false; paint(); notify(); return false; }
    busy = 'loading'; paint();
    try {
      const result = await request('/sources/' + encodeURIComponent(source.id));
      if (!sourceCurrent(own, revision)) return false;
      const validated = sourceRecord(result.source || result); if (!validated) throw new Error(tr('draftMissing'));
      source = validated; if (designState) designState.imgSrc = source.url;
      const started = await startEditor(own, revision); if (sourceCurrent(own, revision) && outputFormat === 'hdr-avif') void checkHdrCapabilities(); return sourceCurrent(own, revision) && Boolean(started);
    } catch (problem) { if (sourceCurrent(own, revision)) { ready = false; error = problem.message || tr('draftMissing'); } return false; }
    finally { if (sourceCurrent(own, revision)) { busy = ''; paint(); notify(); } }
  }
  return { mount, unmount, open, exportState, exportImage, restoreState, restoreDraft: restoreState, getSessionState, closeOutputSettings, save: () => process('save'), preview: () => process('preview'), setExecutionEnvironment };
}
