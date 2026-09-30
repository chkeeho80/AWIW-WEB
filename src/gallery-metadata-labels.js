// Encoding syntax is not proof of which application generated an image.
// Legacy cached source names describe the old parser, not generator identity.
export function galleryMetadataFormatLabel(metadata={},translate=key=>key){
  const legacy={
    'A1111 / Forge':'parameters-text',
    'Generation parameters':'parameters-text',
    'ComfyUI':'comfy-api',
    'ComfyUI API graph':'comfy-api',
    'ComfyUI workflow':'comfy-workflow',
    'Structured metadata':'structured',
    'Prompt text':'prompt-text',
  };
  const format=metadata.metadataFormat||legacy[metadata.source]||'unknown';
  return translate('metadataFormat-'+(['parameters-text','comfy-api','comfy-workflow','structured','prompt-text'].includes(format)?format:'unknown'));
}
