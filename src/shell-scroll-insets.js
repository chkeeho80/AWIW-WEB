// Balance known workspace scroll bodies without replacing their native scrollers.
export const shellScrollInsetProperties = ['--shell-scroll-inset', '--shell-scrollbar-size', '--shell-scroll-outset'];
export const shellScrollInsetSelector = '#main :is(' + [
  '.asset-detail-visual-body', '.asset-detail-content-body', '.asset-detail-related-content',
  '.asset-navigation-content', '.asset-library-scroll', '.components-inspector-body',
  '.components-library > [data-components-list]', '.ie-controls', '.settings-region-body',
  '.settings-general-regions', '.settings-connections-regions', '.settings-downloads-regions',
  '.settings-general-main', '.settings-civitai-main', '.settings-inspector',
  '.download-settings-main', '.download-settings-preview', '.ai-v3-inspector',
  '.app-update-main', '.app-update-notes',
  '.comfy-region-content', '.cl-controls-scroll', '.cl-log-content', '.mh-bundles', '.mh-detail-body',
  '.cm-package-list', '.cm-package-detail-body', '.cm-registry-detail-body', '.cm-updates-content',
  '.comfy-terminal-output', '.comfy-terminal-reuse-content',
  '.civitai-region-content', '.curate-library-scroll', '.curate-rules-scroll', '.curate-feed-scroll',
  '.curate-detail-info', '.curate-detail-related', '.c-search-options',
  '.c-search-results-scroll', '.c-search-info', '.c-search-files',
  '.studio-image-list', '.studio-image-details', '.studio-rich-host', '.cu-list-scroll', '.cu-reader-scroll',
  '.activity-scroll', '.activity-detail', '.ci-scroll', '.ci-column-body', '.cvoice-scroll',
  '.ci-lora-list', '.studio-ingredients', '.studio-authoring', '.cv-scroll', '.cv-inspector',
  '.cv-lora-list', '.cv-projects-body', '.cv-drawer-body',
  '.cm-author', '.cm-writing', '.cm-side', '.cr-preparation', '.cr-side',
  '.cmv-columns > .cmv-column', '.cvoice-region',
  '.cr-card[data-cr-dialogue]', '.p-composition-materials', '.p-material-catalog', '.p-editor-writing',
].join(',') + ')';

// These callers have zero end margins and explicitly budget any native-bar outset.
// Composer column budgets belong to their layout; nested scrollers keep no budget.
const outsetSelector = [
  '.studio-ingredients', '.studio-authoring', '.ci-lora-list', '.cv-inspector', '.cv-lora-list',
  '.cm-columns > .cm-author', '.cm-columns > .cm-writing', '.cm-columns > .cm-side',
  '.cr-columns > .cr-author > .cr-preparation', '.cr-columns > .cr-side',
  '.cmv-columns > .cmv-column', '.cvoice-body > .cvoice-region',
].join(',');
const pixels = value => Math.max(0, Number.parseFloat(value) || 0);
const rounded = value => Math.round(Math.max(0, value) * 1000) / 1000;

export function measureShellScrollInsets(area, style, allowOutset = false) {
  const rtl = style.direction === 'rtl';
  const inset = pixels(style.paddingInlineStart || (rtl ? style.paddingRight : style.paddingLeft));
  const gutter = rounded(area.offsetWidth - area.clientWidth - pixels(style.borderLeftWidth) - pixels(style.borderRightWidth));
  const budget = allowOutset ? pixels(style.getPropertyValue('--shell-scroll-outset-budget')) : 0;
  return { inset, gutter, outset: rounded(Math.min(Math.max(0, gutter - inset), budget)) };
}

export function mountShellScrollInsets(doc, signal) {
  const win = doc.defaultView;
  if (!win || signal?.aborted) return () => {};
  const observed = new Set();
  const active = new Set();
  const resizeGaps = new Map();
  let frame = null, stopped = false;
  const request = win.requestAnimationFrame?.bind(win) || (callback => win.setTimeout(callback, 0));
  const cancel = win.cancelAnimationFrame?.bind(win) || win.clearTimeout.bind(win);
  const clearResizeGap = area => {
    const gap = resizeGaps.get(area);
    gap?.style.removeProperty('--panel-resize-native-gutter');
    gap?.removeAttribute('data-panel-native-gutter');
    resizeGaps.delete(area);
  };
  const clear = area => {
    clearResizeGap(area);
    area.classList.remove('shell-balanced-scroll', 'shell-balanced-scroll-outset');
    for (const property of shellScrollInsetProperties) area.style.removeProperty(property);
    active.delete(area);
  };
  const set = (area, property, value) => {
    const next = value + 'px';
    if (area.style.getPropertyValue(property) !== next) area.style.setProperty(property, next);
  };
  function update(area) {
    const before = win.getComputedStyle(area);
    if (area.matches('input,textarea,select,iframe,video,audio,canvas') ||
        ['none', 'contents'].includes(before.display) ||
        !['auto', 'scroll'].includes(before.overflowY || before.overflow) || before.direction === 'rtl') {
      if (active.has(area) || area.classList.contains('shell-balanced-scroll')) clear(area);
      return;
    }
    // A hidden ancestor has no measurable box. ResizeObserver retries on reveal.
    if (!area.offsetWidth || !area.clientWidth) return;
    const previousOutset = area.classList.contains('shell-balanced-scroll-outset') ? pixels(area.style.getPropertyValue('--shell-scroll-outset')) : 0;
    const endMargin = Number.parseFloat(before.marginInlineEnd || before.marginRight) || 0;
    const allowOutset = area.matches(outsetSelector) && Math.abs(endMargin + previousOutset) < .01;
    area.classList.add('shell-balanced-scroll');
    active.add(area);
    const { inset, gutter, outset } = measureShellScrollInsets(area, win.getComputedStyle(area), allowOutset);
    set(area, '--shell-scroll-inset', inset);
    set(area, '--shell-scrollbar-size', gutter);
    set(area, '--shell-scroll-outset', outset);
    area.classList.toggle('shell-balanced-scroll-outset', allowOutset && outset > 0);
    // Leave native thumb drags to the scroller. Only the remaining part of an
    // adjacent Composer gap receives resize pointers; its marker stays centered.
    const gap = area.nextElementSibling;
    if (outset > 0 && gap?.matches('.composer-region-divider.panel-resize-gap')) {
      if (resizeGaps.get(area) !== gap) clearResizeGap(area);
      resizeGaps.set(area, gap);
      set(gap, '--panel-resize-native-gutter', outset);
      gap.setAttribute('data-panel-native-gutter', '');
    } else clearResizeGap(area);
  }
  function refresh() {
    frame = null;
    if (stopped) return;
    const current = new Set(doc.querySelectorAll(shellScrollInsetSelector));
    for (const area of observed) if (!current.has(area)) {
      observer?.unobserve(area); observed.delete(area); clear(area);
    }
    for (const area of current) {
      if (!observed.has(area)) { observed.add(area); observer?.observe(area); }
      update(area);
    }
  }
  function schedule() {
    if (!stopped && frame === null) frame = request(refresh);
  }
  const observer = win.ResizeObserver ? new win.ResizeObserver(schedule) : null;
  const mutations = win.MutationObserver ? new win.MutationObserver(schedule) : null;
  mutations?.observe(doc.documentElement || doc, { childList: true, subtree: true });
  win.addEventListener('resize', schedule);
  doc.addEventListener('toggle', schedule, true);
  function stop() {
    if (stopped) return;
    stopped = true;
    if (frame !== null) cancel(frame);
    frame = null;
    observer?.disconnect(); mutations?.disconnect();
    win.removeEventListener('resize', schedule); doc.removeEventListener('toggle', schedule, true);
    for (const area of new Set([...observed, ...active])) clear(area);
    observed.clear();
  }
  signal?.addEventListener('abort', stop, { once: true });
  schedule();
  return schedule;
}
