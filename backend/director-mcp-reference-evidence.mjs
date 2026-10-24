import sharp from 'sharp';
import { randomUUID, createHash } from 'node:crypto';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { DIRECTOR_EVIDENCE_METHOD } from './director-mcp-evidence.mjs';
import { directorFilmActorKey } from './director-mcp-film-policy.mjs';
import { directorReferenceCriteriaFingerprint } from './director-mcp-materials.mjs';
import { sanitizeMcpActor } from '../mcp/actor.mjs';

const copy = value => structuredClone(value);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const keys = ['schemaVersion', 'methodVersion', 'environmentId', 'source', 'sourceRevision', 'kind', 'range',
  'requestedRange', 'rangeNormalization', 'measurement', 'fullFrameCoverage', 'limitations', 'parts'];
const definition = value => Object.fromEntries(keys.map(key => [key, value[key]]));
const fail = (field, reason, statusCode = 409) => Object.assign(Error('Read the current registered reference, prepare its exact image evidence and inspect its pixels before saving a reference check.'), {
  statusCode, code: 'director_reference_evidence_invalid',
  referenceIssue: { field, reason, nextAction: 'read-current-reference-and-prepare-image-evidence' },
});

/** Image reference material shares Film's existing evidence and issuance tables.
 * A valid issuance is delivery provenance, never a claim of actual perception. */
export function createDirectorReferenceEvidence({ readSourceImage, current, project, mutation, read, save, issuance }) {
  const basis = (value, referenceId, receipt) => digest({ method: 'director-reference-image-v1', projectId: value.id,
    environmentId: value.environmentId, referenceId, sourceId: receipt.sourceId, sourceRevision: receipt.revision,
    criteriaFingerprint: directorReferenceCriteriaFingerprint(value, referenceId) });
  async function resolve(value, referenceId) {
    const reference = value.references?.find(item => item.id === referenceId);
    const receipt = value.authoring?.referenceReceipts?.find(item => item.referenceId === referenceId
      && item.sourceId === reference?.sourceId && item.environmentId === value.environmentId);
    if (!reference || !receipt || !hash(receipt.revision)) throw fail('referenceId', 'missing-current-work-reference');
    if (typeof readSourceImage !== 'function') throw fail('source', 'reference-image-reader-unavailable', 503);
    const image = await readSourceImage(value.environmentId, reference.sourceId);
    if (image?.id !== reference.sourceId || image.kind !== 'source' || !Buffer.isBuffer(image.buffer)
      || image.buffer.length !== image.size || image.width !== receipt.width || image.height !== receipt.height
      || sha(image.buffer) !== receipt.revision || image.digest !== receipt.revision) throw fail('sourceRevision', 'reference-source-changed');
    return { reference, receipt, image, basisFingerprint: basis(value, referenceId, receipt),
      criteriaFingerprint: directorReferenceCriteriaFingerprint(value, referenceId) };
  }
  async function prepare(value, input, original, actor) {
    if (input.kind !== 'image' || input.range !== undefined) throw fail('kind', 'reference-requires-image-without-time-range', 400);
    const resolved = await resolve(value, input.target.referenceId);
    const source = { kind: 'cached-image', sourceId: resolved.reference.sourceId };
    const manifest = { schemaVersion: 1, methodVersion: DIRECTOR_EVIDENCE_METHOD,
      environmentId: value.environmentId, source, sourceRevision: resolved.receipt.revision,
      kind: 'image', range: null, measurement: { width: resolved.image.width, height: resolved.image.height },
      fullFrameCoverage: false, limitations: ['One registered reference image. Issued pixels do not prove perception, a comparison or generation effectiveness.'],
      parts: [{ index: 0, modality: 'pixels', recipeDigest: digest({ projectId: value.id,
        referenceId: resolved.reference.id, sourceRevision: resolved.receipt.revision, basisFingerprint: resolved.basisFingerprint }) }] };
    manifest.manifestFingerprint = digest(definition(manifest));
    const record = { id: randomUUID(), requestId: input.requestId, projectId: value.id, target: copy(input.target),
      basisFingerprint: resolved.basisFingerprint, criteriaFingerprint: resolved.criteriaFingerprint, targetRange: null,
      source, sourceRevision: resolved.receipt.revision, manifest,
      profile: { id: 'external-reference-image-v1', scope: 'reference-preparation-not-film-acceptance', items: [] },
      createdAt: new Date().toISOString(), actor: sanitizeMcpActor(actor) || null };
    const after = await resolve(project(value.id), input.target.referenceId);
    if (after.basisFingerprint !== resolved.basisFingerprint) throw fail('basisFingerprint', 'reference-criteria-changed-during-preparation');
    const response = mutation(current(value.id, input.expectedRevision), input, 'evidence', original, () => save('evidence', record), actor);
    return { ...response, evidence: { id: record.id, target: record.target, basisFingerprint: record.basisFingerprint,
      criteriaFingerprint: record.criteriaFingerprint, sourceRevision: record.sourceRevision, partCount: 1,
      readReference: { projectId: value.id, evidenceId: record.id },
      nextRead: { toolName: 'awiw_app_director_evidence_part_get', arguments: { projectId: value.id, evidenceId: record.id, partIndex: 0 } },
      issuance: issuance.inspect({ record, actor }), perceptionVerifiedByServer: false } };
  }
  async function readPart(record, index) {
    if (index !== 0 || record.target?.kind !== 'reference' || record.manifest?.kind !== 'image'
      || digest(definition(record.manifest)) !== record.manifest.manifestFingerprint) throw fail('evidenceId', 'reference-manifest-integrity');
    const value = project(record.projectId), resolved = await resolve(value, record.target.referenceId);
    if (record.sourceRevision !== resolved.receipt.revision || record.basisFingerprint !== resolved.basisFingerprint
      || record.criteriaFingerprint !== resolved.criteriaFingerprint) throw fail('basisFingerprint', 'reference-evidence-stale');
    const expectedSource = { kind: 'cached-image', sourceId: resolved.reference.sourceId };
    if (record.manifest.methodVersion !== DIRECTOR_EVIDENCE_METHOD || record.manifest.environmentId !== value.environmentId
      || record.manifest.sourceRevision !== record.sourceRevision || digest(record.manifest.source) !== digest(expectedSource)
      || digest(record.source) !== digest(expectedSource) || record.manifest.range !== null
      || record.manifest.parts.length !== 1 || record.manifest.parts[0].index !== 0 || record.manifest.parts[0].modality !== 'pixels'
      || record.manifest.parts[0].recipeDigest !== digest({ projectId: value.id,
        referenceId: resolved.reference.id, sourceRevision: resolved.receipt.revision, basisFingerprint: resolved.basisFingerprint }))
      throw fail('evidenceId', 'reference-manifest-binding-mismatch');
    const bytes = await sharp(resolved.image.buffer).rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 94 }).toBuffer();
    if (bytes.length > 2_500_000) throw fail('source', 'reference-part-too-large', 413);
    const metadata = await sharp(bytes).metadata();
    const after = await resolve(project(record.projectId), record.target.referenceId);
    if (after.basisFingerprint !== resolved.basisFingerprint) throw fail('basisFingerprint', 'reference-changed-during-read');
    return { sourceRevision: record.sourceRevision, part: { ...record.manifest.parts[0], mediaDigest: sha(bytes), mimeType: 'image/jpeg',
      bytes: bytes.length, width: metadata.width, height: metadata.height }, content: [{ type: 'image', mimeType: 'image/jpeg', data: bytes.toString('base64') }] };
  }
  async function validateReferenceChecks({ project: value, checks, actor }) {
    for (const check of checks) {
      const record = read('evidence', check.evidenceId, value.id), resolved = await resolve(value, check.referenceId);
      if (record.target?.kind !== 'reference' || record.target.referenceId !== check.referenceId || record.manifest.kind !== 'image'
        || record.sourceRevision !== check.sourceRevision || record.sourceRevision !== resolved.receipt.revision
        || record.basisFingerprint !== resolved.basisFingerprint || record.criteriaFingerprint !== resolved.criteriaFingerprint
        || check.partIndices.length !== 1 || check.partIndices[0] !== 0) throw fail('evidenceId', 'reference-check-does-not-match-exact-image');
      const state = issuance.inspect({ record, actor, expected: { projectId: value.id, target: record.target,
        basisFingerprint: resolved.basisFingerprint, source: record.source, sourceRevision: check.sourceRevision, kind: 'image', range: null }, limit: 1 });
      if (!state.current || !state.allPartsIssued || directorFilmActorKey(actor) !== directorFilmActorKey(record.actor))
        throw fail('actor', 'exact-image-not-issued-to-current-actor');
    }
  }
  return { prepare, readPart, validateReferenceChecks, resolve };
}
