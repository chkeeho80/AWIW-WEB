// AWIW releases are discovered through the official repository only. Release
// metadata never supplies a host, credential, command, or installation path.
const approvedRepository = 'chkeeho80/AWIW-WEB';
const commitPattern = /^[a-f0-9]{40}$/;
const metadataLimit = 6 * 1024 * 1024;
const textLimit = 128 * 1024;
const fail = (code, message, statusCode = 502, extra = {}) => Object.assign(new Error(message), { code, statusCode, ...extra });
const plainText = (value, limit) => (typeof value === 'string' ? value : '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, limit);

export function parseUpdateVersion(value) {
  if (typeof value !== 'string' || value.length > 150) return null;
  const match = /^(?:v)?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(value);
  if (!match) return null;
  const parts = match.slice(1, 4).map(Number), prerelease = match[4]?.split('.') || [];
  if (parts.some(part => !Number.isSafeInteger(part)) || prerelease.some(part => /^\d+$/.test(part) && /^0\d/.test(part))) return null;
  return { value: value.replace(/^v/, ''), parts, prerelease };
}

export function compareUpdateVersions(left, right) {
  const a = typeof left === 'string' ? parseUpdateVersion(left) : left;
  const b = typeof right === 'string' ? parseUpdateVersion(right) : right;
  if (!a || !b) throw fail('update_version_invalid', 'Use a valid AWIW release version.', 400);
  for (let index = 0; index < 3; index++) if (a.parts[index] !== b.parts[index]) return a.parts[index] > b.parts[index] ? 1 : -1;
  if (!a.prerelease.length || !b.prerelease.length) return a.prerelease.length ? -1 : b.prerelease.length ? 1 : 0;
  for (let index = 0; index < Math.max(a.prerelease.length, b.prerelease.length); index++) {
    const x = a.prerelease[index], y = b.prerelease[index];
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
    if (x === y) continue;
    const numericX = /^\d+$/.test(x), numericY = /^\d+$/.test(y);
    if (numericX !== numericY) return numericX ? -1 : 1;
    if (numericX && x.length !== y.length) return x.length > y.length ? 1 : -1;
    return x > y ? 1 : -1;
  }
  return 0;
}

async function boundedJson(response) {
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > metadataLimit) {
    await response.body?.cancel().catch(() => {});
    throw fail('update_metadata_too_large', 'Official AWIW release information exceeded its size limit.');
  }
  if (!response.body) throw fail('update_metadata_invalid', 'Official AWIW release information was empty.');
  const reader = response.body.getReader(), chunks = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > metadataLimit) {
        await reader.cancel().catch(() => {});
        throw fail('update_metadata_too_large', 'Official AWIW release information exceeded its size limit.');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  try { return JSON.parse(Buffer.concat(chunks, size).toString('utf8')); }
  catch { throw fail('update_metadata_invalid', 'Official AWIW release information was not valid JSON.'); }
}

function retryDelay(headers, now) {
  const after = headers.get('retry-after'), seconds = Number(after);
  if (after && Number.isFinite(seconds) && seconds > 0) return Math.min(3600, Math.ceil(seconds));
  const reset = Number(headers.get('x-ratelimit-reset'));
  return Number.isFinite(reset) && reset * 1000 > now ? Math.min(3600, Math.ceil((reset * 1000 - now) / 1000)) : 60;
}

export function createReleaseCatalog({ fetchImpl = fetch, repository = approvedRepository, version = '0.2.0', channel = 'preview',
  now = Date.now, cacheMs = 300000, timeoutMs = 15000 } = {}) {
  if (repository !== approvedRepository || typeof fetchImpl !== 'function' || typeof now !== 'function'
    || !parseUpdateVersion(version) || !['stable', 'preview'].includes(channel)
    || !Number.isSafeInteger(cacheMs) || cacheMs < 0 || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000)
    throw fail('update_catalog_configuration_invalid', 'The AWIW update catalog configuration is invalid.', 400);
  const api = 'https://api.github.com/repos/' + repository;
  let cached = null, cacheTime = 0, pending = null, backoff = null;

  async function request(path) {
    let response;
    try {
      response = await fetchImpl(api + path, { redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'AWIW-update-check', 'X-GitHub-Api-Version': '2022-11-28' } });
    } catch { throw fail('update_network_unavailable', 'AWIW could not reach the official release service. Check the connection and try again.', 503, { retryAfterSeconds: 60 }); }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
        const retryAfterSeconds = retryDelay(response.headers, now());
        throw fail('update_rate_limited', 'The official release service is temporarily limiting checks. Try again later.', 429, { retryAfterSeconds });
      }
      if ([401, 403, 404].includes(response.status))
        throw fail('update_catalog_unavailable', 'Public AWIW releases are not accessible. The repository may be private or no public release is available.', 503, { retryAfterSeconds: 60 });
      throw fail('update_catalog_unavailable', 'The official AWIW release service is temporarily unavailable. Try again later.', 503, { retryAfterSeconds: 60 });
    }
    try { return await boundedJson(response); }
    catch (error) {
      if (error?.code?.startsWith('update_')) throw error;
      throw fail('update_network_unavailable', 'AWIW could not finish reading the official release information. Try again later.', 503, { retryAfterSeconds: 60 });
    }
  }

  async function resolveCommit(tag) {
    let object = (await request('/git/ref/tags/' + encodeURIComponent(tag)))?.object;
    const visited = new Set();
    for (let depth = 0; object?.type === 'tag' && depth < 4; depth++) {
      if (!commitPattern.test(object.sha || '') || visited.has(object.sha))
        throw fail('update_release_identity_invalid', 'The AWIW release tag could not be pinned to an exact commit.');
      visited.add(object.sha);
      object = (await request('/git/tags/' + object.sha))?.object;
    }
    if (object?.type !== 'commit' || !commitPattern.test(object.sha || ''))
      throw fail('update_release_identity_invalid', 'The AWIW release tag could not be pinned to an exact commit.');
    return object.sha;
  }

  async function discover() {
    const candidates = [];
    // Do not use /latest: GitHub excludes pre-releases from that endpoint.
    // Bound the work; an incomplete catalog must not claim no update exists.
    for (let page = 1; page <= 3; page++) {
      const releases = await request('/releases?per_page=100&page=' + page);
      if (!Array.isArray(releases) || releases.length > 100) throw fail('update_metadata_invalid', 'Official AWIW releases did not contain a valid release list.');
      for (const release of releases) {
        const parsed = parseUpdateVersion(release?.tag_name);
        if (!parsed || release.draft !== false || typeof release.prerelease !== 'boolean' || !Number.isSafeInteger(release.id) || release.id < 1) continue;
        const prerelease = release.prerelease || parsed.prerelease.length > 0;
        if (channel === 'stable' && prerelease) continue;
        if (compareUpdateVersions(parsed, version) <= 0) continue;
        if (!Number.isFinite(Date.parse(release.published_at))) continue;
        candidates.push({ raw: release, parsed, prerelease });
      }
      if (releases.length < 100) break;
      if (page === 3) throw fail('update_catalog_incomplete', 'The official release list exceeded the supported check limit. Check the release page before updating.');
    }
    candidates.sort((a, b) => compareUpdateVersions(b.parsed, a.parsed) || b.raw.id - a.raw.id);
    const selected = candidates[0]; let release = null;
    if (selected) {
      const commitSha = await resolveCommit(selected.raw.tag_name);
      const raw = selected.raw;
      if (typeof raw.body === 'string' && raw.body.length > textLimit) throw fail('update_metadata_too_large', 'The AWIW release notes exceeded the supported size limit.');
      release = { id: String(raw.id), version: selected.parsed.value, name: plainText(raw.name, 240) || selected.parsed.value,
        publishedAt: new Date(raw.published_at).toISOString(), notes: plainText(raw.body, textLimit), prerelease: selected.prerelease,
        tag: raw.tag_name, commitSha, archiveUrl: 'https://codeload.github.com/' + repository + '/zip/' + commitSha };
    }
    return { current: { version: parseUpdateVersion(version).value, channel }, available: Boolean(release), release, checkedAt: new Date(now()).toISOString() };
  }

  return {
    async check({ force = false } = {}) {
      if (backoff && now() < backoff.until) throw Object.assign(new Error(backoff.error.message), backoff.error);
      if (pending) return structuredClone(await pending);
      if (!force && cached && now() - cacheTime < cacheMs) return structuredClone(cached);
      pending = discover().then(value => { cached = value; cacheTime = now(); backoff = null; return value; }).catch(error => {
        if (error.retryAfterSeconds) backoff = { until: now() + error.retryAfterSeconds * 1000,
          error: { code: error.code, statusCode: error.statusCode, message: error.message, retryAfterSeconds: error.retryAfterSeconds } };
        throw error;
      });
      try { return structuredClone(await pending); } finally { pending = null; }
    },
  };
}
