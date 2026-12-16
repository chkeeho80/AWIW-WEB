import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import sharp from 'sharp';
import { readImageMetadata } from './gallery-metadata.mjs';
import { createGalleryVideoProcessor } from './gallery-video.mjs';
import { fail as appFail } from './app-error.mjs';

const text = (value, max) => typeof value === 'string' ? value.replaceAll('\0', '').slice(0, max) : '';
const finite = value => Number.isFinite(value) && value >= 0 ? value : 0;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const previewLimit = 2 * 1024 * 1024;
const fail = message => appFail(400, message, 'INVALID_ATTACHMENT');

// The original normalized metadata can contain a graph and unbounded source
// prose. Room descriptors retain only useful bounded generation facts.
export function normalizeSynaviqueMetadataSummary(raw, { source = 'upload' } = {}) {
  const value = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const status = ['available', 'not_found', 'unavailable'].includes(value.status) ? value.status : 'not_found';
  const parameters = (Array.isArray(value.parameters) ? value.parameters : []).slice(0, 32).flatMap(item => {
    const label = text(item?.label, 100), content = typeof item?.value === 'number' || typeof item?.value === 'boolean' ? String(item.value) : text(item?.value, 512);
    return label && content ? [{ label, value: content }] : [];
  });
  const references = (Array.isArray(value.references) ? value.references : []).slice(0, 32).map(item => Object.fromEntries(
    ['kind', 'name', 'hash', 'algorithm', 'air', 'versionId', 'modelId', 'fileId'].flatMap(key => {
      const content = typeof item?.[key] === 'number' ? String(item[key]) : text(item?.[key], key === 'name' || key === 'air' ? 512 : 128);
      return content ? [[key, content]] : [];
    })));
  return { status, origin: source === 'asset' ? 'asset' : 'upload', source: text(value.source, 160), metadataFormat: text(value.metadataFormat, 80) || 'unknown',
    positive: text(value.positive, 4000), negative: text(value.negative, 2000), parameters, references,
    hasWorkflow: Boolean(value.workflow || value.hasWorkflow), hasPromptGraph: Boolean(value.promptGraph || value.hasPromptGraph),
    truncated: value.truncated === true || String(value.positive || '').length > 4000 || String(value.negative || '').length > 2000 || (value.parameters?.length || 0) > 32 || (value.references?.length || 0) > 32,
  };
}

export async function createSynaviqueImageDelivery(bytes, { id, name, media, metadataSummary, sourceSha256, representation = 'image' } = {}) {
  let output = await sharp(bytes, { limitInputPixels: 64 * 1024 * 1024, failOn: 'warning' }).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  if (output.length > previewLimit) output = await sharp(output).resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 65 }).toBuffer();
  if (!output.length || output.length > previewLimit) throw fail('이미지 첨부를 AI 입력 크기로 준비하지 못했습니다.');
  const safeName = text(name, 160) || 'material';
  return { id, name: /\.jpe?g$/i.test(safeName) ? safeName : safeName + (representation === 'video-poster' ? '.poster.jpg' : '.jpg'),
    mime: 'image/jpeg', kind: 'image', size: output.length, sha256: hash(output), bytes: output,
    ...(media ? { media } : {}), ...(metadataSummary ? { metadataSummary } : {}),
    sourceSha256: sourceSha256 || hash(bytes), representation,
  };
}

export function createSynaviqueMaterialMedia({ scratchDir, validateScratch = async () => {} }) {
  const video = createGalleryVideoProcessor({ scratchDir, validateScratch, inputLimit: 256 * 1024 * 1024, pixelLimit: 64 * 1024 * 1024,
    maxPending: 8, processTimeoutMs: 30000, copyTimeoutMs: 120000 });
  const withFile = async (path, size, work) => {
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try { const stat = await handle.stat(); if (!stat.isFile() || stat.nlink !== 1 || stat.size !== size) throw fail('첨부 파일이 변경되었습니다.'); return await work(handle); }
    finally { await handle.close(); }
  };
  return {
    async inspect(item) {
      if (item.kind === 'text') return {};
      return withFile(item.path, item.size, async handle => {
        let metadata, media, preview;
        if (item.kind === 'video') {
          metadata = await video.read(handle, item.size, { filename: item.name });
          if (!metadata.width || !metadata.height || !metadata.video?.duration || metadata.width * metadata.height > 64 * 1024 * 1024) throw fail('영상의 해상도와 길이를 확인할 수 없습니다.');
          media = { width: metadata.width, height: metadata.height, format: metadata.format, duration: finite(metadata.video.duration), frameRate: finite(metadata.video.frameRate), hasAudio: metadata.video.hasAudio === true };
          preview = await video.thumbnail({ handle, size: item.size, width: metadata.width, height: metadata.height });
        } else {
          // Decode through the verified handle. A libvips path cache can keep a
          // Windows upload locked after conversion and prevent its final rename.
          const imageBytes = await handle.readFile();
          const info = await sharp(imageBytes, { limitInputPixels: 64 * 1024 * 1024, failOn: 'warning' }).metadata();
          const rotated = [5, 6, 7, 8].includes(info.orientation);
          media = { width: rotated ? info.height : info.width, height: rotated ? info.width : info.height, format: item.mime.split('/')[1].toUpperCase() };
          try { metadata = await readImageMetadata(handle, item.size, { filename: item.name }); }
          catch { metadata = { status: 'unavailable', source: '', metadataFormat: 'unknown' }; }
          preview = await sharp(imageBytes, { limitInputPixels: 64 * 1024 * 1024, failOn: 'warning' }).rotate().resize({ width: 384, height: 384, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
        }
        if (!preview?.length || preview.length > previewLimit) throw fail('첨부 미리보기를 준비하지 못했습니다.');
        return { media, metadataSummary: normalizeSynaviqueMetadataSummary(metadata), preview };
      });
    },
    close: () => video.close(),
  };
}
