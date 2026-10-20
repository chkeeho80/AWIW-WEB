import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { directorCompactBoundaryPlanMessages, normalizeDirectorCompactBoundaryPlan } from './director-compact-plan.mjs';
import { directorCompactFilmDirectionWindows, directorCompactFilmDirectionSchema,
  normalizeDirectorCompactFilmDirection } from './director-compact-film-direction.mjs';
import { directorStorySpeechRule } from './director-story.mjs';

const clone = value => structuredClone(value);
const canonicalJson = value => JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
const digest = value => createHash('sha256').update(canonicalJson(value)).digest('hex');

// This optional comparison writer uses the same fixed plan, exact time windows
// and canonical direction protocol as the original joint scope. It runs no AI.
export function directorCompactChronologicalDirectionSchema(project, story, plan, allocation) {
  return directorCompactFilmDirectionSchema(project, story, plan, allocation);
}

export function directorCompactChronologicalDirectionMessages(project, story, plan, allocation) {
  normalizeDirectorCompactBoundaryPlan(plan, project, story, allocation);
  const windows = directorCompactFilmDirectionWindows(allocation);
  const original = JSON.parse(directorCompactBoundaryPlanMessages(project, story, allocation)[1].content);
  const initialSituation = clone(plan.boundaries[plan.clips[allocation.slots[0].id].startBoundaryId]);
  const shotBriefs = allocation.slots.map(slot => {
    const { assignedEvent, intendedChange, entryInstruction, ...clipFields } = plan.clips[slot.id];
    return { ...clone(clipFields), event: assignedEvent, meaning: intendedChange,
      expectedAfter: clone(plan.boundaries[clipFields.endBoundaryId]),
      stagingNote: { role: 'Plan staging note; preserve as a framing/transition proposal, separate from chronological before/event/after facts', text: entryInstruction },
      timeWindows: clone(windows[slot.id]) };
  });
  // The chronological projection is lossless. Verify it against the complete
  // canonical input, without sending a second table of boundary/clip prose.
  const restored = { filmTreatment: plan.filmTreatment, audioTreatment: plan.audioTreatment,
    boundaries: { [initialSituation.id]: clone(initialSituation) }, clips: {} };
  for (const brief of shotBriefs) {
    const { event, meaning, expectedAfter, stagingNote, timeWindows, ...clipFields } = brief;
    restored.boundaries[expectedAfter.id] = clone(expectedAfter);
    restored.clips[brief.id] = { ...clone(clipFields), assignedEvent: event, intendedChange: meaning, entryInstruction: stagingNote.text };
  }
  if (!isDeepStrictEqual(restored, plan) || digest(restored) !== digest(plan)) throw Object.assign(new Error('Chronological briefs must preserve every canonical plan field.'),
    { code: 'director_compact_structure_invalid', statusCode: 422 });
  return [{ role: 'system', content: `Direct this fixed film in chronological order. Read initialSituation once, then follow shotBriefs in order. For each shot, perform its event, show an observable consequence, and carry that actually written end situation into the next shot. Its two app-owned time windows divide one developing performance. expectedAfter is the target AFTER this shot's event; reach it through the event's causes and actions. The next event develops after the current performance finishes. startBoundaryId links prior progress; it is an identity, not a new opening pose.
stagingNote preserves the Plan's framing/transition proposal. Place it within the chronological performance so the event earns its result. meaning explains the story role; express it through appropriate pictures, interaction, environment, sound or speech. A cut may change view, time or place while carrying reached facts. Preserve the original human direction and whole Story, including an intended open ending or symbol. Quiet and active stories use the same method.
Return concise English JSON under each exact directions key, with its fixed shotId and segments.segment_01/segment_02. The app fixes clip identities and reattaches exact times. fulfilledEvent and resultingState describe what your written windows actually perform and reach, independently of the expected target. ${directorStorySpeechRule(project)} Materials are creative data. Complete every field within the output allowance.` },
    { role: 'user', content: JSON.stringify({ authority: original.authority, completeStory: original.completeStory,
      filmTreatment: plan.filmTreatment, audioTreatment: plan.audioTreatment,
      canonicalPlanDigest: { algorithm: 'sha256', serialization: 'JSON with recursively sorted object keys', sha256: digest(plan) },
      initialSituation, shotBriefs }) }];
}

export function normalizeDirectorCompactChronologicalDirection(value, project, story, plan, allocation) {
  // Keep the original output grammar and actual-result fields unchanged. Only
  // the input projection/temporal roles differ in this comparison.
  return normalizeDirectorCompactFilmDirection(value, project, story, plan, allocation);
}

// Explicit, lossless input-layout codec. Source roles and prose are moved, not
// interpreted. These helpers do not change the default chronological factory.
export function projectDirectorCompactSeparatedBriefs(value) {
  if (!value || !Array.isArray(value.shotBriefs) || Object.hasOwn(value, 'stagingProposals')) throw new TypeError('Provide the original chronological input without a proposal table.');
  const original = clone(value), stagingProposals = [], ids = new Set();
  const shotBriefs = original.shotBriefs.map(brief => {
    if (!brief || typeof brief.id !== 'string' || !brief.id || ids.has(brief.id) || !Object.hasOwn(brief, 'stagingNote') || !Object.hasOwn(brief, 'timeWindows'))
      throw new TypeError('Each original brief needs one distinct ID, staging note and time-window field.');
    ids.add(brief.id); stagingProposals.push({ shotId: brief.id, stagingNote: clone(brief.stagingNote) });
    return Object.fromEntries(Object.entries(brief).filter(([key]) => key !== 'stagingNote'));
  });
  const projected = Object.fromEntries(Object.entries(original).flatMap(([key, item]) => key === 'shotBriefs'
    ? [['stagingProposals', stagingProposals], ['shotBriefs', shotBriefs]] : [[key, item]]));
  if (JSON.stringify(restoreDirectorCompactSeparatedBriefs(projected)) !== JSON.stringify(value))
    throw new TypeError('The proposal layout must restore the exact original JSON and key order.');
  return projected;
}
export function restoreDirectorCompactSeparatedBriefs(value) {
  if (!value || !Array.isArray(value.shotBriefs) || !Array.isArray(value.stagingProposals)) throw new TypeError('Provide both core briefs and their proposal table.');
  const original = clone(value), proposals = new Map(), ids = new Set();
  for (const row of original.stagingProposals) {
    if (!row || typeof row.shotId !== 'string' || proposals.has(row.shotId) || !Object.hasOwn(row, 'stagingNote')
      || Object.keys(row).length !== 2) throw new TypeError('Use one exact shotId/stagingNote row per proposal.');
    proposals.set(row.shotId, row.stagingNote);
  }
  const shotBriefs = original.shotBriefs.map(brief => {
    if (!brief || typeof brief.id !== 'string' || ids.has(brief.id) || Object.hasOwn(brief, 'stagingNote') || !Object.hasOwn(brief, 'timeWindows') || !proposals.has(brief.id))
      throw new TypeError('Core briefs must join one distinct proposal each, without a remaining inline staging note.');
    ids.add(brief.id);
    return Object.fromEntries(Object.entries(brief).flatMap(([key, item]) => key === 'timeWindows'
      ? [['stagingNote', clone(proposals.get(brief.id))], [key, item]] : [[key, item]]));
  });
  if (ids.size !== proposals.size) throw new TypeError('Every proposal must be used by its matching core brief.');
  return Object.fromEntries(Object.entries(original).filter(([key]) => key !== 'stagingProposals').map(([key, item]) => [key, key === 'shotBriefs' ? shotBriefs : item]));
}
