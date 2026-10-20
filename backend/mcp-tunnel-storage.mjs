import { lstat, mkdir, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

export const tunnelFailure = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });
const unsafe = () => tunnelFailure(409, 'The AI connection storage path is redirected or unavailable.', 'MCP_STORAGE_UNSAFE');
const same = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;

// Check every ancestor, including the DATA boundary. A junction must never
// redirect credential storage, installation publication or cleanup elsewhere.
export async function inspectTunnelPath(target, { allowMissing = false, directory = false } = {}) {
  if (typeof target !== 'string' || !isAbsolute(target) || /[\0\r\n]/.test(target)) throw unsafe();
  const absolute = resolve(target), ancestors = [];
  for (let current = absolute; ; current = dirname(current)) {
    ancestors.unshift(current);
    if (dirname(current) === current) break;
  }
  for (const current of ancestors) {
    let info;
    try { info = await lstat(current); }
    catch (error) { if (error.code === 'ENOENT' && allowMissing) return absolute; throw unsafe(); }
    if (info.isSymbolicLink() || (current !== absolute || directory) && !info.isDirectory()) throw unsafe();
    if (!same(await realpath(current), current)) throw unsafe();
  }
  return absolute;
}

export async function ensureTunnelDirectory(target) {
  const absolute = await inspectTunnelPath(target, { allowMissing: true, directory: true });
  try { await lstat(absolute); return inspectTunnelPath(absolute, { directory: true }); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const parent = dirname(absolute);
  if (parent !== absolute) await ensureTunnelDirectory(parent);
  try { await mkdir(absolute, { mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw unsafe(); }
  return inspectTunnelPath(absolute, { directory: true });
}

export function tunnelChildPath(root, ...segments) {
  const base = resolve(root), target = resolve(base, ...segments), local = relative(base, target);
  if (!local || isAbsolute(local) || local === '..' || local.startsWith('..' + sep)) throw unsafe();
  return target;
}
