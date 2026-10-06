import {fail, hashIdentity} from './civitai-client.mjs';

const MAX_KNOWN_VERSIONS = 8;

// A by-hash response can point at a withdrawn upload with an empty file list.
// A known version is only a lookup hint: re-read it and verify the full digest.
export async function resolveCivitaiHash(client, identity, {signal, knownVersionIds = () => []} = {}) {
  const input = hashIdentity(identity.algorithm, identity.digest);
  let unmatched;
  try { return await client.resolve(input, {signal}); }
  catch (error) {
    if (error.statusCode !== 404 || input.algorithm !== 'SHA256') throw error;
    unmatched = error;
  }
  signal?.throwIfAborted();
  const ids = [...new Set(knownVersionIds())].filter(id => Number.isSafeInteger(id) && id > 0);
  if (ids.length > MAX_KNOWN_VERSIONS) throw Object.assign(fail(409, 'Multiple known Civitai versions have this hash; select an exact file.'), {reasonCode:'hash-ambiguous'});
  const matches = [];
  for (const id of ids) {
    signal?.throwIfAborted();
    let version;
    try { version = await client.version(id, {signal}); }
    catch (error) { if (error.statusCode === 404) continue; throw error; }
    for (const file of version.files || []) if (file.hashes?.SHA256 === input.digest) matches.push({version, file});
    if (matches.length > 1) throw Object.assign(fail(409, 'Multiple returned Civitai files have this hash; an exact file could not be selected.'), {reasonCode:'hash-ambiguous'});
  }
  signal?.throwIfAborted();
  if (!matches.length) throw unmatched;
  return {identity:input, versions:[matches[0].version], fileId:matches[0].file.id};
}
