import { open } from 'node:fs/promises';
import { fail as appFail } from './app-error.mjs';
import { isSafetensorsFile } from './metadata.mjs';

const cache = new Map(), MAX_HEADER = 16 * 1024 * 1024;
const fail = message => appFail(400, message, 'video_audio_model_incompatible');

// Inspect only the bounded safetensors header, never its tensor payload. Paths
// come from the configured Comfy model resolver, not from request bodies.
async function capabilities(path) {
  // Only safetensors-format files have a header to read; not the general model-file list.
  if (!path || !isSafetensorsFile(path)) return null;
  let handle;
  try { handle = await open(path, 'r'); }
  catch (error) { if (['ENOENT', 'EACCES', 'EPERM', 'ENOTDIR'].includes(error.code)) return null; throw error; }
  try {
    const stat = await handle.stat(); if (!stat.isFile()) return null;
    const identity = [stat.size, stat.mtimeMs, stat.ctimeMs, stat.ino].join(':');
    const cached = cache.get(path); if (cached?.identity === identity) return cached.value;
    const length = Buffer.alloc(8), readLength = await handle.read(length, 0, 8, 0);
    if (readLength.bytesRead !== 8) throw fail('The selected LTX audio model has an invalid safetensors header.');
    const size = length.readBigUInt64LE();
    if (size < 2n || size > BigInt(MAX_HEADER) || size + 8n > BigInt(stat.size)) throw fail('The selected LTX audio model header could not be validated safely.');
    const bytes = Buffer.alloc(Number(size)), readHeader = await handle.read(bytes, 0, bytes.length, 8);
    if (readHeader.bytesRead !== bytes.length) throw fail('The selected LTX audio model changed while reading its header.');
    let header; try { header = JSON.parse(bytes.toString('utf8')); } catch { throw fail('The selected LTX audio model has an invalid safetensors header.'); }
    if (!header || typeof header !== 'object' || Array.isArray(header)) throw fail('The selected LTX audio model has an invalid safetensors header.');
    const keys = Object.keys(header), value = {
      jointModel: keys.some(key => key.endsWith('audio_adaln_single.linear.weight')),
      audioVae: keys.some(key => key.endsWith('vocoder.resblocks.0.convs1.0.weight')),
    };
    const after = await handle.stat();
    if ([after.size, after.mtimeMs, after.ctimeMs, after.ino].join(':') !== identity) throw fail('The selected LTX audio model changed while reading its header.');
    cache.set(path, { identity, value }); while (cache.size > 64) cache.delete(cache.keys().next().value);
    return value;
  } finally { await handle.close(); }
}

export async function inspectLtxAudioModels({ primaryPath, audioVaePath } = {}) {
  const primary = await capabilities(primaryPath), vae = await capabilities(audioVaePath);
  if (primary && !primary.jointModel) throw fail('The selected checkpoint has no LTX audio branch. Choose an LTX 2.3 audio-video checkpoint, or turn off Generate audio.');
  if (vae && !vae.audioVae) throw fail('The selected audio VAE is not an LTX audio VAE. Choose its matching LTX 2.3 audio VAE, or turn off Generate audio.');
  return { model: primary ? 'verified' : 'unknown', vae: vae ? 'verified' : 'unknown' };
}
