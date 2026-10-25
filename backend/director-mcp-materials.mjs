import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { sanitizeMcpActor } from '../mcp/actor.mjs';

const identity = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const text = max => z.string().max(max).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/);
const ids = z.array(identity).max(9);
const copy = value => structuredClone(value);
const distinct = values => new Set(values).size === values.length;
const fail = (message, code = 'director_material_preparation_required', field = 'story.materials') => Object.assign(Error(message), {
  statusCode: 409, code, materialIssue: { field, nextAction: 'Read materialPreparation; prepare and inspect the exact missing images, then save the authored bindings before generation.' },
});
export const directorMaterialReferencePolicyFields = {
  referencePolicy: z.enum(['required', 'not-required']).optional(), referenceReason: text(1600).optional(),
};
export const directorMcpMaterialSchema = z.strictObject({
  id: identity, kind: z.enum(['object', 'prop', 'style']), name: text(180).min(1), description: text(2400).min(1),
  stableTraits: z.array(text(400).min(1)).max(16).default([]), scope: z.enum(['shared', 'shot']),
  referenceIds: ids.default([]), ...directorMaterialReferencePolicyFields,
  states: z.array(z.strictObject({ id: identity, description: text(1600).min(1), referenceIds: ids.default([]) })).max(16).default([]),
});
export const directorMcpMaterialStateUseSchema = z.strictObject({ materialId: identity, stateId: identity });
export const directorMcpReferenceCheckSchema = z.strictObject({
  referenceId: identity, sourceRevision: z.string().regex(/^[a-f0-9]{64}$/), evidenceId: z.uuid(),
  partIndices: z.array(z.number().int().min(0).max(2047)).min(1).max(16),
  assessment: z.enum(['pass', 'fail', 'uncertain']), observed: text(4000).min(1),
});
function assertReferences(project, values, field) {
  if (!Array.isArray(values) || !distinct(values) || values.some(id => !(project.references || []).some(row => row.id === id)))
    throw fail('Use distinct reference identities already registered in this work.', 'director_material_binding_invalid', field);
}
function assertPolicy(entity) {
  if (entity.referencePolicy === 'not-required' && !entity.referenceReason?.trim())
    throw fail('Explain why this material needs no visual reference.', 'director_material_binding_invalid', 'referenceReason');
}
const policy = entity => ({ referencePolicy: entity.referencePolicy ?? 'required',
  ...(entity.referenceReason ? { referenceReason: entity.referenceReason } : {}) });

/** Extend only authored external stories; never use the legacy generated-material store. */
export function applyDirectorAuthoredStoryMaterials(project, normalized, authored) {
  if (authored.materials !== undefined) {
    const materials = z.array(directorMcpMaterialSchema).max(32).parse(authored.materials);
    if (!distinct([...normalized.characters, ...normalized.locations, ...materials].map(row => row.id)))
      throw fail('Use distinct character, location and material identities.', 'director_material_binding_invalid');
    for (const material of materials) {
      assertPolicy(material); assertReferences(project, material.referenceIds, 'story.materials.referenceIds');
      if (!distinct(material.states.map(state => state.id))) throw fail('Keep distinct states of the same material.', 'director_material_binding_invalid');
      for (const state of material.states) assertReferences(project, state.referenceIds, 'story.materials.states.referenceIds');
    }
    normalized.materials = materials;
  }
  for (const kind of ['characters', 'locations']) normalized[kind] = normalized[kind].map(entity => {
    const original = authored[kind].find(item => item.id === entity.id);
    if (original.referencePolicy === undefined && original.referenceReason === undefined) return entity;
    assertPolicy(original);
    return { ...entity, ...(original.referencePolicy === undefined ? {} : { referencePolicy: original.referencePolicy }),
      ...(original.referenceReason === undefined ? {} : { referenceReason: original.referenceReason }) };
  });
  return normalized;
}
export function applyDirectorAuthoredPlanMaterials(project, normalized, authored) {
  const known = project.story?.materials || [];
  normalized.shots = normalized.shots.map(shot => {
    const original = authored.shots.find(row => row.id === shot.id), selected = original.materialIds || [], states = original.materialStates || [];
    if (!distinct(selected) || selected.some(id => !known.some(row => row.id === id)))
      throw fail('Use distinct materials defined in this story.', 'director_material_binding_invalid', 'plan.shots.materialIds');
    if (!distinct(states.map(row => row.materialId)) || states.some(row => !selected.includes(row.materialId)
      || !known.find(item => item.id === row.materialId)?.states.some(state => state.id === row.stateId)))
      throw fail('Choose a known state of the same selected material.', 'director_material_binding_invalid', 'plan.shots.materialStates');
    if (selected.some(id => known.find(row => row.id === id).states.length && !states.some(row => row.materialId === id)))
      throw fail('Select the intended state of each stateful material in this shot.', 'director_material_binding_invalid', 'plan.shots.materialStates');
    return { ...shot, ...(original.purpose === undefined ? {} : { purpose: original.purpose }),
      ...(original.materialIds === undefined ? {} : { materialIds: copy(selected) }),
      ...(original.materialStates === undefined ? {} : { materialStates: copy(states) }) };
  });
  for (const material of known) if (normalized.shots.filter(shot => shot.materialIds?.includes(material.id)).length > 1 && material.scope !== 'shared')
    throw fail('A material used across shots belongs to the shared basis.', 'director_material_binding_invalid', 'story.materials.scope');
  return normalized;
}

/** The AI compares these concrete subjects; a cut does not reset object identity. */
export function directorShotMaterials(project, shot) {
  if (!shot) return [];
  const entries = [];
  for (const id of shot.characterIds || []) {
    const entity = project.story?.characters?.find(row => row.id === id);
    if (entity) entries.push({ kind: 'character', id, name: entity.name, description: entity.appearance,
      stableTraits: [entity.appearance], referenceIds: copy(entity.referenceIds || []), identityReferenceIds: copy(entity.referenceIds || []), ...policy(entity) });
  }
  const place = project.story?.locations?.find(row => row.id === shot.locationId);
  if (place) entries.push({ kind: 'location', id: place.id, name: place.name, description: place.description,
    stableTraits: [place.description], referenceIds: copy(place.referenceIds || []), identityReferenceIds: copy(place.referenceIds || []), ...policy(place) });
  for (const id of shot.materialIds || []) {
    const entity = project.story?.materials?.find(row => row.id === id);
    if (!entity) throw fail('A shot material no longer belongs to its story.', 'director_material_binding_invalid', 'plan.shots.materialIds');
    const use = shot.materialStates?.find(row => row.materialId === id);
    const state = use ? entity.states.find(row => row.id === use.stateId) : null;
    if (use && !state || entity.states.length && !use)
      throw fail('A stateful material needs an explicit current state of the same story identity.', 'director_material_binding_invalid', 'plan.shots.materialStates');
    entries.push({ kind: entity.kind, id, name: entity.name, description: entity.description, stableTraits: copy(entity.stableTraits), scope: entity.scope,
      referenceIds: [...new Set([...(entity.referenceIds || []), ...(state?.referenceIds || [])])],
      identityReferenceIds: copy(entity.referenceIds || []), stateReferenceIds: copy(state?.referenceIds || []),
      ...(state ? { stateId: state.id, stateDescription: state.description } : {}), ...policy(entity) });
  }
  return entries;
}
export function directorReferenceCriteriaFingerprint(project, referenceId) {
  const subjects = (project.plan?.shots || []).flatMap(shot => {
    const materialSubjects = directorShotMaterials(project, shot).filter(subject => subject.referenceIds.includes(referenceId)).map(subject => ({
      kind: subject.kind, id: subject.id, name: subject.name, description: subject.description, stableTraits: subject.stableTraits,
      identityReferenceIds: subject.identityReferenceIds,
      ...(subject.stateReferenceIds?.includes(referenceId) ? { stateId: subject.stateId, stateDescription: subject.stateDescription,
        stateReferenceIds: subject.stateReferenceIds } : {}),
    }));
    return materialSubjects.length ? materialSubjects : shot.referenceIds?.includes(referenceId) ? [{ shotId: shot.id,
      purpose: shot.purpose, description: shot.description, action: shot.action, startState: shot.startState, endState: shot.endState }] : [];
  });
  return digest([...new Map(subjects.map(subject => [digest(subject), subject])).values()].sort((a, b) => digest(a).localeCompare(digest(b))));
}

const actorKey = actor => {
  const value = sanitizeMcpActor(actor);
  return digest(value ? { kind: value.kind, provider: value.provider, clientId: value.clientId || null, grantId: value.grantId || null }
    : { kind: 'local-owner-unverified' });
};
export function directorMaterialPreparation(project, shotId, options = {}) {
  const shots = project.plan?.shots || [], current = shots.find(shot => shot.id === shotId);
  const actorChecked = Object.hasOwn(options, 'actor');
  const enabled = project.authoring?.materialPreparationVersion === 1 || project.story?.materials !== undefined;
  if (!enabled) return { enabled: false, ready: true, mode: 'legacy-preserved-no-reference-preparation-claim', selectedReferenceIds: current?.referenceIds || [], actorChecked: false };
  const issues = [];
  if (!Array.isArray(project.story?.materials)) issues.push({ field: 'story.materials', reason: 'Declare the repeated material registry; use an explicit empty array when none are needed.' });
  const subjectsByShot = new Map(shots.map(shot => {
    try { return [shot.id, directorShotMaterials(project, shot)]; }
    catch (error) {
      if (error.code !== 'director_material_binding_invalid') throw error;
      issues.push({ field: error.materialIssue?.field || 'plan.shots.materialIds', shotId: shot.id, reason: 'saved-material-or-state-binding-stale' });
      return [shot.id, []];
    }
  }));
  const counts = new Map();
  for (const shot of shots) for (const subject of subjectsByShot.get(shot.id)) counts.set(subject.id, (counts.get(subject.id) || 0) + 1);
  const shared = [...new Map(shots.flatMap(shot => subjectsByShot.get(shot.id))
    .filter(subject => subject.scope === 'shared' || counts.get(subject.id) > 1).map(subject => [subject.id + ':' + (subject.stateId || ''), subject])).values()];
  const subjects = current ? subjectsByShot.get(current.id) : [];
  const comparisonSubjects = [...new Map([...shared, ...subjects].map(subject => [subject.kind + ':' + subject.id, subject])).values()];
  for (const subject of comparisonSubjects) if (['object', 'prop', 'style'].includes(subject.kind)
    && (!subject.stableTraits.length || subject.stableTraits.some(trait => !trait.trim())))
    issues.push({ field: 'story.materials.stableTraits', materialId: subject.id, reason: 'explicit-visible-identity-criteria-required' });
  for (const subject of shared) if (subject.referencePolicy === 'required' && !subject.identityReferenceIds.length)
    issues.push({ field: 'referenceIds', materialId: subject.id, reason: 'required-common-visual-reference-missing' });
  for (const subject of subjects) if (subject.referencePolicy === 'required' && !subject.referenceIds.length)
    issues.push({ field: 'referenceIds', materialId: subject.id, reason: 'required-visual-reference-missing' });
  const sharedReferenceIds = [...new Set(shared.flatMap(subject => subject.identityReferenceIds))];
  const selectedReferenceIds = [...new Set([...subjects.flatMap(subject => subject.referenceIds), ...(current?.referenceIds || [])])];
  const references = [...new Set([...sharedReferenceIds, ...selectedReferenceIds])].map(referenceId => {
    const reference = project.references?.find(row => row.id === referenceId);
    const receipt = project.authoring?.referenceReceipts?.find(row => row.referenceId === referenceId && row.sourceId === reference?.sourceId && row.environmentId === project.environmentId);
    const check = [...(project.authoring?.referenceChecks || [])].reverse().find(row => row.referenceId === referenceId);
    let criteriaFingerprint;
    try { criteriaFingerprint = directorReferenceCriteriaFingerprint(project, referenceId); }
    catch (error) { if (error.code !== 'director_material_binding_invalid') throw error; criteriaFingerprint = null; }
    const actorMatches = !actorChecked || Boolean(check && actorKey(check.actor) === actorKey(options.actor));
    const ready = Boolean(reference && receipt && check?.sourceRevision === receipt.revision && check.sourceId === receipt.sourceId
      && check.criteriaFingerprint === criteriaFingerprint && check.assessment === 'pass' && check.issuanceVerified === true && check.sourceVerified === true);
    const reason = !receipt ? 'source-receipt-missing' : !check ? 'image-not-inspected' : check.sourceRevision !== receipt.revision ? 'inspection-source-changed'
      : check.criteriaFingerprint !== criteriaFingerprint ? 'comparison-criteria-changed' : check.assessment !== 'pass' ? 'image-not-accepted'
        : !actorMatches ? 'inspection-belongs-to-another-actor' : !ready ? 'issued-image-not-verified' : null;
    if (!ready || !actorMatches) issues.push({ field: 'referenceChecks', referenceId, reason });
    return { referenceId, sourceId: reference?.sourceId ?? null, sourceRevision: receipt?.revision ?? null, criteriaFingerprint, ready: ready && actorMatches, reason,
      ...(check ? { evidenceId: check.evidenceId, partIndices: copy(check.partIndices), assessment: check.assessment } : {}), perceptionVerifiedByServer: false };
  });
  return { enabled: true, ready: !issues.length, sharedReferenceIds, selectedReferenceIds, subjects, references, issues, actorChecked,
    basisFingerprint: digest({ subjects: shots.map(shot => ({ shotId: shot.id, subjects: subjectsByShot.get(shot.id) })), issues,
      sources: references.map(row => ({ referenceId: row.referenceId, sourceRevision: row.sourceRevision, criteriaFingerprint: row.criteriaFingerprint })) }),
    scope: 'Pinned source, issued image and client observation; never proof of perception or reference effectiveness. A default read reports retained checks without claiming this actor consumed them.',
    actorScope: 'authenticated-actor-key-not-chat-session' };
}
export function assertDirectorMaterialPreparation(project, shotId, options = {}) {
  const value = directorMaterialPreparation(project, shotId, options);
  if (!value.ready) throw Object.assign(fail('Prepare and inspect the planned common and current-shot references before generation.'), { materialPreparation: value });
  return value;
}
export function directorReferenceCheckRecords(project, checks, actor) {
  return checks.map(check => {
    const reference = project.references?.find(row => row.id === check.referenceId);
    const receipt = project.authoring?.referenceReceipts?.find(row => row.referenceId === check.referenceId && row.sourceId === reference?.sourceId && row.environmentId === project.environmentId);
    if (!receipt || receipt.revision !== check.sourceRevision || !distinct(check.partIndices))
      throw fail('Use the exact same-work source revision and distinct issued image parts.', 'director_material_inspection_invalid', 'referenceChecks');
    return { ...copy(check), sourceId: receipt.sourceId, criteriaFingerprint: directorReferenceCriteriaFingerprint(project, check.referenceId),
      sourceVerified: true, issuanceVerified: true, perceptionVerifiedByServer: false, actor: sanitizeMcpActor(actor) || null, createdAt: new Date().toISOString() };
  });
}
