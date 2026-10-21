import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { isReadOnlyVideoProject, videoArchiveItems, renderVideoArchive } from '../src/composer-video-archive.js';
import { videoComposerLegacyReadOnly } from '../backend/video-composer-project-policy.mjs';

const clip = (id, promptId = id) => ({ id, name: id, source: { kind: 'job', promptId, fileIndex: 0 },
  sourceInfo: { revision: 'revision-' + id, url: '/recorded/' + id, duration: 7 }, trimStart: .5, trimEnd: 5 });
const project = changes => ({ id: 'saved', name: 'Original work', scenes: [{ id: 'scene', candidates: [] }], clips: [], timeline: [], ...changes });
function deepFreeze(value) {
  if (value && typeof value === 'object') { Object.freeze(value); for (const child of Object.values(value)) deepFreeze(child); }
  return value;
}
const resolveCandidate = candidate => candidate.files?.length ? { kind: 'job', promptId: candidate.promptId, fileIndex: 0 } : null;

test('archive policy protects multi-scene, multi-placement and held work without treating ordinary history as assembly', () => {
  for (const changes of [{ scenes: [{}, {}] }, { clips: [clip('a'), clip('b')] }, { timeline: [clip('a'), clip('b')] },
    { scenes: [{ continuation: { timelineId: 'old' } }] }, { scenes: [{ renderer: { kind: 'still' } }] },
    { workspace: 'music-video' }, { musicVideo: { workId: 'song' } }, { directorVerification: { required: true } }]) {
    const value = deepFreeze(project(changes));
    assert.equal(isReadOnlyVideoProject(value), true, JSON.stringify(changes));
    assert.equal(isReadOnlyVideoProject(value), videoComposerLegacyReadOnly(value), 'The UI and public authoring boundary agree');
  }
  const single = project({ scenes: [{ id: 'one', candidates: Array.from({ length: 8 }, (_, n) => ({ promptId: String(n) })) }],
    clips: [clip('bin')], timeline: [clip('one')], audioTrack: { source: { kind: 'asset', assetId: 'song' } } });
  assert.equal(isReadOnlyVideoProject(deepFreeze(single)), false);
  assert.equal(isReadOnlyVideoProject(single), videoComposerLegacyReadOnly(single));
  for (const value of [null, undefined, {}, project()]) assert.equal(isReadOnlyVideoProject(value), false);
});

test('recorded timeline is authoritative and keeps every placement, order, source version and independent trim', () => {
  const value = deepFreeze(project({ timeline: [clip('closing', 'same'), { ...clip('opening', 'same'), trimStart: 0, trimEnd: 1 }],
    clips: [clip('unused')], scenes: [{ id: 'unused-scene', candidates: [] }] }));
  const original = JSON.stringify(value), items = videoArchiveItems(value, { sourceForCandidate: () => assert.fail('Timeline must not resolve candidates') });
  assert.deepEqual(items, value.timeline);
  assert.notEqual(items, value.timeline); assert.notEqual(items[0].source, value.timeline[0].source);
  assert.notEqual(items[0].sourceInfo, value.timeline[0].sourceInfo);
  items[0].source.promptId = 'local-preview'; items[0].sourceInfo.url = '/preview-only';
  assert.equal(JSON.stringify(value), original);
});

test('bin-only legacy work remains individual original media and never gains a synthetic saved timeline', () => {
  const value = deepFreeze(project({ clips: [clip('b'), clip('a')] })), before = JSON.stringify(value);
  const items = videoArchiveItems(value, { sourceForCandidate: () => assert.fail('Bin must not resolve candidates') });
  assert.deepEqual(items, value.clips); assert.deepEqual(value.timeline, []); assert.equal(JSON.stringify(value), before);
});

test('scene fallback prefers the selected completed take and retains original scene trim and file metadata', () => {
  const value = deepFreeze(project({ scenes: [{ id: 'scene-one', name: 'Opening', selectedCandidateId: 'chosen', trimStart: 2, trimEnd: 4,
    candidates: [{ promptId: 'other', status: 'complete', files: [{ filename: 'other.mp4' }] },
      { promptId: 'chosen', status: 'complete', files: [{ filename: 'chosen.mp4', revision: 'pinned', duration: 9 }] }] }] }));
  const before = JSON.stringify(value), items = videoArchiveItems(value, { sourceForCandidate: resolveCandidate });
  assert.deepEqual(items, [{ id: 'scene-one', name: 'Opening', source: { kind: 'job', promptId: 'chosen', fileIndex: 0 },
    sourceInfo: { filename: 'chosen.mp4', revision: 'pinned', duration: 9 }, trimStart: 2, trimEnd: 4 }]);
  assert.equal(JSON.stringify(value), before); assert.deepEqual(value.timeline, []);
});

test('scene fallback skips unplayable selected takes and unfinished candidates without changing the selection', () => {
  const value = deepFreeze(project({ scenes: [{ id: 'one', selectedCandidateId: 'missing', candidates: [
    { promptId: 'missing', status: 'complete', files: [] }, { promptId: 'running', status: 'running', files: [{ filename: 'partial.mp4' }] },
    { promptId: 'ready', status: 'complete', files: [{ filename: 'ready.mp4' }] },
  ] }, { id: 'two', candidates: [{ promptId: 'failed', status: 'failed' }] }] }));
  assert.deepEqual(videoArchiveItems(value, { sourceForCandidate: resolveCandidate }).map(item => item.source.promptId), ['ready']);
  assert.equal(value.scenes[0].selectedCandidateId, 'missing');
  assert.deepEqual(videoArchiveItems(value), []);
});

test('candidate resolver receives an isolated record and cannot mutate retained media metadata', () => {
  const value = deepFreeze(project({ scenes: [{ id: 'one', candidates: [{ promptId: 'take', status: 'complete', files: [{ filename: 'original.mp4' }] }] }] }));
  const items = videoArchiveItems(value, { sourceForCandidate: candidate => { candidate.files[0].filename = 'changed.mp4'; return resolveCandidate(candidate); } });
  assert.equal(items[0].sourceInfo.filename, 'original.mp4');
  assert.equal(value.scenes[0].candidates[0].files[0].filename, 'original.mp4');
});

test('fallback identifiers are deterministic, unique and do not displace a later valid recorded identifier', () => {
  const value = deepFreeze(project({ timeline: [clip(''), clip('archive-timeline-1'), clip('same'), clip('same'), clip('<bad>')] }));
  const first = videoArchiveItems(value), second = videoArchiveItems(value);
  assert.deepEqual(first.map(item => item.id), second.map(item => item.id));
  assert.equal(new Set(first.map(item => item.id)).size, first.length);
  assert.equal(first[1].id, 'archive-timeline-1'); assert.equal(first[2].id, 'same');
  assert.ok(first.every(item => /^[A-Za-z0-9_-]+$/.test(item.id)));
  assert.equal(value.timeline[0].id, ''); assert.equal(value.timeline[3].id, 'same');
});

test('archive markup exposes escaped selection only, without editing, dragging or duplicate playback controls', () => {
  const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const labels = { legacyReadOnlyTitle: 'Previous work <archive>', legacyReadOnlyHelp: 'Read <only>', legacyMedia: 'Media' };
  const button = (action, label, { value, disabled, attributes }) => `<button type="button" data-cv-action="${action}" data-value="${esc(value)}" ${attributes}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
  const items = [{ ...clip('chosen'), name: '<img src=x onerror=alert(1)>' }, { id: 'missing', name: '', source: null }];
  const html = renderVideoArchive({ project: project(), items, selectedId: 'chosen', playing: true, esc, tr: key => labels[key], button });
  const dom = new JSDOM(html), root = dom.window.document;
  assert.equal(root.querySelector('img,script,input,select,textarea,[draggable]'), null);
  assert.deepEqual([...root.querySelectorAll('button')].map(node => node.dataset.cvAction), ['archive-clip', 'archive-clip']);
  assert.equal(root.querySelector('[data-value=chosen]').getAttribute('aria-pressed'), 'true');
  assert.equal(root.querySelector('[data-value=missing]').disabled, true);
  assert.equal(root.querySelector('[data-value=chosen]').textContent, items[0].name);
  assert.equal(root.querySelector('[data-value=missing]').textContent, 'Media 2');
  assert.equal(root.querySelector('h3').textContent, labels.legacyReadOnlyTitle);
  assert.equal(root.querySelector('[data-cv-archive]'), null, 'The retained slot is owned by the composer, not nested inside its content');
  assert.equal(root.querySelector('[data-cv-archive-items]').dataset.playing, 'true');
  dom.window.close();
});

test('missing project renders no archive panel and missing collection data does not throw', () => {
  assert.equal(renderVideoArchive({ project: null }), '');
  assert.deepEqual(videoArchiveItems(undefined), []);
  assert.deepEqual(videoArchiveItems(project({ timeline: null, clips: {}, scenes: null })), []);
});
