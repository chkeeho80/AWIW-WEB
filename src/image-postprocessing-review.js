// View-only review of the pinned Filerobot/Konva canvas. Stage.clone() creates
// a detached container in Konva; only that clone's filters/cache are changed.
// The live stage, authored history and output pixels are never written here.
const finite = Number.isFinite;
const positive = value => finite(value) && value > 0;
const clamp = value => Math.max(0, Math.min(100, value));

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

export function imagePostprocessingReviewGeometry(state) {
  const stage = state?.designLayer?.getStage?.();
  return JSON.stringify({
    source: state?.originalImage?.src || state?.imgSrc || '',
    original: { width: state?.originalImage?.width, height: state?.originalImage?.height },
    adjustments: state?.adjustments, resize: state?.resize, shown: state?.shownImageDimensions,
    canvas: { width: state?.canvasWidth, height: state?.canvasHeight, scale: state?.canvasScale },
    zoom: state?.zoom, cropMode: state?.toolId === 'Crop',
    stage: stage ? {
      width: stage.width?.(), height: stage.height?.(), x: stage.x?.(), y: stage.y?.(),
      scaleX: stage.scaleX?.(), scaleY: stage.scaleY?.(), rotation: stage.rotation?.(),
      offsetX: stage.offsetX?.(), offsetY: stage.offsetY?.(),
    } : null,
  });
}

// Same preview geometry, without the native color/filter effects. Unlike
// exporting an uncropped source image, this preserves crop, rotation, flips,
// canvas pan and zoom in the actual current viewport.
export function imagePostprocessingBeforeCanvas(state) {
  const stage = state?.designLayer?.getStage?.();
  if (!stage?.clone || !stage?.width || !stage?.height || !positive(stage.width()) || !positive(stage.height())) return null;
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

export function createImagePostprocessingReview({ tr, onChange = () => {}, onModeChange = () => {}, onAvailabilityChange = () => {} } = {}) {
  let host = null, surface = null, before = null, divider = null, slider = null, histogram = null, histogramNote = null;
  let state = null, mode = 'edit', position = 50, timer = null, epoch = 0, previousSource = null;
  let beforeKey = '', beforeReady = false, available = false, histogramAvailable = false, lastRun = 0, lastPublished = '', lastAvailability = null;
  let lutImage = null, lutRequested = false, imageRevision = 0, controller = null, failure = '';
  const label = (key, fallback) => {
    const value = tr?.(key);
    return typeof value === 'string' && value && value !== key && !value.startsWith('imagePostprocessing.') ? value : fallback;
  };
  const getState = () => ({ mode, position, available: available && !lutRequested, canCompare: available && !lutRequested, histogramAvailable, error: failure });
  function publish() {
    const value = getState(), key = JSON.stringify(value);
    if (key === lastPublished) return;
    lastPublished = key; onChange(value);
    if (lastAvailability !== value.canCompare) { lastAvailability = value.canCompare; onAvailabilityChange(value.canCompare); }
  }
  function paint() {
    if (!surface) return;
    surface.dataset.mode = mode;
    surface.dataset.available = String(available && !lutRequested);
    surface.style.setProperty('--ipp-comparison-position', position + '%');
    before.hidden = !beforeReady || mode === 'edit' || lutRequested;
    before.style.clipPath = mode === 'compare' ? `inset(0 ${100 - position}% 0 0)` : '';
    divider.hidden = mode !== 'compare' || !beforeReady || lutRequested;
    divider.style.setProperty('--ipp-comparison-position', position + '%');
    slider.value = String(position);
    slider.setAttribute('aria-valuetext', Math.round(position) + '%');
    histogram.hidden = !histogramAvailable;
    histogramNote.hidden = histogramAvailable;
    publish();
  }
  function nativeCanvas() {
    return [...(host?.children || [])].find(node => node.tagName === 'CANVAS' && positive(node.width) && positive(node.height)) || null;
  }
  function capable(value) {
    const stage = value?.designLayer?.getStage?.();
    return Boolean(value && !value.isLoadingGlobally && value.originalImage && stage?.clone && stage?.findOne && positive(stage.width?.()) && positive(stage.height?.()));
  }
  function drawHistogram(source) {
    histogramAvailable = false;
    if (!source || !histogram || !host) return;
    const width = source.naturalWidth || source.width, height = source.naturalHeight || source.height;
    if (!positive(width) || !positive(height)) return;
    const sample = host.ownerDocument.createElement('canvas');
    sample.width = 192; sample.height = Math.max(1, Math.min(128, Math.round(192 * height / width)));
    const context = sample.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    context.drawImage(source, 0, 0, sample.width, sample.height);
    const counts = imagePostprocessingHistogram(context.getImageData(0, 0, sample.width, sample.height).data);
    const maximum = Math.max(...counts);
    if (!maximum) return;
    const plot = histogram.getContext('2d');
    if (!plot) return;
    histogram.width = 184; histogram.height = 52;
    plot.clearRect(0, 0, histogram.width, histogram.height);
    plot.fillStyle = host.ownerDocument.defaultView?.getComputedStyle?.(host).getPropertyValue('--muted').trim() || '#8A8A93';
    const stride = histogram.width / counts.length;
    counts.forEach((count, index) => {
      const bar = Math.sqrt(count / maximum) * (histogram.height - 2);
      plot.fillRect(index * stride, histogram.height - bar, Math.max(1, stride - 1), bar);
    });
    histogramAvailable = true;
  }
  function render() {
    timer = null;
    if (!host || !surface) return;
    lastRun = Date.now(); failure = '';
    available = capable(state);
    if (!available) { beforeReady = false; beforeKey = ''; }
    if (available && mode !== 'edit' && !lutRequested) {
      const key = imagePostprocessingReviewGeometry(state);
      if (!beforeReady || key !== beforeKey) {
        beforeReady = false;
        try {
          const canvas = imagePostprocessingBeforeCanvas(state);
          if (canvas && positive(canvas.width) && positive(canvas.height)) {
            const context = before.getContext('2d');
            if (context) {
              before.width = canvas.width; before.height = canvas.height;
              context.drawImage(canvas, 0, 0); beforeKey = key; beforeReady = true;
            }
          }
          if (!beforeReady) available = false;
        } catch { available = false; failure = label('comparisonUnavailable', 'Comparison unavailable'); }
      }
    }
    try { drawHistogram(lutRequested ? lutImage : nativeCanvas()); }
    catch { histogramAvailable = false; }
    if (!available && mode !== 'edit') { mode = 'edit'; onModeChange(mode); }
    paint();
  }
  function schedule(immediate = false) {
    if (!host) return;
    if (immediate && timer !== null) { clearTimeout(timer); timer = null; }
    if (timer !== null) return;
    const own = epoch, delay = immediate ? 0 : Math.max(0, 120 - (Date.now() - lastRun));
    timer = setTimeout(() => { if (own === epoch) render(); }, delay);
  }
  function setMode(next) {
    if (!['edit', 'original', 'compare'].includes(next)) return false;
    if (next !== 'edit' && (!capable(state) || lutRequested)) return false;
    if (next === mode) return true;
    mode = next;
    if (mode !== 'edit' && beforeKey !== imagePostprocessingReviewGeometry(state)) beforeReady = false;
    onModeChange(mode); paint(); schedule(true); return true;
  }
  function mount(element) {
    if (host === element && surface?.parentElement === element) return;
    const retainedState = state, retainedMode = mode;
    dispose(); host = element;
    if (!host) return;
    state = retainedState; mode = retainedMode;
    const doc = host.ownerDocument;
    surface = doc.createElement('div'); surface.className = 'ipp-review'; surface.dataset.ippReviewSurface = ''; surface.dataset.beforeLabel=label('beforeAdjustments','Before adjustments');surface.dataset.afterLabel=label('viewEdit','Edit');
    before = doc.createElement('canvas'); before.className = 'ipp-review-before'; before.hidden = true; before.setAttribute('aria-label', label('beforeAdjustments', 'Before adjustments'));
    divider = doc.createElement('label'); divider.className = 'ipp-review-divider'; divider.hidden = true;
    slider = doc.createElement('input'); slider.type = 'range'; slider.min = '0'; slider.max = '100'; slider.step = '.5'; slider.value = '50'; slider.className = 'ipp-review-range'; slider.setAttribute('aria-label', label('comparisonPosition', 'Comparison position'));
    const marker = doc.createElement('span'); marker.className = 'ipp-review-handle'; marker.setAttribute('aria-hidden', 'true'); divider.append(slider, marker);
    const figure = doc.createElement('figure'); figure.className = 'ipp-review-histogram';
    const caption = doc.createElement('figcaption'); caption.textContent = label('previewHistogram', 'Preview histogram');
    histogram = doc.createElement('canvas'); histogram.width = 184; histogram.height = 52; histogram.setAttribute('role', 'img'); histogram.setAttribute('aria-label', label('previewHistogram', 'Preview histogram'));
    histogramNote = doc.createElement('span'); histogramNote.className = 'ipp-review-histogram-note'; histogramNote.textContent = label('histogramUnavailable', 'Preview not ready');
    figure.append(caption, histogram, histogramNote); surface.append(before, divider, figure); host.append(surface);
    const Abort = doc.defaultView?.AbortController || AbortController;
    controller = new Abort();
    slider.addEventListener('input', () => { position = clamp(Number(slider.value) || 0); paint(); }, { signal: controller.signal });
    paint(); schedule(true);
  }
  function observe(value) {
    if (previousSource && value?.originalImage !== previousSource) {
      beforeReady = false; beforeKey = ''; lutImage = null; lutRequested = false; imageRevision++;
    }
    previousSource = value?.originalImage || null; state = value;
    available = capable(state); paint(); schedule();
  }
  function refresh(options = {}) {
    if (Object.hasOwn(options, 'lutPreview')) {
      imageRevision++; lutImage = null; lutRequested = Boolean(options.lutPreview);
      const value = options.lutPreview, own = epoch, revision = imageRevision;
      if (value?.tagName === 'IMG') lutImage = value;
      else if (typeof (value?.dataUrl || value) === 'string') {
        const url = value?.dataUrl || value;
        if (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(url)) {
          const ImageType = host?.ownerDocument?.defaultView?.Image;
          if (ImageType) {
            const image = new ImageType();
            image.onload = () => { if (host && own === epoch && revision === imageRevision) { lutImage = image; schedule(true); } };
            image.onerror = () => { if (host && own === epoch && revision === imageRevision) { lutImage = null; schedule(true); } };
            image.src = url;
          }
        }
      }
      if (lutRequested && mode !== 'edit') { mode = 'edit'; onModeChange(mode); }
    }
    paint(); schedule(true);
  }
  function dispose() {
    epoch++; imageRevision++; clearTimeout(timer); timer = null; controller?.abort(); controller = null;
    surface?.remove(); host = surface = before = divider = slider = histogram = histogramNote = null;
    state = previousSource = null; beforeKey = ''; beforeReady = available = histogramAvailable = false;
    lutImage = null; lutRequested = false; lastPublished = ''; lastAvailability = null; failure = ''; lastRun = 0;
  }
  return { mount, observe, setMode, refresh, dispose, getState };
}
