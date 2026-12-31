// AWIW's own files (lists, settings, histories) that can no longer be read, a power cut having left them half written, say.
// When the server could not start, the launcher starts it once more with this looking at all of them first: a damaged file is kept beside
// its place under another name, nothing is deleted, AWIW begins it anew and the person is told in a window.
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { isDamagedDatabase } from './app-database.mjs';
import { fail } from './app-error.mjs';

const RECORD = 'set-aside.json';

// What each file held, in the person's words: [English, Korean].
const NAMES = {
  'activity.sqlite3': ['Records', '기록'], 'synavique.sqlite': ['Synavique talks', '시나비크 이야기'], 'music-ai.sqlite3': ['Music writing requests', '음악 글쓰기 요청'],
  'video-ideas.sqlite3': ['Video concept requests', '영상 구상 요청'], 'image-remix.sqlite3': ['Picture variation requests', '그림 변주 요청'],
  'prompt-ai.sqlite3': ['Prompt requests', '프롬프트 요청'], 'jobs.json': ['YouTube changes', '유튜브에서 바꾼 기록'],
  'gallery.sqlite3': ['The list of pictures, videos and sounds', '그림·영상·소리 목록'], 'library.sqlite3': ['The list of models', '모델 목록'],
  'reminique.sqlite': ['What Remi remembers', '레미의 기억'], 'state.json': ['Voices', '목소리'],
  'works.sqlite3': ['Works and characters', '작품과 캐릭터'], 'civitai.sqlite3': ['What Civitai said about your models', 'Civitai에서 받아 둔 모델 정보'],
  'components.sqlite3': ['The list of model parts', '모델 부품 목록'], 'execution-environments.json': ['The list of ComfyUI environments', 'ComfyUI 환경 목록'],
  'environments.json': ['The list of ComfyUI environments', 'ComfyUI 환경 목록'], 'runtime.json': ['ComfyUI launcher settings', 'ComfyUI 실행기 설정'],
  'terminal.json': ['Console sessions and saved commands', '콘솔 기록과 저장한 명령'], 'model-notes.json': ['Notes on models', '모델에 적은 메모'],
  'model-role-overrides.json': ['Kinds chosen for models', '모델에 정해 준 종류'],
};
export const fileNames = file => NAMES[basename(file)] || (file.startsWith(EACH_ALONE + '/') ? ['A saved model setting', '저장한 모델 설정 하나'] : null) || [basename(file), basename(file)];

/** The app's own files: settings beside each other in the data folder and one folder down, databases one more. Deeper lie single works, which their screens look after. */
export async function ownFiles(dataDir) {
  const files = [];
  const look = async (folder, depth) => {
    for (const row of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      if (row.isDirectory()) { if (depth < 2 && !/^(?:backups|migration|.*trash.*)$/i.test(row.name)) await look(join(folder, row.name), depth + 1); }
      else if (row.isFile() && row.name !== RECORD && /^[^.][^]*\.(?:json|sqlite3?)$/i.test(row.name) && !/\.(?:damaged|moved)-/.test(row.name) && (depth < 2 || !/\.json$/i.test(row.name))) files.push(join(folder, row.name));
    }
  };
  await look(dataDir, 0);
  return files;
}

async function damaged(file, deep) {
  if (/\.json$/i.test(file)) {
    const text = await readFile(file, 'utf8').catch(() => null);
    if (text === null) return false; // locked or refused: not damage
    try { JSON.parse(text.replace(/^\uFEFF/, '')); return false; } catch { return true; }
  }
  let db;
  try {
    db = new DatabaseSync(file);
    db.exec('PRAGMA busy_timeout=2000');
    if (!deep) { db.prepare('SELECT count(*) FROM sqlite_master').get(); return false; }
    // (An index that lost count is no reason to give a whole list up.)
    return !/^ok$|missing from index|wrong # of entries|non-unique entry|NULL value in/.test(Object.values(db.prepare('PRAGMA quick_check(1)').get())[0]);
  } catch (error) { return isDamagedDatabase(error); }
  finally { db?.close(); }
}

const readRecord = async dataDir => { try { const { items } = JSON.parse(await readFile(join(dataDir, RECORD), 'utf8')); return Array.isArray(items) ? items : []; } catch { return []; } };
async function writeRecord(dataDir, items) {
  const path = join(dataDir, RECORD);
  await writeFile(path + '.tmp', JSON.stringify({ items }, null, 2), { mode: 0o600 });
  await replaceAtomicFile(path + '.tmp', path);
}

// Opened only when a screen first asks for them: a damaged one lets AWIW start and then refuses everything kept in it, so these are looked at every time.
const OPENED_LATE = ['works.sqlite3', 'reminique.sqlite', 'voice/state.json'];
// One file each: a damaged one would only be missing from the list.
const EACH_ALONE = 'model-presets';

/** Moves damaged files aside and answers with them: of those opened late, and with `all` (the start before this one failed) of every one. */
export async function setAsideDamaged(dataDir, { all = false, now = Date.now() } = {}) {
  await mkdir(dataDir, { recursive: true });
  const alone = (await readdir(join(dataDir, EACH_ALONE)).catch(() => [])).filter(name => /\.json$/i.test(name)).map(name => join(EACH_ALONE, name));
  const late = [...OPENED_LATE, ...alone].map(file => join(dataDir, file)).filter(existsSync), files = all ? await ownFiles(dataDir) : [], found = [];
  for (const file of late) if (await damaged(file, true)) found.push(file);
  // Large databases are read through only when no other damage explains the start that failed.
  for (const deep of [false, true]) {
    if (found.length) break;
    for (const file of files) if ((!deep || !/\.json$/i.test(file)) && await damaged(file, deep)) found.push(file);
  }
  const items = [];
  for (const file of found) {
    const aside = `${file}.damaged-${now}`;
    for (const part of ['', '-wal', '-shm']) try { await rename(file + part, aside + part); } catch (error) { if (!part || error.code !== 'ENOENT') throw error; }
    items.push({ file: relative(dataDir, file).replaceAll('\\', '/'), aside: basename(aside), at: new Date(now).toISOString() });
    console.error('A damaged file was set aside:', items.at(-1).file, '->', items.at(-1).aside);
  }
  if (items.length) await writeRecord(dataDir, [...await readRecord(dataDir), ...items]);
  return items;
}

/** What was set aside and not told yet, for the window that tells it. */
export function createSetAsideNotice({ dataDir }) {
  return { async handle({ method, path = '' }) {
    if (path !== '/api/app/set-aside' && !path.startsWith('/api/app/set-aside/')) return null;
    if (path === '/api/app/set-aside' && method === 'GET') return { data: { items: (await readRecord(dataDir)).filter(row => !row.seen).map(({ file, aside, at }) => {
      const [nameEn, nameKo] = fileNames(file);
      return { file, aside, at, nameEn, nameKo, folder: dirname(join(dataDir, file)) };
    }) } };
    if (path === '/api/app/set-aside/seen' && method === 'POST') { await writeRecord(dataDir, (await readRecord(dataDir)).map(row => ({ ...row, seen: true }))); return { data: { items: [] } }; }
    throw fail(404, 'This is not something AWIW can do here.');
  } };
}
