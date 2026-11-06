import { t } from './i18n.js';
import { composerHint, modelHubTarget } from './composer-hints.js';
import './locales/composer-video-upscale.js';

const tr = (key, values) => t('videoUpscale.' + key, values);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const names = values => Array.isArray(values) ? [...new Set(values.filter(value => typeof value === 'string' && value && value.length <= 1400))] : [];
const dimensions = info => Number.isSafeInteger(info?.width) && info.width > 0 && Number.isSafeInteger(info?.height) && info.height > 0 ? { width: info.width, height: info.height } : null;
const sourcePresent = source => Boolean(source && (source.kind === 'asset' && typeof source.assetId === 'string' && source.assetId
  || source.kind === 'job' && typeof source.promptId === 'string' && source.promptId && Number.isSafeInteger(source.fileIndex) && source.fileIndex >= 0));
const executionEnvironment = context => context?.executionEnvironmentId || context?.environmentId || '';
const identity = context => JSON.stringify([context?.environmentId || '', executionEnvironment(context), context?.projectId || '', context?.revision ?? null]);
let serial = 0;

// This dialog reviews an export request. The composer owns saving the project,
// source revisions, submission and ongoing export progress.
export function createVideoUpscale({ escapeHtml = escape, icon = () => '', fetcher = (...args) => fetch(...args), onSubmit = async () => false, navigate = () => {} } = {}) {
  const esc = escapeHtml, titleId = 'video-upscale-' + ++serial;
  let modal = null, opener = null, context = {}, catalog = null, controller = null, epoch = 0;
  let target = 'clip', model = '', vae = '', loading = false, submitting = false, error = '';
  const current = own => own === epoch && modal?.isConnected;
  const engine = () => catalog?.engines?.find(value => value.id === 'seedvr2');
  const needsAwiwNode = () => names(engine()?.missingNodes).includes('Anythingwhatiwant_UpscaleStudio');
  const modelNames = () => names(engine()?.models), vaeNames = () => names(engine()?.vaes);
  const hasSequence = () => Boolean(context.timeline?.length);
  const hasClip = () => sourcePresent(context.preview?.source);
  const ready = () => catalog?.ready === true && engine()?.ready === true;
  const busy = () => loading || submitting;
  const selectedClips = () => target === 'sequence' ? context.timeline || [] : [context.preview].filter(Boolean);
  function sizeIssue() {
    const limits = engine()?.limits || {};
    for (const clip of selectedClips()) {
      if (Number.isFinite(limits.maxFps) && Number(clip.sourceInfo?.fps) > limits.maxFps)
        return tr('tooFast', { name: clip.name || clip.sourceInfo?.filename || tr('selectedVideo'), fps: clip.sourceInfo.fps, maxFps: limits.maxFps });
      const size = dimensions(clip.sourceInfo); if (!size) continue;
      const width = size.width * 2, height = size.height * 2;
      if (Number.isFinite(limits.maxSide) && Math.max(width, height) > limits.maxSide || Number.isFinite(limits.maxPixels) && width * height > limits.maxPixels)
        return tr('tooLarge', { name: clip.name || clip.sourceInfo?.filename || tr('selectedVideo'), width, height });
    }
    return '';
  }
  function blocker() {
    if (!executionEnvironment(context)) return tr('noEnvironment');
    if (!context.projectId) return tr('noProject');
    if (context.disabled) return context.disabledReason || tr('disabled');
    if (target === 'sequence' ? !hasSequence() : !hasClip()) return tr(target === 'sequence' ? context.singleVideo ? 'singleNoSequence' : 'noSequence' : 'noClip');
    if (loading) return '';
    if (!ready()) return composerHint(catalog) || composerHint(engine()) || tr('unavailable');
    if (!modelNames().includes(model) || !vaeNames().includes(vae)) return tr('selectionRequired');
    if (Array.isArray(engine()?.limits?.scales) && !engine().limits.scales.includes(2)) return tr('unavailable');
    return sizeIssue();
  }
  const button = (action, label, primary = false) => `<button type="button" class="button${primary ? ' primary' : ''}" data-vu-action="${action}">${esc(label)}</button>`;
  function shell() {
    return `<header><div><h2 id="${titleId}">${esc(tr('title'))}</h2><p>${esc(tr('help'))}</p></div>${button('close', tr('close'))}</header><fieldset class="cv-upscale-targets"><legend>${esc(tr('target'))}</legend><label class="cv-upscale-target"><input type="radio" name="${titleId}-target" data-vu-target="sequence"><span><strong data-vu-sequence-label></strong><small data-vu-sequence-help></small></span></label><label class="cv-upscale-target"><input type="radio" name="${titleId}-target" data-vu-target="clip"><span><strong data-vu-clip-label></strong><small data-vu-clip-help></small></span></label></fieldset><div class="cv-upscale-size"><strong>${esc(tr('scale'))}</strong><span data-vu-dimensions></span><small>${esc(tr('output'))}</small><small data-vu-mixed hidden>${esc(tr('mixedSizes'))}</small></div><div class="cv-upscale-description"><p data-vu-temporal></p><p class="cv-upscale-memory" data-vu-memory></p><p class="cv-upscale-memory" data-vu-release></p></div><div class="cv-upscale-catalog"><span data-vu-status role="status" aria-live="polite"></span>${button('refresh', tr('refresh'))}</div><p class="cv-upscale-error" data-vu-error role="alert" hidden></p><p class="cv-upscale-missing" data-vu-missing hidden></p><details class="cv-upscale-models" data-vu-models><summary>${esc(tr('advanced'))}</summary><div data-vu-model-fields></div></details><footer><p data-vu-original></p>${button('submit', tr('submit'), true)}</footer>`;
  }
  function paint() {
    if (!modal) return;
    const sequence = modal.querySelector('[data-vu-target=sequence]'), clip = modal.querySelector('[data-vu-target=clip]');
    sequence.checked = target === 'sequence'; sequence.disabled = busy() || Boolean(context.disabled) || !hasSequence();
    clip.checked = target === 'clip'; clip.disabled = busy() || Boolean(context.disabled) || !hasClip();
    modal.querySelector('[data-vu-sequence-label]').textContent = tr(context.singleVideo ? 'singleSequence' : 'sequence');
    modal.querySelector('[data-vu-clip-label]').textContent = tr(context.singleVideo ? 'singleClip' : 'clip');
    modal.querySelector('[data-vu-sequence-help]').textContent = hasSequence() ? tr(context.singleVideo ? 'singleSequenceHelp' : 'sequenceHelp', { count: context.timeline.length }) : tr(context.singleVideo ? 'singleNoSequence' : 'noSequence');
    modal.querySelector('[data-vu-clip-help]').textContent = hasClip() ? context.singleVideo ? tr('singleClipHelp') : context.preview.name || tr('clipHelp') : tr('noClip');
    modal.querySelector('[data-vu-temporal]').textContent = tr(context.singleVideo ? 'singleTemporal' : 'temporal');
    modal.querySelector('[data-vu-original]').textContent = tr(context.singleVideo ? 'singleOriginal' : 'original');
    const first = selectedClips()[0], size = dimensions(first?.sourceInfo);
    modal.querySelector('[data-vu-dimensions]').textContent = size ? tr('dimensions', { ...size, outputWidth: size.width * 2, outputHeight: size.height * 2 }) : tr('dimensionsPending');
    modal.querySelector('[data-vu-mixed]').hidden = target !== 'sequence' || !(context.timeline || []).some(value => {
      const next = dimensions(value.sourceInfo); return size && next && (next.width !== size.width || next.height !== size.height);
    });
    const limits = engine()?.limits || {}, frames = limits.windowFrames;
    modal.querySelector('[data-vu-memory]').textContent = limits.maxWorkingBytes > 0
      ? tr('memoryWhole', { gib: Number((limits.maxWorkingBytes / 1073741824).toFixed(1)) })
      : Number.isSafeInteger(frames) && frames > 0 ? tr('memory', { frames }) : tr('memoryUnknown');
    modal.querySelector('[data-vu-release]').textContent = tr(context.autoReleaseMemory === false ? 'releaseOff' : 'releaseOn');
    const status = modal.querySelector('[data-vu-status]'); status.textContent = tr(loading ? 'checking' : ready() ? 'ready' : 'unavailable'); status.dataset.ready = String(!loading && ready());
    const message = error || blocker(), alert = modal.querySelector('[data-vu-error]'); alert.textContent = message; alert.hidden = !message;
    const missing = names(engine()?.missingNodes), missingRow = modal.querySelector('[data-vu-missing]');
    missingRow.textContent = missing.length ? tr('missingNodes', { nodes: missing.join(', ') }) : ''; missingRow.hidden = !missing.length;
    const models = modelNames(), vaes = vaeNames();
    const fields = modal.querySelector('[data-vu-model-fields]');
    const markup = `<label class="field"><span>${esc(tr('model'))}</span><select data-vu-field="model"><option value="">${esc(tr('chooseModel'))}</option>${models.map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join('')}</select></label><label class="field"><span>${esc(tr('vae'))}</span><select data-vu-field="vae"><option value="">${esc(tr('chooseVae'))}</option>${vaes.map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join('')}</select></label>`;
    if (fields.dataset.markup !== markup) { fields.innerHTML = markup; fields.dataset.markup = markup; }
    for (const field of fields.querySelectorAll('select')) {
      const value = field.dataset.vuField === 'model' ? model : vae;
      if (field.value !== value) field.value = value;
      field.disabled = busy() || Boolean(context.disabled) || !ready();
    }
    const submit = modal.querySelector('[data-vu-action=submit]'); submit.disabled = busy() || Boolean(blocker()); submit.textContent = tr(submitting ? 'submitting' : 'submit');
    modal.querySelector('[data-vu-action=refresh]').disabled = submitting || loading || !executionEnvironment(context);
    modal.querySelector('[data-vu-action=close]').disabled = submitting;
    let setup=modal.querySelector('[data-vu-action=hub]');
    if(!setup){setup=modal.ownerDocument.createElement('button');setup.type='button';setup.className='button';setup.dataset.vuAction='hub';modal.querySelector('.cv-upscale-catalog').append(setup);}
    setup.textContent=tr(needsAwiwNode()?'nodeSetup':'modelHub');
    setup.hidden=loading||ready();setup.disabled=submitting||loading||!executionEnvironment(context);
    modal.setAttribute('aria-busy', String(busy()));
  }
  async function loadCatalog() {
    if (!modal || submitting) return false;
    const own = epoch, environmentId = executionEnvironment(context);
    controller?.abort(); controller = new AbortController(); const signal = controller.signal;
    if (!environmentId) { catalog = null; loading = false; error = ''; paint(); return false; }
    loading = true; error = ''; paint();
    try {
      const response = await fetcher(`/api/comfy/environments/${encodeURIComponent(environmentId)}/video/upscale/catalog`, { signal });
      const data = await response.json();
      if (!current(own) || signal.aborted || environmentId !== executionEnvironment(context)) return false;
      if (!response.ok) throw new Error(composerHint(data?.error, 'message') || tr('loadFailed'));
      if (!data || typeof data.ready !== 'boolean' || !Array.isArray(data.engines)) throw new Error(tr('loadFailed'));
      catalog = data;
      const availableModels = modelNames(), availableVaes = vaeNames(), defaults = engine()?.defaults || {};
      if (!availableModels.includes(model)) model = availableModels.includes(defaults.model) ? defaults.model : '';
      if (!availableVaes.includes(vae)) vae = availableVaes.includes(defaults.vae) ? defaults.vae : '';
      return true;
    } catch (problem) { if (current(own) && !signal.aborted) { catalog = null; error = problem.message || tr('loadFailed'); } return false; }
    finally { if (current(own) && !signal.aborted) { loading = false; paint(); } }
  }
  async function submit() {
    if (!modal || busy() || blocker()) return false;
    const own = epoch, contextIdentity = identity(context);
    const payload = { target, upscale: { engine: 'seedvr2', model, vae, scale: 2 }, format: 'mp4' };
    submitting = true; error = ''; paint();
    try {
      const result = await onSubmit(payload);
      if (!current(own) || contextIdentity !== identity(context)) return false;
      if (result === false) { error = tr('failed'); return false; }
      close(); return true;
    } catch (problem) { if (current(own)) error = problem.message || tr('failed'); return false; }
    finally { if (current(own)) { submitting = false; paint(); } }
  }
  function close({ restoreFocus = true } = {}) {
    epoch++; controller?.abort(); controller = null; loading = false; submitting = false;
    const dialog = modal, focus = opener; modal = null; opener = null;
    if (dialog) { try { dialog.close(); } catch {} dialog.remove(); }
    if (restoreFocus && focus?.isConnected) focus.focus({ preventScroll: true });
  }
  function setContext(next = {}) {
    const changed = identity(next) !== identity(context); context = next || {};
    if (changed && modal) { close({ restoreFocus: false }); return; }
    if (target === 'sequence' && !hasSequence() && hasClip()) target = 'clip';
    if (target === 'clip' && !hasClip() && hasSequence()) target = 'sequence';
    paint();
  }
  function open({ host = globalThis.document?.body, context: next = {}, target: requestedTarget } = {}) {
    close({ restoreFocus: false });
    if (!host?.isConnected) return false;
    context = next || {}; target = requestedTarget === 'clip' && hasClip() ? 'clip' : requestedTarget === 'sequence' && hasSequence() ? 'sequence' : hasSequence() ? 'sequence' : 'clip'; catalog = null; model = ''; vae = ''; error = '';
    opener = host.ownerDocument.activeElement;
    modal = host.ownerDocument.createElement('dialog'); const dialog = modal;
    dialog.className = 'cv-upscale-dialog'; dialog.setAttribute('aria-labelledby', titleId); dialog.innerHTML = shell(); host.append(dialog);
    dialog.addEventListener('cancel', event => { event.preventDefault(); if (!submitting) close(); });
    dialog.addEventListener('close', () => { if (modal === dialog) close(); });
    dialog.addEventListener('change', event => {
      if (busy()) return;
      if (event.target.dataset.vuTarget && !event.target.disabled) { target = event.target.dataset.vuTarget; error = ''; paint(); }
      const field = event.target.dataset.vuField;
      if (field === 'model' && modelNames().includes(event.target.value)) model = event.target.value;
      if (field === 'vae' && vaeNames().includes(event.target.value)) vae = event.target.value;
      if (field) { error = ''; paint(); }
    });
    dialog.addEventListener('click', event => {
      const control = event.target.closest('[data-vu-action]');
      if (control && !control.disabled) {
        if (control.dataset.vuAction === 'close') close();
        if (control.dataset.vuAction === 'refresh') void loadCatalog();
        if (control.dataset.vuAction === 'submit') void submit();
        if (control.dataset.vuAction === 'hub') {
          const environmentId=executionEnvironment(context),nodeSetup=needsAwiwNode();
          close({restoreFocus:false});
          const target=nodeSetup?'workspace?'+new URLSearchParams({setup:'nodes',environmentId,returnTo:'composer/video'}):modelHubTarget({environmentId,bundleId:'seedvr2',returnTo:'composer/video'});
          navigate('comfy',target);
        }
      } else if (event.target === dialog && !submitting) {
        const box = dialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
      }
    });
    paint(); dialog.showModal(); dialog.querySelector('[data-vu-action=close]').focus(); void loadCatalog(); return true;
  }
  return { open, close, setContext, refresh: loadCatalog, destroy: close };
}
