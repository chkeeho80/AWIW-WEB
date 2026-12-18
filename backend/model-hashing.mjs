import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { createBLAKE3 } from 'hash-wasm';
import { readSafetensorsHandle, SAFETENSORS_EXTENSIONS } from './metadata.mjs';
import { setTimeout as pause, setImmediate as yieldTurn } from 'node:timers/promises';

export const HASH_PROFILE_VERSION = 2;
export const SHA256_PROFILE_VERSION = 1;
export const HASH_ALGORITHMS = ['SHA256', 'AutoV1', 'AutoV2', 'SHA256_12', 'AutoV3', 'AutoV3Full', 'BLAKE3', 'CRC32'];
const AUTO_V1_OFFSET = 1024 * 1024, AUTO_V1_LENGTH = 64 * 1024;

// One sequential full-file pass. Header inspection uses bounded positioned reads,
// and the caller binds this descriptor to the indexed file before and after.
export async function computeModelHashes(handle, {extension, expectedSignature, signal, onProgress, total, profile='full', priority='foreground'}) {
  signal?.throwIfAborted();
  const auxiliary=profile==='full';
  const full = createHash('sha256'), partial = auxiliary?createHash('sha256'):null, tensor = auxiliary?createHash('sha256'):null, blake = auxiliary?(await createBLAKE3()).init():null;
  let crc = 0, position = 0, tensorOffset = null, tensorError = 'AutoV3 is available only for valid safetensors files.';
  if (auxiliary && SAFETENSORS_EXTENSIONS.has(extension)) {
    try { tensorOffset = (await readSafetensorsHandle(handle, expectedSignature)).tensorDataOffset; tensorError = ''; }
    catch (cause) { tensorError = cause.message || String(cause); }
  }
  const stream = handle.createReadStream({autoClose:false, start:0, highWaterMark:1024 * 1024});
  onProgress?.({completed:0,total});
  // Background work yields every chunk and rests once per 8 MiB. Resting on
  // every chunk capped enrichment far below disk speed once BLAKE3 got fast.
  let chunks = 0;
  for await (const chunk of stream) {
    signal?.throwIfAborted();
    full.update(chunk); if(auxiliary){blake.update(chunk); crc = crc32(chunk, crc);}
    const end = position + chunk.length;
    const partialStart = Math.max(position, AUTO_V1_OFFSET), partialEnd = Math.min(end, AUTO_V1_OFFSET + AUTO_V1_LENGTH);
    if (auxiliary && partialStart < partialEnd) partial.update(chunk.subarray(partialStart - position, partialEnd - position));
    if (tensorOffset !== null && end > tensorOffset) tensor.update(chunk.subarray(Math.max(position, tensorOffset) - position));
    position = end;
    onProgress?.({completed:position,total});
    if(priority==='background'){signal?.throwIfAborted();if(++chunks%8===0)await pause(10,undefined,{signal});await yieldTurn();}
  }
  signal?.throwIfAborted();
  const sha = full.digest('hex').toUpperCase();
  if(!auxiliary)return{bytesRead:position,profileVersion:SHA256_PROFILE_VERSION,hashes:[['SHA256',sha],['AutoV2',sha.slice(0,10)],['SHA256_12',sha.slice(0,12)]].map(([algorithm,digest])=>({algorithm,digest,status:'ready',error:'',source:'computed'}))};
  const tensorHash = tensorOffset === null ? '' : tensor.digest('hex').toUpperCase();
  const values = {SHA256:sha, AutoV1:partial.digest('hex').slice(0,8).toUpperCase(), AutoV2:sha.slice(0,10), SHA256_12:sha.slice(0,12), AutoV3:tensorHash.slice(0,12), AutoV3Full:tensorHash, BLAKE3:blake.digest('hex').toUpperCase(), CRC32:crc.toString(16).padStart(8,'0').toUpperCase()};
  return { bytesRead:position, profileVersion:HASH_PROFILE_VERSION, hashes:HASH_ALGORITHMS.map(algorithm => ({algorithm, digest:values[algorithm], status:values[algorithm] ? 'ready' : 'unavailable', error:values[algorithm] ? '' : tensorError, source:'computed'})) };
}
