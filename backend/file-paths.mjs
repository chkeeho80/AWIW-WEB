// Small file facts every part of the server compares the same way: whether a path is inside a folder,
// the key a path is compared by (Windows paths ignore letter case) and a file's change signature.
import path from 'node:path';

/** The form two paths are compared in: absolute, and on Windows without letter case. */
export const pathKey = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
/** A path relative to a registered folder, in the form the catalogs store as relative_key. */
export const relativeKey = relative => process.platform === 'win32' ? relative.toLowerCase() : relative;
const offset = (root, value) => path.relative(pathKey(root), pathKey(value));
const below = relative => relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
/** The path is the folder itself or anything inside it. */
export const containsPath = (root, value) => { const relative = offset(root, value); return relative === '' || below(relative); };
/** The path is inside the folder, never the folder itself (what may be written, moved or deleted there). */
export const strictlyInsidePath = (root, value) => { const relative = offset(root, value); return relative !== '' && below(relative); };
/** A file's identity (which file it is) and signature (that file, unchanged) from fs.stat(…, { bigint: true }). */
export const fileIdentity = info => [info.dev, info.ino].map(String).join(':');
export const fileSignature = info => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].map(String).join(':');
/** The same signature from a plain fs.stat (milliseconds). Saved films, film-project trash and audio uploads keep this form
 * in their records, so it stays; the rest use it to see that a file did not change while it was read. */
export const fileSignatureMs = info => [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':');
/** That the file's content is unchanged (bigint stat): a move or a new link changes ctime, not this. */
export const fileContentSignature = info => [info.dev, info.ino, info.size, info.mtimeNs].map(String).join(':');
