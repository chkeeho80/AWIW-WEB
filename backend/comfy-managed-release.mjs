import { fail as appFail } from './app-error.mjs';
// Resolve official releases at installation admission, then persist the exact
// revision. Resuming an installation never changes its selected release.
const api = 'https://api.github.com/repos/Comfy-Org/ComfyUI';
const repository = 'https://github.com/Comfy-Org/ComfyUI.git';
const tagPattern = /^v\d+\.\d+\.\d+$/;
const commitPattern = /^[a-f0-9]{40}$/;
const fail = message => appFail(502, message);

export function validateManagedSoftware(software, fallback) {
  if (software?.repository !== repository || !tagPattern.test(software.comfyTag || '')
    || software.comfyVersion !== software.comfyTag.slice(1) || !commitPattern.test(software.comfyCommit || ''))
    throw fail('The managed ComfyUI release identity is invalid.');
  // Upstream release metadata is allowed to select Comfy source only. Python,
  // tool archives and accelerator packages stay in the reviewed AWIW profile.
  for (const field of ['pythonVersion', 'torchVersion', 'torchvisionVersion', 'torchaudioVersion', 'git', 'python'])
    if (JSON.stringify(software[field]) !== JSON.stringify(fallback[field]))
      throw fail('The managed runtime profile differs from the reviewed AWIW package.');
  return software;
}

async function request(path, { fetchImpl, signal }) {
  const response = await fetchImpl(api + path, { signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(15000)]),
    redirect: 'error', headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'AWIW-managed-setup', 'X-GitHub-Api-Version': '2022-11-28' } });
  if (!response.ok) throw fail(`Official release lookup failed (${response.status}).`);
  const content = await response.text();
  if (content.length > 512 * 1024) throw fail('Official release metadata exceeded its size limit.');
  try { return JSON.parse(content); } catch { throw fail('Official release metadata was not valid JSON.'); }
}

export async function resolveManagedComfyRelease({ fallback, fetchImpl = fetch, signal, now = Date.now } = {}) {
  validateManagedSoftware(fallback, fallback);
  const checkedAt = new Date(now()).toISOString();
  try {
    signal?.throwIfAborted();
    const release = await request('/releases/latest', { fetchImpl, signal });
    if (release.draft || release.prerelease || !tagPattern.test(release.tag_name || ''))
      throw fail('The official release was not a stable version tag.');
    let object = (await request('/git/ref/tags/' + encodeURIComponent(release.tag_name), { fetchImpl, signal })).object;
    for (let depth = 0; object?.type === 'tag' && depth < 4; depth++) {
      if (!commitPattern.test(object.sha || '')) throw fail('The official tag identity was invalid.');
      object = (await request('/git/tags/' + object.sha, { fetchImpl, signal })).object;
    }
    if (object?.type !== 'commit' || !commitPattern.test(object.sha || '')) throw fail('The official release did not resolve to an exact commit.');
    const software = { ...structuredClone(fallback), comfyTag: release.tag_name, comfyVersion: release.tag_name.slice(1), comfyCommit: object.sha };
    validateManagedSoftware(software, fallback);
    return { software, release: { policy: 'latest-official-stable', selection: 'latest-stable', checkedAt,
      tag: software.comfyTag, commit: software.comfyCommit, publishedAt: release.published_at || null,
      url: `https://github.com/Comfy-Org/ComfyUI/releases/tag/${software.comfyTag}`, compatibility: 'pending-installation-check' } };
  } catch (error) {
    // Canceling release discovery must cancel admission, not admit a fallback.
    if (signal?.aborted || error.name === 'AbortError') throw error;
    return { software: structuredClone(fallback), release: { policy: 'latest-official-stable', selection: 'bundled-fallback', checkedAt,
      tag: fallback.comfyTag, commit: fallback.comfyCommit,
      url: `https://github.com/Comfy-Org/ComfyUI/releases/tag/${fallback.comfyTag}`,
      reason: `Latest stable release could not be confirmed. Using AWIW's pinned release: ${error.message}`,
      compatibility: 'pending-installation-check' } };
  }
}

export function managedFallbackSelection(job, fallback, reason, now = Date.now) {
  const attempted = { tag: job.software.comfyTag, commit: job.software.comfyCommit };
  return { software: structuredClone(fallback), release: { ...job.release, selection: 'bundled-fallback',
    tag: fallback.comfyTag, commit: fallback.comfyCommit, attempted, fallbackAt: new Date(now()).toISOString(),
    reason: `The latest stable candidate did not pass installation compatibility checks. Using AWIW's pinned release: ${reason}`,
    url: `https://github.com/Comfy-Org/ComfyUI/releases/tag/${fallback.comfyTag}`, compatibility: 'pending-installation-check' } };
}
