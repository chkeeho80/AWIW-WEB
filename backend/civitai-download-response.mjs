import { fail, networkFailure } from './civitai-client.mjs';

// What a refusal of Civitai itself means for the person. A storage server's refusal says nothing they could act on.
const refusal = status => status === 401 ? fail(401, 'Civitai asks for a key to download this file. Put your Civitai key in Settings, or a new one if it is there already.')
  : status === 403 ? fail(403, 'Civitai does not allow this download. The model may still be in early access, or its maker closed it.')
  : [404, 410].includes(status) ? fail(404, 'This file is no longer on Civitai.')
  : status === 429 ? fail(429, 'Civitai is receiving too many requests. Wait a little, then try again.')
  : fail(502, 'The model download could not start.');

// The native downloader never receives provider URLs or credentials. Each of
// its range requests passes this same redirect and authorization boundary.
export async function openCivitaiDownload({ versionId, file, baseUrl, tokenProvider, fetchImpl, signal, range, onRequest }) {
  const params = new URLSearchParams({ type: file.type });
  if (file.format) params.set('format', file.format);
  if (file.precision) params.set('fp', file.precision);
  if (file.size) params.set('size', file.size);
  let url = baseUrl + '/api/download/models/' + versionId + '?' + params;
  for (let attempt = 0; attempt < 5; attempt++) {
    signal?.throwIfAborted(); const parsed = new URL(url), first = parsed.origin === new URL(baseUrl).origin;
    const allowed = first || parsed.protocol === 'https:' && !parsed.port && /(^|\.)civitai\.com$|(^|\.)civitai\.red$|\.r2\.cloudflarestorage\.com$|\.amazonaws\.com$/.test(parsed.hostname);
    if (!allowed || parsed.username || parsed.password) throw fail(502, 'The download redirected to an unsupported host.');
    await onRequest?.();
    let response;
    try { response = await fetchImpl(url, { redirect: 'manual', signal, headers: { 'Accept-Encoding': 'identity', ...(first && tokenProvider()?{ Authorization: 'Bearer ' + tokenProvider() }:{}), ...(range ? { Range: range } : {}) } }); }
    catch (error) { if (signal?.aborted) throw error; throw networkFailure(error); }
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get('location'); await response.body?.cancel().catch(() => {});
      if (!location) throw fail(502, 'The download redirect did not identify a destination.');
      url = new URL(location, url).href; continue;
    }
    if (!response.ok || !response.body) { await response.body?.cancel().catch(() => {}); throw refusal(first ? response.status : 0); }
    return response;
  }
  throw fail(502, 'The model download redirected too many times.');
}
