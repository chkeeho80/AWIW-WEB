// Deliberately not an upload API. This owner can only prepare/read/decide a
// no-upload probe through one currently owned managed ChatGPT connection.
const PREFIX = '/api/youtube/approval-probe/';
const noStore = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
const failure = (statusCode, code) => Object.assign(new Error('The approval card request could not be accepted.'), { statusCode, code });
export function createYouTubeApprovalProbeHttp({ probe, authorizeKey }) {
  if (!probe || typeof authorizeKey !== 'function') throw new TypeError('Use a private approval probe owner.');
  return {
    async handle({ method, path, body, signal, approvalCardKey }) {
      if (!path.startsWith(PREFIX)) return null;
      const authorization = authorizeKey(approvalCardKey);
      if (!authorization?.principal) throw failure(403, 'youtube_approval_probe_forbidden');
      if (method !== 'POST' || !['prepare', 'status', 'decide'].includes(path.slice(PREFIX.length))) throw failure(400, 'youtube_approval_probe_invalid_request');
      const options = { principal: authorization.principal, ...(signal ? { signal } : {}) };
      let data;
      if (path === PREFIX + 'prepare') data = await probe.prepare(body, options);
      else if (path === PREFIX + 'decide') data = await probe.decide(body, options);
      else {
        if (!body || Object.getPrototypeOf(body) !== Object.prototype || Object.keys(body).length !== 1 || typeof body.probeId !== 'string') throw failure(400, 'youtube_approval_probe_invalid_request');
        data = await probe.status(body.probeId, options);
      }
      return { data, headers: noStore };
    },
    close: () => probe.close(),
  };
}
