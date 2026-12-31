// Gives the AWIW nodes the SHA-256 of model files the library already knows. Saving a picture names its model by hash for
// Civitai, and the node reads the whole file for that once (minutes for a large model on a slow drive) unless its own list has it.
import { readFile, realpath, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const VERSION = 1; // HASH_CACHE_VERSION of the GenerationArchive node, whose file this is.
// File times in nanoseconds are larger than a JavaScript number holds exactly: they are kept as they are written.
const exact = (key, value, context) => key === 'mtime_ns' && context?.source ? JSON.rawJSON(context.source) : value;

/** @param {{ file: string, known: () => { path: string, signature: string, sha256: string }[] }} options */
export function createModelHashShare({ file, known }) {
  const places = new Map();
  let last = Promise.resolve();
  // The node looks a file up by its real path, links followed.
  const realPlace = async ({ path, signature }) => {
    const held = places.get(path);
    if (held?.signature === signature) return held.real;
    const real = await realpath(path).catch(() => null);
    if (real) places.set(path, { signature, real });
    return real;
  };
  async function write() {
    let text = '';
    try { text = await readFile(file, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    let list = null;
    try { list = JSON.parse(text, exact); } catch { /* Missing or damaged: the node would start a new one too. */ }
    if (list?.version !== VERSION || !list.files || typeof list.files !== 'object' || Array.isArray(list.files)) list = { version: VERSION, files: {} };
    let added = 0;
    for (const item of known()) {
      const [, , size, mtime] = item.signature.split(':'), real = await realPlace(item);
      const entry = real && list.files[real];
      if (!real || entry && String(entry.size) === size && entry.mtime_ns?.rawJSON === mtime && entry.sha256 === item.sha256) continue;
      list.files[real] = { mtime_ns: JSON.rawJSON(mtime), sha256: item.sha256, size: Number(size) };
      added += 1;
    }
    if (!added) return 0;
    await mkdir(dirname(file), { recursive: true });
    const staged = `${file}.${randomUUID()}.tmp`;
    await writeFile(staged, JSON.stringify(list, null, 2));
    await replaceAtomicFile(staged, file);
    return added;
  }
  /** Adds what the library knows and the list lacks; gives back how many files were added. */
  return () => (last = last.catch(() => {}).then(write));
}
