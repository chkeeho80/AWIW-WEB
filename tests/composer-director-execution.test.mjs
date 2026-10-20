import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDirectorExecution, resolveDirectorProductionExecution } from '../src/composer-director-execution.js';

const startedAt = '2026-10-07T01:00:00.000Z', finishedAt = '2026-10-07T01:00:40.000Z';
const settings = { recipeId: 'minimax-h3', width: 512, height: 768, fps: 24, frames: 241, steps: 8, cfg: 1 };
const job = (patch = {}) => ({ promptId: 'current', runId: 'run-current', environmentId: 'live', status: 'running', stage: { id: 'sampling' }, startedAt, progress: { promptId: 'current', node: { value: 3, max: 8, label: 'Video sampler' } }, settings, ...patch });
const run = patch => ({ id: 'run-current', status: 'running', executionEnvironmentId: 'live', currentSceneId: 'two', currentPromptId: 'current', sceneIds: ['one', 'two', 'three'], phase: 'generating', startedAt, ...patch });
const makeProject = (candidate = job(), patch = {}) => ({ environmentId: 'old-owner', videoSettings: { width: 1024 }, plan: { shots: [{ id: 'one', title: 'First' }, { id: 'two', title: 'The bridge' }, { id: 'three', title: 'Last' }] }, execution: { status: 'running', environmentId: 'old-owner', executionEnvironmentId: 'live', run: run(), shots: [{ id: 'one', status: 'complete' }, { id: 'two', status: 'running' }, { id: 'three', status: 'queued' }], videoProject: { environmentId: 'old-owner', run: run(), scenes: [{ id: 'one', name: 'First' }, { id: 'two', name: 'The bridge', settings, selectedCandidateId: 'previous', candidates: [job({ promptId: 'previous', runId: 'previous-run', status: 'complete', finishedAt, progress: { node: { value: 100, max: 100 } } }), candidate].filter(Boolean) }, { id: 'three', name: 'Last' }] }, ...patch } });
const resolve = options => resolveDirectorExecution({ now: Date.parse(finishedAt), ...options });

test('a new plan presents readiness instead of a terminal run belonging entirely to the previous plan',()=>{
  const project=makeProject(job({status:'complete',finishedAt}),{run:run({status:'failed',error:'Old take inspection failed.',finishedAt}),pollError:'Old poll failure.'});
  project.plan.shots=[{id:'new-one',title:'New introduction'},{id:'new-two',title:'New conclusion'}];
  const original=structuredClone(project), view=resolve({project,ready:true});
  assert.equal(view.state,'ready');assert.equal(view.active,false);assert.equal(view.completed,0);assert.equal(view.total,2);
  assert.doesNotMatch(view.detail || '',/Old take inspection|Old poll failure/);
  assert.deepEqual(project,original,'historical run and completed media remain saved');
  project.plan.shots.push({id:'two',title:'Retained shot'});
  assert.equal(resolve({project,ready:true}).state,'failed','a failure for a retained current shot still matters');
});

test('a failed material stops the overall sequence instead of presenting its pending openings as ready',()=>{
  const failed={label:'Empty room',status:'failed',startedAt,finishedAt,error:{message:'The generated room could not pass inspection.'}};
  const production={status:'failed',error:failed.error,tasks:[{status:'complete'},failed,{status:'pending'}]};
  const view=resolveDirectorProductionExecution({production});
  assert.equal(view.state,'failed'); assert.equal(view.task,failed); assert.equal(view.active,false);
  assert.equal(view.value,null); assert.equal(view.detail,failed.error.message);
  assert.equal(view.completed,1); assert.equal(view.total,3);
  assert.equal(resolveDirectorProductionExecution({production,task:production.tasks[0]}).state,'complete');
  const preparation=resolveDirectorProductionExecution({production:{status:'failed',error:{message:'Preparation failed.'},tasks:[{status:'pending'}]}});
  assert.equal(preparation.state,'failed'); assert.equal(preparation.detail,'Preparation failed.');
});

test('production progress follows the current admitted material and never aggregates completed outputs into sampling percent',()=>{
  const prior={entityId:'old',role:'character',label:'Old portrait',status:'complete',promptId:'old',startedAt,finishedAt,stage:{id:'sampling'},progress:{node:{value:100,max:100}}};
  const current={entityId:'courier',role:'character',label:'Courier portrait',status:'running',promptId:'current',startedAt,stage:{id:'sampling'},progress:{promptId:'current',node:{value:3,max:8,label:'Image sampler'}}};const production={environmentId:'live',status:'running',tasks:[prior,current,{status:'pending'}]};
  const view=resolveDirectorProductionExecution({production,now:Date.parse(finishedAt)});assert.equal(view.task,current);assert.equal(view.value,3);assert.equal(view.max,8);assert.equal(view.completed,1);assert.equal(view.total,3);assert.equal(view.elapsedMs,40000);assert.equal(view.stage,'sampling');assert.equal(view.nodeLabel,'Image sampler');assert.equal(view.indeterminate,false);
});

test('a reused old native image times only the new material attempt and its QA, preserving original native timestamps', () => {
  const task = { status: 'inspecting', promptId: 'cached-image', startedAt: '2026-10-08T05:52:00.000Z', finishedAt: '2026-10-08T05:52:30.000Z',
    attemptStartedAt: '2026-10-08T06:13:00.000Z', attemptFinishedAt: null, stage: { id: 'sampling' }, progress: { promptId: 'cached-image', node: { value: 8, max: 8 } } };
  const production = { status: 'running', environmentId: 'live', tasks: [task] }, before = structuredClone(task);
  const active = resolveDirectorProductionExecution({ production, now: Date.parse('2026-10-08T06:13:12.000Z') });
  assert.equal(active.elapsedMs, 12000); assert.equal(active.stage, 'inspecting'); assert.equal(active.value, null); assert.equal(active.indeterminate, true);
  assert.deepEqual(task, before);
  const completed = { ...task, status: 'complete', attemptFinishedAt: '2026-10-08T06:13:40.000Z' };
  const view = resolveDirectorProductionExecution({ production: { ...production, status: 'complete', tasks: [completed] }, task: completed, now: Date.parse('2026-10-08T06:50:00.000Z') });
  assert.equal(view.elapsedMs, 40000); assert.equal(view.active, false); assert.equal(view.value, null);
  assert.equal(completed.startedAt, before.startedAt); assert.equal(completed.finishedAt, before.finishedAt);
});

test('new material generation uses its complete current attempt clock without changing native progress ownership or legacy duration', () => {
  const task = { status: 'running', promptId: 'current', startedAt: '2026-10-08T06:13:02.000Z', attemptStartedAt: '2026-10-08T06:13:00.000Z',
    stage: { id: 'sampling' }, progress: { promptId: 'current', environmentId: 'live', node: { value: 3, max: 8 } } };
  const production = { status: 'running', environmentId: 'live', tasks: [task] };
  const active = resolveDirectorProductionExecution({ production, now: Date.parse('2026-10-08T06:13:10.000Z') });
  assert.equal(active.elapsedMs, 10000); assert.equal(active.value, 3); assert.equal(active.max, 8); assert.equal(active.indeterminate, false);
  const unrelated = resolveDirectorProductionExecution({ production, task: { ...task, progress: { ...task.progress, promptId: 'old' } }, now: Date.parse('2026-10-08T06:13:10.000Z') });
  assert.equal(unrelated.elapsedMs, 10000); assert.equal(unrelated.value, null); assert.equal(unrelated.indeterminate, true);
  const legacy = { status: 'complete', promptId: 'legacy', startedAt, finishedAt };
  assert.equal(resolveDirectorProductionExecution({ production: { status: 'complete', tasks: [legacy] }, task: legacy, now: Date.parse(finishedAt) + 900000 }).elapsedMs, 40000);
});

test('material disconnection, unrelated prompt counters and nonmeasured phases clear stale percentages',()=>{
  const current={status:'running',promptId:'current',startedAt,stage:{id:'sampling'},progress:{promptId:'current',node:{value:3,max:8}}};const production={environmentId:'live',status:'running',tasks:[current]};
  for(const options of [{uncertain:true},{task:{...current,progress:{...current.progress,status:'disconnected'}}},{task:{...current,progress:{...current.progress,promptId:'other'}}},{task:{...current,stage:{id:'loading'}}},{task:{...current,stage:{id:'decoding'}}}]) {
    const view=resolveDirectorProductionExecution({production,...options});assert.equal(view.value,null);assert.equal(view.max,null);assert.equal(view.indeterminate,true);
  }
  assert.equal(resolveDirectorProductionExecution({production,uncertain:true}).state,'disconnected');
});

test('YuE task reports native music token progress and preserves planning and decode stages without inventing measurements',()=>{
  const task={role:'music',label:'Soundtrack',status:'running',promptId:'music',startedAt,stage:{id:'music-tokens'},progress:{promptId:'music',node:{value:8,max:32,label:'Generate music tokens'}}},production={environmentId:'live',status:'running',tasks:[task]};
  const view=resolveDirectorProductionExecution({production});assert.equal(view.stage,'music-tokens');assert.equal(view.value,8);assert.equal(view.max,32);
  for(const stage of ['planning','decoding','saving']) {const next=resolveDirectorProductionExecution({production,task:{...task,stage:{id:stage},progress:{promptId:'music',node:{label:'Current node'}}}});assert.equal(next.stage,stage);assert.equal(next.value,null);assert.equal(next.indeterminate,true);}
});

test('existing-server embedded videoProject reports the current admitted shot and its real sample measurements', () => {
  const candidate = job(), project = makeProject(candidate), before = structuredClone(project);
  const value = resolve({ project });
  assert.equal(value.job, candidate); assert.equal(value.state, 'running'); assert.equal(value.stage, 'sampling');
  assert.equal(value.value, 3); assert.equal(value.max, 8); assert.equal(value.elapsedMs, 40000); assert.equal(value.indeterminate, false);
  assert.equal(value.sceneId, 'two'); assert.equal(value.sceneIndex, 2); assert.equal(value.sceneTitle, 'The bridge'); assert.equal(value.sceneCount, 3);
  assert.equal(value.completed, 1); assert.equal(value.total, 3); assert.deepEqual(value.settings, settings); assert.deepEqual(project, before);
});

test('preparing a replacement never borrows the selected previous take or earlier clips in the same run', () => {
  for (const currentPromptId of [null, 'not-admitted-yet']) {
    const project = makeProject(null, { run: run({ phase: 'preparing', currentPromptId }) });
    project.execution.videoProject.scenes[0].candidates = [job({ promptId: 'earlier', status: 'complete', finishedAt })];
    const value = resolve({ project });
    assert.equal(value.job, null); assert.equal(value.active, true); assert.equal(value.stage, 'preparing');
    assert.equal(value.value, null); assert.equal(value.max, null); assert.equal(value.indeterminate, true);
  }
});

test('only matching run, prompt, scene and execution environment candidates contribute current progress', () => {
  for (const patch of [{ runId: 'another-run' }, { promptId: 'another-prompt' }, { environmentId: 'old-owner' }, { environmentId: 'another-engine' }, { environmentId: undefined }]) {
    const value = resolve({ project: makeProject(job(patch)) });
    assert.equal(value.job, null, JSON.stringify(patch)); assert.equal(value.value, null); assert.equal(value.indeterminate, true);
  }
  const project = makeProject(null); project.execution.videoProject.scenes[0].candidates = [job()];
  assert.equal(resolve({ project }).job, null, 'a same-id candidate in another scene is not the active shot');
});

test('run override in the Director receipt supersedes a stale terminal embedded video project', () => {
  const project = makeProject(); project.execution.videoProject.run = run({ id: 'old-run', status: 'complete', finishedAt });
  const value = resolve({ project }); assert.equal(value.state, 'running'); assert.equal(value.job.promptId, 'current'); assert.equal(value.value, 3);
});

test('compact progress supports the current job without an embedded video project', () => {
  const current = job(), project = makeProject(); delete project.execution.videoProject;
  project.execution.progress = { runId: 'run-current', environmentId: 'live', sceneId: 'two', sceneIndex: 2, sceneTitle: 'The bridge', promptId: 'current', job: current, stage: { id: 'sampling' }, completed: 1, total: 3, settings };
  const value = resolve({ project }); assert.equal(value.job, current); assert.equal(value.value, 3); assert.equal(value.elapsedMs, 40000);
  assert.equal(value.sceneId, 'two'); assert.equal(value.sceneIndex, 2); assert.equal(value.sceneCount, 3); assert.equal(value.completed, 1); assert.equal(value.total, 3); assert.deepEqual(value.settings, settings);
});

test('mismatched compact identities are ignored while the old-server embedded receipt remains usable', () => {
  for (const patch of [{ runId: 'old-run' }, { environmentId: 'old-owner' }, { promptId: 'previous' }, { sceneId: 'three' }, { job: job({ runId: 'wrong' }) }, { job: job({ environmentId: 'wrong' }) }]) {
    const project = makeProject(); project.execution.progress = { runId: 'run-current', environmentId: 'live', sceneId: 'two', promptId: 'current', completed: 3, total: 3, settings: { width: 4096 }, job: job({ progress: { node: { value: 7, max: 8 } } }), ...patch };
    const value = resolve({ project }); assert.equal(value.value, 3, JSON.stringify(patch)); assert.equal(value.completed, 1); assert.equal(value.settings.width, 512);
  }
});

test('a misassociated nested progress receipt cannot supply sampler steps', () => {
  const project = makeProject(job({ progress: { promptId: 'previous', node: { value: 8, max: 8 } } }));
  const value = resolve({ project }); assert.equal(value.job.promptId, 'current'); assert.equal(value.value, null); assert.equal(value.indeterminate, true);
});

test('loading, encoding, decoding and saving retain observed stage with indeterminate progress', () => {
  for (const stage of ['loading', 'encoding', 'preparing-sampling', 'decoding', 'saving']) {
    const value = resolve({ project: makeProject(job({ stage: { id: stage } })) });
    assert.equal(value.stage, stage); assert.equal(value.value, null); assert.equal(value.max, null); assert.equal(value.indeterminate, true);
  }
});

test('submission starts a fresh clock and hides the last completed shot while autosave is pending', () => {
  const project = makeProject(job({ status: 'complete', finishedAt }), { run: run({ status: 'complete', finishedAt }) });
  const value = resolve({ project, submitting: true }); assert.equal(value.state, 'running'); assert.equal(value.stage, 'submitting');
  assert.equal(value.job, null); assert.equal(value.sceneId, null); assert.equal(value.sceneIndex, null); assert.equal(value.elapsedMs, null); assert.equal(value.value, null);
});

test('confirmed terminal timing freezes at the matching clip finish, and stopping stays canceling', () => {
  const candidate = job({ status: 'complete', finishedAt }), project = makeProject(candidate, { run: run({ status: 'complete', finishedAt }) });
  const value = resolve({ project, now: Date.parse(finishedAt) + 100000 }); assert.equal(value.state, 'complete'); assert.equal(value.elapsedMs, 40000); assert.equal(value.active, false); assert.equal(value.value, null);
  project.execution.run.status = 'stopping'; assert.equal(resolve({ project, canceling: true }).state, 'canceling');
});

test('unverified connection observations keep the run active without displaying stale measured percentages', () => {
  for (const patch of [{ activityUnverified: true }, { connectionError: 'The engine cannot be reached.' }, { progress: { status: 'disconnected', node: { value: 3, max: 8 } } }]) {
    const value = resolve({ project: makeProject(job(patch)) }); assert.equal(value.state, 'disconnected'); assert.equal(value.active, true); assert.equal(value.value, null); assert.equal(value.indeterminate, true);
  }
  const project = makeProject(undefined, { pollError: 'The current production could not be refreshed.' });
  const value = resolve({ project }); assert.equal(value.state, 'disconnected'); assert.equal(value.detail, 'The current production could not be refreshed.');
});

test('publication waiting is visible without treating a finished clip as a finished sequence', () => {
  const project = makeProject(job({ status: 'complete', stage: { id: 'complete' }, finishedAt }));
  project.execution.progress = { runId: 'run-current', environmentId: 'live', sceneId: 'two', promptId: 'current', job: job({ status: 'complete', stage: { id: 'complete' }, finishedAt }), stage: { id: 'awaiting-output' }, completed: 1, total: 3, settings };
  const value = resolve({ project }); assert.equal(value.state, 'running'); assert.equal(value.stage, 'awaiting-output'); assert.equal(value.active, true); assert.equal(value.indeterminate, true); assert.equal(value.value, null);
});

test('actual take inspection and bounded repair remain active without showing completed sampling percentages', () => {
  for (const stage of ['checking-take','repairing-take']) {
    const project = makeProject(job({status:'complete',finishedAt,progress:{promptId:'current',node:{value:8,max:8}}}));
    project.execution.run.phase = stage;
    const view = resolve({project,now:Date.parse(finishedAt)+5000});
    assert.equal(view.active,true); assert.equal(view.stage,stage); assert.equal(view.indeterminate,true);
    assert.equal(view.value,null); assert.equal(view.max,null); assert.equal(view.elapsedMs,45000);
    assert.equal(view.completed,1);
  }
});

test('idle projects without a run show readiness and authoring settings without claiming unrelated activity', () => {
  const project = makeProject(undefined, { run: null }); delete project.execution.videoProject;
  const value = resolve({ project, ready: false, reason: 'Choose the model files.', loading: true });
  assert.equal(value.state, 'blocked'); assert.equal(value.detail, 'Choose the model files.'); assert.equal(value.active, false); assert.equal(value.sceneId, null); assert.deepEqual(value.settings, { width: 1024 });
});
