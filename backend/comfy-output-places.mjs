import { stat } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';

// Where a job's saved result lies. `root` is the output folder ComfyUI saved into; a result moved within it carries its
// new folder and name, one moved out of it (another drive) its full path in `movedTo`. `movedFrom` keeps the place
// ComfyUI recorded, so reading ComfyUI's history again does not put the old place back.
const recorded = file => String(file.subfolder || '').replaceAll('\\', '/') + '/' + file.filename;
const within = (root, path) => { const local = relative(root, path); return local && !local.startsWith('..') && !isAbsolute(local) ? local : ''; };

export function outputPlace(root, file) {
  if (file?.type !== 'output' || typeof file.filename !== 'string' || !file.filename) return '';
  if (file.movedTo) return file.movedTo;
  const path = resolve(root, String(file.subfolder || ''), file.filename);
  return within(root, path) ? path : '';
}

export function moveOutput(root, file, to) {
  const local = within(root, to);
  file.movedFrom ||= recorded(file);
  if (local) { const parts = local.split(/[\\/]/); file.filename = parts.pop(); file.subfolder = parts.join('/'); delete file.movedTo; }
  else file.movedTo = to;
}

export const keepMoved = (files, known = []) => files.map((file, index) => known[index]?.movedFrom === recorded(file) ? known[index] : file);

// 'missing' only when the folder it should be in answers: a drive that is not connected is not a deleted result.
export async function outputState(root, file) {
  const path = outputPlace(root, file);
  if (!path) return { state: 'unknown' };
  const folder = file.movedTo ? dirname(path) : root;
  try { if (!(await stat(folder)).isDirectory()) return { state: 'unknown' }; } catch { return { state: 'unknown' }; }
  try { return (await stat(path)).isFile() ? { state: 'present', path } : { state: 'unknown' }; }
  catch (error) { return error.code === 'ENOENT' ? { state: 'missing' } : { state: 'unknown' }; }
}
