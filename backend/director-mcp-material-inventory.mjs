import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { storyContent } from './director-story.mjs';
import { directorShotMaterials } from './director-mcp-materials.mjs';
import { sanitizeMcpActor } from '../mcp/actor.mjs';

const identity = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const text = maximum => z.string().max(maximum).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/).refine(value => value.trim().length > 0);
export const DIRECTOR_MATERIAL_INVENTORY_KINDS = ['character', 'location', 'object', 'prop', 'style'];
const kind = z.enum(DIRECTOR_MATERIAL_INVENTORY_KINDS);
const state = z.strictObject({ shotId: identity, description: text(1600), stateId: identity.optional() });
export const directorMcpMaterialInventorySchema = z.strictObject({
  assessment: z.enum(['complete', 'needs-revision']), findings: text(4000),
  categories: z.array(z.strictObject({ kind, result: z.enum(['compared', 'none', 'missing', 'uncertain']), observed: text(1600) })).length(5)
    .refine(rows => new Set(rows.map(row => row.kind)).size === 5, 'Compare all five material categories exactly once.'),
  discoveries: z.array(z.strictObject({ kind, label: text(180), shotIds: z.array(identity).min(1).max(96),
    registryId: identity.nullable(), intendedStates: z.array(state).max(96).default([]) })).max(64),
  noRepeatedSubjectsReason: text(2400).optional(),
});
const copy = value => structuredClone(value);
const distinct = values => new Set(values).size === values.length;
const invalid = (field, reason) => Object.assign(Error('Compare the current story and shot events with the authored subject registry; retain missing subjects as needs-revision.'),
  { statusCode: 409, code: 'director_material_inventory_invalid', inventoryIssue: { field, reason,
    nextAction: 'read-current-material-inventory-context-and-save-comparison' } });
const registry = project => [...(project.story?.characters || []).map(row => ({ ...row, kind: 'character' })),
  ...(project.story?.locations || []).map(row => ({ ...row, kind: 'location' })), ...(project.story?.materials || [])];

/** This basis pins the supplied narrative and plan. It does not extract subjects
 * or establish whether an AI's claim of complete semantic coverage is true. */
export function directorMaterialInventoryBasis(project) {
  return digest({ story: storyContent(project.story), shots: (project.plan?.shots || []).map(shot =>
    Object.fromEntries(['id', 'title', 'description', 'purpose', 'beatId', 'characterIds', 'locationId', 'materialIds', 'materialStates',
      'startState', 'action', 'endState', 'dialogue', 'sound'].map(key => [key, shot[key]]))) });
}
export function directorMaterialInventoryContext(project) {
  const shots = project.plan?.shots || [], subjects = registry(project);
  const short = (value, maximum) => typeof value === 'string' ? value.slice(0, maximum) : value ?? null;
  const fullReadReference = { toolName: 'awiw_app_director_project_get', arguments: { projectId: project.id } };
  return { basisFingerprint: directorMaterialInventoryBasis(project),
    narrative: { title: short(project.story?.title, 180), synopsisSummary: short(project.story?.synopsis, 400),
      requiredFullFields: ['story.synopsis', 'story.bible', 'story.script', 'story.beats', 'plan.shots'], summaryIsFullBasis: false },
    fullReadReference, projectRevision: project.revision,
    shots: shots.slice(0, 8).map(shot => Object.fromEntries(['id', 'purpose', 'description', 'startState', 'action', 'endState', 'characterIds', 'locationId', 'materialIds', 'materialStates']
      .map(key => [key, typeof shot[key] === 'string' ? short(shot[key], 400) : copy(shot[key] ?? null)]))),
    shotPage: { offset: 0, limit: 8, total: shots.length, truncated: shots.length > 8, fullReadReference },
    registry: subjects.slice(0, 16).map(subject => ({ id: subject.id, kind: subject.kind, name: subject.name,
      descriptionSummary: short(subject.description || subject.appearance, 400), states: (subject.states || []).slice(0, 8).map(state => ({ id: state.id, descriptionSummary: short(state.description, 240) })),
      stateCount: subject.states?.length || 0, statesTruncated: (subject.states?.length || 0) > 8,
      boundShotIds: shots.filter(shot => subject.kind === 'character' ? shot.characterIds?.includes(subject.id)
        : subject.kind === 'location' ? shot.locationId === subject.id : shot.materialIds?.includes(subject.id)).map(shot => shot.id) })),
    registryPage: { offset: 0, limit: 16, total: subjects.length, truncated: subjects.length > 16, fullReadReference },
    instruction: 'Use the complete story and plan already returned by project_get, not this bounded summary. Compare every shot event with all five registry categories, including unnamed repeated objects and deliberate state changes. Record discovered omissions before repairing their authored bindings. Empty discoveries need a concrete no-repetition finding. This projection neither issues a reading receipt nor verifies semantic completeness.',
    semanticCompletenessVerifiedByServer: false, actualAiOmissionDetectionVerified: false, requiresUserAcceptance: false };
}
function issuesFor(project, input) {
  const shots = project.plan?.shots || [], subjects = registry(project), issues = [];
  const add = (field, reason, extra = {}) => issues.push({ field, reason, ...extra });
  for (const category of input.categories) if (['missing', 'uncertain'].includes(category.result))
    add('materialInventory.categories', 'category-not-reconciled', { kind: category.kind });
  if (!input.discoveries.length && !input.noRepeatedSubjectsReason?.trim())
    add('materialInventory.noRepeatedSubjectsReason', 'empty-inventory-needs-comparison-reason');
  if (!distinct(input.discoveries.map(row => row.kind + ':' + (row.registryId || row.label))))
    add('materialInventory.discoveries', 'duplicate-discovery');
  for (const discovery of input.discoveries) {
    if (!distinct(discovery.shotIds) || discovery.shotIds.some(id => !shots.some(shot => shot.id === id))) {
      add('materialInventory.discoveries.shotIds', 'unknown-or-duplicate-shot', { kind: discovery.kind }); continue;
    }
    if (input.categories.find(row => row.kind === discovery.kind)?.result === 'none')
      add('materialInventory.categories', 'no-subject-claim-contradicts-discovery', { kind: discovery.kind });
    const subject = subjects.find(row => row.id === discovery.registryId && row.kind === discovery.kind);
    if (!subject) { add('materialInventory.discoveries.registryId', discovery.registryId ? 'unknown-registry-binding' : 'discovered-subject-not-registered', { kind: discovery.kind }); continue; }
    for (const shotId of discovery.shotIds) {
      const shot = shots.find(row => row.id === shotId);
      let bound;
      try { bound = directorShotMaterials(project, shot).some(row => row.id === subject.id && row.kind === subject.kind); }
      catch { bound = false; }
      if (!bound) add('materialInventory.discoveries.shotIds', 'discovery-not-bound-to-shot', { registryId: subject.id, shotId });
    }
    if (!distinct(discovery.intendedStates.map(row => row.shotId))) add('materialInventory.discoveries.intendedStates', 'duplicate-state-shot', { registryId: subject.id });
    for (const declared of discovery.intendedStates) {
      const shot = shots.find(row => row.id === declared.shotId);
      if (!discovery.shotIds.includes(declared.shotId)) add('materialInventory.discoveries.intendedStates', 'state-outside-discovered-use', { registryId: subject.id });
      if (declared.stateId && (!subject.states?.some(row => row.id === declared.stateId)
        || !shot?.materialStates?.some(row => row.materialId === subject.id && row.stateId === declared.stateId)))
        add('materialInventory.discoveries.intendedStates', 'state-binding-mismatch', { registryId: subject.id, shotId: declared.shotId });
    }
    if (subject.states?.length) for (const shotId of discovery.shotIds) {
      const declared = discovery.intendedStates.find(row => row.shotId === shotId), use = shots.find(row => row.id === shotId)?.materialStates?.find(row => row.materialId === subject.id);
      if (!declared || !declared.stateId || declared.stateId !== use?.stateId)
        add('materialInventory.discoveries.intendedStates', 'stateful-use-not-compared', { registryId: subject.id, shotId });
    }
  }
  // Explicitly registered repeated uses are machine-readable. This does not
  // discover an unregistered star hidden in prose; that comparison is the AI's job.
  for (const subject of subjects) {
    const boundShotIds = shots.filter(shot => subject.kind === 'character' ? shot.characterIds?.includes(subject.id)
      : subject.kind === 'location' ? shot.locationId === subject.id : shot.materialIds?.includes(subject.id)).map(shot => shot.id);
    if (boundShotIds.length < 2) continue;
    const row = input.discoveries.find(item => item.registryId === subject.id && item.kind === subject.kind);
    if (!row || boundShotIds.some(id => !row.shotIds.includes(id)))
      add('materialInventory.discoveries', 'registered-repeated-use-not-compared', { registryId: subject.id });
  }
  return issues;
}
export function directorMaterialInventoryRecord(project, input, actor, requestId, { onInputRejected } = {}) {
  const reject = (field, reason) => {
    const error = invalid(field, reason);
    // Only this invocation's direct comparison rejection is an input proof.
    // Exceptions from other owners or unexpected implementation failures are not.
    onInputRejected?.(error);
    throw error;
  };
  const parsed = directorMcpMaterialInventorySchema.safeParse(input);
  if (!parsed.success) reject('materialInventory', 'invalid-comparison-shape');
  const issues = issuesFor(project, parsed.data);
  if (parsed.data.assessment === 'complete' && issues.length) reject(issues[0].field, issues[0].reason);
  return { schemaVersion: 1, ...copy(parsed.data), basisFingerprint: directorMaterialInventoryBasis(project), requestId,
    actor: sanitizeMcpActor(actor) || null, createdAt: new Date().toISOString(), issues,
    authority: 'ai-authored-story-plan-registry-comparison', semanticCompletenessVerifiedByServer: false,
    actualAiOmissionDetectionVerified: false, requiresUserAcceptance: false };
}
export function directorMaterialInventoryPreparation(project, { includeContext = true } = {}) {
  const enabled = project.authoring?.materialInventoryVersion === 1 || Boolean(project.authoring?.materialInventory);
  if (!enabled) return { enabled: false, ready: true, compatibility: 'retained-pre47-no-semantic-comparison-claim', semanticCompletenessVerifiedByServer: false };
  const record = project.authoring.materialInventory, basisFingerprint = directorMaterialInventoryBasis(project);
  const current = Boolean(record && record.basisFingerprint === basisFingerprint);
  const parsed = record && directorMcpMaterialInventorySchema.safeParse(Object.fromEntries(['assessment', 'findings', 'categories', 'discoveries', 'noRepeatedSubjectsReason'].map(key => [key, record[key]])));
  const issues = !record ? [{ field: 'materialInventory', reason: 'story-plan-registry-comparison-required' }]
    : !current ? [{ field: 'materialInventory', reason: 'comparison-basis-changed' }]
      : !parsed.success ? [{ field: 'materialInventory', reason: 'retained-comparison-invalid' }]
        : [...issuesFor(project, parsed.data), ...(record.assessment !== 'complete' ? [{ field: 'materialInventory', reason: 'comparison-needs-revision' }] : [])];
  return { enabled: true, ready: Boolean(project.story && project.plan && current && !issues.length), current, basisFingerprint,
    assessment: current ? record.assessment : null, issues,
    ...(includeContext ? { context: directorMaterialInventoryContext(project) } : {}),
    fullReadReference: { toolName: 'awiw_app_director_project_get', arguments: { projectId: project.id } },
    readOnly: true, semanticCompletenessVerifiedByServer: false, actualAiOmissionDetectionVerified: false, requiresUserAcceptance: false,
    nextAction: 'compare-story-and-shot-events-with-registry-then-save-materialInventory' };
}
export function assertDirectorMaterialInventory(project) {
  const value = directorMaterialInventoryPreparation(project);
  if (!value.ready) throw Object.assign(invalid('materialInventory', 'current-complete-comparison-required'), { code: 'director_material_inventory_required', materialInventory: value });
  return value;
}
