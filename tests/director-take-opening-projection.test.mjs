import test from 'node:test';
import assert from 'node:assert/strict';
import { directorTakeOpeningEvidenceLanguageProjection, directorTakeRequestTransport } from '../backend/director-take-boundary-inspector.mjs';
import { directorTakeVisualRequest } from '../backend/director-take-inspector.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';

const source = '  밤의 호수 🐾. A person waits beside the gate.\nNo new event is added.  ';
const proof = () => ({ version: 3, sourceId: 'same-image', sourceHash: 'a'.repeat(64),
  sourceBinding: { version: 1, requirementFingerprint: 'b'.repeat(64), targetDigest: 'c'.repeat(64) },
  actualComparison: { version: 1, model: { id: 'selected-analyst' }, sourceId: 'same-image', sourceHash: 'a'.repeat(64) },
  observation: { facts: 'Actual image shows the person beside a gate.', subjectCount: 1 },
  actorStates: [{ id: 'person', evidence: 'The person stands beside the gate.', verdict: 'observed' }],
  propStates: [{ id: 'gate', evidence: 'The gate remains visible.', verdict: 'observed' }],
  sceneStates: [{ aspect: 'setting', evidence: 'A courtyard surrounds the gate.', verdict: 'observed' }],
  independentCandidateInventory: { items: [{ category: 'living-figure', visibility: 'visible', facts: 'The person is beside the gate.' }], limitations: 'Hidden surfaces remain unknown.' },
  evidenceBindings: { person: { inventoryItemIndices: [0], observedFacts: [{ category: 'living-figure', visibility: 'visible', facts: 'The person is beside the gate.' }] } },
  intentReview: { version: 1, status: 'complete', passed: true, reason: 'Archived positive semantic interpretation.', neededChanges: [], receiptDigest: 'd'.repeat(64),
    model: { id: 'selected-reviewer', context: 16384 }, input: { target: { source },
      originalInspection: { diagnosticArchive: 'ARCHIVED ONLY 한글 🐾\n'.repeat(20000) } },
    attempts: [{ request: { messages: [{ content: source.repeat(10000) }] }, rawOutput: { passed: true, reason: 'Original exact output.' } }] } });
const compact = evidence => ({ version: evidence.intentReview.version, status: evidence.intentReview.status,
  passed: evidence.intentReview.passed, receiptDigest: evidence.intentReview.receiptDigest, modelId: evidence.intentReview.model.id });

test('v3 opening language retains immutable provenance and observations while independent intent inputs and attempts stay archived', () => {
  const full = proof(), before = structuredClone(full), result = directorTakeOpeningEvidenceLanguageProjection(full);
  assert.deepEqual(result.intentReview, compact(full));
  for (const key of Object.keys(full).filter(key => !['intentReview', 'actorStates'].includes(key))) assert.deepEqual(result[key], full[key]);
  assert.deepEqual(result.actorStates, full.actorStates.map(({ reason, ...actor }) => actor));
  assert.deepEqual(full, before); assert.ok(JSON.stringify(result).length < 5000);
  assert.ok(JSON.stringify(full).length > 500000); assert.equal(JSON.stringify(result).includes('ARCHIVED ONLY'), false);
  assert.deepEqual(directorTakeOpeningEvidenceLanguageProjection(result), result, 'Projection is idempotent for preflight and actual transport.');
});

for (const authorityKey of ['expected', 'currentAuthority']) test(`v3 ${authorityKey} transport preserves complete source/human/observations with compact intent provenance`, () => {
  const data = { scope: 'current-shot-source-chronology', [authorityKey]: { approvedOpeningEvidence: proof(),
    physicalRequirementAuthority: { sourcePassage: { sourceText: source }, humanDirections: { idea: source, script: source, style: source } } },
    observations: { first: { facts: source }, last: { facts: 'The same gate remains visible.' } }, correction: 'The exact formatting correction remains unchanged.' };
  const before = structuredClone(data), packed = directorTakeRequestTransport(data), decoded = unpackDirectorNarrativePlanFacts(packed);
  assert.deepEqual(decoded[authorityKey].approvedOpeningEvidence.intentReview, compact(data[authorityKey].approvedOpeningEvidence));
  assert.deepEqual(decoded[authorityKey].physicalRequirementAuthority, data[authorityKey].physicalRequirementAuthority);
  assert.deepEqual(decoded.observations, data.observations); assert.equal(decoded.correction, data.correction);
  assert.deepEqual(data, before); assert.ok(JSON.stringify(packed).length < 6000);
});

test('v3 visual projection removes historical actor rationale without deleting observed evidence, raw proof or canonical gates', () => {
  const data = { expected: { physicalRequirementAuthority: { requirementPolicy: { mode: 'source-grounded-new-set' }, sourcePassage: { sourceText: source } },
    approvedOpeningEvidence: proof(), cast: [{ id: 'person' }] }, canonicalVerdicts: { identity: { verdict: 'failed', evidence: source } } };
  data.expected.approvedOpeningEvidence.actorStates[0].reason = 'An older archived row interpretation must not become a video target.';
  const before = structuredClone(data), result = directorTakeVisualRequest(data);
  assert.equal(result.expected.approvedOpeningEvidence.actorStates[0].evidence, data.expected.approvedOpeningEvidence.actorStates[0].evidence);
  assert.equal(Object.hasOwn(result.expected.approvedOpeningEvidence.actorStates[0], 'reason'), false);
  assert.deepEqual(result.expected.approvedOpeningEvidence.intentReview, compact(data.expected.approvedOpeningEvidence));
  assert.deepEqual(result.canonicalVerdicts, data.canonicalVerdicts); assert.deepEqual(result.expected.physicalRequirementAuthority, data.expected.physicalRequirementAuthority);
  assert.deepEqual(data, before);
  const strict = structuredClone(data); strict.expected.physicalRequirementAuthority.requirementPolicy.mode = 'continuity-locked';
  assert.equal(directorTakeVisualRequest(strict), strict, 'Strict inherited requests keep their exact original contract.');
  const old = proof(); old.version = 2; assert.equal(directorTakeOpeningEvidenceLanguageProjection(old), old, 'Legacy transport behavior remains unchanged.');
});
