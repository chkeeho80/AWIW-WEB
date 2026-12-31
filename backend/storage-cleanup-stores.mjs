// What AWIW's cleanup works on, store by store: the caches it may trim to a cap, the logs it may drop by date, the
// working-copy stores (which files are copies, which record each one has, what a copy links to) and every record
// that can own a copy. The engine in storage-cleanup.mjs treats them all the same way.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { managedComfyPaths } from './comfy-managed-paths.mjs';
import { copyTokens, findReferences, folderUsage, sqliteRecords } from './storage-cleanup.mjs';
import { ownBytes } from './shared-files.mjs';

const GB = 1e9;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const bare = id => id.match(new RegExp(UUID))?.[0];
const missing = error => error?.code === 'ENOENT';
async function names(directory) { try { return await fs.readdir(directory, { withFileTypes: true }); } catch (error) { if (missing(error)) return []; throw error; } }
async function fileFacts(file) { try { const info = await fs.lstat(file); return info.isFile() ? info : null; } catch (error) { if (missing(error)) return null; throw error; } }

// Copies named <id>.<ext>, several files per id allowed (a reference keeps .json and .mp4/.wav; before 2026-12-23 also
// .original). A copy's age is that of its newest file (or record), so anything touched within the last days counts as young.
function fileStore({ key, label, root, pattern, tokens = id => [id, bare(id)].filter(Boolean), why }) {
  return { key, label, roots: [root], why,
    async list() {
      const byId = new Map();
      for (const entry of await names(root)) {
        const match = entry.isFile() && entry.name.match(pattern); if (!match) continue;
        const file = path.join(root, entry.name), info = await fileFacts(file); if (!info) continue;
        const copy = byId.get(match[1]) || { id: match[1], tokens: tokens(match[1]), files: [], bytes: 0, createdMs: 0 };
        copy.files.push(file); copy.bytes += ownBytes(info); copy.createdMs = Math.max(copy.createdMs, info.mtimeMs); byId.set(match[1], copy);
      }
      return [...byId.values()];
    } };
}
// Copies whose record is a row (the edit picture stores check each file's size and hash against it): the row is read
// with the file, it names its picture (source_id) and what it was made from, and it leaves and comes back with the file.
function rowStore({ key, label, root, database, table, pattern, why }) {
  const records = sqliteRecords({ database, table });
  return { key, label, roots: [root], records, why,
    async list() {
      const rows = new Map();
      if (await fileFacts(database)) {
        const db = new DatabaseSync(database, { readOnly: true });
        try { db.exec('PRAGMA busy_timeout=5000'); for (const row of db.prepare(`SELECT * FROM "${table}"`).iterate()) rows.set(row.id, row); } finally { db.close(); }
      }
      const copies = [];
      for (const entry of await names(root)) {
        const match = entry.isFile() && entry.name.match(pattern); if (!match) continue;
        const file = path.join(root, entry.name), info = await fileFacts(file); if (!info) continue;
        const row = rows.get(match[1]); let created = info.mtimeMs, links = [];
        if (row) { let data = {}; try { data = JSON.parse(row.data); } catch { /* an unreadable row only gives its file time */ }
          const at = Date.parse(data.createdAt); if (Number.isFinite(at)) created = Math.max(created, at);
          links = [...copyTokens(JSON.stringify(row))].filter(token => token !== match[1]); }
        copies.push({ id: match[1], tokens: [match[1], bare(match[1])].filter(Boolean), files: [file], bytes: ownBytes(info), createdMs: created, links });
      }
      return copies;
    } };
}

// What an HDR export left in AWIW's ComfyUI: its input and its two working files, all named by one id. (An export clears
// them itself now; these are from before, or from one that was cut short.)
function hdrStore({ input, output }) {
  return { key: 'hdr-exports', label: ['Working files of HDR exports', 'HDR 내보내기 작업 파일'], roots: [input, output],
    async list() {
      const byId = new Map();
      const add = async (id, file) => { const info = await fileFacts(file); if (!info) return;
        const copy = byId.get(id) || { id, tokens: [id], files: [], bytes: 0, createdMs: 0 }; copy.files.push(file); copy.bytes += ownBytes(info); copy.createdMs = Math.max(copy.createdMs, info.mtimeMs); byId.set(id, copy); };
      for (const entry of await names(input)) { const id = entry.isFile() && entry.name.match(new RegExp(`^AWIW-HDR-(${UUID})\\.png$`))?.[1]; if (id) await add(id, path.join(input, entry.name)); }
      for (const entry of await names(output)) { const id = entry.isDirectory() && entry.name.match(new RegExp(`^hdr-process-(${UUID})$`))?.[1]; if (id) for (const file of await names(path.join(output, entry.name))) await add(id, path.join(output, entry.name, file.name)); }
      return [...byId.values()];
    } };
}

// A download that was cut keeps what it had (download-transfer.mjs), beside the place the model goes to.
async function halfDownloads(database) {
  const found = { files: 0, bytes: 0 }; if (!await fileFacts(database)) return found;
  const db = new DatabaseSync(database, { readOnly: true }); let rows;
  try { db.exec('PRAGMA busy_timeout=5000'); rows = db.prepare("SELECT json_extract(data,'$.staging.path') AS file FROM jobs WHERE json_extract(data,'$.staging.path') IS NOT NULL").all(); } finally { db.close(); }
  for (const { file } of rows) { const info = await fileFacts(file).catch(() => null); if (info) { found.files += 1; found.bytes += info.blocks ? Math.min(info.size, info.blocks * 512) : info.size; } }
  return found;
}

/**
 * The cleanup layout of one AWIW installation. dataDir is the app data folder; appRoot the installation (its built-in
 * ComfyUI keeps the uploaded inputs). Only folders AWIW itself fills are listed; nothing else is touched.
 */
export function storageCleanupLayout({ dataDir, appRoot }) {
  const data = (...parts) => path.join(dataDir, ...parts), engine = managedComfyPaths(appRoot), input = path.join(engine.root, 'input');
  const caches = [
    { key: 'civitai-media', label: ['Civitai previews', 'Civitai 미리보기'], directory: data('civitai-media'), capBytes: 5 * GB, accept: name => /^[a-f\d]{64}$/.test(name) },
    { key: 'civitai-updates-media', label: ['Civitai update previews', 'Civitai 소식 미리보기'], directory: data('civitai-updates-media'), capBytes: 1 * GB },
    { key: 'comfy-results', label: ['ComfyUI result previews', 'ComfyUI 결과 미리보기'], directory: data('comfy', 'results'), capBytes: 1 * GB, accept: name => /^[a-f\d]{64}$/.test(name) },
  ];
  const logs = [
    { key: 'launch-logs', label: ['App start logs', '앱 시작 로그'], directory: data('runtime'), accept: (name, entry) => entry.isFile() && /^launch.*\.log$/.test(name) },
    { key: 'openai-runs', label: ['ChatGPT connection runs', 'ChatGPT 연결 실행 기록'], directory: data('ai-connections', 'openai', 'runs') },
    { key: 'comfy-runtime-logs', label: ['ComfyUI run logs', 'ComfyUI 실행 로그'], directory: data('comfy', 'runtime-logs'), accept: (name, entry) => entry.isFile() && /\.(?:log|jsonl)$/.test(name) },
  ];
  const stores = [
    rowStore({ key: 'image-edits', label: ['Picture edit copies', '그림 편집 사본'], root: data('comfy', 'image-edits'), database: data('comfy', 'image-edits', 'assets.sqlite3'), table: 'assets', pattern: new RegExp(`^(edit_${UUID})\\.png$`) }),
    rowStore({ key: 'video-source-images', label: ['Video start and reference pictures', '영상 시작·참조 그림 사본'], root: data('comfy', 'video-sources'), database: data('comfy', 'video-sources', 'assets.sqlite3'), table: 'assets', pattern: new RegExp(`^(edit_${UUID})\\.png$`) }),
    fileStore({ key: 'video-source-media', label: ['Video reference clips and sounds', '영상 참조 영상·소리 사본'], root: data('comfy', 'video-sources', 'references'), pattern: new RegExp(`^(video_ref_${UUID})\\.(?:json|mp4|wav|original)$`) }),
    rowStore({ key: 'postprocessing', label: ['Picture finishing inputs', '그림 후처리 사본'], root: data('image-postprocessing'), database: data('image-postprocessing', 'postprocessing.sqlite3'), table: 'sources', pattern: new RegExp(`^(post_${UUID})\\.png$`) }),
    fileStore({ key: 'comfy-input-edits', label: ['Edit inputs sent to ComfyUI', 'ComfyUI로 보낸 편집 입력'], root: path.join(input, 'awiw_edits'), pattern: new RegExp(`^(awiw-edit-(?:${UUID}|[0-9a-f]{64}))\\.png$`) }),
    fileStore({ key: 'comfy-input-video', label: ['Video inputs sent to ComfyUI', 'ComfyUI로 보낸 영상 입력'], root: path.join(input, 'awiw_video_inputs'), pattern: /^(awiw-(?:video|reference)-[0-9a-f]{64})\.(?:png|mp4|wav)$/, tokens: id => [id] }),
    hdrStore({ input: path.join(input, 'awiw_postprocessing'), output: path.join(engine.outputDirectory, '.awiw-image-previews') }),
  ];
  // A store's own list of its copies never makes them owned. The inputs sent to ComfyUI are uploaded again for every
  // run (from AWIW's own copy), so a finished job's record does not
  // keep them; a job that is still submitting, queued or running does. A finished edit and its Assets record name the copy it
  // was made from, but nothing opens that copy again: the picture itself is opened. A work that names one keeps it.
  const own = { 'image-edits': ['comfy/image-edits/assets.sqlite3'], 'video-source-images': ['comfy/video-sources/assets.sqlite3'], postprocessing: ['image-postprocessing/postprocessing.sqlite3:sources', 'image-postprocessing/postprocessing.sqlite3:results', 'gallery.sqlite3'],
    'comfy-input-edits': [FINISHED_JOBS], 'comfy-input-video': [FINISHED_JOBS], 'hdr-exports': [FINISHED_JOBS] };
  for (const store of stores) store.ownRecords = own[store.key] || [];
  // What a work or a download still needs: never cleaned up here, only shown. It goes with its work, or when the download ends.
  const held = [
    { key: 'edit-video-sources', label: ['Clips and sounds brought into Edit › Video', '편집 › 영상에 가져온 영상·소리'], measure: () => folderUsage(data('edit-video', 'sources')) },
    { key: 'edit-video-renders', label: ['Results of Edit › Video, before and after upscaling', '편집 › 영상 결과(업스케일 전 것도)'], measure: () => folderUsage(data('edit-video', 'jobs')) },
    { key: 'half-downloads', label: ['Half-downloaded model files', '받다 만 모델 파일'], measure: () => halfDownloads(data('civitai.sqlite3')) },
  ];
  return { caches, logs, stores, held, sharedDirectory: data('comfy', 'shared-files'), owners: () => ownerSources(dataDir), trashDirectory: data('storage-cleanup', 'trash'), stateFile: data('storage-cleanup', 'state.json') };
}

// Records that are logs, receipts, catalogs of models and settings never own a working copy.
const NOT_OWNERS = new Set(['activity', 'asset-deletions', 'asset-moves', 'civitai', 'civitai-updates', 'hash-enrichment', 'model-actions', 'prompt-ai', 'components', 'character-deletions', 'music-ai']);
const textFile = name => /\.(?:json|jsonl|txt|md)$/i.test(name);
const FINISHED_JOBS = 'comfy/state.sqlite3:jobs', ACTIVE_JOB = new Set(['submitting', 'queued', 'running', 'unknown']);
/** Every record that can own a working copy, with its group: live, trash, history (job records), archive (deleted works), gallery. */
export async function ownerSources(dataDir) {
  const at = (...parts) => path.join(dataDir, ...parts), rel = file => path.relative(dataDir, file).split(path.sep).join('/');
  const sources = [{ label: 'works.sqlite3', sqlite: at('works.sqlite3'), *rows(db) {
    for (const row of db.prepare('SELECT kind,id,body,deleted_at FROM works').iterate()) yield { label: 'works.sqlite3:' + (row.deleted_at ? 'trash' : 'live') + ':' + row.kind, group: row.deleted_at ? 'trash' : 'live', text: row.id + ' ' + row.body };
    for (const row of db.prepare('SELECT kind,id,body FROM work_tombstones').iterate()) yield { label: 'works.sqlite3:deleted:' + row.kind, group: 'archive', text: row.id + ' ' + row.body };
  } }];
  for (const entry of await names(dataDir)) {
    if (!entry.isFile()) continue;
    const stem = entry.name.replace(/\.(?:sqlite3?|json)$/, '');
    if (/\.sqlite3?$/.test(entry.name) && entry.name !== 'works.sqlite3' && !NOT_OWNERS.has(stem)) sources.push({ label: entry.name, group: stem === 'gallery' ? 'gallery' : 'live', sqlite: at(entry.name) });
    else if (/\.json$/.test(entry.name)) sources.push({ label: entry.name, group: 'live', file: at(entry.name) });
  }
  for (const file of [at('comfy', 'image-edits', 'assets.sqlite3'), at('comfy', 'video-sources', 'assets.sqlite3'), at('image-postprocessing', 'postprocessing.sqlite3'), at('synavique', 'synavique.sqlite')]) sources.push({ label: rel(file), group: 'live', sqlite: file });
  // A job that has not finished still needs its inputs: it counts as live. Finished jobs are history.
  sources.push({ label: 'comfy/state.sqlite3', group: 'history', sqlite: at('comfy', 'state.sqlite3'), *rows(db) {
    for (const row of db.prepare('SELECT body FROM comfy_jobs').iterate()) {
      let status = ''; try { status = JSON.parse(row.body)?.status; } catch { /* an unreadable row counts as unfinished */ status = 'unknown'; }
      const active = ACTIVE_JOB.has(status);
      yield { label: active ? 'comfy/state.sqlite3:active' : FINISHED_JOBS, group: active ? 'live' : 'history', text: row.body };
    }
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='comfy_state'").get()) for (const row of db.prepare('SELECT body FROM comfy_state').iterate()) yield { label: 'comfy/state.sqlite3:comfy_state', group: 'history', text: row.body };
  } });
  for (const [file, group] of [[at('comfy', 'motion', 'jobs.json'), 'live'], [at('voice', 'state.json'), 'live'], [at('edit-video', 'state.json'), 'live'], [at('mcp-composers', 'state.json'), 'history']]) sources.push({ label: rel(file), group, file });
  // comfy/video-projects is there only while those old works have not been brought into works.sqlite3.
  for (const [folder, group] of [[at('comfy', 'video-projects'), 'live'], [at('comfy', 'video-deliveries'), 'live'], [at('comfy', 'video-upscale-results'), 'live'], [at('comfy', 'voice-video'), 'live'],
    [at('director-canvas'), 'live'], [at('synavique'), 'live'], [at('voice-character'), 'live'], [at('voice-video-save'), 'live'], [at('music-lyric-timing'), 'live'], [at('home'), 'live'], [at('youtube'), 'live'],
    [at('character-studio'), 'live'], [at('director-film-save'), 'live'], [at('mcp-operations'), 'history'], [at('composer-work-archive'), 'archive']]) sources.push({ label: rel(folder), group, directory: folder, accept: textFile });
  return sources;
}

/**
 * Which of these job numbers (promptIds) a live or binned record still names: works and their bin, canvas boards,
 * motion, voice, characters, picture edits and every other owner record above. The job history
 * itself, deleted-work archives and the gallery do not hold a job, so a work deleted for good lets its jobs go.
 * Throws when a record cannot be read: the caller then keeps every job.
 */
export async function promptIdsInUse(dataDir, promptIds, options) {
  const byToken = new Map();
  for (const id of promptIds) if (typeof id === 'string' && id) for (const token of copyTokens(id, new Set([id]))) { let ids = byToken.get(token); if (!ids) byToken.set(token, ids = []); ids.push(id); }
  if (!byToken.size) return new Set();
  // works.sqlite3 gives each row its own group (live, trash, archive), so the group is checked per record found.
  const holds = group => group === 'live' || group === 'trash';
  const sources = (await ownerSources(dataDir)).filter(source => source.label !== 'comfy/state.sqlite3' && (!source.group || holds(source.group)));
  const hits = await findReferences(sources, new Set(byToken.keys()), options), used = new Set();
  for (const [token, owners] of hits) if ([...owners.values()].some(holds)) for (const id of byToken.get(token) || []) used.add(id);
  return used;
}
