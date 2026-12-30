import { SYNAVIQUE_ATTACHMENT_LIMITS as limits } from './synavique-limits.js';
const {maxCount:count,maxTotalBytes:totalBytes,imageBytes,videoBytes,textBytes,chunkBytes,uploadChunkBytes}=limits;
export const attachmentLimits=Object.freeze({count,totalBytes,imageBytes,videoBytes,textBytes,chunkBytes,uploadChunkBytes});
const imageExtensions=new Set(limits.imageExtensions),videoExtensions=new Set(limits.videoExtensions),textExtensions=new Set(limits.textExtensions);
export const attachmentAccept=[...imageExtensions,...videoExtensions,...textExtensions].join(',');

export function inspectAttachmentFile(file) {
  const name = typeof file?.name === 'string' ? file.name : '', extension = name.match(/\.[^.]+$/)?.[0]?.toLowerCase();
  if (!name || /[\\/\x00-\x1f<>:*?"|]/.test(name) || name.length > 180 || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) || /[. ]$/.test(name)) return { error: 'name' };
  const kind = imageExtensions.has(extension) ? 'image' : videoExtensions.has(extension) ? 'video' : textExtensions.has(extension) ? 'text' : '';
  if (!kind) return { error: 'type' };
  const size = file.size;
  const maximum = kind === 'image' ? attachmentLimits.imageBytes : kind === 'video' ? attachmentLimits.videoBytes : attachmentLimits.textBytes;
  if (!Number.isSafeInteger(size) || size <= 0 || size > maximum) return { error: 'size', kind };
  return { kind, size };
}

export function readAttachmentBytes(file, FileReaderClass = globalThis.FileReader) {
  return new Promise((resolve, reject) => {
    const reader = new FileReaderClass();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(new Error('The selected file could not be read.'));
    reader.onabort = () => reject(new Error('File reading was cancelled.'));
    reader.readAsArrayBuffer(file);
  });
}

export function readAttachmentChunk(file, index, chunkBytes = attachmentLimits.uploadChunkBytes, FileReaderClass = globalThis.FileReader) {
  if (![attachmentLimits.chunkBytes, attachmentLimits.uploadChunkBytes].includes(chunkBytes) || !Number.isSafeInteger(index) || index < 0 || index * chunkBytes >= file.size || typeof file.slice !== 'function') throw new Error('Invalid attachment chunk.');
  return readAttachmentBytes(file.slice(index * chunkBytes, Math.min(file.size, (index + 1) * chunkBytes)), FileReaderClass);
}

export function attachmentChunkBase64(bytes, index, encode = globalThis.btoa, chunkBytes = attachmentLimits.chunkBytes) {
  const start = index * chunkBytes;
  if (!Number.isSafeInteger(index) || index < 0 || start >= bytes.length) throw new Error('Invalid attachment chunk.');
  const chunk = bytes.subarray(start, start + chunkBytes);
  let binary = '';
  for (const value of chunk) binary += String.fromCharCode(value);
  return encode(binary);
}

export function attachmentMediaURL(value) {
  if (typeof value !== 'string') return '';
  return /^\/api\/synavique\/rooms\/[A-Za-z0-9-]+\/attachments\/[a-f0-9-]{36}\/(?:preview|file)$/.test(value)
    || /^\/api\/gallery\/images\/[A-Za-z0-9_-]+\/(?:file|thumbnail)(?:\?v=[a-f0-9]{16})?$/.test(value) ? value : '';
}
