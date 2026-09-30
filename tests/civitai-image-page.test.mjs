import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCivitaiImageResources } from '../backend/civitai-image-page.mjs';
import { createCivitaiClient } from '../backend/civitai-client.mjs';

const link = (model, version, prefix = '') => `<a href="${prefix}/models/${model}/example?modelVersionId=${version}">Resource</a>`;
const resourceList = links => `<section><p><span>Resources</span> used</p><ul><li>${links}</li></ul></section>`;
test('public Resources used links are deduplicated and recommendation links are excluded', () => {
  const html = `<main>${link(1, 999)}<aside><h2>Recommendations</h2><ul>${link(2, 998)}</ul></aside>${resourceList(link(2729631, 3292830) + link(2729631, 3292830) + link(2554999, 3210573) + link(2856497, 3226267))}<ul>${link(3, 997)}</ul></main>`;
  assert.deepEqual(parseCivitaiImageResources(html), [{ modelId: 2729631, versionId: 3292830 }, { modelId: 2554999, versionId: 3210573 }, { modelId: 2856497, versionId: 3226267 }]);
});
test('script, template, hidden markup, comments and unrelated lists never identify image resources', () => {
  const fake = resourceList(link(1, 99));
  const html = `<main><script>const x = '</main>${fake}';</script><style>${fake}</style><template>${fake}</template><div hidden>${fake}</div><div aria-hidden="true">${fake}</div><!--${fake}--><p>Resources used</p><div>Different section</div><ul>${link(1, 98)}</ul><div><h3>Resources used</h3></div><ul>${link(1, 97)}</ul>${resourceList(link(10, 11))}</main>`;
  assert.deepEqual(parseCivitaiImageResources(html), [{ modelId: 10, versionId: 11 }]);
});
test('resource links require a same-site HTTPS model URL and one exact safe version ID', () => {
  const invalid = ['https://example.com/models/1?modelVersionId=1', 'https://civitai.com.evil.test/models/1?modelVersionId=2', 'http://civitai.com/models/1?modelVersionId=3', 'https://name@civitai.com/models/1?modelVersionId=4', '/models/1?modelVersionId=5&amp;modelVersionId=6', '/models/1?modelVersionId=-1', '/models/1?modelVersionId=9007199254740992', '/images/1?modelVersionId=7', '/models/1', '/models/1?modelVersionId=8#anchor'];
  const html = resourceList(invalid.map(href => `<a href="${href}">bad</a>`).join('') + `<a href="/models/10?example=x&gt;y&amp;modelVersionId=11">good</a>`);
  assert.deepEqual(parseCivitaiImageResources(html), [{ modelId: 10, versionId: 11 }]);
});
test('the public image-page reader sends no credentials and pins host, timeout and response size', async () => {
  const calls = [], client = createCivitaiClient({ tokenProvider: () => { throw new Error('No credentials for public HTML.'); }, baseUrl: 'https://unrelated.test', fetchImpl: async (url, options) => { calls.push({ url, options }); return new Response(resourceList(link(10, 11)), { headers: { 'Content-Type': 'text/html; charset=utf-8' } }); } });
  assert.deepEqual(await client.imageResources(42), [{ modelId: 10, versionId: 11 }]);
  assert.equal(calls[0].url, 'https://civitai.com/images/42'); assert.equal(calls[0].options.redirect, 'error'); assert.ok(calls[0].options.signal instanceof AbortSignal); assert.equal(calls[0].options.headers.Authorization, undefined);
  await assert.rejects(client.imageResources('https://example.com'), /image ID/);
  const oversized = createCivitaiClient({ fetchImpl: async () => new Response('small body', { headers: { 'Content-Type': 'text/html', 'Content-Length': String(2 * 1024 * 1024 + 1) } }) });
  await assert.rejects(oversized.imageResources(42), /too large/);
  const json = createCivitaiClient({ fetchImpl: async () => Response.json({ body: 'wrong content' }) });
  await assert.rejects(json.imageResources(42), /image page/);
});
