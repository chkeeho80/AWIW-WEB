import {prepareFilterDesignState,normalizeFilterStrength} from './image-filter.js';
import {preparePhotoDesignState,photoAdjustmentsFromState} from './image-postprocessing-photo.js';
import {isEnlarge} from './image-enlarge.js';
import {t} from './i18n.js';
const tr=key=>t('imagePostprocessing.'+key);
const VENDOR_URL = '/public/vendor/filerobot/filerobot-4.9.1.awiw-crop-zoom.min.js';
const text = (value, limit = 1024) => typeof value === 'string' ? value.slice(0, limit) : '';
const sourceUrl = value => typeof value === 'string' && /^\/api\/image-postprocessing\/sources\/[\w-]+\/file$/.test(value) ? value : '';
const imageDataUrl = value => typeof value === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(value) ? value : '';
const assetUrl = value => typeof value === 'string' && /^\/api\/gallery\/images\/[\w-]+\/(?:file|thumbnail)(?:\?v=[\w-]+)?$/.test(value) ? value : '';

function sourceRecord(value) {
  if (!value || typeof value.id !== 'string' || !/^[\w-]{1,128}$/.test(value.id) || !sourceUrl(value.url) || !Number.isInteger(value.width) || !Number.isInteger(value.height) || value.width < 1 || value.height < 1 || value.width * value.height > 40_000_000) return null;
  const previous = value.previousPostprocessing;
  const sdrFromHdr = value.sdrFromHdr === true || previous?.type === 'hdr' || ['sdr-to-hdr', 'hdr-export'].includes(previous?.operation);
  return { id: value.id, url: value.url, name: text(value.name), width: value.width, height: value.height, originalAssetId: text(value.originalAssetId), ...(text(value.sourceAssetId) ? { sourceAssetId: text(value.sourceAssetId) } : {}), ...(sdrFromHdr ? { sdrFromHdr: true } : {}) };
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
    ...(source&&isEnlarge(value?.enlarge)?{enlarge:{target:value.enlarge.target,way:value.enlarge.way}}:{}),
    ...(source&&/^[a-f0-9-]{36}$/.test(value?.enlarging||'')?{enlarging:value.enlarging}:{}),
    outputFormat: ['jpeg', 'webp', 'hdr-avif'].includes(value?.outputFormat) ? value.outputFormat : 'png',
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
export { text, imageDataUrl, sourceRecord };
