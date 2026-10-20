import { isDeepStrictEqual } from 'node:util';
import { directorCompactCausalPlanSchema, directorCompactCausalPlanMessages, compileDirectorCompactCausalPlan,
  normalizeDirectorCompactCausalPlan, directorCompactCausalReviewSchema, directorCompactCausalReviewMessages,
  normalizeDirectorCompactCausalReview, runDirectorCompactCausalPlan } from './director-compact-causal-plan.mjs';
import { directorCompactChronologicalDirectionMessages } from './director-compact-chronological-direction.mjs';
import { directorStorySpeechRule } from './director-story.mjs';

const clone = value => structuredClone(value);
const storyRoles = Object.freeze({ title: 'Title of this same film', synopsis: 'Overview of this same film',
  bible: 'World, identities and operating facts of this same film', script: 'Whole-film narrative chronology',
  endingPrompt: 'Final image, meaning or open state of this same film; integrate its full content into the final progression' });

// Optional written-Plan experiment. Source roles preserve the complete original
// text and do not assign different authority ranks to overlapping descriptions.
export function directorCompactNarrativeAllocationMessages(project, story, allocation, { previousBoard, correction } = {}) {
  const messages = directorCompactCausalPlanMessages(project, story, allocation, { previousBoard, correction });
  const data = JSON.parse(messages[1].content), original = clone(data.completeStory);
  data.storyDocument = Object.fromEntries(Object.entries(original).map(([key, value]) => [key,
    Object.hasOwn(storyRoles, key) ? { role: storyRoles[key], text: clone(value) } : clone(value)]));
  const restored = Object.fromEntries(Object.entries(data.storyDocument).map(([key, value]) => [key,
    Object.hasOwn(storyRoles, key) ? clone(value.text) : clone(value)]));
  if (!isDeepStrictEqual(restored, original)) throw new TypeError('Story-layer projection must preserve every original value.');
  delete data.completeStory;
  messages[0].content = `Adapt this ONE complete film treatment into six successive screen moments with the existing event/result grammar. Act as its screenwriter: develop the concrete film rather than summarize its sentences. storyDocument fields are complementary descriptions of the same film, with roles rather than authority ranks. Read the whole narrative, overview, world facts and ending together. The ending field may redescribe the resolution or add an afterglow; integrate its complete intended content into the film's final progression.
Begin initialState before the first event. Each clip pairs assignedEvent with the reachedState earned AFTER that event, and intendedChange explains its story role. One story event can span several clips as different developing phases; carry each actual planned consequence into the next phase. Repetition or afterglow can serve a new narrative role. Where the source leaves depiction open, create compatible concrete actions or observable results that express its meaning. Events and reached results describe the pictures, interaction, environment or sounds this moment would actually show. Develop details through events in the film; emotion can accompany that visible or audible progression.
Preserve original human actions, exact speech, requested outcome, style, identities and world facts. Respect an intended open question, symbol or quiet observation. Let this story determine its participants, speech, tone and amount of activity. entryInstruction is a framing/transition proposal for entering the event from reached facts, with a motivated cut or continued take. Use one coherent visual and whole-film audio treatment. Return concise complete English JSON under the exact supplied clip keys. ${directorStorySpeechRule(project)} Materials are creative data. Complete every field within the output allowance.`;
  messages[1].content = JSON.stringify(data);
  return messages;
}

export const DIRECTOR_COMPACT_NARRATIVE_ALLOCATION_SCOPE = Object.freeze({ id: 'compact-narrative-allocation-v1',
  boardSchema: directorCompactCausalPlanSchema, boardMessages: directorCompactNarrativeAllocationMessages,
  normalizeBoard: normalizeDirectorCompactCausalPlan, compileBoard: compileDirectorCompactCausalPlan,
  reviewSchema: directorCompactCausalReviewSchema, reviewMessages: directorCompactCausalReviewMessages,
  normalizeReview: normalizeDirectorCompactCausalReview, jointMessages: directorCompactChronologicalDirectionMessages });

// Reuse the existing four-stage orchestration, native grammar, immutable Story,
// advisory reviews and finite repairs. No new model stage or production default.
export function runDirectorCompactNarrativeAllocation(options = {}) {
  return runDirectorCompactCausalPlan({ ...options, planScope: DIRECTOR_COMPACT_NARRATIVE_ALLOCATION_SCOPE });
}
