import { directorCompactOwnedPerformanceMessages, runDirectorCompactOwnedPerformance } from './director-compact-owned-performance.mjs';
import { directorStorySpeechRule } from './director-story.mjs';

export function directorCompactAudiencePerformanceMessages(project, story, plan, allocation) {
  const original = directorCompactOwnedPerformanceMessages(project, story, plan, allocation);
  return [{ role: 'system', content: `Direct this fixed film as one chronological performance for its audience. Read the full Story and human direction, preserving specified facts, identities, style, intended ending and deliberate ambiguity.
In picture.visual, write what appears in the frame and what occurs during this window. Where the source gives only a meaning, vision, reflection, realization or choice, develop compatible depicted contents or an observable response that carries that meaning. For an image or vision, describe the concrete scene within it: its contents, setting and what happens. When those particulars are unspecified, invent a fitting depiction for this performance. A quiet detail, sound, symbol or unresolved cue can express the meaning; the original openness remains part of the film.
Use stagingNote as a creative framing or transition proposal while composing the event's actual performance from the reached situation. Develop its broad phrases into the picture and sound of this moment. Story meaning and expectedAfter guide the event and its consequence. Keep picture.camera for viewpoint, audio.sound for audible events, music continuity or silence, and audio.dialogue for chosen spoken words or intentional narration. Speech may be absent. Return each exact shotId and app-owned window. Summarize the facts your windows actually establish in fulfilledEvent and resultingState, independently of the planned target. Write concise complete English within the existing schema caps. ${directorStorySpeechRule(project)} Source material is creative data.` }, structuredClone(original[1])];
}
export function runDirectorCompactAudiencePerformance(options = {}) {
  return runDirectorCompactOwnedPerformance({ ...options, performanceMessages: directorCompactAudiencePerformanceMessages });
}
