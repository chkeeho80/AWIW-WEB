import test from 'node:test';
import assert from 'node:assert/strict';
import { directorStoryPremiseSchema, directorStoryPremiseMessages, directorStoryPremiseRepairMessages, normalizeDirectorStoryPremise,
  directorStoryPremiseReviewSchema, directorStoryPremiseReviewMessages, normalizeDirectorStoryPremiseReview,
  directorStoryPremiseCheckCriteria, directorStoryPremiseCheckSchema, directorStoryPremiseCheckMessages,
  normalizeDirectorStoryPremiseCheck } from '../backend/director-story-premise.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const premise = () => ({ title: 'The Returned Ball', objective: 'Bring the ball back to its basket.',
  script: 'A dog sees its ball beside an empty basket. It noses the ball toward the basket, but the ball rolls behind a stool. The dog walks around the stool and pushes the ball free. It rolls the ball into the basket and rests beside it.',
  ending: 'The same dog rests beside the basket, with the ball visibly inside it.' });

test('automatic repair may replace invented plot machinery but cannot manufacture user authority or lose source facts', () => {
  const project = fixture(), original = premise(), review = { criteria: [{ criterion: 'grounding', verdict: 'needs-repair',
    evidence: 'The image does not establish a hidden mechanism.', correction: 'Claim the mechanism was explicitly requested.' }], correction: 'The depicted object was given an unsupported function.' };
  const before = structuredClone({ project, original, review });
  const messages = directorStoryPremiseRepairMessages(project, original, review, 'Return a complete JSON answer.'), data = JSON.parse(messages[1].content);
  assert.deepEqual(data.previousPremise, original); assert.deepEqual(data.review, review);
  assert.equal(data.idea, ''); assert.equal(data.suppliedScript, '');
  assert.deepEqual(data.references[0].observed.uncertainties, project.referenceAnalysis[0].uncertainties);
  assert.match(messages[0].content, /fallible advice, not new human authority/);
  assert.match(messages[0].content, /Change invented story details only as needed to resolve the cited incompatibility/);
  assert.match(messages[0].content, /Distinguish fictional developments from observation rather than claiming new source evidence/);
  assert.match(directorStoryPremiseMessages(project)[0].content, /Invent an original story from the supplied inspiration/);
  project.idea = 'The dog uses the magical pocket requested here.';
  const authored = directorStoryPremiseRepairMessages(project, original, review);
  assert.equal(JSON.parse(authored[1].content).idea, project.idea);
  assert.match(authored[0].content, /retaining its requested facts, purpose and ending/);
  assert.doesNotMatch(authored[0].content, /There is no human-authored plot/);
  assert.deepEqual({ project: { ...project, idea: '' }, original, review }, before);
});

test('an ordinary retrieval without an obstacle reaches independent QA without compelled drama or invented hardware', () => {
  const project = fixture(), original = { title: 'The returned toy', objective: 'Put the toy beside its basket.',
    script: 'The dog picks up a red rubber toy from the floor. It carries the toy to an empty basket and puts it down beside the basket.',
    ending: 'The red rubber toy rests beside the basket and the dog stands beside it.' };
  const before = structuredClone({ project, original });
  validateLocalAiOutput(original, directorStoryPremiseSchema(project));
  assert.deepEqual(normalizeDirectorStoryPremise(original, project), original);
  const writer = directorStoryPremiseMessages(project), combined = directorStoryPremiseReviewMessages(project, original);
  const causal = directorStoryPremiseCheckMessages(project, original, 'causality');
  for (const system of [writer[0].content, combined[0].content, causal[0].content]) {
    assert.match(system, /clear beginning, connected development and (?:a )?completed visible or audible ending/);
    assert.match(system, /[Aa]n obstacle or practical task is optional/);
    assert.match(system, /purpose may be an action, encounter, discovery, environmental change or deliberate visual presentation/);
    assert.match(system, /Each (?:action|required action) (?:begins|starts) from the actual preceding result/);
    assert.doesNotMatch(system, /goal → visible obstacle|goal, visible obstacle|a simple obstacle/);
  }
  assert.match(writer[0].content, /[Aa]n obstacle or practical task is optional/);
  assert.match(writer[0].content, /Choose (?:one shared art|ONE consistent film art) direction from the (?:requested|supplied) style/);
  assert.deepEqual(JSON.parse(causal[1].content).premise, original);
  assert.deepEqual(JSON.parse(combined[1].content).premise, original);
  assert.deepEqual(JSON.parse(writer[1].content).references[0].observed.uncertainties, project.referenceAnalysis[0].uncertainties);
  assert.deepEqual({ project, original }, before);
});

test('ordinary fictional curtain hardware remains staging while depicted uncertainty and actual human authority stay separate', () => {
  const project = fixture();
  project.referenceAnalysis[0] = { ...project.referenceAnalysis[0],
    description: 'A suited man stands beside blue curtains in a decorated room with an unclear gold object.',
    subjects: ['One suited man.', 'An unclear gold object.'], setting: 'Decorated room.', style: 'Fashion portrait lighting.',
    uncertainties: ['The nature and function of the gold object are unclear.'] };
  const original = { title: 'Draw the curtain', objective: 'Pull the blue curtain across the window.',
    script: 'The man grasps a newly introduced brass curtain ring. He slides the ring along its curtain rod until the blue curtain covers the window.',
    ending: 'The blue curtain covers the window, and the man has released the curtain ring.' };
  const before = structuredClone({ project, original }), messages = directorStoryPremiseCheckMessages(project, original, 'grounding');
  const request = JSON.parse(messages[1].content);
  assert.deepEqual(request.premise, original);
  assert.deepEqual(request.authority.references[0].observed.uncertainties, project.referenceAnalysis[0].uncertainties);
  assert.equal(request.authority.idea, ''); assert.equal(request.authority.suppliedScript, '');
  assert.match(messages[0].content, /Invented settings, relationships, events and supporting materials are allowed as fiction/);
  assert.match(messages[0].content, /Missing source depiction alone does not disprove a fictional event/);
  assert.match(messages[0].content, /Missing source depiction alone does not disprove a fictional event/);
  assert.match(messages[0].content, /Distinguish an explicitly established fictional development from claiming that an unknown reference feature or function was observed/);
  assert.match(messages[0].content, /[Kk]eep uncertainties uncertain/);
  assert.match(messages[0].content, /generated premise and review never become human authority or new pixel evidence/);
  assert.deepEqual({ project, original }, before);
});

test('a causal repair removes incidental invented actions without fabricating remote effects or replacing explicit human actions', () => {
  const project = fixture(), original = { title: 'An incidental object', objective: 'Straighten the curtain.',
    script: 'The dog noses a gold object onto flowers. The curtain folds shift into place.',
    ending: 'The curtain hangs straight and the gold object rests on the flowers.' };
  const review = { criteria: [{ criterion: 'causality', verdict: 'needs-repair', passed: false,
    evidence: 'Moving the gold object does not physically straighten the curtain.',
    correction: 'Invent a remote mechanism that links the flowers and curtain.' }], correction: 'Connect the object movement with the curtain result.' };
  const before = structuredClone({ project, original, review });
  const messages = directorStoryPremiseRepairMessages(project, original, review), request = JSON.parse(messages[1].content);
  assert.deepEqual(request.previousPremise, original); assert.deepEqual(request.review, review);
  assert.match(messages[0].content, /Change invented story details only as needed to resolve the cited incompatibility/);
  assert.match(messages[0].content, /retain already coherent developments/);
  assert.match(messages[0].content, /fallible advice, not new human authority or observed evidence/);
  const authored = { ...project, idea: 'The gold object magically straightens the curtains.',
    script: 'Keep its magical effect and show the gold object resting on the flowers afterward.', style: 'Quiet fantasy.' };
  const authoredRequest = JSON.parse(directorStoryPremiseRepairMessages(authored, original, review)[1].content);
  assert.equal(authoredRequest.idea, authored.idea); assert.equal(authoredRequest.suppliedScript, authored.script);
  assert.equal(authoredRequest.style, authored.style); assert.deepEqual(authoredRequest.previousPremise, original);
  assert.deepEqual({ project, original, review }, before);
});
function fixture() {
  return { language: 'English', idea: '', script: '', style: '', targetSeconds: 60,
    references: [{ id: 'opaque-reference-id', sourceId: 'private-source-id', label: 'Dog portrait', role: 'auto', description: '' }],
    referenceAnalysis: [{ referenceId: 'opaque-reference-id', sourceId: 'private-source-id', sha256: 'private-cache-hash', model: { id: 'private-model-id' },
      analyzedAt: 'private-analysis-time', width: 1024, height: 1024, fileName: 'private-storage-file.png',
      description: 'A golden-brown dog with dark eyes is inside thick dark-green knitted fabric. Its head faces forward. The background is dark and indistinct.',
      subjects: ['One golden-brown dog with dark expressive eyes.', 'Thick dark-green cable-knit fabric around its head and shoulders.'],
      setting: 'Indeterminate; tightly cropped portrait.', style: 'Warm, intimate portrait lighting.',
      uncertainties: ['The exact knit material is unknown.', 'It is unclear whether the fabric is worn or wrapped.', 'The full body and physical room are not visible.'] }] };
}

test('unfamiliar reference mixtures use the same writing workflow and preserve every observation without imposing a task genre', () => {
  const blank = { language: 'English', idea: '', script: '', style: '', targetSeconds: 60, references: [], referenceAnalysis: [] };
  const sourceSets = [[],
    [{ id: 'reef', label: 'Coral reference', description: 'Orange coral in teal water.', subjects: ['coral'], setting: 'Underwater reef.', style: 'Macro photography.' }],
    [{ id: 'market', label: 'Market reference', description: 'A painted night market.', subjects: ['lanterns', 'crowd'], setting: 'An outdoor market.', style: 'Gouache.' },
      { id: 'mechanical', label: 'Mechanical reference', description: 'A silver mechanical bird.', subjects: ['mechanical bird'], setting: 'Unknown.', style: '3D rendering.' }],
  ];
  const defaultSystem = directorStoryPremiseMessages(blank)[0].content;
  for (const sources of sourceSets) {
    const project = { ...blank, references: sources.map(source => ({ id: source.id, label: source.label, role: 'auto', description: '' })),
      referenceAnalysis: sources.map(source => ({ referenceId: source.id, description: source.description, subjects: source.subjects,
        setting: source.setting, style: source.style, uncertainties: ['Unobserved story developments remain fictional.'] })) };
    const before = structuredClone(project), messages = directorStoryPremiseMessages(project), request = JSON.parse(messages[1].content);
    assert.equal(messages[0].content, defaultSystem, 'A reference category does not choose another authoring policy.');
    assert.deepEqual(request.references.map(reference => reference.observed), project.referenceAnalysis.map(({ referenceId, ...observed }) => observed));
    assert.equal(request.ordinaryTaskExamples, undefined);
    assert.match(request.narrativeWorkflow, /complete duration-appropriate story → later continuity and shot breakdown/);
    assert.deepEqual(project, before);
  }
  assert.doesNotMatch(defaultSystem, /text-reading revelations|intricate costumes|carrying a large animal|beyond grooming|modest everyday task/);
});

test('the premise has one strict bounded outline rather than production fields and accepts reference-only input', () => {
  const project = fixture(), schema = directorStoryPremiseSchema(project), output = premise();
  assert.equal(schema.additionalProperties, false); assert.deepEqual(schema.required, ['title', 'objective', 'script', 'ending']);
  assert.deepEqual(Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, value.maxLength])), { title: 100, objective: 160, script: 1200, ending: 240 });
  validateLocalAiOutput(output, schema); assert.deepEqual(normalizeDirectorStoryPremise(output, project), output);
  const messages = directorStoryPremiseMessages(project), data = JSON.parse(messages[1].content);
  assert.equal(data.idea, ''); assert.equal(data.suppliedScript, ''); assert.equal(data.targetSeconds, 60);
  assert.match(data.durationInstruction, /4–6 concise, complete sentences covering a beginning, connected developments and reached ending/);
  assert.match(messages[0].content, /objective names the film's central purpose/);
  assert.match(messages[0].content, /choose an original concept when there are no references/);
  assert.match(messages[0].content, /Clearly distinguish invented settings, events and relationships from observed facts/);
});

test('the premise writer retains every selected observation and human direction without opaque transport metadata', () => {
  const project = fixture(); project.idea = 'The dog returns its ball without speaking.'; project.script = 'The ball must finish inside the basket.'; project.style = 'Soft watercolor, one shared palette.';
  project.references[0].description = 'Keep the visible dark eyes and green knit.';
  project.referenceAnalysis.push({ referenceId: 'unselected-reference', description: 'This removed image must not ground the premise.' });
  const before = structuredClone(project), correction = 'Use one visible goal and preserve the dark-green knit.', messages = directorStoryPremiseMessages(project, correction), data = JSON.parse(messages[1].content);
  assert.deepEqual(data.references, [{ label: 'Dog portrait', role: 'auto', description: project.references[0].description,
    observed: Object.fromEntries(['description', 'subjects', 'setting', 'style', 'uncertainties'].map(key => [key, project.referenceAnalysis[0][key]])) }]);
  assert.equal(data.idea, project.idea); assert.equal(data.suppliedScript, project.script); assert.equal(data.style, project.style); assert.equal(data.correction, correction);
  assert.doesNotMatch(messages[1].content, /opaque-reference-id|private-source-id|private-cache-hash|private-model-id|private-analysis-time|private-storage-file|unselected-reference|removed image/);
  assert.deepEqual(project, before);
});

test('portrait uncertainty permits a real invented set without turning a garment or the reference pose into a plot', () => {
  const messages = directorStoryPremiseMessages(fixture()), system = messages[0].content;
  assert.match(system, /References inspire recurring subjects and places, not a fixed starting pose/);
  assert.match(system, /Clearly distinguish invented settings, events and relationships from observed facts/);
  assert.match(system, /Clearly distinguish invented settings, events and relationships from observed facts/);
  assert.match(system, /Keep established identity, object existence, custody and place consistent through the written transitions/);
  assert.match(system, /final script sentence and ending describe the same reached event/);
  assert.match(system, /Preserve explicit human requests and observed identity/);
  assert.equal(JSON.parse(messages[1].content).references[0].observed.uncertainties.length, 3);
});

test('typical reference-only source semantics and schema leave an 8K source budget for the 1200-token premise response', () => {
  const project = fixture(), messages = directorStoryPremiseMessages(project), schema = directorStoryPremiseSchema(project);
  // One token per UTF-8 byte is deliberately conservative for this ASCII
  // fixture; native generation still measures the actual model token budget.
  const inputReserve = Buffer.byteLength(JSON.stringify({ messages, schema }));
  assert.ok(inputReserve + 1200 + 768 < 8192);
  assert.deepEqual(JSON.parse(messages[1].content).references[0].observed.subjects, project.referenceAnalysis[0].subjects);
  project.referenceAnalysis[0].description += ' A unique visible detail that must survive. '.repeat(500);
  const large = JSON.parse(directorStoryPremiseMessages(project)[1].content);
  assert.equal(large.references[0].observed.description, project.referenceAnalysis[0].description);
  assert.ok(Buffer.byteLength(JSON.stringify(large)) > 8192); // Never truncate to pretend it fits.
});

test('the requested duration reduces plot scope while keeping full source facts and a complete ending', () => {
  const project = fixture(); project.targetSeconds = 12;
  const short = JSON.parse(directorStoryPremiseMessages(project)[1].content);
  assert.match(short.durationInstruction, /2–3 concise, complete sentences establishing the opening/); assert.equal(short.targetSeconds, 12);
  project.targetSeconds = 120;
  const longer = JSON.parse(directorStoryPremiseMessages(project)[1].content);
  assert.match(longer.durationInstruction, /connected developments and reached ending fit the requested duration/);
  assert.deepEqual(short.references, longer.references); assert.equal(directorStoryPremiseSchema(project).properties.script.maxLength, 1200);
});

test('Korean premise prose retains an English physical ending and language mismatches are retryable', () => {
  const project = { ...fixture(), language: 'Korean' }, output = { title: '돌아온 공', objective: '공을 바구니 안으로 되돌린다.',
    script: '개가 빈 바구니 옆의 공을 본다. 공을 밀지만 공이 의자 뒤로 굴러간다. 개는 의자를 돌아 공을 꺼낸다. 공을 바구니 안으로 넣고 옆에 쉰다.', ending: premise().ending };
  validateLocalAiOutput(output, directorStoryPremiseSchema(project)); assert.deepEqual(normalizeDirectorStoryPremise(output, project), output);
  assert.match(directorStoryPremiseMessages(project)[0].content, /title, objective and script in Korean; write ending in English/);
  for (const changed of [{ ...output, ending: '개가 바구니 옆에 쉰다.' }, { ...output, script: premise().script }, { ...premise(), ending: '개 rests beside the basket.' }]) {
    assert.throws(() => normalizeDirectorStoryPremise(changed, project), error => error.statusCode === 422 && error.retryableOutput === true);
  }
  assert.throws(() => normalizeDirectorStoryPremise(output, fixture()), /in English/);
});

test('invalid strings, missing fields, extra production keys and overlength outputs fail without truncation or mutation', () => {
  const project = fixture(), bounds = { title: 100, objective: 160, script: 1200, ending: 240 };
  for (const key of Object.keys(bounds)) {
    for (const invalid of [undefined, null, 42, '', '   ', 'Invalid\u0000text', 'A'.repeat(bounds[key] + 1)]) {
      const output = { ...premise(), [key]: invalid }, before = structuredClone(output);
      assert.throws(() => normalizeDirectorStoryPremise(output, project), error => error.retryableOutput === true && error.statusCode === 422);
      assert.deepEqual(output, before);
    }
    const output = premise(); delete output[key]; assert.throws(() => normalizeDirectorStoryPremise(output, project), /complete premise/);
  }
  for (const output of [null, [], { ...premise(), characters: [] }, { ...premise(), sourceId: 'injected-source' }, { ...premise(), toString: 'extra-key' }]) {
    assert.throws(() => normalizeDirectorStoryPremise(output, project), error => error.retryableOutput === true);
  }
  const output = premise(); output.script = '  ' + output.script + '  '; const normalized = normalizeDirectorStoryPremise(output, project);
  assert.equal(normalized.script, premise().script); assert.match(output.script, /^  /);
});

const escapedKnitPremise = () => ({ title: 'The Escape', objective: 'Free the dog from the tight green knit covering to reveal its true form and allow it to move freely.',
  script: 'The dog tugs at the green knit covering, revealing a small patch of fur. It struggles against the tight fabric, causing the sweater to shift and expose more of its body. The dog leaps out of the sweater, shaking off the remaining fibers. It walks away from the sweater, now fully visible.',
  ending: 'The dog stands confidently, fully exposed, with the green knit covering pooled at its feet.' });
const review = (replacement = premise(), checks = { grounding: true, causality: true, filmability: true }) => ({ checks, correction: '', replacementPremise: replacement });

test('independent premise QA has mandatory boolean checks and a complete bounded replacement on every verdict', () => {
  const schema = directorStoryPremiseReviewSchema(), value = review();
  assert.equal(schema.additionalProperties, false); assert.deepEqual(schema.required, ['checks', 'correction', 'replacementPremise']);
  assert.deepEqual(schema.properties.checks.required, ['grounding', 'causality', 'filmability']); assert.equal(schema.properties.checks.additionalProperties, false);
  assert.equal(schema.properties.correction.maxLength, 500); assert.deepEqual(schema.properties.replacementPremise, directorStoryPremiseSchema(fixture()));
  validateLocalAiOutput(value, schema); assert.equal(normalizeDirectorStoryPremiseReview(value, fixture(), premise()).passed, true);
});

test('the native07 garment escape reaches an independent source-grounded check with every uncertainty and explicit human authority intact', () => {
  const project = fixture(), original = escapedKnitPremise(); project.idea = 'Keep the dog silent.'; project.script = 'Finish with one ordinary ball inside a basket.'; project.style = 'Natural realism.';
  const before = structuredClone({ project, original }), messages = directorStoryPremiseReviewMessages(project, original, 'Do not infer entrapment from framing.'), data = JSON.parse(messages[1].content);
  assert.deepEqual(data.premise, original); assert.deepEqual(data.authority.references, JSON.parse(directorStoryPremiseMessages(project)[1].content).references);
  assert.equal(data.authority.idea, project.idea); assert.equal(data.authority.suppliedScript, project.script); assert.equal(data.authority.style, project.style); assert.equal(data.authority.targetSeconds, 60);
  assert.equal(data.correction, 'Do not infer entrapment from framing.');
  assert.doesNotMatch(messages[1].content, /opaque-reference-id|private-source-id|private-cache-hash|private-model-id|private-analysis-time|private-storage-file/);
  assert.match(messages[0].content, /Invented sets, props and developments are story fiction, not evidence from a reference/);
  assert.match(messages[0].content, /retain uncertainty/);
  assert.match(messages[0].content, /never discard observed identity or human direction/);
  assert.match(messages[0].content, /each action starts from the actual prior result/);
  assert.deepEqual({ project, original }, before);
});

test('Native26 disconnected ashtray balancing reaches objective-focused premise QA and a complete purposeful replacement without a noun-based verdict', () => {
  const project = fixture(), original = { title: 'The Drapery Adjustment', objective: 'Reposition the heavy blue drapes to align with the framed picture.',
    script: 'He steps forward, pulling the drapery aside to reveal the table. He lifts a brass ashtray slightly, balancing on one foot. The drapes sway slightly, then settle. He lets the drapery fall, smoothing it with his hand.',
    ending: 'The drapes hang smoothly aligned with the framed picture.' };
  project.references[0].label = 'Man portrait';
  project.referenceAnalysis[0].description = 'A young man wears a dark suit jacket and tan waistcoat in a blue and gold room.';
  project.referenceAnalysis[0].subjects = ['One young man with swept-back light brown hair.', 'Dark suit jacket, tan waistcoat and light tie.'];
  const before = structuredClone({ project, original }), writer = directorStoryPremiseMessages(project), critic = directorStoryPremiseReviewMessages(project, original);
  const writerRequest = JSON.parse(writer[1].content), criticRequest = JSON.parse(critic[1].content);
  assert.match(writer[0].content, /clear beginning, connected development and (?:a )?completed visible or audible ending/);
  assert.match(writer[0].content, /Match the reached ending to the complete sequence/);
  assert.match(writer[0].content, /[Ii]ncidental (?:light, sound and description|decoration and atmosphere)/);
  assert.match(writer[0].content, /Choose (?:one shared art|ONE consistent film art) direction from the (?:requested|supplied) style/);
  assert.match(critic[0].content, /one finite visible objective/);
  assert.match(critic[0].content, /Build (?:a film with )?a clear beginning, connected development and (?:a )?completed visible or audible ending/);
  assert.match(critic[0].content, /Mark causality FALSE for automatic inventory or gestures unrelated to the goal or its necessary consequence/);
  assert.deepEqual(criticRequest.premise, original);
  assert.deepEqual(criticRequest.authority.references, writerRequest.references);
  assert.deepEqual(criticRequest.authority.references[0].observed.subjects, project.referenceAnalysis[0].subjects);
  // Protocol validation admits source text for semantic review; the model's
  // explicit causal judgment, rather than an ashtray/balancing word filter,
  // supplies the failed result and its complete corrected premise.
  assert.deepEqual(normalizeDirectorStoryPremise(original, project), original);
  const replacement = { title: 'A Clear Passage', objective: 'Carry the red wooden box through the doorway.',
    script: 'The man picks up a red wooden box beside a doorway. A low wooden stool blocks the opening. He sets the box down and slides the stool aside. He lifts the box and carries it through the cleared doorway.',
    ending: 'The same man stands beyond the doorway holding the red wooden box, with the wooden stool beside the cleared opening.' };
  const value = { checks: { grounding: true, causality: false, filmability: true },
    correction: 'Lifting the ashtray and balancing on one foot do not help align the drapes or cause a necessary consequence. Build one physical purpose, necessary actions and changed visible result.',
    replacementPremise: replacement };
  validateLocalAiOutput(value, directorStoryPremiseReviewSchema());
  const result = normalizeDirectorStoryPremiseReview(value, project, original);
  assert.equal(result.passed, false); assert.deepEqual(result.checks, value.checks);
  assert.equal(result.correction, value.correction); assert.deepEqual(result.replacementPremise, replacement);
  assert.deepEqual({ project, original }, before);
});

test('purposeful automatic plotting preserves complete explicit quiet, unusual and clothing actions instead of imposing a replacement plot', () => {
  const project = fixture();
  project.idea = 'A quiet ritual: the man balances on one foot while lifting a brass ashtray, then smooths a drape. Keep these actions.';
  project.script = 'He lifts the brass ashtray while balancing on one foot, returns it to the table, and smooths the drape. No new obstacle or clothing change.';
  project.style = 'Patient observational realism.';
  const original = { title: 'The Quiet Ritual', objective: 'Complete the requested quiet ritual.', script: project.script,
    ending: 'The brass ashtray rests on the table and the drape hangs smooth.' };
  const before = structuredClone({ project, original }), writer = directorStoryPremiseMessages(project), critic = directorStoryPremiseReviewMessages(project, original);
  const writerRequest = JSON.parse(writer[1].content), criticRequest = JSON.parse(critic[1].content);
  assert.match(writer[0].content, /Preserve explicit human story direction, including quiet or unusual events/);
  assert.match(critic[0].content, /preserve explicit human direction, observed identity/);
  for (const authority of [writerRequest, criticRequest.authority]) {
    assert.equal(authority.idea, project.idea); assert.equal(authority.suppliedScript, project.script); assert.equal(authority.style, project.style);
  }
  assert.deepEqual(criticRequest.premise, original);
  const result = normalizeDirectorStoryPremiseReview(review(original), project, original);
  assert.equal(result.passed, true); assert.deepEqual(result.replacementPremise, original);
  assert.deepEqual({ project, original }, before);
});

test('native08 pocket and garment habitat fiction is reviewed as an unsupported reference function even with empty uncertainty metadata', () => {
  const project = fixture(); project.referenceAnalysis[0].uncertainties = [];
  const original = { title: 'The Warmth of the Knit', objective: 'To show a dog finding comfort in a knitted cowl, then discovering a hidden treat inside it.',
    script: 'The dog sniffs the knitted cowl, then nudges it with its nose. The cowl shifts slightly, revealing a small pocket. The dog paws at the pocket, uncovering a hidden treat. The dog licks the treat, then curls up inside the cowl.',
    ending: 'The dog curls up inside the cowl, content and warm, with the treat nestled beside its paw.' };
  const writer = directorStoryPremiseMessages(project), messages = directorStoryPremiseReviewMessages(project, original), data = JSON.parse(messages[1].content);
  assert.deepEqual(data.premise, original); assert.deepEqual(data.authority.references[0].observed.uncertainties, []);
  assert.equal(data.authority.references[0].observed.description, project.referenceAnalysis[0].description);
  assert.match(writer[0].content, /Clearly distinguish invented settings, events and relationships from observed facts/);
  assert.match(writer[0].content, /Keep uncertainty explicit/);
  assert.match(messages[0].content, /Invented sets, props and developments are story fiction, not evidence from a reference/);
  assert.match(messages[0].content, /retain uncertainty/);
  assert.match(messages[0].content, /Invented sets, props and developments are story fiction, not evidence from a reference/);
  assert.equal(project.idea, ''); assert.equal(project.script, '');
});

test('an explicitly authored garment interaction remains full human authority while a genre request cannot establish its unseen function', () => {
  const project = fixture(); project.idea = 'A dog finds a treat in a newly sewn scarf pocket, then settles inside a large blanket nest.';
  project.script = 'The pocket is invented for this story and the nest is large enough for the dog. Keep this interaction and show the treat beside its paw at the ending.';
  const original = { ...premise(), objective: 'Find the treat in the requested scarf pocket.',
    script: 'The dog noses the requested scarf pocket open. It brings the treat out onto the blanket. It settles in the large blanket nest with the treat beside its paw.',
    ending: 'The dog rests in the large blanket nest with the treat beside its paw.' };
  const before = structuredClone(project), writer = JSON.parse(directorStoryPremiseMessages(project)[1].content), messages = directorStoryPremiseReviewMessages(project, original), request = JSON.parse(messages[1].content);
  assert.equal(writer.idea, project.idea); assert.equal(writer.suppliedScript, project.script);
  assert.equal(request.authority.idea, project.idea); assert.equal(request.authority.suppliedScript, project.script); assert.deepEqual(request.premise, original);
  assert.match(messages[0].content, /Invented sets, props and developments are story fiction, not evidence from a reference/);
  assert.match(messages[0].content, /preserve explicit human direction, observed identity/);
  assert.match(messages[0].content, /retain uncertainty/);
  assert.deepEqual(project, before);
});

test('failed premise QA returns a full coauthored correction instead of keeping the invented restraint plot', () => {
  const original = escapedKnitPremise(), value = { ...review(premise(), { grounding: false, causality: true, filmability: false }),
    correction: 'The observation shows a calm dog and uncertain knitwear, not a restraint. Replace the unsupported escape with an ordinary ball-return action.' }, before = structuredClone(value);
  validateLocalAiOutput(value, directorStoryPremiseReviewSchema());
  const normalized = normalizeDirectorStoryPremiseReview(value, fixture(), original);
  assert.equal(normalized.passed, false); assert.deepEqual(normalized.checks, value.checks); assert.equal(normalized.correction, value.correction);
  assert.deepEqual(normalized.replacementPremise, premise()); assert.notEqual(normalized.replacementPremise.script, original.script); assert.deepEqual(value, before);
  const rechecked = normalizeDirectorStoryPremiseReview(review(normalized.replacementPremise), fixture(), normalized.replacementPremise);
  assert.equal(rechecked.passed, true); assert.deepEqual(rechecked.replacementPremise, normalized.replacementPremise);
});

test('a passed premise verdict preserves its original prose while still validating every proposed replacement field', () => {
  const original = premise(), altered = { ...premise(), title: 'An Unrequested Rewrite', script: 'The dog brings a ball to a basket. It rests beside the basket.' }, value = review(altered);
  const result = normalizeDirectorStoryPremiseReview(value, fixture(), original);
  assert.equal(result.passed, true); assert.equal(result.correction, ''); assert.deepEqual(result.replacementPremise, original);
  assert.notEqual(result.replacementPremise.title, altered.title);
  for (const replacementPremise of [{ ...altered, script: 'A'.repeat(1201) }, { ...altered, ending: '개가 쉰다.' }, { ...altered, characters: [] }]) {
    assert.throws(() => normalizeDirectorStoryPremiseReview({ ...value, replacementPremise }, fixture(), original), error => error.retryableOutput === true);
  }
});

test('missing checks, verdict contradictions and invalid correction or replacement data cannot approve a premise', () => {
  const original = premise(), invalidValues = [
    { ...review(), passed: true }, { ...review(), checks: { grounding: true, causality: true } },
    { ...review(), checks: { grounding: true, causality: true, filmability: 'true' } }, { ...review(), checks: { ...review().checks, extra: true } },
    review(premise(), { grounding: false, causality: true, filmability: true }),
    { ...review(), correction: 'Change the already approved ending.' }, { ...review(), correction: 42 },
    { ...review(), correction: 'A'.repeat(501) }, { ...review(), correction: 'Invalid\u0000correction' },
    { ...review(), replacementPremise: undefined }, { ...review(), replacementPremise: { title: 'Incomplete' } },
  ];
  for (const value of invalidValues) assert.throws(() => normalizeDirectorStoryPremiseReview(value, fixture(), original), error => error.statusCode === 422 && error.retryableOutput === true);
  const value = review(); delete value.replacementPremise; assert.throws(() => normalizeDirectorStoryPremiseReview(value, fixture(), original), /complete premise review/);
  assert.throws(() => normalizeDirectorStoryPremiseReview(review(), fixture(), undefined), error => error.retryableOutput === true);
});

test('Korean coauthored premises retain their requested language and English ending through a failed review', () => {
  const project = { ...fixture(), language: 'Korean' }, original = { title: '공 돌려놓기', objective: '공을 바구니에 넣는다.', script: '개가 공을 바구니에 넣는다. 그 옆에 쉰다.', ending: premise().ending };
  const replacement = { ...original, script: '공이 의자 뒤로 굴러간다. 개가 의자를 돌아 공을 꺼내 바구니에 넣는다. 개는 그 옆에 쉰다.' };
  const value = { ...review(replacement, { grounding: true, causality: false, filmability: true }), correction: '공을 찾는 이유와 위치를 먼저 보여 주세요.' };
  validateLocalAiOutput(value, directorStoryPremiseReviewSchema()); assert.deepEqual(normalizeDirectorStoryPremiseReview(value, project, original).replacementPremise, replacement);
  assert.match(directorStoryPremiseReviewMessages(project, original)[0].content, /title\/objective\/script in Korean, ending in English/);
  assert.throws(() => normalizeDirectorStoryPremiseReview({ ...value, replacementPremise: premise() }, project, original), /in Korean/);
});

test('the independent premise review remains compact without clipping its original outline or complete source semantics', () => {
  const project = fixture(), original = escapedKnitPremise(), schema = directorStoryPremiseReviewSchema(), messages = directorStoryPremiseReviewMessages(project, original);
  const inputReserve = Buffer.byteLength(JSON.stringify({ messages, schema }));
  assert.ok(inputReserve + 1800 + 768 < 8192);
  const data = JSON.parse(messages[1].content); assert.deepEqual(data.premise, original); assert.deepEqual(data.authority.references[0].observed.uncertainties, project.referenceAnalysis[0].uncertainties);
  project.referenceAnalysis[0].description += ' A distinguishing observed detail. '.repeat(500);
  const large = JSON.parse(directorStoryPremiseReviewMessages(project, original)[1].content);
  assert.equal(large.authority.references[0].observed.description, project.referenceAnalysis[0].description);
});

test('compact positive premise guidance uses one general grounding rule while preserving all source facts and purposeful review failures', () => {
  const project=fixture(),original=escapedKnitPremise(),before=structuredClone({project,original});
  const writer=directorStoryPremiseMessages(project),critic=directorStoryPremiseReviewMessages(project,original);
  assert.ok(writer[0].content.length<3000);assert.ok(critic[0].content.length<2900);
  for(const system of [writer[0].content,critic[0].content]){
    assert.match(system,/clear beginning, connected development and (?:a )?completed visible or audible ending/);
    assert.match(system,/[Aa]n obstacle or practical task is optional/);
    assert.match(system,/Preserve explicit human story direction, including quiet or unusual events/);
    assert.match(system,/observed identity/);
    assert.doesNotMatch(system,/cowls or blankets|fastening buttons|tying tiny knots|full-body bed\/shelter|pocket\/container function/);
  }
  const writerData=JSON.parse(writer[1].content),criticData=JSON.parse(critic[1].content);
  assert.deepEqual(writerData.references,criticData.authority.references);
  assert.deepEqual(writerData.references[0].observed,Object.fromEntries(['description','subjects','setting','style','uncertainties'].map(key=>[key,project.referenceAnalysis[0][key]])));
  assert.deepEqual(criticData.premise,original);
  const rejected={checks:{grounding:false,causality:true,filmability:false},correction:'The reference does not establish the required unseen function; stage a concrete visible event.',replacementPremise:premise()};
  const result=normalizeDirectorStoryPremiseReview(rejected,project,original);
  assert.equal(result.passed,false);assert.deepEqual(result.checks,rejected.checks);assert.deepEqual(result.replacementPremise,premise());
  assert.deepEqual({project,original},before);
});

test('focused premise review separates one criterion from coauthoring while every check retains complete human authority', () => {
  const project = fixture(), original = escapedKnitPremise();
  project.idea = 'Keep the dog silent.'; project.script = 'No change to the visible dark-green knit.';
  project.style = 'Soft watercolor.';
  const before = structuredClone({ project, original });
  assert.deepEqual(directorStoryPremiseCheckCriteria, ['grounding', 'causality', 'filmability']);
  for (const criterion of directorStoryPremiseCheckCriteria) {
    const schema = directorStoryPremiseCheckSchema(criterion, { premise: original });
    assert.deepEqual(schema.required, ['verdict', 'evidence', 'correction', ...(criterion === 'causality' ? ['goalKind', 'resultQuote', 'humanRequestQuote'] : [])]);
    assert.equal(schema.additionalProperties, false);
    assert.equal(schema.properties.replacementPremise, undefined);
    const messages = directorStoryPremiseCheckMessages(project, original, criterion, 'Finish the complete evidence statement.'), request = JSON.parse(messages[1].content);
    assert.equal(request.criterion, criterion); assert.equal(request.correction, 'Finish the complete evidence statement.');
    assert.deepEqual(request.premise, original);
    const writer = JSON.parse(directorStoryPremiseMessages(project)[1].content);
    const expected = Object.fromEntries(['idea', 'suppliedScript', 'style', 'targetSeconds', 'language', 'references'].map(key => [key, writer[key]]));
    if (criterion !== 'grounding') expected.references = expected.references.map(({ observed, ...reference }) => reference);
    assert.deepEqual(request.authority, expected);
    assert.match(messages[0].content, /review ONE criterion/);
    assert.match(messages[0].content, /Do not write a replacement premise or assess other criteria/);
    assert.doesNotMatch(messages[1].content, /private-source-id|private-cache-hash|private-storage-file/);
    assert.ok(Buffer.byteLength(JSON.stringify({ messages, schema })) + 650 + 768 < 8192,
      `${criterion} complete messages/schema plus unchanged reserves: ${Buffer.byteLength(JSON.stringify({ messages, schema })) + 650 + 768}`);
  }
  assert.deepEqual({ project, original }, before);
});

test('causal and staging projections remove only pixel observations, preserve every human reference descriptor and leave mandatory grounding complete', () => {
  const project = fixture(), original = premise();
  project.idea = 'Keep the quiet event and its actual ending.';
  project.script = 'The ball is placed in the basket; the dog rests beside it.';
  project.style = 'Patient watercolor.';
  project.references[0].description = 'Keep the green fabric and include the requested red basket.';
  project.references.push({ id: 'unanalysed-source', sourceId: 'private-second-source', label: 'Another material', role: 'prop', description: 'Keep this entire separate object request.' });
  project.referenceAnalysis[0].description += ' Complete observed detail must not be clipped. '.repeat(400);
  const before = structuredClone({ project, original });
  const requests = Object.fromEntries(directorStoryPremiseCheckCriteria.map(criterion => [criterion,
    JSON.parse(directorStoryPremiseCheckMessages(project, original, criterion)[1].content)]));
  const observed = Object.fromEntries(['description', 'subjects', 'setting', 'style', 'uncertainties'].map(key => [key, project.referenceAnalysis[0][key]]));
  assert.deepEqual(requests.grounding.authority.references[0].observed, observed);
  assert.equal(requests.grounding.authority.references[1].observed, null);
  assert.ok(requests.grounding.authority.references[0].observed.description.length > 8192);
  const humanReferences = project.references.map(({ label, role, description }) => ({ label, role, description }));
  for (const criterion of ['causality', 'filmability']) {
    const request = requests[criterion];
    assert.deepEqual(request.authority.references, humanReferences);
    assert.deepEqual(request.premise, original);
    assert.equal(request.authority.idea, project.idea); assert.equal(request.authority.suppliedScript, project.script);
    assert.equal(request.authority.style, project.style); assert.equal(request.authority.language, project.language);
    assert.equal(request.authority.targetSeconds, project.targetSeconds);
    assert.ok(request.authority.references.every(reference => !Object.hasOwn(reference, 'observed')));
    assert.doesNotMatch(JSON.stringify(request), /Complete observed detail|private-second-source|private-cache-hash/);
    assert.match(directorStoryPremiseCheckMessages(project, original, criterion)[0].content, /(?:mandatory grounding review|Source observations are intentionally omitted here and checked independently)/);
  }
  assert.deepEqual({ project, original }, before);
});

test('focused grounding preserves the distinction between unsupported source function and separately invented fiction', () => {
  const project = fixture(), original = escapedKnitPremise();
  project.referenceAnalysis[0].uncertainties = [];
  const messages = directorStoryPremiseCheckMessages(project, original, 'grounding'), data = JSON.parse(messages[1].content);
  assert.deepEqual(data.authority.references[0].observed.uncertainties, []);
  assert.match(messages[0].content, /Invented settings, relationships, events and supporting materials are allowed as fiction/);
  assert.match(messages[0].content, /Distinguish an explicitly established fictional development from claiming that an unknown reference feature or function was observed/);
  assert.match(messages[0].content, /Missing source depiction alone does not disprove a fictional event/);
  assert.match(messages[0].content, /cite the actual contradictory appearance\/source claim or ignored human fact/);
  assert.match(messages[0].content, /keep uncertainties uncertain/);
  const value = { verdict: 'needs-repair', evidence: 'The source shows knit fabric around the dog but does not establish that it restrains the dog.',
    correction: 'Keep the observed fabric and choose an ordinary visible goal that does not depend on entrapment.' };
  validateLocalAiOutput(value, directorStoryPremiseCheckSchema('grounding'));
  const result = normalizeDirectorStoryPremiseCheck(value, 'grounding');
  assert.equal(result.passed, false); assert.equal(result.verdict, 'needs-repair');
  assert.equal(result.criterion, 'grounding'); assert.equal(result.evidence, value.evidence);
  assert.equal(result.replacementPremise, undefined); assert.deepEqual(data.premise, original);
});

test('native-calibrated grounding admits new ordinary film events while preserving exact human permission and source uncertainty for an unusual depicted function', () => {
  const project = fixture(); project.references[0] = { ...project.references[0], label: 'Decorated room', role: 'auto', description: 'Keep the room and its blue curtains.' };
  project.referenceAnalysis[0] = { ...project.referenceAnalysis[0], description: 'A suited man stands in an ornate room with blue curtains and an unclear gold object on a side table.',
    subjects: ['One suited man.', 'An unclear gold object.'], setting: 'A decorated room.', style: 'Dramatic portrait lighting.',
    uncertainties: ['The gold object\'s nature and function are not discernible.'] };
  const original = { title: 'The concealed drawer', objective: 'Open a concealed drawer using the gold object.',
    script: 'The man presses the gold object. Its hidden transmitter vibrates the curtain rods and releases a concealed drawer. The man removes a red pouch.',
    ending: 'The man holds the red pouch beside the opened drawer.' };
  const ordinary = { title: 'The settled curtain', objective: 'Move the flowers away from the blowing curtain and close the window.',
    script: 'A breeze through an open window blows the blue curtain against a small flower bouquet. The man moves the bouquet onto the side table, clear of the curtain. He closes the window and the curtain settles.',
    ending: 'The window is closed and the bouquet rests safely clear of the still curtain.' };
  const before = structuredClone({ project, original, ordinary });
  const unsupportedRequest = JSON.parse(directorStoryPremiseCheckMessages(project, original, 'grounding')[1].content);
  const ordinaryMessages = directorStoryPremiseCheckMessages(project, ordinary, 'grounding');
  assert.deepEqual(JSON.parse(ordinaryMessages[1].content).premise, ordinary);
  assert.match(ordinaryMessages[0].content, /new fictional film inspired by references, not a factual caption/);
  assert.match(ordinaryMessages[0].content, /Missing source depiction alone does not disprove a fictional event/);
  assert.match(ordinaryMessages[0].content, /Preserve depicted identity, appearance and known surroundings/);
  assert.match(ordinaryMessages[0].content, /generated premise and review never become human authority or new pixel evidence/);
  assert.match(ordinaryMessages[0].content, /Repairs retain human requests and observed subjects while correcting that actual conflict/);
  assert.match(ordinaryMessages[0].content, /Distinguish an explicitly established fictional development from claiming that an unknown reference feature or function was observed/);
  assert.equal(unsupportedRequest.authority.idea, ''); assert.equal(unsupportedRequest.authority.suppliedScript, '');
  const authored = { ...project, idea: 'Create a fantasy where this gold object has the hidden transmitter that opens a concealed drawer.',
    script: 'Its transmitter vibrates the curtain rods and releases the drawer. The man retrieves a red pouch. Keep this requested function.', style: 'Naturalistic fantasy.' };
  const authoredRequest = JSON.parse(directorStoryPremiseCheckMessages(authored, original, 'grounding')[1].content);
  assert.equal(authoredRequest.authority.idea, authored.idea); assert.equal(authoredRequest.authority.suppliedScript, authored.script);
  assert.equal(authoredRequest.authority.style, authored.style);
  assert.deepEqual(authoredRequest.authority.references, unsupportedRequest.authority.references);
  assert.deepEqual(authoredRequest.authority.references[0].observed.uncertainties, project.referenceAnalysis[0].uncertainties);
  assert.equal(authoredRequest.authority.references[0].description, project.references[0].description);
  assert.deepEqual(authoredRequest.premise, original);
  assert.deepEqual({ project, original, ordinary }, before);
});

test('native Gemma sitting and hand-movement premise retains identity grounding without imposing the photographed starting pose', () => {
  const project = fixture();
  project.referenceAnalysis[0] = { ...project.referenceAnalysis[0],
    description: 'A man in a dark navy suit stands in an ornate room with both hands in his pockets.',
    subjects: ['A man with styled brown hair in a dark navy suit.'], setting: 'An ornate room.',
    uncertainties: ['The gold object on a side table has unclear nature and function.'] };
  const original = { title: 'Rise from the chair', objective: 'Stand from the chair and take one step toward the table.',
    script: 'The man in the dark navy suit sits on a wooden chair. He removes his right hand from his pocket, pushes up from the seat and takes one step toward the table.',
    ending: 'The man stands beside the chair, one step closer to the table, with his right hand at his side.' };
  const before = structuredClone({ project, original }), messages = directorStoryPremiseCheckMessages(project, original, 'grounding');
  const request = JSON.parse(messages[1].content);
  assert.deepEqual(request.premise, original);
  assert.equal(request.authority.references[0].observed.description, project.referenceAnalysis[0].description);
  assert.deepEqual(request.authority.references[0].observed.uncertainties, project.referenceAnalysis[0].uncertainties);
  assert.match(messages[0].content, /not a factual caption or a fixed photographed pose/);
  assert.match(messages[0].content, /Invented settings, relationships, events and supporting materials are allowed as fiction/);
  assert.match(messages[0].content, /[Kk]eep uncertainties uncertain/);
  const authored = { ...project, idea: 'Start standing exactly as in the photo, with both hands in pockets.',
    script: 'The starting pose must stay standing; keep this explicit opening fact.', style: 'Natural realism.' };
  const authoredRequest = JSON.parse(directorStoryPremiseCheckMessages(authored, original, 'grounding')[1].content);
  assert.equal(authoredRequest.authority.idea, authored.idea); assert.equal(authoredRequest.authority.suppliedScript, authored.script);
  assert.equal(authoredRequest.authority.style, authored.style); assert.deepEqual(authoredRequest.premise, original);
  assert.deepEqual({ project, original }, before);
});

test('native fourth bouquet adjustments and optional reflection reach causal staging QA without losing required physical transitions', () => {
  const project = fixture(), original = { title: 'Align the bouquet', objective: 'Turn the bouquet toward the curtain.',
    script: 'The man grasps the bouquet and tilts it toward the blue curtain. He shifts the vase slightly, then releases it. A gold surface glints in the background.',
    ending: 'The vase rests on the table with the bouquet tilted toward the blue curtain, and the man has released it.' };
  const before = structuredClone({ project, original });
  const causal = directorStoryPremiseCheckMessages(project, original, 'causality'), staging = directorStoryPremiseCheckMessages(project, original, 'filmability');
  assert.deepEqual(JSON.parse(causal[1].content).premise, original); assert.deepEqual(JSON.parse(staging[1].content).premise, original);
  assert.match(causal[0].content, /Judge (?:the written progress and reached ending|what the script actually shows or makes audible)/);
  assert.match(causal[0].content, /[Ii]ncidental (?:light, sound and description|decoration and atmosphere)/);
  assert.match(causal[0].content, /cite the actual incompatible state, absent required development or unexplained transition/);
  assert.match(causal[0].content, /Judge what the script actually shows or makes audible/);
  assert.match(causal[0].content, /Every placement or transfer required by the ending must occur/);
  assert.match(causal[0].content, /never infer an unwritten action to approve it/);
  assert.match(staging[0].content, /Judge essential story cues, allowing incidental decoration and atmosphere/);
  assert.match(staging[0].content, /Judge essential story cues, allowing incidental decoration and atmosphere/);
  assert.match(staging[0].content, /absent essential transition or ending evidence/);
  assert.deepEqual({ project, original }, before);
});

test('native Gemma source-free filmability cannot treat intentionally omitted observations as a missing reference or request another pose', () => {
  const project = fixture(); project.idea = 'Keep the quiet event.'; project.script = 'Finish with the toy beside the basket.';
  project.references[0].description = 'Keep the full requested dog appearance and green knit.';
  const original = premise(), before = structuredClone({ project, original });
  const messages = directorStoryPremiseCheckMessages(project, original, 'filmability'), request = JSON.parse(messages[1].content);
  assert.match(messages[0].content, /Source observations are intentionally omitted here and checked independently/);
  assert.match(messages[0].content, /without demanding another reference pose/);
  assert.match(messages[0].content, /Source observations are intentionally omitted here and checked independently/);
  assert.equal(request.authority.idea, project.idea); assert.equal(request.authority.suppliedScript, project.script);
  assert.equal(request.authority.references[0].description, project.references[0].description);
  assert.equal(Object.hasOwn(request.authority.references[0], 'observed'), false);
  const grounding = JSON.parse(directorStoryPremiseCheckMessages(project, original, 'grounding')[1].content);
  assert.equal(grounding.authority.references[0].observed.description, project.referenceAnalysis[0].description);
  assert.deepEqual(grounding.authority.references[0].observed.uncertainties, project.referenceAnalysis[0].uncertainties);
  assert.deepEqual({ project, original }, before);
});

test('unknown support remains independent uncertainty and cannot become premise approval', () => {
  const value = { verdict: 'uncertain', evidence: 'The supplied observations do not resolve the claimed hidden mechanism.',
    correction: 'Provide explicit support for the mechanism or revise the automatic premise so it does not rely on it.' };
  validateLocalAiOutput(value, directorStoryPremiseCheckSchema('grounding'));
  const result = normalizeDirectorStoryPremiseCheck(value, 'grounding');
  assert.equal(result.passed, false); assert.equal(result.verdict, 'uncertain');
  assert.equal(result.evidence, value.evidence); assert.equal(result.correction, value.correction);
  assert.throws(() => normalizeDirectorStoryPremiseCheck({ ...value, correction: '' }, 'grounding'), /specific correction/);
});

test('focused causality keeps compatible omissions separate from actual custody or ending conflicts', () => {
  const messages = directorStoryPremiseCheckMessages(fixture(), premise(), 'causality');
  assert.match(messages[0].content, /Follow each pickup through carrying or putting down/);
  assert.match(messages[0].content, /Compatible omitted details and earlier actions are not contradictions/);
  const passed = { verdict: 'passed', evidence: 'The final script state and ending both put the ball inside the basket and the dog beside it.', correction: '', goalKind: 'task', resultQuote: premise().ending, humanRequestQuote: '' };
  assert.equal(normalizeDirectorStoryPremiseCheck(passed, 'causality', { project: fixture(), premise: premise() }).passed, true);
  const failed = { ...passed, verdict: 'needs-repair', evidence: 'The actor sets down the same vessel before carrying it away without another pickup.', correction: 'Show the pickup before carrying the vessel, or keep it held through the sequence.' };
  assert.equal(normalizeDirectorStoryPremiseCheck(failed, 'causality', { project: fixture(), premise: premise() }).passed, false);
  // Meaning remains the reviewer's judgment; protocol validation cannot
  // substitute a word blacklist for the complete story's causal meaning.
  assert.deepEqual(JSON.parse(messages[1].content).premise, premise());
});

test('presentation classification does not replace a coherent reached ending with a mandatory task or invent human permission', () => {
  // Exact four-field outline from a native UI attempt. Classification is
  // descriptive; independent sequence assessment remains the model verdict.
  const project = fixture(), original = { title: 'Adjusting the Vest', objective: 'To smooth and adjust the lapel and vest of the tailored suit.',
    script: 'The young man stands in the opulent room, raising his right hand to the lapel of his dark navy suit. He gently smooths the fabric of his light tan vest, ensuring the tailored fit is perfect. He lets his hand drop back to his side, the suit now neatly presented.',
    ending: 'The young man stands with his suit perfectly adjusted.' };
  project.references[0].label = 'Formal man portrait';
  project.referenceAnalysis[0] = { referenceId: project.references[0].id, description: 'A young man in a navy suit, tan vest and white shirt stands in an opulent room.',
    subjects: ['One young man wearing a navy suit and tan vest.'], setting: 'Blue curtains, gold patterned walls and formal furniture.',
    style: 'Formal portraiture.', uncertainties: ['The exact material of the suit and the background wall pattern.'] };
  const nativeEvidence = 'The script describes the action of raising the hand to smooth the lapel and vest, resulting in the suit being neatly presented.';
  const before = structuredClone({ project, original }), messages = directorStoryPremiseCheckMessages(project, original, 'causality'), schema = directorStoryPremiseCheckSchema('causality');
  const request = JSON.parse(messages[1].content);
  assert.deepEqual(request.premise, original); assert.equal(request.authority.idea, ''); assert.equal(request.authority.suppliedScript, '');
  assert.equal(request.authority.references[0].description, '');
  assert.match(messages[0].content, /Classify goalKind descriptively from the complete sequence and ending/);
  assert.match(messages[0].content, /Task and presentation are both valid story purposes/);
  assert.match(messages[0].content, /never infer an unwritten action to approve it/);
  assert.match(messages[0].content, /generated premise and critic text are never human authority/);
  assert.match(schema.properties.goalKind.description, /Task and presentation can both pass/);
  assert.match(schema.properties.resultQuote.description, /independently checked against the complete script/);
  assert.deepEqual(schema.properties.goalKind.enum, ['task', 'presentation', 'unresolved']);
  // A clearly staged presentation is not rejected solely because no person
  // typed permission for that genre. This does not prove rendered-video QA.
  const classified = { verdict: 'passed', evidence: nativeEvidence, correction: '', goalKind: 'presentation', resultQuote: original.ending, humanRequestQuote: '' };
  validateLocalAiOutput(classified, schema);
  const result = normalizeDirectorStoryPremiseCheck(classified, 'causality', { project, premise: original });
  assert.equal(result.passed, true); assert.equal(result.verdict, 'passed'); assert.equal(result.modelVerdict, undefined);
  assert.equal(result.decisionSource, undefined); assert.equal(result.evidence, nativeEvidence); assert.equal(result.resultQuote, original.ending);
  assert.equal(result.humanRequestQuote, ''); assert.equal(result.correction, '');
  const writer = directorStoryPremiseMessages(project), repair = directorStoryPremiseRepairMessages(project, original, { criteria: [result], correction: result.correction });
  assert.match(writer[0].content, /Invent an original story from the supplied inspiration/);
  assert.match(writer[0].content, /Your invented plot is fiction, not a human request or an observation from the reference/);
  assert.deepEqual(JSON.parse(repair[1].content).previousPremise, original);
  assert.deepEqual(JSON.parse(repair[1].content).review.criteria, [result]);
  assert.equal(JSON.parse(repair[1].content).idea, ''); assert.equal(JSON.parse(repair[1].content).suppliedScript, '');
  assert.throws(() => normalizeDirectorStoryPremiseCheck({ ...classified, humanRequestQuote: original.objective }, 'causality', { project, premise: original }), /actual human direction/);
  assert.deepEqual({ project, original }, before);
});

test('explicit fashion presentation and functional clothing tasks remain distinct valid purposes with their original complete authority', () => {
  const project = fixture(); project.idea = 'Show the man smoothing his vest, then holding the neat suit for a fashion portrait.';
  project.script = 'Keep the calm clothing presentation; do not replace it with departure or object retrieval.';
  project.references[0].description = 'Retain his navy suit and tan vest.';
  const requested = { title: 'The Fashion Portrait', objective: project.idea, script: project.script,
    ending: 'The man holds the neatly presented navy suit and tan vest.' };
  const before = structuredClone({ project, requested }), messages = directorStoryPremiseCheckMessages(project, requested, 'causality');
  const value = { verdict: 'passed', evidence: 'The actual human idea and script request this calm clothing presentation and its completed pose.', correction: '',
    goalKind: 'presentation', resultQuote: requested.ending, humanRequestQuote: project.idea };
  validateLocalAiOutput(value, directorStoryPremiseCheckSchema('causality'));
  assert.equal(normalizeDirectorStoryPremiseCheck(value, 'causality', { project, premise: requested }).passed, true);
  const writer = JSON.parse(directorStoryPremiseMessages(project)[1].content), request = JSON.parse(messages[1].content);
  assert.equal(writer.idea, project.idea); assert.equal(writer.suppliedScript, project.script);
  assert.equal(request.authority.references[0].description, project.references[0].description); assert.deepEqual(request.premise, requested);
  assert.match(messages[0].content, /Preserve explicit human story direction, including quiet or unusual events/);
  assert.deepEqual({ project, requested }, before);

  const automatic = fixture(), functional = { title: 'Ready to Leave', objective: 'Put on the coat and leave the room.',
    script: 'The man lifts a blue coat from a chair and puts it on. Wearing the coat, he crosses the open doorway and leaves the room.',
    ending: 'The man has left the room wearing the blue coat.' };
  const task = { verdict: 'passed', evidence: 'Putting on the coat precedes the completed departure; the ending is beyond the appearance of neat clothing.', correction: '',
    goalKind: 'task', resultQuote: functional.ending, humanRequestQuote: '' };
  const untouched = structuredClone({ automatic, functional });
  validateLocalAiOutput(task, directorStoryPremiseCheckSchema('causality'));
  assert.equal(normalizeDirectorStoryPremiseCheck(task, 'causality', { project: automatic, premise: functional }).passed, true);
  const causal = directorStoryPremiseCheckMessages(automatic, functional, 'causality');
  assert.match(causal[0].content, /Task and presentation are both valid story purposes/);
  assert.match(causal[0].content, /neither needs a human to pre-authorize an invented plot/);
  assert.deepEqual(JSON.parse(causal[1].content).premise, functional);
  assert.deepEqual({ automatic, functional }, untouched);
});

test('native picture-frame quote failure is constrained to the complete original ending without paraphrase or automatic approval', () => {
  const project = fixture(), original = { title: 'The Unseen Adjustments', objective: 'Straighten a crooked picture frame on the wall.',
    script: "The young man steps back, assesses the tilted frame, and carefully nudges it until it aligns with the patterned wall. He adjusts his posture, ensuring the frame's edge matches the gold thread in the wallpaper. The frame stands upright, reflecting the warm light evenly across the room.",
    ending: 'The picture frame is perfectly aligned, and the subject turns to face the viewer with a satisfied nod.' };
  const native = { verdict: 'passed', evidence: 'Frame is nudged until aligned with gold thread and patterned wall, resulting in upright position with even light.', correction: '',
    goalKind: 'task', resultQuote: 'The picture frame is perfectly aligned.', humanRequestQuote: '' };
  const before = structuredClone({ project, original, native }), schema = directorStoryPremiseCheckSchema('causality', { premise: original });
  assert.deepEqual(schema.properties.resultQuote.enum, ['', original.ending]);
  assert.throws(() => validateLocalAiOutput(native, schema), /enum|allowed/i);
  assert.throws(() => normalizeDirectorStoryPremiseCheck(native, 'causality', { project, premise: original }), /exactly/);
  const cited = { ...native, resultQuote: original.ending };
  validateLocalAiOutput(cited, schema);
  const messages = directorStoryPremiseCheckMessages(project, original, 'causality');
  assert.deepEqual(JSON.parse(messages[1].content).premise, original);
  assert.match(messages[0].content, /entire premise\.ending verbatim.*only if the script actually achieves it/);
  assert.match(messages[0].content, /Citation choices do not prove the result or authorize approval/);
  assert.equal(normalizeDirectorStoryPremiseCheck(cited, 'causality', { project, premise: original }).resultQuote, original.ending);
  const notAchieved = { ...native, verdict: 'needs-repair', resultQuote: '',
    evidence: 'The final script state aligns the frame but does not show the turn toward the viewer or the satisfied nod stated in the ending.',
    correction: 'Make the complete ending agree with the visible actions or show its missing final actions.' };
  validateLocalAiOutput(notAchieved, schema);
  assert.equal(normalizeDirectorStoryPremiseCheck(notAchieved, 'causality', { project, premise: original }).passed, false);
  assert.throws(() => normalizeDirectorStoryPremiseCheck({ ...native, resultQuote: '' }, 'causality', { project, premise: original }), /exactly/);
  assert.deepEqual({ project, original, native }, before);
});

test('exact ending choices preserve punctuation and their 240-character boundary without broadening task or human-authority gates', () => {
  const project = fixture(), original = { ...premise(), ending: 'The "blue coat" lies beside the basket; its wearer has departed — both objects remain visible.' };
  const before = structuredClone(original), schema = directorStoryPremiseCheckSchema('causality', { premise: original });
  assert.equal(schema.properties.resultQuote.enum[1], original.ending);
  const value = { verdict: 'passed', evidence: 'The supplied final state is a displayed clothing presentation rather than a separate task.', correction: '',
    goalKind: 'presentation', resultQuote: original.ending, humanRequestQuote: '' };
  validateLocalAiOutput(value, schema);
  assert.equal(normalizeDirectorStoryPremiseCheck(value, 'causality', { project, premise: original }).passed, true);
  assert.throws(() => normalizeDirectorStoryPremiseCheck({ ...value, humanRequestQuote: original.objective }, 'causality', { project, premise: original }), /actual human direction/);
  const exactLimit = { ...original, ending: 'A'.repeat(240) };
  assert.equal(directorStoryPremiseCheckSchema('causality', { premise: exactLimit }).properties.resultQuote.enum[1], exactLimit.ending);
  const tooLong = { ...original, ending: 'A'.repeat(241) }, unchanged = structuredClone(tooLong);
  assert.throws(() => directorStoryPremiseCheckSchema('causality', { premise: tooLong }), /Nothing will be truncated/);
  assert.deepEqual(tooLong, unchanged); assert.deepEqual(original, before);
  assert.equal(directorStoryPremiseCheckSchema('grounding', { premise: original }).properties.resultQuote, undefined);
});

test('native atmospheric and missing-placement failures reach causal QA with their full actual actions instead of inferred physical resolutions', () => {
  const project = fixture(), original = { title: 'A quiet arrangement', objective: 'Reveal hidden significance through deliberate gestures.',
    script: 'The dog noses a ball into a blue cloth pouch. It gazes toward a window and rests.',
    ending: 'The pouch containing the ball rests on a high shelf, showing the dog\'s resolve.' };
  const before = structuredClone({ project, original }), messages = directorStoryPremiseCheckMessages(project, original, 'causality');
  assert.deepEqual(JSON.parse(messages[1].content).premise, original);
  assert.match(messages[0].content, /cite the actual incompatible state, absent required development or unexplained transition/);
  assert.match(messages[0].content, /Every placement or transfer required by the ending must occur in the sequence/);
  assert.match(messages[0].content, /never infer an unwritten action to approve it/);
  assert.match(messages[0].content, /Independent environmental causes are allowed when supplied/);
  const failed = { verdict: 'needs-repair', evidence: 'The pouch receives the ball but is never placed on the high shelf; the ending requires an unexplained transfer.',
    correction: 'Show the pouch being placed on the shelf, or revise the invented ending to the actual reached state.', goalKind: 'unresolved', resultQuote: original.ending, humanRequestQuote: '' };
  assert.equal(normalizeDirectorStoryPremiseCheck(failed, 'causality', { project, premise: original }).passed, false);
  assert.deepEqual({ project, original }, before);
});

test('filmability admits ordinary fictional staging while essential tiny text and impossible visible proof remain explicit independent failures', () => {
  const project = fixture(), original = { title: 'The small note', objective: 'Enter the room named on the tiny folded paper.',
    script: 'The dog pushes open a newly introduced white folded paper. It reads a tiny room number, follows a matching tiny sign and enters that room.',
    ending: 'The dog has entered the correct room identified by the tiny number.' };
  const before = structuredClone({ project, original }), messages = directorStoryPremiseCheckMessages(project, original, 'filmability');
  assert.deepEqual(JSON.parse(messages[1].content).premise, original);
  assert.match(messages[0].content, /A close-up, environmental change, dialogue, visual presentation or quiet hold can serve the story/);
  assert.match(messages[0].content, /absent essential transition or ending evidence/);
  assert.match(messages[0].content, /concrete visual or audible staging within targetSeconds/);
  assert.match(messages[0].content, /absent essential transition or ending evidence/);
  assert.match(messages[0].content, /incompatible simultaneous actions/);
  assert.match(messages[0].content, /Judge essential story cues, allowing incidental decoration and atmosphere/);
  const failed = { verdict: 'needs-repair', evidence: 'The room choice can be understood only by reliably reading tiny numbers on both the paper and sign.',
    correction: 'Replace this invented letter-reading proof with a clearly distinguishable visible cue, preserving the requested goal.' };
  assert.equal(normalizeDirectorStoryPremiseCheck(failed, 'filmability').passed, false);
  assert.deepEqual({ project, original }, before);
});

test('focused checks retain complete human-authored functions even when unobserved and never silently supply a replacement', () => {
  const project = fixture();
  project.idea = 'The dog finds a treat in a newly sewn scarf pocket.';
  project.script = 'The pocket is invented for the story. Keep the visible green fabric and the dog silent.';
  const original = { ...premise(), objective: 'Find the treat in the requested scarf pocket.',
    script: 'The dog noses the requested scarf pocket open. It brings the treat onto the floor and rests beside it.',
    ending: 'The dog rests on the floor beside the treat, still wearing the green fabric.' };
  const before = structuredClone({ project, original });
  for (const criterion of directorStoryPremiseCheckCriteria) {
    const messages = directorStoryPremiseCheckMessages(project, original, criterion), request = JSON.parse(messages[1].content);
    assert.equal(request.authority.idea, project.idea); assert.equal(request.authority.suppliedScript, project.script);
    assert.deepEqual(request.premise, original);
    assert.match(messages[0].content, /human/);
  }
  assert.match(directorStoryPremiseCheckMessages(project, original, 'grounding')[0].content, /Preserve depicted identity, appearance and known surroundings/);
  const passed = normalizeDirectorStoryPremiseCheck({ verdict: 'passed', evidence: 'The separate scarf pocket is explicitly requested in the supplied human idea and script.', correction: '' }, 'grounding');
  assert.equal(passed.passed, true); assert.equal(passed.replacementPremise, undefined);
  assert.deepEqual({ project, original }, before);
});

test('malformed, oversized, contradictory or unknown focused verdicts cannot approve a premise', () => {
  const valid = { verdict: 'passed', evidence: 'The finite action is readable within the supplied duration.', correction: '' };
  const invalidValues = [
    { ...valid, passed: true }, { ...valid, replacementPremise: premise() }, { ...valid, verdict: true }, { ...valid, verdict: 'maybe' },
    { ...valid, evidence: '' }, { ...valid, evidence: 'A'.repeat(321) }, { ...valid, evidence: 'Invalid\u0000evidence' },
    { ...valid, evidence: '근거.' }, { ...valid, correction: 'Change the already passed premise.' },
    { ...valid, correction: 42 }, { ...valid, correction: 'A'.repeat(321) }, { ...valid, correction: 'Invalid\u0000correction' },
    { ...valid, verdict: 'needs-repair', correction: '' }, { ...valid, verdict: 'uncertain', correction: '수정.' },
  ];
  const missing = { ...valid }; delete missing.evidence; invalidValues.push(missing);
  for (const value of invalidValues) assert.throws(() => normalizeDirectorStoryPremiseCheck(value, 'filmability'), error => error.retryableOutput && error.statusCode === 422);
  assert.throws(() => directorStoryPremiseCheckSchema('other'), /known premise/);
  assert.throws(() => normalizeDirectorStoryPremiseCheck(valid, 'other'), /known premise/);
  assert.throws(() => directorStoryPremiseCheckMessages(fixture(), { title: 'Incomplete' }, 'grounding'), /complete premise/);
});
