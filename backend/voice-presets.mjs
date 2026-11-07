import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const bundledDirectory = fileURLToPath(new URL('../resources/voice-presets/', import.meta.url));
const identifiers = new Set(['ko-male', 'ko-female', 'en-male', 'en-female']);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fold = value => process.platform === 'win32' ? value.toLowerCase() : value;
const signature = info => [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':');
const string = (value, maximum) => typeof value === 'string' && value.trim() && value.length <= maximum && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(value);
const attributionFields = new Set(['dataset', 'creator', 'license', 'licenseUrl', 'sourceUrl', 'sampleId', 'split', 'config', 'datasetUrl', 'modifications']);

function entry(value) {
  if (!plain(value) || !identifiers.has(value.id) || value.file !== value.id + '.wav'
    || !string(value.name, 120) || !string(value.transcript, 3000)
    || value.language !== (value.id.startsWith('ko-') ? 'Korean' : 'English')
    || value.gender !== (value.id.endsWith('-male') ? 'male' : 'female')
    || !Number.isFinite(value.duration) || value.duration < 3 || value.duration > 30
    || !/^[a-f0-9]{64}$/.test(value.sha256) || !plain(value.attribution)
    || Object.keys(value.attribution).some(key => !attributionFields.has(key) || !string(value.attribution[key], 4096))
    || !['dataset', 'creator', 'license', 'licenseUrl', 'sourceUrl', 'sampleId', 'split', 'config'].every(key => string(value.attribution[key], 4096))
    || ['licenseUrl', 'sourceUrl', 'datasetUrl'].some(key => value.attribution[key] && !/^https:\/\//.test(value.attribution[key]))) {
    throw fail(500, 'The bundled voice preset manifest is invalid.');
  }
  return { id: value.id, name: value.name, language: value.language, gender: value.gender,
    referenceText: value.transcript, duration: value.duration, sha256: value.sha256, attribution: structuredClone(value.attribution) };
}

// Inspect the decoded WAV header without importing an AI/runtime dependency.
// The file digest also pins every byte to the reviewed bundled recording.
function wavDuration(bytes) {
  if (bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE'
    || bytes.readUInt32LE(4) + 8 !== bytes.length) throw fail(409, 'The bundled voice preset is not a complete WAV recording.');
  let format, audioBytes = 0;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const kind = bytes.toString('ascii', offset, offset + 4), length = bytes.readUInt32LE(offset + 4), start = offset + 8;
    if (start + length > bytes.length) throw fail(409, 'The bundled voice preset WAV is incomplete.');
    if (kind === 'fmt ') {
      if (length < 16) throw fail(409, 'The bundled voice preset WAV format is invalid.');
      let code = bytes.readUInt16LE(start);
      if (code === 0xfffe && length >= 40) code = bytes.readUInt16LE(start + 24);
      format = { code, channels: bytes.readUInt16LE(start + 2), sampleRate: bytes.readUInt32LE(start + 4), byteRate: bytes.readUInt32LE(start + 8), blockAlign: bytes.readUInt16LE(start + 12), bits: bytes.readUInt16LE(start + 14) };
    } else if (kind === 'data') audioBytes += length;
    offset = start + length + (length % 2);
  }
  if (!format || ![1, 3].includes(format.code) || ![1, 2].includes(format.channels)
    || ![16, 24, 32].includes(format.bits) || format.sampleRate < 8000 || format.sampleRate > 96000
    || format.blockAlign !== format.channels * format.bits / 8 || format.byteRate !== format.blockAlign * format.sampleRate
    || !audioBytes || audioBytes % format.blockAlign) throw fail(409, 'The bundled voice preset WAV format is unsupported.');
  const duration = audioBytes / format.byteRate;
  if (duration < 3 || duration > 30) throw fail(409, 'Bundled reference recordings must be between 3 and 30 seconds.');
  return duration;
}

export function createVoicePresets({ directory = bundledDirectory } = {}) {
  if (!path.isAbsolute(directory)) throw new TypeError('Bundled Voice presets require an absolute application directory.');
  const root = path.resolve(directory);
  async function read(name, maximum) {
    const info = await fs.lstat(root);
    if (!info.isDirectory() || info.isSymbolicLink() || fold(await fs.realpath(root)) !== fold(root)) throw fail(403, 'Bundled voice presets cannot use redirected folders.');
    const file = path.join(root, name), before = await fs.lstat(file);
    if (!before.isFile() || before.isSymbolicLink() || before.size < 1 || before.size > maximum) throw fail(409, 'The bundled voice preset file is invalid.');
    const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      if (signature(await handle.stat()) !== signature(before)) throw fail(409, 'The bundled voice preset changed while opening.');
      const bytes = await handle.readFile();
      if (signature(await handle.stat()) !== signature(before) || signature(await fs.lstat(file)) !== signature(before)
        || fold(await fs.realpath(root)) !== fold(root)) throw fail(409, 'The bundled voice preset changed while reading.');
      return bytes;
    } finally { await handle.close(); }
  }
  async function manifest() {
    let bytes;
    try { bytes = await read('manifest.json', 64 * 1024); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    let value;
    try { value = JSON.parse(bytes.toString('utf8')); } catch { throw fail(500, 'The bundled voice preset manifest could not be read.'); }
    if (!plain(value) || value.version !== 1 || !Array.isArray(value.presets) || value.presets.length > 4) throw fail(500, 'The bundled voice preset manifest is invalid.');
    const presets = value.presets.map(entry);
    if (new Set(presets.map(item => item.id)).size !== presets.length) throw fail(500, 'The bundled voice preset manifest repeats a voice.');
    return presets;
  }
  async function recording(preset) {
    const bytes = await read(preset.id + '.wav', 32 * 1024 ** 2);
    if (createHash('sha256').update(bytes).digest('hex') !== preset.sha256) throw fail(409, 'The bundled voice preset does not match its reviewed recording.');
    const duration = wavDuration(bytes);
    if (Math.abs(duration - preset.duration) > 0.05) throw fail(409, 'The bundled voice preset duration does not match its manifest.');
    return bytes;
  }
  // No module/JSON import cache: a missing or changed packaged file is never
  // reported ready because an earlier catalog request happened to succeed.
  async function list() {
    const result = [];
    for (const preset of await manifest()) {
      try { await recording(preset); result.push({ ...preset, ready: true }); }
      catch (error) { result.push({ ...preset, ready: false, reason: error.code === 'ENOENT' ? 'The bundled voice recording is missing.' : error.message }); }
    }
    return result;
  }
  async function load(id) {
    if (typeof id !== 'string' || !identifiers.has(id)) throw fail(400, 'Choose a bundled Voice preset.');
    const preset = (await manifest()).find(item => item.id === id);
    if (!preset) throw fail(404, 'The bundled Voice preset was not found.');
    let bytes;
    try { bytes = await recording(preset); }
    catch (error) { if (error.code === 'ENOENT') throw fail(409, 'The bundled voice recording is missing.'); throw error; }
    return { preset, name: preset.id + '.wav', dataUrl: `data:audio/wav;base64,${bytes.toString('base64')}` };
  }
  async function open(id) {
    if (typeof id !== 'string' || !identifiers.has(id)) throw fail(400, 'Choose a bundled Voice preset.');
    const preset = (await manifest()).find(item => item.id === id);
    if (!preset) throw fail(404, 'The bundled Voice preset was not found.');
    const bytes = await recording(preset), file = path.join(root, preset.id + '.wav'), before = await fs.lstat(file);
    if (!before.isFile() || before.isSymbolicLink() || before.size !== bytes.length) throw fail(409, 'The bundled voice recording changed.');
    const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const verified = Buffer.alloc(bytes.length); let position = 0;
      while (position < verified.length) { const { bytesRead } = await handle.read(verified, position, verified.length - position, position); if (!bytesRead) throw fail(409, 'The bundled voice recording changed while opening.'); position += bytesRead; }
      if (signature(await handle.stat()) !== signature(before) || !verified.equals(bytes)
        || fold(await fs.realpath(root)) !== fold(root)) throw fail(409, 'The bundled voice recording changed while opening.');
      return { handle, mime: 'audio/wav', cacheKey: preset.sha256 };
    } catch (error) { await handle.close(); throw error; }
  }
  return { list, load, open };
}
