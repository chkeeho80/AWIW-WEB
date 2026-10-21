// One displayed video owns its trim and soundtrack export. The retained
// timeline field is a storage contract, not a multi-clip editor.
export function createSingleVideoControls({ state, getHost, readOnly, archiveItems, renderArchive, sourceKey,
  sourceForJob, sourceJob, sourceName, videoFile, mediaDurations, mediaDurationKey, previewSource,
  persist, paintResults, paintToolbar, busyProject, tr, esc, onExplicitChoice }) {
  const clone = value => JSON.parse(JSON.stringify(value));
  let archiveElement, archiveMarkup = '';
  function clipDuration(item) {
    const job = sourceJob(item?.source, item?.sourceInfo), file = videoFile(job);
    for (const value of [item?.sourceInfo?.duration, item?.sourceInfo?.durationSeconds, file?.durationSeconds,
      file?.duration, mediaDurations.get(mediaDurationKey(file)), job?.durationSeconds]) {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds > 0) return seconds;
    }
    return null;
  }
  function timelineClip() {
    if (readOnly()) return archiveItems().find(item => item.id === state.clipId) || null;
    const source = state.previewSource || sourceForJob(state.selected);
    const stored = state.project?.timeline?.[0];
    if (!source) return stored || null;
    if (stored && sourceKey(stored.source) === sourceKey(source)) return stored;
    return { id: 'single-preview', name: sourceName(source, state.selected?.name), source,
      sourceInfo: videoFile(state.selected), trimStart: 0, trimEnd: null };
  }
  function ensureSingleClip() {
    if (readOnly() || !state.project || busyProject() || state.submitting || state.conflict) return null;
    const current = timelineClip();
    if (!current?.source || !sourceKey(current.source)) return null;
    const stored = state.project.timeline?.[0];
    if (stored && stored === current) { state.clipId = stored.id; return stored; }
    const clip = { ...clone(current), id: 'clip-' + globalThis.crypto.randomUUID() };
    state.project.timeline = [clip];
    state.clipId = clip.id;
    return clip;
  }
  function trimView() {
    const item = timelineClip(), seconds = clipDuration(item);
    if (readOnly() || !item || !videoFile(state.selected)) return '';
    const disabled = !seconds || busyProject() || state.submitting || state.conflict;
    return `<section class="cv-trim cv-section"><h2>${tr('singleClipSettings')}</h2><label class="field"><span>${tr('timelineClipName')}</span><input data-cv-clip-name maxlength="160" value="${esc(sourceName(item.source, item.name))}"></label><div class="cv-two"><label class="field"><span>${tr('trimStart')}</span><input data-cv-trim="trimStart" type="number" min="0" max="${seconds || 0}" step="any" value="${item.trimStart || 0}"${disabled ? ' disabled' : ''}></label><label class="field"><span>${tr('trimEnd')}</span><input data-cv-trim="trimEnd" type="number" min="0" max="${seconds || 0}" step="any" value="${item.trimEnd ?? seconds ?? ''}"${disabled ? ' disabled' : ''}></label></div><small class="cv-muted cv-small">${seconds ? tr('sourceDuration', { seconds: seconds.toFixed(2) }) : tr('durationLoading')}</small></section>`;
  }
  function updateTrim(field, { report = true } = {}) {
    if (readOnly() || busyProject() || state.submitting || state.conflict) return;
    const view = timelineClip(), seconds = clipDuration(view);
    if (!view || !seconds) return;
    const start = field.dataset.cvTrim === 'trimStart' ? field.valueAsNumber : view.trimStart || 0;
    const end = field.dataset.cvTrim === 'trimEnd' ? field.valueAsNumber : view.trimEnd ?? seconds;
    const valid = Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end <= seconds + .01 && end > start;
    field.setCustomValidity(valid ? '' : tr('invalidTrim'));
    if (!valid) { if (report) field.reportValidity(); return; }
    const current = ensureSingleClip();
    if (!current) return;
    current.trimStart = start; current.trimEnd = Math.min(seconds, end);
    persist(); paintControls();
  }
  function selectClip(id, { explicit = false } = {}) {
    if (!readOnly()) return;
    const item = archiveItems().find(row => row.id === id);
    if (!item) return;
    if (explicit) onExplicitChoice();
    state.clipId = item.id;
    previewSource(item.source, item.sourceInfo);
    persist(); paintResults(); paintControls(); paintToolbar();
  }
  function paintControls() {
    const host = getHost(); if (!host) return;
    const trim = host.querySelector('[data-cv-trim-panel]');
    if (trim && !trim.contains(host.ownerDocument.activeElement)) trim.innerHTML = trimView();
    const tools = host.querySelector('[data-cv-single-tools]');
    if (tools) tools.hidden = readOnly() || !videoFile(state.selected);
    const archive = host.querySelector('[data-cv-archive]');
    if (archive) {
      if (archiveElement !== archive) { archiveElement = archive; archiveMarkup = ''; }
      archive.hidden = !readOnly();
      if (readOnly()) {
        const markup = renderArchive();
        if (archiveMarkup !== markup) { archive.innerHTML = markup; archiveMarkup = markup; }
      } else { archive.replaceChildren(); archiveMarkup = ''; }
    }
  }
  return { timelineClip, clipDuration, trimView, updateTrim, selectClip, ensureSingleClip, paintControls };
}
