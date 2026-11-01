import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { chmod, lstat, mkdir, open, realpath, rename, writeFile } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import sharp from 'sharp';
import { isDeepStrictEqual } from 'node:util';
import { synaviqueError } from './synavique-store.mjs';
import { createSynaviqueMaterialMedia, createSynaviqueImageDelivery } from './synavique-material-media.mjs';
export { createSynaviqueImageDelivery, normalizeSynaviqueMetadataSummary } from './synavique-material-media.mjs';

const textExtensions = ['.txt', '.md', '.markdown', '.json', '.csv', '.tsv', '.log', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.css', '.html', '.htm', '.xml', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.sql', '.sh', '.ps1', '.bat', '.cmd', '.rs', '.go', '.java', '.c', '.h', '.cpp', '.hpp', '.svelte', '.vue', '.rb', '.php'];
export const SYNAVIQUE_ATTACHMENT_LIMITS = Object.freeze({
  maxCount: 6, maxTotalBytes: 256 * 1024 * 1024, imageBytes: 64 * 1024 * 1024, videoBytes: 256 * 1024 * 1024,
  textBytes: 1024 * 1024, chunkBytes: 64 * 1024, uploadChunkBytes: 1024 * 1024, imagePixels: 64 * 1024 * 1024,
  nativeImageBytes: 2 * 1024 * 1024,
  textExtensions: Object.freeze(textExtensions), imageExtensions: Object.freeze(['.png', '.jpg', '.jpeg', '.webp', '.avif']),
  videoExtensions: Object.freeze(['.mp4', '.webm', '.mov']),
});
const uuidPattern = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const error = message => synaviqueError(message, 400, 'INVALID_ATTACHMENT');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const samePath = (left, right) => process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
const idValue = value => {
  if (typeof value !== 'string' || !uuidPattern.test(value)) throw error('첨부 식별자를 확인해 주세요.');
  return value.toLowerCase();
};

async function boundedRead(path, expectedLength, maximum = expectedLength) {
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const info = await file.stat();
    if (!info.isFile() || info.nlink !== 1 || info.size > maximum || (expectedLength !== null && info.size !== expectedLength)) throw error('저장된 첨부 용량이 변경되었습니다.');
    const bytes = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw error('저장된 첨부가 읽는 중 변경되었습니다.');
      offset += bytesRead;
    }
    const after = await file.stat();
    if (after.size !== info.size || after.ino !== info.ino || after.dev !== info.dev || after.nlink !== 1) throw error('저장된 첨부가 읽는 중 변경되었습니다.');
    return bytes;
  } finally { await file.close(); }
}

function fileSpec({ name, mime = '', size } = {}) {
  if (typeof name !== 'string' || !name || name.length > 180 || name !== name.trim()
    || /[\x00-\x1f\x7f\\/:<>|?*]/.test(name) || ['.', '..'].includes(name) || /[. ]$/.test(name)
    || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name)) throw error('첨부는 경로가 아닌 안전한 파일 이름이어야 합니다.');
  if (typeof mime !== 'string' || mime.length > 120 || /[\r\n\0]/.test(mime)) throw error('첨부 형식을 확인해 주세요.');
  const extension = extname(name).toLowerCase(), declared = mime.toLowerCase().split(';')[0].trim();
  const imageMime = ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif' })[extension] || null;
  const videoMime = ({ '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime' })[extension] || null;
  const kind = imageMime ? 'image' : videoMime ? 'video' : textExtensions.includes(extension) ? 'text' : null;
  if (!kind) throw error('지원하는 이미지·영상 또는 UTF-8 텍스트 파일을 선택해 주세요.');
  if (imageMime && declared && declared !== imageMime) throw error('이미지 이름과 MIME 형식이 다릅니다.');
  if (videoMime && declared && declared !== videoMime && declared !== 'application/octet-stream') throw error('영상 이름과 MIME 형식이 다릅니다.');
  if (!imageMime && !videoMime && declared && !/^text\/[a-z\d.+-]+$/.test(declared)
    && !['application/json', 'application/javascript', 'application/xml', 'application/x-yaml', 'application/toml', 'application/octet-stream'].includes(declared)) throw error('텍스트 이름과 MIME 형식이 다릅니다.');
  const maximum = kind === 'image' ? SYNAVIQUE_ATTACHMENT_LIMITS.imageBytes : kind === 'video' ? SYNAVIQUE_ATTACHMENT_LIMITS.videoBytes : SYNAVIQUE_ATTACHMENT_LIMITS.textBytes;
  if (!Number.isSafeInteger(size) || size < 0 || size > maximum || (kind !== 'text' && size === 0)) throw error('첨부 용량 제한을 확인해 주세요.');
  return { name, mime: imageMime || videoMime || (declared && declared !== 'application/octet-stream' ? declared : 'text/plain'), kind, size,
    extension: imageMime ? extension === '.jpeg' ? '.jpg' : extension : videoMime ? extension : '.txt' };
}

function decodeChunk(dataBase64, chunkBytes = SYNAVIQUE_ATTACHMENT_LIMITS.chunkBytes) {
  if (typeof dataBase64 !== 'string' || dataBase64.length > Math.ceil(chunkBytes / 3) * 4
    || dataBase64.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(dataBase64)) throw error('첨부 조각 형식을 확인해 주세요.');
  const bytes = Buffer.from(dataBase64, 'base64');
  if (!bytes.length || bytes.length > chunkBytes || bytes.toString('base64') !== dataBase64) throw error('첨부 조각 크기를 확인해 주세요.');
  return bytes;
}

function verifyPngContainer(bytes) {
  if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw error('실제 PNG 형식이 아닙니다.');
  let offset = 8, first = true, ended = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset), type = bytes.toString('ascii', offset + 4, offset + 8);
    if (offset + 12 + length > bytes.length || (first && (type !== 'IHDR' || length !== 13))) throw error('PNG 파일이 손상되었습니다.');
    first = false;
    offset += length + 12;
    if (type === 'IEND') { ended = length === 0 && offset === bytes.length; break; }
  }
  if (!ended) throw error('PNG 파일 끝을 확인할 수 없습니다.');
}

async function verifyContent(bytes, spec) {
  if (bytes.length !== spec.size) throw error('신고한 용량과 실제 첨부 용량이 다릅니다.');
  if (spec.kind === 'text') {
    try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw error('텍스트 첨부는 올바른 UTF-8이어야 합니다.'); }
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(bytes.toString('utf8'))) throw error('바이너리 또는 제어 문자가 포함된 텍스트는 지원하지 않습니다.');
    return;
  }
  if (spec.kind === 'video') {
    const container = spec.mime === 'video/webm' ? bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
      : bytes.length >= 12 && ['ftyp', ...(spec.mime === 'video/quicktime' ? ['moov', 'mdat', 'wide'] : [])].includes(bytes.toString('ascii', 4, 8));
    if (!container) throw error('영상 파일의 실제 컨테이너 형식을 확인할 수 없습니다.');
    return; // The bounded video probe and real frame decode run before binding.
  }
  if (spec.mime === 'image/png') verifyPngContainer(bytes);
  else if (spec.mime === 'image/jpeg' && (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9)) throw error('실제 JPEG 형식이 아닙니다.');
  else if (spec.mime === 'image/webp' && (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP' || bytes.readUInt32LE(4) + 8 !== bytes.length)) throw error('실제 WebP 형식이 아닙니다.');
  try {
    const image = sharp(bytes, { limitInputPixels: SYNAVIQUE_ATTACHMENT_LIMITS.imagePixels, failOn: 'warning' });
    const info = await image.metadata();
    const format = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/webp': 'webp', 'image/avif': 'heif' }[spec.mime];
    if (info.format !== format || spec.mime === 'image/avif' && info.compression !== 'av1' || !info.width || !info.height || (info.pages || 1) !== 1) throw new Error('format');
    await image.stats(); // Decode the image; a matching header alone is insufficient.
  } catch { throw error('이미지가 손상되었거나 지원하는 단일 이미지·해상도 범위를 벗어났습니다.'); }
}

export function validateSynaviqueAttachmentBatch(attachments = []) {
  if (!Array.isArray(attachments) || attachments.length > SYNAVIQUE_ATTACHMENT_LIMITS.maxCount) throw error('한 메시지에는 첨부를 6개까지 보낼 수 있습니다.');
  const ids = new Set();
  let total = 0;
  for (const item of attachments) {
    const id = idValue(item?.id);
    if (ids.has(id)) throw error('같은 첨부가 중복되었습니다.');
    ids.add(id);
    if (item?.origin === 'asset') {
      if (!['image', 'video'].includes(item.kind) || typeof item.assetId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(item.assetId)
        || typeof item.revision !== 'string' || !item.revision || item.revision.length > 256 || /[\x00-\x1f\x7f]/.test(item.revision)
        || typeof item.name !== 'string' || !item.name || item.name.length > 255 || /[\x00-\x1f\x7f]/.test(item.name)
        || typeof item.mime !== 'string' || !/^(?:image|video)\/[a-z0-9.+-]+$/i.test(item.mime)
        || !Number.isSafeInteger(item.size) || item.size < 0
        || item.sha256 !== undefined && (typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256))) throw error('자산 첨부의 확인된 참조를 선택해 주세요.');
    } else { fileSpec(item); total += item.size; }
  }
  if (total > SYNAVIQUE_ATTACHMENT_LIMITS.maxTotalBytes) throw error('업로드 첨부의 합계는 256 MiB 이하여야 합니다.');
  return attachments;
}

const inline = value => JSON.stringify(String(value ?? ''));
// Keep the comparison input identical to what the renderer actually writes.
// Timestamps/revisions alone cannot detect an edited body, failure or attachment.
function transcriptSource({ room, messages = [] }) {
  return { title: `Title: ${inline(room.title)}`, roomId: `Room ID: ${inline(room.id)}`,
    note: room.note ? String(room.note) : null,
    messages: messages.map((item, index) => {
      const content = String(item.content ?? ''), failure = item.execution?.failure;
      return { heading: `## ${index + 1}. ${item.provider || item.role || 'unknown'}`,
        metadata: `Message ID: ${inline(item.id)} | Order: ${inline(item.seq ?? index + 1)} | Role: ${inline(item.role)} | Kind: ${inline(item.kind)} | Status: ${inline(item.status)}`,
        created: `Created: ${inline(item.createdAt)} | Body characters: ${content.length}`,
        state: item.status === 'complete' ? null : `Recorded state: ${item.status === 'cancelled' ? 'interrupted / partial; completed file changes were not rolled back' : item.status === 'error' ? 'failed / possibly partial' : 'in progress / incomplete'}.`,
        failure: failure ? `Failure code: ${inline(failure.code)} | Reason: ${inline(failure.message)}` : null,
        attachments: (item.attachments || []).map(attachment => attachment.origin === 'asset'
          ? `Attachment (registered Asset reference, not embedded): name=${inline(attachment.name)}; type=${inline(attachment.mime)}; bytes=${inline(attachment.size)}; id=${inline(attachment.id)}; assetId=${inline(attachment.assetId)}; revision=${inline(attachment.revision)}`
          : `Attachment (local path reference, not embedded): name=${inline(attachment.name)}; type=${inline(attachment.mime)}; bytes=${inline(attachment.size)}; id=${inline(attachment.id)}; path=${inline(attachment.path || 'unavailable')}`), content };
    }) };
}
function renderRoomMarkdown(source) {
  const lines = ['# SYNAVIQUE room transcript', '', source.title, source.roomId, '',
    'This is the recorded source, not a summary, an agreement judgment, or a restored CLI session.',
    'Attachment files are local path references, not embedded files. Tool settings and authentication are not added.', ''];
  if (source.note !== null) lines.push('## Room note (source)', '', source.note, '');
  for (const item of source.messages) {
    lines.push(item.heading, '', item.metadata, item.created, '');
    if (item.state !== null) lines.push(item.state, '');
    if (item.failure !== null) lines.push(item.failure, '');
    lines.push(...item.attachments);
    if (item.attachments.length) lines.push('');
    lines.push(item.content, '', '---', '');
  }
  return lines.join('\n');
}
export function buildRoomMarkdown(input) { return renderRoomMarkdown(transcriptSource(input)); }
const transcriptCacheLimits = { rooms: 4, messages: 2000, chars: 2 * 1024 * 1024 };
function sourceChars(value) {
  if (typeof value === 'string') return value.length;
  if (!value || typeof value !== 'object') return 0;
  return Object.values(value).reduce((sum, item) => sum + sourceChars(item), 0);
}

export async function createSynaviqueMaterials({ directory }) {
  const base = resolve(directory);
  await mkdir(base, { recursive: true });
  if ((await lstat(base)).isSymbolicLink() || !samePath(await realpath(base), base)) throw error('첨부 보관 경로에는 연결 폴더를 사용할 수 없습니다.');
  const root = resolve(base, 'materials'), locks = new Map(), transcriptCache = new Map();
  let cachedMessages = 0, cachedChars = 0;
  const forgetTranscript = key => {
    const previous = transcriptCache.get(key);
    if (previous) { cachedMessages -= previous.source.messages.length; cachedChars -= previous.chars; transcriptCache.delete(key); }
  };
  const rememberTranscript = (key, source, result) => {
    forgetTranscript(key);
    const chars = sourceChars(source);
    if (source.messages.length > transcriptCacheLimits.messages || chars > transcriptCacheLimits.chars) return;
    transcriptCache.set(key, { source, result, chars }); cachedMessages += source.messages.length; cachedChars += chars;
    while (transcriptCache.size > transcriptCacheLimits.rooms || cachedMessages > transcriptCacheLimits.messages || cachedChars > transcriptCacheLimits.chars) forgetTranscript(transcriptCache.keys().next().value);
  };
  async function safePath(...parts) {
    const target = resolve(root, ...parts), local = relative(base, target);
    if (!local || isAbsolute(local) || local === '..' || local.startsWith('..' + sep)) throw error('첨부 보관 범위를 벗어났습니다.');
    let current = base;
    for (const segment of local.split(sep)) {
      current = resolve(current, segment);
      try {
        const info = await lstat(current);
        if (info.isSymbolicLink() || !samePath(await realpath(current), current)) throw error('연결된 첨부 보관 경로는 사용할 수 없습니다.');
      } catch (caught) { if (caught.code === 'ENOENT') break; throw caught; }
    }
    return target;
  }
  async function ensure(...parts) {
    const target = await safePath(...parts);
    await mkdir(target, { recursive: true });
    await safePath(...parts);
    return target;
  }
  async function locked(roomId, id, fn) {
    const key = `${idValue(roomId)}:${idValue(id)}`, prior = locks.get(key) || Promise.resolve();
    const operation = prior.catch(() => {}).then(fn);
    locks.set(key, operation);
    try { return await operation; } finally { if (locks.get(key) === operation) locks.delete(key); }
  }
  async function metadata(roomId, id) {
    const file = await safePath(idValue(roomId), 'attachments', idValue(id), 'metadata.json');
    let data;
    try { data = JSON.parse((await boundedRead(file, null, 1024 * 1024)).toString('utf8')); }
    catch (caught) { if (caught.code === 'ENOENT') throw synaviqueError('첨부를 찾을 수 없습니다.', 404, 'ATTACHMENT_NOT_FOUND'); throw error('첨부 기록을 확인할 수 없습니다.'); }
    if (data.id !== idValue(id) || data.roomId !== idValue(roomId) || !['pending', 'complete'].includes(data.state)) throw error('첨부 기록이 올바르지 않습니다.');
    const spec = fileSpec(data), chunkBytes = data.chunkBytes ?? SYNAVIQUE_ATTACHMENT_LIMITS.chunkBytes;
    if (spec.extension !== data.extension || spec.kind !== data.kind || spec.mime !== data.mime
      || ![SYNAVIQUE_ATTACHMENT_LIMITS.chunkBytes, SYNAVIQUE_ATTACHMENT_LIMITS.uploadChunkBytes].includes(chunkBytes)
      || !Number.isSafeInteger(data.bytesReceived) || data.bytesReceived < 0 || data.bytesReceived > data.size
      || !Number.isSafeInteger(data.nextIndex) || data.nextIndex < 0 || data.nextIndex > Math.ceil(data.size / chunkBytes)
      || !Array.isArray(data.chunks) || data.chunks.length !== data.nextIndex) throw error('첨부 기록이 올바르지 않습니다.');
    if (data.state === 'complete' && (!/^[a-f0-9]{64}$/.test(data.sha256 || '') || data.bytesReceived !== data.size)) throw error('완료된 첨부 기록이 올바르지 않습니다.');
    return data;
  }
  async function saveMetadata(data) {
    const parent = await safePath(data.roomId, 'attachments', data.id), temp = resolve(parent, `${randomUUID()}.tmp`);
    await writeFile(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
    await rename(temp, await safePath(data.roomId, 'attachments', data.id, 'metadata.json'));
  }
  let mediaProcessor;
  async function mediaInspector() {
    const scratchDir = await ensure('.media-scratch');
    mediaProcessor ||= createSynaviqueMaterialMedia({ scratchDir, validateScratch: () => safePath('.media-scratch') });
    return mediaProcessor;
  }
  // Hash with bounded memory. File serving keeps this exact verified handle,
  // rather than reopening an arbitrary path after ownership checks.
  async function verifiedOriginal(data) {
    const path = await safePath(data.roomId, 'attachments', data.id, `content${data.extension}`);
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.nlink !== 1 || stat.size !== data.size) throw error('저장된 첨부가 변경되었습니다.');
      const hash = createHash('sha256'), block = Buffer.alloc(Math.min(1024 * 1024, Math.max(1, stat.size)));
      let position = 0;
      while (position < stat.size) {
        const { bytesRead } = await handle.read(block, 0, Math.min(block.length, stat.size - position), position);
        if (!bytesRead) throw error('첨부가 읽는 중 변경되었습니다.');
        hash.update(block.subarray(0, bytesRead)); position += bytesRead;
      }
      const after = await handle.stat();
      if (after.size !== stat.size || after.ino !== stat.ino || after.dev !== stat.dev || after.nlink !== 1 || after.mtimeMs !== stat.mtimeMs
        || hash.digest('hex') !== data.sha256) throw error('저장된 첨부의 무결성이 다릅니다.');
      return { handle, stat, path, mime: data.mime, name: data.name };
    } catch (caught) { await handle.close(); throw caught; }
  }
  async function writePreview(data, bytes) {
    const path = await safePath(data.roomId, 'attachments', data.id, 'preview.webp');
    try { await writeFile(path, bytes, { flag: 'wx', mode: 0o400 }); }
    catch (caught) {
      if (caught.code !== 'EEXIST') throw caught;
      if (digest(await boundedRead(path, bytes.length)) !== digest(bytes)) throw error('저장된 미리보기의 무결성이 다릅니다.');
    }
    return { previewSha256: digest(bytes), previewBytes: bytes.length };
  }
  async function ensurePrepared(data) {
    if (data.kind === 'text') return data;
    if (data.preparationVersion === 1 && data.media && data.metadataSummary && /^[a-f0-9]{64}$/.test(data.previewSha256 || '')
      && Number.isSafeInteger(data.previewBytes) && data.previewBytes > 0 && data.previewBytes <= SYNAVIQUE_ATTACHMENT_LIMITS.nativeImageBytes) return data;
    const original = await verifiedOriginal(data);
    try {
      const prepared = await (await mediaInspector()).inspect({ ...data, path: original.path });
      const next = { ...data, preparationVersion: 1, media: prepared.media, metadataSummary: prepared.metadataSummary, ...await writePreview(data, prepared.preview) };
      await saveMetadata(next);
      return next;
    } finally { await original.handle.close(); }
  }
  function describe(data, path) {
    const prefix = `/api/synavique/rooms/${data.roomId}/attachments/${data.id}`;
    return { id: data.id, name: data.name, mime: data.mime, kind: data.kind, size: data.size, sha256: data.sha256, path, origin: 'upload',
      fileUrl: `${prefix}/file`, ...(data.kind === 'text' ? {} : { previewUrl: `${prefix}/preview`, media: data.media, metadataSummary: data.metadataSummary }) };
  }
  async function descriptor(data) {
    const prepared = await ensurePrepared(data), original = await verifiedOriginal(prepared);
    try { return describe(prepared, original.path); } finally { await original.handle.close(); }
  }
  async function begin(roomId, input) {
    const room = idValue(roomId), spec = fileSpec(input), id = randomUUID();
    const chunkBytes = input?.chunkBytes ?? SYNAVIQUE_ATTACHMENT_LIMITS.chunkBytes;
    if (![SYNAVIQUE_ATTACHMENT_LIMITS.chunkBytes, SYNAVIQUE_ATTACHMENT_LIMITS.uploadChunkBytes].includes(chunkBytes)) throw error('지원하는 첨부 조각 크기를 사용해 주세요.');
    const parent = await ensure(room, 'attachments');
    await mkdir(resolve(parent, id));
    await writeFile(await safePath(room, 'attachments', id, 'upload.bin'), '', { flag: 'wx', mode: 0o600 });
    const record = { ...spec, id, roomId: room, state: 'pending', bytesReceived: 0, nextIndex: 0, chunkBytes, chunks: [] };
    await saveMetadata(record);
    return { id, name: spec.name, mime: spec.mime, kind: spec.kind, size: spec.size, chunkBytes };
  }
  async function append(roomId, id, { index, dataBase64 } = {}) {
    return locked(roomId, id, async () => {
      const data = await metadata(roomId, id), chunkBytes = data.chunkBytes ?? SYNAVIQUE_ATTACHMENT_LIMITS.chunkBytes, bytes = decodeChunk(dataBase64, chunkBytes);
      if (data.state === 'pending' && Number.isSafeInteger(index) && index >= 0 && index < data.nextIndex) {
        const previousChunk = data.chunks?.[index];
        if (previousChunk?.size !== bytes.length || previousChunk.sha256 !== digest(bytes)) throw error('이전 첨부 조각과 재전송 내용이 다릅니다.');
        return { id: data.id, bytesReceived: data.bytesReceived, nextIndex: data.nextIndex };
      }
      if (data.state !== 'pending' || !Number.isSafeInteger(index) || index !== data.nextIndex
        || bytes.length !== Math.min(chunkBytes, data.size - data.bytesReceived)) throw error('첨부 조각 순서 또는 용량이 올바르지 않습니다.');
      const path = await safePath(data.roomId, 'attachments', data.id, 'upload.bin'), previous = await lstat(path);
      if (!previous.isFile() || previous.nlink !== 1 || previous.size !== data.bytesReceived) throw error('진행 중인 첨부 파일이 변경되었습니다.');
      const file = await open(path, constants.O_WRONLY | (constants.O_NOFOLLOW || 0));
      try {
        const current = await file.stat();
        if (current.size !== previous.size || current.ino !== previous.ino || current.dev !== previous.dev) throw error('첨부 파일 경로가 변경되었습니다.');
        await file.write(bytes, 0, bytes.length, data.bytesReceived);
        await file.sync();
      } finally { await file.close(); }
      await saveMetadata({ ...data, bytesReceived: data.bytesReceived + bytes.length, nextIndex: data.nextIndex + 1,
        chunks: [...(data.chunks || []), { size: bytes.length, sha256: digest(bytes) }] });
      return { id: data.id, bytesReceived: data.bytesReceived + bytes.length, nextIndex: data.nextIndex + 1 };
    });
  }
  async function finish(roomId, id) {
    return locked(roomId, id, async () => {
      const data = await metadata(roomId, id);
      if (data.state === 'complete') return descriptor(data);
      if (data.bytesReceived !== data.size) throw error('첨부 전송이 아직 끝나지 않았습니다.');
      const from = await safePath(data.roomId, 'attachments', data.id, 'upload.bin'), bytes = await boundedRead(from, data.size);
      await verifyContent(bytes, data);
      const prepared = data.kind === 'text' ? {} : await (await mediaInspector()).inspect({ ...data, path: from });
      const preview = prepared.preview ? await writePreview(data, prepared.preview) : {};
      const to = await safePath(data.roomId, 'attachments', data.id, `content${data.extension}`);
      await rename(from, to);
      await chmod(to, 0o400);
      const next = { ...data, state: 'complete', sha256: digest(bytes), ...(prepared.preview ? { preparationVersion: 1, media: prepared.media, metadataSummary: prepared.metadataSummary, ...preview } : {}) };
      await saveMetadata(next);
      return descriptor(next);
    });
  }
  async function get(roomId, id) {
    return locked(roomId, id, async () => {
      const data = await metadata(roomId, id);
      if (data.state !== 'complete') throw error('완료되지 않은 첨부는 보낼 수 없습니다.');
      return descriptor(data);
    });
  }
  async function read(roomId, id) {
    return locked(roomId, id, async () => {
      const data = await metadata(roomId, id);
      if (data.state !== 'complete') throw error('완료되지 않은 첨부는 보낼 수 없습니다.');
      const prepared = await ensurePrepared(data), item = await descriptor(prepared);
      if (item.kind === 'video') return { ...item, posterBytes: await previewBytes(prepared), posterTime: 0 };
      const bytes = await boundedRead(item.path, item.size);
      if (digest(bytes) !== item.sha256) throw error('첨부를 읽는 동안 내용이 변경되었습니다.');
      return { ...item, bytes };
    });
  }
  async function previewBytes(data) {
    if (data.kind === 'text') throw error('텍스트 첨부에는 이미지 미리보기가 없습니다.');
    const bytes = await boundedRead(await safePath(data.roomId, 'attachments', data.id, 'preview.webp'), data.previewBytes, SYNAVIQUE_ATTACHMENT_LIMITS.nativeImageBytes);
    if (digest(bytes) !== data.previewSha256) throw error('저장된 미리보기의 무결성이 다릅니다.');
    return bytes;
  }
  async function preview(roomId, id) {
    return locked(roomId, id, async () => {
      const data = await metadata(roomId, id);
      if (data.state !== 'complete') throw error('완료되지 않은 첨부는 볼 수 없습니다.');
      const prepared = await ensurePrepared(data), original = await verifiedOriginal(prepared);
      try { return { bytes: await previewBytes(prepared), mime: 'image/webp' }; } finally { await original.handle.close(); }
    });
  }
  async function file(roomId, id) {
    return locked(roomId, id, async () => {
      const data = await metadata(roomId, id);
      if (data.state !== 'complete') throw error('완료되지 않은 첨부는 볼 수 없습니다.');
      return verifiedOriginal(data);
    });
  }
  async function delivery(roomId, id) {
    return locked(roomId, id, async () => {
      const data = await metadata(roomId, id);
      if (data.state !== 'complete') throw error('완료되지 않은 첨부는 보낼 수 없습니다.');
      const prepared = await ensurePrepared(data), original = await verifiedOriginal(prepared);
      try {
        const item = describe(prepared, original.path), bytes = item.kind === 'video' ? await previewBytes(prepared) : await boundedRead(original.path, item.size);
        if (item.kind === 'text') return { ...item, bytes };
        return createSynaviqueImageDelivery(bytes, { ...item, sourceSha256: item.sha256, representation: item.kind === 'video' ? 'video-poster' : 'image' });
      } finally { await original.handle.close(); }
    });
  }
  async function writeTranscript({ room, messages }) {
    const key = idValue(room.id), source = transcriptSource({ room, messages }), cached = transcriptCache.get(key);
    if (cached && isDeepStrictEqual(cached.source, source)) {
      // A source hit avoids assembly/encoding/source hashing, never path or
      // content-integrity checks on the immutable host-owned transcript file.
      await ensure(key, 'transcripts');
      const path = await safePath(key, 'transcripts', `${cached.result.sha256}.md`);
      try {
        if (digest(await boundedRead(path, cached.result.bytes)) !== cached.result.sha256) throw error('방 원문 사본의 무결성이 다릅니다.');
        rememberTranscript(key, cached.source, cached.result);
        return { ...cached.result };
      } catch (caught) { if (caught.code !== 'ENOENT') throw caught; forgetTranscript(key); }
    }
    const markdown = renderRoomMarkdown(source), bytes = Buffer.from(markdown, 'utf8'), sha256 = digest(bytes);
    await ensure(key, 'transcripts');
    const path = await safePath(key, 'transcripts', `${sha256}.md`);
    try { await writeFile(path, bytes, { flag: 'wx', mode: 0o400 }); }
    catch (caught) { if (caught.code !== 'EEXIST') throw caught; if (digest(await boundedRead(path, bytes.length)) !== sha256) throw error('방 원문 사본의 무결성이 다릅니다.'); }
    const result = { path, bytes: bytes.length, sha256 }; rememberTranscript(key, source, result);
    return { ...result };
  }

  return { begin, append, finish, get, read, preview, file, delivery, writeTranscript, close: async () => { await mediaProcessor?.close(); }, limits: SYNAVIQUE_ATTACHMENT_LIMITS };
}
