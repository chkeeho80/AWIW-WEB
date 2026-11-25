import { DatabaseSync } from 'node:sqlite';
import { lstat, readdir, realpath, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { plainRecoveryPath } from './comfy-recovery-storage.mjs';
import { readStartupState } from './saved-work-startup.mjs';

const musicVideoFile = /^[a-f0-9-]{36}\.json$/;
const names = new Set(['director', 'film', 'radioAi', 'musicVideo', 'voice', 'musicAi', 'videoIdeas', 'imageRemix', 'promptReferences', 'synavique', 'composerWorks', 'characterStudio', 'editVideo', 'directorCanvas', 'blenderHouses']);
const unavailable = workspace => Object.assign(new Error('Saved workspace state could not be checked. Retry preparing this workspace; its original files were preserved.'),
  { statusCode: 503, code: 'workspace_recovery_unavailable', workspace });
const samePath = (left, right) => process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
const exists = async filename => lstat(filename).catch(error => { if (error.code === 'ENOENT') return null; throw error; });

// The check never creates a store, migrates a schema, reads a saved story, or
// resumes a job. Known pending state asks the existing owner to do its normal
// recovery. Missing stores are idle; inaccessible/invalid stores are not.
async function databasePending(filename, query) {
  await plainRecoveryPath(dirname(filename), { allowMissing: true });
  const before = await exists(filename);
  if (!before) return false;
  for (const suffix of ['', '-wal', '-shm']) {
    const file = filename + suffix, info = suffix ? await exists(file) : before;
    if (info && (!info.isFile() || info.isSymbolicLink() || !samePath(await realpath(file), file))) throw new Error('Invalid saved state boundary.');
  }
  let db;
  try {
    db = new DatabaseSync(filename, { readOnly: true });
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000;');
    const opened = await lstat(filename);
    if (!opened.isFile() || opened.isSymbolicLink() || opened.dev !== before.dev || opened.ino !== before.ino) throw new Error('Saved state moved.');
    const table = name => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
    const column = (name, field) => db.prepare(`PRAGMA table_info(${name})`).all().some(item => item.name === field);
    return query(db, table, column);
  } finally { db?.close(); }
}

const activeTable = (table, states) => (db, hasTable) => hasTable(table)
  && Boolean(db.prepare(`SELECT 1 FROM ${table} WHERE status IN (${states.map(() => '?').join(',')}) LIMIT 1`).get(...states));

function directorPending(db, hasTable, hasColumn) {
  if (hasTable('director_projects')) {
    // Legacy rows need the owner's one-time, archive-aware state projection.
    // A same-row marker is updated with the existing project transaction; no
    // separate index or copied project history can drift from the commit.
    if (!hasColumn('director_projects', 'startup_pending')) return true;
    if (db.prepare('SELECT 1 FROM director_projects WHERE startup_pending IS NULL OR startup_pending NOT IN (0,1) OR startup_pending=1 LIMIT 1').get()) return true;
  }
  for (const table of ['director_external_operations', 'director_external_film_operations'])
    if (activeTable(table, ['queued', 'running', 'canceling', 'unknown'])(db, hasTable)) return true;
  return false;
}

export async function workspaceNeedsRecovery(name, { dataDir } = {}) {
  if (!names.has(name)) throw Object.assign(new Error('This workspace is not supported.'), { statusCode: 400, code: 'workspace_unknown' });
  // A Blender house is reopened on demand; its unfinished native render can be resumed from the project.
  if (name === 'blenderHouses') return false;
  // The Director canvas keeps nothing unfinished across a restart: what was being made is marked as not made when it loads.
  if (name === 'composerWorks' || name === 'characterStudio' || name === 'directorCanvas') return false;
  try {
    const root = await plainRecoveryPath(dataDir, { allowMissing: true });
    if(name==='editVideo'){
      const directory=join(root,'edit-video'),filename=join(directory,'state.json');
      await plainRecoveryPath(directory,{allowMissing:true});const info=await exists(filename);if(!info)return false;
      if(!info.isFile()||info.isSymbolicLink()||info.size>64*1024**2||!samePath(await realpath(filename),filename))throw new Error('Invalid editing state boundary.');
      const value=JSON.parse(await readFile(filename,'utf8'));if(value.version!==1||!Array.isArray(value.jobs))throw new Error('Invalid editing state.');
      return value.jobs.some(job=>['queued','running'].includes(job.status));
    }
    if (name === 'radioAi' || name === 'voice') {
      const filename = name === 'radioAi' ? join(root, 'radio-ai', 'runs.json') : join(root, 'voice', 'state.json');
      const state = await readStartupState(filename, name === 'radioAi' ? 'radio-ai' : 'voice');
      return Boolean(state.hasPending || state.legacy);
    }
    if (name === 'musicVideo' || name === 'film') {
      const owner = name === 'film' ? 'film' : 'music-video', directory = join(root, owner);
      await plainRecoveryPath(directory, { allowMissing: true });
      const info = await exists(directory);
      if (!info) return false;
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Invalid saved state directory.');
      for (const filename of (await readdir(directory)).filter(value => musicVideoFile.test(value))) {
        const state = await readStartupState(join(directory, filename), owner);
        if (state.hasPending || state.legacy || state.missing) return true;
      }
      return false;
    }
    const definitions = {
      musicAi: ['music-ai.sqlite3', activeTable('music_ai_runs', ['queued', 'running'])],
      videoIdeas: ['video-ideas.sqlite3', activeTable('video_idea_runs', ['queued', 'running'])],
      imageRemix: ['image-remix.sqlite3', activeTable('image_remix_runs', ['queued', 'running'])],
      promptReferences: ['prompt-references/references.sqlite3', (db, hasTable) => hasTable('jobs')
        && Boolean(db.prepare("SELECT 1 FROM jobs WHERE json_extract(payload,'$.status')='running' LIMIT 1").get())],
      synavique: ['synavique/synavique.sqlite', (db, hasTable) => hasTable('messages') && hasTable('rooms')
        && Boolean(db.prepare("SELECT 1 FROM messages m JOIN rooms r ON r.id=m.room_id WHERE m.status='streaming' AND r.deleted_at IS NULL LIMIT 1").get())],
      director: ['director/director.sqlite3', directorPending],
    };
    const [filename, query] = definitions[name];
    return Boolean(await databasePending(resolve(root, filename), query));
  } catch { throw unavailable(name); }
}
