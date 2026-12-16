// Folders left out of a registered folder (2026-12-16). A whole folder (ComfyUI's models, an output folder) can be
// registered at once and the folders inside it that should not stand in AWIW are left out by name. What is left out is
// never read, and what was already read from it is taken out; the files themselves are never touched.
import path from 'node:path';
import { fail as appFail } from './app-error.mjs';

const MAX_EXCLUDED = 200, MAX_LENGTH = 400;
const fail = message => appFail(400, message);
const caseless = process.platform === 'win32';
const keyOf = value => caseless ? value.toLowerCase() : value;

// A folder inside the registered one, written with forward slashes: "loras/old" (never absolute, never "..").
export function cleanExcludedFolder(value) {
  if (typeof value !== 'string') throw fail('Name a folder inside the registered folder.');
  const clean = value.replaceAll('\\', '/').split('/').filter(Boolean).join('/');
  if (!clean || clean.length > MAX_LENGTH || /^[A-Za-z]:/.test(value) || /^[\\/]/.test(value) || /[\x00-\x1f<>:"|?*]/.test(clean)
    || clean.split('/').some(part => part === '.' || part === '..')) throw fail('Name a folder inside the registered folder.');
  return clean;
}

// The list as kept: no repeats, and nothing inside a folder that is already left out.
export function normalizeExcludedFolders(list) {
  if (!Array.isArray(list) || list.length > MAX_EXCLUDED) throw fail(`Leave out at most ${MAX_EXCLUDED} folders.`);
  const cleaned = [...new Map(list.map(cleanExcludedFolder).map(folder => [keyOf(folder), folder])).values()].sort((a, b) => a.length - b.length || a.localeCompare(b));
  const kept = []; for (const folder of cleaned) if (!kept.some(parent => isInsideFolder(folder, parent))) kept.push(folder);
  return kept.sort((a, b) => a.localeCompare(b));
}

export function isInsideFolder(relative, folder) {
  const a = keyOf(String(relative).replaceAll('\\', '/').replace(/^\/+|\/+$/g, '')), b = keyOf(folder);
  return a === b || a.startsWith(b + '/');
}

// Is this path (a file or a folder, relative to the registered folder or absolute below it) left out?
export function isExcludedPath(root, target, excluded) {
  if (!excluded?.length) return false;
  const relative = path.isAbsolute(target) ? path.relative(root, target) : target;
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return false;
  return excluded.some(folder => isInsideFolder(relative, folder));
}

export function readExcludedFolders(text) {
  try { const list = JSON.parse(text || '[]'); return Array.isArray(list) ? list.filter(value => typeof value === 'string') : []; } catch { return []; }
}
