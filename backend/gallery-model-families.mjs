import { classifyModelFamily } from '../shared/model-families.js';
import { galleryMetadataRevisionSql } from './gallery-metadata.mjs';
import { GALLERY_RELATIONS_REVISION } from './gallery-relations-index.mjs';
import { GALLERY_SEARCH_REVISION } from './gallery-search.mjs';

export const galleryModelFamily = value => classifyModelFamily({ group: 'loras', path: 'image', base: value }).family;
const primaryKinds = new Set(['checkpoint', 'diffusion', 'model']);
const primaryTypes = new Set(['checkpoint', 'checkpointtrained', 'diffusion', 'diffusionmodel', 'model']);

// Read the already-confirmed local projection. Names, paths, LoRA families and
// unresolved candidates never become evidence for an image's generating base.
export function confirmedGalleryRelationBase(serialized) {
  let rows; try { rows = JSON.parse(serialized); } catch { return ''; }
  if (!Array.isArray(rows) || rows.length > 200) return '';
  let selected = '', identity = '';
  for (const row of rows) {
    const remote = row?.remote, reference = row?.reference, classification = row?.classification;
    if (!primaryKinds.has(reference?.kind)) continue;
    let evidence;
    if(remote){
      if(!['exact','resource'].includes(remote.confidence)||remote.basis==='filename')continue;
      if(remote.type&&!primaryTypes.has(String(remote.type).toLowerCase().replace(/[\s_-]/g,'')))continue;
      evidence=remote;
    }else if(!row.error&&classification?.confidence==='resource'&&classification.basis==='cached-hash')evidence=classification;
    const base = typeof evidence?.baseModel === 'string' ? evidence.baseModel.trim() : '';
    if (!base || base.length > 200 || /[\x00-\x1f\x7f]/.test(base)) continue;
    const family = galleryModelFamily(base);
    // Two unrecognized base names must not collapse into the same OTHER key.
    const next = family === 'OTHER' ? 'base:' + base.normalize('NFKC').toLowerCase() : 'family:' + family;
    if (identity && identity !== next) return '';
    identity = next; selected ||= base;
  }
  return selected;
}

// This adapter creates no schema or persistent data. The same effective base
// expression is consumed by both navigation facets and the actual list filter.
export function createGalleryModelFamilyIndex(db) {
  db.function('awiw_gallery_model_family', { deterministic: true }, value => galleryModelFamily(value));
  db.function('awiw_gallery_confirmed_relation_base', { deterministic: true }, confirmedGalleryRelationBase);
  const table = name => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
  const index = name => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name=?").get(name));
  const hasRelations = table('gallery_relation_documents') && table('gallery_relation_queue');
  const hasSearchQueue = table('gallery_search_queue');
  const documentIndex = index('gallery_relation_document_readiness') ? ' INDEXED BY gallery_relation_document_readiness' : '';
  const imageIndex = index('images_search_readiness') ? ' INDEXED BY images_search_readiness' : '';
  function baseSql(alias = 'i') {
    if (typeof alias !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) throw new TypeError('Use a Gallery image table alias.');
    const indexed = `(SELECT NULLIF(trim(family_search.base_model),'') FROM gallery_search_docs family_search
      WHERE family_search.image_id=${alias}.id AND family_search.revision=${GALLERY_SEARCH_REVISION}
      ${hasSearchQueue ? `AND NOT EXISTS(SELECT 1 FROM gallery_search_queue family_search_pending WHERE family_search_pending.image_id=${alias}.id)` : ''})`;
    if (!hasRelations) return `COALESCE(${indexed},'')`;
    // Source/folder/format/favorite/id are all in the outer covering catalog.
    // Bind the same leading keys in the narrow readiness index rather than
    // fetching image rows containing potentially megabytes of metadata blobs.
    const confirmed = `(SELECT awiw_gallery_confirmed_relation_base(family_doc.relations)
      FROM gallery_relation_documents family_doc${documentIndex}
      WHERE family_doc.image_id=${alias}.id AND family_doc.revision=${GALLERY_RELATIONS_REVISION}
      AND family_doc.metadata_revision=${galleryMetadataRevisionSql(alias + '.')}
      AND NOT EXISTS(SELECT 1 FROM gallery_relation_queue family_pending WHERE family_pending.image_id=${alias}.id)
      AND EXISTS(SELECT 1 FROM images family_image${imageIndex}
        WHERE family_image.source_id=${alias}.source_id AND family_image.folder=${alias}.folder
        AND family_image.format=${alias}.format AND family_image.favorite=${alias}.favorite AND family_image.id=${alias}.id
        AND family_image.signature=family_doc.signature AND family_image.metadata_signature=family_image.signature
        AND family_image.metadata_revision=family_doc.metadata_revision))`;
    return `COALESCE(${indexed},${confirmed},'')`;
  }
  return { baseSql };
}
