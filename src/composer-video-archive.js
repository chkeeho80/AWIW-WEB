// Existing multi-clip work stays readable without restoring its editing UI.
// These helpers never mutate a project or synthesize a saved timeline.
const rows = value => Array.isArray(value) ? value : [];
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);

export function isReadOnlyVideoProject(project) {
  if (!project || typeof project !== 'object') return false;
  const scenes = rows(project.scenes);
  return scenes.length > 1 || rows(project.timeline).length > 1 || rows(project.clips).length > 1
    || scenes.some(scene => scene?.continuation || scene?.renderer);
}

function archiveRows(values, kind) {
  const reserved = new Set(values.map(row => row?.id).filter(validId)), used = new Set();
  return values.map((row, index) => {
    let id = row?.id;
    if (!validId(id) || used.has(id)) {
      const base = `archive-${kind}-${index + 1}`;
      id = base;
      for (let suffix = 1; reserved.has(id) || used.has(id); suffix++) id = `${base}-${suffix}`;
    }
    used.add(id);
    return {
      id, name: typeof row?.name === 'string' ? row.name : '',
      source: clone(row?.source),
      ...(row?.sourceInfo !== undefined ? { sourceInfo: clone(row.sourceInfo) } : {}),
      ...(row?.trimStart !== undefined ? { trimStart: row.trimStart } : {}),
      ...(row?.trimEnd !== undefined ? { trimEnd: row.trimEnd } : {}),
    };
  });
}

export function videoArchiveItems(project, { sourceForCandidate } = {}) {
  const timeline = rows(project?.timeline), clips = rows(project?.clips);
  if (timeline.length) return archiveRows(timeline, 'timeline');
  if (clips.length) return archiveRows(clips, 'clip');
  if (typeof sourceForCandidate !== 'function') return [];
  const values = [];
  for (const scene of rows(project?.scenes)) {
    const candidates = rows(scene?.candidates).filter(candidate => candidate?.status === 'complete');
    const selected = candidates.find(candidate => candidate.promptId === scene.selectedCandidateId);
    const ordered = selected ? [selected, ...candidates.filter(candidate => candidate !== selected)] : candidates;
    for (const candidate of ordered) {
      // A resolver receives a copy so even an accidental mutation cannot edit
      // the retained candidate record during a read-only fallback preview.
      const source = sourceForCandidate(clone(candidate));
      if (!source) continue;
      const sourceInfo = candidate.sourceInfo ?? rows(candidate.files)[source.fileIndex ?? 0];
      values.push({
        id: scene.id, name: scene.name || candidate.name || '', source,
        ...(sourceInfo !== undefined ? { sourceInfo } : {}),
        ...(scene.trimStart !== undefined ? { trimStart: scene.trimStart } : {}),
        ...(scene.trimEnd !== undefined ? { trimEnd: scene.trimEnd } : {}),
      });
      break;
    }
  }
  return archiveRows(values, 'scene');
}

// A saved multi-clip work is read in the same stage as any other video work: its clips are the takes in the list on
// the left (same rows, thumbnails and type), in their order, and the chosen one plays on the stage.
export function renderVideoArchive({ project, items = [], selectedId = '', playing = false, esc, tr, thumb = () => '' }) {
  if (!project) return '';
  const label = tr('legacyMedia');
  const entries = items.map((item, index) => {
    const name = item.name || `${label} ${index + 1}`;
    return `<li class="cv-take"><button type="button" class="cv-candidate" data-cv-action="archive-clip" data-value="${esc(item.id)}" aria-pressed="${item.id === selectedId}"${item.source ? '' : ' disabled'}>${item.source ? thumb(item) : ''}<span class="cv-take-text"><strong>${esc(name)}</strong><small>${index + 1} / ${items.length}</small></span></button></li>`;
  }).join('');
  return `<p class="cv-rail-label">${esc(tr('legacyReadOnlyTitle'))}</p><p class="cv-muted cv-small">${esc(tr('legacyReadOnlyHelp'))}</p><ol class="cv-run-list cv-archive-items" data-cv-archive-items data-playing="${Boolean(playing)}" aria-label="${esc(label)}">${entries}</ol>`;
}
