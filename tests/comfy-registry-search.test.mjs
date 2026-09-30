import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyManagerOperations } from '../backend/comfy-manager-operations.mjs';

test('Registry search sends the submitted term without substituting a similar package', async () => {
  const requests = [];
  const operations = createComfyManagerOperations({ fetchImpl: async url => {
    const request = new URL(url); requests.push(request);
    const query = request.searchParams.get('search');
    return Response.json({ nodes: query === 'Prompt Deck' ? [{ id: 'sample-deck', name: 'Prompt Deck', repository: 'https://github.com/sample-author/sample-deck' }] : [], total: query === 'Prompt Deck' ? 1 : 0 });
  } });
  const found = await operations.search('Prompt Deck');
  assert.equal(found.nodes.length, 1);
  for (const query of ['another-author', 'LongDistinctPackageName', 'names & symbols + 한글']) {
    const result = await operations.search(` ${query} `);
    assert.deepEqual(result.nodes, [], 'An empty search must not reuse an earlier package');
    assert.equal(result.total, 0);
    const request = requests.at(-1);
    assert.equal(request.origin, 'https://api.comfy.org');
    assert.equal(request.pathname, '/nodes/search');
    assert.equal(request.searchParams.get('search'), query);
  }
  assert.equal(requests.length, 4, 'No unrelated fallback query is made');
});

test('Registry failure remains an error rather than a successful empty search', async () => {
  const operations = createComfyManagerOperations({ fetchImpl: async () => new Response('', { status: 503 }) });
  await assert.rejects(operations.search('sample-author'), error => error.statusCode === 502 && /503/.test(error.message));
});

test('invalid Registry searches make no remote request', async () => {
  let requests = 0;
  const operations = createComfyManagerOperations({ fetchImpl: async () => { requests++; return Response.json({ nodes: [] }); } });
  for (const query of [null, '', ' ', 'x', 'x'.repeat(201)]) {
    await assert.rejects(operations.search(query), error => error.statusCode === 400);
  }
  assert.equal(requests, 0);
});
