import { createHash } from 'node:crypto';
import { showMediaSchema, validateMediaPresentation } from '../mcp/media-presentation.mjs';

const text = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max) : '';
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const hash = value => createHash('sha256').update(value).digest('hex').slice(0, 24);
export const synaviqueMediaPreviewId = (callId, itemId) => 'preview_' + hash(callId + '\0' + itemId);

// Persist only declarative, bounded identities. Tool HTML, bytes, paths and
// caller supplied URLs never become chat markup or a filesystem capability.
export function normalizeSynaviqueMediaPreview(value) {
  if (!value || !/^preview_[a-f0-9]{24}$/.test(value.id || '') || !/^[a-f0-9]{24}$/.test(value.callId || '')
    || !['image', 'video', 'audio'].includes(value.mediaType) || !/^[a-f0-9]{64}$/.test(value.revision || '')) return null;
  const result = { id: value.id, callId: value.callId, mediaType: value.mediaType, title: text(value.title, 240), revision: value.revision };
  if (value.source === 'asset' && identifier(value.assetId)) Object.assign(result, { source: 'asset', assetId: value.assetId });
  else if (value.source === 'civitai' && Number.isSafeInteger(value.civitaiImageId) && value.civitaiImageId > 0
    && value.resultId === `civitai_image_${value.civitaiImageId}` && value.mediaType === 'image')
    Object.assign(result, { source: 'civitai', resultId: value.resultId, civitaiImageId: value.civitaiImageId });
  else if (value.source === 'codex-image-generation' && identifier(value.generatedImageId) && value.mediaType === 'image')
    Object.assign(result, { source: value.source, generatedImageId: value.generatedImageId });
  else return null;
  for (const key of ['width', 'height']) if (Number.isSafeInteger(value[key]) && value[key] > 0 && value[key] <= 32768) result[key] = value[key];
  if (value.caption) result.caption = text(value.caption, 2000);
  if (value.status === 'unavailable') { result.status = 'unavailable'; result.error = 'This media preview is currently unavailable.'; }
  return result;
}

function resultData(result) {
  if (!result || result.isError) return null;
  if (result.structuredContent?.data) return result.structuredContent.data;
  const content = typeof result.content === 'string' ? [{ type: 'text', text: result.content }] : result.content;
  for (const block of Array.isArray(content) ? content.slice(0, 20) : []) {
    if (block?.type !== 'text' || typeof block.text !== 'string' || block.text.length > 512000) continue;
    try { const value = JSON.parse(block.text); if (value?.data?.items) return value.data; } catch {}
  }
  return null;
}

export function synaviqueMediaResultPreviews({ callId, input, result }) {
  if (typeof callId !== 'string' || !callId || callId.length > 200) return [];
  let selection;
  try { selection = showMediaSchema.parse(typeof input === 'string' ? JSON.parse(input) : input); validateMediaPresentation([...(selection.assetIds || []), ...(selection.civitaiImageIds || []).map(id => `civitai_image_${id}`)], selection.presentation); }
  catch { return []; }
  const data = resultData(result);
  if (!Array.isArray(data?.items) || data.items.length > 6) return [];
  const selected = new Set([...(selection.assetIds || []), ...(selection.civitaiImageIds || []).map(id => `civitai_image_${id}`)]);
  const captions = new Map((selection.presentation?.groups || []).flatMap(group => group.items).map(item => [item.assetId || item.resultId, item.caption]));
  const seen = new Set();
  const byId = new Map(data.items.map(item => [item?.assetId || item?.resultId, item]));
  const ordered = selection.presentation ? selection.presentation.groups.flatMap(group => group.items).map(item => byId.get(item.assetId || item.resultId)).filter(Boolean) : data.items;
  return ordered.flatMap(item => {
    const itemId = item?.assetId || item?.resultId;
    if (!selected.has(itemId) || seen.has(itemId) || item.error) return [];
    seen.add(itemId);
    const normalized = normalizeSynaviqueMediaPreview({ id: synaviqueMediaPreviewId(callId, itemId), callId: hash(callId),
      source: item.assetId ? 'asset' : 'civitai', assetId: item.assetId, resultId: item.resultId, civitaiImageId: item.source?.imageId,
      mediaType: item.mediaType, title: item.title, revision: item.revision, caption: captions.get(itemId) });
    return normalized ? [normalized] : [];
  });
}

export function synaviqueMediaPreviewView(roomId, messageId, previews) {
  return (Array.isArray(previews) ? previews : []).map(normalizeSynaviqueMediaPreview).filter(Boolean).slice(0, 24).map(item => {
    const route = `/api/synavique/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}/media/${item.id}`;
    return { ...item, fileUrl: route + '/file', previewUrl: route + '/preview' };
  });
}
