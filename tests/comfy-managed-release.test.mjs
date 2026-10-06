import test from 'node:test';
import assert from 'node:assert/strict';
import { MANAGED_COMFY_PROFILE } from '../backend/comfy-managed-provision.mjs';
import { resolveManagedComfyRelease, validateManagedSoftware } from '../backend/comfy-managed-release.mjs';

const commit = 'a'.repeat(40), tag = 'v0.39.1';
const request = responses => async (url, options) => {
  assert.ok(url.startsWith('https://api.github.com/repos/Comfy-Org/ComfyUI/'));
  assert.equal(options.redirect, 'error');
  const value = responses.shift(); return value instanceof Response ? value : Response.json(value);
};
test('latest stable admission resolves its tag to an immutable commit and keeps reviewed runtime archives', async () => {
  const result = await resolveManagedComfyRelease({ fallback: MANAGED_COMFY_PROFILE, fetchImpl: request([
    { tag_name: tag, draft: false, prerelease: false, target_commitish: 'master' }, { object: { type: 'commit', sha: commit } },
  ]), now: () => 1234 });
  assert.equal(result.software.comfyTag, tag); assert.equal(result.software.comfyCommit, commit);
  assert.deepEqual(result.software.python, MANAGED_COMFY_PROFILE.python);
  assert.equal(result.release.compatibility, 'pending-installation-check');
  assert.equal(result.release.selection, 'latest-stable');
});
test('annotated tags are dereferenced rather than recording the tag object SHA as a commit', async () => {
  const result = await resolveManagedComfyRelease({ fallback: MANAGED_COMFY_PROFILE, fetchImpl: request([
    { tag_name: tag }, { object: { type: 'tag', sha: 'b'.repeat(40) } }, { object: { type: 'commit', sha: commit } },
  ]) });
  assert.equal(result.software.comfyCommit, commit);
});
for (const release of [{ tag_name: '--upload-pack=bad' }, { tag_name: tag, prerelease: true }, { tag_name: tag, draft: true }])
  test(`unsafe or nonstable release ${JSON.stringify(release)} falls back with explicit reason before source execution`, async () => {
    const result = await resolveManagedComfyRelease({ fallback: MANAGED_COMFY_PROFILE, fetchImpl: request([release]) });
    assert.equal(result.release.selection, 'bundled-fallback'); assert.match(result.release.reason, /not a stable version tag/);
    assert.deepEqual(result.software, MANAGED_COMFY_PROFILE);
  });
test('network failure does not claim latest lookup or compatibility succeeded', async () => {
  const result = await resolveManagedComfyRelease({ fallback: MANAGED_COMFY_PROFILE, fetchImpl: request([new Response('', { status: 503 })]) });
  assert.match(result.release.reason, /503/); assert.equal(result.release.compatibility, 'pending-installation-check');
});
test('canceled discovery cannot silently admit a fallback installation', async () => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(resolveManagedComfyRelease({ fallback: MANAGED_COMFY_PROFILE, signal: controller.signal, fetchImpl: () => assert.fail('No request after cancel.') }), { name: 'AbortError' });
});
test('release selection cannot substitute tool archives or runtime package versions', () => {
  assert.throws(() => validateManagedSoftware({ ...MANAGED_COMFY_PROFILE, python: { url: 'https://other.invalid' } }, MANAGED_COMFY_PROFILE), /profile differs/);
  assert.throws(() => validateManagedSoftware({ ...MANAGED_COMFY_PROFILE, repository: 'https://other.invalid/repository' }, MANAGED_COMFY_PROFILE), /identity is invalid/);
});
