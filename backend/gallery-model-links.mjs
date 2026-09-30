import { createHash, randomUUID } from 'node:crypto';

const fail = (statusCode, message) => Object.assign(new Error(message), {statusCode});
const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
const role = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const family = value => ({checkpoint:'base',checkpoints:'base',diffusion:'base',diffusionmodel:'base',unet:'base',lora:'lora',locon:'lora',lycoris:'lora',loha:'lora'})[role(value)] || '';
const validId = value => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export const galleryReferenceKey = reference => digest(reference);
export function canLinkGalleryReference(reference) {
  return !!reference && !!String(reference.name || '').trim() && !!(family(reference.kind) || role(reference.kind) === 'model') &&
    !['hash','air','url','versionId','modelId','fileId'].some(field => reference[field] != null && reference[field] !== '') &&
    !(Array.isArray(reference.hashes) ? reference.hashes.length : reference.hashes && Object.keys(reference.hashes).length);
}

// Only the user's choice is stored here. Provider descriptions, files, images,
// and hashes remain in the existing Civitai cache, never duplicated per image.
export function createGalleryModelLinks(db, {getCachedVersion} = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS gallery_model_links(
    image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    reference_key TEXT NOT NULL,signature TEXT NOT NULL,metadata_revision INTEGER NOT NULL,
    model_id INTEGER NOT NULL,version_id INTEGER NOT NULL,file_id INTEGER,
    linked_at TEXT NOT NULL,revision TEXT NOT NULL,PRIMARY KEY(image_id,reference_key));
    CREATE INDEX IF NOT EXISTS gallery_model_links_version ON gallery_model_links(version_id,image_id);
    CREATE INDEX IF NOT EXISTS gallery_model_links_model ON gallery_model_links(model_id,image_id);
    CREATE INDEX IF NOT EXISTS gallery_model_links_file ON gallery_model_links(file_id,image_id);
    CREATE TRIGGER IF NOT EXISTS gallery_model_links_changed_file AFTER UPDATE OF signature ON images
      WHEN old.signature IS NOT new.signature BEGIN DELETE FROM gallery_model_links WHERE image_id=new.id; END;`);
  const read = db.prepare('SELECT * FROM gallery_model_links WHERE image_id=? AND signature=? AND metadata_revision=? ORDER BY reference_key');
  const rows = row => read.all(row.id || row.image_id,row.signature,row.metadata_revision);
  const revision = (row,references) => digest({signature:row.signature,metadataSignature:row.metadata_signature || row.signature,metadataRevision:row.metadata_revision,references:references.map(galleryReferenceKey),links:rows(row).map(link => [link.reference_key,link.revision])});
  const dto = link => ({versionId:link.version_id,fileId:link.file_id,linkedAt:link.linked_at});
  function validate(row,references,body) {
    if(typeof body.referenceKey !== 'string' || !/^[a-f0-9]{64}$/.test(body.referenceKey))throw fail(400,'Choose a current model reference.');
    if(typeof body.modelLinksRevision !== 'string' || !/^[a-f0-9]{64}$/.test(body.modelLinksRevision))throw fail(400,'Reload the image details before changing model links.');
    if(row.availability !== 'available' || row.source_status === 'error' || row.metadata_signature !== row.signature || body.modelLinksRevision !== revision(row,references))throw fail(409,'The image details changed. Reload them before changing model links.');
    const matching=references.filter(reference => galleryReferenceKey(reference) === body.referenceKey);
    if(!matching.length)throw fail(409,'The model reference changed. Reload the image details.');
    if(!matching.every(canLinkGalleryReference))throw fail(409,'A manual link cannot replace the identifiers embedded in this image.');
    return matching[0];
  }
  function link(row,references,body) {
    const reference=validate(row,references,body);
    if(!validId(body.versionId) || body.fileId != null && !validId(body.fileId))throw fail(400,'Choose a valid Civitai model version and file.');
    const version=getCachedVersion?.(body.versionId);
    if(!version || version.id !== body.versionId)throw fail(404,'Load the Civitai model version before linking it.');
    if(!validId(version.modelId) || !family(version.type) || family(reference.kind) && family(reference.kind) !== family(version.type))throw fail(409,'The selected model type does not match this image reference.');
    const fileId=body.fileId ?? null;
    const file=fileId == null ? null : (version.files || []).find(file => file.id === fileId);
    if(fileId != null && !file)throw fail(409,'This file does not belong to the selected model version.');
    if(file && file.type && role(file.type) !== 'model')throw fail(409,'Select a model file rather than a supporting file.');
    db.prepare(`INSERT INTO gallery_model_links VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(image_id,reference_key) DO UPDATE SET signature=excluded.signature,metadata_revision=excluded.metadata_revision,model_id=excluded.model_id,version_id=excluded.version_id,file_id=excluded.file_id,linked_at=excluded.linked_at,revision=excluded.revision`)
      .run(row.id,body.referenceKey,row.signature,row.metadata_revision,version.modelId,version.id,fileId,new Date().toISOString(),randomUUID());
  }
  function unlink(row,references,body) {
    validate(row,references,body);
    const result=db.prepare('DELETE FROM gallery_model_links WHERE image_id=? AND reference_key=? AND signature=? AND metadata_revision=?').run(row.id,body.referenceKey,row.signature,row.metadata_revision);
    if(!result.changes)throw fail(404,'This model reference has no saved link.');
  }
  function prepare(row,references) {
    const saved=new Map(rows(row).map(link => [link.reference_key,link]));
    return references.map(reference => {
      const link=saved.get(galleryReferenceKey(reference));
      if(!link || !canLinkGalleryReference(reference))return reference;
      const version=getCachedVersion?.(link.version_id),file=(version?.files || []).find(file => file.id === link.file_id);
      // Cached file hashes identify a local copy of the user's selection, not
      // the image's historic bytes. decorate() keeps that distinction explicit.
      const hashes=file ? Object.entries(file.hashes || {}).map(([algorithm,digest]) => ({algorithm,digest})) : [];
      return {...reference,modelId:link.model_id,versionId:link.version_id,...(link.file_id ? {fileId:link.file_id} : {}),...(hashes.length ? {hashes} : {}),awiwOriginalReference:reference,awiwUserLink:dto(link)};
    });
  }
  function decorate(relations) {
    return relations.map(relation => {
      const original=relation.reference.awiwOriginalReference || relation.reference,userLink=relation.reference.awiwUserLink;
      return {...relation,reference:original,referenceKey:galleryReferenceKey(original),canLink:!!canLinkGalleryReference(original),...(userLink ? {userLink,candidates:(relation.candidates || []).map(candidate => ({...candidate,...(['exact','resource'].includes(candidate.confidence) ? {confidence:'resource',basis:'User-selected Civitai file'} : {})})),remote:relation.remote ? {...relation.remote,confidence:'resource'} : null} : {})};
    });
  }
  return {revision,link,unlink,prepare,decorate};
}
