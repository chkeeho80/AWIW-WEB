import { t } from './i18n.js';
import { createImageEditSourcePicker } from './image-edit-source-picker.js';

const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);

// The library picker supplies an opaque asset ID. The existing editing-source
// admission endpoint copies verified pixels into this environment; the original
// gallery asset is never modified or fetched through a caller-provided URL.
export function createImageEditReferencePicker({ fetcher = (...args) => fetch(...args), icon, escapeHtml, dialogContainer,
  getMessage, onChoose = () => {}, onError = () => {}, onPending = () => {} } = {}) {
  let host = null, context = {}, revision = 0, admission = null;
  const message = key => getMessage?.(key) ?? t('imageEditSource.' + key);
  const ready = () => Boolean(host?.isConnected && identifier(context.environmentId) && identifier(context.sourceId) && !context.blocked);
  const pending = () => Boolean(admission);
  const setBusy = () => picker.setBusy(Boolean(context.blocked || pending()));
  function cancelAdmission() {
    revision++;
    const previous = admission; admission = null;
    previous?.abort(); setBusy();
    if (previous) onPending(false);
  }
  async function choose(value) {
    if (!ready() || pending() || !identifier(value?.assetId)) return null;
    const own = ++revision, environmentId = context.environmentId, sourceId = context.sourceId;
    const controller = new AbortController(); admission = controller;
    const current = () => own === revision && admission === controller && host?.isConnected
      && context.environmentId === environmentId && context.sourceId === sourceId && !controller.signal.aborted;
    setBusy(); onPending(true);
    try {
      const base = `/api/comfy/environments/${encodeURIComponent(environmentId)}/image/edit/sources`;
      const response = await fetcher(base, { method:'POST', signal:controller.signal,
        headers:{'Content-Type':'application/json','X-AWIW-Request':'1'}, body:JSON.stringify({assetId:value.assetId}) });
      const data = await response.json();
      if (!current()) return null;
      if (!response.ok) throw new Error(data?.error?.message || message('openFailed'));
      const row = data?.source || data;
      if (!identifier(row?.id) || row.url !== `${base}/${encodeURIComponent(row.id)}/file`
        || row.environmentId !== undefined && row.environmentId !== environmentId
        || !Number.isSafeInteger(row.width) || !Number.isSafeInteger(row.height) || row.width <= 0 || row.height <= 0
        || row.width * row.height > 40_000_000) throw new Error(message('openFailed'));
      const reference = Object.freeze({ id:row.id, url:row.url, width:row.width, height:row.height,
        name:typeof row.name === 'string' ? row.name : value.name || row.id,
        ...(row.characterOutputAvailable === true ? {characterOutputAvailable:true} : {}) });
      // Commit synchronously where possible. Async consumers can also fence
      // their final assignment with the supplied source-owned current check.
      const accepted = await onChoose(reference, {environmentId,sourceId,current});
      return current() ? accepted : null;
    } catch (error) {
      if (!current() || error.name === 'AbortError') return null;
      throw error;
    } finally {
      if (admission === controller) { admission = null; setBusy(); onPending(false); }
    }
  }
  const picker = createImageEditSourcePicker({ fetcher, icon, escapeHtml, dialogContainer, getMessage, onError,
    assetsOnly:true, onChoose:choose, onAssetsClose:cancelAdmission });
  function update(next = {}) {
    const changed = context.environmentId !== next.environmentId || context.sourceId !== next.sourceId;
    context = {environmentId:next.environmentId,sourceId:next.sourceId,blocked:Boolean(next.blocked)};
    if (changed) { cancelAdmission(); picker.closeAssets({restoreFocus:false}); }
    setBusy();
  }
  function unmount() { host = null; cancelAdmission(); picker.unmount(); context = {}; }
  return {
    mount(element) { unmount(); host = element; picker.mount(element); },
    update,
    openAssets() { return ready() && !pending() ? picker.openAssets() : false; },
    closeAssets(options) { cancelAdmission(); picker.closeAssets(options); },
    pending,
    unmount,
  };
}
