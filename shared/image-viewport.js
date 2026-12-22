// Filerobot 4.9.1 serializes crop coordinates in preview space, not source
// pixels. Its loadableDesignState does not remap them when a new viewport
// changes shownImageDimensions. Keep this adaptation outside the vendor bundle.
// Official source: scaleflex/filerobot-image-editor, MIT, v4.9.1
// src/utils/mapCropBox.js, src/components/Topbar/CanvasZooming.jsx.

const positive = value => Number.isFinite(value) && value > 0;
const finite = Number.isFinite;
const clone = value => JSON.parse(JSON.stringify(value));
const same = (a, b) => Math.abs(a - b) < 0.000001;
const dimensions = value => value && positive(value.width) && positive(value.height) ? { width: value.width, height: value.height } : null;

export function imagePostprocessingCropSnapshot(designState) {
  const shown = dimensions(designState?.shownImageDimensions), crop = designState?.adjustments?.crop;
  if (!shown || !crop || !positive(crop.width) || !positive(crop.height)) return null;
  return {
    crop: clone(crop),
    normalized: {
      x: (finite(crop.x) ? crop.x : 0) / shown.width,
      y: (finite(crop.y) ? crop.y : 0) / shown.height,
      width: crop.width / shown.width,
      height: crop.height / shown.height,
    },
  };
}

export function rebaseImagePostprocessingCrop(snapshot, shownImageDimensions, currentCrop = snapshot?.crop) {
  const shown = dimensions(shownImageDimensions);
  if (!snapshot?.normalized || !shown || !currentCrop) return null;
  const ratios = snapshot.normalized;
  if (![ratios.x, ratios.y, ratios.width, ratios.height].every(finite) || ratios.width <= 0 || ratios.height <= 0) return null;
  const next = {
    ...currentCrop,
    x: ratios.x * shown.width,
    y: ratios.y * shown.height,
    width: ratios.width * shown.width,
    height: ratios.height * shown.height,
  };
  return ['x', 'y', 'width', 'height'].every(key => finite(currentCrop[key]) && same(currentCrop[key], next[key])) ? null : next;
}

// A work stores authored geometry, not the dimensions of a browser preview.
// Use the original pixel frame so opening the same work in another viewport
// cannot appear to be a competing edit during the shared-work merge. The
// vendor still receives preview coordinates after normal restoration rebasing.
export function imagePostprocessingDraftGeometry(designState, source) {
  const shown = dimensions(designState?.shownImageDimensions), original = dimensions(source);
  if (!shown || !original) return designState;
  // Annotation coordinates need their own transform; basic editing currently
  // exposes no annotation tools. Preserve any imported legacy annotation state.
  if (Object.keys(designState.annotations || {}).length) return designState;
  const state = clone(designState), snapshot = imagePostprocessingCropSnapshot(state);
  if (snapshot) {
    const crop = state.adjustments.crop;
    for (const key of ['x', 'y', 'width', 'height']) {
      const size = key === 'x' || key === 'width' ? original.width : original.height;
      crop[key] = Math.round(snapshot.normalized[key] * size * 1000) / 1000;
    }
    if (crop.width <= 0 || crop.height <= 0) return designState;
  }
  state.shownImageDimensions = { width: original.width, height: original.height, scaledBy: 1 };
  return state;
}

function absoluteZoom(state, requested) {
  if (!positive(requested) || !positive(state.canvasWidth) || !positive(state.canvasHeight)) return null;
  // Keep the vendor's zoom bounds and center behavior. Preserve precision here
  // so Actual size is a true CSS-pixel 1:1 mapping after responsive scaling.
  const factor = Math.min(60, Math.max(0.03, requested));
  const next = factor === 1 ? { factor, x: 0, y: 0 } : {
    factor,
    x: state.canvasWidth * (1 - factor) / 2,
    y: state.canvasHeight * (1 - factor) / 2,
  };
  const old = state.zoom || {};
  return same(old.factor, factor) && same(old.x, next.x) && same(old.y, next.y) ? null : next;
}

function rotatedSize(size, angle = 0) {
  const radians = (finite(angle) ? angle : 0) * Math.PI / 180, cosine = Math.abs(Math.cos(radians)), sine = Math.abs(Math.sin(radians));
  return { width: size.width * cosine + size.height * sine, height: size.width * sine + size.height * cosine };
}

function scaleAtOne(state) {
  const shown = dimensions(state.shownImageDimensions), original = dimensions(state.originalImage);
  if (!shown || !original) return null;
  const canvasScale = positive(state.canvasScale) ? state.canvasScale : positive(state.shownImageDimensions.scaledBy) ? state.shownImageDimensions.scaledBy : 1;
  const cropping = state.toolId === 'Crop';
  const rotated = rotatedSize(shown, state.adjustments?.rotation);
  const rotationScale = cropping ? 1 : Math.min(shown.width / rotated.width, shown.height / rotated.height);
  const outputResized = !cropping && (state.resize?.width || state.resize?.height);
  return (outputResized ? 1 : Math.min(shown.width / original.width, shown.height / original.height)) * canvasScale * rotationScale;
}

function workingImageSize(state, crop = state.adjustments?.crop) {
  const shown = dimensions(state.shownImageDimensions), original = dimensions(state.originalImage);
  if (!shown || !original) return null;
  // Crop edits the entire unrotated source. The eventual crop and output resize
  // must not change its viewport scale or hide the source outside that crop.
  if (state.toolId === 'Crop') return original;
  const cut = dimensions(crop);
  const sourceCut = cut && !crop.noEffect ? { width: cut.width / shown.width * original.width, height: cut.height / shown.height * original.height } : original;
  const rotated = rotatedSize(sourceCut, state.adjustments?.rotation);
  return { width: positive(state.resize?.width) ? state.resize.width : rotated.width, height: positive(state.resize?.height) ? state.resize.height : rotated.height };
}

function fitFactor(state, crop) {
  const output = workingImageSize(state, crop), base = scaleAtOne(state);
  if (!output || !positive(base)) return null;
  const gutter = 16;
  return Math.min(Math.max(1, state.canvasWidth - gutter * 2) / (output.width * base), Math.max(1, state.canvasHeight - gutter * 2) / (output.height * base));
}

function viewportMetrics(state, crop = state.adjustments?.crop) {
  const cropping = state.toolId === 'Crop';
  // The native editor retains its first canvas dimensions and changes
  // canvasScale when the available area changes. Both scale and the current
  // pixel box matter: reusing an earlier centered zoom would retain the old
  // x/y translation. Color adjustments do not change this coordinate frame.
  return JSON.stringify([
    state.canvasWidth, state.canvasHeight, state.canvasScale,
    state.shownImageDimensions?.width, state.shownImageDimensions?.height,
    state.originalImage?.width, state.originalImage?.height,
    cropping, state.adjustments?.rotation || 0,
    // A crop drag works on the complete source; fit only changes to the crop
    // result after leaving Crop, never while its handles are being dragged.
    cropping || crop?.noEffect ? null : [crop?.width, crop?.height],
    cropping ? null : [state.resize?.width, state.resize?.height],
  ]);
}

function boundedPan(state, factor, x, y) {
  const size = workingImageSize(state), base = scaleAtOne(state);
  if (!size || !positive(base)) return null;
  const width = size.width * base * factor, height = size.height * base * factor;
  // The design is centered in its stage before zoom. Stage translations are
  // CSS pixels, while canvasScale is already included in width/height. Keep a
  // small visible part (or the whole image when smaller) inside the stage so
  // every source corner can be reached without losing the image off screen.
  const left = (state.canvasWidth - size.width * base) / 2 * factor;
  const top = (state.canvasHeight - size.height * base) / 2 * factor;
  const visibleX = Math.min(32, width, state.canvasWidth), visibleY = Math.min(32, height, state.canvasHeight);
  return {
    x: Math.min(state.canvasWidth - visibleX - left, Math.max(visibleX - left - width, x)),
    y: Math.min(state.canvasHeight - visibleY - top, Math.max(visibleY - top - height, y)),
  };
}

function relativeZoom(state, multiplier, anchor) {
  const old = state.zoom || {}, current = positive(old.factor) ? old.factor : 1;
  const factor = Math.min(60, Math.max(0.03, current * multiplier));
  // Wheel zoom supplies a canvas-local CSS-pixel anchor; +/- zoom uses the
  // viewport center. Preserve that source point even below factor 1 instead
  // of applying the vendor reducer's extra centering offset on every wheel.
  const point = finite(anchor?.x) && finite(anchor?.y) ? anchor : { x: state.canvasWidth / 2, y: state.canvasHeight / 2 };
  const x = point.x - (point.x - (finite(old.x) ? old.x : 0)) / current * factor;
  const y = point.y - (point.y - (finite(old.y) ? old.y : 0)) / current * factor;
  const position = boundedPan(state, factor, x, y);
  if (!position) return null;
  return same(old.factor, factor) && same(old.x, position.x) && same(old.y, position.y) ? null : { factor, ...position };
}

function relativePan(state, dx, dy) {
  const old = state.zoom || {}, factor = positive(old.factor) ? old.factor : 1;
  const position = boundedPan(state, factor, (finite(old.x) ? old.x : 0) + dx, (finite(old.y) ? old.y : 0) + dy);
  if (!position) return null;
  return same(old.x, position.x) && same(old.y, position.y) ? null : { factor, ...position };
}

export function imagePostprocessingViewState(state, ready = true) {
  const shown = dimensions(state?.shownImageDimensions), original = dimensions(state?.originalImage);
  const cropActive = state?.toolId === 'Crop';
  const factor = positive(state?.zoom?.factor) ? state.zoom.factor : 1;
  const base = state ? scaleAtOne(state) : null;
  const ratio = positive(base) ? base * factor : factor;
  const canZoom = Boolean(ready && shown && original && state?.feedback?.duration !== 0);
  return { ready, cropActive, canZoom, panEnabled: canZoom, factor, percent: Math.round(ratio * 100) };
}

const normalizedUrl = (value, base) => { try { return new URL(value, base).href; } catch { return ''; } };

/**
 * Only viewport state and preview-coordinate rebasing are written here. Output
 * resize pixels, color adjustments and history/dirty flags are never changed.
 * start() resolves after the actual vendor image/canvas has been initialized.
 */
export function createImagePostprocessingViewport({ getEditor, getHost, onViewChange = () => {}, onReady = () => {}, onError = () => {}, timeoutMs = 20_000 } = {}) {
  let active = false, ready = false, revision = 0, cropSnapshot = null, measuredShown = null, viewMode = 'fit', appliedMetrics = '', expectedSource = '', frame = null, refreshTimer = null, refreshRevision = 0, timer = null, startupTimer = null;
  let resizeObserver, mutationObserver, resolveStart, latestView = '', pendingPublication = null, publicationQueued = false, host;
  const view = () => host?.ownerDocument?.defaultView || globalThis;
  function publish(value, own, measurement) {
    pendingPublication = { value, own, measurement };
    if (publicationQueued) return;
    publicationQueued = true;
    queueMicrotask(() => {
      publicationQueued = false;
      const pending = pendingPublication; pendingPublication = null;
      if (!pending || !active || pending.own !== revision) return;
      if (pending.measurement) {
        measuredShown = pending.measurement.shown;
        cropSnapshot = pending.measurement.cropSnapshot;
        viewMode = pending.measurement.viewMode;
        appliedMetrics = pending.measurement.metrics;
      }
      const key = JSON.stringify(pending.value);
      if (key !== latestView) { latestView = key; onViewChange(pending.value); }
      if (!ready && pending.value.ready) {
        ready = true; clearTimeout(timer); timer = null; clearTimeout(startupTimer); startupTimer = null;
        const done = resolveStart; resolveStart = null; done?.(true); onReady(pending.value);
      }
    });
  }
  function validLiveState(state) {
    if (state?.isLoadingGlobally || !dimensions(state?.originalImage) || !dimensions(state?.shownImageDimensions) || !state?.designLayer || !positive(state.canvasWidth) || !positive(state.canvasHeight)) return false;
    // Saved states contain only width/height/scaledBy; x/y appear only after
    // DesignLayer computed the new viewport, preventing an old saved size from
    // being mistaken for the current measurement.
    if (!finite(state.shownImageDimensions.x) || !finite(state.shownImageDimensions.y)) return false;
    const rect = host?.getBoundingClientRect?.();
    if (rect && (!positive(rect.width) || !positive(rect.height))) return false;
    if (expectedSource && normalizedUrl(state.originalImage.src, host?.ownerDocument?.URL) !== normalizedUrl(expectedSource, host?.ownerDocument?.URL)) return false;
    return true;
  }
  function update(command, value) {
    const own = revision, editor = getEditor?.();
    if (!active || !editor?.updateState) return false;
    let accepted = false;
    editor.updateState(state => {
      if (!active || own !== revision || editor !== getEditor?.()) return null;
      if (!validLiveState(state)) { publish(imagePostprocessingViewState(state, false), own); return null; }
      const liveShown = dimensions(state.shownImageDimensions);
      const changedCoordinateSystem = !measuredShown || !same(measuredShown.width, liveShown.width) || !same(measuredShown.height, liveShown.height);
      // A regular DOM/view refresh must never replay the older crop over a
      // just-selected preset or drag whose onModify callback has not fired.
      // Rebase once at restoration and only after preview coordinates change.
      const rebased = changedCoordinateSystem ? rebaseImagePostprocessingCrop(cropSnapshot, state.shownImageDimensions, state.adjustments?.crop) : null;
      const crop = rebased || state.adjustments?.crop;
      const resulting = { ...state, ...(rebased ? { adjustments: { ...state.adjustments, crop: rebased } } : {}) };
      const viewState = imagePostprocessingViewState(resulting, true);
      const metrics = viewportMetrics(resulting, crop), changedViewport = metrics !== appliedMetrics;
      const nextMode = command === 'fit' ? 'fit' : command === 'actual' ? 'actual' : command === 'zoom' || command === 'pan' ? 'custom' : viewMode;
      let zoom = null;
      if (viewState.canZoom && nextMode === 'fit' && (command === 'fit' || !ready || changedViewport)) zoom = absoluteZoom(resulting, fitFactor(resulting, crop));
      else if (viewState.canZoom && nextMode === 'actual' && (command === 'actual' || changedViewport)) {
        zoom = absoluteZoom(state, 1 / scaleAtOne(state));
      }
      else if (viewState.canZoom && command === 'zoom') zoom = relativeZoom(resulting, value.multiplier, value.anchor);
      else if (viewState.canZoom && command === 'pan') zoom = relativePan(resulting, value.dx, value.dy);
      if (zoom) resulting.zoom = { ...state.zoom, ...zoom };
      publish(imagePostprocessingViewState(resulting, true), own, { shown: liveShown, cropSnapshot: imagePostprocessingCropSnapshot(resulting), viewMode: viewState.canZoom ? nextMode : viewMode, metrics });
      accepted = viewState.canZoom;
      return rebased || zoom ? {
        ...(rebased ? { adjustments: { ...state.adjustments, crop: rebased } } : {}),
        ...(zoom ? { zoom: { ...state.zoom, ...zoom } } : {}),
      } : null;
    });
    return accepted;
  }
  function refresh() {
    if (!active || frame !== null || refreshTimer !== null) return;
    const own = revision, scheduled = ++refreshRevision;
    const raf = view().requestAnimationFrame?.bind(view()) || (callback => setTimeout(callback, 16));
    const run = () => {
      if (scheduled !== refreshRevision) return;
      refreshRevision++;
      if (frame !== null) { const cancel = view().cancelAnimationFrame?.bind(view()) || clearTimeout; cancel(frame); frame = null; }
      clearTimeout(refreshTimer); refreshTimer = null;
      if (active && own === revision) update();
    };
    frame = raf(run);
    // Event-driven fallback, not a polling loop: inactive tabs may never run
    // their animation frame after a tool/size/DOM change. Whichever fires first
    // cancels the other and publishes exactly one current view snapshot.
    refreshTimer = setTimeout(run, 75);
  }
  function dispose() {
    active = false; ready = false; revision++;
    resizeObserver?.disconnect(); mutationObserver?.disconnect(); resizeObserver = null; mutationObserver = null;
    refreshRevision++;
    if (frame !== null) { const cancel = view().cancelAnimationFrame?.bind(view()) || clearTimeout; cancel(frame); frame = null; }
    clearTimeout(refreshTimer); refreshTimer = null;
    clearTimeout(timer); timer = null; clearTimeout(startupTimer); startupTimer = null;
    const done = resolveStart; resolveStart = null; done?.(false);
    pendingPublication = null; latestView = ''; measuredShown = null; appliedMetrics = ''; host = null;
  }
  function start(savedDesignState, { sourceUrl = savedDesignState?.imgSrc || '', fit = true } = {}) {
    dispose(); active = true; host = getHost?.(); cropSnapshot = imagePostprocessingCropSnapshot(savedDesignState); viewMode = fit ? 'fit' : 'custom'; expectedSource = sourceUrl;
    const own = revision;
    const promise = new Promise(resolve => { resolveStart = resolve; });
    const Resize = view().ResizeObserver, Mutation = view().MutationObserver;
    if (host && Resize) { resizeObserver = new Resize(refresh); resizeObserver.observe(host); }
    if (host && Mutation) { mutationObserver = new Mutation(refresh); mutationObserver.observe(host, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['width', 'height', 'style', 'class'] }); }
    if (timeoutMs > 0) timer = setTimeout(() => {
      if (!active || own !== revision || ready) return;
      // A timed-out attempt is terminal. Delayed observers/animation frames
      // must not later enable controls after the caller received a failure.
      dispose(); onViewChange({ ready: false, cropActive: false, canZoom: false, percent: 100 });
      onError(new Error('The image viewport did not become ready.'));
    }, timeoutMs);
    // Chromium may suspend animation frames in an inactive in-app tab. Probe
    // initialization independently until the live image/canvas is ready; normal
    // view synchronization remains coalesced through animation frames.
    const probe = () => {
      startupTimer = null;
      if (!active || own !== revision || ready) return;
      update();
      if (active && own === revision && !ready) startupTimer = setTimeout(probe, 75);
    };
    startupTimer = setTimeout(probe, 0);
    refresh(); return promise;
  }
  function observeDesignState(state) {
    // Called only from the vendor's onModify callback, which reports authored
    // design actions (including Undo/Redo/Reset), not UPDATE_STATE or canvas
    // measurement changes. Reject delayed initialization/old-source callbacks.
    if (!active || !ready || !validLiveState(state)) return false;
    cropSnapshot = imagePostprocessingCropSnapshot(state);
    const own = revision, eventShown = dimensions(state.shownImageDimensions), editor = getEditor?.();
    // onModify is deferred by the vendor. If another authored crop already
    // arrived in the same coordinate system, prefer that current store over
    // the older callback's crop. If dimensions changed, the callback remains
    // the consistent crop+dimensions pair used for rebasing.
    editor?.updateState?.(live => {
      if (!active || own !== revision || editor !== getEditor?.() || !validLiveState(live)) return null;
      const latestShown = dimensions(live.shownImageDimensions);
      if (eventShown && latestShown && same(eventShown.width, latestShown.width) && same(eventShown.height, latestShown.height)) cropSnapshot = imagePostprocessingCropSnapshot(live);
      return null;
    });
    refresh(); return true;
  }
  return {
    start, refresh, observeDesignState,
    fit: () => update('fit'), actualSize: () => update('actual'),
    zoomBy: (multiplier, anchor) => positive(multiplier) ? update('zoom', { multiplier, anchor }) : false,
    panBy: (dx, dy) => finite(dx) && finite(dy) ? update('pan', { dx, dy }) : false,
    dispose, get ready() { return ready; },
  };
}

// Same preview geometry, without the native color/filter effects. Unlike
// exporting an uncropped source image, this preserves crop, rotation, flips,
// canvas pan and zoom in the actual current viewport.
export function imagePostprocessingBeforeCanvas(state) {
  const stage = state?.designLayer?.getStage?.();
  if (!stage?.clone || !stage?.width || !stage?.height || ![stage.width(),stage.height()].every(value=>Number.isFinite(value)&&value>0)) return null;
  let cloned;
  try {
    cloned = stage.clone({ listening: false });
    // Filerobot 4.9.1's own getCurrentImgData exports its first design layer and
    // removes the following transformer layer. Follow that pinned structure.
    const children = [...(cloned.getChildren?.() || cloned.children || [])];
    if (!children.length) return null;
    for (const child of children.slice(1)) child.destroy();
    const image = cloned.findOne?.('#FIE_original-image');
    if (!image?.filters || !image?.clearCache || !cloned.toCanvas) return null;
    image.filters([]);
    image.clearCache();
    return cloned.toCanvas({ x: 0, y: 0, width: stage.width(), height: stage.height(), pixelRatio: 1 });
  } finally { cloned?.destroy?.(); }
}

export function imagePostprocessingHistogram(pixels, bins = 48) {
  const counts = Array.from({ length: bins }, () => 0);
  if (!pixels || bins < 2 || bins > 256) return counts;
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    if (pixels[index + 3] < 32) continue;
    const luminance = .2126 * pixels[index] + .7152 * pixels[index + 1] + .0722 * pixels[index + 2];
    counts[Math.min(bins - 1, Math.floor(luminance / 256 * bins))]++;
  }
  return counts;
}
