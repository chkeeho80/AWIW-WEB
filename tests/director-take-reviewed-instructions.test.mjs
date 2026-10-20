import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorTakeReviewedMainInstructions } from '../backend/director-take-reviewed-instructions.mjs';
import { directorTakeReviewedTimedRequirementScope, directorTakeReviewedEndingInstruction } from '../backend/director-take-boundary-inspector.mjs';

const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const clone = value => structuredClone(value);

// Data-only source/certificate fixtures for routing static language. They do
// not represent a native review, capacity measurement or any pixel approval.
function fixture({ finalShot = false, cast = 'human', camera = 'advisory', authored = false } = {}) {
  const source = `Complete ${cast} source Ω\nAn established condition continues, and the assigned event reaches its result.`;
  const actors = cast === 'empty' ? [] : [{ id: 'subject', name: 'Current subject', appearance: cast === 'animal' ? 'An animal with source-defined markings.' : 'A person with source-defined clothing.' }];
  const segment = { index: 0, startSeconds: 0, endSeconds: 10,
    sourceCues: [{ index: 0, text: source }], sceneActivity: 'The current scene retains its source-defined conditions.',
    camera: { shotSize: 'wide', movement: 'static' }, actors: clone(actors), propChanges: { currentProp: { exists: true, visibility: 'visible' } } };
  const physical = { requirementPolicy: { version: 1, mode: 'reviewed-production-plan' },
    sourcePassage: { startOffset: 0, endOffset: source.length, sourceText: source },
    humanDirections: { idea: 'Literal idea Ω', script: authored ? 'Exact human screenplay\nPreserve every authored condition.' : '',
      style: 'Exact human visual style', references: [{ id: 'input', role: 'inspiration', description: 'Complete reference detail.' }],
      comments: [{ text: 'Exact human comment', opaque: { untouched: ['字', false, null] } }] },
    currentFirstFrame: { actors: clone(actors), props: [{ id: 'currentProp', description: 'Exact source physical object' }] } };
  physical.reviewedPlan = { reviewFingerprint: 'b'.repeat(64), originalStory: source,
    shot: { id: 'current', timeline: { segments: [segment] } },
    sourceCoverage: { version: 1, scope: 'whole-story-plan-coverage', passed: true, inputFingerprint: 'd'.repeat(64),
      canonicalEnding: { requiredMeaning: 'The complete lasting source result.', planEvidence: ['current closing witness'],
        planEvidenceArchive: { scope: 'earlier textual witnesses, not pixels', sha256: 'e'.repeat(64) } } } };
  const { reviewedPlan, ...requirements } = physical;
  physical.reviewedPlan.scopeCertificate = { version: 1, scope: 'current-reviewed-shot', shotId: 'current',
    reviewFingerprint: physical.reviewedPlan.reviewFingerprint,
    sourceCoverageFingerprint: physical.reviewedPlan.sourceCoverage.inputFingerprint,
    inputFingerprint: hash({ plan: clone(physical.reviewedPlan), requirements }) };
  const authority = { physicalRequirementAuthority: physical, cast: actors, finalShot,
    shot: { id: 'current', ...(authored ? { authoredPrompt: physical.humanDirections.script } : {}) },
    cameraReviewPolicy: { version: 1, camera }, negativeArchive: { passed: false, reason: 'An actual required result remains uncertain.' },
    unknownInput: { complete: ['Uninterpreted human/source metadata', 0, false, null] } };
  assert.equal(directorTakeReviewedTimedRequirementScope(authority), true);
  return authority;
}

test('complete reviewed language is the frozen common candidate, with original final-ending instruction exactly once', () => {
  const earlier = fixture(), final = fixture({ finalShot: true }), earlierBefore = clone(earlier), finalBefore = clone(final);
  const ordinary = directorTakeReviewedMainInstructions(earlier), closing = directorTakeReviewedMainInstructions(final);
  assert.equal(ordinary.length, 5757); assert.equal(closing.length, 6265);
  assert.equal(hash(ordinary), '5ce25e2689c801240d882bb4fc95c35979d2a54b754a2d9a017888e3cb749f33');
  assert.equal(hash(closing), '3a21945e65548305fdaf1e753a689dd668f15f4a9360e4ae83584a0a0af4e329');
  assert.equal(ordinary.includes(directorTakeReviewedEndingInstruction), false);
  assert.equal(closing.split(directorTakeReviewedEndingInstruction).length - 1, 1);
  assert.ok(closing.endsWith(directorTakeReviewedEndingInstruction));
  assert.match(ordinary, /no ending verdict/); assert.match(ordinary, /immutable whole-Plan archive/);
  assert.match(closing, /planEvidenceArchive binds earlier textual witnesses/);
  assert.match(closing, /Earlier acts require their own actual take QA/);
  assert.deepEqual(earlier, earlierBefore); assert.deepEqual(final, finalBefore);
});

test('human, animal and actorless reviewed targets use common duties without changing full human, reference, prop or negative data', () => {
  let baseline;
  for (const cast of ['human', 'animal', 'empty']) for (const camera of ['advisory', 'required']) for (const authored of [false, true]) {
    const authority = fixture({ cast, camera, authored }), before = clone(authority), text = directorTakeReviewedMainInstructions(authority);
    assert.equal(typeof text, 'string'); baseline ??= text; assert.equal(text, baseline, 'source content never selects a scenario-specific instruction');
    assert.deepEqual(authority, before);
    assert.equal(authority.negativeArchive.passed, false);
    assert.match(text, /authoredPrompt owns the complete shot/);
    assert.match(text, /Human\/unknown camera stays required/);
    assert.match(text, /including empty\/still scenes/);
    assert.doesNotMatch(text, /Literal idea Ω|Exact human visual style|Exact source physical object/,
      'the static builder leaves complete caller data with its owner instead of copying or interpreting it');
  }
});

test('missing, manual, source-grounded and unbound reviewed inputs retain the existing caller fallback', () => {
  const modes = ['source-grounded-new-set', 'planned-contract-required', 'continuity-locked'];
  for (const authority of [undefined, null, {}, ...modes.map(mode => ({ physicalRequirementAuthority: { requirementPolicy: { mode } } }))])
    assert.equal(directorTakeReviewedMainInstructions(authority), null);
  const unbound = fixture(); delete unbound.physicalRequirementAuthority.reviewedPlan.scopeCertificate;
  unbound.passed = true; unbound.pixelApproval = true;
  assert.equal(directorTakeReviewedMainInstructions(unbound), null, 'approval-shaped flags cannot issue the server-bound scope');
});

test('an exact certificate cannot be borrowed after complete source, human, prop, timing or review evidence changes', () => {
  const changes = [
    a => { a.physicalRequirementAuthority.sourcePassage.sourceText += ' A new complete event.'; },
    a => { a.physicalRequirementAuthority.humanDirections.comments[0].opaque.untouched.push('New author data'); },
    a => { a.physicalRequirementAuthority.currentFirstFrame.props[0].description += ' Changed source context.'; },
    a => { a.physicalRequirementAuthority.reviewedPlan.shot.timeline.segments[0].sceneActivity += ' A new proposed action.'; },
    a => { a.physicalRequirementAuthority.reviewedPlan.sourceCoverage.canonicalEnding.planEvidenceArchive.sha256 = 'f'.repeat(64); },
    a => { a.physicalRequirementAuthority.reviewedPlan.scopeCertificate.inputFingerprint = 'f'.repeat(64); },
    a => { a.physicalRequirementAuthority.reviewedPlan.sourceCoverage.passed = false; },
  ];
  for (const change of changes) {
    const authority = fixture(); change(authority); const before = clone(authority);
    assert.equal(directorTakeReviewedMainInstructions(authority), null); assert.deepEqual(authority, before);
  }
});

test('current certificate alone cannot select compact language without a complete positive timed camera range', () => {
  for (const mutation of [s => { s.endSeconds = s.startSeconds; }, s => { delete s.camera; }, s => { s.startSeconds = NaN; }]) {
    const authority = fixture(), physical = authority.physicalRequirementAuthority, plan = physical.reviewedPlan;
    mutation(plan.shot.timeline.segments[0]); delete plan.scopeCertificate;
    const { reviewedPlan, ...requirements } = physical;
    plan.scopeCertificate = { version: 1, scope: 'current-reviewed-shot', shotId: plan.shot.id,
      reviewFingerprint: plan.reviewFingerprint, sourceCoverageFingerprint: plan.sourceCoverage.inputFingerprint,
      inputFingerprint: hash({ plan: clone(plan), requirements }) };
    assert.equal(directorTakeReviewedMainInstructions(authority), null);
  }
});

test('the complete instruction keeps distinct source, observed, physical, timing, camera, figure, endpoint and decoder obligations', () => {
  const text = directorTakeReviewedMainInstructions(fixture({ finalShot: true }));
  const duties = [
    /chronological displayed-trim C1\.\.C6, exact preceding P END and canonical R/,
    /English category verdicts.*pixel evidence<=200 characters.*correction<=220/s,
    /sourcePassage and global\/current human directions/,
    /Text approval never proves pixels\/audio/,
    /all three direct-image pairs before Plan\/reference exposure/,
    /species, face\/muzzle\/ears\/fur\/markings, hair and wardrobe across front\/side\/back/,
    /legitimate pose\/expression\/light\/perspective.*persistent drift is defective/,
    /whole-shot cast registry\/union is not a sample minimum/,
    /reflections\/photos\/screens\/visions\/repeated appearances.*observed surfaces\/placement\/causal links/,
    /Missing required appearances and unexplained physical extras fail; unresolved figures\/roles remain uncertain/,
    /Sitting on, resting on, wearing and holding differ/,
    /New props need causes; geometry\.props\.initialState is historical/,
    /Resets\/teleportation.*connection=cut/,
    /sourceSequence orders cues\/speech within each range/,
    /sourceCueCopyIndices.*original cue owns its time, not another event/,
    /cameraReviewPolicy.*advisory; the app applies policy/,
    /offscreenChangedActorIds records ledger changes, not new final depiction duties/,
    /requiredEndVisibility own actual E LAST\/C6/,
    /black proves no prior act.*Stills prove neither exact speech\/audio/s,
    /factRef.*textParts.*whitespace\/Unicode.*factRows.*storage, not extra evidence\/approval/s,
  ];
  for (const duty of duties) assert.match(text, duty);
});
