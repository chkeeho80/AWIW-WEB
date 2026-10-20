import { createHash } from 'node:crypto';
import { directorStructuredPromptCurrent, directorContinuityStateCurrent } from './director-shot-contract.mjs';

const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const hash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

export function directorSemanticVerificationFingerprint(context) {
  if (context.verificationMode !== 'per-shot-v1') return hash(context);
  const semantic = structuredClone(context), automatic = semantic.automaticMaterialInputs || {};
  delete semantic.materials; delete semantic.automaticMaterialInputs;
  for (const shot of semantic.plan?.shots || []) {
    if (shot.sourceId === '' || automatic.openingSources?.[shot.id]?.includes(shot.sourceId)) delete shot.sourceId;
    if (Array.isArray(shot.generatedReferenceIds)) {
      const authored = shot.generatedReferenceIds.filter(id => !automatic.artifactIds?.includes(id));
      if (authored.length) shot.generatedReferenceIds = authored; else delete shot.generatedReferenceIds;
    }
  }
  return hash(semantic);
}

export function directorShotVerificationFingerprint(context, shotId) {
  if (context.verificationMode !== 'per-shot-v1') return hash(context);
  const index = context.plan?.shots?.findIndex(shot => shot.id === shotId) ?? -1;
  if (index < 0) return null;
  const shot = context.plan.shots[index], previous = context.plan.shots[index - 1];
  const endpointOnly = shot.connection === 'continue' && previous && directorStructuredPromptCurrent(shot)
    && directorContinuityStateCurrent(shot) && directorContinuityStateCurrent(previous)
    && shot.continuity.groupId === previous.continuity.groupId
    && shot.locationId === previous.locationId
    && !/<Reference\s+[^<>]+>|<Picture\s+\d+>/i.test(shot.prompt || '');
  const artifacts = context.materials?.artifacts || [];
  const wanted = [...(shot.characterIds || []).map(id => ({ kind: 'character', entityId: id })),
    ...(shot.locationId ? [{ kind: 'location', entityId: shot.locationId }] : []),
    ...(!endpointOnly ? [{ kind: 'opening', shotId }] : [])];
  const materials = wanted.map(target => artifacts.find(item => item.kind === target.kind
    && (target.kind === 'opening' ? item.shotId === target.shotId : item.entityId === target.entityId)) || { missing: target });
  return hash({ authority: directorSemanticVerificationFingerprint(context), shotId, materials });
}
