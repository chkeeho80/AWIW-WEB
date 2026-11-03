export const CHARACTER_PACK_EXTENSION = '.awiw-character-pack';
export const CHARACTER_PACK_MIME = 'application/vnd.awiw.character-pack+json';
export const CHARACTER_PACK_MAX_BYTES = 64 * 1024 * 1024;
const validPack = pack => pack && typeof pack === 'object' && !Array.isArray(pack) && pack.format === 'awiw-character-pack' && pack.version === 1 && pack.character && Array.isArray(pack.media);
const failure = (message, code = 'CHARACTER_PACK_INVALID') => Object.assign(new Error(message), { code });
async function request(fetcher, path, body, signal) {
  const response = await fetcher(path, { method: 'POST', ...(signal ? { signal } : {}), headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) });
  let result;
  try { result = await response.json(); } catch { throw failure('The application returned an unreadable character pack reply.', 'CHARACTER_PACK_REPLY_INVALID'); }
  if (!response.ok) throw Object.assign(new Error(result?.error?.message || 'The character pack operation did not finish.'), { status: response.status, code: result?.error?.code || 'CHARACTER_PACK_FAILED', details: result?.error?.details });
  return result;
}
export async function exportCharacterPack({ fetcher = (...args) => fetch(...args), id, signal } = {}) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id)) throw failure('Choose a saved character.');
  const pack = await request(fetcher, '/api/character-studio/pack/export', { id }, signal);
  if (!validPack(pack)) throw failure('The application returned an invalid character pack.', 'CHARACTER_PACK_REPLY_INVALID');
  const text = JSON.stringify(pack);
  if (new TextEncoder().encode(text).length > CHARACTER_PACK_MAX_BYTES) throw failure('Character packs must fit within 64 MiB.', 'CHARACTER_PACK_TOO_LARGE');
  return { pack, text, filename: 'awiw-character-' + id + CHARACTER_PACK_EXTENSION, mime: CHARACTER_PACK_MIME };
}
/** File parsing is local; the server validates every checksum and decoded image before writing anything. */
export async function readCharacterPack(file) {
  if (!file || typeof file.text !== 'function' || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > CHARACTER_PACK_MAX_BYTES) throw failure('Choose a character pack no larger than 64 MiB.', 'CHARACTER_PACK_TOO_LARGE');
  const text = await file.text();
  if (new TextEncoder().encode(text).length > CHARACTER_PACK_MAX_BYTES) throw failure('Character packs must fit within 64 MiB.', 'CHARACTER_PACK_TOO_LARGE');
  let pack; try { pack = JSON.parse(text); } catch { throw failure('This file is not valid character pack JSON.'); }
  if (!validPack(pack)) throw failure('Choose an AWIW character pack version 1.');
  return pack;
}
export async function importCharacterPack({ fetcher = (...args) => fetch(...args), pack, signal } = {}) {
  if (!validPack(pack)) throw failure('Choose an AWIW character pack version 1.');
  const bytes = new TextEncoder().encode(JSON.stringify(pack)).length;
  if (bytes > CHARACTER_PACK_MAX_BYTES) throw failure('Character packs must fit within 64 MiB.', 'CHARACTER_PACK_TOO_LARGE');
  return request(fetcher, '/api/character-studio/pack/import', { pack }, signal);
}
