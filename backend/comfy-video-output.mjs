import { mkdir, lstat, realpath, open, unlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

// SaveVideo receives API values literally: Comfy's browser does not expand
// date/widget placeholders for this path. Check it before any GPU work.
export async function preflightVideoOutput({ prefix, location, beforeMutation }) {
  if (typeof prefix !== 'string' || !prefix || prefix.length > 2048) throw fail(400, 'Choose a valid video save folder.');
  const parts = prefix.replaceAll('\\', '/').split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || /[<>:"|?*%\x00-\x1f]/.test(part) || /[ .]$/.test(part) || reserved.test(part))) {
    throw fail(400, 'The video save path contains an invalid folder name. Choose another save folder.');
  }
  if (!location?.browseable || !location.root) return { checked: false, prefix, folder: parts.slice(0, -1).join('/') };
  let probe, guardError;
  const guard = async () => { try { await beforeMutation?.(); } catch (error) { guardError = error; throw error; } };
  try {
    const configured = await lstat(location.root);
    if (!configured.isDirectory() || configured.isSymbolicLink()) throw new Error('The output location must be a real directory.');
    const root = await realpath(location.root);
    if (!(await lstat(root)).isDirectory()) throw new Error('The output location is not a directory.');
    let folder = root;
    for (const part of parts.slice(0, -1)) {
      folder = join(folder, part);
      await guard();
      await mkdir(folder).catch(error => { if (error.code !== 'EEXIST') throw error; });
      const info = await lstat(folder);
      if (!info.isDirectory() || info.isSymbolicLink() || resolve(await realpath(folder)) !== resolve(folder)) throw new Error('A save subfolder redirects outside the selected output location.');
    }
    const currentRoot = await lstat(location.root);
    if (currentRoot.isSymbolicLink() || await realpath(location.root) !== root) throw new Error('The output location moved during the save check.');
    await guard();
    probe = join(folder, `.awiw-video-write-${randomUUID()}.tmp`);
    const handle = await open(probe, 'wx');
    try { await handle.writeFile('AWIW video save check'); } finally { await handle.close(); }
    await unlink(probe); probe = null;
    return { checked: true, prefix, folder };
  } catch (error) {
    if (error === guardError) throw error;
    throw fail(409, `The video cannot be saved in this folder. Generation has not started. ${error.message}`);
  } finally {
    // Only remove this operation's exclusive probe, never user output files.
    if (probe) await unlink(probe).catch(() => {});
  }
}
