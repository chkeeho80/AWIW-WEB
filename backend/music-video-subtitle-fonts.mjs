import { constants, promises as fs, readFileSync, lstatSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const resourcesDirectory = fileURLToPath(new URL('../resources/fonts/mv-subtitles/', import.meta.url));
// libass enumerates every file in fontsdir, including notices. Keep only the
// three font binaries here and preserve their licenses next to the manifest.
const fontsDirectory = path.join(resourcesDirectory, 'faces');
const knownIds = new Set(['pretendard', 'maruburi', 'suite']);
const unavailable = () => Object.assign(new Error('The bundled subtitle font is unavailable or changed. Repair the application files before rendering.'), {
  statusCode: 503, code: 'MUSIC_VIDEO_SUBTITLE_FONT_UNAVAILABLE',
});
const samePath = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;

// The shipped notice is the single metadata source; callers can select only an
// ID. They cannot provide a path, URL, family name or a replacement manifest.
let fonts;
function registry() {
  if (fonts) return fonts;
  try {
    const noticePath = path.join(resourcesDirectory, 'NOTICE.json');
    const noticeStat = lstatSync(noticePath);
    if (!noticeStat.isFile() || noticeStat.isSymbolicLink() || noticeStat.size > 32 * 1024) throw unavailable();
    const notice = JSON.parse(readFileSync(noticePath, 'utf8'));
    if (notice.schemaVersion !== 1 || !Array.isArray(notice.fonts) || notice.fonts.length !== knownIds.size) throw unavailable();
    const seen = new Set();
    fonts = notice.fonts.map(item => {
      if (!item || !knownIds.has(item.id) || seen.has(item.id)
        || typeof item.label !== 'string' || !/^[A-Za-z][A-Za-z ]{0,59}$/.test(item.label)
        || typeof item.family !== 'string' || !/^[A-Za-z][A-Za-z0-9 ]{0,79}$/.test(item.family)
        || typeof item.browserFamily !== 'string' || !/^AWIW MV [A-Za-z][A-Za-z0-9 ]{0,59}$/.test(item.browserFamily)
        || typeof item.filename !== 'string' || !/^[A-Za-z0-9-]+\.otf$/.test(item.filename)
        || !Number.isSafeInteger(item.bytes) || item.bytes < 1 || item.bytes > 20 * 1024 * 1024
        || !/^[a-f0-9]{64}$/.test(item.sha256 || '') || item.weight !== 600 || item.modified !== false
        || item.license !== 'SIL Open Font License 1.1'
        || typeof item.licenseFile !== 'string' || !/^[A-Za-z0-9-]+\.txt$/.test(item.licenseFile)
        || !/^[a-f0-9]{64}$/.test(item.licenseSha256 || '')) throw unavailable();
      seen.add(item.id);
      return Object.freeze({ ...item });
    });
    Object.freeze(fonts);
  } catch { throw unavailable(); }
  return fonts;
}

export function musicVideoSubtitleFonts() {
  return registry().map(({ id, label, family, browserFamily, sha256 }) => ({
    id, label, family, browserFamily, url: `/api/music-video/subtitles/fonts/${id}`, sha256,
  }));
}

function entryFor(id) {
  if (typeof id !== 'string' || !knownIds.has(id)) throw Object.assign(new Error('Choose a supported subtitle font.'), {
    statusCode: 400, code: 'INVALID_MUSIC_VIDEO_SUBTITLE_FONT',
  });
  return registry().find(item => item.id === id);
}

async function guardFontsDirectory() {
  // Reject a redirected resources/fonts boundary as well as a font symlink.
  for (const directory of [path.dirname(path.dirname(resourcesDirectory)), path.dirname(resourcesDirectory), resourcesDirectory, fontsDirectory]) {
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || !samePath(await fs.realpath(directory), path.resolve(directory))) throw unavailable();
  }
}

export async function resolveMusicVideoSubtitleFont(id) {
  const entry = entryFor(id), filename = path.join(fontsDirectory, entry.filename);
  try {
    await guardFontsDirectory();
    const before = await fs.lstat(filename, { bigint: true });
    if (!before.isFile() || before.isSymbolicLink() || before.size !== BigInt(entry.bytes)
      || !samePath(await fs.realpath(filename), filename)) throw unavailable();
    const handle = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const opened = await handle.stat({ bigint: true });
      if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino || opened.size !== before.size) throw unavailable();
      const bytes = await handle.readFile();
      const after = await handle.stat({ bigint: true });
      if (bytes.length !== entry.bytes || createHash('sha256').update(bytes).digest('hex') !== entry.sha256
        || after.size !== opened.size || after.mtimeNs !== opened.mtimeNs || after.ctimeNs !== opened.ctimeNs) throw unavailable();
      const current = await fs.lstat(filename, { bigint: true });
      if (!current.isFile() || current.isSymbolicLink() || current.dev !== opened.dev || current.ino !== opened.ino
        || current.size !== opened.size || current.mtimeNs !== opened.mtimeNs || current.ctimeNs !== opened.ctimeNs) throw unavailable();
      await guardFontsDirectory();
    } finally { await handle.close(); }
    return { id: entry.id, family: entry.family, browserFamily: entry.browserFamily, path: filename, fontsDirectory, sha256: entry.sha256 };
  } catch { throw unavailable(); }
}
