import test from 'node:test';
import assert from 'node:assert/strict';
import { directorMcpPublicError } from '../backend/director-mcp-errors.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';

const path = '/api/director/mcp/projects/director_quote_fixture/plan';
const sourceRequestId = 'a1111111-0000-4000-8000-000000000001';
const details = { mappingIndex: 2, sourceRequestId, matchCount: 3, occurrenceBasis: 'one-based-exact-including-overlaps' };

test('quote ambiguity diagnostics survive repeated public projections without reflecting quote text or arbitrary properties', () => {
  const error = { code: 'director_mcp_request_mapping_invalid', message: 'PRIVATE_QUOTE', details: { ...details, quote: 'PRIVATE_QUOTE', path: 'PRIVATE_PATH' } };
  const result = directorMcpPublicError(error, { path, status: 400 });
  assert.deepEqual(result.requestMapping, details);
  assert.deepEqual(directorMcpPublicError(result, { path, status: 400 }), result);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_/);
  assert.match(result.recovery, /quoted passage.*one-based occurrence/);
  const invalid = { mappingIndex: 256, sourceRequestId: 'private-id', matchCount: -1, occurrenceBasis: 'private' };
  assert.equal(directorMcpPublicError({ ...error, details: invalid }, { path, status: 400 }).requestMapping, undefined);
  const accessor = {};
  Object.defineProperty(accessor, 'matchCount', { get() { assert.fail('Do not evaluate error accessors.'); } });
  assert.equal(directorMcpPublicError({ ...error, details: accessor }, { path, status: 400 }).requestMapping, undefined);
  assert.equal(directorMcpPublicError({ code: 'director_film_source_changed', details }, { path, status: 409 }).requestMapping, undefined);
});

test('the real loopback HTTP client retains bounded quote ambiguity diagnostics for an external MCP caller', async () => {
  const error = directorMcpPublicError({ code: 'director_mcp_request_mapping_invalid', details }, { path, status: 400 });
  const client = createAwiwHttpClient({ fetchImpl: async () => new Response(JSON.stringify({ error }), { status: 400, headers: { 'content-type': 'application/json' } }) });
  try {
    await assert.rejects(client.request({ method: 'POST', path, body: {} }), value => {
      assert.equal(value.statusCode, 400);
      assert.deepEqual(value.director.requestMapping, details);
      return true;
    });
  } finally { await client.close(); }
});
