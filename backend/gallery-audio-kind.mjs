import { galleryMetadataRevisionSql } from './gallery-metadata.mjs';

// The gallery and local comparisons must agree about recorded music, speech,
// radio and unclassified audio. Only inspect the current file's evidence.
export function galleryAudioClassification(db){
  const hasAudioReceipts = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='gallery_music_generations'").get();
  const audioReceiptKind = `CASE WHEN json_valid(g.generation) THEN CASE
    WHEN json_extract(g.generation,'$.kind') IN ('voice','radio') THEN json_extract(g.generation,'$.kind')
    WHEN json_type(g.generation,'$.settings.style')='text' AND json_type(g.generation,'$.settings.lyrics')='text' THEN 'music'
    ELSE 'other' END ELSE 'other' END`;
  const cachedAudioReady = `i.metadata_signature<>'' AND i.metadata_signature=i.signature AND i.metadata_revision=${galleryMetadataRevisionSql('i.')}
    AND NOT EXISTS(SELECT 1 FROM preparation ap WHERE ap.image_id=i.id AND ap.signature=i.signature AND ap.metadata_state IN ('failed','skipped')) AND json_valid(i.metadata)`;
  const cachedAudioKind = `CASE WHEN ${cachedAudioReady} THEN CASE
    WHEN json_type(i.metadata,'$.voice.settings.text')='text' AND COALESCE(json_type(i.metadata,'$.voice.settings.modelId'),json_type(i.metadata,'$.voice.settings.model'))='text' THEN 'voice'
    WHEN json_type(i.metadata,'$.radio.settings.cast')='array' AND json_type(i.metadata,'$.radio.settings.lines')='array' THEN 'radio'
    WHEN json_type(i.metadata,'$.music.settings.style')='text' AND json_type(i.metadata,'$.music.settings.lyrics')='text' THEN 'music'
    ELSE 'other' END ELSE 'other' END`;
  const recordedAudioKind=hasAudioReceipts?`(SELECT ${audioReceiptKind} FROM gallery_music_generations g WHERE g.image_id=i.id AND g.signature=i.signature)`:'NULL';
  const audioKindExpression = `COALESCE(NULLIF(${recordedAudioKind},'other'),${cachedAudioKind},'other')`;
  return {hasAudioReceipts,cachedAudioReady,audioKindExpression,recordedAudioKind};
}
