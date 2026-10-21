import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createSingleVideoControls } from '../src/composer-video-single.js';
import { isReadOnlyVideoProject, videoArchiveItems, renderVideoArchive } from '../src/composer-video-archive.js';

const copy = value => JSON.parse(JSON.stringify(value));
const sourceKey = source => source?.kind === 'job' ? `${source.environmentId || 'env'}:${source.promptId}:${source.fileIndex || 0}` : source?.kind === 'asset' ? 'asset:' + source.assetId : '';
const source = promptId => ({ kind: 'job', promptId, fileIndex: 0 });
const take = (promptId, duration = 8) => ({ promptId, name: 'Take ' + promptId, status: 'complete',
  files: [{ filename: promptId + '.mp4', revision: 'revision-' + promptId, ...(duration === null ? {} : { durationSeconds: duration }) }] });
const clip = (id, promptId = 'first') => ({ id, name: 'Recorded ' + id, source: source(promptId),
  sourceInfo: { filename: promptId + '.mp4', revision: 'pinned-' + promptId, duration: 8 }, trimStart: 1, trimEnd: 6 });
const project = changes => ({ id: 'project', name: 'Saved original', revision: 5, scenes: [{ id: 'scene', settings: { prompt: 'Original prompt' }, candidates: [take('first')] }],
  clips: [], timeline: [], audioTrack: { source: { kind: 'asset', assetId: 'music' }, volumeDb: -8, sourceInfo: { revision: 'original-audio' } }, ...changes });
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
function deepFreeze(value) { if (value && typeof value === 'object') { Object.freeze(value); for (const child of Object.values(value)) deepFreeze(child); } return value; }

function fixture(t, { value = project(), selected = take('first'), readOnly, busy = false } = {}) {
  const dom = new JSDOM('<main><div data-cv-trim-panel></div><div data-cv-single-tools></div><section data-cv-archive></section></main>');
  t.after(() => dom.window.close());
  const host = dom.window.document.querySelector('main'), calls = { persist: 0, results: 0, toolbar: 0, explicit: 0, previews: [] };
  const state = { project: value, selected, previewSource: selected ? source(selected.promptId) : null, clipId: '', submitting: false, conflict: false };
  const jobs = new Map([take('first'), take('second'), selected].filter(Boolean).map(item => [item.promptId, item]));
  const durations = new Map(), videoFile = job => job?.files?.[0] || null;
  const sourceForJob = job => job?.status === 'complete' && videoFile(job) ? source(job.promptId) : null;
  const archiveItems = () => videoArchiveItems(state.project, { sourceForCandidate: sourceForJob });
  const tr = (key, values = {}) => key === 'sourceDuration' ? `Duration ${values.seconds}` : key;
  const button = (action, label, { value, disabled, attributes } = {}) => `<button type="button" data-cv-action="${action}" data-value="${esc(value)}" ${attributes || ''}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
  const controls = createSingleVideoControls({ state, getHost: () => host,
    readOnly: () => readOnly ?? isReadOnlyVideoProject(state.project), archiveItems,
    renderArchive: () => renderVideoArchive({ project: state.project, items: archiveItems(), selectedId: state.clipId, playing: state.playing, esc, tr, button }),
    sourceKey, sourceForJob, sourceJob: (reference, info) => info ? { ...jobs.get(reference?.promptId), files: [info] } : jobs.get(reference?.promptId),
    sourceName: (reference, fallback) => fallback || reference?.promptId || '', videoFile,
    mediaDurations: durations, mediaDurationKey: file => file?.filename || '',
    previewSource: (reference, info) => { calls.previews.push({ reference: copy(reference), info: copy(info) }); state.previewSource = copy(reference); state.selected = { promptId: reference.promptId, status: 'complete', files: [copy(info)] }; },
    persist: () => calls.persist++, paintResults: () => calls.results++, paintToolbar: () => calls.toolbar++,
    busyProject: () => busy, tr, esc, onExplicitChoice: () => calls.explicit++,
  });
  const field = (kind, number) => { const input = dom.window.document.createElement('input'); input.type = 'number'; input.step = 'any'; input.dataset.cvTrim = kind; input.value = String(number); let reports = 0; input.reportValidity = () => { reports++; return !input.validationMessage; }; return { input, reports: () => reports }; };
  return { dom, host, state, calls, controls, jobs, durations, field };
}

test('viewing and ensuring an existing single placement preserves its identity, source pin and trim without saving', t => {
  const value = project({ timeline: [clip('original')] }), before = copy(value), f = fixture(t, { value });
  assert.equal(f.controls.timelineClip(), value.timeline[0]);
  assert.equal(f.controls.ensureSingleClip(), value.timeline[0]);
  assert.equal(f.state.clipId, 'original'); assert.deepEqual(value, before);
  assert.equal(f.calls.persist, 0); assert.equal(f.calls.previews.length, 0);
});

test('a different displayed take remains a transient view until an explicit single-clip operation records it', t => {
  const value = project({ timeline: [clip('old')] }), before = copy(value), second = take('second', 12), f = fixture(t, { value, selected: second });
  const preview = f.controls.timelineClip();
  assert.equal(preview.id, 'single-preview'); assert.deepEqual(preview.source, source('second'));
  assert.equal(preview.trimStart, 0); assert.equal(preview.trimEnd, null); assert.deepEqual(value, before);
  const recorded = f.controls.ensureSingleClip();
  assert.match(recorded.id, /^clip-/); assert.equal(value.timeline.length, 1); assert.equal(value.timeline[0], recorded);
  assert.notEqual(recorded.sourceInfo, second.files[0]); assert.notEqual(recorded.source, f.state.previewSource);
  assert.equal(recorded.sourceInfo.revision, 'revision-second');
  assert.deepEqual(value.scenes, before.scenes); assert.deepEqual(value.audioTrack, before.audioTrack); assert.deepEqual(value.clips, []);
  assert.equal(f.controls.ensureSingleClip().id, recorded.id, 'Repeated export preparation must not create another placement');
  assert.equal(f.calls.persist, 0, 'The caller owns authoring persistence and export ordering');
});

test('a stored single clip remains addressable when no generated take is currently selected', t => {
  const value = project({ timeline: [clip('saved')] }), f = fixture(t, { value, selected: null });
  assert.equal(f.controls.timelineClip(), value.timeline[0]); assert.equal(f.controls.clipDuration(f.controls.timelineClip()), 8);
});

test('read-only selection previews independent original placements while every retained project field stays frozen', t => {
  const value = deepFreeze(project({ timeline: [clip('opening'), { ...clip('closing'), trimStart: 4, trimEnd: 8 }] }));
  const before = JSON.stringify(value), f = fixture(t, { value });
  f.state.clipId = 'opening'; assert.equal(f.controls.timelineClip().trimStart, 1);
  f.controls.selectClip('closing', { explicit: true });
  assert.equal(f.state.clipId, 'closing'); assert.equal(f.controls.timelineClip().trimStart, 4);
  assert.deepEqual(f.calls.previews[0].reference, source('first')); assert.equal(f.calls.explicit, 1);
  assert.equal(f.controls.ensureSingleClip(), null); assert.equal(f.controls.trimView(), '');
  f.controls.updateTrim(f.field('trimStart', 5).input);
  assert.equal(JSON.stringify(value), before); assert.equal(f.calls.persist, 1, 'Selection can store local view state, never author the project');
  f.controls.selectClip('not-recorded'); assert.equal(f.calls.previews.length, 1);
});

test('invalid trim requests never create a placement or persist, and a valid trim uses measured duration', t => {
  const f = fixture(t), before = copy(f.state.project);
  for (const [key, value] of [['trimStart', -1], ['trimStart', 8], ['trimEnd', 0], ['trimEnd', 8.5], ['trimEnd', Number.NaN]]) {
    const field = f.field(key, value); f.controls.updateTrim(field.input);
    assert.equal(field.input.validationMessage, 'invalidTrim'); assert.equal(field.reports(), 1);
  }
  assert.deepEqual(f.state.project, before); assert.equal(f.calls.persist, 0);
  const quietInvalid = f.field('trimEnd', -1); f.controls.updateTrim(quietInvalid.input, { report: false });
  assert.equal(quietInvalid.reports(), 0); assert.equal(f.calls.persist, 0);
  const end = f.field('trimEnd', 8.005); f.controls.updateTrim(end.input);
  assert.equal(f.state.project.timeline.length, 1); assert.equal(f.state.project.timeline[0].trimEnd, 8);
  assert.equal(f.state.project.timeline[0].trimStart, 0); assert.equal(f.calls.persist, 1);
  const start = f.field('trimStart', 2); f.controls.updateTrim(start.input);
  assert.equal(f.state.project.timeline[0].trimStart, 2); assert.equal(f.state.project.timeline[0].trimEnd, 8);
  assert.equal(f.calls.persist, 2); assert.deepEqual(f.state.project.audioTrack, before.audioTrack);
});

test('read-only, busy, submitting and conflict states reject trim authoring before validation or persistence', t => {
  for (const mode of ['readOnly', 'busy', 'submitting', 'conflict']) {
    const value = deepFreeze(project()), f = fixture(t, { value, readOnly: mode === 'readOnly', busy: mode === 'busy' });
    if (mode === 'submitting') f.state.submitting = true;
    if (mode === 'conflict') f.state.conflict = true;
    const field = f.field('trimStart', 2); f.controls.updateTrim(field.input);
    assert.equal(f.calls.persist, 0, mode); assert.equal(field.reports(), 0, mode); assert.deepEqual(value.timeline, []);
  }
});

test('duration comes from recorded or measured media, not requested generation settings', t => {
  const selected = take('first', null); selected.settings = { frames: 240, fps: 24 };
  const f = fixture(t, { selected });
  assert.equal(f.controls.clipDuration(f.controls.timelineClip()), null);
  f.durations.set('first.mp4', 7.3);
  assert.equal(f.controls.clipDuration(f.controls.timelineClip()), 7.3);
  assert.equal(f.controls.clipDuration({ source: source('first'), sourceInfo: { duration: 2.5, durationSeconds: 3, filename: 'first.mp4' } }), 2.5);
  assert.equal(f.controls.clipDuration({ source: source('first'), sourceInfo: { duration: -1, durationSeconds: '4.5' } }), 4.5);
  f.durations.clear(); f.jobs.get('first').durationSeconds = 6.2;
  assert.equal(f.controls.clipDuration({ source: source('first') }), 6.2);
});

test('unknown media duration disables trim controls and cannot create a guessed duration or saved placement', t => {
  const f = fixture(t, { selected: take('first', null) }), before = copy(f.state.project);
  f.controls.paintControls();
  assert.ok([...f.host.querySelectorAll('[data-cv-trim]')].every(input => input.disabled));
  assert.ok(f.host.querySelector('[data-cv-trim-panel]').textContent.includes('durationLoading'));
  f.controls.updateTrim(f.field('trimEnd', 3).input);
  assert.deepEqual(f.state.project, before); assert.equal(f.calls.persist, 0);
});

test('controls show the small archive instead of editing tools and never create a nested archive slot', t => {
  const f = fixture(t, { value: deepFreeze(project({ timeline: [clip('one'), clip('two')] })) });
  f.controls.paintControls();
  assert.equal(f.host.querySelector('[data-cv-single-tools]').hidden, true);
  assert.equal(f.host.querySelector('[data-cv-archive]').hidden, false);
  assert.equal(f.host.querySelectorAll('[data-cv-archive]').length, 1);
  assert.equal(f.host.querySelector('[data-cv-trim-panel]').innerHTML, '');
  assert.deepEqual([...f.host.querySelectorAll('[data-cv-action]')].map(node => node.dataset.cvAction), ['archive-clip', 'archive-clip']);
  assert.equal(f.calls.persist, 0);
});

test('repainting a single video retains a focused trim field and its uncommitted value', t => {
  const f = fixture(t); f.controls.paintControls();
  const field = f.host.querySelector('[data-cv-trim=trimStart]'); field.focus(); field.value = '3.25';
  f.controls.paintControls();
  assert.equal(f.host.querySelector('[data-cv-trim=trimStart]'), field); assert.equal(field.value, '3.25');
  assert.equal(f.calls.persist, 0); assert.deepEqual(f.state.project.timeline, []);
});

test('background repaint retains the focused read-only clip button and original project', t => {
  const value = deepFreeze(project({ timeline: [clip('one'), clip('two')] })), f = fixture(t, { value });
  const before = JSON.stringify(value); f.controls.paintControls();
  const choice = f.host.querySelector('[data-cv-action=archive-clip]'); choice.focus();
  f.controls.paintControls(); f.controls.paintControls();
  assert.equal(f.host.querySelector('[data-cv-action=archive-clip]'), choice);
  assert.equal(f.dom.window.document.activeElement, choice);
  assert.equal(JSON.stringify(value), before); assert.equal(f.calls.persist, 0);
});
