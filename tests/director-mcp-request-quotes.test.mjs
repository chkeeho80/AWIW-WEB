import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { toJSONSchema } from 'zod/v4';
import { directorMcpRequestInterpretationSchema, validateDirectorRequestInterpretation, directorRequestTrace } from '../backend/director-mcp-requirements.mjs';

const fixture = (text = '종소리, 종소리. 🔔\r\n끝!') => {
  const sourceRequestId = randomUUID();
  const project = { authoring: { originalRequest: text, requestSources: [{ requestId: sourceRequestId, kind: 'create', text }],
    requirements: [{ id: 'bell', kind: 'required', text: 'A bell must be audible.' }] } };
  const mapping = fields => ({ sourceRequestId, kind: 'required', requirementIds: ['bell'], ...fields });
  const save = mappings => validateDirectorRequestInterpretation(project, { mappings });
  return { project, sourceRequestId, mapping, save };
};

test('an exact quoted passage resolves emoji and CRLF without changing the original supplied text', () => {
  const f = fixture(), original = structuredClone(f.project);
  const result = f.save([f.mapping({ quote: '🔔\r\n끝!' })]);
  const start = f.project.authoring.originalRequest.indexOf('🔔');
  assert.deepEqual(result.mappings, [f.mapping({ start, end: start + '🔔\r\n끝!'.length })]);
  assert.equal(result.mappings[0].end - start, 6, 'Positions count UTF-16 code units, not Unicode scalar values.');
  assert.deepEqual(f.project, original);
  for (const quote of ['🔔\n끝!', '🔔 끝!', '종소리，'])
    assert.throws(() => f.save([f.mapping({ quote })]), error => error.code === 'director_mcp_request_mapping_invalid' && error.details.matchCount === 0);
});

test('repeated and overlapping quotes need an exact one-based occurrence', () => {
  const f = fixture();
  assert.throws(() => f.save([f.mapping({ quote: '종소리' })]), error => error.details.matchCount === 2 && /ambiguous/.test(error.message));
  assert.deepEqual(f.save([f.mapping({ quote: '종소리', occurrence: 2 })]).mappings, [f.mapping({ start: 5, end: 8 })]);
  assert.throws(() => f.save([f.mapping({ quote: '종소리', occurrence: 3 })]), error => error.details.matchCount === 2 && /does not exist/.test(error.message));
  const overlapping = fixture('aaa');
  assert.throws(() => overlapping.save([overlapping.mapping({ quote: 'aa' })]), error => error.details.matchCount === 2);
  assert.deepEqual(overlapping.save([overlapping.mapping({ quote: 'aa', occurrence: 2 })]).mappings, [overlapping.mapping({ start: 1, end: 3 })]);
});

test('legacy ranges, exact quotes and consistent mixed selectors canonicalize to the same trace fingerprint', () => {
  const f = fixture('벨!');
  const selections = [{ start: 0, end: 2 }, { quote: '벨!' }, { quote: '벨!', occurrence: 1, start: 0, end: 2 }];
  const results = selections.map(selection => f.save([f.mapping(selection)]));
  assert.deepEqual(results[0], results[1]); assert.deepEqual(results[1], results[2]);
  const fingerprints = results.map(requestInterpretation => directorRequestTrace({ authoring: { ...f.project.authoring, requestInterpretation } }).fingerprint);
  assert.equal(new Set(fingerprints).size, 1);
  for (const selector of [{ quote: '벨!', start: 0, end: 1 }, { quote: '벨!', start: 1, end: 2 }])
    assert.throws(() => f.save([f.mapping(selector)]), /disagree/);
});

test('partial quote coverage returns exact omitted punctuation instead of silently ignoring it', () => {
  const f = fixture('첫차를 타고, 아침으로 가.');
  const requestInterpretation = f.save([f.mapping({ quote: '첫차를 타고' }), f.mapping({ quote: '아침으로 가.' })]);
  const trace = directorRequestTrace({ authoring: { ...f.project.authoring, requestInterpretation } });
  assert.equal(trace.complete, false);
  assert.deepEqual(trace.uncovered, [{ sourceRequestId: f.sourceRequestId, start: 6, end: 7, text: ',' }]);
  const complete = f.save([...requestInterpretation.mappings, { sourceRequestId: f.sourceRequestId, quote: ',', kind: 'creative', requirementIds: [] }]);
  assert.equal(directorRequestTrace({ authoring: { ...f.project.authoring, requestInterpretation: complete } }).complete, true);
});

test('quote inputs retain source and requirement ownership checks and never infer an absent required identity', () => {
  const f = fixture('종소리');
  for (const mapping of [f.mapping({ quote: '종소리', sourceRequestId: randomUUID() }), f.mapping({ quote: '종소리', requirementIds: [] }),
    f.mapping({ quote: '종소리', requirementIds: ['foreign'] }), f.mapping({ quote: '종소리', requirementIds: ['bell', 'bell'] })])
    assert.throws(() => f.save([mapping]), error => error.code === 'director_mcp_request_mapping_invalid');
  const interpretation = f.save([{ sourceRequestId: f.sourceRequestId, quote: '종소리', kind: 'creative', requirementIds: [] }]);
  const trace = directorRequestTrace({ authoring: { ...f.project.authoring, requestInterpretation: interpretation } });
  assert.equal(trace.complete, false); assert.deepEqual(trace.unmappedRequiredIds, ['bell']);
  assert.equal(trace.originalChatAuthenticityVerifiedByServer, false); assert.equal(trace.semanticCompletenessVerifiedByServer, false);
});

test('malformed quote selections fail closed while the published schema exposes exact quote guidance', () => {
  const f = fixture();
  for (const selector of [{}, { start: 0 }, { end: 1 }, { occurrence: 1, start: 0, end: 1 }, { quote: '' },
    { quote: '종소리', occurrence: 0 }, { quote: '종소리', occurrence: 1.5 }, { quote: '종소리', start: -1, end: 1 },
    { quote: '종소리', start: 0 }, { quote: '종소리', unknown: true }]) {
    assert.equal(directorMcpRequestInterpretationSchema.safeParse({ mappings: [f.mapping(selector)] }).success, false);
    assert.throws(() => f.save([f.mapping(selector)]), error => error.code === 'director_mcp_request_mapping_invalid');
  }
  const schema = toJSONSchema(directorMcpRequestInterpretationSchema).properties.mappings.items;
  assert.match(schema.properties.quote.description, /Prefer this/); assert.match(schema.properties.occurrence.description, /One-based/);
  assert.deepEqual(schema.required, ['sourceRequestId', 'kind', 'requirementIds']);
});
