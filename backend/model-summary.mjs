import { validModelStructure } from './model-structure.mjs';
import { validModelRoleEvidence } from './model-role-evidence.mjs';

// A browsing record keeps file identity and card state. Large inspection data
// belongs to the unchanged full record returned by the model detail operation.
const fields = [
  'id', 'sourceId', 'name', 'displayName', 'file', 'fileRevision', 'path', 'folder',
  'extension', 'sizeBytes', 'modifiedAt', 'group', 'kind', 'componentKind', 'base',
  'format', 'baseSource', 'baseConfidence', 'baseEvidence', 'family', 'familySource',
  'familyEvidence', 'metadataError', 'availability', 'refreshState', 'sourceStatus',
  'hash', 'hashStatus', 'hashError', 'hashes', 'hashProfileVersion', 'hashEnrichment',
  'previewRevision', 'hasCachedPreview', 'hasPreview', 'remoteOnly', 'remotePreview',
  'remotePreviewSource', 'triggerWords', 'domain', 'voicePackage', 'roleSignals',
];
const pick = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));

export function modelSummary(item) {
  const result = { ...pick(item, fields), summary: true,
    metadataSummary: Object.fromEntries(Object.entries(pick(item.metadataSummary, ['title', 'version', 'creator', 'baseModel', 'modelType', 'source'])).filter(([, value]) => value !== null)) };
  const structure = validModelStructure(item.modelStructure);
  if (structure) result.modelStructure = structure;
  const roleEvidence = item.hashStatus === 'ready' ? validModelRoleEvidence(item.roleEvidence, { sha256: item.hash }) : [];
  if (roleEvidence.length) result.roleEvidence = roleEvidence;
  if (Array.isArray(item.metadataSummary?.tags)) result.metadataSummary.tags = item.metadataSummary.tags.filter(value => typeof value === 'string').slice(0, 24).map(value => value.slice(0, 160));
  if (item.remoteMedia !== undefined) result.remoteMedia = item.remoteMedia && pick(item.remoteMedia, ['type', 'posterUrl', 'previewUrl', 'videoUrl', 'width', 'height', 'source']);
  if (item.civitai) {
    result.civitai = pick(item.civitai, ['status', 'checkedAt', 'refreshStatus', 'error', 'refreshError', 'reasonCode', 'unavailableAt', 'modelId', 'versionId', 'fileId', 'algorithm', 'digest']);
    if (item.civitai.version) result.civitai.version = pick(item.civitai.version, ['id', 'modelId', 'modelName', 'name', 'baseModel', 'type']);
  }
  if (item.provenancePrimary) result.provenancePrimary = pick(item.provenancePrimary, ['id', 'provider', 'url', 'status', 'role', 'archivedAt', 'verified', 'official', 'officialBasis']);
  return result;
}

// Keep the existing DTO/classification calculation, but never transfer or parse
// raw model metadata and sidecar payloads just to build a page of browsing cards.
const metadataDetails = "CASE WHEN json_valid(m.metadata_details) THEN m.metadata_details ELSE '{}' END";
export const modelSummaryColumns = [
  'id', 'source_id', 'name', 'file', 'relative_path', 'signature', 'folder',
  'extension', 'size_bytes', 'modified_at', 'group_id', 'kind', 'component_kind',
  'base', 'format', 'trigger_words', 'metadata_error', 'availability', 'family',
  'hash', 'hash_status', 'hash_error', 'hashes', 'hash_profile_version',
  'preview_cache', 'dependency_signature', 'preview_relative',
  'domain', 'voice_model_id', 'voice_bundle_id', 'voice_package_path', 'voice_relative_path', 'voice_file_role',
].map(field => 'm.' + field).join(',') + ", '{}' AS metadata, " +
  `json_object('baseSource',COALESCE(json_extract(${metadataDetails},'$.baseSource'),'unknown'),
    'baseConfidence',COALESCE(json_extract(${metadataDetails},'$.baseConfidence'),'unknown'),
    'baseEvidence',COALESCE(json_extract(${metadataDetails},'$.baseEvidence'),''),
    'familySource',COALESCE(json_extract(${metadataDetails},'$.familySource'),'unknown'),
    'familyEvidence',COALESCE(json_extract(${metadataDetails},'$.familyEvidence'),''),
    'modelStructure',json_extract(${metadataDetails},'$.modelStructure'),
    'metadataSummary',json_object('title',json_extract(${metadataDetails},'$.metadataSummary.title'),
      'version',json_extract(${metadataDetails},'$.metadataSummary.version'),
      'creator',json_extract(${metadataDetails},'$.metadataSummary.creator'),
      'baseModel',json_extract(${metadataDetails},'$.metadataSummary.baseModel'),
      'modelType',json_extract(${metadataDetails},'$.metadataSummary.modelType'),
      'tags',CASE WHEN json_type(${metadataDetails},'$.metadataSummary.tags')='array' THEN json((SELECT json_group_array(value) FROM (SELECT value FROM json_each(${metadataDetails},'$.metadataSummary.tags') WHERE type='text' LIMIT 24))) ELSE NULL END,
      'source',json_extract(${metadataDetails},'$.metadataSummary.source'))) AS metadata_details`;
