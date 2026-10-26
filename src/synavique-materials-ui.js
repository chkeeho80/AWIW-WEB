// These are application limits, independent of a provider's context or plan limit.
export const attachmentLimits = Object.freeze({ count: 6, imageBytes: 4 * 1024 * 1024, textBytes: 1024 * 1024, totalBytes: 12 * 1024 * 1024, chunkBytes: 64 * 1024 });
export const attachmentAccept = '.png,.jpg,.jpeg,.txt,.md,.markdown,.json,.csv,.tsv,.log,.js,.mjs,.cjs,.ts,.tsx,.jsx,.py,.css,.html,.htm,.xml,.yaml,.yml,.toml,.ini,.cfg,.sql,.sh,.ps1,.bat,.cmd,.rs,.go,.java,.c,.h,.cpp,.hpp,.svelte,.vue,.rb,.php';
const textExtensions = new Set(attachmentAccept.split(',').filter(value => !['.png', '.jpg', '.jpeg'].includes(value)));

export function inspectAttachmentFile(file) {
  const name = typeof file?.name === 'string' ? file.name : '', extension = name.match(/\.[^.]+$/)?.[0]?.toLowerCase();
  if (!name || /[\\/\x00-\x1f<>:*?"|]/.test(name) || name.length > 180 || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) || /[. ]$/.test(name)) return { error: 'name' };
  const kind = ['.png', '.jpg', '.jpeg'].includes(extension) ? 'image' : textExtensions.has(extension) ? 'text' : '';
  if (!kind) return { error: 'type' };
  const size = file.size;
  if (!Number.isSafeInteger(size) || size <= 0 || size > (kind === 'image' ? attachmentLimits.imageBytes : attachmentLimits.textBytes)) return { error: 'size', kind };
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

export function attachmentChunkBase64(bytes, index, encode = globalThis.btoa) {
  const start = index * attachmentLimits.chunkBytes;
  if (!Number.isSafeInteger(index) || index < 0 || start >= bytes.length) throw new Error('Invalid attachment chunk.');
  const chunk = bytes.subarray(start, start + attachmentLimits.chunkBytes);
  let binary = '';
  for (const value of chunk) binary += String.fromCharCode(value);
  return encode(binary);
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
