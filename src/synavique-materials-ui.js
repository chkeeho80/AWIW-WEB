// These are application limits, independent of a provider's context or plan limit.
export const attachmentLimits = Object.freeze({ count: 6, imageBytes: 64 * 1024 * 1024, videoBytes: 256 * 1024 * 1024, textBytes: 1024 * 1024, totalBytes: 256 * 1024 * 1024, chunkBytes: 64 * 1024, uploadChunkBytes: 1024 * 1024 });
const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif']);
const videoExtensions = new Set(['.mp4', '.webm', '.mov']);
export const attachmentAccept = '.png,.jpg,.jpeg,.webp,.avif,.mp4,.webm,.mov,.txt,.md,.markdown,.json,.csv,.tsv,.log,.js,.mjs,.cjs,.ts,.tsx,.jsx,.py,.css,.html,.htm,.xml,.yaml,.yml,.toml,.ini,.cfg,.sql,.sh,.ps1,.bat,.cmd,.rs,.go,.java,.c,.h,.cpp,.hpp,.svelte,.vue,.rb,.php';
const textExtensions = new Set(attachmentAccept.split(',').filter(value => !imageExtensions.has(value) && !videoExtensions.has(value)));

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

export function isRoomHistoryContinuation(execution) {
  return execution?.continuation === 'room-history' || execution?.context?.continuation === 'room-history';
}

export function executionContextSummary(execution, { ko = false } = {}) {
  const context = execution?.context, history = context?.history;
  const roomHistory = isRoomHistoryContinuation(execution);
  const historyLabel = ko ? '웹앱 이력으로 이어가기' : 'Web-app history';
  if (!history || !Number.isInteger(history.messageCount)) return roomHistory ? historyLabel : '';
  const mode = context.sessionMode || execution.sessionMode;
  const session = roomHistory ? historyLabel : mode === 'resume' ? ko ? '세션 재개' : 'Resumed session' : mode === 'fresh' ? ko ? '별도 새 세션' : 'Separate new session' : ko ? '새 세션' : 'New session';
  const omitted = Number.isInteger(history.omittedCount) && history.omittedCount > 0 ? ko ? ` · ${history.omittedCount}개 생략` : ` · ${history.omittedCount} omitted` : '';
  const submitted = ['submitted', 'returned'].includes(context.deliveryState);
  return ko ? `${session} · 방 이력 ${history.messageCount}개 ${submitted ? 'CLI 전달' : '준비'}${omitted}` : `${session} · ${history.messageCount} room messages ${submitted ? 'submitted to CLI' : 'prepared'}${omitted}`;
}
