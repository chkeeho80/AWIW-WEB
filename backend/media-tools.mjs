// Where the server finds ffmpeg and ffprobe: the AWIW_FFMPEG_PATH / AWIW_FFPROBE_PATH override, else the bundled copy, else one on the PATH.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** @param {'ffmpeg' | 'ffprobe'} name @returns {string} */
export function mediaToolPath(name) {
  if (process.env[`AWIW_${name.toUpperCase()}_PATH`]) return process.env[`AWIW_${name.toUpperCase()}_PATH`];
  try { const value = require(name === 'ffmpeg' ? 'ffmpeg-static' : '@ffprobe-installer/ffprobe'); return (typeof value === 'string' ? value : value?.path) || name; }
  catch { return name; }
}
