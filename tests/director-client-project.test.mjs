import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { directorClientProject, directorClientProjectSummary } from '../backend/director-client-project.mjs';
import { createDirectorService } from '../backend/director.mjs';
import { createDirectorProductionHistoryArchive } from '../backend/director-history-store.mjs';
import { resolveDirectorExecution, resolveDirectorProductionExecution } from '../src/composer-director-execution.js';
import { directorShotTakes, directorTakeSelectable, directorStoryPlanReady, directorShotImageReady } from '../src/composer-director.js';
import { timedShotFixture } from './helpers/director-timed-cast-fixture.mjs';
import { bindReviewedProductionFixture } from './helpers/director-reviewed-production-fixture.mjs';
import { directorPlanSemanticReviewCurrent } from '../backend/director-plan-semantic-review.mjs';

const raw = 'SERVER-ONLY-RECEIPT '.repeat(6000);

test('external Film UI receives only bounded owner status and saved-result identity, not media or execution internals', () => {
  const value = directorClientProject({ id: 'film', externalFilm: { completed: false, editVersion: 2, placementCount: 3,
    currentRenderOperationId: 'render-a', currentDeliveryId: 'delivery-a', counts: { operations: 1, reviews: 5, secret: raw },
    sourcePath: 'C:/private', rawReceipt: raw, delivery: { id: 'delivery-a', assetId: 'asset-a', sourceRevision: 'a'.repeat(64), duration: 12, raw } } });
  assert.equal(value.externalFilm.completed, false); assert.equal(value.externalFilm.delivery.assetId, 'asset-a');
  assert.equal(value.externalFilm.counts.operations, 1); assert.ok(!JSON.stringify(value).includes('SERVER-ONLY'));
  assert.ok(!JSON.stringify(value).includes('C:/private'));
});
const settings = { width: 512, height: 768, frames: 243, fps: 24, steps: 4, seed: 0, generateAudio: true, prompt: 'Move forwards.', output: { folder: 'C:\\Films' } };
const dates = { createdAt: '2026-10-10T04:00:00Z', startedAt: '2026-10-10T04:00:01Z', finishedAt: '2026-10-10T04:00:11Z' };
const quality = { version: 1, required: true, status: 'rejected', passed: false, visualQualityPassed: false, completeSourceVerified: false, audioVerified: false,
  scope: 'sampled-video-pixels', checks: { sourceCoverage: false }, requiredChecks: ['sourceCoverage'], issues: [{ check: 'sourceCoverage', message: 'The described change is not visible.', evidence: 'The object remains stationary.' }], warnings: [],
  boundaryInspection: { version: 9, passed: false, visualQualityPassed: false, audioVerified: false, completeSourceVerified: false, scope: 'blind-pixels-to-source', rawJudgment: raw },
  rawReceipt: raw, reviewInputDiagnostics: { raw }, ...dates };
function projectFixture() {
  const job = { id: 'candidate', promptId: 'job-one', runId: 'run-one', environmentId: 'env', status: 'complete', selectable: false, stale: true, staleReason: 'quality-review-required', settings,
    files: [{ filename: 'Take 1.mp4', mimeType: 'video/mp4', url: '/api/comfy/environments/env/video/jobs/job-one/files/0' }], url: '/api/comfy/environments/env/video/jobs/job-one/files/0',
    qualityReview: quality, timings: { source: 'native-events', phaseDurationsMs: { sampling: 10000 }, complete: true, nodes: [{ raw }] }, graph: { raw }, ...dates };
  const run = { id: 'run-one', status: 'running', phase: 'checking-take', executionEnvironmentId: 'env', currentSceneId: 'shot-one', currentPromptId: 'job-one', sceneIds: ['shot-one'], directorVerification: { raw }, ...dates };
  return { id: 'director-one', revision: 4, name: 'Film', idea: '  새 이야기 🌌\n', script: 'Exact source\n', language: 'English', spokenLanguage: 'Korean', environmentId: 'env', recipeId: 'h3', videoSettings: settings,
    references: [{ id: 'ref', sourceId: 'source', label: '풍경', description: ' \n' }], comments: [{ id: 'comment', text: 'Keep the first beat.' }],
    story: { id: 'story-one', status: 'confirmed', fingerprint: 'story-binding', script: ' \nA source.\r\n', nested: { originalReceipt: 'authored provenance stays exact' } },
    plan: { storyId: 'story-one', storyFingerprint: 'story-binding', shots: [{ id: 'shot-one', sourceId: 'opening', title: 'Opening', duration: 10, action: 'Exact source  🌌', timeline: { segments: [], provenance: { raw: 'Authored plan must not be rewritten' } } }] },
    planSemanticReview: { version: 1, status: 'passed', scope: 'story-and-shots', inputFingerprint: 'plan-binding', reviews: [{ raw }] },
    materialState: { readyShotIds: ['shot-one'], missingShotIds: [], readyEntityIds: ['lead'], conditioning: [{ shotId: 'shot-one', conditioning: 'references' }] },
    materials: { version: 2, storyId: 'story-one', artifacts: [{ id: 'material', entityId: 'lead', kind: 'character', role: 'character', label: 'Lead', sourceId: 'source', url: '/api/comfy/environments/env/video/sources/source/file', inspection: { passed: true, scope: 'image-pixels', rawReceipt: raw }, provenance: { raw } }] },
    music: { id: 'music', url: '/api/comfy/environments/env/music/jobs/music/file', filename: 'Theme.wav', duration: 60, graph: { raw } },
    ai: { id: 'ai', status: 'complete', operation: 'plan', phase: 'complete', completedStages: 39, totalStages: 39, semanticReviews: [{ raw }] },
    production: { id: 'production', action: 'images', status: 'running', phase: 'generating-shot', nextAction: 'generate', sequential: true, environmentId: 'env', shotIndex: 1, shotCount: 6, shotTitle: 'Opening', tasks: [{ id: 'task', kind: 'opening', role: 'opening', entityId: 'opening', shotId: 'shot-one', status: 'inspecting', promptId: 'image-job', progress: { promptId: 'image-job', environmentId: 'env', node: { value: 4, max: 4, label: 'Sampling' } }, candidateArtifact: { id: 'candidate-image', kind: 'opening', sourceId: 'opening', inspection: { passed: false, issues: [{ message: 'Another attempt is needed.' }], rawReceipt: raw } }, ...dates }] },
    productionHistory: [{ id: 'old-production', fullReceipt: raw }],
    execution: { ownerId: 'director-one', status: 'running', environmentId: 'env', executionEnvironmentId: 'env', videoProjectId: 'video-one', run, pollError: null,
      progress: { status: 'running', phase: 'checking-take', stage: { id: 'checking-take' }, environmentId: 'env', runId: run.id, sceneId: 'shot-one', promptId: job.promptId, sceneIndex: 1, sceneTitle: 'Opening', job, qualityReview: quality, completed: 0, total: 1, settings },
      shots: [{ id: 'shot-one', sceneId: 'shot-one', status: 'complete', stale: true, staleReason: 'quality-review-required', selectedPromptId: job.promptId, takes: [job], url: job.url, settings, actualDuration: 10.13 }],
      takePlans: { [job.promptId]: { raw } }, sourceExecutionProjections: { [job.promptId]: { raw } },
      videoProject: { id: 'video-one', environmentId: 'env', run, runs: [{ fullReceipt: raw }], directorVerification: { raw }, scenes: [{ id: 'shot-one', name: 'Opening', settings, selectedCandidateId: job.promptId, candidates: [job] }] },
      exports: [{ id: 'film', status: 'complete', filename: 'Film.mp4', url: '/api/comfy/environments/env/video/project-exports/film/file', previewUrl: '/api/comfy/environments/env/video/project-exports/film/preview', duration: 60.1, width: 512, height: 768, fps: 24, hasAudio: true, sizeBytes: 123456, fileAvailable: true, saveStatus: 'saved', assetId: 'asset-film', storagePath: 'C:\\AWIW\\Film.mp4', outputPath: 'C:\\Films\\Film.mp4', clips: [{ sceneId: 'shot-one', promptId: job.promptId, trimStart: 0, trimEnd: 10 }], directorVerification: { raw }, ...dates }] }, ...dates };
}

test('only the simple sequence exposes a compact current opening job without its internal settings or receipts', () => {
  const project=projectFixture();project.execution.strategy='source-scenes-v1';project.execution.preparationPhase='generating-opening';
  project.execution.opening={promptId:'first-frame',status:'running',createdAt:dates.createdAt,startedAt:dates.startedAt,stage:{id:'sampling'},
    progress:{promptId:'first-frame',node:{value:2,max:8,label:'Image sampler'},raw},settings:{raw},rawReceipt:raw};
  const original=structuredClone(project),client=directorClientProject(project);
  assert.equal(client.execution.strategy,'source-scenes-v1');assert.equal(client.execution.preparationPhase,'generating-opening');
  assert.deepEqual(client.execution.opening,{promptId:'first-frame',status:'running',createdAt:dates.createdAt,startedAt:dates.startedAt,stage:{id:'sampling'},progress:{promptId:'first-frame',node:{value:2,max:8,label:'Image sampler'}}});
  assert.deepEqual(project,original);client.execution.opening.progress.node.value=7;assert.equal(project.execution.opening.progress.node.value,2);
  delete project.execution.strategy;const legacy=directorClientProject(project);assert.equal('opening' in legacy.execution,false);assert.equal('preparationPhase' in legacy.execution,false);
});

test('saved-work summary preserves picker lifecycle and operation guards without cloning authored or production data', () => {
  const full = { ...projectFixture(), saveKind: 'manual', savedAt: '2026-10-10T04:01:00Z', deletedAt: null };
  full.execution.exports.push({ id: 'next-film', status: 'exporting', rawReceipt: raw });
  const before = structuredClone(full), summary = directorClientProjectSummary(full);
  assert.deepEqual(summary, {
    id: full.id, revision: full.revision, name: full.name, saveKind: 'manual', savedAt: full.savedAt,
    deletedAt: null, createdAt: full.createdAt,
    ai: { status: 'complete' }, production: { status: 'running' },
    execution: { ownerId: full.id, status: 'running', run: { status: 'running' },
      exports: [{ status: 'complete' }, { status: 'exporting' }] }
  });
  assert.deepEqual(full, before);
  assert.ok(Buffer.byteLength(JSON.stringify(summary)) < 600, 'The picker does not carry full authored fields or receipts.');
  for (const key of ['story', 'plan', 'references', 'referenceAnalysis', 'videoSettings', 'comments', 'materials', 'materialState', 'productionHistory', 'music'])
    assert.equal(Object.hasOwn(summary, key), false);
  assert.equal(JSON.stringify(summary).includes('SERVER-ONLY-RECEIPT'), false);
  summary.execution.exports[0].status = 'failed';
  assert.equal(full.execution.exports[0].status, 'complete');
  full.deletedAt = '2026-10-10T05:00:00Z'; full.updatedAt = full.deletedAt;
  assert.equal(directorClientProjectSummary(full).deletedAt, full.deletedAt);
  assert.equal(directorClientProjectSummary(full).updatedAt, full.updatedAt);
  assert.equal(directorClientProjectSummary(null), null);
});

test('saved-work summaries retain every running-operation deletion guard and ownership binding', () => {
  const busy = project => ['queued', 'running', 'planning', 'revising', 'canceling'].includes(project.ai?.status)
    || ['queued', 'running', 'canceling'].includes(project.production?.status)
    || ['running', 'queued', 'stopping', 'exporting'].includes(project.execution?.status)
    || ['running', 'queued', 'stopping'].includes(project.execution?.run?.status)
    || Boolean(project.execution?.exports?.some(item => ['exporting', 'canceling'].includes(item.status)));
  const idle = { id: 'saved', revision: 7, name: 'Saved film', saveKind: 'auto', savedAt: dates.finishedAt,
    deletedAt: null, updatedAt: dates.finishedAt, ai: null, production: null,
    execution: { ownerId: 'saved', status: 'complete', run: null, exports: [] } };
  assert.equal(busy(directorClientProjectSummary(idle)), false);
  for (const aiStatus of ['queued', 'running', 'planning', 'revising', 'canceling']) {
    const project = { ...idle, ai: { status: aiStatus, rawReceipt: raw } };
    assert.equal(busy(directorClientProjectSummary(project)), busy(project));
    assert.equal(busy(directorClientProjectSummary(project)), true);
  }
  for (const patch of [
    { production: { status: 'canceling', tasks: [{ rawReceipt: raw }] } },
    { execution: { ...idle.execution, status: 'stopping' } },
    { execution: { ...idle.execution, run: { status: 'running', rawReceipt: raw } } },
    { execution: { ...idle.execution, exports: [{ status: 'canceling', clips: [{ rawReceipt: raw }] }] } }
  ]) assert.equal(busy(directorClientProjectSummary({ ...idle, ...patch })), true);
  const unrelated = { ...idle, execution: { ...idle.execution, ownerId: 'another-project' } };
  assert.equal(directorClientProjectSummary(unrelated).execution.ownerId, 'another-project');
  assert.deepEqual(directorClientProjectSummary({ id: 'saved', ai: null, production: null, execution: null }),
    { id: 'saved', ai: null, production: null, execution: null });
});

test('client projection keeps authored Unicode and readiness exact, is isolated, and omits server-only receipts', () => {
  const full = projectFixture(), before = structuredClone(full), client = directorClientProject(full);
  for (const key of ['story', 'plan', 'references', 'comments', 'videoSettings', 'materialState']) assert.deepEqual(client[key], full[key]);
  assert.equal(directorStoryPlanReady(client), false, 'An unverified old passed label does not enable the current client workflow.');
  assert.equal(full.planSemanticReview.status, 'passed', 'Presentation does not edit the saved receipt.');
  assert.equal(directorShotImageReady(client, client.plan.shots[0]), directorShotImageReady(full, full.plan.shots[0]));
  assert.equal(client.productionHistory, undefined); assert.equal(client.execution.takePlans, undefined); assert.equal(client.execution.sourceExecutionProjections, undefined);
  assert.equal(client.execution.videoProject.runs, undefined); assert.equal(client.execution.videoProject.directorVerification, undefined);
  assert.equal(JSON.stringify(client).includes('SERVER-ONLY-RECEIPT'), false);
  assert.ok(Buffer.byteLength(JSON.stringify(client)) < Buffer.byteLength(JSON.stringify(full)) / 30);
  client.story.script = 'Changed'; client.execution.shots[0].takes[0].qualityReview.issues[0].message = 'Changed';
  assert.deepEqual(full, before); assert.equal(directorClientProject(null), null);
});

test('HTTP review status stays passed for an exact current Plan and marks a contradictory compiler contract stale without editing source', () => {
  const { shot, story } = timedShotFixture(), project = { id: 'current-film', idea: '정확한 원문 Ω', script: '',
    style: '고요한 영상 Ω', language: 'English', references: [], comments: [], story,
    plan: { storyId: story.id, shots: [shot] } };
  bindReviewedProductionFixture(project, { originalStory: '원래의 큰 이야기 Ω\n두 인물이 만나 대화한다.' });
  project.planSemanticReview.passed = true;
  const before = structuredClone(project), client = directorClientProject(project);
  assert.equal(directorPlanSemanticReviewCurrent(project), true);
  assert.equal(client.planSemanticReview.status, 'passed'); assert.equal(client.planSemanticReview.passed, true);
  assert.deepEqual(project, before);
  const contradictory = structuredClone(project);
  contradictory.plan.shots[0].continuity.start.actors[0].position = 'A former compiler-declared different START.';
  const rejectedBefore = structuredClone(contradictory), stale = directorClientProject(contradictory);
  assert.equal(directorPlanSemanticReviewCurrent(contradictory), false);
  assert.equal(stale.planSemanticReview.status, 'stale'); assert.equal(stale.planSemanticReview.passed, false);
  for (const key of ['idea', 'script', 'style', 'story', 'plan']) assert.deepEqual(stale[key], contradictory[key]);
  assert.deepEqual(contradictory, rejectedBefore); assert.equal(contradictory.planSemanticReview.status, 'passed');
});

test('current-job progress, QA scope and rejected or stale take selection are unchanged by projection', () => {
  const full = projectFixture(), client = directorClientProject(full);
  for (const key of ['required', 'status', 'passed', 'visualQualityPassed', 'completeSourceVerified', 'audioVerified', 'scope', 'issues', 'warnings'])
    assert.deepEqual(client.execution.shots[0].takes[0].qualityReview[key], full.execution.shots[0].takes[0].qualityReview[key]);
  const summary = p => { const v = resolveDirectorExecution({ project: p, now: Date.parse('2026-10-10T04:00:20Z') });
    return Object.fromEntries(['state', 'stage', 'active', 'indeterminate', 'value', 'max', 'elapsedMs', 'detail', 'sceneId', 'sceneIndex', 'sceneTitle', 'sceneCount', 'completed', 'total', 'settings'].map(k => [k, v[k]])); };
  assert.deepEqual(summary(client), summary(full)); assert.equal(summary(client).stage, 'checking-take');
  assert.equal(directorTakeSelectable(directorShotTakes(client, 'shot-one')[0]), false);
  for (const patch of [{ status: 'passed', passed: true }, { status: 'rejected', passed: false }, { status: 'checking', passed: false }]) {
    const take = full.execution.shots[0].takes[0]; take.qualityReview = { ...quality, ...patch }; take.stale = false; take.selectable = patch.passed;
    assert.equal(directorTakeSelectable(directorShotTakes(directorClientProject(full), 'shot-one')[0]), directorTakeSelectable(directorShotTakes(full, 'shot-one')[0]));
  }
  full.execution.pollError = 'Connection failed'; assert.deepEqual(summary(directorClientProject(full)), summary(full));
  assert.equal(summary(directorClientProject(full)).state, 'disconnected');
});

test('material inspection progress and film media, saved asset, deletion and timing receipts remain usable', () => {
  const full = projectFixture(), client = directorClientProject(full);
  const now = Date.parse('2026-10-10T04:00:20Z'), view = p => resolveDirectorProductionExecution({ production: p.production, now });
  const keys = ['active', 'state', 'stage', 'value', 'max', 'elapsedMs', 'nodeLabel', 'detail', 'completed', 'total'];
  for (const key of keys) assert.deepEqual(view(client)[key], view(full)[key]);
  assert.equal(view(client).stage, 'inspecting');
  const film = client.execution.exports[0];
  for (const key of ['url', 'previewUrl', 'status', 'saveStatus', 'assetId', 'fileAvailable', 'outputPath', 'storagePath', 'filename', 'duration', 'hasAudio', 'sizeBytes', ...Object.keys(dates)]) assert.deepEqual(film[key], full.execution.exports[0][key]);
  assert.deepEqual(film.clips, full.execution.exports[0].clips);
  full.execution.exports[0].deletedAt = '2026-10-10T05:00:00Z'; full.execution.exports[0].fileAvailable = false;
  assert.equal(directorClientProject(full).execution.exports[0].deletedAt, full.execution.exports[0].deletedAt);
  assert.equal(directorClientProject(full).execution.exports[0].fileAvailable, false);
});

test('only HTTP GET responses project saved records; internal reads and archives retain full receipts', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'director-client-project-')); let service;
  const runtime = { generate() { throw new Error('This read-only test must not call a model.'); }, status: () => ({ ready: false, models: [] }) };
  t.after(async () => { await service?.close(); const target = relative(tmpdir(), dataDir); assert.ok(target && !target.startsWith('..') && !isAbsolute(target)); await rm(dataDir, { recursive: true, force: true }); });
  service = await createDirectorService({ dataDir, runtime }); const created = await service.create({ name: 'Exact source', script: '원문 🌌\n' }); await service.close();
  const record = { ...created, ai: { id: 'ai', status: 'failed', operation: 'plan', error: 'Review failed', rawReceipt: raw }, productionHistory: [{ id: 'old', exactSource: ' 원문 🌌\r\n', rawReceipt: raw }] };
  const db = new DatabaseSync(join(dataDir, 'director', 'director.sqlite3')), archive = createDirectorProductionHistoryArchive(db), prepared = archive.prepare(record);
  archive.commit(prepared, payload => db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(payload, record.id)); db.close();
  service = await createDirectorService({ dataDir, runtime });
  const stored = await service.read(record.id); assert.deepEqual(stored.productionHistory, record.productionHistory); assert.equal(stored.ai.rawReceipt, raw);
  const path = '/api/director/projects/' + record.id;
  const detail = (await service.handle({ method: 'GET', path })).data, listed = (await service.handle({ method: 'GET', path: '/api/director/projects' })).data.items[0];
  assert.equal(detail.script, record.script); assert.equal(detail.ai.error, record.ai.error); assert.equal(detail.ai.rawReceipt, undefined); assert.equal(detail.productionHistory, undefined); assert.deepEqual(listed, directorClientProjectSummary(detail));
  const updated = (await service.handle({ method: 'POST', path: path + '/save', body: { revision: detail.revision, name: 'Renamed film' } })).data;
  assert.equal(updated.ai.rawReceipt, raw); assert.deepEqual(updated.productionHistory, record.productionHistory);
  assert.deepEqual((await service.read(record.id)).productionHistory, record.productionHistory);
});
