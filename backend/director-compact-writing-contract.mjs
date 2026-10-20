import { directorCompactNarrativeAllocationMessages, DIRECTOR_COMPACT_NARRATIVE_ALLOCATION_SCOPE } from './director-compact-narrative-allocation.mjs';
import { directorCompactChronologicalDirectionMessages } from './director-compact-chronological-direction.mjs';
import { runDirectorCompactCausalPlan } from './director-compact-causal-plan.mjs';

const boardGuide = `Writing guide for the existing fields (aim = soft character target; cap = unchanged schema maximum):
filmTreatment: this film's visual directing approach, such as light, color, texture or framing; aim 180, cap 500.
audioTreatment: how sound connects across the whole film through its final moments; quiet, natural sound or an empty value can fit; aim 160, cap 300.
initialState: the situation before the first event; aim 180, cap 500.
clip.title: a short scene name; aim 40, cap 100.
assignedEvent: the action or event actually visible or audible in this clip; aim 240, cap 500.
intendedChange: the story role of that event and its consequence; aim 140, cap 300.
reachedState: the situation actually changed after that action; aim 220, cap 500.
entryInstruction: framing or transition from existing progress into this action; aim 150, cap 300.`;
const directionGuide = `Writing guide for the existing fields (aim = soft character target; cap = unchanged schema maximum):
visual: concrete progress of this window's action, interaction or environment; aim 220, cap 360.
camera: viewpoint, framing or camera movement; aim 90, cap 140.
sound: what is audible in this window and how the existing film audio continues; aim 90, cap 140.
dialogue.delivery: how the words are delivered; aim 50, cap 100.
dialogue.text: exact spoken words in the selected language, preserving authored speech in its original language; no soft target, unchanged cap 240.
fulfilledEvent: the event performed by the windows you actually wrote; aim 160, cap 220.
resultingState: the facts reached by the last window you actually wrote; aim 240, cap 360.
Describe these written results from the performed action and its consequence, independently of the planned target.`;
const commonGuide = `Use one or two short, complete sentences where a prose field calls for them. These aims guide invented explanation, not source editing: a field may exceed its soft target within its unchanged hard cap to preserve meaning. Exact authored spoken words remain verbatim, without compression or paraphrase for a soft target. Let the original story determine its style, participants, genre, speech, amount of action and whether its ending remains open. These field roles request neither a compulsory score nor a particular story form.`;

// New experimental message scopes only. User JSON, raw outputs, grammar and
// normalization remain the existing narrative/chronological contracts.
export function directorCompactWritingContractAllocationMessages(project, story, allocation, options = {}) {
  const messages = directorCompactNarrativeAllocationMessages(project, story, allocation, options);
  messages[0].content += `\n${boardGuide}\n${commonGuide}`;
  return messages;
}
export function directorCompactWritingContractDirectionMessages(project, story, plan, allocation) {
  const messages = directorCompactChronologicalDirectionMessages(project, story, plan, allocation);
  messages[0].content += `\n${directionGuide}\n${commonGuide}`;
  return messages;
}
export const DIRECTOR_COMPACT_WRITING_CONTRACT_SCOPE = Object.freeze({ ...DIRECTOR_COMPACT_NARRATIVE_ALLOCATION_SCOPE,
  id: 'compact-writing-contract-v1', boardMessages: directorCompactWritingContractAllocationMessages,
  jointMessages: directorCompactWritingContractDirectionMessages });
export function runDirectorCompactWritingContract(options = {}) {
  return runDirectorCompactCausalPlan({ ...options, planScope: DIRECTOR_COMPACT_WRITING_CONTRACT_SCOPE });
}
