import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppDirectorTools } from '../mcp/app-director-tools.mjs';
import { createDirectorMcpGuidance } from '../backend/director-mcp-guidance.mjs';
import { directorMcpPublicError } from '../backend/director-mcp-errors.mjs';
import { DIRECTOR_FILM_REVIEW_PROFILE } from '../backend/director-mcp-film-policy.mjs';

const projectId = 'director_observation_tools';
const requestId = 'a1111111-0000-4000-8000-000000000001';
const judgmentId = 'a1111111-0000-4000-8000-000000000002';
const operationId = 'a1111111-0000-4000-8000-000000000003';
const mutation = { projectId, requestId, expectedRevision: 7 };
const placement = { id: 'p1', shotId: 's1', operationId, sourceRevision: 'a'.repeat(64), sourceIn: 0, sourceOut: 2 };
const cases = [
  ['edit_save', { ...mutation, reason: 'Trim this exact defect after comparing alternatives.', placements: [placement] }],
  ['render', { ...mutation, options: { format: 'mp4', fps: 24 } }],
  ['shot_generate', { ...mutation, shotId: 's1', candidateId: 'new_candidate', purpose: 'Repair a known source defect.', todoId: 'todo1', expectedPolicyVersion: 1, executionInput: { prompt: 'A new candidate.' } }],
  ['review_save', { ...mutation, target: { kind: 'placement', placementId: 'p1' }, basisFingerprint: 'a'.repeat(64), profileVersion: DIRECTOR_FILM_REVIEW_PROFILE,
    evidenceIds: [], consumption: { method: 'ordered-frames', parts: [] }, items: [{ id: 'intended-action', result: 'uncertain', observed: 'A defect observation; perception is not claimed.' }] }],
];

for (const [name, input] of cases) test(`MCP ${name} forwards the exact separate repair declaration without dropping it`, async () => {
  const appliedGuidance = (await createDirectorMcpGuidance().read({ topic: 'repair-choice' })).appliedGuidance;
  const repairs = [{ judgmentId, appliedGuidance, decisions: [{ defectId: 'intended-action',
    options: [{ action: 'reuse', assessment: 'Consider a new observation before changing the original.' }, { action: 'trim', assessment: 'Consider another preserved source range.' }],
    chosenAction: 'reuse', reason: 'Use the existing original with a fresh observation.' }] }];
  const calls = [], tools = createAppDirectorTools({ async request(value) { calls.push(value); return { accepted: true }; } });
  await tools.find(tool => tool.name === 'awiw_app_director_' + name).execute({ ...input, repairs });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body.repairs, repairs);
  assert.equal(calls[0].body.projectId, undefined);
});

test('negative observations advertise immediate storage while repairs remain a separate execution requirement', async () => {
  const owner = createDirectorMcpGuidance();
  const start = (await owner.read({ topic: 'start' })).guidance.join(' ');
  const review = (await owner.read({ topic: 'film-review' })).guidance.join(' ');
  const repair = (await owner.read({ topic: 'repair-choice' })).guidance.join(' ');
  assert.match(start, /fail or uncertain observations immediately/);
  assert.match(review, /without waiting for a repair plan/);
  assert.match(review, /unused candidate failure does not invalidate/);
  assert.match(repair, /Before a corrective execution/);
  assert.match(repair, /Ordinary unrelated edits remain available/);
  const planning = (await owner.read({ topic: 'planning' })).guidance.join(' ');
  assert.match(planning, /every required song, music cue, effect and dialogue/);
  assert.match(planning, /never reduces.*scope to silence/);
});

test('repair errors retain exact bounded targets and observation IDs without reflecting provider prose', () => {
  const path = '/api/director/mcp/projects/' + projectId + '/edit';
  const target = { kind: 'placement', placementId: 'p1' };
  const error = { code: 'director_film_repair_plan_required', requiredRepairs: [{ judgmentId, target: { ...target, secret: 'PRIVATE' }, defectIds: ['intended-action', '<PRIVATE>'] }], message: 'PRIVATE' };
  const result = directorMcpPublicError(error, { path, status: 409 });
  assert.deepEqual(result.requiredRepairs, [{ judgmentId, target, defectIds: ['intended-action'] }]);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
  const unresolved = directorMcpPublicError({ code: 'director_film_repair_unresolved', unresolvedObservationIds: [judgmentId, 'private'] }, { path, status: 409 });
  assert.deepEqual(unresolved.unresolvedObservationIds, [judgmentId]);
  assert.equal(unresolved.detailsTruncated, true);
  assert.deepEqual(directorMcpPublicError(unresolved, { path, status: 409 }).unresolvedObservationIds, [judgmentId]);
});
