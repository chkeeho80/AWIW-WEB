import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { directorStoryPremiseCheckSchema, directorStoryPremiseCheckMessages, directorStoryPremiseMessages, normalizeDirectorStoryPremiseCheck } from '../backend/director-story-premise.mjs';
import { directorStoryDraftMessages } from '../backend/director-story.mjs';
import { directorShotStateProgression, directorShotProgressScopes, directorShotProgressMessages } from '../backend/director-shot-progress.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

// Frozen actual authored records, not simulated rendered-film evidence. The
// classifier is explicitly supplied below; native classification is a separate
// product retest and cannot be established by these transport/guard tests.
const failedCase = () => JSON.parse(readFileSync(new URL('./fixtures/director-portrait-progression.json', import.meta.url), 'utf8'));
const groomingFailure = () => JSON.parse(readFileSync(new URL('./fixtures/director-12s-presentation-failure.json', import.meta.url), 'utf8'));
// The full expanded story stays in the frozen record. A premise uses its exact
// complete final action sentence, not a clipped 900-character endingPrompt.
const outline = project => ({ title: project.story.title, objective: project.story.continuity.objective,
  script: project.story.script, ending: project.story.script.split('. ').at(-1) });
const assessment = premise => ({ verdict: 'passed', evidence: 'The film ends with a relaxed pose and a slightly repositioned bouquet.',
  correction: '', goalKind: 'presentation', resultQuote: premise.ending, humanRequestQuote: '' });

test('the actual five-shot portrait text states do not override independent review or make presentation an automatic task-policy failure', () => {
  const f = failedCase(), before = structuredClone(f), premise = outline(f.project);
  const facts = directorShotStateProgression(f.plan.shots);
  assert.equal(facts.length, 5); assert.ok(facts.every(fact => fact.available && fact.props.length === 0));
  assert.deepEqual(facts[0].actors, []);
  assert.ok(facts.slice(1).every(fact => fact.precedingEndToOpening.available && !fact.precedingEndToOpening.actors.length && !fact.precedingEndToOpening.props.length));
  assert.ok(f.plan.shots[3].continuity.end.actors[0].pose.includes('bouquet slightly repositioned'));
  assert.deepEqual(f.plan.shots[3].continuity.start.props, f.plan.shots[3].continuity.end.props, 'the claimed bouquet change was misplaced in actor pose instead of its own state');
  const raw = assessment(premise); validateLocalAiOutput(raw, directorStoryPremiseCheckSchema('causality'));
  const reviewed = normalizeDirectorStoryPremiseCheck(raw, 'causality', { project: f.project, premise });
  assert.equal(reviewed.passed, true); assert.equal(reviewed.verdict, 'passed'); assert.equal(reviewed.modelVerdict, undefined);
  assert.equal(reviewed.decisionSource, undefined); assert.equal(reviewed.resultQuote, raw.resultQuote);
  const failed = { ...raw, verdict: 'needs-repair', evidence: 'The bouquet endpoint conflicts with the written last action.', correction: 'Reconcile the written bouquet endpoint and final action.' };
  assert.equal(normalizeDirectorStoryPremiseCheck(failed, 'causality', { project: f.project, premise }).passed, false);
  assert.deepEqual(f, before);
});

test('writers request a connected story without imposing a practical task while every existing source and human direction remains complete', () => {
  const f = failedCase(), premise = outline(f.project), before = structuredClone(f);
  const writer = directorStoryPremiseMessages(f.project), narrative = directorStoryDraftMessages(f.project, 'references', undefined, { narrativeOnly: true });
  for (const system of [writer[0].content, narrative[0].content]) {
    assert.match(system, /clear beginning, connected development and (?:a )?completed visible or audible ending/);
    assert.match(system, /Each (?:action|required action) (?:begins|starts) from the actual preceding result/);
    assert.match(system, /(?:deliberate visual presentation|An obstacle or practical task is optional)/);
    assert.match(system, /(?:deliberate visual presentation|An obstacle or practical task is optional)/);
    assert.match(system, /Preserve explicit human story direction, including quiet or unusual events/);
  }
  const request = JSON.parse(directorStoryPremiseCheckMessages(f.project, premise, 'causality')[1].content);
  assert.deepEqual(request.premise, premise); assert.equal(request.authority.idea, f.project.idea); assert.equal(request.authority.style, f.project.style);
  assert.deepEqual(request.authority.references, f.project.references.map(reference => Object.fromEntries(['label', 'role', 'description'].filter(key => reference[key] !== undefined).map(key => [key, reference[key]]))));
  const grounding = JSON.parse(directorStoryPremiseCheckMessages(f.project, premise, 'grounding')[1].content);
  assert.equal(grounding.authority.references[0].observed.description, f.project.referenceAnalysis[0].description);
  assert.deepEqual(grounding.authority.references[0].observed.uncertainties, f.project.referenceAnalysis[0].uncertainties);
  assert.deepEqual(f, before);
});

test('explicitly requested quiet presentation is preserved without an invented task or automatic source-pose authority', () => {
  const f = failedCase(), premise = outline(f.project), requested = 'Make a quiet portrait film: he relaxes his stance, adjusts the bouquet and looks toward the curtains.';
  f.project.idea = requested; const raw = { ...assessment(premise), humanRequestQuote: requested }, before = structuredClone(f);
  assert.equal(normalizeDirectorStoryPremiseCheck(raw, 'causality', { project: f.project, premise }).passed, true);
  const inventedRequest = { ...raw, humanRequestQuote: premise.objective };
  assert.throws(() => normalizeDirectorStoryPremiseCheck(inventedRequest, 'causality', { project: f.project, premise }), /actual human direction/);
  const sourcePose = { ...raw, humanRequestQuote: f.project.referenceAnalysis[0].description.slice(0, 60) };
  assert.throws(() => normalizeDirectorStoryPremiseCheck(sourcePose, 'causality', { project: f.project, premise }), /actual human direction/);
  const staleResult = { ...raw, resultQuote: 'The man completes an unrelated delivery.' };
  assert.throws(() => normalizeDirectorStoryPremiseCheck(staleResult, 'causality', { project: f.project, premise }), /actual achieved result exactly/);
  assert.deepEqual(f, before);
});

test('a modest task may be quiet and use the same room while unresolved goals never become an optimistic approval', () => {
  const f = failedCase(), premise = { title: 'Set the table', objective: 'Place one cup on its saucer.',
    script: 'The man picks up a white cup from the table. He puts it onto a blue saucer and releases it.', ending: 'The white cup rests on the blue saucer, with the man beside the table.' };
  const raw = { ...assessment(premise), goalKind: 'task', evidence: 'The pickup supplies the cup for placement; the released cup finishes on the saucer.' };
  assert.equal(normalizeDirectorStoryPremiseCheck(raw, 'causality', { project: f.project, premise }).passed, true);
  assert.equal(normalizeDirectorStoryPremiseCheck({ ...raw, goalKind: 'unresolved' }, 'causality', { project: f.project, premise }).verdict, 'uncertain');
  assert.equal(normalizeDirectorStoryPremiseCheck({ ...raw, goalKind: 'unresolved', resultQuote: '' }, 'causality', { project: f.project, premise }).verdict, 'uncertain', 'an explicit unresolved goal fails without forcing an optimistic critic retry');
  assert.throws(() => normalizeDirectorStoryPremiseCheck({ ...raw, resultQuote: '' }, 'causality', { project: f.project, premise }), /actual achieved result exactly/);
  assert.throws(() => normalizeDirectorStoryPremiseCheck(raw, 'causality'), /complete current premise and human authority/);
});

test('native12 source quotes remain validated without rewriting a critic verdict solely to require an ordinary task', () => {
  const f = groomingFailure(), before = structuredClone(f);
  for (const attempt of f.outputRepairs) {
    const index = f.outputRepairs.indexOf(attempt), premise = f.outlines[index].premise;
    assert.equal(attempt.output.goalKind, 'task'); assert.equal(attempt.output.humanRequestQuote, premise.objective);
    assert.throws(() => normalizeDirectorStoryPremiseCheck(attempt.output, 'causality', { project: f.project, premise }), /invented task requires NO human request/);
  }
  const final = f.outlines.at(-1), raw = Object.fromEntries(['verdict', 'evidence', 'correction', 'goalKind', 'resultQuote', 'humanRequestQuote'].map(key => [key, final.review[key]]));
  const result = normalizeDirectorStoryPremiseCheck(raw, 'causality', { project: f.project, premise: final.premise });
  assert.equal(result.passed, false); assert.equal(result.goalKind, 'presentation');
  assert.equal(result.modelCorrection, undefined); assert.equal(result.correction, raw.correction);
  assert.equal(result.decisionSource, undefined);
  const messages = directorStoryPremiseCheckMessages(f.project, final.premise, 'causality');
  assert.match(messages[0].content, /For task\/unresolved humanRequestQuote is exactly empty/);
  assert.match(messages[0].content, /Task and presentation are both valid story purposes/);
  assert.doesNotMatch(messages[0].content, /smooth lapel|coat on THEN leave|ask the writer to invent a task/);
  const writer = JSON.parse(directorStoryPremiseMessages(f.project)[1].content);
  assert.equal(writer.idea, ''); assert.equal(writer.suppliedScript, ''); assert.equal(writer.ordinaryTaskExamples, undefined);
  assert.equal(writer.exampleInstruction, undefined); assert.match(writer.fictionPolicy, /Invent story developments and supporting materials consistently/);
  assert.match(writer.fictionPolicy, /Establish important objects before their use/); assert.deepEqual(f, before);
});

test('exact actor and object consequences reach independent causal review without declaring semantic success or losing 8K guards', () => {
  const f = failedCase(), scopes = directorShotProgressScopes(f.project, f.plan, { separateChecks: true }), causal = scopes.find(scope => scope.start === 2 && scope.reviewCategory === 'causal_state');
  const messages = directorShotProgressMessages(f.project, f.plan, causal), data = JSON.parse(messages[1].content);
  assert.deepEqual(data.stateProgression, directorShotStateProgression(f.plan.shots.slice(2, 4)));
  assert.equal(data.approvedStory.script, f.project.story.script); assert.deepEqual(data.shots[1].continuity.end, f.plan.shots[3].continuity.end);
  assert.match(messages[0].content, /object change written only in actor.pose does not update that object ledger/);
  assert.match(messages[0].content, /Mere pose differences or exact predecessor inheritance do not establish goal-reaching progress/);
  assert.ok(scopes.every(scope => scope.inputTokens <= scope.inputBudget));
  const before = structuredClone(f.plan.shots[3]); f.plan.shots[3].continuity.end.props.find(prop => prop.id === 'prop_bouquet').location = 'On prop_table, repositioned at its center.';
  assert.deepEqual(directorShotStateProgression([f.plan.shots[3]])[0].props, [{ id: 'prop_bouquet', changedFields: ['location'] }]);
  assert.deepEqual(directorShotStateProgression([{ id: 'unprepared' }]), [{ shotId: 'unprepared', available: false }]);
  assert.equal(directorShotStateProgression([{ id: 'partial', continuity: { start: { actors: [], props: [{ id: 'cup' }] }, end: { actors: [], props: [{ id: 'cup' }] } } }])[0].available, false, 'incomplete equal fields do not prove unchanged physical state');
  f.plan.shots[3] = before; f.project.story.script += 'Full authored requirement. '.repeat(1500);
  assert.throws(() => directorShotProgressScopes(f.project, f.plan, { separateChecks: true }), { code: 'director_progress_context_too_large' });
});
