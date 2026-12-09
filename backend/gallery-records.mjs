import path from 'node:path';
import { createHash } from 'node:crypto';
import { GALLERY_METADATA_REVISION, galleryMetadataRevision } from './gallery-metadata.mjs';
import { decodeGalleryMetadata } from './gallery-metadata-codec.mjs';
import { isAudio, isVideo } from './gallery-media-types.mjs';

const parse = (text, fallback = null) => {
  try { return JSON.parse(text); } catch { return fallback; }
};

export function workflowPresence(metadata) {
  if (!['available', 'not_found'].includes(metadata?.status)) {
    return { hasWorkflow: null, hasPromptGraph: null };
  }
  return {
    hasWorkflow: Array.isArray(metadata.workflow?.nodes),
    hasPromptGraph: !!metadata.promptGraph && typeof metadata.promptGraph === 'object' && !Array.isArray(metadata.promptGraph),
  };
}

function workflowFlags(row, summary, metadataStatus, requiredRevision) {
  const flags = { hasWorkflow: null, hasPromptGraph: null };
  if (!['available', 'not_found'].includes(metadataStatus)) return flags;

  let cached;
  if (Object.hasOwn(row, 'has_workflow')) {
    cached = {
      hasWorkflow: row.has_workflow === null ? null : !!row.has_workflow,
      hasPromptGraph: row.has_prompt_graph === null ? null : !!row.has_prompt_graph,
    };
  } else if (typeof summary.hasWorkflow === 'boolean' && typeof summary.hasPromptGraph === 'boolean') {
    cached = summary;
  } else {
    cached = workflowPresence(decodeGalleryMetadata(row.metadata));
  }
  for (const name of Object.keys(flags)) {
    flags[name] = typeof summary[name] === 'boolean' ? summary[name] : cached[name] ?? null;
  }
  // The previous EXIF reader skipped embedded workflow tags. Keep known
  // positives, but do not call legacy negative results "no workflow".
  if (requiredRevision > GALLERY_METADATA_REVISION && row.metadata_revision < requiredRevision) {
    for (const name of Object.keys(flags)) if (flags[name] === false) flags[name] = null;
  }
  return flags;
}

// Lists, details and related assets share this projection. It only uses saved
// records: it never opens originals, prepares metadata or contacts a provider.
export function galleryAssetSummary(row) {
  const summary = parse(row.summary, {});
  const metadataStatus = summary.metadataStatus || 'not_read';
  const requiredRevision = galleryMetadataRevision(row.format);
  const metadataCurrent = row.metadata_signature === row.signature && row.metadata_revision === requiredRevision;
  const metadataReady = metadataCurrent && !['failed', 'skipped'].includes(row.metadata_state);
  const thumbnailStatus = row.thumbnail_state || (row.thumbnail_signature === row.signature ? 'ready' : 'pending');
  const thumbnailSkipped = thumbnailStatus === 'skipped';
  const preparationSkipped = metadataCurrent && (row.metadata_state === 'skipped' || thumbnailSkipped)
    && !['pending', 'failed'].includes(row.metadata_state) && !['pending', 'failed'].includes(thumbnailStatus);
  const stale = !!row.metadata_signature && row.metadata_signature !== row.signature
    || !!row.thumbnail_signature && row.thumbnail_signature !== row.signature;

  let cacheState;
  if (metadataReady && ['failed', 'skipped'].includes(thumbnailStatus)) cacheState = 'partial';
  else if (stale) cacheState = 'stale';
  else if (row.metadata_signature === row.signature && !['failed', 'skipped'].includes(row.metadata_state)
    && row.thumbnail_signature === row.signature) cacheState = 'ready';
  else if (preparationSkipped || row.metadata_state === 'failed' || thumbnailStatus === 'failed') cacheState = 'partial';
  else cacheState = 'pending';

  let preparationStatus;
  if (preparationSkipped) preparationStatus = 'skipped';
  else if (row.metadata_state === 'failed' || thumbnailStatus === 'failed') preparationStatus = 'failed';
  else if (metadataReady && row.thumbnail_signature === row.signature) preparationStatus = 'ready';
  else preparationStatus = 'pending';

  const video = isVideo(row.format), audio = isAudio(row.format);
  const previewUrl = `/api/gallery/images/${encodeURIComponent(row.id)}/file`;
  const thumbnailRevision = createHash('sha256').update(row.thumbnail_signature || row.signature).digest('hex').slice(0, 16);
  return {
    id: row.id,
    sourceId: row.source_id,
    sourceName: row.source_name,
    file: row.file,
    name: path.parse(row.file).name,
    folder: row.folder,
    relativePath: row.relative_path,
    format: row.format,
    mediaType: audio ? 'audio' : video ? 'video' : 'image',
    ...(video ? {
      videoUrl: previewUrl,
      duration: summary.duration ?? null,
      frameRate: summary.video?.frameRate ?? null,
      hasAudio: typeof summary.video?.hasAudio === 'boolean' ? summary.video.hasAudio : null,
    } : {}),
    ...(audio ? { audioUrl: previewUrl, duration: summary.audio?.duration ?? null, audio: summary.audio || {}, title: typeof row.user_title === 'string' ? row.user_title : '' } : {}),
    size: row.size,
    modified: row.modified,
    width: row.width,
    height: row.height,
    favorite: !!row.favorite,
    availability: row.source_status === 'error' ? 'unverified' : row.availability,
    stale,
    cacheState,
    preparationStatus,
    thumbnailStatus,
    metadataStatus,
    ...workflowFlags(row, summary, metadataStatus, requiredRevision),
    summary,
    previewUrl,
    thumbnailUrl: `/api/gallery/images/${encodeURIComponent(row.id)}/thumbnail?v=${thumbnailRevision}`,
  };
}

// Home needs media identities, not the library's metadata and navigation
// aggregates. Keep URLs/revisions owned by the same Gallery file handlers.
export function galleryRecentAssetSummary(row) {
  const mediaType = isAudio(row.format) ? 'audio' : isVideo(row.format) ? 'video' : 'image';
  const previewUrl = `/api/gallery/images/${encodeURIComponent(row.id)}/file`;
  const thumbnailRevision = createHash('sha256').update(row.thumbnail_signature || row.signature).digest('hex').slice(0, 16);
  const duration = typeof row.duration === 'number' && Number.isFinite(row.duration) && row.duration >= 0 ? row.duration : null;
  return { id: row.id, sourceId: row.source_id, sourceName: row.source_name, file: row.file, name: path.parse(row.file).name,
    format: row.format, mediaType, size: row.size, modified: row.modified, width: row.width, height: row.height,
    availability: row.source_status === 'error' ? 'unverified' : row.availability,
    previewUrl, thumbnailUrl: `/api/gallery/images/${encodeURIComponent(row.id)}/thumbnail?v=${thumbnailRevision}`,
    ...(mediaType === 'video' ? { videoUrl: previewUrl, duration,
      frameRate: typeof row.frame_rate === 'number' && Number.isFinite(row.frame_rate) ? row.frame_rate : null,
      hasAudio: row.has_audio === 1 ? true : row.has_audio === 0 ? false : null } : {}),
    ...(mediaType === 'audio' ? { audioUrl: previewUrl, duration } : {}),
  };
}
