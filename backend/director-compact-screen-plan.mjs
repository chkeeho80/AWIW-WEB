import { createHash } from 'node:crypto';
import { validateLocalAiOutput } from './local-ai-runtime.mjs';
import { directorCompactCausalPlanSchema, directorCompactCausalPlanMessages, compileDirectorCompactCausalPlan,
  directorCompactCausalReviewMessages,
  runDirectorCompactCausalPlan } from './director-compact-causal-plan.mjs';
import { directorCompactFilmDirectionMessages } from './director-compact-film-direction.mjs';
import { directorCompactEvidenceFacts, directorCompactSemanticReviewSchema, normalizeDirectorCompactSemanticReview } from './director-compact-plan.mjs';

const clone = value => structuredClone(value);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const DIRECTOR_COMPACT_SCREEN_PLAN_VERSION = 'compact-screen-events-v1';
const screenNames = { assignedEvent: 'screenAction', intendedChange: 'storyMeaning', reachedState: 'observableResult' };
function mappedBoard(value) {
  return { filmTreatment: value.filmTreatment, audioTreatment: value.audioTreatment, initialState: value.initialState,
    clips: Object.fromEntries(Object.entries(value.clips).map(([id, clip]) => {
      const { screenAction, storyMeaning, observableResult, ...rest } = clip;
      return [id, { ...clone(rest), assignedEvent: screenAction, intendedChange: storyMeaning, reachedState: observableResult }];
    })) };
}
export function directorCompactScreenPlanningContext(board) {
  return { origin: 'AI-authored Plan creative interpretation', creativeInterpretation: board.creativeInterpretation,
    rawInterpretationHash: hash(board.creativeInterpretation) };
}
export function directorCompactScreenPlanSchema(project, story, allocation) {
  const schema = clone(directorCompactCausalPlanSchema(project, story, allocation));
  schema.properties.creativeInterpretation = { type: 'string', maxLength: 600 }; schema.required.push('creativeInterpretation');
  for (const clip of Object.values(schema.properties.clips.properties)) {
    clip.properties = Object.fromEntries(Object.entries(clip.properties).map(([key, value]) => [screenNames[key] || key, value]));
    clip.required = clip.required.map(key => screenNames[key] || key);
  }
  return schema;
}
export function directorCompactScreenPlanMessages(project, story, allocation, options = {}) {
  const messages = directorCompactCausalPlanMessages(project, story, allocation, options);
  messages[0].content = `Write a screen-production plan for the fixed whole story. Each clip pairs screenAction, storyMeaning and observableResult. screenAction describes the visible or audible event; observableResult describes the evidence reached on screen after that event; storyMeaning explains what a viewer may infer from them. Express meaning through pictures, actions, environmental change, relationships or exact speech fitting this story. A character saying or feeling that they understood/chose something is not automatically the same as depicting its concrete consequence. Quiet observation, a symbol or an open question can be the intended screen result.\n
When the whole story is abstract, invent compatible concrete depiction details in the Plan. Preserve explicit source actions, people, exact dialogue and ending; distinguish invented depiction from facts actually stated by the original story. creativeInterpretation is a short optional explanation of HOW this Plan renders the abstract story, not a revised Story or new human instruction. An empty interpretation is valid. No story needs a mandatory participant, choice, sacrifice, dialogue, action count or genre. In the final clips, give the resolution and its afterglow coherent roles: a completed change can lead to its consequence or reflection. Intentional repetition and symbolic ambiguity are valid when they serve the source; resetting an unresolved action after the final image requires a meaningful transition.\n
${messages[0].content.replaceAll('assignedEvent', 'screenAction').replaceAll('reachedState', 'observableResult').replaceAll('intendedChange', 'storyMeaning')}`;
  return messages;
}
export function compileDirectorCompactScreenPlan(value, project, story, allocation) {
  validateLocalAiOutput(value, directorCompactScreenPlanSchema(project, story, allocation));
  return compileDirectorCompactCausalPlan(mappedBoard(value), project, story, allocation);
}
export function normalizeDirectorCompactScreenPlan(value, project, story, allocation) {
  compileDirectorCompactScreenPlan(value, project, story, allocation); return clone(value);
}
export function directorCompactScreenReviewSchema(project, story, board, allocation) {
  const schema = directorCompactSemanticReviewSchema(project, story, compileDirectorCompactScreenPlan(board, project, story, allocation), allocation, [],
    { planningContext: directorCompactScreenPlanningContext(board) });
  schema.properties.findings.items.properties.repair.properties.target.enum = ['plan', 'none']; return schema;
}
export function directorCompactScreenReviewMessages(project, story, board, allocation) {
  const messages = directorCompactCausalReviewMessages(project, story, mappedBoard(board), allocation);
  const data = JSON.parse(messages[1].content), context = directorCompactScreenPlanningContext(board);
  // Get the same app fact IDs as schema/normalizer, without duplicating the full
  // story or plan in a second source tree.
  const plan = compileDirectorCompactScreenPlan(board, project, story, allocation);
  const schemaContext = { planningContext: context };
  const complete = directorCompactScreenSemanticSources(project, story, plan, allocation, schemaContext);
  data.planningContext = complete.planningContext;
  for (const clip of data.causalSequence.clips) {
    clip.screenAction = clip.assignedEvent; clip.storyMeaning = clip.intendedChange; clip.observableResult = clip.reachedState;
    delete clip.assignedEvent; delete clip.intendedChange; delete clip.reachedState;
  }
  messages[0].content = `Compare each intended storyMeaning with the screenAction and observableResult that would let a viewer infer it. Look for actual depicted consequences, not merely three paraphrases of an abstract understanding, choice or emotion. Compatible invented depiction is allowed, while original human facts/actions/dialogue/ending retain priority. A deliberate open ending, question or symbol need not become a closed answer. Judge the actual intended experience; impose no genre or action/dialogue/participant quota. The separate planningContext is an AI-authored Plan interpretation, not original Story or human authority.\n${messages[0].content.replaceAll('assignedEvent', 'screenAction').replaceAll('reachedState', 'observableResult').replaceAll('intendedChange', 'storyMeaning')}`;
  messages[1].content = JSON.stringify(data); return messages;
}

function directorCompactScreenSemanticSources(project, story, plan, allocation, context) {
  return directorCompactEvidenceFacts(project, story, plan, allocation, [], context).sources;
}
export function normalizeDirectorCompactScreenReview(value, project, story, board, allocation) {
  validateLocalAiOutput(value, directorCompactScreenReviewSchema(project, story, board, allocation));
  return normalizeDirectorCompactSemanticReview(value, story, compileDirectorCompactScreenPlan(board, project, story, allocation), allocation, [], project,
    { planningContext: directorCompactScreenPlanningContext(board) });
}
export function directorCompactScreenJointMessages(project, story, plan, allocation, { planningContext } = {}) {
  const messages = directorCompactFilmDirectionMessages(project, story, plan, allocation), data = JSON.parse(messages[1].content);
  data.planningContext = { sourceLabel: 'AI-authored Plan creative interpretation, not original Story/human authority or observed media.', value: clone(planningContext) };
  messages[1].content = JSON.stringify(data);
  messages[0].content += '\nRender the Plan meaning with the actual directed screen action and audible/visible consequence. The separately supplied planningContext explains its proposed interpretation, while the original Story and human direction stay authoritative. Preserve a requested open outcome or symbol. Show concrete compatible depiction rather than substituting a declared feeling for every event; no speech, participant, sacrifice, genre or action quota is required.';
  return messages;
}
export const DIRECTOR_COMPACT_SCREEN_SCOPE = Object.freeze({ id: DIRECTOR_COMPACT_SCREEN_PLAN_VERSION,
  stages: { board: 'screen-board', review: 'screen-board-review', repair: 'screen-board-repair', rereview: 'screen-board-rereview' },
  boardSchema: directorCompactScreenPlanSchema, boardMessages: directorCompactScreenPlanMessages, normalizeBoard: normalizeDirectorCompactScreenPlan,
  compileBoard: compileDirectorCompactScreenPlan, reviewSchema: directorCompactScreenReviewSchema, reviewMessages: directorCompactScreenReviewMessages,
  normalizeReview: normalizeDirectorCompactScreenReview, jointMessages: directorCompactScreenJointMessages, planningContext: directorCompactScreenPlanningContext });

export async function runDirectorCompactScreenPlan(options = {}) {
  try { const result = await runDirectorCompactCausalPlan({ ...options, planScope: DIRECTOR_COMPACT_SCREEN_SCOPE });
    return { ...result, screenBoard: clone(result.causalBoard) }; }
  catch (error) { if (error.compactResult) error.compactResult.screenBoard = clone(error.compactResult.causalBoard); throw error; }
}
