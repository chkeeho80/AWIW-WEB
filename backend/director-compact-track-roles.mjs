import { directorCompactWritingContractDirectionMessages, DIRECTOR_COMPACT_WRITING_CONTRACT_SCOPE } from './director-compact-writing-contract.mjs';
import { runDirectorCompactCausalPlan } from './director-compact-causal-plan.mjs';

const trackGuide = `Track roles: each window is one performance. visual describes visible action and progress; camera describes the audience viewpoint; sound describes audible ambience, effects, connected music or silence. dialogue[] contains actual words deliberately spoken or narrated to a listener. It is entirely optional and may be empty.
Story narration and shot briefs are cinematic material, not automatically a voice-over script. Inner experience can take a fitting form through image, action, environment or chosen speech. Preserve explicitly authored spoken lines verbatim in their original language, including requested narration, metaphor or dialogue about filmmaking. Choose other dialogue only when it contributes as an actual utterance. Intentional narration, figurative speech, quiet, nonhuman performances and open endings can fit the source.
Summarize fulfilledEvent and resultingState from the screen and audible changes actually written. Retain an unresolved situation when that is what the performance reaches. Planned targets provide comparison context, rather than evidence that an event has happened.`;

// Optional message-only experiment: all source data and native output contracts
// remain unchanged. No speech filtering, model calls or output rewriting here.
export function directorCompactTrackRolesDirectionMessages(project, story, plan, allocation) {
  const messages = directorCompactWritingContractDirectionMessages(project, story, plan, allocation);
  messages[0].content += `\n${trackGuide}`;
  return messages;
}
export const DIRECTOR_COMPACT_TRACK_ROLES_SCOPE = Object.freeze({ ...DIRECTOR_COMPACT_WRITING_CONTRACT_SCOPE,
  id: 'compact-track-roles-v1', jointMessages: directorCompactTrackRolesDirectionMessages });
export function runDirectorCompactTrackRoles(options = {}) {
  return runDirectorCompactCausalPlan({ ...options, planScope: DIRECTOR_COMPACT_TRACK_ROLES_SCOPE });
}
