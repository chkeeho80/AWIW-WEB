import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAppDirectorTools } from '../mcp/app-director-tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { directorEvidenceResult } from '../mcp/director-media-results.mjs';
import { managedChatGptActor } from '../mcp/actor.mjs';

const projectId = 'director-film-fixture', requestId = 'f3333333-0000-4000-8000-000000000001', operationId = 'f3333333-0000-4000-8000-000000000002';
const evidenceId = 'f3333333-0000-4000-8000-000000000003', hash = 'a'.repeat(64);
const mutation = { projectId, requestId, expectedRevision: 7 };
const root = `/api/director/mcp/projects/${projectId}`;
const cases = [
  ['film_record_get', { projectId, kind: 'review', recordId: evidenceId }, 'GET', `/judgments/${evidenceId}`],
  ['film_record_get', { projectId, kind: 'delivery', recordId: evidenceId }, 'GET', `/deliveries/${evidenceId}`],
  ['film_record_get', { projectId, kind: 'feedback', recordId: evidenceId }, 'GET', `/feedback/${evidenceId}`],
  ['film_record_get', { projectId, kind: 'reference', recordId: requestId }, 'GET', `/references/${requestId}`],
  ['film_record_get', { projectId, kind: 'impact', recordId: evidenceId, offset: 10, limit: 3 }, 'GET', `/impacts/${evidenceId}`],
  ['film_record_get', { projectId, kind: 'review', recordId: evidenceId, offset: 50, limit: 14 }, 'GET', `/judgments/${evidenceId}`],
  ['film_get', { projectId }, 'GET', '/film'],
  ['evidence_prepare', { ...mutation, target: { kind: 'candidate', operationId }, kind: 'temporal' }, 'POST', '/evidence'],
  ['evidence_get', { projectId, evidenceId, offset: 0, limit: 3 }, 'GET', `/evidence/${evidenceId}`],
  ['evidence_part_get', { projectId, evidenceId, partIndex: 2 }, 'GET', `/evidence/${evidenceId}/parts/2`],
  ['edit_save', { ...mutation, reason: 'Preserve the good source and trim its tail.', placements: [{ id: 'p1', shotId: 's1', operationId, sourceRevision: hash, sourceIn: 0, sourceOut: 3 }] }, 'POST', '/edit'],
  ['render', { ...mutation, options: { format: 'mp4', fps: 24 } }, 'POST', '/renders'],
  ['film_operation_get', { projectId, operationId }, 'GET', `/film-operations/${operationId}`],
  ['film_operation_cancel', { ...mutation, operationId }, 'POST', `/film-operations/${operationId}/cancel`],
  ['deliver', { ...mutation, renderOperationId: operationId }, 'POST', '/deliver'],
  ['feedback_save', { ...mutation, deliveryId: operationId, text: '두 번째 컷 끝을 조금 줄여줘.', time: 2 }, 'POST', '/feedback'],
  ['next_actions_save', { ...mutation, items: [{ id: 'feedback-existing', state: 'done', reason: '새 전체 결과를 피드백 뒤에 검수했다.', reviewIds: [evidenceId], renderOperationId: operationId }] }, 'POST', '/next-actions'],
  ['film_record_get', { projectId, kind: 'next-action-decisions', recordId: evidenceId }, 'GET', `/next-action-decisions/${evidenceId}`],
  ['film_history_list', { projectId, kind: 'decisions', offset: 10, limit: 5 }, 'GET', '/film'],
  ['locate', { projectId, deliveryId: operationId, time: 2 }, 'GET', `/deliveries/${operationId}/locate`],
  ['film_history_list', { projectId, kind: 'reviews', offset: 2, limit: 4 }, 'GET', '/film'],
  ['candidate_adopt', { ...mutation, assetId: 'video-original', sourceRevision: hash, shotId: 's1', candidateId: 'candidate-a', purpose: 'Reuse exactly this existing take.' }, 'POST', '/candidates'],
  ['candidate_get', { projectId, candidateOperationId: operationId }, 'GET', `/candidates/${operationId}`],
  ['candidate_source_get', { projectId, assetId: 'video-original' }, 'GET', '/candidate-sources/video-original'],
  ['audio_source_get', { projectId, assetId: 'music-original' }, 'GET', '/audio/source'],
  ['audio_source_get', { projectId, assetId: 'music-original', sourceRevision: hash }, 'GET', '/audio/source'],
  ['audio_source_get', { projectId, assetId: 'video-original', sourceKind: 'video-audio' }, 'GET', '/audio/source'],
  ['audio_measure', { projectId, assetId: 'music-original', sourceRevision: hash, start: 1, end: 4 }, 'GET', '/audio/measure'],
  ['audio_measure', { projectId, assetId: 'video-original', sourceKind: 'video-audio', sourceRevision: hash, start: 1, end: 4 }, 'GET', '/audio/measure'],
];

for (const [name, input, method, suffix] of cases) test(`Film ${name} uses its exact existing owner path and wait signal`, async () => {
  const calls = [], actor = managedChatGptActor(), controller = new AbortController();
  const tools = createAppDirectorTools({ async request(value, options) { calls.push({ value, options }); return { completed: false }; } });
  const result = await tools.find(tool => tool.name === 'awiw_app_director_' + name).execute(input, { signal: controller.signal, actor });
  assert.equal(calls.length, 1); assert.equal(calls[0].value.path, root + suffix);
  assert.equal(calls[0].value.method || 'GET', method); assert.equal(calls[0].options.signal, controller.signal);
  assert.deepEqual(calls[0].options.actor, actor); assert.equal(result.completed, false);
  if (name === 'film_record_get' && ['review', 'impact'].includes(input.kind))
    assert.deepEqual(calls[0].value.query, { offset: input.offset ?? 0, limit: input.limit ?? 10 });
  assert.equal(calls[0].value.body?.projectId, undefined); assert.equal(calls[0].value.body?.operationId, undefined);
  if (name === 'next_actions_save') assert.deepEqual(calls[0].value.body, { requestId: input.requestId, expectedRevision: input.expectedRevision, items: input.items });
  if (name === 'film_history_list') assert.deepEqual(calls[0].value.query, { kind: input.kind, offset: input.offset, limit: input.limit });
  if (name.startsWith('audio_')) assert.deepEqual(calls[0].value.query, Object.fromEntries(Object.entries(input).filter(([key]) => key !== 'projectId')));
});

test('Film tools reject invented quality, transport authority, source paths and duplicate placements offline', async () => {
  let calls = 0; const tools = new Map(createAppDirectorTools({ request() { calls++; } }).map(tool => [tool.name, tool]));
  for (const [name, input] of [
    ['deliver', { ...mutation, renderOperationId: operationId, completed: true }],
    ['evidence_prepare', { ...mutation, target: { kind: 'candidate', operationId }, kind: 'temporal', actor: { provider: 'claude' } }],
    ['candidate_adopt', { ...mutation, assetId: 'video-a', sourceRevision: hash, shotId: 's1', candidateId: 'c', purpose: 'reuse', path: 'C:/private.mp4' }],
    ['candidate_source_get', { projectId, assetId: 'video-a', path: 'C:/private.mp4' }],
    ['audio_source_get', { projectId, assetId: 'music-original', url: 'https://example.com/file.wav' }],
    ['audio_measure', { projectId, assetId: 'music-original', sourceRevision: hash, start: 0, end: 121 }],
    ['render', { ...mutation, options: { format: 'mp4' }, qualityReview: { passed: true } }],
    ['edit_save', { ...mutation, reason: 'x', placements: [0, 1].map(() => ({ id: 'p1', shotId: 's1', operationId, sourceRevision: hash, sourceIn: 0, sourceOut: 1 })) }],
    ['next_actions_save', { ...mutation, items: [{ id: 'existing', state: 'done', reason: '검수', approved: true }] }],
    ['next_actions_save', { ...mutation, items: [{ id: 'existing', state: 'done', reason: '검수', reviewIds: [evidenceId, evidenceId] }] }],
    ['next_actions_save', { ...mutation, items: ['one', 'two'].map(() => ({ id: 'existing', state: 'blocked', reason: '아직 미검수' })) }],
    ['next_actions_save', { ...mutation, items: [{ id: 'existing', state: 'done', reason: ' ' }] }],
    ['next_actions_save', { ...mutation, items: [{ id: 'existing', state: 'deleted', reason: '삭제' }] }],
    ['next_actions_save', { ...mutation, items: [{ id: 'existing', state: 'done', reason: '검수' }], completed: true }],
  ]) await assert.rejects(tools.get('awiw_app_director_' + name).execute(input));
  assert.equal(calls, 0);
});

test('native Film evidence reaches the model through the unchanged gateway with no duplicate binary JSON', async t => {
  const bytes = Buffer.from('fixture-native-picture'), mediaDigest = createHash('sha256').update(bytes).digest('hex');
  const value = { evidenceId, basisFingerprint: hash, part: { index: 0, mediaDigest, bytes: bytes.length, mimeType: 'image/jpeg' },
    issued: { mediaDigest, status: 'issued-not-perception' }, content: [{ type: 'image', mimeType: 'image/jpeg', data: bytes.toString('base64') }] };
  let served = value;
  const server = createAwiwMcpServer({ http: { async request() { return served; } }, profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway' });
  const client = new Client({ name: 'film-evidence-fixture', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(b); await client.connect(a);
  t.after(async () => { await client.close(); await server.close(); });
  const result = await client.callTool({ name: 'awiw_app_read', arguments: { toolName: 'awiw_app_director_evidence_part_get',
    argumentsJson: JSON.stringify({ projectId, evidenceId, partIndex: 0 }) } });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  assert.equal(result.content[1].type, 'image'); assert.equal(result.content[1].data, bytes.toString('base64'));
  assert.equal(result.structuredContent.data.evidenceId, evidenceId); assert.ok(!JSON.stringify(result.structuredContent).includes(bytes.toString('base64')));
  assert.throws(() => directorEvidenceResult({ ...value, content: [{ ...value.content[0], data: Buffer.from('changed').toString('base64') }] }), { statusCode: 502 });
  const wav = { ...value, part: { ...value.part, mimeType: 'audio/wav' }, content: [{ ...value.content[0], type: 'audio', mimeType: 'audio/wav' }] };
  assert.equal(directorEvidenceResult(wav).content[1].type, 'audio');
  served = wav;
  const audioResult = await client.callTool({ name: 'awiw_app_read', arguments: { toolName: 'awiw_app_director_evidence_part_get',
    argumentsJson: JSON.stringify({ projectId, evidenceId, partIndex: 0 }) } });
  assert.notEqual(audioResult.isError, true, JSON.stringify(audioResult));
  assert.deepEqual(audioResult.content[1], wav.content[0]);
  assert.equal(audioResult.structuredContent.data.evidenceId, evidenceId);
  assert.ok(!JSON.stringify(audioResult.structuredContent).includes(bytes.toString('base64')));
});
