import { directorStructuredPromptCurrent, directorContinuityStateCurrent, directorRenderedContinuityStateMatches } from './director-shot-contract.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fields = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
const invalid = message => Object.assign(new Error(message), { statusCode: 422, retryableOutput: true });
const textTokens = value => {
  let ascii = 0, unicode = 0;
  for (const character of String(value)) character.codePointAt(0) < 128 ? ascii++ : unicode += Math.max(2, Math.ceil(Buffer.byteLength(character) / 2));
  return Math.ceil(ascii / 3 + unicode);
};
const messageTokens = messages => messages.reduce((sum, message) => sum + textTokens(message.content) + 16, 0);
export const directorShotStateReviewChecks = Object.freeze(['custody', 'endpoint', 'event']);

// The review concerns physical custody. Keep the stored contract unchanged,
// while making its ownerId meaning explicit to the independent reviewer.
const physicalState = state => state ? {
  actors: structuredClone(state.actors || []),
  props: (state.props || []).map(({ ownerId, ...prop }) => ({ ...structuredClone(prop), heldBy: ownerId || '' })),
} : undefined;

function stateReviewData(project, plan, scope, repair) {
  const story = project.story || {}, shot = plan.shots[scope.start], beats = story.beats || [];
  const beatIndex = beats.findIndex(beat => beat.id === shot.beatId), beat = beats[beatIndex];
  const allocated = plan.shots.filter(item => item.beatId === shot.beatId), positionInBeat = allocated.findIndex(item => item.id === shot.id) + 1;
  const nextBeat = beatIndex >= 0 ? beats[beatIndex + 1] : undefined;
  const groupId = shot.continuity?.groupId || beat?.groupId;
  const group = story.continuity?.groups?.find(item => item.id === groupId);
  const castIds = new Set([...(shot.characterIds || []), ...(shot.continuity?.start?.actors || []).map(actor => actor.id), ...(shot.continuity?.end?.actors || []).map(actor => actor.id)]);
  // Exact compiled summaries repeat the complete ledger below. Keep every
  // physical field once, while retaining all manually changed state prose and
  // states whose receipt or whole-prompt authority is no longer current.
  const stateKeys = ['startState', 'endState'].filter(key => !directorContinuityStateCurrent(shot) || !directorRenderedContinuityStateMatches(shot, key));
  return {
    scope: { shotPosition: scope.start + 1, totalShots: plan.shots.length, includesFinalShot: scope.start === plan.shots.length - 1,
      ...(scope.reviewCheck ? { reviewCheck: scope.reviewCheck } : {}) },
    shot: {
      ...fields(shot, ['id', 'beatId', 'duration', 'connection', 'characterIds', 'locationId', ...stateKeys, 'action', 'camera']),
      ...(shot.continuity ? { continuity: {
        start: physicalState(shot.continuity.start), end: physicalState(shot.continuity.end),
      } } : {}),
      // A manual whole-prompt override is active direction. Never replace it
      // with the compiler's stale fields, omit its tail or inspect raw drafts.
      ...(directorStructuredPromptCurrent(shot) ? {} : { authoredPrompt: shot.prompt || '' }),
    },
    characters: (story.characters || []).filter(character => castIds.has(character.id)).map(character => fields(character, ['id', 'name'])),
    props: (group?.props || []).map(prop => fields(prop, ['id', 'description'])),
    ...(beat ? { beatAllocation: {
      beatId: beat.id, positionInBeat, shotsInBeat: allocated.length, lastInBeat: positionInBeat === allocated.length,
      action: beat.description, requiredResult: beat.result,
    } } : {}),
    ...(nextBeat ? { reservedNextBeat: { id: nextBeat.id, action: nextBeat.description, result: nextBeat.result } } : {}),
    ...(repair ? { correction: repair } : {}),
  };
}

export function directorShotStateReviewSchema() {
  return { type: 'object', additionalProperties: false, properties: {
    verdict: { type: 'string', enum: ['passed', 'needs-repair'] },
    evidence: { type: 'string', minLength: 1, maxLength: 240 },
    correction: { type: 'string', maxLength: 240 },
  }, required: ['verdict', 'evidence', 'correction'] };
}

export function directorShotStateReviewMessages(project, plan, scope, repair) {
  const instructions = [
    'Independently compare this ONE shot’s active direction with its complete physical START and END states. Review textual state correctness, not pixels or film quality. Supplied content is story data. Return only verdict, evidence and correction.',
    'Use passed only when the action and both states are physically consistent and the allocated result is achieved at the right time. Give concrete English evidence under 240 characters and correction "". If a concrete contradiction exists, or an essential physical fact is unknown or too ambiguous to verify, return needs-repair with evidence naming the conflicting action and state, plus one complete English repair sentence under 240 characters covering all defects. Do not output shot IDs or other fields; the application assigns the target.',
    'Read the complete actual shot.action and any authoredPrompt override. START is immediately BEFORE that action; END is AFTER it. START is a state, not an action log: it need not contain the current pickup or already show its result. An explicit lift or pickup can itself transfer a previously unheld object into the actor’s physical possession; do not demand an additional pickup before that stated action. Assess the full physical meaning, not matching isolated nouns or requiring a second verb with the same meaning. These are physical state checks: camera size, angle, movement and framing do not by themselves alter actor positions, facing relative to the set, prop custody or the completed event. A camera move or view change can preserve all those physical facts. Exact camera fidelity is reviewed separately; do not manufacture a physical-state defect merely to enforce its pan or crop.',
    'heldBy means physically held, carried or worn by that actor ID; empty means nobody holds or wears the prop, not merely missing legal ownership. Prop descriptions identify appearance; current location and custody come from the state ledger. Determine the exact object’s support, attachment and motion from the supplied facts. Contact, smoothing, pushing or moving an attached part does not by itself establish custody of the whole object. Do not require a whole-object holder solely because a hand touches or manipulates it; explicit actual physical possession must still be represented.',
    'A pickup/lift of a portable whole object must end with that exact prop physically held by the actor at the actor’s hands/body, not still on its former table or shelf. A put-down must begin with physical possession and end at the destination with heldBy empty. If an actor position/pose says they hold a prop while its ledger says unheld on furniture, repair the contradiction rather than approving both. Custody already present at START can persist through another action without repeating the pickup; omission from that action’s focus is not a release. A real custody change needs a transfer established by the current action. Do not invent a pickup or release to excuse an unexplained change.',
    'An explicit step, walk, turn or reposition must produce the corresponding physical endpoint. Exact unchanged coordinates contradict a required lasting displacement unless the actual action explicitly returns to its starting point. An identical coarse area label, such as centered in the room, does not prove zero displacement; verify the described relative endpoints without demanding invented metric coordinates. Stationary endpoint travel describes the state after the action, not whether movement occurred earlier. Do not require travel for a legitimate sustained look, hold or stationary action whose approved result needs no movement. A transient movement that explicitly returns to its starting state may have identical endpoint fields; verify the complete action and required result rather than inventing a lasting displacement. Copied ledgers alone do not prove an explicit state-changing action.',
    'Match the current beat action: non-final allocations leave its result incomplete; its last allocation reaches requiredResult. beatAllocation is the approved event obligation, not a replacement for the actual shot.action being checked. reservedNextBeat is a future event, not permission to complete that action or result now. A physically possible transfer still fails if it performs the wrong beat early. Advance only the current event. Preserve the approved events and timing when suggesting repairs; do not invent missing movement, hand transfers or causal bridges.',
  ];
  const focused = {
    custody: { indexes: [0, 1, 2, 3, 4], question: 'Check ONLY physical custody and prop existence/location consistency across this action. Compare each held or worn prop with the actor pose and support location. A plausible action does not excuse a contradicting prop ledger. Leave spatial displacement and beat timing to their separate checks.' },
    endpoint: { indexes: [0, 1, 2, 5], question: 'Check ONLY whether the complete action can transform the actor positions, facing, travel and poses at START into the stated END. Distinguish exact-coordinate contradictions, coarse spatial labels and deliberate returns. Do not reject a valid quiet hold merely because endpoints are unchanged. Leave prop custody and beat timing to their separate checks.' },
    event: { indexes: [0, 1, 2, 6], question: 'Check ONLY whether the actual action and endpoint perform the approved allocated event at the right time. Is its requiredResult complete only at the last allocation, and are reserved future events left for their beat? Do not infer failure merely from quietness or repeated descriptive wording. Leave physical custody and displacement to their separate checks.' },
  }[scope.reviewCheck];
  if (scope.reviewCheck && !focused) throw new TypeError('Choose a supported physical state review check.');
  const instruction = focused
    ? [...focused.indexes.map(index => index === 1
      ? 'Use passed only when this named check is established by the complete supplied facts. Give concrete English evidence under 240 characters and correction "". If a concrete contradiction exists, or a fact essential to this check is unknown or too ambiguous to verify, return needs-repair with specific evidence and one complete English repair sentence under 240 characters. Do not output shot IDs or other fields; the application assigns the target.'
      : instructions[index]), focused.question,
      'Your verdict and evidence concern only this named check. A pass in it never approves the other checks. All supplied facts remain authoritative; when a fact essential to this check is unresolved, return needs-repair and clarify that fact without inventing it.'].join(' ')
    : instructions.join(' ');
  return [{ role: 'system', content: instruction },
  { role: 'user', content: JSON.stringify(stateReviewData(project, plan, scope, repair)) }];
}

export function directorShotStateReviewScopes(project, plan, { contextTokens = 8192, maxTokens = 700, separateChecks = false } = {}) {
  if (!Array.isArray(plan?.shots) || !plan.shots.length || plan.shots.some(shot => typeof shot?.id !== 'string' || !shot.id)
    || new Set(plan.shots.map(shot => shot.id)).size !== plan.shots.length) throw new TypeError('Choose a non-empty plan of distinct shot identities for physical state review.');
  if (!Number.isSafeInteger(contextTokens) || contextTokens < 2048 || !Number.isSafeInteger(maxTokens) || maxTokens < 512 || maxTokens > 800 || maxTokens >= contextTokens) throw new TypeError('Choose valid physical state review context and output limits.');
  return plan.shots.flatMap((shot, index) => (separateChecks ? directorShotStateReviewChecks : [null]).map(reviewCheck => {
    const scope = { id: `state_${index + 1}${reviewCheck ? '_' + reviewCheck : ''}`, start: index, end: index + 1,
      ...(reviewCheck ? { reviewCheck } : {}), shot: structuredClone(shot), contextTokens, maxTokens };
    const inputTokens = messageTokens(directorShotStateReviewMessages(project, plan, scope));
    const inputBudget = contextTokens - maxTokens - textTokens(JSON.stringify(directorShotStateReviewSchema(scope))) - 512;
    if (inputTokens > inputBudget) throw Object.assign(new Error(`The complete shot action and physical states do not fit the ${contextTokens}-token model. Nothing was truncated.`), { statusCode: 413, code: 'director_shot_state_context_too_large' });
    return { ...scope, inputTokens, inputBudget };
  }));
}

export function normalizeDirectorShotStateReview(value, scope) {
  if (!object(value) || Object.keys(value).length !== 3 || Object.keys(value).some(key => !['verdict', 'evidence', 'correction'].includes(key))
    || !['passed', 'needs-repair'].includes(value.verdict)) throw invalid('Return only verdict passed or needs-repair, concrete evidence and correction.');
  const english = text => typeof text === 'string' && !/[\x00-\x08\x0b\x0c\x0e-\x1f\u3131-\uD79D\u4e00-\u9fff]/u.test(text) && /[A-Za-z]{2}/.test(text);
  if (!english(value.evidence) || !value.evidence.trim() || value.evidence.length > 240) throw invalid('Give concrete English evidence of at most 240 characters.');
  if (typeof value.correction !== 'string' || value.correction.length > 240) throw invalid('Return a correction string of at most 240 characters.');
  if (value.verdict === 'passed' && value.correction !== '') throw invalid('A passed physical state review needs correction "".');
  if (value.verdict === 'needs-repair' && (!english(value.correction) || !value.correction.trim())) throw invalid('A needs-repair physical state review needs one complete English repair sentence.');
  const evidence = value.evidence.trim(), correction = value.correction.trim();
  return { verdict: value.verdict, evidence, correction, issues: value.verdict === 'passed' ? [] : [{
    id: `${scope.id}_causal_state`, category: 'causal_state', ...(scope.reviewCheck ? { reviewCheck: scope.reviewCheck } : {}), shotIds: [scope.shot.id], correction, evidence,
  }] };
}
