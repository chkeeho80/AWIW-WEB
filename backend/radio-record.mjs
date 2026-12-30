// Radio drama is gone; its recordings stay in the Library. This reads the settings one of them was made with, or gives
// null when they are not whole. Nothing is made from them.
import { isObject } from './plain-values.mjs';

const only = (value, ...keys) => isObject(value) && Object.keys(value).every(key => keys.includes(key));
const identity = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
const words = (value, max) => typeof value === 'string' && value.length <= max && !/[\0\x01-\x08\x0b\x0c\x0e-\x1f]/.test(value);
const said = (value, max) => words(value, max) && !!value.trim();
const within = (value, low, high) => Number.isFinite(value) && value >= low && value <= high;
const different = values => new Set(values).size === values.length;
const trimmed = (source, ...keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(source, key)).map(key => [key, source[key].trim()]));

const modelFile = value => typeof value === 'string' && value.length <= 500 && !value.startsWith('[') && !/[<>:"|?*\x00-\x1f]/.test(value)
  && value.replaceAll('\\', '/').split('/').every(part => part && part !== '.' && part !== '..');
const wholeCast = cast => Array.isArray(cast) && within(cast.length, 1, 8)
  && cast.every(one => only(one, 'id', 'name', 'speaker', 'instruct', 'role') && identity(one.id) && said(one.name, 60)
    && ['vivian', 'serena', 'uncle_fu', 'dylan', 'eric', 'ryan', 'aiden', 'ono_anna', 'sohee'].includes(one.speaker) && words(one.instruct ?? '', 500)
    && (!Object.hasOwn(one, 'role') || ['character', 'narrator'].includes(one.role)))
  && different(cast.map(one => one.id)) && different(cast.map(one => one.name.trim().toLowerCase()));
const wholeLines = (lines, cast) => Array.isArray(lines) && within(lines.length, 1, 60)
  && lines.every(line => only(line, 'id', 'castId', 'text', 'pause', 'note', 'instruct') && identity(line.id) && cast.some(one => one.id === line.castId)
    && said(line.text, 1000) && within(line.pause ?? .4, 0, 5) && (!Object.hasOwn(line, 'note') || words(line.note, 500))
    && (!Object.hasOwn(line, 'instruct') || words(line.instruct, 250)))
  && different(lines.map(line => line.id)) && lines.reduce((sum, line) => sum + line.text.trim().length, 0) <= 12000;
const wholeBackground = sound => only(sound, 'assetId', 'volumeDb', 'loop', 'revision', 'filename') && identity(sound.assetId)
  && within(sound.volumeDb, -60, 0) && typeof sound.loop === 'boolean'
  && (sound.revision === undefined || typeof sound.revision === 'string' && /^[a-f0-9]{64}$/.test(sound.revision))
  && (sound.filename === undefined || typeof sound.filename === 'string' && within(sound.filename.length, 1, 255)
    && !/[\\/:\x00-\x1f]/.test(sound.filename) && !['.', '..'].includes(sound.filename));
const savedFolder = value => typeof value === 'string' && value.length <= 180 && (!value || value.replaceAll('\\', '/').split('/').every(part =>
  part && part !== '.' && part !== '..' && !/[<>:"|?*%\x00-\x1f]/.test(part) && !/[ .]$/.test(part) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)));

export function radioRecord(value) {
  if (!only(value, 'model', 'language', 'cast', 'lines', 'seed', 'format', 'folder', 'background') || !modelFile(value.model)
    || !['Korean', 'English'].includes(value.language) || !['flac', 'wav', 'mp3'].includes(value.format)
    || !Number.isSafeInteger(value.seed) || value.seed < 0 || !wholeCast(value.cast) || !wholeLines(value.lines, value.cast)
    || value.background != null && !wholeBackground(value.background) || !savedFolder(value.folder ?? '')) return null;
  return { ...value, folder: (value.folder ?? '').replaceAll('\\', '/'), background: value.background ? structuredClone(value.background) : null,
    cast: value.cast.map(one => ({ ...one, name: one.name.trim(), instruct: (one.instruct ?? '').trim() })),
    lines: value.lines.map(line => ({ id: line.id, castId: line.castId, text: line.text.trim(), pause: line.pause ?? .4, ...trimmed(line, 'note', 'instruct') })) };
}
