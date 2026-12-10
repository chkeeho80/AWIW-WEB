import { t } from './i18n.js';
import { composerHint, modelHubTarget } from './composer-hints.js';
import {videoUpscaleOutputSize} from './video-upscale-size.js';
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
export function createVideoUpscale({ escapeHtml = escape, icon = () => '', fetcher = (...args) => fetch(...args), onSubmit = async () => false, navigate = () => {}, setupPollMs = 1000 } = {}) {
  const esc = escapeHtml, titleId = 'video-upscale-' + ++serial;
  let modal = null, opener = null, context = {}, catalog = null, controller = null, epoch = 0;
  let setup = null, setupController = null, setupTimer = null, setupLoading = false, setupPosting = false, setupReview = false, setupError = '';
  let enginePicked = false, target = 'clip', outputTarget = '2x', engineId = 'seedvr2', model = '', vae = '', quality = 'ULTRA', strength = 1, loading = false, submitting = false, error = '';
  const current = own => own === epoch && modal?.isConnected;
  const engine = () => catalog?.engines?.find(value => value.id === engineId);
  const rtx = () => engineId === 'rtx-vsr';
  const rtxHardwareBlocked = () => engine()?.hardware?.status === 'unsupported' || engine()?.reasonCode === 'videoUpscaleRtxHardware';
  const needsAwiwNode = () => names(engine()?.missingNodes).includes('Anythingwhatiwant_UpscaleStudio');
  const modelNames = () => names(engine()?.models), vaeNames = () => names(engine()?.vaes);
  const qualityNames = () => names(engine()?.qualities).filter(value => ['ULTRA', 'HIGHBITRATE_ULTRA'].includes(value));
  const hasSequence = () => Boolean(context.timeline?.length);
  const hasClip = () => sourcePresent(context.preview?.source);
  const ready = () => engine()?.ready === true;
  const preparing = () => setupPosting || setup?.status === 'running';
  const busy = () => loading || submitting || preparing();
  const selectedClips = () => target === 'sequence' ? context.timeline || [] : [context.preview].filter(Boolean);
  const outputSize = size => videoUpscaleOutputSize(size,outputTarget);
  function sizeIssue() {
    const limits = engine()?.limits || {};
    if (!(limits.targetModes || engine()?.targetModes || ['2x']).includes(outputTarget)) return tr('outputUnavailable');
    for (const clip of selectedClips()) {
      if (Number.isFinite(limits.maxFps) && Number(clip.sourceInfo?.fps) > limits.maxFps)
        return tr('tooFast', { name: clip.name || clip.sourceInfo?.filename || tr('selectedVideo'), fps: clip.sourceInfo.fps, maxFps: limits.maxFps });
      const size = dimensions(clip.sourceInfo); if (!size) continue;
      const {width,height} = outputSize(size), name = clip.name || clip.sourceInfo?.filename || tr('selectedVideo');
      if (size.width * size.height > 4194304) return tr('inputTooLarge', { name });
      if (outputTarget === '4k') {
        const scale = Math.min(width / size.width, height / size.height);
        if (scale < 1 || scale > 4) return tr('rtx4kScale', { name });
      }
      if (rtx() && outputTarget === '2x' && (width % 8 || height % 8)) return tr('rtxAlignment', { name, ...size });
      if (Number.isFinite(limits.maxSide) && Math.max(width, height) > limits.maxSide || Number.isFinite(limits.maxPixels) && width * height > limits.maxPixels)
        return tr('tooLarge', { name, width, height });
    }
    return '';
  }
  function blocker() {
    if (!executionEnvironment(context)) return tr('noEnvironment');
    if (!context.projectId) return tr('noProject');
    if (context.disabled) return context.disabledReason || tr('disabled');
    if (preparing()) return tr('rtxSetupRunning');
    if (target === 'sequence' ? !hasSequence() : !hasClip()) return tr(target === 'sequence' ? context.singleVideo ? 'singleNoSequence' : 'noSequence' : 'noClip');
    if (loading) return '';
    if (!ready()) return composerHint(engine()) || (!rtx() ? composerHint(catalog) : '') || tr(rtx() ? 'rtxUnavailable' : 'unavailable');
    if (rtx() ? !qualityNames().includes(quality) || !Number.isFinite(strength) || strength < 0 || strength > 1 : !modelNames().includes(model) || !vaeNames().includes(vae)) return tr(rtx() ? 'rtxSelectionRequired' : 'selectionRequired');
    if (Array.isArray(engine()?.limits?.scales) && !engine().limits.scales.includes(2)) return tr('unavailable');
    return sizeIssue();
  }
  const button = (action, label, primary = false) => `<button type="button" class="button${primary ? ' primary' : ''}" data-vu-action="${action}">${esc(label)}</button>`;
  const pick = (kind, value, label, note = '') => `<button type="button" role="radio" class="vu-pick" data-vu-pick="${kind}" data-value="${value}" aria-checked="false"><b>${esc(label)}</b>${note ? `<small>${esc(note)}</small>` : ''}</button>`;
  // One screen, read top to bottom: how big, which way, then the one button. The selects stay as the
  // hidden source of truth for the picks; everything rarely touched waits behind "More".
  function shell() {
    return `<header><h2 id="${titleId}">${esc(tr('title'))}</h2><button type="button" class="vu-close" data-vu-action="close" aria-label="${esc(tr('close'))}" title="${esc(tr('close'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header>
<div class="vu-sizes" role="radiogroup" aria-label="${esc(tr('outputSize'))}">${pick('output', '2x', tr('size2x'))}${pick('output', '4k', '4K')}</div>
<p class="vu-dims"><span data-vu-dimensions></span><small data-vu-fit hidden>${esc(tr('rtx4kFit'))}</small><small data-vu-mixed hidden>${esc(tr('mixedSizes'))}</small></p>
<div class="vu-ways" role="radiogroup" aria-label="${esc(tr('engine'))}">${pick('engine', 'rtx-vsr', 'RTX VSR', tr('wayRtx'))}${pick('engine', 'seedvr2', 'SeedVR2', tr('waySeed'))}</div>
<div class="vu-source" hidden><select data-vu-field="engine"><option value="seedvr2">SeedVR2</option><option value="rtx-vsr">NVIDIA RTX VSR</option></select><select data-vu-field="output"><option value="2x">2X</option><option value="4k">4K</option></select></div>
<fieldset class="cv-upscale-targets" data-vu-targets><legend>${esc(tr('target'))}</legend><label class="cv-upscale-target"><input type="radio" name="${titleId}-target" data-vu-target="sequence"><span><strong data-vu-sequence-label></strong><small data-vu-sequence-help></small></span></label><label class="cv-upscale-target"><input type="radio" name="${titleId}-target" data-vu-target="clip"><span><strong data-vu-clip-label></strong><small data-vu-clip-help></small></span></label></fieldset>
<p class="vu-state" data-vu-status role="status" aria-live="polite"></p><p class="cv-upscale-error" data-vu-error role="alert" hidden></p><p class="cv-upscale-missing" data-vu-missing hidden></p>
<details class="cv-upscale-setup" data-vu-rtx-setup hidden><summary>${esc(tr('rtxSetup'))}</summary><p data-vu-setup-help>${esc(tr('rtxSetupHelp'))}</p><a data-vu-official-guide href="https://github.com/Comfy-Org/ComfyUI_Nvidia_VFX_Nodes#installation" target="_blank" rel="noopener noreferrer">${esc(tr('rtxOfficialGuide'))}</a></details>
<details class="vu-more" data-vu-more><summary>${esc(tr('more'))}</summary><p data-vu-engine-help></p><section class="cv-upscale-rtx" data-vu-rtx hidden><label class="field"><span>${esc(tr('rtxQuality'))}</span><select data-vu-field="quality"></select></label><label class="field"><span class="cv-upscale-strength-label">${esc(tr('rtxStrength'))}<output data-vu-strength-value>1.00</output></span><input type="range" min="0" max="1" step="0.05" value="1" data-vu-field="strength"></label></section><div class="cv-upscale-models" data-vu-models><div data-vu-model-fields></div></div><div class="cv-upscale-description"><p data-vu-temporal></p><p class="cv-upscale-memory" data-vu-memory></p><p class="cv-upscale-memory" data-vu-release></p><p>${esc(tr('output'))}</p><p data-vu-original></p></div><div class="cv-upscale-catalog">${button('refresh', tr('refresh'))}</div></details>
<footer><div class="cv-upscale-footer-actions">${button('rtx-review-cancel', tr('rtxReviewCancel'))}${button('rtx-prepare', tr('rtxPrepare'), true)}${button('submit', tr('submit'), true)}</div></footer>`;
  }
  function paint() {
    if (!modal) return;
    const engineSelect = modal.querySelector('[data-vu-field=engine]'); engineSelect.value = engineId; engineSelect.disabled = busy() || Boolean(context.disabled);
    const outputSelect = modal.querySelector('[data-vu-field=output]'); outputSelect.value = outputTarget; outputSelect.disabled = busy() || Boolean(context.disabled);
    outputSelect.querySelector('[value="4k"]').hidden = !rtx(); outputSelect.querySelector('[value="4k"]').disabled = !rtx() || !(engine()?.limits?.targetModes || engine()?.targetModes || []).includes('4k');
    modal.querySelector('[data-vu-engine-help]').textContent = tr(rtx() ? 'rtxHelp' : 'seedvrHelp');
    const sequence = modal.querySelector('[data-vu-target=sequence]'), clip = modal.querySelector('[data-vu-target=clip]');
    sequence.checked = target === 'sequence'; sequence.disabled = busy() || Boolean(context.disabled) || !hasSequence();
    clip.checked = target === 'clip'; clip.disabled = busy() || Boolean(context.disabled) || !hasClip();
    modal.querySelector('[data-vu-sequence-label]').textContent = tr(context.singleVideo ? 'singleSequence' : 'sequence');
    modal.querySelector('[data-vu-clip-label]').textContent = tr(context.singleVideo ? 'singleClip' : 'clip');
    modal.querySelector('[data-vu-sequence-help]').textContent = hasSequence() ? tr(context.singleVideo ? 'singleSequenceHelp' : 'sequenceHelp', { count: context.timeline.length }) : tr(context.singleVideo ? 'singleNoSequence' : 'noSequence');
    modal.querySelector('[data-vu-clip-help]').textContent = hasClip() ? context.singleVideo ? tr('singleClipHelp') : context.preview.name || tr('clipHelp') : tr('noClip');
    modal.querySelector('[data-vu-temporal]').textContent = tr(rtx() ? 'rtxTemporal' : context.singleVideo ? 'singleTemporal' : 'temporal');
    modal.querySelector('[data-vu-original]').textContent = tr(context.singleVideo ? 'singleOriginal' : 'original');
    const first = selectedClips()[0], size = dimensions(first?.sourceInfo);
    const output = size ? outputSize(size) : null;
    modal.querySelector('[data-vu-dimensions]').textContent = size ? tr('dimensions', { ...size, outputWidth: output.width, outputHeight: output.height }) : tr('dimensionsPending');
    modal.querySelector('[data-vu-fit]').hidden = outputTarget !== '4k';
    modal.querySelector('[data-vu-mixed]').hidden = target !== 'sequence' || !(context.timeline || []).some(value => {
      const next = dimensions(value.sourceInfo); return size && next && (next.width !== size.width || next.height !== size.height);
    });
    const limits = engine()?.limits || {}, frames = limits.windowFrames;
    modal.querySelector('[data-vu-memory]').textContent = rtx() ? tr('memoryStreaming') : limits.maxWorkingBytes > 0
      ? tr('memoryWhole', { gib: Number((limits.maxWorkingBytes / 1073741824).toFixed(1)) })
      : Number.isSafeInteger(frames) && frames > 0 ? tr('memory', { frames }) : tr('memoryUnknown');
    modal.querySelector('[data-vu-release]').textContent = tr(context.autoReleaseMemory === false ? 'releaseOff' : 'releaseOn');
    const status = modal.querySelector('[data-vu-status]'); status.textContent = tr(preparing() ? 'rtxSetupRunning' : loading ? 'checking' : ready() ? rtx() ? 'rtxReady' : 'ready' : rtx() ? 'rtxUnavailable' : 'unavailable'); status.dataset.ready = String(!loading && !preparing() && ready());
    const message = error || blocker(), setupReason = composerHint(engine()) || tr('rtxUnavailable'), setupBlocker = rtx() && !ready() && !error && message === setupReason;
    const alert = modal.querySelector('[data-vu-error]'); alert.textContent = message; alert.hidden = !message || setupBlocker || preparing(); status.hidden = !alert.hidden;
    const missing = names(engine()?.missingNodes), missingRow = modal.querySelector('[data-vu-missing]');
    missingRow.textContent = missing.length ? tr('missingNodes', { nodes: missing.join(', ') }) : ''; missingRow.hidden = !missing.length || rtx();
    const models = modelNames(), vaes = vaeNames();
    modal.querySelector('[data-vu-models]').hidden = rtx();
    modal.querySelector('[data-vu-rtx]').hidden = !rtx() || !ready() || preparing();
    modal.querySelector('.cv-upscale-description').hidden = rtx() && (!ready() || preparing());
    modal.querySelector('[data-vu-rtx-setup]').hidden = !rtx() || ready() && !setupReview && !preparing();
    const guide = modal.querySelector('[data-vu-rtx-setup]');
    guide.querySelector('summary').textContent = tr(ready() && setup?.installed ? 'rtxDetails' : 'rtxSetup');
    if (rtx() && (!ready() || preparing() || setupReview)) guide.open = true;
    else if (ready() && setup?.installed && guide.dataset.ready !== 'true') guide.open = false;
    guide.dataset.ready = String(ready() && setup?.installed === true);
    if (!guide.querySelector('[data-vu-setup-status]')) guide.insertAdjacentHTML('beforeend', `<p data-vu-setup-status role="status" aria-live="polite"></p><p class="cv-upscale-error" data-vu-setup-error role="alert" hidden></p>${button('rtx-review', tr('rtxSetup'))}${button('rtx-launcher', tr('rtxLauncher'))}<div class="cv-upscale-setup-review" data-vu-setup-review hidden><ul data-vu-setup-review-text><li data-vu-review-download></li><li data-vu-review-restart></li><li data-vu-review-scope></li></ul><a href="https://pypi.org/project/nvidia-vfx/0.2.0.0/#description" target="_blank" rel="noopener noreferrer">${esc(tr('rtxRuntimeTerms'))}</a></div>`);
    const setupStatus = modal.querySelector('[data-vu-setup-status]');
    setupStatus.textContent = setupLoading && !preparing() ? tr('rtxSetupChecking') : setup?.status === 'running' ? setup.message || tr('rtxSetupRunning') : setup?.installed ? tr(setup.requiresRestart && !ready() ? 'rtxRestartRequired' : 'rtxInstalled') : setup?.message || (setupBlocker ? setupReason : '');
    const setupAlert = modal.querySelector('[data-vu-setup-error]'); setupAlert.textContent = setupError || setup?.error?.message || (typeof setup?.error === 'string' ? setup.error : ''); setupAlert.hidden = !setupAlert.textContent;
    const review = modal.querySelector('[data-vu-setup-review]'); review.hidden = !setupReview;
    modal.querySelector('[data-vu-setup-help]').hidden = setupReview || preparing(); modal.querySelector('[data-vu-official-guide]').hidden = setupReview || preparing();
    modal.querySelector('[data-vu-review-download]').textContent = tr('rtxReviewDownload', { mb: Math.ceil(Number(setup?.downloadBytes) / 1000000) || 436 });
    modal.querySelector('[data-vu-review-restart]').textContent = tr('rtxReviewRestart');
    modal.querySelector('[data-vu-review-scope]').textContent = tr('rtxReviewScope');
    const prepareButton = modal.querySelector('[data-vu-action=rtx-review]'); prepareButton.hidden = Boolean(setup?.installed) || setupReview; prepareButton.disabled = !setup?.canPrepare || rtxHardwareBlocked() || setupLoading || busy();
    const launcherButton = modal.querySelector('[data-vu-action=rtx-launcher]'); launcherButton.hidden = !setup?.installed || !setup?.requiresRestart || ready(); launcherButton.disabled = busy();
    modal.querySelector('[data-vu-action=rtx-prepare]').disabled = !setupReview || !setup?.canPrepare || rtxHardwareBlocked() || busy();
    modal.querySelector('[data-vu-action=rtx-review-cancel]').disabled = preparing();
    modal.querySelector('[data-vu-action=rtx-prepare]').hidden = !setupReview;
    modal.querySelector('[data-vu-action=rtx-review-cancel]').hidden = !setupReview;
    const qualitySelect = modal.querySelector('[data-vu-field=quality]'), qualities = qualityNames(), qualityMarkup = qualities.map(value => `<option value="${esc(value)}">${esc(tr(value === 'HIGHBITRATE_ULTRA' ? 'rtxClean' : 'rtxStandard'))}</option>`).join('');
    if (qualitySelect.dataset.markup !== qualityMarkup) { qualitySelect.innerHTML = qualityMarkup; qualitySelect.dataset.markup = qualityMarkup; }
    qualitySelect.value = quality; qualitySelect.disabled = busy() || Boolean(context.disabled) || !ready();
    const strengthInput = modal.querySelector('[data-vu-field=strength]'); strengthInput.value = String(strength); strengthInput.disabled = busy() || Boolean(context.disabled) || !ready();
    modal.querySelector('[data-vu-strength-value]').textContent = strength.toFixed(2);
    const fields = modal.querySelector('[data-vu-model-fields]');
    const markup = `<label class="field"><span>${esc(tr('model'))}</span><select data-vu-field="model"><option value="">${esc(tr('chooseModel'))}</option>${models.map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join('')}</select></label><label class="field"><span>${esc(tr('vae'))}</span><select data-vu-field="vae"><option value="">${esc(tr('chooseVae'))}</option>${vaes.map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join('')}</select></label>`;
    if (fields.dataset.markup !== markup) { fields.innerHTML = markup; fields.dataset.markup = markup; }
    for (const field of fields.querySelectorAll('select')) {
      const value = field.dataset.vuField === 'model' ? model : vae;
      if (field.value !== value) field.value = value;
      field.disabled = busy() || Boolean(context.disabled) || !ready();
    }
    const submit = modal.querySelector('[data-vu-action=submit]'); submit.disabled = busy() || Boolean(blocker()); submit.textContent = tr(submitting ? 'submitting' : outputTarget === '4k' ? 'submit4k' : 'submit'); submit.hidden = setupReview || preparing();
    modal.querySelector('[data-vu-action=refresh]').disabled = busy() || !executionEnvironment(context);
    modal.querySelector('[data-vu-action=close]').disabled = submitting;
    let setupButton=modal.querySelector('[data-vu-action=hub]');
    if(!setupButton){setupButton=modal.ownerDocument.createElement('button');setupButton.type='button';setupButton.className='button';setupButton.dataset.vuAction='hub';modal.querySelector('.cv-upscale-footer-actions').prepend(setupButton);}
    setupButton.textContent=tr(needsAwiwNode()?'nodeSetup':rtx()?'rtxSetup':'modelHub');
    setupButton.hidden=loading||ready()||rtx()&&!needsAwiwNode();setupButton.disabled=submitting||loading||!executionEnvironment(context);
    const modes = id => { const item = catalog?.engines?.find(value => value.id === id); return item?.limits?.targetModes || item?.targetModes || ['2x']; };
    for (const node of modal.querySelectorAll('[data-vu-pick]')) {
      const value = node.dataset.value, output = node.dataset.vuPick === 'output';
      node.setAttribute('aria-checked', String(output ? outputTarget === value : engineId === value));
      node.disabled = busy() || Boolean(context.disabled) || output && value === '4k' && !modes('rtx-vsr').includes('4k');
    }
    const targets = modal.querySelector('[data-vu-targets]'); targets.hidden = !(hasSequence() && hasClip());
    modal.setAttribute('aria-busy', String(busy()));
  }
  async function loadCatalog() {
    if (!modal || submitting || preparing()) return false;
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
      const seedEngine = catalog.engines.find(value => value.id === 'seedvr2'), availableModels = names(seedEngine?.models), availableVaes = names(seedEngine?.vaes), defaults = seedEngine?.defaults || {};
      if (!availableModels.includes(model)) model = availableModels.includes(defaults.model) ? defaults.model : '';
      if (!availableVaes.includes(vae)) vae = availableVaes.includes(defaults.vae) ? defaults.vae : '';
      const rtxEngine = catalog.engines.find(value => value.id === 'rtx-vsr'), qualities = names(rtxEngine?.qualities);
      if (!qualities.includes(quality)) quality = qualities.includes(rtxEngine?.defaults?.quality) ? rtxEngine.defaults.quality : qualities[0] || 'ULTRA';
      // The faster way is offered first, once per opening; a later re-check never moves the user's choice.
      if (!enginePicked && rtxEngine?.ready === true) { engineId = 'rtx-vsr'; void loadRtxSetup(); }
      enginePicked = true;
      return true;
    } catch (problem) { if (current(own) && !signal.aborted) { catalog = null; error = problem.message || tr('loadFailed'); } return false; }
    finally { if (current(own) && !signal.aborted) { loading = false; paint(); } }
  }
  async function loadRtxSetup({ prepare = false } = {}) {
    if (!modal || !executionEnvironment(context) || setupPosting || prepare && (!setupReview || !setup?.canPrepare || rtxHardwareBlocked() || busy())) return false;
    const own = epoch, environmentId = executionEnvironment(context), wasRunning = setup?.status === 'running';
    clearTimeout(setupTimer); setupTimer = null; setupController?.abort(); setupController = new AbortController();
    const signal = setupController.signal;
    setupLoading = !prepare; setupPosting = prepare; setupError = ''; if (prepare) setupReview = false; paint();
    let complete = false;
    try {
      const response = await fetcher(`/api/comfy/environments/${encodeURIComponent(environmentId)}/video/upscale/rtx-setup${prepare ? '/prepare' : ''}`, { signal, ...(prepare ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: '{}' } : {}) });
      const data = await response.json();
      if (!current(own) || signal.aborted || environmentId !== executionEnvironment(context)) return false;
      if (!response.ok) throw new Error(composerHint(data?.error, 'message') || tr('rtxSetupFailed'));
      if (!data || typeof data.canPrepare !== 'boolean' || !['idle', 'running', 'complete', 'failed'].includes(data.status)) throw new Error(tr('rtxSetupFailed'));
      setup = data; complete = data.status === 'complete' && (wasRunning || prepare);
      return true;
    } catch (problem) { if (current(own) && !signal.aborted) setupError = problem.message || tr('rtxSetupFailed'); return false; }
    finally {
      if (current(own) && !signal.aborted) {
        setupLoading = false; setupPosting = false; paint();
        if (complete) void loadCatalog();
        if (setup?.status === 'running') setupTimer = setTimeout(() => void loadRtxSetup(), Math.max(25, setupPollMs));
      }
    }
  }
  async function submit() {
    if (!modal || busy() || blocker()) return false;
    const own = epoch, contextIdentity = identity(context);
    const payload = { target, upscale: rtx() ? { engine: 'rtx-vsr', quality, strength, scale: 2, ...(outputTarget === '4k' ? {target:'4k'} : {}) } : { engine: 'seedvr2', model, vae, scale: 2 }, format: 'mp4' };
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
    epoch++; controller?.abort(); controller = null; setupController?.abort(); setupController = null; clearTimeout(setupTimer); setupTimer = null; loading = false; submitting = false; setupLoading = false; setupPosting = false;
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
    context = next || {}; target = requestedTarget === 'clip' && hasClip() ? 'clip' : requestedTarget === 'sequence' && hasSequence() ? 'sequence' : hasSequence() ? 'sequence' : 'clip'; catalog = null; engineId = 'seedvr2'; enginePicked = false; outputTarget = '2x'; model = ''; vae = ''; quality = 'ULTRA'; strength = 1; error = ''; setup = null; setupReview = false; setupError = '';
    opener = host.ownerDocument.activeElement;
    modal = host.ownerDocument.createElement('dialog'); const dialog = modal;
    dialog.className = 'cv-upscale-dialog'; dialog.setAttribute('aria-labelledby', titleId); dialog.innerHTML = shell(); host.append(dialog);
    dialog.addEventListener('cancel', event => { event.preventDefault(); if (!submitting) close(); });
    dialog.addEventListener('close', () => { if (modal === dialog) close(); });
    dialog.addEventListener('change', event => {
      if (busy()) return;
      if (event.target.dataset.vuTarget && !event.target.disabled) { target = event.target.dataset.vuTarget; error = ''; paint(); }
      const field = event.target.dataset.vuField;
      if (field === 'engine' && ['seedvr2', 'rtx-vsr'].includes(event.target.value)) { engineId = event.target.value; if (rtx()) void loadRtxSetup(); else outputTarget = '2x'; }
      if (field === 'output' && (engine()?.limits?.targetModes || engine()?.targetModes || ['2x']).includes(event.target.value)) outputTarget = event.target.value;
      if (field === 'model' && modelNames().includes(event.target.value)) model = event.target.value;
      if (field === 'vae' && vaeNames().includes(event.target.value)) vae = event.target.value;
      if (field === 'quality' && qualityNames().includes(event.target.value)) quality = event.target.value;
      if (field === 'strength' && Number.isFinite(Number(event.target.value))) strength = Math.min(1, Math.max(0, Number(event.target.value)));
      if (field) { error = ''; paint(); }
    });
    dialog.addEventListener('input', event => {
      if (busy() || event.target.dataset.vuField !== 'strength') return;
      const value = Number(event.target.value); if (!Number.isFinite(value)) return;
      strength = Math.min(1, Math.max(0, value)); modal.querySelector('[data-vu-strength-value]').textContent = strength.toFixed(2);
    });
    dialog.addEventListener('click', event => {
      const choice = event.target.closest('[data-vu-pick]');
      if (choice && !choice.disabled && !busy()) {
        const value = choice.dataset.value;
        if (choice.dataset.vuPick === 'engine' && ['seedvr2', 'rtx-vsr'].includes(value)) { enginePicked = true; engineId = value; if (rtx()) void loadRtxSetup(); else outputTarget = '2x'; }
        // 4K exists only on RTX VSR, so asking for it chooses that way too.
        if (choice.dataset.vuPick === 'output' && ['2x', '4k'].includes(value)) { if (value === '4k' && !rtx()) { enginePicked = true; engineId = 'rtx-vsr'; void loadRtxSetup(); } outputTarget = value; }
        error = ''; paint(); return;
      }
      const control = event.target.closest('[data-vu-action]');
      if (control && !control.disabled) {
        if (control.dataset.vuAction === 'close') close();
        if (control.dataset.vuAction === 'refresh') { void loadCatalog(); if (rtx()) void loadRtxSetup(); }
        if (control.dataset.vuAction === 'submit') void submit();
        if (control.dataset.vuAction === 'rtx-review') { setupReview = true; paint(); }
        if (control.dataset.vuAction === 'rtx-review-cancel') { setupReview = false; paint(); }
        if (control.dataset.vuAction === 'rtx-prepare') void loadRtxSetup({ prepare: true });
        if (control.dataset.vuAction === 'rtx-launcher') { const environmentId=executionEnvironment(context); close({restoreFocus:false});navigate('comfy','launcher?'+new URLSearchParams({environmentId,returnTo:'composer/video'})); }
        if (control.dataset.vuAction === 'hub') {
          const environmentId=executionEnvironment(context),nodeSetup=needsAwiwNode();
          if(rtx()&&!nodeSetup){const guide=modal.querySelector('[data-vu-rtx-setup]');guide.open=true;guide.scrollIntoView?.({block:'nearest'});if(!setup&&!setupLoading)void loadRtxSetup();return;}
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
