// The whole AWIW folder was moved or renamed: what its own files say about their place is brought to the new one, before
// anything opens them. Followed only when nothing of the app is left at the old place (a copy beside the first one is not a
// move). The place is written down last: cut off in between, this is done again at the next start.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ownFiles } from './damaged-files.mjs';

const RECORD = 'app-place.json';
const read = async file => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } };
const put = async (file, text) => { await writeFile(file + '.tmp', text); await rename(file + '.tmp', file); };
const inside = (parent, child) => { const way = relative(parent, child); return !way || !way.startsWith('..') && !isAbsolute(way); };

/** Changes the old folder to the new one wherever a text names it, however the slashes are written, capitals or not. */
export function placeChanger(from, to) {
  const parts = resolve(from).split(/[\\/]+/).filter(Boolean).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp('(?<![\\w-])' + parts.join('(\\\\{1,4}|/)') + '(?=[\\\\/"\'\\r\\n]|$)', 'gi'), target = resolve(to).split(/[\\/]+/).filter(Boolean);
  return text => text.replace(pattern, (found, slash = '\\') => {
    const place = target.join(slash);
    // Keys for comparing are kept in small letters.
    return found === found.toLowerCase() && /[a-z]/.test(found) && resolve(from) !== resolve(from).toLowerCase() ? place.toLowerCase() : place;
  });
}

function changeDatabase(file, change, from) {
  const db = new DatabaseSync(file), last = resolve(from).split(/[\\/]+/).filter(Boolean).at(-1).toLowerCase();
  try {
    const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    // A search index keeps its own tables; it follows the table it is made from.
    const indexes = rows.filter(row => /^CREATE VIRTUAL/i.test(row.sql)).map(row => row.name);
    db.function('awiw_moved', { deterministic: true }, change);
    db.exec('BEGIN IMMEDIATE');
    for (const { name } of rows) {
      if (indexes.some(index => name === index || name.startsWith(index + '_'))) continue;
      const table = '"' + name.replaceAll('"', '""') + '"';
      for (const column of db.prepare(`PRAGMA table_info(${table})`).all()) {
        const field = '"' + column.name.replaceAll('"', '""') + '"';
        db.prepare(`UPDATE OR IGNORE ${table} SET ${field}=awiw_moved(${field}) WHERE typeof(${field})='text' AND instr(lower(${field}),?)>0 AND awiw_moved(${field})<>${field}`).run(last);
      }
    }
    db.exec('COMMIT');
  } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; } finally { db.close(); }
}

async function changeFile(file, change) {
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text === null) return false;
  const changed = change(text);
  if (changed !== text) await put(file, changed);
  return changed !== text;
}

/** The Python folders AWIW made (voices, lip sync, faces, its ComfyUI): Python finds its own files, and the shared packages, through these. */
export async function changePython(venv, change) {
  await changeFile(join(venv, 'pyvenv.cfg'), change);
  const site = join(venv, 'Lib', 'site-packages');
  for (const name of await readdir(site).catch(() => [])) if (/^awiw_.*\.pth$/.test(name)) await changeFile(join(site, name), change);
}

export async function followMovedAppFolder({ appRoot, dataDir, onTrouble = (file, error) => console.error(`AWIW was moved; ${file} still names the old folder: ${error.message}`) }) {
  const here = resolve(appRoot), record = join(dataDir, RECORD), native = join(here, 'runtimes', 'native');
  // Before the place was written down, only the built-in ComfyUI knew where it had been put.
  const owner = (await read(join(native, '.awiw-managed-install.json')))?.target;
  const kept = (await read(record))?.root ?? (typeof owner === 'string' && isAbsolute(owner) ? resolve(owner, '..', '..') : here);
  const from = typeof kept === 'string' && isAbsolute(kept) ? resolve(kept) : here;
  const same = from.toLowerCase() === here.toLowerCase();
  if (!same && !existsSync(join(from, 'server.mjs')) && !inside(from, here)) {
    const change = placeChanger(from, here), steps = [];
    for (const file of await ownFiles(dataDir)) if (file !== record) steps.push([file, () => /\.json$/i.test(file) ? changeFile(file, change) : changeDatabase(file, change, from)]);
    const runtimes = join(here, 'runtimes');
    for (const venv of ['voice/asr', 'voice/voxcpm', 'lipsync/venv', 'face-similarity/venv', 'native/ComfyUI/venv']) steps.push([venv, () => changePython(join(runtimes, venv), change)]);
    steps.push(['extra_model_paths.yaml', async () => {
      // AWIW may only rewrite this file later when it is as AWIW left it: its receipt goes along.
      const file = join(native, 'ComfyUI', 'extra_model_paths.yaml'), receipt = join(native, '.awiw-model-paths.json'), digest = text => createHash('sha256').update(text).digest('hex');
      const before = await readFile(file).catch(() => null), note = await readFile(receipt, 'utf8').catch(() => '');
      if (before && await changeFile(file, change) && note.includes(digest(before))) await put(receipt, note.replaceAll(digest(before), digest(await readFile(file))));
    }]);
    for (const [name, step] of steps) try { await step(); } catch (error) { onTrouble(name, error); }
  } else if (!same) return { from, moved: false };
  if (kept !== here || !existsSync(record)) await put(record, JSON.stringify({ root: here }));
  return { from, moved: !same };
}
